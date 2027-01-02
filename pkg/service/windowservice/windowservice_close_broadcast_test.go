package windowservice

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

type wsRecordingClient struct {
	mu     sync.Mutex
	events []wps.WaveEvent
}

func (c *wsRecordingClient) SendEvent(_ string, event wps.WaveEvent) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.events = append(c.events, event)
}

func (c *wsRecordingClient) updateCount() int {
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

var wsStoreOnce sync.Once

func setupWindowServiceStore(t *testing.T) {
	t.Helper()
	wsStoreOnce.Do(func() {
		dir, err := os.MkdirTemp("", "windowservice-test")
		if err != nil {
			t.Fatal(err)
		}
		wavebase.DataHome_VarCache = filepath.Join(dir, "data")
		wavebase.ConfigHome_VarCache = filepath.Join(dir, "config")
		if err := os.MkdirAll(filepath.Join(wavebase.DataHome_VarCache, wavebase.WaveDBDir), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := wstore.InitWStore(); err != nil {
			t.Fatal(err)
		}
	})
}

// Closing a window deletes its workspace/tabs/blocks and updates the client;
// those captured ctx updates must be broadcast (like SwitchWorkspace does
// right above it), or other windows keep stale WOS cache rows for the deleted
// workspace until some unrelated write happens to broadcast.
func TestCloseWindowBroadcastsUpdateEvents(t *testing.T) {
	setupWindowServiceStore(t)
	ctx := context.Background()

	// Fixture: client + window + workspace + tab + block + layoutstate.
	if err := wstore.DBInsert(ctx, &waveobj.Client{OID: "wstest-client-closewin"}); err != nil {
		t.Fatal(err)
	}
	wsID := "wstest-ws-closewin"
	tabID := "wstest-tab-closewin"
	blkID := "wstest-blk-closewin"
	layoutID := "wstest-layout-closewin"
	winID := "wstest-win-closewin"
	if err := wstore.DBInsert(ctx, &waveobj.Workspace{OID: wsID, Name: "closewin", TabIds: []string{tabID}, ActiveTabId: tabID}); err != nil {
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
	if err := wstore.DBInsert(ctx, &waveobj.Window{OID: winID, WorkspaceId: wsID}); err != nil {
		t.Fatal(err)
	}
	client, err := wstore.DBGetSingleton[*waveobj.Client](ctx)
	if err != nil || client == nil {
		t.Fatalf("client fixture: %v %v", client, err)
	}
	client.WindowIds = append(client.WindowIds, winID)
	if err := wstore.DBUpdate(ctx, client); err != nil {
		t.Fatal(err)
	}

	prevClient := wps.Broker.GetClient()
	rec := &wsRecordingClient{}
	wps.Broker.SetClient(rec)
	defer wps.Broker.SetClient(prevClient)
	const route = "test-closewindow-updates"
	wps.Broker.Subscribe(route, wps.SubscriptionRequest{Event: wps.Event_WaveObjUpdate, AllScopes: true})
	defer wps.Broker.Unsubscribe(route, wps.Event_WaveObjUpdate)

	svc := &WindowService{}
	if err := svc.CloseWindow(ctx, winID, true); err != nil {
		t.Fatalf("CloseWindow: %v", err)
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if rec.updateCount() > 0 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("CloseWindow deleted workspace/tab/block/window but broadcast no waveobj:update events (other windows keep stale WOS cache rows)")
}