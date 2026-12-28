// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strings"
)

// piAdapter implements Provider for the pi agent ("pi --mode rpc").
//
// Launch shape (mirrors Paseo's buildPiLaunch):
//
//	pi --mode rpc [--session <id>] [--session-dir <dir>] \
//	   [--provider <p>] [--model <m>] [--no-extensions]
//
// The session dir override is only used for tests/isolated runs; in production
// the default (~/.pi/agent/sessions) lets the GUI and TUI share the same files.
type piAdapter struct{}

// NewPiAdapter builds the pi chat provider.
func NewPiAdapter() Provider { return &piAdapter{} }

func (a *piAdapter) Source() string { return SourcePi }

// Compile-time assertion: piAdapter answers AskUser requests through the
// extension_ui_response writeback channel.
var _ PermissionResponder = (*piAdapter)(nil)

// RespondPermission answers a pending extension_ui_request by writing one
// extension_ui_response frame to the session's stdin. Wire shapes (pi
// rpc-types.d.ts RpcExtensionUIResponse — pi resolves the frame directly in
// its input handler and never sends a "response" reply, so this is a raw
// single-frame write, not a JsonlRpcProcess request):
//
//	{type:"extension_ui_response", id, value: string}   // select / input choice
//	{type:"extension_ui_response", id, confirmed: bool} // confirm answer
//	{type:"extension_ui_response", id, cancelled: true}  // dismiss a dialog
func (a *piAdapter) RespondPermission(ctx context.Context, session *Session, requestID, outcome string, args map[string]any) error {
	if session == nil {
		return fmt.Errorf("pi permission response: nil session")
	}
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return fmt.Errorf("pi permission response: %w", err)
		}
	}
	requestID = strings.TrimSpace(requestID)
	if requestID == "" {
		return fmt.Errorf("pi permission response: empty request id")
	}
	if session.State() == StateClosed {
		return fmt.Errorf("pi permission response: session closed")
	}
	kind := ""
	if args != nil {
		if k, ok := args["kind"].(string); ok {
			kind = k
		}
		if kind == "" {
			if k, ok := args["method"].(string); ok {
				kind = k
			}
		}
	}
	// Deny on a choice dialog (select/input) is best expressed as cancelled:true;
	// a bare value/options hint also implies a choice dialog. Confirm dialogs
	// answer with confirmed:false.
	isSelect := kind == "select" || (args != nil && (args["options"] != nil || args["value"] != nil))
	frame := map[string]any{"type": "extension_ui_response", "id": requestID}
	if value, ok := args["value"]; ok && value != nil && outcome == PermissionOutcomeAllow {
		frame["value"] = value
	} else if outcome == PermissionOutcomeAllow {
		frame["confirmed"] = true
	} else if isSelect {
		frame["cancelled"] = true
	} else {
		frame["confirmed"] = false
	}
	return session.WriteRawFrame(frame)
}

func (a *piAdapter) Capabilities() Capabilities {
	return Capabilities{
		SupportsStreaming:   true,
		SupportsAbort:       true,
		SupportsSetModel:    true, // runtime set_model RPC
		SupportsSetThinking: true,
		SupportsAskUser:     true,
		ProtocolStability:   "stable",
		// pi is the reference adapter: full control plane + dynamic registries.
		SupportsStartupModel:    true, // --provider/--model at spawn
		SupportsSlashCommands:   true, // get_commands registry (extensions/skills/templates)
		SupportsImages:          true,
		SupportsSteer:           true,
		SupportsResume:          true, // --session <id>
		PersistedTranscriptMode: "native",
		CLIBinary:               "pi",
		CLIAvailable:            ProbeCLIAvailable("pi"),
		UnavailableHint:         "Install pi and log in, then retry",
	}
}

