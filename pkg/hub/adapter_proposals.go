// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

const ProposalSourceID = "hub-proposals"

// MountSourceSpec mirrors wconfig.HubSourceConfigType cleanly inside pkg/hub
// without creating a package import cycle.
type MountSourceSpec struct {
	ID      string `json:"id"`
	Name    string `json:"name,omitempty"`
	Kind    string `json:"kind,omitempty"`
	Project string `json:"project,omitempty"`
	Path    string `json:"path"`
}

// MountViewSpec mirrors wconfig.HubViewConfigType cleanly inside pkg/hub
// without creating a package import cycle.
type MountViewSpec struct {
	ID      string            `json:"id"`
	Title   string            `json:"title"`
	Icon    string            `json:"icon,omitempty"`
	Layout  string            `json:"layout"`
	Project string            `json:"project,omitempty"`
	Filter  map[string]string `json:"filter,omitempty"`
	Order   int               `json:"order,omitempty"`
	Pinned  bool              `json:"pinned,omitempty"`
}

// ValidHubViewLayouts is the closed set of layouts a declarative Hub view may
// use (mirrors the settings jsonschema enum for hub:views).
var ValidHubViewLayouts = []string{"cockpit", "capmap", "deck", "approval", "table", "inbox"}

var validViewIDRe = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]*$`)

// sedimentSpecPrefix is the repo-relative directory every sediment spec
// patch must land inside (G8: sedimentation only ever appends to
// .trellis/spec/, never anywhere else in the repo).
const sedimentSpecPrefix = ".trellis/spec/"

// IsValidHubViewLayout reports whether layout is in the whitelist.
func IsValidHubViewLayout(layout string) bool {
	for _, l := range ValidHubViewLayouts {
		if l == layout {
			return true
		}
	}
	return false
}

// SedimentSpec is the G8 dual-proposal payload: a spec-file patch (the
// machine lesson) plus a CommonText card draft (the human-readable twin).
// Both halves stay pending until a human approves; nothing is written to
// the spec file at propose time.
type SedimentSpec struct {
	ID              string   `json:"id"`
	Verdict         string   `json:"verdict"`      // short lesson verdict, e.g. "windows-go-tests-need-child-env"
	SpecFilePath    string   `json:"specFilePath"` // repo-relative, inside .trellis/spec/
	SpecPatch       string   `json:"specPatch"`    // the exact bytes to append on approval
	CommonTextTitle string   `json:"commonTextTitle,omitempty"`
	CommonTextBody  string   `json:"commonTextBody,omitempty"`
	CommonTextTags  []string `json:"commonTextTags,omitempty"`
	RepoRoot        string   `json:"repoRoot,omitempty"` // absolute repo root used at approve time
}

// validateSedimentSpecFilePath normalizes and validates a sediment spec
// path: it must be a RELATIVE path strictly inside .trellis/spec/ with no
// traversal. Both slashes and backslashes are accepted on input (Windows
// callers), but the normalized form is always slash-separated.
func validateSedimentSpecFilePath(raw string) (string, error) {
	p := strings.TrimSpace(raw)
	if p == "" {
		return "", fmt.Errorf("specFilePath is required")
	}
	norm := strings.ReplaceAll(p, "\\", "/")
	if strings.HasPrefix(norm, "/") || filepath.IsAbs(p) || len(norm) > 1 && norm[1] == ':' {
		return "", fmt.Errorf("specFilePath %q must be a repo-relative path, not absolute", p)
	}
	for _, seg := range strings.Split(norm, "/") {
		if seg == ".." {
			return "", fmt.Errorf("specFilePath %q must not contain .. (path traversal)", p)
		}
	}
	clean := path.Clean(norm)
	if !strings.HasPrefix(clean, sedimentSpecPrefix) || len(clean) <= len(sedimentSpecPrefix) {
		return "", fmt.Errorf("specFilePath %q must be a file inside %s", p, sedimentSpecPrefix)
	}
	if strings.HasSuffix(clean, "/") {
		return "", fmt.Errorf("specFilePath %q must name a file, not a directory", p)
	}
	return clean, nil
}

// SchemaProposal is an agent-initiated extension proposal (e.g. mounting an
// external project INBOX file). It enters the approval queue with status=pending
// and NEVER touches settings.json until approved by a human.
type SchemaProposal struct {
	ID     string          `json:"id"`
	Kind   string          `json:"kind"` // schema_mount | view_mount | sediment_dual
	Status string          `json:"status"`
	Mount  MountSourceSpec `json:"mount"`
	View   *MountViewSpec  `json:"view,omitempty"`
	// Sediment carries the G8 dual-proposal payload when Kind == sediment_dual.
	Sediment  *SedimentSpec `json:"sediment,omitempty"`
	Reason    string        `json:"reason,omitempty"`
	Actor     string        `json:"actor,omitempty"`
	HeroID    string        `json:"heroId,omitempty"`
	CreatedAt string        `json:"createdAt"`
	UpdatedAt string        `json:"updatedAt,omitempty"`
	Rev       int64         `json:"rev"`
}

// ProposalStore persists agent schema/mount proposals in <WaveDataDir>/hub-proposals.json.
type ProposalStore struct {
	mu   sync.Mutex
	path string
}

var (
	defaultProposalStoreOnce sync.Once
	defaultProposalStoreInst *ProposalStore
)

// DefaultProposalStore returns the process-wide Hub proposal store.
func DefaultProposalStore() *ProposalStore {
	defaultProposalStoreOnce.Do(func() {
		defaultProposalStoreInst = NewProposalStore(filepath.Join(wavebase.GetWaveDataDir(), "hub-proposals.json"))
	})
	return defaultProposalStoreInst
}

// NewProposalStore creates a ProposalStore backed by path.
func NewProposalStore(path string) *ProposalStore {
	return &ProposalStore{path: path}
}

func (s *ProposalStore) Path() string { return s.path }

func (s *ProposalStore) loadLocked() ([]SchemaProposal, error) {
	raw, err := os.ReadFile(s.path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	var out []SchemaProposal
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *ProposalStore) saveLocked(items []SchemaProposal) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(items, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(s.path), ".hub-proposals-*")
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

// ProposeMount queues a pending schema_mount proposal for human approval.
func (s *ProposalStore) ProposeMount(spec MountSourceSpec, actor, heroID, reason string) (SchemaProposal, error) {
	spec.ID = strings.TrimSpace(spec.ID)
	spec.Path = strings.TrimSpace(spec.Path)
	if spec.ID == "" || spec.Path == "" {
		return SchemaProposal{}, fmt.Errorf("%w: mount id and path are required", ErrInvalidAction)
	}
	if spec.Kind == "" {
		spec.Kind = "project-inbox"
	}
	if spec.Name == "" {
		spec.Name = spec.ID
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	items, err := s.loadLocked()
	if err != nil {
		return SchemaProposal{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339)
	recID := ProposalSourceID + ":mount:" + spec.ID
	for i := range items {
		if items[i].ID == recID {
			items[i].Mount = spec
			items[i].Reason = strings.TrimSpace(reason)
			items[i].Actor = strings.TrimSpace(actor)
			items[i].HeroID = strings.TrimSpace(heroID)
			items[i].Status = StatusPending
			items[i].UpdatedAt = now
			items[i].Rev++
			if err := s.saveLocked(items); err != nil {
				return SchemaProposal{}, err
			}
			return items[i], nil
		}
	}
	prop := SchemaProposal{
		ID:        recID,
		Kind:      TypeSchemaMount,
		Status:    StatusPending,
		Mount:     spec,
		Reason:    strings.TrimSpace(reason),
		Actor:     strings.TrimSpace(actor),
		HeroID:    strings.TrimSpace(heroID),
		CreatedAt: now,
		UpdatedAt: now,
		Rev:       1,
	}
	items = append(items, prop)
	if err := s.saveLocked(items); err != nil {
		return SchemaProposal{}, err
	}
	return prop, nil
}

// ProposeView queues a pending view_mount proposal for human approval. It
// validates the view spec but NEVER writes settings.json directly; approval
// later routes through the ProposalAdapter's onApproveView hook.
func (s *ProposalStore) ProposeView(spec MountViewSpec, actor, heroID, reason string) (SchemaProposal, error) {
	spec.ID = strings.TrimSpace(spec.ID)
	spec.Title = strings.TrimSpace(spec.Title)
	spec.Layout = strings.TrimSpace(spec.Layout)
	spec.Project = strings.TrimSpace(spec.Project)
	if spec.ID == "" || !validViewIDRe.MatchString(spec.ID) {
		return SchemaProposal{}, fmt.Errorf("%w: view id must match ^[a-zA-Z0-9][a-zA-Z0-9._-]*$", ErrInvalidAction)
	}
	if spec.Title == "" {
		return SchemaProposal{}, fmt.Errorf("%w: view title is required", ErrInvalidAction)
	}
	if !IsValidHubViewLayout(spec.Layout) {
		return SchemaProposal{}, fmt.Errorf("%w: layout %q is not one of %v", ErrInvalidAction, spec.Layout, ValidHubViewLayouts)
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	items, err := s.loadLocked()
	if err != nil {
		return SchemaProposal{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339)
	recID := ProposalSourceID + ":view:" + spec.ID
	for i := range items {
		if items[i].ID == recID {
			items[i].View = &spec
			items[i].Reason = strings.TrimSpace(reason)
			items[i].Actor = strings.TrimSpace(actor)
			items[i].HeroID = strings.TrimSpace(heroID)
			items[i].Status = StatusPending
			items[i].UpdatedAt = now
			items[i].Rev++
			if err := s.saveLocked(items); err != nil {
				return SchemaProposal{}, err
			}
			return items[i], nil
		}
	}
	prop := SchemaProposal{
		ID:        recID,
		Kind:      TypeViewMount,
		Status:    StatusPending,
		View:      &spec,
		Reason:    strings.TrimSpace(reason),
		Actor:     strings.TrimSpace(actor),
		HeroID:    strings.TrimSpace(heroID),
		CreatedAt: now,
		UpdatedAt: now,
		Rev:       1,
	}
	items = append(items, prop)
	if err := s.saveLocked(items); err != nil {
		return SchemaProposal{}, err
	}
	return prop, nil
}

// ProposeSediment queues a pending G8 dual-proposal (spec patch + CommonText
// card) for human approval. It validates the spec path (relative, inside
// .trellis/spec/, no traversal) and requires a non-empty patch — and then
// writes ZERO bytes to the spec file: the patch only ever lands through
// ApproveSedimentToDisk after a human confirms the proposal.
func (s *ProposalStore) ProposeSediment(spec SedimentSpec, actor, heroID, reason string) (SchemaProposal, error) {
	spec.ID = strings.TrimSpace(spec.ID)
	spec.Verdict = strings.TrimSpace(spec.Verdict)
	if spec.ID == "" {
		return SchemaProposal{}, fmt.Errorf("%w: sediment id is required", ErrInvalidAction)
	}
	if spec.Verdict == "" {
		return SchemaProposal{}, fmt.Errorf("%w: sediment verdict is required", ErrInvalidAction)
	}
	cleanPath, err := validateSedimentSpecFilePath(spec.SpecFilePath)
	if err != nil {
		return SchemaProposal{}, fmt.Errorf("%w: %v", ErrInvalidAction, err)
	}
	spec.SpecFilePath = cleanPath
	if strings.TrimSpace(spec.SpecPatch) == "" {
		return SchemaProposal{}, fmt.Errorf("%w: specPatch is required (nothing to sediment)", ErrInvalidAction)
	}
	spec.RepoRoot = strings.TrimSpace(spec.RepoRoot)

	s.mu.Lock()
	defer s.mu.Unlock()
	items, err := s.loadLocked()
	if err != nil {
		return SchemaProposal{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339)
	recID := ProposalSourceID + ":sediment:" + spec.ID
	for i := range items {
		if items[i].ID == recID {
			items[i].Sediment = &spec
			items[i].Reason = strings.TrimSpace(reason)
			items[i].Actor = strings.TrimSpace(actor)
			items[i].HeroID = strings.TrimSpace(heroID)
			items[i].Status = StatusPending
			items[i].UpdatedAt = now
			items[i].Rev++
			if err := s.saveLocked(items); err != nil {
				return SchemaProposal{}, err
			}
			return items[i], nil
		}
	}
	prop := SchemaProposal{
		ID:        recID,
		Kind:      TypeSediment,
		Status:    StatusPending,
		Sediment:  &spec,
		Reason:    strings.TrimSpace(reason),
		Actor:     strings.TrimSpace(actor),
		HeroID:    strings.TrimSpace(heroID),
		CreatedAt: now,
		UpdatedAt: now,
		Rev:       1,
	}
	items = append(items, prop)
	if err := s.saveLocked(items); err != nil {
		return SchemaProposal{}, err
	}
	return prop, nil
}

// List returns all recorded proposals.
func (s *ProposalStore) List() ([]SchemaProposal, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLocked()
}

// ApproveMountFn activates an approved mount (typically writing wconfig hub:sources).
type ApproveMountFn func(ctx context.Context, mount MountSourceSpec) error

// ApproveViewFn activates an approved declarative view (typically writing wconfig hub:views).
type ApproveViewFn func(ctx context.Context, view MountViewSpec) error

// ApproveSedimentFn activates an approved G8 dual-proposal (typically
// hub.ApproveSedimentToDisk: atomic append into the repo's .trellis/spec).
type ApproveSedimentFn func(ctx context.Context, spec SedimentSpec) error

// ProposalAdapter exposes ProposalStore entries as Hub records (schema_mount +
// view_mount + sediment_dual).
type ProposalAdapter struct {
	store             *ProposalStore
	onApprove         ApproveMountFn
	onApproveView     ApproveViewFn
	onApproveSediment ApproveSedimentFn
}

// NewProposalAdapter creates a Hub SourceAdapter over ProposalStore.
func NewProposalAdapter(store *ProposalStore, onApprove ApproveMountFn) *ProposalAdapter {
	return &ProposalAdapter{store: store, onApprove: onApprove}
}

// WithViewApprover attaches the hub:views writeback hook. Kept as a
// backward-compatible setter so existing NewProposalAdapter(store, onApprove)
// callers keep compiling unchanged.
func (a *ProposalAdapter) WithViewApprover(fn ApproveViewFn) *ProposalAdapter {
	a.onApproveView = fn
	return a
}

// WithSedimentApprover attaches the G8 sedimentation writeback hook (the
// approve path that appends the spec patch to disk). Same builder style as
// WithViewApprover so existing NewProposalAdapter callers keep compiling.
func (a *ProposalAdapter) WithSedimentApprover(fn ApproveSedimentFn) *ProposalAdapter {
	a.onApproveSediment = fn
	return a
}

func (a *ProposalAdapter) Spec() SourceSpec {
	path := ""
	if a.store != nil {
		path = a.store.Path()
	}
	return SourceSpec{
		ID:        ProposalSourceID,
		Name:      "Hub 扩展提案",
		Short:     "hub-proposals",
		Kind:      SourceKindNative,
		Ownership: OwnershipManaged,
		Path:      path,
		Parser:    "schema-mount-proposal",
		Writeback: "apply approved source mounts to settings hub:sources and view mounts to hub:views",
	}
}

func (a *ProposalAdapter) List(ctx context.Context) ([]Record, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if a.store == nil {
		return nil, nil
	}
	items, err := a.store.List()
	if err != nil {
		return nil, err
	}
	out := make([]Record, 0, len(items))
	for _, p := range items {
		if p.Status != StatusPending {
			continue
		}
		if p.Kind == TypeViewMount || p.View != nil {
			rec := a.viewProposalRecord(p)
			rec.Actions = ActionsFor(rec)
			out = append(out, rec)
			continue
		}
		if p.Kind == TypeSediment || p.Sediment != nil {
			rec := a.sedimentProposalRecord(p)
			rec.Actions = ActionsFor(rec)
			out = append(out, rec)
			continue
		}
		rec := Record{
			ID:        p.ID,
			Title:     fmt.Sprintf("挂载项目源：%s (%s)", p.Mount.Name, p.Mount.Path),
			Type:      TypeSchemaMount,
			SourceID:  ProposalSourceID,
			Project:   p.Mount.Project,
			HeroID:    p.HeroID,
			Status:    p.Status,
			Risk:      RiskMedium,
			SourceURI: fmt.Sprintf("%s#%s", filepath.ToSlash(a.store.Path()), p.Mount.ID),
			Rev:       p.Rev,
			Summary:   p.Reason,
			Body:      fmt.Sprintf("id=%s\nkind=%s\nproject=%s\npath=%s\nactor=%s", p.Mount.ID, p.Mount.Kind, p.Mount.Project, p.Mount.Path, p.Actor),
			UpdatedAt: p.UpdatedAt,
		}
		rec.Actions = ActionsFor(rec)
		out = append(out, rec)
	}
	return out, nil
}

// viewProposalRecord projects a pending view_mount proposal as a TypeViewMount
// record for the unified approval queue.
func (a *ProposalAdapter) viewProposalRecord(p SchemaProposal) Record {
	v := p.View
	return Record{
		ID:        p.ID,
		Title:     fmt.Sprintf("挂载数据视图：%s (%s)", v.Title, v.Layout),
		Type:      TypeViewMount,
		SourceID:  ProposalSourceID,
		Project:   v.Project,
		HeroID:    p.HeroID,
		Status:    p.Status,
		Risk:      RiskLow,
		SourceURI: fmt.Sprintf("%s#view:%s", filepath.ToSlash(a.store.Path()), v.ID),
		Rev:       p.Rev,
		Summary:   p.Reason,
		Body:      fmt.Sprintf("id=%s\nlayout=%s\nproject=%s\norder=%d\npinned=%v\nactor=%s", v.ID, v.Layout, v.Project, v.Order, v.Pinned, p.Actor),
		UpdatedAt: p.UpdatedAt,
	}
}

// sedimentProposalRecord projects a pending sediment_dual proposal as a
// TypeSediment record for the unified approval queue. The record body carries
// the FULL dual payload (spec patch + CommonText draft) so the human approves
// exactly what will be written.
func (a *ProposalAdapter) sedimentProposalRecord(p SchemaProposal) Record {
	sp := p.Sediment
	var body strings.Builder
	fmt.Fprintf(&body, "id=%s\nverdict=%s\nspecFile=%s\nrepoRoot=%s\nactor=%s", sp.ID, sp.Verdict, sp.SpecFilePath, sp.RepoRoot, p.Actor)
	if sp.CommonTextTitle != "" {
		fmt.Fprintf(&body, "\ncommonTextTitle=%s", sp.CommonTextTitle)
	}
	if sp.CommonTextBody != "" {
		fmt.Fprintf(&body, "\ncommonTextBody=%s", sp.CommonTextBody)
	}
	if len(sp.CommonTextTags) > 0 {
		fmt.Fprintf(&body, "\ncommonTextTags=%s", strings.Join(sp.CommonTextTags, ","))
	}
	fmt.Fprintf(&body, "\n\n--- spec patch (%d bytes) ---\n%s", len(sp.SpecPatch), sp.SpecPatch)
	return Record{
		ID:        p.ID,
		Title:     fmt.Sprintf("规范沉淀双提案：%s → %s", sp.Verdict, sp.SpecFilePath),
		Type:      TypeSediment,
		SourceID:  ProposalSourceID,
		HeroID:    p.HeroID,
		Status:    p.Status,
		Risk:      RiskHigh, // approval writes bytes into the repo's spec tree
		SourceURI: fmt.Sprintf("%s#sediment:%s", filepath.ToSlash(a.store.Path()), sp.ID),
		Rev:       p.Rev,
		Summary:   p.Reason,
		Body:      body.String(),
		UpdatedAt: p.UpdatedAt,
	}
}

func (a *ProposalAdapter) Apply(ctx context.Context, rec Record, req ApplyRequest) (*ApplyResult, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if a.store == nil {
		return nil, ErrNotFound
	}
	a.store.mu.Lock()
	items, err := a.store.loadLocked()
	if err != nil {
		a.store.mu.Unlock()
		return nil, err
	}
	idx := -1
	for i := range items {
		if items[i].ID == rec.ID {
			idx = i
			break
		}
	}
	if idx < 0 {
		a.store.mu.Unlock()
		return nil, ErrNotFound
	}
	prop := items[idx]
	isSediment := prop.Kind == TypeSediment || prop.Sediment != nil
	isView := prop.Kind == TypeViewMount || prop.View != nil
	var nextStatus string
	var afterDiff string
	switch req.ActionKey {
	case "approve", "authorize":
		nextStatus = StatusDone
		switch {
		case isSediment:
			afterDiff = fmt.Sprintf("append %d bytes to %s", len(prop.Sediment.SpecPatch), prop.Sediment.SpecFilePath)
		case isView:
			afterDiff = fmt.Sprintf("settings[hub:views] += {id:%q, title:%q, layout:%q, project:%q}", prop.View.ID, prop.View.Title, prop.View.Layout, prop.View.Project)
		default:
			afterDiff = fmt.Sprintf("settings[hub:sources] += {id:%q, path:%q, project:%q}", prop.Mount.ID, prop.Mount.Path, prop.Mount.Project)
		}
	case "reject":
		nextStatus = StatusRejected
		switch {
		case isSediment:
			afterDiff = fmt.Sprintf("proposal %s rejected (spec file untouched)", prop.Sediment.ID)
		case isView:
			afterDiff = fmt.Sprintf("proposal %s rejected (settings untouched)", prop.View.ID)
		default:
			afterDiff = fmt.Sprintf("proposal %s rejected (settings untouched)", prop.Mount.ID)
		}
	default:
		a.store.mu.Unlock()
		return nil, fmt.Errorf("%w: %s", ErrInvalidAction, req.ActionKey)
	}
	var diff *WritebackDiff
	switch {
	case isSediment:
		diff = &WritebackDiff{
			File:   prop.Sediment.SpecFilePath,
			Before: fmt.Sprintf("pending sediment %s (0 bytes written to spec)", prop.Sediment.Verdict),
			After:  afterDiff,
		}
	case isView:
		diff = &WritebackDiff{
			File:   "settings.json (hub:views)",
			Before: fmt.Sprintf("pending proposal %s (%s/%s)", prop.View.ID, prop.View.Title, prop.View.Layout),
			After:  afterDiff,
		}
	default:
		diff = &WritebackDiff{
			File:   "settings.json (hub:sources)",
			Before: fmt.Sprintf("pending proposal %s (%s)", prop.Mount.ID, prop.Mount.Path),
			After:  afterDiff,
		}
	}
	if !req.Confirm {
		a.store.mu.Unlock()
		return &ApplyResult{
			RecordID:  rec.ID,
			SourceID:  ProposalSourceID,
			ActionKey: req.ActionKey,
			DryRun:    true,
			Changed:   true,
			Status:    nextStatus,
			SourceURI: rec.SourceURI,
			Diff:      diff,
		}, nil
	}

	needsHook := nextStatus == StatusDone && ((isSediment && a.onApproveSediment != nil) || (!isSediment && isView && a.onApproveView != nil) || (!isSediment && !isView && a.onApprove != nil))
	if needsHook {
		a.store.mu.Unlock()
		switch {
		case isSediment:
			if err := a.onApproveSediment(ctx, *prop.Sediment); err != nil {
				return nil, err
			}
		case isView:
			if err := a.onApproveView(ctx, *prop.View); err != nil {
				return nil, err
			}
		default:
			if err := a.onApprove(ctx, prop.Mount); err != nil {
				return nil, err
			}
		}
		a.store.mu.Lock()
		items, err = a.store.loadLocked()
		if err != nil {
			a.store.mu.Unlock()
			return nil, err
		}
		idx = -1
		for i := range items {
			if items[i].ID == rec.ID {
				idx = i
				break
			}
		}
	}
	if idx >= 0 {
		items[idx].Status = nextStatus
		items[idx].UpdatedAt = time.Now().UTC().Format(time.RFC3339)
		items[idx].Rev++
		if err := a.store.saveLocked(items); err != nil {
			a.store.mu.Unlock()
			return nil, err
		}
	}
	a.store.mu.Unlock()
	return &ApplyResult{
		RecordID:  rec.ID,
		SourceID:  ProposalSourceID,
		ActionKey: req.ActionKey,
		DryRun:    false,
		Changed:   true,
		Status:    nextStatus,
		SourceURI: rec.SourceURI,
		Diff:      diff,
	}, nil
}

// ApproveSedimentToDisk is the G8 confirmation hook: the ONLY code path that
// writes a sediment proposal's spec patch to disk. It re-validates the path
// from scratch (never trusts persisted data: relative, inside
// .trellis/spec/, no traversal, and the resolved file must stay under
// <repoRoot>/.trellis/spec/) and appends the patch atomically (read existing
// content, append, write temp file, rename over the target) so a crash never
// leaves a half-appended spec.
func ApproveSedimentToDisk(ctx context.Context, spec SedimentSpec) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	clean, err := validateSedimentSpecFilePath(spec.SpecFilePath)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrInvalidAction, err)
	}
	patch := spec.SpecPatch
	if strings.TrimSpace(patch) == "" {
		return fmt.Errorf("%w: sediment specPatch is empty (nothing to append)", ErrInvalidAction)
	}
	repoRoot := strings.TrimSpace(spec.RepoRoot)
	if repoRoot == "" {
		return fmt.Errorf("%w: sediment repoRoot is required to resolve %s", ErrInvalidAction, clean)
	}
	specDir := filepath.Join(repoRoot, ".trellis", "spec")
	target := filepath.Join(repoRoot, filepath.FromSlash(clean))
	rel, err := filepath.Rel(specDir, target)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return fmt.Errorf("%w: specFilePath %q escapes %s", ErrInvalidAction, spec.SpecFilePath, specDir)
	}

	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return err
	}
	existing, err := os.ReadFile(target)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	var b strings.Builder
	b.Write(existing)
	if len(existing) > 0 && !strings.HasSuffix(string(existing), "\n") {
		b.WriteString("\n")
	}
	b.WriteString(patch)
	if !strings.HasSuffix(patch, "\n") {
		b.WriteString("\n")
	}

	tmp, err := os.CreateTemp(filepath.Dir(target), ".sediment-*")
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
	if _, err := tmp.WriteString(b.String()); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpName, target); err != nil {
		return err
	}
	cleanup = false
	return nil
}
