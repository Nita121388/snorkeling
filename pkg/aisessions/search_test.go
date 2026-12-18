// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// W3-2 phase C contract tests for SQLiteIndex.Search's full-text scan path
// (design .trellis/tasks/11-25-aisessions-index-perf-plan §3 阶段 C).
//
// Three boundaries are locked here:
//  1. 语义 parity：流式 rows.Next() 与改前 bulk SelectContext 的结果集逐字节一致
//     —— Go strings.ToLower+Contains 的 Unicode 子串语义（CJK / 大小写 / NAÏVE 类 /
//     希腊/土耳其 İ / 超长 tool text / 无命中 / 空查询）。
//  2. thinking 不搜：`SELECT text` 不触碰 thinking 列，thinking 里的词不得产生命中。
//  3. 流式上限：命中行之后立即停扫、不再整会话物化 —— 大语料下搜索的总分配字节数
//     与分配次数必须显著低于改前实现（改前该断言红，红证见
//     loop/red/N-1127-perf-w3-2b-search-streaming.txt）。
package aisessions

import (
	"context"
	"fmt"
	"path/filepath"
	"reflect"
	"runtime"
	"sort"
	"strings"
	"testing"
	"time"
)

func w32bOpenIndex(t *testing.T) *SQLiteIndex {
	t.Helper()
	dir := t.TempDir()
	idx, err := OpenSQLiteIndex(filepath.Join(dir, "index-v2.sqlite"), filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatalf("open sqlite index: %v", err)
	}
	t.Cleanup(func() { idx.Close() })
	return idx
}

func w32bSeedSession(t *testing.T, idx *SQLiteIndex, key, id, title string, messages []Message) {
	t.Helper()
	summary := SessionSummary{
		Key:       key,
		ID:        id,
		Source:    SourceCodex,
		Title:     title,
		ProjectPath: "/tmp/w32b",
		FilePath:  "/tmp/" + id + ".jsonl",
		MTime:     1,
		Size:      int64(len(title) + 1),
	}
	if err := idx.SaveMessages(context.Background(), summary, messages); err != nil {
		t.Fatalf("seed session %s: %v", key, err)
	}
}

func w32bKeys(summaries []SessionSummary) []string {
	keys := make([]string, len(summaries))
	for i := range summaries {
		keys[i] = summaries[i].Key
	}
	return keys
}

func sortedKeys(summaries []SessionSummary) []string {
	keys := w32bKeys(summaries)
	sort.Strings(keys)
	return keys
}

// w32bBulkSearchShadow is the pre-phase-C SQLiteIndex.Search body kept verbatim
// as the parity oracle: it materializes every text of the session with
// SelectContext before checking strings.Contains(strings.ToLower(text), query).
// Search must keep returning byte-identical results to this shadow.
func w32bBulkSearchShadow(ctx context.Context, idx *SQLiteIndex, opts SearchOptions) ([]SessionSummary, error) {
	query := strings.ToLower(strings.TrimSpace(opts.Query))
	summaries, err := idx.List(ctx, ListOptions{
		Source:          opts.Source,
		Project:         opts.Project,
		Projects:        opts.Projects,
		ExcludeProjects: opts.ExcludeProjects,
		Limit:           0,
		TagFilters:      opts.TagFilters,
		ExcludeTags:     opts.ExcludeTags,
		TagPresence:     opts.TagPresence,
	})
	if err != nil {
		return nil, err
	}
	if query == "" {
		sortSummariesBy(summaries, opts.SortField, opts.SortDesc)
		return attachContext(ctx, limitSummaries(summaries, opts.Limit), summaries, ListOptions{
			ExcludeProjects: opts.ExcludeProjects,
			ExcludeTags:     opts.ExcludeTags,
			AttachMode:      opts.AttachMode,
			AttachMaxRows:   opts.AttachMaxRows,
		}), nil
	}
	var filtered []SessionSummary
	for _, summary := range summaries {
		if ctx.Err() != nil {
			return filtered, ctx.Err()
		}
		if summaryMatchesQuery(summary, query) {
			filtered = append(filtered, summary)
			continue
		}
		var texts []string
		err := idx.db.SelectContext(ctx, &texts, `SELECT text FROM ai_session_messages WHERE session_key = ?`, summary.Key)
		if err != nil {
			return filtered, err
		}
		for _, text := range texts {
			if strings.Contains(strings.ToLower(text), query) {
				filtered = append(filtered, summary)
				break
			}
		}
	}
	sortSummariesBy(filtered, opts.SortField, opts.SortDesc)
	return attachContext(ctx, limitSummaries(filtered, opts.Limit), summaries, ListOptions{
		ExcludeProjects: opts.ExcludeProjects,
		ExcludeTags:     opts.ExcludeTags,
		AttachMode:      opts.AttachMode,
		AttachMaxRows:   opts.AttachMaxRows,
	}), nil
}

