// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/base64"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentcatalog"
	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/scheduler"
	"github.com/wavetermdev/waveterm/pkg/service/clientservice"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const (
	// AgentIsolationModeSystem is the only isolation mode v1 can produce: vendor
	// isolation (cc-switch per-block config dirs) is a separate package because it
	// needs the vendor catalogs, which the backend does not own today.
	AgentIsolationModeSystem = "system"

	// maxModelCandidates bounds the E_MODEL_NOT_IN_CATALOG hint so an agent with a
	// 20-model catalog (pi) does not get a wall of text back.
	maxModelCandidates = 20

	// maxTabNameCandidates bounds the same kind of hint for E_NOT_FOUND on a
	// --tab value that is neither a tab id nor a tab name.
	maxTabNameCandidates = 20
)

// AgentLaunchCommand creates a TUI agent block (term block + agent:* meta) from
// the agent catalog. It is the programmatic twin of the GUI "New Agent" flow:
// the same catalog decides which commands and models are legal, and the block is
// created through the one existing write path (CreateBlockCommand), so the
// frontend sees exactly the same events as `wsh createblock` / `block open`.
//
// The caller can only choose *which* catalog entry to run, plus where. It can
// never inject a command, args or env: those come from the catalog only.
func (ws *WshServer) AgentLaunchCommand(ctx context.Context, data wshrpc.AgentLaunchRequest) (*wshrpc.AgentLaunchResult, error) {
	if err := validateLaunchConnection(data.Connection); err != nil {
		return nil, err
	}
	profile, resolvedModel, err := resolveLaunchProfile(data.Profile, data.Model)
	if err != nil {
		return nil, err
	}
	// Emoji is validated before any tab or block is created, so an invalid
	// value leaves nothing behind (same write-nothing-on-failure rule as the
	// tab resolution below).
	normalizedEmoji, err := normalizeLaunchEmoji(data.Emoji)
	if err != nil {
		return nil, err
	}
	meta := buildAgentBlockMeta(profile, resolvedModel, data)

	// Resolve the target tab through the same path `block open` uses; a `new`
	// tab is created before any block exists, so a failure here writes nothing.
	target, err := resolveTabTargetDetail(ctx, data.Tab, data.WorkspaceId)
	if err != nil {
		return nil, err
	}
	tabId := target.TabId

	targetBlockId, targetAction, err := placementTargetAction(data.Split, "", data.Join)
	if err != nil {
		return nil, err
	}
	if targetAction == "join" {
		// Same membership check `block open --join` uses: the target must already be
		// a block of this tab, otherwise the queued mergeinlinetab action has no leaf
		// to land in. Validated before the write, so nothing is created on failure.
		if err := validateJoinTargetInTab(ctx, tabId, targetBlockId); err != nil {
			return nil, err
		}
	}
	if targetAction != "" && targetAction != "replace" && targetAction != "join" && targetBlockId == "" {
		targetBlockId = lastBlockInTab(ctx, tabId)
	}

	oref, err := ws.CreateBlockCommand(ctx, wshrpc.CommandCreateBlockData{
		TabId:         tabId,
		BlockDef:      &waveobj.BlockDef{Meta: meta},
		Magnified:     data.Magnified,
		Focused:       !data.NoFocus,
		TargetBlockId: targetBlockId,
		TargetAction:  targetAction,
	})
	if err != nil {
		return nil, fmt.Errorf("create block: %w", err)
	}

	rtn := &wshrpc.AgentLaunchResult{
		Version:   wshrpc.AgentControlVersion,
		Ok:        true,
		TabId:     tabId,
		BlockId:   oref.OID,
		Profile:   profile.Name,
		Model:     resolvedModel,
		Cmd:       profile.Cmd,
		Args:      meta.GetStringArray(waveobj.MetaKey_CmdArgs),
		Emoji:     normalizedEmoji,
		Isolation: AgentIsolationModeSystem,
		SyncState: BlockSyncStateDbOnly,
		Meta:      agentMetaEcho(meta),
		Warnings:  tabResolutionWarnings(target),
	}

	// The block header icon lands after creation: one meta patch + one event,
	// then a readback so a lost write cannot masquerade as success.
	if normalizedEmoji != "" {
		if err := applyLaunchEmoji(ctx, oref.OID, normalizedEmoji); err != nil {
			// The block exists and is usable; the caller gets the partial result
			// together with the error, same contract as the send path below.
			return rtn, err
		}
	}

	if data.Wait {
		rtn.SyncState, rtn.WaitedMs, rtn.Warnings = waitForLayoutApplied(ctx, tabId, oref.OID, data.WaitMs, rtn.Warnings)
	}

	// One-shot "create + deliver". A text-delivery failure does not roll back the
	// block: the block exists and is usable, and the caller gets the block id back
	// inside the error path via the returned result only on success — so on error
	// we still return the partial result together with the error.
	if data.Send != nil {
		sendReq := *data.Send
		sendReq.BlockId = oref.OID
		sendRtn, sendErr := ws.AgentSendCommand(ctx, sendReq)
		rtn.Send = sendRtn
		if sendErr != nil {
			return rtn, sendErr
		}
	}
	return rtn, nil
}

