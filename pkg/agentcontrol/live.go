// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentcontrol implements the read side of the Agent Control Surface:
// a merge of the three live-session sources (agentstatus, GUI chat manager and
// the AI session index) into one flat, agent-readable record list.
package agentcontrol

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentdata"
	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/agentstatus"
	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const (
	defaultMaxRows = 200
	// chatStateConcurrency bounds parallel get_state RPC round-trips. INBOX
	// L88: with 40+ active blocks the old pool of 4 serialized slow round-trips
	// into a 15s tail (ceil(40/4) x 1.5s), far over the CLI's 8s default RPC
	// timeout, so every retry hit EC-TIME. 8 keeps the fan-out bounded while
	// halving the worst case; the budget below is what actually caps it.
	chatStateConcurrency = 8
	chatStateTimeout     = 1500 * time.Millisecond
	// chatStateCacheTtl lets back-to-back `session live` calls (watcher /
	// patrol / CLI retries) reuse the previous get_state snapshot instead of
	// re-fanning-out one RPC per session.
	chatStateCacheTtl = 2 * time.Second
	// chatStateBudget caps the whole get_state fan-out inside one session
	// live call: once exhausted the remaining records keep their free
	// in-memory chat fields (state/lastUsed) and only lose the optional
	// model/streaming enrichment — the same degradation an individual
	// get_state failure already causes.
	chatStateBudget = 2500 * time.Millisecond
	// chatStateBudgetReserve is kept aside for summaries + sort + serialization
	// when the RPC ctx carries a deadline (the wshrpc layer derives it from
	// the client's --timeout).
	chatStateBudgetReserve = 2 * time.Second
	// summariesBudget caps the summary-resolution escalation phase of one
	// session live call for the same reason.
	summariesBudget        = 3 * time.Second
	summariesBudgetReserve = 1500 * time.Millisecond

	freshnessFresh = "fresh"
	freshnessStale = "stale"
)

// blockContext caches the tab/workspace/window chain per tab.
type blockContext struct {
	tabId       string
	workspaceId string
	windowId    string
}

// BuildLiveSessions merges the live sources and returns the record list.
func BuildLiveSessions(ctx context.Context, req wshrpc.SessionLiveRequest) (*wshrpc.SessionLiveResult, error) {
	now := time.Now().UnixMilli()
	result := &wshrpc.SessionLiveResult{
		Version:     wshrpc.AgentControlVersion,
		GeneratedAt: now,
		Records:     []wshrpc.SessionLiveRecord{},
	}

	blocks, err := wstore.DBGetAllObjsByType[*waveobj.Block](ctx, waveobj.OType_Block)
	if err != nil {
		return nil, newError(CodeInternal, "listing blocks: %v", err)
	}
	blockFilter := make(map[string]bool, len(req.BlockIds))
	for _, id := range req.BlockIds {
		blockFilter[strings.TrimSpace(id)] = true
	}

	ctxCache := map[string]blockContext{}
	records := make([]wshrpc.SessionLiveRecord, 0, len(blocks))

	for _, block := range blocks {
		if block == nil {
			continue
		}
		if len(blockFilter) > 0 && !blockFilter[block.OID] {
			continue
		}
		rec, ok := recordForBlock(ctx, block, ctxCache, now)
		if !ok {
			continue
		}
		records = append(records, rec)
	}

	// Attach live GUI chat state and surface orphans (chat session without a block).
	infos := chat.DefaultManager().ActiveSessions()
	chatByKey := make(map[string]chat.LiveChatInfo, len(infos))
	for _, info := range infos {
		chatByKey[chatKey(info.Source, info.SessionID)] = info
	}
	for idx := range records {
		key := chatKey(records[idx].Provider, records[idx].SessionId)
		info, ok := chatByKey[key]
		if !ok {
			continue
		}
		records[idx].Chat = liveChatFromInfo(info)
		delete(chatByKey, key)
	}
	fillChatState(ctx, records)

	// Remaining chat entries have no block (closed block / not yet
	// materialized). Runs owned by agentrun surface as View "headless" with a
	// normalized issue state; plain GUI chats stay orphan-chat warnings.
	records = appendHeadlessRows(records, chatByKey, agentrun.DefaultManager().List(agentrun.ListFilter{ActiveOnly: true}))

	fillSummaries(ctx, records)
	records = dedupeRecords(records)
	records = filterRecords(records, req.IncludeIdle)
	records = sortRecords(records)

	maxRows := req.MaxRows
	if maxRows <= 0 || maxRows > defaultMaxRows {
		maxRows = defaultMaxRows
	}
	if len(records) > maxRows {
		records = records[:maxRows]
		result.Partial = true
	}
	result.Records = records
	return result, nil
}

