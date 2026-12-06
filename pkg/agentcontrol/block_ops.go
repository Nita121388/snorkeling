// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Block screenshot + block close for the Agent Control Surface.
//
// Both capabilities reuse infrastructure that already exists:
//   - screenshot: frontend TabClient.handle_captureblockscreenshot -> emain
//     "capture-screenshot" -> webContents.capturePage(rect). We only add the
//     tab-route hop plus a file/base64 shape that an external agent can use.
//   - close: wcore.DeleteBlockAndQueueRemove (delete + queued layout remove +
//     update events), which is what blockcontroller already uses.
//
// This file lives in agentcontrol (not wshserver) because wshserver cannot
// import wshclient — wshclient imports the WshServer struct, so the tab-route
// call has to live on this side of the cycle (same reason as ui.go).
package agentcontrol

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const (
	blockShotDefaultMaxBytes = 8 << 20 // 8 MiB data-url cap
	blockCloseDefaultWaitMs  = 5000
	// agentShotsDirName is the only place blockshot may write a file: the
	// command sits in the observe scope, so an outfile must not turn it into an
	// arbitrary-path write (the agent-access doc defines observe as read-only).
	agentShotsDirName = "agent-shots"
)

// FE-route seams. Variables so unit tests can substitute without spinning up
// the WshRouter (GetBareRpcClient panics when the router is uninitialized).
var captureBlockShotFn = func(tabId, blockId string) (string, error) {
	return wshclient.CaptureBlockScreenshotCommand(
		wshclient.GetBareRpcClient(),
		wshrpc.CommandCaptureBlockScreenshotData{BlockId: blockId},
		&wshrpc.RpcOpts{Route: wshutil.MakeTabRouteId(tabId)},
	)
}

// closeLayoutAppliedFn reports whether the frontend has consumed the queued
// remove action for this block: layout queue drained AND the block is gone from
// the tab's leaf order.
var closeLayoutAppliedFn = func(ctx context.Context, tabId, blockId string) bool {
	return layoutRemoveApplied(ctx, tabId, blockId)
}

// CaptureBlockShot resolves the block's tab, asks that tab's frontend for the
// pixels, and returns either a data url or a written PNG file.
func CaptureBlockShot(ctx context.Context, req wshrpc.BlockShotRequest) (*wshrpc.BlockShotResult, error) {
	blockId := strings.TrimSpace(req.BlockId)
	if blockId == "" {
		return nil, newError(CodeUsage, "blockid is required")
	}
	if _, err := wstore.DBMustGet[*waveobj.Block](ctx, blockId); err != nil {
		return nil, newError(CodeNotFound, "block %q not found", blockId).WithHint("use `wsh ui state` to list block ids")
	}
	tabId, err := wstore.DBFindTabForBlockId(ctx, blockId)
	if err != nil {
		return nil, newError(CodeInternal, "finding tab for block %q: %v", blockId, err)
	}
	if tabId == "" {
		return nil, newError(CodeNotFound, "block %q has no tab", blockId)
	}

	rtn := &wshrpc.BlockShotResult{
		Version: wshrpc.AgentControlVersion,
		BlockId: blockId,
		TabId:   tabId,
		Format:  "png",
	}

	// A shot of a block in a non-active tab can carry a stale frontend rect;
	// say so instead of letting the agent trust the pixels.
	if !isActiveTab(ctx, tabId) {
		rtn.Warnings = append(rtn.Warnings, "tab-not-active")
	}

	dataUrl, err := captureBlockShotFn(tabId, blockId)
	if err != nil {
		return nil, newError(CodeNoRoute, "capturing block %q: %v", blockId, err).
			WithHint("the block must be in a rendered tab; run `wsh tab activate " + tabId + "` first")
	}
	raw, derr := decodePngDataUrl(strings.TrimSpace(dataUrl))
	if derr != nil {
		return nil, newError(CodeInternal, "decoding screenshot: %v", derr)
	}
	if cfg, cerr := png.DecodeConfig(bytes.NewReader(raw)); cerr == nil {
		rtn.Width = cfg.Width
		rtn.Height = cfg.Height
	}
	rtn.Bytes = len(raw)
	rtn.Ok = true

	if out := strings.TrimSpace(req.OutFile); out != "" {
		outPath, oerr := shotOutPath(out)
		if oerr != nil {
			return nil, oerr
		}
		if werr := os.MkdirAll(filepath.Dir(outPath), 0o755); werr != nil {
			return nil, newError(CodeUsage, "preparing %q: %v", outPath, werr)
		}
		if werr := os.WriteFile(outPath, raw, 0o644); werr != nil {
			return nil, newError(CodeUsage, "writing %q: %v", outPath, werr)
		}
		rtn.Path = outPath
		return rtn, nil
	}

	maxBytes := req.MaxBytes
	if maxBytes <= 0 {
		maxBytes = blockShotDefaultMaxBytes
	}
	if len(dataUrl) > maxBytes {
		return nil, newError(CodeUsage, "screenshot too large (%d bytes > %d)", len(dataUrl), maxBytes).
			WithHint("pass --out <name>.png to write the PNG under the app data dir instead of a data url")
	}
	rtn.DataUrl = dataUrl
	return rtn, nil
}