// TestW32bSearchStreamingParity pins the Unicode substring semantics of the
// full-text search path: every query must produce the same result set as the
// pre-phase-C bulk implementation (byte-identical summaries, order included)
// and land on the explicitly expected sessions.
func TestW32bSearchStreamingParity(t *testing.T) {
	idx := w32bOpenIndex(t)

	// Tool text longer than the in-memory path's 4000-rune truncation: the
	// SQLite full-text path searches the stored text as-is (three paths must
	// not be mixed), so "needle" past 4000 runes must still match.
	longToolText := strings.Repeat("a", 4000) + "needle" + strings.Repeat("b", 500)

	const (
		keyCJK     = "codex:w32b-cjk:/tmp/w32b-cjk.jsonl"
		keyCase    = "codex:w32b-case:/tmp/w32b-case.jsonl"
		keyNaive   = "codex:w32b-naive:/tmp/w32b-naive.jsonl"
		keyTurk    = "codex:w32b-turk:/tmp/w32b-turk.jsonl"
		keyGreek   = "codex:w32b-greek:/tmp/w32b-greek.jsonl"
		keyLong    = "codex:w32b-long:/tmp/w32b-long.jsonl"
		keyThink   = "codex:w32b-think:/tmp/w32b-think.jsonl"
		keyNoHit   = "codex:w32b-nohit:/tmp/w32b-nohit.jsonl"
		keyTitle   = "codex:w32b-title:/tmp/w32b-title.jsonl"
		keySharedA = "codex:w32b-shareda:/tmp/w32b-shareda.jsonl"
		keySharedB = "codex:w32b-sharedb:/tmp/w32b-sharedb.jsonl"
	)

	w32bSeedSession(t, idx, keyCJK, "w32b-cjk", "会话 cjk", []Message{
		{Seq: 1, Role: RoleUser, Text: "这是一个中文测试消息，包含错误处理逻辑"},
		{Seq: 2, Role: RoleAssistant, Text: "回答：已定位到错误根源"},
	})
	w32bSeedSession(t, idx, keyCase, "w32b-case", "case mix session", []Message{
		{Seq: 1, Role: RoleUser, Text: "Please FIXTHEBUG before release"},
	})
	w32bSeedSession(t, idx, keyNaive, "w32b-naive", "unicode naive session", []Message{
		{Seq: 1, Role: RoleUser, Text: "NAÏVE café résumé"},
	})
	w32bSeedSession(t, idx, keyTurk, "w32b-turk", "unicode turkish session", []Message{
		{Seq: 1, Role: RoleUser, Text: "İSTANBUL hava durumu"},
	})
	w32bSeedSession(t, idx, keyGreek, "w32b-greek", "unicode greek session", []Message{
		{Seq: 1, Role: RoleUser, Text: "ΚαΛΗΜΈΡΑ κόσμε"},
	})
	w32bSeedSession(t, idx, keyLong, "w32b-long", "long tool session", []Message{
		{Seq: 1, Role: RoleTool, Text: longToolText},
	})
	w32bSeedSession(t, idx, keyThink, "w32b-think", "thinking only session", []Message{
		{Seq: 1, Role: RoleAssistant, Text: "plain answer", Thinking: "secretthinkingneedle"},
	})
	w32bSeedSession(t, idx, keyNoHit, "w32b-nohit", "no hit session", []Message{
		{Seq: 1, Role: RoleUser, Text: "completely unrelated content xyzzy"},
	})
	w32bSeedSession(t, idx, keyTitle, "w32b-title", "titleonlyneedle session", []Message{
		{Seq: 1, Role: RoleUser, Text: "no body match here"},
	})
	w32bSeedSession(t, idx, keySharedA, "w32b-shareda", "sharedneedle in title", []Message{
		{Seq: 1, Role: RoleUser, Text: "plain body for shared a"},
	})
	w32bSeedSession(t, idx, keySharedB, "w32b-sharedb", "shared in body session", []Message{
		{Seq: 1, Role: RoleUser, Text: "body carries sharedneedle here"},
	})

	allKeys := []string{keyCJK, keyCase, keyNaive, keyTurk, keyGreek, keyLong, keyThink, keyNoHit, keyTitle, keySharedA, keySharedB}
	sort.Strings(allKeys)

	// Turkish İ lowercases to "i" + combining dot under Go unicode.ToLower;
	// SQLite ASCII lower() would miss this case (design §3.C 10-case对拍).
	turkQuery := strings.ToLower("İSTANBUL")

	cases := []struct {
		name  string
		query string
		want  []string
	}{
		{"cjk substring", "中文测试", []string{keyCJK}},
		{"cjk high-hit term", "错误", []string{keyCJK}},
		{"case-insensitive", "FixTheBug", []string{keyCase}},
		{"naive diacritic", "naïve", []string{keyNaive}},
		{"naive uppercase diacritic", "NAÏVE", []string{keyNaive}},
		{"turkish dotted I", turkQuery, []string{keyTurk}},
		{"greek accented", "καλημέρα", []string{keyGreek}},
		{"long tool text past 4000 runes", "needle", []string{keyLong, keyTitle, keySharedA, keySharedB}},
		{"query with padding and case", "  NEEDLE  ", []string{keyLong, keyTitle, keySharedA, keySharedB}},
		{"thinking is not searched", "secretthinkingneedle", []string{}},
		{"metadata title hit", "titleonlyneedle", []string{keyTitle}},
		{"metadata hit plus body hit", "sharedneedle", []string{keySharedA, keySharedB}},
		{"no hit", "absent_ascii", []string{}},
		{"empty query lists all", "", allKeys},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			opts := SearchOptions{Query: tc.query, Limit: 0}
			got, err := idx.Search(context.Background(), opts)
			if err != nil {
				t.Fatalf("Search(%q): %v", tc.query, err)
			}
			wantShadow, err := w32bBulkSearchShadow(context.Background(), idx, opts)
			if err != nil {
				t.Fatalf("shadow Search(%q): %v", tc.query, err)
			}
			// Byte-identical parity with the pre-phase-C bulk implementation,
			// including result order and every summary field.
			if !reflect.DeepEqual(got, wantShadow) {
				t.Fatalf("Search(%q) drifted from bulk shadow:\n got keys=%v\nwant keys=%v",
					tc.query, w32bKeys(got), w32bKeys(wantShadow))
			}
			expected := append([]string{}, tc.want...)
			sort.Strings(expected)
			if diff := sortedKeys(got); !reflect.DeepEqual(diff, expected) {
				t.Fatalf("Search(%q) keys=%v, want %v", tc.query, diff, expected)
			}
		})
	}
}

