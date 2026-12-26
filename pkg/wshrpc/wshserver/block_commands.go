// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agentcontrol"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// BlockShotCommand captures one block's pixels through the tab route.
func (ws *WshServer) BlockShotCommand(ctx context.Context, data wshrpc.BlockShotRequest) (*wshrpc.BlockShotResult, error) {
	return agentcontrol.CaptureBlockShot(ctx, data)
}

// TabShotCommand captures a whole tab's pixels through the same tab route.
func (ws *WshServer) TabShotCommand(ctx context.Context, data wshrpc.TabShotRequest) (*wshrpc.TabShotResult, error) {
	return agentcontrol.TabShot(ctx, data)
}

// BlockSendKeysCommand presses named TUI keys in one term block (the controlled
// key primitive; the text channel stays AgentSendCommand). Delegates to
// agentcontrol so the CLI and the MCP facade share one implementation.
func (ws *WshServer) BlockSendKeysCommand(ctx context.Context, data wshrpc.BlockSendKeysRequest) (*wshrpc.BlockSendKeysResult, error) {
	return agentcontrol.SendBlockKeys(ctx, data)
}

// BlockCloseCommand closes one block behind the unsaved-state / last-block
// guards. Delegates to agentcontrol so the MCP facade and the CLI share one
// implementation.
func (ws *WshServer) BlockCloseCommand(ctx context.Context, data wshrpc.BlockCloseRequest) (*wshrpc.BlockCloseResult, error) {
	return agentcontrol.CloseBlock(ctx, data)
}

// BlockOpenCommand is an orchestration layer, not a second create path: it
// resolves --tab, validates meta, optionally dedupes, then hands off to the
// existing CreateBlockCommand (so the FE sees the same events as
// `wsh createblock`). It never writes user data.
func (ws *WshServer) BlockOpenCommand(ctx context.Context, data wshrpc.BlockOpenRequest) (*wshrpc.BlockOpenResult, error) {
	view := strings.TrimSpace(data.View)
	if view == "" {
		return nil, fmt.Errorf("E_USAGE: --view is required")
	}
	if data.Split != "" && data.Replace != "" {
		return nil, fmt.Errorf("E_USAGE: --split and --replace are mutually exclusive")
	}

	// 1. Resolve target tab.
	tabId, err := resolveTabTarget(ctx, data.Tab, data.WorkspaceId)
	if err != nil {
		return nil, err
	}

	// 2. Build meta (view is mandatory; only whitelisted keys pass through).
	meta := waveobj.MetaMapType{}
	for k, v := range data.Meta {
		key := strings.TrimSpace(k)
		if key == "" || strings.HasPrefix(key, "cmd:") || strings.HasPrefix(key, "agent:") {
			return nil, fmt.Errorf("E_FORBIDDEN: meta key %q is not allowed", key)
		}
		meta[key] = v
	}
	meta[waveobj.MetaKey_View] = view

	// 3. Dedupe: same view + same signature meta already open in this tab.
	if data.Dedupe {
		if existing, found := findDedupeBlock(ctx, tabId, meta); found {
			return &wshrpc.BlockOpenResult{
				Version:   wshrpc.AgentControlVersion,
				Ok:        true,
				TabId:     tabId,
				BlockId:   existing,
				View:      view,
				Deduped:   true,
				SyncState: BlockSyncStateLayoutApplied,
			}, nil
		}
	}

	// 4. Delegate to the existing create path. Split needs a target block:
	// use the last block in the tab so `--split right` places the new block
	// after the current end of the tab (mirrors "split current pane").
	targetBlockId, targetAction, err := placementTargetAction(data.Split, data.Replace, data.Join)
	if err != nil {
		return nil, err
	}
	if targetAction == "join" {
		// Join targets an existing block of this tab; validating before the write
		// keeps a bad --join from leaving an orphan block behind.
		if err := validateJoinTargetInTab(ctx, tabId, targetBlockId); err != nil {
			return nil, err
		}
	}
	if targetAction != "" && targetAction != "replace" && targetAction != "join" && targetBlockId == "" {
		targetBlockId = lastBlockInTab(ctx, tabId)
	}

	oref, err := ws.CreateBlockCommand(ctx, wshrpc.CommandCreateBlockData{
		TabId:         tabId,
		BlockDef:      &waveobj.BlockDef{Meta: meta},
		Magnified:     data.Magnified,
		Focused:       !data.NoFocus,
		TargetBlockId: targetBlockId,
		TargetAction:  targetAction,
	})
	if err != nil {
		return nil, fmt.Errorf("create block: %w", err)
	}

	rtn := &wshrpc.BlockOpenResult{
		Version:   wshrpc.AgentControlVersion,
		Ok:        true,
		TabId:     tabId,
		BlockId:   oref.OID,
		View:      view,
		SyncState: BlockSyncStateDbOnly,
	}

	// 5. --wait: poll until the frontend has actually consumed the layout
	// action. BlockIds membership is not enough (the row exists as soon as the
	// backend writes it); we also need the queue drained and the leaf order to
	// contain the block, otherwise `layout-applied` would be a lie.
	if data.Wait {
		rtn.SyncState, rtn.WaitedMs, rtn.Warnings = waitForLayoutApplied(ctx, tabId, oref.OID, data.WaitMs, rtn.Warnings)
	}
	return rtn, nil
}

