// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package fileclipboard writes real local files (not path text) onto the
// system clipboard. On Windows this produces a native CF_HDROP file list with
// "Preferred DropEffect" = copy, so Explorer, chat apps and upload dialogs
// paste the files themselves. macOS and Linux are handled by the Electron main
// process (emain-ipc.ts); on those platforms WriteClipboardFiles returns an
// unsupported error.
package fileclipboard

import (
	"encoding/binary"
	"fmt"
	"path/filepath"
	"strings"
	"unicode/utf16"
)

// dropfilesHeaderSize is the size of the Win32 DROPFILES struct:
// pFiles (uint32, 4) + pt (POINT, 8) + fNC (uint32, 4) + fWide (uint32, 4).
const dropfilesHeaderSize = 20

// cfHDROP is the predefined Windows clipboard format for a file list.
const cfHDROP = 15

// NormalizeDropPaths cleans the caller's path list for a CF_HDROP payload:
// blank entries are dropped, separators are normalized to the backslash that
// CF_HDROP requires, and an empty result is a caller error.
func NormalizeDropPaths(paths []string) ([]string, error) {
	out := make([]string, 0, len(paths))
	for _, p := range paths {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		cleaned := filepath.Clean(p)
		// CF_HDROP always uses Windows backslash separators, even when these
		// pure helpers are exercised on another platform (tests, round-trips).
		cleaned = strings.ReplaceAll(cleaned, "/", "\\")
		out = append(out, cleaned)
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("E_USAGE: at least one non-empty file path is required")
	}
	return out, nil
}

// BuildCFDropFiles builds the CF_HDROP clipboard payload: a 20-byte DROPFILES
// header (pFiles=20, pt={0,0}, fNC=0, fWide=1) followed by the UTF-16LE path
// list, each path NUL-terminated and the list closed by a second NUL.
func BuildCFDropFiles(paths []string) ([]byte, error) {
	normalized, err := NormalizeDropPaths(paths)
	if err != nil {
		return nil, err
	}
	units := make([]uint16, 0, len(normalized)*16)
	for _, p := range normalized {
		units = append(units, utf16.Encode([]rune(p))...)
		units = append(units, 0) // single NUL terminates one path
	}
	units = append(units, 0) // extra NUL terminates the list (double NUL)
	buf := make([]byte, dropfilesHeaderSize+len(units)*2)
	binary.LittleEndian.PutUint32(buf[0:4], dropfilesHeaderSize)
	// pt = {0, 0} (bytes 4..12) and fNC = 0 (bytes 12..16) stay zero.
	binary.LittleEndian.PutUint32(buf[16:20], 1) // fWide = 1 (UTF-16LE)
	for i, u := range units {
		binary.LittleEndian.PutUint16(buf[dropfilesHeaderSize+i*2:], u)
	}
	return buf, nil
}

// ParseCFDropFiles decodes a CF_HDROP payload (the pure inverse of
// BuildCFDropFiles). It validates the DROPFILES header and the double-NUL
// terminated UTF-16LE path list; it is used by tests and the Windows clipboard
// round-trip check.
func ParseCFDropFiles(buf []byte) ([]string, error) {
	if len(buf) < dropfilesHeaderSize {
		return nil, fmt.Errorf("E_USAGE: CF_HDROP payload is %d bytes, shorter than the %d-byte DROPFILES header", len(buf), dropfilesHeaderSize)
	}
	pFiles := binary.LittleEndian.Uint32(buf[0:4])
	fWide := binary.LittleEndian.Uint32(buf[16:20])
	if pFiles != dropfilesHeaderSize {
		return nil, fmt.Errorf("E_USAGE: DROPFILES pFiles = %d, want %d", pFiles, dropfilesHeaderSize)
	}
	if fWide != 1 {
		return nil, fmt.Errorf("E_USAGE: unsupported CF_HDROP payload: fWide = %d, want 1 (UTF-16LE)", fWide)
	}
	payload := buf[pFiles:]
	units := make([]uint16, len(payload)/2)
	for i := range units {
		units[i] = binary.LittleEndian.Uint16(payload[i*2:])
	}
	var (
		paths   []string
		current []uint16
	)
	for _, u := range units {
		if u == 0 {
			if len(current) == 0 {
				break // double NUL: end of the path list
			}
			paths = append(paths, string(utf16.Decode(current)))
			current = current[:0]
			continue
		}
		current = append(current, u)
	}
	if len(paths) == 0 {
		return nil, fmt.Errorf("E_USAGE: CF_HDROP payload contains no paths")
	}
	return paths, nil
}