// headlessRunKey keys a headless run for the join map. A run whose SessionID
// has not resolved yet (cold start) has no chat-manager entry to join, so it
// is keyed uniquely by RunID; chatKey has no discriminating power there and
// would collapse same-source unresolved runs into one row.
func headlessRunKey(run agentrun.RunSnapshot) string {
	if run.SessionID == "" {
		return "run:" + run.RunID
	}
	return chatKey(run.Source, run.SessionID)
}

// appendHeadlessRows merges the remaining (block-less) chat entries and the
// active headless agentrun runs into records: a chat entry that matches a
// live headless run becomes View "headless" with a normalized issue state;
// plain GUI chats stay orphan-chat warnings; headless runs without a
// chat-manager entry still get a row so they are observable from day one.
func appendHeadlessRows(records []wshrpc.SessionLiveRecord, chatByKey map[string]chat.LiveChatInfo, headlessRuns []agentrun.RunSnapshot) []wshrpc.SessionLiveRecord {
	headlessByKey := make(map[string]agentrun.RunSnapshot, len(headlessRuns))
	for _, run := range headlessRuns {
		headlessByKey[headlessRunKey(run)] = run
	}
	for _, info := range chatByKey {
		key := chatKey(info.Source, info.SessionID)
		rec := wshrpc.SessionLiveRecord{
			Provider:  info.Source,
			SessionId: info.SessionID,
			View:      "chat",
			Chat:      liveChatFromInfo(info),
		}
		if run, ok := headlessByKey[key]; ok {
			delete(headlessByKey, key)
			rec.View = "headless"
			rec.ProjectPath = run.ProjectPath
			rec.Title = run.Title
			rec.Issue = issueFromHeadlessRun(run)
		} else {
			rec.Warnings = []string{"orphan-chat"}
		}
		records = append(records, rec)
	}
	// Headless runs whose chat session has no chat-manager entry yet (queued or
	// still booting) still need a row so they are observable from day one.
	// Iterate the runs slice (List order, newest-first) instead of the map so
	// the output order is deterministic.
	for _, run := range headlessRuns {
		key := headlessRunKey(run)
		if _, pending := headlessByKey[key]; !pending {
			continue // already joined into a chat-manager row
		}
		delete(headlessByKey, key)
		records = append(records, wshrpc.SessionLiveRecord{
			Provider:    run.Source,
			SessionId:   run.SessionID,
			View:        "headless",
			ProjectPath: run.ProjectPath,
			Title:       run.Title,
			Issue:       issueFromHeadlessRun(run),
		})
	}
	return records
}

func recordForBlock(ctx context.Context, block *waveobj.Block, cache map[string]blockContext, now int64) (wshrpc.SessionLiveRecord, bool) {
	meta := block.Meta
	view := meta.GetString(waveobj.MetaKey_View, "")
	provider := strings.TrimSpace(meta.GetString("agent:provider", ""))
	sessionId := strings.TrimSpace(meta.GetString("agent:sessionid", ""))
	status := agentstatus.Get(block.OID)
	controllerStatus := blockcontroller.GetBlockControllerRuntimeStatus(block.OID)
	running := controllerStatus != nil && controllerStatus.ShellProcStatus == blockcontroller.Status_Running

	candidate := view == "agent" || provider != "" || sessionId != "" || status != nil
	if !candidate {
		return wshrpc.SessionLiveRecord{}, false
	}
	// A stale agent block (process gone, no status, no session id) is not live.
	if status == nil && sessionId == "" && !running && view != "agent" {
		return wshrpc.SessionLiveRecord{}, false
	}

	rec := wshrpc.SessionLiveRecord{
		BlockId:     block.OID,
		View:        view,
		Conn:        meta.GetString(waveobj.MetaKey_Connection, ""),
		Provider:    provider,
		SessionId:   sessionId,
		ProjectPath: meta.GetString(waveobj.MetaKey_CmdCwd, ""),
	}
	if status != nil {
		rec.Issue = issueFromStatus(status, now)
		if rec.Provider == "" {
			rec.Provider = status.Provider
		}
		if rec.SessionId == "" {
			rec.SessionId = status.SessionId
		}
	}
	if rec.Provider == "" {
		rec.Provider = strings.TrimSpace(meta.GetString("agent:provider", ""))
	}

	// Resolve the tab/workspace/window chain once per tab.
	bc := blockContext{}
	if oref, err := waveobj.ParseORef(block.ParentORef); err == nil && oref.OType == waveobj.OType_Tab {
		bc.tabId = oref.OID
		if cached, ok := cache[bc.tabId]; ok {
			bc = cached
		} else {
			if wsId, err := wstore.DBFindWorkspaceForTabId(ctx, bc.tabId); err == nil {
				bc.workspaceId = wsId
				if winId, err := wstore.DBFindWindowForWorkspaceId(ctx, wsId); err == nil {
					bc.windowId = winId
				}
			}
			cache[bc.tabId] = bc
		}
	}
	rec.TabId = bc.tabId
	rec.WindowId = bc.windowId
	return rec, true
}