// TestW32bSearchStreamingAllocBound is the phase-C change target: with the
// needle in the first message of every session, the pre-phase-C implementation
// still materialized all 100 messages (≈48MB of text) per session for each
// search; the streaming implementation must stop at the first hit row and keep
// per-search allocations far below that. Thresholds sit well under the
// pre-change numbers (documented in loop/red/N-1127-perf-w3-2b-search-streaming.txt)
// and well above the post-change numbers.
func TestW32bSearchStreamingAllocBound(t *testing.T) {
	idx := w32bOpenIndex(t)

	const (
		sessions = 24
		rows     = 100
	)
	filler := strings.Repeat("loremipsumdolor ", 1250) // ≈20KB lowercase ASCII: ToLower allocates nothing
	for s := 0; s < sessions; s++ {
		key := fmt.Sprintf("codex:w32b-bulk%02d:/tmp/w32b-bulk%02d.jsonl", s, s)
		msgs := make([]Message, 0, rows)
		msgs = append(msgs, Message{Seq: 1, Role: RoleUser, Text: fmt.Sprintf("earlyneedle hit in session %02d", s)})
		for i := 2; i <= rows; i++ {
			msgs = append(msgs, Message{Seq: i, Role: RoleAssistant, Text: filler})
		}
		w32bSeedSession(t, idx, key, fmt.Sprintf("w32b-bulk%02d", s), fmt.Sprintf("bulk session %02d", s), msgs)
	}

	ctx := context.Background()
	query := "earlyneedle"

	// Warm page cache and database/sql state before measuring.
	if _, err := idx.Search(ctx, SearchOptions{Query: query}); err != nil {
		t.Fatalf("warmup Search: %v", err)
	}

	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	start := time.Now()
	results, err := idx.Search(ctx, SearchOptions{Query: query})
	elapsed := time.Since(start)
	runtime.ReadMemStats(&after)
	if err != nil {
		t.Fatalf("Search: %v", err)
	}
	if len(results) != sessions {
		t.Fatalf("Search returned %d sessions, want %d", len(results), sessions)
	}
	totalAlloc := after.TotalAlloc - before.TotalAlloc

	allocs := testing.AllocsPerRun(3, func() {
		if _, err := idx.Search(ctx, SearchOptions{Query: query}); err != nil {
			t.Errorf("Search during AllocsPerRun: %v", err)
		}
	})

	// Rows scanned by the two strategies (instrumented equivalents of the old
	// bulk loop and the new streaming loop) — logged for the prove report.
	summaries, err := idx.List(ctx, ListOptions{Limit: 0})
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	bulkScanned := w32bBulkRowsScanned(t, ctx, idx, summaries, query)
	streamScanned := w32bStreamRowsScanned(t, ctx, idx, summaries, query)
	if bulkScanned != sessions*rows {
		t.Fatalf("bulk strategy scanned %d rows, want %d", bulkScanned, sessions*rows)
	}
	if streamScanned != sessions {
		t.Fatalf("streaming strategy scanned %d rows, want %d (first row of each session)", streamScanned, sessions)
	}

	// Timed runs of the product Search for the before/after report.
	timings := make([]time.Duration, 0, 5)
	for i := 0; i < 5; i++ {
		s := time.Now()
		if _, err := idx.Search(ctx, SearchOptions{Query: query}); err != nil {
			t.Fatalf("timed Search: %v", err)
		}
		timings = append(timings, time.Since(s))
	}
	sort.Slice(timings, func(i, j int) bool { return timings[i] < timings[j] })

	t.Logf("W32b bench: sessions=%d rows/session=%d totalRows=%d bulkRowsScanned=%d streamRowsScanned=%d",
		sessions, rows, sessions*rows, bulkScanned, streamScanned)
	t.Logf("W32b product Search: totalAlloc=%.2f MB allocsPerRun=%.0f timeRun1=%s timeMedian=%s",
		float64(totalAlloc)/1e6, allocs, elapsed, timings[len(timings)/2])

	const (
		// Pre-change baseline: bulk materialization allocated ≈95MB and ≈2.6k+
		// allocations per search on this corpus (red run captured in
		// loop/red/N-1127-perf-w3-2b-search-streaming.txt). Streaming stays
		// around ≈1MB / ≈500 allocations.
		maxTotalAlloc = 12 << 20
		maxAllocs     = 1500
	)
	if totalAlloc > maxTotalAlloc {
		t.Errorf("Search allocated %.2f MB for one query, cap is %.2f MB (bulk materialization not eliminated)",
			float64(totalAlloc)/1e6, float64(maxTotalAlloc)/1e6)
	}
	if allocs > maxAllocs {
		t.Errorf("Search allocations per run = %.0f, cap is %d (bulk materialization not eliminated)", allocs, maxAllocs)
	}
}