// AgentLaunchHeadlessCommand runs a catalog profile's CLI exactly once WITHOUT
// creating a block. It reuses the scheduled-task runner's single headless
// argument table (scheduler.HeadlessArgs) and the same catalog validation as
// AgentLaunchCommand (unknown profile/model are refused up front, not run as
// raw binaries). Output is written to
// ~/.snorkeling/scheduledtask-runs/adhoc-<ts>.log; the result carries the log
// path, exit code and duration. A non-zero exit is reported as E_AGENT_FAILED
// so callers can distinguish "agent finished badly" from transport errors.
func (ws *WshServer) AgentLaunchHeadlessCommand(ctx context.Context, data wshrpc.AgentLaunchRequest) (*wshrpc.ScheduledTaskRunResult, error) {
	if strings.TrimSpace(data.Tab) != "" || strings.TrimSpace(data.Join) != "" {
		return nil, fmt.Errorf("E_USAGE: --headless and --tab/--join are mutually exclusive (headless never creates a block)")
	}
	if data.Send == nil || strings.TrimSpace(data.Send.Text64) == "" {
		return nil, fmt.Errorf("E_USAGE: --send text is required for --headless (the one-shot prompt)")
	}
	promptBytes, err := base64.StdEncoding.DecodeString(data.Send.Text64)
	if err != nil {
		return nil, fmt.Errorf("E_USAGE: --send text is not valid base64: %v", err)
	}
	// Same catalog validation the block path uses: unknown profile -> E_PROFILE_UNKNOWN,
	// unknown model -> E_MODEL_NOT_IN_CATALOG (with provider expansion).
	profile, resolvedModel, err := resolveLaunchProfile(data.Profile, data.Model)
	if err != nil {
		return nil, err
	}
	task := &wconfig.ScheduledTaskType{
		AgentProfile: profile.Name,
		Model:        resolvedModel,
		Prompt:       string(promptBytes),
		Workdir:      strings.TrimSpace(data.Cwd),
	}
	res := scheduler.RunHeadlessOnce(task, "adhoc")
	rtn := scheduledRunResultToWsh(res)
	if res.ExitCode != 0 {
		return rtn, fmt.Errorf("E_AGENT_FAILED: agent exited with code %d (status %s; output log: %s)", res.ExitCode, res.Status, rtn.OutputPath)
	}
	return rtn, nil
}

// validateLaunchConnection rejects remote connections for now: block creation
// works there, but text injection over a remote PTY route has not been verified,
// and silently degrading would look like a successful send.
func validateLaunchConnection(conn string) error {
	c := strings.TrimSpace(conn)
	if c == "" || c == "local" || strings.HasPrefix(c, "local:") {
		return nil
	}
	return fmt.Errorf("E_UNSUPPORTED: --connection %q is not supported by agent launch yet (local only)", c)
}