func issueFromStatus(status *agentstatus.AgentStatus, now int64) *wshrpc.SessionLiveIssue {
	if status == nil {
		return nil
	}
	freshness := freshnessFresh
	if status.ExpiresAt > 0 && now >= status.ExpiresAt {
		freshness = freshnessStale
	}
	return &wshrpc.SessionLiveIssue{
		State:       status.State,
		PrevState:   status.PrevState,
		Phase:       status.Phase,
		ToolName:    status.ToolName,
		Message:     RedactString(status.Message),
		Reason:      RedactString(status.Reason),
		Source:      status.Source,
		Confidence:  status.Confidence,
		ActiveSince: status.ActiveSince,
		UpdatedAt:   status.UpdatedAt,
		ExpiresAt:   status.ExpiresAt,
		Seq:         status.Seq,
		Freshness:   freshness,
	}
}

func chatKey(source, sessionId string) string {
	return strings.TrimSpace(source) + "\x00" + strings.TrimSpace(sessionId)
}

// issueFromHeadlessRun normalizes an agentrun snapshot into the control
// surface's issue shape: working for queued/sending/streaming, error for
// error, idle otherwise; phase and tool name pass through; the error text is
// redacted before it leaves the process.
func issueFromHeadlessRun(run agentrun.RunSnapshot) *wshrpc.SessionLiveIssue {
	var state string
	switch run.State {
	case agentrun.StateQueued, agentrun.StateSending, agentrun.StateStreaming:
		state = agentstatus.StateWorking
	case agentrun.StateError:
		state = agentstatus.StateError
	case agentrun.StateIdle, agentrun.StateAborted, agentrun.StateClosed:
		state = agentstatus.StateIdle
	default:
		state = agentstatus.StateIdle
	}
	var phase string
	switch run.Phase {
	case agentrun.PhaseTool:
		phase = agentstatus.PhaseTool
	case agentrun.PhaseThinking:
		phase = agentstatus.PhaseThinking
	default:
		phase = agentstatus.PhaseNone
	}
	return &wshrpc.SessionLiveIssue{
		State:       state,
		PrevState:   string(run.PrevState),
		Phase:       phase,
		ToolName:    run.ToolName,
		Message:     RedactString(run.Error),
		Source:      "headless",
		Confidence:  "high",
		Freshness:   freshnessFresh,
		ActiveSince: run.StartedAt,
		UpdatedAt:   run.UpdatedAt,
	}
}

func liveChatFromInfo(info chat.LiveChatInfo) *wshrpc.SessionLiveChat {
	return &wshrpc.SessionLiveChat{
		State:       string(info.State),
		Provisional: info.Provisional,
		LastUsedAt:  info.LastUsed,
	}
}

// enrichmentDeadline clamps a per-phase enrichment budget against the RPC
// context deadline: never later than deadline-reserve, so the response still
// gets serialized and delivered inside the client's --timeout window.
func enrichmentDeadline(ctx context.Context, now time.Time, budget, reserve time.Duration) time.Time {
	deadline := now.Add(budget)
	if dl, ok := ctx.Deadline(); ok {
		if reserved := dl.Add(-reserve); reserved.Before(deadline) {
			deadline = reserved
		}
	}
	return deadline
}

// fetchChatStateFn is the seam fillChatState fans out through; tests swap it
// for a fake to verify budget/concurrency without live agent processes
// (mirrors block_ops.go's closeLayoutAppliedFn pattern).
var fetchChatStateFn = fetchChatState

// fetchChatState enriches one record: fresh cache hit first (no RPC), then a
// bounded get_state round-trip to the session's agent process. Failures only
// drop the model/thinking/context fields, never the row.
func fetchChatState(ctx context.Context, rec *wshrpc.SessionLiveRecord) {
	session := chat.DefaultManager().Get(rec.Provider, rec.SessionId)
	if session == nil {
		return
	}
	if info, ok := session.CachedStateFresh(chatStateCacheTtl); ok {
		applyChatStateInfo(rec, info)
		return
	}
	stateCtx, cancel := context.WithTimeout(ctx, chatStateTimeout)
	defer cancel()
	info, err := session.GetState(stateCtx)
	if err != nil || info == nil {
		return
	}
	applyChatStateInfo(rec, info)
}

