// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sessionwatch

import (
	"context"
	"fmt"
	"log"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// pending is one debounce slot: events for the same session inside the window
// collapse into the latest edge.
type pending struct {
	firstAtMs int64
	latest    *wshrpc.SessionWatchEvent
}

// Watch is one subscription. A single worker goroutine serializes delivery
// (per-watch ordering), coalesces edges, enforces the wake-up budgets and
// keeps the delivery-health accounting.
type Watch struct {
	registry *Registry
	id       string
	idemKey  string
	owner    string
	notify   string
	events   map[string]bool
	// sessions is the positive --session selector set; empty means every
	// session not hit by excludedSessions (a '!'-prefixed selector excludes).
	sessions         map[string]bool
	excludedSessions map[string]bool
	// includeSelf delivers events produced by the notify block itself.
	// Immutable after construction (part of the idempotency key).
	includeSelf bool

	mu               sync.Mutex
	state            string
	terminalAtMs     int64
	leaseDeadlineMs  int64
	stats            wshrpc.SessionWatchStats
	queue            []*wshrpc.SessionWatchEvent
	wake             chan struct{}
	ready            []*wshrpc.SessionWatchEvent
	pending          map[string]*pending
	consecutiveFails int
	inWorker         bool
	stopCh           chan struct{}
	workerDone       chan struct{}
}

func newWatch(r *Registry, id, owner, notify string, events, sessions []string, includeSelf bool, leaseMs int, now int64) *Watch {
	evSet := make(map[string]bool, len(events))
	for _, e := range events {
		evSet[e] = true
	}
	// Session selectors keep the '!' prefix in the request (and therefore in
	// the idempotency key); only the watch splits them into include / exclude
	// sets: `--session !block` = everything except that block (INBOX #13 ②,
	// the dual-subscribe pattern).
	sessSet := make(map[string]bool, len(sessions))
	exclSet := make(map[string]bool, len(sessions))
	for _, s := range sessions {
		if id, ok := strings.CutPrefix(s, "!"); ok {
			if id != "" {
				exclSet[id] = true
			}
			continue
		}
		sessSet[s] = true
	}
	return &Watch{
		registry:         r,
		id:               id,
		idemKey:          watchIdempotencyKey(owner, notify, events, sessions, includeSelf),
		owner:            owner,
		notify:           notify,
		includeSelf:      includeSelf,
		events:           evSet,
		sessions:         sessSet,
		excludedSessions: exclSet,
		state:            WatchStateActive,
		leaseDeadlineMs:  now + int64(leaseMs),
		wake:             make(chan struct{}, 1),
		pending:          make(map[string]*pending),
		stopCh:           make(chan struct{}),
		workerDone:       make(chan struct{}),
	}
}

func (w *Watch) wants(kind string) bool { return w.events[kind] }

// matchesSession applies the --session selector: empty means every session;
// otherwise any of sessionKey / sessionId / blockId may match. A '!'-prefixed
// selector excludes: the exclude set is checked first, so negation wins over
// a positive match on the same id.
func (w *Watch) matchesSession(ev *wshrpc.SessionWatchEvent) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	if len(w.excludedSessions) > 0 {
		if ev.SessionKey != "" && w.excludedSessions[ev.SessionKey] {
			return false
		}
		if ev.SessionId != "" && w.excludedSessions[ev.SessionId] {
			return false
		}
		if ev.BlockId != "" && w.excludedSessions[ev.BlockId] {
			return false
		}
	}
	if len(w.sessions) == 0 {
		return true
	}
	if ev.SessionKey != "" && w.sessions[ev.SessionKey] {
		return true
	}
	if ev.SessionId != "" && w.sessions[ev.SessionId] {
		return true
	}
	if ev.BlockId != "" && w.sessions[ev.BlockId] {
		return true
	}
	return false
}

// isSelfEvent reports whether the event was produced by this watch's own
// notify block, i.e. the subscriber woke itself up. A patrol agent subscribes
// to "all state" and its own working->idle edge would otherwise re-wake it
// forever (the only current brake is the 5/min owner limiter). Default is to
// skip such events; --include-self opts back in (N-1211).
//
// includeSelf and notify are immutable after construction, so no watch lock is
// needed (and taking it here would nest registry.mu -> watch.mu deeper than
// necessary during fan-out).
func (w *Watch) isSelfEvent(ev *wshrpc.SessionWatchEvent) bool {
	if w.includeSelf || w.notify == "" || ev.BlockId == "" {
		return false
	}
	return ev.BlockId == w.notify
}

