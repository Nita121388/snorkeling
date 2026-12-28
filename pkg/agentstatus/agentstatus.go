// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentstatus

import (
	"fmt"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
	"github.com/wavetermdev/waveterm/pkg/pslog"
)

const (
	StateBlocked     = "blocked"
	StateWorking     = "working"
	StateIdle        = "idle"
	StateUnknown     = "unknown"
	StateRelease     = "release"
	StateError       = "error"
	StateRateLimited = "rate-limited"
	StateStale       = "stale"
)

// staleTtlMs is how long a decayed (stale) status lives before the manager
// drops it entirely. It must be comfortably longer than the working TTL so a
// stuck agent stays visible as stale for a while after its working report
// expires, while still eventually being cleaned up.
const staleTtlMs = 30 * 60_000

const (
	PhaseThinking     = "thinking"
	PhaseTool         = "tool"
	PhaseShellCommand = "shell-command"
	PhaseApproval     = "approval"
	PhaseNone         = "none"
	PhaseUnknown      = "unknown"
)

const (
	SourceHook             = "hook"
	SourceShellIntegration = "shell-integration"
	SourceManual           = "manual"
	// SourceProvider is used by agent extensions (e.g. the pi integration) for
	// supplemental reports that are real agent observations but must not
	// clobber the hook working slot (model-error reports with a short TTL).
	SourceProvider = "provider"
	// SourceGate is the agent-dispatch startup gate ("waiting_user"): the
	// delivery hit a login/trust/unknown prompt and is suspended until the
	// user handles it. It ranks below hook/provider so a real hook report
	// outranks it in canonical scoring; the resume loop ForceReleases it as
	// soon as readiness is detected.
	SourceGate = "gate"
)

type AgentStatusReport struct {
	BlockId    string `json:"blockId"`
	Provider   string `json:"provider,omitempty"`
	SessionId  string `json:"sessionId,omitempty"`
	Source     string `json:"source,omitempty"`
	State      string `json:"state"`
	Phase      string `json:"phase,omitempty"`
	Reason     string `json:"reason,omitempty"`
	Message    string `json:"message,omitempty"`
	ToolName   string `json:"toolName,omitempty"`
	Seq        int64  `json:"seq,omitempty"`
	TtlMs      int64  `json:"ttlMs,omitempty"`
	ReportedAt int64  `json:"reportedAt,omitempty"`
}

type AgentStatus struct {
	BlockId     string `json:"blockId"`
	Provider    string `json:"provider,omitempty"`
	SessionId   string `json:"sessionId,omitempty"`
	State       string `json:"state"`
	PrevState   string `json:"prevState,omitempty"`
	Phase       string `json:"phase"`
	Source      string `json:"source"`
	Confidence  string `json:"confidence"`
	Reason      string `json:"reason,omitempty"`
	Message     string `json:"message,omitempty"`
	ToolName    string `json:"toolName,omitempty"`
	UpdatedAt   int64  `json:"updatedAt"`
	CompletedAt int64  `json:"completedAt,omitempty"`
	ActiveSince int64  `json:"activeSince,omitempty"`
	// PhaseSince 是「当前阶段段」的起点：state / phase / toolName 任一变化都归零重计。
	// 与 ActiveSince（state 段）分开，是因为徽章要显示「当前这个工具跑了多久」，
	// 而 Overview 时间线条要的是「当前状态段起点」—— 两者混用会让时间线塌成一段。
	PhaseSince int64 `json:"phaseSince,omitempty"`
	Seq        int64 `json:"seq,omitempty"`
	ExpiresAt  int64 `json:"expiresAt,omitempty"`
}

type sourceEntry struct {
	status AgentStatus
}

type blockState struct {
	sources            map[string]sourceEntry
	seqs               map[string]int64
	completedPrevState string
	completedAt        int64
	completedProvider  string
	completedSessionId string
}

