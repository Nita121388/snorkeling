// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// ---------------------------------------------------------------------------
// offline fake: a JSONL-RPC "agent" over io.Pipe behind a private agentrun
// manager, so the RPC surface never spawns a real agent subprocess.
// ---------------------------------------------------------------------------

type fakeRunAgent struct {
	mu       sync.Mutex
	received []string
	pw       *io.PipeWriter
}

func (f *fakeRunAgent) record(typ string) {
	f.mu.Lock()
	f.received = append(f.received, typ)
	f.mu.Unlock()
}

func (f *fakeRunAgent) hasRequest(typ string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, r := range f.received {
		if r == typ {
			return true
		}
	}
	return false
}

func (f *fakeRunAgent) send(evt map[string]any) {
	b, _ := json.Marshal(evt)
	_, _ = f.pw.Write(append(b, '\n'))
}

// fakeRunProvider starts a fresh pipe-backed session per Start call.
type fakeRunProvider struct {
	mu     sync.Mutex
	latest *fakeRunAgent
}

func (p *fakeRunProvider) Source() string                  { return "pi" }
func (p *fakeRunProvider) Capabilities() chat.Capabilities { return chat.Capabilities{} }

func (p *fakeRunProvider) Start(ctx context.Context, opts chat.StartOptions) (*chat.Session, error) {
	stdinR, stdinW := io.Pipe()
	stdoutR, stdoutW := io.Pipe()
	agent := &fakeRunAgent{pw: stdoutW}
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
			agent.record(typ)
			switch typ {
			case "get_state":
				resp, _ := json.Marshal(map[string]any{
					"id": id, "type": "response", "success": true,
					"data": map[string]any{"sessionId": opts.SessionID, "messageCount": 0},
				})
				_, _ = stdoutW.Write(append(resp, '\n'))
			case "prompt", "steer", "follow_up", "abort":
				resp, _ := json.Marshal(map[string]any{"id": id, "type": "response", "success": true})
				_, _ = stdoutW.Write(append(resp, '\n'))
			}
		}
	}()
	sess := chat.NewSessionWithIO("pi", opts, stdinW, stdoutR)
	p.mu.Lock()
	p.latest = agent
	p.mu.Unlock()
	return sess, nil
}

func (p *fakeRunProvider) current() *fakeRunAgent {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.latest
}

// newAgentRunTestEnv swaps the RPC layer's manager indirection for a private
// manager over the fake provider and restores it on cleanup.
func newAgentRunTestEnv(t *testing.T, sid string) (*fakeRunProvider, *agentrun.Manager) {
	t.Helper()
	provider := &fakeRunProvider{}
	chatMgr := chat.NewManager()
	if _, _, _, err := chatMgr.Ensure(context.Background(), provider, chat.StartOptions{SessionID: sid}); err != nil {
		t.Fatalf("pre-register fake session: %v", err)
	}
	mgr := agentrun.NewManager(agentrun.ManagerConfig{
		ChatManager:      chatMgr,
		ProviderResolver: func(source string) (chat.Provider, error) { return provider, nil },
		RegisterLiveFn:   func(_ aisessions.SessionSummary) {},
		LogDir:           t.TempDir(),
	})
	prev := agentRunManagerFn
	agentRunManagerFn = func() *agentrun.Manager { return mgr }
	t.Cleanup(func() {
		agentRunManagerFn = prev
		for _, run := range mgr.List(agentrun.ListFilter{}) {
			_, _ = mgr.Close(run.RunID)
		}
		chatMgr.CloseAll()
	})
	return provider, mgr
}

// pushTurn streams one full turn through the fake agent (turn_start + text
// delta + agent_end).
func pushTurn(agent *fakeRunAgent, turnID string) {
	agent.send(map[string]any{"type": "turn_start", "turnId": turnID})
	agent.send(map[string]any{"type": "message_update", "assistantMessageEvent": map[string]any{"type": "text_delta", "delta": "done"}})
	agent.send(map[string]any{"type": "agent_end", "messages": []any{}})
}

