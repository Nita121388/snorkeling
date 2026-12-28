// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"testing"
	"time"
)

// feed runs a raw pi RPC event through the mapper and returns the mapped
// ChatEvent (or nil — mapper must tolerate unknown/boot events).
func feed(evtType string, raw map[string]any) *ChatEvent {
	m := &piMapper{}
	return m.mapEvent(RpcEvent{Type: evtType, Raw: raw})
}

func TestPiMapper_TurnLifecycle(t *testing.T) {
	if evt := feed("agent_start", nil); evt == nil || evt.Type != ThreadStart {
		t.Fatalf("agent_start → ThreadStart, got %+v", evt)
	}
	if evt := feed("turn_start", map[string]any{"turnId": "t1"}); evt == nil || evt.Type != TurnStart || evt.TurnID != "t1" {
		t.Fatalf("turn_start → TurnStart(t1), got %+v", evt)
	}
	if evt := feed("agent_end", map[string]any{"messages": []any{}}); evt == nil || evt.Type != TurnEnd {
		t.Fatalf("agent_end → TurnEnd, got %+v", evt)
	}
}

func TestPiMapper_TextDeltaAccumulates(t *testing.T) {
	m := &piMapper{}
	evt := m.mapEvent(RpcEvent{Type: "message_update", Raw: map[string]any{
		"assistantMessageEvent": map[string]any{"type": "text_delta", "delta": "Hello "},
	}})
	if evt == nil || evt.Type != AssistantDelta || evt.Text != "Hello " {
		t.Fatalf("expected AssistantDelta(Hello ), got %+v", evt)
	}
	if evt := m.mapEvent(RpcEvent{Type: "message_update", Raw: map[string]any{
		"assistantMessageEvent": map[string]any{"type": "text_delta", "delta": "world"},
	}}); evt == nil || evt.Text != "world" {
		t.Fatalf("expected second delta, got %+v", evt)
	}
	if evt := m.mapEvent(RpcEvent{Type: "message_update", Raw: map[string]any{
		"assistantMessageEvent": map[string]any{"type": "thinking_delta", "delta": "thinking..."},
	}}); evt == nil || evt.Type != ThinkingDelta {
		t.Fatalf("expected ThinkingDelta, got %+v", evt)
	}
}

func TestPiMapper_ToolExecutionLifecycle(t *testing.T) {
	m := &piMapper{}
	evt := m.mapEvent(RpcEvent{Type: "tool_execution_start", Raw: map[string]any{"toolCallId": "c1", "toolName": "bash"}})
	if evt == nil || evt.Type != ToolCallStart || evt.ToolName != "bash" || evt.ToolStatus != "running" {
		t.Fatalf("tool start: got %+v", evt)
	}
	evt = m.mapEvent(RpcEvent{Type: "tool_execution_end", Raw: map[string]any{"toolCallId": "c1", "toolName": "bash", "isError": false, "result": "ok"}})
	if evt == nil || evt.Type != ToolCallEnd || evt.ToolStatus != "completed" {
		t.Fatalf("tool end completed: got %+v", evt)
	}
	evt = m.mapEvent(RpcEvent{Type: "tool_execution_end", Raw: map[string]any{"toolCallId": "c2", "toolName": "bash", "isError": true}})
	if evt == nil || evt.ToolStatus != "failed" {
		t.Fatalf("tool end failed: got %+v", evt)
	}
}

