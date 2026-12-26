// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestHeroSendCommandWakeAndReverseWakeGuard(t *testing.T) {
	disp := hub.NewTriggerDispatcher(10*time.Second, nil)
	origDisp, origWake := hubTriggerDispatcherFn, heroSendWakeFn
	hubTriggerDispatcherFn = func() *hub.TriggerDispatcher { return disp }
	var calledHero, calledMsg string
	heroSendWakeFn = func(_ *WshServer, _ context.Context, heroID, prompt string) (string, error) {
		calledHero, calledMsg = heroID, prompt
		return "run-hero-1", nil
	}
	defer func() {
		hubTriggerDispatcherFn = origDisp
		heroSendWakeFn = origWake
	}()

	ws := &WshServer{}
	// Simulate active wake B -> A; A -> B must be blocked with ErrReverseWakeForbidden.
	if err := disp.BeginDirectedWake("hero-b", "hero-a"); err != nil {
		t.Fatal(err)
	}
	resBlocked, err := ws.HeroSendCommand(context.Background(), wshrpc.HeroSendRequest{
		HeroId:     "hero-b",
		FromHeroId: "hero-a",
		Message:    "ping back",
	})
	if !errors.Is(err, hub.ErrReverseWakeForbidden) {
		t.Fatalf("expected ErrReverseWakeForbidden, got err=%v res=%+v", err, resBlocked)
	}
	if resBlocked == nil || resBlocked.SkippedBy != "reverse-wake" {
		t.Fatalf("expected SkippedBy=reverse-wake, got %+v", resBlocked)
	}
	disp.EndDirectedWake("hero-b", "hero-a")

	// After closing reverse link, A -> B succeeds cleanly.
	resOK, err := ws.HeroSendCommand(context.Background(), wshrpc.HeroSendRequest{
		HeroId:     "hero-b",
		FromHeroId: "hero-a",
		Message:    "handoff ready",
	})
	if err != nil {
		t.Fatalf("expected send to succeed, got %v", err)
	}
	if resOK.RunId != "run-hero-1" || calledHero != "hero-b" || calledMsg != "handoff ready" {
		t.Fatalf("unexpected result: res=%+v hero=%q msg=%q", resOK, calledHero, calledMsg)
	}
}
