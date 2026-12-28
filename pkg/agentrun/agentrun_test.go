// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentrun

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
)

// ---------------------------------------------------------------------------
// fake JSONL-RPC agent over io.Pipe
// ---------------------------------------------------------------------------

// fakeAgent is a JSONL-RPC "agent": it records every request, answers
// get_state/prompt/steer/follow_up/abort, and pushes events on demand.
type fakeAgent struct {
	mu          sync.Mutex
	received    []string
	pw          *io.PipeWriter // agent stdout -> session
	sessionID   string
	sessionFile string
	onAbort     func() // optional extra behavior when abort arrives
}

func (f *fakeAgent) record(typ string) {
	f.mu.Lock()
	f.received = append(f.received, typ)
	f.mu.Unlock()
}

func (f *fakeAgent) setOnAbort(fn func()) {
	f.mu.Lock()
	f.onAbort = fn
	f.mu.Unlock()
}

func (f *fakeAgent) requests() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]string, len(f.received))
	copy(out, f.received)
	return out
}

func (f *fakeAgent) hasRequest(typ string) bool {
	for _, r := range f.requests() {
		if r == typ {
			return true
		}
	}
	return false
}

func (f *fakeAgent) waitRequest(t *testing.T, typ string, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if f.hasRequest(typ) {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("fake agent never received %q within %s (got %v)", typ, timeout, f.requests())
}

func (f *fakeAgent) sendEvent(t *testing.T, evt map[string]any) {
	t.Helper()
	b, err := json.Marshal(evt)
	if err != nil {
		t.Fatalf("marshal event: %v", err)
	}
	if _, err := f.pw.Write(append(b, '\n')); err != nil {
		t.Fatalf("write event: %v", err)
	}
}

// trySendEvent is the goroutine-safe variant used from callbacks (the serve
// loop); errors are dropped because the test asserts on the observable
// effects, not on the write itself.
func (f *fakeAgent) trySendEvent(evt map[string]any) {
	b, err := json.Marshal(evt)
	if err != nil {
		return
	}
	_, _ = f.pw.Write(append(b, '\n'))
}

func (f *fakeAgent) writeResponse(id string, data map[string]any) {
	resp := map[string]any{"id": id, "type": "response", "success": true}
	if data != nil {
		resp["data"] = data
	}
	b, _ := json.Marshal(resp)
	_, _ = f.pw.Write(append(b, '\n'))
}

// fakeAgentFactory is a chat.Provider that spawns a fresh pipe-backed session
// (+ fake agent loop) on every Start call.
type fakeAgentFactory struct {
	mu      sync.Mutex
	sid     string
	latest  *fakeAgent
	agents  []*fakeAgent
	writers []*io.PipeWriter
}

func newFakeAgentFactory(sid string) *fakeAgentFactory {
	return &fakeAgentFactory{sid: sid}
}

func (f *fakeAgentFactory) Source() string                  { return "pi" }
func (f *fakeAgentFactory) Capabilities() chat.Capabilities { return chat.Capabilities{} }

func (f *fakeAgentFactory) Start(ctx context.Context, opts chat.StartOptions) (*chat.Session, error) {
	stdinR, stdinW := io.Pipe()
	stdoutR, stdoutW := io.Pipe()
	agent := &fakeAgent{
		pw:          stdoutW,
		sessionID:   f.sid,
		sessionFile: "/tmp/" + f.sid + ".jsonl",
	}
	go f.serve(agent, stdinR)
	sess := chat.NewSessionWithIO("pi", opts, stdinW, stdoutR)
	f.mu.Lock()
	f.latest = agent
	f.agents = append(f.agents, agent)
	f.writers = append(f.writers, stdoutW, stdinW)
	f.mu.Unlock()
	return sess, nil
}

func (f *fakeAgentFactory) serve(agent *fakeAgent, stdinR *io.PipeReader) {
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
			agent.writeResponse(id, map[string]any{
				"sessionId":    agent.sessionID,
				"sessionFile":  agent.sessionFile,
				"messageCount": 0,
			})
		case "prompt", "steer", "follow_up", "abort":
			agent.writeResponse(id, nil)
			if typ == "abort" {
				agent.mu.Lock()
				onAbort := agent.onAbort
				agent.mu.Unlock()
				if onAbort != nil {
					onAbort()
				}
			}
		}
	}
}

// current returns the agent of the most recent Start.
func (f *fakeAgentFactory) current() *fakeAgent {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.latest
}

func (f *fakeAgentFactory) closeAll() {
	f.mu.Lock()
	writers := f.writers
	f.writers = nil
	f.mu.Unlock()
	for _, w := range writers {
		_ = w.Close()
	}
}

// testEnv bundles one manager + the fake agent factory for a test.
type testEnv struct {
	m          *Manager
	factory    *fakeAgentFactory
	chatMgr    *chat.Manager
	registered []aisessions.SessionSummary
	states     []RunState
	varsMu     sync.Mutex // guards registered / states
}