func applyChatStateInfo(rec *wshrpc.SessionLiveRecord, info *chat.SessionStateInfo) {
	if rec.Chat == nil || info == nil {
		return
	}
	rec.Chat.IsStreaming = info.IsStreaming
	rec.Chat.ThinkingLevel = info.ThinkingLevel
	rec.Chat.MessageCount = info.MessageCount
	rec.Chat.ContextUsagePct = info.ContextUsagePct
	if info.Model != nil {
		rec.Chat.ModelProvider = info.Model.Provider
		rec.Chat.ModelId = info.Model.ID
	}
}

// fillChatState enriches live GUI chat records in a bounded pool under an
// overall budget (INBOX L88: 40+ active blocks with slow agent round-trips
// used to serialize into EC-TIME). Once the budget is exhausted the remaining
// records keep their in-memory chat fields; no record is ever dropped.
func fillChatState(ctx context.Context, records []wshrpc.SessionLiveRecord) {
	deadline := enrichmentDeadline(ctx, time.Now(), chatStateBudget, chatStateBudgetReserve)
	var wg sync.WaitGroup
	sem := make(chan struct{}, chatStateConcurrency)
	for idx := range records {
		rec := &records[idx]
		if rec.Chat == nil || rec.Provider == "" || rec.SessionId == "" {
			continue
		}
		remaining := time.Until(deadline)
		if remaining <= 0 {
			break
		}
		callTimeout := chatStateTimeout
		if remaining < callTimeout {
			callTimeout = remaining
		}
		callCtx, cancel := context.WithTimeout(ctx, callTimeout)
		wg.Add(1)
		sem <- struct{}{}
		go func(rec *wshrpc.SessionLiveRecord, callCtx context.Context, cancel context.CancelFunc) {
			defer wg.Done()
			defer func() {
				cancel()
				<-sem
			}()
			fetchChatStateFn(callCtx, rec)
		}(rec, callCtx, cancel)
	}
	wg.Wait()
}

// fillSummaries resolves the AI session summary (title/note/tags/props/hash)
// for each record that has a session id.
//
// This deliberately does NOT call Manager.Summary once per record: Summary ->
// resolveSession -> refreshAllSummaries, so N cache misses would fan out into N
// full scans, which the scan contract
// (.trellis/spec/snorkeling-docs/backend/aisessions-scan-contract.md) forbids.
// ResolveSummaries resolves the whole batch against the live registry + SQLite
// index first and only escalates genuinely unknown identifiers.
func fillSummaries(ctx context.Context, records []wshrpc.SessionLiveRecord) {
	identifiers := make([]string, 0, len(records))
	for idx := range records {
		if records[idx].SessionId != "" {
			identifiers = append(identifiers, records[idx].SessionId)
		}
	}
	if len(identifiers) == 0 {
		return
	}

	deadline := enrichmentDeadline(ctx, time.Now(), summariesBudget, summariesBudgetReserve)
	manager := aisessions.NewManager("", nil)
	summaries, missing := manager.ResolveSummaries(ctx, identifiers, deadline)

	unresolved := make(map[string]bool, len(missing))
	for _, identifier := range missing {
		unresolved[identifier] = true
	}

	for idx := range records {
		rec := &records[idx]
		if rec.SessionId == "" {
			continue
		}
		summary, ok := summaries[rec.SessionId]
		if !ok || unresolved[rec.SessionId] {
			rec.Warnings = append(rec.Warnings, "summary-unavailable")
			if rec.Conn != "" && !strings.HasPrefix(rec.Conn, "local") {
				rec.Warnings = append(rec.Warnings, "remote-summary-unavailable")
			}
			continue
		}
		applySummary(rec, summary)
	}
}

