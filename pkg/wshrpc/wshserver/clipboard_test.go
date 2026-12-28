// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"runtime"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentscope"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// TestWriteClipboardFilesCommandNotInAgentSurface pins the security contract:
// writeclipboardfiles must stay off the external agent surface so a scoped
// token can never write to the user's system clipboard (the handler's
// requireInApp is the second, in-depth gate).
func TestWriteClipboardFilesCommandNotInAgentSurface(t *testing.T) {
	if _, ok := agentscope.RequiredForCommand("writeclipboardfiles"); ok {
		t.Fatal("writeclipboardfiles is registered in agentscope commandScopes; it must stay default-deny (in-app only)")
	}
	if agentscope.IsConnectionCommand("writeclipboardfiles") {
		t.Fatal("writeclipboardfiles must never be classified as connection plumbing")
	}
}

// TestWriteClipboardFilesCommandUsage checks the pure guards without touching
// the real system clipboard: the empty-path guard runs on every platform
// before fileclipboard.WriteClipboardFiles is called.
func TestWriteClipboardFilesCommandUsage(t *testing.T) {
	ws := &WshServer{}
	// context.Background() carries no RPC response handler, so callerIsAgent
	// is false: the in-app path reaches the usage guard.
	_, err := ws.WriteClipboardFilesCommand(context.Background(), wshrpc.CommandWriteClipboardFilesData{})
	if err == nil {
		t.Fatal("empty paths accepted, want E_USAGE")
	}
	if want := "E_USAGE: paths is required"; err.Error() != want {
		t.Fatalf("error = %q, want %q", err.Error(), want)
	}
}

// TestWriteClipboardFilesCommandRejectsMissingPath is the platform-sensitive
// guard: on Windows the stat gate must fire before the clipboard is opened;
// elsewhere the package reports unsupported. Both must be errors, never a
// silent success.
func TestWriteClipboardFilesCommandRejectsMissingPath(t *testing.T) {
	ws := &WshServer{}
	wrote, err := ws.WriteClipboardFilesCommand(context.Background(), wshrpc.CommandWriteClipboardFilesData{
		Paths: []string{`Z:\definitely\not\here\native-clipboard-missing-test.txt`},
	})
	if err == nil || wrote {
		t.Fatalf("missing path accepted (wrote=%v), want an error", wrote)
	}
	if runtime.GOOS != "windows" {
		return
	}
	if want := "not an existing local file"; !strings.Contains(err.Error(), want) {
		t.Fatalf("error = %q, want it to contain %q", err.Error(), want)
	}
}
