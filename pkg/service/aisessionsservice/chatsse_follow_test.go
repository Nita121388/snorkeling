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
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
)

// fakeChatProvider hands a pre-built in-process chat.Session to the manager so
// SSE handler tests never need a real `pi` binary.
type fakeChatProvider struct{ session *chat.Session }

func (p *fakeChatProvider) Source() string                  { return "pi" }
func (p *fakeChatProvider) Capabilities() chat.Capabilities { return chat.Capabilities{} }
func (p *fakeChatProvider) Start(ctx context.Context, opts chat.StartOptions) (*chat.Session, error) {
	return p.session, nil
}

// fakeChatServer speaks just enough JSONL-RPC over io.Pipe to drive one chat
// session: it records every request type it receives and answers get_state /
// prompt / abort synchronously.
type fakeChatServer struct {
	mu       sync.Mutex
	received []string
	pw       *io.PipeWriter // fake agent stdout -> session
}

func (f *fakeChatServer) record(typ string) {
	f.mu.Lock()
	f.received = append(f.received, typ)
	f.mu.Unlock()
}

func (f *fakeChatServer) requests() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]string, len(f.received))
	copy(out, f.received)
	return out
}

func (f *fakeChatServer) hasRequest(typ string) bool {
	for _, r := range f.requests() {
		if r == typ {
			return true
		}
	}
	return false
}

func (f *fakeChatServer) waitRequest(t *testing.T, typ string, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if f.hasRequest(typ) {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("fake agent never received a %q request within %s (got %v)", typ, timeout, f.requests())
}

// sendEvent writes one event frame (fake agent -> session stdout).
func (f *fakeChatServer) sendEvent(t *testing.T, evt map[string]any) {
	t.Helper()
	b, err := json.Marshal(evt)
	if err != nil {
		t.Fatalf("marshal event: %v", err)
	}
	if _, err := f.pw.Write(append(b, '\n')); err != nil {
		t.Fatalf("write event: %v", err)
	}
}

func (f *fakeChatServer) writeResponse(id string, data map[string]any) {
	resp := map[string]any{"id": id, "type": "response", "success": true}
	if data != nil {
		resp["data"] = data
	}
	b, _ := json.Marshal(resp)
	_, _ = f.pw.Write(append(b, '\n'))
}

// registerFakeChatSession builds a live session over io.Pipe streams and
// registers it in the package chatManager under pi/<sid>. The manager short-
// circuits Ensure on an existing live key, so the handler reuses this session
// instead of spawning anything.
func registerFakeChatSession(t *testing.T, sid string) (*chat.Session, *fakeChatServer) {
	t.Helper()
	stdinR, stdinW := io.Pipe()   // session stdin -> fake agent
	stdoutR, stdoutW := io.Pipe() // fake agent -> session stdout
	srv := &fakeChatServer{pw: stdoutW}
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
			srv.record(typ)
			switch typ {
			case "get_state":
				// Deliberately no sessionId: keeps the live registry untouched.
				srv.writeResponse(id, map[string]any{"messageCount": 0})
			case "prompt", "abort":
				srv.writeResponse(id, nil)
			}
		}
	}()
	sess := chat.NewSessionWithIO("pi", chat.StartOptions{SessionID: sid}, stdinW, stdoutR)
	if _, _, _, err := chatManager.Ensure(context.Background(), &fakeChatProvider{session: sess}, chat.StartOptions{SessionID: sid}); err != nil {
		t.Fatalf("register fake chat session: %v", err)
	}
	t.Cleanup(func() {
		chatManager.Close("pi", sid)
		_ = stdoutW.Close()
		_ = stdinW.Close()
	})
	return sess, srv
}

// sseStream is a minimal SSE client: JSON `data:` frames on a channel, closed
// when the response body ends.
type sseStream struct {
	frames chan map[string]any
}

func openChatSSE(t *testing.T, url, body string, ctx context.Context) *sseStream {
	t.Helper()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, strings.NewReader(body))
	if err != nil {
		t.Fatalf("build SSE request: %v", err)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("open SSE stream: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		t.Fatalf("unexpected SSE status %d", resp.StatusCode)
	}
	st := &sseStream{frames: make(chan map[string]any, 64)}
	go func() {
		defer close(st.frames)
		defer resp.Body.Close()
		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 0, 1<<20), 1<<20)
		for scanner.Scan() {
			line := scanner.Text()
			if !strings.HasPrefix(line, "data: ") {
				continue
			}
			payload := strings.TrimPrefix(line, "data: ")
			if payload == "[DONE]" {
				return
			}
			var m map[string]any
			if json.Unmarshal([]byte(payload), &m) != nil {
				continue
			}
			st.frames <- m
		}
	}()
	return st
}

// waitForFrame drains frames until pred matches (failing the test on timeout
// or stream end).
func (s *sseStream) waitForFrame(t *testing.T, pred func(map[string]any) bool, timeout time.Duration) map[string]any {
	t.Helper()
	deadline := time.After(timeout)
	for {
		select {
		case m, ok := <-s.frames:
			if !ok {
				t.Fatal("SSE stream ended before the expected frame")
			}
			if pred(m) {
				return m
			}
		case <-deadline:
			t.Fatal("timed out waiting for the expected SSE frame")
		}
	}
}

// waitEnd drains until the stream closes (failing the test on timeout).
func (s *sseStream) waitEnd(t *testing.T, timeout time.Duration) {
	t.Helper()
	deadline := time.After(timeout)
	for {
		select {
		case _, ok := <-s.frames:
			if !ok {
				return
			}
		case <-deadline:
			t.Fatal("SSE stream did not close in time")
		}
	}
}

