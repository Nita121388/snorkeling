// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentdata

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"sort"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/commontextstore"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const PatchVersion = 1

var commonTextDBPath string

type Patch struct {
	Version    int              `json:"version"`
	Source     string           `json:"source,omitempty"`
	Operations []PatchOperation `json:"operations"`
}

type PatchOperation struct {
	Type       string    `json:"type"`
	SessionKey string    `json:"sessionKey,omitempty"`
	ID         string    `json:"id,omitempty"`
	Note       *string   `json:"note,omitempty"`
	Title      *string   `json:"title,omitempty"`
	Text       *string   `json:"text,omitempty"`
	Content    *string   `json:"content,omitempty"`
	Tags       *TagPatch `json:"tags,omitempty"`
	Domain     string    `json:"domain,omitempty"`
	From       string    `json:"from,omitempty"`
	To         string    `json:"to,omitempty"`
	// Force lets session_title.update / session_prop.update overwrite a value
	// the user authored. Without it those operations degrade to a skip.
	Force bool `json:"force,omitempty"`
	// Props carries the custom-property batch for session_prop.update.
	Props             map[string]PropPatch `json:"props,omitempty"`
	ExpectedHash      string               `json:"expectedHash,omitempty"`
	ExpectedUpdatedAt int64                `json:"expectedUpdatedAt,omitempty"`
	raw               map[string]any       `json:"-"`
}

// PropPatch is one custom-property write for session_prop.update.
type PropPatch struct {
	Type  string `json:"type"`
	Value any    `json:"value"`
	// IfAbsent makes the write a no-op when the target slot already holds any
	// value (any source): the slot is skipped with "exists (--if-absent)". This
	// is the emoji-preference track's idempotence contract — an agent never
	// overwrites through if-absent; only force does (design.md §3.1).
	IfAbsent bool `json:"ifabsent,omitempty"`
	// Name optionally renames the user-visible label.
	Name string `json:"name,omitempty"`
	// Scope controls where the property *definition* becomes visible:
	// "session" (default/empty) = this session only, "agent" = every session
	// of the same agent, "all" = global template. The value itself is always
	// written per-session; agent/all additionally upsert agent:propertyschema
	// (done by the command layer, not by this data pipeline).
	Scope string `json:"scope,omitempty"`
	// AddOptions appends new option values to this property's definition in
	// agent:propertyschema (select/multi_select only). The append is
	// idempotent, order-preserving and never removes existing options. Only
	// the command layer writes the schema (after a real apply); this field is
	// carried through the patch pipeline so dry-run can preview the diff.
	AddOptions []string `json:"addoptions,omitempty"`
}

// MergePropertyOptions appends new option values to an existing option list:
// order-preserving, idempotent, case-insensitive dedupe, never removes an
// existing entry. Both the dry-run preview and the real schema write go
// through it, so both agree on the final list. When nothing new arrives the
// input list is returned unchanged (nil stays nil).
func MergePropertyOptions(existing []string, add []string) []string {
	if len(add) == 0 {
		return existing
	}
	seen := make(map[string]bool, len(existing)+len(add))
	next := make([]string, 0, len(existing)+len(add))
	for _, opt := range existing {
		next = append(next, opt)
		seen[strings.ToLower(strings.TrimSpace(opt))] = true
	}
	for _, opt := range add {
		trimmed := strings.TrimSpace(opt)
		if trimmed == "" || seen[strings.ToLower(trimmed)] {
			continue
		}
		seen[strings.ToLower(trimmed)] = true
		next = append(next, trimmed)
	}
	if len(next) == 0 {
		return existing
	}
	return next
}

// ValidPropertyScope reports whether scope is one of the three supported
// values. Empty means "session" (the pre-scope behaviour).
func ValidPropertyScope(scope string) bool {
	switch strings.ToLower(strings.TrimSpace(scope)) {
	case "", "session", "agent", "all":
		return true
	}
	return false
}

func (op *PatchOperation) UnmarshalJSON(data []byte) error {
	type patchOperationAlias PatchOperation
	var raw map[string]any
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	opType, _ := raw["type"].(string)
	allowed := allowedFieldsForOperation(opType)
	if len(allowed) == 1 && strings.TrimSpace(opType) == "" {
		return fmt.Errorf("operation type is required")
	}
	for key := range raw {
		if !allowed[key] {
			return fmt.Errorf("unknown field %q for operation %q", key, opType)
		}
	}
	var alias patchOperationAlias
	if err := json.Unmarshal(data, &alias); err != nil {
		return err
	}
	*op = PatchOperation(alias)
	op.raw = raw
	return nil
}

type TagPatch struct {
	Set       []string `json:"set,omitempty"`
	Add       []string `json:"add,omitempty"`
	Remove    []string `json:"remove,omitempty"`
	hasSet    bool
	hasAdd    bool
	hasRemove bool
}

func (patch *TagPatch) UnmarshalJSON(data []byte) error {
	type tagPatchAlias TagPatch
	var raw map[string]any
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	for key := range raw {
		if key != "set" && key != "add" && key != "remove" {
			return fmt.Errorf("unknown tags field %q", key)
		}
	}
	var alias tagPatchAlias
	if err := json.Unmarshal(data, &alias); err != nil {
		return err
	}
	*patch = TagPatch(alias)
	_, patch.hasSet = raw["set"]
	_, patch.hasAdd = raw["add"]
	_, patch.hasRemove = raw["remove"]
	return nil
}

type ApplyOptions struct {
	DryRun bool
	Yes    bool
}

type PruneOptions struct {
	DryRun    bool
	Yes       bool
	Keep      int
	Days      int
	Permanent bool
}

type Report struct {
	DryRun     bool              `json:"dryRun"`
	Source     string            `json:"source,omitempty"`
	Operations []OperationReport `json:"operations"`
	Backups    []BackupManifest  `json:"backups,omitempty"`
}

type OperationReport struct {
	Index         int            `json:"index"`
	Type          string         `json:"type"`
	Domain        string         `json:"domain,omitempty"`
	Target        string         `json:"target,omitempty"`
	Changed       bool           `json:"changed"`
	AffectedCount int            `json:"affectedCount,omitempty"`
	Changes       []ChangeReport `json:"changes,omitempty"`
	Messages      []string       `json:"messages,omitempty"`
	// Skipped lists values the operation deliberately did not write, with the
	// reason (built-in property, user-authored value). Agents need this to tell
	// "nothing to do" apart from "silently ignored".
	Skipped []string `json:"skipped,omitempty"`
	Error   string   `json:"error,omitempty"`
}

type ChangeReport struct {
	Field  string `json:"field"`
	Before any    `json:"before"`
	After  any    `json:"after"`
}

type BackupManifest struct {
	ID     string `json:"id"`
	Type   string `json:"type"`
	Reason string `json:"reason"`
	Path   string `json:"path"`
	// Kind distinguishes the snapshot shape. Empty means a whole-database
	// VACUUM INTO copy (the pre-125 behaviour, still used as the fallback and
	// still the shape of every backup already on disk). BackupKindRows means a
	// row-scoped snapshot that only carries the rows one patch touches.
	Kind       string `json:"kind,omitempty"`
	CreatedAt  int64  `json:"createdAt"`
	Size       int64  `json:"size"`
	Prunable   bool   `json:"prunable"`
	AppVersion string `json:"appVersion,omitempty"`
}

const (
	// BackupKindRows marks a row-scoped snapshot: the file only contains the
	// rows the patch touched, and restore only writes those rows back.
	BackupKindRows = "rows"

	// BackupModeEnv forces the whole-database backup path when set to "full".
	// It is the one-line escape hatch for a real incident: no code change needed.
	BackupModeEnv = "SNORKELING_AGENTDATA_BACKUP_MODE"
)

// scopedBackupRowLimit caps how many rows a row-scoped snapshot may cover.
// Beyond it the whole-database VACUUM INTO path is used instead: a tag rename
// that hits every session would otherwise build an unbounded IN list.
// It is a var so tests can shrink it.
var scopedBackupRowLimit = 5000

type PruneReport struct {
	DryRun    bool             `json:"dryRun"`
	Permanent bool             `json:"permanent"`
	Keep      int              `json:"keep"`
	Days      int              `json:"days"`
	Deleted   []BackupManifest `json:"deleted,omitempty"`
	Kept      []BackupManifest `json:"kept,omitempty"`
}

type AuditEntry struct {
	ID         string            `json:"id"`
	CreatedAt  int64             `json:"createdAt"`
	Source     string            `json:"source,omitempty"`
	DryRun     bool              `json:"dryRun"`
	Success    bool              `json:"success"`
	Error      string            `json:"error,omitempty"`
	Operations []OperationReport `json:"operations"`
	Backups    []BackupManifest  `json:"backups,omitempty"`
}

type SessionExportRecord struct {
	Key         string   `json:"key"`
	ID          string   `json:"id"`
	Source      string   `json:"source"`
	Title       string   `json:"title,omitempty"`
	ProjectPath string   `json:"projectPath,omitempty"`
	UpdatedAt   int64    `json:"updatedAt,omitempty"`
	FilePath    string   `json:"filePath,omitempty"`
	Marked      bool     `json:"marked,omitempty"`
	Note        string   `json:"note,omitempty"`
	Tags        []string `json:"tags,omitempty"`
	Hash        string   `json:"hash"`
}

type CommonTextExportRecord struct {
	ID         string   `json:"id"`
	Title      string   `json:"title"`
	Text       string   `json:"text"`
	Tags       []string `json:"tags,omitempty"`
	UpdatedAt  int64    `json:"updatedAt,omitempty"`
	LastUsedAt int64    `json:"lastUsedAt,omitempty"`
	UsageCount int64    `json:"usageCount,omitempty"`
	Hash       string   `json:"hash"`
}

