package sessionwatch

import (
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentstatus"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Closing a block must also clean the seenSession first-report markers keyed
// by that block: otherwise the map grows unboundedly over the process
// lifetime, and a block re-created with the same blockId+sessionId pair has
// its session-created event suppressed by the stale marker.
func TestBlockCloseCleansSeenSession(t *testing.T) {
	notifier := &fakeNotifier{}
	r, _ := newTestRegistry(t, notifier)
	if _, err := r.Subscribe(wshrpc.SessionWatchRequest{
		OwnerBlockId: "listener",
		Events:      []string{WatchEventSessionCreated},
	}); err != nil {
		t.Fatal(err)
	}

	pushStatus(r, "block-x", "sess-x", "pi", agentstatus.StateWorking, "")
	waitUntil(t, func() bool { return notifier.count() >= 1 }, 2*time.Second, "first session-created")

	r.mu.Lock()
	seeded := len(r.seenSession)
	r.mu.Unlock()
	if seeded == 0 {
		t.Fatal("expected seenSession to be seeded by the first status report")
	}

	r.handleBlockCloseEvent(&wps.WaveEvent{Event: wps.Event_BlockClose, Data: "block-x"})

	r.mu.Lock()
	after := len(r.seenSession)
	r.mu.Unlock()
	if after != 0 {
		t.Fatalf("block close must clean that block's seenSession markers, %d of %d remain", after, seeded)
	}

	// A re-created block+session pair must be reported as a new session again.
	before := notifier.count()
	pushStatus(r, "block-x", "sess-x", "pi", agentstatus.StateWorking, "")
	waitUntil(t, func() bool { return notifier.count() > before }, 2*time.Second, "session-created for re-created block")
}