var manager = &statusManager{
	blocks:  make(map[string]*blockState),
	history: make(map[string]*blockHistory),
	nowFn:   func() time.Time { return time.Now() },
}

type statusManager struct {
	lock   sync.Mutex
	blocks map[string]*blockState
	nowFn  func() time.Time

	// 状态环形历史（N-1211 G2，见 history.go）：独立于 blocks 存活——
	// 关块后 blocks[blockId] 会被删掉，历史必须留下（甘特图要看已结束的会话）。
	history       map[string]*blockHistory
	histBytes     int64
	histBudget    int64
	historyLoaded bool
	persist       historyPersistState
}

func NormalizeState(state string) string {
	switch strings.TrimSpace(strings.ToLower(state)) {
	case StateBlocked:
		return StateBlocked
	case StateWorking:
		return StateWorking
	case StateIdle, "done":
		return StateIdle
	case StateRelease:
		return StateRelease
	case StateUnknown:
		return StateUnknown
	case StateError:
		return StateError
	case StateRateLimited:
		return StateRateLimited
	case StateStale:
		return StateStale
	default:
		return ""
	}
}

func NormalizePhase(phase string, state string) string {
	switch strings.TrimSpace(strings.ToLower(phase)) {
	case PhaseThinking:
		return PhaseThinking
	case PhaseTool:
		return PhaseTool
	case PhaseShellCommand:
		return PhaseShellCommand
	case PhaseApproval:
		return PhaseApproval
	case PhaseNone:
		return PhaseNone
	case PhaseUnknown:
		return PhaseUnknown
	}
	if state == StateIdle {
		return PhaseNone
	}
	if state == StateUnknown {
		return PhaseUnknown
	}
	return PhaseUnknown
}

func NormalizeSource(source string) string {
	source = strings.TrimSpace(strings.ToLower(source))
	if source == "" {
		return SourceHook
	}
	return source
}

func confidenceForSource(source string) string {
	switch source {
	case SourceHook, SourceProvider:
		return "high"
	case SourceShellIntegration, SourceManual:
		return "medium"
	default:
		return "medium"
	}
}

func stateRank(state string) int {
	switch state {
	case StateBlocked, StateError, StateRateLimited:
		return 4
	case StateWorking:
		return 3
	case StateIdle:
		return 2
	case StateUnknown, StateStale:
		return 1
	default:
		return 0
	}
}

func sourceRank(source string) int {
	switch source {
	case SourceHook, SourceProvider:
		return 3
	case SourceManual:
		return 2
	case SourceShellIntegration:
		return 1
	default:
		// SourceGate and unknown sources: lowest confidence, real hooks win.
		return 1
	}
}

func statusScore(status AgentStatus) int {
	return stateRank(status.State)*10 + sourceRank(status.Source)
}

func isExpired(status AgentStatus, nowMs int64) bool {
	return status.ExpiresAt > 0 && status.ExpiresAt <= nowMs
}

func SanitizeReport(report AgentStatusReport, fallbackBlockId string) (AgentStatusReport, error) {
	return sanitizeReport(report, fallbackBlockId, time.Now().UnixMilli())
}

func sanitizeReport(report AgentStatusReport, fallbackBlockId string, nowMs int64) (AgentStatusReport, error) {
	originalState := report.State
	report.BlockId = strings.TrimSpace(report.BlockId)
	if report.BlockId == "" {
		report.BlockId = strings.TrimSpace(fallbackBlockId)
	}
	if report.BlockId == "" {
		return report, fmt.Errorf("missing block id")
	}
	report.Source = NormalizeSource(report.Source)
	report.ToolName = strings.TrimSpace(report.ToolName)
	if report.ToolName != "" && report.Phase == "" {
		report.Phase = PhaseTool
	}
	report.State = NormalizeState(report.State)
	if report.State == "" {
		return report, fmt.Errorf("invalid agent state %q", originalState)
	}
	report.Provider = strings.TrimSpace(strings.ToLower(report.Provider))
	report.SessionId = strings.TrimSpace(report.SessionId)
	report.Phase = NormalizePhase(report.Phase, report.State)
	report.Message = sanitizeMessageText(report.Message)
	if report.ReportedAt <= 0 {
		report.ReportedAt = nowMs
	}
	if report.TtlMs < 0 {
		report.TtlMs = 0
	}
	return report, nil
}

