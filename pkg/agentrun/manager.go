// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentrun

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// Sentinel error codes surfaced through the wsh RPC layer (Pack 3) and the
// CLI. Wrap with %w so callers can errors.Is.
var (
	ErrUsage            = errors.New("E_USAGE")
	ErrConcurrencyLimit = errors.New("E_CONCURRENCY_LIMIT")
	ErrNotFound         = errors.New("E_NOT_FOUND")
	ErrBusy             = errors.New("E_BUSY")
	ErrInvalidState     = errors.New("E_INVALID_STATE")
)

// agentRun is the manager-side record of one headless run. All fields are
// guarded by Manager.mu unless noted (session, logWriter, unsub and
// turnTimeout are immutable after Start/Send setup).
type agentRun struct {
	RunID  string
	Source string
	// SessionID is the agent's own session id ("" until get_state resolves
	// it for fresh sessions).
	SessionID string
	// mgrKey is the chat.Manager registry key ("source/id"), updated when a
	// transient key is promoted to the real session id.
	mgrKey      string
	SessionFile string
	ProjectPath string
	Provider    string
	Model       string
	HeroID      string
	Requester   string
	Title       string

	State     RunState
	PrevState RunState
	Phase     RunPhase
	ToolName  string
	TurnCount int

	LastSeq           uint64
	LastAssistantText string
	// ChainDepth is the delegation hop count inherited from StartRequest
	// (AL-2a chain budget); guarded by Manager.mu.
	ChainDepth int
	Error      string
	StderrTail string
	LogPath    string
	Usage      *chat.ChatUsage

	CreatedAt int64
	UpdatedAt int64
	StartedAt int64
	EndedAt   int64

	// session / unsub / logWriter are set during Start before events can
	// arrive; read without Manager.mu afterwards.
	session   *chat.Session
	unsub     func()
	logWriter *runLogWriter
	cleanupFn func()

	timeoutTimer   *time.Timer
	turnTimeout    time.Duration
	waiters        []chan struct{}
	lastProgressAt int64
}

// Manager owns the headless runs. All public methods are safe for concurrent
// use.
type Manager struct {
	cfg ManagerConfig

	mu            sync.Mutex
	runs          map[string]*agentRun
	order         []string // runIds in creation order (eviction scans front first)
	onStateChange func(RunSnapshot)
	onProgress    func(RunSnapshot)
	envProvider   func(StartRequest) ([]string, func())

	// Background close-convergence sweeper (lazily started on the first
	// Start, same shape as chat.Manager's lazy sweepLoop). sweepDone is
	// closed by Stop; sweepStopOnce makes Stop idempotent.
	sweepStarted  bool
	sweepDone     chan struct{}
	sweepStopOnce sync.Once
}

var (
	defaultMgrOnce sync.Once
	defaultMgrInst *Manager
)

// DefaultManager returns the process-wide headless run manager.
func DefaultManager() *Manager {
	defaultMgrOnce.Do(func() {
		defaultMgrInst = NewManager(ManagerConfig{})
	})
	return defaultMgrInst
}

// NewManager builds a Manager, resolving zero-value config fields to
// production defaults.
func NewManager(cfg ManagerConfig) *Manager {
	if cfg.ChatManager == nil {
		cfg.ChatManager = chat.DefaultManager()
	}
	if cfg.ProviderResolver == nil {
		cfg.ProviderResolver = chat.ProviderForSource
	}
	if cfg.RegisterLiveFn == nil {
		cfg.RegisterLiveFn = aisessions.RegisterLiveSession
	}
	if cfg.LogDir == "" {
		cfg.LogDir = defaultLogDir()
	}
	if cfg.MaxConcurrent <= 0 {
		cfg.MaxConcurrent = DefaultMaxConcurrentRuns
	}
	if cfg.MaxResident <= 0 {
		cfg.MaxResident = DefaultMaxResidentRuns
		if cfg.MaxConcurrent > cfg.MaxResident {
			cfg.MaxResident = cfg.MaxConcurrent
		}
	}
	if cfg.DefaultTimeout <= 0 {
		cfg.DefaultTimeout = DefaultTurnTimeout
	}
	if cfg.AbortGrace <= 0 {
		cfg.AbortGrace = DefaultAbortGrace
	}
	if cfg.SweepInterval <= 0 {
		cfg.SweepInterval = DefaultSweepInterval
	}
	return &Manager{
		cfg:           cfg,
		runs:          map[string]*agentRun{},
		onStateChange: cfg.OnStateChange,
		envProvider:   cfg.EnvProvider,
	}
}

// SetEnvProvider installs a per-run environment hook (used by wshserver to
// inject least-privilege scoped wsh token files into headless subprocesses).
func (m *Manager) SetEnvProvider(fn func(StartRequest) ([]string, func())) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.envProvider = fn
}

// SetOnStateChange replaces the state-change observer (tests and Pack 3
// wiring). The callback fires only after Manager.mu is released.
func (m *Manager) SetOnStateChange(fn func(RunSnapshot)) {
	m.mu.Lock()
	m.onStateChange = fn
	m.mu.Unlock()
}

// ChainOnStateChange wraps the currently installed state-change observer: fn
// runs first, then the previously installed observer (if any). Unlike
// SetOnStateChange this never replaces an existing listener, so independent
// consumers (e.g. the Event_AgentRun bridge and workflow-hook wiring) can
// coexist regardless of install order. The callbacks fire only after
// Manager.mu is released (same contract as SetOnStateChange).
func (m *Manager) ChainOnStateChange(fn func(RunSnapshot)) {
	if fn == nil {
		return
	}
	m.mu.Lock()
	prev := m.onStateChange
	m.onStateChange = func(snap RunSnapshot) {
		fn(snap)
		if prev != nil {
			prev(snap)
		}
	}
	m.mu.Unlock()
}

