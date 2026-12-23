// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
package aisessionsservice

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// TestChatStreamHandler_AttachOnly exercises the full SSE plumbing without a
// real LLM call: POST with no sessionId (fresh pi session) + empty message
// → session_state snapshot, stream ends. Uses real httptest.Server.
func TestChatStreamHandler_AttachOnly(t *testing.T) {
	if _, err := exec.LookPath("pi"); err != nil {
		t.Skip("pi binary not found; skipping SSE integration test")
	}
	srv := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer srv.Close()

	// No sessionId → pi creates a fresh session; message empty → attach-only.
	body := `{"source":"pi","sessionDir":"/tmp/aisessions-chat-e2e","message":""}`
	resp, err := http.Post(srv.URL, "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatalf("POST failed: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("unexpected status %d", resp.StatusCode)
	}

	// Scan SSE lines for the session_state data frame (may take up to 2s for pi boot).
	found := false
	done := make(chan struct{})
	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 1<<20), 1<<20)
	go func() {
		defer close(done)
		for scanner.Scan() {
			line := scanner.Text()
			if strings.HasPrefix(line, "data: ") && strings.Contains(line, `"type":"session_state"`) {
				found = true
				return
			}
		}
	}()
	select {
	case <-done:
	case <-time.After(30 * time.Second):
	}
	if !found {
		t.Fatalf("expected session_state SSE frame within 30s; scanner err=%v", scanner.Err())
	}
}

// TestChatStreamHandler_RejectsBadSource verifies the handler rejects unknown
// agents before spawning anything.
func TestChatStreamHandler_RejectsBadSource(t *testing.T) {
	reqBody := `{"source":"nonexistent","sessionId":"x","message":""}`
	req := httptest.NewRequest(http.MethodPost, "/api/aisessions-chat", strings.NewReader(reqBody))
	rec := httptest.NewRecorder()
	AISessionsChatStreamHandler(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for unknown source, got %d (%s)", rec.Code, rec.Body.String())
	}
}