// resolveLaunchProfile resolves a profile name + model against the catalog.
//
// Unknown profile names must be refused outright: agentcatalog.Resolve falls
// back to "run this binary with --model" for unknown names, which would turn a
// typo into arbitrary process execution.
func resolveLaunchProfile(name string, model string) (agentcatalog.ProfileInfo, string, error) {
	profileName := strings.TrimSpace(name)
	if profileName == "" {
		return agentcatalog.ProfileInfo{}, "", fmt.Errorf("E_USAGE: --profile is required")
	}
	catalog := agentcatalog.List()
	var found *agentcatalog.ProfileInfo
	names := make([]string, 0, len(catalog))
	for i := range catalog {
		names = append(names, catalog[i].Name)
		if catalog[i].Name == profileName {
			found = &catalog[i]
		}
	}
	if found == nil {
		return agentcatalog.ProfileInfo{}, "", fmt.Errorf(
			"E_PROFILE_UNKNOWN: profile %q is not in the agent catalog (known: %s)",
			profileName, strings.Join(names, ", "))
	}
	resolved, err := resolveLaunchModel(*found, model)
	if err != nil {
		return *found, "", err
	}
	return *found, resolved, nil
}

// resolveLaunchModel applies the model rules of design §4:
//   - empty -> profile default (may be empty: the block then runs without --model)
//   - exact models[].id match -> pass through unchanged (unless ambiguous, see
//     canonicalizeModelArg)
//   - provider/id -> must match a models[] entry with that provider and id
//   - anything else -> E_MODEL_NOT_IN_CATALOG with bounded candidates
func resolveLaunchModel(profile agentcatalog.ProfileInfo, model string) (string, error) {
	requested := strings.TrimSpace(model)
	if requested == "" {
		return canonicalizeModelArg(profile, strings.TrimSpace(profile.DefaultModel)), nil
	}
	if len(profile.Models) == 0 {
		return "", fmt.Errorf(
			"E_MODEL_NOT_IN_CATALOG: profile %q has no model list; omit --model to use the profile default",
			profile.Name)
	}
	// Exact id first: a catalog id may itself contain a slash, and matching the
	// literal string is always the least surprising interpretation.
	for _, m := range profile.Models {
		if m.Id == requested {
			return canonicalizeModelArg(profile, requested), nil
		}
	}
	if provider, id, ok := strings.Cut(requested, "/"); ok && provider != "" && id != "" {
		for _, m := range profile.Models {
			if m.Provider == provider && m.Id == id {
				return requested, nil
			}
		}
	}
	return "", fmt.Errorf("E_MODEL_NOT_IN_CATALOG: model %q is not in the %q catalog (candidates: %s)",
		requested, profile.Name, modelCandidateHint(profile.Models))
}

// canonicalizeModelArg turns a bare catalog id into `provider/id` whenever the
// catalog entry carries a provider.
//
// Why unconditionally: pi resolves a bare id against every *authenticated*
// provider, and its own default ("deepseek-v4.1-flash") is ambiguous across
// 8 providers in the user's pi config, so pi refuses to start with
// `Error: Model "..." is ambiguous across providers ... Use --provider or
// provider/model.` The catalog already knows the provider for that entry, so the
// launch — not the caller — supplies it. Profiles whose catalog entries carry no
// provider (claude / codex) are untouched, because those CLIs expect bare names.
//
// When several entries share the id, the Default-flagged one wins.
func canonicalizeModelArg(profile agentcatalog.ProfileInfo, model string) string {
	if model == "" || strings.Contains(model, "/") {
		return model
	}
	var match *agentcatalog.ModelInfo
	for i := range profile.Models {
		m := &profile.Models[i]
		if m.Id != model || m.Provider == "" {
			continue
		}
		if match == nil || (m.Default && !match.Default) {
			match = m
		}
	}
	if match != nil {
		return match.Provider + "/" + match.Id
	}
	return model
}