// newTestEnv builds an offline environment: a factory of fake agents over
// io.Pipe, a fresh chat.Manager, and an agentrun Manager (config injectable
// via mutate). The first session is pre-registered under pi/<sid> so a
// resumed-session Start finds it.
func newTestEnv(t *testing.T, sid string, mutate func(*ManagerConfig)) *testEnv {
	t.Helper()
	factory := newFakeAgentFactory(sid)
	chatMgr := chat.NewManager()
	if _, _, _, err := chatMgr.Ensure(context.Background(), factory, chat.StartOptions{SessionID: sid}); err != nil {
		t.Fatalf("pre-register fake session: %v", err)
	}

	env := &testEnv{factory: factory, chatMgr: chatMgr}
	cfg := ManagerConfig{
		ChatManager: chatMgr,
		ProviderResolver: func(source string) (chat.Provider, error) {
			if source != "pi" {
				return nil, fmt.Errorf("no provider for %q", source)
			}
			return factory, nil
		},
		RegisterLiveFn: func(s aisessions.SessionSummary) {
			env.varsMu.Lock()
			env.registered = append(env.registered, s)
			env.varsMu.Unlock()
		},
		OnStateChange: func(snap RunSnapshot) {
			env.varsMu.Lock()
			env.states = append(env.states, snap.State)
			env.varsMu.Unlock()
		},
		LogDir: t.TempDir(),
	}
	if mutate != nil {
		mutate(&cfg)
	}
	env.m = NewManager(cfg)
	t.Cleanup(func() {
		for _, run := range env.m.List(ListFilter{}) {
			_, _ = env.m.Close(run.RunID)
		}
		chatMgr.CloseAll()
		factory.closeAll()
	})
	return env
}

// agent returns the fake agent backing the most recent Start.
func (e *testEnv) agent(t *testing.T) *fakeAgent {
	t.Helper()
	if a := e.factory.current(); a != nil {
		return a
	}
	t.Fatal("no fake agent has been started yet")
	return nil
}

func (e *testEnv) stateSeq() []RunState {
	e.varsMu.Lock()
	defer e.varsMu.Unlock()
	out := make([]RunState, len(e.states))
	copy(out, e.states)
	return out
}

func (e *testEnv) registeredSummaries() []aisessions.SessionSummary {
	e.varsMu.Lock()
	defer e.varsMu.Unlock()
	out := make([]aisessions.SessionSummary, len(e.registered))
	copy(out, e.registered)
	return out
}

func waitForRunState(t *testing.T, m *Manager, runId string, want RunState, timeout time.Duration) RunSnapshot {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		snap, ok := m.Get(runId)
		if ok && snap.State == want {
			return snap
		}
		time.Sleep(10 * time.Millisecond)
	}
	snap, _ := m.Get(runId)
	t.Fatalf("run %s did not reach %s within %s (now %s, err %q)", runId, want, timeout, snap.State, snap.Error)
	return snap
}

// streamScript pushes one full turn through the fake agent: thinking, one
// tool call, two text deltas, then agent_end with usage.
func streamScript(t *testing.T, agent *fakeAgent, turnID string) {
	t.Helper()
	agent.sendEvent(t, map[string]any{"type": "turn_start", "turnId": turnID})
	agent.sendEvent(t, map[string]any{"type": "message_update", "assistantMessageEvent": map[string]any{"type": "thinking_delta", "delta": "hmm"}})
	agent.sendEvent(t, map[string]any{"type": "tool_execution_start", "toolCallId": "c1", "toolName": "Read"})
	agent.sendEvent(t, map[string]any{"type": "tool_execution_end", "toolCallId": "c1", "toolName": "Read"})
	agent.sendEvent(t, map[string]any{"type": "message_update", "assistantMessageEvent": map[string]any{"type": "text_delta", "delta": "Hello"}})
	agent.sendEvent(t, map[string]any{"type": "message_update", "assistantMessageEvent": map[string]any{"type": "text_delta", "delta": " world"}})
	agent.sendEvent(t, map[string]any{"type": "agent_end", "messages": []any{
		map[string]any{"role": "assistant", "usage": map[string]any{
			"input": 10, "output": 20, "cost": map[string]any{"total": 0.5},
		}},
	}})
}

// ---------------------------------------------------------------------------
// tests
// ---------------------------------------------------------------------------

func TestAgentRun_CanTransition(t *testing.T) {
	tests := []struct {
		from, to RunState
		want     bool
	}{
		{StateQueued, StateSending, true},
		{StateQueued, StateError, true},
		{StateQueued, StateAborted, true},
		{StateQueued, StateClosed, true},
		{StateQueued, StateStreaming, false},
		{StateQueued, StateIdle, false},
		{StateSending, StateStreaming, true},
		{StateSending, StateIdle, true},
		{StateSending, StateError, true},
		{StateSending, StateAborted, true},
		{StateSending, StateClosed, true},
		{StateStreaming, StateIdle, true},
		{StateStreaming, StateError, true},
		{StateStreaming, StateAborted, true},
		{StateStreaming, StateClosed, true},
		{StateStreaming, StateSending, false},
		{StateIdle, StateSending, true},
		{StateIdle, StateClosed, true},
		{StateIdle, StateError, false},
		{StateIdle, StateAborted, false},
		{StateAborted, StateSending, true},
		{StateAborted, StateClosed, true},
		{StateAborted, StateIdle, false},
		{StateError, StateSending, true},
		{StateError, StateClosed, true},
		{StateError, StateStreaming, false},
		{StateClosed, StateSending, false},
		{StateClosed, StateClosed, true}, // same-state is trivially legal
	}
	for _, tt := range tests {
		if got := CanTransition(tt.from, tt.to); got != tt.want {
			t.Errorf("CanTransition(%s, %s) = %v, want %v", tt.from, tt.to, got, tt.want)
		}
	}
}

