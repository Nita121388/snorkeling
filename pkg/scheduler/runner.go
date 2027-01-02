// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package scheduler

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentcatalog"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

type TaskRunner interface {
	RunTask(task *wconfig.ScheduledTaskType) *RunResult
}

// Run statuses. LastRunStatus on the persisted task may additionally carry
// "missed-run" set by the startup catch-up pass (catchup.go).
const (
	RunStatusSuccess   = "success"
	RunStatusError     = "error"
	RunStatusTimeout   = "timeout"
	RunStatusCancelled = "cancelled"
	// RunStatusSkipped marks a send-mode run that was refused because the same
	// task's previous run was still in flight. It is recorded like any other
	// run (RunStore + task meta) so `scheduledtask run` / `list` show it, but
	// it never queues: high-frequency (5m) polling must not pile up.
	RunStatusSkipped = "skipped"

	// Trigger sources persisted on ScheduledTaskRunRecord.Trigger.
	TriggerSchedule = "schedule"
	TriggerManual   = "manual"
	TriggerCatchup  = "catchup"
)

// TriggeredTaskRunner is an optional extension of TaskRunner that records how
// a run was initiated (schedule / manual / catchup).
type TriggeredTaskRunner interface {
	RunTaskWithTrigger(task *wconfig.ScheduledTaskType, trigger string) *RunResult
}

func runTaskWithTrigger(runner TaskRunner, task *wconfig.ScheduledTaskType, trigger string) *RunResult {
	if runner == nil {
		return nil
	}
	if tr, ok := runner.(TriggeredTaskRunner); ok {
		return tr.RunTaskWithTrigger(task, trigger)
	}
	return runner.RunTask(task)
}

type RunResult struct {
	TaskId     string
	Status     string // success / error / timeout / cancelled / skipped
	Error      string
	DurationMs int64
	Output     string
	// Mode is the normalized task execution mode (headless / block / send).
	Mode string
	// Trigger records how this run started (schedule / manual / catchup).
	Trigger string
	// OutputPath is the log file for headless runs
	// (~/.snorkeling/scheduledtask-runs/<taskid|adhoc>-<ts>.log or
	// ~/.snorkeling/agent-runs/<runId>.jsonl). Empty for block/send modes.
	OutputPath string
	// RunId is the pkg/agentrun run identifier when executed via agentrun.
	RunId string
	// BlockId is the created or target block id for block/send modes.
	BlockId string
	// ExitCode is the agent CLI process exit code; 0 on success, -1 unset.
	ExitCode int
}

// headlessArgs returns the one-shot/print flag for a given agent binary, when known.
// Unknown agents default to running with the prompt passed as an argument.
//
// This is the SINGLE parameter table for one-shot headless runs: the scheduled
// task runner, `wsh agent launch --headless` and any future surface all build
// argv from it, so the argument mapping cannot drift between surfaces.
func HeadlessArgs(task *wconfig.ScheduledTaskType, profile agentcatalog.ProfileInfo) []string {
	agent := task.AgentProfile
	if profile.Cmd != "" {
		agent = profile.Cmd
	}
	var argv []string
	if len(profile.Args) > 0 {
		argv = append(argv, profile.Args...)
	}
	switch agent {
	case "pi":
		argv = append(argv, "--no-extensions")
	case "codex":
		argv = append(argv, "exec", "--skip-git-repo-check")
	case "claude":
		argv = append(argv, "-p")
	case "gemini":
		argv = append(argv, "-p")
	case "opencode":
		argv = append(argv, "run")
	default:
		if len(argv) == 0 {
			argv = append(argv, "-p")
		}
	}
	return argv
}

// CanonicalizeModelArg expands a bare model id into provider/id using the
// single launch-path mapping (wshserver.canonicalizeModelArg, wired by
// InitScheduledTasks). It exists because pi refuses a bare id that is
// authenticated under several providers ("ambiguous across providers"), and
// the catalog already knows which provider the entry belongs to. The default
// is identity so the package stays testable without wshserver.
var CanonicalizeModelArg = func(profile agentcatalog.ProfileInfo, model string) string {
	return model
}

// HeadlessEnvProvider optionally mints per-run environment variables (such as
// SNORKELING_AGENT_TOKEN_FILE scoped to observe+data) and a cleanup callback
// invoked when the headless subprocess exits. Wired by wshserver.InitScheduledTasks.
var HeadlessEnvProvider func(label string) (env []string, cleanup func())