func waitRunState(t *testing.T, mgr *agentrun.Manager, runId string, want agentrun.RunState, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		snap, ok := mgr.Get(runId)
		if ok && snap.State == want {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	snap, _ := mgr.Get(runId)
	t.Fatalf("run %s did not reach %s in %s (now %s, err %q)", runId, want, timeout, snap.State, snap.Error)
}

// ---------------------------------------------------------------------------

func TestAgentRunStartUsageErrors(t *testing.T) {
	ws := &WshServer{}
	_, err := ws.AgentRunStartCommand(context.Background(), wshrpc.AgentRunStartRequest{})
	if err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("empty profile must be E_USAGE, got %v", err)
	}
	_, err = ws.AgentRunStartCommand(context.Background(), wshrpc.AgentRunStartRequest{Profile: "pi"})
	if err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("missing prompt must be E_USAGE, got %v", err)
	}
	_, err = ws.AgentRunStartCommand(context.Background(), wshrpc.AgentRunStartRequest{
		Profile:  "pi",
		Prompt64: "!!!not-base64!!!",
	})
	if err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("invalid base64 must be E_USAGE, got %v", err)
	}
	// Unknown profile is refused by the catalog before anything spawns.
	_, err = ws.AgentRunStartCommand(context.Background(), wshrpc.AgentRunStartRequest{
		Profile: "no-such-profile", Prompt: "x",
	})
	if err == nil || !strings.Contains(err.Error(), "E_PROFILE_UNKNOWN") {
		t.Fatalf("unknown profile must be E_PROFILE_UNKNOWN, got %v", err)
	}
}

