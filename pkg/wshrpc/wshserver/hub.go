// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/commontextstore"
	"github.com/wavetermdev/waveterm/pkg/hero"
	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// hubManagerFn is the manager indirection. Production resolves mounted sources
// from wconfig (CommonText read-only + Hero Memory + configured external
// Markdown files); tests swap it to verify the RPC surface offline.
var (
	hubManagerFn           = buildDefaultHubManager
	hubProposalStoreFn     = func() *hub.ProposalStore { return hub.DefaultProposalStore() }
	hubViewStoreFn         = func() *hub.ViewStore { return hub.DefaultViewStore() }
	defaultHubTrigger      = hub.NewTriggerDispatcher(hub.DefaultTriggerCooldown, nil)
	hubTriggerDispatcherFn = func() *hub.TriggerDispatcher { return defaultHubTrigger }
	// hubLoopRunnerFn is the loop engine CLI runner seam; production spawns
	// node, tests swap in an offline fake to assert exact argv.
	hubLoopRunnerFn = func(loopBin string) hub.LoopRunner { return hub.NewExecLoopRunner(loopBin) }
	// hubViewsConfigFn is the settings read seam for HubViewsCommand;
	// production reads the config watcher singleton, tests swap in a fixture
	// so the RPC surface stays testable offline.
	hubViewsConfigFn = func() []wconfig.HubViewConfigType {
		return wconfig.GetWatcher().GetFullConfig().Settings.HubViews
	}
	// hubActCallerIsAgentFn is the agent-caller seam for HubActCommand's
	// human-gate guard: a real agent caller carries a router handler context
	// that package tests cannot construct (RpcResponseHandler fields are
	// private), so tests pin the guard through this seam
	// (agentStatusConfirmsSubmitFn precedent).
	hubActCallerIsAgentFn = callerIsAgent
)

func hubManager() (*hub.Manager, error) {
	return hubManagerFn()
}

type commonTextStoreBridge struct{}

func (b *commonTextStoreBridge) ListCards(ctx context.Context) ([]hub.CommonTextCard, error) {
	items, err := commontextstore.List(ctx, commontextstore.ListOptions{IncludePending: true})
	if err != nil {
		return nil, err
	}
	out := make([]hub.CommonTextCard, 0, len(items))
	for _, item := range items {
		var kind, name string
		if item.CreatedBy != nil {
			kind = item.CreatedBy.Kind
			name = item.CreatedBy.Name
		}
		out = append(out, hub.CommonTextCard{
			ID:            item.Id,
			Title:         item.Title,
			Text:          item.Text,
			Tags:          append([]string(nil), item.Tags...),
			PendingReview: item.PendingReview,
			CreatedByKind: kind,
			CreatedByName: name,
			UpdatedAt:     int64(item.UpdatedAt),
			Rev:           item.Rev,
		})
	}
	return out, nil
}

// ApprovePending / RejectPending keep the PendingReview one-way invariant in
// pkg/commontextstore intact: RPC/backend paths never clear PendingReview.
func (b *commonTextStoreBridge) ApprovePending(_ context.Context, _ string) error {
	return fmt.Errorf("commontext pending cards must be approved from the desktop UI")
}

func (b *commonTextStoreBridge) RejectPending(_ context.Context, _ string) error {
	return fmt.Errorf("commontext pending cards must be dismissed from the desktop UI")
}

func expandHubSourcePath(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "~" || strings.HasPrefix(trimmed, "~/") || strings.HasPrefix(trimmed, "~\\") {
		if home, err := os.UserHomeDir(); err == nil && home != "" {
			if trimmed == "~" {
				return home
			}
			return filepath.Join(home, trimmed[2:])
		}
	}
	return trimmed
}

func resolveHubHeroRoot(settings wconfig.SettingsType) string {
	if envRoot := strings.TrimSpace(os.Getenv("HERO_ROOT")); envRoot != "" {
		return envRoot
	}
	if cfgRoot := strings.TrimSpace(settings.HeroRootDir); cfgRoot != "" {
		return expandHubSourcePath(cfgRoot)
	}
	if resolved, err := hero.ResolveRoot(""); err == nil {
		return resolved
	}
	return ""
}