// modelCandidateHint renders a bounded, de-duplicated candidate list. `provider/id`
// entries are shown when the catalog carries a provider, because that is the form
// that survives a profile with duplicated model ids across providers.
func modelCandidateHint(models []agentcatalog.ModelInfo) string {
	seen := map[string]bool{}
	out := make([]string, 0, maxModelCandidates)
	for _, m := range models {
		label := m.Id
		if m.Provider != "" {
			label = m.Provider + "/" + m.Id
		}
		if label == "" || seen[label] {
			continue
		}
		seen[label] = true
		out = append(out, label)
		if len(out) >= maxModelCandidates {
			break
		}
	}
	if len(out) == 0 {
		return "none"
	}
	return strings.Join(out, ", ")
}

// resolveAgentCmdForLaunch mirrors the frontend shouldUseLocalResolvedCmd guards
// (frontend/app/workspace/agent-launch.ts). The two must stay in sync:
//   - empty result or result == the bare cmd: keep the bare cmd (no change, no blocker)
//   - paths containing spaces: keep the bare cmd (blockcontroller rejects spaces
//     in cmd when cmd:shell is false)
//   - Windows .cmd/.bat/.ps1 shims: keep the bare cmd (a shim cannot be exec'd
//     directly by the shell and the Windows GUI PATH usually resolves it)
//   - otherwise: use the absolute path, so the block survives the bare launchd PATH
//     of a GUI-launched app (e.g. opencode in ~/.opencode/bin, only in ~/.zshrc)
func resolveAgentCmdForLaunch(cmd string) string {
	cmd = strings.TrimSpace(cmd)
	if cmd == "" || strings.ContainsAny(cmd, `\/`) {
		return cmd
	}
	resolved := clientservice.ResolveLocalCommand(cmd)
	if resolved == "" || resolved == cmd {
		return cmd
	}
	if strings.Contains(resolved, " ") {
		return cmd
	}
	lower := strings.ToLower(resolved)
	for _, suffix := range []string{".cmd", ".bat", ".ps1"} {
		if strings.HasSuffix(lower, suffix) {
			return cmd
		}
	}
	return resolved
}

// buildAgentBlockMeta mirrors the frontend createAgentBlockDef meta contract
// (design §5). Keep the two in sync: a divergence here is a block that looks
// different depending on who created it.
func buildAgentBlockMeta(profile agentcatalog.ProfileInfo, resolvedModel string, data wshrpc.AgentLaunchRequest) waveobj.MetaMapType {
	cmdKey := profile.Cmd
	connName := strings.TrimSpace(data.Connection)
	isLocalConn := connName == "" || connName == "local" || strings.HasPrefix(connName, "local:")
	if isLocalConn {
		// Local agent blocks get the resolved absolute path (see resolveAgentCmdForLaunch).
		// Remote blocks keep the bare profile cmd: resolution happens on the target
		// machine through the remote FindCommandForConnection script at launch time.
		cmdKey = resolveAgentCmdForLaunch(profile.Cmd)
	}
	meta := waveobj.MetaMapType{
		waveobj.MetaKey_View:                    "term",
		waveobj.MetaKey_Controller:              "cmd",
		waveobj.MetaKey_Cmd:                     cmdKey,
		waveobj.MetaKey_CmdShell:                false,
		waveobj.MetaKey_CmdRunOnStart:           true,
		waveobj.MetaKey_CmdJwt:                  true,
		blockcontroller.MetaKey_AgentAutoResume: true,
		blockcontroller.MetaKey_AgentProvider:   agentProviderName(profile),
		agentIsolationModeMetaKey:               AgentIsolationModeSystem,
	}
	args := append([]string(nil), profile.Args...)
	if resolvedModel != "" {
		modelFlag := strings.TrimSpace(profile.ModelFlag)
		if modelFlag == "" {
			args = append(args, resolvedModel)
		} else {
			args = append(args, modelFlag, resolvedModel)
		}
		meta[agentRequestedModelMetaKey] = resolvedModel
	}
	if len(args) > 0 {
		meta[waveobj.MetaKey_CmdArgs] = args
	}
	if len(profile.Env) > 0 {
		env := make(map[string]string, len(profile.Env))
		for k, v := range profile.Env {
			env[k] = v
		}
		meta[waveobj.MetaKey_CmdEnv] = env
	}
	if cwd := strings.TrimSpace(data.Cwd); cwd != "" {
		meta[waveobj.MetaKey_CmdCwd] = cwd
	}
	if conn := strings.TrimSpace(data.Connection); conn != "" && conn != "local" {
		meta[waveobj.MetaKey_Connection] = conn
	}
	return meta
}

