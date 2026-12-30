// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sessionwatch

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/agentstatus"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// fakeNotifier records delivered wake-up messages.
type fakeNotifier struct {
	mu       sync.Mutex
	messages []string
	blocks   []string
	failWith error
}

func (f *fakeNotifier) notify(ctx context.Context, blockId string, text string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.failWith != nil {
		return f.failWith
	}
	f.messages = append(f.messages, text)
	f.blocks = append(f.blocks, blockId)
	return nil
}

func (f *fakeNotifier) count() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.messages)
}

func (f *fakeNotifier) all() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return strings.Join(f.messages, "\n")
}

// fakeClock is the injectable NowFn for lease/debounce tests: it follows real
// time (so the worker's tickers make progress) plus a manual offset for
// fast-forwarding leases without sleeping.
type fakeClock struct {
	mu     sync.Mutex
	offset int64
	start  time.Time
}

func (c *fakeClock) now() int64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.start.UnixMilli() + time.Since(c.start).Milliseconds() + c.offset
}

func (c *fakeClock) advance(ms int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.offset += ms
}

// newTestRegistry builds a registry with a fake clock, a fast debounce and the
// fake notifier installed. The clock seam is a package-level var, so these
// tests must not run in parallel with each other.
func newTestRegistry(t *testing.T, notifier *fakeNotifier) (*Registry, *fakeClock) {
	t.Helper()
	prevNow := NowFn
	clock := &fakeClock{start: time.Now()}
	NowFn = clock.now
	t.Cleanup(func() { NowFn = prevNow })

	r := NewRegistry()
	r.setDebounceMsForTest(30)
	r.SetNotifyFn(notifier.notify)
	// LIFO: workers stop first, then the clock seam is restored.
	t.Cleanup(r.Shutdown)
	return r, clock
}

// waitUntil polls cond until true or the deadline passes.
func waitUntil(t *testing.T, cond func() bool, timeout time.Duration, what string) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %s", what)
}

func pushStatus(r *Registry, blockId, sessionId, provider, state, prevState string) {
	st := &agentstatus.AgentStatus{
		BlockId:   blockId,
		SessionId: sessionId,
		Provider:  provider,
		State:     state,
		PrevState: prevState,
	}
	r.handleAgentStatusEvent(&wps.WaveEvent{Event: wps.Event_AgentStatus, Data: st})
}

// A subscribe -> injected state transition -> notifyFn receives a message
// carrying the event id within the debounce window.
func TestSubscribeThenTransitionNotifiesWithEventId(t *testing.T) {
	notifier := &fakeNotifier{}
	r, clock := newTestRegistry(t, notifier)

	res, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId:  "block-a",
		NotifyBlockId: "block-a",
		Events:        []string{WatchEventState},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Created {
		t.Fatal("first subscribe must report created=true")
	}
	// Seed the last-state baseline (first report is session-created territory,
	// not a state transition).
	pushStatus(r, "block-b", "sess-1", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-b", "sess-1", "pi", agentstatus.StateIdle, agentstatus.StateWorking)
	clock.advance(60)

	waitUntil(t, func() bool { return notifier.count() > 0 }, 2*time.Second, "notify delivery")
	msg := notifier.all()
	if !strings.Contains(msg, "[sessionwatch wid="+res.WatchId+" eid=") {
		t.Fatalf("message missing wid/eid header: %q", msg)
	}
	if !strings.Contains(msg, "state sess-1 working→idle provider=pi") {
		t.Fatalf("message missing transition text: %q", msg)
	}
	if notifier.blocks[0] != "block-a" {
		t.Fatalf("wake-up went to %q, want block-a", notifier.blocks[0])
	}
}

// Same parameters subscribe twice => same watchId, second returns created=false
// and renews the lease.
func TestIdempotentSubscribe(t *testing.T) {
	notifier := &fakeNotifier{}
	r, clock := newTestRegistry(t, notifier)

	req := wshrpc.SessionWatchRequest{
		OwnerBlockId: "owner",
		Events:       []string{WatchEventState, WatchEventBlockClosed},
		SessionIds:   []string{"b", "a"},
	}
	first, err := r.Subscribe(req)
	if err != nil {
		t.Fatal(err)
	}
	if !first.Created {
		t.Fatal("first subscribe must be created")
	}
	firstDeadline := first.LeaseDeadlineMs
	clock.advance(10_000)
	// Reordered selectors normalize to the same idempotency key.
	req.SessionIds = []string{"a", "b"}
	req.Events = []string{WatchEventBlockClosed, WatchEventState}
	second, err := r.Subscribe(req)
	if err != nil {
		t.Fatal(err)
	}
	if second.WatchId != first.WatchId {
		t.Fatalf("idempotent subscribe returned %q, want %q", second.WatchId, first.WatchId)
	}
	if second.Created {
		t.Fatal("second subscribe must report created=false")
	}
	if second.LeaseDeadlineMs <= firstDeadline {
		t.Fatalf("re-subscribe must renew the lease (%d -> %d)", firstDeadline, second.LeaseDeadlineMs)
	}
	if got := len(r.List("").Watches); got != 1 {
		t.Fatalf("registry holds %d watches, want 1", got)
	}
}

// Cancel is idempotent: the second cancel returns already-cancelled, not an
// error, and the watch leaves --list.
func TestCancelIdempotent(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)

	res, err := r.Subscribe(wshrpc.SessionWatchRequest{OwnerBlockId: "owner"})
	if err != nil {
		t.Fatal(err)
	}
	first := r.Cancel(res.WatchId)
	if !first.Cancelled {
		t.Fatalf("first cancel = %+v, want cancelled", first)
	}
	second := r.Cancel(res.WatchId)
	if second.Cancelled || second.Reason != "already-cancelled" {
		t.Fatalf("second cancel = %+v, want already-cancelled", second)
	}
	if got := len(r.List("").Watches); got != 0 {
		t.Fatalf("--list still shows %d watches after cancel", got)
	}
	// Unknown id is also already-cancelled, never an error.
	if third := r.Cancel("sw_doesnotexist"); third.Reason != "already-cancelled" {
		t.Fatalf("unknown-id cancel = %+v", third)
	}
}