// maxMessageRunes bounds the stored status message. Message is user-visible
// (chip tooltip / overview card) and forwarded verbatim from the agent, which
// forwards the upstream provider body — an unbounded string would blow up the
// UI and the pslog field budget.
const maxMessageRunes = 200

// messageCredentialPatterns is a lightweight, dependency-free redaction pass so
// a provider error body cannot smuggle a live credential into the UI, the RPC
// payload or a shared diagnostic bundle. It lives here on purpose: pkg/agentstatus
// must stay free of pkg/agentcontrol / pkg/agentgate imports.
//
// Each pattern has to keep false positives low — over-redaction is its own bug
// because the user can no longer read what actually failed (a git sha, a status
// code or an endpoint path must survive untouched).
var messageCredentialPatterns = []*regexp.Regexp{
	regexp.MustCompile(`(?i)\bBearer\s+[A-Za-z0-9._~+/=-]{8,}`),
	regexp.MustCompile(`\bsk-[A-Za-z0-9_-]{12,}`),
	regexp.MustCompile(`\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}`),
	regexp.MustCompile(`\bgithub_pat_[A-Za-z0-9_]{16,}`),
	regexp.MustCompile(`\bAIza[0-9A-Za-z_-]{20,}`),
	regexp.MustCompile(`\bxox[baprs]-[0-9A-Za-z-]{10,}`),
	regexp.MustCompile(`(?i)\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|secret|password)\s*[=:]\s*"?[A-Za-z0-9._~+/=-]{8,}"?`),
}

const messageRedactedMarker = "[REDACTED]"

// sanitizeMessageText is the single hardening pass for AgentStatus.Message:
// collapse to one trimmed line, redact credential shapes, truncate by rune.
func sanitizeMessageText(raw string) string {
	text := collapseMessageWhitespace(raw)
	if text == "" {
		return ""
	}
	for _, pattern := range messageCredentialPatterns {
		text = pattern.ReplaceAllString(text, messageRedactedMarker)
	}
	return truncateMessageRunes(text, maxMessageRunes)
}

// collapseMessageWhitespace folds every whitespace run into a single space and
// trims both ends, so a multi-line provider body still renders on one line.
func collapseMessageWhitespace(raw string) string {
	var b strings.Builder
	b.Grow(len(raw))
	pendingSpace := false
	for _, r := range raw {
		switch r {
		case ' ', '\t', '\r', '\n', '\v', '\f':
			pendingSpace = true
			continue
		}
		if pendingSpace && b.Len() > 0 {
			b.WriteByte(' ')
		}
		pendingSpace = false
		b.WriteRune(r)
	}
	return b.String()
}

// truncateMessageRunes cuts to at most max runes (never bytes: CJK text must
// stay valid UTF-8) and marks the cut with an ellipsis.
func truncateMessageRunes(s string, max int) string {
	if max <= 0 {
		return ""
	}
	count := 0
	for i := range s {
		if count == max {
			return s[:i] + "…"
		}
		count++
	}
	return s
}

// Report is the single status-report entry point. Besides the canonical
// state machine it writes one bounded diagnostic record into the
// pkg/agenthook telemetry ring (capacity 200, newest kept) so `wsh hook logs`
// can show what hooks actually fired — pre-sanitize, deliberately, so an
// invalid report is diagnosable too.
func Report(report AgentStatusReport, fallbackBlockId string) (*AgentStatus, bool, error) {
	agenthook.RecordReport(report.Provider, report.BlockId, report.SessionId, report.State, report.Phase, report.Source)
	return manager.report(report, fallbackBlockId)
}
func Release(blockId string, source string, seq int64) (*AgentStatus, bool, error) {
	return manager.release(blockId, source, seq)
}