func (a *piAdapter) Start(ctx context.Context, opts StartOptions) (*Session, error) {
	argv := []string{"--mode", "rpc"}
	if opts.SessionID != "" {
		argv = append(argv, "--session", opts.SessionID)
	}
	if opts.SessionDir != "" {
		argv = append(argv, "--session-dir", opts.SessionDir)
	}
	if opts.Provider != "" {
		argv = append(argv, "--provider", opts.Provider)
	}
	if opts.Model != "" {
		argv = append(argv, "--model", opts.Model)
	}
	if opts.NoExtensions {
		argv = append(argv, "--no-extensions")
	}
	cmd := exec.Command("pi", argv...)
	if opts.ProjectPath != "" {
		cmd.Dir = opts.ProjectPath
	}
	cmd.Env = MergeProcessEnv(os.Environ(), opts.Env)
	return NewSession("pi", opts, cmd)
}

// ---------------------------------------------------------------------------
// pi event mapping
// ---------------------------------------------------------------------------

// preparingToolCall tracks an in-flight tool call while its arguments JSON
// is still streaming from the model (before tool_execution_start fires).
type preparingToolCall struct {
	id      string
	name    string
	bytes   int
	preview strings.Builder
}

const maxPreparingPreviewBytes = 1200

// piMapper accumulates per-session state while mapping raw pi RPC events to
// ChatEvents. Because the underlying rpc reader loop invokes the mapper on a
// single goroutine, piMapper fields are not subject to races.
type piMapper struct {
	session   *Session
	turnID    string
	usage     *ChatUsage
	preparing map[int]*preparingToolCall
}

func (m *piMapper) mapEvent(evt RpcEvent) *ChatEvent {
	switch evt.Type {
	case "agent_start":
		return &ChatEvent{Type: ThreadStart, SessionID: str(evt.Raw["sessionid"])}
	case "turn_start":
		m.turnID = str(evt.Raw["turnId"])
		m.preparing = nil
		return &ChatEvent{Type: TurnStart, TurnID: m.turnID}
	case "message_start":
		return m.mapMessageStart(evt)
	case "message_update":
		return m.mapMessageUpdate(evt)
	case "tool_execution_start":
		return &ChatEvent{
			Type: ToolCallStart, TurnID: m.turnID, ToolCallID: str(evt.Raw["toolCallId"]),
			ToolName: str(evt.Raw["toolName"]), ToolStatus: "running", ToolPhase: "executing",
			Detail: previewArgs(evt.Raw["args"]),
		}
	case "tool_execution_update":
		return &ChatEvent{
			Type: ToolCallUpdate, TurnID: m.turnID, ToolCallID: str(evt.Raw["toolCallId"]),
			ToolName: str(evt.Raw["toolName"]), ToolStatus: "running", ToolPhase: "executing",
			Detail: previewAny(evt.Raw["partialResult"]),
		}
	case "tool_execution_end":
		status := "completed"
		if isTrue(evt.Raw["isError"]) {
			status = "failed"
		}
		return &ChatEvent{
			Type: ToolCallEnd, TurnID: m.turnID, ToolCallID: str(evt.Raw["toolCallId"]),
			ToolName: str(evt.Raw["toolName"]), ToolStatus: status,
			Detail: previewAny(evt.Raw["result"]),
		}
	case "compaction_start", "compaction_end":
		return &ChatEvent{Type: SystemNotice, TurnID: m.turnID, Notice: "context compaction"}
	case "agent_end":
		m.preparing = nil
		m.consumeFinalMessages(evt.Raw["messages"])
		if m.session != nil {
			m.session.turnFinished()
		}
		return &ChatEvent{Type: TurnEnd, TurnID: m.turnID, Usage: m.usage}
	case "extension_ui_request":
		// Interactive UI requests (confirm/select/input) surface as AskUser so
		// the CommonText approval board can answer them; non-interactive UI
		// methods (setStatus, setWidget, notify, setTitle, set_editor_text, …)
		// stay silently tolerated.
		return m.mapExtensionUIRequest(evt.Raw)
	case "command_output":
		if txt := str(evt.Raw["text"]); txt != "" {
			return &ChatEvent{Type: SystemNotice, TurnID: m.turnID, Notice: txt}
		}
		return nil
	default:
		return nil // tolerate unknown events (protocol evolution)
	}
}

