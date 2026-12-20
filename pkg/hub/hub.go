// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Manager orchestrates federated queries and optimistic-locked writebacks across
// all mounted SourceAdapters.
type Manager struct {
	mu        sync.Mutex
	adapters  []SourceAdapter
	auditPath string
	nowFn     func() time.Time
}

// NewManager creates a Hub manager over the given adapters. auditPath may be
// empty to disable file audit logging (or pass a path inside t.TempDir()).
func NewManager(auditPath string, adapters ...SourceAdapter) *Manager {
	return &Manager{
		adapters:  append([]SourceAdapter(nil), adapters...),
		auditPath: strings.TrimSpace(auditPath),
		nowFn:     time.Now,
	}
}

// DefaultAuditPath returns ~/.snorkeling/hub-audit.jsonl.
func DefaultAuditPath() string {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return ""
	}
	return filepath.Join(home, ".snorkeling", "hub-audit.jsonl")
}

// Sources returns every mounted source spec along with its current record count.
// Scans adapters in parallel while preserving registration order.
func (m *Manager) Sources(ctx context.Context) ([]SourceSpec, error) {
	n := len(m.adapters)
	if n == 0 {
		return nil, nil
	}
	specs := make([]SourceSpec, n)
	if n == 1 {
		spec := m.adapters[0].Spec()
		if recs, err := m.adapters[0].List(ctx); err == nil {
			spec.Count = len(recs)
		}
		specs[0] = spec
		return specs, nil
	}
	var wg sync.WaitGroup
	wg.Add(n)
	for i, ad := range m.adapters {
		go func(idx int, adapter SourceAdapter) {
			defer wg.Done()
			spec := adapter.Spec()
			if recs, err := adapter.List(ctx); err == nil {
				spec.Count = len(recs)
			}
			specs[idx] = spec
		}(i, ad)
	}
	wg.Wait()
	return specs, nil
}

// List aggregates records from matching adapters in parallel (preserving
// deterministic adapter order) and applies the filter.
func (m *Manager) List(ctx context.Context, filter ListFilter) ([]Record, error) {
	q := strings.ToLower(strings.TrimSpace(filter.Query))
	matched := make([]SourceAdapter, 0, len(m.adapters))
	for _, ad := range m.adapters {
		if filter.SourceID != "" && ad.Spec().ID != filter.SourceID {
			continue
		}
		matched = append(matched, ad)
	}
	if len(matched) == 0 {
		return nil, nil
	}
	if len(matched) == 1 {
		return listAndFilterAdapter(ctx, matched[0], filter, q)
	}

	type slotResult struct {
		recs []Record
		err  error
	}
	results := make([]slotResult, len(matched))
	var wg sync.WaitGroup
	wg.Add(len(matched))
	for i, ad := range matched {
		go func(idx int, adapter SourceAdapter) {
			defer wg.Done()
			recs, err := listAndFilterAdapter(ctx, adapter, filter, q)
			results[idx] = slotResult{recs: recs, err: err}
		}(i, ad)
	}
	wg.Wait()

	total := 0
	for _, r := range results {
		if r.err != nil {
			return nil, r.err
		}
		total += len(r.recs)
	}
	out := make([]Record, 0, total)
	for _, r := range results {
		out = append(out, r.recs...)
	}
	return out, nil
}

func listAndFilterAdapter(ctx context.Context, ad SourceAdapter, filter ListFilter, q string) ([]Record, error) {
	recs, err := ad.List(ctx)
	if err != nil {
		return nil, fmt.Errorf("listing source %s: %w", ad.Spec().ID, err)
	}
	out := make([]Record, 0, len(recs))
	for _, r := range recs {
		if len(r.Actions) == 0 {
			r.Actions = ActionsFor(r)
		}
		if !matchesFilter(r, filter, q) {
			continue
		}
		out = append(out, r)
	}
	return out, nil
}

