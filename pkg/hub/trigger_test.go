// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestTriggerDispatcherAntiPingPongAndCooldown(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	disp := NewTriggerDispatcher(15*time.Second, func() time.Time { return now })

	calls := 0
	wake := func(_ context.Context, heroID, prompt string, _ *ApplyResult) (string, error) {
		calls++
		return "run-" + heroID, nil
	}

	res1 := &ApplyResult{
		RecordID:          "proj-a:L5",
		ActionKey:         "dispatch_hero",
		DryRun:            false,
		Changed:           true,
		Status:            StatusDoing,
		ShouldTriggerHero: true,
		HeroID:            "nita",
		RecordTitle:       "Check metrics",
		RecordRev:         1,
	}

	// 1. First confirmed trigger fires.
	out1, err := disp.Dispatch(context.Background(), res1, wake)
	if err != nil || !out1.Triggered || calls != 1 {
		t.Fatalf("expected first trigger to fire, out=%+v err=%v calls=%d", out1, err, calls)
	}

	// 2. Inside cooldown: duplicate (RecordID, ActionKey, Rev) hits idempotency first.
	now = now.Add(5 * time.Second)
	outDup, err := disp.Dispatch(context.Background(), res1, wake)
	if err != nil || outDup.Triggered || outDup.SkippedBy != "idempotency" || calls != 1 {
		t.Fatalf("expected idempotency suppression, out=%+v err=%v calls=%d", outDup, err, calls)
	}

	// 3. Different record for same Hero inside cooldown suppressed by cooldown.
	res2 := &ApplyResult{
		RecordID:          "proj-a:L9",
		ActionKey:         "authorize",
		DryRun:            false,
		Changed:           true,
		Status:            StatusDone,
		ShouldTriggerHero: true,
		HeroID:            "nita",
		RecordTitle:       "Second gate",
		RecordRev:         1,
	}
	outCool, err := disp.Dispatch(context.Background(), res2, wake)
	if err != nil || outCool.Triggered || outCool.SkippedBy != "cooldown" || calls != 1 {
		t.Fatalf("expected cooldown suppression, out=%+v err=%v calls=%d", outCool, err, calls)
	}

	// 4. After cooldown expires, duplicate res1 stays blocked by idempotency while res2 fires.
	now = now.Add(16 * time.Second)
	outDupAfter, err := disp.Dispatch(context.Background(), res1, wake)
	if err != nil || outDupAfter.Triggered || outDupAfter.SkippedBy != "idempotency" {
		t.Fatalf("expected idempotency to persist past cooldown, out=%+v err=%v", outDupAfter, err)
	}
	outAfter, err := disp.Dispatch(context.Background(), res2, wake)
	if err != nil || !outAfter.Triggered || calls != 2 {
		t.Fatalf("expected trigger after cooldown, out=%+v err=%v calls=%d", outAfter, err, calls)
	}

	// 5. DryRun never triggers.
	resDry := &ApplyResult{
		RecordID:          "proj-a:L12",
		ActionKey:         "authorize",
		DryRun:            true,
		Changed:           true,
		ShouldTriggerHero: true,
		HeroID:            "nita",
	}
	outDry, err := disp.Dispatch(context.Background(), resDry, wake)
	if err != nil || outDry.Triggered || outDry.SkippedBy != "not-triggerable" {
		t.Fatalf("expected dry-run ignored, out=%+v err=%v", outDry, err)
	}
}

func TestTriggerWakeTimeout(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	disp := NewTriggerDispatcher(15*time.Second, func() time.Time { return now })
	if got := disp.SetWakeTimeout(40 * time.Millisecond); got != disp {
		t.Fatal("SetWakeTimeout must be chainable and return the dispatcher")
	}

	res := &ApplyResult{
		RecordID:          "proj-a:L20",
		ActionKey:         "dispatch_hero",
		Changed:           true,
		ShouldTriggerHero: true,
		HeroID:            "nita",
		RecordTitle:       "Slow wake",
		RecordRev:         1,
	}

	// The wakeFn deliberately ignores ctx and blocks 300ms: Dispatch must
	// still return at ~wakeTimeout (40ms) with the context timeout error.
	slowWake := func(_ context.Context, _, _ string, _ *ApplyResult) (string, error) {
		time.Sleep(300 * time.Millisecond)
		return "late-run", nil
	}
	start := time.Now()
	out, err := disp.Dispatch(context.Background(), res, slowWake)
	elapsed := time.Since(start)
	if err == nil {
		t.Fatalf("expected timeout error, got outcome=%+v after %s", out, elapsed)
	}
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want context.DeadlineExceeded", err)
	}
	if elapsed >= 150*time.Millisecond {
		t.Fatalf("Dispatch blocked for %s, want ~40ms wake timeout", elapsed)
	}
	if out.Triggered {
		t.Fatalf("timed-out dispatch must report Triggered=false: %+v", out)
	}

	// The timeout must release both the idempotency and cooldown reservations
	// so an immediate retry of the exact same event with a healthy wakeFn
	// fires.
	out, err = disp.Dispatch(context.Background(), res, func(_ context.Context, heroID, _ string, _ *ApplyResult) (string, error) {
		return "run-" + heroID, nil
	})
	if err != nil || !out.Triggered {
		t.Fatalf("retry after wake timeout must succeed: outcome=%+v err=%v", out, err)
	}
}

