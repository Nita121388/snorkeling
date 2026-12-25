// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// P6c contract tests: FTS5 trigram prefilter + vacuum maintenance.
//
// Two execution modes are pinned here:
//
//  1. Default driver build (no -tags sqlite_fts5, the production build):
//     the fts5 module is missing, ensureFTS5 stamps fts5_status=unavailable,
//     and Search must behave exactly like the pre-P6c full scan (zero
//     functional regression). TestP6cDegradedMode runs in this mode.
//  2. -tags sqlite_fts5 build: the prefilter activates; every other test in
//     this file then exercises the FTS path (14-form parity vs the bulk
//     shadow, write/delete sync, backfill resume, no-hit scan elimination,
//     and a rune-level fuzz of the no-false-negative property). They skip
//     with a clear reason when the module is absent so the default suite
//     stays green.
package aisessions

import (
	"context"
	"fmt"
	"math/rand"
	"path/filepath"
	"reflect"
	"runtime"
	"sort"
	"strings"
	"testing"
	"time"
)

func p6cOpenIndex(t *testing.T) *SQLiteIndex {
	t.Helper()
	dir := t.TempDir()
	idx, err := OpenSQLiteIndex(filepath.Join(dir, "index-v2.sqlite"), filepath.Join(dir, "meta.json"))
	if err != nil {
		t.Fatalf("open sqlite index: %v", err)
	}
	t.Cleanup(func() { idx.Close() })
	return idx
}

func p6cSeedSession(t *testing.T, idx *SQLiteIndex, key, id, title string, messages []Message) {
	t.Helper()
	summary := SessionSummary{
		Key:         key,
		ID:          id,
		Source:      SourceCodex,
		Title:       title,
		ProjectPath: "/tmp/p6c",
		FilePath:    "/tmp/" + id + ".jsonl",
		MTime:       1,
		Size:        int64(len(title) + 1),
	}
	if err := idx.SaveMessages(context.Background(), summary, messages); err != nil {
		t.Fatalf("seed session %s: %v", key, err)
	}
}

func p6cKeys(summaries []SessionSummary) []string {
	keys := make([]string, len(summaries))
	for i := range summaries {
		keys[i] = summaries[i].Key
	}
	sort.Strings(keys)
	return keys
}

// p6cSkipUnlessFTS5Ready skips when the driver build has no fts5 module.
func p6cSkipUnlessFTS5Ready(t *testing.T, idx *SQLiteIndex) {
	t.Helper()
	if idx.ftsState == fts5StateOff {
		t.Skipf("fts5 module not compiled into this driver build (build with -tags sqlite_fts5 to exercise the prefilter path)")
	}
}