func LoadPatchFile(path string) (Patch, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return Patch{}, err
	}
	var patch Patch
	if err := json.Unmarshal(data, &patch); err != nil {
		return Patch{}, err
	}
	var raw struct {
		Operations []map[string]any `json:"operations"`
	}
	if err := json.Unmarshal(data, &raw); err == nil {
		for idx := range patch.Operations {
			if idx < len(raw.Operations) {
				patch.Operations[idx].raw = raw.Operations[idx]
			}
		}
	}
	return patch, nil
}

func ApplyPatch(ctx context.Context, patch Patch, opts ApplyOptions) (Report, error) {
	var applyErr error
	if patch.Version != PatchVersion {
		return Report{}, fmt.Errorf("unsupported patch version %d", patch.Version)
	}
	if len(patch.Operations) == 0 {
		return Report{}, fmt.Errorf("patch operations are required")
	}
	report := Report{DryRun: opts.DryRun, Source: strings.TrimSpace(patch.Source)}
	if !opts.DryRun && !opts.Yes {
		return report, fmt.Errorf("apply requires explicit confirmation")
	}
	if err := normalizeSessionEmojiPatchOperations(patch.Operations); err != nil {
		return report, err
	}
	normalizeLegacyPropTypes(patch.Operations)
	if err := validatePatch(patch, opts); err != nil {
		return report, err
	}
	if err := EnsureRuntimeForPatch(patch); err != nil {
		return report, err
	}
	if opts.DryRun {
		for idx, op := range patch.Operations {
			opReport, err := previewOperation(ctx, idx, op)
			if err != nil {
				opReport.Error = err.Error()
			}
			report.Operations = append(report.Operations, opReport)
		}
		return report, nil
	}
	defer func() {
		_ = appendAuditEntry(AuditEntry{
			ID:         fmt.Sprintf("patch-%s-%s", time.Now().Format("20060102-150405"), shortHash(fmt.Sprintf("%d", time.Now().UnixNano()))),
			CreatedAt:  time.Now().UnixMilli(),
			Source:     report.Source,
			DryRun:     false,
			Success:    applyErr == nil,
			Operations: report.Operations,
			Backups:    report.Backups,
			Error:      errorString(applyErr),
		})
	}()
	previews := make([]OperationReport, 0, len(patch.Operations))
	for idx, op := range patch.Operations {
		opReport, err := previewOperation(ctx, idx, op)
		if err != nil {
			opReport.Error = err.Error()
			report.Operations = append(report.Operations, opReport)
			applyErr = err
			return report, err
		}
		previews = append(previews, opReport)
	}
	report.Operations = nil
	backups, err := createBackupsForPatch(ctx, patch, previews)
	if err != nil {
		applyErr = err
		return report, err
	}
	report.Backups = backups
	for idx, op := range patch.Operations {
		opReport, err := applyOperationFn(ctx, idx, op)
		if err != nil {
			opReport.Error = err.Error()
			report.Operations = append(report.Operations, opReport)
			if restoreErr := restoreFromBackups(ctx, report.Backups); restoreErr != nil {
				opReport.Messages = append(opReport.Messages, fmt.Sprintf("backup restore failed: %v", restoreErr))
				report.Operations[len(report.Operations)-1] = opReport
				err = fmt.Errorf("%w; backup restore failed: %v", err, restoreErr)
			} else {
				opReport.Messages = append(opReport.Messages, "backup restore completed")
				report.Operations[len(report.Operations)-1] = opReport
			}
			applyErr = err
			return report, err
		}
		report.Operations = append(report.Operations, opReport)
	}
	return report, nil
}

func validatePatch(patch Patch, opts ApplyOptions) error {
	for idx, op := range patch.Operations {
		if err := validateOperation(idx, op, opts); err != nil {
			return err
		}
	}
	return nil
}

// normalizeSessionEmojiPatchOperations downgrades the PRD's session_emoji.update
// op into the existing session_prop.update pipeline (with the emoji validated
// and if-absent forced), so no second apply/preview branch is needed.
func normalizeSessionEmojiPatchOperations(operations []PatchOperation) error {
	for idx := range operations {
		op := &operations[idx]
		if op.Type != "session_emoji.update" {
			continue
		}
		prop, ok := op.Props["emoji"]
		if !ok || prop.Value == nil {
			return fmt.Errorf("operation %d session_emoji.update requires an emoji value", idx)
		}
		raw, ok := prop.Value.(string)
		if !ok {
			return fmt.Errorf("operation %d session_emoji.update requires a string emoji value", idx)
		}
		if _, err := aisessions.NormalizeEmoji(raw); err != nil {
			// CLI layer surfaces this as E_INVALID_EMOJI (design.md §3.4).
			return fmt.Errorf("operation %d %w", idx, err)
		}
		// Honor explicit op.Force so callers (and `wsh session emoji set --force`)
		// can correct an already-occupied slot. Without Force, keep the idempotent
		// if-absent downgrade contract relied on by existing callers/tests.
		op.Props["emoji"] = PropPatch{Type: "text", Value: raw, IfAbsent: !op.Force}
		op.Type = "session_prop.update"
	}
	return nil
}

// normalizeLegacyPropTypes rewrites the retired "status" property type to
// "select" on every write boundary. It mutates the operations in place (the
// slice is shared with the caller), so preview, apply and the command-layer
// schema sync all observe the normalized type.
func normalizeLegacyPropTypes(operations []PatchOperation) {
	for i := range operations {
		op := &operations[i]
		for key, prop := range op.Props {
			prop.Type = aisessions.NormalizePropertyType(prop.Type)
			op.Props[key] = prop
		}
	}
}

func validateOperation(idx int, op PatchOperation, opts ApplyOptions) error {
	if len(op.raw) > 0 {
		allowed := allowedFieldsForOperation(op.Type)
		for key := range op.raw {
			if !allowed[key] {
				return fmt.Errorf("operation %d has unknown field %q", idx, key)
			}
		}
	}
	switch op.Type {
	case "session_note.update":
		if strings.TrimSpace(op.SessionKey) == "" {
			return fmt.Errorf("operation %d sessionKey is required", idx)
		}
		if !opts.DryRun && !operationHasPrecondition(op) {
			return fmt.Errorf("operation %d session_note.update requires expectedHash or expectedUpdatedAt for real apply", idx)
		}
	case "common_text.update":
		if strings.TrimSpace(op.ID) == "" {
			return fmt.Errorf("operation %d id is required", idx)
		}
		if !opts.DryRun && !operationHasPrecondition(op) {
			return fmt.Errorf("operation %d common_text.update requires expectedHash or expectedUpdatedAt for real apply", idx)
		}
	case "tag.rename":
		domain := normalizeDomain(op.Domain)
		if domain == "" {
			return fmt.Errorf("operation %d domain must be session, common_text, or all", idx)
		}
		if strings.TrimSpace(op.From) == "" || strings.TrimSpace(op.To) == "" {
			return fmt.Errorf("operation %d from and to are required", idx)
		}
	case "session_title.update":
		if strings.TrimSpace(op.SessionKey) == "" {
			return fmt.Errorf("operation %d sessionKey is required", idx)
		}
		if op.Title == nil || strings.TrimSpace(*op.Title) == "" {
			return fmt.Errorf("operation %d title is required", idx)
		}
		if !opts.DryRun && !operationHasPrecondition(op) {
			return fmt.Errorf("operation %d session_title.update requires expectedHash or expectedUpdatedAt for real apply", idx)
		}
	case "session_prop.update":
		if strings.TrimSpace(op.SessionKey) == "" {
			return fmt.Errorf("operation %d sessionKey is required", idx)
		}
		if len(op.Props) == 0 {
			return fmt.Errorf("operation %d props is required", idx)
		}
		for key, prop := range op.Props {
			if strings.TrimSpace(key) == "" {
				return fmt.Errorf("operation %d has an empty property key", idx)
			}
			if !aisessions.ValidPropertyType(strings.TrimSpace(prop.Type)) {
				return fmt.Errorf("operation %d property %q has unsupported type %q", idx, key, prop.Type)
			}
		}
		if err := validatePropAddOptions(op); err != nil {
			return fmt.Errorf("operation %d %w", idx, err)
		}
		if !opts.DryRun && !operationHasPrecondition(op) {
			return fmt.Errorf("operation %d session_prop.update requires expectedHash or expectedUpdatedAt for real apply", idx)
		}
	default:
		return fmt.Errorf("operation %d has unsupported type %q", idx, op.Type)
	}
	return nil
}

func operationHasPrecondition(op PatchOperation) bool {
	if strings.TrimSpace(op.ExpectedHash) != "" || op.ExpectedUpdatedAt != 0 {
		return true
	}
	// 拍板 #2 (design.md §8.1): --if-absent is itself the "never overwrite"
	// precondition, so a real write may skip expected-hash when set.
	for _, prop := range op.Props {
		if prop.IfAbsent {
			return true
		}
	}
	return false
}

func allowedFieldsForOperation(opType string) map[string]bool {
	base := map[string]bool{"type": true}
	switch opType {
	case "session_note.update":
		base["sessionKey"] = true
		base["note"] = true
		base["tags"] = true
		base["expectedHash"] = true
		base["expectedUpdatedAt"] = true
	case "common_text.update":
		base["id"] = true
		base["title"] = true
		base["text"] = true
		base["content"] = true
		base["tags"] = true
		base["expectedHash"] = true
		base["expectedUpdatedAt"] = true
	case "tag.rename":
		base["domain"] = true
		base["from"] = true
		base["to"] = true
	case "session_title.update":
		base["sessionKey"] = true
		base["title"] = true
		base["force"] = true
		base["expectedHash"] = true
		base["expectedUpdatedAt"] = true
	case "session_prop.update":
		base["sessionKey"] = true
		base["props"] = true
		base["force"] = true
		base["expectedHash"] = true
		base["expectedUpdatedAt"] = true
	}
	return base
}