func ForceRelease(blockId string, source string) (*AgentStatus, bool, error) {
	return manager.forceRelease(blockId, source)
}

func LastSequenceForTesting(blockId string, source string) int64 {
	manager.lock.Lock()
	defer manager.lock.Unlock()
	bs := manager.blocks[strings.TrimSpace(blockId)]
	if bs == nil {
		return 0
	}
	return bs.seqs[NormalizeSource(source)]
}

func Get(blockId string) *AgentStatus {
	return manager.get(blockId)
}

func ResetForTesting() {
	manager.lock.Lock()
	defer manager.lock.Unlock()
	manager.blocks = make(map[string]*blockState)
	manager.history = make(map[string]*blockHistory)
	manager.histBytes = 0
	manager.historyLoaded = false
	closeHistoryFileLocked()
	// 测试默认不做 jsonl 持久化：显式 setHistoryFileForTesting 才会打开写盘。
	manager.persist = historyPersistState{disabled: true}
	manager.nowFn = func() time.Time { return time.Now() }
}

func SetNowForTesting(nowFn func() time.Time) {
	manager.lock.Lock()
	defer manager.lock.Unlock()
	manager.nowFn = nowFn
}

func (m *statusManager) nowMs() int64 {
	return m.nowFn().UnixMilli()
}

func (m *statusManager) report(report AgentStatusReport, fallbackBlockId string) (*AgentStatus, bool, error) {
	m.lock.Lock()
	defer m.lock.Unlock()

	nowMs := m.nowMs()
	report, err := sanitizeReport(report, fallbackBlockId, nowMs)
	if err != nil {
		return nil, false, err
	}
	if report.State == StateRelease {
		return m.releaseLocked(report.BlockId, report.Source, report.Seq, nowMs)
	}

	bs := m.blocks[report.BlockId]
	var prevCanonical *AgentStatus
	if bs != nil {
		prevCanonical = m.canonicalLocked(report.BlockId, nowMs)
		bs = m.blocks[report.BlockId]
	}
	if bs == nil {
		bs = &blockState{sources: make(map[string]sourceEntry), seqs: make(map[string]int64)}
		m.blocks[report.BlockId] = bs
	}
	prevSource := bs.sources[report.Source].status
	prevSeq := bs.seqs[report.Source]
	if report.Seq == 0 && prevSeq > 0 {
		return prevCanonical, false, nil
	}
	if report.Seq > 0 && prevSeq > 0 && report.Seq <= prevSeq {
		return prevCanonical, false, nil
	}
	if report.Seq > 0 {
		bs.seqs[report.Source] = report.Seq
	}

	expiresAt := int64(0)
	if report.TtlMs > 0 {
		expiresAt = report.ReportedAt + report.TtlMs
	}
	activeSince := report.ReportedAt
	if prevSource.State == report.State && prevSource.ActiveSince > 0 {
		activeSince = prevSource.ActiveSince
	}
	// phaseSince 与 activeSince 差一个粒度：同 state 下换工具（toolName 变）或
	// 相位切换（thinking <-> tool）都算新的一段。pi 的 tool_call / claude 的
	// PreToolUse 每次都上报 working+tool+新 toolName，state 不变而 toolName 变 ——
	// 只比 state 的话徽章会一直显示整轮 working 的总时长。
	phaseSince := report.ReportedAt
	if prevSource.State == report.State &&
		prevSource.Phase == report.Phase &&
		prevSource.ToolName == report.ToolName &&
		prevSource.PhaseSince > 0 {
		phaseSince = prevSource.PhaseSince
	}
	reason := strings.TrimSpace(report.Reason)
	if reason == "" {
		reason = "explicit-report"
	}
	status := AgentStatus{
		BlockId:     report.BlockId,
		Provider:    report.Provider,
		SessionId:   report.SessionId,
		State:       report.State,
		Phase:       report.Phase,
		Source:      report.Source,
		Confidence:  confidenceForSource(report.Source),
		Reason:      reason,
		Message:     report.Message,
		ToolName:    report.ToolName,
		UpdatedAt:   report.ReportedAt,
		ActiveSince: activeSince,
		PhaseSince:  phaseSince,
		Seq:         report.Seq,
		ExpiresAt:   expiresAt,
	}
	bs.sources[report.Source] = sourceEntry{status: status}
	nextCanonical := m.canonicalLocked(report.BlockId, nowMs)
	bs.updateCompletedTransition(prevCanonical, nextCanonical, nowMs)
	attachPrevState(nextCanonical, prevCanonical)
	same, diffField := sameStatus(prevCanonical, nextCanonical)
	willEmit := !same
	// 写点唯一（见 history.go 顶部注释）：呈现态真的变了才关上一段。
	if willEmit {
		m.recordTransitionLocked(report.BlockId, prevCanonical, nowMs)
	}
	emitStatusDecisionEvent("report", report.BlockId, report.SessionId, prevCanonical, nextCanonical, willEmit, diffField)
	return nextCanonical, willEmit, nil
}