// CloseBlock deletes one block through the same path blockcontroller uses and
// optionally waits for the frontend to drop it from the layout.
func CloseBlock(ctx context.Context, req wshrpc.BlockCloseRequest) (*wshrpc.BlockCloseResult, error) {
	blockId := strings.TrimSpace(req.BlockId)
	if blockId == "" {
		return nil, newError(CodeUsage, "blockid is required")
	}
	blk, err := wstore.DBMustGet[*waveobj.Block](ctx, blockId)
	if err != nil {
		return nil, newError(CodeNotFound, "block %q not found", blockId)
	}
	tabId, terr := wstore.DBFindTabForBlockId(ctx, blockId)
	if terr != nil {
		return nil, newError(CodeInternal, "finding tab for block %q: %v", blockId, terr)
	}
	if tabId == "" {
		return nil, newError(CodeNotFound, "block %q has no tab", blockId)
	}
	tab, terr := wstore.DBMustGet[*waveobj.Tab](ctx, tabId)
	if terr != nil {
		return nil, newError(CodeInternal, "reading tab %q: %v", tabId, terr)
	}

	view := blk.Meta.GetString(waveobj.MetaKey_View, "")
	rtn := &wshrpc.BlockCloseResult{
		Version: wshrpc.AgentControlVersion,
		Ok:      true,
		BlockId: blockId,
		TabId:   tabId,
		View:    view,
	}

	if !req.Force {
		if viewMayHoldUnsavedState(view) {
			return nil, newError(CodeConflict, "block %q is a %q view and may hold unsaved state", blockId, view).
				WithHint("re-run with --force to close it anyway; the frontend confirm dialog cannot be answered from outside the app")
		}
		if len(tab.BlockIds) <= 1 {
			return nil, newError(CodeConflict, "block %q is the last block in tab %q", blockId, tabId).
				WithHint("switch to another tab first, or pass --force to leave an empty tab behind")
		}
	} else {
		if viewMayHoldUnsavedState(view) {
			rtn.Warnings = append(rtn.Warnings, "unsaved-state-not-checked")
		}
		if len(tab.BlockIds) <= 1 {
			rtn.Warnings = append(rtn.Warnings, "last-block")
		}
	}

	if req.Wait {
		rtn.SyncState = blockCloseSyncStateQueued
	}

	blockCount, derr := wcore.DeleteBlockAndQueueRemove(ctx, blockId, tabId)
	if derr != nil {
		return nil, newError(CodeInternal, "closing block %q: %v", blockId, derr)
	}
	rtn.BlockCount = blockCount
	if !req.Wait {
		rtn.SyncState = blockCloseSyncStateDbOnly
		return rtn, nil
	}

	waitMs := req.WaitMs
	if waitMs <= 0 {
		waitMs = blockCloseDefaultWaitMs
	}
	start := time.Now()
	deadline := start.Add(time.Duration(waitMs) * time.Millisecond)
	for time.Now().Before(deadline) {
		if closeLayoutAppliedFn(ctx, tabId, blockId) {
			rtn.SyncState = blockCloseSyncStateApplied
			rtn.WaitedMs = int(time.Since(start).Milliseconds())
			return rtn, nil
		}
		time.Sleep(50 * time.Millisecond)
	}
	rtn.SyncState = blockCloseSyncStateQueued
	rtn.WaitedMs = int(time.Since(start).Milliseconds())
	rtn.Warnings = append(rtn.Warnings, "layout-not-applied")
	return rtn, nil
}

