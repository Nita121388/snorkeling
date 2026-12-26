// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package hub implements the federated, data-driven Hub kernel (Phase 1A):
// it aggregates records across external project INBOX files, Hero pure-Markdown
// memory files, and the CommonText store WITHOUT taking ownership of external
// files, derives actions from (type, status), performs optimistic-locked
// in-place writebacks, and appends an audit trail.
package hub

import (
	"context"
	"errors"
)

var (
	ErrNotFound        = errors.New("hub record or source not found")
	ErrConflict        = errors.New("hub writeback conflict: source changed since read")
	ErrInvalidAction   = errors.New("hub action not allowed for record type/status")
	ErrConfirmRequired = errors.New("explicit confirmation (--yes) required for writeback")
)

const (
	OwnershipManaged  = "managed"
	OwnershipExternal = "external"

	SourceKindNative      = "native"
	SourceKindProjectFile = "project-file"
	SourceKindHeroFile    = "hero-file"
)

const (
	TypeProposal    = "proposal"
	TypeGate        = "gate"
	TypeInbox       = "inbox"
	TypeReport      = "report"
	TypeText        = "text"
	TypeNote        = "note"
	TypeSchemaMount = "schema_mount"
	TypeAskUser     = "ask_user" // Pack P6a: agent permission request synced to the approval board
	TypeHubView     = "hub_view" // Pack P6b: agent-built data view (hub:views, approve-before-mount)
)

const (
	StatusPending  = "pending"
	StatusUnread   = "unread"
	StatusDoing    = "doing"
	StatusDone     = "done"
	StatusRead     = "read"
	StatusRejected = "rejected"
)

const (
	RiskLow    = "low"
	RiskMedium = "medium"
	RiskHigh   = "high"
)

// SourceSpec describes a mounted federated data source.
type SourceSpec struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Short     string `json:"short"`
	Kind      string `json:"kind"`      // native | project-file | hero-file
	Ownership string `json:"ownership"` // managed | external
	Project   string `json:"project,omitempty"`
	Path      string `json:"path"`
	Parser    string `json:"parser"`
	Writeback string `json:"writeback"`
	Count     int    `json:"count,omitempty"`
}

// WritebackDiff previews what an action will modify in the underlying source.
type WritebackDiff struct {
	File   string `json:"file"`
	Before string `json:"before"`
	After  string `json:"after"`
}

// ActionDef is an available operation derived from (Record.Type, Record.Status).
type ActionDef struct {
	Key          string `json:"key"`
	Label        string `json:"label"`
	Primary      bool   `json:"primary,omitempty"`
	Danger       bool   `json:"danger,omitempty"`
	NextStatus   string `json:"nextStatus,omitempty"`
	TriggersHero bool   `json:"triggersHero,omitempty"`
}

// ADE federated engineering record types (Pack A1). Kept in a separate const
// block from legacy types to avoid merge conflicts with parallel Hub packs.
const (
	TypeWorkItem  = "work_item"
	TypeApproval  = "approval"
	TypeViewMount = "view_mount"
	// TypeSediment is the G8 dual-proposal sedimentation record: an agent's
	// lesson (spec patch + CommonText card) queued for human approval.
	TypeSediment = "sediment_dual"
)

// EngineeringMeta carries orthogonal loop + trellis metadata for ADE views
// without flattening gateState x runState into a single status string.
type EngineeringMeta struct {
	ItemID        string            `json:"itemId,omitempty"`
	ItemType      string            `json:"itemType,omitempty"`
	Priority      string            `json:"priority,omitempty"`
	Severity      string            `json:"severity,omitempty"`
	Subsystem     string            `json:"subsystem,omitempty"`
	MappedBy      string            `json:"mappedBy,omitempty"`
	GateState     string            `json:"gateState,omitempty"`
	RunState      string            `json:"runState,omitempty"`
	ParkReason    string            `json:"parkReason,omitempty"`
	Gates         map[string]string `json:"gates,omitempty"`
	Ask           string            `json:"ask,omitempty"`
	Options       []string          `json:"options,omitempty"`
	Touch         []string          `json:"touch,omitempty"`
	TrellisTask   string            `json:"trellisTask,omitempty"`
	MatchedSpecs  []string          `json:"matchedSpecs,omitempty"`
	ProveEvidence string            `json:"proveEvidence,omitempty"`
	PrdDrift      bool              `json:"prdDrift,omitempty"`
	ActiveBlockID string            `json:"activeBlockId,omitempty"`
}