func normalizeDomain(domain string) string {
	switch strings.TrimSpace(strings.ToLower(domain)) {
	case "session", "sessions":
		return "session"
	case "common_text", "commontext", "common-text":
		return "common_text"
	case "all", "":
		return "all"
	default:
		return ""
	}
}

func previewOperation(ctx context.Context, idx int, op PatchOperation) (OperationReport, error) {
	report := operationReport(idx, op)
	switch op.Type {
	case "session_note.update":
		manager := aisessions.NewManager("", nil)
		summary, err := manager.Summary(ctx, op.SessionKey, false)
		if err != nil {
			return report, err
		}
		if err := validateSessionPrecondition(op, summary); err != nil {
			return report, err
		}
		if !operationHasPrecondition(op) {
			report.Messages = append(report.Messages, "warning: real apply requires expectedHash or expectedUpdatedAt")
		}
		nextNote, nextTags := nextSessionState(summary, op)
		report.Target = summary.Key
		report.Changes = buildChanges([]ChangeReport{
			{Field: "note", Before: summary.Note, After: nextNote},
			{Field: "tags", Before: aisessions.NormalizeSessionTags(summary.Tags), After: aisessions.NormalizeSessionTags(nextTags)},
		})
		report.Changed = len(report.Changes) > 0
		if report.Changed {
			report.AffectedCount = 1
		}
		report.Messages = append(report.Messages, "session note/tags validated")
		return report, nil
	case "common_text.update":
		item, found, err := commontextstore.Get(ctx, op.ID)
		if err != nil {
			return report, err
		}
		if !found {
			return report, fmt.Errorf("common text not found: %q", op.ID)
		}
		if err := validateCommonTextPrecondition(op, item); err != nil {
			return report, err
		}
		if !operationHasPrecondition(op) {
			report.Messages = append(report.Messages, "warning: real apply requires expectedHash or expectedUpdatedAt")
		}
		nextItem := nextCommonTextState(item, op)
		if err := validateCommonTextNextState(nextItem); err != nil {
			return report, err
		}
		report.Target = item.Id
		report.Changes = commonTextChanges(item, nextItem)
		report.Changed = len(report.Changes) > 0
		if report.Changed {
			report.AffectedCount = 1
		}
		report.Messages = append(report.Messages, "common text update validated")
		return report, nil
	case "tag.rename":
		return previewRenameTag(ctx, report, op)
	case "session_title.update":
		return previewSessionTitle(ctx, report, op)
	case "session_prop.update":
		return previewSessionProps(ctx, report, op)
	default:
		return report, fmt.Errorf("unsupported operation %q", op.Type)
	}
}

// loadSessionForControl resolves a session for the agent-control write
// operations. It uses the meta-write resolver (primary-key SQLite hit first) so
// a session whose file is still being appended does not fall back to a scan.
func loadSessionForControl(ctx context.Context, identifier string) (aisessions.SessionSummary, error) {
	manager := aisessions.NewManager("", nil)
	return manager.Summary(ctx, identifier, false)
}

func previewSessionTitle(ctx context.Context, report OperationReport, op PatchOperation) (OperationReport, error) {
	summary, err := loadSessionForControl(ctx, op.SessionKey)
	if err != nil {
		return report, err
	}
	if err := validateSessionPrecondition(op, summary); err != nil {
		return report, err
	}
	if !operationHasPrecondition(op) {
		report.Messages = append(report.Messages, "warning: real apply requires expectedHash or expectedUpdatedAt")
	}
	report.Target = summary.Key
	nextTitle := strings.TrimSpace(*op.Title)
	if summary.TitleSource == aisessions.TitleSourceUser && !op.Force {
		// Title contract: "user" is never overwritten by an agent channel.
		report.Messages = append(report.Messages,
			fmt.Sprintf("conflict: existing title %q is user-authored; pass \"force\": true to overwrite", summary.Title))
		report.Changes = buildChanges([]ChangeReport{
			{Field: "title", Before: summary.Title, After: summary.Title},
			{Field: "titleSource", Before: summary.TitleSource, After: summary.TitleSource},
		})
		return report, nil
	}
	report.Changes = buildChanges([]ChangeReport{
		{Field: "title", Before: summary.Title, After: nextTitle},
		{Field: "titleSource", Before: summary.TitleSource, After: aisessions.TitleSourceAI},
	})
	report.Changed = summary.Title != nextTitle || summary.TitleSource != aisessions.TitleSourceAI
	if report.Changed {
		report.AffectedCount = 1
	}
	report.Messages = append(report.Messages, "session title validated")
	return report, nil
}

func applySessionTitle(ctx context.Context, report OperationReport, op PatchOperation) (OperationReport, error) {
	summary, err := loadSessionForControl(ctx, op.SessionKey)
	if err != nil {
		return report, err
	}
	// Precondition already validated by ApplyPatch against the pre-patch state.
	manager := aisessions.NewManager("", nil)
	updated, err := manager.SetAITitle(ctx, summary.Key, *op.Title, op.Force)
	if errors.Is(err, aisessions.ErrTitleProtected) {
		return report, fmt.Errorf("session %q title conflict: %w (re-run with force to overwrite)", summary.Key, err)
	}
	if err != nil {
		return report, err
	}
	report.Target = updated.Key
	report.Changes = buildChanges([]ChangeReport{
		{Field: "title", Before: summary.Title, After: updated.Title},
		{Field: "titleSource", Before: summary.TitleSource, After: updated.TitleSource},
	})
	report.Changed = summary.Title != updated.Title || summary.TitleSource != updated.TitleSource
	if report.Changed {
		report.AffectedCount = 1
	}
	return report, nil
}

// existingPropsFor loads the current custom-property layer for a session key.
func existingPropsFor(ctx context.Context, key string) (map[string]aisessions.PropertyCell, error) {
	manager := aisessions.NewManager("", nil)
	summary, err := manager.Summary(ctx, key, false)
	if err != nil {
		return nil, err
	}
	return summary.Props, nil
}

func previewSessionProps(ctx context.Context, report OperationReport, op PatchOperation) (OperationReport, error) {
	if err := validatePropScopes(op); err != nil {
		return report, err
	}
	if err := validatePropAddOptions(op); err != nil {
		return report, err
	}
	summary, err := loadSessionForControl(ctx, op.SessionKey)
	if err != nil {
		return report, err
	}
	if err := validateSessionPrecondition(op, summary); err != nil {
		return report, err
	}
	if !operationHasPrecondition(op) {
		report.Messages = append(report.Messages, "warning: real apply requires expectedHash or expectedUpdatedAt")
	}
	report.Target = summary.Key
	changes, skipped := sessionPropChanges(summary.Props, op)
	optionChanges, optionMessages := propOptionPreview(op)
	report.Changes = append(changes, optionChanges...)
	report.Skipped = skipped
	report.Changed = len(report.Changes) > 0
	if report.Changed {
		report.AffectedCount = 1
	}
	report.Messages = append(report.Messages, "session properties validated")
	report.Messages = append(report.Messages, propScopeMessages(op)...)
	report.Messages = append(report.Messages, optionMessages...)
	return report, nil
}

func applySessionProps(ctx context.Context, report OperationReport, op PatchOperation) (OperationReport, error) {
	if err := validatePropScopes(op); err != nil {
		return report, err
	}
	if err := validatePropAddOptions(op); err != nil {
		return report, err
	}
	summary, err := loadSessionForControl(ctx, op.SessionKey)
	if err != nil {
		return report, err
	}
	// Precondition already validated by ApplyPatch against the pre-patch state.
	suggestions, skipped := sessionPropSuggestions(summary.Props, op)
	manager := aisessions.NewManager("", nil)
	updated, appliedSkipped, err := manager.ApplyAIProperties(ctx, summary.Key, suggestions, op.Force)
	if err != nil {
		return report, err
	}
	report.Target = updated.Key
	report.Skipped = append(skipped, appliedSkipped...)
	report.Changes = sessionPropDiff(summary.Props, updated.Props)
	report.Changed = len(report.Changes) > 0
	if report.Changed {
		report.AffectedCount = 1
	}
	return report, nil
}

// validatePropScopes rejects unknown scope values instead of silently
// degrading them to "session" (the caller's intent must be explicit).
func validatePropScopes(op PatchOperation) error {
	keys := make([]string, 0, len(op.Props))
	for key := range op.Props {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		scope := op.Props[key].Scope
		if !ValidPropertyScope(scope) {
			return fmt.Errorf("invalid scope %q for property %q: expected session, agent or all", scope, key)
		}
	}
	return nil
}

// validAddOptionPropertyType reports whether a property type carries an option
// list that --prop-add-option may extend.
func validAddOptionPropertyType(propType string) bool {
	switch strings.ToLower(strings.TrimSpace(propType)) {
	case "select", "multi_select":
		return true
	}
	return false
}

// validatePropAddOptions rejects option appends for unsupported property types
// and for blank option values before anything is written. It deliberately does
// not require the written value to be one of the options: that stays a UI
// concern and the value/option semantics stay independent.
func validatePropAddOptions(op PatchOperation) error {
	keys := make([]string, 0, len(op.Props))
	for key := range op.Props {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		prop := op.Props[key]
		if len(prop.AddOptions) == 0 {
			continue
		}
		if !validAddOptionPropertyType(prop.Type) {
			return fmt.Errorf("property %q of type %q cannot add options: expected select or multi_select", key, prop.Type)
		}
		for _, opt := range prop.AddOptions {
			if strings.TrimSpace(opt) == "" {
				return fmt.Errorf("property %q has an empty option value", key)
			}
		}
	}
	return nil
}

