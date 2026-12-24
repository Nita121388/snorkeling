// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"fmt"
	"sync"
	"testing"
	"time"
)

func TestTelemetryRingOverwritesOldest(t *testing.T) {
	ring := NewTelemetryRing(4)
	for i := 0; i < 6; i++ {
		ring.Record(HookTelemetryEvent{Provider: "codex", Event: TelemetryEventReport, At: int64(i + 1)})
	}
	if ring.Len() != 4 || ring.Capacity() != 4 {
		t.Fatalf("len/capacity = %d/%d, want 4/4", ring.Len(), ring.Capacity())
	}
	events := ring.Snapshot()
	if len(events) != 4 {
		t.Fatalf("snapshot len = %d, want 4", len(events))
	}
	// The two oldest (At=1,2) must have been overwritten by At=5,6.
	if events[0].At != 3 || events[3].At != 6 {
		t.Fatalf("ring order wrong: %v", events)
	}
}

// TestTelemetryRingConcurrentWrites is the P3 acceptance case: 200 concurrent
// writers, none lost, none torn, ring capped.
func TestTelemetryRingConcurrentWrites(t *testing.T) {
	ring := NewTelemetryRing(200)
	var wg sync.WaitGroup
	for i := 0; i < 200; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			ring.Record(HookTelemetryEvent{
				Provider: "codex",
				Event:    TelemetryEventReport,
				BlockId:  fmt.Sprintf("blk-%d", i),
				At:       int64(i + 1),
			})
		}(i)
	}
	wg.Wait()
	events := ring.Snapshot()
	if len(events) != 200 {
		t.Fatalf("expected 200 retained events, got %d", len(events))
	}
	seen := map[int64]bool{}
	for _, ev := range events {
		if ev.BlockId == "" {
			t.Fatalf("torn event: %+v", ev)
		}
		seen[ev.At] = true
	}
	if len(seen) != 200 {
		t.Fatalf("expected 200 distinct events, got %d distinct", len(seen))
	}
}

func TestEventsQueryFilters(t *testing.T) {
	ResetTelemetryForTesting()
	defer ResetTelemetryForTesting()
	RecordEvent(HookTelemetryEvent{At: 1, Provider: "codex", Event: TelemetryEventReport})
	RecordEvent(HookTelemetryEvent{At: 2, Provider: "claude", Event: TelemetryEventReport})
	RecordEvent(HookTelemetryEvent{At: 3, Provider: "codex", Event: TelemetryEventProbe, Error: "boom"})

	all := Events(HookEventsQuery{})
	if all.Total != 3 || len(all.Events) != 3 || all.Capacity != DefaultTelemetryCapacity {
		t.Fatalf("all: %+v", all)
	}
	codex := Events(HookEventsQuery{Provider: "codex"})
	if codex.Total != 2 {
		t.Fatalf("provider filter: %+v", codex)
	}
	errs := Events(HookEventsQuery{ErrorsOnly: true})
	if errs.Total != 1 || errs.Events[0].Error != "boom" {
		t.Fatalf("errors-only filter: %+v", errs)
	}
	limited := Events(HookEventsQuery{Limit: 2})
	if limited.Total != 2 || limited.Events[1].At != 3 {
		t.Fatalf("limit should keep the newest tail: %+v", limited)
	}
}

func TestRecordReportTimestamps(t *testing.T) {
	ResetTelemetryForTesting()
	defer ResetTelemetryForTesting()
	RecordReport("pi", "blk-1", "sess-1", "working", "thinking", "hook")
	events := Events(HookEventsQuery{})
	if len(events.Events) != 1 {
		t.Fatalf("expected one report event, got %+v", events)
	}
	ev := events.Events[0]
	if ev.Provider != "pi" || ev.Event != TelemetryEventReport || ev.BlockId != "blk-1" ||
		ev.SessionId != "sess-1" || ev.State != "working" || ev.Phase != "thinking" || ev.Source != "hook" {
		t.Fatalf("report event mismatch: %+v", ev)
	}
	if ev.At < time.Now().Add(-time.Minute).UnixMilli() {
		t.Fatalf("report event not timestamped: %+v", ev)
	}
}
