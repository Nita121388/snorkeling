// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"
)

// DefaultTriggerCooldown bounds how frequently a single Hero can be auto-woken
// by Hub data-driven actions to avoid trigger loops / ping-pong cascades.
const DefaultTriggerCooldown = 15 * time.Second

// DefaultTriggerWakeTimeout bounds how long Dispatch waits for a wakeFn to
// return before it gives up and releases its idempotency/cooldown reservations.
const DefaultTriggerWakeTimeout = 5 * time.Second

// TriggerOutcome reports whether a Hero wake-up fired or was suppressed by
// anti-ping-pong guardrails.
type TriggerOutcome struct {
	Triggered  bool   `json:"triggered"`
	HeroID     string `json:"heroId,omitempty"`
	SkippedBy  string `json:"skippedBy,omitempty"` // "" | "idempotency" | "cooldown" | "not-triggerable"
	IdemKey    string `json:"idemKey,omitempty"`
	RunID      string `json:"runId,omitempty"`
	PromptText string `json:"promptText,omitempty"`
}

// TriggerWakeFn dispatches a wake-up message to the target Hero (typically
// HeroChatSendCommand in headless Bot mode).
type TriggerWakeFn func(ctx context.Context, heroID, prompt string, res *ApplyResult) (runID string, err error)

// TriggerDispatcher coordinates data-driven Hero wakeups with anti-ping-pong
// deduplication (per (recordId, actionKey, rev)) and per-Hero cooldowns.
type TriggerDispatcher struct {
	mu          sync.Mutex
	cooldown    time.Duration
	wakeTimeout time.Duration
	nowFn       func() time.Time
	seenIdem    map[string]time.Time
	lastByHero  map[string]time.Time
}

// NewTriggerDispatcher builds a dispatcher with explicit cooldown and clock.
func NewTriggerDispatcher(cooldown time.Duration, nowFn func() time.Time) *TriggerDispatcher {
	if cooldown <= 0 {
		cooldown = DefaultTriggerCooldown
	}
	if nowFn == nil {
		nowFn = time.Now
	}
	return &TriggerDispatcher{
		cooldown:   cooldown,
		nowFn:      nowFn,
		seenIdem:   map[string]time.Time{},
		lastByHero: map[string]time.Time{},
	}
}

// SetWakeTimeout overrides how long Dispatch waits for wakeFn (default
// DefaultTriggerWakeTimeout). A non-positive value restores the default.
// Returns the dispatcher so it can be chained onto construction.
func (d *TriggerDispatcher) SetWakeTimeout(dur time.Duration) *TriggerDispatcher {
	d.mu.Lock()
	d.wakeTimeout = dur
	d.mu.Unlock()
	return d
}

// effectiveWakeTimeout resolves the zero value to DefaultTriggerWakeTimeout.
func (d *TriggerDispatcher) effectiveWakeTimeout() time.Duration {
	d.mu.Lock()
	timeout := d.wakeTimeout
	d.mu.Unlock()
	if timeout <= 0 {
		return DefaultTriggerWakeTimeout
	}
	return timeout
}

// BuildTriggerPrompt formats the data-driven wake-up instruction handed to Hero Bot.
func BuildTriggerPrompt(res *ApplyResult) string {
	var b strings.Builder
	b.WriteString("[Hub Action Triggered]")
	if res.RecordTitle != "" {
		fmt.Fprintf(&b, "\nRecord: %s", res.RecordTitle)
	}
	fmt.Fprintf(&b, "\nRecordID: %s | Action: %s | Status: %s", res.RecordID, res.ActionKey, res.Status)
	if res.SourceURI != "" {
		fmt.Fprintf(&b, "\nSource: %s", res.SourceURI)
	}
	if res.Diff != nil && res.Diff.After != "" {
		fmt.Fprintf(&b, "\nUpdated Line: %s", res.Diff.After)
	}
	b.WriteString("\nPlease proceed with the authorized/assigned item and report your progress cleanly.")
	return b.String()
}

// Dispatch checks idempotency and per-Hero cooldown before firing wakeFn.
func (d *TriggerDispatcher) Dispatch(ctx context.Context, res *ApplyResult, wakeFn TriggerWakeFn) (TriggerOutcome, error) {
	if res == nil || res.DryRun || !res.Changed || !res.ShouldTriggerHero || strings.TrimSpace(res.HeroID) == "" {
		return TriggerOutcome{Triggered: false, SkippedBy: "not-triggerable"}, nil
	}
	heroID := strings.TrimSpace(res.HeroID)
	rev := res.RecordRev
	if rev <= 0 {
		rev = 1
	}
	idemKey := fmt.Sprintf("%s|%s|%d", res.RecordID, res.ActionKey, rev)
	now := d.nowFn()

	d.mu.Lock()
	if _, already := d.seenIdem[idemKey]; already {
		d.mu.Unlock()
		return TriggerOutcome{
			Triggered: false,
			HeroID:    heroID,
			SkippedBy: "idempotency",
			IdemKey:   idemKey,
		}, nil
	}
	if last, ok := d.lastByHero[heroID]; ok && now.Sub(last) < d.cooldown {
		d.mu.Unlock()
		return TriggerOutcome{
			Triggered: false,
			HeroID:    heroID,
			SkippedBy: "cooldown",
			IdemKey:   idemKey,
		}, nil
	}
	// Reserve both keys eagerly before releasing the mutex so concurrent calls cannot race past cooldown.
	d.seenIdem[idemKey] = now
	d.lastByHero[heroID] = now
	d.mu.Unlock()

	prompt := BuildTriggerPrompt(res)
	if wakeFn == nil {
		return TriggerOutcome{
			Triggered:  true,
			HeroID:     heroID,
			IdemKey:    idemKey,
			PromptText: prompt,
		}, nil
	}
	wakeCtx, cancel := context.WithTimeout(ctx, d.effectiveWakeTimeout())
	defer cancel()
	runID, err := callWakeFn(wakeCtx, wakeFn, heroID, prompt, res)
	if err != nil {
		// Release reservation on hard dispatch failure / wake timeout so a
		// human retry of the same event can succeed.
		d.mu.Lock()
		delete(d.seenIdem, idemKey)
		delete(d.lastByHero, heroID)
		d.mu.Unlock()
		return TriggerOutcome{
			Triggered:  false,
			HeroID:     heroID,
			IdemKey:    idemKey,
			PromptText: prompt,
		}, err
	}
	return TriggerOutcome{
		Triggered:  true,
		HeroID:     heroID,
		IdemKey:    idemKey,
		RunID:      runID,
		PromptText: prompt,
	}, nil
}

// callWakeFn runs wakeFn under a context deadline and returns as soon as
// either the call finishes or the context expires. The write goroutine is
// buffered so a wakeFn that ignores ctx and finishes later never leaks or
// blocks; its late result is simply discarded.
func callWakeFn(ctx context.Context, wakeFn TriggerWakeFn, heroID, prompt string, res *ApplyResult) (string, error) {
	type wakeResult struct {
		runID string
		err   error
	}
	ch := make(chan wakeResult, 1)
	go func() {
		runID, err := wakeFn(ctx, heroID, prompt, res)
		ch <- wakeResult{runID: runID, err: err}
	}()
	select {
	case r := <-ch:
		return r.runID, r.err
	case <-ctx.Done():
		return "", ctx.Err()
	}
}
