// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// ---------------------------------------------------------------------------
// claude adapter offline tests (fake event streams over io.Pipe)
// ---------------------------------------------------------------------------

// claudeBridgeHarness wires a streamCmdBridge to pure pipes (no exec.Cmd) so
// the full prompt -> translation -> event pipeline runs offline. The session's
// event stream is consumed by a subscriber (never by a raw pipe reader: the
// rpc read loop owns that end).
type claudeBridgeHarness struct {
	agentOut *io.PipeWriter      // test writes "claude" stdout frames here
	stdinCh  chan map[string]any // frames the bridge forwarded to "claude" stdin
	sess     *Session
	events   chan ChatEvent
	unsub    func()
	mu       sync.Mutex
	killCnt  int
}

func newClaudeBridgeHarness(t *testing.T) *claudeBridgeHarness {
	t.Helper()
	return newStreamBridgeTestHarness(t, SourceClaude, &claudeDialect{})
}

// newStreamBridgeTestHarness wires a streamCmdBridge (any dialect) to pure
// pipes so the full session pipeline runs offline.
func newStreamBridgeTestHarness(t *testing.T, source string, dialect streamJsonDialect) *claudeBridgeHarness {
	t.Helper()
	sessStdinR, sessStdinW := io.Pipe()   // session rpc -> bridge
	sessStdoutR, sessStdoutW := io.Pipe() // bridge -> session rpc
	agentInR, agentInW := io.Pipe()       // bridge -> "claude" stdin
	agentOutR, agentOutW := io.Pipe()     // "claude" stdout -> bridge

	s := NewSessionWithIO(source, StartOptions{}, sessStdinW, sessStdoutR)
	setBridgeMapper(s)
	h := &claudeBridgeHarness{
		agentOut: agentOutW,
		stdinCh:  make(chan map[string]any, 64),
		sess:     s,
		events:   make(chan ChatEvent, 256),
	}
	// Drain what the bridge writes to the "claude" process stdin; io.Pipe
	// writes block without a reader, which would stall the RPC ack.
	go func() {
		scanner := bufio.NewScanner(agentInR)
		scanner.Buffer(make([]byte, 0, 1<<20), 1<<20)
		for scanner.Scan() {
			var frame map[string]any
			if err := json.Unmarshal(scanner.Bytes(), &frame); err == nil {
				h.stdinCh <- frame
			}
		}
	}()
	b := &streamCmdBridge{
		dialect: dialect,
		emitW:   sessStdoutW,
		procIn:  agentInW,
		kill: func() {
			h.mu.Lock()
			h.killCnt++
			h.mu.Unlock()
		},
	}
	go b.pumpCommands(sessStdinR)
	go b.pumpEvents(agentOutR)
	h.unsub = s.OnEvent(func(evt ChatEvent) { h.events <- evt })
	t.Cleanup(h.unsub)
	return h
}

// agentWrite pushes one raw claude output frame.
func (h *claudeBridgeHarness) agentWrite(t *testing.T, frame map[string]any) {
	t.Helper()
	line, err := json.Marshal(frame)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if _, err := h.agentOut.Write(append(line, '\n')); err != nil {
		t.Fatalf("write agent frame: %v", err)
	}
}

// nextEvent waits for the next ChatEvent of the given type, returning all
// events seen on the way.
func (h *claudeBridgeHarness) nextEvent(t *testing.T, want ChatEventType, timeout time.Duration) (ChatEvent, []ChatEvent) {
	t.Helper()
	deadline := time.After(timeout)
	var seen []ChatEvent
	for {
		select {
		case evt := <-h.events:
			seen = append(seen, evt)
			if evt.Type == want {
				return evt, seen
			}
		case <-deadline:
			t.Fatalf("timed out waiting for %s event (saw %v)", want, seen)
			return ChatEvent{}, nil
		}
	}
}

// nextStdin waits for the next frame the bridge forwarded to claude's stdin.
func (h *claudeBridgeHarness) nextStdin(t *testing.T, timeout time.Duration) map[string]any {
	t.Helper()
	select {
	case frame := <-h.stdinCh:
		return frame
	case <-time.After(timeout):
		t.Fatal("timed out waiting for a frame on the harness stdin")
		return nil
	}
}