// SetOnProgress installs a live progress observer that fires on phase/tool/
// sessionId changes and throttled streaming text updates without altering
// OnStateChange's strict state-transition contract.
func (m *Manager) SetOnProgress(fn func(RunSnapshot)) {
	m.mu.Lock()
	m.onProgress = fn
	m.mu.Unlock()
}

func (m *Manager) now() time.Time {
	if m.cfg.NowFn == nil {
		return time.Now()
	}
	return m.cfg.NowFn()
}

// runTitle derives the live-registry title: explicit override, else the first
// non-empty prompt line, whitespace-normalized, bounded to 48 runes. The bound
// must be rune-based, never a byte slice: CJK/emoji titles sliced at 60 bytes
// would split a UTF-8 sequence and emit U+FFFD in the UI.
func runTitle(req StartRequest) string {
	if t := strings.TrimSpace(req.Title); t != "" {
		return t
	}
	for _, line := range strings.Split(req.Prompt, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		normalized := strings.Join(strings.Fields(trimmed), " ")
		runes := []rune(normalized)
		if len(runes) > 48 {
			normalized = string(runes[:48]) + "…"
		}
		return normalized
	}
	return ""
}

// newRunId returns "r-" + 8 random bytes as hex.
func newRunId() string {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		// crypto/rand failure is practically unrecoverable here; degrade to a
		// time-based id rather than failing the whole run.
		return fmt.Sprintf("r-%x", time.Now().UnixNano())
	}
	return "r-" + hex.EncodeToString(b[:])
}