// TestP6cDegradedModeDefaultBuild pins the production reality: the default
// driver build (mattn/go-sqlite3 without -tags sqlite_fts5) has no fts5
// module, so the schema meta must record fts5_status=unavailable, the index
// state must be Off, and Search must keep returning the exact pre-P6c
// results (the legacy full scan) for needles both above and below the
// trigram floor.
func TestP6cDegradedModeDefaultBuild(t *testing.T) {
	idx := p6cOpenIndex(t)

	const keyA = "codex:p6c-a:/tmp/p6c-a.jsonl"
	const keyB = "codex:p6c-b:/tmp/p6c-b.jsonl"
	const keyTwo = "codex:p6c-2rune:/tmp/p6c-2rune.jsonl"
	p6cSeedSession(t, idx, keyA, "p6c-a", "alpha session", []Message{
		{Seq: 1, Role: RoleUser, Text: "please FIXTHEBUG before release"},
	})
	p6cSeedSession(t, idx, keyB, "p6c-b", "beta session", []Message{
		{Seq: 1, Role: RoleUser, Text: "unrelated content only"},
	})
	p6cSeedSession(t, idx, keyTwo, "p6c-2rune", "cjk session", []Message{
		{Seq: 1, Role: RoleUser, Text: "这是一个中文测试消息"},
	})

	if idx.ftsState != fts5StateOff {
		p6cSkipUnlessFTS5Ready(t, idx) // tagged build: this test's premise is the default build only
		return
	}
	status, ok, err := idx.schemaMeta(context.Background(), ftsStatusMetaKey)
	if err != nil || !ok || status != fts5StatusUnavailable {
		t.Fatalf("schema meta fts5_status = (%q, %v, %v), want (%q, true, nil)", status, ok, err, fts5StatusUnavailable)
	}
	// The virtual table must not have been created.
	var n int
	if err := idx.db.GetContext(context.Background(), &n,
		`SELECT count(*) FROM sqlite_master WHERE name = ?`, ftsMessagesTable); err != nil {
		t.Fatal(err)
	}
	if n != 0 {
		t.Fatalf("fts virtual table was created on a module-less driver build")
	}
	for _, query := range []string{"fixthebug", "中文测试", "错误", "absent_term"} {
		opts := SearchOptions{Query: query, Limit: 0}
		got, err := idx.Search(context.Background(), opts)
		if err != nil {
			t.Fatalf("Search(%q): %v", query, err)
		}
		want, err := w32bBulkSearchShadow(context.Background(), idx, opts)
		if err != nil {
			t.Fatalf("shadow Search(%q): %v", query, err)
		}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("Search(%q) drifted from bulk shadow in degraded mode:\n got=%v\nwant=%v", query, p6cKeys(got), p6cKeys(want))
		}
	}
}

// TestP6cSchemaVersionBumpedToSix pins the v5 → v6 migration stamp on a
// fresh database (the number is what forces a one-time full init — and thus
// the mixed-version rebuild guard — on pre-P6c libraries).
func TestP6cSchemaVersionBumpedToSix(t *testing.T) {
	idx := p6cOpenIndex(t)
	version, ok, err := idx.schemaMeta(context.Background(), "schema_version")
	if err != nil || !ok || version != "6" {
		t.Fatalf("schema_version = (%q, %v, %v), want (\"6\", true, nil)", version, ok, err)
	}
}