func TestAgentRun_StartStreamWaitIdle(t *testing.T) {
	env := newTestEnv(t, "sess-start-1", nil)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	snap, err := env.m.Start(ctx, StartRequest{
		Source:    "pi",
		SessionID: "sess-start-1",
		Prompt:    "First prompt line\nsecond line",
	})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if snap.State != StateSending {
		t.Fatalf("expected initial state sending, got %s", snap.State)
	}
	if snap.LogPath == "" {
		t.Fatal("expected LogPath to be set")
	}
	// Non-blocking: Start must return before the turn produces any events.
	if snap.LastSeq != 0 {
		t.Fatalf("Start must be non-blocking, but snapshot already saw %d events", snap.LastSeq)
	}

	agent := env.agent(t)
	streamScript(t, agent, "t1")

	waitCtx, waitCancel := context.WithTimeout(ctx, 10*time.Second)
	defer waitCancel()
	final, err := env.m.Wait(waitCtx, snap.RunID)
	if err != nil {
		t.Fatalf("Wait: %v", err)
	}
	if final.State != StateIdle {
		t.Fatalf("expected idle after the turn, got %s (err %q)", final.State, final.Error)
	}
	if final.LastAssistantText != "Hello world" {
		t.Fatalf("LastAssistantText = %q, want %q", final.LastAssistantText, "Hello world")
	}
	if final.Usage == nil || final.Usage.InputTokens != 10 || final.Usage.OutputTokens != 20 || final.Usage.TotalCostUsd != 0.5 {
		t.Fatalf("usage not captured: %+v", final.Usage)
	}
	if final.TurnCount != 1 {
		t.Fatalf("TurnCount = %d, want 1", final.TurnCount)
	}
	if final.LastSeq != 7 {
		t.Fatalf("LastSeq = %d, want 7", final.LastSeq)
	}

	// State machine trace: queued -> sending -> streaming -> idle.
	seq := env.stateSeq()
	want := []RunState{StateSending, StateStreaming, StateIdle}
	if len(seq) != len(want) {
		t.Fatalf("OnStateChange sequence = %v, want %v", seq, want)
	}
	for i := range want {
		if seq[i] != want[i] {
			t.Fatalf("OnStateChange sequence = %v, want %v", seq, want)
		}
	}

	// Live registry registration.
	regs := env.registeredSummaries()
	if len(regs) != 1 {
		t.Fatalf("expected exactly one RegisterLiveFn call, got %d", len(regs))
	}
	if regs[0].ID != "sess-start-1" || regs[0].Source != "pi" || regs[0].Title != "First prompt line" || regs[0].TitleSource != "live" {
		t.Fatalf("unexpected registered summary: %+v", regs[0])
	}

	// JSONL log on disk matches the streamed events.
	disk, err := ReadLogEvents(final.LogPath, 0, 0)
	if err != nil {
		t.Fatalf("ReadLogEvents: %v", err)
	}
	if len(disk) != 7 || disk[len(disk)-1].Type != chat.TurnEnd {
		t.Fatalf("expected 7 logged events ending with turn_end, got %d", len(disk))
	}
	if disk[0].Seq != 1 || disk[len(disk)-1].Seq != 7 {
		t.Fatalf("logged seq range = %d..%d, want 1..7", disk[0].Seq, disk[len(disk)-1].Seq)
	}

	// Logs() answers from the live session ring.
	events, dropped, err := env.m.Logs(snap.RunID, 0, 0)
	if err != nil || dropped {
		t.Fatalf("Logs: err=%v dropped=%v", err, dropped)
	}
	if len(events) != 7 || events[6].Seq != 7 {
		t.Fatalf("Logs returned %d events, want 7", len(events))
	}
}

func TestAgentRun_ReadLogEventsLimits(t *testing.T) {
	dir := t.TempDir()
	path := dir + "/r-test.jsonl"
	var lines []string
	for i := 1; i <= 5; i++ {
		evt := chat.ChatEvent{Type: chat.AssistantDelta, Text: fmt.Sprintf("m%d", i)}
		evt.Seq = uint64(i)
		b, _ := json.Marshal(evt)
		lines = append(lines, string(b))
	}
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o600); err != nil {
		t.Fatalf("write log: %v", err)
	}

	all, err := ReadLogEvents(path, 0, 0)
	if err != nil || len(all) != 5 {
		t.Fatalf("full read: %d events, err=%v", len(all), err)
	}
	// Missing file: empty, no error.
	missing, err := ReadLogEvents(path+".nope", 0, 0)
	if err != nil || len(missing) != 0 {
		t.Fatalf("missing file: %v, %v", missing, err)
	}
	// sinceSeq > 0: forward resume takes the FIRST limit matches.
	fwd, _ := ReadLogEvents(path, 2, 2)
	if len(fwd) != 2 || fwd[0].Seq != 3 || fwd[1].Seq != 4 {
		t.Fatalf("forward limit = %+v", fwd)
	}
	// sinceSeq == 0: tail view takes the LAST limit matches.
	tail, _ := ReadLogEvents(path, 0, 2)
	if len(tail) != 2 || tail[0].Seq != 4 || tail[1].Seq != 5 {
		t.Fatalf("tail limit = %+v", tail)
	}
}

