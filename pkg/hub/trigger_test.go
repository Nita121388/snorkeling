// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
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