// agentProviderName mirrors the frontend resolveAgentProvider: the provider is the
// basename of the command, not the catalog key, so a profile named "claude-work"
// with cmd "claude" still lands as provider "claude".
func agentProviderName(profile agentcatalog.ProfileInfo) string {
	cmd := strings.ReplaceAll(strings.TrimSpace(profile.Cmd), "\\", "/")
	base := cmd
	if idx := strings.LastIndex(cmd, "/"); idx >= 0 {
		base = cmd[idx+1:]
	}
	base = strings.ToLower(base)
	for _, suffix := range []string{".exe", ".cmd", ".bat", ".ps1"} {
		base = strings.TrimSuffix(base, suffix)
	}
	if base == "agy" {
		return "antigravity"
	}
	if base != "" {
		return base
	}
	return profile.Name
}

// agentMetaEcho exposes the agent-relevant meta the caller may assert on, without
// leaking the whole map (which includes transport details the caller does not need).
func agentMetaEcho(meta waveobj.MetaMapType) map[string]any {
	echo := map[string]any{
		"view":                meta.GetString(waveobj.MetaKey_View, ""),
		"controller":          meta.GetString(waveobj.MetaKey_Controller, ""),
		"cmd":                 meta.GetString(waveobj.MetaKey_Cmd, ""),
		"cmd:shell":           meta.GetBool(waveobj.MetaKey_CmdShell, false),
		"cmd:runonstart":      meta.GetBool(waveobj.MetaKey_CmdRunOnStart, false),
		"cmd:jwt":             meta.GetBool(waveobj.MetaKey_CmdJwt, false),
		"agent:autoresume":    meta.GetBool(blockcontroller.MetaKey_AgentAutoResume, false),
		"agent:provider":      meta.GetString(blockcontroller.MetaKey_AgentProvider, ""),
		"agent:isolationmode": meta.GetString(agentIsolationModeMetaKey, ""),
	}
	if args := meta.GetStringArray(waveobj.MetaKey_CmdArgs); len(args) > 0 {
		echo["cmd:args"] = args
	}
	if model := meta.GetString(agentRequestedModelMetaKey, ""); model != "" {
		echo["agent:requestedmodel"] = model
	}
	if cwd := meta.GetString(waveobj.MetaKey_CmdCwd, ""); cwd != "" {
		echo["cmd:cwd"] = cwd
	}
	if env := meta.GetStringMap(waveobj.MetaKey_CmdEnv, false); len(env) > 0 {
		envCopy := make(map[string]any, len(env))
		for k, v := range env {
			envCopy[k] = v
		}
		echo["cmd:env"] = envCopy
	}
	return echo
}

// agentIsolationModeMetaKey / agentRequestedModelMetaKey live in blockcontroller's
// shell controller constants today; they are duplicated here because those
// constants are unexported there and the meta contract is owned by this handler.
const (
	agentIsolationModeMetaKey  = "agent:isolationmode"
	agentRequestedModelMetaKey = "agent:requestedmodel"
	// agentEmojiMetaKey is the block header icon the frontend block title and
	// persona editor read (frontend/app/block/block-title.ts, persona-store.ts).
	agentEmojiMetaKey = "agent:emoji"
)

// normalizeLaunchEmoji validates a --emoji value up front, before any tab or
// block is written. Empty means "no icon requested" and is not an error. The
// grapheme rule itself is the shared aisessions.NormalizeEmoji validator — the
// same one the frontend persona editor enforces on agent:emoji — so the CLI and
// the GUI accept exactly the same inputs. (It is a session-emoji helper by
// origin, but the validator is a pure grapheme rule; the session props pipeline
// is deliberately NOT used here, this is a plain block meta write.)
func normalizeLaunchEmoji(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil
	}
	normalized, err := aisessions.NormalizeEmoji(trimmed)
	if err != nil {
		return "", fmt.Errorf("E_INVALID_EMOJI: %v", err)
	}
	return normalized, nil
}