// Record is the unified data-driven projection shared across all Hub views.
type Record struct {
	ID            string           `json:"id"`
	Title         string           `json:"title"`
	Type          string           `json:"type"`
	SourceID      string           `json:"sourceId"`
	Project       string           `json:"project,omitempty"`
	HeroID        string           `json:"heroId,omitempty"`
	Status        string           `json:"status"`
	Risk          string           `json:"risk,omitempty"`
	PendingReview bool             `json:"pendingReview,omitempty"`
	SourceURI     string           `json:"sourceUri"`
	LineHash      string           `json:"lineHash,omitempty"`
	Rev           int64            `json:"rev"`
	Summary       string           `json:"summary,omitempty"`
	Body          string           `json:"body,omitempty"`
	Diff          *WritebackDiff   `json:"diff,omitempty"`
	Tags          []string         `json:"tags,omitempty"`
	UpdatedAt     string           `json:"updatedAt,omitempty"`
	Actions       []ActionDef      `json:"actions,omitempty"`
	Engineering   *EngineeringMeta `json:"engineering,omitempty"`
}

// ListFilter narrows Hub query results.
type ListFilter struct {
	SourceID    string `json:"sourceId,omitempty"`
	Project     string `json:"project,omitempty"`
	Type        string `json:"type,omitempty"`
	Status      string `json:"status,omitempty"`
	HeroID      string `json:"heroId,omitempty"`
	PendingOnly bool   `json:"pendingOnly,omitempty"`
	Query       string `json:"query,omitempty"`
}

// ApplyRequest applies an action to a record and writes back to its original source.
type ApplyRequest struct {
	RecordID     string `json:"recordId"`
	ActionKey    string `json:"actionKey"`
	HeroID       string `json:"heroId,omitempty"`
	EditText     string `json:"editText,omitempty"`
	ExpectedHash string `json:"expectedHash,omitempty"`
	ExpectedRev  int64  `json:"expectedRev,omitempty"`
	Actor        string `json:"actor,omitempty"`
	Confirm      bool   `json:"confirm,omitempty"` // false = dry-run preview (zero writes)
}

// ApplyResult reports either a dry-run preview or a committed writeback.
type ApplyResult struct {
	RecordID          string         `json:"recordId"`
	SourceID          string         `json:"sourceId"`
	ActionKey         string         `json:"actionKey"`
	DryRun            bool           `json:"dryRun"`
	Changed           bool           `json:"changed"`
	Status            string         `json:"status"`
	SourceURI         string         `json:"sourceUri"`
	Diff              *WritebackDiff `json:"diff,omitempty"`
	ShouldTriggerHero bool           `json:"shouldTriggerHero,omitempty"`
	HeroID            string         `json:"heroId,omitempty"`
	RecordTitle       string         `json:"recordTitle,omitempty"`
	RecordRev         int64          `json:"recordRev,omitempty"`
}

// AuditEntry is one append-only line written to hub-audit.jsonl on real writeback.
type AuditEntry struct {
	Time      string         `json:"time"`
	Actor     string         `json:"actor"`
	SourceID  string         `json:"sourceId"`
	RecordID  string         `json:"recordId"`
	ActionKey string         `json:"actionKey"`
	SourceURI string         `json:"sourceUri"`
	Diff      *WritebackDiff `json:"diff,omitempty"`
}

// SourceAdapter bridges one underlying data store or file without migrating it.
type SourceAdapter interface {
	Spec() SourceSpec
	List(ctx context.Context) ([]Record, error)
	Apply(ctx context.Context, rec Record, req ApplyRequest) (*ApplyResult, error)
}

// IsPendingApproval reports whether a record belongs in the unified approval queue.
func IsPendingApproval(rec Record) bool {
	if rec.Status != StatusPending {
		return false
	}
	return rec.Type == TypeProposal || rec.Type == TypeGate || rec.Type == TypeSchemaMount ||
		rec.Type == TypeAskUser || // Pack P6a: live agent permission requests
		rec.Type == TypeHubView || // Pack P6b: agent-built data views awaiting approval
		rec.Type == TypeViewMount || // Pack A3: agent-declared layout views awaiting human approval
		rec.Type == TypeSediment || // Pack A6: G8 dual-proposal sedimentation awaiting human approval
		rec.Type == TypeApproval || // Pack A2: loop "green" items awaiting G7 human acceptance
		(rec.Type == TypeText && rec.PendingReview)
}

