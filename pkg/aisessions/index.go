// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// indexVersion v2: parser now emits Message.Thinking; message caches written
// by v1 binaries miss the field, so load() drops them and forces a re-parse.
const indexVersion = 2

type Index struct {
	path string
	data indexData
}

type indexData struct {
	Version  int                       `json:"version"`
	Sessions map[string]SessionSummary `json:"sessions"`
	Messages map[string][]Message      `json:"messages,omitempty"`
	Files    map[string]indexFile      `json:"files,omitempty"`
	Marks    map[string]indexMark      `json:"marks,omitempty"`
}

type indexFile struct {
	Key             string `json:"key"`
	MTime           int64  `json:"mtime"`
	Size            int64  `json:"size"`
	IndexedAt       int64  `json:"indexedAt"`
	FullTextIndexed bool   `json:"fullTextIndexed"`
}

type indexMark struct {
	Marked    bool   `json:"marked,omitempty"`
	Note      string `json:"note,omitempty"`
	UpdatedAt int64  `json:"updatedAt,omitempty"`
}

type IndexStats struct {
	Summaries       int `json:"summaries"`
	FullTextIndexed int `json:"fullTextIndexed"`
	Skipped         int `json:"skipped"`
	Errors          int `json:"errors"`
}

func OpenIndex(path string) (*Index, error) {
	if path == "" {
		path = DefaultIndexPath()
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	idx := &Index{path: path}
	idx.data = indexData{
		Version:  indexVersion,
		Sessions: make(map[string]SessionSummary),
		Messages: make(map[string][]Message),
		Files:    make(map[string]indexFile),
		Marks:    make(map[string]indexMark),
	}
	if err := idx.load(); err != nil {
		return nil, err
	}
	return idx, nil
}

func (idx *Index) Close() error {
	return nil
}

func (idx *Index) Path() string {
	return idx.path
}

func (idx *Index) CountSessions(ctx context.Context) (int, error) {
	count := 0
	for _, summary := range idx.data.Sessions {
		if ctx.Err() != nil {
			return count, ctx.Err()
		}
		if !summary.Missing {
			count++
		}
	}
	return count, nil
}

func (idx *Index) RefreshSummaries(ctx context.Context, providers []Provider) (IndexStats, []error) {
	summaries, errs := ScanSummaries(ctx, providers)
	stats := IndexStats{Summaries: len(summaries), Errors: len(errs)}

	for key, summary := range idx.data.Sessions {
		summary.Missing = true
		idx.data.Sessions[key] = summary
	}
	for _, summary := range summaries {
		if ctx.Err() != nil {
			errs = append(errs, ctx.Err())
			stats.Errors++
			break
		}
		if summary.Key == "" {
			summary.Key = StableKey(summary.Source, summary.ID, summary.FilePath)
		}
		if err := summary.Validate(); err != nil {
			errs = append(errs, err)
			stats.Errors++
			continue
		}
		existing := idx.data.Sessions[summary.Key]
		fileRecord := idx.data.Files[summary.FilePath]
		if summary.MessageCount == 0 && fileRecord.FullTextIndexed && fileRecord.MTime == summary.MTime && fileRecord.Size == summary.Size {
			summary.MessageCount = existing.MessageCount
		}
		summary.Missing = false
		idx.applyMark(&summary)
		idx.data.Sessions[summary.Key] = summary
		fileRecord.Key = summary.Key
		fileRecord.MTime = summary.MTime
		fileRecord.Size = summary.Size
		idx.data.Files[summary.FilePath] = fileRecord
	}
	if err := idx.save(); err != nil {
		errs = append(errs, err)
		stats.Errors++
	}
	return stats, errs
}

func (idx *Index) IndexAll(ctx context.Context, providers []Provider) (IndexStats, []error) {
	stats, errs := idx.RefreshSummaries(ctx, providers)
	summaries, err := idx.List(ctx, ListOptions{Limit: 0})
	if err != nil {
		return stats, append(errs, err)
	}
	for _, summary := range summaries {
		if ctx.Err() != nil {
			return stats, append(errs, ctx.Err())
		}
		if !idx.needsFullTextIndex(summary) {
			stats.Skipped++
			continue
		}
		provider := providerBySource(providers, summary.Source)
		if provider == nil {
			errs = append(errs, fmt.Errorf("no provider for source %q", summary.Source))
			stats.Errors++
			continue
		}
		messages, err := provider.LoadMessages(ctx, summary.FilePath)
		if err != nil {
			errs = append(errs, err)
			stats.Errors++
			continue
		}
		idx.saveMessages(summary, messages)
		stats.FullTextIndexed++
	}
	if err := idx.save(); err != nil {
		errs = append(errs, err)
		stats.Errors++
	}
	return stats, errs
}

func (idx *Index) List(ctx context.Context, opts ListOptions) ([]SessionSummary, error) {
	var summaries []SessionSummary
	for _, summary := range idx.data.Sessions {
		if ctx.Err() != nil {
			return summaries, ctx.Err()
		}
		idx.applyMark(&summary)
		if !summaryMatchesList(summary, opts) {
			continue
		}
		summaries = append(summaries, summary)
	}
	sortSummaries(summaries)
	return limitSummaries(summaries, opts.Limit), nil
}

func (idx *Index) Search(ctx context.Context, opts SearchOptions) ([]SessionSummary, error) {
	query := strings.ToLower(strings.TrimSpace(opts.Query))
	if query == "" {
		return idx.List(ctx, ListOptions{
			Source:          opts.Source,
			Project:         opts.Project,
			Projects:        opts.Projects,
			ExcludeProjects: opts.ExcludeProjects,
			Limit:           opts.Limit,
			TagFilters:      opts.TagFilters,
			ExcludeTags:     opts.ExcludeTags,
			TagPresence:     opts.TagPresence,
		})
	}
	var summaries []SessionSummary
	for _, summary := range idx.data.Sessions {
		if ctx.Err() != nil {
			return summaries, ctx.Err()
		}
		idx.applyMark(&summary)
		if summary.Missing {
			continue
		}
		if opts.Source != "" && summary.Source != opts.Source {
			continue
		}
		if !summaryMatchesList(summary, ListOptions{
			Source:          opts.Source,
			Project:         opts.Project,
			Projects:        opts.Projects,
			ExcludeProjects: opts.ExcludeProjects,
			TagFilters:      opts.TagFilters,
			ExcludeTags:     opts.ExcludeTags,
			TagPresence:     opts.TagPresence,
		}) {
			continue
		}
		if idx.summaryMatchesSearch(summary, query) {
			summaries = append(summaries, summary)
		}
	}
	sortSummaries(summaries)
	return limitSummaries(summaries, opts.Limit), nil
}

func (idx *Index) GetSession(ctx context.Context, identifier string) (SessionSummary, error) {
	identifier = strings.TrimSpace(identifier)
	if identifier == "" {
		return SessionSummary{}, fmt.Errorf("session id is required")
	}

	var matches []SessionSummary
	for _, summary := range idx.data.Sessions {
		if ctx.Err() != nil {
			return SessionSummary{}, ctx.Err()
		}
		if summary.Missing {
			continue
		}
		if summary.Key == identifier || summary.ID == identifier {
			idx.applyMark(&summary)
			matches = append(matches, summary)
		}
	}
	if len(matches) == 0 {
		return SessionSummary{}, fmt.Errorf("session not found: %s", identifier)
	}
	sort.SliceStable(matches, func(i, j int) bool {
		if matches[i].Key == identifier {
			return true
		}
		if matches[j].Key == identifier {
			return false
		}
		if matches[i].ID == identifier {
			return true
		}
		if matches[j].ID == identifier {
			return false
		}
		return summarySortTime(matches[i]) > summarySortTime(matches[j])
	})
	return matches[0], nil
}

func (idx *Index) SetMarked(ctx context.Context, key string, marked bool) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	mark := idx.data.Marks[key]
	mark.Marked = marked
	mark.UpdatedAt = time.Now().UnixMilli()
	idx.data.Marks[key] = mark
	return idx.save()
}