func TestAgentRun_ConcurrencyLimit(t *testing.T) {
	env := newTestEnv(t, "sess-conc-1", func(cfg *ManagerConfig) {
		cfg.MaxConcurrent = 1
		cfg.MaxResident = 4
	})
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	snap, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-conc-1", HeroID: "coder", Prompt: "hello"})
	if err != nil {
		t.Fatalf("first Start: %v", err)
	}
	// Keep the first run genuinely executing (sending, no turn events pushed yet):
	// only executing runs count against MaxConcurrent.
	if snap.State != StateSending {
		t.Fatalf("expected first run sending, got %s", snap.State)
	}

	_, err = env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-conc-2", Prompt: "second"})
	if err == nil || !errors.Is(err, ErrConcurrencyLimit) {
		t.Fatalf("expected E_CONCURRENCY_LIMIT, got %v", err)
	}
	if !strings.Contains(err.Error(), "max concurrent headless runs (1) reached") {
		t.Fatalf("unexpected error text: %v", err)
	}
	if !strings.Contains(err.Error(), "active: ") || !strings.Contains(err.Error(), "hero=coder,state=sending") {
		t.Fatalf("expected executing-run summary in error, got: %v", err)
	}

	// Close the executing run: the slot frees up and a fresh session is spawned.
	if _, err := env.m.Close(snap.RunID); err != nil {
		t.Fatalf("Close: %v", err)
	}
	snap2, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-conc-1", Prompt: "again"})
	if err != nil {
		t.Fatalf("Start after Close: %v", err)
	}
	if snap2.State != StateSending {
		t.Fatalf("expected sending for restarted run, got %s", snap2.State)
	}
	// Usage validation errors do not consume a slot.
	if _, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "x", Prompt: ""}); !errors.Is(err, ErrUsage) {
		t.Fatalf("expected E_USAGE, got %v", err)
	}
	if _, err := env.m.Start(ctx, StartRequest{Source: "", SessionID: "x", Prompt: "y"}); !errors.Is(err, ErrUsage) {
		t.Fatalf("expected E_USAGE, got %v", err)
	}
}

func TestAgentRun_IdleDoesNotBlockConcurrency(t *testing.T) {
	env := newTestEnv(t, "sess-idle-1", func(cfg *ManagerConfig) {
		cfg.MaxConcurrent = 2
		cfg.MaxResident = 6
	})
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	snap1, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-idle-1", Prompt: "run one"})
	if err != nil {
		t.Fatalf("first Start: %v", err)
	}
	agent1 := env.factory.current()
	snap2, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-idle-2", Prompt: "run two"})
	if err != nil {
		t.Fatalf("second Start: %v", err)
	}
	agent2 := env.factory.current()

	streamScript(t, agent1, "t1")
	streamScript(t, agent2, "t1")
	waitForRunState(t, env.m, snap1.RunID, StateIdle, 5*time.Second)
	waitForRunState(t, env.m, snap2.RunID, StateIdle, 5*time.Second)

	// Both runs are warm idle (session alive, no turn in flight): they must NOT
	// count against MaxConcurrent, so a third start succeeds immediately.
	snap3, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-idle-3", Prompt: "run three"})
	if err != nil {
		t.Fatalf("third Start must succeed while 2 runs are idle: %v", err)
	}
	if snap3.State != StateSending {
		t.Fatalf("expected third run sending, got %s", snap3.State)
	}
	// The idle runs stay warm (not closed, not evicted: resident 3 <= 6).
	for _, id := range []string{snap1.RunID, snap2.RunID} {
		after, ok := env.m.Get(id)
		if !ok || after.State != StateIdle {
			t.Fatalf("expected %s to stay idle, got %+v (ok=%v)", id, after, ok)
		}
	}
}

