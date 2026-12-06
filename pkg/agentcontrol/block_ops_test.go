// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentcontrol

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

var blockOpsStoreOnce sync.Once

// setupBlockOpsStore points the process-global wstore at a temp dir exactly
// once (same fixture shape as pkg/wcore/blockscope_test.go).
func setupBlockOpsStore(t *testing.T) {
	t.Helper()
	blockOpsStoreOnce.Do(func() {
		dir, err := os.MkdirTemp("", "agentcontrol-blockops-test")
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { os.RemoveAll(dir) })
		wavebase.DataHome_VarCache = filepath.Join(dir, "data")
		wavebase.ConfigHome_VarCache = filepath.Join(dir, "config")
		if err := os.MkdirAll(filepath.Join(wavebase.DataHome_VarCache, wavebase.WaveDBDir), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.MkdirAll(wavebase.ConfigHome_VarCache, 0o700); err != nil {
			t.Fatal(err)
		}
		if !wstore.IsInitialized() {
			if err := wstore.InitWStore(); err != nil {
				t.Fatal(err)
			}
		}
	})
}

// fixture inserts workspace -> tab -> blocks -> layout state and cleans up.
type blockOpsFixture struct {
	wsId     string
	tabId    string
	layoutId string
	blocks   map[string]string // blockId -> view
}

func newBlockOpsFixture(t *testing.T, views ...string) *blockOpsFixture {
	t.Helper()
	setupBlockOpsStore(t)
	ctx := context.Background()
	f := &blockOpsFixture{
		wsId:     uuid.New().String(),
		tabId:    uuid.New().String(),
		layoutId: uuid.New().String(),
		blocks:   map[string]string{},
	}
	cleanup := func() {
		for id := range f.blocks {
			_ = wstore.DBDelete(ctx, waveobj.OType_Block, id)
		}
		_ = wstore.DBDelete(ctx, waveobj.OType_LayoutState, f.layoutId)
		_ = wstore.DBDelete(ctx, waveobj.OType_Tab, f.tabId)
		_ = wstore.DBDelete(ctx, waveobj.OType_Workspace, f.wsId)
	}
	cleanup()
	t.Cleanup(cleanup)

	blockIds := make([]string, 0, len(views))
	for _, view := range views {
		id := uuid.New().String()
		f.blocks[id] = view
		blockIds = append(blockIds, id)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Workspace{
		OID: f.wsId, Name: "bops", TabIds: []string{f.tabId}, ActiveTabId: f.tabId,
	}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Tab{
		OID: f.tabId, Name: "bops-tab", LayoutState: f.layoutId, BlockIds: blockIds,
	}); err != nil {
		t.Fatal(err)
	}
	empty := []waveobj.LayoutActionData{}
	leaves := make([]waveobj.LeafOrderEntry, 0, len(blockIds))
	for _, id := range blockIds {
		if err := wstore.DBInsert(ctx, &waveobj.Block{
			OID:        id,
			ParentORef: waveobj.MakeORef(waveobj.OType_Tab, f.tabId).String(),
			Meta:       waveobj.MetaMapType{waveobj.MetaKey_View: f.blocks[id]},
		}); err != nil {
			t.Fatal(err)
		}
		leaves = append(leaves, waveobj.LeafOrderEntry{NodeId: "n" + id[:4], BlockId: id})
	}
	if err := wstore.DBInsert(ctx, &waveobj.LayoutState{
		OID: f.layoutId, LeafOrder: &leaves, PendingBackendActions: &empty,
	}); err != nil {
		t.Fatal(err)
	}
	return f
}

func (f *blockOpsFixture) firstBlockId() string {
	for id := range f.blocks {
		return id
	}
	return ""
}

