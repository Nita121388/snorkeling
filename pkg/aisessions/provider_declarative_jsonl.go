// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

// provider_declarative_jsonl.go implements the "jsonl" declarative sessions
// backend (Pack P5, design §4.3): a plugin manifest's sessions facet declares
// a root directory, a file glob, and the JSON paths of the summary/message
// fields, and this provider turns matching JSONL files into SessionSummary /
// Message rows without any compile-time knowledge of the agent.
//
// Read-only by contract: session files are only ever opened for reading (same
// rule as every other provider).

import (
	"bufio"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Defaults for the jsonl sessions mode.
const (
	declarativeJSONLDefaultGlob     = "**/*.jsonl"
	declarativeJSONLDefaultMaxFiles = 2000
	// declarativeJSONLMaxFileBytes bounds how much of one session file the
	// summary scan reads; oversized files fall back to filename + mtime.
	declarativeJSONLMaxFileBytes = 8 << 20
	// declarativeJSONLTitleMaxChars bounds the fallback title length.
	declarativeJSONLTitleMaxChars = 80
)

// DeclarativeJSONLFields maps summary/message fields onto JSON paths inside a
// record. Paths are dot-separated ("meta.title"); empty entries fall back to
// the provider defaults below.
type DeclarativeJSONLFields struct {
	ID          string `json:"id,omitempty"`
	Title       string `json:"title,omitempty"`
	UpdatedAt   string `json:"updatedAt,omitempty"`
	ProjectPath string `json:"projectPath,omitempty"`
	MessageRole string `json:"messageRole,omitempty"`
	MessageText string `json:"messageText,omitempty"`
}

// DeclarativeJSONLConfig is one jsonl session source.
type DeclarativeJSONLConfig struct {
	Source       string
	Label        string
	RootDir      string
	Glob         string
	MaxScanFiles int
	Fields       DeclarativeJSONLFields
}

// DeclarativeJSONLProvider lists sessions from JSONL files under RootDir.
type DeclarativeJSONLProvider struct {
	cfg DeclarativeJSONLConfig
}

// NewDeclarativeJSONLProvider builds the jsonl sessions provider for one
// plugin/source.
func NewDeclarativeJSONLProvider(cfg DeclarativeJSONLConfig) *DeclarativeJSONLProvider {
	if strings.TrimSpace(cfg.Glob) == "" {
		cfg.Glob = declarativeJSONLDefaultGlob
	}
	if cfg.MaxScanFiles <= 0 {
		cfg.MaxScanFiles = declarativeJSONLDefaultMaxFiles
	}
	if cfg.Fields.MessageRole == "" {
		cfg.Fields.MessageRole = "role"
	}
	if cfg.Fields.MessageText == "" {
		cfg.Fields.MessageText = "text"
	}
	return &DeclarativeJSONLProvider{cfg: cfg}
}

func (p *DeclarativeJSONLProvider) Source() string { return p.cfg.Source }

// Label implements LabeledProvider.
func (p *DeclarativeJSONLProvider) Label() string {
	if strings.TrimSpace(p.cfg.Label) != "" {
		return p.cfg.Label
	}
	return p.cfg.Source
}

// List walks RootDir, matches Glob, and derives one summary per file.
func (p *DeclarativeJSONLProvider) List(ctx context.Context) ([]SessionSummary, error) {
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	root := strings.TrimSpace(p.cfg.RootDir)
	if root == "" {
		return nil, nil
	}
	if info, err := os.Stat(root); err != nil || !info.IsDir() {
		return nil, nil // no sessions dir → clean empty list (same gate as other providers)
	}
	files, err := p.collectFiles(root)
	if err != nil {
		return nil, err
	}
	summaries := make([]SessionSummary, 0, len(files))
	for _, file := range files {
		if ctx.Err() != nil {
			return summaries, ctx.Err()
		}
		if summary, ok := p.summarizeFile(file); ok {
			summaries = append(summaries, summary)
		}
	}
	return summaries, nil
}

// collectFiles returns the glob-matched files under root, bounded by
// MaxScanFiles and sorted for deterministic output.
func (p *DeclarativeJSONLProvider) collectFiles(root string) ([]string, error) {
	var files []string
	err := filepath.WalkDir(root, func(path string, d os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil // skip unreadable entries, keep scanning
		}
		if d.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return nil
		}
		if !matchJSONLGlob(p.cfg.Glob, filepath.ToSlash(rel)) {
			return nil
		}
		files = append(files, path)
		if len(files) >= p.cfg.MaxScanFiles {
			return filepath.SkipAll
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	sort.Strings(files)
	return files, nil
}

// matchJSONLGlob matches a slash-separated relative path against the configured
// glob. "**/" matches any directory depth (filepath.Match has no globstar);
// patterns without "/" match the basename.
func matchJSONLGlob(glob, relPath string) bool {
	if strings.HasPrefix(glob, "**/") {
		base := glob[len("**/"):]
		if ok, _ := filepath.Match(base, filepath.Base(relPath)); ok {
			return true
		}
		// "**/sub/*.jsonl" style: match the suffix segments against the tail
		// of the relative path.
		if strings.Contains(base, "/") {
			parts := strings.Split(base, "/")
			relParts := strings.Split(relPath, "/")
			if len(relParts) >= len(parts) {
				tail := strings.Join(relParts[len(relParts)-len(parts):], "/")
				ok, _ := filepath.Match(base, tail)
				return ok
			}
		}
		return false
	}
	ok, _ := filepath.Match(glob, relPath)
	if ok {
		return true
	}
	if !strings.Contains(glob, "/") {
		ok, _ = filepath.Match(glob, filepath.Base(relPath))
	}
	return ok
}

// summarizeFile derives one SessionSummary from one JSONL session file.
func (p *DeclarativeJSONLProvider) summarizeFile(path string) (SessionSummary, bool) {
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return SessionSummary{}, false
	}
	baseID := strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))
	summary := SessionSummary{
		Source:   p.cfg.Source,
		ID:       baseID,
		FilePath: path,
		MTime:    info.ModTime().UnixMilli(),
		Size:     info.Size(),
	}
	var (
		title        string
		projectPath  string
		updatedAt    int64
		firstUserTxt string
	)
	if info.Size() <= declarativeJSONLMaxFileBytes {
		f, err := os.Open(path)
		if err != nil {
			return SessionSummary{}, false
		}
		defer f.Close()
		scanner := bufio.NewScanner(f)
		scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" {
				continue
			}
			var rec map[string]any
			if err := json.Unmarshal([]byte(line), &rec); err != nil {
				continue
			}
			if p.cfg.Fields.ID != "" {
				if id := p.fieldString(rec, p.cfg.Fields.ID); id != "" {
					summary.ID = id
				}
			}
			if title == "" {
				if t := p.fieldString(rec, p.cfg.Fields.Title); t != "" {
					title = t
				}
			}
			if projectPath == "" {
				if pp := p.fieldString(rec, p.cfg.Fields.ProjectPath); pp != "" {
					projectPath = pp
				}
			}
			if p.cfg.Fields.UpdatedAt != "" {
				if ts := parseTimestampToMS(fieldPathValue(rec, p.cfg.Fields.UpdatedAt)); ts != 0 {
					updatedAt = ts
				}
			}
			if firstUserTxt == "" && strings.EqualFold(normalizeRole(p.fieldString(rec, p.cfg.Fields.MessageRole)), RoleUser) {
				firstUserTxt = strings.TrimSpace(p.recMessageText(rec))
			}
		}
	}
	if title == "" && firstUserTxt != "" {
		title = truncateRunes(firstUserTxt, declarativeJSONLTitleMaxChars)
	}
	summary.Title = title
	summary.ProjectPath = projectPath
	if updatedAt == 0 {
		updatedAt = summary.MTime
	}
	summary.UpdatedAt = updatedAt
	summary.Key = StableKey(summary.Source, summary.ID, summary.FilePath)
	return summary, summary.Validate() == nil
}

