// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

var (
	taskLineRe = regexp.MustCompile(`^(\s*[-*]\s+)\[([ xX~!])\]\s+(.+?)\s*$`)
	heroMentionRe = regexp.MustCompile(`@([a-zA-Z0-9_-]+)`)
	tagRe         = regexp.MustCompile(`#([\p{L}0-9_-]+)`)
)

// ProjectSourceConfig configures one external project Markdown INBOX file.
type ProjectSourceConfig struct {
	ID      string
	Name    string
	Project string
	Path    string
}

// ProjectMarkdownAdapter mounts an external project's INBOX.md file without
// copying or migrating its contents. Queries scan the file directly and
// writebacks perform hash-checked single-line in-place updates.
type ProjectMarkdownAdapter struct {
	cfg           ProjectSourceConfig
	cacheMu       sync.Mutex
	cachedModNano int64
	cachedSize    int64
	cachedRecords []Record
	cacheValid    bool
}

// NewProjectMarkdownAdapter creates a federated adapter for a project INBOX file.
func NewProjectMarkdownAdapter(cfg ProjectSourceConfig) *ProjectMarkdownAdapter {
	return &ProjectMarkdownAdapter{cfg: cfg}
}

func (a *ProjectMarkdownAdapter) Spec() SourceSpec {
	short := a.cfg.Path
	if a.cfg.Project != "" {
		short = a.cfg.Project + "/" + filepath.Base(a.cfg.Path)
	}
	name := a.cfg.Name
	if name == "" {
		name = short
	}
	return SourceSpec{
		ID:        a.cfg.ID,
		Name:      name,
		Short:     short,
		Kind:      SourceKindProjectFile,
		Ownership: OwnershipExternal,
		Project:   a.cfg.Project,
		Path:      a.cfg.Path,
		Parser:    "markdown-inbox",
		Writeback: "in-place line update with hash check (file stays in repo)",
	}
}

func (a *ProjectMarkdownAdapter) invalidateCache() {
	a.cacheMu.Lock()
	a.cacheValid = false
	a.cachedRecords = nil
	a.cacheMu.Unlock()
}

func cloneRecords(src []Record) []Record {
	if len(src) == 0 {
		return nil
	}
	out := make([]Record, len(src))
	for i, r := range src {
		if len(r.Tags) > 0 {
			r.Tags = append([]string(nil), r.Tags...)
		}
		if len(r.Actions) > 0 {
			r.Actions = append([]ActionDef(nil), r.Actions...)
		}
		out[i] = r
	}
	return out
}

func (a *ProjectMarkdownAdapter) List(ctx context.Context) ([]Record, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	fi, err := os.Stat(a.cfg.Path)
	if err != nil {
		if os.IsNotExist(err) {
			a.invalidateCache()
			return nil, nil // graceful degrade when mounted path doesn't exist yet
		}
		return nil, err
	}
	modNano := fi.ModTime().UnixNano()
	size := fi.Size()

	a.cacheMu.Lock()
	if a.cacheValid && a.cachedModNano == modNano && a.cachedSize == size {
		cached := cloneRecords(a.cachedRecords)
		a.cacheMu.Unlock()
		return cached, nil
	}
	a.cacheMu.Unlock()

	raw, err := os.ReadFile(a.cfg.Path)
	if err != nil {
		if os.IsNotExist(err) {
			a.invalidateCache()
			return nil, nil
		}
		return nil, err
	}
	lines, _ := splitLines(string(raw))
	out := make([]Record, 0, len(lines)/2+1)
	for idx, line := range lines {
		rec, ok := parseProjectInboxLine(a.cfg, idx+1, line)
		if !ok {
			continue
		}
		rec.Actions = ActionsFor(rec)
		out = append(out, rec)
	}

	a.cacheMu.Lock()
	a.cachedModNano = modNano
	a.cachedSize = size
	a.cachedRecords = cloneRecords(out)
	a.cacheValid = true
	a.cacheMu.Unlock()
	return out, nil
}