func TestAgentRun_EvictsOldestIdleAtResidentCap(t *testing.T) {
	env := newTestEnv(t, "sess-evict-1", func(cfg *ManagerConfig) {
		cfg.MaxConcurrent = 4
		cfg.MaxResident = 2
	})
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	snap1, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-evict-1", Prompt: "old run"})
	if err != nil {
		t.Fatalf("first Start: %v", err)
	}
	agent1 := env.factory.current()
	streamScript(t, agent1, "t1")
	waitForRunState(t, env.m, snap1.RunID, StateIdle, 5*time.Second)
	// Guarantee distinct UpdatedAt so "oldest" is unambiguous.
	time.Sleep(5 * time.Millisecond)

	snap2, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-evict-2", Prompt: "newer run"})
	if err != nil {
		t.Fatalf("second Start: %v", err)
	}
	agent2 := env.factory.current()
	streamScript(t, agent2, "t1")
	waitForRunState(t, env.m, snap2.RunID, StateIdle, 5*time.Second)

	// resident == MaxResident (2): starting a third run must evict the oldest
	// idle run (snap1) and still succeed.
	snap3, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-evict-3", Prompt: "third"})
	if err != nil {
		t.Fatalf("third Start should evict oldest idle and succeed: %v", err)
	}
	if snap3.State != StateSending {
		t.Fatalf("expected third run sending, got %s", snap3.State)
	}

	oldest, ok := env.m.Get(snap1.RunID)
	if !ok {
		t.Fatalf("evicted run %s record missing", snap1.RunID)
	}
	if oldest.State != StateClosed {
		t.Fatalf("expected oldest idle run %s to be evicted to closed, got %s", snap1.RunID, oldest.State)
	}
	newer, ok := env.m.Get(snap2.RunID)
	if !ok || newer.State != StateIdle {
		t.Fatalf("expected newer idle run %s to stay idle, got %+v (ok=%v)", snap2.RunID, newer, ok)
	}
}

func TestAgentRun_ResidentCapWithoutIdleRejects(t *testing.T) {
	env := newTestEnv(t, "sess-res-1", func(cfg *ManagerConfig) {
		cfg.MaxConcurrent = 4
		cfg.MaxResident = 1
	})
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	if _, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-res-1", Prompt: "busy"}); err != nil {
		t.Fatalf("first Start: %v", err)
	}
	// The sole resident is executing (not idle), so the resident cap cannot be
	// relieved by eviction: reject with ErrConcurrencyLimit.
	_, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-res-2", Prompt: "second"})
	if err == nil || !errors.Is(err, ErrConcurrencyLimit) {
		t.Fatalf("expected E_CONCURRENCY_LIMIT, got %v", err)
	}
	if !strings.Contains(err.Error(), "no idle run can be evicted") {
		t.Fatalf("unexpected error text: %v", err)
	}
}

func TestAgentRun_SendMultiTurnAndBusy(t *testing.T) {
	env := newTestEnv(t, "sess-send-1", nil)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	snap, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-send-1", Prompt: "turn one"})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	agent := env.agent(t)
	streamScript(t, agent, "t1")
	if _, err := env.m.Wait(ctx, snap.RunID); err != nil {
		t.Fatalf("Wait turn one: %v", err)
	}

	// New turn from idle: idle -> sending -> streaming -> idle.
	sendSnap, err := env.m.Send(ctx, SendRequest{RunID: snap.RunID, Message: "turn two"})
	if err != nil {
		t.Fatalf("Send: %v", err)
	}
	if sendSnap.State != StateSending {
		t.Fatalf("expected sending, got %s", sendSnap.State)
	}
	if sendSnap.LastAssistantText != "" || sendSnap.Error != "" {
		t.Fatalf("new turn must clear LastAssistantText/Error: %+v", sendSnap)
	}
	streamScript(t, agent, "t2")
	final, err := env.m.Wait(ctx, snap.RunID)
	if err != nil {
		t.Fatalf("Wait turn two: %v", err)
	}
	if final.State != StateIdle || final.TurnCount != 2 {
		t.Fatalf("expected idle/turnCount=2, got %s/%d", final.State, final.TurnCount)
	}

	// Turn three: leave it running to exercise the busy/steer paths.
	if _, err := env.m.Send(ctx, SendRequest{RunID: snap.RunID, Message: "turn three"}); err != nil {
		t.Fatalf("Send turn three: %v", err)
	}
	agent.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t3"})
	waitForRunState(t, env.m, snap.RunID, StateStreaming, 10*time.Second)

	// While a turn is running: no behavior -> E_BUSY.
	_, err = env.m.Send(ctx, SendRequest{RunID: snap.RunID, Message: "nope"})
	if err == nil || !errors.Is(err, ErrBusy) {
		t.Fatalf("expected E_BUSY, got %v", err)
	}
	// steer / followUp are accepted while running.
	if _, err := env.m.Send(ctx, SendRequest{RunID: snap.RunID, Message: "steer pls", StreamingBehavior: "steer"}); err != nil {
		t.Fatalf("steer Send: %v", err)
	}
	if _, err := env.m.Send(ctx, SendRequest{RunID: snap.RunID, Message: "queue pls", StreamingBehavior: "followUp"}); err != nil {
		t.Fatalf("followUp Send: %v", err)
	}
	agent.waitRequest(t, "steer", 5*time.Second)
	agent.waitRequest(t, "follow_up", 5*time.Second)
	// End the turn.
	agent.sendEvent(t, map[string]any{"type": "agent_end", "messages": []any{}})
	if _, err := env.m.Wait(ctx, snap.RunID); err != nil {
		t.Fatalf("Wait turn three: %v", err)
	}

	// Not-found and empty-message usage errors.
	if _, err := env.m.Send(ctx, SendRequest{RunID: "r-missing", Message: "x"}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected E_NOT_FOUND, got %v", err)
	}
	if _, err := env.m.Send(ctx, SendRequest{RunID: snap.RunID, Message: " "}); !errors.Is(err, ErrUsage) {
		t.Fatalf("expected E_USAGE, got %v", err)
	}
}

