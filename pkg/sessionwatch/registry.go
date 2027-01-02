// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sessionwatch

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// NowFn is the clock seam (ms). Tests swap it to drive leases/debounce
// without sleeping; production uses wall clock.
var NowFn = func() int64 { return time.Now().UnixMilli() }

// registrySingleton is the process-level registry. Created lazily by Init.
var registrySingleton *Registry

// Registry is the process-level subscription registry. All exported methods
// are safe for concurrent use.
type Registry struct {
	mu      sync.Mutex
	watches map[string]*Watch
	// lastState tracks the last canonical agentstatus state per block so only
	// transitions produce events (same truth source as `session live`).
	lastState map[string]string
	// seenSession tracks first reports for session-created.
	seenSession map[string]bool
	// seq is the global monotonic eventId.
	seq atomic.Int64
	// ring keeps the last RingCap events per kind (P1 replay foundation).
	ring map[string][]*wshrpc.SessionWatchEvent
	// ownerLimiters enforces the per-owner wake-up budget.
	ownerLimiters map[string]*limiter
	globalLimiter *limiter

	notifyFn        atomic.Value // NotifyFn
	sourceRunningFn atomic.Value // SourceRunningFn

	// debounceMs and sweepIntervalMs are instance-level so tests can shrink
	// them without racing the package-level defaults.
	debounceMs     int64
	sweepInterval  time.Duration
	stopSweeperCh  chan struct{}
	sweeperStarted bool
}

// NewRegistry builds an empty registry with production defaults.
func NewRegistry() *Registry {
	return &Registry{
		watches:       make(map[string]*Watch),
		lastState:     make(map[string]string),
		seenSession:   make(map[string]bool),
		ring:          make(map[string][]*wshrpc.SessionWatchEvent),
		ownerLimiters: make(map[string]*limiter),
		globalLimiter: newLimiter(10, 60_000), // global 10 wake-ups / minute
		debounceMs:    DefaultDebounceMs,
		sweepInterval: 60 * time.Second,
	}
}

// GetRegistry returns the process singleton, creating it on first use.
func GetRegistry() *Registry {
	mu := getInitMu()
	mu.Lock()
	defer mu.Unlock()
	if registrySingleton == nil {
		registrySingleton = NewRegistry()
	}
	return registrySingleton
}

var initMu sync.Mutex

func getInitMu() *sync.Mutex { return &initMu }

// SetNotifyFn installs the wake-up delivery seam (wshserver wires this to
// AgentSendCommand{Async:true}). Without it, deliveries are counted as
// failures instead of panicking.
func (r *Registry) SetNotifyFn(fn NotifyFn) {
	r.notifyFn.Store(fn)
}

// SetSourceRunningFn installs the block-controller liveness seam.
func (r *Registry) SetSourceRunningFn(fn SourceRunningFn) {
	r.sourceRunningFn.Store(fn)
}

// getNotifyFn reads the delivery seam without touching r.mu (lock order:
// readers may already hold a watch lock).
func (r *Registry) getNotifyFn() NotifyFn {
	if v := r.notifyFn.Load(); v != nil {
		if fn, ok := v.(NotifyFn); ok {
			return fn
		}
	}
	return nil
}

// blockRunning reports whether the target block's controller is confirmed
// running (fail-open when no seam is installed).
func (r *Registry) blockRunning(blockId string) bool {
	if v := r.sourceRunningFn.Load(); v != nil {
		if fn, ok := v.(SourceRunningFn); ok && fn != nil {
			return fn(blockId)
		}
	}
	return true
}

// normalizeEvents sorts/dedupes the requested event kinds, defaulting to
// ["state"] and rejecting unknown kinds.
func normalizeEvents(events []string) ([]string, error) {
	if len(events) == 0 {
		return []string{WatchEventState}, nil
	}
	seen := make(map[string]bool, len(events))
	out := make([]string, 0, len(events))
	for _, raw := range events {
		kind := strings.TrimSpace(raw)
		if kind == "" {
			continue
		}
		if !isKnownEventKind(kind) {
			return nil, fmt.Errorf("E_USAGE: unknown watch event %q (want %s)", kind, strings.Join(AllEventKinds, ", "))
		}
		if seen[kind] {
			continue
		}
		seen[kind] = true
		out = append(out, kind)
	}
	if len(out) == 0 {
		return []string{WatchEventState}, nil
	}
	sort.Strings(out)
	return out, nil
}

func isKnownEventKind(kind string) bool {
	for _, k := range AllEventKinds {
		if k == kind {
			return true
		}
	}
	return false
}