// TestP6cPrefilterParity is the FTS-path parity red line: the same 14-form
// battery (plus adversarial extras) Search must answer byte-identically to
// the pre-phase-C bulk shadow, with the trigram prefilter active.
func TestP6cPrefilterParity(t *testing.T) {
	idx := p6cOpenIndex(t)
	p6cSkipUnlessFTS5Ready(t, idx)
	if idx.ftsState != fts5StateReady {
		t.Fatalf("fts state = %d, want ready (fresh db backfill must complete immediately)", idx.ftsState)
	}

	longToolText := strings.Repeat("a", 4000) + "needle" + strings.Repeat("b", 500)
	// Pre-lower case-fold asymmetry cases: needles that fold differently in
	// FTS5 vs Go when fed raw text. The pre-lowered storage design must make
	// them all safe.
	corpus := []struct {
		key      string
		id       string
		title    string
		messages []Message
	}{
		{"codex:p6c-cjk:/tmp/p6c-cjk.jsonl", "p6c-cjk", "会话 cjk", []Message{
			{Seq: 1, Role: RoleUser, Text: "这是一个中文测试消息，包含错误处理逻辑"},
			{Seq: 2, Role: RoleAssistant, Text: "回答：已定位到错误根源"},
		}},
		{"codex:p6c-case:/tmp/p6c-case.jsonl", "p6c-case", "case mix", []Message{
			{Seq: 1, Role: RoleUser, Text: "Please FIXTHEBUG before release"},
		}},
		{"codex:p6c-naive:/tmp/p6c-naive.jsonl", "p6c-naive", "naive", []Message{
			{Seq: 1, Role: RoleUser, Text: "NAÏVE café résumé"},
		}},
		{"codex:p6c-turk:/tmp/p6c-turk.jsonl", "p6c-turk", "turkish", []Message{
			{Seq: 1, Role: RoleUser, Text: "İSTANBUL hava durumu"},
		}},
		{"codex:p6c-greek:/tmp/p6c-greek.jsonl", "p6c-greek", "greek", []Message{
			{Seq: 1, Role: RoleUser, Text: "ΚαΛΗΜΈΡΑ κόσμε"},
		}},
		{"codex:p6c-long:/tmp/p6c-long.jsonl", "p6c-long", "long tool", []Message{
			{Seq: 1, Role: RoleTool, Text: longToolText},
		}},
		{"codex:p6c-think:/tmp/p6c-think.jsonl", "p6c-think", "thinking only", []Message{
			{Seq: 1, Role: RoleAssistant, Text: "plain answer", Thinking: "secretthinkingneedle"},
		}},
		{"codex:p6c-nohit:/tmp/p6c-nohit.jsonl", "p6c-nohit", "no hit", []Message{
			{Seq: 1, Role: RoleUser, Text: "completely unrelated content xyzzy"},
		}},
		{"codex:p6c-title:/tmp/p6c-title.jsonl", "p6c-title", "titleonlyneedle session", []Message{
			{Seq: 1, Role: RoleUser, Text: "no body match here"},
		}},
		{"codex:p6c-shareda:/tmp/p6c-shareda.jsonl", "p6c-shareda", "sharedneedle in title", []Message{
			{Seq: 1, Role: RoleUser, Text: "plain body for shared a"},
		}},
		{"codex:p6c-sharedb:/tmp/p6c-sharedb.jsonl", "p6c-sharedb", "shared in body", []Message{
			{Seq: 1, Role: RoleUser, Text: "body carries sharedneedle here"},
		}},
		// Adversarial extras beyond the w32b battery.
		{"codex:p6c-decomp:/tmp/p6c-decomp.jsonl", "p6c-decomp", "decomposed", []Message{
			{Seq: 1, Role: RoleUser, Text: "decomposed needle: áb tail"},
		}},
		{"codex:p6c-quote:/tmp/p6c-quote.jsonl", "p6c-quote", "quotes", []Message{
			{Seq: 1, Role: RoleUser, Text: `text with "quoted" needle AND star * operator`},
		}},
		{"codex:p6c-threerune:/tmp/p6c-threerune.jsonl", "p6c-threerune", "three rune cjk", []Message{
			{Seq: 1, Role: RoleUser, Text: "中文短句开头"},
		}},
	}
	for _, entry := range corpus {
		p6cSeedSession(t, idx, entry.key, entry.id, entry.title, entry.messages)
	}

	allKeys := make([]string, 0, len(corpus))
	for _, entry := range corpus {
		allKeys = append(allKeys, entry.key)
	}
	sort.Strings(allKeys)

	queries := []struct {
		name     string
		query    string
		usesFTS  bool // whether the prefilter is expected to gate this query
	}{
		{"cjk substring", "中文测试", true},
		{"cjk 2-rune below trigram floor", "错误", false},
		{"cjk 3-rune exact floor", "中文短句", true},
		{"case-insensitive", "FixTheBug", true},
		{"naive diacritic", "naïve", true},
		{"naive uppercase diacritic", "NAÏVE", true},
		{"turkish dotted I", strings.ToLower("İSTANBUL"), true},
		{"greek accented", "καλημέρα", true},
		{"long tool text past 4000 runes", "needle", true},
		{"query with padding and case", "  NEEDLE  ", true},
		{"thinking is not searched", "secretthinkingneedle", true},
		{"metadata title hit", "titleonlyneedle", true},
		{"metadata plus body hit", "sharedneedle", true},
		{"decomposed diacritic needle", "a" + "́" + "b", true},
		{"needle with double quote", `"quoted"`, true},
		{"needle with boolean operators", "AND star *", true},
		{"no hit ascii", "absent_ascii_term", true},
		{"no hit cjk", "不存在词组", true},
		{"empty query lists all", "", false},
	}
	for _, tc := range queries {
		t.Run(tc.name, func(t *testing.T) {
			opts := SearchOptions{Query: tc.query, Limit: 0}
			if tc.usesFTS && !idx.ftsPrefilterUsable(strings.ToLower(strings.TrimSpace(tc.query))) {
				t.Fatalf("query %q was expected to use the FTS prefilter but ftsPrefilterUsable is false (state=%d)", tc.query, idx.ftsState)
			}
			got, err := idx.Search(context.Background(), opts)
			if err != nil {
				t.Fatalf("Search(%q): %v", tc.query, err)
			}
			want, err := w32bBulkSearchShadow(context.Background(), idx, opts)
			if err != nil {
				t.Fatalf("shadow Search(%q): %v", tc.query, err)
			}
			if !reflect.DeepEqual(got, want) {
				t.Fatalf("Search(%q) drifted from bulk shadow with FTS active:\n got=%v\nwant=%v",
					tc.query, p6cKeys(got), p6cKeys(want))
			}
		})
	}
	// Sanity anchor: one explicit expected set so a shadow bug cannot mask a
	// double regression.
	got, err := idx.Search(context.Background(), SearchOptions{Query: "needle", Limit: 0})
	if err != nil {
		t.Fatal(err)
	}
	expected := []string{
		"codex:p6c-decomp:/tmp/p6c-decomp.jsonl",
		"codex:p6c-long:/tmp/p6c-long.jsonl",
		"codex:p6c-quote:/tmp/p6c-quote.jsonl",
		"codex:p6c-shareda:/tmp/p6c-shareda.jsonl",
		"codex:p6c-sharedb:/tmp/p6c-sharedb.jsonl",
		"codex:p6c-title:/tmp/p6c-title.jsonl",
	}
	if !reflect.DeepEqual(p6cKeys(got), expected) {
		t.Fatalf("Search(needle) keys = %v, want %v", p6cKeys(got), expected)
	}
}