func TestAgentRun_AbortGracefulAndForceClose(t *testing.T) {
	t.Run("graceful", func(t *testing.T) {
		env := newTestEnv(t, "sess-abort-1", nil)
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		// The agent ends its turn when aborted.
		agent := env.agent(t)
		agent.setOnAbort(func() {
			agent.trySendEvent(map[string]any{"type": "agent_end", "messages": []any{}})
		})

		snap, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-abort-1", Prompt: "work"})
		if err != nil {
			t.Fatalf("Start: %v", err)
		}
		agent.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t1"})
		waitForRunState(t, env.m, snap.RunID, StateStreaming, 10*time.Second)

		aborted, err := env.m.Abort(ctx, snap.RunID)
		if err != nil {
			t.Fatalf("Abort: %v", err)
		}
		if aborted.State != StateAborted {
			t.Fatalf("expected aborted, got %s", aborted.State)
		}
		agent.waitRequest(t, "abort", 5*time.Second)
		// The agent's agent_end must not overwrite the aborted state.
		final, err := env.m.Wait(ctx, snap.RunID)
		if err != nil {
			t.Fatalf("Wait: %v", err)
		}
		if final.State != StateAborted {
			t.Fatalf("expected aborted to stick, got %s", final.State)
		}
		// Abort is idempotent on a non-closed run.
		if _, err := env.m.Abort(ctx, snap.RunID); err != nil {
			t.Fatalf("idempotent Abort: %v", err)
		}
	})

	t.Run("force-close after grace", func(t *testing.T) {
		env := newTestEnv(t, "sess-abort-2", func(cfg *ManagerConfig) {
			cfg.AbortGrace = 150 * time.Millisecond
		})
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()

		snap, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-abort-2", Prompt: "work"})
		if err != nil {
			t.Fatalf("Start: %v", err)
		}
		agent := env.agent(t)
		agent.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t1"})
		waitForRunState(t, env.m, snap.RunID, StateStreaming, 10*time.Second)

		// The fake answers abort but never ends the turn: the session stays
		// running and the grace watcher must force-close the run.
		if _, err := env.m.Abort(ctx, snap.RunID); err != nil {
			t.Fatalf("Abort: %v", err)
		}
		closed := waitForRunState(t, env.m, snap.RunID, StateClosed, 5*time.Second)
		if closed.EndedAt == 0 {
			t.Fatal("expected EndedAt to be set on force close")
		}
	})
}

func TestAgentRun_TurnTimeout(t *testing.T) {
	env := newTestEnv(t, "sess-timeout-1", nil)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	// When the timeout fires and aborts the turn, the agent ends it.
	agent := env.agent(t)
	agent.setOnAbort(func() {
		agent.trySendEvent(map[string]any{"type": "agent_end", "messages": []any{}})
	})

	snap, err := env.m.Start(ctx, StartRequest{
		Source:    "pi",
		SessionID: "sess-timeout-1",
		Prompt:    "slow turn",
		Timeout:   80 * time.Millisecond,
	})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	agent.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t1"})
	waitForRunState(t, env.m, snap.RunID, StateStreaming, 10*time.Second)

	final, err := env.m.Wait(ctx, snap.RunID)
	if err != nil {
		t.Fatalf("Wait: %v", err)
	}
	if final.State != StateIdle {
		t.Fatalf("expected idle after timed-out turn aborted cleanly, got %s", final.State)
	}
	if !strings.Contains(final.Error, "E_TIMEOUT") || !strings.Contains(final.Error, "80ms") {
		t.Fatalf("expected E_TIMEOUT error mentioning 80ms, got %q", final.Error)
	}
	agent.waitRequest(t, "abort", 5*time.Second)
}