// Start starts a new headless run: it resolves (or spawns) the underlying
// chat session, registers it in the AI Sessions live registry, opens the JSONL
// run log, attaches the event consumer BEFORE dispatching the prompt (so the
// first turn's events cannot be missed), and returns immediately with the
// initial snapshot — the turn itself streams in the background.
func (m *Manager) Start(ctx context.Context, req StartRequest) (RunSnapshot, error) {
	if strings.TrimSpace(req.Source) == "" {
		return RunSnapshot{}, fmt.Errorf("%w: source is required", ErrUsage)
	}
	if strings.TrimSpace(req.Prompt) == "" {
		return RunSnapshot{}, fmt.Errorf("%w: prompt is required", ErrUsage)
	}
	// AL-2a chain budget: reject runaway delegation before anything is
	// spawned. ErrChainDepthExceeded is non-retryable at the same depth.
	if _, err := CheckChainDepth(req.ChainDepth, DefaultMaxChainDepth); err != nil {
		return RunSnapshot{}, err
	}

	// Concurrency gate: executing runs (queued/sending/streaming) are bounded by
	// MaxConcurrent; all non-closed runs (warm idle sessions included) are
	// bounded by MaxResident. When the resident cap is hit, evict the oldest
	// evictable run (idle, aborted or error — none of them has a turn in
	// flight) to make room; if every resident is executing, reject with
	// ErrConcurrencyLimit.
	for {
		m.mu.Lock()
		m.ensureSweepLoopLocked()
		executing, resident := 0, 0
		for _, r := range m.runs {
			if r.State != StateClosed {
				resident++
			}
			if isExecutingState(r.State) {
				executing++
			}
		}
		if executing >= m.cfg.MaxConcurrent {
			summary := m.executingSummaryLocked()
			m.mu.Unlock()
			return RunSnapshot{}, fmt.Errorf("%w: max concurrent headless runs (%d) reached, active: %s", ErrConcurrencyLimit, m.cfg.MaxConcurrent, summary)
		}
		if resident < m.cfg.MaxResident {
			m.mu.Unlock()
			break
		}
		oldestEvictableID, ok := m.oldestEvictableRunIDLocked()
		if !ok {
			summary := m.executingSummaryLocked()
			m.mu.Unlock()
			// Wording kept stable ("no idle run can be evicted"): this branch is
			// only reachable when every resident run is executing, so there
			// indeed is no idle run to evict.
			return RunSnapshot{}, fmt.Errorf("%w: max resident headless runs (%d) reached and no idle run can be evicted, active: %s", ErrConcurrencyLimit, m.cfg.MaxResident, summary)
		}
		m.mu.Unlock()
		if _, err := m.Close(oldestEvictableID); err != nil {
			return RunSnapshot{}, fmt.Errorf("evicting idle/dead run %s at resident cap (%d): %w", oldestEvictableID, m.cfg.MaxResident, err)
		}
	}

	projectPath := wavebase.ExpandHomeDirSafe(req.ProjectPath)
	sessionDir := wavebase.ExpandHomeDirSafe(req.SessionDir)

	provider, err := m.cfg.ProviderResolver(req.Source)
	if err != nil {
		return RunSnapshot{}, err
	}
	m.mu.Lock()
	envProv := m.envProvider
	m.mu.Unlock()
	var extraEnv []string
	var cleanupFn func()
	if envProv != nil {
		extraEnv, cleanupFn = envProv(req)
	}
	releaseCleanup := func() {
		if cleanupFn != nil {
			fn := cleanupFn
			cleanupFn = nil
			fn()
		}
	}

	opts := chat.StartOptions{
		SessionID:    req.SessionID,
		ProjectPath:  projectPath,
		Provider:     req.Provider,
		Model:        req.Model,
		SessionDir:   sessionDir,
		NoExtensions: req.NoExtensions,
		Env:          extraEnv,
	}
	session, _, sessionKey, err := m.cfg.ChatManager.Ensure(ctx, provider, opts)
	if err != nil {
		releaseCleanup()
		return RunSnapshot{}, err
	}

	// Best-effort state snapshot (1500ms): resolve the real session id and
	// session file so the run is discoverable and re-attachable immediately.
	sessionID := req.SessionID
	sessionFile := ""
	stateCtx, cancelState := context.WithTimeout(context.Background(), 1500*time.Millisecond)
	if st, stErr := session.GetState(stateCtx); stErr == nil && st != nil {
		if st.SessionID != "" {
			sessionID = st.SessionID
		}
		sessionFile = st.SessionFile
	}
	cancelState()
	if req.SessionID == "" && sessionID != "" {
		// Fresh session: pi assigned its real id; promote the transient key so
		// later requests (SSE follow, resume) find the live subprocess.
		m.cfg.ChatManager.PromoteSession(provider.Source(), sessionKey, sessionID, session)
		sessionKey = provider.Source() + "/" + sessionID
	}
	if sessionID != "" {
		nowMS := m.now().UnixMilli()
		summary := aisessions.SessionSummary{
			Source:      provider.Source(),
			ID:          sessionID,
			Title:       runTitle(req),
			TitleSource: "live",
			ProjectPath: projectPath,
			CreatedAt:   nowMS,
			UpdatedAt:   nowMS,
			FilePath:    sessionFile,
		}
		summary.Key = aisessions.StableKey(summary.Source, summary.ID, summary.FilePath)
		m.cfg.RegisterLiveFn(summary)
	}

	runId := newRunId()
	writer, err := newRunLogWriter(m.cfg.LogDir, runId)
	if err != nil {
		releaseCleanup()
		return RunSnapshot{}, err
	}
	nowMS := m.now().UnixMilli()
	run := &agentRun{
		RunID:       runId,
		Source:      provider.Source(),
		SessionID:   sessionID,
		mgrKey:      sessionKey,
		SessionFile: sessionFile,
		ProjectPath: projectPath,
		Provider:    req.Provider,
		Model:       req.Model,
		HeroID:      req.HeroID,
		Requester:   req.Requester,
		Title:       runTitle(req),
		ChainDepth:  req.ChainDepth,
		State:       StateQueued,
		CreatedAt:   nowMS,
		UpdatedAt:   nowMS,
		turnTimeout: m.cfg.DefaultTimeout,
		session:     session,
		logWriter:   writer,
		cleanupFn:   cleanupFn,
		LogPath:     writer.Path(),
	}
	if req.Timeout > 0 {
		run.turnTimeout = req.Timeout
	}

	m.mu.Lock()
	m.runs[runId] = run
	m.order = append(m.order, runId)
	m.evictLocked()
	m.mu.Unlock()

	// Attach before the first prompt: the atomic replay + live handoff means
	// no first-turn event can slip between subscription and dispatch.
	replayed, _, unsub := session.Attach(0, func(evt chat.ChatEvent) {
		m.handleEvent(run, evt)
	})
	m.mu.Lock()
	run.unsub = unsub
	run.StartedAt = m.now().UnixMilli()
	run.UpdatedAt = run.StartedAt
	m.startTurnTimerLocked(run)
	snap, changed := m.transitionLocked(run, StateSending)
	cb := m.onStateChange
	m.mu.Unlock()
	if changed && cb != nil {
		cb(snap)
	}

	// A resumed session may have buffered history from earlier turns (Attach
	// replays it); record it log-only so the JSONL log starts from a
	// consistent point without driving the state machine. Replayed turns
	// belong to earlier runs: letting them through handleEvent would flip the
	// freshly started run to idle (and publish a spurious "session complete"
	// state change) before the new prompt is even dispatched. Fresh sessions
	// replay nothing.
	for _, evt := range replayed {
		m.handleReplayEvent(run, evt)
	}

	if err := session.PromptWithOptions(ctx, chat.PromptOptions{Message: req.Prompt}); err != nil {
		m.mu.Lock()
		m.stopTurnTimerLocked(run)
		run.unsub = nil
		run.Error = fmt.Sprintf("prompt rejected: %v", err)
		run.EndedAt = m.now().UnixMilli()
		run.UpdatedAt = run.EndedAt
		snap, changed := m.transitionLocked(run, StateError)
		m.wakeWaitersLocked(run)
		cb := m.onStateChange
		m.mu.Unlock()
		unsub()
		_ = writer.Close()
		if changed && cb != nil {
			cb(snap)
		}
		return snap, fmt.Errorf("prompt rejected: %w", err)
	}

	m.mu.Lock()
	fresh := run.snapshotLocked()
	m.mu.Unlock()
	return fresh, nil
}

// ResetChainDepth zeroes the delegation hop count of an existing run so a
// human can continue the chain after the budget was consumed (AL-2a). The
// run's session stays warm; only the budget counter is reset.
func (m *Manager) ResetChainDepth(runId string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	run, ok := m.runs[runId]
	if !ok {
		return fmt.Errorf("%w: run %q not found", ErrNotFound, runId)
	}
	run.ChainDepth = 0
	run.UpdatedAt = m.now().UnixMilli()
	return nil
}

// handleReplayEvent records one replayed history event (from Attach's ring
// replay) without driving the run: it only appends to the JSONL log, advances
// LastSeq and backfills an empty SessionID. State transitions, snapshot
// fields, timers, wake-ups and callbacks are never touched by replayed
// history — those belong to live events of the current turn.
func (m *Manager) handleReplayEvent(run *agentRun, evt chat.ChatEvent) {
	if w := run.logWriter; w != nil {
		_ = w.Append(evt)
	}
	m.mu.Lock()
	run.LastSeq = evt.Seq
	if run.SessionID == "" && evt.SessionID != "" {
		run.SessionID = evt.SessionID
	}
	m.mu.Unlock()
}