func (idx *Index) SetNote(ctx context.Context, key string, note string) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	mark := idx.data.Marks[key]
	mark.Note = note
	mark.UpdatedAt = time.Now().UnixMilli()
	idx.data.Marks[key] = mark
	return idx.save()
}

func (idx *Index) load() error {
	data, err := os.ReadFile(idx.path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	if len(strings.TrimSpace(string(data))) == 0 {
		return nil
	}
	if err := json.Unmarshal(data, &idx.data); err != nil {
		return err
	}
	if idx.data.Version < indexVersion {
		// cached messages were parsed by an older binary; invalidate them so
		// the current parser re-runs (freshness keys on file mtime+size only)
		idx.data.Messages = make(map[string][]Message)
		idx.data.Files = make(map[string]indexFile)
		idx.data.Version = indexVersion
	}
	if idx.data.Sessions == nil {
		idx.data.Sessions = make(map[string]SessionSummary)
	}
	if idx.data.Messages == nil {
		idx.data.Messages = make(map[string][]Message)
	}
	if idx.data.Files == nil {
		idx.data.Files = make(map[string]indexFile)
	}
	if idx.data.Marks == nil {
		idx.data.Marks = make(map[string]indexMark)
	}
	return nil
}

func (idx *Index) save() error {
	data, err := json.MarshalIndent(idx.data, "", "  ")
	if err != nil {
		return err
	}
	tmpPath := idx.path + ".tmp"
	if err := os.WriteFile(tmpPath, data, 0600); err != nil {
		return err
	}
	return os.Rename(tmpPath, idx.path)
}

func (idx *Index) needsFullTextIndex(summary SessionSummary) bool {
	fileRecord, ok := idx.data.Files[summary.FilePath]
	if !ok {
		return true
	}
	if !fileRecord.FullTextIndexed {
		return true
	}
	return fileRecord.MTime != summary.MTime || fileRecord.Size != summary.Size
}

func (idx *Index) GetMessages(ctx context.Context, summary SessionSummary) ([]Message, bool, error) {
	if ctx.Err() != nil {
		return nil, false, ctx.Err()
	}
	if idx.needsFullTextIndex(summary) {
		return nil, false, nil
	}
	messages, ok := idx.data.Messages[summary.Key]
	if !ok {
		return nil, false, nil
	}
	return append([]Message(nil), messages...), true, nil
}

func (idx *Index) saveMessages(summary SessionSummary, messages []Message) {
	idx.data.Messages[summary.Key] = messages
	summary.MessageCount = readableMessageCount(messages)
	idx.applyMark(&summary)
	idx.data.Sessions[summary.Key] = summary
	idx.data.Files[summary.FilePath] = indexFile{
		Key:             summary.Key,
		MTime:           summary.MTime,
		Size:            summary.Size,
		IndexedAt:       time.Now().UnixMilli(),
		FullTextIndexed: true,
	}
}

func (idx *Index) applyMark(summary *SessionSummary) {
	mark := idx.data.Marks[summary.Key]
	summary.Marked = mark.Marked
	summary.Note = mark.Note
}

func (idx *Index) summaryMatchesSearch(summary SessionSummary, query string) bool {
	metaText := strings.ToLower(strings.Join([]string{
		summary.ID,
		summary.Source,
		summary.Title,
		summary.Snippet,
		summary.ProjectPath,
		summary.FilePath,
		summary.Note,
		strings.Join(summary.Tags, " "),
	}, " "))
	if strings.Contains(metaText, query) {
		return true
	}
	for _, message := range idx.data.Messages[summary.Key] {
		if strings.Contains(strings.ToLower(textForSearch(message)), query) {
			if strings.TrimSpace(summary.Snippet) == "" {
				summary.Snippet = truncateSummary(message.Text, snippetMaxChars)
			}
			return true
		}
	}
	return false
}

// projectPathMatches reports whether projectPath is inside the project filter
// prefix with path-component boundaries: equal, or the path starts with the
// prefix followed by a separator. Selecting ".../snorkeling" therefore matches
// ".../snorkeling" and its children but NOT sibling ".../snorkeling-light-theme"
// or ".../snorkeling-imgzoom" (v1 used a bare substring Contains that leaked
// same-name-prefix siblings into the result). Case-insensitive, like v1.
func projectPathMatches(projectPath, project string) bool {
	if project == "" {
		return true
	}
	p := strings.ToLower(projectPath)
	q := strings.ToLower(project)
	if !strings.HasPrefix(p, q) {
		return false
	}
	rest := p[len(q):]
	if rest == "" {
		return true
	}
	// A project prefix that itself ends with a separator (root like "/", "E:\\",
	// "~/") already sits on a component boundary, so any longer path under it is
	// a descendant. Otherwise the next char must be a separator, which keeps
	// ".../snorkeling" from matching sibling ".../snorkeling-light-theme".
	last := q[len(q)-1]
	if last == '/' || last == '\\' {
		return true
	}
	return rest[0] == '/' || rest[0] == '\\'
}

// ProjectPathSummary is one bucket of the full projectPath distribution used by
// the path filter UI: distinct projectPath plus session count. The distribution
// is computed over all sessions passing the non-project filters (source / date /
// marked / tags), so the UI can navigate the whole directory tree and show true
// counts regardless of the current project filter or the List limit.
type ProjectPathSummary struct {
	Path  string `json:"path"`
	Count int    `json:"count"`
}

// summarizeProjectPathsFromMap sorts a raw path->count map into a stable
// ProjectPathSummary slice (count desc, then path asc).
func summarizeProjectPathsFromMap(dist map[string]int) []ProjectPathSummary {
	out := make([]ProjectPathSummary, 0, len(dist))
	for path, count := range dist {
		out = append(out, ProjectPathSummary{Path: path, Count: count})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Path < out[j].Path
	})
	return out
}