// currentSchemaDef finds a definition by key (case-insensitive) in the global
// settings schema. A nil result means the command layer would create the
// definition from scratch.
func currentSchemaDef(key string) (wconfig.AgentPropertyDefType, bool) {
	defs := wconfig.ReadFullConfig().Settings.AgentPropertySchema
	for _, def := range defs {
		if strings.EqualFold(strings.TrimSpace(def.Key), strings.TrimSpace(key)) {
			return def, true
		}
	}
	return wconfig.AgentPropertyDefType{}, false
}

// propOptionPreview reports the option appends for the dry-run reader: one
// change per property whose option list actually gains values, plus a message
// per property. The schema write itself happens in the command layer after a
// real apply, so the preview reads the current settings schema.
func propOptionPreview(op PatchOperation) ([]ChangeReport, []string) {
	keys := make([]string, 0, len(op.Props))
	for key := range op.Props {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	var candidates []ChangeReport
	var messages []string
	for _, key := range keys {
		prop := op.Props[key]
		if len(prop.AddOptions) == 0 {
			continue
		}
		before := []string{}
		if def, found := currentSchemaDef(key); found && len(def.Options) > 0 {
			before = def.Options
		}
		after := MergePropertyOptions(before, prop.AddOptions)
		changes := buildChanges([]ChangeReport{{Field: "prop:" + key + ".options", Before: before, After: after}})
		if len(changes) == 0 {
			messages = append(messages, key+": options already present, nothing to append")
			continue
		}
		candidates = append(candidates, changes...)
		added := mergedOptionDelta(before, after)
		messages = append(messages, fmt.Sprintf("%s: option(s) %s appended to the property definition on real apply", key, "["+strings.Join(added, ", ")+"]"))
	}
	return candidates, messages
}

// mergedOptionDelta returns the values that appeared in after but not before.
func mergedOptionDelta(before []string, after []string) []string {
	seen := make(map[string]bool, len(before))
	for _, opt := range before {
		seen[strings.ToLower(strings.TrimSpace(opt))] = true
	}
	var delta []string
	for _, opt := range after {
		if !seen[strings.ToLower(strings.TrimSpace(opt))] {
			delta = append(delta, opt)
		}
	}
	return delta
}

// propScopeMessages tells the dry-run reader which properties will touch the
// global schema (the command layer performs that write after a successful apply).
func propScopeMessages(op PatchOperation) []string {
	keys := make([]string, 0, len(op.Props))
	for key := range op.Props {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	var messages []string
	for _, key := range keys {
		scope := strings.ToLower(strings.TrimSpace(op.Props[key].Scope))
		switch scope {
		case "agent":
			messages = append(messages, key+": scope agent -> agent:propertyschema will be updated (all sessions of this agent)")
		case "all":
			messages = append(messages, key+": scope all -> agent:propertyschema will be updated (global template)")
		}
	}
	return messages
}

// sessionPropSuggestions splits an operation into AI-writable suggestions and
// the keys that must be skipped (built-in/reserved keys we refuse outright).
func sessionPropSuggestions(existing map[string]aisessions.PropertyCell, op PatchOperation) ([]aisessions.PropertySuggestion, []string) {
	suggestions := make([]aisessions.PropertySuggestion, 0, len(op.Props))
	var skipped []string
	keys := make([]string, 0, len(op.Props))
	for key := range op.Props {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		prop := op.Props[key]
		if isReservedSessionPropKey(key) {
			skipped = append(skipped, key+": built-in property")
			continue
		}
		if prop.IfAbsent {
			if _, exists := existing[key]; exists {
				// The slot already holds a value (any source): idempotent no-op.
				skipped = append(skipped, key+": exists (--if-absent)")
				continue
			}
		}
		suggestions = append(suggestions, aisessions.PropertySuggestion{
			Key:   key,
			Name:  prop.Name,
			Type:  strings.TrimSpace(prop.Type),
			Value: prop.Value,
		})
	}
	return suggestions, skipped
}

// isReservedSessionPropKey mirrors the built-in keys the UI maps virtually.
// Custom properties must never shadow them.
func isReservedSessionPropKey(key string) bool {
	normalized := strings.ToLower(strings.TrimSpace(key))
	switch normalized {
	case "note", "tags", "starred", "title_source", "title", "created_at", "updated_at":
		return true
	}
	return false
}

func sessionPropChanges(existing map[string]aisessions.PropertyCell, op PatchOperation) ([]ChangeReport, []string) {
	suggestions, skipped := sessionPropSuggestions(existing, op)
	changes := make([]ChangeReport, 0, len(suggestions))
	for _, suggestion := range suggestions {
		before := ""
		if cell, ok := existing[suggestion.Key]; ok {
			before = fmt.Sprintf("%v", cell.Value)
			if !op.Force && cell.Source == aisessions.PropertySourceUser {
				skipped = append(skipped, suggestion.Key+": user-authored value")
				changes = append(changes, ChangeReport{Field: "prop:" + suggestion.Key, Before: before, After: before})
				continue
			}
		}
		changes = append(changes, ChangeReport{
			Field:  "prop:" + suggestion.Key,
			Before: before,
			After:  fmt.Sprintf("%v", suggestion.Value),
		})
	}
	return changes, skipped
}

// sessionPropDiff reports only properties whose value or source actually moved,
// so a skipped user value cannot masquerade as a change.
func sessionPropDiff(before, after map[string]aisessions.PropertyCell) []ChangeReport {
	var changes []ChangeReport
	keys := make([]string, 0, len(after))
	for key := range after {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		beforeCell, hadBefore := before[key]
		beforeValue := ""
		beforeSource := ""
		if hadBefore {
			beforeValue = fmt.Sprintf("%v", beforeCell.Value)
			beforeSource = beforeCell.Source
		}
		afterValue := fmt.Sprintf("%v", after[key].Value)
		if hadBefore && beforeValue == afterValue && beforeSource == after[key].Source {
			continue
		}
		changes = append(changes, ChangeReport{Field: "prop:" + key, Before: beforeValue, After: afterValue})
	}
	return changes
}

func previewRenameTag(ctx context.Context, report OperationReport, op PatchOperation) (OperationReport, error) {
	domain := normalizeDomain(op.Domain)
	report.Domain = domain
	count := 0
	if domain == "session" || domain == "all" {
		tags, err := aisessions.NewManager("", nil).ListTags(ctx, aisessions.ListOptions{})
		if err != nil {
			return report, err
		}
		from := aisessions.NormalizeSessionTags([]string{op.From})
		if len(from) == 0 {
			return report, fmt.Errorf("source tag is required")
		}
		for _, tag := range tags {
			if tag.Tag == from[0] {
				count += tag.Count
			}
		}
	}
	if domain == "common_text" || domain == "all" {
		tags, err := commontextstore.ListTags(ctx, commontextstore.ListOptions{})
		if err != nil {
			return report, err
		}
		for _, tag := range tags {
			if strings.EqualFold(tag.Tag, op.From) {
				count += tag.Count
			}
		}
	}
	report.Changed = count > 0
	report.AffectedCount = count
	report.Changes = buildChanges([]ChangeReport{
		{Field: "domain", Before: "", After: domain},
		{Field: "tag", Before: op.From, After: op.To},
	})
	report.Messages = append(report.Messages, "tag rename validated")
	return report, nil
}

// applyOperationFn is the apply entry point; tests swap it to force a mid-patch
// failure and exercise the rollback path.
var applyOperationFn = applyOperation

func applyOperation(ctx context.Context, idx int, op PatchOperation) (OperationReport, error) {
	report := operationReport(idx, op)
	switch op.Type {
	case "session_note.update":
		manager := aisessions.NewManager("", nil)
		summary, err := manager.Summary(ctx, op.SessionKey, false)
		if err != nil {
			return report, err
		}
		// No precondition re-check here: ApplyPatch validates every operation's
		// precondition against the pre-patch state before applying anything. In a
		// multi-operation patch (note+tags, then title, then props) re-validating
		// here would compare the agent's hash against state already mutated by the
		// earlier operations in the same patch and always conflict.
		nextNote, nextTags := nextSessionState(summary, op)
		updated, err := manager.NoteAndTags(ctx, summary.Key, nextNote, nextTags)
		if err != nil {
			return report, err
		}
		report.Target = updated.Key
		report.Changes = buildChanges([]ChangeReport{
			{Field: "note", Before: summary.Note, After: updated.Note},
			{Field: "tags", Before: aisessions.NormalizeSessionTags(summary.Tags), After: aisessions.NormalizeSessionTags(updated.Tags)},
		})
		report.Changed = len(report.Changes) > 0
		if report.Changed {
			report.AffectedCount = 1
		}
		return report, nil
	case "common_text.update":
		setTags := op.Tags != nil
		var tags []string
		var current commontextstore.Item
		var haveCurrent bool
		if op.Tags != nil {
			item, found, err := commontextstore.Get(ctx, op.ID)
			if err != nil {
				return report, err
			}
			if !found {
				return report, fmt.Errorf("common text not found: %q", op.ID)
			}
			if err := validateCommonTextPrecondition(op, item); err != nil {
				return report, err
			}
			current = item
			haveCurrent = true
			tags = applyCommonTextTagPatch(current.Tags, op.Tags)
		} else if op.ExpectedHash != "" || op.ExpectedUpdatedAt != 0 {
			item, found, err := commontextstore.Get(ctx, op.ID)
			if err != nil {
				return report, err
			}
			if !found {
				return report, fmt.Errorf("common text not found: %q", op.ID)
			}
			if err := validateCommonTextPrecondition(op, item); err != nil {
				return report, err
			}
			current = item
			haveCurrent = true
		}
		if !haveCurrent {
			item, found, err := commontextstore.Get(ctx, op.ID)
			if err != nil {
				return report, err
			}
			if !found {
				return report, fmt.Errorf("common text not found: %q", op.ID)
			}
			current = item
		}
		item, err := commontextstore.Update(ctx, commontextstore.UpdateRequest{
			ID:      op.ID,
			Title:   op.Title,
			Text:    op.Text,
			Content: op.Content,
			Tags:    tags,
			SetTags: setTags,
		})
		if err != nil {
			return report, err
		}
		report.Target = item.Id
		report.Changes = commonTextChanges(current, item)
		report.Changed = len(report.Changes) > 0
		if report.Changed {
			report.AffectedCount = 1
		}
		return report, nil
	case "tag.rename":
		return applyRenameTag(ctx, report, op)
	case "session_title.update":
		return applySessionTitle(ctx, report, op)
	case "session_prop.update":
		return applySessionProps(ctx, report, op)
	default:
		return report, fmt.Errorf("unsupported operation %q", op.Type)
	}
}

func applyRenameTag(ctx context.Context, report OperationReport, op PatchOperation) (OperationReport, error) {
	domain := normalizeDomain(op.Domain)
	report.Domain = domain
	count := 0
	if domain == "session" || domain == "all" {
		sessionCount, err := aisessions.NewManager("", nil).RenameTag(ctx, op.From, op.To)
		if err != nil {
			return report, err
		}
		count += sessionCount
	}
	if domain == "common_text" || domain == "all" {
		commonTextCount, err := commontextstore.RenameTag(ctx, op.From, op.To)
		if err != nil {
			return report, err
		}
		count += commonTextCount
	}
	report.Changed = count > 0
	report.AffectedCount = count
	report.Changes = buildChanges([]ChangeReport{
		{Field: "domain", Before: "", After: domain},
		{Field: "tag", Before: op.From, After: op.To},
	})
	return report, nil
}

func validateSessionPrecondition(op PatchOperation, summary aisessions.SessionSummary) error {
	if op.ExpectedUpdatedAt != 0 && summary.UpdatedAt != 0 && summary.UpdatedAt != op.ExpectedUpdatedAt {
		return fmt.Errorf("session %q updatedAt mismatch: expected %d got %d", summary.Key, op.ExpectedUpdatedAt, summary.UpdatedAt)
	}
	if strings.TrimSpace(op.ExpectedHash) != "" {
		actual := HashSession(summary)
		if !strings.EqualFold(strings.TrimSpace(op.ExpectedHash), actual) {
			return fmt.Errorf("session %q hash mismatch: expected %s got %s", summary.Key, op.ExpectedHash, actual)
		}
	}
	return nil
}

func validateCommonTextPrecondition(op PatchOperation, item commontextstore.Item) error {
	if op.ExpectedUpdatedAt != 0 && int64(item.UpdatedAt) != op.ExpectedUpdatedAt {
		return fmt.Errorf("common text %q updatedAt mismatch: expected %d got %d", item.Id, op.ExpectedUpdatedAt, int64(item.UpdatedAt))
	}
	if strings.TrimSpace(op.ExpectedHash) != "" {
		actual := HashCommonText(item)
		if !strings.EqualFold(strings.TrimSpace(op.ExpectedHash), actual) {
			return fmt.Errorf("common text %q hash mismatch: expected %s got %s", item.Id, op.ExpectedHash, actual)
		}
	}
	return nil
}

func operationReport(idx int, op PatchOperation) OperationReport {
	return OperationReport{
		Index:  idx,
		Type:   op.Type,
		Domain: normalizeDomain(op.Domain),
	}
}

func nextSessionState(summary aisessions.SessionSummary, op PatchOperation) (string, []string) {
	nextNote := summary.Note
	if op.Note != nil {
		nextNote = *op.Note
	}
	cleanNote, extractedTags := aisessions.ExtractSessionTagsFromNote(nextNote)
	nextTags := applySessionTagPatch(summary.Tags, op.Tags)
	nextTags = aisessions.MergeSessionTags(nextTags, extractedTags)
	return cleanNote, nextTags
}

func nextCommonTextState(item commontextstore.Item, op PatchOperation) commontextstore.Item {
	next := item
	if op.Title != nil {
		next.Title = normalizeCommonTextTitleForPatch(*op.Title, next.Text)
	}
	if op.Text != nil {
		next.Text = *op.Text
		if op.Title == nil {
			next.Title = normalizeCommonTextTitleForPatch(next.Title, next.Text)
		}
	}
	if op.Content != nil {
		next.Text = *op.Content
		if op.Title == nil {
			next.Title = normalizeCommonTextTitleForPatch(next.Title, next.Text)
		}
	}
	if op.Tags != nil {
		next.Tags = applyCommonTextTagPatch(next.Tags, op.Tags)
	}
	return next
}

func commonTextChanges(before commontextstore.Item, after commontextstore.Item) []ChangeReport {
	return buildChanges([]ChangeReport{
		{Field: "title", Before: before.Title, After: after.Title},
		{Field: "text", Before: before.Text, After: after.Text},
		{Field: "tags", Before: normalizeCommonTextTagsForPatch(before.Tags), After: normalizeCommonTextTagsForPatch(after.Tags)},
	})
}

func buildChanges(candidates []ChangeReport) []ChangeReport {
	var changes []ChangeReport
	for _, change := range candidates {
		if reflect.DeepEqual(change.Before, change.After) {
			continue
		}
		changes = append(changes, change)
	}
	return changes
}

func applySessionTagPatch(existing []string, patch *TagPatch) []string {
	if patch == nil {
		return aisessions.NormalizeSessionTags(existing)
	}
	if patch.hasSet || len(patch.Set) > 0 {
		return aisessions.NormalizeSessionTags(patch.Set)
	}
	next := aisessions.MergeSessionTags(existing, patch.Add)
	if len(patch.Remove) == 0 {
		return next
	}
	remove := make(map[string]bool)
	for _, tag := range aisessions.NormalizeSessionTags(patch.Remove) {
		remove[tag] = true
	}
	var filtered []string
	for _, tag := range next {
		if !remove[tag] {
			filtered = append(filtered, tag)
		}
	}
	return filtered
}

func applyCommonTextTagPatch(existing []string, patch *TagPatch) []string {
	if patch == nil {
		return normalizeCommonTextTagsForPatch(existing)
	}
	if patch.hasSet || len(patch.Set) > 0 {
		return normalizeCommonTextTagsForPatch(patch.Set)
	}
	next := append([]string(nil), existing...)
	next = append(next, patch.Add...)
	if len(patch.Remove) == 0 {
		return next
	}
	remove := make(map[string]bool)
	for _, tag := range patch.Remove {
		remove[strings.ToLower(strings.TrimSpace(tag))] = true
	}
	var filtered []string
	for _, tag := range next {
		if !remove[strings.ToLower(strings.TrimSpace(tag))] {
			filtered = append(filtered, tag)
		}
	}
	return normalizeCommonTextTagsForPatch(filtered)
}

func normalizeCommonTextTitleForPatch(title string, text string) string {
	normalizedTitle := strings.TrimSpace(title)
	if normalizedTitle != "" {
		return normalizedTitle
	}
	for _, line := range strings.Split(text, "\n") {
		trimmedLine := strings.TrimSpace(line)
		if trimmedLine == "" {
			continue
		}
		runes := []rune(trimmedLine)
		if len(runes) <= 48 {
			return trimmedLine
		}
		return string(runes[:45]) + "..."
	}
	return "Untitled text"
}

func validateCommonTextNextState(item commontextstore.Item) error {
	if strings.TrimSpace(item.Text) == "" {
		return fmt.Errorf("common text content cannot be empty")
	}
	return nil
}

func normalizeCommonTextTagsForPatch(tags []string) []string {
	seen := make(map[string]struct{}, len(tags))
	var normalized []string
	for _, tag := range tags {
		tag = strings.TrimSpace(tag)
		if tag == "" {
			continue
		}
		key := strings.ToLower(tag)
		if _, found := seen[key]; found {
			continue
		}
		seen[key] = struct{}{}
		normalized = append(normalized, tag)
	}
	return normalized
}

// createBackupsForPatch writes the undo material a patch needs. It prefers a
// row-scoped snapshot (cheap, precise restore) and falls back to the whole
// database VACUUM INTO copy when the blast radius is large or when
// BackupModeEnv forces it.
func createBackupsForPatch(ctx context.Context, patch Patch, previews []OperationReport) ([]BackupManifest, error) {
	needsSession, needsCommonText := patchDomains(patch)
	scope := collectPatchScope(patch, previews)
	var backups []BackupManifest
	if needsSession {
		dbPath := aisessions.DefaultSQLiteIndexPath()
		backup, err := createScopedSessionBackup(ctx, dbPath, scope)
		if err != nil {
			return backups, err
		}
		backups = append(backups, backup)
	}
	if needsCommonText {
		if err := EnsureCommonTextRuntime(); err != nil {
			return backups, err
		}
		dbPath := commonTextSQLitePath()
		backup, err := createScopedCommonTextBackup(ctx, dbPath, scope)
		if err != nil {
			return backups, err
		}
		backups = append(backups, backup)
	}
	return backups, nil
}

// patchBackupScope is what one patch can touch, in the terms a row-scoped
// snapshot needs: explicit row keys plus the from-tag of a rename (whose
// affected keys are only known after querying).
//
// Keys are canonical (summary.Key / item.Id), not the caller's identifier: the
// preview pass resolves identifiers and hands the resolved target back.
type patchBackupScope struct {
	SessionKeys         []string
	SessionRenameTag    string
	CommonTextIDs       []string
	CommonTextRenameTag string
}

func collectPatchScope(patch Patch, previews []OperationReport) patchBackupScope {
	var scope patchBackupScope
	sessionKeys := make(map[string]struct{})
	commonTextIDs := make(map[string]struct{})
	addSessionKey := func(key string) {
		key = strings.TrimSpace(key)
		if key != "" {
			sessionKeys[key] = struct{}{}
		}
	}
	addCommonTextID := func(id string) {
		id = strings.TrimSpace(id)
		if id != "" {
			commonTextIDs[id] = struct{}{}
		}
	}
	for idx, op := range patch.Operations {
		target := ""
		if idx < len(previews) {
			target = strings.TrimSpace(previews[idx].Target)
		}
		switch op.Type {
		case "session_note.update", "session_title.update", "session_prop.update":
			if target == "" {
				target = op.SessionKey
			}
			addSessionKey(target)
		case "common_text.update":
			if target == "" {
				target = op.ID
			}
			addCommonTextID(target)
		case "tag.rename":
			from := strings.TrimSpace(op.From)
			switch normalizeDomain(op.Domain) {
			case "session":
				scope.SessionRenameTag = from
			case "common_text":
				scope.CommonTextRenameTag = from
			case "all":
				scope.SessionRenameTag = from
				scope.CommonTextRenameTag = from
			}
		}
	}
	scope.SessionKeys = sortedSetKeys(sessionKeys)
	scope.CommonTextIDs = sortedSetKeys(commonTextIDs)
	return scope
}

func sortedSetKeys(set map[string]struct{}) []string {
	out := make([]string, 0, len(set))
	for key := range set {
		out = append(out, key)
	}
	sort.Strings(out)
	return out
}

func backupModeAllowsScoped() bool {
	return !strings.EqualFold(strings.TrimSpace(os.Getenv(BackupModeEnv)), "full")
}

// createScopedSessionBackup snapshots only the ai_session_* rows this patch can
// write. Returns a whole-database backup when the scope is too large to be worth
// scoping.
func createScopedSessionBackup(ctx context.Context, dbPath string, scope patchBackupScope) (BackupManifest, error) {
	if !backupModeAllowsScoped() {
		return backupSQLite(ctx, "sessions", dbPath, "agent-data-patch")
	}
	keys := append([]string(nil), scope.SessionKeys...)
	if scope.SessionRenameTag != "" {
		tagKeys, err := sessionKeysWithTag(ctx, dbPath, scope.SessionRenameTag)
		if err != nil {
			return BackupManifest{}, err
		}
		keys = append(keys, tagKeys...)
	}
	keys = dedupeStrings(keys)
	if len(keys) == 0 {
		// Nothing enumerable: the patch cannot touch a session row, but stay safe
		// and keep the old behaviour rather than arm nothing.
		return backupSQLite(ctx, "sessions", dbPath, "agent-data-patch")
	}
	if len(keys) > scopedBackupRowLimit {
		return backupSQLite(ctx, "sessions", dbPath, "agent-data-patch")
	}
	tables := []scopedTable{
		{Name: "ai_session_meta", KeyColumn: "session_key"},
		{Name: "ai_session_tags", KeyColumn: "session_key"},
		{Name: "ai_session_props", KeyColumn: "session_key"},
	}
	return createScopedBackupFile(ctx, "sessions", dbPath, tables, keys)
}

func createScopedCommonTextBackup(ctx context.Context, dbPath string, scope patchBackupScope) (BackupManifest, error) {
	if !backupModeAllowsScoped() {
		return backupSQLite(ctx, "common_text", dbPath, "agent-data-patch")
	}
	ids := append([]string(nil), scope.CommonTextIDs...)
	if scope.CommonTextRenameTag != "" {
		tagIDs, err := commonTextIDsWithTag(ctx, dbPath, scope.CommonTextRenameTag)
		if err != nil {
			return BackupManifest{}, err
		}
		ids = append(ids, tagIDs...)
	}
	ids = dedupeStrings(ids)
	if len(ids) == 0 {
		return backupSQLite(ctx, "common_text", dbPath, "agent-data-patch")
	}
	if len(ids) > scopedBackupRowLimit {
		return backupSQLite(ctx, "common_text", dbPath, "agent-data-patch")
	}
	tables := []scopedTable{{Name: "db_common_text", KeyColumn: "id"}}
	return createScopedBackupFile(ctx, "common_text", dbPath, tables, ids)
}

type scopedTable struct {
	Name      string
	KeyColumn string
}

// createScopedBackupFile copies the given rows out of dbPath into a small
// standalone sqlite file next to the other backups. The main database is opened
// read-only: this function never writes to it.
func createScopedBackupFile(ctx context.Context, backupType string, dbPath string, tables []scopedTable, keys []string) (BackupManifest, error) {
	if strings.TrimSpace(dbPath) == "" {
		return BackupManifest{}, fmt.Errorf("%s sqlite path is empty", backupType)
	}
	if _, err := os.Stat(dbPath); err != nil {
		return BackupManifest{}, err
	}
	now := time.Now()
	backupDir := filepath.Join(filepath.Dir(dbPath), "backups")
	if err := os.MkdirAll(backupDir, 0o700); err != nil {
		return BackupManifest{}, err
	}
	id := fmt.Sprintf("%s-%s-%s.rows", backupType, now.Format("20060102-150405"), shortHash(fmt.Sprintf("%s:%d", dbPath, now.UnixNano())))
	backupPath := filepath.Join(backupDir, id+".sqlite")

	db, err := sqlx.Open("sqlite3", fmt.Sprintf("file:%s?mode=ro&_busy_timeout=5000", dbPath))
	if err != nil {
		return BackupManifest{}, err
	}
	defer db.Close()
	db.DB.SetMaxOpenConns(1)
	if _, err := db.ExecContext(ctx, `ATTACH DATABASE ? AS bak`, backupPath); err != nil {
		return BackupManifest{}, err
	}
	committed := false
	defer func() {
		if !committed {
			_ = os.Remove(backupPath)
		}
	}()
	tx, err := db.BeginTxx(ctx, nil)
	if err != nil {
		return BackupManifest{}, err
	}
	defer func() {
		_ = tx.Rollback()
	}()
	for _, table := range tables {
		// Always create the table, even for an empty key set, so the restore side
		// can unconditionally SELECT from it.
		createQuery := fmt.Sprintf(`CREATE TABLE bak.%s AS SELECT * FROM main.%s WHERE 0`, table.Name, table.Name)
		if _, err := tx.ExecContext(ctx, createQuery); err != nil {
			return BackupManifest{}, fmt.Errorf("scoped backup of %s failed: %w", table.Name, err)
		}
		for _, chunk := range chunkStrings(keys, scopedSQLChunkSize) {
			insertQuery := fmt.Sprintf(`INSERT INTO bak.%s SELECT * FROM main.%s WHERE %s IN (%s)`,
				table.Name, table.Name, table.KeyColumn, placeholders(len(chunk)))
			if _, err := tx.ExecContext(ctx, insertQuery, anyStrings(chunk)...); err != nil {
				return BackupManifest{}, fmt.Errorf("scoped backup of %s failed: %w", table.Name, err)
			}
		}
	}
	if err := tx.Commit(); err != nil {
		return BackupManifest{}, err
	}
	committed = true
	if _, err := db.ExecContext(ctx, `DETACH DATABASE bak`); err != nil {
		// The file is already complete; a failed detach only leaks the handle
		// until the connection closes.
		_ = err
	}
	backupInfo, err := os.Stat(backupPath)
	if err != nil {
		return BackupManifest{}, err
	}
	backup := BackupManifest{
		ID:         id,
		Type:       backupType,
		Reason:     "agent-data-patch",
		Path:       backupPath,
		Kind:       BackupKindRows,
		CreatedAt:  now.UnixMilli(),
		Size:       backupInfo.Size(),
		Prunable:   true,
		AppVersion: wavebase.WaveVersion,
	}
	if err := appendBackupManifest(backupDir, backup); err != nil {
		return BackupManifest{}, err
	}
	return backup, nil
}

// sessionKeysWithTag lists the sessions currently carrying tag.
func sessionKeysWithTag(ctx context.Context, dbPath string, tag string) ([]string, error) {
	if strings.TrimSpace(dbPath) == "" {
		return nil, fmt.Errorf("sessions sqlite path is empty")
	}
	db, err := sqlx.Open("sqlite3", fmt.Sprintf("file:%s?mode=ro&_busy_timeout=5000", dbPath))
	if err != nil {
		return nil, err
	}
	defer db.Close()
	db.DB.SetMaxOpenConns(1)
	var keys []string
	if err := db.SelectContext(ctx, &keys, `SELECT DISTINCT session_key FROM ai_session_tags WHERE tag = ?`, tag); err != nil {
		return nil, err
	}
	return keys, nil
}

// commonTextIDsWithTag lists the common-text entries carrying tag. The tags
// column is JSON, so the match happens in Go over what is a small table.
func commonTextIDsWithTag(ctx context.Context, dbPath string, tag string) ([]string, error) {
	if strings.TrimSpace(dbPath) == "" {
		return nil, fmt.Errorf("common text sqlite path is empty")
	}
	db, err := sqlx.Open("sqlite3", fmt.Sprintf("file:%s?mode=ro&_busy_timeout=5000", dbPath))
	if err != nil {
		return nil, err
	}
	defer db.Close()
	db.DB.SetMaxOpenConns(1)
	var rows []struct {
		ID   string `db:"id"`
		Tags string `db:"tags"`
	}
	if err := db.SelectContext(ctx, &rows, `SELECT id, tags FROM db_common_text`); err != nil {
		return nil, err
	}
	target := strings.ToLower(strings.TrimSpace(tag))
	var ids []string
	for _, row := range rows {
		var tags []string
		if err := json.Unmarshal([]byte(row.Tags), &tags); err != nil {
			continue
		}
		for _, itemTag := range tags {
			if strings.ToLower(strings.TrimSpace(itemTag)) == target {
				ids = append(ids, row.ID)
				break
			}
		}
	}
	return ids, nil
}

// scopedSQLChunkSize bounds how many keys go into one IN (...) list, so we stay
// well under SQLite's bound-parameter limit on every build.
const scopedSQLChunkSize = 500

func placeholders(count int) string {
	if count <= 0 {
		return ""
	}
	return strings.TrimSuffix(strings.Repeat("?,", count), ",")
}

func anyStrings(values []string) []any {
	args := make([]any, len(values))
	for idx, value := range values {
		args[idx] = value
	}
	return args
}

func chunkStrings(values []string, size int) [][]string {
	if size <= 0 {
		size = scopedSQLChunkSize
	}
	var chunks [][]string
	for start := 0; start < len(values); start += size {
		end := start + size
		if end > len(values) {
			end = len(values)
		}
		chunks = append(chunks, values[start:end])
	}
	return chunks
}

func dedupeStrings(values []string) []string {
	seen := make(map[string]struct{}, len(values))
	out := make([]string, 0, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		if _, found := seen[value]; found {
			continue
		}
		seen[value] = struct{}{}
		out = append(out, value)
	}
	sort.Strings(out)
	return out
}

func patchDomains(patch Patch) (bool, bool) {
	var needsSession bool
	var needsCommonText bool
	for _, op := range patch.Operations {
		switch op.Type {
		case "session_note.update":
			needsSession = true
		case "common_text.update":
			needsCommonText = true
		case "tag.rename":
			switch normalizeDomain(op.Domain) {
			case "session":
				needsSession = true
			case "common_text":
				needsCommonText = true
			case "all":
				needsSession = true
				needsCommonText = true
			}
		}
	}
	return needsSession, needsCommonText
}

func backupSQLite(ctx context.Context, backupType string, dbPath string, reason string) (BackupManifest, error) {
	if strings.TrimSpace(dbPath) == "" {
		return BackupManifest{}, fmt.Errorf("%s sqlite path is empty", backupType)
	}
	if _, err := os.Stat(dbPath); err != nil {
		return BackupManifest{}, err
	}
	now := time.Now()
	backupDir := filepath.Join(filepath.Dir(dbPath), "backups")
	if err := os.MkdirAll(backupDir, 0o700); err != nil {
		return BackupManifest{}, err
	}
	id := fmt.Sprintf("%s-%s-%s", backupType, now.Format("20060102-150405"), shortHash(fmt.Sprintf("%s:%d", dbPath, now.UnixNano())))
	backupPath := filepath.Join(backupDir, id+".sqlite")
	db, err := sqlx.Open("sqlite3", fmt.Sprintf("file:%s?mode=ro&_busy_timeout=5000", dbPath))
	if err != nil {
		return BackupManifest{}, err
	}
	defer db.Close()
	if _, err := db.ExecContext(ctx, `VACUUM INTO ?`, backupPath); err != nil {
		return BackupManifest{}, err
	}
	backupInfo, err := os.Stat(backupPath)
	if err != nil {
		return BackupManifest{}, err
	}
	backup := BackupManifest{
		ID:         id,
		Type:       backupType,
		Reason:     reason,
		Path:       backupPath,
		CreatedAt:  now.UnixMilli(),
		Size:       backupInfo.Size(),
		Prunable:   true,
		AppVersion: wavebase.WaveVersion,
	}
	if err := appendBackupManifest(backupDir, backup); err != nil {
		return BackupManifest{}, err
	}
	return backup, nil
}

func ListBackups() ([]BackupManifest, error) {
	var backups []BackupManifest
	candidates := []struct {
		typ  string
		path string
	}{
		{typ: "sessions", path: aisessions.DefaultSQLiteIndexPath()},
		{typ: "common_text", path: commonTextSQLitePath()},
	}
	for _, candidate := range candidates {
		if strings.TrimSpace(candidate.path) == "" {
			continue
		}
		backupDir := filepath.Join(filepath.Dir(candidate.path), "backups")
		manifestBackups, err := readBackupManifest(backupDir)
		if err != nil {
			return nil, err
		}
		seen := make(map[string]bool, len(manifestBackups))
		for _, backup := range manifestBackups {
			if backup.Type == "" {
				backup.Type = candidate.typ
			}
			if _, err := os.Stat(backup.Path); err == nil {
				backups = append(backups, backup)
				seen[backup.Path] = true
			}
		}
		entries, err := os.ReadDir(backupDir)
		if err != nil {
			if os.IsNotExist(err) {
				continue
			}
			return nil, err
		}
		for _, entry := range entries {
			if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".sqlite") {
				continue
			}
			path := filepath.Join(backupDir, entry.Name())
			if seen[path] {
				continue
			}
			info, err := entry.Info()
			if err != nil {
				continue
			}
			id := strings.TrimSuffix(entry.Name(), ".sqlite")
			backups = append(backups, BackupManifest{
				ID:        id,
				Type:      candidate.typ,
				Reason:    "unknown",
				Path:      path,
				CreatedAt: info.ModTime().UnixMilli(),
				Size:      info.Size(),
				Prunable:  true,
			})
		}
	}
	sort.SliceStable(backups, func(i, j int) bool {
		return backups[i].CreatedAt > backups[j].CreatedAt
	})
	return backups, nil
}

func PruneBackups(opts PruneOptions) (PruneReport, error) {
	if opts.Keep <= 0 {
		opts.Keep = 10
	}
	if opts.Days <= 0 {
		opts.Days = 30
	}
	report := PruneReport{
		DryRun:    opts.DryRun,
		Permanent: opts.Permanent,
		Keep:      opts.Keep,
		Days:      opts.Days,
	}
	backups, err := ListBackups()
	if err != nil {
		return report, err
	}
	cutoff := time.Now().AddDate(0, 0, -opts.Days).UnixMilli()
	byTypeKept := make(map[string]int)
	for _, backup := range backups {
		keep := !backup.Prunable || byTypeKept[backup.Type] < opts.Keep || backup.CreatedAt >= cutoff
		if keep {
			report.Kept = append(report.Kept, backup)
			byTypeKept[backup.Type]++
			continue
		}
		report.Deleted = append(report.Deleted, backup)
	}
	if opts.DryRun || len(report.Deleted) == 0 {
		return report, nil
	}
	if !opts.Yes {
		return report, fmt.Errorf("backup prune requires --yes")
	}
	for _, backup := range report.Deleted {
		if opts.Permanent {
			if err := os.Remove(backup.Path); err != nil && !os.IsNotExist(err) {
				return report, err
			}
			continue
		}
		if err := moveBackupToTrash(backup.Path); err != nil {
			return report, err
		}
	}
	return report, nil
}

func restoreFromBackups(ctx context.Context, backups []BackupManifest) error {
	for idx := len(backups) - 1; idx >= 0; idx-- {
		backup := backups[idx]
		if err := restoreBackup(ctx, backup); err != nil {
			return err
		}
	}
	return nil
}

func restoreBackup(ctx context.Context, backup BackupManifest) error {
	if backup.Kind == BackupKindRows {
		switch backup.Type {
		case "sessions":
			return restoreScopedBackup(ctx, aisessions.DefaultSQLiteIndexPath(), backup.Path, scopedSessionTables)
		case "common_text":
			return restoreScopedBackup(ctx, commonTextSQLitePath(), backup.Path, scopedCommonTextTables)
		default:
			return fmt.Errorf("unsupported backup type %q", backup.Type)
		}
	}
	switch backup.Type {
	case "sessions":
		return restoreSessionBackup(ctx, aisessions.DefaultSQLiteIndexPath(), backup.Path)
	case "common_text":
		return restoreCommonTextBackup(ctx, commonTextSQLitePath(), backup.Path)
	default:
		return fmt.Errorf("unsupported backup type %q", backup.Type)
	}
}

var scopedSessionTables = []scopedTable{
	{Name: "ai_session_meta", KeyColumn: "session_key"},
	{Name: "ai_session_tags", KeyColumn: "session_key"},
	{Name: "ai_session_props", KeyColumn: "session_key"},
}

var scopedCommonTextTables = []scopedTable{
	{Name: "db_common_text", KeyColumn: "id"},
}

// restoreScopedBackup rolls back exactly the rows a row-scoped snapshot holds.
// Nothing outside the snapshot key set is touched: a concurrent edit to another
// session survives, which is the whole point of scoping the snapshot.
func restoreScopedBackup(ctx context.Context, dbPath string, backupPath string, tables []scopedTable) error {
	if strings.TrimSpace(dbPath) == "" || strings.TrimSpace(backupPath) == "" {
		return fmt.Errorf("scoped backup restore path is empty")
	}
	db, err := sqlx.Open("sqlite3", fmt.Sprintf("file:%s?mode=rwc&_busy_timeout=5000", dbPath))
	if err != nil {
		return err
	}
	defer db.Close()
	db.DB.SetMaxOpenConns(1)
	if _, err := db.ExecContext(ctx, `ATTACH DATABASE ? AS bak`, backupPath); err != nil {
		return err
	}
	keys, err := scopedSnapshotKeys(ctx, db, tables)
	if err != nil {
		return err
	}
	if len(keys) == 0 {
		// Nothing was captured: there is nothing to undo.
		return nil
	}
	tx, err := db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback()
	}()
	for _, table := range tables {
		for _, chunk := range chunkStrings(keys, scopedSQLChunkSize) {
			deleteQuery := fmt.Sprintf(`DELETE FROM main.%s WHERE %s IN (%s)`,
				table.Name, table.KeyColumn, placeholders(len(chunk)))
			if _, err := tx.ExecContext(ctx, deleteQuery, anyStrings(chunk)...); err != nil {
				return fmt.Errorf("scoped restore of %s failed: %w", table.Name, err)
			}
		}
		insertQuery := fmt.Sprintf(`INSERT INTO main.%s SELECT * FROM bak.%s`, table.Name, table.Name)
		if _, err := tx.ExecContext(ctx, insertQuery); err != nil {
			return fmt.Errorf("scoped restore of %s failed: %w", table.Name, err)
		}
	}
	return tx.Commit()
}

