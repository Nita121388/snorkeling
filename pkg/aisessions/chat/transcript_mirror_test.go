// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// External test package: the round-trip test drives the chat-side writer and
// the aisessions-side reader together, so it must import both without an
// internal test-package cycle.
package chat_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// isolateMirrorDataHome points the mirror root (and the aisessions manager
// paths) at a per-test temp dir: wavebase cache → WAVETERM_DATA_HOME env →
// SnorkelingHome fallback. The wavesrv process caches the env once, so the
// cache variable is saved/cleared and restored like pkg/agentdata tests do.
func isolateMirrorDataHome(t *testing.T) string {
	t.Helper()
	oldCache := wavebase.DataHome_VarCache
	wavebase.DataHome_VarCache = ""
	t.Cleanup(func() { wavebase.DataHome_VarCache = oldCache })
	dir := t.TempDir()
	t.Setenv(wavebase.WaveDataHomeEnvVar, filepath.Join(dir, "data-home"))
	return dir
}

// mirrorRound drives one mirrored conversation round the way the SSE handler
// would: user prompt buffered, turn events observed in publish order.
func mirrorRound(t *testing.T, m *chat.LocalTranscriptMirror, turnID, sessionID, userText, assistantText string) {
	t.Helper()
	m.RecordUserPrompt(turnID, userText)
	m.ObserveEvent(chat.ChatEvent{Type: chat.TurnStart, TurnID: turnID})
	if sessionID != "" {
		m.ObserveSessionID(sessionID)
	}
	m.ObserveEvent(chat.ChatEvent{Type: chat.AssistantDelta, Text: assistantText})
	m.ObserveEvent(chat.ChatEvent{Type: chat.ThinkingDelta, Text: "hmm"})
	m.ObserveEvent(chat.ChatEvent{Type: chat.ToolCallStart, ToolCallID: "t0", ToolName: "run_command", Detail: "go test ./..."})
	m.ObserveEvent(chat.ChatEvent{Type: chat.ToolCallEnd, ToolCallID: "t0", ToolName: "run_command", ToolStatus: "completed", Detail: "ok"})
	m.ObserveEvent(chat.ChatEvent{Type: chat.TurnEnd, TurnID: turnID, Usage: &chat.ChatUsage{InputTokens: 10, OutputTokens: 4}})
}

// TestAntigravityLocalTranscriptMirrorRoundTrip is the Pack P1 acceptance
// case: write 2 mirrored rounds, then Manager.Load must read back 4 messages
// with transcriptSource == "local-mirror" — never touching the agent's own
// (opaque) store.
func TestAntigravityLocalTranscriptMirrorRoundTrip(t *testing.T) {
	isolateMirrorDataHome(t)
	const (
		source = "antigravity"
		sid    = "conv-mirror-1"
	)

	m := chat.NewLocalTranscriptMirror(source, "")
	mirrorRound(t, m, "t1", sid, "hello agy", "hi there")
	mirrorRound(t, m, "t2", "", "second question", "second answer")

	// The mirror file lives under <WaveDataDir>/chat-transcripts/antigravity/.
	path := chat.ChatTranscriptPath(source, sid)
	if path == "" {
		t.Fatal("expected a mirror path once the session id is known")
	}
	if filepath.Dir(filepath.Dir(path)) != chat.ChatTranscriptsRoot() {
		t.Fatalf("mirror path %q not rooted under %q", path, chat.ChatTranscriptsRoot())
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read mirror: %v", err)
	}
	lines := 0
	for _, b := range data {
		if b == '\n' {
			lines++
		}
	}
	if lines != 4 {
		t.Fatalf("expected 4 mirror lines (user+assistant × 2 rounds), got %d", lines)
	}

	// Reader side: the aisessions browsing layer resolves the live session
	// and falls back to the mirror because the (fake) native provider has no
	// readable body for antigravity.
	summary := aisessions.SessionSummary{
		Source: source, ID: sid, Title: "mirror round trip", ProjectPath: "/tmp/proj",
	}
	summary.Key = aisessions.StableKey(summary.Source, summary.ID, summary.FilePath)
	aisessions.RegisterLiveSession(summary)
	t.Cleanup(func() { aisessions.RemoveLiveSession(sid) })

	mgr := aisessions.NewManager("", nil)
	detail, err := mgr.Load(context.Background(), sid, aisessions.LoadOptions{})
	if err != nil {
		t.Fatalf("Manager.Load: %v", err)
	}
	if detail.TranscriptSource != "local-mirror" {
		t.Fatalf("transcriptSource = %q, want %q", detail.TranscriptSource, "local-mirror")
	}
	if len(detail.Messages) != 4 {
		t.Fatalf("expected 4 messages from the mirror, got %d", len(detail.Messages))
	}
	wantRoles := []string{"user", "assistant", "user", "assistant"}
	wantTexts := []string{"hello agy", "hi there", "second question", "second answer"}
	for i, msg := range detail.Messages {
		if msg.Role != wantRoles[i] {
			t.Fatalf("message %d role = %q, want %q", i, msg.Role, wantRoles[i])
		}
		if msg.Text != wantTexts[i] {
			t.Fatalf("message %d text = %q, want %q", i, msg.Text, wantTexts[i])
		}
		if msg.ItemKey == "" {
			t.Fatalf("message %d has no stable ItemKey", i)
		}
	}
	if detail.Messages[1].Thinking != "hmm" {
		t.Fatalf("assistant thinking not mirrored: %q", detail.Messages[1].Thinking)
	}

	// Delete cleanup: removing the session also removes its mirror.
	if err := chat.DeleteChatTranscript(source, sid); err != nil {
		t.Fatalf("delete mirror: %v", err)
	}
	if _, ok := aisessions.ReadChatTranscriptMessages(source, sid); ok {
		t.Fatal("mirror should be gone after DeleteChatTranscript")
	}
}

