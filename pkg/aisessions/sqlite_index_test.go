// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestSQLiteIndexMigratesMetaJSONAndManagerAppliesIt(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	indexPath := filepath.Join(dir, "index.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionKey := "codex:sqlite-meta:/tmp/sqlite-meta.jsonl"
	if err := os.WriteFile(metaPath, []byte(`{
  "version": 1,
  "sessions": {
    "`+sessionKey+`": {
      "marked": true,
      "note": "important note",
      "updatedAt": 1770000000000
    }
  }
}`), 0600); err != nil {
		t.Fatal(err)
	}
	provider := &cacheProvider{
		source: SourceCodex,
		summaries: []SessionSummary{
			{Key: sessionKey, ID: "sqlite-meta", Source: SourceCodex, FilePath: "/tmp/sqlite-meta.jsonl", MTime: 1, Size: 10},
		},
		messages: []Message{{Seq: 1, Role: RoleUser, Text: "hello"}},
	}
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{provider},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})

	summary, err := manager.Summary(context.Background(), "sqlite-meta", false)
	if err != nil {
		t.Fatal(err)
	}
	if !summary.Marked || summary.Note != "important note" {
		t.Fatalf("expected migrated meta on summary, got %#v", summary)
	}
	if _, err := os.Stat(sqlitePath); err != nil {
		t.Fatalf("expected sqlite index at %q: %v", sqlitePath, err)
	}
	matches, err := filepath.Glob(filepath.Join(dir, "meta.json.backup-before-sqlite-*"))
	if err != nil {
		t.Fatal(err)
	}
	if len(matches) != 1 {
		t.Fatalf("expected one meta backup, got %d: %#v", len(matches), matches)
	}
}

func TestManagerNoteAndMarkDualWriteSQLiteAndMetaJSON(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	indexPath := filepath.Join(dir, "index.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionKey := "codex:dual-write:/tmp/dual-write.jsonl"
	provider := &cacheProvider{
		source: SourceCodex,
		summaries: []SessionSummary{
			{Key: sessionKey, ID: "dual-write", Source: SourceCodex, FilePath: "/tmp/dual-write.jsonl", MTime: 1, Size: 10},
		},
		messages: []Message{{Seq: 1, Role: RoleUser, Text: "hello"}},
	}
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{provider},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})

	if _, err := manager.Note(context.Background(), "dual-write", "sqlite note"); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Mark(context.Background(), "dual-write", true); err != nil {
		t.Fatal(err)
	}
	summary, err := manager.Summary(context.Background(), "dual-write", false)
	if err != nil {
		t.Fatal(err)
	}
	if !summary.Marked || summary.Note != "sqlite note" {
		t.Fatalf("expected sqlite meta after dual-write, got %#v", summary)
	}
	metaBytes, err := os.ReadFile(metaPath)
	if err != nil {
		t.Fatal(err)
	}
	metaText := string(metaBytes)
	if !strings.Contains(metaText, "sqlite note") || !strings.Contains(metaText, `"marked": true`) {
		t.Fatalf("expected meta.json dual-write, got %s", metaText)
	}
}

func TestManagerLoadUsesSQLiteMessageCache(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	indexPath := filepath.Join(dir, "index.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	summary := SessionSummary{
		Key:      "codex:sqlite-cache:/tmp/sqlite-cache.jsonl",
		ID:       "sqlite-cache",
		Source:   SourceCodex,
		FilePath: "/tmp/sqlite-cache.jsonl",
		MTime:    1,
		Size:     10,
	}
	provider := &cacheProvider{
		source:    SourceCodex,
		summaries: []SessionSummary{summary},
		messages:  []Message{{Seq: 1, Role: RoleUser, Text: "fresh"}},
	}
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{provider},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})

	if _, err := manager.Load(context.Background(), "sqlite-cache", LoadOptions{}); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Load(context.Background(), "sqlite-cache", LoadOptions{}); err != nil {
		t.Fatal(err)
	}
	if provider.loadMessagesHit != 1 {
		t.Fatalf("expected sqlite message cache hit, provider loads=%d", provider.loadMessagesHit)
	}

	provider.summaries[0].Size = 11
	if _, err := manager.Load(context.Background(), "sqlite-cache", LoadOptions{}); err != nil {
		t.Fatal(err)
	}
	if provider.loadMessagesHit != 2 {
		t.Fatalf("expected sqlite cache invalidation after size change, provider loads=%d", provider.loadMessagesHit)
	}
}