// handleEvent consumes one mapped chat event for a run: it appends to the
// JSONL log, updates the snapshot fields, drives the state machine, and wakes
// Wait callers on turn boundaries. It runs on the session's event goroutine.
func (m *Manager) handleEvent(run *agentRun, evt chat.ChatEvent) {
	if w := run.logWriter; w != nil {
		_ = w.Append(evt)
	}
	m.mu.Lock()
	run.LastSeq = evt.Seq
	nowMS := m.now().UnixMilli()
	run.UpdatedAt = nowMS
	prevPhase := run.Phase
	prevTool := run.ToolName
	var snap RunSnapshot
	var changed bool
	var progressSnap RunSnapshot
	var progressChanged bool
	var needSessionResolve bool
	switch evt.Type {
	case chat.ThreadStart, chat.TurnStart:
		if evt.Type == chat.TurnStart {
			run.TurnCount++
			run.LastAssistantText = ""
		}
		// Entering a new active turn clears any EndedAt left over from a
		// previous transient TurnEnd so active/timedOut snapshots never
		// expose a stale endedAt < updatedAt.
		run.EndedAt = 0
		run.Phase = PhaseThinking
		snap, changed = m.transitionLocked(run, StateStreaming)
		if !changed {
			progressSnap = run.snapshotLocked()
			progressChanged = true
		}
	case chat.ThinkingDelta:
		run.Phase = PhaseThinking
		snap, changed = m.transitionLocked(run, StateStreaming)
		if !changed && (prevPhase != run.Phase || nowMS-run.lastProgressAt >= 250) {
			run.lastProgressAt = nowMS
			progressSnap = run.snapshotLocked()
			progressChanged = true
		}
	case chat.ToolCallStart, chat.ToolCallUpdate:
		run.Phase = PhaseTool
		run.ToolName = evt.ToolName
		snap, changed = m.transitionLocked(run, StateStreaming)
		if !changed && (prevPhase != run.Phase || prevTool != run.ToolName) {
			run.lastProgressAt = nowMS
			progressSnap = run.snapshotLocked()
			progressChanged = true
		}
	case chat.ToolCallEnd:
		run.Phase = PhaseThinking
		run.ToolName = ""
		snap, changed = m.transitionLocked(run, StateStreaming)
		if !changed && (prevPhase != run.Phase || prevTool != run.ToolName) {
			run.lastProgressAt = nowMS
			progressSnap = run.snapshotLocked()
			progressChanged = true
		}
	case chat.AssistantDelta:
		run.Phase = PhaseReply
		run.LastAssistantText += evt.Text
		if len(run.LastAssistantText) > MaxAssistantTextBytes {
			run.LastAssistantText = run.LastAssistantText[len(run.LastAssistantText)-MaxAssistantTextBytes:]
		}
		snap, changed = m.transitionLocked(run, StateStreaming)
		if !changed && (prevPhase != run.Phase || nowMS-run.lastProgressAt >= 150) {
			run.lastProgressAt = nowMS
			progressSnap = run.snapshotLocked()
			progressChanged = true
		}
	case chat.Usage:
		if evt.Usage != nil {
			u := *evt.Usage
			run.Usage = &u
		}
	case chat.TurnEnd:
		if evt.Usage != nil {
			u := *evt.Usage
			run.Usage = &u
		}
		m.stopTurnTimerLocked(run)
		run.Phase = PhaseNone
		run.ToolName = ""
		run.EndedAt = run.UpdatedAt
		if run.State != StateAborted && run.State != StateClosed {
			snap, changed = m.transitionLocked(run, StateIdle)
			if !changed && run.LastAssistantText != "" {
				// Even if already idle, publish final assistant text so listeners never drop a reply.
				progressSnap = run.snapshotLocked()
				progressChanged = true
			}
		}
		if run.SessionID == "" && run.session != nil {
			needSessionResolve = true
		}
		m.wakeWaitersLocked(run)
	case chat.TurnFailed:
		m.stopTurnTimerLocked(run)
		run.Phase = PhaseNone
		run.ToolName = ""
		run.EndedAt = run.UpdatedAt
		if run.Error == "" {
			run.Error = evt.Error
		} else {
			run.Error = run.Error + "; " + evt.Error
		}
		if sess := run.session; sess != nil {
			run.StderrTail = sess.StderrTail()
		}
		if run.State != StateAborted && run.State != StateClosed {
			snap, changed = m.transitionLocked(run, StateError)
		}
		m.wakeWaitersLocked(run)
	}
	cb := m.onStateChange
	progCb := m.onProgress
	m.mu.Unlock()
	if changed && cb != nil {
		cb(snap)
	} else if progressChanged && progCb != nil {
		progCb(progressSnap)
	}
	if needSessionResolve {
		go m.resolveSessionIDAsync(run.RunID)
	}
}

// resolveSessionIDAsync backfills run.SessionID after cold subprocess boot
// (e.g. Windows pi taking >1.5s on Start) and notifies progress observers.
func (m *Manager) resolveSessionIDAsync(runId string) {
	m.mu.Lock()
	run := m.runs[runId]
	if run == nil || run.SessionID != "" || run.session == nil || run.State == StateClosed {
		m.mu.Unlock()
		return
	}
	sess := run.session
	source := run.Source
	oldKey := run.mgrKey
	projectPath := run.ProjectPath
	title := run.Title
	m.mu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	st, err := sess.GetState(ctx)
	cancel()
	if err != nil || st == nil || st.SessionID == "" {
		return
	}

	m.cfg.ChatManager.PromoteSession(source, oldKey, st.SessionID, sess)
	nowMS := m.now().UnixMilli()
	summary := aisessions.SessionSummary{
		Source:      source,
		ID:          st.SessionID,
		Title:       title,
		TitleSource: "live",
		ProjectPath: projectPath,
		CreatedAt:   nowMS,
		UpdatedAt:   nowMS,
		FilePath:    st.SessionFile,
	}
	summary.Key = aisessions.StableKey(summary.Source, summary.ID, summary.FilePath)
	m.cfg.RegisterLiveFn(summary)

	m.mu.Lock()
	var snap RunSnapshot
	var progCb func(RunSnapshot)
	if r := m.runs[runId]; r != nil && r.SessionID == "" {
		r.SessionID = st.SessionID
		r.SessionFile = st.SessionFile
		r.mgrKey = source + "/" + st.SessionID
		r.UpdatedAt = nowMS
		snap = r.snapshotLocked()
		progCb = m.onProgress
	}
	m.mu.Unlock()
	if progCb != nil && snap.RunID != "" {
		progCb(snap)
	}
}