func applyApprovedMountToConfig(_ context.Context, m hub.MountSourceSpec) error {
	cfg := wconfig.GetWatcher().GetFullConfig()
	existing := cfg.Settings.HubSources
	next := make([]wconfig.HubSourceConfigType, 0, len(existing)+1)
	replaced := false
	entry := wconfig.HubSourceConfigType{
		ID:      m.ID,
		Name:    m.Name,
		Kind:    m.Kind,
		Project: m.Project,
		Path:    m.Path,
	}
	for _, s := range existing {
		if s.ID == m.ID {
			next = append(next, entry)
			replaced = true
		} else {
			next = append(next, s)
		}
	}
	if !replaced {
		next = append(next, entry)
	}
	return wconfig.SetBaseConfigValue(waveobj.MetaMapType{
		wconfig.ConfigKey_HubSources: next,
	})
}

// applyApprovedViewToConfig is the onApproveView hook for view_mount proposals:
// upserts the approved view into settings hub:views by id.
func applyApprovedViewToConfig(_ context.Context, v hub.MountViewSpec) error {
	cfg := wconfig.GetWatcher().GetFullConfig()
	existing := cfg.Settings.HubViews
	next := make([]wconfig.HubViewConfigType, 0, len(existing)+1)
	var filter map[string]string
	if len(v.Filter) > 0 {
		filter = make(map[string]string, len(v.Filter))
		for k, val := range v.Filter {
			filter[k] = val
		}
	}
	entry := wconfig.HubViewConfigType{
		ID:      v.ID,
		Title:   v.Title,
		Icon:    v.Icon,
		Layout:  v.Layout,
		Project: v.Project,
		Filter:  filter,
		Order:   v.Order,
		Pinned:  v.Pinned,
	}
	replaced := false
	for _, s := range existing {
		if s.ID == v.ID {
			next = append(next, entry)
			replaced = true
		} else {
			next = append(next, s)
		}
	}
	if !replaced {
		next = append(next, entry)
	}
	return wconfig.SetBaseConfigValue(waveobj.MetaMapType{
		wconfig.ConfigKey_HubViews: next,
	})
}

func buildDefaultHubManager() (*hub.Manager, error) {
	cfg := wconfig.GetWatcher().GetFullConfig()
	return buildHubManagerWithAudit(cfg, hub.DefaultAuditPath())
}

// buildHubManagerWithAudit resolves every mounted hub source from settings.
// It is split from buildDefaultHubManager so tests can inject a full config and
// a temp audit path without touching the watcher singleton or ~/.snorkeling.
func buildHubManagerWithAudit(cfg wconfig.FullConfigType, auditPath string) (*hub.Manager, error) {
	adapters := []hub.SourceAdapter{
		hub.NewCommonTextBridge(&commonTextStoreBridge{}),
		// G8 sedimentation approver: the confirmed approve path appends the
		// spec patch into the repo's .trellis/spec (with its own traversal
		// guard) — never the propose path.
		hub.NewProposalAdapter(hubProposalStoreFn(), applyApprovedMountToConfig).
			WithViewApprover(applyApprovedViewToConfig).
			WithSedimentApprover(hub.ApproveSedimentToDisk),
		// Pack P6a: live agent permission requests (chat AskUser events) sync
		// onto the approval board; approve/deny writes back permission/respond.
		hub.NewAskUserAdapter(),
		// Pack P6b hub:views: agent-built data views, approve-before-mount.
		hub.NewViewsAdapter(hubViewStoreFn()),
	}
	if heroRoot := resolveHubHeroRoot(cfg.Settings); heroRoot != "" {
		adapters = append(adapters, hub.NewHeroMemoryAdapter(heroRoot))
	}
	for _, src := range cfg.Settings.HubSources {
		if src.Disabled {
			continue
		}
		id := strings.TrimSpace(src.ID)
		path := expandHubSourcePath(src.Path)
		if id == "" || path == "" {
			continue
		}
		kind := strings.TrimSpace(src.Kind)
		switch kind {
		case "loop-repo":
			// One loop mount = read-only .trellis/ index + loop/ projection with
			// writebacks routed through the engine CLI (single-writer contract).
			trellisAd := hub.NewTrellisAdapter(hub.TrellisSourceConfig{
				ID:       id + "-trellis",
				Name:     strings.TrimSpace(src.Name),
				Project:  src.Project,
				RepoRoot: path,
			})
			loopAd := hub.NewLoopAdapter(hub.LoopSourceConfig{
				ID:          id,
				Name:        src.Name,
				Project:     src.Project,
				RepoRoot:    path,
				LoopBin:     src.LoopBin,
				DefaultHero: src.DefaultHero,
			}, trellisAd, hubLoopRunnerFn(src.LoopBin))
			adapters = append(adapters, trellisAd, loopAd)
		case "trellis-repo":
			adapters = append(adapters, hub.NewTrellisAdapter(hub.TrellisSourceConfig{
				ID:       id,
				Name:     src.Name,
				Project:  src.Project,
				RepoRoot: path,
			}))
		case "", "project-inbox", "project-md":
			adapters = append(adapters, hub.NewProjectMarkdownAdapter(hub.ProjectSourceConfig{
				ID:      id,
				Name:    src.Name,
				Project: src.Project,
				Path:    path,
			}))
		default:
			continue
		}
	}
	return hub.NewManager(auditPath, adapters...), nil
}