func TestAgentRun_CrashErrorAndLogsAfterClose(t *testing.T) {
	if os.Getenv("GO_WAVETERM_AGENTRUN_CRASH_HELPER") == "1" {
		// Serve get_state, ack the prompt, then die loudly on stderr while
		// the turn is active.
		scanner := bufio.NewScanner(os.Stdin)
		for scanner.Scan() {
			var frame map[string]any
			if err := json.Unmarshal(scanner.Bytes(), &frame); err != nil {
				continue
			}
			id, _ := frame["id"].(string)
			typ, _ := frame["type"].(string)
			switch typ {
			case "get_state":
				fmt.Printf("{\"id\":%q,\"type\":\"response\",\"success\":true,\"data\":{\"messageCount\":0}}\n", id)
			case "prompt":
				fmt.Printf("{\"id\":%q,\"type\":\"response\",\"success\":true}\n", id)
				time.Sleep(400 * time.Millisecond)
				fmt.Fprintln(os.Stderr, "AGENTRUN_CRASH_MARKER")
				os.Exit(3)
			}
		}
		os.Exit(0)
	}

	// The provider spawns this test binary as the agent subprocess.
	crashProvider := &providerFuncs{
		source: "pi",
		start: func(ctx context.Context, opts chat.StartOptions) (*chat.Session, error) {
			cmd := exec.Command(os.Args[0], "-test.run", "TestAgentRun_CrashErrorAndLogsAfterClose")
			cmd.Env = append(os.Environ(), "GO_WAVETERM_AGENTRUN_CRASH_HELPER=1")
			return chat.NewSession("pi", opts, cmd)
		},
	}
	env := newTestEnv(t, "sess-crash-1", func(cfg *ManagerConfig) {
		cfg.ProviderResolver = func(source string) (chat.Provider, error) {
			if source != "pi" {
				return nil, fmt.Errorf("no provider for %q", source)
			}
			return crashProvider, nil
		}
	})
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// SessionID empty: Ensure spawns the helper via crashProvider.
	snap, err := env.m.Start(ctx, StartRequest{Source: "pi", Prompt: "go"})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}

	final, err := env.m.Wait(ctx, snap.RunID)
	if err != nil {
		t.Fatalf("Wait: %v", err)
	}
	if final.State != StateError {
		t.Fatalf("expected error state after crash, got %s (err %q)", final.State, final.Error)
	}
	if !strings.Contains(final.Error, "agent process exited") || !strings.Contains(final.Error, "AGENTRUN_CRASH_MARKER") {
		t.Fatalf("TurnFailed error must carry the crash + stderr, got %q", final.Error)
	}
	if !strings.Contains(final.StderrTail, "AGENTRUN_CRASH_MARKER") {
		t.Fatalf("StderrTail must capture the crash marker, got %q", final.StderrTail)
	}

	// After the (crashed, i.e. closed) session, Logs reads from the JSONL.
	events, dropped, err := env.m.Logs(snap.RunID, 0, 0)
	if err != nil || dropped {
		t.Fatalf("Logs: err=%v dropped=%v", err, dropped)
	}
	if len(events) == 0 {
		t.Fatal("expected logged events after crash")
	}
	last := events[len(events)-1]
	if last.Type != chat.TurnFailed || !strings.Contains(last.Error, "AGENTRUN_CRASH_MARKER") {
		t.Fatalf("last logged event must be the crash turn_failed, got %+v", last)
	}
}

// providerFuncs is a chat.Provider built from function values (test-only).
type providerFuncs struct {
	source string
	start  func(ctx context.Context, opts chat.StartOptions) (*chat.Session, error)
}

func (p *providerFuncs) Source() string                  { return p.source }
func (p *providerFuncs) Capabilities() chat.Capabilities { return chat.Capabilities{} }
func (p *providerFuncs) Start(ctx context.Context, opts chat.StartOptions) (*chat.Session, error) {
	return p.start(ctx, opts)
}

func TestAgentRun_MultiTurnResumeFromIdleAndProgress(t *testing.T) {
	if !CanTransition(StateIdle, StateStreaming) {
		t.Fatal("StateIdle -> StateStreaming must be legal for multi-turn tool loops")
	}
	m := NewManager(ManagerConfig{LogDir: t.TempDir()})
	var stateEvents []RunSnapshot
	var progressEvents []RunSnapshot
	var mu sync.Mutex
	m.SetOnStateChange(func(s RunSnapshot) {
		mu.Lock()
		stateEvents = append(stateEvents, s)
		mu.Unlock()
	})
	m.SetOnProgress(func(s RunSnapshot) {
		mu.Lock()
		progressEvents = append(progressEvents, s)
		mu.Unlock()
	})

	run := &agentRun{
		RunID:  "r-multi",
		Source: "pi",
		HeroID: "snorkeling-release",
		State:  StateIdle,
	}
	m.mu.Lock()
	m.runs[run.RunID] = run
	m.order = append(m.order, run.RunID)
	m.mu.Unlock()

	// Sub-turn starts after previous tool turn settled to idle:
	m.handleEvent(run, chat.ChatEvent{Seq: 10, Type: chat.TurnStart})
	m.handleEvent(run, chat.ChatEvent{Seq: 11, Type: chat.ToolCallStart, ToolName: "bash"})
	m.handleEvent(run, chat.ChatEvent{Seq: 12, Type: chat.ToolCallEnd, ToolName: "bash"})
	m.handleEvent(run, chat.ChatEvent{Seq: 13, Type: chat.AssistantDelta, Text: "release ready"})
	m.handleEvent(run, chat.ChatEvent{Seq: 14, Type: chat.TurnEnd})

	mu.Lock()
	defer mu.Unlock()
	if len(stateEvents) != 2 || stateEvents[0].State != StateStreaming || stateEvents[1].State != StateIdle {
		t.Fatalf("expected [streaming, idle] state events, got %+v", stateEvents)
	}
	if stateEvents[1].LastAssistantText != "release ready" {
		t.Fatalf("expected final idle snapshot to carry reply text, got %q", stateEvents[1].LastAssistantText)
	}
	sawTool := false
	for _, p := range progressEvents {
		if p.Phase == PhaseTool && p.ToolName == "bash" {
			sawTool = true
		}
	}
	if !sawTool {
		t.Fatalf("expected progress callback to report active bash tool, got %+v", progressEvents)
	}
}

