// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package fileclipboard

import (
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unsafe"
)

// openClipboardForRead opens the clipboard, retrying briefly like the write
// path. It returns a close function; the returned error is E_BUSY only when no
// desktop clipboard is available at all (CI/headless) — callers then t.Skip.
func openClipboardForRead(t *testing.T) func() {
	t.Helper()
	if err := openClipboardWithRetry(openAttempts, openRetryDelay); err != nil {
		t.Skipf("no interactive clipboard available, skipping round-trip test: %v", err)
	}
	return func() { procCloseClipboard.Call() }
}

// ReadCFDropFiles returns the paths currently on the clipboard as CF_HDROP.
func ReadCFDropFiles(t *testing.T) ([]string, error) {
	t.Helper()
	closeClipboard := openClipboardForRead(t)
	defer closeClipboard()
	handle, _, callErr := procGetClipboardData.Call(cfHDROP)
	if handle == 0 {
		return nil, fmt.Errorf("GetClipboardData(CF_HDROP) returned no data: %w", callErr)
	}
	size, _, _ := procGlobalSize.Call(handle)
	if size == 0 {
		return nil, fmt.Errorf("GlobalSize(CF_HDROP) returned 0")
	}
	buf := make([]byte, size)
	ptr, _, lockErr := procGlobalLock.Call(handle)
	if ptr == 0 {
		return nil, fmt.Errorf("GlobalLock(CF_HDROP) failed: %w", lockErr)
	}
	procRtlMoveMemory.Call(uintptr(unsafe.Pointer(&buf[0])), ptr, size)
	procGlobalUnlock.Call(handle)
	return ParseCFDropFiles(buf)
}

// ReadPreferredDropEffect returns the "Preferred DropEffect" DWORD (DROPEFFECT_
// COPY = 1, MOVE = 2, ...) currently on the clipboard.
func ReadPreferredDropEffect(t *testing.T) (uint32, error) {
	t.Helper()
	formatID, err := registerPreferredDropEffectFormat()
	if err != nil {
		return 0, err
	}
	closeClipboard := openClipboardForRead(t)
	defer closeClipboard()
	handle, _, callErr := procGetClipboardData.Call(uintptr(formatID))
	if handle == 0 {
		return 0, fmt.Errorf("GetClipboardData(Preferred DropEffect) returned no data: %w", callErr)
	}
	buf := make([]byte, 4)
	ptr, _, lockErr := procGlobalLock.Call(handle)
	if ptr == 0 {
		return 0, fmt.Errorf("GlobalLock(Preferred DropEffect) failed: %w", lockErr)
	}
	procRtlMoveMemory.Call(uintptr(unsafe.Pointer(&buf[0])), ptr, 4)
	procGlobalUnlock.Call(handle)
	return binary.LittleEndian.Uint32(buf), nil
}

func TestWriteClipboardFilesRoundTrip(t *testing.T) {
	dir := t.TempDir()
	fileA := filepath.Join(dir, "普通 文件 [a] (1) #2.txt")
	if err := os.WriteFile(fileA, []byte("clipboard round trip"), 0600); err != nil {
		t.Fatal(err)
	}
	subdir := filepath.Join(dir, "子 目录")
	if err := os.Mkdir(subdir, 0755); err != nil {
		t.Fatal(err)
	}
	fileB := filepath.Join(subdir, "second file.md")
	if err := os.WriteFile(fileB, []byte("second"), 0600); err != nil {
		t.Fatal(err)
	}

	err := WriteClipboardFiles([]string{fileA, subdir})
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Skipf("no interactive clipboard in CI: %v", err)
		}
		t.Fatalf("WriteClipboardFiles failed: %v", err)
	}

	paths, err := ReadCFDropFiles(t)
	if err != nil {
		t.Fatalf("ReadCFDropFiles failed: %v", err)
	}
	want := []string{fileA, subdir}
	if len(paths) != len(want) {
		t.Fatalf("clipboard paths = %q, want %q", paths, want)
	}
	for i := range want {
		if paths[i] != want[i] {
			t.Errorf("clipboard paths[%d] = %q, want %q", i, paths[i], want[i])
		}
	}

	effect, err := ReadPreferredDropEffect(t)
	if err != nil {
		t.Fatalf("ReadPreferredDropEffect failed: %v", err)
	}
	if effect != dropEffectCopy {
		t.Errorf("Preferred DropEffect = %d, want DROPEFFECT_COPY (1)", effect)
	}
}

func TestWriteClipboardFilesRejectsMissingPaths(t *testing.T) {
	err := WriteClipboardFiles([]string{`C:\definitely\not\here\missing-file-9d3f.txt`})
	if err == nil {
		t.Fatal("WriteClipboardFiles accepted a nonexistent path, want E_USAGE")
	}
	// The stat guard runs before any Win32 call, so a headless run fails here too.
	if want := "not an existing local file"; !strings.Contains(err.Error(), want) {
		t.Errorf("error = %q, want it to contain %q", err.Error(), want)
	}
}

func TestWriteClipboardFilesRejectsEmptyList(t *testing.T) {
	if err := WriteClipboardFiles(nil); err == nil {
		t.Fatal("WriteClipboardFiles(nil) = no error, want E_USAGE")
	}
	if err := WriteClipboardFiles([]string{" "}); err == nil {
		t.Fatal("WriteClipboardFiles([\" \"]) = no error, want E_USAGE")
	}
}
