// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package fileclipboard

import (
	"encoding/binary"
	"strings"
	"testing"
)

func TestBuildCFDropFilesHeader(t *testing.T) {
	buf, err := BuildCFDropFiles([]string{"C:\\tmp\\a.txt"})
	if err != nil {
		t.Fatal(err)
	}
	if len(buf) < dropfilesHeaderSize {
		t.Fatalf("payload is %d bytes, want at least the %d-byte header", len(buf), dropfilesHeaderSize)
	}
	if got := binary.LittleEndian.Uint32(buf[0:4]); got != 20 {
		t.Errorf("pFiles = %d, want 20", got)
	}
	if anyNonZero(buf[4:12]) {
		t.Errorf("pt = %v, want {0, 0}", buf[4:12])
	}
	if got := binary.LittleEndian.Uint32(buf[12:16]); got != 0 {
		t.Errorf("fNC = %d, want 0", got)
	}
	if got := binary.LittleEndian.Uint32(buf[16:20]); got != 1 {
		t.Errorf("fWide = %d, want 1", got)
	}
}

func anyNonZero(b []byte) bool {
	for _, v := range b {
		if v != 0 {
			return true
		}
	}
	return false
}

func TestNormalizeDropPathsEmptyList(t *testing.T) {
	for _, paths := range [][]string{nil, {}, {""}, {" ", ""}} {
		_, err := NormalizeDropPaths(paths)
		if err == nil {
			t.Errorf("NormalizeDropPaths(%v) = no error, want E_USAGE for an empty path list", paths)
		}
		if err != nil && !strings.HasPrefix(err.Error(), "E_USAGE") {
			t.Errorf("NormalizeDropPaths(%v) error = %q, want E_USAGE", paths, err)
		}
	}
}

func TestNormalizeDropPathsCleansSeparators(t *testing.T) {
	normalized, err := NormalizeDropPaths([]string{"", "C:/tmp//子 目录/a b.txt", " D:\\work\\report.md ", "\n"})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"C:\\tmp\\子 目录\\a b.txt", "D:\\work\\report.md"}
	if len(normalized) != len(want) {
		t.Fatalf("NormalizeDropPaths = %q, want %q", normalized, want)
	}
	for i := range want {
		if normalized[i] != want[i] {
			t.Errorf("normalized[%d] = %q, want %q", i, normalized[i], want[i])
		}
	}
}

func TestBuildCFDropFilesRoundTrip(t *testing.T) {
	cases := [][]string{
		{"C:\\tmp\\a.txt"},
		{"C:\\tmp\\a.txt", "C:\\tmp\\b.txt"},
		{"C:\\用户\\中文 目录\\文件 名字.md"},
		{"C:\\tmp\\[a] (1) #2.txt"},
		{"D:\\work\\a%b#c?d(e).png"},
	}
	for _, paths := range cases {
		buf, err := BuildCFDropFiles(paths)
		if err != nil {
			t.Fatalf("BuildCFDropFiles(%q) failed: %v", paths, err)
		}
		parsed, err := ParseCFDropFiles(buf)
		if err != nil {
			t.Fatalf("ParseCFDropFiles(%q) failed: %v", paths, err)
		}
		if len(parsed) != len(paths) {
			t.Fatalf("parsed %q from %q, count mismatch", parsed, paths)
		}
		for i := range paths {
			if parsed[i] != paths[i] {
				t.Errorf("parsed[%d] = %q, want %q", i, parsed[i], paths[i])
			}
		}
	}
}

func TestBuildCFDropFilesDoubleNullTerminator(t *testing.T) {
	buf, err := BuildCFDropFiles([]string{"C:\\tmp\\a.txt", "C:\\tmp\\b.txt"})
	if err != nil {
		t.Fatal(err)
	}
	if len(buf)%2 != 0 {
		t.Fatalf("payload length %d is not even", len(buf))
	}
	units := (len(buf) - dropfilesHeaderSize) / 2
	last := binary.LittleEndian.Uint16(buf[dropfilesHeaderSize+(units-1)*2:])
	secondLast := binary.LittleEndian.Uint16(buf[dropfilesHeaderSize+(units-2)*2:])
	if last != 0 || secondLast != 0 {
		t.Errorf("payload tail = [%d, %d], want double NUL (0, 0)", secondLast, last)
	}
}

func TestBuildCFDropFilesRejectsEmptyList(t *testing.T) {
	if _, err := BuildCFDropFiles(nil); err == nil {
		t.Fatal("BuildCFDropFiles(nil) = no error, want E_USAGE")
	}
	if _, err := BuildCFDropFiles([]string{""}); err == nil {
		t.Fatal("BuildCFDropFiles([\"\"]) = no error, want E_USAGE")
	}
}

func TestParseCFDropFilesRejectsMalformedPayloads(t *testing.T) {
	if _, err := ParseCFDropFiles(make([]byte, 10)); err == nil {
		t.Error("short payload accepted, want error")
	}
	short := make([]byte, dropfilesHeaderSize)
	binary.LittleEndian.PutUint32(short[0:4], 20)
	binary.LittleEndian.PutUint32(short[16:20], 1)
	if _, err := ParseCFDropFiles(short); err == nil {
		t.Error("header-only payload accepted, want error (no paths)")
	}

	badOffset := make([]byte, 30)
	binary.LittleEndian.PutUint32(badOffset[0:4], 26) // wrong pFiles
	binary.LittleEndian.PutUint32(badOffset[16:20], 1)
	if _, err := ParseCFDropFiles(badOffset); err == nil {
		t.Error("wrong pFiles accepted, want error")
	}

	badWide := make([]byte, 30)
	binary.LittleEndian.PutUint32(badWide[0:4], 20)
	binary.LittleEndian.PutUint32(badWide[16:20], 0) // ANSI payload
	if _, err := ParseCFDropFiles(badWide); err == nil {
		t.Error("fWide=0 accepted, want error")
	}
}