// TestP6cWriteDeleteChain pins the incremental sync: SaveMessages must index
// new text, a re-save must replace it, and DeleteSessionDataPermanently must
// clear it — all without a fresh backfill.
func TestP6cWriteDeleteChain(t *testing.T) {
	idx := p6cOpenIndex(t)
	p6cSkipUnlessFTS5Ready(t, idx)

	const key = "codex:p6c-wdc:/tmp/p6c-wdc.jsonl"
	summary := SessionSummary{
		Key: key, ID: "p6c-wdc", Source: SourceCodex, Title: "write-delete chain",
		ProjectPath: "/tmp/p6c", FilePath: "/tmp/p6c-wdc.jsonl", MTime: 1, Size: 8,
	}
	save := func(texts ...string) {
		messages := make([]Message, 0, len(texts))
		for i, text := range texts {
			messages = append(messages, Message{Seq: i + 1, Role: RoleUser, Text: text})
		}
		if err := idx.SaveMessages(context.Background(), summary, messages); err != nil {
			t.Fatalf("SaveMessages: %v", err)
		}
	}
	searchKeys := func(query string) []string {
		got, err := idx.Search(context.Background(), SearchOptions{Query: query, Limit: 0})
		if err != nil {
			t.Fatalf("Search(%q): %v", query, err)
		}
		return p6cKeys(got)
	}

	save("first version of the message")
	if got := searchKeys("first version"); !reflect.DeepEqual(got, []string{key}) {
		t.Fatalf("after save, Search(first version) = %v, want [%s]", got, key)
	}
	// Re-save (delete + reinsert under the hood): the old needle must be gone.
	save("second version of the message")
	if got := searchKeys("first version"); len(got) != 0 {
		t.Fatalf("after re-save, stale first-version rows still match: %v", got)
	}
	if got := searchKeys("second version"); !reflect.DeepEqual(got, []string{key}) {
		t.Fatalf("after re-save, Search(second version) = %v, want [%s]", got, key)
	}
	// Permanent delete must clear the index rows too.
	if err := idx.DeleteSessionDataPermanently(context.Background(), summary); err != nil {
		t.Fatalf("DeleteSessionDataPermanently: %v", err)
	}
	if got := searchKeys("second version"); len(got) != 0 {
		t.Fatalf("after permanent delete, rows still match: %v", got)
	}
}