func TestAgentRunLifecycleOverRPC(t *testing.T) {
	const sid = "sess-ws-run-1"
	provider, mgr := newAgentRunTestEnv(t, sid)
	ws := &WshServer{}
	ctx := context.Background()

	// Start (non-blocking): returns a sending snapshot with a run id and log.
	snap, err := ws.AgentRunStartCommand(ctx, wshrpc.AgentRunStartRequest{
		Profile: "pi", SessionId: sid, Prompt: "hello", Cwd: "/tmp/proj",
	})
	if err != nil {
		t.Fatalf("start: %v", err)
	}
	if snap.State != "sending" || snap.RunId == "" || snap.LogPath == "" {
		t.Fatalf("unexpected start snapshot: %+v", snap)
	}
	if snap.Source != "pi" || snap.SessionId != sid {
		t.Fatalf("source/sessionId not mapped: %+v", snap)
	}

	// Stream one turn, then Get reports idle with the assistant text.
	pushTurn(provider.current(), "t1")
	waitRunState(t, mgr, snap.RunId, agentrun.StateIdle, 10*time.Second)
	got, err := ws.AgentRunGetCommand(ctx, wshrpc.AgentRunGetRequest{RunId: snap.RunId})
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	if got.State != "idle" || got.LastAssistantText != "done" || got.TurnCount != 1 {
		t.Fatalf("unexpected idle snapshot: %+v", got)
	}

	// List finds the run (idle is not closed) and maps the filter.
	list, err := ws.AgentRunListCommand(ctx, wshrpc.AgentRunListRequest{})
	if err != nil || len(list) != 1 {
		t.Fatalf("list: %v, %d rows", err, len(list))
	}
	if list[0].RunId != snap.RunId || list[0].State != "idle" {
		t.Fatalf("unexpected list row: %+v", list[0])
	}

	// Logs returns the streamed events with seq.
	logs, err := ws.AgentRunLogsCommand(ctx, wshrpc.AgentRunLogsRequest{RunId: snap.RunId})
	if err != nil {
		t.Fatalf("logs: %v", err)
	}
	if len(logs.Events) != 3 || logs.Dropped {
		t.Fatalf("expected 3 log events, got %+v (dropped=%v)", logs.Events, logs.Dropped)
	}
	if logs.Events[0].Seq != 1 || logs.Events[0].Type != "turn_start" {
		t.Fatalf("log events not mapped: %+v", logs.Events[0])
	}

	// Send: a new turn from idle succeeds, then busy/steer while running.
	sent, err := ws.AgentRunSendCommand(ctx, wshrpc.AgentRunSendRequest{RunId: snap.RunId, Text: "again"})
	if err != nil || sent.State != "sending" {
		t.Fatalf("send new turn: %v %+v", err, sent)
	}
	provider.current().send(map[string]any{"type": "turn_start", "turnId": "t2"})
	waitRunState(t, mgr, snap.RunId, agentrun.StateStreaming, 10*time.Second)
	_, err = ws.AgentRunSendCommand(ctx, wshrpc.AgentRunSendRequest{RunId: snap.RunId, Text: "nope"})
	if err == nil || !errors.Is(err, agentrun.ErrBusy) {
		t.Fatalf("busy send must be E_BUSY, got %v", err)
	}
	if _, err := ws.AgentRunSendCommand(ctx, wshrpc.AgentRunSendRequest{RunId: snap.RunId, Text64: base64.StdEncoding.EncodeToString([]byte("steer pls")), StreamingBehavior: "steer"}); err != nil {
		t.Fatalf("steer send: %v", err)
	}

	// Abort interrupts the running turn.
	aborted, err := ws.AgentRunAbortCommand(ctx, wshrpc.AgentRunAbortRequest{RunId: snap.RunId})
	if err != nil || aborted.State != "aborted" {
		t.Fatalf("abort: %v %+v", err, aborted)
	}
	provider.current().send(map[string]any{"type": "agent_end", "messages": []any{}})

	// Close tears down; the default list filters it out, --all keeps it.
	closed, err := ws.AgentRunCloseCommand(ctx, wshrpc.AgentRunCloseRequest{RunId: snap.RunId})
	if err != nil || closed.State != "closed" {
		t.Fatalf("close: %v %+v", err, closed)
	}
	list, _ = ws.AgentRunListCommand(ctx, wshrpc.AgentRunListRequest{})
	if len(list) != 0 {
		t.Fatalf("closed runs must be filtered by default, got %d", len(list))
	}
	listAll, _ := ws.AgentRunListCommand(ctx, wshrpc.AgentRunListRequest{All: true})
	if len(listAll) != 1 || listAll[0].State != "closed" {
		t.Fatalf("--all must include the closed run, got %+v", listAll)
	}
}

func TestAgentRunNotFoundAndUsage(t *testing.T) {
	_, mgr := newAgentRunTestEnv(t, "sess-ws-run-2")
	_ = mgr
	ws := &WshServer{}
	ctx := context.Background()
	var err error

	if _, err = ws.AgentRunGetCommand(ctx, wshrpc.AgentRunGetRequest{}); !errors.Is(err, agentrun.ErrUsage) {
		t.Fatalf("empty runId must be E_USAGE, got %v", err)
	}
	if _, err = ws.AgentRunGetCommand(ctx, wshrpc.AgentRunGetRequest{RunId: "r-missing"}); !errors.Is(err, agentrun.ErrNotFound) {
		t.Fatalf("unknown run must be E_NOT_FOUND, got %v", err)
	}
	if _, err = ws.AgentRunLogsCommand(ctx, wshrpc.AgentRunLogsRequest{RunId: "r-missing"}); !errors.Is(err, agentrun.ErrNotFound) {
		t.Fatalf("logs unknown run must be E_NOT_FOUND, got %v", err)
	}
	if _, err = ws.AgentRunSendCommand(ctx, wshrpc.AgentRunSendRequest{RunId: "r-missing", Text: "x"}); !errors.Is(err, agentrun.ErrNotFound) {
		t.Fatalf("send unknown run must be E_NOT_FOUND, got %v", err)
	}
	if _, err = ws.AgentRunSendCommand(ctx, wshrpc.AgentRunSendRequest{RunId: "r-missing"}); !errors.Is(err, agentrun.ErrUsage) {
		t.Fatalf("send without text must be E_USAGE, got %v", err)
	}
	if _, err = ws.AgentRunAbortCommand(ctx, wshrpc.AgentRunAbortRequest{RunId: "r-missing"}); !errors.Is(err, agentrun.ErrNotFound) {
		t.Fatalf("abort unknown run must be E_NOT_FOUND, got %v", err)
	}
	if _, err = ws.AgentRunCloseCommand(ctx, wshrpc.AgentRunCloseRequest{RunId: "r-missing"}); !errors.Is(err, agentrun.ErrNotFound) {
		t.Fatalf("close unknown run must be E_NOT_FOUND, got %v", err)
	}
}