// Closing the owner block recycles its watches immediately (fastest death
// path), and a block-closed event still reaches other watchers.
func TestBlockCloseRecyclesOwnerAndNotifiesWatchers(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)

	owner, err := r.Subscribe(wshrpc.SessionWatchRequest{OwnerBlockId: "owner-block"})
	if err != nil {
		t.Fatal(err)
	}
	watcher, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId: "listener",
		Events:       []string{WatchEventBlockClosed},
	})
	if err != nil {
		t.Fatal(err)
	}
	r.handleBlockCloseEvent(&wps.WaveEvent{Event: wps.Event_BlockClose, Data: "owner-block"})

	if got := len(r.List("").Watches); got != 1 {
		t.Fatalf("registry has %d watches after owner close, want 1 (the watcher)", got)
	}
	if r.watches[owner.WatchId] != nil {
		t.Fatal("owner watch was not recycled on block close")
	}
	waitUntil(t, func() bool { return notifier.count() > 0 }, 2*time.Second, "block-closed delivery")
	if !strings.Contains(notifier.all(), "block-closed owner-block") {
		t.Fatalf("watcher did not receive block-closed: %q", notifier.all())
	}
	_ = watcher
}

// Fake clock past the lease => sweep expires and removes the watch.
func TestLeaseExpirySweep(t *testing.T) {
	notifier := &fakeNotifier{}
	r, clock := newTestRegistry(t, notifier)

	res, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId: "owner",
		LeaseMs:      MinLeaseMs,
	})
	if err != nil {
		t.Fatal(err)
	}
	if n := r.sweepOnce(); n != 0 {
		t.Fatalf("sweep expired %d watches before the deadline", n)
	}
	clock.advance(MinLeaseMs + 1)
	if n := r.sweepOnce(); n != 1 {
		t.Fatalf("sweep expired %d watches, want 1", n)
	}
	if got := len(r.List("").Watches); got != 0 {
		t.Fatalf("--list still shows %d watches after expiry", got)
	}
	// A later delivery attempt must not resurrect it.
	pushStatus(r, "block-b", "sess-1", "pi", agentstatus.StateWorking, "")
	time.Sleep(80 * time.Millisecond)
	if notifier.count() != 0 {
		t.Fatalf("expired watch still received %d wake-ups", notifier.count())
	}
	_ = res
}