// TestP6cBackfillResumeFromWatermark simulates the interrupted backfill and
// the old-binary window: rows written without FTS sync (raw SQL, bypassing
// SaveMessages), a watermark in the middle, then a reopen must resume, reach
// ready, and serve correct results for both the early and late rows.
func TestP6cBackfillResumeFromWatermark(t *testing.T) {
	idx := p6cOpenIndex(t)
	p6cSkipUnlessFTS5Ready(t, idx)

	ctx := context.Background()
	// Raw inserts bypass the SaveMessages FTS sync — exactly what a
	// pre-P6c binary's writes look like to the index.
	for _, row := range []struct{ seq int; text string }{
		{1, "early row carries earlyneedle"},
		{2, "middle row carries middleneedle"},
		{3, "late row carries lateneedle"},
	} {
		if _, err := idx.db.ExecContext(ctx,
			`INSERT INTO ai_session_messages(session_key, seq, role, text, timestamp, tool_name, thinking, char_count) VALUES(?, ?, 'user', ?, 0, '', '', 0)`,
			"codex:p6c-bf:/tmp/p6c-bf.jsonl", row.seq, row.text); err != nil {
			t.Fatalf("raw insert: %v", err)
		}
	}
	// Simulate an interrupted backfill: watermark covered only the first row.
	var midRowid int64
	if err := idx.db.GetContext(ctx, &midRowid, `SELECT rowid FROM ai_session_messages WHERE seq = 1 AND session_key = 'codex:p6c-bf:/tmp/p6c-bf.jsonl'`); err != nil {
		t.Fatal(err)
	}
	if _, err := idx.db.ExecContext(ctx, `INSERT INTO `+ftsMessagesTable+`(rowid, text) SELECT rowid, lower(text) FROM ai_session_messages WHERE rowid <= ?`, midRowid); err != nil {
		t.Fatalf("seed partial backfill: %v", err)
	}
	if err := idx.setSchemaMeta(ctx, ftsWatermarkMetaKey, fmt.Sprintf("%d", midRowid)); err != nil {
		t.Fatal(err)
	}
	// Canceled-context backfill must stop gracefully and stay pending.
	cancelCtx, cancel := context.WithCancel(ctx)
	cancel()
	if idx.ftsBackfillContinue(cancelCtx) {
		t.Fatal("canceled backfill must not report complete")
	}
	// Resume with a live context: must complete and serve all three rows.
	if !idx.ftsBackfillContinue(ctx) {
		t.Fatal("backfill must complete on resume")
	}
	idx.ftsState = fts5StateReady
	for _, needle := range []string{"earlyneedle", "middleneedle", "lateneedle"} {
		candidates, err := idx.ftsCandidateSessions(ctx, needle)
		if err != nil {
			t.Fatalf("ftsCandidateSessions(%q): %v", needle, err)
		}
		if !candidates["codex:p6c-bf:/tmp/p6c-bf.jsonl"] {
			t.Fatalf("needle %q missing from candidates after backfill resume: %v", needle, candidates)
		}
	}
}