// BlockMoveCommand moves an existing top-level block to a target tab and
// optionally into an existing block's inline tab group at an explicit index
// (Pack TB-3 / L51). Reuses wcore.MoveBlockToPlacement so DB updates and
// layout action queueing stay atomic.
func (ws *WshServer) BlockMoveCommand(ctx context.Context, data wshrpc.BlockMoveRequest) (*wshrpc.BlockMoveResult, error) {
	blockId := strings.TrimSpace(data.BlockId)
	if blockId == "" {
		return nil, fmt.Errorf("E_USAGE: blockId is required")
	}
	targetTabId, err := resolveTabTarget(ctx, data.Tab, "")
	if err != nil {
		return nil, err
	}
	joinBlockId := strings.TrimSpace(data.Join)
	targetIndex := -1
	if data.Index != nil {
		targetIndex = *data.Index
	}
	if targetIndex < -1 {
		return nil, fmt.Errorf("E_USAGE: --index must be >= 0 (got %d)", targetIndex)
	}
	sourceTabId, err := wcore.MoveBlockToPlacement(ctx, blockId, targetTabId, joinBlockId, targetIndex, !data.NoFocus)
	if err != nil {
		return nil, err
	}
	return &wshrpc.BlockMoveResult{
		Version:       wshrpc.AgentControlVersion,
		Ok:            true,
		BlockId:       blockId,
		SourceTabId:   sourceTabId,
		TargetTabId:   targetTabId,
		JoinedBlockId: joinBlockId,
		Index:         targetIndex,
	}, nil
}

// Sync states reported by block open. `layout-queued` exists because a block
// can be written to the tab while the frontend has not consumed the layout
// action yet — reporting that as "layout-applied" would make agents believe a
// block is on screen when it is not.
const (
	BlockSyncStateDbOnly        = "db-only"
	BlockSyncStateLayoutQueued  = "layout-queued"
	BlockSyncStateLayoutApplied = "layout-applied"
)

// placementTargetAction maps CLI --split/--replace/--join to wshrpc TargetAction.
// The three placement modes are mutually exclusive; --join wins over the others
// by being rejected when combined, never by silently overriding. The split target
// block is left empty (CreateBlockCommand appends to the tab), so split maps to a
// no-target insert with the direction recorded in the layout action by
// CreateBlockCommand itself.
func placementTargetAction(split, replace, join string) (targetBlockId, targetAction string, err error) {
	if join = strings.TrimSpace(join); join != "" {
		if split != "" || replace != "" {
			return "", "", fmt.Errorf("E_USAGE: --join and --split/--replace are mutually exclusive")
		}
		return join, "join", nil
	}
	if split != "" && replace != "" {
		return "", "", fmt.Errorf("E_USAGE: --split and --replace are mutually exclusive")
	}
	if replace != "" {
		return replace, "replace", nil
	}
	switch split {
	case "", "right":
		return "", "splitright", nil
	case "left":
		return "", "splitleft", nil
	case "down":
		return "", "splitdown", nil
	case "up":
		return "", "splitup", nil
	default:
		return "", "", fmt.Errorf("E_USAGE: invalid --split %q (right|down|left|up)", split)
	}
}

// validateJoinTarget checks that the join target already belongs to the tab the
// layout action is queued for. A target outside the tab would produce a
// mergeinlinetab action the frontend cannot resolve (no leaf holds that block in
// this tab), so it is refused up front instead of degrading into a split.
func validateJoinTarget(tabBlockIds []string, targetBlockId string) error {
	if strings.TrimSpace(targetBlockId) == "" {
		return fmt.Errorf("E_USAGE: --join requires a block id")
	}
	for _, blkId := range tabBlockIds {
		if blkId == targetBlockId {
			return nil
		}
	}
	return fmt.Errorf("E_NOT_FOUND: block %q is not in the target tab", targetBlockId)
}

// validateJoinTargetInTab resolves the tab and validates membership. Shared by
// `block open --join` and `agent launch --join` so both refuse the same cases.
func validateJoinTargetInTab(ctx context.Context, tabId string, targetBlockId string) error {
	tabObj, err := wstore.DBMustGet[*waveobj.Tab](ctx, tabId)
	if err != nil {
		return fmt.Errorf("E_NOT_FOUND: tab %q not found", tabId)
	}
	return validateJoinTarget(tabObj.BlockIds, targetBlockId)
}

func findDedupeBlock(ctx context.Context, tabId string, meta waveobj.MetaMapType) (string, bool) {
	tabObj, err := wstore.DBMustGet[*waveobj.Tab](ctx, tabId)
	if err != nil {
		return "", false
	}
	for _, blkId := range tabObj.BlockIds {
		blk, err := wstore.DBMustGet[*waveobj.Block](ctx, blkId)
		if err != nil {
			continue
		}
		if blk.Meta.GetString(waveobj.MetaKey_View, "") != meta.GetString(waveobj.MetaKey_View, "") {
			continue
		}
		if signatureMatches(blk.Meta, meta) {
			return blkId, true
		}
	}
	return "", false
}

// signatureMatches compares the signature meta keys (file/url/connection).
func signatureMatches(existing, want waveobj.MetaMapType) bool {
	for _, key := range []string{waveobj.MetaKey_File, waveobj.MetaKey_Url, waveobj.MetaKey_Connection} {
		if want.GetString(key, "") != "" && existing.GetString(key, "") != want.GetString(key, "") {
			return false
		}
	}
	return true
}

// lastBlockInTab returns the last block id in the tab, or "" when empty.
func lastBlockInTab(ctx context.Context, tabId string) string {
	tabObj, err := wstore.DBMustGet[*waveobj.Tab](ctx, tabId)
	if err != nil || len(tabObj.BlockIds) == 0 {
		return ""
	}
	return tabObj.BlockIds[len(tabObj.BlockIds)-1]
}
