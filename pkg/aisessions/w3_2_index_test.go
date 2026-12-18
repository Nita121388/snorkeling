// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// W3-2 phase A contract tests. The message table must keep no full-table copy
// of its (session_key, seq) PK autoindex, the user index must be a role='user'
// partial index, old databases must migrate to that shape in place, and the
// consumer queries from sqlite_read.go must keep landing on an index instead of
// a full scan.
package aisessions

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
)

const (
	w32DuplicateIndexName = "idx_ai_session_messages_session"
	w32UserIndexName      = "idx_ai_session_messages_user"
	w32PKAutoIndexName    = "sqlite_autoindex_ai_session_messages_1"
)

type w32IndexRow struct {
	Name    string `db:"name"`
	Partial int    `db:"partial"`
}

// w32MessageIndexes reads pragma_index_list for the message table, keyed by
// index name. partial=1 marks a partial index (CREATE INDEX ... WHERE ...).
func w32MessageIndexes(t *testing.T, idx *SQLiteIndex) map[string]w32IndexRow {
	t.Helper()
	var rows []w32IndexRow
	if err := idx.db.SelectContext(context.Background(), &rows, `SELECT name, partial FROM pragma_index_list('ai_session_messages')`); err != nil {
		t.Fatalf("pragma_index_list: %v", err)
	}
	byName := make(map[string]w32IndexRow, len(rows))
	for _, row := range rows {
		byName[row.Name] = row
	}
	return byName
}

// w32AssertMigratedShape is the phase A postcondition: no duplicate of the PK
// autoindex, the user index is partial on role='user' and still ordered
// (session_key, role, seq).
func w32AssertMigratedShape(t *testing.T, idx *SQLiteIndex) {
	t.Helper()
	byName := w32MessageIndexes(t, idx)
	if _, ok := byName[w32DuplicateIndexName]; ok {
		t.Fatalf("%s must not exist: it duplicates the (session_key, seq) PK autoindex", w32DuplicateIndexName)
	}
	user, ok := byName[w32UserIndexName]
	if !ok {
		t.Fatalf("%s missing, have %v", w32UserIndexName, byName)
	}
	if user.Partial != 1 {
		t.Fatalf("%s must be a partial index (partial=1), got partial=%d", w32UserIndexName, user.Partial)
	}
	var sqlText string
	if err := idx.db.GetContext(context.Background(), &sqlText,
		`SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?`, w32UserIndexName); err != nil {
		t.Fatalf("read sqlite_master sql for %s: %v", w32UserIndexName, err)
	}
	if !strings.Contains(sqlText, "WHERE role = 'user'") {
		t.Fatalf("%s sql must carry the partial condition WHERE role = 'user', got %q", w32UserIndexName, sqlText)
	}
	var columns []struct {
		SeqNo int    `db:"seqno"`
		Name  string `db:"name"`
	}
	if err := idx.db.SelectContext(context.Background(), &columns,
		`SELECT seqno, name FROM pragma_index_info(?) ORDER BY seqno`, w32UserIndexName); err != nil {
		t.Fatalf("pragma_index_info(%s): %v", w32UserIndexName, err)
	}
	var got []string
	for _, column := range columns {
		got = append(got, column.Name)
	}
	if fmt.Sprint(got) != "[session_key role seq]" {
		t.Fatalf("%s columns = %v, want [session_key role seq]", w32UserIndexName, got)
	}
	if _, ok := byName[w32PKAutoIndexName]; !ok {
		t.Fatalf("%s missing: the PK autoindex is what replaced the dropped duplicate, have %v", w32PKAutoIndexName, byName)
	}
}