func TestPiMapper_ToleratesUnknownAndExtensionEvents(t *testing.T) {
	// Boot/extension events must be silently ignored (i-am-cooking setStatus etc.).
	if evt := feed("extension_ui_request", map[string]any{"method": "setStatus"}); evt != nil {
		t.Fatalf("extension_ui_request must be ignored, got %+v", evt)
	}
	// Unknown future event types must not break the mapper.
	if evt := feed("totally_new_event", map[string]any{"x": 1}); evt != nil {
		t.Fatalf("unknown event must be ignored, got %+v", evt)
	}
	// message_start for a user message maps to a user MessageStart.
	if evt := feed("message_start", map[string]any{"message": map[string]any{"role": "user", "content": []any{map[string]any{"type": "text", "text": "hi"}}}}); evt == nil || evt.Role != "user" || evt.Text != "hi" {
		t.Fatalf("user message_start: got %+v", evt)
	}
	// message_start for assistant yields nothing (text arrives via deltas).
	if evt := feed("message_start", map[string]any{"message": map[string]any{"role": "assistant", "content": []any{}}}); evt != nil {
		t.Fatalf("assistant message_start should yield no event, got %+v", evt)
	}
}

func TestPiMapper_UsageFromAgentEnd(t *testing.T) {
	m := &piMapper{}
	// Last assistant message carries usage; agent_end surfaces it on TurnEnd.
	m.mapEvent(RpcEvent{Type: "agent_end", Raw: map[string]any{"messages": []any{
		map[string]any{"role": "user", "content": "q"},
		map[string]any{"role": "assistant", "usage": map[string]any{
			"input": 10.0, "output": 20.0, "cacheRead": 5.0, "cacheWrite": 0.0,
			"cost": map[string]any{"total": 0.0004},
		}},
	}}})
	// Note: agent_end returns TurnEnd with Usage — the mapper stores usage but
	// the returned event in mapEvent already has Usage set; verify via the
	// last TurnEnd event produced.
	evt := m.mapEvent(RpcEvent{Type: "agent_end", Raw: map[string]any{"messages": []any{
		map[string]any{"role": "assistant", "usage": map[string]any{
			"input": 10.0, "output": 20.0, "cacheRead": 5.0, "cacheWrite": 0.0,
			"cost": map[string]any{"total": 0.0004},
		}},
	}}})
	if evt == nil || evt.Type != TurnEnd || evt.Usage == nil {
		t.Fatalf("expected TurnEnd with usage, got %+v", evt)
	}
	if evt.Usage.InputTokens != 10 || evt.Usage.OutputTokens != 20 || evt.Usage.CacheReadTokens != 5 {
		t.Fatalf("usage mismatch: %+v", evt.Usage)
	}
}

func TestPiMapper_ExtensionUIAskUser(t *testing.T) {
	// confirm → AskUser with kind/title/message.
	m := &piMapper{}
	m.mapEvent(RpcEvent{Type: "turn_start", Raw: map[string]any{"turnId": "t9"}})
	evt := m.mapEvent(RpcEvent{Type: "extension_ui_request", Raw: map[string]any{
		"id": "req-1", "method": "confirm", "title": "Run bash?", "message": "rm -rf /tmp/x",
	}})
	if evt == nil || evt.Type != AskUser || evt.TurnID != "t9" || evt.AskUserID != "req-1" {
		t.Fatalf("confirm → AskUser(req-1, turn t9): got %+v", evt)
	}
	if evt.AskUserBody["kind"] != "confirm" || evt.AskUserBody["title"] != "Run bash?" || evt.AskUserBody["message"] != "rm -rf /tmp/x" {
		t.Fatalf("confirm body mismatch: %+v", evt.AskUserBody)
	}
	if _, hasOpts := evt.AskUserBody["options"]; hasOpts {
		t.Fatalf("confirm must not carry options: %+v", evt.AskUserBody)
	}

	// select → AskUser with option list.
	evt = m.mapEvent(RpcEvent{Type: "extension_ui_request", Raw: map[string]any{
		"id": "req-2", "method": "select", "title": "Pick one", "options": []any{"A", "B"},
	}})
	if evt == nil || evt.Type != AskUser || evt.AskUserID != "req-2" {
		t.Fatalf("select → AskUser(req-2): got %+v", evt)
	}
	if evt.AskUserBody["kind"] != "select" || evt.AskUserBody["title"] != "Pick one" {
		t.Fatalf("select body mismatch: %+v", evt.AskUserBody)
	}
	opts, ok := evt.AskUserBody["options"].([]any)
	if !ok || len(opts) != 2 || opts[0] != "A" || opts[1] != "B" {
		t.Fatalf("select options mismatch: %+v", evt.AskUserBody["options"])
	}

	// input → AskUser (kind input; placeholder as message).
	evt = m.mapEvent(RpcEvent{Type: "extension_ui_request", Raw: map[string]any{
		"id": "req-3", "method": "input", "title": "Name?", "placeholder": "e.g. pi",
	}})
	if evt == nil || evt.Type != AskUser || evt.AskUserID != "req-3" {
		t.Fatalf("input → AskUser(req-3): got %+v", evt)
	}
	if evt.AskUserBody["kind"] != "input" || evt.AskUserBody["message"] != "e.g. pi" {
		t.Fatalf("input body mismatch: %+v", evt.AskUserBody)
	}

	// title falls back to message when title is absent.
	evt = m.mapEvent(RpcEvent{Type: "extension_ui_request", Raw: map[string]any{
		"id": "req-4", "method": "confirm", "message": "proceed?",
	}})
	if evt == nil || evt.AskUserBody["title"] != "proceed?" {
		t.Fatalf("title fallback to message: got %+v", evt)
	}
}

