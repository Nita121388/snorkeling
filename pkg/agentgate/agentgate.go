// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentgate is the recognition base for "agent TUI startup gates":
// interactive prompts (login, directory trust, update notices, onboarding)
// that a background-started agent TUI can get stuck on before its main input
// is ready.
//
// It deliberately holds no wstore/wshrpc/agentcontrol dependency so the whole
// recognition base is unit-testable without a database or RPC router:
//
//   - screen.go: a small VT/ANSI screen restore (RenderSnapshot) that turns the
//     raw term tail bytes into the visible screen lines instead of running
//     regexps over escape-sequence soup;
//   - redact.go: credential redaction applied at every ScreenSnapshot exit;
//   - keys.go: the named-key whitelist table (raw escape sequences rejected);
//   - rules.go: declarative JSON gate rules with hot reload
//     (<config>/agent-gates/*.json) over a go:embed built-in set;
//   - policy.go: the kernel safety gate that forces ask_user for
//     auth_required / trust_prompt / unknown no matter what any rule or
//     external detector said.
//
// The send-side integration (agentsend.go, agentdispatch) lives in later
// packs; this package only recognizes and never writes to a PTY.
package agentgate

import (
	"context"
	"fmt"

	"github.com/wavetermdev/waveterm/pkg/filestore"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// Decision states for a startup-gate probe.
const (
	StateReady    = "ready"
	StateStarting = "starting"
	StateBlocked  = "blocked"
	StateUnknown  = "unknown"
)

// Gate kinds (meaningful when State == StateBlocked).
const (
	KindAuthRequired = "auth_required"
	KindTrustPrompt  = "trust_prompt"
	KindUpdatePrompt = "update_prompt"
	KindOnboarding   = "onboarding"
	KindUnknown      = "unknown"
)

// Action types for a gate decision.
const (
	ActionAskUser  = "ask_user"
	ActionSendKeys = "send_keys"
)

const (
	// DefaultTailBytes is how much of BlockFile_Term the snapshot reads at most.
	DefaultTailBytes = 64 * 1024
	// DefaultRows / DefaultCols are the fallback screen geometry when the block
	// carries no RuntimeOpts.TermSize.
	DefaultRows = 40
	DefaultCols = 120
	// MaxSnapshotLines caps Lines in a snapshot (keep the tail of the screen).
	MaxSnapshotLines = 60
	// MaxScreenRows caps the internal screen buffer height.
	MaxScreenRows = 200
)

// GateInput is the shared probe input for rule evaluation and (later packs)
// external detector scripts. Field names are wire-stable: external scripts
// receive this exact JSON on stdin.
type GateInput struct {
	Version     int      `json:"version"`
	Provider    string   `json:"provider"`
	Profile     string   `json:"profile,omitempty"`
	BlockId     string   `json:"blockId,omitempty"`
	ElapsedMs   int64    `json:"elapsedMs"`
	QuietMs     int64    `json:"quietMs"`
	HookSeen    bool     `json:"hookSeen"`
	HookState   string   `json:"hookState,omitempty"`
	InAltScreen bool     `json:"inAltScreen"`
	CursorRow   int      `json:"cursorRow"`
	CursorCol   int      `json:"cursorCol"`
	ScreenLines []string `json:"screenLines"`
}

// Action is what the kernel is allowed to do about a gate decision.
type Action struct {
	Type string   `json:"type"`
	Keys []string `json:"keys,omitempty"`
}

// TraceEntry records one detector that ran during evaluation (for diagnostics).
type TraceEntry struct {
	Detector string `json:"detector"`
	State    string `json:"state,omitempty"`
	Kind     string `json:"kind,omitempty"`
	Matched  bool   `json:"matched"`
	Error    string `json:"error,omitempty"`
}

// GateDecision is the evaluation result of a startup-gate probe. Suggested
// keeps the original (possibly unsafe) action a rule/script proposed, for
// diagnostics only; Action is what the policy gate decided.
type GateDecision struct {
	State      string       `json:"state"`
	Kind       string       `json:"kind,omitempty"`
	Confidence float64      `json:"confidence,omitempty"`
	Summary    string       `json:"summary,omitempty"`
	Detector   string       `json:"detector,omitempty"`
	Action     *Action      `json:"action,omitempty"`
	Suggested  *Action      `json:"suggestedAction,omitempty"`
	Trace      []TraceEntry `json:"detectorTrace,omitempty"`
}

// readTermFileFn is the filestore seam (same convention as agentcontrol's
// FE-route seams): unit tests swap it to avoid a wstore DB.
var readTermFileFn = func(ctx context.Context, zoneId string, name string) (int64, []byte, error) {
	return filestore.WFS.ReadFile(ctx, zoneId, name)
}

// ReadTermSnapshot reads the tail of a block's term output file and renders it
// into the current visible screen (redacted). maxBytes <= 0 or > DefaultTailBytes
// is clamped to DefaultTailBytes; rows/cols <= 0 fall back to DefaultRows/DefaultCols.
func ReadTermSnapshot(ctx context.Context, blockId string, maxBytes int, rows int, cols int) (ScreenSnapshot, error) {
	if blockId == "" {
		return ScreenSnapshot{}, fmt.Errorf("E_USAGE: block id is required")
	}
	if maxBytes <= 0 || maxBytes > DefaultTailBytes {
		maxBytes = DefaultTailBytes
	}
	_, data, err := readTermFileFn(ctx, blockId, wavebase.BlockFile_Term)
	if err != nil {
		return ScreenSnapshot{}, fmt.Errorf("E_NOT_FOUND: no term output for block %q: %w", blockId, err)
	}
	if len(data) == 0 {
		return ScreenSnapshot{}, fmt.Errorf("E_EMPTY: no term output for block %q", blockId)
	}
	if len(data) > maxBytes {
		// The slice starts mid-stream: drop the partial leading fragment so the
		// first row is not a torn line/escape sequence.
		data = alignTail(data[len(data)-maxBytes:])
	}
	return RenderSnapshot(data, rows, cols), nil
}
