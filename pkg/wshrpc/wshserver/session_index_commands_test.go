// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// P6c session-index maintenance RPC contract tests (sessionindexstats /
// sessionindexvacuum). The handlers resolve the app's default AI Sessions
// SQLite index, so every test redirects the WAVETERM_AI_SESSIONS_* env
// overrides to a temp library first — the real multi-GB library must never
// be opened, let alone vacuumed, from a test (N46/N47 isolation family).
package wshserver

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func p6cIsolateIndexEnv(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("WAVETERM_AI_SESSIONS_INDEX", filepath.Join(dir, "index.json"))
	t.Setenv("WAVETERM_AI_SESSIONS_META", filepath.Join(dir, "meta.json"))
	t.Setenv("WAVETERM_AI_SESSIONS_SQLITE_INDEX", filepath.Join(dir, "index-v2.sqlite"))
	return dir
}

func p6cSeedAndDelete(t *testing.T, sqlitePath, metaPath string) {
	t.Helper()
	ctx := context.Background()
	idx, err := aisessions.OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatalf("open seed index: %v", err)
	}
	defer idx.Close()
	bigText := strings.Repeat("rpc vacuum filler ", 9000) // ≈171KB per message
	seed := func(session string, rows int) aisessions.SessionSummary {
		summary := aisessions.SessionSummary{
			Key:         fmt.Sprintf("codex:%s:/tmp/%s.jsonl", session, session),
			ID:          session,
			Source:      "codex",
			Title:       "rpc vacuum " + session,
			ProjectPath: "/tmp/p6c",
			FilePath:    fmt.Sprintf("/tmp/%s.jsonl", session),
			MTime:       1,
			Size:        8,
		}
		messages := make([]aisessions.Message, 0, rows)
		for i := 1; i <= rows; i++ {
			messages = append(messages, aisessions.Message{Seq: i, Role: "user", Text: bigText})
		}
		if err := idx.SaveMessages(ctx, summary, messages); err != nil {
			t.Fatalf("seed %s: %v", session, err)
		}
		return summary
	}
	seeded := make([]aisessions.SessionSummary, 0, 10)
	for s := 0; s < 10; s++ {
		seeded = append(seeded, seed(fmt.Sprintf("p6c-rpc%02d", s), 2))
	}
	// Delete half so the file carries a real freelist for VACUUM to reclaim.
	for _, summary := range seeded[:5] {
		current, err := idx.GetSession(ctx, summary.Key)
		if err != nil {
			t.Fatalf("GetSession(%s): %v", summary.Key, err)
		}
		if err := idx.DeleteSessionDataPermanently(ctx, current); err != nil {
			t.Fatalf("delete %s: %v", summary.Key, err)
		}
	}
}

// TestSessionIndexStatsAndVacuumRoundTrip runs the real VACUUM in an isolated
// library: seed → delete → freelist > 0 → stats → confirm gate → vacuum →
// file shrinks, freelist zero, result fields populated.
func TestSessionIndexStatsAndVacuumRoundTrip(t *testing.T) {
	dir := p6cIsolateIndexEnv(t)
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	metaPath := filepath.Join(dir, "meta.json")
	p6cSeedAndDelete(t, sqlitePath, metaPath)
	ctx := context.Background()
	ws := &WshServer{}

	// Stats must report a positive freelist after the deletions.
	stats, err := ws.SessionIndexStatsCommand(ctx, wshrpc.SessionIndexStatsRequest{})
	if err != nil {
		t.Fatalf("SessionIndexStatsCommand: %v", err)
	}
	if stats.Version == 0 || stats.Path != sqlitePath {
		t.Fatalf("stats = %+v, want version>0 and path %q", stats, sqlitePath)
	}
	if stats.FreelistPages <= 0 {
		t.Fatalf("stats freelist = %d pages, want > 0 after deletions", stats.FreelistPages)
	}
	if stats.FileBytes <= 0 || stats.PageBytes <= 0 || stats.FreelistBytes != stats.FreelistPages*stats.PageBytes {
		t.Fatalf("stats inconsistent: %+v", stats)
	}

	// Confirm gate: the admin write must refuse without confirm=true.
	_, err = ws.SessionIndexVacuumCommand(ctx, wshrpc.SessionIndexVacuumRequest{})
	if err == nil || !strings.Contains(err.Error(), "E_CONFIRM_REQUIRED") {
		t.Fatalf("vacuum without confirm = %v, want E_CONFIRM_REQUIRED", err)
	}

	// Real vacuum: file shrinks, freelist drains, before/after reported.
	result, err := ws.SessionIndexVacuumCommand(ctx, wshrpc.SessionIndexVacuumRequest{Confirm: true})
	if err != nil {
		t.Fatalf("SessionIndexVacuumCommand: %v", err)
	}
	if result.Path != sqlitePath {
		t.Fatalf("vacuum path = %q, want %q", result.Path, sqlitePath)
	}
	if result.AfterFileBytes >= result.BeforeFileBytes {
		t.Fatalf("file did not shrink: before=%d after=%d", result.BeforeFileBytes, result.AfterFileBytes)
	}
	if result.ReclaimedBytes <= 0 || result.ElapsedMs < 0 {
		t.Fatalf("vacuum result inconsistent: %+v", result)
	}
	t.Logf("P6c RPC vacuum: before=%d after=%d reclaimed=%d elapsed=%dms (freelist %d→0 pages)",
		result.BeforeFileBytes, result.AfterFileBytes, result.ReclaimedBytes, result.ElapsedMs, stats.FreelistPages)

	// After a completed vacuum, stats must agree the freelist is empty.
	after, err := ws.SessionIndexStatsCommand(ctx, wshrpc.SessionIndexStatsRequest{})
	if err != nil {
		t.Fatalf("stats after: %v", err)
	}
	if after.FreelistPages != 0 {
		t.Fatalf("freelist after vacuum = %d pages, want 0", after.FreelistPages)
	}
	if after.FileBytes >= stats.FileBytes {
		t.Fatalf("stats file did not shrink: before=%d after=%d", stats.FileBytes, after.FileBytes)
	}
}
