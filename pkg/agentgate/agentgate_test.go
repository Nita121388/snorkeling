// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// stubTermFile swaps the filestore seam so unit tests do not need a wstore DB.
func stubTermFile(t *testing.T, data []byte) {
	t.Helper()
	old := readTermFileFn
	readTermFileFn = func(ctx context.Context, zoneId, name string) (int64, []byte, error) {
		if name != wavebase.BlockFile_Term {
			return 0, nil, errors.New("unexpected file")
		}
		if data == nil {
			return 0, nil, errors.New("no such file")
		}
		return 0, data, nil
	}
	t.Cleanup(func() { readTermFileFn = old })
}

func TestReadTermSnapshotRendersScreen(t *testing.T) {
	raw := "\x1b[2J\x1b[H" + "Update available! 0.42.0 -> 0.43.0\r\n1. Update now\r\n2. Skip"
	stubTermFile(t, []byte(raw))

	snap, err := ReadTermSnapshot(context.Background(), "blk-1", 0, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(snap.Lines) != 3 {
		t.Fatalf("expected 3 lines, got %d: %#v", len(snap.Lines), snap.Lines)
	}
	if snap.Lines[0] != "Update available! 0.42.0 -> 0.43.0" {
		t.Fatalf("line 0 wrong: %q", snap.Lines[0])
	}
	if snap.Lines[2] != "2. Skip" {
		t.Fatalf("line 2 wrong: %q", snap.Lines[2])
	}
	if snap.RawTailSize != int64(len(raw)) {
		t.Fatalf("raw tail size %d != %d", snap.RawTailSize, len(raw))
	}
	if snap.ContentHash == "" {
		t.Fatal("content hash must not be empty")
	}
}

func TestReadTermSnapshotErrors(t *testing.T) {
	stubTermFile(t, nil)
	if _, err := ReadTermSnapshot(context.Background(), "blk-x", 0, 0, 0); err == nil {
		t.Fatal("expected error when term file is unreadable")
	}
	if _, err := ReadTermSnapshot(context.Background(), "", 0, 0, 0); err == nil {
		t.Fatal("expected error for empty block id")
	}
}

func TestReadTermSnapshotCapsTail(t *testing.T) {
	// 20 KiB of "a" noise lines then a marker line; tail capped at 4 KiB must
	// still show the marker (it is the last line).
	var sb strings.Builder
	for i := 0; i < 2000; i++ {
		sb.WriteString(strings.Repeat("a", 10) + "\r\n")
	}
	sb.WriteString("MARKER-LINE")
	stubTermFile(t, []byte(sb.String()))

	snap, err := ReadTermSnapshot(context.Background(), "blk-tail", 4096, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	last := snap.Lines[len(snap.Lines)-1]
	if last != "MARKER-LINE" {
		t.Fatalf("marker line lost: %q", last)
	}
	if snap.RawTailSize > 4096 {
		t.Fatalf("tail cap violated: %d", snap.RawTailSize)
	}
}