func TestClaudeBuildArgv(t *testing.T) {
	got := claudeBuildArgv(StartOptions{})
	want := []string{"-p", "--output-format", "stream-json", "--input-format", "stream-json", "--verbose"}
	if strings.Join(got, " ") != strings.Join(want, " ") {
		t.Fatalf("argv = %v, want %v", got, want)
	}
	got = claudeBuildArgv(StartOptions{SessionID: "s-1", Model: "opus"})
	if !containsAll(got, "--resume", "s-1", "--model", "opus") {
		t.Fatalf("resume/model flags missing: %v", got)
	}
}

// TestClaudeStaticModels pins the model discovery used for the pre-session
// picker: the ANTHROPIC_*MODEL env pins from settings.json (deduped, active
// default first), with built-in presets as the empty-dir fallback.
func TestClaudeStaticModels(t *testing.T) {
	dir := t.TempDir()
	settings := `{"env":{
		"ANTHROPIC_MODEL": "glm-5.3",
		"ANTHROPIC_DEFAULT_SONNET_MODEL": "glm-5.3",
		"ANTHROPIC_DEFAULT_SONNET_MODEL_NAME": "GLM 5.3",
		"ANTHROPIC_DEFAULT_OPUS_MODEL": "opus-x"
	}}`
	if err := os.WriteFile(filepath.Join(dir, "settings.json"), []byte(settings), 0o644); err != nil {
		t.Fatal(err)
	}
	models := claudeStaticModelsFrom(dir)
	if len(models) != 2 || models[0].ID != "glm-5.3" || models[1].ID != "opus-x" || models[1].Name != "opus-x" {
		t.Fatalf("discovered models = %+v", models)
	}
	if fallback := claudeStaticModelsFrom(t.TempDir()); len(fallback) != len(claudeDefaultModels) {
		t.Fatalf("empty dir must fall back to presets, got %+v", fallback)
	}
	provider, err := ProviderForSource(SourceClaude)
	if err != nil {
		t.Fatalf("ProviderForSource(%q): %v", SourceClaude, err)
	}
	if caps := provider.Capabilities(); len(caps.StaticModels) == 0 {
		t.Fatal("claude capabilities must always offer models (fallback presets guarantee entries)")
	}
}

