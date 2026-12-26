// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/filewatch"
	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestFileWatchRPCSurface(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "bookmarks.json")
	if err := os.WriteFile(target, []byte(`[]`), 0o600); err != nil {
		t.Fatal(err)
	}

	mgr := filewatch.NewManager(filepath.Join(dir, "watches.json"), hub.NewTriggerDispatcher(50*time.Millisecond, nil), nil)
	if err := mgr.Start(); err != nil {
		t.Fatal(err)
	}
	defer mgr.Close()

	orig := fileWatchManagerFn
	fileWatchManagerFn = func() (*filewatch.Manager, error) { return mgr, nil }
	defer func() { fileWatchManagerFn = orig }()

	ws := &WshServer{}
	ctx := context.Background()

	added, err := ws.FileWatchAddCommand(ctx, wshrpc.FileWatchAddRequest{
		Id:         "fw-rpc-1",
		Path:       target,
		HeroId:     "tabshelf-curator",
		Prompt:     "organize new bookmarks",
		DebounceMs: 300,
	})
	if err != nil {
		t.Fatalf("FileWatchAddCommand failed: %v", err)
	}
	if added.Id != "fw-rpc-1" || added.HeroId != "tabshelf-curator" || added.DebounceMs != 300 {
		t.Fatalf("unexpected added DTO: %+v", added)
	}

	list, err := ws.FileWatchListCommand(ctx, wshrpc.FileWatchListRequest{HeroId: "tabshelf-curator"})
	if err != nil {
		t.Fatalf("FileWatchListCommand failed: %v", err)
	}
	if len(list.Watches) != 1 || list.Watches[0].Id != "fw-rpc-1" {
		t.Fatalf("unexpected list result: %+v", list)
	}

	canceled, err := ws.FileWatchCancelCommand(ctx, wshrpc.FileWatchCancelRequest{Id: "fw-rpc-1"})
	if err != nil {
		t.Fatalf("FileWatchCancelCommand failed: %v", err)
	}
	if !canceled.Removed {
		t.Fatalf("expected Removed=true, got %+v", canceled)
	}
}
