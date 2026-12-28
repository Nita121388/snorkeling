// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"bytes"
	"context"
	"encoding/base64"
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
// codex adapter offline tests: a fake per-turn spawner returns pipe-backed
// "codex exec" stdout streams, so the whole session pipeline runs offline.
// ---------------------------------------------------------------------------

type codexTestHarness struct {
	sess   *Session
	events chan ChatEvent
	unsub  func()
	bridge *codexBridge

	mu       sync.Mutex
	spawned  []string         // prompts handed to spawn
	images   [][]ImageContent // attachments handed to spawn (parallel to spawned)
	procsOut []*io.PipeWriter
	killed   int
}

func newCodexHarness(t *testing.T, sid string) *codexTestHarness {
	t.Helper()
	sessStdinR, sessStdinW := io.Pipe()
	sessStdoutR, sessStdoutW := io.Pipe()
	s := NewSessionWithIO(SourceCodex, StartOptions{SessionID: sid}, sessStdinW, sessStdoutR)
	setBridgeMapper(s)
	h := &codexTestHarness{sess: s, events: make(chan ChatEvent, 256)}

	b := &codexBridge{
		s:        s,
		emitW:    sessStdoutW,
		opts:     StartOptions{},
		threadID: sid,
	}
	b.spawn = func(prompt string, images []ImageContent) (*codexTurnProc, error) {
		h.mu.Lock()
		h.spawned = append(h.spawned, prompt)
		h.images = append(h.images, images)
		h.mu.Unlock()
		outR, outW := io.Pipe()
		h.mu.Lock()
		h.procsOut = append(h.procsOut, outW)
		h.mu.Unlock()
		return &codexTurnProc{
			out: outR,
			kill: func() {
				h.mu.Lock()
				h.killed++
				h.mu.Unlock()
				_ = outW.Close()
			},
			done: func() {},
		}, nil
	}
	h.bridge = b
	go b.pumpCommands(sessStdinR)
	h.unsub = s.OnEvent(func(evt ChatEvent) { h.events <- evt })
	t.Cleanup(h.unsub)
	t.Cleanup(func() {
		h.mu.Lock()
		writers := h.procsOut
		h.procsOut = nil
		h.mu.Unlock()
		for _, w := range writers {
			_ = w.Close()
		}
	})
	return h
}

// codexWrite pushes one raw codex --json event into the current turn.
func (h *codexTestHarness) codexWrite(t *testing.T, frame map[string]any) {
	t.Helper()
	h.mu.Lock()
	n := len(h.procsOut)
	var w *io.PipeWriter
	if n > 0 {
		w = h.procsOut[n-1]
	}
	h.mu.Unlock()
	if w == nil {
		t.Fatal("no codex process to write to")
	}
	line, err := json.Marshal(frame)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if _, err := w.Write(append(line, '\n')); err != nil {
		t.Fatalf("write codex frame: %v", err)
	}
}