// Forty sessions each transitioning three times within the debounce window
// must be coalesced/batched: wake-ups stay under the budgets, nothing is
// dropped, and no gap event is synthesized.
func TestFloodCoalescesWithoutDrops(t *testing.T) {
	notifier := &fakeNotifier{}
	r, clock := newTestRegistry(t, notifier)
	// Give the test a clean budget window so the assertion is about coalescing,
	// not about a budget already consumed by earlier tests.
	r.globalLimiter = newLimiter(10, 60_000)
	// Widen the debounce window (30ms by default) so the flood cannot straddle
	// it on a slow machine. If pendings expire mid-flood, their deliveries
	// consume the per-owner budget (5/min), the worker then naps 100ms per
	// retry without draining, and the bounded queue (cap 100) overflows -- on
	// CI that dropped exactly 240-100=140 events. The whole flood still lands
	// inside one window; the advance below fast-forwards past it.
	r.setDebounceMsForTest(30_000)

	res, err := r.Subscribe(wshrpc.SessionWatchRequest{OwnerBlockId: "owner"})
	if err != nil {
		t.Fatal(err)
	}
	// 让 worker 排水后再继续推送：重载机器上 Gosched 不保证 worker 被调度，队列
	// （WatchQueueCap=100）被 280 次推送塞满会溢出丢最旧同会话事件（2026-12-30 全仓
	// go test 重载实测 dropped=12, want 0；隔离 10/10 绿=负载敏感 flaky）。
	// 等队列深度回落到 cap-headroom 不改变 flood 语义：debounce 是假时钟窗口，真实
	// 时间的排水快慢不影响所有事件落在同一（假时钟）窗口内。产品侧有界队列+gap 合成
	// 是设计背压，本包只加固测试。
	waitQueueHeadroom := func(headroom int) {
		deadline := time.Now().Add(5 * time.Second)
		for time.Now().Before(deadline) {
			r.mu.Lock()
			watches := make([]*Watch, 0, len(r.watches))
			for _, w := range r.watches {
				watches = append(watches, w)
			}
			r.mu.Unlock()
			maxDepth := 0
			for _, w := range watches {
				w.mu.Lock()
				if w.state == WatchStateActive && len(w.queue) > maxDepth {
					maxDepth = len(w.queue)
				}
				w.mu.Unlock()
			}
			if maxDepth <= WatchQueueCap-headroom {
				return
			}
			time.Sleep(2 * time.Millisecond)
		}
		t.Fatal("worker did not drain the flood queue below capacity within 5s")
	}
	push := func(blockId, sessionId, state, prevState string) {
		pushStatus(r, blockId, sessionId, "pi", state, prevState)
		waitQueueHeadroom(10)
	}
	for i := 0; i < 40; i++ {
		blockId := fmt.Sprintf("block-%02d", i)
		sessionId := fmt.Sprintf("sess-%02d", i)
		push(blockId, sessionId, agentstatus.StateWorking, "")
	}
	clock.advance(40)
	for i := 0; i < 40; i++ {
		blockId := fmt.Sprintf("block-%02d", i)
		sessionId := fmt.Sprintf("sess-%02d", i)
		for j := 0; j < 3; j++ {
			push(blockId, sessionId, agentstatus.StateIdle, agentstatus.StateWorking)
			push(blockId, sessionId, agentstatus.StateWorking, agentstatus.StateIdle)
		}
	}
	clock.advance(60)
	clock.advance(31_000)
	waitUntil(t, func() bool { return notifier.count() > 0 }, 3*time.Second, "flood delivery")

	info := r.List("").Watches[0]
	if info.Stats.Dropped != 0 {
		t.Fatalf("dropped = %d, want 0", info.Stats.Dropped)
	}
	if info.Stats.Coalesced == 0 {
		t.Fatal("coalesced = 0: debounce never folded the flood")
	}
	// 40 sessions, each coalesced to the latest edge => at most ceil(40/20)=2
	// wake-up messages, far under the global 10/min budget.
	if notifier.count() > 10 {
		t.Fatalf("flood produced %d wake-ups, want <= 10", notifier.count())
	}
	if strings.Contains(notifier.all(), "[sessionwatch wid="+res.WatchId+" eid=0] gap") {
		t.Fatal("flood synthesized a gap event despite dropped=0")
	}
}