// applyLaunchEmoji writes agent:emoji onto a freshly created agent block and
// reads it back from the store. It uses the same store+event path as
// SetMetaCommand (wstore.UpdateObjectMeta + SendWaveObjUpdate) but WITHOUT
// SetMetaCommand's agent-sessionid riders: on a brand new block agent:sessionid
// is still empty, so a full SetMetaCommand patch would let the pi/claude manual
// capture riders mint a synthetic session id and race the real one the agent
// CLI is about to persist.
func applyLaunchEmoji(ctx context.Context, blockId string, emoji string) error {
	oref := waveobj.ORef{OType: waveobj.OType_Block, OID: blockId}
	if err := wstore.UpdateObjectMeta(ctx, oref, waveobj.MetaMapType{agentEmojiMetaKey: emoji}, false); err != nil {
		return fmt.Errorf("write agent:emoji: %w", err)
	}
	wcore.SendWaveObjUpdate(oref)
	block, err := wstore.DBMustGet[*waveobj.Block](ctx, blockId)
	if err != nil {
		return fmt.Errorf("read back agent:emoji: %w", err)
	}
	if got := block.Meta.GetString(agentEmojiMetaKey, ""); got != emoji {
		return fmt.Errorf("E_META_MISMATCH: agent:emoji readback got %q, want %q", got, emoji)
	}
	return nil
}

// tabTarget is the outcome of resolving a --tab value. MatchedName is empty
// for active/new/<tabid> and carries the tab name when the value was resolved
// by name; AmbiguousTabIds then lists the other tabs sharing that name.
type tabTarget struct {
	TabId           string
	MatchedName     string
	AmbiguousTabIds []string
}

// tabNameCandidate is one tab considered for name-based --tab resolution.
// Seq is the tab's position in its workspace's TabIds (created tabs append,
// so a higher Seq is a newer tab).
type tabNameCandidate struct {
	TabId       string
	Name        string
	WorkspaceId string
	Active      bool
	Seq         int
}

// resolveTabTarget is the shared tab resolution used by `block open` and
// `agent launch`: active tab of the current workspace, a brand new tab, an
// explicitly verified tab id, or a tab NAME (case-insensitive, ambiguity
// resolved by preference order, see resolveTabTargetByName).
func resolveTabTarget(ctx context.Context, tab string, workspaceId string) (string, error) {
	target, err := resolveTabTargetDetail(ctx, tab, workspaceId)
	return target.TabId, err
}

// resolveTabTargetDetail is resolveTabTarget with the match details the agent
// launch result echoes back as warnings (tab-resolved-by-name / ambiguity).
func resolveTabTargetDetail(ctx context.Context, tab string, workspaceId string) (tabTarget, error) {
	switch tab {
	case "", "active":
		client, err := wstore.DBGetSingleton[*waveobj.Client](ctx)
		if err != nil {
			return tabTarget{}, fmt.Errorf("E_NO_ROUTE: no active window")
		}
		if len(client.WindowIds) == 0 {
			return tabTarget{}, fmt.Errorf("E_NO_ROUTE: no active window")
		}
		win, err := wcore.GetWindow(ctx, client.WindowIds[0])
		if err != nil {
			return tabTarget{}, err
		}
		wsObj, err := wcore.GetWorkspace(ctx, win.WorkspaceId)
		if err != nil {
			return tabTarget{}, err
		}
		if wsObj.ActiveTabId == "" {
			return tabTarget{}, fmt.Errorf("E_NO_ROUTE: no active tab")
		}
		return tabTarget{TabId: wsObj.ActiveTabId}, nil
	case "new":
		wsId := workspaceId
		if wsId == "" {
			client, err := wstore.DBGetSingleton[*waveobj.Client](ctx)
			if err != nil || len(client.WindowIds) == 0 {
				return tabTarget{}, fmt.Errorf("E_NO_ROUTE: no active window for --tab new")
			}
			win, err := wcore.GetWindow(ctx, client.WindowIds[0])
			if err != nil {
				return tabTarget{}, err
			}
			wsId = win.WorkspaceId
		}
		newTabId, err := wcore.CreateTab(ctx, wsId, "", true, false)
		if err != nil {
			return tabTarget{}, err
		}
		return tabTarget{TabId: newTabId}, nil
	default:
		// Tab ids win over names: a value that is an existing tab id keeps its
		// exact-match semantics untouched.
		trimmed := strings.TrimSpace(tab)
		if _, err := wstore.DBMustGet[*waveobj.Tab](ctx, trimmed); err == nil {
			return tabTarget{TabId: trimmed}, nil
		}
		return resolveTabTargetByName(ctx, trimmed)
	}
}

