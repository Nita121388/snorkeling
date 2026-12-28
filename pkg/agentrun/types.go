// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentrun is the headless agent orchestration layer: it runs agent
// chat turns in the background (no HTTP connection, no TUI block attached),
// tracks them with a unified state machine, enforces resource guardrails
// (concurrency cap, per-turn timeout, abort grace), and persists every event
// to a per-run JSONL log.
//
// The package sits on top of pkg/aisessions/chat (the live session layer) and
// is deliberately transport-agnostic: Pack 3 wires it to wsh RPC commands and
// CLI entry points; the AI Sessions UI attaches on demand via the Pack 1
// SSE follow mode.
package agentrun

import (
	"path/filepath"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// RunState is the unified lifecycle state of one headless run, aligned with
// docs/project/agent-harness-matrix.md §4. A run is one background task
// wrapping one chat session (which itself may serve multiple turns).
type RunState string

const (
	StateQueued    RunState = "queued"    // accepted, awaiting spawn/prompt dispatch
	StateSending   RunState = "sending"   // prompt dispatched, awaiting first turn event
	StateStreaming RunState = "streaming" // agent actively producing output
	StateIdle      RunState = "idle"      // turn completed cleanly; session stays warm
	StateAborted   RunState = "aborted"   // turn interrupted via Abort
	StateError     RunState = "error"     // turn or subprocess failed
	StateClosed    RunState = "closed"    // subprocess terminated (terminal)
)

// RunPhase refines what the agent is doing inside StateStreaming.
type RunPhase string

const (
	PhaseNone     RunPhase = "none"
	PhaseThinking RunPhase = "thinking"
	PhaseTool     RunPhase = "tool"
	PhaseReply    RunPhase = "reply"
)

// legalTransitions is the state machine edge set (agent-harness-matrix §4).
var legalTransitions = map[RunState]map[RunState]bool{
	StateQueued: {StateSending: true, StateError: true, StateAborted: true, StateClosed: true},
	StateSending: {
		StateStreaming: true, StateIdle: true,
		StateError: true, StateAborted: true, StateClosed: true,
	},
	StateStreaming: {
		StateIdle:  true,
		StateError: true, StateAborted: true, StateClosed: true,
	},
	StateIdle:    {StateSending: true, StateStreaming: true, StateClosed: true},
	StateAborted: {StateSending: true, StateClosed: true},
	StateError:   {StateSending: true, StateClosed: true},
	StateClosed:  {},
}

// CanTransition reports whether from -> to is a legal state machine edge.
// closed is terminal; same-state transitions are trivially true.
func CanTransition(from, to RunState) bool {
	if from == to {
		return true
	}
	return legalTransitions[from][to]
}

// Guardrail defaults (design doc D5).
const (
	// DefaultMaxConcurrentRuns bounds how many headless runs may be actively
	// executing a turn at once (queued/sending/streaming). One executing run ==
	// one agent subprocess == one model connection. Idle warm runs do NOT count
	// here; they only count toward DefaultMaxResidentRuns.
	DefaultMaxConcurrentRuns = 10
	// DefaultMaxResidentRuns bounds how many non-closed headless runs (warm
	// idle sessions included) may be resident at once. When the cap is hit, the
	// oldest evictable run (idle, aborted or error) is evicted to make room.
	DefaultMaxResidentRuns = 16
	// DefaultTurnTimeout bounds a single turn; expiry aborts the turn and
	// records an E_TIMEOUT error.
	DefaultTurnTimeout = 30 * time.Minute
	// DefaultMaxRecords bounds how many run records the manager keeps in
	// memory (oldest closed runs are evicted first).
	DefaultMaxRecords = 500
	// DefaultAbortGrace is how long a run gets after Abort before the
	// session is force-closed to prevent process leaks.
	DefaultAbortGrace = 5 * time.Second
	// DefaultSweepInterval is how often the manager sweeps runs whose
	// underlying chat session was closed out from under them (chat.Manager's
	// idle sweeper closes idle subprocesses without emitting an event) and
	// converges them to StateClosed.
	DefaultSweepInterval = 30 * time.Second
	// MaxAssistantTextBytes bounds the per-turn LastAssistantText the
	// snapshot keeps (the tail is preserved when exceeded).
	MaxAssistantTextBytes = 64 * 1024
)

// StartRequest starts a new headless run (one background turn).
type StartRequest struct {
	Source      string `json:"source"`                // agent source, e.g. "pi"
	SessionID   string `json:"sessionId,omitempty"`   // resume an existing agent session
	ProjectPath string `json:"projectPath,omitempty"` // cwd (~ expanded)
	Provider    string `json:"provider,omitempty"`    // model provider
	Model       string `json:"model,omitempty"`       // model id
	SessionDir  string `json:"sessionDir,omitempty"`  // agent session storage override
	HeroID      string `json:"heroId,omitempty"`      // hero/persona selection
	Requester   string `json:"requester,omitempty"`   // who started the run (diagnostics)
	// ChainDepth is the delegation hop count: 0 for a top-level run, 1 for a
	// run started by another run, and so on (AL-2a chain budget).
	ChainDepth   int    `json:"chainDepth,omitempty"`
	Prompt       string `json:"prompt"` // first user message
	NoExtensions bool   `json:"noExtensions,omitempty"`
	// Timeout bounds the turn; <= 0 falls back to the manager default.
	Timeout time.Duration `json:"-"`
	// Title overrides the AI Sessions live title; defaults to the first
	// prompt line (bounded to 60 chars).
	Title string `json:"title,omitempty"`
}

// SendRequest sends another user message into an existing run.
type SendRequest struct {
	RunID             string `json:"runId"`
	Message           string `json:"message"`
	StreamingBehavior string `json:"streamingBehavior,omitempty"` // "", "steer", "followUp"
	// Timeout bounds the new turn (new-turn sends only); <= 0 keeps the
	// manager default.
	Timeout time.Duration `json:"-"`
}

// ListFilter narrows List results.
type ListFilter struct {
	Source     string   `json:"source,omitempty"`
	HeroID     string   `json:"heroId,omitempty"`
	State      RunState `json:"state,omitempty"`
	ActiveOnly bool     `json:"activeOnly,omitempty"` // drops StateClosed
	// Limit bounds the result count (newest first); <= 0 = no bound.
	Limit int `json:"limit,omitempty"`
}

// RunSnapshot is the read-only view of one run (all timestamps Unix ms).
type RunSnapshot struct {
	RunID       string   `json:"runId"`
	Source      string   `json:"source"`
	SessionID   string   `json:"sessionId,omitempty"`
	SessionFile string   `json:"sessionFile,omitempty"`
	ProjectPath string   `json:"projectPath,omitempty"`
	Provider    string   `json:"provider,omitempty"`
	Model       string   `json:"model,omitempty"`
	HeroID      string   `json:"heroId,omitempty"`
	Requester   string   `json:"requester,omitempty"`
	Title       string   `json:"title,omitempty"`
	State       RunState `json:"state"`
	PrevState   RunState `json:"prevState,omitempty"`
	// AgentActive is true while the underlying chat session is still alive
	// (process not closed). A turn-end moves the run to StateIdle but keeps
	// AgentActive true: the session stays warm and an autonomous multi-round
	// worker may continue with more turns, so controllers must not treat a
	// transient idle as run completion. Only the session/process exit clears
	// it (turn_idle vs run_idle, design B5).
	AgentActive       bool            `json:"agentActive"`
	Phase             RunPhase        `json:"phase,omitempty"`
	ToolName          string          `json:"toolName,omitempty"`
	TurnCount         int             `json:"turnCount"`
	LastSeq           uint64          `json:"lastSeq,omitempty"`
	LastAssistantText string          `json:"lastAssistantText,omitempty"`
	Error             string          `json:"error,omitempty"`
	StderrTail        string          `json:"stderrTail,omitempty"`
	LogPath           string          `json:"logPath,omitempty"`
	Usage             *chat.ChatUsage `json:"usage,omitempty"`
	// ChainBudget is the advisory chain-depth view, present once the run's
	// ChainDepth is at or past ChainBudgetSoftThreshold (AL-2a).
	ChainBudget *ChainBudgetInfo `json:"chainBudget,omitempty"`
	CreatedAt   int64            `json:"createdAt"`
	UpdatedAt   int64            `json:"updatedAt"`
	StartedAt   int64            `json:"startedAt,omitempty"`
	EndedAt     int64            `json:"endedAt,omitempty"`
}

// ManagerConfig configures a Manager. Every field is optional; zero values
// fall back to production defaults. Tests inject fakes through here.
type ManagerConfig struct {
	// ChatManager owns the underlying chat sessions (default: the app-wide
	// chat.DefaultManager()).
	ChatManager *chat.Manager
	// ProviderResolver maps a source name to a chat Provider (default:
	// chat.ProviderForSource).
	ProviderResolver func(source string) (chat.Provider, error)
	// RegisterLiveFn records a live-session summary in the AI Sessions
	// registry (default: aisessions.RegisterLiveSession; tests inject a
	// no-op to avoid polluting global state).
	RegisterLiveFn func(aisessions.SessionSummary)
	// OnStateChange fires (outside any lock) whenever a run's State actually
	// changes; Pack 3 bridges it to wps events / sessionwatch wake-ups.
	OnStateChange func(RunSnapshot)
	// LogDir is where per-run JSONL event logs live (default:
	// ~/.snorkeling/agent-runs).
	LogDir string
	// MaxConcurrent bounds how many runs may be executing a turn at once
	// (queued/sending/streaming). Idle warm runs do not count (default
	// DefaultMaxConcurrentRuns).
	MaxConcurrent int
	// MaxResident bounds how many non-closed runs may be resident at once
	// (default max(DefaultMaxResidentRuns, MaxConcurrent)). At the cap, the
	// oldest evictable run (idle, aborted or error) is evicted to make room
	// for a new run.
	MaxResident int
	// DefaultTimeout bounds a turn when the request doesn't override.
	DefaultTimeout time.Duration
	// AbortGrace bounds how long an aborted run may keep its session before
	// a forced close.
	AbortGrace time.Duration
	// SweepInterval bounds how often runs whose underlying chat session was
	// closed are converged to StateClosed (default DefaultSweepInterval).
	SweepInterval time.Duration
	// NowFn is the clock (deterministic tests).
	NowFn func() time.Time
	// EnvProvider optionally mints per-run subprocess environment variables
	// (such as a short-lived scoped SNORKELING_AGENT_TOKEN_FILE) plus a cleanup
	// callback invoked on Close() or Start failure.
	EnvProvider func(req StartRequest) (env []string, cleanup func())
}

// defaultLogDir is the production run-log directory. It derives from
// wavebase.SnorkelingHome() (WAVETERM_SNORKELING_HOME > ~/.snorkeling) so the
// data-directory migration setting relocates run logs with everything else.
func defaultLogDir() string {
	return filepath.Join(wavebase.SnorkelingHome(), "agent-runs")
}