// DefaultTaskRunner runs a scheduled task either headlessly (invoking the
// agent CLI once, capturing output into a log file) or by creating an agent
// block (Mode=block), and records the outcome.
type DefaultTaskRunner struct {
	Store      *RunStore
	UpdateMeta func(taskID string, status string, durationMs int64, errMsg string)
	// LaunchBlock is how Mode=block tasks create the agent block and deliver
	// the prompt. It is injected by wshserver.InitScheduledTasks so the runner
	// does not depend on the RPC layer; nil means block mode is unavailable.
	LaunchBlock func(task *wconfig.ScheduledTaskType) error
	// LaunchBlockWithID is preferred over LaunchBlock when set, returning the
	// created block id so it can be recorded in run history.
	LaunchBlockWithID func(task *wconfig.ScheduledTaskType) (string, error)
	// SendToBlock is how Mode=send tasks deliver the prompt into an EXISTING
	// agent block (resolver + AgentSendCommand, injected by wshserver). It
	// returns the resolved target block id for the run record. nil means send
	// mode is unavailable (scheduler started without wshserver).
	SendToBlock func(task *wconfig.ScheduledTaskType) (string, error)
	// RunHeadlessAgent is the optional headless-orchestration hook (F-1213
	// Pack 4): when set and it returns a non-nil result, headless runs go
	// through pkg/agentrun (live state, interruptible, JSONL log) instead of
	// the one-shot RunHeadlessOnce. Returning nil falls back to
	// RunHeadlessOnce (unsupported harness / no registry entry).
	RunHeadlessAgent func(task *wconfig.ScheduledTaskType) *RunResult
	// inFlightMu guards inFlight, the per-task overlap guard (all modes): the
	// timer fire and the manual `scheduledtask run` both end up in RunTask, so
	// a single map here covers both entry points.
	inFlightMu sync.Mutex
	inFlight   map[string]bool
}

func (r *DefaultTaskRunner) RunTask(task *wconfig.ScheduledTaskType) *RunResult {
	return r.RunTaskWithTrigger(task, TriggerManual)
}

func (r *DefaultTaskRunner) RunTaskWithTrigger(task *wconfig.ScheduledTaskType, trigger string) *RunResult {
	start := time.Now()
	mode := normalizeTaskMode(task)
	if strings.TrimSpace(trigger) == "" {
		trigger = TriggerManual
	}
	res := &RunResult{TaskId: maybeTaskID(task), Status: RunStatusError, Mode: mode, Trigger: trigger, ExitCode: -1}
	defer func() {
		res.DurationMs = time.Since(start).Milliseconds()
		if res.Mode == "" {
			res.Mode = mode
		}
		if res.Trigger == "" {
			res.Trigger = trigger
		}
		if r.Store != nil && task != nil {
			var exitCode *int
			if res.ExitCode >= 0 {
				ec := res.ExitCode
				exitCode = &ec
			}
			r.Store.RecordRunRecord(wconfig.ScheduledTaskRunRecord{
				TaskId:     res.TaskId,
				RunAt:      start.UTC().Format(time.RFC3339),
				Status:     res.Status,
				DurationMs: res.DurationMs,
				Error:      res.Error,
				Output:     res.Output,
				Mode:       res.Mode,
				Trigger:    res.Trigger,
				ExitCode:   exitCode,
				OutputPath: res.OutputPath,
				RunId:      res.RunId,
				BlockId:    res.BlockId,
			})
		}
		if r.UpdateMeta != nil && task != nil {
			r.UpdateMeta(res.TaskId, res.Status, res.DurationMs, res.Error)
		}
	}()

	if task == nil {
		res.Error = "nil task"
		return res
	}
	// Per-task in-flight guard, all modes: a run that outlasts its interval
	// must never spawn an overlapping run of the same task (duplicate agent
	// subprocesses on the same hero files / workdir). Tasks without an id
	// share the "" slot (runSend previously used the same maybeTaskID key).
	if !r.markTaskInFlight(maybeTaskID(task)) {
		res.Status = RunStatusSkipped
		res.Output = "previous run in flight"
		res.Error = "previous run still in flight"
		res.ExitCode = 0
		return res
	}
	defer r.clearTaskInFlight(maybeTaskID(task))
	log.Printf("[scheduler] running task id=%s name=%q agent=%s model=%s mode=%s trigger=%s",
		task.Id, task.Name, task.AgentProfile, task.Model, mode, trigger)

	// Hero derivation happens once, at the execution entry: explicit task
	// values win, then the hero.json declarations, then the current defaults.
	// A missing hero only logs inside ResolveTaskExecution and never blocks
	// the run, and a task without Hero keeps the exact pre-hero behavior.
	if ScheduledTaskHeroEnabled && strings.TrimSpace(task.Hero) != "" {
		exec := ResolveTaskExecution(task)
		task = TaskWithExecution(task, exec)
		log.Printf("[scheduler] task id=%s resolved hero=%q name=%q workdir=%s agent=%s model=%s thinking=%s",
			task.Id, exec.HeroID, exec.HeroName, exec.Workdir, exec.AgentProfile, exec.Model, exec.Thinking)
	}

	switch mode {
	case "headless":
		// Headless orchestration hook first: a non-nil result means the task
		// ran through pkg/agentrun; nil falls back to the one-shot exec.
		if r.RunHeadlessAgent != nil {
			if hooked := r.RunHeadlessAgent(task); hooked != nil {
				res = hooked
				break
			}
		}
		res = RunHeadlessOnce(task, task.Id)
	case "block":
		res = r.runBlock(task)
	case "send":
		res = r.runSend(task)
	default:
		res.Error = fmt.Sprintf("E_USAGE: unknown task mode %q (want headless, block or send)", task.Mode)
	}
	return res
}

