// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/hero"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

type captureHeroProvider struct {
	mu      sync.Mutex
	failIDs map[string]bool
	starts  []chat.StartOptions
	agents  []*fakeRunAgent
}

func (p *captureHeroProvider) Source() string                  { return "pi" }
func (p *captureHeroProvider) Capabilities() chat.Capabilities { return chat.Capabilities{} }

func (p *captureHeroProvider) Start(ctx context.Context, opts chat.StartOptions) (*chat.Session, error) {
	p.mu.Lock()
	p.starts = append(p.starts, opts)
	shouldFail := opts.SessionID != "" && p.failIDs[opts.SessionID]
	p.mu.Unlock()
	if shouldFail {
		return nil, context.DeadlineExceeded
	}
	inner := &fakeRunProvider{}
	if opts.SessionID == "" {
		opts.SessionID = "sess-generated-1"
	}
	sess, err := inner.Start(ctx, opts)
	if err != nil {
		return nil, err
	}
	p.mu.Lock()
	p.agents = append(p.agents, inner.latest)
	p.mu.Unlock()
	return sess, nil
}

func TestHeroBotContinuationAndDigestFallback(t *testing.T) {
	heroRoot := t.TempDir()
	threadDir := t.TempDir()
	_, err := hero.Create(hero.Options{
		Root:     heroRoot,
		Name:     "Nita",
		Emoji:    "🌸",
		Role:     "Release steward",
		Provider: "pi",
		Model:    "kimi-k3",
		Charter:  "# Nita\nAlways guard safety gates.",
	})
	if err != nil {
		t.Fatalf("hero.Create failed: %v", err)
	}

	provider := &captureHeroProvider{failIDs: map[string]bool{}}
	chatMgr := chat.NewManager()
	runMgr := agentrun.NewManager(agentrun.ManagerConfig{
		ChatManager:      chatMgr,
		ProviderResolver: func(string) (chat.Provider, error) { return provider, nil },
		RegisterLiveFn:   func(aisessions.SessionSummary) {},
		LogDir:           t.TempDir(),
	})
	store := hero.NewThreadStore(threadDir)

	origRunFn := agentRunManagerFn
	origStoreFn := heroThreadStoreFn
	origRootFn := heroBotRootFn
	agentRunManagerFn = func() *agentrun.Manager { return runMgr }
	heroThreadStoreFn = func() *hero.ThreadStore { return store }
	heroBotRootFn = func() string { return heroRoot }
	t.Cleanup(func() {
		agentRunManagerFn = origRunFn
		heroThreadStoreFn = origStoreFn
		heroBotRootFn = origRootFn
	})

	ws := &WshServer{}
	ctx := context.Background()

	// 1. Fresh first message injects CHARTER context.
	s1, err := ws.HeroChatSendCommand(ctx, wshrpc.HeroChatSendRequest{
		HeroId:  "nita",
		Message: "check release status",
	})
	if err != nil {
		t.Fatalf("first HeroChatSendCommand failed: %v", err)
	}
	if s1.Continued != "fresh" || s1.ActiveRun == nil || len(s1.Turns) != 1 {
		t.Fatalf("unexpected first chat state: %+v", s1)
	}

	// Simulate turn completion -> idle and reply.
	agent := provider.agents[0]
	agent.send(map[string]any{"type": "agent_start"})
	agent.send(map[string]any{"type": "message_start"})
	agent.send(map[string]any{"type": "message_update", "assistantMessageEvent": map[string]any{"type": "text_delta", "delta": "Gate is green."}})
	agent.send(map[string]any{"type": "message_end"})
	agent.send(map[string]any{"type": "agent_end"})

	if _, err := runMgr.Wait(ctx, s1.ActiveRun.RunId); err != nil {
		t.Fatalf("Wait failed: %v", err)
	}

	gotGet, err := ws.HeroChatGetCommand(ctx, wshrpc.HeroChatGetRequest{HeroId: "nita"})
	if err != nil {
		t.Fatalf("HeroChatGetCommand failed: %v", err)
	}
	if len(gotGet.Turns) != 2 || gotGet.Turns[1].Text != "Gate is green." {
		t.Fatalf("expected persisted assistant turn, got %+v", gotGet.Turns)
	}

	// 2. Warm run reuse sends directly without starting a new session.
	s2, err := ws.HeroChatSendCommand(ctx, wshrpc.HeroChatSendRequest{
		HeroId:  "nita",
		Message: "prepare tag",
	})
	if err != nil {
		t.Fatalf("second HeroChatSendCommand failed: %v", err)
	}
	if s2.Continued != "warm-run" || len(provider.starts) != 1 {
		t.Fatalf("expected warm-run reuse with 1 start, got continued=%q starts=%d", s2.Continued, len(provider.starts))
	}

	// Complete second turn then close the run to simulate 10m idle eviction.
	agent.send(map[string]any{"type": "agent_start"})
	agent.send(map[string]any{"type": "agent_end"})
	_, _ = runMgr.Wait(ctx, s2.ActiveRun.RunId)
	_, _ = runMgr.Close(s2.ActiveRun.RunId)

	// 3. Cold resume uses LastSessionID cleanly.
	s3, err := ws.HeroChatSendCommand(ctx, wshrpc.HeroChatSendRequest{
		HeroId:  "nita",
		Message: "resume check",
	})
	if err != nil {
		t.Fatalf("third HeroChatSendCommand failed: %v", err)
	}
	if s3.Continued != "resumed-session" || provider.starts[1].SessionID != s1.LastSessionId {
		t.Fatalf("expected resumed-session with %q, got continued=%q starts[1]=%+v", s1.LastSessionId, s3.Continued, provider.starts[1])
	}

	// 4. Expired session failure automatically falls back to fresh-with-digest.
	_, _ = runMgr.Close(s3.ActiveRun.RunId)
	provider.failIDs[s1.LastSessionId] = true
	s4, err := ws.HeroChatSendCommand(ctx, wshrpc.HeroChatSendRequest{
		HeroId:  "nita",
		Message: "after expiry",
	})
	if err != nil {
		t.Fatalf("fourth HeroChatSendCommand (digest fallback) failed: %v", err)
	}
	if s4.Continued != "fresh-with-digest" {
		t.Fatalf("expected fresh-with-digest, got %q", s4.Continued)
	}

	// Verify Reset clears active state cleanly.
	resetState, err := ws.HeroChatResetCommand(ctx, wshrpc.HeroChatGetRequest{HeroId: "nita"})
	if err != nil || resetState.Continued != "reset" || len(resetState.Turns) != 0 {
		t.Fatalf("unexpected reset state: %+v err=%v", resetState, err)
	}
	if !strings.Contains(s4.Turns[len(s4.Turns)-1].Text, "after expiry") {
		t.Fatalf("expected latest turn recorded before reset")
	}
}