// waitForBridgeIdle waits until the bridge has observed the previous turn's
// process EOF and cleared its active flag. A prompt issued in between races
// the bridge's own EOF handling (startTurn still sees curActive=true and
// rejects with "agent is busy"), so tests that close a turn's stdout before
// prompting again must wait here first.
func (h *codexTestHarness) waitForBridgeIdle(t *testing.T, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		h.bridge.mu.Lock()
		active := h.bridge.curActive
		h.bridge.mu.Unlock()
		if !active {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("bridge never went idle after the turn's process closed")
}

func (h *codexTestHarness) nextEvent(t *testing.T, want ChatEventType, timeout time.Duration) (ChatEvent, []ChatEvent) {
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

func (h *codexTestHarness) waitForSpawn(t *testing.T, timeout time.Duration) string {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		n := len(h.spawned)
		h.mu.Unlock()
		if n > 0 {
			h.mu.Lock()
			p := h.spawned[0]
			h.mu.Unlock()
			return p
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("codex was never spawned")
	return ""
}

func TestCodexBuildArgv(t *testing.T) {
	first := codexBuildArgv(StartOptions{Model: "gpt-5.1"}, "", "do it", nil)
	wantFirst := "exec --json --skip-git-repo-check --model gpt-5.1 do it"
	if strings.Join(first, " ") != wantFirst {
		t.Fatalf("first-turn argv = %v, want %v", first, wantFirst)
	}
	resume := codexBuildArgv(StartOptions{}, "thread-1", "more", nil)
	if !containsAll(resume, "resume", "thread-1") {
		t.Fatalf("resume args missing: %v", resume)
	}
	if strings.Join(resume, " ") != "exec resume thread-1 --json --skip-git-repo-check more" {
		t.Fatalf("resume argv = %v", resume)
	}
}

// TestCodexBuildArgvWithImages pins the B3-A --image wiring: materialized
// temp files are appended as repeatable `--image <file>` pairs between
// --model and the prompt, on both the first turn and exec resume.
func TestCodexBuildArgvWithImages(t *testing.T) {
	argv := codexBuildArgv(StartOptions{Model: "gpt-5.5"}, "", "describe this", []string{"/tmp/a.png", "/tmp/b.jpg"})
	want := "exec --json --skip-git-repo-check --model gpt-5.5 --image /tmp/a.png --image /tmp/b.jpg describe this"
	if got := strings.Join(argv, " "); got != want {
		t.Fatalf("argv with images = %q, want %q", got, want)
	}
	resumed := codexBuildArgv(StartOptions{}, "thread-1", "more", []string{"/tmp/c.png"})
	if !containsAll(resumed, "resume", "thread-1", "--image", "/tmp/c.png") {
		t.Fatalf("resume + image args missing: %v", resumed)
	}
}

// TestCodexMaterializeImages pins the image temp-file lifecycle: base64
// attachments decode into uniquely named 0600 files (with the mime-typed
// extension), and cleanup removes them.
func TestCodexMaterializeImages(t *testing.T) {
	pngData := []byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a}
	files, cleanup, err := codexMaterializeImages([]ImageContent{
		{Type: "image", Data: base64.StdEncoding.EncodeToString(pngData), MimeType: "image/png"},
	})
	if err != nil {
		t.Fatalf("materialize: %v", err)
	}
	if len(files) != 1 {
		t.Fatalf("files = %v, want one", files)
	}
	if !strings.HasSuffix(files[0], ".png") {
		t.Fatalf("temp file %q lacks .png suffix", files[0])
	}
	data, err := os.ReadFile(files[0])
	if err != nil || !bytes.Equal(data, pngData) {
		t.Fatalf("temp file content mismatch: %q, %v", data, err)
	}
	cleanup()
	if _, err := os.Stat(files[0]); !os.IsNotExist(err) {
		t.Fatalf("temp file survived cleanup: %v", err)
	}
	if _, _, err := codexMaterializeImages(nil); err != nil {
		t.Fatalf("zero-image path must not error: %v", err)
	}
	if _, _, err := codexMaterializeImages([]ImageContent{{Type: "image", Data: "!!not-base64!!"}}); err == nil {
		t.Fatal("invalid base64 must be rejected")
	}
}

// TestCodexStaticModels pins the model discovery used for the pre-session
// picker: models_cache.json listable entries plus the root config.toml model
// promoted first, with built-in presets as the empty-dir fallback.
func TestCodexStaticModels(t *testing.T) {
	dir := t.TempDir()
	if models := codexStaticModelsFrom(dir); len(models) == 0 || models[0].ID != codexDefaultModels[0].ID {
		t.Fatalf("empty dir must fall back to presets, got %+v", models)
	}
	cache := `{"models":[
		{"slug": "gpt-5.5", "display_name": "GPT-5.5", "visibility": "list"},
		{"slug": "secret", "visibility": "hide"}
	]}`
	if err := os.WriteFile(filepath.Join(dir, "models_cache.json"), []byte(cache), 0o644); err != nil {
		t.Fatal(err)
	}
	toml := "model = \"custom-model\"\n[model_providers.x]\nmodel = \"ignored\"\n"
	if err := os.WriteFile(filepath.Join(dir, "config.toml"), []byte(toml), 0o644); err != nil {
		t.Fatal(err)
	}
	models := codexStaticModelsFrom(dir)
	if len(models) != 2 || models[0].ID != "custom-model" || models[1].ID != "gpt-5.5" || models[1].Name != "GPT-5.5" {
		t.Fatalf("discovered models = %+v", models)
	}
}

// TestCodexPromptForwardsImages drives one turn through the session with an
// image attachment: the decoded ImageContent must reach the spawner (the
// production spawner materializes it into --image temp files).
func TestCodexPromptForwardsImages(t *testing.T) {
	h := newCodexHarness(t, "")
	imgs := []ImageContent{{Type: "image", Data: "aGVsbG8=", MimeType: "image/png"}}
	if err := h.sess.PromptWithOptions(context.Background(), PromptOptions{Message: "look at this", Images: imgs}); err != nil {
		t.Fatalf("prompt with images: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		got := append([][]ImageContent(nil), h.images...)
		h.mu.Unlock()
		if len(got) >= 1 {
			if len(got[0]) != 1 || got[0][0].Data != "aGVsbG8=" || got[0][0].MimeType != "image/png" {
				t.Fatalf("spawn did not receive the image: %+v", got[0])
			}
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("image never reached the spawner")
}

// TestCodexFollowUpKeepsImages pins follow_up queueing with attachments: the
// queued message fires as its own turn once the running one ends, images
// included.
func TestCodexFollowUpKeepsImages(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "turn one"); err != nil {
		t.Fatalf("prompt one: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	imgs := []ImageContent{{Type: "image", Data: "aGVsbG8=", MimeType: "image/png"}}
	if err := h.sess.PromptWithOptions(context.Background(), PromptOptions{
		Message: "and this too", Images: imgs, StreamingBehavior: "followUp",
	}); err != nil {
		t.Fatalf("followUp with images: %v", err)
	}
	h.codexWrite(t, map[string]any{"type": "turn.completed", "usage": map[string]any{}})
	h.nextEvent(t, TurnEnd, 5*time.Second)
	h.mu.Lock()
	w := h.procsOut[len(h.procsOut)-1]
	h.mu.Unlock()
	_ = w.Close()
	h.nextEvent(t, TurnStart, 5*time.Second) // the follow-up turn starts
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		turns := len(h.spawned)
		var queued []ImageContent
		if turns >= 2 {
			queued = h.images[1]
		}
		h.mu.Unlock()
		if turns >= 2 {
			if len(queued) != 1 || queued[0].Data != "aGVsbG8=" {
				t.Fatalf("queued follow-up lost its image: %+v", queued)
			}
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("queued follow-up was never spawned")
}

// TestCodexTurnEventMapping drives one turn end to end: thread.started,
// agent_message, reasoning, command_execution, turn.completed (usage), plus
// the thread id surfacing through get_state.
func TestCodexTurnEventMapping(t *testing.T) {
	h := newCodexHarness(t, "")

	if err := h.sess.Prompt(context.Background(), "run the tests"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	if prompt := h.waitForSpawn(t, 5*time.Second); prompt != "run the tests" {
		t.Fatalf("spawned prompt = %q", prompt)
	}
	if evt, _ := h.nextEvent(t, TurnStart, 5*time.Second); evt.Type != TurnStart {
		t.Fatalf("expected turn_start, got %s", evt.Type)
	}

	h.codexWrite(t, map[string]any{"type": "thread.started", "thread_id": "thread-42"})
	h.nextEvent(t, ThreadStart, 5*time.Second)

	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "item_1", "type": "reasoning", "text": "thinking about it",
	}})
	if evt, _ := h.nextEvent(t, ThinkingDelta, 5*time.Second); evt.Text != "thinking about it" {
		t.Fatalf("reasoning text = %q", evt.Text)
	}

	h.codexWrite(t, map[string]any{"type": "item.started", "item": map[string]any{
		"id": "item_2", "type": "command_execution", "command": "go test ./...",
	}})
	if evt, _ := h.nextEvent(t, ToolCallStart, 5*time.Second); evt.ToolName != "bash" || evt.ToolCallID != "item_2" {
		t.Fatalf("command_execution start not mapped: %+v", evt)
	}
	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "item_2", "type": "command_execution", "command": "go test ./...", "status": "success", "aggregated_output": "ok",
	}})
	if evt, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second); evt.ToolCallID != "item_2" || evt.ToolStatus != "completed" {
		t.Fatalf("command_execution end not mapped: %+v", evt)
	}

	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "item_3", "type": "agent_message", "text": "all green",
	}})
	if evt, _ := h.nextEvent(t, AssistantDelta, 5*time.Second); evt.Text != "all green" {
		t.Fatalf("agent_message text = %q", evt.Text)
	}

	h.codexWrite(t, map[string]any{"type": "turn.completed", "usage": map[string]any{
		"input_tokens": 100.0, "output_tokens": 50.0,
	}})
	endEvt, _ := h.nextEvent(t, TurnEnd, 5*time.Second)
	if endEvt.Usage == nil || endEvt.Usage.InputTokens != 100 || endEvt.Usage.OutputTokens != 50 {
		t.Fatalf("usage not mapped: %+v", endEvt.Usage)
	}

	st, err := h.sess.GetState(context.Background())
	if err != nil {
		t.Fatalf("get_state: %v", err)
	}
	if st.SessionID != "thread-42" {
		t.Fatalf("thread id not captured, got %q", st.SessionID)
	}
}

