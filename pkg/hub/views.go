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

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// ViewSourceID is the Hub source id for agent-built data views (P6b hub:views).
const ViewSourceID = "hub-views"

// ViewSpec lifecycle statuses (the task contract: pending|approved|rejected).
const (
	ViewStatusPending  = "pending"
	ViewStatusApproved = "approved"
	ViewStatusRejected = "rejected"
)

// Bounds on an agent-submitted view so a buggy or hostile caller cannot
// balloon the store, the RPC payload, or the render surface.
const (
	MaxViewColumns   = 24
	MaxViewRows      = 200
	MaxViewCellRunes = 512
	MaxViewTitleLen  = 120
)

// ViewSpec is one agent-built data view (P6b hub:views): a declarative static
// table (columns + rows) with source provenance. An agent-submitted view is
// always born pending and invisible to the render surface; only the human
// review path flips it to approved/rejected.
type ViewSpec struct {
	ID          string     `json:"id"`
	Title       string     `json:"title"`
	Summary     string     `json:"summary,omitempty"`
	Columns     []string   `json:"columns"`
	Rows        [][]string `json:"rows"`
	SourceAgent string     `json:"sourceAgent,omitempty"`
	Tags        []string   `json:"tags,omitempty"`
	Status      string     `json:"status"`
	Rev         int64      `json:"rev"`
	CreatedAt   string     `json:"createdAt"`
	UpdatedAt   string     `json:"updatedAt"`
}

// ViewStore persists agent-built data views in <WaveDataDir>/hub-views.json
// (same file pattern as ProposalStore).
type ViewStore struct {
	mu   sync.Mutex
	path string
}

var (
	defaultViewStoreOnce sync.Once
	defaultViewStoreInst *ViewStore
)

// DefaultViewStore returns the process-wide Hub view store.
func DefaultViewStore() *ViewStore {
	defaultViewStoreOnce.Do(func() {
		defaultViewStoreInst = NewViewStore(filepath.Join(wavebase.GetWaveDataDir(), "hub-views.json"))
	})
	return defaultViewStoreInst
}

// NewViewStore creates a ViewStore backed by path.
func NewViewStore(path string) *ViewStore {
	return &ViewStore{path: path}
}

func (s *ViewStore) Path() string { return s.path }

func (s *ViewStore) loadLocked() ([]ViewSpec, error) {
	raw, err := os.ReadFile(s.path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	var out []ViewSpec
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *ViewStore) saveLocked(items []ViewSpec) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(items, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(s.path), ".hub-views-*")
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
	if err := os.Rename(tmpName, s.path); err != nil {
		return err
	}
	cleanup = false
	return nil
}

// validateViewSpec checks shape and bounds. Status is deliberately NOT part of
// the agent payload: callers cannot smuggle a status in through SubmitView.
func validateViewSpec(spec *ViewSpec) error {
	spec.ID = strings.TrimSpace(spec.ID)
	spec.Title = strings.TrimSpace(spec.Title)
	spec.Summary = strings.TrimSpace(spec.Summary)
	spec.SourceAgent = strings.TrimSpace(spec.SourceAgent)
	if spec.ID == "" {
		return fmt.Errorf("%w: view id is required", ErrInvalidAction)
	}
	if spec.Title == "" {
		return fmt.Errorf("%w: view title is required", ErrInvalidAction)
	}
	if len(spec.Title) > MaxViewTitleLen {
		return fmt.Errorf("%w: view title exceeds %d chars", ErrInvalidAction, MaxViewTitleLen)
	}
	if len(spec.Columns) == 0 {
		return fmt.Errorf("%w: view columns are required", ErrInvalidAction)
	}
	if len(spec.Columns) > MaxViewColumns {
		return fmt.Errorf("%w: view has %d columns, max %d", ErrInvalidAction, len(spec.Columns), MaxViewColumns)
	}
	for _, c := range spec.Columns {
		if strings.TrimSpace(c) == "" {
			return fmt.Errorf("%w: view column names must not be empty", ErrInvalidAction)
		}
	}
	if len(spec.Rows) > MaxViewRows {
		return fmt.Errorf("%w: view has %d rows, max %d", ErrInvalidAction, len(spec.Rows), MaxViewRows)
	}
	for _, row := range spec.Rows {
		if len(row) > len(spec.Columns) {
			return fmt.Errorf("%w: view row has %d cells, max %d columns", ErrInvalidAction, len(row), len(spec.Columns))
		}
		for _, cell := range row {
			if len([]rune(cell)) > MaxViewCellRunes {
				return fmt.Errorf("%w: view cell exceeds %d chars", ErrInvalidAction, MaxViewCellRunes)
			}
		}
	}
	return nil
}