// ---------------------------------------------------------------------------
// conversions between pkg/hub types and flat RPC DTOs
// ---------------------------------------------------------------------------

func hubSourceSpecToRPC(s hub.SourceSpec) wshrpc.HubSourceSpec {
	return wshrpc.HubSourceSpec{
		Id:        s.ID,
		Name:      s.Name,
		Short:     s.Short,
		Kind:      s.Kind,
		Ownership: s.Ownership,
		Project:   s.Project,
		Path:      s.Path,
		Parser:    s.Parser,
		Writeback: s.Writeback,
		Count:     s.Count,
	}
}

func hubDiffToRPC(d *hub.WritebackDiff) *wshrpc.HubWritebackDiff {
	if d == nil {
		return nil
	}
	return &wshrpc.HubWritebackDiff{
		File:   d.File,
		Before: d.Before,
		After:  d.After,
	}
}

func hubActionsToRPC(actions []hub.ActionDef) []wshrpc.HubActionDef {
	if len(actions) == 0 {
		return nil
	}
	out := make([]wshrpc.HubActionDef, 0, len(actions))
	for _, a := range actions {
		out = append(out, wshrpc.HubActionDef{
			Key:          a.Key,
			Label:        a.Label,
			Primary:      a.Primary,
			Danger:       a.Danger,
			NextStatus:   a.NextStatus,
			TriggersHero: a.TriggersHero,
		})
	}
	return out
}

func hubEngineeringToRPC(e *hub.EngineeringMeta) *wshrpc.HubEngineeringMeta {
	if e == nil {
		return nil
	}
	var gates map[string]string
	if len(e.Gates) > 0 {
		gates = make(map[string]string, len(e.Gates))
		for k, v := range e.Gates {
			gates[k] = v
		}
	}
	return &wshrpc.HubEngineeringMeta{
		ItemId:        e.ItemID,
		ItemType:      e.ItemType,
		Priority:      e.Priority,
		Severity:      e.Severity,
		Subsystem:     e.Subsystem,
		MappedBy:      e.MappedBy,
		GateState:     e.GateState,
		RunState:      e.RunState,
		ParkReason:    e.ParkReason,
		Gates:         gates,
		Ask:           e.Ask,
		Options:       append([]string(nil), e.Options...),
		Touch:         append([]string(nil), e.Touch...),
		TrellisTask:   e.TrellisTask,
		MatchedSpecs:  append([]string(nil), e.MatchedSpecs...),
		ProveEvidence: e.ProveEvidence,
		PrdDrift:      e.PrdDrift,
		ActiveBlockId: e.ActiveBlockID,
	}
}