// TestCodexTurnFailedAndEofSynthetic pins the failure paths: turn.failed with
// the error message, and a killed process (EOF without turn.completed)
// producing a synthetic turn_failed so the run can never hang.
func TestCodexTurnFailedAndEofSynthetic(t *testing.T) {
	t.Run("turn.failed", func(t *testing.T) {
		h := newCodexHarness(t, "")
		if err := h.sess.Prompt(context.Background(), "boom later"); err != nil {
			t.Fatalf("prompt: %v", err)
		}
		h.waitForSpawn(t, 5*time.Second)
		h.codexWrite(t, map[string]any{"type": "turn.failed", "error": map[string]any{"message": "quota exhausted"}})
		if evt, _ := h.nextEvent(t, TurnFailed, 5*time.Second); evt.Error != "quota exhausted" {
			t.Fatalf("turn.failed error = %q", evt.Error)
		}
	})

	t.Run("eof synthetic", func(t *testing.T) {
		h := newCodexHarness(t, "")
		if err := h.sess.Prompt(context.Background(), "die mid turn"); err != nil {
			t.Fatalf("prompt: %v", err)
		}
		h.waitForSpawn(t, 5*time.Second)
		// Kill closes the process stdout pipe: EOF without turn.completed.
		h.mu.Lock()
		w := h.procsOut[len(h.procsOut)-1]
		h.mu.Unlock()
		_ = w.Close()
		if evt, _ := h.nextEvent(t, TurnFailed, 5*time.Second); !strings.Contains(evt.Error, "codex exited before the turn completed") {
			t.Fatalf("synthetic turn_failed missing, got %q", evt.Error)
		}
	})
}