type namedHeroProvider struct {
	source string
	starts []chat.StartOptions
}

func (p *namedHeroProvider) Source() string                  { return p.source }
func (p *namedHeroProvider) Capabilities() chat.Capabilities { return chat.Capabilities{} }
func (p *namedHeroProvider) Start(ctx context.Context, opts chat.StartOptions) (*chat.Session, error) {
	p.starts = append(p.starts, opts)
	inner := &fakeRunProvider{}
	if opts.SessionID == "" {
		opts.SessionID = p.source + "-sess-1"
	}
	return inner.Start(ctx, opts)
}

func TestHeroChatSendRespectsExplicitSourceSwitch(t *testing.T) {
	heroRoot := t.TempDir()
	threadDir := t.TempDir()
	_, err := hero.Create(hero.Options{
		Root:     heroRoot,
		Name:     "Nita",
		Provider: "pi",
		Model:    "kimi-k3",
	})
	if err != nil {
		t.Fatalf("hero.Create failed: %v", err)
	}

	piProv := &namedHeroProvider{source: "pi"}
	agyProv := &namedHeroProvider{source: "antigravity"}
	chatMgr := chat.NewManager()
	runMgr := agentrun.NewManager(agentrun.ManagerConfig{
		ChatManager: chatMgr,
		ProviderResolver: func(src string) (chat.Provider, error) {
			if src == "antigravity" {
				return agyProv, nil
			}
			return piProv, nil
		},
		RegisterLiveFn: func(aisessions.SessionSummary) {},
		LogDir:         t.TempDir(),
	})
	store := hero.NewThreadStore(threadDir)

	origRunFn, origStoreFn, origRootFn := agentRunManagerFn, heroThreadStoreFn, heroBotRootFn
	agentRunManagerFn = func() *agentrun.Manager { return runMgr }
	heroThreadStoreFn = func() *hero.ThreadStore { return store }
	heroBotRootFn = func() string { return heroRoot }
	t.Cleanup(func() {
		agentRunManagerFn, heroThreadStoreFn, heroBotRootFn = origRunFn, origStoreFn, origRootFn
	})

	ws := &WshServer{}
	ctx := context.Background()

	s1, err := ws.HeroChatSendCommand(ctx, wshrpc.HeroChatSendRequest{
		HeroId:  "nita",
		Message: "first turn on pi",
	})
	if err != nil || s1.Source != "pi" {
		t.Fatalf("expected pi first turn, got state=%+v err=%v", s1, err)
	}

	// Explicitly switch source to antigravity + model override: must NOT reuse pi warm run.
	s2, err := ws.HeroChatSendCommand(ctx, wshrpc.HeroChatSendRequest{
		HeroId:  "nita",
		Message: "second turn on antigravity",
		Source:  "antigravity",
		Model:   "gemini-3.1-pro",
	})
	if err != nil {
		t.Fatalf("explicit source switch failed: %v", err)
	}
	if s2.Source != "antigravity" || s2.Model != "gemini-3.1-pro" || s2.Continued != "fresh-with-digest" {
		t.Fatalf("expected fresh-with-digest on antigravity/gemini-3.1-pro, got source=%q model=%q continued=%q", s2.Source, s2.Model, s2.Continued)
	}
	if len(agyProv.starts) != 1 || agyProv.starts[0].Model != "gemini-3.1-pro" {
		t.Fatalf("expected antigravity provider started once with model override, got %+v", agyProv.starts)
	}
	if s2.ActiveRun != nil {
		_, _ = runMgr.Close(s2.ActiveRun.RunId)
	}
}

