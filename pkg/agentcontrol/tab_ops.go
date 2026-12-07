// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Tab screenshot ("tab shot") for the Agent Control Surface.
//
// It is the whole-tab twin of block shot: the frontend handler
// (TabClient.handle_capturetabscreenshot) reads
// layoutModel.displayContainerRef's bounding rect and hands it to
// emain capturePage, which is the same rectangular capture block shot uses —
// only the rect source differs (one container instead of one block).
//
// This file lives in agentcontrol (not wshserver) for the same reason as
// block_ops.go: wshserver cannot import wshclient, so the tab-route call has
// to live on this side of the cycle.
package agentcontrol

import (
	"bytes"
	"context"
	"fmt"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// tabShotActiveArg is the CLI/agent spelling of "whatever tab is active".
const tabShotActiveArg = "active"

// FE-route seam. A variable so unit tests can substitute without spinning up
// the WshRouter (GetBareRpcClient panics when the router is uninitialized).
var captureTabShotFn = func(tabId string) (string, error) {
	return wshclient.CaptureTabScreenshotCommand(
		wshclient.GetBareRpcClient(),
		wshrpc.CommandCaptureTabScreenshotData{},
		&wshrpc.RpcOpts{Route: wshutil.MakeTabRouteId(tabId)},
	)
}

// TabShot resolves the tab (explicit id, or the active tab when empty/"active"),
// asks that tab's frontend for the whole-container pixels, and returns either a
// data url or a written PNG file.
func TabShot(ctx context.Context, req wshrpc.TabShotRequest) (*wshrpc.TabShotResult, error) {
	tabId, err := resolveTabShotTarget(ctx, req.TabId)
	if err != nil {
		return nil, err
	}
	if _, terr := wstore.DBMustGet[*waveobj.Tab](ctx, tabId); terr != nil {
		return nil, newError(CodeNotFound, "tab %q not found", tabId).WithHint("use `wsh tab list` to list tab ids")
	}

	rtn := &wshrpc.TabShotResult{
		Version: wshrpc.AgentControlVersion,
		TabId:   tabId,
		Format:  "png",
	}

	// Same caveat as block shot: a capture of an inactive tab can carry a stale
	// frontend rect, so say so instead of letting the agent trust the pixels.
	if !isActiveTab(ctx, tabId) {
		rtn.Warnings = append(rtn.Warnings, "tab-not-active")
	}

	dataUrl, cerr := captureTabShotFn(tabId)
	if cerr != nil {
		return nil, newError(CodeNoRoute, "capturing tab %q: %v", tabId, cerr).
			WithHint("the tab must be rendered; run `wsh tab activate " + tabId + "` first")
	}
	raw, derr := decodePngDataUrl(strings.TrimSpace(dataUrl))
	if derr != nil {
		return nil, newError(CodeInternal, "decoding screenshot: %v", derr)
	}
	if cfg, cfgerr := png.DecodeConfig(bytes.NewReader(raw)); cfgerr == nil {
		rtn.Width = cfg.Width
		rtn.Height = cfg.Height
	}
	rtn.Bytes = len(raw)
	rtn.Ok = true

	if out := strings.TrimSpace(req.OutFile); out != "" {
		outPath, oerr := tabShotOutPath(out)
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

// resolveTabShotTarget turns the request's tab argument into a real tab id.
// Empty and "active" both mean the workspace's active tab.
func resolveTabShotTarget(ctx context.Context, requested string) (string, error) {
	tabId := strings.TrimSpace(requested)
	if tabId != "" && tabId != tabShotActiveArg {
		return tabId, nil
	}
	client, err := wstore.DBGetSingleton[*waveobj.Client](ctx)
	if err != nil {
		return "", newError(CodeNoRoute, "no client: %v", err)
	}
	if len(client.WindowIds) == 0 {
		return "", newError(CodeNoRoute, "no active window")
	}
	win, werr := wcore.GetWindow(ctx, client.WindowIds[0])
	if werr != nil || win.WorkspaceId == "" {
		return "", newError(CodeNoRoute, "no active workspace")
	}
	ws, wserr := wcore.GetWorkspace(ctx, win.WorkspaceId)
	if wserr != nil || ws.ActiveTabId == "" {
		return "", newError(CodeNoRoute, "no active tab")
	}
	return ws.ActiveTabId, nil
}

// tabShotOutPath reuses shotOutPath (the single "bare file name inside
// <DataHome>/agent-shots" rule) and only supplies a tabshot-shaped default name.
func tabShotOutPath(requested string) (string, error) {
	name := strings.TrimSpace(requested)
	if name == "" || name == "." {
		name = fmt.Sprintf("tabshot-%d.png", time.Now().UnixMilli())
	}
	return shotOutPath(name)
}