func normalizeTaskMode(task *wconfig.ScheduledTaskType) string {
	if task == nil {
		return "headless"
	}
	m := strings.ToLower(strings.TrimSpace(task.Mode))
	if m == "" {
		return "headless"
	}
	return m
}

// LiveBlockInfo is the minimal block fact the send-mode target resolver needs.
// wshserver builds the list from the block store (all live term-view blocks,
// agent or plain) so pkg/scheduler stays decoupled from wstore, mirroring how
// LaunchBlock/SendToBlock are injected.
type LiveBlockInfo struct {
	BlockId  string
	TabId    string
	View     string // "term" for agent TUI blocks (the only sendable view)
	Title    string // display title for candidate listings
	HeroId   string // block meta "hero"; empty = not hero-bound
	HeroName string // block meta "hero:name"
	IsAgent  bool   // agent:provider / agent:sessionid / hero meta present
}

// ResolveSendTarget resolves the target block for a Mode=send task. Pure
// function over the live block list so every resolution rule is unit-testable:
//
//  1. task.Block (explicit block id) wins; the block must exist and be a
//     term-view block. Cross-hero is allowed at this level — pinning by id is
//     an explicit choice; the app layer logs the hero name.
//  2. otherwise task.Tab must be an explicit tab id ("new"/"current"/empty
//     are refused: send mode never creates a block nor guesses the tab) and
//     task.Hero selects the hero-meta-matching agent block in it;
//  3. a tab with exactly one agent block also matches (reason logged).
//
// Anything ambiguous errors with E_NOT_FOUND listing the candidates instead of
// guessing; a missing target errors E_NOT_FOUND, never a silent relaunch.
func ResolveSendTarget(task *wconfig.ScheduledTaskType, blocks []LiveBlockInfo) (LiveBlockInfo, string, error) {
	if task == nil {
		return LiveBlockInfo{}, "", fmt.Errorf("E_USAGE: nil task")
	}
	if blockId := strings.TrimSpace(task.Block); blockId != "" {
		for _, b := range blocks {
			if b.BlockId == blockId {
				if b.View != "term" {
					return LiveBlockInfo{}, "", fmt.Errorf("E_NOT_FOUND: block %q is view %q, not a term block", blockId, b.View)
				}
				return b, fmt.Sprintf("explicit block %s", blockId), nil
			}
		}
		return LiveBlockInfo{}, "", fmt.Errorf("E_NOT_FOUND: target block %q not found among %d live blocks (closed or deleted?)", blockId, len(blocks))
	}
	tab := strings.TrimSpace(task.Tab)
	hero := strings.TrimSpace(task.Hero)
	if tab == "" {
		return LiveBlockInfo{}, "", fmt.Errorf("E_USAGE: send mode needs a target: --block <blockid>, or --tab <tabid> with --hero")
	}
	if tab == "new" {
		return LiveBlockInfo{}, "", fmt.Errorf("E_USAGE: --tab new is not compatible with send mode (send never creates a block)")
	}
	if tab == "current" {
		return LiveBlockInfo{}, "", fmt.Errorf("E_USAGE: send mode needs an explicit --tab <tabid> (\"current\" could send to any tab's block)")
	}
	var candidates []LiveBlockInfo
	for _, b := range blocks {
		if b.TabId == tab && b.IsAgent && b.View == "term" {
			candidates = append(candidates, b)
		}
	}
	if len(candidates) == 0 {
		return LiveBlockInfo{}, "", fmt.Errorf("E_NOT_FOUND: no agent block found in tab %q", tab)
	}
	if hero != "" {
		var heroMatches []LiveBlockInfo
		for _, b := range candidates {
			if b.HeroId == hero {
				heroMatches = append(heroMatches, b)
			}
		}
		if len(heroMatches) == 1 {
			return heroMatches[0], fmt.Sprintf("tab %s hero %s", tab, hero), nil
		}
		if len(heroMatches) == 0 {
			return LiveBlockInfo{}, "", fmt.Errorf("E_NOT_FOUND: no agent block with hero %q in tab %q (found %d agent blocks: %s)", hero, tab, len(candidates), describeCandidates(candidates))
		}
		return LiveBlockInfo{}, "", fmt.Errorf("E_NOT_FOUND: multiple agent blocks with hero %q in tab %q: %s", hero, tab, describeCandidates(heroMatches))
	}
	if len(candidates) == 1 {
		return candidates[0], fmt.Sprintf("single agent block in tab %s", tab), nil
	}
	return LiveBlockInfo{}, "", fmt.Errorf("E_NOT_FOUND: %d agent blocks in tab %q (need --block or --hero): %s", len(candidates), tab, describeCandidates(candidates))
}