func TestPiMapper_ExtensionUINonInteractiveIgnored(t *testing.T) {
	// Non-interactive UI methods must stay silently ignored.
	for _, method := range []string{"setStatus", "setWidget", "notify", "setTitle", "set_editor_text", "editor", "futureThing"} {
		evt := feed("extension_ui_request", map[string]any{"id": "x", "method": method, "title": "t", "message": "m"})
		if evt != nil {
			t.Fatalf("extension_ui_request %q must be ignored, got %+v", method, evt)
		}
	}
	// Missing / empty id is safely ignored even for interactive methods.
	for _, raw := range []map[string]any{
		{"method": "confirm", "title": "t"},
		{"id": "", "method": "select", "title": "t"},
		{"method": "input"},
	} {
		if evt := feed("extension_ui_request", raw); evt != nil {
			t.Fatalf("extension_ui_request without id must be ignored, got %+v", evt)
		}
	}
}

// piPermissionSession wires a pi session around in-process pipes: fakeStdinR
// is the agent-side view of the session's stdin (what pi would read), while
// the session's own reader loop blocks on a never-closed stdout pipe.
type piPermissionSession struct {
	session *Session
	lines   <-chan map[string]any
	cleanup func()
}

func newPiPermissionSession(t *testing.T) *piPermissionSession {
	t.Helper()
	stdinR, stdinW := io.Pipe() // session.stdin writes land here
	stdoutR, stdoutW := io.Pipe()
	s := NewSessionWithIO("pi", StartOptions{}, stdinW, stdoutR)
	lines := make(chan map[string]any, 16)
	go func() {
		scanner := bufio.NewScanner(stdinR)
		for scanner.Scan() {
			var frame map[string]any
			if err := json.Unmarshal(scanner.Bytes(), &frame); err != nil {
				lines <- map[string]any{"__parse_error__": err.Error()}
			} else {
				lines <- frame
			}
		}
		close(lines)
	}()
	return &piPermissionSession{
		session: s,
		lines:   lines,
		cleanup: func() {
			_ = s.Close()
			_ = stdoutW.Close()
			_ = stdoutR.Close()
			_ = stdinW.Close()
			_ = stdinR.Close()
		},
	}
}

func (p *piPermissionSession) nextFrame(t *testing.T) map[string]any {
	t.Helper()
	select {
	case frame := <-p.lines:
		if frame == nil {
			t.Fatal("frame channel closed")
		}
		return frame
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for extension_ui_response frame")
		return nil
	}
}