// handleTimeout is the per-turn timer callback: record the timeout error and
// ask the agent to stop. State settles when the agent's turn events arrive; a
// grace watcher force-closes the run if the agent never responds (same safety
// net as the explicit Abort path).
func (m *Manager) handleTimeout(runId string) {
	m.mu.Lock()
	run := m.runs[runId]
	if run == nil || run.State == StateClosed {
		m.mu.Unlock()
		return
	}
	run.Error = fmt.Sprintf("E_TIMEOUT: turn timed out after %s", run.turnTimeout)
	run.UpdatedAt = m.now().UnixMilli()
	sess := run.session
	m.mu.Unlock()
	if sess != nil {
		_ = sess.Abort(context.Background())
	}
	go m.abortGraceWatch(runId)
}

// Send delivers another user message into an existing run. While a turn is
// running, only steer/followUp are accepted (E_BUSY otherwise). From
// idle/aborted/error it starts a fresh turn.
func (m *Manager) Send(ctx context.Context, req SendRequest) (RunSnapshot, error) {
	if strings.TrimSpace(req.Message) == "" {
		return RunSnapshot{}, fmt.Errorf("%w: message is required", ErrUsage)
	}
	m.mu.Lock()
	run := m.runs[req.RunID]
	if run == nil {
		m.mu.Unlock()
		return RunSnapshot{}, fmt.Errorf("%w: run %q", ErrNotFound, req.RunID)
	}
	snap := run.snapshotLocked()
	if run.State == StateClosed {
		m.mu.Unlock()
		return snap, fmt.Errorf("%w: run %q is closed", ErrInvalidState, req.RunID)
	}
	sess := run.session
	if sess == nil || sess.State() == chat.StateClosed {
		m.mu.Unlock()
		return snap, fmt.Errorf("%w: underlying chat session is closed", ErrInvalidState)
	}
	switch run.State {
	case StateSending, StateStreaming:
		if req.StreamingBehavior == "" {
			m.mu.Unlock()
			return snap, fmt.Errorf("%w: a turn is already running; pass streamingBehavior steer/followUp to queue this message", ErrBusy)
		}
		m.mu.Unlock()
		// steer/followUp: the running turn keeps its state and its timer.
		if err := sess.PromptWithOptions(ctx, chat.PromptOptions{
			Message:           req.Message,
			StreamingBehavior: req.StreamingBehavior,
		}); err != nil {
			return snap, err
		}
		if fresh, ok := m.Get(req.RunID); ok {
			return fresh, nil
		}
		return snap, nil
	case StateIdle, StateAborted, StateError:
		run.LastAssistantText = ""
		run.Error = ""
		run.EndedAt = 0
		if req.Timeout > 0 {
			run.turnTimeout = req.Timeout
		}
		m.startTurnTimerLocked(run)
		snap, changed := m.transitionLocked(run, StateSending)
		cb := m.onStateChange
		m.mu.Unlock()
		if changed && cb != nil {
			cb(snap)
		}
		if err := sess.PromptWithOptions(ctx, chat.PromptOptions{Message: req.Message}); err != nil {
			m.mu.Lock()
			m.stopTurnTimerLocked(run)
			run.Error = fmt.Sprintf("prompt rejected: %v", err)
			run.EndedAt = m.now().UnixMilli()
			run.UpdatedAt = run.EndedAt
			errSnap, changed := m.transitionLocked(run, StateError)
			m.wakeWaitersLocked(run)
			cb := m.onStateChange
			m.mu.Unlock()
			if changed && cb != nil {
				cb(errSnap)
			}
			return errSnap, fmt.Errorf("prompt rejected: %w", err)
		}
		return m.getSnapshot(req.RunID), nil
	default: // StateQueued: Start is still dispatching the first prompt.
		m.mu.Unlock()
		return snap, fmt.Errorf("%w: run is still starting", ErrBusy)
	}
}

// Get returns the current snapshot of a run.
func (m *Manager) Get(runId string) (RunSnapshot, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	run, ok := m.runs[runId]
	if !ok {
		return RunSnapshot{}, false
	}
	return run.snapshotLocked(), true
}

// getSnapshot returns the snapshot of a run or the zero snapshot when
// absent (internal convenience for paths that already validated existence).
func (m *Manager) getSnapshot(runId string) RunSnapshot {
	snap, _ := m.Get(runId)
	return snap
}

// List returns snapshots newest first, filtered.
func (m *Manager) List(filter ListFilter) []RunSnapshot {
	m.mu.Lock()
	defer m.mu.Unlock()
	rtn := make([]RunSnapshot, 0, len(m.runs))
	for i := len(m.order) - 1; i >= 0; i-- {
		run := m.runs[m.order[i]]
		if run == nil {
			continue
		}
		if filter.Source != "" && run.Source != filter.Source {
			continue
		}
		if filter.HeroID != "" && run.HeroID != filter.HeroID {
			continue
		}
		if filter.State != "" && run.State != filter.State {
			continue
		}
		if filter.ActiveOnly && run.State == StateClosed {
			continue
		}
		if filter.Limit > 0 && len(rtn) >= filter.Limit {
			break
		}
		rtn = append(rtn, run.snapshotLocked())
	}
	return rtn
}