func summaryMatchesList(summary SessionSummary, opts ListOptions) bool {
	if summary.Missing {
		return false
	}
	if opts.Source != "" && summary.Source != opts.Source {
		return false
	}
	if !projectPathMatchesAny(summary.ProjectPath, effectiveProjects(opts)) {
		return false
	}
	if projectPathExcluded(summary.ProjectPath, normalizeProjectFilters(opts.ExcludeProjects)) {
		return false
	}
	if opts.Since != 0 && summarySortTime(summary) < opts.Since {
		return false
	}
	if opts.Before != 0 && summarySortTime(summary) > opts.Before {
		return false
	}
	if opts.Marked == "starred" && !summary.Marked {
		return false
	}
	if opts.Marked == "unstarred" && summary.Marked {
		return false
	}
	if !sessionMatchesTagPresence(summary, opts.TagPresence, opts.TagFilters) {
		return false
	}
	if !sessionTagsContainAll(summary.Tags, opts.TagFilters) {
		return false
	}
	if sessionTagsExcludeAny(summary.Tags, opts.ExcludeTags) {
		return false
	}
	return true
}

// sessionIDQueryPrefixes 是用户在搜索框里粘 session id 时可能带的前缀。
// 复制入口给出的形式不止一种（裸 UUID、“Session ID: xxx”、整条 key
// `source:id:path`），都归一到裸 id 后再比一次。
var sessionIDQueryPrefixes = []string{"sessionid:", "session-id:", "session:", "id:", "key:"}

