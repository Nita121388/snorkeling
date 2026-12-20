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

// SchemaProposal is an agent-initiated extension proposal (e.g. mounting an
// external project INBOX file). It enters the approval queue with status=pending
// and NEVER touches settings.json until approved by a human.
type SchemaProposal struct {
	ID        string          `json:"id"`
	Kind      string          `json:"kind"` // schema_mount
	Status    string          `json:"status"`
	Mount     MountSourceSpec `json:"mount"`
	Reason    string          `json:"reason,omitempty"`
	Actor     string          `json:"actor,omitempty"`
	HeroID    string          `json:"heroId,omitempty"`
	CreatedAt string          `json:"createdAt"`
	UpdatedAt string          `json:"updatedAt,omitempty"`
	Rev       int64           `json:"rev"`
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

// List returns all recorded proposals.
func (s *ProposalStore) List() ([]SchemaProposal, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLocked()
}

// ApproveMountFn activates an approved mount (typically writing wconfig hub:sources).
type ApproveMountFn func(ctx context.Context, mount MountSourceSpec) error

// ProposalAdapter exposes ProposalStore entries as TypeSchemaMount Hub records.
type ProposalAdapter struct {
	store     *ProposalStore
	onApprove ApproveMountFn
}

// NewProposalAdapter creates a Hub SourceAdapter over ProposalStore.
func NewProposalAdapter(store *ProposalStore, onApprove ApproveMountFn) *ProposalAdapter {
	return &ProposalAdapter{store: store, onApprove: onApprove}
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
		Writeback: "apply approved source mounts to settings hub:sources",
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
	var nextStatus string
	var afterDiff string
	switch req.ActionKey {
	case "approve", "authorize":
		nextStatus = StatusDone
		afterDiff = fmt.Sprintf("settings[hub:sources] += {id:%q, path:%q, project:%q}", prop.Mount.ID, prop.Mount.Path, prop.Mount.Project)
	case "reject":
		nextStatus = StatusRejected
		afterDiff = fmt.Sprintf("proposal %s rejected (settings untouched)", prop.Mount.ID)
	default:
		a.store.mu.Unlock()
		return nil, fmt.Errorf("%w: %s", ErrInvalidAction, req.ActionKey)
	}
	diff := &WritebackDiff{
		File:   "settings.json (hub:sources)",
		Before: fmt.Sprintf("pending proposal %s (%s)", prop.Mount.ID, prop.Mount.Path),
		After:  afterDiff,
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

	if nextStatus == StatusDone && a.onApprove != nil {
		a.store.mu.Unlock()
		if err := a.onApprove(ctx, prop.Mount); err != nil {
			return nil, err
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