// mapExtensionUIRequest maps pi's interactive extension UI requests onto
// ChatEvent{AskUser}. Wire shapes (pi rpc-types.d.ts RpcExtensionUIRequest):
//
//	select : {type:"extension_ui_request", id, method:"select", title, options: string[], timeout?}
//	confirm: {type:"extension_ui_request", id, method:"confirm", title, message, timeout?}
//	input  : {type:"extension_ui_request", id, method:"input", title, placeholder?, timeout?}
//
// The AskUserBody keys match what chatsse.go syncAskUserToHub consumes:
// kind / title / message / options / sessionId. Non-interactive methods and
// frames without an id are safely ignored (return nil).
func (m *piMapper) mapExtensionUIRequest(raw map[string]any) *ChatEvent {
	id := str(raw["id"])
	if id == "" {
		return nil
	}
	method := str(raw["method"])
	switch method {
	case "confirm", "select", "input":
	default:
		return nil // setStatus, setWidget, notify, setTitle, set_editor_text, editor, …
	}
	body := map[string]any{"kind": method}
	title := str(raw["title"])
	if title == "" {
		title = str(raw["message"])
	}
	if title != "" {
		body["title"] = title
	}
	if msg := str(raw["message"]); msg != "" {
		body["message"] = msg
	}
	if method == "input" {
		// input carries no message; the placeholder is the best prompt text.
		if ph := str(raw["placeholder"]); ph != "" {
			if _, ok := body["message"]; !ok {
				body["message"] = ph
			}
		}
	}
	if method == "select" {
		if opts, ok := raw["options"].([]any); ok {
			body["options"] = opts
		} else if opts, ok := raw["options"].([]string); ok {
			arr := make([]any, len(opts))
			for i, o := range opts {
				arr[i] = o
			}
			body["options"] = arr
		}
	}
	if m.session != nil {
		if cs := m.session.CachedState(); cs != nil && cs.SessionID != "" {
			body["sessionId"] = cs.SessionID
		}
	}
	return &ChatEvent{Type: AskUser, TurnID: m.turnID, AskUserID: id, AskUserBody: body}
}

func (m *piMapper) mapMessageStart(evt RpcEvent) *ChatEvent {
	msg, ok := evt.Raw["message"].(map[string]any)
	if !ok {
		return nil
	}
	role, _ := msg["role"].(string)
	if role == "assistant" {
		// extract usage carried on the message if present
		m.consumeUsage(msg)
		return nil // assistant start is implicit via deltas; no bubble yet
	}
	if role == "user" || role == "custom" {
		text := contentText(msg["content"])
		if text != "" {
			return &ChatEvent{Type: MessageStart, Role: "user", Text: text, TurnID: m.turnID}
		}
	}
	return nil
}