// trimSessionIDQueryPrefix 去掉已知前缀；没有前缀时返回原值。
func trimSessionIDQueryPrefix(query string) (string, bool) {
	for _, prefix := range sessionIDQueryPrefixes {
		if strings.HasPrefix(query, prefix) {
			rest := strings.TrimSpace(strings.TrimPrefix(query, prefix))
			if rest == "" {
				return query, false
			}
			return rest, true
		}
	}
	return query, false
}

// summaryMatchesQuery 判断一行是否命中自由文本搜索。
//
// 可搜索字段包含 **session id / session key**：用户经常把某个会话的 id 粘进
// 搜索框（Session 菜单“Session ID” / 批量栏“Copy session IDs”都产出这个值），
// 只搜标题和备注会让这个动作看起来失灵。key 是 `source:id:filePath`，把它一并
// 纳入后整条 key 也能命中。
//
// 时间戳分轨（N56-1218，INBOX #17+#20）：查询是 ISO 8601 前缀或 epoch 毫秒
// 数字前缀时，createdAt/updatedAt 也参与匹配（见 timestamp_query.go）；SQLite
// 与全量扫描两条 Search 路径都汇到这个函数，语义保持一致。
func isPureASCII(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] >= 0x80 {
			return false
		}
	}
	return true
}