// FindBySession returns the newest run for an agent source+session id.
func (m *Manager) FindBySession(source, sessionId string) (RunSnapshot, bool) {
	if sessionId == "" {
		return RunSnapshot{}, false
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	for i := len(m.order) - 1; i >= 0; i-- {
		run := m.runs[m.order[i]]
		if run == nil {
			continue
		}
		if run.Source == source && run.SessionID == sessionId {
			return run.snapshotLocked(), true
		}
	}
	return RunSnapshot{}, false
}

// Logs returns a run's events after sinceSeq. A live session answers from its
// in-memory ring; if the ring overflowed (dropped) or the session is gone,
// the on-disk JSONL log fills in (with dropped=true when data was lost).
func (m *Manager) Logs(runId string, sinceSeq uint64, limit int) ([]chat.ChatEvent, bool, error) {
	m.mu.Lock()
	run := m.runs[runId]
	if run == nil {
		m.mu.Unlock()
		return nil, false, fmt.Errorf("%w: run %q", ErrNotFound, runId)
	}
	sess := run.session
	logPath := run.LogPath
	m.mu.Unlock()

	if sess != nil && sess.State() != chat.StateClosed {
		replayed, dropped, _ := sess.Attach(sinceSeq, nil)
		if !dropped {
			return limitEvents(replayed, sinceSeq, limit), false, nil
		}
		if logPath != "" {
			events, err := ReadLogEvents(logPath, sinceSeq, limit)
			return events, true, err
		}
		return limitEvents(replayed, sinceSeq, limit), true, nil
	}
	events, err := ReadLogEvents(logPath, sinceSeq, limit)
	return events, false, err
}

// limitEvents applies the ReadLogEvents limit rule to an in-memory slice.
func limitEvents(events []chat.ChatEvent, sinceSeq uint64, limit int) []chat.ChatEvent {
	if limit <= 0 || len(events) <= limit {
		return events
	}
	if sinceSeq > 0 {
		return events[:limit]
	}
	return events[len(events)-limit:]
}

// Abort interrupts a run's in-flight turn. It flips the run to aborted
// immediately, asks the agent to stop, and schedules a grace watcher that
// force-closes the run if the underlying session is still running after
// AbortGrace (so an unresponsive agent can never leak a subprocess).
func (m *Manager) Abort(ctx context.Context, runId string) (RunSnapshot, error) {
	m.mu.Lock()
	run := m.runs[runId]
	if run == nil {
		m.mu.Unlock()
		return RunSnapshot{}, fmt.Errorf("%w: run %q", ErrNotFound, runId)
	}
	if run.State == StateClosed {
		snap := run.snapshotLocked()
		m.mu.Unlock()
		return snap, nil
	}
	m.stopTurnTimerLocked(run)
	sess := run.session
	wasActive := isActiveRunState(run.State)
	var snap RunSnapshot
	var changed bool
	if wasActive {
		run.EndedAt = m.now().UnixMilli()
		run.UpdatedAt = run.EndedAt
		snap, changed = m.transitionLocked(run, StateAborted)
		m.wakeWaitersLocked(run)
	} else {
		snap = run.snapshotLocked()
	}
	cb := m.onStateChange
	m.mu.Unlock()
	if changed && cb != nil {
		cb(snap)
	}

	go m.abortGraceWatch(runId)
	if sess != nil {
		_ = sess.Abort(ctx)
	}
	return snap, nil
}

// abortGraceWatch force-closes a run whose session is still running after the
// abort grace period.
func (m *Manager) abortGraceWatch(runId string) {
	timer := time.NewTimer(m.cfg.AbortGrace)
	defer timer.Stop()
	<-timer.C
	m.mu.Lock()
	run := m.runs[runId]
	var sess *chat.Session
	if run != nil {
		sess = run.session
	}
	m.mu.Unlock()
	if sess != nil && sess.State() == chat.StateRunning {
		_, _ = m.Close(runId)
	}
}

// Close tears a run down: stops the turn timer, unsubscribes from events,
// closes the JSONL log, closes the underlying chat session (manager registry
// + direct session close), and flips the run to closed. Idempotent.
func (m *Manager) Close(runId string) (RunSnapshot, error) {
	m.mu.Lock()
	run := m.runs[runId]
	if run == nil {
		m.mu.Unlock()
		return RunSnapshot{}, fmt.Errorf("%w: run %q", ErrNotFound, runId)
	}
	if run.State == StateClosed {
		snap := run.snapshotLocked()
		m.mu.Unlock()
		return snap, nil
	}
	m.stopTurnTimerLocked(run)
	unsub := run.unsub
	run.unsub = nil
	writer := run.logWriter
	cleanupFn := run.cleanupFn
	run.cleanupFn = nil
	sess := run.session
	mgrKey := run.mgrKey
	if run.EndedAt == 0 {
		run.EndedAt = m.now().UnixMilli()
	}
	run.UpdatedAt = run.EndedAt
	snap, changed := m.transitionLocked(run, StateClosed)
	m.wakeWaitersLocked(run)
	cb := m.onStateChange
	m.mu.Unlock()

	if changed && cb != nil {
		cb(snap)
	}
	if unsub != nil {
		unsub()
	}
	if writer != nil {
		_ = writer.Close()
	}
	if mgrKey != "" {
		if source, id, ok := strings.Cut(mgrKey, "/"); ok {
			m.cfg.ChatManager.Close(source, id)
		}
	}
	if sess != nil {
		_ = sess.Close()
	}
	if cleanupFn != nil {
		cleanupFn()
	}
	return snap, nil
}

// Wait blocks until the run leaves the active states (queued/sending/
// streaming) — i.e. the current turn ended (idle/aborted/error/closed) — or
// ctx is cancelled.
func (m *Manager) Wait(ctx context.Context, runId string) (RunSnapshot, error) {
	for {
		m.mu.Lock()
		run, ok := m.runs[runId]
		if !ok {
			m.mu.Unlock()
			return RunSnapshot{}, fmt.Errorf("%w: run %q", ErrNotFound, runId)
		}
		if !isActiveRunState(run.State) {
			snap := run.snapshotLocked()
			m.mu.Unlock()
			return snap, nil
		}
		ch := make(chan struct{})
		run.waiters = append(run.waiters, ch)
		m.mu.Unlock()

		select {
		case <-ch:
		case <-ctx.Done():
			m.mu.Lock()
			if r := m.runs[runId]; r != nil {
				for i, w := range r.waiters {
					if w == ch {
						r.waiters = append(r.waiters[:i], r.waiters[i+1:]...)
						break
					}
				}
			}
			var snap RunSnapshot
			if r := m.runs[runId]; r != nil {
				snap = r.snapshotLocked()
			}
			m.mu.Unlock()
			return snap, ctx.Err()
		}
	}
}

// WaitSettled blocks like Wait, and when the run dips into StateIdle while the
// underlying session is still active (e.g. Pi multi-round tool calls emit
// turn_end -> thread_started -> turn_start), requires the run to remain idle
// for the full settle quiet window before returning. Terminal states
// (aborted/error/closed) and inactive sessions return immediately.
func (m *Manager) WaitSettled(ctx context.Context, runId string, settle time.Duration) (RunSnapshot, error) {
	if settle <= 0 {
		return m.Wait(ctx, runId)
	}
	for {
		snap, err := m.Wait(ctx, runId)
		if err != nil {
			return snap, err
		}
		if snap.State != StateIdle || !snap.AgentActive {
			return snap, nil
		}
		timer := time.NewTimer(settle)
		pollInterval := settle / 10
		if pollInterval < 10*time.Millisecond {
			pollInterval = 10 * time.Millisecond
		}
		if pollInterval > 250*time.Millisecond {
			pollInterval = 250 * time.Millisecond
		}
		ticker := time.NewTicker(pollInterval)
		reentered := false
		for !reentered {
			select {
			case <-ctx.Done():
				timer.Stop()
				ticker.Stop()
				m.mu.Lock()
				var cur RunSnapshot
				if r := m.runs[runId]; r != nil {
					cur = r.snapshotLocked()
				}
				m.mu.Unlock()
				return cur, ctx.Err()
			case <-timer.C:
				ticker.Stop()
				m.mu.Lock()
				r := m.runs[runId]
				if r == nil {
					m.mu.Unlock()
					return snap, nil
				}
				cur := r.snapshotLocked()
				m.mu.Unlock()
				if !isActiveRunState(cur.State) {
					return cur, nil
				}
				reentered = true
			case <-ticker.C:
				m.mu.Lock()
				r := m.runs[runId]
				if r == nil {
					m.mu.Unlock()
					timer.Stop()
					ticker.Stop()
					return snap, nil
				}
				cur := r.snapshotLocked()
				m.mu.Unlock()
				if cur.State != StateIdle || !cur.AgentActive {
					timer.Stop()
					ticker.Stop()
					if !isActiveRunState(cur.State) {
						return cur, nil
					}
					reentered = true
				}
			}
		}
	}
}

// transitionLocked applies a state machine edge and returns the snapshot iff
// the state actually changed. Callers must hold m.mu.
func (m *Manager) transitionLocked(run *agentRun, to RunState) (RunSnapshot, bool) {
	if run.State == to || !CanTransition(run.State, to) {
		return RunSnapshot{}, false
	}
	run.PrevState = run.State
	run.State = to
	run.UpdatedAt = m.now().UnixMilli()
	return run.snapshotLocked(), true
}

func (m *Manager) wakeWaitersLocked(run *agentRun) {
	for _, ch := range run.waiters {
		close(ch)
	}
	run.waiters = nil
}

func (m *Manager) stopTurnTimerLocked(run *agentRun) {
	if run.timeoutTimer != nil {
		run.timeoutTimer.Stop()
		run.timeoutTimer = nil
	}
}

func (m *Manager) startTurnTimerLocked(run *agentRun) {
	m.stopTurnTimerLocked(run)
	run.timeoutTimer = time.AfterFunc(run.turnTimeout, func() {
		m.handleTimeout(run.RunID)
	})
}

// evictLocked drops the oldest closed runs once the record count exceeds
// DefaultMaxRecords. Active runs are never evicted.
func (m *Manager) evictLocked() {
	for len(m.order) > DefaultMaxRecords {
		evicted := false
		for i, runId := range m.order {
			if r := m.runs[runId]; r != nil && r.State == StateClosed {
				delete(m.runs, runId)
				m.order = append(m.order[:i], m.order[i+1:]...)
				evicted = true
				break
			}
		}
		if !evicted {
			break
		}
	}
}

// isExecutingState reports whether the run is actively executing a turn
// (queued for dispatch, sending the prompt, or streaming output). Only
// executing runs count against MaxConcurrent; warm idle/aborted/error runs
// merely count toward MaxResident.
func isExecutingState(s RunState) bool {
	return s == StateQueued || s == StateSending || s == StateStreaming
}

// isActiveRunState reports whether the run is currently executing a turn.
func isActiveRunState(s RunState) bool {
	return isExecutingState(s)
}

// executingSummaryLocked renders a compact "active: ..." summary of executing
// runs for the ErrConcurrencyLimit message. Callers must hold m.mu.
func (m *Manager) executingSummaryLocked() string {
	parts := make([]string, 0, len(m.order))
	for _, runId := range m.order {
		r := m.runs[runId]
		if r == nil || !isExecutingState(r.State) {
			continue
		}
		parts = append(parts, fmt.Sprintf("%s(hero=%s,state=%s)", r.RunID, r.HeroID, r.State))
		if len(parts) >= 8 {
			break
		}
	}
	if len(parts) == 0 {
		return "none"
	}
	return strings.Join(parts, ", ")
}

// isEvictableRunState reports whether a run may be evicted at the resident
// cap: idle (warm session), aborted and error (dead sessions, no turn in
// flight). Executing runs are never evicted; closed runs occupy no resident
// slot. Eviction goes through Close, and aborted/error -> closed is a legal
// state machine edge (types.go).
func isEvictableRunState(s RunState) bool {
	return s == StateIdle || s == StateAborted || s == StateError
}

// oldestEvictableRunIDLocked returns the id of the evictable run (idle,
// aborted or error) with the oldest UpdatedAt (creation order breaks ties),
// reporting whether one exists. Callers must hold m.mu.
func (m *Manager) oldestEvictableRunIDLocked() (string, bool) {
	var oldestID string
	var oldestUpdated int64
	for _, runId := range m.order {
		r := m.runs[runId]
		if r == nil || !isEvictableRunState(r.State) {
			continue
		}
		if oldestID == "" || r.UpdatedAt < oldestUpdated {
			oldestID = runId
			oldestUpdated = r.UpdatedAt
		}
	}
	return oldestID, oldestID != ""
}

// ensureSweepLoopLocked lazily starts the close-convergence sweeper exactly
// once (same lazy-start contract as chat.Manager's sweepLoop). Callers must
// hold m.mu.
func (m *Manager) ensureSweepLoopLocked() {
	if m.sweepStarted {
		return
	}
	m.sweepStarted = true
	done := make(chan struct{})
	m.sweepDone = done
	interval := m.cfg.SweepInterval
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				m.sweepOnce()
			}
		}
	}()
}