// AL-2b (N74-1226): while A→B is an active directed wake, a data-driven
// dispatch that would wake A from B must be rejected with
// ErrReverseWakeForbidden and SkippedBy="reverse-wake", WITHOUT consuming
// the idempotency/cooldown windows (a later legitimate trigger must not be
// silently eaten). Once EndDirectedWake(A, B) closes the link, B→A dispatch
// goes through normally.
func TestReverseWakeForbidden(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	disp := NewTriggerDispatcher(15*time.Second, func() time.Time { return now })

	calls := 0
	wake := func(_ context.Context, heroID, prompt string, _ *ApplyResult) (string, error) {
		calls++
		return "run-" + heroID, nil
	}

	// B's record triggers a wake for A (B→A).
	resBtoA := &ApplyResult{
		RecordID:          "proj-b:L3",
		ActionKey:         "dispatch_hero",
		DryRun:            false,
		Changed:           true,
		Status:            StatusDoing,
		ShouldTriggerHero: true,
		HeroID:            "hero-a",
		RecordTitle:       "A should act on B's update",
		RecordRev:         1,
	}

	// 1. No active links: B→A dispatch fires normally.
	out1, err := disp.DispatchFrom(context.Background(), "hero-b", resBtoA, wake)
	if err != nil || !out1.Triggered || calls != 1 {
		t.Fatalf("expected first B->A trigger to fire, out=%+v err=%v calls=%d", out1, err, calls)
	}

	// 2. Open the directed wake A→B (A is actively working on B).
	if err := disp.BeginDirectedWake("hero-a", "hero-b"); err != nil {
		t.Fatalf("BeginDirectedWake(A,B): %v", err)
	}

	// 3. While A→B is live, B→A is reverse-wake forbidden.
	now = now.Add(5 * time.Second)
	outRev, err := disp.DispatchFrom(context.Background(), "hero-b", resBtoA, wake)
	if err == nil || !errors.Is(err, ErrReverseWakeForbidden) {
		t.Fatalf("expected ErrReverseWakeForbidden, got %v", err)
	}
	if outRev.Triggered || outRev.SkippedBy != "reverse-wake" || outRev.HeroID != "hero-a" {
		t.Fatalf("reverse-wake outcome = %+v, want {Triggered:false HeroID:hero-a SkippedBy:reverse-wake}", outRev)
	}
	if calls != 1 {
		t.Fatalf("wakeFn must not fire on reverse-wake suppression, calls=%d", calls)
	}

	// 4. The suppression must NOT pollute the cooldown window: End the link,
	// then jump to T+16s with a FRESH record (fresh idem key, so idempotency
	// cannot mask the check). The only cooldown write for hero-a so far was
	// the successful step-1 dispatch at T (15s ⇒ expired by T+16). Had the
	// forbidden attempt at T+5 refreshed lastByHero["hero-a"], this dispatch
	// would come back "cooldown" instead of firing.
	resBtoA2 := &ApplyResult{
		RecordID:          "proj-b:L7",
		ActionKey:         "authorize",
		DryRun:            false,
		Changed:           true,
		Status:            StatusDone,
		ShouldTriggerHero: true,
		HeroID:            "hero-a",
		RecordTitle:       "Post-close follow-up",
		RecordRev:         1,
	}
	disp.EndDirectedWake("hero-a", "hero-b")
	now = time.Unix(1_700_000_000+16, 0)
	outAfter, err := disp.DispatchFrom(context.Background(), "hero-b", resBtoA2, wake)
	if err != nil || !outAfter.Triggered || calls != 2 {
		t.Fatalf("after EndDirectedWake, B->A must pass without cooldown pollution, out=%+v err=%v calls=%d", outAfter, err, calls)
	}

	// 5. BeginDirectedWake itself enforces the reverse rule: opening A→B is
	// fine, then opening B→A while A→B is live fails with the sentinel.
	if err := disp.BeginDirectedWake("hero-a", "hero-b"); err != nil {
		t.Fatalf("BeginDirectedWake(A,B): %v", err)
	}
	if err := disp.BeginDirectedWake("hero-b", "hero-a"); err == nil || !errors.Is(err, ErrReverseWakeForbidden) {
		t.Fatalf("BeginDirectedWake(B,A) while A->B live must fail with ErrReverseWakeForbidden, got %v", err)
	}
	// While A→B is live again, another B→A dispatch with a fresh record is
	// blocked again — the guard is driven by the live link, not one-shot state.
	resBtoA3 := &ApplyResult{
		RecordID:          "proj-b:L9",
		ActionKey:         "dispatch_hero",
		DryRun:            false,
		Changed:           true,
		Status:            StatusDoing,
		ShouldTriggerHero: true,
		HeroID:            "hero-a",
		RecordTitle:       "Blocked again while link is live",
		RecordRev:         1,
	}
	outRev2, err := disp.DispatchFrom(context.Background(), "hero-b", resBtoA3, wake)
	if err == nil || !errors.Is(err, ErrReverseWakeForbidden) || outRev2.Triggered || outRev2.SkippedBy != "reverse-wake" || calls != 2 {
		t.Fatalf("second reverse-wake must be blocked, out=%+v err=%v calls=%d", outRev2, err, calls)
	}
	// Cleanup: idempotent double-End is safe (no panic, no negative count).
	disp.EndDirectedWake("hero-a", "hero-b")
	disp.EndDirectedWake("hero-a", "hero-b")
}
