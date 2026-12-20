// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestProjectAdapterStatCacheInvalidationAndParallelOrder(t *testing.T) {
	tmp := t.TempDir()
	p1 := filepath.Join(tmp, "a_INBOX.md")
	p2 := filepath.Join(tmp, "b_INBOX.md")
	if err := os.WriteFile(p1, []byte("- [ ] Task A1\n- [ ] [GATE] Gate A2\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p2, []byte("- [ ] Task B1\n"), 0644); err != nil {
		t.Fatal(err)
	}

	ad1 := NewProjectMarkdownAdapter(ProjectSourceConfig{ID: "src-a", Project: "a", Path: p1})
	ad2 := NewProjectMarkdownAdapter(ProjectSourceConfig{ID: "src-b", Project: "b", Path: p2})
	mgr := NewManager("", ad1, ad2)
	ctx := context.Background()

	// Parallel List must preserve deterministic adapter registration order (src-a before src-b).
	recs1, err := mgr.List(ctx, ListFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(recs1) != 3 || recs1[0].SourceID != "src-a" || recs1[2].SourceID != "src-b" {
		t.Fatalf("unexpected parallel ordering: %+v", recs1)
	}

	// Second call hits stat cache and returns identical deep-copied records.
	recs2, err := mgr.List(ctx, ListFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(recs2) != 3 || recs2[1].ID != recs1[1].ID || recs2[1].LineHash != recs1[1].LineHash {
		t.Fatalf("cached list mismatch: %+v", recs2)
	}

	// Confirmed Apply invalidates cache immediately even within same filesystem mtime tick.
	_, err = mgr.Apply(ctx, ApplyRequest{
		RecordID:  recs1[1].ID,
		ActionKey: "authorize",
		Confirm:   true,
	})
	if err != nil {
		t.Fatal(err)
	}
	recsAfterApply, err := mgr.List(ctx, ListFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if recsAfterApply[1].Status != StatusDone {
		t.Fatalf("expected cache invalidated after Apply, got status=%q", recsAfterApply[1].Status)
	}

	// External edit changing size/mtime busts cache cleanly.
	time.Sleep(15 * time.Millisecond)
	if err := os.WriteFile(p2, []byte("- [ ] Task B1\n- [ ] Task B2 external\n"), 0644); err != nil {
		t.Fatal(err)
	}
	recsAfterExternal, err := mgr.List(ctx, ListFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(recsAfterExternal) != 4 {
		t.Fatalf("expected 4 records after external write, got %d", len(recsAfterExternal))
	}
}

func BenchmarkManagerListParallelCached(b *testing.B) {
	tmp := b.TempDir()
	var adapters []SourceAdapter
	var body strings.Builder
	for i := 0; i < 80; i++ {
		fmt.Fprintf(&body, "- [ ] Task %d @nita #perf\n", i)
	}
	content := []byte(body.String())
	for s := 0; s < 8; s++ {
		p := filepath.Join(tmp, fmt.Sprintf("proj-%d-INBOX.md", s))
		if err := os.WriteFile(p, content, 0644); err != nil {
			b.Fatal(err)
		}
		adapters = append(adapters, NewProjectMarkdownAdapter(ProjectSourceConfig{
			ID:      fmt.Sprintf("proj-%d", s),
			Project: fmt.Sprintf("proj-%d", s),
			Path:    p,
		}))
	}
	mgr := NewManager("", adapters...)
	ctx := context.Background()
	// Warm stat cache once
	if _, err := mgr.List(ctx, ListFilter{}); err != nil {
		b.Fatal(err)
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		recs, err := mgr.List(ctx, ListFilter{})
		if err != nil || len(recs) != 640 {
			b.Fatalf("unexpected bench result len=%d err=%v", len(recs), err)
		}
	}
}