// asciiContainsLower reports whether pure-ASCII haystack contains pure-ASCII
// already-lowercased needle, with zero heap allocations.
func asciiContainsLower(haystack, needleLower string) bool {
	n := len(needleLower)
	if n == 0 {
		return true
	}
	if n > len(haystack) {
		return false
	}
	first := needleLower[0]
	limit := len(haystack) - n
	for i := 0; i <= limit; i++ {
		c := haystack[i]
		if c >= 'A' && c <= 'Z' {
			c += 'a' - 'A'
		}
		if c != first {
			continue
		}
		matched := true
		for j := 1; j < n; j++ {
			hc := haystack[i+j]
			if hc >= 'A' && hc <= 'Z' {
				hc += 'a' - 'A'
			}
			if hc != needleLower[j] {
				matched = false
				break
			}
		}
		if matched {
			return true
		}
	}
	return false
}

// fieldContainsLower is mathematically equivalent to
// strings.Contains(strings.ToLower(field), queryLower), taking a zero-alloc
// fast path when both field and queryLower are pure ASCII.
func fieldContainsLower(field, queryLower string, queryASCII bool) bool {
	if field == "" {
		return false
	}
	if queryASCII && isPureASCII(field) {
		return asciiContainsLower(field, queryLower)
	}
	return strings.Contains(strings.ToLower(field), queryLower)
}

func summaryMatchesQuery(summary SessionSummary, query string) bool {
	query = strings.ToLower(strings.TrimSpace(query))
	if query == "" {
		return true
	}
	queryASCII := isPureASCII(query)
	if !strings.ContainsRune(query, ' ') {
		// Single-token query cannot span the space separator between fields, so
		// field-by-field short-circuit matching avoids strings.Join + full-string
		// lowercase allocations while preserving exact Unicode semantics.
		if fieldContainsLower(summary.Title, query, queryASCII) ||
			fieldContainsLower(summary.ID, query, queryASCII) ||
			fieldContainsLower(summary.Key, query, queryASCII) ||
			fieldContainsLower(summary.Source, query, queryASCII) ||
			fieldContainsLower(summary.Snippet, query, queryASCII) ||
			fieldContainsLower(summary.ProjectPath, query, queryASCII) ||
			fieldContainsLower(summary.FilePath, query, queryASCII) ||
			fieldContainsLower(summary.Note, query, queryASCII) {
			return true
		}
		for _, tag := range summary.Tags {
			if fieldContainsLower(tag, query, queryASCII) {
				return true
			}
		}
	} else {
		text := strings.ToLower(strings.Join([]string{
			summary.Key,
			summary.ID,
			summary.Source,
			summary.Title,
			summary.Snippet,
			summary.ProjectPath,
			summary.FilePath,
			summary.Note,
			strings.Join(summary.Tags, " "),
		}, " "))
		if strings.Contains(text, query) {
			return true
		}
	}
	// `session:<id>` / `id:<id>` / 整条 key 形式：去前缀后再比一次。
	if stripped, changed := trimSessionIDQueryPrefix(query); changed {
		strippedASCII := isPureASCII(stripped)
		if fieldContainsLower(summary.ID, stripped, strippedASCII) ||
			fieldContainsLower(summary.Key, stripped, strippedASCII) {
			return true
		}
	}
	return timestampQueryMatches(summary.CreatedAt, summary.UpdatedAt, query)
}

func textForSearch(message Message) string {
	text := strings.TrimSpace(message.Text)
	if text == "" {
		return ""
	}
	if message.Role == RoleTool && runeCount(text) > 4000 {
		return truncateSummary(text, 4000)
	}
	return text
}

func limitSummaries(summaries []SessionSummary, limit int) []SessionSummary {
	if limit <= 0 || len(summaries) <= limit {
		return summaries
	}
	return summaries[:limit]
}