// scopedSnapshotKeys reads the key set the snapshot covers. The snapshot is its
// own scope declaration, so nothing has to be stored beside it.
func scopedSnapshotKeys(ctx context.Context, db *sqlx.DB, tables []scopedTable) ([]string, error) {
	var queries []string
	for _, table := range tables {
		queries = append(queries, fmt.Sprintf(`SELECT %s AS k FROM bak.%s`, table.KeyColumn, table.Name))
	}
	var keys []string
	if err := db.SelectContext(ctx, &keys, strings.Join(queries, " UNION ")); err != nil {
		return nil, err
	}
	return dedupeStrings(keys), nil
}

func restoreSessionBackup(ctx context.Context, dbPath string, backupPath string) error {
	if strings.TrimSpace(dbPath) == "" || strings.TrimSpace(backupPath) == "" {
		return fmt.Errorf("session backup restore path is empty")
	}
	db, err := sqlx.Open("sqlite3", fmt.Sprintf("file:%s?mode=rwc&_busy_timeout=5000", dbPath))
	if err != nil {
		return err
	}
	defer db.Close()
	db.DB.SetMaxOpenConns(1)
	if _, err := db.ExecContext(ctx, `ATTACH DATABASE ? AS backup`, backupPath); err != nil {
		return err
	}
	tx, err := db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback()
	}()
	if _, err := tx.ExecContext(ctx, `DELETE FROM ai_session_tags`); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO ai_session_tags SELECT * FROM backup.ai_session_tags`); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM ai_session_meta`); err != nil {
		return err
	}
	// ponytail: 老备份库无 title 列，SELECT * 列数不匹配会整表失败；先给备份库补列再拷贝。
	var backupColumns []struct {
		Name string `db:"name"`
	}
	if err := tx.SelectContext(ctx, &backupColumns, `SELECT name FROM pragma_table_info('ai_session_meta', 'backup')`); err != nil {
		return err
	}
	hasTitle := false
	for _, column := range backupColumns {
		if column.Name == "title" {
			hasTitle = true
			break
		}
	}
	if !hasTitle {
		if _, err := tx.ExecContext(ctx, `ALTER TABLE backup.ai_session_meta ADD COLUMN title TEXT NOT NULL DEFAULT ''`); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO ai_session_meta SELECT * FROM backup.ai_session_meta`); err != nil {
		return err
	}
	return tx.Commit()
}

func restoreCommonTextBackup(ctx context.Context, dbPath string, backupPath string) error {
	if strings.TrimSpace(dbPath) == "" || strings.TrimSpace(backupPath) == "" {
		return fmt.Errorf("common text backup restore path is empty")
	}
	db, err := sqlx.Open("sqlite3", fmt.Sprintf("file:%s?mode=rwc&_busy_timeout=5000", dbPath))
	if err != nil {
		return err
	}
	defer db.Close()
	db.DB.SetMaxOpenConns(1)
	if _, err := db.ExecContext(ctx, `ATTACH DATABASE ? AS backup`, backupPath); err != nil {
		return err
	}
	tx, err := db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback()
	}()
	if _, err := tx.ExecContext(ctx, `DELETE FROM db_common_text`); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO db_common_text SELECT * FROM backup.db_common_text`); err != nil {
		return err
	}
	return tx.Commit()
}