func TestW32FreshDatabaseMessageIndexShape(t *testing.T) {
	dir := t.TempDir()
	idx, err := OpenSQLiteIndex(filepath.Join(dir, "index-v2.sqlite"), filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	w32AssertMigratedShape(t, idx)
}

// A database written by a pre-W3-2 binary carries both full-table indexes and
// schema_version 4. Opening it must drop/recreate them in place without
// touching a single message row.
func TestW32OldDatabaseMigratesMessageIndexes(t *testing.T) {
	dir := t.TempDir()
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	metaPath := filepath.Join(dir, "meta.json")
	const sessionKey = "w32:old:1"

	idx, err := OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	seed := []struct {
		seq  int
		role string
		text string
	}{
		{1, RoleUser, "first question"},
		{2, RoleAssistant, "answer"},
		{3, RoleTool, "tool output"},
		{4, RoleUser, "second question"},
		{5, RoleUser, "   "}, // blank user text: never counted by the user queries
	}
	for _, row := range seed {
		if _, err := idx.db.Exec(
			`INSERT INTO ai_session_messages(session_key, seq, role, text, timestamp, tool_name, char_count) VALUES(?, ?, ?, ?, ?, '', ?)`,
			sessionKey, row.seq, row.role, row.text, row.seq*100, len(row.text)); err != nil {
			t.Fatalf("seed message seq %d: %v", row.seq, err)
		}
	}
	// Rewind the database to the pre-W3-2 shape that shipped binaries write.
	// IF NOT EXISTS: on pre-W3-2 code the fresh database already carries the
	// duplicate index. The handle closes even when a statement fails, so the
	// TempDir cleanup is not blocked by an open connection.
	for _, stmt := range []string{
		`DROP INDEX idx_ai_session_messages_user`,
		`CREATE INDEX IF NOT EXISTS idx_ai_session_messages_user ON ai_session_messages(session_key, role, seq)`,
		`CREATE INDEX IF NOT EXISTS idx_ai_session_messages_session ON ai_session_messages(session_key, seq)`,
		`INSERT INTO ai_schema_meta(key, value) VALUES('schema_version', '4')
			ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
	} {
		if _, err := idx.db.Exec(stmt); err != nil {
			_ = idx.Close()
			t.Fatalf("rewind to old shape (%s): %v", stmt, err)
		}
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}

	// Simulate a fresh process: evict the in-process init fast path so the
	// migration chain re-runs on reopen (same intent as
	// TestSQLiteIndexEmojiTablesCreatedIdempotently).
	sqliteInitCache.Delete(sqliteInitCacheKey(sqlitePath, metaPath))

	idx, err = OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatalf("old database must migrate cleanly: %v", err)
	}
	defer idx.Close()
	w32AssertMigratedShape(t, idx)

	version, ok, err := idx.schemaMeta(context.Background(), "schema_version")
	if err != nil {
		t.Fatal(err)
	}
	if !ok || version != sqliteIndexSchemaVersion {
		t.Fatalf("schema_version = %q (found=%v), want %q after migration", version, ok, sqliteIndexSchemaVersion)
	}
	var messageCount int
	if err := idx.db.GetContext(context.Background(), &messageCount,
		`SELECT COUNT(*) FROM ai_session_messages WHERE session_key = ?`, sessionKey); err != nil {
		t.Fatal(err)
	}
	if messageCount != len(seed) {
		t.Fatalf("migration touched message rows: count = %d, want %d", messageCount, len(seed))
	}
	userCount, err := idx.CountUserMessages(context.Background(), sessionKey)
	if err != nil {
		t.Fatal(err)
	}
	if userCount != 2 {
		t.Fatalf("CountUserMessages after migration = %d, want 2 non-blank user rows", userCount)
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}

	// Second open is a no-op: shape stays migrated, rows untouched.
	idx, err = OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatalf("reopen migrated database: %v", err)
	}
	defer idx.Close()
	w32AssertMigratedShape(t, idx)
	if userCount, err = idx.CountUserMessages(context.Background(), sessionKey); err != nil {
		t.Fatal(err)
	}
	if userCount != 2 {
		t.Fatalf("CountUserMessages after repeated open = %d, want 2", userCount)
	}
}

// w32QueryPlan returns the EXPLAIN QUERY PLAN detail lines of query. The
// statement returns four columns (id, parent, notused, detail); only detail
// carries the plan, so the scan is positional.
func w32QueryPlan(t *testing.T, idx *SQLiteIndex, query string, args ...any) []string {
	t.Helper()
	rows, err := idx.db.QueryxContext(context.Background(), `EXPLAIN QUERY PLAN `+query, args...)
	if err != nil {
		t.Fatalf("EXPLAIN QUERY PLAN: %v", err)
	}
	defer rows.Close()
	var details []string
	for rows.Next() {
		var id, parent, notused int
		var detail string
		if err := rows.Scan(&id, &parent, &notused, &detail); err != nil {
			t.Fatalf("scan query plan row: %v", err)
		}
		details = append(details, detail)
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("query plan rows: %v", err)
	}
	return details
}

func w32PlanMentions(details []string, needle string) bool {
	for _, detail := range details {
		if strings.Contains(detail, needle) {
			return true
		}
	}
	return false
}

// w32PlanHasFullScan reports a full table scan of ai_session_messages. Index
// scans read as "SCAN ai_session_messages USING INDEX ...", so the bare detail
// string is the only full-scan form.
func w32PlanHasFullScan(details []string) bool {
	for _, detail := range details {
		if detail == "SCAN ai_session_messages" {
			return true
		}
	}
	return false
}

// The four consumer queries in sqlite_read.go plus the sequential session read
// must keep using an index: the partial user index for role='user' lookups and
// the PK autoindex for seq-ordered walks. The dropped duplicate index is the
// one thing no plan may reference, because it is gone.
func TestW32ConsumerQueryPlans(t *testing.T) {
	dir := t.TempDir()
	idx, err := OpenSQLiteIndex(filepath.Join(dir, "index-v2.sqlite"), filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	const sessionKey = "w32:plan:1"

	cases := []struct {
		name    string
		query   string
		args    []any
		want    string
		noIndex string
	}{
		{
			name:  "count user messages",
			query: `SELECT COUNT(*) FROM ai_session_messages WHERE session_key = ? AND role = 'user' AND ` + userTextNotEmptySQL,
			args:  []any{sessionKey},
			want:  w32UserIndexName,
		},
		{
			name: "user rows page",
			query: `SELECT seq, role, substr(text, 1, ?) AS text, timestamp, tool_name, char_count
				FROM ai_session_messages WHERE session_key = ? AND role = 'user' AND ` + userTextNotEmptySQL + ` AND seq < ?
				ORDER BY seq DESC LIMIT ?`,
			args: []any{sessionTextCapRunes + 1, sessionKey, 100, 10},
			want: w32UserIndexName,
		},
		{
			name: "user outline rows",
			query: `SELECT seq, role, text, timestamp, tool_name, thinking, char_count
				FROM ai_session_messages WHERE session_key = ? AND role = 'user' AND ` + userTextNotEmptySQL + `
				ORDER BY seq DESC LIMIT ?`,
			args: []any{sessionKey, 10},
			want: w32UserIndexName,
		},
		{
			// The turn-start window function has no role predicate, so the
			// partial user index cannot serve it: the session scoped read must
			// land on the PK autoindex.
			name:    "turn starts",
			query:   turnStartsSQL + ` ORDER BY seq`,
			args:    []any{sessionKey},
			want:    w32PKAutoIndexName,
			noIndex: w32UserIndexName,
		},
		{
			name: "iterate turn messages",
			query: `SELECT seq, role, text, timestamp, tool_name, char_count
				FROM ai_session_messages WHERE session_key = ? AND seq >= ? AND seq < ?
				ORDER BY seq`,
			args: []any{sessionKey, 1, 100},
			want: w32PKAutoIndexName,
		},
		{
			name:  "count messages",
			query: `SELECT COUNT(*) FROM ai_session_messages WHERE session_key = ?`,
			args:  []any{sessionKey},
			want:  w32PKAutoIndexName,
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			details := w32QueryPlan(t, idx, testCase.query, testCase.args...)
			plan := strings.Join(details, " | ")
			if !w32PlanMentions(details, testCase.want) {
				t.Fatalf("plan must use %s, got %s", testCase.want, plan)
			}
			if testCase.noIndex != "" && w32PlanMentions(details, testCase.noIndex) {
				t.Fatalf("plan must not use %s, got %s", testCase.noIndex, plan)
			}
			if w32PlanHasFullScan(details) {
				t.Fatalf("plan must not full-scan ai_session_messages, got %s", plan)
			}
			if w32PlanMentions(details, w32DuplicateIndexName) {
				t.Fatalf("plan must not reference dropped index %s, got %s", w32DuplicateIndexName, plan)
			}
		})
	}
}

// The partial index must stay usable after the migration too: the same plan
// assertions run on an old-shape database that went through init().
func TestW32MigratedDatabaseKeepsUserIndexPlan(t *testing.T) {
	dir := t.TempDir()
	sqlitePath := filepath.Join(dir, "index-v2.sqlite")
	metaPath := filepath.Join(dir, "meta.json")

	idx, err := OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	for _, stmt := range []string{
		`DROP INDEX idx_ai_session_messages_user`,
		`CREATE INDEX IF NOT EXISTS idx_ai_session_messages_user ON ai_session_messages(session_key, role, seq)`,
		`CREATE INDEX IF NOT EXISTS idx_ai_session_messages_session ON ai_session_messages(session_key, seq)`,
		`INSERT INTO ai_schema_meta(key, value) VALUES('schema_version', '4')
			ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
	} {
		if _, err := idx.db.Exec(stmt); err != nil {
			_ = idx.Close()
			t.Fatalf("rewind to old shape (%s): %v", stmt, err)
		}
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}
	sqliteInitCache.Delete(sqliteInitCacheKey(sqlitePath, metaPath))

	idx, err = OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	details := w32QueryPlan(t, idx,
		`SELECT COUNT(*) FROM ai_session_messages WHERE session_key = ? AND role = 'user' AND `+userTextNotEmptySQL, "w32:plan:1")
	if !w32PlanMentions(details, w32UserIndexName) {
		t.Fatalf("migrated database must serve user counts from %s, got %s", w32UserIndexName, strings.Join(details, " | "))
	}
	if w32PlanHasFullScan(details) {
		t.Fatalf("migrated database must not full-scan ai_session_messages, got %s", strings.Join(details, " | "))
	}
}
