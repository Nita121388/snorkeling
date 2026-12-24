// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"context"
	"runtime"
	"strings"
)

// SourcePi is the chat-layer source identifier for the pi agent (matches
// aisessions.SessionSummary.Source values so the two layers key on the same
// session ids).
const SourcePi = "pi"

// SourceClaude / SourceCodex / SourceAntigravity / SourceOpencode are the
// multi-harness (F-1213 Pack 4/4b) source identifiers. They must keep matching
// aisessions.SessionSummary.Source values.
const (
	SourceClaude      = "claude"
	SourceCodex       = "codex"
	SourceAntigravity = "antigravity"
	SourceOpencode    = "opencode"
)

// Provider is the "对话层" abstraction shared by all agents. It only knows how
// to *start* a machine-readable session for one source; the returned Session
// carries prompt/abort/stream/close. No session files are written here (the
// agent subprocess writes them) and no JSONL is parsed (the browsing layer
// pkg/aisessions.Provider does that).
type Provider interface {
	// Source matches the browsing layer's SessionSummary.Source (e.g. "pi").
	Source() string
	// Capabilities advertises what the frontend may show for this agent.
	Capabilities() Capabilities
	// Start spawns (or attaches to) a session. A given (sessionID, projectPath)
	// pair may be started once per GUI chat; the Manager keys sessions by it.
	Start(ctx context.Context, opts StartOptions) (*Session, error)
}

// StartOptions is the per-session launch configuration shared by all adapters.
type StartOptions struct {
	SessionID    string // agent's own session id (pi: session uuid)
	ClientKey    string // stable GUI identity used while SessionID is not known
	ProjectPath  string // cwd the agent runs in
	FilePath     string // session file path (diagnostics only; never written)
	Provider     string // model provider (e.g. "openai"); optional
	Model        string // model id (e.g. "deepseek-v4-pro"); optional
	SessionDir   string   // override the agent session storage dir; optional
	NoExtensions bool     // suppress extension loading (skips noisy extension UI events)
	Env          []string // optional KEY=VALUE entries merged over os.Environ()
	Extra        map[string]any
}

// MergeProcessEnv merges extra KEY=VALUE pairs onto base without mutating base,
// replacing any existing key (case-insensitively on Windows).
func MergeProcessEnv(base, extra []string) []string {
	if len(extra) == 0 {
		return base
	}
	out := append([]string(nil), base...)
	normKey := func(k string) string {
		if runtime.GOOS == "windows" {
			return strings.ToUpper(k)
		}
		return k
	}
	index := make(map[string]int, len(out))
	for i, kv := range out {
		if k, _, ok := strings.Cut(kv, "="); ok {
			index[normKey(k)] = i
		}
	}
	for _, kv := range extra {
		k, _, ok := strings.Cut(kv, "=")
		if !ok || strings.TrimSpace(k) == "" {
			continue
		}
		nk := normKey(k)
		if pos, exists := index[nk]; exists {
			out[pos] = kv
		} else {
			index[nk] = len(out)
			out = append(out, kv)
		}
	}
	return out
}
