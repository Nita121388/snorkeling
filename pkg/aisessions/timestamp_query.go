// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"strconv"
	"strings"
	"time"
)

// 时间戳口径统一（INBOX #17+#20，loop N56-1218）。
//
// 索引库 ai_sessions.created_at/updated_at 是 epoch 毫秒；CLI/GUI 的自由文
// 本查询此前只做文本子串匹配，输入时间戳形态（"2026-12-10" 或
// "1766..."）会静默返回 0 行（nita 12-10 实锤 38 条查成 0 条）。本文件给查
// 询入口加时间戳双轨，语义全部是**追加**（时间戳命中只增不减，原有标题/正
// 文/id 子串命中不受影响）：
//
//   - ISO 8601 前缀：含 '-' 或 ':' 的查询先按前缀解析成 [lo, hi) epoch 毫秒
//     窗口（"2026-12-10" = 当地时区整天，"2026-12" = 整月，"…T14:30" =
//     整分钟……解析失败则回落纯文本，不做时间戳匹配）；
//   - epoch 毫秒前缀：纯数字查询（4–13 位）按 ai_sessions 里实际存储的毫
//     秒值做十进制**前缀**比对（秒级 epoch 前缀天然是毫秒值的前缀，同一
//     规则即可覆盖）。
//
// 时区口径：无时区后缀的 ISO 前缀按当地时区解释（用户统计的是本地日期）；
// 尾缀 'Z' 按 UTC。窗口用 AddDate 推进（跨月/夏令时安全）。

// epochPrefixMinDigits 是被当作 epoch 前缀的最短位数：太短（"17"）会把
// 现代毫秒值几乎全命中，让文本搜索失去意义。
const epochPrefixMinDigits = 4

type isoPrefixWindow struct {
	lo int64 // 含
	hi int64 // 不含
}

var isoPrefixLayouts = []struct {
	layout string
	// advance 推到同粒度窗口的下一格（秒/分/时/天/月）。
	advance func(t time.Time) time.Time
}{
	{"2006-01-02T15:04:05", func(t time.Time) time.Time { return t.Add(time.Second) }},
	{"2006-01-02T15:04", func(t time.Time) time.Time { return t.Add(time.Minute) }},
	{"2006-01-02T15", func(t time.Time) time.Time { return t.Add(time.Hour) }},
	{"2006-01-02", func(t time.Time) time.Time { return t.AddDate(0, 0, 1) }},
	{"2006-01", func(t time.Time) time.Time { return t.AddDate(0, 1, 0) }},
}

// parseISOPrefixWindow 把一个 ISO 8601 前缀解析成 epoch 毫秒窗口。query 通
// 常已经被查询入口小写化，所以 't'/'z' 在这里归一回大写。返回 false 表示
// 不是可解析的 ISO 前缀（调用方回落纯文本语义）。
func parseISOPrefixWindow(query string, loc *time.Location) (isoPrefixWindow, bool) {
	s := strings.TrimSpace(query)
	if len(s) < len("2006-01") {
		return isoPrefixWindow{}, false
	}
	// 日期/时间分隔符大小写与空格形式归一（"2026-12-10 14:30" 同 "…T14:30"）。
	if len(s) > 10 && (s[10] == ' ' || s[10] == 't') {
		s = s[:10] + "T" + s[11:]
	}
	utc := false
	if strings.HasSuffix(s, "z") || strings.HasSuffix(s, "Z") {
		utc = true
		s = s[:len(s)-1]
	}
	// 小数秒截断：窗口粒度最细到秒。
	if dot := strings.IndexByte(s, '.'); dot > 0 {
		s = s[:dot]
	}
	if utc {
		loc = time.UTC
	}
	for _, candidate := range isoPrefixLayouts {
		parsed, err := time.ParseInLocation(candidate.layout, s, loc)
		if err != nil {
			continue
		}
		return isoPrefixWindow{lo: parsed.UnixMilli(), hi: candidate.advance(parsed).UnixMilli()}, true
	}
	return isoPrefixWindow{}, false
}

// isEpochPrefixQuery 判定纯数字形态是否可当作 epoch 毫秒前缀（4–13 位：
// 13 位是完整毫秒值，10 位恰好是秒级 epoch）。
func isEpochPrefixQuery(query string) bool {
	if len(query) < epochPrefixMinDigits || len(query) > 13 {
		return false
	}
	for _, c := range query {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

func epochPrefixMatches(ts int64, prefix string) bool {
	if ts <= 0 {
		return false
	}
	return strings.HasPrefix(strconv.FormatInt(ts, 10), prefix)
}

// timestampQueryMatches 是 summaryMatchesQuery 的时间戳分轨：createdAt 或
// updatedAt 任一落进前缀窗口/前缀命中即命中。非时间戳形态返回 false（由文
// 本分轨负责）。
func timestampQueryMatches(createdAt, updatedAt int64, query string) bool {
	query = strings.TrimSpace(query)
	if query == "" {
		return false
	}
	if strings.ContainsAny(query, "-:") {
		window, ok := parseISOPrefixWindow(query, time.Local)
		if !ok {
			return false
		}
		inWindow := func(ts int64) bool {
			return ts > 0 && ts >= window.lo && ts < window.hi
		}
		return inWindow(createdAt) || inWindow(updatedAt)
	}
	if isEpochPrefixQuery(query) {
		return epochPrefixMatches(createdAt, query) || epochPrefixMatches(updatedAt, query)
	}
	return false
}
