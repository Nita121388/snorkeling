// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestReadTailFromLargeActiveJSONL(t *testing.T) {
	tmp := t.TempDir()
	path := filepath.Join(tmp, "large-active.jsonl")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	// Write ~2MB of early filler lines so offset seeking is exercised.
	filler := strings.Repeat("x", 1024)
	for i := 0; i < 2000; i++ {
		_, _ = fmt.Fprintf(f, `{"type":"message","timestamp":"2026-12-20T00:00:00Z","message":{"role":"assistant","content":"old-%d-%s"}}`+"\n", i, filler)
	}
	_, _ = f.WriteString(`{"type":"message","timestamp":"2026-12-20T23:00:01Z","message":{"role":"user","content":[{"type":"text","text":"final user question"}]}}` + "\n")
	_, _ = f.WriteString(`{"type":"message","timestamp":"2026-12-20T23:00:05Z","message":{"role":"assistant","content":[{"type":"text","text":"final assistant answer"}]}}` + "\n")
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}

	res, err := ReadTailFromFile(path, 2, 64*1024)
	if err != nil {
		t.Fatalf("ReadTailFromFile failed: %v", err)
	}
	if !res.Truncated {
		t.Fatal("expected Truncated=true for 2MB file with 64KB tail window")
	}
	if res.ScannedBytes > 64*1024 {
		t.Fatalf("scanned more than maxBytes window: %d", res.ScannedBytes)
	}
	if len(res.Rows) != 2 {
		t.Fatalf("expected 2 trailing rows, got %d: %+v", len(res.Rows), res.Rows)
	}
	if res.Rows[0].Role != "user" || res.Rows[0].Text != "final user question" {
		t.Fatalf("unexpected row[0]: %+v", res.Rows[0])
	}
	if res.Rows[1].Role != "assistant" || res.Rows[1].Text != "final assistant answer" {
		t.Fatalf("unexpected row[1]: %+v", res.Rows[1])
	}
}

func BenchmarkReadTailFromFile20MB(b *testing.B) {
	tmp := b.TempDir()
	path := filepath.Join(tmp, "active-20mb.jsonl")
	f, err := os.Create(path)
	if err != nil {
		b.Fatal(err)
	}
	line := `{"type":"message","timestamp":"2026-12-20T00:00:00Z","message":{"role":"assistant","content":"` + strings.Repeat("a", 1900) + `"}}` + "\n"
	for i := 0; i < 10000; i++ {
		_, _ = f.WriteString(line)
	}
	_ = f.Close()

	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		res, err := ReadTailFromFile(path, 8, 256*1024)
		if err != nil || len(res.Rows) != 8 {
			b.Fatalf("bench failed: len=%d err=%v", len(res.Rows), err)
		}
	}
}
