// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentcontrol

import (
	"context"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestEnrichmentDeadlineUsesBudgetWithoutCtxDeadline(t *testing.T) {
	now := time.Now()
	got := enrichmentDeadline(context.Background(), now, 2500*time.Millisecond, 2*time.Second)
	if want := now.Add(2500 * time.Millisecond); !got.Equal(want) {
		t.Fatalf("deadline = %s, want %s", got, want)
	}
}

func TestEnrichmentDeadlineClampsAgainstCtxDeadline(t *testing.T) {
	now := time.Now()
	ctx, cancel := context.WithDeadline(context.Background(), now.Add(4*time.Second))
	defer cancel()
	got := enrichmentDeadline(ctx, now, 3*time.Second, 2*time.Second)
	// ctx deadline 4s - reserve 2s = 2s, tighter than the 3s budget.
	if want := now.Add(2 * time.Second); !got.Equal(want) {
		t.Fatalf("deadline = %s, want clamped %s", got, want)
	}
}

func TestEnrichmentDeadlineKeepsBudgetWhenCtxIsGenerous(t *testing.T) {
	now := time.Now()
	ctx, cancel := context.WithDeadline(context.Background(), now.Add(30*time.Second))
	defer cancel()
	got := enrichmentDeadline(ctx, now, 2*time.Second, 2*time.Second)
	if want := now.Add(2 * time.Second); !got.Equal(want) {
		t.Fatalf("deadline = %s, want budget %s", got, want)
	}
}

func manyChatRecords(n int) []wshrpc.SessionLiveRecord {
	records := make([]wshrpc.SessionLiveRecord, n)
	for i := range records {
		records[i] = wshrpc.SessionLiveRecord{
			BlockId:   "block",
			Provider:  "pi",
			SessionId: "sess",
			Chat:      &wshrpc.SessionLiveChat{State: string(chat.StateIdle)},
		}
	}
	return records
}

func TestFillChatStateSkipsWhenBudgetExhausted(t *testing.T) {
	orig := fetchChatStateFn
	defer func() { fetchChatStateFn = orig }()
	var calls atomic.Int32
	fetchChatStateFn = func(ctx context.Context, rec *wshrpc.SessionLiveRecord) {
		calls.Add(1)
	}

	// Deadline in the past: budget is exhausted before any fan-out starts.
	ctx, cancel := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer cancel()
	records := manyChatRecords(40)
	start := time.Now()
	fillChatState(ctx, records)
	if elapsed := time.Since(start); elapsed > 300*time.Millisecond {
		t.Fatalf("fillChatState with exhausted budget took %s", elapsed)
	}
	if got := calls.Load(); got != 0 {
		t.Fatalf("fetch called %d times after budget exhaustion, want 0", got)
	}
	// Rows themselves must survive; only optional enrichment is skipped.
	if len(records) != 40 || records[0].Chat == nil {
		t.Fatal("rows were dropped instead of keeping in-memory chat fields")
	}
}

func TestFillChatStateBoundedConcurrencyAndNotSerial(t *testing.T) {
	orig := fetchChatStateFn
	defer func() { fetchChatStateFn = orig }()

	var inFlight atomic.Int32
	var maxInFlight atomic.Int32
	var calls atomic.Int32
	fetchChatStateFn = func(ctx context.Context, rec *wshrpc.SessionLiveRecord) {
		calls.Add(1)
		n := inFlight.Add(1)
		for {
			prev := maxInFlight.Load()
			if n <= prev || maxInFlight.CompareAndSwap(prev, n) {
				break
			}
		}
		select {
		case <-time.After(40 * time.Millisecond):
		case <-ctx.Done():
		}
		inFlight.Add(-1)
		rec.Chat.IsStreaming = true
	}

	records := manyChatRecords(40)
	start := time.Now()
	fillChatState(context.Background(), records)
	elapsed := time.Since(start)

	if calls.Load() != 40 {
		t.Fatalf("fetch called %d times, want 40", calls.Load())
	}
	if peak := maxInFlight.Load(); peak > chatStateConcurrency {
		t.Fatalf("peak concurrency %d exceeded bound %d", peak, chatStateConcurrency)
	} else if peak <= 1 {
		t.Fatalf("peak concurrency %d: fan-out is serial, want > 1", peak)
	}
	// Serial would be 40 x 40ms = 1.6s; the bounded pool must finish well under.
	if elapsed > time.Second {
		t.Fatalf("fillChatState took %s (40 x 40ms work); looks serial", elapsed)
	}
	enriched := 0
	for _, rec := range records {
		if rec.Chat.IsStreaming {
			enriched++
		}
	}
	if enriched != 40 {
		t.Fatalf("enriched %d/40 records", enriched)
	}
}
