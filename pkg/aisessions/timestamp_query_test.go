// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// #17+#20 时间戳口径统一的契约测试（INBOX，loop N56-1218）。
//
// 索引库 ai_sessions.created_at/updated_at 是 epoch 毫秒；`wsh session list
// --query` 此前只做文本子串匹配（summaryMatchesQuery），完全不认时间戳——
// ISO 前缀 "2026-12-10" 与 epoch 毫秒前缀都静默返回 0 行（nita 12-10 实锤
// 38 条查成 0 条）。本文件锁三条契约：
//  1. 查询入口双轨：ISO 8601 前缀（含 '-' 或 ':' 的形态解析成 epoch 毫秒窗口）
//     与 epoch 毫秒数字前缀，同一前缀指到同一行；
//  2. 两条 Search 路径一致：SQLiteIndex.Search（sqlite_index.go）与 Manager
//     全量扫描路径（manager.go scanListNow → summaryMatchesQuery）都必须认
//     时间戳前缀；
//  3. 追加语义：时间戳命中只增不减，原有文本/标题/id 子串命中不受影响。
package aisessions

import (
	"context"
	"fmt"
	"path/filepath"
	"sort"
	"strconv"
	"testing"
	"time"
)

// tsqSeedSession 把一条带已知 created/updated（epoch 毫秒）的会话写进 sqlite 索引。
func tsqSeedSession(t *testing.T, idx *SQLiteIndex, key, id, title string, createdAt, updatedAt int64) {
	t.Helper()
	summary := SessionSummary{
		Key:         key,
		ID:          id,
		Source:      SourceCodex,
		Title:       title,
		ProjectPath: "/tmp/tsq",
		FilePath:    "/tmp/" + id + ".jsonl",
		CreatedAt:   createdAt,
		UpdatedAt:   updatedAt,
		MTime:       1,
		Size:        int64(len(title) + 1),
	}
	if err := idx.SaveMessages(context.Background(), summary, []Message{
		{Seq: 1, Role: RoleUser, Text: "plain body " + id},
	}); err != nil {
		t.Fatalf("seed session %s: %v", key, err)
	}
}

// tsqFakeProvider 是一个只回固定 summaries 的 Provider，用来驱动 Manager 的
// 全量扫描路径（scanListNow → summaryMatchesQuery）而不碰磁盘上的真实
// agent 目录。
type tsqFakeProvider struct {
	summaries []SessionSummary
}

func (p *tsqFakeProvider) Source() string { return SourceCodex }
func (p *tsqFakeProvider) List(ctx context.Context) ([]SessionSummary, error) {
	out := make([]SessionSummary, len(p.summaries))
	copy(out, p.summaries)
	return out, nil
}
func (p *tsqFakeProvider) LoadMessages(ctx context.Context, filePath string) ([]Message, error) {
	return nil, nil
}

// tsqSummaries 是三条已知时间戳的会话：12-10 当天、12-11 当天、无时间戳。
// 标题/正文刻意不含日期字符串，保证时间戳命中是唯一命中路径（改前必 0 行）。
func tsqSummaries(t *testing.T) (day10, day11, none SessionSummary) {
	t.Helper()
	day10Created := time.Date(2026, 12, 10, 9, 15, 0, 0, time.Local).UnixMilli()
	day10Updated := time.Date(2026, 12, 10, 10, 0, 0, 0, time.Local).UnixMilli()
	day11Created := time.Date(2026, 12, 11, 0, 10, 0, 0, time.Local).UnixMilli()
	day11Updated := time.Date(2026, 12, 12, 8, 0, 0, 0, time.Local).UnixMilli()
	day10 = SessionSummary{
		Key: "codex:tsq-day10:/tmp/tsq-day10.jsonl", ID: "tsq-day10", Source: SourceCodex,
		Title: "day ten session", ProjectPath: "/tmp/tsq", FilePath: "/tmp/tsq-day10.jsonl",
		CreatedAt: day10Created, UpdatedAt: day10Updated,
	}
	day11 = SessionSummary{
		Key: "codex:tsq-day11:/tmp/tsq-day11.jsonl", ID: "tsq-day11", Source: SourceCodex,
		Title: "day eleven session", ProjectPath: "/tmp/tsq", FilePath: "/tmp/tsq-day11.jsonl",
		CreatedAt: day11Created, UpdatedAt: day11Updated,
	}
	none = SessionSummary{
		Key: "codex:tsq-none:/tmp/tsq-none.jsonl", ID: "tsq-none", Source: SourceCodex,
		Title: "no timestamp session", ProjectPath: "/tmp/tsq", FilePath: "/tmp/tsq-none.jsonl",
	}
	return day10, day11, none
}

