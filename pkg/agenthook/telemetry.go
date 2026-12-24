// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"sync"
	"time"
)

// telemetry.go is the bounded in-memory ring of hook activity. The
// agentstatus.Report entry point writes one record per hook report, and
// HookEventsCommand reads the tail. Capacity is fixed (default 200): the ring
// is a live diagnostic window, not a log.

const DefaultTelemetryCapacity = 200

// TelemetryRing is a fixed-capacity ring buffer of hook telemetry events.
// It is safe for concurrent use.
type TelemetryRing struct {
	mu       sync.Mutex
	buf      []HookTelemetryEvent
	next     int
	count    int
	capacity int
}

func NewTelemetryRing(capacity int) *TelemetryRing {
	if capacity <= 0 {
		capacity = DefaultTelemetryCapacity
	}
	return &TelemetryRing{
		buf:      make([]HookTelemetryEvent, capacity),
		capacity: capacity,
	}
}

// Record appends one event, overwriting the oldest when full.
func (r *TelemetryRing) Record(ev HookTelemetryEvent) {
	if ev.At == 0 {
		ev.At = time.Now().UnixMilli()
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.buf[r.next] = ev
	r.next = (r.next + 1) % r.capacity
	if r.count < r.capacity {
		r.count++
	}
}

// Snapshot returns all retained events, oldest first.
func (r *TelemetryRing) Snapshot() []HookTelemetryEvent {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]HookTelemetryEvent, 0, r.count)
	start := (r.next - r.count + r.capacity) % r.capacity
	for i := 0; i < r.count; i++ {
		out = append(out, r.buf[(start+i)%r.capacity])
	}
	return out
}

// Len returns the number of retained events.
func (r *TelemetryRing) Len() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.count
}

// Capacity returns the fixed capacity.
func (r *TelemetryRing) Capacity() int {
	return r.capacity
}

var defaultTelemetry = NewTelemetryRing(DefaultTelemetryCapacity)

// RecordEvent appends one event to the process-wide ring.
func RecordEvent(ev HookTelemetryEvent) {
	defaultTelemetry.Record(ev)
}

// RecordReport is the zero-friction hook the agentstatus.Report entry point
// calls: one bounded diagnostic record per hook report, never an error path.
func RecordReport(provider string, blockId string, sessionId string, state string, phase string, source string) {
	RecordEvent(HookTelemetryEvent{
		At:        time.Now().UnixMilli(),
		Provider:  provider,
		Event:     TelemetryEventReport,
		BlockId:   blockId,
		SessionId: sessionId,
		State:     state,
		Phase:     phase,
		Source:    source,
	})
}

// RecordProbe appends one probe outcome to the ring.
func RecordProbe(result HookPingResult) {
	RecordEvent(HookTelemetryEvent{
		At:         result.At,
		Provider:   result.Provider,
		Event:      TelemetryEventProbe,
		ExitCode:   result.ExitCode,
		DurationMs: result.RttMs,
		Error:      result.Error,
	})
}

// RecordInstall appends one install/uninstall outcome to the ring.
func RecordInstall(event string, provider string, errText string) {
	RecordEvent(HookTelemetryEvent{
		At:       time.Now().UnixMilli(),
		Provider: provider,
		Event:    event,
		Error:    errText,
	})
}

// Events queries the process-wide ring. limit<=0 means no limit.
func Events(query HookEventsQuery) HookEventsResult {
	snapshot := defaultTelemetrySnapshot()
	if query.Provider != "" {
		filtered := snapshot[:0]
		for _, ev := range snapshot {
			if ev.Provider == query.Provider {
				filtered = append(filtered, ev)
			}
		}
		snapshot = filtered
	}
	if query.ErrorsOnly {
		filtered := snapshot[:0]
		for _, ev := range snapshot {
			if ev.Error != "" || ev.ExitCode != 0 {
				filtered = append(filtered, ev)
			}
		}
		snapshot = filtered
	}
	if query.Limit > 0 && len(snapshot) > query.Limit {
		// keep the newest tail
		snapshot = snapshot[len(snapshot)-query.Limit:]
	}
	return HookEventsResult{
		Events:   snapshot,
		Total:    len(snapshot),
		Capacity: defaultTelemetry.Capacity(),
	}
}

// ResetTelemetryForTesting clears the process-wide ring.
func ResetTelemetryForTesting() {
	defaultTelemetry = NewTelemetryRing(DefaultTelemetryCapacity)
}

func defaultTelemetrySnapshot() []HookTelemetryEvent {
	return defaultTelemetry.Snapshot()
}