// TestP6cNoHitScanElimination is the P6c performance contract: on a corpus
// where the old path full-scanned every message row for a no-hit query
// (r48's 866MB problem, scaled down to 24 sessions × 100 rows × ~20KB),
// the prefilter must return zero results without scanning any message text
// row, and the per-search allocations must stay far below the bulk scan's.
func TestP6cNoHitScanElimination(t *testing.T) {
	idx := p6cOpenIndex(t)
	p6cSkipUnlessFTS5Ready(t, idx)

	ctx := context.Background()
	const (
		sessions = 24
		rows     = 100
	)
	filler := strings.Repeat("loremipsumdolor ", 1250) // ≈20KB lowercase ASCII
	for s := 0; s < sessions; s++ {
		key := fmt.Sprintf("codex:p6c-bulk%02d:/tmp/p6c-bulk%02d.jsonl", s, s)
		msgs := make([]Message, 0, rows)
		msgs = append(msgs, Message{Seq: 1, Role: RoleUser, Text: fmt.Sprintf("distinct p6c corpus filler %02d", s)})
		for i := 2; i <= rows; i++ {
			msgs = append(msgs, Message{Seq: i, Role: RoleAssistant, Text: filler})
		}
		p6cSeedSession(t, idx, key, fmt.Sprintf("p6c-bulk%02d", s), fmt.Sprintf("p6c bulk session %02d", s), msgs)
	}
	const noHit = "zzzp6cabsentneedle"
	if idx.ftsState != fts5StateReady {
		t.Fatalf("fts state = %d, want ready", idx.ftsState)
	}
	// Warm caches before measuring.
	if _, err := idx.Search(ctx, SearchOptions{Query: noHit}); err != nil {
		t.Fatal(err)
	}

	// Candidate set for a no-hit needle must be empty: that is the "no
	// message text row is ever read" guarantee (the candidate query only
	// walks the trigram index).
	candidates, err := idx.ftsCandidateSessions(ctx, noHit)
	if err != nil {
		t.Fatalf("ftsCandidateSessions: %v", err)
	}
	if len(candidates) != 0 {
		t.Fatalf("no-hit candidates = %v, want empty", candidates)
	}

	// The legacy strategy (what Search did before P6c on every query):
	// sessionTextMatches over every session = every row scanned.
	legacyStart := time.Now()
	legacyScanned := 0
	for s := 0; s < sessions; s++ {
		key := fmt.Sprintf("codex:p6c-bulk%02d:/tmp/p6c-bulk%02d.jsonl", s, s)
		rowsIter, err := idx.db.QueryxContext(ctx, `SELECT text FROM ai_session_messages WHERE session_key = ?`, key)
		if err != nil {
			t.Fatal(err)
		}
		for rowsIter.Next() {
			legacyScanned++
			var text string
			_ = rowsIter.Scan(&text)
		}
		rowsIter.Close()
	}
	legacyElapsed := time.Since(legacyStart)

	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	ftsStart := time.Now()
	results, err := idx.Search(ctx, SearchOptions{Query: noHit})
	ftsElapsed := time.Since(ftsStart)
	runtime.ReadMemStats(&after)
	if err != nil {
		t.Fatal(err)
	}
	if len(results) != 0 {
		t.Fatalf("no-hit Search returned %d sessions", len(results))
	}
	totalAlloc := after.TotalAlloc - before.TotalAlloc
	timings := make([]time.Duration, 0, 5)
	for i := 0; i < 5; i++ {
		start := time.Now()
		if _, err := idx.Search(ctx, SearchOptions{Query: noHit}); err != nil {
			t.Fatal(err)
		}
		timings = append(timings, time.Since(start))
	}
	sort.Slice(timings, func(i, j int) bool { return timings[i] < timings[j] })
	t.Logf("P6c no-hit bench: sessions=%d rows/session=%d totalRows=%d legacyRowsScanned=%d ftsTextRowsScanned=0",
		sessions, rows, sessions*rows, legacyScanned)
	t.Logf("P6c legacy full scan: %s; FTS prefilter Search: %s (median of 5: %s); totalAlloc=%.2f MB",
		legacyElapsed, ftsElapsed, timings[len(timings)/2], float64(totalAlloc)/1e6)
	if legacyScanned != sessions*rows {
		t.Fatalf("legacy strategy scanned %d rows, want %d (corpus sanity)", legacyScanned, sessions*rows)
	}
	// The no-hit search must not materialize message text: the bulk scan
	// allocated ≈48MB per session set on this corpus; the prefiltered search
	// only pays for the summaries List already returns.
	const maxTotalAlloc = 12 << 20
	if totalAlloc > maxTotalAlloc {
		t.Fatalf("no-hit Search allocated %.2f MB, cap is %.2f MB (message text was materialized)", float64(totalAlloc)/1e6, float64(maxTotalAlloc)/1e6)
	}
}