func applySummary(rec *wshrpc.SessionLiveRecord, summary aisessions.SessionSummary) {
	rec.SessionKey = summary.Key
	rec.Title = summary.Title
	rec.TitleSource = summary.TitleSource
	// ai_sessions.created_at/updated_at 是 epoch 毫秒；对外输出 ISO 8601 带
	// 时区（N56-1218，INBOX #17+#20），索引库内存储口径不变。
	rec.CreatedAt = isoTimestampFromMillis(summary.CreatedAt)
	rec.UpdatedAt = isoTimestampFromMillis(summary.UpdatedAt)
	if rec.Provider == "" {
		rec.Provider = summary.Source
	}
	if rec.SessionId == "" {
		rec.SessionId = summary.ID
	}
	if rec.ProjectPath == "" {
		rec.ProjectPath = summary.ProjectPath
	}
	card := &wshrpc.SessionLiveCard{
		Note: summary.Note,
		Tags: append([]string(nil), summary.Tags...),
		// HashSession is the same precondition agentdata validates for
		// session_note.update, so a value taken from here is directly usable as
		// `agent card set --expected-hash` without a second lookup.
		Hash: agentdata.HashSession(summary),
	}
	if len(summary.Props) > 0 {
		card.Props = make(map[string]wshrpc.AgentPropValue, len(summary.Props))
		for key, cell := range summary.Props {
			card.Props[key] = wshrpc.AgentPropValue{
				Type:      cell.Type,
				Value:     cell.Value,
				Source:    cell.Source,
				UpdatedAt: cell.UpdatedAt,
			}
		}
	}
	rec.Card = card
}

// isoTimestampFromMillis 把索引库的 epoch 毫秒时间戳渲染成 ISO 8601 带时
// 区（RFC 3339，本地时区），未知（<=0）返回空。
func isoTimestampFromMillis(ms int64) string {
	if ms <= 0 {
		return ""
	}
	return time.UnixMilli(ms).Format(time.RFC3339)
}

func dedupeRecords(records []wshrpc.SessionLiveRecord) []wshrpc.SessionLiveRecord {
	best := map[string]int{}
	order := make([]string, 0, len(records))
	for idx, rec := range records {
		key := rec.SessionKey
		if key == "" {
			if rec.BlockId != "" {
				key = "block:" + rec.BlockId
			} else {
				// Headless rows have neither a block nor (yet) a resolved session
				// key; keep them distinct per provider+sessionId instead of
				// collapsing every such row into one shared "block:" bucket.
				key = "headless:" + rec.Provider + ":" + rec.SessionId
			}
		}
		if prevIdx, ok := best[key]; ok {
			if recordActivity(rec) > recordActivity(records[prevIdx]) {
				best[key] = idx
			}
			continue
		}
		best[key] = idx
		order = append(order, key)
	}
	rtn := make([]wshrpc.SessionLiveRecord, 0, len(order))
	for _, key := range order {
		rtn = append(rtn, records[best[key]])
	}
	return rtn
}

func recordActivity(rec wshrpc.SessionLiveRecord) int64 {
	var ts int64
	if rec.Issue != nil {
		ts = rec.Issue.UpdatedAt
	}
	if rec.Chat != nil && rec.Chat.LastUsedAt > ts {
		ts = rec.Chat.LastUsedAt
	}
	return ts
}

func filterRecords(records []wshrpc.SessionLiveRecord, includeIdle bool) []wshrpc.SessionLiveRecord {
	if includeIdle {
		return records
	}
	rtn := records[:0]
	for _, rec := range records {
		if isIdleRecord(rec) {
			continue
		}
		rtn = append(rtn, rec)
	}
	return rtn
}

func isIdleRecord(rec wshrpc.SessionLiveRecord) bool {
	issueIdle := rec.Issue == nil || rec.Issue.State == agentstatus.StateIdle
	if !issueIdle {
		return false
	}
	if rec.Chat == nil {
		return true
	}
	return !rec.Chat.IsStreaming && rec.Chat.State != string(chat.StateRunning)
}

func sortRecords(records []wshrpc.SessionLiveRecord) []wshrpc.SessionLiveRecord {
	sort.SliceStable(records, func(i, j int) bool {
		pi, pj := statePriority(records[i]), statePriority(records[j])
		if pi != pj {
			return pi < pj
		}
		ai, aj := recordActivity(records[i]), recordActivity(records[j])
		if ai != aj {
			return ai > aj
		}
		return records[i].BlockId < records[j].BlockId
	})
	return records
}

func statePriority(rec wshrpc.SessionLiveRecord) int {
	if rec.Chat != nil && (rec.Chat.IsStreaming || rec.Chat.State == string(chat.StateRunning)) {
		return 0
	}
	if rec.Issue == nil {
		return 3
	}
	switch rec.Issue.State {
	case agentstatus.StateWorking, agentstatus.StateBlocked, agentstatus.StateRateLimited, agentstatus.StateError:
		return 1
	case agentstatus.StateIdle:
		return 2
	default:
		return 3
	}
}