const (
	blockCloseSyncStateDbOnly  = "db-only"
	blockCloseSyncStateQueued  = "layout-queued"
	blockCloseSyncStateApplied = "layout-applied"
)

// shotOutPath constrains blockshot's outfile to a bare file name inside
// <DataHome>/agent-shots. Separators, ".." fragments and absolute paths are
// refused: an observe-scope command must not write outside the app data dir.
func shotOutPath(requested string) (string, error) {
	name := strings.TrimSpace(requested)
	if name == "" || name == "." {
		name = fmt.Sprintf("blockshot-%d.png", time.Now().UnixMilli())
	}
	if strings.ContainsAny(name, "/\\") || strings.Contains(name, "..") || name != filepath.Base(name) {
		return "", newError(CodeUsage, "outfile %q must be a bare file name", name).
			WithHint("screenshots are written under " + filepath.Join(wavebase.GetWaveDataDir(), agentShotsDirName))
	}
	return filepath.Join(wavebase.GetWaveDataDir(), agentShotsDirName, name), nil
}

// isActiveTab reports whether tabId is its workspace's active tab. Unknown
// (no workspace row / lookup error) counts as active: a missing opinion must
// not fabricate a warning.
func isActiveTab(ctx context.Context, tabId string) bool {
	wsId, err := wstore.DBFindWorkspaceForTabId(ctx, tabId)
	if err != nil || wsId == "" {
		return true
	}
	ws, err := wstore.DBGet[*waveobj.Workspace](ctx, wsId)
	if err != nil || ws == nil {
		return true
	}
	return ws.ActiveTabId == tabId
}

// layoutRemoveApplied is the close-side counterpart of
// wcore.LayoutAppliedToFrontend: after a removal the block leaves both the
// pending queue and the tab's leaf order.
func layoutRemoveApplied(ctx context.Context, tabId, blockId string) bool {
	layout, err := wcore.GetLayoutStateForTab(ctx, tabId)
	if err != nil {
		return false
	}
	if layout.PendingBackendActions != nil && len(*layout.PendingBackendActions) > 0 {
		return false
	}
	if layout.LeafOrder == nil {
		return false
	}
	for _, leaf := range *layout.LeafOrder {
		if leaf.BlockId == blockId {
			return false
		}
	}
	tab, terr := wstore.DBGet[*waveobj.Tab](ctx, tabId)
	if terr != nil || tab == nil {
		return false
	}
	for _, id := range tab.BlockIds {
		if id == blockId {
			return false
		}
	}
	return true
}

func viewMayHoldUnsavedState(view string) bool {
	switch view {
	case "preview", "edit", "aifilediff":
		return true
	}
	return false
}

// decodePngDataUrl turns "data:image/png;base64,..." into raw bytes. A bare
// base64 payload is accepted too (older capture paths returned one).
func decodePngDataUrl(dataUrl string) ([]byte, error) {
	payload := dataUrl
	if idx := strings.Index(payload, ","); strings.HasPrefix(payload, "data:") && idx >= 0 {
		payload = payload[idx+1:]
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(payload))
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 {
		return nil, fmt.Errorf("empty screenshot payload")
	}
	return raw, nil
}