func (w *Watch) getLeaseDeadline() int64 {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.leaseDeadlineMs
}

func (w *Watch) setLeaseDeadline(deadline int64) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if deadline > w.leaseDeadlineMs {
		w.leaseDeadlineMs = deadline
	}
}

func (w *Watch) info(now int64) wshrpc.SessionWatchInfo {
	w.mu.Lock()
	defer w.mu.Unlock()
	remain := w.leaseDeadlineMs - now
	if remain < 0 {
		remain = 0
	}
	events := make([]string, 0, len(w.events))
	for kind := range w.events {
		events = append(events, kind)
	}
	sort.Strings(events)
	return wshrpc.SessionWatchInfo{
		WatchId:         w.id,
		OwnerBlockId:    w.owner,
		NotifyBlockId:   w.notify,
		Events:          events,
		State:           w.state,
		LeaseDeadlineMs: w.leaseDeadlineMs,
		LeaseRemainMs:   remain,
		Stats:           w.stats,
	}
}

// enqueue hands one event to the worker. The queue is a slice under the watch
// lock (never a channel: a blocking receive while holding the lock would race
// the worker's select). Overflow drops the oldest same-session events until
// the queue, the synthetic gap event and the incoming event all fit inside
// WatchQueueCap (the overflow path is net non-positive on queue length) —
// backpressure must never be silent and must never grow the queue.
func (w *Watch) enqueue(ev *wshrpc.SessionWatchEvent) {
	w.mu.Lock()
	if w.state != WatchStateActive {
		w.mu.Unlock()
		return
	}
	if len(w.queue)+1 >= WatchQueueCap {
		for len(w.queue)+2 > WatchQueueCap {
			w.dropOldestLocked(ev)
		}
		w.queue = append(w.queue, w.registry.newGapEvent(ev, "queue-overflow"))
	}
	w.queue = append(w.queue, ev)
	w.mu.Unlock()
	select {
	case w.wake <- struct{}{}:
	default:
	}
}

// dropOldestLocked removes one queued event, preferring the oldest event of
// the same session as the incoming one. Must be called with w.mu held and the
// queue non-empty.
func (w *Watch) dropOldestLocked(incoming *wshrpc.SessionWatchEvent) {
	victim := -1
	for i, v := range w.queue {
		if sessionKeyOf(v) == sessionKeyOf(incoming) {
			victim = i
			break
		}
	}
	if victim < 0 {
		victim = 0
	}
	w.queue = append(w.queue[:victim], w.queue[victim+1:]...)
	w.stats.Dropped++
}

// drainQueue takes every buffered event out for the worker to fold.
func (w *Watch) drainQueue() []*wshrpc.SessionWatchEvent {
	w.mu.Lock()
	defer w.mu.Unlock()
	q := w.queue
	w.queue = nil
	return q
}

// sessionKeyOf is the debounce/coalescing bucket key for one event.
func sessionKeyOf(ev *wshrpc.SessionWatchEvent) string {
	if ev.SessionKey != "" {
		return ev.SessionKey
	}
	if ev.SessionId != "" {
		return ev.SessionId
	}
	return ev.BlockId
}

func (w *Watch) start() {
	go w.run()
}

// terminate moves the watch to a terminal state and stops its worker. It
// returns true only for the caller that actually performed the transition
// (idempotent callers get false).
func (w *Watch) terminate(state string) bool {
	w.mu.Lock()
	if w.state != WatchStateActive {
		w.mu.Unlock()
		return false
	}
	w.state = state
	w.terminalAtMs = NowFn()
	inWorker := w.inWorker
	close(w.stopCh)
	w.mu.Unlock()
	if !inWorker {
		<-w.workerDone
	}
	w.registry.pruneAfterTerminate(w)
	return true
}

// run is the per-watch delivery worker.
func (w *Watch) run() {
	w.mu.Lock()
	w.inWorker = true
	w.mu.Unlock()
	defer func() {
		w.mu.Lock()
		w.inWorker = false
		w.mu.Unlock()
		close(w.workerDone)
	}()

	ticker := time.NewTicker(25 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-w.stopCh:
			return
		case <-w.wake:
		case <-ticker.C:
		}
		for _, ev := range w.drainQueue() {
			w.accept(ev)
		}
		w.flush()
	}
}