// describeCandidates renders blockid + title pairs for E_NOT_FOUND listings.
func describeCandidates(blocks []LiveBlockInfo) string {
	parts := make([]string, 0, len(blocks))
	for _, b := range blocks {
		if b.Title == "" {
			parts = append(parts, b.BlockId)
		} else {
			parts = append(parts, fmt.Sprintf("%s (%s)", b.BlockId, b.Title))
		}
	}
	return strings.Join(parts, ", ")
}

// ValidateSendTargetSpec is the single create/update gate for Mode=send: the
// destination must be named up front (an explicit block id, or an explicit tab
// id plus a hero) because send never creates a block and never guesses a tab.
// The wsh CLI and the MCP tool both call this function so the two surfaces
// cannot drift (same rule as the headless args table).
func ValidateSendTargetSpec(task *wconfig.ScheduledTaskType) error {
	if task == nil {
		return fmt.Errorf("E_USAGE: nil task")
	}
	if strings.ToLower(strings.TrimSpace(task.Mode)) != "send" {
		return nil
	}
	if strings.TrimSpace(task.Block) != "" {
		return nil
	}
	tab := strings.TrimSpace(task.Tab)
	hero := strings.TrimSpace(task.Hero)
	if tab == "new" {
		return fmt.Errorf("E_USAGE: tab \"new\" is not compatible with mode \"send\" (send delivers into an existing block, it never creates one)")
	}
	if tab == "" || tab == "current" {
		return fmt.Errorf("E_USAGE: mode \"send\" requires block <blockid>, or tab <tabid> with hero <hero id>")
	}
	if hero == "" {
		return fmt.Errorf("E_USAGE: mode \"send\" with tab requires hero <hero id> (a tab id alone cannot pick between several agent blocks)")
	}
	return nil
}

// runSend executes a Mode=send task: deliver the prompt into an existing
// agent block through the injected SendToBlock (never create a block). The
// per-task in-flight guard now lives in RunTaskWithTrigger (all modes); runSend
// itself no longer claims the slot.
func (r *DefaultTaskRunner) runSend(task *wconfig.ScheduledTaskType) *RunResult {
	res := &RunResult{TaskId: maybeTaskID(task), Status: RunStatusError, ExitCode: -1}
	if r.SendToBlock == nil {
		res.Error = "send executor not configured (scheduler started without wshserver)"
		return res
	}
	blockId, err := r.SendToBlock(task)
	res.BlockId = blockId
	if err != nil {
		res.Error = err.Error()
		return res
	}
	res.Status = RunStatusSuccess
	res.ExitCode = 0
	res.Output = fmt.Sprintf("sent to block %s", blockId)
	return res
}

