// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build !windows

package fileclipboard

import "fmt"

// WriteClipboardFiles is Windows-only: macOS and Linux write the native file
// clipboard from the Electron main process (public.file-url bplist /
// text/uri-list + x-special/gnome-copied-files).
func WriteClipboardFiles(paths []string) error {
	return fmt.Errorf("E_UNSUPPORTED: writing native CF_HDROP files is only supported on Windows")
}