func (m *statusManager) release(blockId string, source string, seq int64) (*AgentStatus, bool, error) {
	m.lock.Lock()
	defer m.lock.Unlock()
	blockId = strings.TrimSpace(blockId)
	if blockId == "" {
		return nil, false, fmt.Errorf("missing block id")
	}
	return m.releaseLocked(blockId, NormalizeSource(source), seq, m.nowMs())
}

func (m *statusManager) forceRelease(blockId string, source string) (*AgentStatus, bool, error) {
	m.lock.Lock()
	defer m.lock.Unlock()
	blockId = strings.TrimSpace(blockId)
	if blockId == "" {
		return nil, false, fmt.Errorf("missing block id")
	}
	return m.releaseLocked(blockId, NormalizeSource(source), -1, m.nowMs())
}

func (m *statusManager) releaseLocked(blockId string, source string, seq int64, nowMs int64) (*AgentStatus, bool, error) {
	bs := m.blocks[blockId]
	if bs == nil {
		return nil, false, nil
	}
	prevCanonical := m.canonicalLocked(blockId, nowMs)
	bs = m.blocks[blockId]
	if bs == nil {
		return prevCanonical, false, nil
	}
	prevSeq := bs.seqs[source]
	if seq < 0 {
		// Force release bypasses the sequence check but keeps the guard so
		// delayed hook reports from the stopped process cannot revive status.
	} else if seq == 0 && prevSeq > 0 {
		return prevCanonical, false, nil
	} else if seq > 0 && prevSeq > 0 && seq <= prevSeq {
		return prevCanonical, false, nil
	} else if seq > 0 {
		bs.seqs[source] = seq
	}
	delete(bs.sources, source)
	if len(bs.sources) == 0 && len(bs.seqs) == 0 {
		delete(m.blocks, blockId)
	}
	nextCanonical := m.canonicalLocked(blockId, nowMs)
	bs.updateCompletedTransition(prevCanonical, nextCanonical, nowMs)
	attachPrevState(nextCanonical, prevCanonical)
	same, diffField := sameStatus(prevCanonical, nextCanonical)
	willEmit := !same
	// release 也把前一段按其状态收口：关块后的 bar 要有明确右端（不重涂 release 色）。
	if willEmit {
		m.recordTransitionLocked(blockId, prevCanonical, nowMs)
	}
	emitStatusDecisionEvent("release", blockId, "", prevCanonical, nextCanonical, willEmit, diffField)
	return nextCanonical, willEmit, nil
}

func (m *statusManager) get(blockId string) *AgentStatus {
	m.lock.Lock()
	defer m.lock.Unlock()
	return m.canonicalLocked(strings.TrimSpace(blockId), m.nowMs())
}