// markTaskInFlight claims the per-task run slot (all modes); false means a
// previous run is still going and this run must be skipped (not queued).
func (r *DefaultTaskRunner) markTaskInFlight(taskId string) bool {
	r.inFlightMu.Lock()
	defer r.inFlightMu.Unlock()
	if r.inFlight == nil {
		r.inFlight = make(map[string]bool)
	}
	if r.inFlight[taskId] {
		return false
	}
	r.inFlight[taskId] = true
	return true
}

// clearTaskInFlight releases the run slot claimed by markTaskInFlight.
func (r *DefaultTaskRunner) clearTaskInFlight(taskId string) {
	r.inFlightMu.Lock()
	defer r.inFlightMu.Unlock()
	delete(r.inFlight, taskId)
}

// runBlock executes a Mode=block task: create the agent block (validating
// profile/model first, so a failure never leaves a half-initialized block)
// and deliver the prompt through its TUI.
func (r *DefaultTaskRunner) runBlock(task *wconfig.ScheduledTaskType) *RunResult {
	res := &RunResult{TaskId: maybeTaskID(task), Status: RunStatusError, ExitCode: -1}
	if r.LaunchBlockWithID != nil {
		blockId, err := r.LaunchBlockWithID(task)
		res.BlockId = blockId
		if err != nil {
			res.Error = err.Error()
			return res
		}
		res.Status = RunStatusSuccess
		res.ExitCode = 0
		if blockId != "" {
			res.Output = fmt.Sprintf("agent block %s created and prompt delivered", blockId)
		} else {
			res.Output = "agent block created and prompt delivered"
		}
		return res
	}
	if r.LaunchBlock == nil {
		res.Error = "block launcher not configured (scheduler started without wshserver)"
		return res
	}
	if err := r.LaunchBlock(task); err != nil {
		res.Error = err.Error()
		return res
	}
	res.Status = RunStatusSuccess
	res.ExitCode = 0
	res.Output = "agent block created and prompt delivered"
	return res
}

// RunHeadlessOnce executes the agent CLI exactly once with the shared
// HeadlessArgs table and writes the combined output to
// ~/.snorkeling/scheduledtask-runs/<label>-<ts>.log. It is used both by
// scheduled tasks (label = task id) and by `wsh agent launch --headless`
// (label = "adhoc"); it never records into the store nor updates task meta.
func RunHeadlessOnce(task *wconfig.ScheduledTaskType, label string) *RunResult {
	start := time.Now()
	res := &RunResult{TaskId: maybeTaskID(task), Status: RunStatusError, ExitCode: -1}
	defer func() {
		res.DurationMs = time.Since(start).Milliseconds()
	}()
	if task == nil {
		res.Error = "nil task"
		return res
	}
	log.Printf("[scheduler] headless run task id=%s label=%s agent=%s model=%s", task.Id, label, task.AgentProfile, task.Model)

	profile := agentcatalog.Resolve(task.AgentProfile)
	model := resolveTaskModel(task, profile)
	model = CanonicalizeModelArg(profile, model)
	var cmdBin string
	if task.AgentCmd != nil && *task.AgentCmd != "" {
		cmdBin = *task.AgentCmd
	} else {
		cmdBin = profile.Cmd
	}
	argv := HeadlessArgs(task, profile)
	if model != "" && profile.ModelFlag != "" {
		argv = append(argv, profile.ModelFlag, model)
	}
	if task.Prompt != "" {
		argv = append(argv, task.Prompt)
	}
	if task.SystemPrompt != nil && *task.SystemPrompt != "" {
		argv = append(argv, *task.SystemPrompt)
	}

	ctx, cancel := context.WithTimeout(context.Background(), taskTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, cmdBin, argv...)
	if task.Workdir != "" {
		cmd.Dir = expandHome(task.Workdir)
	}
	cmd.Env = os.Environ()
	if HeadlessEnvProvider != nil {
		if extraEnv, cleanup := HeadlessEnvProvider(label); len(extraEnv) > 0 || cleanup != nil {
			if cleanup != nil {
				defer cleanup()
			}
			cmd.Env = mergeEnvSlice(cmd.Env, extraEnv)
		}
	}
	out, err := cmd.CombinedOutput()
	res.Output = string(out)
	if ctx.Err() == context.DeadlineExceeded {
		res.Status = RunStatusTimeout
		res.Error = "task timed out after 30m"
	} else if err != nil {
		res.Error = err.Error()
		if _, missing := err.(*exec.Error); missing {
			res.Error = "unable to launch agent binary: " + res.Error
		}
		if ee, ok := err.(*exec.ExitError); ok {
			res.ExitCode = ee.ExitCode()
		}
	} else {
		res.Status = RunStatusSuccess
		res.ExitCode = 0
	}
	if path, werr := writeRunLog(label, res.Output); werr != nil {
		log.Printf("[scheduler] warning: could not write run log: %v", werr)
	} else {
		res.OutputPath = path
	}
	return res
}

