// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 回归锁 (N-1209-perf-tabswitch-main-fastpath):
// WorkspaceService.SetActiveTab 是 Tab 热切换的落库路径（Go 端 DefaultTimeout=2s）。
// 全仓唯一调用方是 emain 主进程，且返回值里的 updates 只被主进程丢弃——
// 但实现里 DBMustGet[Tab] + DBSelectORefs(全部 blocks) 在单连接 SQLite
// (MaxOpenConns(1)) 上做了一次无人消费的全量块查询（13~26 块）。
// 本测试锁死：签名不变；updates 只含 workspace 类型更新；ActiveTabId 正确写入；
// 不存在的 tabId 返回错误且原值不变。

package workspaceservice

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

var wstoreOnce sync.Once

func setupWStore(t *testing.T) {
	t.Helper()
	wstoreOnce.Do(func() {
		dir, err := os.MkdirTemp("", "workspaceservice-test")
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

func insertWorkspaceFixture(t *testing.T) (wsId string, tab1Id string, tab2Id string) {
	t.Helper()
	ctx := context.Background()

	wsId = "wssvc-ws-1"
	tab1Id = "wssvc-tab-1"
	tab2Id = "wssvc-tab-2"
	blk1 := "wssvc-blk-1"
	blk2 := "wssvc-blk-2"
	blk3 := "wssvc-blk-3"

	cleanup := func() {
		for _, id := range []string{blk1, blk2, blk3} {
			_ = wstore.DBDelete(ctx, waveobj.OType_Block, id)
		}
		_ = wstore.DBDelete(ctx, waveobj.OType_Tab, tab1Id)
		_ = wstore.DBDelete(ctx, waveobj.OType_Tab, tab2Id)
		_ = wstore.DBDelete(ctx, waveobj.OType_Workspace, wsId)
	}
	cleanup()
	t.Cleanup(cleanup)

	if err := wstore.DBInsert(ctx, &waveobj.Block{OID: blk1, Meta: map[string]any{}}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Block{OID: blk2, Meta: map[string]any{}}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Block{OID: blk3, Meta: map[string]any{}}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tab1Id, BlockIds: []string{blk1}}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tab2Id, BlockIds: []string{blk2, blk3}}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Workspace{
		OID:         wsId,
		Name:        "wssvc",
		TabIds:      []string{tab1Id, tab2Id},
		ActiveTabId: tab1Id,
	}); err != nil {
		t.Fatal(err)
	}
	return wsId, tab1Id, tab2Id
}

func TestSetActiveTabWritesActiveTabId(t *testing.T) {
	setupWStore(t)
	wsId, tab1Id, tab2Id := insertWorkspaceFixture(t)

	svc := &WorkspaceService{}
	updates, err := svc.SetActiveTab(wsId, tab2Id)
	if err != nil {
		t.Fatalf("SetActiveTab: %v", err)
	}

	ctx := context.Background()
	ws, err := wstore.DBGet[*waveobj.Workspace](ctx, wsId)
	if err != nil {
		t.Fatal(err)
	}
	if ws.ActiveTabId != tab2Id {
		t.Fatalf("expected ActiveTabId %q, got %q", tab2Id, ws.ActiveTabId)
	}
	_ = tab1Id

	if len(updates) == 0 {
		t.Fatal("expected non-empty updates")
	}
	for _, update := range updates {
		if update.OType != waveobj.OType_Workspace {
			t.Fatalf("expected only workspace updates, got otype=%q oid=%q", update.OType, update.OID)
		}
	}
}

func TestSetActiveTabUnknownTabReturnsError(t *testing.T) {
	setupWStore(t)
	wsId, tab1Id, _ := insertWorkspaceFixture(t)

	svc := &WorkspaceService{}
	_, err := svc.SetActiveTab(wsId, "wssvc-tab-does-not-exist")
	if err == nil {
		t.Fatal("expected error for unknown tabId")
	}

	ctx := context.Background()
	ws, wsErr := wstore.DBGet[*waveobj.Workspace](ctx, wsId)
	if wsErr != nil {
		t.Fatal(wsErr)
	}
	if ws.ActiveTabId != tab1Id {
		t.Fatalf("expected ActiveTabId unchanged %q, got %q", tab1Id, ws.ActiveTabId)
	}
}