// Stop terminates the manager's background convergence sweeper (server
// shutdown / test cleanup). Safe to call multiple times and on a manager that
// never started a run; the manager stays usable for reads and Close.
func (m *Manager) Stop() {
	m.mu.Lock()
	done := m.sweepDone
	m.mu.Unlock()
	if done == nil {
		return
	}
	m.sweepStopOnce.Do(func() { close(done) })
}

// sweepOnce converges runs whose underlying chat session was closed out from
// under them — the chat.Manager idle sweeper reclaims idle subprocesses (10m)
// and emits no event, so without this sweep the run would keep holding its
// session reference and resident slot forever. Each such run goes through the
// Close path (timer/unsub/logWriter/session close + state transition); the
// session is already closed, so the chat registry cleanup is a no-op.
func (m *Manager) sweepOnce() {
	m.mu.Lock()
	var toClose []string
	for _, runId := range m.order {
		r := m.runs[runId]
		if r == nil || r.State == StateClosed {
			continue
		}
		if r.session != nil && r.session.State() == chat.StateClosed {
			toClose = append(toClose, runId)
		}
	}
	m.mu.Unlock()
	for _, runId := range toClose {
		_, _ = m.Close(runId)
	}
}

// agentActiveLocked reports whether the run's underlying agent session is
// still alive: a closed run or a chat session whose process already exited
// clears AgentActive, while any warm session (including StateIdle after a
// turn-end) keeps it true. Callers must hold m.mu; the session pointer is
// immutable after Start and State() takes only the session's own state lock.
func (r *agentRun) agentActiveLocked() bool {
	if r.State == StateClosed {
		return false
	}
	if r.session != nil && r.session.State() == chat.StateClosed {
		return false
	}
	return true
}

