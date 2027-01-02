// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sessionwatch

import (
	"context"
	"log"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/agentstatus"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// EventSource is the seam the production broker wiring implements (a WshRpc's
// EventListener + eventsub subscription). Tests inject a fake.
type EventSource interface {
	// On registers a callback for one wps event kind.
	On(event string, fn func(*wps.WaveEvent)) string
	// Subscribe asks the broker for the events.
	Subscribe(req wps.SubscriptionRequest)
}

// Start wires the registry to its event sources and starts the TTL sweeper.
// Call once after SetNotifyFn (production: wshserver lazy init).
func (r *Registry) Start(ctx context.Context, src EventSource) {
	src.On(wps.Event_AgentStatus, func(ev *wps.WaveEvent) {
		r.handleAgentStatusEvent(ev)
	})
	src.On(wps.Event_BlockClose, func(ev *wps.WaveEvent) {
		r.handleBlockCloseEvent(ev)
	})
	// aisessions:sessionschanged carries only a diff count (no session
	// identity), so P0 derives session-created from first agentstatus
	// reports instead. We still subscribe the channel to keep the route
	// registration symmetric with the P1 card/stale design and to observe
	// scan ticks in logs while debugging delivery.
	src.On(wps.Event_AISessionsSessionsChanged, func(ev *wps.WaveEvent) {})
	src.On(wps.Event_AgentRun, func(ev *wps.WaveEvent) {
		r.handleAgentRunEvent(ev)
	})
	src.Subscribe(wps.SubscriptionRequest{Event: wps.Event_AgentStatus, AllScopes: true})
	src.Subscribe(wps.SubscriptionRequest{Event: wps.Event_BlockClose, AllScopes: true})
	src.Subscribe(wps.SubscriptionRequest{Event: wps.Event_AgentRun, AllScopes: true})
	src.Subscribe(wps.SubscriptionRequest{Event: wps.Event_AISessionsSessionsChanged, AllScopes: true})
	r.StartSweeper(ctx)
	log.Printf("[sessionwatch] source wired (agentstatus/blockclose/sessionschanged/agentrun), sweeper started")
}

// handleAgentRunEvent maps headless agentrun state pushes onto the watch
// surface. Runs are tracked under the pseudo block id "run:<runId>" so watch
// matching keeps working without a real block: queued/sending/streaming
// normalize to working, error stays error, and the rest normalize to idle.
// The first report only seeds the baseline (a run's birth is not a
// transition); every later real state change fans out as WatchEventState.
func (r *Registry) handleAgentRunEvent(ev *wps.WaveEvent) {
	var snap agentrun.RunSnapshot
	switch data := ev.Data.(type) {
	case agentrun.RunSnapshot:
		snap = data
	case *agentrun.RunSnapshot:
		if data == nil {
			return
		}
		snap = *data
	default:
		return
	}
	if snap.RunID == "" {
		return
	}
	state := headlessWatchState(snap.State)
	key := "run:" + snap.RunID
	r.mu.Lock()
	last, seen := r.lastState[key]
	r.lastState[key] = state
	if snap.State == agentrun.StateClosed {
		// Terminal: nothing more can arrive for this run; drop the baseline.
		delete(r.lastState, key)
	}
	r.mu.Unlock()
	if !seen || last == state {
		return
	}
	r.dispatchEvent(&wshrpc.SessionWatchEvent{
		Kind:         WatchEventState,
		SessionId:    snap.SessionID,
		BlockId:      key,
		Provider:     snap.Source,
		From:         last,
		To:           state,
		OccurredAtMs: NowFn(),
	}, nil)
}

// headlessWatchState normalizes a run state to the canonical watch vocabulary.
func headlessWatchState(s agentrun.RunState) string {
	switch s {
	case agentrun.StateQueued, agentrun.StateSending, agentrun.StateStreaming:
		return agentstatus.StateWorking
	case agentrun.StateError:
		return agentstatus.StateError
	default:
		return agentstatus.StateIdle
	}
}

// handleAgentStatusEvent derives state transitions (the same truth source
// `session live` merges: canonical state + freshness) and first reports.
func (r *Registry) handleAgentStatusEvent(ev *wps.WaveEvent) {
	st, ok := ev.Data.(*agentstatus.AgentStatus)
	if !ok || st == nil || st.BlockId == "" {
		return
	}
	now := NowFn()
	// Stale reports (hook decay) must not fire transitions — the replysignal
	// lesson: a late/decayed report is not a real edge.
	if st.ExpiresAt > 0 && now >= st.ExpiresAt {
		return
	}
	state := agentstatus.NormalizeState(st.State)
	if state == "" || state == agentstatus.StateUnknown || state == agentstatus.StateStale || state == agentstatus.StateRelease {
		return
	}

	r.mu.Lock()
	last, seen := r.lastState[st.BlockId]
	r.lastState[st.BlockId] = state
	r.mu.Unlock()

	if !seen {
		r.maybeFirstReport(st)
		return
	}
	if last == state {
		return
	}
	from := agentstatus.NormalizeState(st.PrevState)
	if from == "" || from == state {
		from = last
	}
	r.dispatchEvent(&wshrpc.SessionWatchEvent{
		Kind:         WatchEventState,
		SessionId:    st.SessionId,
		BlockId:      st.BlockId,
		Provider:     st.Provider,
		From:         from,
		To:           state,
		OccurredAtMs: now,
	}, nil)
}

// maybeFirstReport emits session-created for an unseen block/session pair.
// The agent-dispatch startup gate (SourceGate) is a transport state, not a
// session birth — it must not count.
func (r *Registry) maybeFirstReport(st *agentstatus.AgentStatus) {
	if st.Source == agentstatus.SourceGate {
		return
	}
	key := st.BlockId
	if st.SessionId != "" {
		key = st.BlockId + "\x00" + st.SessionId
	}
	r.mu.Lock()
	if r.seenSession[key] {
		r.mu.Unlock()
		return
	}
	r.seenSession[key] = true
	r.mu.Unlock()
	r.dispatchEvent(&wshrpc.SessionWatchEvent{
		Kind:         WatchEventSessionCreated,
		SessionId:    st.SessionId,
		BlockId:      st.BlockId,
		Provider:     st.Provider,
		OccurredAtMs: NowFn(),
	}, nil)
}

// handleBlockCloseEvent does double duty: it recycles watches whose owner (or
// notify target) block was closed — the fastest death path — and delivers
// block-closed events for watched sessions.
func (r *Registry) handleBlockCloseEvent(ev *wps.WaveEvent) {
	blockId, ok := ev.Data.(string)
	if !ok || blockId == "" {
		return
	}
	r.mu.Lock()
	owners := make([]*Watch, 0, 2)
	watchers := make([]*Watch, 0, 4)
	for _, w := range r.watches {
		if w.state != WatchStateActive {
			continue
		}
		if w.owner == blockId || w.notify == blockId {
			owners = append(owners, w)
			continue
		}
		if w.wants(WatchEventBlockClosed) {
			watchers = append(watchers, w)
		}
	}
	delete(r.lastState, blockId)
	// The block is gone: also drop its seenSession first-report markers so
	// the map cannot grow unboundedly and a re-created block+session pair is
	// reported as a new session again (deleting during range is safe in Go).
	prefix := blockId + "\x00"
	for k := range r.seenSession {
		if k == blockId || strings.HasPrefix(k, prefix) {
			delete(r.seenSession, k)
		}
	}
	r.mu.Unlock()

	for _, w := range owners {
		if w.terminate(WatchStateOwnerGone) {
			log.Printf("[sessionwatch] recycle block-close %s owner=%s", w.id, w.owner)
		}
	}
	if len(watchers) == 0 {
		return
	}
	r.dispatchEvent(&wshrpc.SessionWatchEvent{
		Kind:         WatchEventBlockClosed,
		BlockId:      blockId,
		OccurredAtMs: NowFn(),
	}, func(w *Watch) bool {
		return w.matchesSession(&wshrpc.SessionWatchEvent{BlockId: blockId})
	})
}

// dispatchEvent fans one event out to every active matching watch. An extra
// per-watch predicate (used for cheap session filtering on block-closed)
// runs under the registry lock.
func (r *Registry) dispatchEvent(ev *wshrpc.SessionWatchEvent, extra func(*Watch) bool) {
	ev.EventId = r.seq.Add(1)
	if ev.OccurredAtMs == 0 {
		ev.OccurredAtMs = NowFn()
	}
	r.recordRingLocked(ev)

	r.mu.Lock()
	targets := make([]*Watch, 0, 4)
	for _, w := range r.watches {
		if w.state != WatchStateActive || !w.wants(ev.Kind) {
			continue
		}
		if !w.matchesSession(ev) {
			continue
		}
		// Self-wake guard: a patrol agent subscribing to "all state" must not be
		// woken by its own transitions (N-1211). --include-self opts back in.
		if w.isSelfEvent(ev) {
			continue
		}
		if extra != nil && !extra(w) {
			continue
		}
		targets = append(targets, w)
	}
	r.mu.Unlock()
	for _, w := range targets {
		w.enqueue(ev)
	}
}

// recordRingLocked appends to the per-kind ring buffer (P1 --since-seq
// foundation; P0 keeps it so LastSeq and gap accounting stay honest).
func (r *Registry) recordRingLocked(ev *wshrpc.SessionWatchEvent) {
	r.mu.Lock()
	defer r.mu.Unlock()
	ring := append(r.ring[ev.Kind], ev)
	if len(ring) > RingCap {
		ring = ring[len(ring)-RingCap:]
	}
	r.ring[ev.Kind] = ring
}