func ExportSession(summary aisessions.SessionSummary) SessionExportRecord {
	record := SessionExportRecord{
		Key:         summary.Key,
		ID:          summary.ID,
		Source:      summary.Source,
		Title:       summary.Title,
		ProjectPath: summary.ProjectPath,
		UpdatedAt:   summary.UpdatedAt,
		FilePath:    summary.FilePath,
		Marked:      summary.Marked,
		Note:        summary.Note,
		Tags:        aisessions.NormalizeSessionTags(summary.Tags),
	}
	record.Hash = HashSession(summary)
	return record
}

func ExportCommonText(item commontextstore.Item) CommonTextExportRecord {
	record := CommonTextExportRecord{
		ID:         item.Id,
		Title:      item.Title,
		Text:       item.Text,
		Tags:       append([]string(nil), item.Tags...),
		UpdatedAt:  int64(item.UpdatedAt),
		LastUsedAt: int64(item.LastUsedAt),
		UsageCount: int64(item.UsageCount),
	}
	record.Hash = HashCommonText(item)
	return record
}

func HashSession(summary aisessions.SessionSummary) string {
	payload := struct {
		Key    string   `json:"key"`
		Note   string   `json:"note"`
		Marked bool     `json:"marked"`
		Tags   []string `json:"tags"`
	}{
		Key:    summary.Key,
		Note:   summary.Note,
		Marked: summary.Marked,
		Tags:   aisessions.NormalizeSessionTags(summary.Tags),
	}
	return hashJSON(payload)
}