func (m *statusManager) canonicalLocked(blockId string, nowMs int64) *AgentStatus {
	bs := m.blocks[blockId]
	if bs == nil {
		return nil
	}
	var best *AgentStatus
	for source, entry := range bs.sources {
		status := entry.status
		if isExpired(status, nowMs) {
			if status.State == StateWorking {
				// Watchdog decay: a working status that outlived its TTL without any
				// renewal means the agent stopped reporting (hung, model error with
				// internal retry, or a hard crash). Instead of silently dropping it
				// (which would make a re-pull show "no data"), decay it to a stale
				// status with a long TTL so the UI keeps showing "stuck" until the
				// agent recovers (a fresh report replaces it) or the stale TTL runs
				// out. idle/unknown/error/rate-limited expire normally.
				status.State = StateStale
				status.Phase = PhaseNone
				status.Reason = "ttl-expired"
				status.UpdatedAt = nowMs
				status.ExpiresAt = nowMs + staleTtlMs
				bs.sources[source] = sourceEntry{status: status}
				// fall through: the decayed stale status is a candidate for canonical
			} else {
				delete(bs.sources, source)
				continue
			}
		}
		if best == nil || statusScore(status) > statusScore(*best) ||
			(statusScore(status) == statusScore(*best) && status.UpdatedAt > best.UpdatedAt) {
			statusCopy := status
			best = &statusCopy
		}
	}
	// A block's session identity is block-scoped, not source-scoped: gate /
	// provider-error reports never carry a session id but can outrank the hook
	// report that knows it (stateRank: blocked/error > working > idle). Backfill
	// from the best-scoring live source that knows a session id so the canonical
	// status never drops it — the frontend agent-emoji lookup keys off
	// status.sessionId, and every agentstatus event fully replaces the
	// block's cached status there (agent-status-store.ts).
	if best != nil && best.SessionId == "" {
		var sessionCandidate *AgentStatus
		for _, entry := range bs.sources {
			if entry.status.SessionId == "" || isExpired(entry.status, nowMs) {
				continue
			}
			statusCopy := entry.status
			if sessionCandidate == nil || statusScore(statusCopy) > statusScore(*sessionCandidate) {
				sessionCandidate = &statusCopy
			}
		}
		if sessionCandidate != nil {
			best.SessionId = sessionCandidate.SessionId
		}
	}
	if len(bs.sources) == 0 && len(bs.seqs) == 0 {
		delete(m.blocks, blockId)
	}
	bs.attachCompletedTransition(best)
	return best
}

func (bs *blockState) updateCompletedTransition(prev *AgentStatus, next *AgentStatus, nowMs int64) {
	if next == nil || next.State != StateIdle {
		bs.clearCompletedTransition()
		return
	}
	if prev != nil && prev.State != StateIdle && prev.State != StateUnknown && sameAgentIdentity(prev, next) {
		bs.completedPrevState = prev.State
		bs.completedAt = nowMs
		bs.completedProvider = next.Provider
		bs.completedSessionId = next.SessionId
	}
	bs.attachCompletedTransition(next)
}

func sameAgentIdentity(prev *AgentStatus, next *AgentStatus) bool {
	if prev.SessionId != "" || next.SessionId != "" {
		return prev.SessionId == next.SessionId
	}
	if prev.Provider != "" || next.Provider != "" {
		return prev.Provider == next.Provider
	}
	return true
}

func (bs *blockState) attachCompletedTransition(status *AgentStatus) {
	if status == nil || status.State != StateIdle {
		bs.clearCompletedTransition()
		return
	}
	if bs.completedAt <= 0 {
		return
	}
	if (bs.completedSessionId != "" || status.SessionId != "") && bs.completedSessionId != status.SessionId {
		bs.clearCompletedTransition()
		return
	}
	if bs.completedSessionId == "" && status.SessionId == "" && bs.completedProvider != status.Provider {
		bs.clearCompletedTransition()
		return
	}
	status.PrevState = bs.completedPrevState
	status.CompletedAt = bs.completedAt
}