// TestHeroChatResetAutoDistillsThread (Pack P6b 档3): resetting a hero bot with
// conversation history distills the old thread into a pending CommonText card
// BEFORE clearing; the distill write is best-effort and never blocks the reset.
func TestHeroChatResetAutoDistillsThread(t *testing.T) {
	origDistill := heroResetDistillFn
	t.Cleanup(func() { heroResetDistillFn = origDistill })

	var captured []hero.BotThread
	var failNext bool
	heroResetDistillFn = func(_ context.Context, heroID string, thread hero.BotThread) error {
		if failNext {
			return fmt.Errorf("simulated card write failure")
		}
		captured = append(captured, thread)
		return nil
	}

	// Empty thread: nothing to distill.
	ws := &WshServer{}
	if _, err := ws.HeroChatResetCommand(context.Background(), wshrpc.HeroChatGetRequest{HeroId: "nita"}); err != nil {
		t.Fatalf("empty-thread reset failed: %v", err)
	}
	if len(captured) != 0 {
		t.Fatalf("empty thread must not trigger distill, got %+v", captured)
	}

	// Thread with turns: distill fires with the pre-clear snapshot.
	if err := heroThreadStoreFn().Save(hero.BotThread{
		HeroID: "nita",
		Turns:  []hero.BotThreadTurn{{Role: "user", Text: "巡检一下"}, {Role: "assistant", Text: "全绿"}},
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := ws.HeroChatResetCommand(context.Background(), wshrpc.HeroChatGetRequest{HeroId: "nita"}); err != nil {
		t.Fatalf("reset failed: %v", err)
	}
	if len(captured) != 1 || len(captured[0].Turns) != 2 {
		t.Fatalf("expected pre-clear thread snapshot, got %+v", captured)
	}

	// A failing distill write must not block the reset.
	failNext = true
	if err := heroThreadStoreFn().Save(hero.BotThread{
		HeroID: "nita",
		Turns:  []hero.BotThreadTurn{{Role: "user", Text: "再来一次"}},
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := ws.HeroChatResetCommand(context.Background(), wshrpc.HeroChatGetRequest{HeroId: "nita"}); err != nil {
		t.Fatalf("reset must survive distill failure: %v", err)
	}
}
