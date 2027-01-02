package sessionwatch

import (
	"fmt"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// enqueue's overflow path must keep the pending queue bounded by
// WatchQueueCap. The documented contract (types.go: "WatchQueueCap bounds the
// per-watch pending queue") and the drop+gap+append sequence must be net
// non-positive on queue length: today the branch drops one, appends a gap
// AND the incoming event, so every overflow grows the queue by one and the
// cap never holds again.
func TestEnqueueOverflowKeepsQueueBounded(t *testing.T) {
	r, _ := newTestRegistry(t, &fakeNotifier{})
	w := newWatch(r, "watch-test", "owner", "notify-block", []string{"session-created"}, nil, false, 60_000, 0)
	// No worker was started for this hand-built watch, so terminate() would
	// block on workerDone; there is nothing to clean up.

	total := WatchQueueCap + 50
	for i := 0; i < total; i++ {
		w.enqueue(&wshrpc.SessionWatchEvent{
			EventId:   int64(i),
			Kind:      "session-created",
			BlockId:   fmt.Sprintf("block-%02d", i%7),
			SessionId: fmt.Sprintf("sess-%02d", i%7),
		})
	}
	w.mu.Lock()
	n := len(w.queue)
	gaps := 0
	for _, ev := range w.queue {
		if ev.Kind == "gap" {
			gaps++
		}
	}
	w.mu.Unlock()
	if n > WatchQueueCap {
		t.Fatalf("queue grew past its cap after %d enqueues: len=%d > cap=%d (overflow path must be net non-positive)", total, n, WatchQueueCap)
	}
	if gaps == 0 {
		t.Fatal("expected at least one synthetic gap event after overflow (backpressure must never be silent)")
	}
}