// ActionsFor derives legal actions purely from (rec.Type, rec.Status).
func ActionsFor(rec Record) []ActionDef {
	switch rec.Type {
	case TypeSchemaMount:
		if rec.Status != StatusPending {
			return nil
		}
		return []ActionDef{
			{Key: "approve", Label: "Approve Mount", Primary: true, NextStatus: StatusDone},
			{Key: "reject", Label: "Reject", Danger: true, NextStatus: StatusRejected},
		}
	case TypeProposal:
		if rec.Status != StatusPending {
			return nil
		}
		return []ActionDef{
			{Key: "approve", Label: "Approve", Primary: true, NextStatus: StatusDone, TriggersHero: true},
			{Key: "reject", Label: "Reject", Danger: true, NextStatus: StatusRejected},
		}
	case TypeGate:
		if rec.Status != StatusPending {
			return nil
		}
		return []ActionDef{
			{Key: "authorize", Label: "Authorize", Primary: true, NextStatus: StatusDone, TriggersHero: true},
			{Key: "reject", Label: "Block", Danger: true, NextStatus: StatusRejected},
		}
	case TypeHubView:
		// Agent-built data view (P6b hub:views): the record appears on the
		// board, but the generic hubact apply path is patch-locked; the real
		// review runs through the human-only hubviewreview RPC.
		if rec.Status != StatusPending {
			return nil
		}
		return []ActionDef{
			{Key: "approve", Label: "Approve View", Primary: true, NextStatus: StatusDone},
			{Key: "reject", Label: "Reject", Danger: true, NextStatus: StatusRejected},
		}
	case TypeAskUser:
		// Agent permission request (ACP session/request_permission, Pack P6a):
		// approving/denying writes back a permission/respond to the agent
		// chat session; it never triggers a Hero run.
		if rec.Status != StatusPending {
			return nil
		}
		return []ActionDef{
			{Key: "approve", Label: "Allow", Primary: true, NextStatus: StatusDone},
			{Key: "reject", Label: "Deny", Danger: true, NextStatus: StatusRejected},
		}
	case TypeText:
		if rec.PendingReview && rec.Status == StatusPending {
			return []ActionDef{
				{Key: "approve_text", Label: "Approve Card", Primary: true, NextStatus: StatusDone, TriggersHero: true},
				{Key: "reject", Label: "Reject", Danger: true, NextStatus: StatusRejected},
			}
		}
		return nil
	case TypeInbox:
		var out []ActionDef
		if rec.Status == StatusUnread {
			out = append(out, ActionDef{Key: "dispatch_hero", Label: "Assign Hero", Primary: true, NextStatus: StatusDoing, TriggersHero: true})
		}
		if rec.Status != StatusDone {
			out = append(out, ActionDef{Key: "mark_done", Label: "Mark Done", NextStatus: StatusDone})
		}
		return out
	case TypeApproval:
		if rec.Status != StatusPending {
			return nil
		}
		return []ActionDef{
			{Key: "accept_g7", Label: "Accept (G7)", Primary: true, NextStatus: StatusDone},
			{Key: "reject_g7", Label: "Reject (G7)", Danger: true, NextStatus: StatusRejected, TriggersHero: true},
		}
	case TypeViewMount:
		if rec.Status != StatusPending {
			return nil
		}
		return []ActionDef{
			{Key: "approve", Label: "Approve View", Primary: true, NextStatus: StatusDone},
			{Key: "reject", Label: "Reject", Danger: true, NextStatus: StatusRejected},
		}
	case TypeSediment:
		if rec.Status != StatusPending {
			return nil
		}
		// G8 sedimentation approval writes bytes into the repo's .trellis/spec
		// tree, so the approve action is rated high risk like other disk
		// writebacks and always goes through the dry-run/confirm contract.
		return []ActionDef{
			{Key: "approve", Label: "Approve Sediment", Primary: true, NextStatus: StatusDone},
			{Key: "reject", Label: "Reject", Danger: true, NextStatus: StatusRejected},
		}
	default:
		return nil
	}
}