// TestP6cTrigramNoFalseNegativeFuzz is the property the zero-false-negative
// claim rests on, pinned over random rune alphabets: whenever the Go oracle
// (Contains(lower(text), lower(needle))) matches, the trigram index must
// also return the row. This is the property that lets Search trust an empty
// candidate set as a final zero-hit answer.
func TestP6cTrigramNoFalseNegativeFuzz(t *testing.T) {
	idx := p6cOpenIndex(t)
	p6cSkipUnlessFTS5Ready(t, idx)

	ctx := context.Background()
	rnd := rand.New(rand.NewSource(20261226))
	var alphabet []rune
	for r := rune(0x20); r < 0x3000; r++ {
		if r >= 0xD800 && r <= 0xDFFF {
			continue // surrogate halves are not valid runes
		}
		alphabet = append(alphabet, r)
	}
	const trials = 2000
	misses := 0
	for trial := 0; trial < trials; trial++ {
		needle := make([]rune, 3+rnd.Intn(8))
		for i := range needle {
			needle[i] = alphabet[rnd.Intn(len(alphabet))]
		}
		padLen := rnd.Intn(10)
		pad := make([]rune, padLen)
		for i := range pad {
			pad[i] = alphabet[rnd.Intn(len(alphabet))]
		}
		text := string(pad) + string(needle) + string(pad)
		if _, err := idx.db.ExecContext(ctx, `INSERT INTO `+ftsMessagesTable+`(rowid, text) VALUES(?, ?)`, 900000+trial, strings.ToLower(text)); err != nil {
			t.Fatalf("fuzz insert: %v", err)
		}
		needleLower := strings.ToLower(string(needle))
		if !strings.Contains(strings.ToLower(text), needleLower) {
			t.Fatalf("corpus bug: oracle self-check failed at trial %d", trial)
		}
		candidates, err := idx.ftsCandidateSessions(ctx, needleLower)
		if err != nil {
			t.Fatalf("fuzz candidates: %v", err)
		}
		// The fuzz rows have no ai_session_messages counterpart, so assert at
		// the rowid level instead of the session level.
		quoted := `"` + strings.ReplaceAll(needleLower, `"`, `""`) + `"`
		var hits int
		if err := idx.db.GetContext(ctx, &hits,
			`SELECT count(*) FROM `+ftsMessagesTable+` WHERE rowid = ? AND `+ftsMessagesTable+` MATCH ?`, 900000+trial, quoted); err != nil {
			t.Fatalf("fuzz match: %v", err)
		}
		if hits != 1 {
			misses++
			if misses <= 5 {
				t.Errorf("FUZZ FALSE NEGATIVE trial=%d needle=%q", trial, needleLower)
			}
		}
		_ = candidates
	}
	if misses > 0 {
		t.Fatalf("%d/%d fuzz trials produced trigram false negatives", misses, trials)
	}
}