// Urgent edges (-> blocked) skip the debounce window and deliver immediately.
func TestUrgentBlockedSkipsDebounce(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)
	// Restore a realistic debounce so the urgent path is what makes delivery
	// immediate; the fake-clock tests above use a tiny window.
	r.setDebounceMsForTest(5000)

	_, err := r.Subscribe(wshrpc.SessionWatchRequest{OwnerBlockId: "owner"})
	if err != nil {
		t.Fatal(err)
	}
	pushStatus(r, "block-b", "sess-1", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-b", "sess-1", "pi", agentstatus.StateBlocked, agentstatus.StateWorking)

	waitUntil(t, func() bool { return notifier.count() > 0 }, 1*time.Second, "urgent delivery")
	if !strings.Contains(notifier.all(), "working→blocked") {
		t.Fatalf("urgent edge not delivered: %q", notifier.all())
	}
}

// A dead notify target after three consecutive failures is recycled early.
func TestOwnerDeadRecycledAfterFailures(t *testing.T) {
	notifier := &fakeNotifier{failWith: fmt.Errorf("E_BLOCK_NOT_FOUND: gone")}
	r, _ := newTestRegistry(t, notifier)
	r.setDebounceMsForTest(1)
	r.SetSourceRunningFn(func(blockId string) bool { return false })

	res, err := r.Subscribe(wshrpc.SessionWatchRequest{OwnerBlockId: "owner", NotifyBlockId: "dead-block"})
	if err != nil {
		t.Fatal(err)
	}
	pushStatus(r, "block-b", "sess-1", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-b", "sess-1", "pi", agentstatus.StateBlocked, agentstatus.StateWorking)

	waitUntil(t, func() bool {
		r.mu.Lock()
		w := r.watches[res.WatchId]
		r.mu.Unlock()
		return w == nil
	}, 5*time.Second, "owner-dead recycle")
}

// Subscribe validation: unknown event kinds and empty owners are rejected.
func TestSubscribeValidation(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)
	if _, err := r.Subscribe(wshrpc.SessionWatchRequest{OwnerBlockId: ""}); err == nil {
		t.Fatal("empty owner must be rejected")
	}
	if _, err := r.Subscribe(wshrpc.SessionWatchRequest{OwnerBlockId: "o", Events: []string{"bogus"}}); err == nil {
		t.Fatal("unknown event kind must be rejected")
	}
}

// N-1211: a patrol watch subscribing to "all state" must not be woken by its
// own working->idle edge. Default is to skip self events, but other blocks
// still wake it (the guard must not degenerate into a blanket mute).
func TestSelfWakeGuardSkipsOwnEvents(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)

	res, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId:  "block-a",
		NotifyBlockId: "block-a",
		Events:        []string{WatchEventState},
	})
	if err != nil {
		t.Fatal(err)
	}
	// Self working->idle: the exact loop reported by the status Hero.
	pushStatus(r, "block-a", "sess-a", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-a", "sess-a", "pi", agentstatus.StateIdle, agentstatus.StateWorking)
	time.Sleep(250 * time.Millisecond)
	if got := notifier.count(); got != 0 {
		t.Fatalf("self event woke the subscriber %d time(s): %q", got, notifier.all())
	}
	info := findWatchInfo(t, r, res.WatchId)
	if info.Stats.Delivered != 0 {
		t.Fatalf("Delivered=%d after a self-only edge, want 0", info.Stats.Delivered)
	}
	if info.Stats.Dropped != 0 {
		t.Fatalf("self event must be filtered, not dropped (Dropped=%d)", info.Stats.Dropped)
	}

	// Another block's transition still delivers: the guard is self-scoped.
	pushStatus(r, "block-b", "sess-b", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-b", "sess-b", "pi", agentstatus.StateIdle, agentstatus.StateWorking)
	waitUntil(t, func() bool { return notifier.count() > 0 }, 2*time.Second, "other-block delivery")
	if !strings.Contains(notifier.all(), "sess-b") {
		t.Fatalf("delivery lost the other block's identity: %q", notifier.all())
	}
}

// --include-self restores the pre-fix behaviour (self events delivered).
func TestSelfWakeIncludeSelfDelivers(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)

	res, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId:  "block-a",
		NotifyBlockId: "block-a",
		IncludeSelf:   true,
		Events:        []string{WatchEventState},
	})
	if err != nil {
		t.Fatal(err)
	}
	pushStatus(r, "block-a", "sess-a", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-a", "sess-a", "pi", agentstatus.StateIdle, agentstatus.StateWorking)
	waitUntil(t, func() bool { return notifier.count() > 0 }, 2*time.Second, "include-self delivery")
	if !strings.Contains(notifier.all(), "state sess-a working→idle") {
		t.Fatalf("include-self must deliver the self edge: %q", notifier.all())
	}
	info := findWatchInfo(t, r, res.WatchId)
	if info.Stats.Delivered == 0 {
		t.Fatal("include-self watch reported Delivered=0 after delivery")
	}
}