// chainBudgetLocked computes the advisory chain-budget view for a snapshot.
// Callers must hold m.mu.
func (r *agentRun) chainBudgetLocked() *ChainBudgetInfo {
	if info, _ := CheckChainDepth(r.ChainDepth, DefaultMaxChainDepth); info != nil {
		return info
	}
	return nil
}

// snapshotLocked builds the read-only view of a run. Callers must hold m.mu.
func (r *agentRun) snapshotLocked() RunSnapshot {
	var usage *chat.ChatUsage
	if r.Usage != nil {
		u := *r.Usage
		usage = &u
	}
	return RunSnapshot{
		RunID:             r.RunID,
		Source:            r.Source,
		SessionID:         r.SessionID,
		SessionFile:       r.SessionFile,
		ProjectPath:       r.ProjectPath,
		Provider:          r.Provider,
		Model:             r.Model,
		HeroID:            r.HeroID,
		Requester:         r.Requester,
		Title:             r.Title,
		State:             r.State,
		PrevState:         r.PrevState,
		AgentActive:       r.agentActiveLocked(),
		Phase:             r.Phase,
		ToolName:          r.ToolName,
		TurnCount:         r.TurnCount,
		LastSeq:           r.LastSeq,
		LastAssistantText: r.LastAssistantText,
		Error:             r.Error,
		StderrTail:        r.StderrTail,
		LogPath:           r.LogPath,
		Usage:             usage,
		ChainBudget:       r.chainBudgetLocked(),
		CreatedAt:         r.CreatedAt,
		UpdatedAt:         r.UpdatedAt,
		StartedAt:         r.StartedAt,
		EndedAt:           r.EndedAt,
	}
}