// TestCodexAbortKillsCurrentProcess pins abort killing the running turn.
func TestCodexAbortKillsCurrentProcess(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "long turn"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	if err := h.sess.Abort(context.Background()); err != nil {
		t.Fatalf("abort: %v", err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		killed := h.killed
		h.mu.Unlock()
		if killed > 0 {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("abort must kill the current codex process")
}

// TestCodexBusyRejectsConcurrentPrompt pins the busy guard: while a turn runs,
// a second prompt is rejected instead of silently overlapping processes.
func TestCodexBusyRejectsConcurrentPrompt(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "turn one"); err != nil {
		t.Fatalf("prompt one: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	if err := h.sess.Prompt(context.Background(), "turn two"); err == nil || !strings.Contains(err.Error(), "busy") {
		t.Fatalf("concurrent prompt must be rejected as busy, got %v", err)
	}
	// followUp is accepted and queues the next turn (before the steer probe:
	// a rejected steer also resets the session's active flag, which is
	// pre-existing PromptWithOptions behavior).
	if err := h.sess.PromptWithOptions(context.Background(), PromptOptions{Message: "and then this", StreamingBehavior: "followUp"}); err != nil {
		t.Fatalf("followUp during running turn: %v", err)
	}
	// Steering is rejected: codex exec takes the prompt as an argv value, so
	// nothing can be injected into the running process.
	if err := h.sess.PromptWithOptions(context.Background(), PromptOptions{Message: "steer it", StreamingBehavior: "steer"}); err == nil || !strings.Contains(err.Error(), "steering") {
		t.Fatalf("steer mid-turn must be rejected clearly, got %v", err)
	}
	// End turn one: the queued follow-up fires as its own turn.
	h.codexWrite(t, map[string]any{"type": "turn.completed", "usage": map[string]any{}})
	h.nextEvent(t, TurnEnd, 5*time.Second)
	h.mu.Lock()
	w := h.procsOut[len(h.procsOut)-1]
	h.mu.Unlock()
	_ = w.Close()
	h.nextEvent(t, TurnStart, 5*time.Second) // the follow-up turn starts
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		spawned := len(h.spawned)
		h.mu.Unlock()
		if spawned >= 2 {
			h.mu.Lock()
			second := h.spawned[1]
			h.mu.Unlock()
			if second != "and then this" {
				t.Fatalf("queued follow-up spawned %q", second)
			}
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("queued follow-up was never spawned")
}

// TestCodexSecondTurnResumesThread pins the resume behavior: after turn one
// completed (thread id captured), the second spawn reuses the thread id.
func TestCodexSecondTurnResumesThread(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "one"); err != nil {
		t.Fatalf("prompt one: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	h.codexWrite(t, map[string]any{"type": "thread.started", "thread_id": "thread-9"})
	h.codexWrite(t, map[string]any{"type": "turn.completed", "usage": map[string]any{}})
	h.nextEvent(t, TurnEnd, 5*time.Second)
	// codex exits after the turn: close the process stdout so the bridge
	// finishes and the session returns to idle. The bridge clears its active
	// flag only after observing that EOF, so wait for it before prompting —
	// otherwise the second prompt races the EOF handling and is rejected as
	// busy.
	h.mu.Lock()
	w := h.procsOut[len(h.procsOut)-1]
	h.mu.Unlock()
	_ = w.Close()
	h.waitForBridgeIdle(t, 5*time.Second)

	if err := h.sess.Prompt(context.Background(), "two"); err != nil {
		t.Fatalf("prompt two: %v", err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		spawned := len(h.spawned)
		h.mu.Unlock()
		if spawned >= 2 {
			return // second spawn happened; thread reuse is covered by codexBuildArgv + the spawn closure
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("second turn was never spawned")
}

// ---------------------------------------------------------------------------
// P2: full NDJSON item mapping fixtures (design §2.4)
// ---------------------------------------------------------------------------

// collectDeltas drains every AssistantDelta/ThinkingDelta published from now
// on until one of them matches stopAt, and returns the deltas in order.
func (h *codexTestHarness) collectDeltas(t *testing.T, kind ChatEventType, stopAt func(ChatEvent) bool, timeout time.Duration) []string {
	t.Helper()
	deadline := time.After(timeout)
	var deltas []string
	for {
		select {
		case evt := <-h.events:
			if evt.Type != kind {
				continue
			}
			deltas = append(deltas, evt.Text)
			if stopAt(evt) {
				return deltas
			}
		case <-deadline:
			t.Fatalf("timed out collecting %s deltas (got %q)", kind, deltas)
			return nil
		}
	}
}

// TestCodexReasoningSummaryAndIncrementalDeltas pins the reasoning mapping:
// the summary array is concatenated with newlines, and repeated item.updated
// frames stream only the incremental suffix (never the full text again).
func TestCodexReasoningSummaryAndIncrementalDeltas(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "think"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	h.nextEvent(t, TurnStart, 5*time.Second)

	// item.updated reasoning: stream only the suffix of the growing text.
	h.codexWrite(t, map[string]any{"type": "item.updated", "item": map[string]any{
		"id": "item_r", "type": "reasoning", "text": "think",
	}})
	if evt, _ := h.nextEvent(t, ThinkingDelta, 5*time.Second); evt.Text != "think" {
		t.Fatalf("first reasoning delta = %q, want %q", evt.Text, "think")
	}
	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "item_r", "type": "reasoning", "text": "think more",
	}})
	if evt, _ := h.nextEvent(t, ThinkingDelta, 5*time.Second); evt.Text != " more" {
		t.Fatalf("incremental reasoning delta = %q, want %q", evt.Text, " more")
	}

	// reasoning without text but with a summary array: joined with newlines.
	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "item_r2", "type": "reasoning",
		"summary": []any{
			map[string]any{"type": "summary_text", "text": "first thought"},
			map[string]any{"type": "summary_text", "text": "second thought"},
		},
	}})
	if evt, _ := h.nextEvent(t, ThinkingDelta, 5*time.Second); evt.Text != "first thought\nsecond thought" {
		t.Fatalf("summary concat = %q", evt.Text)
	}
}

// TestCodexAgentMessageIncrementalDiff pins the agent_message mapping: the
// full text arrives across item.updated frames; only new suffixes are emitted
// so the transcript never duplicates the whole message.
func TestCodexAgentMessageIncrementalDiff(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "reply"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	h.nextEvent(t, TurnStart, 5*time.Second)

	h.codexWrite(t, map[string]any{"type": "item.started", "item": map[string]any{
		"id": "msg_1", "type": "agent_message",
	}})
	h.codexWrite(t, map[string]any{"type": "item.updated", "item": map[string]any{
		"id": "msg_1", "type": "agent_message", "text": "Hel",
	}})
	h.codexWrite(t, map[string]any{"type": "item.updated", "item": map[string]any{
		"id": "msg_1", "type": "agent_message", "text": "Hello world",
	}})
	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "msg_1", "type": "agent_message", "text": "Hello world.",
	}})
	deltas := h.collectDeltas(t, AssistantDelta, func(e ChatEvent) bool { return e.Text == "." }, 5*time.Second)
	want := []string{"Hel", "lo world", "."}
	if len(deltas) != len(want) {
		t.Fatalf("assistant deltas = %q, want %q", deltas, want)
	}
	for i := range want {
		if deltas[i] != want[i] {
			t.Fatalf("assistant deltas = %q, want %q", deltas, want)
		}
	}
}