func hubRecordToRPC(r hub.Record) wshrpc.HubRecord {
	return wshrpc.HubRecord{
		Id:            r.ID,
		Title:         r.Title,
		Type:          r.Type,
		SourceId:      r.SourceID,
		Project:       r.Project,
		HeroId:        r.HeroID,
		Status:        r.Status,
		Risk:          r.Risk,
		PendingReview: r.PendingReview,
		SourceUri:     r.SourceURI,
		LineHash:      r.LineHash,
		Rev:           r.Rev,
		Summary:       r.Summary,
		Body:          r.Body,
		Diff:          hubDiffToRPC(r.Diff),
		Tags:          append([]string(nil), r.Tags...),
		UpdatedAt:     r.UpdatedAt,
		Actions:       hubActionsToRPC(r.Actions),
		Engineering:   hubEngineeringToRPC(r.Engineering),
	}
}

// ---------------------------------------------------------------------------
// WshServer RPC handlers
// ---------------------------------------------------------------------------

func (ws *WshServer) HubSourcesCommand(ctx context.Context) ([]wshrpc.HubSourceSpec, error) {
	mgr, err := hubManager()
	if err != nil {
		return nil, err
	}
	specs, err := mgr.Sources(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]wshrpc.HubSourceSpec, 0, len(specs))
	for _, s := range specs {
		out = append(out, hubSourceSpecToRPC(s))
	}
	return out, nil
}

func (ws *WshServer) HubListCommand(ctx context.Context, data wshrpc.HubListRequest) ([]wshrpc.HubRecord, error) {
	mgr, err := hubManager()
	if err != nil {
		return nil, err
	}
	recs, err := mgr.List(ctx, hub.ListFilter{
		SourceID:    strings.TrimSpace(data.SourceId),
		Project:     strings.TrimSpace(data.Project),
		Type:        strings.TrimSpace(data.Type),
		Status:      strings.TrimSpace(data.Status),
		HeroID:      strings.TrimSpace(data.HeroId),
		PendingOnly: data.PendingOnly,
		Query:       strings.TrimSpace(data.Query),
	})
	if err != nil {
		return nil, err
	}
	out := make([]wshrpc.HubRecord, 0, len(recs))
	for _, r := range recs {
		out = append(out, hubRecordToRPC(r))
	}
	return out, nil
}

// hubActHumanGateActions are the actionKeys that flip a human gate (G7 accept,
// gate authorize, human decide, ask-user approve). Confirming them is a human
// decision: an external agent token must not do it on its own behalf — that is
// privilege escalation by definition (auth_commands.go requireInApp precedent;
// views.go has the same lock via HubViewReviewCommand). Dry-run previews stay
// agent-usable (agentguide documents "Dry-run by default").
var hubActHumanGateActions = map[string]bool{
	"accept_g7": true,
	"authorize": true,
	"decide":    true,
	"approve":   true,
}