// TestLocalTranscriptMirrorPendingUserFlush: the first agy round buffers the
// user prompt until init reveals the conversation id; the record must not be
// dropped or duplicated.
func TestLocalTranscriptMirrorPendingUserFlush(t *testing.T) {
	isolateMirrorDataHome(t)
	m := chat.NewLocalTranscriptMirror("antigravity", "")
	m.RecordUserPrompt("t1", "first prompt") // buffered: no session id yet
	m.ObserveEvent(chat.ChatEvent{Type: chat.TurnStart, TurnID: "t1"})
	m.ObserveEvent(chat.ChatEvent{Type: chat.ThreadStart, SessionID: "conv-pending-1"})
	m.ObserveEvent(chat.ChatEvent{Type: chat.AssistantDelta, Text: "answer"})
	m.ObserveEvent(chat.ChatEvent{Type: chat.TurnEnd})

	msgs, ok := aisessions.ReadChatTranscriptMessages("antigravity", "conv-pending-1")
	if !ok {
		t.Fatal("expected mirror records after the id was observed")
	}
	if len(msgs) != 2 {
		t.Fatalf("expected user+assistant records, got %d messages", len(msgs))
	}
	if msgs[0].Role != "user" || msgs[0].Text != "first prompt" {
		t.Fatalf("flushed user record wrong: %+v", msgs[0])
	}
	if msgs[1].Role != "assistant" || msgs[1].Text != "answer" {
		t.Fatalf("assistant record wrong: %+v", msgs[1])
	}
}

// TestLocalTranscriptMirrorToolAggregation: repeated same-name tool calls keep
// separate cards (keyed by ToolCallID) and failed ends map to status failed.
func TestLocalTranscriptMirrorToolAggregation(t *testing.T) {
	isolateMirrorDataHome(t)
	m := chat.NewLocalTranscriptMirror("antigravity", "conv-tools-1")
	m.ObserveEvent(chat.ChatEvent{Type: chat.TurnStart, TurnID: "t1"})
	m.ObserveEvent(chat.ChatEvent{Type: chat.ToolCallStart, ToolCallID: "a", ToolName: "run_command", Detail: "cmd one"})
	m.ObserveEvent(chat.ChatEvent{Type: chat.ToolCallStart, ToolCallID: "b", ToolName: "run_command", Detail: "cmd two"})
	m.ObserveEvent(chat.ChatEvent{Type: chat.ToolCallUpdate, ToolCallID: "a", ToolName: "run_command", Detail: "partial"})
	m.ObserveEvent(chat.ChatEvent{Type: chat.ToolCallEnd, ToolCallID: "a", ToolName: "run_command", ToolStatus: "completed"})
	m.ObserveEvent(chat.ChatEvent{Type: chat.ToolCallEnd, ToolCallID: "b", ToolName: "run_command", ToolStatus: "failed", Detail: "boom"})
	m.ObserveEvent(chat.ChatEvent{Type: chat.TurnEnd})

	data, err := os.ReadFile(chat.ChatTranscriptPath("antigravity", "conv-tools-1"))
	if err != nil {
		t.Fatalf("read mirror: %v", err)
	}
	var last chat.ChatTranscriptRecord
	for _, line := range splitLines(data) {
		if line == "" {
			continue
		}
		if err := json.Unmarshal([]byte(line), &last); err != nil {
			t.Fatalf("unmarshal %q: %v", line, err)
		}
	}
	if len(last.Tools) != 2 {
		t.Fatalf("expected 2 aggregated tools, got %d: %+v", len(last.Tools), last.Tools)
	}
	if last.Tools[0].Detail != "partial" || last.Tools[0].Status != "completed" {
		t.Fatalf("tool a wrong: %+v", last.Tools[0])
	}
	if last.Tools[1].Status != "failed" || last.Tools[1].Detail != "boom" {
		t.Fatalf("tool b wrong: %+v", last.Tools[1])
	}
}

// TestSafeTranscriptSessionID pins the path-element hardening: separators,
// traversal fragments and empty ids must never produce a dangerous path.
func TestSafeTranscriptSessionID(t *testing.T) {
	cases := map[string]string{
		"conv-1":        "conv-1",
		"a/b":           "a_b",
		`..\..\evil`:    ".._.._evil",
		"..":            "__",
		".":             "_",
		"":              "",
		"with space":    "with_space",
		"ümlaut":        "_mlaut",
		"snake_case.ok": "snake_case.ok",
	}
	for in, want := range cases {
		// The escape path: safeTranscriptSessionID is unexported; exercise it
		// through ChatTranscriptPath (empty result for empty ids).
		if in == "" {
			if chat.ChatTranscriptPath("antigravity", "") != "" {
				t.Fatalf("empty session id must yield no path")
			}
			continue
		}
		got := filepath.Base(chat.ChatTranscriptPath("antigravity", in))
		wantPath := want + ".jsonl"
		if got != wantPath {
			t.Fatalf("safe id %q -> %q, want %q", in, got, wantPath)
		}
	}
	// The ".." case must never resolve outside the transcripts root.
	root := chat.ChatTranscriptsRoot()
	p := chat.ChatTranscriptPath("antigravity", "..")
	if filepath.Dir(p) != filepath.Join(root, "antigravity") {
		t.Fatalf("unsafe dir for '..': %q", p)
	}
}

func splitLines(b []byte) []string {
	var out []string
	start := 0
	for i, c := range b {
		if c == '\n' {
			out = append(out, string(b[start:i]))
			start = i + 1
		}
	}
	if start < len(b) {
		out = append(out, string(b[start:]))
	}
	return out
}