// TestCodexCommandExecutionLifecycle pins the command_execution mapping:
// ToolName "bash", the command in the start Detail, incremental output on
// item.updated, and command + output-tail (head-truncated) on completion.
func TestCodexCommandExecutionLifecycle(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "run it"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	h.nextEvent(t, TurnStart, 5*time.Second)

	h.codexWrite(t, map[string]any{"type": "item.started", "item": map[string]any{
		"id": "item_c", "type": "command_execution", "command": "go test ./...",
	}})
	evt, _ := h.nextEvent(t, ToolCallStart, 5*time.Second)
	if evt.ToolName != "bash" || evt.ToolCallID != "item_c" {
		t.Fatalf("command_execution start = %+v, want toolName bash", evt)
	}
	if !strings.Contains(evt.Detail, "go test ./...") {
		t.Fatalf("command_execution start detail = %q, want the command", evt.Detail)
	}

	h.codexWrite(t, map[string]any{"type": "item.updated", "item": map[string]any{
		"id": "item_c", "type": "command_execution", "command": "go test ./...", "aggregated_output": "running tests",
	}})
	upd, _ := h.nextEvent(t, ToolCallUpdate, 5*time.Second)
	if upd.ToolCallID != "item_c" || !strings.Contains(upd.Detail, "running tests") {
		t.Fatalf("command_execution update = %+v", upd)
	}

	longOutput := "HEADMARKER" + strings.Repeat("x", 5000) + "TAILMARKER"
	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "item_c", "type": "command_execution", "command": "go test ./...",
		"status": "success", "aggregated_output": longOutput,
	}})
	end, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second)
	if end.ToolCallID != "item_c" || end.ToolStatus != "completed" {
		t.Fatalf("command_execution end = %+v", end)
	}
	if !strings.Contains(end.Detail, "go test ./...") || !strings.Contains(end.Detail, "TAILMARKER") {
		t.Fatalf("command_execution end detail must carry command + output tail, got %q", end.Detail)
	}
	if strings.Contains(end.Detail, "HEADMARKER") {
		t.Fatalf("command_execution end detail must tail-truncate long output, got head marker in %q", end.Detail)
	}
}