// w32bBulkRowsScanned counts the rows the pre-phase-C strategy reads: every
// message row of every metadata-missed session, no early stop.
func w32bBulkRowsScanned(t *testing.T, ctx context.Context, idx *SQLiteIndex, summaries []SessionSummary, query string) int {
	t.Helper()
	scanned := 0
	for _, summary := range summaries {
		if summaryMatchesQuery(summary, query) {
			continue
		}
		var texts []string
		if err := idx.db.SelectContext(ctx, &texts, `SELECT text FROM ai_session_messages WHERE session_key = ?`, summary.Key); err != nil {
			t.Fatalf("bulk scan %s: %v", summary.Key, err)
		}
		scanned += len(texts)
	}
	return scanned
}

// w32bStreamRowsScanned counts the rows the streaming strategy reads: rows up
// to and including the first matching row of each session.
func w32bStreamRowsScanned(t *testing.T, ctx context.Context, idx *SQLiteIndex, summaries []SessionSummary, query string) int {
	t.Helper()
	scanned := 0
	for _, summary := range summaries {
		if summaryMatchesQuery(summary, query) {
			continue
		}
		rows, err := idx.db.QueryxContext(ctx, `SELECT text FROM ai_session_messages WHERE session_key = ?`, summary.Key)
		if err != nil {
			t.Fatalf("stream scan %s: %v", summary.Key, err)
		}
		for rows.Next() {
			var text string
			if err := rows.Scan(&text); err != nil {
				rows.Close()
				t.Fatalf("stream scan %s: %v", summary.Key, err)
			}
			scanned++
			if strings.Contains(strings.ToLower(text), query) {
				break
			}
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			t.Fatalf("stream scan %s: %v", summary.Key, err)
		}
		if err := rows.Close(); err != nil {
			t.Fatalf("stream close %s: %v", summary.Key, err)
		}
	}
	return scanned
}
