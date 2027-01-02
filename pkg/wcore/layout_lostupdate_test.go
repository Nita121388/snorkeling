package wcore

import (
	"context"
	"fmt"
	"sync"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// QueueLayoutAction is a read-modify-write across two separate transactions
// while RPC handlers run concurrently (wshrpc spawns one goroutine per
// request). Concurrent queues must not lose actions: the losing writer would
// leave a block created but never inserted into the layout (a ghost block /
// block open --wait that never applies).
func TestQueueLayoutActionConcurrentNoLostUpdate(t *testing.T) {
	setupBlockScopeStore(t)
	ctx := context.Background()

	layoutStateId := "wstest-layout-lostupdate"
	if err := wstore.DBInsert(ctx, &waveobj.LayoutState{
		OID:       layoutStateId,
		LeafOrder: &[]waveobj.LeafOrderEntry{{NodeId: "n1", BlockId: "seed"}},
	}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = wstore.DBDelete(ctx, waveobj.OType_LayoutState, layoutStateId) })

	const writers = 8
	perWriter := 4
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < writers; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			for j := 0; j < perWriter; j++ {
				_ = QueueLayoutAction(ctx, layoutStateId, waveobj.LayoutActionData{
					ActionType: LayoutActionDataType_InsertAtIndex,
					BlockId:    fmt.Sprintf("blk-w%d-j%d", i, j),
					ActionId:   fmt.Sprintf("act-w%d-j%d", i, j),
				})
			}
		}(i)
	}
	close(start)
	wg.Wait()

	ls, err := wstore.DBGet[*waveobj.LayoutState](ctx, layoutStateId)
	if err != nil || ls == nil {
		t.Fatalf("reload layoutstate: %v %v", ls, err)
	}
	var got int
	if ls.PendingBackendActions != nil {
		got = len(*ls.PendingBackendActions)
	}
	if want := writers * perWriter; got != want {
		t.Fatalf("lost update: %d/%d actions persisted (%d lost) — concurrent QueueLayoutAction read-modify-write must be atomic", got, want, want-got)
	}
}