// tsqEpochPrefix 截取 epoch 毫秒值的前 10 位数字（≈1 秒窗口），代表
// "拿 epoch 前缀查"的统计口径。
func tsqEpochPrefix(t *testing.T, ms int64) string {
	t.Helper()
	s := strconv.FormatInt(ms, 10)
	if len(s) < 10 {
		t.Fatalf("epoch ms %d too short for a 10-digit prefix", ms)
	}
	return s[:10]
}

func tsqKeys(summaries []SessionSummary) []string {
	keys := make([]string, 0, len(summaries))
	for _, summary := range summaries {
		keys = append(keys, summary.Key)
	}
	sort.Strings(keys)
	return keys
}

// TestParseISOPrefixWindow 锁窗口解析粒度与时区口径（纯函数，固定时区）。
func TestParseISOPrefixWindow(t *testing.T) {
	loc := time.FixedZone("UTC+8", 8*3600)
	day := time.Date(2026, 12, 10, 0, 0, 0, 0, loc)

	cases := []struct {
		name  string
		query string
		lo    time.Time
		hi    time.Time
	}{
		{"day", "2026-12-10", day, day.AddDate(0, 0, 1)},
		{"day, lowercase t and space", "2026-12-10 09", day.Add(9 * time.Hour), day.Add(10 * time.Hour)},
		{"hour", "2026-12-10T09", day.Add(9 * time.Hour), day.Add(10 * time.Hour)},
		{"minute", "2026-12-10T09:15", day.Add(9*time.Hour + 15*time.Minute), day.Add(9*time.Hour + 16*time.Minute)},
		{"second", "2026-12-10T09:15:07", day.Add(9*time.Hour + 15*time.Minute + 7*time.Second), day.Add(9*time.Hour + 15*time.Minute + 8*time.Second)},
		{"second with fraction cut", "2026-12-10T09:15:07.123", day.Add(9*time.Hour + 15*time.Minute + 7*time.Second), day.Add(9*time.Hour + 15*time.Minute + 8*time.Second)},
		{"month", "2026-12", time.Date(2026, 12, 1, 0, 0, 0, 0, loc), time.Date(2027, 1, 1, 0, 0, 0, 0, loc)},
		{"utc suffix", "2026-12-10Z", time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC), time.Date(2026, 12, 11, 0, 0, 0, 0, time.UTC)},
		{"utc datetime", "2026-12-10T01:02:03z", time.Date(2026, 12, 10, 1, 2, 3, 0, time.UTC), time.Date(2026, 12, 10, 1, 2, 4, 0, time.UTC)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			window, ok := parseISOPrefixWindow(tc.query, loc)
			if !ok {
				t.Fatalf("parseISOPrefixWindow(%q) rejected a valid ISO prefix", tc.query)
			}
			if window.lo != tc.lo.UnixMilli() || window.hi != tc.hi.UnixMilli() {
				t.Fatalf("parseISOPrefixWindow(%q) = [%d,%d), want [%d,%d)", tc.query, window.lo, window.hi, tc.lo.UnixMilli(), tc.hi.UnixMilli())
			}
		})
	}

	for _, bad := range []string{"", "2026", "2026-1", "2026-13-01", "not-a-date", "2026-12-10 and more", "session:abc", "id:12", "2026-12-10T99"} {
		if _, ok := parseISOPrefixWindow(bad, loc); ok {
			t.Fatalf("parseISOPrefixWindow(%q) must reject (non-date text falls back to text semantics)", bad)
		}
	}
}