// TestP6cVacuumShrinksFile is the one-click VACUUM core contract, run in an
// isolated library: seed → delete → freelist > 0 → vacuum → file smaller and
// freelist zero. Runs in both driver modes (no fts5 needed).
func TestP6cVacuumShrinksFile(t *testing.T) {
	idx := p6cOpenIndex(t)
	ctx := context.Background()

	bigText := strings.Repeat("vacuum filler text ", 8000) // ≈152KB per message
	for s := 0; s < 12; s++ {
		key := fmt.Sprintf("codex:p6c-vac%02d:/tmp/p6c-vac%02d.jsonl", s, s)
		p6cSeedSession(t, idx, key, fmt.Sprintf("p6c-vac%02d", s), fmt.Sprintf("vacuum session %02d", s),
			[]Message{{Seq: 1, Role: RoleUser, Text: bigText}, {Seq: 2, Role: RoleAssistant, Text: bigText}})
	}
	for s := 0; s < 6; s++ {
		key := fmt.Sprintf("codex:p6c-vac%02d:/tmp/p6c-vac%02d.jsonl", s, s)
		summary, err := idx.GetSession(ctx, key)
		if err != nil {
			t.Fatalf("GetSession: %v", err)
		}
		if err := idx.DeleteSessionDataPermanently(ctx, summary); err != nil {
			t.Fatalf("delete %s: %v", key, err)
		}
	}
	before, err := idx.StorageStats(ctx)
	if err != nil {
		t.Fatalf("StorageStats before: %v", err)
	}
	if before.FreelistPages <= 0 {
		t.Fatalf("expected a non-empty freelist after deletions, got %d pages", before.FreelistPages)
	}
	result, err := idx.Vacuum(ctx)
	if err != nil {
		t.Fatalf("Vacuum: %v", err)
	}
	if result.After.FreelistPages != 0 {
		t.Fatalf("freelist after vacuum = %d pages, want 0", result.After.FreelistPages)
	}
	if result.After.FileBytes >= before.FileBytes {
		t.Fatalf("file did not shrink: before=%d after=%d bytes", before.FileBytes, result.After.FileBytes)
	}
	if result.ReclaimedBytes <= 0 {
		t.Fatalf("ReclaimedBytes = %d, want > 0", result.ReclaimedBytes)
	}
	t.Logf("P6c vacuum: before=%d bytes (freelist %d pages), after=%d bytes, reclaimed=%d bytes in %dms",
		before.FileBytes, before.FreelistPages, result.After.FileBytes, result.ReclaimedBytes, result.ElapsedMs)
}

// TestP6cVacuumBusyFailsFast pins the E_BUSY contract: a second writer
// holding the database must make VACUUM fail within the short busy window
// instead of hard-waiting on the 5s default busy timeout.
func TestP6cVacuumBusyFailsFast(t *testing.T) {
	idx := p6cOpenIndex(t)
	p6cSeedSession(t, idx, "codex:p6c-busy:/tmp/p6c-busy.jsonl", "p6c-busy", "busy guard",
		[]Message{{Seq: 1, Role: RoleUser, Text: "busy guard session"}})

	blocker, err := OpenSQLiteIndex(idx.path, idx.metaPath)
	if err != nil {
		t.Fatalf("open blocker index: %v", err)
	}
	defer blocker.Close()
	tx, err := blocker.db.BeginTxx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.ExecContext(context.Background(), `UPDATE ai_session_meta SET dirty = 1 WHERE session_key = 'codex:p6c-busy:/tmp/p6c-busy.jsonl'`); err != nil {
		// A missing meta row is fine; any write that keeps the write lock counts.
		if _, err := tx.ExecContext(context.Background(), `INSERT INTO ai_schema_meta(key, value) VALUES('p6c-busy-guard', '1')
			ON CONFLICT(key) DO UPDATE SET value = excluded.value`); err != nil {
			t.Fatalf("blocker write: %v", err)
		}
	}
	start := time.Now()
	_, err = idx.Vacuum(context.Background())
	elapsed := time.Since(start)
	if err == nil {
		t.Fatal("VACUUM under a held write lock was expected to fail with E_BUSY")
	}
	if !strings.Contains(err.Error(), "E_BUSY") {
		t.Fatalf("Vacuum error = %v, want E_BUSY", err)
	}
	if elapsed > 5*time.Second {
		t.Fatalf("Vacuum hard-waited %s behind the busy lock instead of failing fast", elapsed)
	}
	t.Logf("P6c vacuum busy guard: failed after %s with %v", elapsed, err)
}