func containsAll(list []string, want ...string) bool {
	for _, w := range want {
		found := false
		for _, v := range list {
			if v == w {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}
	return true
}

// TestClaudeDialectMapsOutputFrames drives the full translation: init,
// assistant text/thinking/tool_use, user tool_result, result with usage and
// the error variant — through the session's real ChatEvent stream.
func TestClaudeDialectMapsOutputFrames(t *testing.T) {
	h := newClaudeBridgeHarness(t)

	h.agentWrite(t, map[string]any{"type": "system", "subtype": "init", "session_id": "claude-sess-1"})
	if evt, _ := h.nextEvent(t, ThreadStart, 5*time.Second); evt.Type != ThreadStart {
		t.Fatalf("system/init must map to thread_started, got %s", evt.Type)
	}

	h.agentWrite(t, map[string]any{
		"type": "assistant",
		"message": map[string]any{
			"role": "assistant",
			"content": []any{
				map[string]any{"type": "thinking", "thinking": "pondering"},
				map[string]any{"type": "text", "text": "Hello"},
				map[string]any{"type": "tool_use", "id": "tu-1", "name": "Read"},
			},
		},
	})
	if evt, _ := h.nextEvent(t, ThinkingDelta, 5*time.Second); evt.Text != "pondering" {
		t.Fatalf("thinking delta text = %q", evt.Text)
	}
	if evt, _ := h.nextEvent(t, AssistantDelta, 5*time.Second); evt.Text != "Hello" {
		t.Fatalf("assistant delta text = %q", evt.Text)
	}
	toolEvt, _ := h.nextEvent(t, ToolCallStart, 5*time.Second)
	if toolEvt.ToolName != "Read" || toolEvt.ToolCallID != "tu-1" {
		t.Fatalf("tool_use not mapped: %+v", toolEvt)
	}

	// tool_result arrives on a user frame -> tool_call_end.
	h.agentWrite(t, map[string]any{
		"type": "user",
		"message": map[string]any{
			"role":    "user",
			"content": []any{map[string]any{"type": "tool_result", "tool_use_id": "tu-1", "content": "file body"}},
		},
	})
	if evt, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second); evt.ToolCallID != "tu-1" || evt.ToolStatus != "completed" {
		t.Fatalf("tool_result not mapped: %+v", evt)
	}

	// result: success carries usage -> turn_end with pi usage shape.
	h.agentWrite(t, map[string]any{
		"type": "result", "subtype": "success",
		"session_id": "claude-sess-1", "result": "Hello",
		"usage":          map[string]any{"input_tokens": 11.0, "output_tokens": 22.0},
		"total_cost_usd": 0.33,
	})
	endEvt, _ := h.nextEvent(t, TurnEnd, 5*time.Second)
	if endEvt.Usage == nil || endEvt.Usage.InputTokens != 11 || endEvt.Usage.OutputTokens != 22 || endEvt.Usage.TotalCostUsd != 0.33 {
		t.Fatalf("usage not mapped: %+v", endEvt.Usage)
	}

	// error result -> turn_failed.
	h.agentWrite(t, map[string]any{"type": "result", "subtype": "error_during_execution", "is_error": true, "result": "boom"})
	if evt, _ := h.nextEvent(t, TurnFailed, 5*time.Second); evt.Error != "boom" {
		t.Fatalf("error result must map to turn_failed with the error, got %q", evt.Error)
	}
}

// TestClaudePromptCommandBridgesUserInput pins the command side: prompt ->
// claude user frame on the process stdin, ack (Prompt returns), synthetic
// turn_start, and get_state answering with the session id captured from init.
func TestClaudePromptCommandBridgesUserInput(t *testing.T) {
	h := newClaudeBridgeHarness(t)

	if err := h.sess.Prompt(context.Background(), "hello claude"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	frame := h.nextStdin(t, 5*time.Second)
	if frame["type"] != "user" {
		t.Fatalf("expected a claude user frame, got %v", frame)
	}
	msg, _ := frame["message"].(map[string]any)
	content, _ := msg["content"].([]any)
	block, _ := content[0].(map[string]any)
	if msg["role"] != "user" || block["type"] != "text" || block["text"] != "hello claude" {
		t.Fatalf("user frame payload wrong: %v", frame)
	}
	if evt, _ := h.nextEvent(t, TurnStart, 5*time.Second); evt.Type != TurnStart {
		t.Fatalf("expected synthetic turn_start, got %s", evt.Type)
	}

	// Session id captured from init flows back through get_state.
	h.agentWrite(t, map[string]any{"type": "system", "subtype": "init", "session_id": "claude-sess-2"})
	h.nextEvent(t, ThreadStart, 5*time.Second)
	st, err := h.sess.GetState(context.Background())
	if err != nil {
		t.Fatalf("get_state: %v", err)
	}
	if st.SessionID != "claude-sess-2" {
		t.Fatalf("session id not captured from init, got %q", st.SessionID)
	}
}

// TestClaudeAbortKillsProcess pins abort: the RPC is acked and the process is
// killed (print mode has no in-protocol abort).
func TestClaudeAbortKillsProcess(t *testing.T) {
	h := newClaudeBridgeHarness(t)
	if err := h.sess.Prompt(context.Background(), "long job"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	if err := h.sess.Abort(context.Background()); err != nil {
		t.Fatalf("abort: %v", err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		cnt := h.killCnt
		h.mu.Unlock()
		if cnt > 0 {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("abort must kill the harness process")
}

// TestClaudeEndToEndTurnThroughSession runs one full turn through a real
// *Session: prompt -> mapped events -> TurnEnd with accumulated text.
func TestClaudeEndToEndTurnThroughSession(t *testing.T) {
	h := newClaudeBridgeHarness(t)
	var collected []ChatEvent
	done := make(chan struct{})
	var once sync.Once
	unsub := h.sess.OnEvent(func(evt ChatEvent) {
		collected = append(collected, evt)
		if evt.Type == TurnEnd {
			once.Do(func() { close(done) })
		}
	})
	defer unsub()

	if err := h.sess.Prompt(context.Background(), "say hi"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.agentWrite(t, map[string]any{"type": "system", "subtype": "init", "session_id": "c-e2e"})
	h.agentWrite(t, map[string]any{
		"type":    "assistant",
		"message": map[string]any{"role": "assistant", "content": []any{map[string]any{"type": "text", "text": "hi there"}}},
	})
	h.agentWrite(t, map[string]any{
		"type": "result", "subtype": "success", "result": "hi there",
		"usage": map[string]any{"input_tokens": 5.0, "output_tokens": 7.0}, "total_cost_usd": 0.01,
	})

	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("turn did not end")
	}
	var text string
	for _, evt := range collected {
		if evt.Type == AssistantDelta {
			text += evt.Text
		}
	}
	if text != "hi there" {
		t.Fatalf("assistant text = %q, want %q", text, "hi there")
	}
}

// ---------------------------------------------------------------------------
// P2: image content-block passthrough (design §2.5)
// ---------------------------------------------------------------------------

// TestClaudeUserFrameShape pins the user frame content blocks: a plain-text
// turn encodes one text block, and an image turn appends one base64 image
// content block per attachment.
func TestClaudeUserFrameShape(t *testing.T) {
	d := &claudeDialect{}

	plain := d.userFrame("hello")
	plainContent, ok := plain["message"].(map[string]any)["content"].([]any)
	if !ok || len(plainContent) != 1 {
		t.Fatalf("text-only frame content = %#v, want exactly one block", plain["message"])
	}
	textBlock, _ := plainContent[0].(map[string]any)
	if textBlock["type"] != "text" || textBlock["text"] != "hello" {
		t.Fatalf("text block = %#v", textBlock)
	}

	images := []ImageContent{
		{Type: "image", Data: "aGVsbG8=", MimeType: "image/png"},
		{Type: "image", Data: "e29c82=", MimeType: "image/jpeg"},
	}
	withImgs := d.userFrameWithImages("look at this", images)
	msg, _ := withImgs["message"].(map[string]any)
	if msg["role"] != "user" {
		t.Fatalf("frame role = %#v", msg)
	}
	content, ok := msg["content"].([]any)
	if !ok || len(content) != 3 {
		t.Fatalf("image frame content = %#v, want 3 blocks", msg["content"])
	}
	first, _ := content[0].(map[string]any)
	if first["type"] != "text" || first["text"] != "look at this" {
		t.Fatalf("first content block = %#v, want the text block", first)
	}
	for i, want := range []string{"image/png", "image/jpeg"} {
		block, _ := content[i+1].(map[string]any)
		if block["type"] != "image" {
			t.Fatalf("content block %d = %#v, want image", i+1, block)
		}
		source, _ := block["source"].(map[string]any)
		if source["type"] != "base64" || source["media_type"] != want || source["data"] == "" {
			t.Fatalf("image source block %d = %#v", i+1, source)
		}
	}
}

// TestClaudePromptForwardsImages drives the full pipeline: PromptWithOptions
// with attachments must reach the claude bridge's stdin as one user frame
// whose content array carries the text block plus the image blocks.
func TestClaudePromptForwardsImages(t *testing.T) {
	h := newClaudeBridgeHarness(t)
	err := h.sess.PromptWithOptions(context.Background(), PromptOptions{
		Message: "what is in this picture",
		Images: []ImageContent{
			{Type: "image", Data: "cGljdHVyZQ==", MimeType: "image/png"},
		},
	})
	if err != nil {
		t.Fatalf("prompt with images: %v", err)
	}
	frame := h.nextStdin(t, 5*time.Second)
	if frame["type"] != "user" {
		t.Fatalf("stdin frame type = %#v, want user", frame["type"])
	}
	msg, _ := frame["message"].(map[string]any)
	content, ok := msg["content"].([]any)
	if !ok || len(content) != 2 {
		t.Fatalf("stdin frame content = %#v, want text + image blocks", msg["content"])
	}
	textBlock, _ := content[0].(map[string]any)
	if textBlock["type"] != "text" || textBlock["text"] != "what is in this picture" {
		t.Fatalf("text block = %#v", textBlock)
	}
	imgBlock, _ := content[1].(map[string]any)
	if imgBlock["type"] != "image" {
		t.Fatalf("image block = %#v", imgBlock)
	}
	source, _ := imgBlock["source"].(map[string]any)
	if source["type"] != "base64" || source["media_type"] != "image/png" || source["data"] != "cGljdHVyZQ==" {
		t.Fatalf("image source = %#v", source)
	}
}

// TestStreamBridgeRejectsImagesForNonImageDialect pins the guard: a dialect
// without image support (agy) rejects an image prompt clearly instead of
// silently dropping the attachments.
func TestStreamBridgeRejectsImagesForNonImageDialect(t *testing.T) {
	h := newStreamBridgeTestHarness(t, SourceAntigravity, &agyDialect{})
	err := h.sess.PromptWithOptions(context.Background(), PromptOptions{
		Message: "with a picture",
		Images:  []ImageContent{{Type: "image", Data: "aGk=", MimeType: "image/png"}},
	})
	if err == nil || !strings.Contains(err.Error(), "image") {
		t.Fatalf("image prompt on a non-image dialect must be rejected clearly, got %v", err)
	}
}