func (a *ProjectMarkdownAdapter) Apply(ctx context.Context, rec Record, req ApplyRequest) (*ApplyResult, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	rawBytes, err := os.ReadFile(a.cfg.Path)
	if err != nil {
		return nil, err
	}
	lines, lineEnding := splitLines(string(rawBytes))
	lineIdx := findLineIndexByRecord(a.cfg, lines, rec)
	if lineIdx < 0 {
		return nil, fmt.Errorf("%w: target line no longer matches in %s", ErrConflict, a.cfg.Path)
	}
	beforeLine := lines[lineIdx]
	afterLine, nextStatus, err := transformProjectInboxLine(beforeLine, req)
	if err != nil {
		return nil, err
	}
	diff := &WritebackDiff{
		File:   fmt.Sprintf("%s#L%d", filepath.ToSlash(a.cfg.Path), lineIdx+1),
		Before: beforeLine,
		After:  afterLine,
	}
	res := &ApplyResult{
		RecordID:  rec.ID,
		SourceID:  a.cfg.ID,
		ActionKey: req.ActionKey,
		DryRun:    !req.Confirm,
		Changed:   beforeLine != afterLine,
		Status:    nextStatus,
		SourceURI: fmt.Sprintf("%s#L%d", filepath.ToSlash(a.cfg.Path), lineIdx+1),
		Diff:      diff,
	}
	if !req.Confirm || !res.Changed {
		return res, nil
	}
	lines[lineIdx] = afterLine
	updated := strings.Join(lines, lineEnding)
	if err := writeFileAtomic(a.cfg.Path, []byte(updated)); err != nil {
		return nil, err
	}
	a.invalidateCache()
	return res, nil
}

func parseProjectInboxLine(cfg ProjectSourceConfig, lineNum int, line string) (Record, bool) {
	m := taskLineRe.FindStringSubmatch(line)
	if len(m) != 4 {
		return Record{}, false
	}
	mark := m[2]
	body := strings.TrimSpace(m[3])

	recType := TypeInbox
	status := StatusUnread
	switch mark {
	case " ":
		status = StatusUnread
	case "~":
		status = StatusDoing
	case "x", "X":
		status = StatusDone
	case "!":
		status = StatusRejected
	}

	risk := ""
	if strings.HasPrefix(strings.ToUpper(body), "[GATE]") {
		recType = TypeGate
		if mark == " " {
			status = StatusPending
		}
		risk = RiskMedium
		body = strings.TrimSpace(body[len("[GATE]"):])
	}

	var heroID string
	if hm := heroMentionRe.FindStringSubmatch(body); len(hm) == 2 {
		heroID = hm[1]
	}
	var tags []string
	for _, tm := range tagRe.FindAllStringSubmatch(body, -1) {
		if len(tm) == 2 {
			tags = append(tags, tm[1])
		}
	}

	h := shortHash(line)
	return Record{
		ID:        fmt.Sprintf("%s:L%d", cfg.ID, lineNum),
		Title:     body,
		Type:      recType,
		SourceID:  cfg.ID,
		Project:   cfg.Project,
		HeroID:    heroID,
		Status:    status,
		Risk:      risk,
		SourceURI: fmt.Sprintf("%s#L%d", filepath.ToSlash(cfg.Path), lineNum),
		LineHash:  h,
		Rev:       1,
		Summary:   body,
		Tags:      tags,
	}, true
}

func findLineIndexByRecord(cfg ProjectSourceConfig, lines []string, rec Record) int {
	for idx, line := range lines {
		if shortHash(line) == rec.LineHash && fmt.Sprintf("%s#L%d", filepath.ToSlash(cfg.Path), idx+1) == rec.SourceURI {
			return idx
		}
	}
	// If line numbers shifted slightly above, check for a unique hash match before failing.
	matchIdx := -1
	for idx, line := range lines {
		if shortHash(line) == rec.LineHash {
			if matchIdx >= 0 {
				return -1 // ambiguous
			}
			matchIdx = idx
		}
	}
	return matchIdx
}

func transformProjectInboxLine(line string, req ApplyRequest) (string, string, error) {
	m := taskLineRe.FindStringSubmatch(line)
	if len(m) != 4 {
		return "", "", fmt.Errorf("%w: line no longer parses as markdown task", ErrConflict)
	}
	prefix, body := m[1], strings.TrimSpace(m[3])
	switch req.ActionKey {
	case "mark_done", "authorize":
		return prefix + "[x] " + body, StatusDone, nil
	case "reject":
		return prefix + "[!] " + body, StatusRejected, nil
	case "dispatch_hero":
		hero := strings.TrimSpace(req.HeroID)
		if hero != "" && !heroMentionRe.MatchString(body) {
			body = body + " @" + hero
		}
		return prefix + "[~] " + body, StatusDoing, nil
	default:
		return "", "", fmt.Errorf("%w: unsupported action %q", ErrInvalidAction, req.ActionKey)
	}
}

func splitLines(s string) ([]string, string) {
	ending := "\n"
	if strings.Contains(s, "\r\n") {
		ending = "\r\n"
		s = strings.ReplaceAll(s, "\r\n", "\n")
	}
	return strings.Split(s, "\n"), ending
}

func shortHash(s string) string {
	sum := sha256.Sum256([]byte(strings.TrimRight(s, "\r\n")))
	return hex.EncodeToString(sum[:6])
}

func writeFileAtomic(path string, data []byte) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".hub-write-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpName, path); err != nil {
		return err
	}
	cleanup = false
	return nil
}