// TestRunTitleUTF8Safe locks the rune-safe title bound (N71): byte-slicing a
// CJK/emoji prompt at 60 bytes split a UTF-8 sequence and pushed U+FFFD into
// live session titles. The bound is 48 runes + "…" and must stay valid UTF-8.
func TestRunTitleUTF8Safe(t *testing.T) {
	// 51 runes / 171 bytes, and byte 60 lands mid-rune: the pre-fix byte slice
	// (normalized[:60]) produced invalid UTF-8 with U+FFFD.
	long := "a" + strings.Repeat("🚀", 20) + strings.Repeat("中", 30)
	if len(long) <= 60 {
		t.Fatalf("fixture must exceed 60 bytes, got %d", len(long))
	}
	if old := long[:60]; utf8.ValidString(old) {
		t.Fatalf("fixture must be misaligned at byte 60 so the old byte slice is invalid UTF-8")
	}
	got := runTitle(StartRequest{Source: "pi", Prompt: long})
	if !utf8.ValidString(got) {
		t.Fatalf("title must stay valid UTF-8, got %q", got)
	}
	if strings.ContainsRune(got, '�') {
		t.Fatalf("title must not contain U+FFFD, got %q", got)
	}
	if runes := []rune(got); len(runes) != 49 { // 48 runes + ellipsis
		t.Fatalf("title must be capped at 48 runes + ellipsis, got %d runes", len(runes))
	}

	// Explicit title always wins over the prompt-derived one.
	if got := runTitle(StartRequest{Source: "pi", Prompt: "derived", Title: "显式标题"}); got != "显式标题" {
		t.Fatalf("explicit title must win, got %q", got)
	}

	// Short prompts pass through untouched (whitespace-normalized only).
	if got := runTitle(StartRequest{Source: "pi", Prompt: "  中文  短标题\nsecond"}); got != "中文 短标题" {
		t.Fatalf("short CJK title must pass through, got %q", got)
	}
}

func TestWaitSettledWaitsThroughTransientIdle(t *testing.T) {
	env := newTestEnv(t, "sess-settle", nil)
	ctx := context.Background()
	snap, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-settle", Prompt: "multi-turn"})
	if err != nil {
		t.Fatalf("start: %v", err)
	}
	go func() {
		agent := env.factory.current()
		time.Sleep(40 * time.Millisecond)
		// First turn ends (transient idle dip).
		agent.trySendEvent(map[string]any{"type": "turn_start", "turnId": "t1"})
		agent.trySendEvent(map[string]any{"type": "agent_end", "messages": []any{}})
		// Re-enters active via a follow-up turn within the 250ms settle window.
		time.Sleep(60 * time.Millisecond)
		_, _ = env.m.Send(ctx, SendRequest{RunID: snap.RunID, Message: "turn 2"})
		agent.trySendEvent(map[string]any{"type": "turn_start", "turnId": "t2"})
		time.Sleep(40 * time.Millisecond)
		agent.trySendEvent(map[string]any{"type": "agent_end", "messages": []any{}})
	}()

	waitCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	final, err := env.m.WaitSettled(waitCtx, snap.RunID, 250*time.Millisecond)
	if err != nil {
		t.Fatalf("WaitSettled: %v", err)
	}
	if final.State != StateIdle || final.TurnCount != 2 {
		t.Fatalf("expected settled after 2nd turn, got state=%s turns=%d", final.State, final.TurnCount)
	}
}

func TestAgentRun_ClearsStaleEndedAtOnTurnReentry(t *testing.T) {
	env := newTestEnv(t, "sess-endedat", nil)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	snap, err := env.m.Start(ctx, StartRequest{Source: "pi", SessionID: "sess-endedat", Prompt: "turn 1"})
	if err != nil {
		t.Fatalf("start: %v", err)
	}
	agent := env.agent(t)
	agent.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t1"})
	waitForRunState(t, env.m, snap.RunID, StateStreaming, 5*time.Second)
	agent.sendEvent(t, map[string]any{"type": "agent_end", "messages": []any{}})
	idle := waitForRunState(t, env.m, snap.RunID, StateIdle, 5*time.Second)
	if idle.EndedAt == 0 {
		t.Fatalf("expected EndedAt to be set when turn 1 ended, got 0")
	}

	// Re-entering a new turn must clear the stale EndedAt so active/timedOut
	// snapshots never expose endedAt < updatedAt (INBOX L87-②).
	if _, err := env.m.Send(ctx, SendRequest{RunID: snap.RunID, Message: "turn 2"}); err != nil {
		t.Fatalf("send turn 2: %v", err)
	}
	agent.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t2"})
	streaming := waitForRunState(t, env.m, snap.RunID, StateStreaming, 5*time.Second)
	if streaming.EndedAt != 0 {
		t.Fatalf("expected stale EndedAt cleared while streaming turn 2, got %d (updatedAt=%d)", streaming.EndedAt, streaming.UpdatedAt)
	}
}