// resolveTabTargetByName resolves a --tab value that is not active/new/<tabid>
// against tab NAMES (case-insensitive). The candidate set is the same data
// `wsh tab list` reports (workspace TabIds -> Tab.Name), just read directly
// from the store instead of an RPC roundtrip. Ambiguity (same name in several
// tabs) is resolved by preference order and reported back in the target so the
// caller can warn.
func resolveTabTargetByName(ctx context.Context, name string) (tabTarget, error) {
	cands, currentWorkspaceId, err := collectTabNameCandidates(ctx)
	if err != nil {
		// A store failure is an internal error, not a miss: keep it distinguishable
		// from E_NOT_FOUND so callers (and tests) can tell them apart.
		return tabTarget{}, fmt.Errorf("tab name resolution failed: %w", err)
	}
	if strings.TrimSpace(name) == "" {
		return tabTarget{}, tabNameNotFoundError(name, cands)
	}
	ordered := orderTabNameCandidates(cands, currentWorkspaceId)
	chosen, others, ok := pickTabByName(ordered, name)
	if !ok {
		return tabTarget{}, tabNameNotFoundError(name, ordered)
	}
	var otherIds []string
	for _, other := range others {
		otherIds = append(otherIds, other.TabId)
	}
	return tabTarget{TabId: chosen.TabId, MatchedName: chosen.Name, AmbiguousTabIds: otherIds}, nil
}

// collectTabNameCandidates reads every tab of every workspace, plus the id of
// the current workspace (the active window's workspace) that drives
// preference ordering.
func collectTabNameCandidates(ctx context.Context) ([]tabNameCandidate, string, error) {
	currentWsId := ""
	if client, err := wstore.DBGetSingleton[*waveobj.Client](ctx); err == nil && len(client.WindowIds) > 0 {
		if win, werr := wcore.GetWindow(ctx, client.WindowIds[0]); werr == nil {
			currentWsId = win.WorkspaceId
		}
	}
	workspaces, err := wstore.DBGetAllObjsByType[*waveobj.Workspace](ctx, waveobj.OType_Workspace)
	if err != nil {
		return nil, currentWsId, err
	}
	var cands []tabNameCandidate
	for _, wsObj := range workspaces {
		for seq, tabId := range wsObj.TabIds {
			tabObj, terr := wstore.DBMustGet[*waveobj.Tab](ctx, tabId)
			if terr != nil || tabObj == nil {
				continue
			}
			cands = append(cands, tabNameCandidate{
				TabId:       tabId,
				Name:        tabObj.Name,
				WorkspaceId: wsObj.OID,
				Active:      tabId == wsObj.ActiveTabId,
				Seq:         seq,
			})
		}
	}
	return cands, currentWsId, nil
}