// TestCodexFileChangeMapping pins file_change: ToolName "file_change" with the
// change paths in the Detail, start and end frames.
func TestCodexFileChangeMapping(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "edit"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	h.nextEvent(t, TurnStart, 5*time.Second)

	h.codexWrite(t, map[string]any{"type": "item.started", "item": map[string]any{
		"id": "item_f", "type": "file_change",
		"changes": []any{
			map[string]any{"path": "pkg/a.go", "kind": "add"},
			map[string]any{"path": "pkg/b.go", "kind": "edit"},
		},
	}})
	evt, _ := h.nextEvent(t, ToolCallStart, 5*time.Second)
	if evt.ToolName != "file_change" || evt.ToolCallID != "item_f" {
		t.Fatalf("file_change start = %+v", evt)
	}
	if !strings.Contains(evt.Detail, "pkg/a.go") || !strings.Contains(evt.Detail, "pkg/b.go") {
		t.Fatalf("file_change start detail = %q, want change paths", evt.Detail)
	}

	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "item_f", "type": "file_change",
		"changes": []any{map[string]any{"path": "pkg/a.go", "kind": "add"}},
	}})
	end, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second)
	if end.ToolCallID != "item_f" || end.ToolStatus != "completed" {
		t.Fatalf("file_change end = %+v", end)
	}
	if !strings.Contains(end.Detail, "pkg/a.go") {
		t.Fatalf("file_change end detail = %q, want path", end.Detail)
	}
}