// TestTimestampQueryMatchesEdges 锁时间戳分轨的追加语义边界：非日期文本、
// 过短数字、零时间戳都不命中；含 '-' / ':' 的非日期查询回落文本语义。
func TestTimestampQueryMatchesEdges(t *testing.T) {
	// 时间戳用本地时区构造，与 ISO 前缀的当地时区口径对齐（跨时区 CI 稳定）。
	created := time.Date(2026, 12, 10, 9, 15, 0, 0, time.Local).UnixMilli()
	updated := time.Date(2026, 12, 10, 10, 0, 0, 0, time.Local).UnixMilli()

	if !timestampQueryMatches(created, updated, "2026-12-10T09") {
		t.Fatal("hour ISO prefix must hit created")
	}
	if !timestampQueryMatches(created, updated, "2026-12-10 10") {
		t.Fatal("space-separated ISO prefix must hit updated")
	}
	prefix := strconv.FormatInt(created, 10)[:10]
	if !timestampQueryMatches(created, updated, prefix) {
		t.Fatal("10-digit epoch-ms prefix must hit")
	}
	if timestampQueryMatches(0, 0, "2026-12-10") || timestampQueryMatches(0, 0, prefix) {
		t.Fatal("zero timestamps must never match")
	}
	if timestampQueryMatches(created, updated, "9999999") {
		t.Fatal("non-matching epoch prefix must miss")
	}
	// 非日期形态直接交回文本分轨，时间戳分轨不参与。
	for _, text := range []string{"hello", "day-ten", "17", "123", "1766", "agent:send"} {
		if timestampQueryMatches(created, updated, text) {
			t.Fatalf("timestampQueryMatches(%q) must be false (text semantics own it)", text)
		}
	}
	// 窗口边界：上界不含。
	nextDay := time.Date(2026, 12, 11, 0, 0, 0, 0, time.Local).UnixMilli()
	if timestampQueryMatches(nextDay, nextDay, "2026-12-10") {
		t.Fatal("day window upper bound is exclusive")
	}
}

// TestTimestampQuerySQLiteSearchPath 锁 SQLiteIndex.Search 路径：ISO 前缀与
// epoch 前缀查到同一批行，且 ISO 前缀不再静默 0 行。
func TestTimestampQuerySQLiteSearchPath(t *testing.T) {
	idx := w32bOpenIndex(t)
	day10, day11, none := tsqSummaries(t)
	for _, summary := range []SessionSummary{day10, day11, none} {
		tsqSeedSession(t, idx, summary.Key, summary.ID, summary.Title, summary.CreatedAt, summary.UpdatedAt)
	}
	ctx := context.Background()

	// 契约①：ISO 前缀查 12-10 当天 → 恰好 day10（改前 0 行，必红）。
	isoRows, err := idx.Search(ctx, SearchOptions{Query: "2026-12-10", Limit: 0})
	if err != nil {
		t.Fatalf("Search(iso): %v", err)
	}
	if got := tsqKeys(isoRows); len(got) != 1 || got[0] != day10.Key {
		t.Fatalf("Search(\"2026-12-10\") keys=%v, want [%s] (ISO prefix must match the day's sessions, not silently return 0 rows)", got, day10.Key)
	}

	// 契约②：epoch 毫秒前缀（前 10 位，1 秒窗）→ 与 ISO 前缀同一行集（改前 0 行，必红）。
	epochRows, err := idx.Search(ctx, SearchOptions{Query: tsqEpochPrefix(t, day10.CreatedAt), Limit: 0})
	if err != nil {
		t.Fatalf("Search(epoch): %v", err)
	}
	if got, want := tsqKeys(epochRows), tsqKeys(isoRows); fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("epoch prefix rows %v != ISO prefix rows %v (dual-track must be equivalent)", got, want)
	}

	// 窗口粒度：小时前缀与月份前缀。
	hourRows, err := idx.Search(ctx, SearchOptions{Query: "2026-12-10T09", Limit: 0})
	if err != nil || len(hourRows) != 1 || hourRows[0].Key != day10.Key {
		t.Fatalf("Search(\"2026-12-10T09\") = %v (err %v), want day10 only", tsqKeys(hourRows), err)
	}
	monthRows, err := idx.Search(ctx, SearchOptions{Query: "2026-12", Limit: 0})
	if err != nil || len(monthRows) != 2 {
		t.Fatalf("Search(\"2026-12\") = %v (err %v), want day10+day11", tsqKeys(monthRows), err)
	}

	// 无时间戳行、越界窗口都不命中。
	if rows, err := idx.Search(ctx, SearchOptions{Query: "2025-01", Limit: 0}); err != nil || len(rows) != 0 {
		t.Fatalf("Search(\"2025-01\") = %v (err %v), want none", tsqKeys(rows), err)
	}

	// 契约③：文本语义不受影响——标题子串、正文子串照旧。
	if rows, err := idx.Search(ctx, SearchOptions{Query: "day eleven session", Limit: 0}); err != nil || len(rows) != 1 || rows[0].Key != day11.Key {
		t.Fatalf("Search(title) drifted: %v (err %v)", tsqKeys(rows), err)
	}
	if rows, err := idx.Search(ctx, SearchOptions{Query: "plain body tsq-none", Limit: 0}); err != nil || len(rows) != 1 || rows[0].Key != none.Key {
		t.Fatalf("Search(body) drifted: %v (err %v)", tsqKeys(rows), err)
	}
}

