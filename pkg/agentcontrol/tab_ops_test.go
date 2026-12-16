// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentcontrol

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// --- tabshot ----------------------------------------------------------

// withActiveWindow points the client singleton at f's workspace so "active"
// tab resolution walks client → window → workspace → ActiveTabId.
func (f *blockOpsFixture) withActiveWindow(t *testing.T) {
	t.Helper()
	ctx := context.Background()
	windowId := uuid.New().String()
	if err := wstore.DBInsert(ctx, &waveobj.Window{OID: windowId, WorkspaceId: f.wsId}); err != nil {
		t.Fatal(err)
	}
	client, err := wstore.DBGetSingleton[*waveobj.Client](ctx)
	created := false
	if err != nil {
		client = &waveobj.Client{OID: uuid.New().String()}
		if ierr := wstore.DBInsert(ctx, client); ierr != nil {
			t.Fatal(ierr)
		}
		created = true
	}
	prevWindowIds := client.WindowIds
	client.WindowIds = []string{windowId}
	if uerr := wstore.DBUpdate(ctx, client); uerr != nil {
		t.Fatal(uerr)
	}
	t.Cleanup(func() {
		_ = wstore.DBDelete(ctx, waveobj.OType_Window, windowId)
		if created {
			// A leftover client row would win DBGetSingletonByType's LIMIT 1 in
			// later tests (e.g. ui_e2e's BuildUIActive) and point at the deleted
			// window, so remove the row we created.
			_ = wstore.DBDelete(ctx, waveobj.OType_Client, client.OID)
			return
		}
		client.WindowIds = prevWindowIds
		_ = wstore.DBUpdate(ctx, client)
	})
}

func stubTabShot(t *testing.T, fn func(tabId string) (string, error)) {
	t.Helper()
	prev := captureTabShotFn
	captureTabShotFn = fn
	t.Cleanup(func() { captureTabShotFn = prev })
}

func TestTabShotReturnsPngForTab(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	stubTabShot(t, func(tabId string) (string, error) {
		if tabId != f.tabId {
			t.Fatalf("seam got tab=%q, want %q", tabId, f.tabId)
		}
		return pngDataUrl(t, 9, 6), nil
	})

	res, err := TabShot(context.Background(), wshrpc.TabShotRequest{TabId: f.tabId})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !res.Ok || res.Format != "png" || res.TabId != f.tabId {
		t.Fatalf("unexpected result: %#v", res)
	}
	if res.Width != 9 || res.Height != 6 || res.Bytes == 0 {
		t.Fatalf("expected 9x6 with bytes, got %dx%d bytes=%d", res.Width, res.Height, res.Bytes)
	}
	if res.DataUrl == "" || res.Path != "" {
		t.Fatalf("expected dataurl and no path, got dataurl=%d path=%q", len(res.DataUrl), res.Path)
	}
	if len(res.Warnings) != 0 {
		t.Fatalf("expected no warnings for the active tab, got %#v", res.Warnings)
	}
}

func TestTabShotEmptyTabIdUsesActiveTab(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	f.withActiveWindow(t)
	stubTabShot(t, func(tabId string) (string, error) {
		if tabId != f.tabId {
			t.Fatalf("seam got tab=%q, want the active tab %q", tabId, f.tabId)
		}
		return pngDataUrl(t, 4, 3), nil
	})

	for _, empty := range []string{"", "active"} {
		res, err := TabShot(context.Background(), wshrpc.TabShotRequest{TabId: empty})
		if err != nil {
			t.Fatalf("TabId %q: unexpected error: %v", empty, err)
		}
		if res.TabId != f.tabId {
			t.Fatalf("TabId %q: expected active tab %q, got %q", empty, f.tabId, res.TabId)
		}
	}
}

func TestTabShotWritesFileInsteadOfDataUrl(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	stubTabShot(t, func(string) (string, error) { return pngDataUrl(t, 4, 3), nil })

	res, err := TabShot(context.Background(), wshrpc.TabShotRequest{TabId: f.tabId, OutFile: "tab.png"})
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
	if _, rerr := os.Stat(res.Path); rerr != nil {
		t.Fatalf("expected file to exist: %v", rerr)
	}
	if res.Bytes == 0 {
		t.Fatal("expected bytes to be reported")
	}
}

func TestTabShotRejectsOversizeWithoutOutFile(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	stubTabShot(t, func(string) (string, error) { return pngDataUrl(t, 40, 40), nil })

	_, err := TabShot(context.Background(), wshrpc.TabShotRequest{TabId: f.tabId, MaxBytes: 16})
	ce, ok := err.(*Error)
	if !ok || ce.Code != CodeUsage {
		t.Fatalf("expected E_USAGE, got %v", err)
	}
}

func TestTabShotRouteFailureIsNoRoute(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	stubTabShot(t, func(string) (string, error) { return "", errors.New("no route") })

	_, err := TabShot(context.Background(), wshrpc.TabShotRequest{TabId: f.tabId})
	ce, ok := err.(*Error)
	if !ok || ce.Code != CodeNoRoute {
		t.Fatalf("expected E_NO_ROUTE, got %v", err)
	}
}

func TestTabShotUnknownTabIsNotFound(t *testing.T) {
	setupBlockOpsStore(t)
	_, err := TabShot(context.Background(), wshrpc.TabShotRequest{TabId: "tshot-no-such-tab"})
	ce, ok := err.(*Error)
	if !ok || ce.Code != CodeNotFound {
		t.Fatalf("expected E_NOT_FOUND, got %v", err)
	}
}

func TestTabShotWarnsWhenTabIsNotActive(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	f.withActiveWindow(t)
	// point the workspace's active tab somewhere else
	ctx := context.Background()
	otherTabId := uuid.New().String()
	otherLayoutId := uuid.New().String()
	empty := []waveobj.LayoutActionData{}
	if err := wstore.DBInsert(ctx, &waveobj.LayoutState{OID: otherLayoutId, PendingBackendActions: &empty}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: otherTabId, Name: "other", LayoutState: otherLayoutId}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = wstore.DBDelete(ctx, waveobj.OType_Tab, otherTabId) })
	ws, werr := wstore.DBMustGet[*waveobj.Workspace](ctx, f.wsId)
	if werr != nil {
		t.Fatal(werr)
	}
	ws.TabIds = append(ws.TabIds, otherTabId)
	ws.ActiveTabId = otherTabId
	if uerr := wstore.DBUpdate(ctx, ws); uerr != nil {
		t.Fatal(uerr)
	}

	stubTabShot(t, func(string) (string, error) { return pngDataUrl(t, 4, 3), nil })

	res, err := TabShot(context.Background(), wshrpc.TabShotRequest{TabId: f.tabId})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !containsWarning(res.Warnings, "tab-not-active") {
		t.Fatalf("expected tab-not-active warning, got %#v", res.Warnings)
	}
}

func TestTabShotRefusesOutFileOutsideAgentShots(t *testing.T) {
	f := newBlockOpsFixture(t, "term")
	stubTabShot(t, func(string) (string, error) { return pngDataUrl(t, 4, 3), nil })

	for _, bad := range []string{"../evil.png", "sub/x.png", `C:\evil.png`, ".."} {
		_, err := TabShot(context.Background(), wshrpc.TabShotRequest{TabId: f.tabId, OutFile: bad})
		ce, ok := err.(*Error)
		if !ok || ce.Code != CodeUsage {
			t.Fatalf("outfile %q: expected E_USAGE, got %v", bad, err)
		}
	}
}