func (bs *blockState) clearCompletedTransition() {
	bs.completedPrevState = ""
	bs.completedAt = 0
	bs.completedProvider = ""
	bs.completedSessionId = ""
}

func attachPrevState(next *AgentStatus, prev *AgentStatus) {
	if next == nil {
		return
	}
	if next.State == StateIdle {
		return
	}
	if prev == nil {
		next.PrevState = ""
		return
	}
	// canonicalLocked returns a defensive copy, so mutating next here is safe.
	next.PrevState = prev.State
}

// sameStatus reports equality of the two canonical statuses and, when they
// differ, returns the first field name that differed (diffField). The diffField
// is consumed by the agent.status/emit-decide pslog probe to pin down which
// single field flipped a "same state" re-fire to "must emit". A nil side is
// not a field diff and yields "".
func sameStatus(a *AgentStatus, b *AgentStatus) (bool, string) {
	if a == nil || b == nil {
		return a == nil && b == nil, ""
	}
	// UpdatedAt, ActiveSince are intentionally excluded from comparison.
	// Hook reports may carry a new timestamp on each invocation even when
	// the semantic state (state, phase, source) is unchanged. Including them
	// would suppress valid state-change events after the user acks the badge,
	// because the new UpdatedAt would always differ from the previous value.
	type fieldCmp struct {
		name string
		eq   bool
	}
	fields := []fieldCmp{
		{"blockid", a.BlockId == b.BlockId},
		{"provider", a.Provider == b.Provider},
		{"sessionid", a.SessionId == b.SessionId},
		{"state", a.State == b.State},
		{"phase", a.Phase == b.Phase},
		{"source", a.Source == b.Source},
		{"confidence", a.Confidence == b.Confidence},
		{"reason", a.Reason == b.Reason},
		// intentional: Message / ToolName are user/tool content; we report their
		// field-name when they differ but never their values (see pslog privacy).
		{"message", a.Message == b.Message},
		{"toolname", a.ToolName == b.ToolName},
		{"seq", a.Seq == b.Seq},
		{"expiresat", a.ExpiresAt == b.ExpiresAt},
	}
	for _, f := range fields {
		if !f.eq {
			return false, f.name
		}
	}
	return true, ""
}

// emitStatusDecisionEvent writes the agent.status/emit-decide pslog record
// from inside report()/releaseLocked(): whether the canonical status changed
// and, when it changed, the single field whose diff flipped sameStatus to false.
// WillEmit (the bool returned to the caller) is recorded as Outcome so a grep
// on "noemit" surfaces the "absorbed a re-fire" path that symptom A blames.
// All references are opaque: diffField is a field-name only (e.g. "state"),
// never the field value. prevState/nextState are not droppable into the v1
// Event schema (no field for them without misuse), so the state timeseries is
// reconstructed from the publish/hook-send probes, not from this decision
// point. sessionId is best-effort: present on the report() path, empty on
// release(), so the cross-process traceId still seeds by blockId alone when
// absent.
//
// The probe is a no-op unless pslog is enabled (debug:pslog setting on); the
// gate short-circuits inside AppendEvent, so the cost in normal builds is one
// nil-check plus the struct build here.
func emitStatusDecisionEvent(path string, blockId string, sessionId string, prev *AgentStatus, next *AgentStatus, willEmit bool, diffField string) {
	traceId := pslog.MakeAgentTraceId(blockId, sessionId)
	sessionRef := pslog.MakeSessionRef(sessionId)
	outcome := "noemit"
	if willEmit {
		outcome = "emit"
	}
	_ = path // path intentionally not on the wire (one family event covers both callers).
	_ = prev
	_ = next
	pslog.AppendEvent(pslog.Event{
		Name:       "agent.status",
		Stage:      "emit-decide",
		TraceId:    traceId,
		BlockId:    blockId,
		SessionRef: sessionRef,
		Outcome:    outcome,
		Reason:     diffField,
	})
}