func TestPiRespondPermission_WireFrames(t *testing.T) {
	a := &piAdapter{}
	p := newPiPermissionSession(t)
	defer p.cleanup()
	ctx := context.Background()

	// allow + confirm (no value) → {confirmed: true}.
	if err := a.RespondPermission(ctx, p.session, "req-1", PermissionOutcomeAllow, nil); err != nil {
		t.Fatalf("allow confirm: %v", err)
	}
	frame := p.nextFrame(t)
	if frame["type"] != "extension_ui_response" || frame["id"] != "req-1" || frame["confirmed"] != true {
		t.Fatalf("allow confirm frame mismatch: %+v", frame)
	}
	if _, has := frame["value"]; has {
		t.Fatalf("allow confirm must not carry value: %+v", frame)
	}

	// deny + confirm → {confirmed: false}.
	if err := a.RespondPermission(ctx, p.session, "req-2", PermissionOutcomeDeny, nil); err != nil {
		t.Fatalf("deny confirm: %v", err)
	}
	frame = p.nextFrame(t)
	if frame["id"] != "req-2" || frame["confirmed"] != false {
		t.Fatalf("deny confirm frame mismatch: %+v", frame)
	}
	if _, has := frame["cancelled"]; has {
		t.Fatalf("deny confirm must not carry cancelled: %+v", frame)
	}

	// allow + select with value → {value: "B"} (no confirmed/cancelled).
	if err := a.RespondPermission(ctx, p.session, "req-3", PermissionOutcomeAllow, map[string]any{"value": "B"}); err != nil {
		t.Fatalf("allow select: %v", err)
	}
	frame = p.nextFrame(t)
	if frame["id"] != "req-3" || frame["value"] != "B" {
		t.Fatalf("allow select frame mismatch: %+v", frame)
	}
	if _, has := frame["confirmed"]; has {
		t.Fatalf("allow select must not carry confirmed: %+v", frame)
	}
	if _, has := frame["cancelled"]; has {
		t.Fatalf("allow select must not carry cancelled: %+v", frame)
	}

	// deny + select (kind select) → {cancelled: true}.
	if err := a.RespondPermission(ctx, p.session, "req-4", PermissionOutcomeDeny, map[string]any{"kind": "select"}); err != nil {
		t.Fatalf("deny select: %v", err)
	}
	frame = p.nextFrame(t)
	if frame["id"] != "req-4" || frame["cancelled"] != true {
		t.Fatalf("deny select frame mismatch: %+v", frame)
	}
	if _, has := frame["confirmed"]; has {
		t.Fatalf("deny select must not carry confirmed: %+v", frame)
	}
	if _, has := frame["value"]; has {
		t.Fatalf("deny select must not carry value: %+v", frame)
	}

	// deny + input (no kind info) → generic confirmed:false, still a valid wire frame.
	if err := a.RespondPermission(ctx, p.session, "req-5", PermissionOutcomeDeny, nil); err != nil {
		t.Fatalf("deny generic: %v", err)
	}
	frame = p.nextFrame(t)
	if frame["id"] != "req-5" || frame["confirmed"] != false {
		t.Fatalf("deny generic frame mismatch: %+v", frame)
	}

	// deny + value present (select dismissed with no choice) → cancelled:true.
	if err := a.RespondPermission(ctx, p.session, "req-6", PermissionOutcomeDeny, map[string]any{"value": "ignored"}); err != nil {
		t.Fatalf("deny with value: %v", err)
	}
	frame = p.nextFrame(t)
	if frame["id"] != "req-6" || frame["cancelled"] != true {
		t.Fatalf("deny-with-value frame mismatch: %+v", frame)
	}
}