func HashCommonText(item commontextstore.Item) string {
	payload := struct {
		ID    string   `json:"id"`
		Title string   `json:"title"`
		Text  string   `json:"text"`
		Tags  []string `json:"tags"`
	}{
		ID:    item.Id,
		Title: item.Title,
		Text:  item.Text,
		Tags:  append([]string(nil), item.Tags...),
	}
	return hashJSON(payload)
}

func hashJSON(value any) string {
	data, _ := json.Marshal(value)
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func appendBackupManifest(backupDir string, backup BackupManifest) error {
	if err := os.MkdirAll(backupDir, 0o700); err != nil {
		return err
	}
	return appendJSONL(filepath.Join(backupDir, "manifest.jsonl"), backup)
}

func readBackupManifest(backupDir string) ([]BackupManifest, error) {
	data, err := os.ReadFile(filepath.Join(backupDir, "manifest.jsonl"))
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	var backups []BackupManifest
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		var backup BackupManifest
		if err := json.Unmarshal([]byte(line), &backup); err != nil {
			return nil, err
		}
		backups = append(backups, backup)
	}
	return backups, nil
}

func appendAuditEntry(entry AuditEntry) error {
	auditDir := filepath.Join(defaultAgentDataDir(), "audit")
	if err := os.MkdirAll(auditDir, 0o700); err != nil {
		return err
	}
	return appendJSONL(filepath.Join(auditDir, "patch-audit.jsonl"), entry)
}