func (m *piMapper) mapMessageUpdate(evt RpcEvent) *ChatEvent {
	assistantEvt, ok := evt.Raw["assistantMessageEvent"].(map[string]any)
	if !ok {
		// 0.84+ may carry the cumulative message on message_update; capture usage.
		if msg, ok := evt.Raw["message"].(map[string]any); ok {
			m.consumeUsage(msg)
		}
		return nil
	}
	switch asmType, _ := assistantEvt["type"].(string); asmType {
	case "text_delta":
		return &ChatEvent{Type: AssistantDelta, Text: str(assistantEvt["delta"]), TurnID: m.turnID}
	case "thinking_delta":
		return &ChatEvent{Type: ThinkingDelta, Text: str(assistantEvt["delta"]), TurnID: m.turnID}
	case "toolcall_start":
		idx := intNum(assistantEvt["contentIndex"])
		id := str(assistantEvt["id"])
		if id == "" {
			id = fmt.Sprintf("prep-%d", idx)
		}
		name := str(assistantEvt["toolName"])
		if m.preparing == nil {
			m.preparing = make(map[int]*preparingToolCall)
		}
		m.preparing[idx] = &preparingToolCall{id: id, name: name}
		return &ChatEvent{
			Type: ToolCallStart, TurnID: m.turnID, ToolCallID: id,
			ToolName: name, ToolStatus: "running", ToolPhase: "preparing",
		}
	case "toolcall_delta":
		idx := intNum(assistantEvt["contentIndex"])
		tc, ok := m.preparing[idx]
		if !ok {
			return nil
		}
		delta := str(assistantEvt["delta"])
		tc.bytes += len(delta)
		if rem := maxPreparingPreviewBytes - tc.preview.Len(); rem > 0 && len(delta) > 0 {
			if len(delta) > rem {
				tc.preview.WriteString(delta[:rem])
			} else {
				tc.preview.WriteString(delta)
			}
		}
		detail := fmt.Sprintf("preparing (%d B)", tc.bytes)
		if tc.preview.Len() > 0 {
			suffix := ""
			if tc.bytes > tc.preview.Len() {
				suffix = "…"
			}
			detail = fmt.Sprintf("preparing (%d B) %s%s", tc.bytes, tc.preview.String(), suffix)
		}
		return &ChatEvent{
			Type: ToolCallUpdate, TurnID: m.turnID, ToolCallID: tc.id,
			ToolName: tc.name, ToolStatus: "running", ToolPhase: "preparing",
			Detail: detail,
		}
	case "toolcall_end":
		idx := intNum(assistantEvt["contentIndex"])
		tc := m.preparing[idx]
		delete(m.preparing, idx)
		var id, name string
		var args any
		if callObj, ok := assistantEvt["toolCall"].(map[string]any); ok {
			id = str(callObj["id"])
			name = str(callObj["name"])
			args = callObj["arguments"]
		}
		if tc != nil {
			if id == "" {
				id = tc.id
			}
			if name == "" {
				name = tc.name
			}
		}
		if id == "" {
			return nil
		}
		return &ChatEvent{
			Type: ToolCallUpdate, TurnID: m.turnID, ToolCallID: id,
			ToolName: name, ToolStatus: "running", ToolPhase: "preparing",
			Detail: previewArgs(args),
		}
	default:
		return nil
	}
}

func (m *piMapper) consumeUsage(msg map[string]any) {
	usage, ok := msg["usage"].(map[string]any)
	if !ok {
		return
	}
	u := &ChatUsage{
		InputTokens:      intNum(usage["input"]),
		OutputTokens:     intNum(usage["output"]),
		CacheReadTokens:  intNum(usage["cacheRead"]),
		CacheWriteTokens: intNum(usage["cacheWrite"]),
	}
	if cost, ok := usage["cost"].(map[string]any); ok {
		u.TotalCostUsd = fnum(cost["total"])
	}
	m.usage = u
}

func (m *piMapper) consumeFinalMessages(v any) {
	arr, ok := v.([]any)
	if !ok {
		return
	}
	// usage lives on the last assistant message
	for i := len(arr) - 1; i >= 0; i-- {
		msg, ok := arr[i].(map[string]any)
		if !ok {
			continue
		}
		if role, _ := msg["role"].(string); role == "assistant" {
			m.consumeUsage(msg)
			return
		}
	}
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

func str(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}

func isTrue(v any) bool {
	b, _ := v.(bool)
	return b
}

func intNum(v any) int {
	switch n := v.(type) {
	case float64:
		return int(n)
	case int:
		return n
	case int64:
		return int(n)
	}
	return 0
}

func fnum(v any) float64 {
	if f, ok := v.(float64); ok {
		return f
	}
	return 0
}

// contentText extracts the readable text from a pi content payload, which may
// be a plain string or an array of {type,text} blocks.
func contentText(v any) string {
	switch c := v.(type) {
	case string:
		return c
	case []any:
		var parts []string
		for _, item := range c {
			if m, ok := item.(map[string]any); ok {
				if t, _ := m["type"].(string); t == "text" {
					parts = append(parts, str(m["text"]))
				}
			}
		}
		return strings.Join(parts, "\n")
	}
	return ""
}

// previewAny renders arbitrary tool args/results as a bounded string.
func previewAny(v any) string {
	if v == nil {
		return ""
	}
	b, err := json.Marshal(v)
	if err != nil {
		return ""
	}
	s := string(b)
	if len(s) > 2000 {
		s = s[:2000] + "…"
	}
	return s
}

func previewArgs(v any) string {
	s := previewAny(v)
	if s == "" {
		return ""
	}
	return fmt.Sprintf("args %s", s)
}