func TestSQLiteIndexRenamesCorruptDatabaseAndRestoresMeta(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionKey := "codex:corrupt:/tmp/corrupt.jsonl"
	if err := os.WriteFile(metaPath, []byte(`{
  "version": 1,
  "sessions": {
    "`+sessionKey+`": {
      "note": "restored note",
      "updatedAt": 1770000000000
    }
  }
}`), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(sqlitePath, []byte("not sqlite"), 0600); err != nil {
		t.Fatal(err)
	}
	idx, err := OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	summary := SessionSummary{Key: sessionKey}
	if err := idx.ApplyMeta(context.Background(), &summary); err != nil {
		t.Fatal(err)
	}
	if summary.Note != "restored note" {
		t.Fatalf("expected restored note, got %#v", summary)
	}
	matches, err := filepath.Glob(filepath.Join(dir, "index-v2.corrupt-*.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	if len(matches) != 1 {
		t.Fatalf("expected one renamed corrupt sqlite file, got %#v", matches)
	}
}

func TestSQLiteIndexKeepsExistingMetaWhenMetaJSONCorrupt(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionKey := "codex:corrupt-meta:/tmp/corrupt-meta.jsonl"
	if err := os.WriteFile(metaPath, []byte(`{
  "version": 1,
  "sessions": {
    "`+sessionKey+`": {
      "note": "sqlite survives",
      "updatedAt": 1770000000000
    }
  }
}`), 0600); err != nil {
		t.Fatal(err)
	}
	idx, err := OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	_ = idx.Close()
	if err := os.WriteFile(metaPath, []byte(`{"version": 1,`), 0600); err != nil {
		t.Fatal(err)
	}
	idx, err = OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	summary := SessionSummary{Key: sessionKey}
	if err := idx.ApplyMeta(context.Background(), &summary); err != nil {
		t.Fatal(err)
	}
	if summary.Note != "sqlite survives" {
		t.Fatalf("expected existing sqlite note to survive corrupt meta json, got %#v", summary)
	}
}

func TestManagerDoesNotOverwriteCorruptMetaJSON(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	indexPath := filepath.Join(dir, "index.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	corruptMeta := []byte(`{"version": 1,`)
	if err := os.WriteFile(metaPath, corruptMeta, 0600); err != nil {
		t.Fatal(err)
	}
	sessionKey := "codex:corrupt-meta-write:/tmp/corrupt-meta-write.jsonl"
	provider := &cacheProvider{
		source: SourceCodex,
		summaries: []SessionSummary{
			{Key: sessionKey, ID: "corrupt-meta-write", Source: SourceCodex, FilePath: "/tmp/corrupt-meta-write.jsonl", MTime: 1, Size: 10},
		},
		messages: []Message{{Seq: 1, Role: RoleUser, Text: "hello"}},
	}
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{provider},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})

	summary, err := manager.Note(context.Background(), "corrupt-meta-write", "sqlite only")
	if err != nil {
		t.Fatal(err)
	}
	if summary.Note != "sqlite only" {
		t.Fatalf("expected note written to sqlite, got %#v", summary)
	}
	after, err := os.ReadFile(metaPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(after) != string(corruptMeta) {
		t.Fatalf("expected corrupt meta json to be preserved, got %q", string(after))
	}
	summary, err = manager.Summary(context.Background(), "corrupt-meta-write", false)
	if err != nil {
		t.Fatal(err)
	}
	if summary.Note != "sqlite only" {
		t.Fatalf("expected sqlite note after corrupt meta json was preserved, got %#v", summary)
	}
}

func TestSQLiteIndexDoesNotRenameHealthyDatabaseWhenMetaBackupFails(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("chmod write-denial simulation is POSIX-only")
	}
	dir := t.TempDir()
	dbDir := filepath.Join(dir, "db")
	metaDir := filepath.Join(dir, "meta")
	if err := os.MkdirAll(dbDir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(metaDir, 0700); err != nil {
		t.Fatal(err)
	}
	sqlitePath := filepath.Join(dbDir, "index-v2.sqlite")
	noMetaPath := filepath.Join(dbDir, "missing-meta.json")
	metaPath := filepath.Join(metaDir, "meta.json")
	sessionKey := "codex:healthy-sqlite:/tmp/healthy-sqlite.jsonl"
	if err := os.WriteFile(metaPath, []byte(`{
  "version": 1,
  "sessions": {
    "`+sessionKey+`": {
      "note": "healthy",
      "updatedAt": 1770000000000
    }
  }
}`), 0600); err != nil {
		t.Fatal(err)
	}
	idx, err := OpenSQLiteIndex(sqlitePath, noMetaPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(metaDir, 0500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = os.Chmod(metaDir, 0700)
	})

	idx, err = OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatalf("expected healthy sqlite database to open even when meta backup cannot be written: %v", err)
	}
	defer idx.Close()
	if _, statErr := os.Stat(sqlitePath); statErr != nil {
		t.Fatalf("expected healthy sqlite database to remain in place: %v", statErr)
	}
	matches, globErr := filepath.Glob(filepath.Join(dbDir, "index-v2.corrupt-*.sqlite"))
	if globErr != nil {
		t.Fatal(globErr)
	}
	if len(matches) != 0 {
		t.Fatalf("expected healthy sqlite database not to be renamed, got %#v", matches)
	}
	summary := SessionSummary{Key: sessionKey}
	if err := idx.ApplyMeta(context.Background(), &summary); err != nil {
		t.Fatal(err)
	}
	if summary.Note != "" {
		t.Fatalf("expected meta migration to be skipped when backup fails, got %#v", summary)
	}
}

func TestManagerIndexAndSearchUseSQLiteWithoutJSONIndex(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	indexPath := filepath.Join(dir, "index.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionPath := filepath.Join(dir, "session.jsonl")
	if err := os.WriteFile(sessionPath, []byte(
		`{"timestamp":"2026-03-06T21:50:12Z","type":"session_meta","payload":{"id":"sqlite-search","cwd":"/tmp/project"}}`+"\n"+
			`{"timestamp":"2026-03-06T21:50:13Z","type":"response_item","payload":{"type":"message","role":"user","content":"Find the sqlite needle"}}`+"\n",
	), 0600); err != nil {
		t.Fatal(err)
	}
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{NewCodexProvider(dir)},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})
	stats, errs := manager.Index(context.Background())
	if len(errs) > 0 {
		t.Fatalf("unexpected index errors: %v", errs)
	}
	if stats.Summaries != 1 || stats.FullTextIndexed != 1 {
		t.Fatalf("unexpected sqlite index stats: %#v", stats)
	}
	if _, err := os.Stat(indexPath); !os.IsNotExist(err) {
		t.Fatalf("expected legacy json index not to be created, stat err=%v", err)
	}
	results, err := manager.Search(context.Background(), SearchOptions{Query: "needle", Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 1 || results[0].ID != "sqlite-search" {
		t.Fatalf("unexpected sqlite search results: %#v", results)
	}
}

func TestManagerSearchFallsBackWhenSQLiteHasNoSummaries(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	indexPath := filepath.Join(dir, "index.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionPath := filepath.Join(dir, "session.jsonl")
	if err := os.WriteFile(sessionPath, []byte(
		`{"timestamp":"2026-03-06T21:50:12Z","type":"session_meta","payload":{"id":"fallback-search","cwd":"/tmp/project"}}`+"\n"+
			`{"timestamp":"2026-03-06T21:50:13Z","type":"response_item","payload":{"type":"message","role":"user","content":"Fallback search title"}}`+"\n",
	), 0600); err != nil {
		t.Fatal(err)
	}
	if idx, err := OpenSQLiteIndex(sqlitePath, metaPath); err != nil {
		t.Fatal(err)
	} else {
		_ = idx.Close()
	}
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{NewCodexProvider(dir)},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})

	results, err := manager.Search(context.Background(), SearchOptions{Query: "fallback", Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 1 || results[0].ID != "fallback-search" {
		t.Fatalf("expected scan fallback result, got %#v", results)
	}
}

func TestManagerListDropsGuardianFromLegacySummaryCache(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	indexPath := filepath.Join(dir, "index.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionPath := filepath.Join(dir, "guardian.jsonl")
	if err := os.WriteFile(sessionPath, []byte(
		`{"timestamp":"2026-07-11T01:56:40Z","type":"session_meta","payload":{"id":"guardian-id","cwd":"/tmp/project","source":{"subagent":{"other":"guardian"}},"thread_source":"subagent"}}`+"\n"+
			`{"timestamp":"2026-07-11T01:56:41Z","type":"response_item","payload":{"type":"message","role":"user","content":"The following is the Codex agent history"}}`+"\n",
	), 0600); err != nil {
		t.Fatal(err)
	}
	legacySummary := SessionSummary{
		Key:      StableKey(SourceCodex, "guardian-id", sessionPath),
		ID:       "guardian-id",
		Source:   SourceCodex,
		Title:    "The following is the Codex agent history",
		FilePath: sessionPath,
	}
	idx, err := OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, errs := idx.SaveScannedSummaries(context.Background(), []SessionSummary{legacySummary}, true); len(errs) != 0 {
		t.Fatalf("unexpected legacy scan errors: %v", errs)
	}
	if _, err := idx.db.Exec(`DELETE FROM ai_schema_meta WHERE key = ?`, summaryParserVersionKey); err != nil {
		t.Fatal(err)
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}

	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{NewCodexProvider(dir)},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})
	results, err := manager.List(context.Background(), ListOptions{Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 0 {
		t.Fatalf("expected guardian session to be removed, got %#v", results)
	}
	idx, err = OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	hasScan, err := idx.HasSummaryScan(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !hasScan {
		t.Fatal("expected refreshed summary cache")
	}
	if _, err := idx.GetSession(context.Background(), "guardian-id"); err == nil {
		t.Fatal("expected cached guardian session to be marked missing")
	}
}

func TestSQLitePartialScanDoesNotSetSummaryParserVersion(t *testing.T) {
	dir := t.TempDir()
	idx, err := OpenSQLiteIndex(filepath.Join(dir, "index-v2.sqlite"), filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	if err := idx.setSchemaMeta(context.Background(), "summaries_scanned_at", "1"); err != nil {
		t.Fatal(err)
	}
	if err := idx.setSchemaMeta(context.Background(), summaryParserVersionKey, "1"); err != nil {
		t.Fatal(err)
	}
	if _, errs := idx.SaveScannedSummaries(context.Background(), []SessionSummary{{Key: "invalid"}}, true); len(errs) == 0 {
		t.Fatal("expected invalid summary error")
	}
	hasScan, err := idx.HasSummaryScan(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if hasScan {
		t.Fatal("partial scan must not advance the summary parser version")
	}
	version, ok, err := idx.schemaMeta(context.Background(), summaryParserVersionKey)
	if err != nil {
		t.Fatal(err)
	}
	if !ok || version != "1" {
		t.Fatalf("summary parser version = %q, want legacy version 1", version)
	}
}

func TestSQLiteSummaryRefreshPreservesIndexedMessageCount(t *testing.T) {
	dir := t.TempDir()
	idx, err := OpenSQLiteIndex(filepath.Join(dir, "index-v2.sqlite"), filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	summary := SessionSummary{
		Key:      "codex:count:/tmp/count.jsonl",
		ID:       "count",
		Source:   SourceCodex,
		FilePath: "/tmp/count.jsonl",
		MTime:    1,
		Size:     10,
	}
	if err := idx.SaveMessages(context.Background(), summary, []Message{
		{Seq: 1, Role: RoleUser, Text: "request"},
		{Seq: 2, Role: RoleAssistant, Text: "response"},
	}); err != nil {
		t.Fatal(err)
	}
	if _, errs := idx.SaveScannedSummaries(context.Background(), []SessionSummary{summary}, true); len(errs) != 0 {
		t.Fatalf("unexpected summary refresh errors: %v", errs)
	}
	cached, err := idx.GetSession(context.Background(), summary.ID)
	if err != nil {
		t.Fatal(err)
	}
	if cached.MessageCount != 2 {
		t.Fatalf("message count after unchanged refresh = %d, want 2", cached.MessageCount)
	}

	summary.Size++
	if _, errs := idx.SaveScannedSummaries(context.Background(), []SessionSummary{summary}, true); len(errs) != 0 {
		t.Fatalf("unexpected changed summary refresh errors: %v", errs)
	}
	cached, err = idx.GetSession(context.Background(), summary.ID)
	if err != nil {
		t.Fatal(err)
	}
	if cached.MessageCount != 0 {
		t.Fatalf("message count after changed refresh = %d, want 0", cached.MessageCount)
	}
}

func TestSQLiteSessionProvenanceSurvivesReopen(t *testing.T) {
	dir := t.TempDir()
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	metaPath := filepath.Join(dir, "meta.json")
	summary := SessionSummary{
		Key:       "claude:vendor:/tmp/vendor.jsonl",
		ID:        "vendor",
		Source:    SourceClaude,
		FilePath:  "/tmp/vendor.jsonl",
		VendorID:  "vendor-a",
		ConfigDir: "/tmp/claude-vendors/vendor-a",
		MTime:     1,
		Size:      10,
	}
	idx, err := OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, errs := idx.SaveScannedSummaries(context.Background(), []SessionSummary{summary}, true); len(errs) != 0 {
		t.Fatalf("unexpected save errors: %v", errs)
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}

	idx, err = OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	loaded, err := idx.GetSession(context.Background(), summary.Key)
	if err != nil {
		t.Fatal(err)
	}
	if loaded.VendorID != summary.VendorID || loaded.ConfigDir != summary.ConfigDir {
		t.Fatalf("provenance did not survive reopen: %#v", loaded)
	}
}

func TestSQLitePartialScanDoesNotMarkExistingSessionsMissing(t *testing.T) {
	dir := t.TempDir()
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	idx, err := OpenSQLiteIndex(sqlitePath, filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	oldSummary := SessionSummary{
		Key:      "codex:old:/tmp/old.jsonl",
		ID:       "old",
		Source:   SourceCodex,
		FilePath: "/tmp/old.jsonl",
		MTime:    1,
		Size:     10,
	}
	if _, errs := idx.SaveScannedSummaries(context.Background(), []SessionSummary{oldSummary}, true); len(errs) != 0 {
		t.Fatalf("unexpected initial scan errors: %v", errs)
	}
	if _, errs := idx.SaveScannedSummaries(context.Background(), []SessionSummary{
		{Key: "codex:new:/tmp/new.jsonl", ID: "new", Source: SourceCodex, FilePath: "/tmp/new.jsonl", MTime: 1, Size: 10},
		{Key: "invalid"},
	}, true); len(errs) == 0 {
		t.Fatal("expected invalid summary error")
	}
	oldAfter, err := idx.GetSession(context.Background(), "old")
	if err != nil {
		t.Fatal(err)
	}
	if oldAfter.Missing {
		t.Fatalf("expected old summary to remain visible after partial scan, got %#v", oldAfter)
	}
}

func TestManagerNoteSucceedsWhenMetaJSONDualWriteFailsAfterSQLiteWrite(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "missing-dir", "meta.json")
	indexPath := filepath.Join(dir, "index.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionKey := "codex:dual-write-fallback:/tmp/dual-write-fallback.jsonl"
	provider := &cacheProvider{
		source: SourceCodex,
		summaries: []SessionSummary{
			{Key: sessionKey, ID: "dual-write-fallback", Source: SourceCodex, FilePath: "/tmp/dual-write-fallback.jsonl", MTime: 1, Size: 10},
		},
		messages: []Message{{Seq: 1, Role: RoleUser, Text: "hello"}},
	}
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{provider},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})
	if _, err := manager.Summary(context.Background(), "dual-write-fallback", false); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(filepath.Dir(metaPath)); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Dir(metaPath), []byte("not a dir"), 0600); err != nil {
		t.Fatal(err)
	}

	summary, err := manager.Note(context.Background(), "dual-write-fallback", "kept in sqlite")
	if err != nil {
		t.Fatal(err)
	}
	if summary.Note != "kept in sqlite" {
		t.Fatalf("unexpected note summary: %#v", summary)
	}
	summary, err = manager.Summary(context.Background(), "dual-write-fallback", false)
	if err != nil {
		t.Fatal(err)
	}
	if summary.Note != "kept in sqlite" {
		t.Fatalf("expected sqlite note despite meta json write failure, got %#v", summary)
	}
}

func TestSQLiteIndexMigratesNoteTagsSafely(t *testing.T) {
	dir := t.TempDir()
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionKey := "codex:tag-migration:/tmp/tag-migration.jsonl"
	idx, err := OpenSQLiteIndex(sqlitePath, filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := idx.setMeta(context.Background(), sessionKey, sessionMeta{Note: "Follow up #todo #研究", UpdatedAt: 1770000000000}, "test"); err != nil {
		t.Fatal(err)
	}
	if err := idx.setSchemaMeta(context.Background(), "schema_version", "1"); err != nil {
		t.Fatal(err)
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}

	idx, err = OpenSQLiteIndex(sqlitePath, filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	summary := SessionSummary{Key: sessionKey}
	if err := idx.ApplyMeta(context.Background(), &summary); err != nil {
		t.Fatal(err)
	}
	if summary.Note != "Follow up #todo #研究" {
		t.Fatalf("expected migrated note to keep hash text, got %#v", summary)
	}
	if strings.Join(summary.Tags, ",") != "todo,研究" {
		t.Fatalf("expected migrated tags, got %#v", summary.Tags)
	}
	matches, err := filepath.Glob(filepath.Join(dir, "index-v2.sqlite.backup-before-tags-*"))
	if err != nil {
		t.Fatal(err)
	}
	if len(matches) != 1 {
		t.Fatalf("expected sqlite tag migration backup, got %#v", matches)
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}
	idx, err = OpenSQLiteIndex(sqlitePath, filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	matches, err = filepath.Glob(filepath.Join(dir, "index-v2.sqlite.backup-before-tags-*"))
	if err != nil {
		t.Fatal(err)
	}
	if len(matches) != 1 {
		t.Fatalf("expected tag migration to run only once, got backups %#v", matches)
	}
}

func TestManagerNoteExtractsTagsAndListFiltersByTags(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	indexPath := filepath.Join(dir, "index.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	provider := &cacheProvider{
		source: SourceCodex,
		summaries: []SessionSummary{
			{Key: "codex:tag-a:/tmp/tag-a.jsonl", ID: "tag-a", Source: SourceCodex, FilePath: "/tmp/tag-a.jsonl", MTime: 1, Size: 10},
			{Key: "codex:tag-b:/tmp/tag-b.jsonl", ID: "tag-b", Source: SourceCodex, FilePath: "/tmp/tag-b.jsonl", MTime: 1, Size: 10},
		},
		messages: []Message{{Seq: 1, Role: RoleUser, Text: "hello"}},
	}
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{provider},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})
	if _, err := manager.Note(context.Background(), "tag-a", "Needs review #review #urgent"); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.NoteAndTags(context.Background(), "tag-b", "Different", []string{"review"}); err != nil {
		t.Fatal(err)
	}
	tagA, err := manager.Summary(context.Background(), "tag-a", false)
	if err != nil {
		t.Fatal(err)
	}
	if tagA.Note != "Needs review #review #urgent" || strings.Join(tagA.Tags, ",") != "review,urgent" {
		t.Fatalf("unexpected tagged summary: %#v", tagA)
	}
	matches, err := manager.ScanList(context.Background(), ListOptions{TagFilters: []string{"review", "urgent"}}, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(matches) != 1 || matches[0].ID != "tag-a" {
		t.Fatalf("expected AND tag filter to return tag-a, got %#v", matches)
	}
	tags, err := manager.ListTags(context.Background(), ListOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if len(tags) != 2 || tags[0].Tag != "review" || tags[0].Count != 2 {
		t.Fatalf("unexpected tag summaries: %#v", tags)
	}
	searchMatches, err := manager.Search(context.Background(), SearchOptions{Query: "urgent", Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if len(searchMatches) != 1 || searchMatches[0].ID != "tag-a" {
		t.Fatalf("expected query to search tags, got %#v", searchMatches)
	}
}

func TestExtractSessionTagsFromNoteUsesHashSyntax(t *testing.T) {
	cleanNote, tags := ExtractSessionTagsFromNote("Follow #todo and #研究")
	if cleanNote != "Follow #todo and #研究" {
		t.Fatalf("expected note text preserved, got %q", cleanNote)
	}
	if strings.Join(tags, ",") != "todo,研究" {
		t.Fatalf("expected hash tags, got %#v", tags)
	}

	cleanNote, tags = ExtractSessionTagsFromNote("Keep legacy #+todo text and url https://example.test/a#section")
	if cleanNote != "Keep legacy #+todo text and url https://example.test/a#section" {
		t.Fatalf("expected non-tag text preserved, got %q", cleanNote)
	}
	if len(tags) != 0 {
		t.Fatalf("expected legacy plus syntax and URL fragment not to become tags, got %#v", tags)
	}
}

func TestSQLiteIndexRenameTagUpdatesAllSessions(t *testing.T) {
	dir := t.TempDir()
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	idx, err := OpenSQLiteIndex(sqlitePath, filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()

	if err := idx.SetNoteAndTags(context.Background(), "codex:rename-a:/tmp/a.jsonl", "A", []string{"todo", "urgent"}); err != nil {
		t.Fatal(err)
	}
	if err := idx.SetNoteAndTags(context.Background(), "codex:rename-b:/tmp/b.jsonl", "B", []string{"Todo", "done"}); err != nil {
		t.Fatal(err)
	}
	if err := idx.SetNoteAndTags(context.Background(), "codex:rename-c:/tmp/c.jsonl", "C", []string{"done"}); err != nil {
		t.Fatal(err)
	}

	count, err := idx.RenameTag(context.Background(), "#todo", "done")
	if err != nil {
		t.Fatal(err)
	}
	if count != 2 {
		t.Fatalf("expected 2 renamed sessions, got %d", count)
	}

	aTags, err := idx.tagsForSession(context.Background(), "codex:rename-a:/tmp/a.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(aTags, ",") != "done,urgent" {
		t.Fatalf("expected renamed and preserved tags for a, got %#v", aTags)
	}
	bTags, err := idx.tagsForSession(context.Background(), "codex:rename-b:/tmp/b.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(bTags, ",") != "done" {
		t.Fatalf("expected duplicate target tag to be deduped for b, got %#v", bTags)
	}
}

func TestCleanupBackupsOnlyDeletesOldKnownMigrationBackups(t *testing.T) {
	dir := t.TempDir()
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	metaPath := filepath.Join(dir, "meta.json")
	oldTagBackup := filepath.Join(dir, "index-v2.sqlite.backup-before-tags-20260101-000000")
	recentTagBackup := filepath.Join(dir, "index-v2.sqlite.backup-before-tags-20260102-000000")
	oldMetaBackup := filepath.Join(dir, "meta.json.backup-before-sqlite-20260101-000000")
	ignoredBackup := filepath.Join(dir, "index-v2.corrupt-20260101-000000.sqlite")
	for path, text := range map[string]string{
		oldTagBackup:    "old tag",
		recentTagBackup: "recent tag",
		oldMetaBackup:   "old meta",
		ignoredBackup:   "ignored",
	} {
		if err := os.WriteFile(path, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	oldTime := time.Now().AddDate(0, 0, -20)
	recentTime := time.Now()
	for _, path := range []string{oldTagBackup, oldMetaBackup} {
		if err := os.Chtimes(path, oldTime, oldTime); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Chtimes(recentTagBackup, recentTime, recentTime); err != nil {
		t.Fatal(err)
	}

	stats, err := BackupStatsForPaths(context.Background(), sqlitePath, metaPath, BackupRetentionOptions{KeepRecent: 1, MaxAgeDays: 7})
	if err != nil {
		t.Fatal(err)
	}
	if stats.Count != 3 || stats.CleanupCount != 2 {
		t.Fatalf("unexpected backup stats: %#v", stats)
	}

	result, err := CleanupBackupsForPaths(context.Background(), sqlitePath, metaPath, BackupRetentionOptions{KeepRecent: 1, MaxAgeDays: 7})
	if err != nil {
		t.Fatal(err)
	}
	if result.Count != 2 {
		t.Fatalf("expected two deleted backups, got %#v", result)
	}
	for _, path := range []string{oldTagBackup, oldMetaBackup} {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("expected old backup deleted path=%q err=%v", path, err)
		}
	}
	for _, path := range []string{recentTagBackup, ignoredBackup} {
		if _, err := os.Stat(path); err != nil {
			t.Fatalf("expected path preserved %q: %v", path, err)
		}
	}
}

func TestSQLiteListBoundaryProjectFilterAndDistribution(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	summaries := []SessionSummary{
		{Key: "k1", ID: "s1", Source: SourceCodex, ProjectPath: "/Users/nita/Primary/projects/snorkeling", FilePath: filepath.Join(dir, "s1.jsonl")},
		{Key: "k2", ID: "s2", Source: SourceCodex, ProjectPath: "/Users/nita/Primary/projects/snorkeling/frontend", FilePath: filepath.Join(dir, "s2.jsonl")},
		{Key: "k3", ID: "s3", Source: SourceCodex, ProjectPath: "/Users/nita/Primary/projects/snorkeling-light-theme", FilePath: filepath.Join(dir, "s3.jsonl")},
		{Key: "k4", ID: "s4", Source: SourceCodex, ProjectPath: "/Users/nita/Primary/projects/snorkeling-imgzoom", FilePath: filepath.Join(dir, "s4.jsonl")},
		{Key: "k5", ID: "s5", Source: SourceCodex, ProjectPath: "/Users/nita/Primary/projects/FileDock", FilePath: filepath.Join(dir, "s5.jsonl")},
		{Key: "k6", ID: "s6", Source: SourceCodex, ProjectPath: "/tmp/project", FilePath: filepath.Join(dir, "s6.jsonl")},
		{Key: "k7", ID: "s7", Source: SourceCodex, ProjectPath: "", FilePath: filepath.Join(dir, "s7.jsonl")},
	}
	idx, err := OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, errs := idx.SaveScannedSummaries(context.Background(), summaries, true); len(errs) != 0 {
		t.Fatalf("unexpected save errors: %v", errs)
	}
	defer idx.Close()

	// Boundary prefix matching: selecting ".../projects/snorkeling" must keep the
	// dir + its children, and EXCLUDE same-name-prefix siblings.
	list, dist, err := idx.ListWithDistribution(context.Background(), ListOptions{Project: "/Users/nita/Primary/projects/snorkeling", Limit: 0})
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]bool{}
	for _, s := range list {
		got[s.Key] = true
	}
	if len(got) != 2 || !got["k1"] || !got["k2"] {
		t.Fatalf("boundary filter kept %v, want k1+k2 only", got)
	}

	// Distribution must be computed BEFORE the project filter so the UI can
	// navigate to siblings: all 6 real projectPaths (incl. empty), regardless of
	// the current project filter.
	distByPath := map[string]int{}
	for _, d := range dist {
		distByPath[d.Path] = d.Count
	}
	expected := map[string]int{
		"/Users/nita/Primary/projects/snorkeling":             1,
		"/Users/nita/Primary/projects/snorkeling/frontend":    1,
		"/Users/nita/Primary/projects/snorkeling-light-theme": 1,
		"/Users/nita/Primary/projects/snorkeling-imgzoom":     1,
		"/Users/nita/Primary/projects/FileDock":               1,
		"/tmp/project":                                        1,
		"":                                                    1,
	}
	if len(distByPath) != len(expected) {
		t.Fatalf("distribution count %d, want %d: %#v", len(distByPath), len(expected), distByPath)
	}
	for p, c := range expected {
		if distByPath[p] != c {
			t.Errorf("distribution[%q] = %d, want %d", p, distByPath[p], c)
		}
	}
}

func TestManagerSetTitleDualWriteAndPreservesOtherMeta(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	indexPath := filepath.Join(dir, "index.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionKey := "codex:set-title:/tmp/set-title.jsonl"
	provider := &cacheProvider{
		source: SourceCodex,
		summaries: []SessionSummary{
			{Key: sessionKey, ID: "set-title", Source: SourceCodex, FilePath: "/tmp/set-title.jsonl", MTime: 1, Size: 10},
		},
		messages: []Message{{Seq: 1, Role: RoleUser, Text: "hello"}},
	}
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{provider},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})
	ctx := context.Background()

	if _, err := manager.Note(ctx, "set-title", "keep me"); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Mark(ctx, "set-title", true); err != nil {
		t.Fatal(err)
	}
	summary, err := manager.SetTitle(ctx, "set-title", "  My Custom Title  ")
	if err != nil {
		t.Fatal(err)
	}
	if summary.Title != "My Custom Title" || summary.TitleSource != "user" {
		t.Fatalf("expected user title override, got %#v", summary)
	}
	reloaded, err := manager.Summary(ctx, "set-title", false)
	if err != nil {
		t.Fatal(err)
	}
	if reloaded.Title != "My Custom Title" || reloaded.TitleSource != "user" {
		t.Fatalf("expected title to persist, got %#v", reloaded)
	}
	if !reloaded.Marked || reloaded.Note != "keep me" {
		t.Fatalf("expected SetTitle to preserve mark and note, got %#v", reloaded)
	}

	// 清空标题应回落到 provider 原始标题
	if _, err := manager.SetTitle(ctx, "set-title", ""); err != nil {
		t.Fatal(err)
	}
	cleared, err := manager.Summary(ctx, "set-title", false)
	if err != nil {
		t.Fatal(err)
	}
	if cleared.Title != "" || cleared.TitleSource == "user" {
		t.Fatalf("expected cleared title to fall back to provider title, got %#v", cleared)
	}
}

func TestSQLiteGetSessionResolvesByIdAndKey(t *testing.T) {
	dir := t.TempDir()
	idx, err := OpenSQLiteIndex(filepath.Join(dir, "index-v2.sqlite"), filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	summaries := []SessionSummary{
		{Key: "codex:aaa:/tmp/aaa.jsonl", ID: "aaa", Source: SourceCodex, FilePath: "/tmp/aaa.jsonl", MTime: 1, Size: 10},
		{Key: "codex:bbb:/tmp/bbb.jsonl", ID: "bbb", Source: SourceCodex, FilePath: "/tmp/bbb.jsonl", MTime: 2, Size: 20},
	}
	if _, errs := idx.SaveScannedSummaries(context.Background(), summaries, true); len(errs) != 0 {
		t.Fatalf("unexpected save errors: %v", errs)
	}

	byKey, err := idx.GetSession(context.Background(), summaries[0].Key)
	if err != nil {
		t.Fatal(err)
	}
	if byKey.Key != summaries[0].Key {
		t.Fatalf("key lookup got %q, want %q", byKey.Key, summaries[0].Key)
	}

	byID, err := idx.GetSession(context.Background(), "bbb")
	if err != nil {
		t.Fatal(err)
	}
	if byID.ID != "bbb" {
		t.Fatalf("id lookup got %q, want %q", byID.ID, "bbb")
	}

	if _, err := idx.GetSession(context.Background(), "zzz"); err == nil {
		t.Fatal("expected not-found error for unknown identifier")
	}

	// 前缀不再命中：截断 id 必须报 not found，不能静默跳到别的会话。
	if _, err := idx.GetSession(context.Background(), "a"); err == nil {
		t.Fatalf("expected not-found for truncated id %q, got nil", "a")
	}

	dupA := SessionSummary{Key: "codex:aa2:/tmp/aa2.jsonl", ID: "aa2", Source: SourceCodex, FilePath: "/tmp/aa2.jsonl", MTime: 3, Size: 5}
	dupB := SessionSummary{Key: "codex:aa3:/tmp/aa3.jsonl", ID: "aa3", Source: SourceCodex, FilePath: "/tmp/aa3.jsonl", MTime: 4, Size: 5}
	if _, errs := idx.SaveScannedSummaries(context.Background(), []SessionSummary{dupA, dupB}, true); len(errs) != 0 {
		t.Fatalf("unexpected save errors: %v", errs)
	}
	if _, err := idx.GetSession(context.Background(), "aa"); err == nil {
		t.Fatal("expected not-found for truncated id sharing a prefix, got nil")
	}

	// LIKE 通配符必须被转义，不能变成“匹配任意会话”。
	if _, err := idx.GetSession(context.Background(), "%"); err == nil {
		t.Fatal("expected not-found for literal percent identifier")
	}
}

func TestSQLiteGetSessionSkipsMissingSessions(t *testing.T) {
	dir := t.TempDir()
	idx, err := OpenSQLiteIndex(filepath.Join(dir, "index-v2.sqlite"), filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	summary := SessionSummary{Key: "codex:gone:/tmp/gone.jsonl", ID: "gone", Source: SourceCodex, FilePath: "/tmp/gone.jsonl", MTime: 1, Size: 10}
	if _, errs := idx.SaveScannedSummaries(context.Background(), []SessionSummary{summary}, true); len(errs) != 0 {
		t.Fatalf("unexpected save errors: %v", errs)
	}
	if err := idx.MarkSessionMissing(context.Background(), summary.Key); err != nil {
		t.Fatal(err)
	}
	if _, err := idx.GetSession(context.Background(), summary.Key); err == nil {
		t.Fatal("expected missing session to be invisible to GetSession")
	}
}

// 元数据写入路径不应触发 provider 全量扫描。会话文件正被 agent 写入时 mtime 会
// 漂移，旧逻辑的 resolveSession 会因此退化到 ScanSummaries —— 这是 Note/Tag
// 保存超时的根因。
func TestManagerMetaWriteSkipsProviderScan(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "meta.json")
	indexPath := filepath.Join(dir, "index.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionKey := "codex:meta-write:/tmp/meta-write.jsonl"
	summary := SessionSummary{Key: sessionKey, ID: "meta-write", Source: SourceCodex, FilePath: "/tmp/meta-write.jsonl", MTime: 1, Size: 10}
	provider := &cacheProvider{
		source:    SourceCodex,
		summaries: []SessionSummary{summary},
		messages:  []Message{{Seq: 1, Role: RoleUser, Text: "hello"}},
	}
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{provider},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})

	// 播种索引：让 session 已存在于 SQLite，后续写入无需扫描文件系统。
	if _, err := manager.List(context.Background(), ListOptions{Refresh: true}); err != nil {
		t.Fatal(err)
	}
	baseline := provider.listHit
	if baseline == 0 {
		t.Fatal("expected initial seeding to hit the provider once")
	}

	if _, err := manager.Note(context.Background(), "meta-write", "fast note"); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Mark(context.Background(), "meta-write", true); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.NoteAndTags(context.Background(), "meta-write", "tagged note", []string{"work"}); err != nil {
		t.Fatal(err)
	}
	if got := provider.listHit; got != baseline {
		t.Fatalf("provider List called %d extra time(s) during metadata writes (baseline %d)", got-baseline, baseline)
	}

	reloaded, err := manager.Summary(context.Background(), "meta-write", false)
	if err != nil {
		t.Fatal(err)
	}
	if !reloaded.Marked || reloaded.Note != "tagged note" {
		t.Fatalf("metadata did not survive the writes: %#v", reloaded)
	}
	if len(reloaded.Tags) != 1 || reloaded.Tags[0] != "work" {
		t.Fatalf("tags did not survive the writes: %#v", reloaded.Tags)
	}
}

// The retired "status" property type must be rewritten to "select" once, with
// a VACUUM INTO backup, and the migration must be idempotent (a second open
// neither re-runs the UPDATE nor produces another backup).
func TestSQLiteMigratePropTypeStatus(t *testing.T) {
	dir := t.TempDir()
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	metaPath := filepath.Join(dir, "meta.json")

	idx, err := OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	seed := []struct {
		session string
		key     string
		propTyp string
	}{
		{"pi:old-1", "status", "status"},
		{"pi:old-2", "状态", " Status "},
		{"pi:old-3", "phase", "STATUS"},
		{"pi:old-4", "status", "select"},
		{"pi:old-5", "owner", "text"},
	}
	for _, row := range seed {
		if _, err := idx.db.Exec(
			`INSERT INTO ai_session_props(session_key, prop_key, value_json, prop_type, source, updated_at) VALUES(?, ?, '"in progress"', ?, 'user', 1)`,
			row.session, row.key, row.propTyp); err != nil {
			t.Fatal(err)
		}
	}
	// A genuine pre-migration database has no sentinel yet; the fresh database
	// created above already set it during its own (empty) migration pass.
	if _, err := idx.db.Exec(`DELETE FROM ai_schema_meta WHERE key = 'session_props_status_type_migrated'`); err != nil {
		t.Fatal(err)
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}

	// Simulate a fresh process for the "old library opens": evict the in-process
	// init fast path so the migration chain re-runs on reopen (same intent as
	// TestEmojiAliasTableCreatedForOldDatabase's meta-stamp invalidation, but
	// without rewriting the meta file).
	sqliteInitCache.Delete(sqliteInitCacheKey(sqlitePath, metaPath))

	// Old library opens: migration runs once and rewrites every status row.
	idx, err = OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatalf("open old database: %v", err)
	}
	var statusRows, selectRows int
	if err := idx.db.Get(&statusRows, `SELECT count(*) FROM ai_session_props WHERE lower(trim(prop_type)) = 'status'`); err != nil {
		t.Fatal(err)
	}
	if err := idx.db.Get(&selectRows, `SELECT count(*) FROM ai_session_props WHERE prop_type = 'select'`); err != nil {
		t.Fatal(err)
	}
	if statusRows != 0 {
		t.Fatalf("status rows remain after migration: %d", statusRows)
	}
	if selectRows != 4 {
		t.Fatalf("expected 3 migrated status rows + 1 pre-existing select = 4 select rows, got %d", selectRows)
	}
	if _, done, err := idx.schemaMeta(context.Background(), "session_props_status_type_migrated"); err != nil || !done {
		t.Fatalf("migration sentinel missing: done=%v err=%v", done, err)
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}

	backups, err := filepath.Glob(filepath.Join(dir, "index-v2.sqlite.backup-before-prop-status-*"))
	if err != nil {
		t.Fatal(err)
	}
	if len(backups) != 1 {
		t.Fatalf("expected exactly one pre-migration backup, got %d: %#v", len(backups), backups)
	}

	// Second open is a no-op: no extra backup, data untouched.
	idx, err = OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := idx.db.Get(&selectRows, `SELECT count(*) FROM ai_session_props WHERE prop_type = 'select'`); err != nil {
		t.Fatal(err)
	}
	if selectRows != 4 {
		t.Fatalf("idempotent reopen changed row count: %d", selectRows)
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}
	backups, err = filepath.Glob(filepath.Join(dir, "index-v2.sqlite.backup-before-prop-status-*"))
	if err != nil {
		t.Fatal(err)
	}
	if len(backups) != 1 {
		t.Fatalf("second open must not create another backup, got %d", len(backups))
	}
}

// Manager.SetProps is the lowest write boundary (frontend RPC service path):
// the retired "status" type is normalized to "select" there as well.
func TestManagerSetPropsNormalizesRetiredStatusType(t *testing.T) {
	dir := t.TempDir()
	indexPath := filepath.Join(dir, "index.json")
	metaPath := filepath.Join(dir, "meta.json")
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	sessionKey := "codex:props-normalize:/tmp/props-normalize.jsonl"
	provider := &cacheProvider{
		source: SourceCodex,
		summaries: []SessionSummary{
			{Key: sessionKey, ID: "props-normalize", Source: SourceCodex, FilePath: "/tmp/props-normalize.jsonl", MTime: 1, Size: 10},
		},
		messages: []Message{{Seq: 1, Role: RoleUser, Text: "hello"}},
	}
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{provider},
		IndexPath:  indexPath,
		MetaPath:   metaPath,
		SQLitePath: sqlitePath,
	})
	ctx := context.Background()
	summary, err := manager.SetProps(ctx, "props-normalize", map[string]PropertyCell{
		"phase": {Value: "doing", Type: " STATUS "},
	})
	if err != nil {
		t.Fatal(err)
	}
	if cell, ok := summary.Props["phase"]; !ok || cell.Type != "select" {
		t.Fatalf("expected stored type select, got %#v found=%v", cell, ok)
	}
	// Re-read through the index: the normalized type is what is persisted.
	idx, err := OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	props, err := idx.PropsForSession(ctx, sessionKey)
	if err != nil {
		t.Fatal(err)
	}
	if cell, ok := props["phase"]; !ok || cell.Type != "select" {
		t.Fatalf("expected persisted type select, got %#v found=%v", cell, ok)
	}
}

// A database written by a pre-run_state binary has ai_sessions WITHOUT the
// run_state column. Opening it must add the column in place, existing rows must
// read back as "not observed running" (empty, never NULL), and the summary-scan
// marker must be invalidated so one full pass fills run_state for already
// indexed sessions.
func TestSQLiteSchemaMigrationAddsRunStateColumn(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "index-v4.sqlite")

	before, err := sql.Open("sqlite", "file:"+dbPath+"?mode=rwc")
	if err != nil {
		t.Fatal(err)
	}
	stmts := []string{
		`CREATE TABLE ai_schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
		`INSERT INTO ai_schema_meta(key, value) VALUES('schema_version', '4')`,
		`INSERT INTO ai_schema_meta(key, value) VALUES('summaries_scanned_at', '2026-11-26T00:00:00Z')`,
		`INSERT INTO ai_schema_meta(key, value) VALUES('summary_parser_version', '3')`,
		`CREATE TABLE ai_sessions (
			key TEXT PRIMARY KEY,
			id TEXT NOT NULL,
			source TEXT NOT NULL,
			title TEXT,
			title_source TEXT,
			project_path TEXT,
			created_at INTEGER,
			updated_at INTEGER,
			message_count INTEGER,
			file_path TEXT NOT NULL,
			vendor_id TEXT,
			config_dir TEXT,
			snippet TEXT,
			mtime INTEGER,
			size INTEGER,
			missing INTEGER NOT NULL DEFAULT 0,
			parent_key TEXT NOT NULL DEFAULT '',
			kind TEXT NOT NULL DEFAULT '',
			indexed_at INTEGER NOT NULL
		)`,
		`INSERT INTO ai_sessions(key, id, source, title, title_source, project_path, created_at, updated_at, message_count, file_path, vendor_id, config_dir, snippet, mtime, size, missing, parent_key, kind, indexed_at)
		 VALUES('antigravity:legacy:/tmp/summary.db#legacy', 'legacy', 'antigravity', 'Legacy row', 'source_title', '/tmp', 0, 0, 0, '/tmp/summary.db#legacy', '', '', '', 1, 2, 0, '', '', 3)`,
	}
	for _, stmt := range stmts {
		if _, err := before.ExecContext(context.Background(), stmt); err != nil {
			t.Fatalf("seed pre-run_state db: %v", err)
		}
	}
	if err := before.Close(); err != nil {
		t.Fatal(err)
	}

	idx, err := openSQLiteIndex(dbPath, "")
	if err != nil {
		t.Fatalf("openSQLiteIndex: %v", err)
	}
	defer idx.Close()

	var rows []struct {
		Name string `db:"name"`
	}
	if err := idx.db.SelectContext(context.Background(), &rows, `SELECT name FROM pragma_table_info('ai_sessions')`); err != nil {
		t.Fatal(err)
	}
	hasRunState := false
	for _, row := range rows {
		if row.Name == "run_state" {
			hasRunState = true
		}
	}
	if !hasRunState {
		t.Fatalf("run_state column missing after migration; columns=%v", rows)
	}

	// The legacy row must read back as empty (not NULL): the projection scans
	// run_state into a non-nullable string.
	var nullCount int
	if err := idx.db.GetContext(context.Background(), &nullCount,
		`SELECT count(*) FROM ai_sessions WHERE run_state IS NULL`); err != nil {
		t.Fatal(err)
	}
	if nullCount != 0 {
		t.Fatalf("migrated rows hold NULL run_state: %d", nullCount)
	}
	var runState string
	if err := idx.db.QueryRowxContext(context.Background(),
		`SELECT run_state FROM ai_sessions WHERE key = ?`,
		"antigravity:legacy:/tmp/summary.db#legacy",
	).Scan(&runState); err != nil {
		t.Fatalf("read migrated row: %v", err)
	}
	if runState != "" {
		t.Fatalf("migrated row run_state = %q, want empty", runState)
	}

	// The migration must trigger exactly one full summary re-scan: without
	// clearing the marker the next List only refreshes changed files and
	// run_state stays empty on untouched rows.
	hasScan, err := idx.HasSummaryScan(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if hasScan {
		t.Fatal("summary-scan marker survived the run_state migration; next List would skip the full pass")
	}

	// List must survive the migrated shape too.
	summaries, err := idx.List(context.Background(), ListOptions{})
	if err != nil {
		t.Fatalf("List on a migrated index must not fail: %v", err)
	}
	if len(summaries) != 1 || summaries[0].RunState != "" {
		t.Fatalf("migrated row = %#v, want one row with empty RunState", summaries)
	}
}

// New rows must round-trip run_state through saveSummaryTx and every row→
// summary projection (GetSession + List), including clearing the state again.
func TestSQLiteSaveSummaryPersistsRunState(t *testing.T) {
	dir := t.TempDir()
	idx, err := openSQLiteIndex(filepath.Join(dir, "index.sqlite"), "")
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()

	ctx := context.Background()
	running := SessionSummary{
		Key:      "antigravity:running:/tmp/summary.db#running",
		ID:       "running",
		Source:   SourceAntigravity,
		FilePath: "/tmp/summary.db#running",
		MTime:    10,
		Size:     20,
		RunState: RunStateRunning,
	}
	if err := idx.SaveSummary(ctx, running); err != nil {
		t.Fatalf("SaveSummary: %v", err)
	}

	got, err := idx.GetSession(ctx, running.Key)
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	if got.RunState != RunStateRunning {
		t.Fatalf("GetSession RunState = %q, want %q", got.RunState, RunStateRunning)
	}

	summaries, err := idx.List(ctx, ListOptions{})
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(summaries) != 1 || summaries[0].RunState != RunStateRunning {
		t.Fatalf("List row lost run_state: %#v", summaries)
	}

	// Raw column value proves the mapping, not just the struct copy.
	var raw string
	if err := idx.db.QueryRowxContext(ctx,
		`SELECT run_state FROM ai_sessions WHERE source = ?`, SourceAntigravity,
	).Scan(&raw); err != nil {
		t.Fatalf("read run_state column: %v", err)
	}
	if raw != RunStateRunning {
		t.Fatalf("ai_sessions.run_state = %q, want %q", raw, RunStateRunning)
	}

	// An update that clears the state must persist the clearing too.
	running.RunState = ""
	if err := idx.SaveSummary(ctx, running); err != nil {
		t.Fatalf("SaveSummary (clear): %v", err)
	}
	got, err = idx.GetSession(ctx, running.Key)
	if err != nil {
		t.Fatalf("GetSession after clear: %v", err)
	}
	if got.RunState != "" {
		t.Fatalf("RunState after clear = %q, want empty", got.RunState)
	}
}