func TestChatStreamHandler_ListsAvailableSources(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/aisessions-chat", nil)
	rec := httptest.NewRecorder()
	AISessionsChatStreamHandler(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"source":"pi"`) {
		t.Fatalf("source list did not include pi: %s", rec.Body.String())
	}
}

// ---------------------------------------------------------------------------
// Pack P1: B1 — PromoteSession after the first turn
// ---------------------------------------------------------------------------

// agyFakeProvider serves an in-process "antigravity" chat session whose fake
// agent reveals its conversation id only after the first prompt (exactly the
// agy lifecycle: init arrives mid-turn). Start is counted so tests can assert
// the second round reused the same subprocess.
type agyFakeProvider struct {
	mu      sync.Mutex
	starts  int
	session *chat.Session
	server  *agyFakeServer
}

func (p *agyFakeProvider) Source() string { return "antigravity" }
func (p *agyFakeProvider) Capabilities() chat.Capabilities {
	return chat.Capabilities{
		SupportsStreaming: true,
		SupportsAbort:     true,
		// P1: antigravity advertises the local-mirror transcript mode, so the
		// handler exercises the mirror write path too.
		PersistedTranscriptMode: "local-mirror",
	}
}

func (p *agyFakeProvider) Start(ctx context.Context, opts chat.StartOptions) (*chat.Session, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.starts++
	return p.session, nil
}

func (p *agyFakeProvider) startCount() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.starts
}

// agyFakeServer speaks just enough pi JSONL-RPC for one antigravity-like
// turn: get_state answers "" until init has been sent, then the conversation
// id; a prompt is acked and followed by turn_start → agent_start(id) →
// text_delta → agent_end.
type agyFakeServer struct {
	mu           sync.Mutex
	pw           *io.PipeWriter
	conversation string
	prompts      int
}

func (s *agyFakeServer) emit(evt map[string]any) {
	b, _ := json.Marshal(evt)
	_, _ = s.pw.Write(append(b, '\n'))
}

func (s *agyFakeServer) respond(id string, data map[string]any) {
	resp := map[string]any{"id": id, "type": "response", "success": true}
	if data != nil {
		resp["data"] = data
	}
	b, _ := json.Marshal(resp)
	_, _ = s.pw.Write(append(b, '\n'))
}

// runTurn plays one full agy-shaped turn on the fake stdout.
func (s *agyFakeServer) runTurn(convID string) {
	s.emit(map[string]any{"type": "turn_start", "turnId": "t"})
	s.emit(map[string]any{"type": "agent_start", "sessionid": convID})
	s.emit(map[string]any{"type": "message_update", "assistantMessageEvent": map[string]any{"type": "text_delta", "delta": "answer"}})
	s.emit(map[string]any{"type": "agent_end", "messages": []any{map[string]any{
		"role":  "assistant",
		"usage": map[string]any{"input": 5, "output": 1},
	}}})
}

// registerAgyFakeProvider wires the fake agent + provider into the package
// chatManager and the provider registry (source "antigravity"). The returned
// restore puts the real factory back.
func registerAgyFakeProvider(t *testing.T) (*agyFakeProvider, *agyFakeServer) {
	t.Helper()
	// Isolate the mirror root: capabilities advertise local-mirror, so the
	// handler writes <WAVETERM_DATA_HOME>/chat-transcripts/antigravity/….
	oldCache := wavebase.DataHome_VarCache
	wavebase.DataHome_VarCache = ""
	t.Cleanup(func() { wavebase.DataHome_VarCache = oldCache })
	t.Setenv(wavebase.WaveDataHomeEnvVar, filepath.Join(t.TempDir(), "data-home"))

	stdinR, stdinW := io.Pipe()
	stdoutR, stdoutW := io.Pipe()
	srv := &agyFakeServer{pw: stdoutW}
	provider := &agyFakeProvider{}
	go func() {
		scanner := bufio.NewScanner(stdinR)
		scanner.Buffer(make([]byte, 0, 1<<20), 1<<20)
		for scanner.Scan() {
			var frame map[string]any
			if err := json.Unmarshal(scanner.Bytes(), &frame); err != nil {
				continue
			}
			typ, _ := frame["type"].(string)
			id, _ := frame["id"].(string)
			switch typ {
			case "get_state":
				srv.mu.Lock()
				conv := srv.conversation
				srv.mu.Unlock()
				srv.respond(id, map[string]any{"sessionId": conv, "messageCount": 0})
			case "prompt":
				srv.mu.Lock()
				srv.prompts++
				conv := srv.conversation
				if conv == "" {
					conv = "conv-promote-42"
					srv.conversation = conv
				}
				srv.mu.Unlock()
				srv.respond(id, nil)
				srv.runTurn(conv)
			default:
				srv.respond(id, nil)
			}
		}
	}()
	sess := chat.NewSessionWithIO("antigravity", chat.StartOptions{}, stdinW, stdoutR)
	provider.session = sess
	provider.server = srv
	prev := chat.RegisterProviderFactory("antigravity", func() chat.Provider { return provider })
	t.Cleanup(func() {
		chat.RegisterProviderFactory("antigravity", prev)
		chatManager.Close("antigravity", "conv-promote-42")
		chatManager.Close("antigravity", "gui-promote-1")
		aisessions.RemoveLiveSession("conv-promote-42")
		_ = chat.DeleteChatTranscript("antigravity", "conv-promote-42")
		_ = stdoutW.Close()
		_ = stdinW.Close()
	})
	return provider, srv
}

// TestChatSSEPromotesSessionAfterFirstTurn is the Pack P1 B1 acceptance case:
// round one starts with no session id and learns "conv-promote-42" mid-turn;
// round two posts with the real session id and MUST reuse the same
// subprocess (provider spawn count stays 1), never spawning a fresh session.
func TestChatSSEPromotesSessionAfterFirstTurn(t *testing.T) {
	provider, srv := registerAgyFakeProvider(t)
	h := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer h.Close()

	// Round 1: fresh session (no sessionId, transient client key).
	stream := openChatSSE(t, h.URL, `{"source":"antigravity","clientKey":"gui-promote-1","message":"hello"}`, context.Background())
	frame := stream.waitForFrame(t, func(m map[string]any) bool {
		if m["type"] != string(chat.ThreadStart) {
			return false
		}
		return m["sessionId"] == "conv-promote-42"
	}, 15*time.Second)
	if frame == nil {
		t.Fatal("thread_started must carry the mid-turn conversation id")
	}
	// Turn ends and the post-turn state snapshot exposes the real id.
	stateFrame := stream.waitForFrame(t, func(m map[string]any) bool {
		if m["type"] != "session_state" {
			return false
		}
		st, _ := m["state"].(map[string]any)
		return st != nil && st["sessionId"] == "conv-promote-42"
	}, 15*time.Second)
	if stateFrame == nil {
		t.Fatal("post-turn session_state must carry the promoted session id")
	}
	persisted := stream.waitForFrame(t, func(m map[string]any) bool { return m["type"] == string(chat.TurnPersisted) }, 15*time.Second)
	if persisted == nil || persisted["persisted"] != true {
		t.Fatalf("local-mirror turn must confirm persisted=true, got %v", persisted)
	}
	stream.waitEnd(t, 15*time.Second)

	if got := provider.startCount(); got != 1 {
		t.Fatalf("round 1 spawn count = %d, want 1", got)
	}

	// Round 2: post with the real session id — must reuse the same process.
	stream2 := openChatSSE(t, h.URL, `{"source":"antigravity","sessionId":"conv-promote-42","message":"again"}`, context.Background())
	stream2.waitForFrame(t, func(m map[string]any) bool { return m["type"] == string(chat.TurnEnd) }, 15*time.Second)
	stream2.waitEnd(t, 15*time.Second)

	if got := provider.startCount(); got != 1 {
		t.Fatalf("round 2 must reuse the promoted session: spawn count = %d, want 1", got)
	}
	srv.mu.Lock()
	prompts := srv.prompts
	srv.mu.Unlock()
	if prompts != 2 {
		t.Fatalf("expected 2 prompts through the same subprocess, got %d", prompts)
	}

	// The local mirror recorded both rounds (4 records).
	msgs, ok := aisessions.ReadChatTranscriptMessages("antigravity", "conv-promote-42")
	if !ok || len(msgs) != 4 {
		t.Fatalf("mirror must hold 4 messages after two rounds, ok=%v len=%d", ok, len(msgs))
	}
}

// TestChatSSEUnsupportedCommandNoSpawn: a control command the provider does
// not support (antigravity + get_commands) must return a structured
// unsupported result WITHOUT spawning a chat session.
func TestChatSSEUnsupportedCommandNoSpawn(t *testing.T) {
	provider, _ := registerAgyFakeProvider(t)
	before := provider.startCount()
	h := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer h.Close()

	stream := openChatSSE(t, h.URL, `{"source":"antigravity","sessionId":"whatever","command":{"name":"get_commands"}}`, context.Background())
	frame := stream.waitForFrame(t, func(m map[string]any) bool { return m["type"] == "command_result" }, 10*time.Second)
	if frame["unsupported"] != true {
		t.Fatalf("expected unsupported=true result, got %v", frame)
	}
	stream.waitEnd(t, 10*time.Second)
	if got := provider.startCount(); got != before {
		t.Fatalf("unsupported command must not spawn a session (before=%d after=%d)", before, got)
	}
}
