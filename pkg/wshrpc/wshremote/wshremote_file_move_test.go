// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshremote

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// testFileURI builds the URI the frontend actually sends (formatRemoteUri:
// wsh://<connection>/<abs path>). A file:// URI loses the leading slash in
// connparse's generic path branch, turning an absolute path into a relative one.
func testFileURI(p string) string {
	slash := filepath.ToSlash(p)
	if !strings.HasPrefix(slash, "/") {
		slash = "/" + slash
	}
	return "wsh://local" + slash
}

func TestRemoteFileMoveCommandFolderRename(t *testing.T) {
	impl := &ServerImpl{}
	ctx := context.Background()
	tmp := t.TempDir()

	// 1. Standard folder rename (with trailing slash like handleRename sends).
	src := filepath.Join(tmp, "alpha")
	dst := filepath.Join(tmp, "beta")
	if err := os.Mkdir(src, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(src, "note.txt"), []byte("ok"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := impl.RemoteFileMoveCommand(ctx, wshrpc.CommandFileCopyData{
		SrcUri:  testFileURI(src) + "/",
		DestUri: testFileURI(dst),
	}); err != nil {
		t.Fatalf("standard folder rename failed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dst, "note.txt")); err != nil {
		t.Fatalf("renamed folder missing child file: %v", err)
	}

	// 2. Rename onto a different existing folder must still fail.
	other := filepath.Join(tmp, "gamma")
	if err := os.Mkdir(other, 0o755); err != nil {
		t.Fatal(err)
	}
	err := impl.RemoteFileMoveCommand(ctx, wshrpc.CommandFileCopyData{
		SrcUri:  testFileURI(dst) + "/",
		DestUri: testFileURI(other),
	})
	if err == nil || !strings.Contains(err.Error(), "already exists") {
		t.Fatalf("expected already exists error when renaming onto another folder, got: %v", err)
	}

	// 3. Case-only folder rename on case-insensitive filesystems (Windows).
	if runtime.GOOS == "windows" {
		upper := filepath.Join(tmp, "BETA")
		if err := impl.RemoteFileMoveCommand(ctx, wshrpc.CommandFileCopyData{
			SrcUri:  testFileURI(dst) + "/",
			DestUri: testFileURI(upper),
		}); err != nil {
			t.Fatalf("case-only folder rename failed on Windows: %v", err)
		}
	}
}
