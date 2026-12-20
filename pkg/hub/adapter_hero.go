// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/hero"
)

// HeroMemoryAdapter projects Hero MEMORY/inbox.md proposals and latest
// journal entries into the Hub without copying them out of the Hero directory.
// Approvals delegate directly to pkg/hero.ApproveInbox / DismissInbox.
type HeroMemoryAdapter struct {
	rootOverride string
}

// NewHeroMemoryAdapter builds an adapter backed by pkg/hero under rootOverride
// (empty resolves via HERO_ROOT / default).
func NewHeroMemoryAdapter(rootOverride string) *HeroMemoryAdapter {
	return &HeroMemoryAdapter{rootOverride: rootOverride}
}

func (a *HeroMemoryAdapter) Spec() SourceSpec {
	resolved, err := hero.ResolveRoot(a.rootOverride)
	if err != nil {
		resolved = "~/.snorkeling/heroes"
	}
	return SourceSpec{
		ID:        "src-hero-files",
		Name:      "Hero 档案源（纯 Markdown）",
		Short:     "heroes/*/.hero/MEMORY/",
		Kind:      SourceKindHeroFile,
		Ownership: OwnershipExternal,
		Project:   "Hero 档案",
		Path:      filepath.ToSlash(filepath.Join(resolved, "*", ".hero", "MEMORY", "{inbox,journal}.md")),
		Parser:    "hero-markdown",
		Writeback: "via pkg/hero.ApproveInbox / DismissInbox",
	}
}

func (a *HeroMemoryAdapter) List(ctx context.Context) ([]Record, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	resolved, err := hero.ResolveRoot(a.rootOverride)
	if err != nil {
		return nil, err
	}
	heroes, err := hero.List(resolved)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	var out []Record
	for _, h := range heroes {
		items, err := hero.ListInbox(resolved, h.ID)
		if err != nil {
			return nil, err
		}
		inboxFile := filepath.ToSlash(filepath.Join(resolved, h.ID, ".hero", "MEMORY", "inbox.md"))
		for _, item := range items {
			st := normalizeHeroStatus(item.Status)
			rec := Record{
				ID:        fmt.Sprintf("hero:%s:%s", h.ID, item.Stamp),
				Title:     fmt.Sprintf("[%s] %s → %s", h.ID, item.Section, item.Target),
				Type:      TypeProposal,
				SourceID:  "src-hero-files",
				Project:   "Hero 档案",
				HeroID:    h.ID,
				Status:    st,
				Risk:      RiskLow,
				SourceURI: fmt.Sprintf("%s#%s", inboxFile, item.Stamp),
				LineHash:  shortHash(item.Stamp + "|" + item.Status + "|" + item.Content),
				Rev:       1,
				Summary:   item.Content,
				Body:      fmt.Sprintf("来源: %s\n目标: %s\n内容: %s", item.Source, item.Target, item.Content),
				Diff: &WritebackDiff{
					File:   filepath.ToSlash(filepath.Join(resolved, h.ID, ".hero", filepath.FromSlash(item.Target))),
					Before: fmt.Sprintf("pending proposal (%s)", item.Stamp),
					After:  "- " + item.Content,
				},
				Tags:      []string{"hero", item.Section},
				UpdatedAt: item.Stamp,
			}
			rec.Actions = ActionsFor(rec)
			out = append(out, rec)
		}

		// Also surface the latest journal line per hero as a read-only report.
		if line := lastJournalLine(resolved, h.ID); line != "" {
			jPath := filepath.ToSlash(filepath.Join(resolved, h.ID, ".hero", "MEMORY", "journal.md"))
			out = append(out, Record{
				ID:        fmt.Sprintf("hero-journal:%s:%s", h.ID, shortHash(line)),
				Title:     fmt.Sprintf("%s %s 最近工作汇报", nonEmpty(h.Emoji, "🦸"), nonEmpty(h.Name, h.ID)),
				Type:      TypeReport,
				SourceID:  "src-hero-files",
				Project:   "Hero 档案",
				HeroID:    h.ID,
				Status:    StatusRead,
				SourceURI: jPath,
				Rev:       1,
				Summary:   line,
				Tags:      []string{"journal", h.ID},
			})
		}
	}
	return out, nil
}

func (a *HeroMemoryAdapter) Apply(ctx context.Context, rec Record, req ApplyRequest) (*ApplyResult, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if rec.Type != TypeProposal {
		return nil, fmt.Errorf("%w: hero record %s is read-only", ErrInvalidAction, rec.ID)
	}
	heroID, stamp, ok := parseHeroRecordID(rec.ID)
	if !ok {
		return nil, fmt.Errorf("%w: invalid hero record id %q", ErrNotFound, rec.ID)
	}
	nextStatus := StatusDone
	if req.ActionKey == "reject" {
		nextStatus = StatusRejected
	}
	res := &ApplyResult{
		RecordID:  rec.ID,
		SourceID:  "src-hero-files",
		ActionKey: req.ActionKey,
		DryRun:    !req.Confirm,
		Changed:   rec.Status == StatusPending,
		Status:    nextStatus,
		SourceURI: rec.SourceURI,
		Diff:      rec.Diff,
	}
	if !req.Confirm {
		return res, nil
	}
	if req.ActionKey == "approve" {
		actRes, err := hero.ApproveInbox(a.rootOverride, heroID, stamp, nil)
		if err != nil {
			return nil, err
		}
		res.Changed = actRes.Changed
		res.Status = StatusDone
		return res, nil
	}
	if req.ActionKey == "reject" {
		actRes, err := hero.DismissInbox(a.rootOverride, heroID, stamp)
		if err != nil {
			return nil, err
		}
		res.Changed = actRes.Changed
		res.Status = StatusRejected
		return res, nil
	}
	return nil, fmt.Errorf("%w: %s", ErrInvalidAction, req.ActionKey)
}

func parseHeroRecordID(id string) (heroID, stamp string, ok bool) {
	rest, found := strings.CutPrefix(id, "hero:")
	if !found {
		return "", "", false
	}
	idx := strings.IndexByte(rest, ':')
	if idx <= 0 || idx+1 >= len(rest) {
		return "", "", false
	}
	return rest[:idx], rest[idx+1:], true
}

func normalizeHeroStatus(s string) string {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case hero.InboxStatusApproved:
		return StatusDone
	case hero.InboxStatusDismissed:
		return StatusRejected
	default:
		return StatusPending
	}
}

func lastJournalLine(root, id string) string {
	b, err := os.ReadFile(filepath.Join(root, id, ".hero", "MEMORY", "journal.md"))
	if err != nil {
		return ""
	}
	lines := strings.Split(strings.ReplaceAll(string(b), "\r\n", "\n"), "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		trimmed := strings.TrimSpace(lines[i])
		if strings.HasPrefix(trimmed, "- ") {
			return strings.TrimPrefix(trimmed, "- ")
		}
	}
	return ""
}

func nonEmpty(v, fallback string) string {
	if strings.TrimSpace(v) != "" {
		return v
	}
	return fallback
}