func appendJSONL(path string, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	data = append(data, '\n')
	file, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	defer file.Close()
	_, err = file.Write(data)
	return err
}

func defaultAgentDataDir() string {
	if wavebase.DataHome_VarCache != "" {
		return filepath.Join(wavebase.DataHome_VarCache, "agent-data")
	}
	if env := os.Getenv(wavebase.WaveDataHomeEnvVar); env != "" {
		return filepath.Join(env, "agent-data")
	}
	return filepath.Join(wavebase.SnorkelingHome(), "agent-data")
}

func moveBackupToTrash(path string) error {
	if runtime.GOOS != "darwin" {
		return fmt.Errorf("non-permanent prune is only implemented on macOS; use --permanent to delete")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	trashDir := filepath.Join(home, ".Trash")
	if err := os.MkdirAll(trashDir, 0o700); err != nil {
		return err
	}
	dest := filepath.Join(trashDir, filepath.Base(path))
	if _, err := os.Stat(dest); err == nil {
		dest = filepath.Join(trashDir, fmt.Sprintf("%s-%d", filepath.Base(path), time.Now().UnixNano()))
	}
	return os.Rename(path, dest)
}

func errorString(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

func EnsureRuntimeForPatch(patch Patch) error {
	_, needsCommonText := patchDomains(patch)
	if needsCommonText {
		return EnsureCommonTextRuntime()
	}
	return nil
}

func EnsureCommonTextRuntime() error {
	if wstore.IsInitialized() {
		if commonTextDBPath == "" {
			commonTextDBPath = wstore.GetDBName()
		}
		return nil
	}
	if wavebase.DataHome_VarCache == "" {
		if env := os.Getenv(wavebase.WaveDataHomeEnvVar); env != "" {
			wavebase.DataHome_VarCache = env
		}
	}
	if wavebase.ConfigHome_VarCache == "" {
		if env := os.Getenv(wavebase.WaveConfigHomeEnvVar); env != "" {
			wavebase.ConfigHome_VarCache = env
		}
	}
	if wavebase.DataHome_VarCache == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return err
		}
		wavebase.DataHome_VarCache = filepath.Join(home, ".snorkeling")
	}
	if wavebase.ConfigHome_VarCache == "" {
		wavebase.ConfigHome_VarCache = wavebase.DataHome_VarCache
	}
	if err := os.MkdirAll(filepath.Join(wavebase.DataHome_VarCache, wavebase.WaveDBDir), 0o700); err != nil {
		return err
	}
	if err := wstore.InitWStore(); err != nil {
		return err
	}
	commonTextDBPath = wstore.GetDBName()
	return nil
}

func commonTextSQLitePath() string {
	if commonTextDBPath != "" {
		return commonTextDBPath
	}
	if wstore.IsInitialized() {
		return wstore.GetDBName()
	}
	dataHome := wavebase.DataHome_VarCache
	if dataHome == "" {
		dataHome = os.Getenv(wavebase.WaveDataHomeEnvVar)
	}
	if dataHome == "" {
		if home, err := os.UserHomeDir(); err == nil {
			dataHome = filepath.Join(home, ".snorkeling")
		}
	}
	if dataHome == "" {
		return ""
	}
	return filepath.Join(dataHome, wavebase.WaveDBDir, wstore.WStoreDBName)
}

func shortHash(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])[:10]
}

func stringSlicesEqual(left []string, right []string) bool {
	if len(left) != len(right) {
		return false
	}
	for idx := range left {
		if left[idx] != right[idx] {
			return false
		}
	}
	return true
}