// The opt-in flag participates in the idempotency key: same owner + same
// filters with/without --include-self are two distinct watches, otherwise
// opting in would silently return the filtering watch.
func TestSelfWakeIncludeSelfDistinctWatchId(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)

	base := wshrpc.SessionWatchRequest{
		OwnerBlockId:  "block-a",
		NotifyBlockId: "block-a",
		Events:        []string{WatchEventState},
	}
	skip, err := r.Subscribe(base)
	if err != nil {
		t.Fatal(err)
	}
	base.IncludeSelf = true
	incl, err := r.Subscribe(base)
	if err != nil {
		t.Fatal(err)
	}
	if skip.WatchId == incl.WatchId {
		t.Fatalf("include-self reused watch %q; the flag must change the idempotency key", incl.WatchId)
	}
	if !incl.Created {
		t.Fatal("include-self subscribe must create a new watch")
	}
	if got := len(r.List("").Watches); got != 2 {
		t.Fatalf("registry holds %d watches, want 2 (default + include-self)", got)
	}
	// Re-subscribing the same opt-in is still idempotent.
	again, err := r.Subscribe(base)
	if err != nil {
		t.Fatal(err)
	}
	if again.WatchId != incl.WatchId || again.Created {
		t.Fatalf("include-self re-subscribe must be idempotent (got %q created=%v)", again.WatchId, again.Created)
	}
}

// A '!'-prefixed selector excludes that session while everything else
// still matches (INBOX 2026-12-11 #13 ②): the dual-subscribe pattern — one
// full diagnostic watch plus a single-session urgent watch on the same
// block — needs `--session !<blockid>`.
func TestNegatedSessionSelectorExcludesBlock(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)

	res, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId:  "block-a",
		NotifyBlockId: "block-a",
		Events:        []string{WatchEventState},
		SessionIds:    []string{"!block-b"},
	})
	if err != nil {
		t.Fatal(err)
	}
	// The excluded block's transition must not wake the watch.
	pushStatus(r, "block-b", "sess-b", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-b", "sess-b", "pi", agentstatus.StateIdle, agentstatus.StateWorking)
	time.Sleep(250 * time.Millisecond)
	if got := notifier.count(); got != 0 {
		t.Fatalf("excluded block woke the subscriber %d time(s): %q", got, notifier.all())
	}
	info := findWatchInfo(t, r, res.WatchId)
	if info.Stats.Delivered != 0 || info.Stats.Dropped != 0 {
		t.Fatalf("excluded block must be filtered, not delivered/dropped (Delivered=%d Dropped=%d)", info.Stats.Delivered, info.Stats.Dropped)
	}

	// Every other session still matches: exclusion-only selectors mean "all
	// sessions except".
	pushStatus(r, "block-c", "sess-c", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-c", "sess-c", "pi", agentstatus.StateIdle, agentstatus.StateWorking)
	waitUntil(t, func() bool { return notifier.count() > 0 }, 2*time.Second, "non-excluded delivery")
	if !strings.Contains(notifier.all(), "sess-c") {
		t.Fatalf("delivery lost the non-excluded block's identity: %q", notifier.all())
	}
}

// A plain positive selector keeps matching exactly that session: the
// negation syntax must not regress the positive path.
func TestPositiveSessionSelectorStillDelivers(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)

	_, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId:  "block-a",
		NotifyBlockId: "block-a",
		Events:        []string{WatchEventState},
		SessionIds:    []string{"block-b"},
	})
	if err != nil {
		t.Fatal(err)
	}
	pushStatus(r, "block-b", "sess-b", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-b", "sess-b", "pi", agentstatus.StateIdle, agentstatus.StateWorking)
	waitUntil(t, func() bool { return notifier.count() > 0 }, 2*time.Second, "positive-selector delivery")
	if !strings.Contains(notifier.all(), "sess-b") {
		t.Fatalf("delivery lost the selected block's identity: %q", notifier.all())
	}
	// An unselected session stays silent.
	pushStatus(r, "block-c", "sess-c", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-c", "sess-c", "pi", agentstatus.StateIdle, agentstatus.StateWorking)
	time.Sleep(250 * time.Millisecond)
	if got := notifier.count(); got != 1 {
		t.Fatalf("unselected session delivered %d extra wake-up(s): %q", got-1, notifier.all())
	}
}

// Negation wins over a positive match on the same id: the exclude set is
// checked before the include set, so `--session block-b --session !block-b`
// never delivers block-b.
func TestNegatedSessionSelectorBeatsPositiveMatch(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)

	_, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId:  "block-a",
		NotifyBlockId: "block-a",
		Events:        []string{WatchEventState},
		SessionIds:    []string{"block-b", "!block-b"},
	})
	if err != nil {
		t.Fatal(err)
	}
	pushStatus(r, "block-b", "sess-b", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-b", "sess-b", "pi", agentstatus.StateIdle, agentstatus.StateWorking)
	time.Sleep(250 * time.Millisecond)
	if got := notifier.count(); got != 0 {
		t.Fatalf("negation must beat the positive selector (%d deliveries): %q", got, notifier.all())
	}
}