// SubmitView is the ONLY creation/update path exposed to agents (RPC
// `hubviewsubmit`, CLI `wsh hub view submit`). The gate is one-way, mirroring
// the CommonText PendingReview precedent: a new view is always born pending,
// and a resubmission of an existing id updates content only — the stored
// status is preserved verbatim (an agent can neither approve its own pending
// view nor un-reject / un-approve one). Status lives in the store, never in
// the submitted payload.
func (s *ViewStore) SubmitView(spec ViewSpec) (ViewSpec, error) {
	if err := validateViewSpec(&spec); err != nil {
		return ViewSpec{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	items, err := s.loadLocked()
	if err != nil {
		return ViewSpec{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339)
	for i := range items {
		if items[i].ID != spec.ID {
			continue
		}
		// Content-only update: status, createdAt and rev lineage stay owned by
		// the store; a rejected view stays rejected and invisible.
		items[i].Title = spec.Title
		items[i].Summary = spec.Summary
		items[i].Columns = spec.Columns
		items[i].Rows = spec.Rows
		items[i].SourceAgent = spec.SourceAgent
		items[i].Tags = spec.Tags
		items[i].UpdatedAt = now
		items[i].Rev++
		if err := s.saveLocked(items); err != nil {
			return ViewSpec{}, err
		}
		return items[i], nil
	}
	spec.Status = ViewStatusPending
	spec.Rev = 1
	spec.CreatedAt = now
	spec.UpdatedAt = now
	items = append(items, spec)
	if err := s.saveLocked(items); err != nil {
		return ViewSpec{}, err
	}
	return spec, nil
}

// List returns every stored view (pending, approved and rejected alike) in
// submission order.
func (s *ViewStore) List() ([]ViewSpec, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLocked()
}

// ListByStatus filters the store; an unknown status yields an empty result.
func (s *ViewStore) ListByStatus(status string) ([]ViewSpec, error) {
	all, err := s.List()
	if err != nil {
		return nil, err
	}
	out := make([]ViewSpec, 0, len(all))
	for _, v := range all {
		if v.Status == status {
			out = append(out, v)
		}
	}
	return out, nil
}

// Get resolves one view by id.
func (s *ViewStore) Get(id string) (ViewSpec, bool, error) {
	id = strings.TrimSpace(id)
	s.mu.Lock()
	defer s.mu.Unlock()
	items, err := s.loadLocked()
	if err != nil {
		return ViewSpec{}, false, err
	}
	for _, v := range items {
		if v.ID == id {
			return v, true, nil
		}
	}
	return ViewSpec{}, false, nil
}

// ReviewView is the human-only approval path (the desktop hub board calls it
// through the `hubviewreview` RPC, which refuses external agent tokens). It
// never touches content; reviewing an already-reviewed view is an idempotent
// no-op (changed=false).
func (s *ViewStore) ReviewView(id string, approve bool) (ViewSpec, bool, error) {
	id = strings.TrimSpace(id)
	s.mu.Lock()
	defer s.mu.Unlock()
	items, err := s.loadLocked()
	if err != nil {
		return ViewSpec{}, false, err
	}
	for i := range items {
		if items[i].ID != id {
			continue
		}
		nextStatus := ViewStatusApproved
		if !approve {
			nextStatus = ViewStatusRejected
		}
		if items[i].Status != ViewStatusPending {
			return items[i], false, nil
		}
		items[i].Status = nextStatus
		items[i].UpdatedAt = time.Now().UTC().Format(time.RFC3339)
		items[i].Rev++
		if err := s.saveLocked(items); err != nil {
			return ViewSpec{}, false, err
		}
		return items[i], true, nil
	}
	return ViewSpec{}, false, fmt.Errorf("%w: view %s", ErrNotFound, id)
}

// ViewRecordID derives the stable Hub record id for one view.
func ViewRecordID(viewID string) string {
	return ViewSourceID + ":view:" + viewID
}

// viewIDFromRecordID reverses ViewRecordID; ok=false for foreign record ids.
func viewIDFromRecordID(recordID string) (string, bool) {
	id, ok := strings.CutPrefix(recordID, ViewSourceID+":view:")
	if !ok || id == "" {
		return "", false
	}
	return id, true
}

// ViewsAdapter exposes the ViewStore as a Hub source. Pending views join the
// unified approval queue (deck / approval list); approved views surface as
// done records; rejected views are invisible (they stay in the store only as
// an audit trail).
type ViewsAdapter struct {
	store *ViewStore
}

// NewViewsAdapter creates a Hub SourceAdapter over a ViewStore.
func NewViewsAdapter(store *ViewStore) *ViewsAdapter {
	return &ViewsAdapter{store: store}
}

func (a *ViewsAdapter) Spec() SourceSpec {
	path := ""
	if a.store != nil {
		path = a.store.Path()
	}
	return SourceSpec{
		ID:        ViewSourceID,
		Name:      "Hub 数据视图",
		Short:     "hub-views",
		Kind:      SourceKindNative,
		Ownership: OwnershipManaged,
		Project:   "全局",
		Path:      path,
		Parser:    "view-store",
		Writeback: "human review only (GUI) — agent submit path cannot change status",
	}
}

func (a *ViewsAdapter) List(ctx context.Context) ([]Record, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if a.store == nil {
		return nil, nil
	}
	views, err := a.store.List()
	if err != nil {
		return nil, err
	}
	out := make([]Record, 0, len(views))
	for _, v := range views {
		if v.Status == ViewStatusRejected {
			continue
		}
		status := StatusDone
		risk := ""
		pendingReview := false
		var diff *WritebackDiff
		if v.Status == ViewStatusPending {
			status = StatusPending
			risk = RiskLow
			pendingReview = true
			diff = &WritebackDiff{
				File:   filepath.ToSlash(a.store.Path()),
				Before: fmt.Sprintf("view %s [status=pending — hidden from render surface]", v.ID),
				After:  "view " + v.ID + " [status=approved — rendered as a table]",
			}
		}
		rec := Record{
			ID:            ViewRecordID(v.ID),
			Title:         v.Title,
			Type:          TypeHubView,
			SourceID:      ViewSourceID,
			Project:       "全局",
			Status:        status,
			Risk:          risk,
			PendingReview: pendingReview,
			SourceURI:     fmt.Sprintf("%s#%s", filepath.ToSlash(a.store.Path()), v.ID),
			Rev:           v.Rev,
			Summary:       viewSummaryText(v),
			Body:          viewBodyText(v),
			Diff:          diff,
			Tags:          append([]string(nil), v.Tags...),
			UpdatedAt:     v.UpdatedAt,
		}
		rec.Actions = ActionsFor(rec)
		out = append(out, rec)
	}
	return out, nil
}

// Apply is deliberately locked the same way the CommonText bridge is: the
// generic `hubact` surface can dry-run preview a review, but a confirmed
// approve/reject always fails — a scoped agent token holding data scope must
// not be able to approve its own view. The real review runs through the
// human-only `hubviewreview` RPC (which additionally refuses agent tokens).
func (a *ViewsAdapter) Apply(ctx context.Context, rec Record, req ApplyRequest) (*ApplyResult, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if a.store == nil {
		return nil, fmt.Errorf("%w: view store not wired", ErrNotFound)
	}
	if _, ok := viewIDFromRecordID(rec.ID); !ok {
		return nil, fmt.Errorf("%w: invalid view record id %q", ErrNotFound, rec.ID)
	}
	switch req.ActionKey {
	case "approve", "reject":
	default:
		return nil, fmt.Errorf("%w: %s", ErrInvalidAction, req.ActionKey)
	}
	nextStatus := StatusDone
	if req.ActionKey == "reject" {
		nextStatus = StatusRejected
	}
	res := &ApplyResult{
		RecordID:  rec.ID,
		SourceID:  ViewSourceID,
		ActionKey: req.ActionKey,
		DryRun:    !req.Confirm,
		Changed:   rec.PendingReview && rec.Status == StatusPending,
		Status:    nextStatus,
		SourceURI: rec.SourceURI,
		Diff:      rec.Diff,
	}
	if req.Confirm {
		return nil, fmt.Errorf("%w: hub views must be reviewed from the desktop UI (hubviewreview)", ErrInvalidAction)
	}
	return res, nil
}

// viewSummaryText renders the one-line list summary: "3 列 × 5 行 · agent".
func viewSummaryText(v ViewSpec) string {
	s := fmt.Sprintf("%d 列 × %d 行", len(v.Columns), len(v.Rows))
	if v.SourceAgent != "" {
		s += " · " + v.SourceAgent
	}
	return s
}

// viewBodyText renders the detail pane preview (column list + first rows).
func viewBodyText(v ViewSpec) string {
	var b strings.Builder
	b.WriteString("columns: " + strings.Join(v.Columns, ", ") + "\n")
	for i, row := range v.Rows {
		if i >= 5 {
			fmt.Fprintf(&b, "… (%d more rows)\n", len(v.Rows)-i)
			break
		}
		b.WriteString(strings.Join(row, " | ") + "\n")
	}
	return strings.TrimRight(b.String(), "\n")
}
