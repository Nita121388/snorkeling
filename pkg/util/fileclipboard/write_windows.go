// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package fileclipboard

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	gmemGHND            = 0x0042 // GMEM_MOVEABLE | GMEM_ZEROINIT
	dropEffectCopy      = 1      // DROPEFFECT_COPY ("copy", never move)
	openAttempts        = 5
	openRetryDelay      = 20 * time.Millisecond
	preferredFormatName = "Preferred DropEffect"
)

var (
	modUser32   = windows.NewLazySystemDLL("user32.dll")
	modKernel32 = windows.NewLazySystemDLL("kernel32.dll")

	procOpenClipboard            = modUser32.NewProc("OpenClipboard")
	procCloseClipboard           = modUser32.NewProc("CloseClipboard")
	procEmptyClipboard           = modUser32.NewProc("EmptyClipboard")
	procSetClipboardData         = modUser32.NewProc("SetClipboardData")
	procGetClipboardData         = modUser32.NewProc("GetClipboardData")
	procRegisterClipboardFormatW = modUser32.NewProc("RegisterClipboardFormatW")

	procGlobalAlloc   = modKernel32.NewProc("GlobalAlloc")
	procGlobalLock    = modKernel32.NewProc("GlobalLock")
	procGlobalUnlock  = modKernel32.NewProc("GlobalUnlock")
	procGlobalFree    = modKernel32.NewProc("GlobalFree")
	procGlobalSize    = modKernel32.NewProc("GlobalSize")
	procRtlMoveMemory = modKernel32.NewProc("RtlMoveMemory")
)

var (
	preferredFormatIDOnce  sync.Once
	preferredFormatID      uint32
	preferredFormatIDError error
)

// WriteClipboardFiles copies the given local files/directories onto the
// Windows system clipboard as a native CF_HDROP file list with
// "Preferred DropEffect" = DROPEFFECT_COPY (1), so paste targets (Explorer,
// chat apps, file pickers) receive the files themselves, not path text.
//
// Every path must exist on this machine (os.Stat; regular files and
// directories are both allowed). Remote URIs and shell expansion are never
// accepted: this is a local desktop clipboard write, not a path-text helper.
func WriteClipboardFiles(paths []string) error {
	normalized, err := NormalizeDropPaths(paths)
	if err != nil {
		return err
	}
	for i, p := range normalized {
		absPath, absErr := filepath.Abs(p)
		if absErr != nil {
			return fmt.Errorf("E_USAGE: cannot resolve absolute path for %q: %w", p, absErr)
		}
		if _, statErr := os.Stat(absPath); statErr != nil {
			return fmt.Errorf("E_USAGE: path %q is not an existing local file or directory: %w", absPath, statErr)
		}
		normalized[i] = absPath
	}
	payload, err := BuildCFDropFiles(normalized)
	if err != nil {
		return err
	}
	// OpenClipboard / EmptyClipboard / SetClipboardData / CloseClipboard are
	// bound to the calling OS thread in Win32; pin the goroutine so preemption
	// cannot split the sequence across threads.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if err := openClipboardWithRetry(openAttempts, openRetryDelay); err != nil {
		return err
	}
	defer procCloseClipboard.Call()

	if rc, _, callErr := procEmptyClipboard.Call(); rc == 0 {
		return fmt.Errorf("E_INTERNAL: EmptyClipboard failed: %w", callErr)
	}
	// CF_HDROP: ownership transfers to the system on success (never freed here).
	if err := setClipboardData(cfHDROP, payload, "CF_HDROP"); err != nil {
		return err
	}
	formatID, err := registerPreferredDropEffectFormat()
	if err != nil {
		return err
	}
	effect := make([]byte, 4)
	effect[0] = dropEffectCopy
	if err := setClipboardData(formatID, effect, preferredFormatName); err != nil {
		return err
	}
	return nil
}

func openClipboardWithRetry(attempts int, delay time.Duration) error {
	var lastErr error
	for i := 0; i < attempts; i++ {
		rc, _, callErr := procOpenClipboard.Call(0)
		if rc != 0 {
			return nil
		}
		lastErr = callErr
		if i+1 < attempts {
			time.Sleep(delay)
		}
	}
	return fmt.Errorf("E_BUSY: OpenClipboard failed after %d attempts: %w", attempts, lastErr)
}

func registerPreferredDropEffectFormat() (uint32, error) {
	preferredFormatIDOnce.Do(func() {
		procs := []*windows.LazyProc{procRegisterClipboardFormatW, procGlobalLock, procRtlMoveMemory}
		for _, proc := range procs {
			if err := proc.Find(); err != nil {
				preferredFormatIDError = err
				return
			}
		}
		namePtr := windows.StringToUTF16Ptr(preferredFormatName)
		rc, _, callErr := procRegisterClipboardFormatW.Call(uintptr(unsafe.Pointer(namePtr)))
		if rc == 0 {
			preferredFormatIDError = fmt.Errorf("E_INTERNAL: RegisterClipboardFormatW(%q) failed: %w", preferredFormatName, callErr)
			return
		}
		preferredFormatID = uint32(rc)
	})
	if preferredFormatIDError != nil {
		return 0, preferredFormatIDError
	}
	return preferredFormatID, nil
}

// setClipboardData allocates a GHND global block, copies payload into it and
// hands it to SetClipboardData. On success the system owns the memory and the
// block must NOT be freed; only the failure path calls GlobalFree.
func setClipboardData(format uint32, payload []byte, label string) error {
	if len(payload) == 0 {
		return fmt.Errorf("E_USAGE: empty payload for clipboard format %s", label)
	}
	if err := procRtlMoveMemory.Find(); err != nil {
		return fmt.Errorf("E_INTERNAL: kernel32 RtlMoveMemory unavailable: %w", err)
	}
	hMem, _, allocErr := procGlobalAlloc.Call(gmemGHND, uintptr(len(payload)))
	if hMem == 0 {
		return fmt.Errorf("E_INTERNAL: GlobalAlloc(%s) failed: %w", label, allocErr)
	}
	ptr, _, lockErr := procGlobalLock.Call(hMem)
	if ptr == 0 {
		procGlobalFree.Call(hMem)
		return fmt.Errorf("E_INTERNAL: GlobalLock(%s) failed: %w", label, lockErr)
	}
	procRtlMoveMemory.Call(ptr, uintptr(unsafe.Pointer(&payload[0])), uintptr(len(payload)))
	procGlobalUnlock.Call(hMem)
	rc, _, setErr := procSetClipboardData.Call(uintptr(format), hMem)
	if rc == 0 {
		procGlobalFree.Call(hMem)
		return fmt.Errorf("E_INTERNAL: SetClipboardData(%s) failed: %w", label, setErr)
	}
	return nil
}