// Negated selectors participate in the idempotency key: `--session a` and
// `--session a --session !b` are two distinct watches (otherwise the second
// subscribe would silently return the wider/narrower watch), while a
// reordered identical set stays idempotent.
func TestNegatedSessionSelectorDistinctIdempotencyKey(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)

	base := wshrpc.SessionWatchRequest{
		OwnerBlockId:  "block-a",
		NotifyBlockId: "block-a",
		Events:        []string{WatchEventState},
	}
	positive, err := r.Subscribe(base)
	if err != nil {
		t.Fatal(err)
	}
	base.SessionIds = []string{"a", "!b"}
	narrowed, err := r.Subscribe(base)
	if err != nil {
		t.Fatal(err)
	}
	if positive.WatchId == narrowed.WatchId {
		t.Fatalf("negation reused watch %q; the selector set must change the idempotency key", narrowed.WatchId)
	}
	if !narrowed.Created {
		t.Fatal("negated subscribe must create a new watch")
	}
	if got := len(r.List("").Watches); got != 2 {
		t.Fatalf("registry holds %d watches, want 2", got)
	}
	// Reordered negated selectors stay idempotent.
	base.SessionIds = []string{"!b", "a"}
	again, err := r.Subscribe(base)
	if err != nil {
		t.Fatal(err)
	}
	if again.WatchId != narrowed.WatchId || again.Created {
		t.Fatalf("reordered re-subscribe must be idempotent (got %q created=%v)", again.WatchId, again.Created)
	}
}

// findWatchInfo returns the active watch info from --list.
func findWatchInfo(t *testing.T, r *Registry, watchId string) wshrpc.SessionWatchInfo {
	t.Helper()
	for _, info := range r.List("").Watches {
		if info.WatchId == watchId {
			return info
		}
	}
	t.Fatalf("watch %q not found in --list", watchId)
	return wshrpc.SessionWatchInfo{}
}

// ---------------------------------------------------------------------------
// headless agentrun events (F-1213 Pack 3)
// ---------------------------------------------------------------------------

func pushRunEvent(r *Registry, runId, sessionId, source string, state agentrun.RunState, asPointer bool) {
	snap := agentrun.RunSnapshot{
		RunID:     runId,
		SessionID: sessionId,
		Source:    source,
		State:     state,
	}
	var data any = snap
	if asPointer {
		data = &snap
	}
	r.handleAgentRunEvent(&wps.WaveEvent{Event: wps.Event_AgentRun, Data: data})
}