func (ws *WshServer) HubActCommand(ctx context.Context, data wshrpc.HubApplyRequest) (*wshrpc.HubApplyResult, error) {
	if strings.TrimSpace(data.RecordId) == "" {
		return nil, fmt.Errorf("E_USAGE: recordId is required")
	}
	if strings.TrimSpace(data.ActionKey) == "" {
		return nil, fmt.Errorf("E_USAGE: actionKey is required")
	}
	// Human-gate actions must be confirmed from inside the app: an external
	// agent token confirming accept_g7/authorize/decide/approve on its own
	// behalf is privilege escalation by definition.
	if data.Confirm && hubActHumanGateActions[strings.TrimSpace(data.ActionKey)] {
		if hubActCallerIsAgentFn(ctx) {
			return nil, fmt.Errorf("E_FORBIDDEN: agent tokens cannot flip human gates (hubact %s); run this inside the app", data.ActionKey)
		}
	}
	mgr, err := hubManager()
	if err != nil {
		return nil, err
	}
	res, err := mgr.Apply(ctx, hub.ApplyRequest{
		RecordID:     strings.TrimSpace(data.RecordId),
		ActionKey:    strings.TrimSpace(data.ActionKey),
		HeroID:       strings.TrimSpace(data.HeroId),
		EditText:     data.EditText,
		ExpectedHash: strings.TrimSpace(data.ExpectedHash),
		ExpectedRev:  data.ExpectedRev,
		Actor:        strings.TrimSpace(data.Actor),
		Confirm:      data.Confirm,
	})
	if err != nil {
		return nil, err
	}
	rpcRes := &wshrpc.HubApplyResult{
		RecordId:  res.RecordID,
		SourceId:  res.SourceID,
		ActionKey: res.ActionKey,
		DryRun:    res.DryRun,
		Changed:   res.Changed,
		Status:    res.Status,
		SourceUri: res.SourceURI,
		Diff:      hubDiffToRPC(res.Diff),
	}
	if res.ShouldTriggerHero && res.HeroID != "" {
		disp := hubTriggerDispatcherFn()
		outcome, trigErr := disp.Dispatch(ctx, res, func(ctx context.Context, heroID, prompt string, _ *hub.ApplyResult) (string, error) {
			chatState, sendErr := ws.HeroChatSendCommand(ctx, wshrpc.HeroChatSendRequest{
				HeroId:  heroID,
				Message: prompt,
			})
			if sendErr != nil {
				return "", sendErr
			}
			if chatState != nil && chatState.ActiveRun != nil {
				return chatState.ActiveRun.RunId, nil
			}
			return "", nil
		})
		if trigErr != nil {
			rpcRes.TriggerSkipped = "error:" + trigErr.Error()
		} else if outcome.Triggered {
			rpcRes.TriggeredHeroId = outcome.HeroID
			rpcRes.TriggeredRunId = outcome.RunID
		} else if outcome.SkippedBy != "" {
			rpcRes.TriggerSkipped = outcome.SkippedBy
		}
	}
	return rpcRes, nil
}

func (ws *WshServer) HubProposeMountCommand(_ context.Context, data wshrpc.HubProposeMountRequest) (*wshrpc.HubRecord, error) {
	id := strings.TrimSpace(data.Id)
	path := expandHubSourcePath(data.Path)
	if id == "" || path == "" {
		return nil, fmt.Errorf("E_USAGE: id and path are required")
	}
	store := hubProposalStoreFn()
	prop, err := store.ProposeMount(hub.MountSourceSpec{
		ID:      id,
		Name:    strings.TrimSpace(data.Name),
		Kind:    strings.TrimSpace(data.Kind),
		Project: strings.TrimSpace(data.Project),
		Path:    path,
	}, data.Actor, data.HeroId, data.Reason)
	if err != nil {
		return nil, err
	}
	rec := hub.Record{
		ID:        prop.ID,
		Title:     fmt.Sprintf("挂载项目源：%s (%s)", prop.Mount.Name, prop.Mount.Path),
		Type:      hub.TypeSchemaMount,
		SourceID:  hub.ProposalSourceID,
		Project:   prop.Mount.Project,
		HeroID:    prop.HeroID,
		Status:    prop.Status,
		Risk:      hub.RiskMedium,
		SourceURI: prop.Mount.Path,
		Rev:       prop.Rev,
		Summary:   prop.Reason,
		UpdatedAt: prop.UpdatedAt,
	}
	rec.Actions = hub.ActionsFor(rec)
	out := hubRecordToRPC(rec)
	return &out, nil
}

// hubViewConfigToRPC converts a settings-configured view to the flat DTO.
func hubViewConfigToRPC(v wconfig.HubViewConfigType) wshrpc.HubLayoutViewSpec {
	var filter map[string]string
	if len(v.Filter) > 0 {
		filter = make(map[string]string, len(v.Filter))
		for k, val := range v.Filter {
			filter[k] = val
		}
	}
	return wshrpc.HubLayoutViewSpec{
		Id:      v.ID,
		Title:   v.Title,
		Icon:    v.Icon,
		Layout:  v.Layout,
		Project: v.Project,
		Filter:  filter,
		Order:   v.Order,
		Pinned:  v.Pinned,
	}
}

