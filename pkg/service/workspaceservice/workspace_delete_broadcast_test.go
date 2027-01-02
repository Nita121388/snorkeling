package workspaceservice

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

type wsDelRecClient struct {
	mu     sync.Mutex
	events []wps.WaveEvent
}

func (c *wsDelRecClient) SendEvent(_ string, event wps.WaveEvent) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.events = append(c.events, event)
}

func (c *wsDelRecClient) updateCount() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	n := 0
	for _, e := range c.events {
		if e.Event == wps.Event_WaveObjUpdate {
			n++
		}
	}
	return n
}

// Deleting the active workspace when another claimable (window-less) named
// workspace exists takes the early-return branch (returns the claimable
// workspace for the window to switch to). The ctx updates frame from the
// cascade deletes must STILL be broadcast: otherwise other windows' WOS
// caches keep rows for the deleted workspace/tabs/blocks.
func TestDeleteWorkspaceClaimableBranchBroadcastsUpdates(t *testing.T) {
	setupWStore(t)
	ctx := context.Background()

	wsDel := "wstest-ws-del-bc"
	wsOther := "wstest-ws-other-bc"
	tabID := "wstest-tab-del-bc"
	blkID := "wstest-blk-del-bc"
	layoutID := "wstest-layout-del-bc"
	winID := "wstest-win-del-bc"

	if err := wstore.DBInsert(ctx, &waveobj.Workspace{OID: wsDel, Name: "named-del", Icon: "x", Color: "red", TabIds: []string{tabID}, ActiveTabId: tabID}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Workspace{OID: wsOther, Name: "named-other", Icon: "y", Color: "blue"}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tabID, LayoutState: layoutID, BlockIds: []string{blkID}}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.LayoutState{OID: layoutID}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Block{OID: blkID, ParentORef: "tab:" + tabID, Meta: waveobj.MetaMapType{waveobj.MetaKey_View: "term"}}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Window{OID: winID, WorkspaceId: wsDel}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = wstore.DBDelete(ctx, waveobj.OType_Window, winID)
		if ws, _ := wstore.DBGet[*waveobj.Workspace](ctx, wsOther); ws != nil {
			_ = wstore.DBDelete(ctx, waveobj.OType_Workspace, wsOther)
		}
	})

	prevClient := wps.Broker.GetClient()
	rec := &wsDelRecClient{}
	wps.Broker.SetClient(rec)
	defer wps.Broker.SetClient(prevClient)
	const route = "test-delws-updates"
	wps.Broker.Subscribe(route, wps.SubscriptionRequest{Event: wps.Event_WaveObjUpdate, AllScopes: true})
	defer wps.Broker.Unsubscribe(route, wps.Event_WaveObjUpdate)

	svc := &WorkspaceService{}
	_, claimable, err := svc.DeleteWorkspace(wsDel)
	if err != nil {
		t.Fatalf("DeleteWorkspace: %v", err)
	}
	if claimable != wsOther {
		t.Fatalf("expected claimable=%q (other window-less named workspace), got %q", wsOther, claimable)
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if rec.updateCount() > 0 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("claimable-branch DeleteWorkspace deleted the workspace/tab/block but broadcast no waveobj:update events (other windows keep stale WOS rows)")
}