// A headless run's first report seeds the baseline; working -> idle then
// wakes state subscribers with the run pseudo block id.
func TestAgentRunEventWakesOnStateTransition(t *testing.T) {
	notifier := &fakeNotifier{}
	r, clock := newTestRegistry(t, notifier)

	_, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId:  "block-a",
		NotifyBlockId: "block-a",
		Events:        []string{WatchEventState},
	})
	if err != nil {
		t.Fatal(err)
	}
	// First report only seeds the baseline (run birth is not a transition).
	pushRunEvent(r, "r-1", "sess-run-1", "pi", agentrun.StateSending, false)
	if notifier.count() != 0 {
		t.Fatal("first run report must not fire a transition")
	}
	// queued -> sending stay "working": no edge.
	pushRunEvent(r, "r-1", "sess-run-1", "pi", agentrun.StateStreaming, true)
	if notifier.count() != 0 {
		t.Fatal("working->working must not fire a transition")
	}
	// streaming -> idle is the edge that matters.
	pushRunEvent(r, "r-1", "sess-run-1", "pi", agentrun.StateIdle, false)
	clock.advance(60)

	waitUntil(t, func() bool { return notifier.count() > 0 }, 2*time.Second, "run transition delivery")
	msg := notifier.all()
	if !strings.Contains(msg, "state sess-run-1 working→idle provider=pi") {
		t.Fatalf("message missing run transition text: %q", msg)
	}
}

// error runs map to the error state so watch consumers can distinguish
// failure from completion.
func TestAgentRunEventErrorState(t *testing.T) {
	notifier := &fakeNotifier{}
	r, clock := newTestRegistry(t, notifier)

	_, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId:  "block-b",
		NotifyBlockId: "block-b",
		Events:        []string{WatchEventState},
	})
	if err != nil {
		t.Fatal(err)
	}
	pushRunEvent(r, "r-2", "sess-run-2", "claude", agentrun.StateStreaming, false)
	pushRunEvent(r, "r-2", "sess-run-2", "claude", agentrun.StateError, true)
	clock.advance(60)

	waitUntil(t, func() bool { return notifier.count() > 0 }, 2*time.Second, "error transition delivery")
	msg := notifier.all()
	if !strings.Contains(msg, "state sess-run-2 working→error provider=claude") {
		t.Fatalf("message missing error transition text: %q", msg)
	}
}

// A closed run drops its baseline; a later rerun starts a fresh baseline
// instead of diffing against a stale state.
func TestAgentRunEventClosedClearsBaseline(t *testing.T) {
	r := NewRegistry()
	r.mu.Lock()
	if len(r.lastState) != 0 {
		t.Fatal("precondition: fresh registry")
	}
	r.mu.Unlock()
	pushRunEvent(r, "r-3", "s3", "pi", agentrun.StateStreaming, false)
	r.mu.Lock()
	_, seen := r.lastState["run:r-3"]
	r.mu.Unlock()
	if !seen {
		t.Fatal("run baseline must be tracked")
	}
	pushRunEvent(r, "r-3", "s3", "pi", agentrun.StateClosed, false)
	r.mu.Lock()
	_, seen = r.lastState["run:r-3"]
	r.mu.Unlock()
	if seen {
		t.Fatal("closed run must drop its baseline")
	}
}

// A watchdog reconciling deliveries needs to know WHICH wake-up landed and
// WHEN (INBOX 2026-12-11 #17): stats must expose the highest delivered event
// id and the delivery timestamp.
func TestDeliveredStatsExposeLastEidAndTimestamp(t *testing.T) {
	notifier := &fakeNotifier{}
	r, clock := newTestRegistry(t, notifier)

	res, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId:  "block-a",
		NotifyBlockId: "block-a",
		Events:        []string{WatchEventState},
	})
	if err != nil {
		t.Fatal(err)
	}
	before := NowFn()
	pushStatus(r, "block-b", "sess-1", "pi", agentstatus.StateWorking, "")
	pushStatus(r, "block-b", "sess-1", "pi", agentstatus.StateIdle, agentstatus.StateWorking)
	clock.advance(60)
	waitUntil(t, func() bool { return notifier.count() > 0 }, 2*time.Second, "notify delivery")

	info := findWatchInfo(t, r, res.WatchId)
	if info.Stats.LastEid <= 0 {
		t.Fatalf("LastEid = %d, want > 0 after a delivery", info.Stats.LastEid)
	}
	if info.Stats.LastDeliveredAt < before {
		t.Fatalf("LastDeliveredAt = %d, want >= %d", info.Stats.LastDeliveredAt, before)
	}
	// The delivered line carries the same eid the stats report.
	wantEid := fmt.Sprintf("eid=%d]", info.Stats.LastEid)
	if !strings.Contains(notifier.all(), wantEid) {
		t.Fatalf("delivered message %q does not carry %q", notifier.all(), wantEid)
	}
}