func (ws *WshServer) HubViewsCommand(_ context.Context) ([]wshrpc.HubLayoutViewSpec, error) {
	views := hubViewsConfigFn()
	out := make([]wshrpc.HubLayoutViewSpec, 0, len(views))
	for _, v := range views {
		out = append(out, hubViewConfigToRPC(v))
	}
	// Deterministic order: by declared order first, then id.
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Order != out[j].Order {
			return out[i].Order < out[j].Order
		}
		return out[i].Id < out[j].Id
	})
	return out, nil
}

func (ws *WshServer) HubProposeViewCommand(_ context.Context, data wshrpc.HubProposeViewRequest) (*wshrpc.HubRecord, error) {
	id := strings.TrimSpace(data.Id)
	title := strings.TrimSpace(data.Title)
	layout := strings.TrimSpace(data.Layout)
	if id == "" || title == "" || layout == "" {
		return nil, fmt.Errorf("E_USAGE: id, title and layout are required")
	}
	store := hubProposalStoreFn()
	var filter map[string]string
	if len(data.Filter) > 0 {
		filter = make(map[string]string, len(data.Filter))
		for k, val := range data.Filter {
			filter[strings.TrimSpace(k)] = strings.TrimSpace(val)
		}
	}
	prop, err := store.ProposeView(hub.MountViewSpec{
		ID:      id,
		Title:   title,
		Icon:    strings.TrimSpace(data.Icon),
		Layout:  layout,
		Project: strings.TrimSpace(data.Project),
		Filter:  filter,
		Order:   data.Order,
		Pinned:  data.Pinned,
	}, data.Actor, data.HeroId, data.Reason)
	if err != nil {
		return nil, err
	}
	rec := hub.Record{
		ID:        prop.ID,
		Title:     fmt.Sprintf("挂载数据视图：%s (%s)", prop.View.Title, prop.View.Layout),
		Type:      hub.TypeViewMount,
		SourceID:  hub.ProposalSourceID,
		Project:   prop.View.Project,
		HeroID:    prop.HeroID,
		Status:    prop.Status,
		Risk:      hub.RiskLow,
		SourceURI: fmt.Sprintf("%s#view:%s", filepath.ToSlash(store.Path()), prop.View.ID),
		Rev:       prop.Rev,
		Summary:   prop.Reason,
		UpdatedAt: prop.UpdatedAt,
	}
	rec.Actions = hub.ActionsFor(rec)
	out := hubRecordToRPC(rec)
	return &out, nil
}

// HubProposeSedimentCommand queues a G8 dual-proposal sedimentation (spec
// patch + CommonText draft) for human approval. Validation (relative path
// inside .trellis/spec/, no traversal, non-empty patch) happens in the
// ProposalStore; zero bytes are written to the spec file here.
func (ws *WshServer) HubProposeSedimentCommand(_ context.Context, data wshrpc.HubProposeSedimentRequest) (*wshrpc.HubRecord, error) {
	id := strings.TrimSpace(data.Id)
	verdict := strings.TrimSpace(data.Verdict)
	specFile := strings.TrimSpace(data.SpecFilePath)
	if id == "" || verdict == "" || specFile == "" {
		return nil, fmt.Errorf("E_USAGE: id, verdict and specFile are required")
	}
	if strings.TrimSpace(data.SpecPatch) == "" {
		return nil, fmt.Errorf("E_USAGE: specPatch is required (read --spec-patch-file with the CLI)")
	}
	store := hubProposalStoreFn()
	var tags []string
	for _, raw := range data.CommonTextTags {
		if tag := strings.TrimSpace(raw); tag != "" {
			tags = append(tags, tag)
		}
	}
	prop, err := store.ProposeSediment(hub.SedimentSpec{
		ID:              id,
		Verdict:         verdict,
		SpecFilePath:    specFile,
		SpecPatch:       data.SpecPatch,
		CommonTextTitle: strings.TrimSpace(data.CommonTextTitle),
		CommonTextBody:  strings.TrimSpace(data.CommonTextBody),
		CommonTextTags:  tags,
		RepoRoot:        strings.TrimSpace(data.RepoRoot),
	}, data.Actor, data.HeroId, data.Reason)
	if err != nil {
		return nil, err
	}
	rec := hub.Record{
		ID:        prop.ID,
		Title:     fmt.Sprintf("规范沉淀双提案：%s → %s", prop.Sediment.Verdict, prop.Sediment.SpecFilePath),
		Type:      hub.TypeSediment,
		SourceID:  hub.ProposalSourceID,
		HeroID:    prop.HeroID,
		Status:    prop.Status,
		Risk:      hub.RiskHigh,
		SourceURI: fmt.Sprintf("%s#sediment:%s", filepath.ToSlash(store.Path()), prop.Sediment.ID),
		Rev:       prop.Rev,
		Summary:   prop.Reason,
		UpdatedAt: prop.UpdatedAt,
	}
	rec.Actions = hub.ActionsFor(rec)
	out := hubRecordToRPC(rec)
	return &out, nil
}