func TestAgentRunStartWaitReturnsFinalState(t *testing.T) {
	const sid = "sess-ws-run-3"
	provider, _ := newAgentRunTestEnv(t, sid)
	ws := &WshServer{}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	go func() {
		time.Sleep(150 * time.Millisecond)
		pushTurn(provider.current(), "t1")
	}()
	snap, err := ws.AgentRunStartCommand(ctx, wshrpc.AgentRunStartRequest{
		Profile: "pi", SessionId: sid, Prompt: "slow", Wait: true,
	})
	if err != nil {
		t.Fatalf("start --wait: %v", err)
	}
	if snap.State != "idle" || snap.TurnCount != 1 {
		t.Fatalf("wait must return the final state, got %+v", snap)
	}
}

func TestReleaseHeadlessRunForSession(t *testing.T) {
	const sid = "sess-ws-run-4"
	provider, mgr := newAgentRunTestEnv(t, sid)
	_ = provider
	snap, err := mgr.Start(context.Background(), agentrun.StartRequest{
		Source: "pi", SessionID: sid, Prompt: "hello",
	})
	if err != nil {
		t.Fatalf("start: %v", err)
	}

	// No match for a different session; empty args are ignored.
	if _, closed := releaseHeadlessRunForSession("pi", "other-session"); closed {
		t.Fatal("different session must not match")
	}
	if _, closed := releaseHeadlessRunForSession("", sid); closed {
		t.Fatal("empty source must not match")
	}

	runId, closed := releaseHeadlessRunForSession("pi", sid)
	if !closed || runId != snap.RunID {
		t.Fatalf("expected the live run to be released, got %q closed=%v", runId, closed)
	}
	if s, _ := mgr.Get(snap.RunID); s.State != agentrun.StateClosed {
		t.Fatalf("run must be closed after release, got %s", s.State)
	}
	// Idempotent: a closed run is never released twice.
	if _, closed := releaseHeadlessRunForSession("pi", sid); closed {
		t.Fatal("closed run must not be released again")
	}
}

func TestAgentRunWaitTimeoutReturnsStructuredSnapshot(t *testing.T) {
	const sid = "sess-ws-run-timeout"
	_, mgr := newAgentRunTestEnv(t, sid)
	ws := &WshServer{}
	ctx := context.Background()
	snap, err := mgr.Start(ctx, agentrun.StartRequest{
		Source: "pi", SessionID: sid, Prompt: "still working",
	})
	if err != nil {
		t.Fatalf("start: %v", err)
	}
	res, err := ws.AgentRunWaitCommand(ctx, wshrpc.AgentRunWaitRequest{
		RunId:     snap.RunID,
		TimeoutMs: 120,
		SettleMs:  0,
	})
	if err != nil {
		t.Fatalf("expected structured timeout snapshot instead of error, got: %v", err)
	}
	if res == nil || !res.TimedOut || res.RunId != snap.RunID {
		t.Fatalf("expected TimedOut=true snapshot for %s, got %+v", snap.RunID, res)
	}
}