var urgentTargetStates = map[string]bool{
	"blocked":      true,
	"error":        true,
	"rate-limited": true,
}

// accept folds one incoming event into the debounce buffer (or the ready
// batch for urgent edges).
func (w *Watch) accept(ev *wshrpc.SessionWatchEvent) {
	now := NowFn()
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.state != WatchStateActive {
		return
	}
	// Only state transitions are debounced: block-closed, session-created and
	// gap events are single edges with no coalescing to do, and closing a
	// block should never wait behind a window.
	if ev.Kind != WatchEventState || urgentTargetStates[ev.To] {
		w.ready = append(w.ready, ev)
		return
	}
	key := sessionKeyOf(ev)
	if p := w.pending[key]; p != nil && now-p.firstAtMs < w.registry.debounceMs {
		p.latest = ev
		w.stats.Coalesced++
		return
	}
	w.pending[key] = &pending{firstAtMs: now, latest: ev}
}

// flush moves due debounce slots into the ready batch, then delivers.
func (w *Watch) flush() {
	now := NowFn()
	w.mu.Lock()
	for key, p := range w.pending {
		if now-p.firstAtMs >= w.registry.debounceMs {
			w.ready = append(w.ready, p.latest)
			delete(w.pending, key)
		}
	}
	w.mu.Unlock()
	w.deliverReady()
}

// deliverReady delivers ready batches (≤ NotifyBatchCap per wake-up) subject
// to the global/per-owner wake-up budget. Rate-limited batches wait instead of
// being dropped.
func (w *Watch) deliverReady() {
	// Resolve the per-owner budget before taking the watch lock (lock order:
	// registry -> watch, never the reverse).
	ownerLim := w.registry.getOwnerLimiter(w.owner)
	for {
		w.mu.Lock()
		if w.state != WatchStateActive || len(w.ready) == 0 {
			w.mu.Unlock()
			return
		}
		now := NowFn()
		if !w.registry.globalLimiter.allow(now) || !ownerLim.allow(now) {
			w.stats.Throttled = true
			w.mu.Unlock()
			// Wait for the budget to free up (never drop).
			select {
			case <-w.stopCh:
				return
			case <-time.After(100 * time.Millisecond):
			}
			continue
		}
		n := len(w.ready)
		if n > NotifyBatchCap {
			n = NotifyBatchCap
		}
		batch := make([]*wshrpc.SessionWatchEvent, n)
		copy(batch, w.ready[:n])
		w.ready = w.ready[n:]
		notifyBlock := w.notify
		w.mu.Unlock()
		notifyFn := w.registry.getNotifyFn()

		text := w.formatMessage(batch)
		var err error
		if notifyFn == nil {
			err = fmt.Errorf("E_INTERNAL: notify function not wired")
		} else {
			err = notifyFn(context.Background(), notifyBlock, text)
		}
		deliveredAt := NowFn()
		w.mu.Lock()
		if err != nil {
			w.stats.NotifyFailures++
			w.stats.LastError = err.Error()
			w.consecutiveFails++
			fails := w.consecutiveFails
			running := w.registry.blockRunning(notifyBlock)
			if fails >= NotifyFailureRecycle && !running {
				w.state = WatchStateOwnerGone
				w.terminalAtMs = deliveredAt
				close(w.stopCh)
				w.mu.Unlock()
				log.Printf("[sessionwatch] recycle owner-dead %s notify=%s fails=%d", w.id, notifyBlock, fails)
				// The worker exits on the closed stopCh; prune happens on the
				// next sweep.
				w.registry.pruneAfterTerminate(w)
				return
			}
			w.mu.Unlock()
			log.Printf("[sessionwatch] notify %s failed (fails=%d): %v", w.id, fails, err)
			// Retry the same batch after a short backoff.
			select {
			case <-w.stopCh:
				return
			case <-time.After(500 * time.Millisecond):
			}
			w.mu.Lock()
			w.ready = append(batch, w.ready...)
			w.mu.Unlock()
			return
		}
		w.stats.Delivered += int64(len(batch))
		w.stats.LastDeliveredAt = deliveredAt
		// Track the highest delivered event id so a watchdog can tell which
		// wake-up actually landed (and reconcile against a gap / at-least-once).
		for _, ev := range batch {
			if ev != nil && ev.EventId > w.stats.LastEid {
				w.stats.LastEid = ev.EventId
			}
		}
		w.stats.LastError = ""
		w.consecutiveFails = 0
		// A successful delivery proves the owner is alive and listening:
		// implicit lease renewal for one default cycle.
		if implicit := deliveredAt + DefaultLeaseMs; implicit > w.leaseDeadlineMs {
			w.leaseDeadlineMs = implicit
		}
		w.mu.Unlock()
	}
}