// ---------------------------------------------------------------------------
// Pack P6b hub:views — agent-built data views (approve-before-mount)
// ---------------------------------------------------------------------------

func hubViewSpecToRPC(v hub.ViewSpec) wshrpc.HubViewSpec {
	return wshrpc.HubViewSpec{
		Id:          v.ID,
		Title:       v.Title,
		Summary:     v.Summary,
		Columns:     append([]string(nil), v.Columns...),
		Rows:        append([][]string(nil), v.Rows...),
		SourceAgent: v.SourceAgent,
		Tags:        append([]string(nil), v.Tags...),
		Status:      v.Status,
		Rev:         v.Rev,
		CreatedAt:   v.CreatedAt,
		UpdatedAt:   v.UpdatedAt,
	}
}

// HubViewSubmitCommand is the agent-side creation path (`wsh hub view submit`).
// A submitted view is always born pending: status is never read from the
// request (the wire type has no status field), so an agent can never mint an
// approved view or wash away a human rejection.
func (ws *WshServer) HubViewSubmitCommand(_ context.Context, data wshrpc.HubViewSubmitRequest) (*wshrpc.HubViewSpec, error) {
	spec, err := hubViewStoreFn().SubmitView(hub.ViewSpec{
		ID:          data.Id,
		Title:       data.Title,
		Summary:     data.Summary,
		Columns:     data.Columns,
		Rows:        data.Rows,
		SourceAgent: data.SourceAgent,
		Tags:        data.Tags,
	})
	if err != nil {
		return nil, err
	}
	out := hubViewSpecToRPC(spec)
	return &out, nil
}

// HubViewListCommand returns stored views. The render surface filters for
// status=approved; pending views reach the approval board through the regular
// Hub list, rejected views stay invisible everywhere.
func (ws *WshServer) HubViewListCommand(_ context.Context, data wshrpc.HubViewListRequest) ([]wshrpc.HubViewSpec, error) {
	var views []hub.ViewSpec
	var err error
	status := strings.TrimSpace(data.Status)
	if status == "" {
		views, err = hubViewStoreFn().List()
	} else {
		views, err = hubViewStoreFn().ListByStatus(status)
	}
	if err != nil {
		return nil, err
	}
	out := make([]wshrpc.HubViewSpec, 0, len(views))
	for _, v := range views {
		out = append(out, hubViewSpecToRPC(v))
	}
	return out, nil
}

// HubViewReviewCommand is the human-only approval path (the desktop hub board).
// It refuses external agent tokens outright (requireInApp): data-scope agents
// can submit views but can never approve their own, and the command is
// additionally absent from the agentscope surface (default-deny).
func (ws *WshServer) HubViewReviewCommand(ctx context.Context, data wshrpc.HubViewReviewRequest) (*wshrpc.HubViewSpec, error) {
	if err := requireInApp(ctx); err != nil {
		return nil, err
	}
	viewID := strings.TrimSpace(data.ViewId)
	if viewID == "" {
		return nil, fmt.Errorf("E_USAGE: viewId is required")
	}
	spec, _, err := hubViewStoreFn().ReviewView(viewID, data.Approve)
	if err != nil {
		return nil, err
	}
	out := hubViewSpecToRPC(spec)
	return &out, nil
}