// orderTabNameCandidates arranges tabs in --tab-name preference order:
//  1. the current workspace's active tab ("最近活跃" is exactly the active tab;
//     tabs carry no other recency data)
//  2. the current workspace's remaining tabs, newest first (TabIds appends on
//     create, so a higher Seq is newer)
//  3. other workspaces, each under the same active-then-newest rule, workspace
//     id order for determinism
func orderTabNameCandidates(cands []tabNameCandidate, currentWorkspaceId string) []tabNameCandidate {
	out := append([]tabNameCandidate(nil), cands...)
	sort.SliceStable(out, func(i, j int) bool {
		a, b := out[i], out[j]
		aCurrent, bCurrent := a.WorkspaceId == currentWorkspaceId, b.WorkspaceId == currentWorkspaceId
		if aCurrent != bCurrent {
			return aCurrent
		}
		if a.Active != b.Active {
			return a.Active
		}
		if a.Seq != b.Seq {
			return a.Seq > b.Seq
		}
		if a.WorkspaceId != b.WorkspaceId {
			return a.WorkspaceId < b.WorkspaceId
		}
		return a.TabId < b.TabId
	})
	return out
}

// pickTabByName returns the first case-insensitive name match in the given
// (preference-ordered) candidate list, plus the other tabs sharing the name so
// the caller can report ambiguity.
func pickTabByName(ordered []tabNameCandidate, name string) (chosen tabNameCandidate, others []tabNameCandidate, ok bool) {
	query := strings.TrimSpace(name)
	if query == "" {
		return chosen, nil, false
	}
	for _, cand := range ordered {
		if strings.TrimSpace(cand.Name) == "" {
			continue
		}
		if !strings.EqualFold(strings.TrimSpace(cand.Name), query) {
			continue
		}
		if !ok {
			chosen, ok = cand, true
			continue
		}
		others = append(others, cand)
	}
	return chosen, others, ok
}

// tabNameNotFoundError keeps the historical E_NOT_FOUND tab error and adds the
// available tab names (bounded) so a wrong --tab value is self-diagnosing.
func tabNameNotFoundError(name string, cands []tabNameCandidate) error {
	seen := make(map[string]bool)
	var names []string
	for _, cand := range cands {
		trimmed := strings.TrimSpace(cand.Name)
		if trimmed == "" || seen[trimmed] {
			continue
		}
		seen[trimmed] = true
		names = append(names, fmt.Sprintf("%q", trimmed))
		if len(names) >= maxTabNameCandidates {
			break
		}
	}
	if len(names) == 0 {
		return fmt.Errorf("E_NOT_FOUND: tab %q not found", name)
	}
	return fmt.Errorf("E_NOT_FOUND: tab %q not found; available tab names: %s", name, strings.Join(names, ", "))
}

// tabResolutionWarnings turns a tab resolution into result warnings: name
// matches (and name ambiguity) must be visible to the caller because the tab id
// in the result is then the launcher's pick, not the caller's spelling.
func tabResolutionWarnings(target tabTarget) []string {
	if target.MatchedName == "" {
		return nil
	}
	warn := fmt.Sprintf("tab-resolved-by-name: %q -> %s", target.MatchedName, target.TabId)
	if len(target.AmbiguousTabIds) > 0 {
		warn += fmt.Sprintf(" (ambiguous: %d other tab(s) share that name: %s)", len(target.AmbiguousTabIds), strings.Join(target.AmbiguousTabIds, ", "))
	}
	return []string{warn}
}

// waitForLayoutApplied polls until the frontend has consumed the layout action.
// `db-only` is deliberately not a success state: the row exists as soon as the
// backend writes it, long before the block is on screen.
func waitForLayoutApplied(ctx context.Context, tabId string, blockId string, waitMs int, warnings []string) (syncState string, waitedMs int, outWarnings []string) {
	if waitMs <= 0 {
		waitMs = 5000
	}
	start := time.Now()
	deadline := start.Add(time.Duration(waitMs) * time.Millisecond)
	for time.Now().Before(deadline) {
		if wcore.LayoutAppliedToFrontend(ctx, tabId, blockId) {
			return BlockSyncStateLayoutApplied, int(time.Since(start).Milliseconds()), warnings
		}
		time.Sleep(100 * time.Millisecond)
	}
	return BlockSyncStateLayoutQueued, int(time.Since(start).Milliseconds()), append(warnings, "layout-not-applied")
}