// formatMessage renders one wake-up message: one machine-parseable line per
// event, each line carrying the watch id and event id.
func (w *Watch) formatMessage(batch []*wshrpc.SessionWatchEvent) string {
	lines := make([]string, 0, len(batch))
	for _, ev := range batch {
		lines = append(lines, formatEventLine(w.id, ev))
	}
	return strings.Join(lines, "\n")
}

func formatEventLine(wid string, ev *wshrpc.SessionWatchEvent) string {
	var b strings.Builder
	fmt.Fprintf(&b, "[sessionwatch wid=%s eid=%d] %s", wid, ev.EventId, ev.Kind)
	label := sanitizeLine(sessionLabelOf(ev))
	switch ev.Kind {
	case WatchEventState:
		b.WriteString(" ")
		b.WriteString(label)
		fmt.Fprintf(&b, " %s→%s", ev.From, ev.To)
		if ev.Provider != "" {
			fmt.Fprintf(&b, " provider=%s", sanitizeLine(ev.Provider))
		}
		if ev.Title != "" {
			fmt.Fprintf(&b, " %q", sanitizeLine(ev.Title))
		}
	case WatchEventBlockClosed:
		if ev.BlockId != "" {
			b.WriteString(" ")
			b.WriteString(sanitizeLine(ev.BlockId))
		}
	case WatchEventSessionCreated:
		b.WriteString(" ")
		b.WriteString(label)
		if ev.Provider != "" {
			fmt.Fprintf(&b, " provider=%s", sanitizeLine(ev.Provider))
		}
	case WatchEventGap:
		b.WriteString(" reconcile with `session live`")
		if ev.Title != "" {
			fmt.Fprintf(&b, " (%s)", sanitizeLine(ev.Title))
		}
	}
	return b.String()
}

func sessionLabelOf(ev *wshrpc.SessionWatchEvent) string {
	if ev.SessionKey != "" {
		return ev.SessionKey
	}
	if ev.SessionId != "" {
		return ev.SessionId
	}
	return ev.BlockId
}

// sanitizeLine keeps one event on one line (a newline in a title must not
// forge a second event line).
func sanitizeLine(s string) string {
	s = strings.ReplaceAll(s, "\r", " ")
	s = strings.ReplaceAll(s, "\n", " ")
	return s
}

// newGapEvent synthesizes one gap hint for a watch.
func (r *Registry) newGapEvent(cause *wshrpc.SessionWatchEvent, reason string) *wshrpc.SessionWatchEvent {
	return &wshrpc.SessionWatchEvent{
		EventId:      r.seq.Add(1),
		Kind:         WatchEventGap,
		SessionKey:   cause.SessionKey,
		SessionId:    cause.SessionId,
		BlockId:      cause.BlockId,
		Title:        reason,
		OccurredAtMs: NowFn(),
	}
}

// pruneAfterTerminate removes terminal watches from the registry once their
// worker has stopped (also called by the sweeper for worker-recycled watches).
func (r *Registry) pruneAfterTerminate(w *Watch) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if current, ok := r.watches[w.id]; ok && current == w {
		delete(r.watches, w.id)
	}
}

// getOwnerLimiter lazily creates the per-owner budget (5 wake-ups / minute).
func (r *Registry) getOwnerLimiter(owner string) *limiter {
	r.mu.Lock()
	defer r.mu.Unlock()
	l := r.ownerLimiters[owner]
	if l == nil {
		l = newLimiter(5, 60_000)
		r.ownerLimiters[owner] = l
	}
	return l
}

// limiter is a sliding-window rate limiter (timestamps in ms).
type limiter struct {
	mu    sync.Mutex
	times []int64
	limit int
	winMs int64
}

func newLimiter(limit int, winMs int64) *limiter {
	return &limiter{limit: limit, winMs: winMs}
}

func (l *limiter) allow(nowMs int64) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	cutoff := nowMs - l.winMs
	kept := l.times[:0]
	for _, t := range l.times {
		if t > cutoff {
			kept = append(kept, t)
		}
	}
	l.times = kept
	if len(l.times) >= l.limit {
		return false
	}
	l.times = append(l.times, nowMs)
	return true
}