// Apply resolves the record by ID, validates the action and preconditions, and
// either returns a dry-run preview (when !req.Confirm) or commits the writeback
// through the owning SourceAdapter and records an audit entry.
func (m *Manager) Apply(ctx context.Context, req ApplyRequest) (*ApplyResult, error) {
	if strings.TrimSpace(req.RecordID) == "" || strings.TrimSpace(req.ActionKey) == "" {
		return nil, fmt.Errorf("%w: recordId and actionKey are required", ErrInvalidAction)
	}
	rec, owner, err := m.findRecord(ctx, req.RecordID)
	if err != nil {
		return nil, err
	}
	actDef, ok := findActionDef(rec, req.ActionKey)
	if !ok {
		return nil, fmt.Errorf("%w: %q not available for %s (%s)", ErrInvalidAction, req.ActionKey, rec.Type, rec.Status)
	}
	if req.ExpectedHash != "" && rec.LineHash != "" && req.ExpectedHash != rec.LineHash {
		return nil, fmt.Errorf("%w: hash %q != current %q", ErrConflict, req.ExpectedHash, rec.LineHash)
	}
	if req.ExpectedRev > 0 && rec.Rev > 0 && req.ExpectedRev != rec.Rev {
		return nil, fmt.Errorf("%w: rev %d != current %d", ErrConflict, req.ExpectedRev, rec.Rev)
	}

	res, err := owner.Apply(ctx, rec, req)
	if err != nil {
		return nil, err
	}
	if res != nil {
		targetHero := strings.TrimSpace(req.HeroID)
		if targetHero == "" {
			targetHero = strings.TrimSpace(rec.HeroID)
		}
		res.HeroID = targetHero
		res.RecordTitle = rec.Title
		res.RecordRev = rec.Rev
		if !res.DryRun && res.Changed && actDef.TriggersHero && targetHero != "" {
			res.ShouldTriggerHero = true
		}
	}
	if !res.DryRun && res.Changed {
		actor := strings.TrimSpace(req.Actor)
		if actor == "" {
			actor = "human"
		}
		if err := m.appendAudit(AuditEntry{
			Time:      m.nowFn().UTC().Format(time.RFC3339),
			Actor:     actor,
			SourceID:  res.SourceID,
			RecordID:  res.RecordID,
			ActionKey: res.ActionKey,
			SourceURI: res.SourceURI,
			Diff:      res.Diff,
		}); err != nil {
			return nil, fmt.Errorf("appending hub audit: %w", err)
		}
	}
	return res, nil
}

func (m *Manager) findRecord(ctx context.Context, recordID string) (Record, SourceAdapter, error) {
	for _, ad := range m.adapters {
		recs, err := ad.List(ctx)
		if err != nil {
			return Record{}, nil, fmt.Errorf("scanning source %s: %w", ad.Spec().ID, err)
		}
		for _, r := range recs {
			if r.ID == recordID {
				if len(r.Actions) == 0 {
					r.Actions = ActionsFor(r)
				}
				return r, ad, nil
			}
		}
	}
	return Record{}, nil, fmt.Errorf("%w: %s", ErrNotFound, recordID)
}

func (m *Manager) appendAudit(entry AuditEntry) error {
	if m.auditPath == "" {
		return nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := os.MkdirAll(filepath.Dir(m.auditPath), 0o755); err != nil {
		return err
	}
	b, err := json.Marshal(entry)
	if err != nil {
		return err
	}
	f, err := os.OpenFile(m.auditPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = f.Write(append(b, '\n'))
	return err
}

func matchesFilter(r Record, f ListFilter, queryLower string) bool {
	if f.Project != "" && !strings.EqualFold(r.Project, f.Project) {
		return false
	}
	if f.Type != "" && r.Type != f.Type {
		return false
	}
	if f.Status != "" && r.Status != f.Status {
		return false
	}
	if f.HeroID != "" && r.HeroID != f.HeroID {
		return false
	}
	if f.PendingOnly && !IsPendingApproval(r) {
		return false
	}
	if queryLower != "" {
		hay := strings.ToLower(r.Title + "\n" + r.Summary + "\n" + r.SourceURI + "\n" + strings.Join(r.Tags, " "))
		if !strings.Contains(hay, queryLower) {
			return false
		}
	}
	return true
}

func findActionDef(rec Record, actionKey string) (ActionDef, bool) {
	actions := rec.Actions
	if len(actions) == 0 {
		actions = ActionsFor(rec)
	}
	for _, a := range actions {
		if a.Key == actionKey {
			return a, true
		}
	}
	return ActionDef{}, false
}