func TestPiRespondPermission_Guards(t *testing.T) {
	a := &piAdapter{}
	ctx := context.Background()

	// nil session is rejected.
	if err := a.RespondPermission(ctx, nil, "req", PermissionOutcomeAllow, nil); err == nil {
		t.Fatal("nil session must error")
	}
	// empty request id is rejected.
	p := newPiPermissionSession(t)
	defer p.cleanup()
	if err := a.RespondPermission(ctx, p.session, "  ", PermissionOutcomeAllow, nil); err == nil {
		t.Fatal("empty request id must error")
	}
	// canceled context is rejected before writing.
	cctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := a.RespondPermission(cctx, p.session, "req", PermissionOutcomeAllow, nil); err == nil {
		t.Fatal("canceled context must error")
	}
	// closed session is rejected and writes nothing.
	if err := p.session.Close(); err != nil {
		t.Fatalf("close: %v", err)
	}
	if err := a.RespondPermission(ctx, p.session, "req", PermissionOutcomeAllow, nil); err == nil {
		t.Fatal("closed session must error")
	}
	select {
	case frame := <-p.lines:
		t.Fatalf("no frame expected after guards, got %+v", frame)
	default:
	}
}

// Compile-time assertion that piAdapter satisfies PermissionResponder.
var _ PermissionResponder = (*piAdapter)(nil)

func TestPiMapper_ToolCallPreparingLifecycle(t *testing.T) {
	m := &piMapper{}
	start := m.mapEvent(RpcEvent{Type: "message_update", Raw: map[string]any{
		"assistantMessageEvent": map[string]any{
			"type": "toolcall_start", "contentIndex": 1.0, "id": "tc-1", "toolName": "bash",
		},
	}})
	if start == nil || start.Type != ToolCallStart || start.ToolCallID != "tc-1" || start.ToolName != "bash" || start.ToolPhase != "preparing" || start.ToolStatus != "running" {
		t.Fatalf("toolcall_start mismatch: %+v", start)
	}
	d1 := m.mapEvent(RpcEvent{Type: "message_update", Raw: map[string]any{
		"assistantMessageEvent": map[string]any{
			"type": "toolcall_delta", "contentIndex": 1.0, "delta": `{"cmd":"ec`,
		},
	}})
	if d1 == nil || d1.Type != ToolCallUpdate || d1.ToolCallID != "tc-1" || d1.ToolPhase != "preparing" {
		t.Fatalf("toolcall_delta 1 mismatch: %+v", d1)
	}
	d2 := m.mapEvent(RpcEvent{Type: "message_update", Raw: map[string]any{
		"assistantMessageEvent": map[string]any{
			"type": "toolcall_delta", "contentIndex": 1.0, "delta": `ho hi"}`,
		},
	}})
	if d2 == nil || d2.Type != ToolCallUpdate || d2.ToolPhase != "preparing" || d2.Detail == d1.Detail {
		t.Fatalf("toolcall_delta 2 mismatch: d1=%+v d2=%+v", d1, d2)
	}
	end := m.mapEvent(RpcEvent{Type: "message_update", Raw: map[string]any{
		"assistantMessageEvent": map[string]any{
			"type": "toolcall_end", "contentIndex": 1.0,
			"toolCall": map[string]any{"id": "tc-1", "name": "bash", "arguments": map[string]any{"cmd": "echo hi"}},
		},
	}})
	if end == nil || end.Type != ToolCallUpdate || end.ToolCallID != "tc-1" || end.ToolPhase != "preparing" {
		t.Fatalf("toolcall_end mismatch: %+v", end)
	}
	execStart := m.mapEvent(RpcEvent{Type: "tool_execution_start", Raw: map[string]any{
		"toolCallId": "tc-1", "toolName": "bash", "args": map[string]any{"cmd": "echo hi"},
	}})
	if execStart == nil || execStart.Type != ToolCallStart || execStart.ToolPhase != "executing" {
		t.Fatalf("tool_execution_start mismatch: %+v", execStart)
	}
	// After toolcall_end / turn_start, orphan delta for the same index is ignored.
	m.mapEvent(RpcEvent{Type: "turn_start", Raw: map[string]any{"turnId": "t2"}})
	if orphan := m.mapEvent(RpcEvent{Type: "message_update", Raw: map[string]any{
		"assistantMessageEvent": map[string]any{"type": "toolcall_delta", "contentIndex": 1.0, "delta": "x"},
	}}); orphan != nil {
		t.Fatalf("orphan toolcall_delta should be ignored, got %+v", orphan)
	}
}