// taskTimeout bounds every headless exec (30 minutes), matching the original runner.
const taskTimeout = 30 * time.Minute

// writeRunLog writes the run output to <snorkeling home>/scheduledtask-runs/<label>-<ts>.log
// (wavebase.SnorkelingHome(): WAVETERM_SNORKELING_HOME > ~/.snorkeling). The
// timestamp has millisecond precision and the file is created with O_EXCL,
// so two runs of the same task within the same second (or the same
// millisecond) never overwrite each other's log.
func writeRunLog(label string, output string) (string, error) {
	logDir := filepath.Join(wavebase.SnorkelingHome(), "scheduledtask-runs")
	if err := os.MkdirAll(logDir, 0700); err != nil {
		return "", err
	}
	label = strings.TrimSpace(label)
	if label == "" {
		label = "adhoc"
	}
	label = fileSafeName(label)
	base := fmt.Sprintf("%s-%s", label, time.Now().Format("20060102-150405.000"))
	for i := 1; ; i++ {
		name := base + ".log"
		if i > 1 {
			name = fmt.Sprintf("%s-%d.log", base, i)
		}
		path := filepath.Join(logDir, name)
		// O_EXCL: a same-second (or same-ms) run must never overwrite an
		// existing log — retry with an incrementing suffix instead.
		f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err == nil {
			_, werr := f.WriteString(output)
			cerr := f.Close()
			if werr != nil {
				return "", werr
			}
			if cerr != nil {
				return "", cerr
			}
			return path, nil
		}
		if !os.IsExist(err) {
			return "", err
		}
	}
}

// fileSafeName keeps a task id usable as a log filename (ids are uuids in
// practice; this is a belt-and-suspenders guard against odd ids).
func fileSafeName(s string) string {
	safe := make([]rune, 0, len(s))
	for _, c := range s {
		switch {
		case c >= 'a' && c <= 'z', c >= 'A' && c <= 'Z', c >= '0' && c <= '9', c == '-', c == '_', c == '.':
			safe = append(safe, c)
		default:
			safe = append(safe, '_')
		}
	}
	if len(safe) == 0 {
		return "adhoc"
	}
	return string(safe)
}

func maybeTaskID(task *wconfig.ScheduledTaskType) string {
	if task == nil {
		return ""
	}
	return task.Id
}

func mergeEnvSlice(base, extra []string) []string {
	if len(extra) == 0 {
		return base
	}
	out := append([]string(nil), base...)
	idx := make(map[string]int, len(out))
	for i, kv := range out {
		if k, _, ok := strings.Cut(kv, "="); ok {
			idx[strings.ToUpper(k)] = i
		}
	}
	for _, kv := range extra {
		k, _, ok := strings.Cut(kv, "=")
		if !ok || strings.TrimSpace(k) == "" {
			continue
		}
		uk := strings.ToUpper(k)
		if pos, exists := idx[uk]; exists {
			out[pos] = kv
		} else {
			idx[uk] = len(out)
			out = append(out, kv)
		}
	}
	return out
}

func expandHome(p string) string {
	if p == "~" {
		if h, err := os.UserHomeDir(); err == nil {
			return h
		}
	}
	if strings.HasPrefix(p, "~/") {
		if h, err := os.UserHomeDir(); err == nil {
			return h + p[1:]
		}
	}
	return p
}

// resolveTaskModel returns the model to pass to the agent. An explicit task model
// always wins; an empty one falls back to the catalog default. A model that is not
// in the catalog is still used (only a warning is logged) so new models are not
// blocked by a stale catalog.
func resolveTaskModel(task *wconfig.ScheduledTaskType, profile agentcatalog.ProfileInfo) string {
	if task.Model != "" {
		if !modelInCatalog(profile, task.Model) {
			log.Printf("[scheduler] warning: task id=%s model %q is not in agent %q catalog", task.Id, task.Model, task.AgentProfile)
		}
		return task.Model
	}
	return profile.DefaultModel
}

func modelInCatalog(profile agentcatalog.ProfileInfo, model string) bool {
	for _, m := range profile.Models {
		if m.Id == model {
			return true
		}
	}
	return false
}