func normalizeSessions(sessionIds []string) []string {
	seen := make(map[string]bool, len(sessionIds))
	out := make([]string, 0, len(sessionIds))
	for _, raw := range sessionIds {
		id := strings.TrimSpace(raw)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	sort.Strings(out)
	return out
}

// watchIdempotencyKey is hash(owner + notify + normalized filter set): the
// patrol pattern re-subscribes every cycle and must get the same watch back.
// includeSelf participates in the key so "default (skip self)" and
// "--include-self" are two distinct watches (opting back in must not silently
// return the filtering watch, and vice versa).
func watchIdempotencyKey(owner, notify string, events, sessions []string, includeSelf bool) string {
	h := sha256.New()
	fmt.Fprintf(h, "owner=%s\x00notify=%s\x00events=%s\x00sessions=%s\x00self=%t",
		owner, notify, strings.Join(events, ","), strings.Join(sessions, ","), includeSelf)
	return hex.EncodeToString(h.Sum(nil))[:16]
}

func (r *Registry) findByIdemKey(key string) *Watch {
	for _, w := range r.watches {
		if w.idemKey == key && w.state == WatchStateActive {
			return w
		}
	}
	return nil
}

func (r *Registry) countByOwnerLocked(owner string) int {
	n := 0
	for _, w := range r.watches {
		if w.state == WatchStateActive && w.owner == owner {
			n++
		}
	}
	return n
}

// Subscribe registers (or idempotently re-finds) a watch.
//
// Same owner + notify + normalized filter set returns the same watchId with
// Created=false and renews the lease (patrol rebuilds are free).
func (r *Registry) Subscribe(req wshrpc.SessionWatchRequest) (*wshrpc.SessionWatchResult, error) {
	owner := strings.TrimSpace(req.OwnerBlockId)
	if owner == "" {
		return nil, fmt.Errorf("E_USAGE: owner block is required")
	}
	notify := strings.TrimSpace(req.NotifyBlockId)
	if notify == "" {
		notify = owner
	}
	events, err := normalizeEvents(req.Events)
	if err != nil {
		return nil, err
	}
	sessions := normalizeSessions(req.SessionIds)
	leaseMs := req.LeaseMs
	if leaseMs <= 0 {
		leaseMs = DefaultLeaseMs
	}
	if leaseMs < MinLeaseMs {
		leaseMs = MinLeaseMs
	}
	if leaseMs > MaxLeaseMs {
		leaseMs = MaxLeaseMs
	}
	key := watchIdempotencyKey(owner, notify, events, sessions, req.IncludeSelf)

	r.mu.Lock()
	if existing := r.findByIdemKey(key); existing != nil {
		existing.setLeaseDeadline(NowFn() + int64(leaseMs))
		res := &wshrpc.SessionWatchResult{
			WatchId:         existing.id,
			Created:         false,
			LeaseDeadlineMs: existing.getLeaseDeadline(),
			LastSeq:         r.seq.Load(),
		}
		r.mu.Unlock()
		return res, nil
	}
	if r.countByOwnerLocked(owner) >= MaxWatchesPerOwner {
		r.mu.Unlock()
		return nil, fmt.Errorf("E_LIMIT: owner %q already holds the maximum %d watches", owner, MaxWatchesPerOwner)
	}
	activeCount := 0
	for _, w := range r.watches {
		if w.state == WatchStateActive {
			activeCount++
		}
	}
	if activeCount >= MaxWatchesGlobal {
		r.mu.Unlock()
		return nil, fmt.Errorf("E_LIMIT: registry already holds the maximum %d watches", MaxWatchesGlobal)
	}
	now := NowFn()
	w := newWatch(r, generateWatchId(key, now), owner, notify, events, sessions, req.IncludeSelf, leaseMs, now)
	r.watches[w.id] = w
	r.mu.Unlock()

	w.start()
	log.Printf("[sessionwatch] subscribe %s owner=%s notify=%s events=%s sessions=%d lease=%dms includeSelf=%t",
		w.id, owner, notify, strings.Join(events, ","), len(sessions), leaseMs, req.IncludeSelf)

	return &wshrpc.SessionWatchResult{
		WatchId:         w.id,
		Created:         true,
		LeaseDeadlineMs: w.getLeaseDeadline(),
		LastSeq:         r.seq.Load(),
	}, nil
}

var watchIdCounter atomic.Int64

func generateWatchId(key string, now int64) string {
	watchIdCounter.Add(1)
	h := sha256.Sum256([]byte(fmt.Sprintf("%s:%d:%d", key, now, watchIdCounter.Load())))
	return "sw_" + hex.EncodeToString(h[:4])
}

// Cancel removes one watch (idempotent: unknown/terminal ids return ok with
// Reason="already-cancelled", never an error).
func (r *Registry) Cancel(watchId string) *wshrpc.SessionWatchCancelResult {
	id := strings.TrimSpace(watchId)
	if id == "" {
		return &wshrpc.SessionWatchCancelResult{Reason: "not-found"}
	}
	r.mu.Lock()
	w := r.watches[id]
	if w == nil {
		r.mu.Unlock()
		return &wshrpc.SessionWatchCancelResult{Reason: "already-cancelled"}
	}
	if w.state != WatchStateActive {
		state := w.state
		r.mu.Unlock()
		return &wshrpc.SessionWatchCancelResult{Reason: "already-cancelled", State: state}
	}
	r.mu.Unlock()

	recycled := w.terminate(WatchStateCancelled)
	if recycled {
		return &wshrpc.SessionWatchCancelResult{Cancelled: true}
	}
	return &wshrpc.SessionWatchCancelResult{Reason: "already-cancelled"}
}

// CancelAll removes every active watch owned by owner and reports the count.
func (r *Registry) CancelAll(owner string) *wshrpc.SessionWatchCancelResult {
	owner = strings.TrimSpace(owner)
	if owner == "" {
		return &wshrpc.SessionWatchCancelResult{Reason: "not-found"}
	}
	r.mu.Lock()
	targets := make([]*Watch, 0, 4)
	for _, w := range r.watches {
		if w.state == WatchStateActive && w.owner == owner {
			targets = append(targets, w)
		}
	}
	r.mu.Unlock()
	count := 0
	for _, w := range targets {
		if w.terminate(WatchStateCancelled) {
			count++
		}
	}
	if count == 0 {
		return &wshrpc.SessionWatchCancelResult{Reason: "already-cancelled"}
	}
	return &wshrpc.SessionWatchCancelResult{Cancelled: true, Count: count}
}

// Renew explicitly extends a watch lease.
func (r *Registry) Renew(watchId string, leaseMs int) (*wshrpc.SessionWatchRenewResult, error) {
	id := strings.TrimSpace(watchId)
	r.mu.Lock()
	w := r.watches[id]
	r.mu.Unlock()
	if w == nil || w.state != WatchStateActive {
		return &wshrpc.SessionWatchRenewResult{Reason: "already-cancelled"}, nil
	}
	if leaseMs <= 0 {
		leaseMs = DefaultLeaseMs
	}
	if leaseMs < MinLeaseMs {
		leaseMs = MinLeaseMs
	}
	if leaseMs > MaxLeaseMs {
		leaseMs = MaxLeaseMs
	}
	deadline := NowFn() + int64(leaseMs)
	w.setLeaseDeadline(deadline)
	return &wshrpc.SessionWatchRenewResult{Renewed: true, LeaseDeadlineMs: deadline}, nil
}

// List reports watches (all when owner is empty). Terminal watches are hidden.
func (r *Registry) List(owner string) *wshrpc.SessionWatchListResult {
	owner = strings.TrimSpace(owner)
	now := NowFn()
	r.mu.Lock()
	infos := make([]wshrpc.SessionWatchInfo, 0, len(r.watches))
	for _, w := range r.watches {
		if w.state != WatchStateActive {
			continue
		}
		if owner != "" && w.owner != owner {
			continue
		}
		infos = append(infos, w.info(now))
	}
	r.mu.Unlock()
	sort.Slice(infos, func(i, j int) bool { return infos[i].WatchId < infos[j].WatchId })
	return &wshrpc.SessionWatchListResult{Watches: infos}
}

// sweepOnce expires watches whose lease ran out. Exported for tests and the
// sweeper goroutine.
func (r *Registry) sweepOnce() int {
	now := NowFn()
	r.mu.Lock()
	expired := make([]*Watch, 0, 4)
	for _, w := range r.watches {
		if w.state == WatchStateActive && now >= w.getLeaseDeadline() {
			expired = append(expired, w)
		}
	}
	r.mu.Unlock()
	count := 0
	for _, w := range expired {
		if w.terminate(WatchStateExpired) {
			count++
			log.Printf("[sessionwatch] expire %s owner=%s", w.id, w.owner)
		}
	}
	return count
}

// StartSweeper runs the TTL scanner until ctx is done. Idempotent.
func (r *Registry) StartSweeper(ctx context.Context) {
	r.mu.Lock()
	if r.sweeperStarted {
		r.mu.Unlock()
		return
	}
	r.sweeperStarted = true
	interval := r.sweepInterval
	r.stopSweeperCh = make(chan struct{})
	// Capture the channel in a local so the goroutine never re-reads the
	// field (an unlocked read racing Shutdown's locked write) and keeps
	// listening on the exact channel Shutdown closes even after the field
	// is nil'ed — a `<-nil` case would never fire and leak the goroutine.
	stopCh := r.stopSweeperCh
	r.mu.Unlock()
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-stopCh:
				return
			case <-ticker.C:
				r.sweepOnce()
			}
		}
	}()
}

// Shutdown terminates every active watch and stops the sweeper. Intended for
// test teardown (workers must stop before a test swaps NowFn) and process
// shutdown; idempotent.
func (r *Registry) Shutdown() {
	r.mu.Lock()
	targets := make([]*Watch, 0, len(r.watches))
	for _, w := range r.watches {
		if w.state == WatchStateActive {
			targets = append(targets, w)
		}
	}
	stop := r.stopSweeperCh
	r.stopSweeperCh = nil
	r.sweeperStarted = false
	r.watches = make(map[string]*Watch)
	r.mu.Unlock()
	for _, w := range targets {
		w.terminate(WatchStateCancelled)
	}
	if stop != nil {
		close(stop)
	}
}

// setDebounceMsForTest shrinks the coalescing window (tests only).
func (r *Registry) setDebounceMsForTest(ms int64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.debounceMs = ms
}
