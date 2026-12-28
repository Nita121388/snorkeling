// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package chat hosts the "GUI 对话" (live chat) layer for AI sessions.
//
// It is intentionally separate from the read-only JSONL browsing layer
// (pkg/aisessions/Provider.LoadMessages). The chat layer is the "writer-adjacent"
// side: it does NOT write session files (the agent subprocess writes them) and
// does NOT parse JSONL (the existing aisessions.Provider does). It only
// spawns/manages an agent subprocess in a machine-readable protocol mode and
// streams its output events to the GUI; the GUI then calibrates against the
// agent-written file via the existing DetailDelta API.
//
// Currently supported protocol modes:
//   - pi: `pi --mode rpc` (JSONL-RPC over stdin/stdout).
//
// Other agents are wired as Provider implementations behind the same interface.
package chat

import "context"

// Permission outcomes for answering an AskUser permission request. The wire
// values match agentplugin's permission/respond outcomes
// (agentplugin.PermissionAllow / PermissionDeny).
const (
	PermissionOutcomeAllow = "allow"
	PermissionOutcomeDeny  = "deny"
)

// PermissionResponder is implemented by chat adapters whose agent answers
// AskUser requests through an explicit permission/respond round-trip (the
// ACP sidecar tier). It is the writeback channel of the CommonText approval
// board (Pack P6a): HubActCommand approve/reject → RespondPermission.
// Adapters without a permission protocol simply do not implement it.
type PermissionResponder interface {
	RespondPermission(ctx context.Context, session *Session, requestID, outcome string, args map[string]any) error
}

// ChatEventType is a small, stable vocabulary shared by every adapter and
// rendered by the frontend. Adapters map their native events onto these.
type ChatEventType string

const (
	// turn + lifecycle
	TurnStart   ChatEventType = "turn_start"
	TurnEnd     ChatEventType = "turn_end"
	ThreadStart ChatEventType = "thread_started"
	// streaming content (a single turn yields many of these)
	AssistantDelta ChatEventType = "assistant_delta" // text += Delta
	ThinkingDelta  ChatEventType = "thinking_delta"  // reasoning += Delta
	// tool lifecycle within a turn (status-driven, same ID updates a card)
	ToolCallStart  ChatEventType = "tool_call_start"
	ToolCallUpdate ChatEventType = "tool_call_update"
	ToolCallEnd    ChatEventType = "tool_call_end"
	// session-level
	MessageStart ChatEventType = "message_start" // an agent message began (role known)
	MessageEnd   ChatEventType = "message_end"
	// control / meta
	Usage         ChatEventType = "usage"          // usage update in-flight
	TurnFailed    ChatEventType = "turn_failed"    // agent error / process died
	TurnPersisted ChatEventType = "turn_persisted" // turn output confirmed on disk
	AskUser       ChatEventType = "ask_user"       // permission UI request
	SystemNotice  ChatEventType = "system_notice"  // e.g. model changed
)

// ChatUsage is the coarse usage shape the GUI shows in the turn footer.
type ChatUsage struct {
	InputTokens       int     `json:"it,omitempty"`
	OutputTokens      int     `json:"ot,omitempty"`
	CacheReadTokens   int     `json:"cr,omitempty"`
	CacheWriteTokens  int     `json:"cw,omitempty"`
	TotalCostUsd      float64 `json:"cost,omitempty"`
	ContextWindowMax  int     `json:"cwmax,omitempty"`
	ContextWindowUsed int     `json:"cwused,omitempty"`
}

// commandCapability maps an allowlisted control method to the capability bit
// that must be on for the frontend to send it. Methods not in the map are
// always allowed (get_state, abort, …).
func commandCapability(method string) (field func(c Capabilities) bool, ok bool) {
	switch method {
	case "get_commands", "compact":
		return func(c Capabilities) bool { return c.SupportsSlashCommands }, true
	case "get_available_models", "set_model":
		return func(c Capabilities) bool { return c.SupportsSetModel }, true
	case "get_available_thinking_levels", "set_thinking_level":
		return func(c Capabilities) bool { return c.SupportsSetThinking }, true
	default:
		return nil, false
	}
}