func pngDataUrl(t *testing.T, w, h int) string {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	img.Set(0, 0, color.RGBA{R: 255, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
}

// --- blockshot ---------------------------------------------------------

func TestBlockShotReturnsPngForBlock(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	blockId := f.firstBlockId()
	prev := captureBlockShotFn
	captureBlockShotFn = func(tabId, blkId string) (string, error) {
		if tabId != f.tabId || blkId != blockId {
			t.Fatalf("seam got tab=%q block=%q", tabId, blkId)
		}
		return pngDataUrl(t, 7, 5), nil
	}
	t.Cleanup(func() { captureBlockShotFn = prev })

	res, err := CaptureBlockShot(context.Background(), wshrpc.BlockShotRequest{BlockId: blockId})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !res.Ok || res.Format != "png" {
		t.Fatalf("unexpected result: %#v", res)
	}
	if res.TabId != f.tabId {
		t.Fatalf("expected tab %q, got %q", f.tabId, res.TabId)
	}
	if res.Width != 7 || res.Height != 5 {
		t.Fatalf("expected 7x5, got %dx%d", res.Width, res.Height)
	}
	if !strings.HasPrefix(res.DataUrl, "data:image/png;base64,") {
		t.Fatalf("expected png data url, got %q", res.DataUrl[:min(24, len(res.DataUrl))])
	}
	if res.Path != "" {
		t.Fatalf("expected no path without --out, got %q", res.Path)
	}
}

func TestBlockShotWritesFileInsteadOfDataUrl(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	blockId := f.firstBlockId()
	prev := captureBlockShotFn
	captureBlockShotFn = func(_, _ string) (string, error) { return pngDataUrl(t, 4, 3), nil }
	t.Cleanup(func() { captureBlockShotFn = prev })

	// outfile is a bare name; the handler pins it under <DataHome>/agent-shots
	res, err := CaptureBlockShot(context.Background(), wshrpc.BlockShotRequest{BlockId: blockId, OutFile: "block.png"})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.DataUrl != "" {
		t.Fatal("expected dataurl to be empty when writing a file")
	}
	wantDir := filepath.Join(wavebase.GetWaveDataDir(), "agent-shots")
	if filepath.Dir(res.Path) != wantDir {
		t.Fatalf("expected the shot under %q, got %q", wantDir, res.Path)
	}
	data, rerr := os.ReadFile(res.Path)
	if rerr != nil {
		t.Fatalf("expected file to exist: %v", rerr)
	}
	if _, derr := png.DecodeConfig(bytes.NewReader(data)); derr != nil {
		t.Fatalf("written file is not a png: %v", derr)
	}
	if res.Bytes != len(data) {
		t.Fatalf("expected bytes=%d, got %d", len(data), res.Bytes)
	}
}

func TestBlockShotRefusesOutFileOutsideAgentShots(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	blockId := f.firstBlockId()
	prev := captureBlockShotFn
	captureBlockShotFn = func(_, _ string) (string, error) { return pngDataUrl(t, 4, 3), nil }
	t.Cleanup(func() { captureBlockShotFn = prev })

	// blockshot is observe-scope: an outfile must never escape agent-shots
	for _, bad := range []string{"../evil.png", "sub/x.png", `C:\evil.png`, "..", "a/../../b.png"} {
		_, err := CaptureBlockShot(context.Background(), wshrpc.BlockShotRequest{BlockId: blockId, OutFile: bad})
		ce, ok := err.(*Error)
		if !ok || ce.Code != CodeUsage {
			t.Fatalf("outfile %q: expected E_USAGE, got %v", bad, err)
		}
	}
}

func TestBlockShotWarnsWhenTabIsNotActive(t *testing.T) {
	f := newBlockOpsFixture(t, "term", "web")
	ctx := context.Background()
	// make a different tab the workspace's active tab
	otherTabId := uuid.New().String()
	otherLayoutId := uuid.New().String()
	empty := []waveobj.LayoutActionData{}
	if err := wstore.DBInsert(ctx, &waveobj.LayoutState{OID: otherLayoutId, PendingBackendActions: &empty}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: otherTabId, Name: "other", LayoutState: otherLayoutId}); err != nil {
		t.Fatal(err)
	}
	ws, werr := wstore.DBMustGet[*waveobj.Workspace](ctx, f.wsId)
	if werr != nil {
		t.Fatal(werr)
	}
	ws.TabIds = append(ws.TabIds, otherTabId)
	ws.ActiveTabId = otherTabId
	if uerr := wstore.DBUpdate(ctx, ws); uerr != nil {
		t.Fatal(uerr)
	}
	t.Cleanup(func() { _ = wstore.DBDelete(ctx, waveobj.OType_Tab, otherTabId) })

	prev := captureBlockShotFn
	captureBlockShotFn = func(_, _ string) (string, error) { return pngDataUrl(t, 4, 3), nil }
	t.Cleanup(func() { captureBlockShotFn = prev })

	res, err := CaptureBlockShot(ctx, wshrpc.BlockShotRequest{BlockId: f.firstBlockId()})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !containsWarning(res.Warnings, "tab-not-active") {
		t.Fatalf("expected tab-not-active warning, got %#v", res.Warnings)
	}
}

func TestBlockShotRejectsOversizeWithoutOutFile(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	blockId := f.firstBlockId()
	prev := captureBlockShotFn
	captureBlockShotFn = func(_, _ string) (string, error) { return pngDataUrl(t, 40, 40), nil }
	t.Cleanup(func() { captureBlockShotFn = prev })

	_, err := CaptureBlockShot(context.Background(), wshrpc.BlockShotRequest{BlockId: blockId, MaxBytes: 16})
	ce, ok := err.(*Error)
	if !ok || ce.Code != CodeUsage {
		t.Fatalf("expected E_USAGE, got %v", err)
	}
}

func TestBlockShotUnknownBlockIsNotFound(t *testing.T) {
	setupBlockOpsStore(t)
	_, err := CaptureBlockShot(context.Background(), wshrpc.BlockShotRequest{BlockId: "bops-no-such-block"})
	ce, ok := err.(*Error)
	if !ok || ce.Code != CodeNotFound {
		t.Fatalf("expected E_NOT_FOUND, got %v", err)
	}
}

func TestBlockShotRouteFailureIsNoRoute(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	blockId := f.firstBlockId()
	prev := captureBlockShotFn
	captureBlockShotFn = func(_, _ string) (string, error) { return "", errors.New("no route") }
	t.Cleanup(func() { captureBlockShotFn = prev })

	_, err := CaptureBlockShot(context.Background(), wshrpc.BlockShotRequest{BlockId: blockId})
	ce, ok := err.(*Error)
	if !ok || ce.Code != CodeNoRoute {
		t.Fatalf("expected E_NO_ROUTE, got %v", err)
	}
}

func TestBlockShotRejectsEmptyBlockId(t *testing.T) {
	_, err := CaptureBlockShot(context.Background(), wshrpc.BlockShotRequest{})
	ce, ok := err.(*Error)
	if !ok || ce.Code != CodeUsage {
		t.Fatalf("expected E_USAGE, got %v", err)
	}
}

// --- blockclose --------------------------------------------------------

func TestBlockCloseRemovesBlockAndQueuesLayoutRemove(t *testing.T) {
	f := newBlockOpsFixture(t, "term", "web")
	ctx := context.Background()
	blockId := f.firstBlockId()

	res, err := CloseBlock(ctx, wshrpc.BlockCloseRequest{BlockId: blockId})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !res.Ok || res.SyncState != "db-only" {
		t.Fatalf("unexpected result: %#v", res)
	}
	if res.BlockCount != 1 {
		t.Fatalf("expected 1 remaining block, got %d", res.BlockCount)
	}
	if _, gerr := wstore.DBMustGet[*waveobj.Block](ctx, blockId); gerr == nil {
		t.Fatal("expected block row to be deleted")
	}
	tab, terr := wstore.DBMustGet[*waveobj.Tab](ctx, f.tabId)
	if terr != nil {
		t.Fatal(terr)
	}
	for _, id := range tab.BlockIds {
		if id == blockId {
			t.Fatal("block id must be removed from the tab")
		}
	}
	layout, lerr := wstore.DBMustGet[*waveobj.LayoutState](ctx, f.layoutId)
	if lerr != nil {
		t.Fatal(lerr)
	}
	if layout.PendingBackendActions == nil || len(*layout.PendingBackendActions) != 1 {
		t.Fatalf("expected exactly 1 queued layout action, got %#v", layout.PendingBackendActions)
	}
	if (*layout.PendingBackendActions)[0].ActionType != wcore.LayoutActionDataType_Remove {
		t.Fatalf("expected a remove action, got %q", (*layout.PendingBackendActions)[0].ActionType)
	}
}

func TestBlockCloseRefusesLastBlockWithoutForce(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	_, err := CloseBlock(context.Background(), wshrpc.BlockCloseRequest{BlockId: f.firstBlockId()})
	ce, ok := err.(*Error)
	if !ok || ce.Code != CodeConflict {
		t.Fatalf("expected E_CONFLICT, got %v", err)
	}
	if _, gerr := wstore.DBMustGet[*waveobj.Block](context.Background(), f.firstBlockId()); gerr != nil {
		t.Fatalf("refused close must not delete the block row: %v", gerr)
	}
}

func TestBlockCloseForceClosesLastBlockWithWarning(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	res, err := CloseBlock(context.Background(), wshrpc.BlockCloseRequest{BlockId: f.firstBlockId(), Force: true})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(res.Warnings) == 0 || !containsWarning(res.Warnings, "last-block") {
		t.Fatalf("expected last-block warning, got %#v", res.Warnings)
	}
	if res.BlockCount != 0 {
		t.Fatalf("expected 0 remaining blocks, got %d", res.BlockCount)
	}
}

func TestBlockCloseRefusesUnsavedViewWithoutForce(t *testing.T) {
	f := newBlockOpsFixture(t, "preview", "term")
	var previewId string
	for id, view := range f.blocks {
		if view == "preview" {
			previewId = id
		}
	}
	_, err := CloseBlock(context.Background(), wshrpc.BlockCloseRequest{BlockId: previewId})
	ce, ok := err.(*Error)
	if !ok || ce.Code != CodeConflict {
		t.Fatalf("expected E_CONFLICT, got %v", err)
	}
}

func TestBlockCloseForceClosesPreviewWithWarning(t *testing.T) {
	f := newBlockOpsFixture(t, "preview", "term")
	var previewId string
	for id, view := range f.blocks {
		if view == "preview" {
			previewId = id
		}
	}
	res, err := CloseBlock(context.Background(), wshrpc.BlockCloseRequest{BlockId: previewId, Force: true})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !containsWarning(res.Warnings, "unsaved-state-not-checked") {
		t.Fatalf("expected unsaved-state warning, got %#v", res.Warnings)
	}
}

func TestBlockCloseUnknownBlockIsNotFound(t *testing.T) {
	setupBlockOpsStore(t)
	_, err := CloseBlock(context.Background(), wshrpc.BlockCloseRequest{BlockId: "bops-no-such-block"})
	ce, ok := err.(*Error)
	if !ok || ce.Code != CodeNotFound {
		t.Fatalf("expected E_NOT_FOUND, got %v", err)
	}
}

func TestBlockCloseWaitReportsLayoutQueuedWhenFrontendDoesNotConsume(t *testing.T) {
	f := newBlockOpsFixture(t, "term", "web")
	prev := closeLayoutAppliedFn
	closeLayoutAppliedFn = func(context.Context, string, string) bool { return false }
	t.Cleanup(func() { closeLayoutAppliedFn = prev })

	res, err := CloseBlock(context.Background(), wshrpc.BlockCloseRequest{
		BlockId: f.firstBlockId(), Wait: true, WaitMs: 20,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.SyncState != "layout-queued" {
		t.Fatalf("expected layout-queued, got %q", res.SyncState)
	}
	if !containsWarning(res.Warnings, "layout-not-applied") {
		t.Fatalf("expected layout-not-applied warning, got %#v", res.Warnings)
	}
}

func TestBlockCloseWaitReportsLayoutApplied(t *testing.T) {
	f := newBlockOpsFixture(t, "term", "web")
	prev := closeLayoutAppliedFn
	closeLayoutAppliedFn = func(context.Context, string, string) bool { return true }
	t.Cleanup(func() { closeLayoutAppliedFn = prev })

	res, err := CloseBlock(context.Background(), wshrpc.BlockCloseRequest{
		BlockId: f.firstBlockId(), Wait: true, WaitMs: 200,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.SyncState != "layout-applied" {
		t.Fatalf("expected layout-applied, got %q", res.SyncState)
	}
}

func containsWarning(list []string, want string) bool {
	for _, item := range list {
		if item == want {
			return true
		}
	}
	return false
}