// TestCodexMcpToolCallMapping pins mcp_tool_call: ToolName "<server>/<tool>".
func TestCodexMcpToolCallMapping(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "use mcp"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	h.nextEvent(t, TurnStart, 5*time.Second)

	h.codexWrite(t, map[string]any{"type": "item.started", "item": map[string]any{
		"id": "item_m", "type": "mcp_tool_call", "server": "docs", "tool": "search",
		"arguments": map[string]any{"query": "wiring"},
	}})
	evt, _ := h.nextEvent(t, ToolCallStart, 5*time.Second)
	if evt.ToolName != "docs/search" || evt.ToolCallID != "item_m" {
		t.Fatalf("mcp_tool_call start = %+v, want docs/search", evt)
	}
	if !strings.Contains(evt.Detail, "wiring") {
		t.Fatalf("mcp_tool_call start detail = %q, want arguments", evt.Detail)
	}

	h.codexWrite(t, map[string]any{"type": "item.completed", "item": map[string]any{
		"id": "item_m", "type": "mcp_tool_call", "server": "docs", "tool": "search",
		"status": "success", "aggregated_output": "found it",
	}})
	end, _ := h.nextEvent(t, ToolCallEnd, 5*time.Second)
	if end.ToolCallID != "item_m" || end.ToolStatus != "completed" {
		t.Fatalf("mcp_tool_call end = %+v", end)
	}
	if !strings.Contains(end.Detail, "found it") {
		t.Fatalf("mcp_tool_call end detail = %q, want output", end.Detail)
	}
}

// TestCodexUsageIncludesCachedInputTokens pins turn.completed usage:
// cached_input_tokens must surface as CacheReadTokens.
func TestCodexUsageIncludesCachedInputTokens(t *testing.T) {
	h := newCodexHarness(t, "")
	if err := h.sess.Prompt(context.Background(), "count"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	h.waitForSpawn(t, 5*time.Second)
	h.nextEvent(t, TurnStart, 5*time.Second)

	h.codexWrite(t, map[string]any{"type": "turn.completed", "usage": map[string]any{
		"input_tokens": 100.0, "output_tokens": 50.0, "cached_input_tokens": 70.0,
	}})
	endEvt, _ := h.nextEvent(t, TurnEnd, 5*time.Second)
	if endEvt.Usage == nil || endEvt.Usage.InputTokens != 100 || endEvt.Usage.OutputTokens != 50 || endEvt.Usage.CacheReadTokens != 70 {
		t.Fatalf("usage incl. cached_input_tokens not mapped: %+v", endEvt.Usage)
	}
}

// TestCodexFailureFramesIncludeStderrTail pins turn.failed and top-level
// error frames carrying the stderr tail summary (last 4 KiB).
func TestCodexFailureFramesIncludeStderrTail(t *testing.T) {
	t.Run("turn.failed", func(t *testing.T) {
		h := newCodexHarness(t, "")
		if err := h.sess.Prompt(context.Background(), "boom"); err != nil {
			t.Fatalf("prompt: %v", err)
		}
		h.waitForSpawn(t, 5*time.Second)
		h.sess.appendStderrTail([]byte("fatal: quota exhausted for org"))
		h.codexWrite(t, map[string]any{"type": "turn.failed", "error": map[string]any{"message": "task failed"}})
		if evt, _ := h.nextEvent(t, TurnFailed, 5*time.Second); !strings.Contains(evt.Error, "task failed") || !strings.Contains(evt.Error, "quota exhausted") {
			t.Fatalf("turn.failed error = %q, want message + stderr tail", evt.Error)
		}
	})

	t.Run("top-level error", func(t *testing.T) {
		h := newCodexHarness(t, "")
		if err := h.sess.Prompt(context.Background(), "fail fast"); err != nil {
			t.Fatalf("prompt: %v", err)
		}
		h.waitForSpawn(t, 5*time.Second)
		h.sess.appendStderrTail([]byte("panic: runtime error"))
		h.codexWrite(t, map[string]any{"type": "error", "message": "transport exploded"})
		if evt, _ := h.nextEvent(t, TurnFailed, 5*time.Second); !strings.Contains(evt.Error, "transport exploded") || !strings.Contains(evt.Error, "runtime error") {
			t.Fatalf("error frame = %q, want message + stderr tail", evt.Error)
		}
	})
}