// CommandSupported reports whether a control method may be sent to a
// provider with these capabilities. Unknown methods (get_state, abort, …)
// are always supported; the allowlist itself lives in Session.Control.
func CommandSupported(caps Capabilities, method string) bool {
	field, ok := commandCapability(method)
	if !ok {
		return true
	}
	return field(caps)
}

// ChatEvent is the wire type the SSE handler sends to the frontend. It is a flat,
// JSON-friendly union: unknown fields are dropped by the frontend but retained
// here so adapters can carry provider-specific bits if needed.
type ChatEvent struct {
	TurnID string        `json:"turnId,omitempty"`
	Type   ChatEventType `json:"type"`
	Text   string        `json:"text,omitempty"` // for *_delta, *message
	Role   string        `json:"role,omitempty"` // user/assistant/system
	Usage  *ChatUsage    `json:"usage,omitempty"`
	// tool call
	ToolName   string `json:"toolName,omitempty"`
	ToolCallID string `json:"toolCallId,omitempty"`
	ToolStatus string `json:"toolStatus,omitempty"` // running/completed/failed
	ToolPhase  string `json:"toolPhase,omitempty"`  // preparing/executing
	Detail     string `json:"detail,omitempty"`     // tool output / partial result
	// error / meta
	Error  string `json:"error,omitempty"`
	Notice string `json:"notice,omitempty"`
	// turn_persisted: whether the backend confirmed the session file was
	// flushed before the confirmation deadline expired.
	Persisted bool `json:"persisted,omitempty"`
	// ask_user permission request
	AskUserID   string         `json:"askUserId,omitempty"`
	AskUserBody map[string]any `json:"askUserBody,omitempty"`
	// Per-session sequence number assigned by Session.publish (starts at 1).
	// Lets SSE followers resume exactly where they left off (Attach/sinceSeq).
	Seq uint64 `json:"seq,omitempty"`
	// SessionID is set on thread_started when the adapter learned the agent's
	// own session/conversation id mid-turn (agy init, codex thread.started,
	// claude system init). Lets the SSE handler promote the chat session to
	// its real key as soon as the id exists instead of waiting for the next
	// round (B1).
	SessionID string `json:"sessionId,omitempty"`
}

// ModelPreset is one model entry for agents without a dynamic model registry
// (get_available_models). The GUI offers these for pre-session model selection
// via the POST "model" field → CLI --model.
type ModelPreset struct {
	Provider string `json:"provider,omitempty"`
	ID       string `json:"id"`
	Name     string `json:"name,omitempty"`
}

// Capabilities advertises what the adapter can do. The GUI hides unsupported
// controls (abort button, model picker, etc.).
type Capabilities struct {
	SupportsStreaming   bool `json:"supportsStreaming"`
	SupportsAbort       bool `json:"supportsAbort"`
	SupportsSetModel    bool `json:"supportsSetModel"`    // runtime hot model switch (pi only today)
	SupportsSetThinking bool `json:"supportsSetThinking"` // runtime thinking-level switch
	SupportsAskUser     bool `json:"supportsAskUser"`     // permission / human-in-the-loop cards
	// Stability tag surfaced to the UI ("stable" vs "experimental").
	ProtocolStability string `json:"protocolStability"`

	// New capability bits (agent-plugins P1). All additive; older servers simply
	// omit them and the frontend falls back to the pre-P1 behavior.
	SupportsStartupModel bool `json:"supportsStartupModel"`    // --model pre-selection before the first turn
	SupportsSlashCommands bool `json:"supportsSlashCommands"`  // dynamic get_commands registry
	SupportsImages bool `json:"supportsImages"`                // base64 image attachments
	SupportsSteer  bool `json:"supportsSteer"`                 // steer/followUp while a turn runs
	SupportsResume bool `json:"supportsResume"`                // continue an existing sessionId
	// PersistedTranscriptMode: "native" (agent writes its own readable
	// transcript), "local-mirror" (agent body is opaque; snorkeling keeps a
	// local JSONL mirror under <WaveDataDir>/chat-transcripts/), "memory-only".
	PersistedTranscriptMode string         `json:"persistedTranscriptMode"`
	StaticModels            []ModelPreset `json:"staticModels,omitempty"`
	CLIBinary               string         `json:"cliBinary,omitempty"`
	CLIAvailable            bool           `json:"cliAvailable"`
	UnavailableHint         string         `json:"unavailableHint,omitempty"`
}