func waitForLastSeq(t *testing.T, sess *chat.Session, want uint64, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if sess.LastSeq() >= want {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("expected session seq >= %d within %s, got %d", want, timeout, sess.LastSeq())
}

func seqOf(t *testing.T, frame map[string]any) uint64 {
	t.Helper()
	raw, ok := frame["seq"]
	if !ok {
		t.Fatalf("frame has no seq: %v", frame)
	}
	f, ok := raw.(float64)
	if !ok {
		t.Fatalf("frame seq is not a number: %v", frame)
	}
	return uint64(f)
}

// TestChatStreamHandler_FollowNotLiveDoesNotSpawn: follow on a session id that
// is not live must answer session_not_live and must not spawn anything.
func TestChatStreamHandler_FollowNotLiveDoesNotSpawn(t *testing.T) {
	before := chatManager.ActiveCount()
	h := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer h.Close()

	stream := openChatSSE(t, h.URL, `{"source":"pi","sessionId":"no-such-live-session","follow":true}`, context.Background())
	frame := stream.waitForFrame(t, func(m map[string]any) bool {
		return m["type"] == "session_not_live"
	}, 10*time.Second)
	if frame["sessionId"] != "no-such-live-session" {
		t.Fatalf("expected the requested sessionId echoed, got: %v", frame)
	}
	if frame["source"] != "pi" {
		t.Fatalf("expected source pi echoed, got: %v", frame)
	}
	stream.waitEnd(t, 10*time.Second)
	if after := chatManager.ActiveCount(); after != before {
		t.Fatalf("follow must not spawn a session (before=%d after=%d)", before, after)
	}
}

// TestChatStreamHandler_FollowReplaysAndDoesNotAbortOnDisconnect: a follow
// client resumes from sinceSeq (replay only the missing events), receives new
// live events afterwards, and — when it disconnects — must not abort the
// session, which stays alive.
func TestChatStreamHandler_FollowReplaysAndDoesNotAbortOnDisconnect(t *testing.T) {
	const sid = "fake-follow-replay-1"
	sess, srv := registerFakeChatSession(t, sid)

	// Two events land before the follower attaches: seq 1 and 2.
	srv.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t1"})
	srv.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t2"})
	waitForLastSeq(t, sess, 2, 10*time.Second)

	h := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer h.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	body := `{"source":"pi","sessionId":"` + sid + `","follow":true,"sinceSeq":1}`
	stream := openChatSSE(t, h.URL, body, ctx)

	// Replay: the first seq-bearing frame must be seq 2 (seq 1 is before the
	// resume cursor).
	frame := stream.waitForFrame(t, func(m map[string]any) bool { return m["seq"] != nil }, 10*time.Second)
	if seq := seqOf(t, frame); seq != 2 {
		t.Fatalf("expected first replayed event to be seq 2, got %d (%v)", seq, frame)
	}
	if typ, _ := frame["type"].(string); typ != string(chat.TurnStart) {
		t.Fatalf("expected replayed turn_start, got %q", typ)
	}

	// Live: a new event streams through with the next sequence number.
	srv.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t3"})
	frame = stream.waitForFrame(t, func(m map[string]any) bool { return m["seq"] != nil }, 10*time.Second)
	if seq := seqOf(t, frame); seq != 3 {
		t.Fatalf("expected live event to be seq 3, got %d (%v)", seq, frame)
	}

	// Disconnect: no abort, session stays live.
	cancel()
	stream.waitEnd(t, 10*time.Second)
	time.Sleep(300 * time.Millisecond)
	if srv.hasRequest("abort") {
		t.Fatal("follow disconnect must never abort the session")
	}
	if got := chatManager.Get("pi", sid); got == nil || got.State() == chat.StateClosed {
		t.Fatal("session must stay alive after a follow client disconnects")
	}
}

// TestChatStreamHandler_DetachOnDisconnectDoesNotAbort: a prompt request with
// detachOnDisconnect=true keeps the turn running when the SSE client leaves.
func TestChatStreamHandler_DetachOnDisconnectDoesNotAbort(t *testing.T) {
	const sid = "fake-detach-1"
	sess, srv := registerFakeChatSession(t, sid)
	h := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer h.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	body := `{"source":"pi","sessionId":"` + sid + `","message":"hello","detachOnDisconnect":true}`
	stream := openChatSSE(t, h.URL, body, ctx)

	// The handler acknowledges the prompt, then parks on the live turn.
	srv.waitRequest(t, "prompt", 10*time.Second)
	cancel()
	stream.waitEnd(t, 10*time.Second)
	time.Sleep(300 * time.Millisecond)
	if srv.hasRequest("abort") {
		t.Fatal("detachOnDisconnect=true must not send abort on disconnect")
	}
	if sess.State() == chat.StateClosed {
		t.Fatal("session must stay alive when the view detaches")
	}
}

// TestChatStreamHandler_DefaultDisconnectStillAborts locks the legacy
// behavior: without detachOnDisconnect, a client disconnect aborts the turn.
func TestChatStreamHandler_DefaultDisconnectStillAborts(t *testing.T) {
	const sid = "fake-default-abort-1"
	_, srv := registerFakeChatSession(t, sid)
	h := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer h.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	body := `{"source":"pi","sessionId":"` + sid + `","message":"hello"}`
	stream := openChatSSE(t, h.URL, body, ctx)

	srv.waitRequest(t, "prompt", 10*time.Second)
	cancel()
	srv.waitRequest(t, "abort", 10*time.Second)
	stream.waitEnd(t, 10*time.Second)
}