// TestTimestampQueryManagerScanPath 锁 Manager 全量扫描路径（manager.go
// scanListNow 的 summaryMatchesQuery 分支）：ISO/epoch 前缀在扫描路径同样生效。
func TestTimestampQueryManagerScanPath(t *testing.T) {
	day10, day11, none := tsqSummaries(t)
	dir := t.TempDir()
	manager := NewManagerWithOptions(ManagerOptions{
		Providers:  []Provider{&tsqFakeProvider{summaries: []SessionSummary{day10, day11, none}}},
		IndexPath:  filepath.Join(dir, "index.json"),
		MetaPath:   filepath.Join(dir, "meta.json"),
		SQLitePath: filepath.Join(dir, "index-v2.sqlite"),
	})
	ctx := context.Background()

	isoRows, err := manager.ScanList(ctx, ListOptions{Limit: 0}, "2026-12-10")
	if err != nil {
		t.Fatalf("ScanList(iso): %v", err)
	}
	if got := tsqKeys(isoRows); len(got) != 1 || got[0] != day10.Key {
		t.Fatalf("ScanList(\"2026-12-10\") keys=%v, want [%s] (scan path must accept ISO prefixes)", got, day10.Key)
	}

	epochRows, err := manager.ScanList(ctx, ListOptions{Limit: 0}, tsqEpochPrefix(t, day10.CreatedAt))
	if err != nil {
		t.Fatalf("ScanList(epoch): %v", err)
	}
	if got, want := tsqKeys(epochRows), tsqKeys(isoRows); fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("epoch prefix rows %v != ISO prefix rows %v (dual-track must be equivalent)", got, want)
	}
}

// TestTimestampQuerySummaryMatches 直接锁共享匹配函数（SQLite 与扫描两条路
// 径都汇到这里）的边界：零时间戳不命中、跨窗口不命中、文本语义保留。
func TestTimestampQuerySummaryMatches(t *testing.T) {
	day10, _, _ := tsqSummaries(t)

	if !summaryMatchesQuery(day10, "2026-12-10") {
		t.Fatal("summaryMatchesQuery must match an ISO day prefix against createdAt/updatedAt")
	}
	if !summaryMatchesQuery(day10, tsqEpochPrefix(t, day10.CreatedAt)) {
		t.Fatal("summaryMatchesQuery must match an epoch-ms digit prefix")
	}
	if summaryMatchesQuery(day10, "2025-01") {
		t.Fatal("out-of-window ISO prefix must not match")
	}
	if summaryMatchesQuery(day10, "9999999") {
		t.Fatal("non-matching epoch prefix must not match")
	}
	empty := SessionSummary{Key: "codex:tsq-none:/tmp/tsq-none.jsonl", ID: "tsq-none", Source: SourceCodex, Title: "no timestamp session"}
	if summaryMatchesQuery(empty, "2026-12-10") {
		t.Fatal("zero timestamps must not match timestamp queries")
	}
	// 文本语义：标题/id 子串照旧（回归保护，改前即绿）。
	if !summaryMatchesQuery(day10, "day ten") || !summaryMatchesQuery(day10, "tsq-day10") {
		t.Fatal("text/id substring semantics drifted")
	}
}