// LoadMessages maps each JSONL record onto one Message using the configured
// messageRole/messageText paths. Records without readable text are skipped.
func (p *DeclarativeJSONLProvider) LoadMessages(ctx context.Context, filePath string) ([]Message, error) {
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	f, err := os.Open(filePath)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 0, 256*1024), 8*1024*1024)
	var messages []Message
	for scanner.Scan() {
		if ctx.Err() != nil {
			return messages, ctx.Err()
		}
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var rec map[string]any
		if err := json.Unmarshal([]byte(line), &rec); err != nil {
			continue
		}
		role := normalizeRole(p.fieldString(rec, p.cfg.Fields.MessageRole))
		if role == "" {
			role = "assistant"
		}
		text := p.recMessageText(rec)
		if strings.TrimSpace(text) == "" {
			continue
		}
		msg := Message{
			Seq:       len(messages) + 1,
			Role:      role,
			Text:      text,
			CharCount: len(text),
		}
		if ts := parseTimestampToMS(fieldPathValue(rec, p.cfg.Fields.UpdatedAt)); ts != 0 {
			msg.Timestamp = ts
		}
		messages = append(messages, msg)
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	return messages, nil
}

// fieldString returns the string value at the configured JSON path.
func (p *DeclarativeJSONLProvider) fieldString(rec map[string]any, path string) string {
	if strings.TrimSpace(path) == "" {
		return ""
	}
	v, _ := fieldPathValue(rec, path).(string)
	return v
}

// recMessageText reads the messageText path, tolerating string values and
// content-block arrays ([{"type":"text","text":"..."}]).
func (p *DeclarativeJSONLProvider) recMessageText(rec map[string]any) string {
	v := fieldPathValue(rec, p.cfg.Fields.MessageText)
	switch t := v.(type) {
	case string:
		return t
	case []any:
		var parts []string
		for _, item := range t {
			switch block := item.(type) {
			case string:
				parts = append(parts, block)
			case map[string]any:
				if s, _ := block["text"].(string); s != "" {
					parts = append(parts, s)
				}
			}
		}
		return strings.Join(parts, "\n")
	}
	return ""
}

// fieldPathValue resolves a dot-separated JSON path inside one record
// ("meta.title" → rec["meta"]["title"]).
func fieldPathValue(rec map[string]any, path string) any {
	if path == "" || rec == nil {
		return nil
	}
	parts := strings.Split(path, ".")
	var cur any = rec
	for _, part := range parts {
		m, ok := cur.(map[string]any)
		if !ok {
			return nil
		}
		cur, ok = m[part]
		if !ok {
			return nil
		}
	}
	return cur
}
