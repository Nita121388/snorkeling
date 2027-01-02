package wshserver

import (
	"context"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// An invalid TargetAction (or a failed layout-action queueing) after
// wcore.CreateBlock has committed must not leave an orphan block behind:
// the new block row + tab.BlockIds entry would survive with no layout action
// ever queued (the block exists in the DB but never appears in the layout;
// `block open --wait` waits forever).
func TestCreateBlockCommandInvalidTargetLeavesNoOrphan(t *testing.T) {
	setupGateStore(t)
	ctx := context.Background()

	wsId := "wstest-orphan-createblock"
	if err := wstore.DBInsert(ctx, &waveobj.Workspace{
		OID:    wsId,
		Name:   "orphan-test",
		TabIds: []string{},
	}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ws, _ := wstore.DBGet[*waveobj.Workspace](ctx, wsId)
		if ws != nil {
			for _, tabId := range ws.TabIds {
				_, _ = wcore.DeleteTab(ctx, wsId, tabId, false)
			}
		}
		_ = wstore.DBDelete(ctx, waveobj.OType_Workspace, wsId)
	})

	tabId, err := wcore.CreateTab(ctx, wsId, "", true, false)
	if err != nil {
		t.Fatalf("CreateTab: %v", err)
	}

	ws := &WshServer{}
	_, err = ws.CreateBlockCommand(ctx, wshrpc.CommandCreateBlockData{
		TabId:         tabId,
		BlockDef:      &waveobj.BlockDef{Meta: waveobj.MetaMapType{waveobj.MetaKey_View: "term"}},
		TargetBlockId: "some-target-block",
		TargetAction:  "bogus-action",
	})
	if err == nil {
		t.Fatal("expected an invalid target action error")
	}
	t.Logf("CreateBlockCommand error: %v", err)
	if !strings.Contains(err.Error(), "invalid target action") {
		t.Fatalf("expected the invalid-target-action path, got: %v", err)
	}

	tab, err := wstore.DBGet[*waveobj.Tab](ctx, tabId)
	if err != nil || tab == nil {
		t.Fatalf("reload tab: tab=%v err=%v", tab, err)
	}
	if len(tab.BlockIds) != 0 {
		t.Fatalf("failed CreateBlockCommand left %d orphan block(s) in tab.BlockIds: %v", len(tab.BlockIds), tab.BlockIds)
	}
}
