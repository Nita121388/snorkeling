// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Session card read/write for the Agent Control Surface.
//
// Design rule (design/plans/agent-control-surface.md §6.5, §13 P0.1): there is
// no second write path. `agent card set` translates its flags into a single
// agentdata.Patch and lets agentdata.Apply do validation, dry-run, backup,
// audit and preconditions. Anything that would need to bypass that pipeline is
// out of scope by construction.
package agentcontrol

import (
	"context"
	"errors"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agentdata"
	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// ResolveSessionIdentifier expands the CLI's `this` shorthand into a session id.
// It is shared by every card command so they all resolve identically.
func ResolveSessionIdentifier(ctx context.Context, identifier string, blockId string) (string, error) {
	identifier = strings.TrimSpace(identifier)
	if identifier == "" {
		identifier = "this"
	}
	if identifier != "this" {
		return identifier, nil
	}
	if strings.TrimSpace(blockId) == "" {
		return "", newError(CodeUsage, "no block context for 'this'").
			WithHint("run inside a Snorkeling agent block or pass an explicit session key")
	}
	return ResolveSessionForBlock(ctx, blockId)
}

// GetAgentCard returns the card view of one session.
func GetAgentCard(ctx context.Context, req wshrpc.AgentCardGetRequest) (*wshrpc.AgentCardResult, error) {
	identifier, err := ResolveSessionIdentifier(ctx, req.Identifier, req.BlockId)
	if err != nil {
		return nil, err
	}
	manager := aisessions.NewManager("", nil)
	summary, err := manager.Summary(ctx, identifier, false)
	if err != nil {
		return nil, newError(CodeNotFound, "session %q not found", identifier).
			WithHint("use 'wsh session list' or 'wsh session live' to find a session key")
	}
	record := wshrpc.SessionLiveRecord{}
	applySummary(&record, summary)
	schema := filterSchemaForSession(wconfig.ReadFullConfig().Settings.AgentPropertySchema, summary.Source)
	return &wshrpc.AgentCardResult{
		Version:     wshrpc.AgentControlVersion,
		SessionKey:  summary.Key,
		SessionId:   summary.ID,
		Provider:    summary.Source,
		Summary:     record.Card,
		Title:       summary.Title,
		TitleSource: summary.TitleSource,
		Persona:     nil,
		Hash:        agentdata.HashSession(summary),
		UpdatedAt:   summary.UpdatedAt,
		Schema:      schema,
	}, nil
}

// SetAgentCard translates the request into agentdata patch operations and runs
// them through the shared apply pipeline.
func SetAgentCard(ctx context.Context, req wshrpc.AgentCardSetRequest) (*wshrpc.AgentCardSetResult, error) {
	identifier, err := ResolveSessionIdentifier(ctx, req.Identifier, req.BlockId)
	if err != nil {
		return nil, err
	}
	manager := aisessions.NewManager("", nil)
	summary, err := manager.Summary(ctx, identifier, false)
	if err != nil {
		return nil, newError(CodeNotFound, "session %q not found", identifier).
			WithHint("use 'wsh session list' or 'wsh session live' to find a session key")
	}

	// The retired "status" type is normalized once at the command boundary so
	// the value write, the add-options validation and the schema sync all agree
	// on "select" (an addoption on a legacy status prop must keep working).
	for key, prop := range req.Props {
		prop.Type = aisessions.NormalizePropertyType(prop.Type)
		req.Props[key] = prop
	}
	if err := validateCardPropScopes(req.Props); err != nil {
		return nil, newError(CodeUsage, "%s", err.Error()).
			WithHint("scope must be session (default), agent or all")
	}
	if err := validateCardPropAddOptions(req.Props); err != nil {
		return nil, newError(CodeUsage, "%s", err.Error()).
			WithHint("adding options requires --prop-scope agent or all")
	}
	operations, err := buildCardOperations(summary.Key, req)
	if err != nil {
		return nil, err
	}
	if len(operations) == 0 {
		return nil, newError(CodeUsage, "nothing to set").
			WithHint("pass --note, --tags-*, --title or --prop")
	}

	// Real apply requires an explicit confirmation and a precondition. Both are
	// enforced again inside agentdata; failing early keeps the message readable.
	dryRun := req.DryRun || !req.Yes
	expectedHash := strings.TrimSpace(req.ExpectedHash)
	if !dryRun && expectedHash == "" && req.ExpectedUpdatedAt == 0 {
		return nil, newError(CodeUsage, "real apply requires a precondition").
			WithHint("run without --yes first to preview, then pass --expected-hash from 'wsh agent card get'")
	}
	for idx := range operations {
		if operations[idx].ExpectedHash == "" && operations[idx].ExpectedUpdatedAt == 0 {
			operations[idx].ExpectedHash = expectedHash
			operations[idx].ExpectedUpdatedAt = req.ExpectedUpdatedAt
		}
	}

	patch := agentdata.Patch{
		Version:    agentdata.PatchVersion,
		Source:     "wsh agent card set",
		Operations: operations,
	}
	report, applyErr := agentdata.ApplyPatch(ctx, patch, agentdata.ApplyOptions{
		DryRun: dryRun,
		Yes:    req.Yes,
	})
	result := flattenCardReport(report, dryRun)
	if applyErr != nil {
		return result, mapApplyError(applyErr)
	}
	if !dryRun {
		// The value is committed at this point. agent/all scopes additionally
		// publish the definition to agent:propertyschema; a failure there is
		// surfaced (not hidden) but never rolls back the per-session value.
		if err := syncPropertySchema(summary.Key, req.Props); err != nil {
			result.Messages = append(result.Messages, "schema write failed: "+err.Error())
			return result, newError(CodeInternal, "schema write failed: %s", err.Error())
		}
		result.Messages = append(result.Messages, schemaSyncMessages(summary.Key, req.Props)...)
	}
	return result, nil
}

// buildCardOperations maps the request onto patch operations. Note/tags share
// one operation (they are stored together); title and props are separate
// operations so each keeps its own precondition and force semantics.
func buildCardOperations(sessionKey string, req wshrpc.AgentCardSetRequest) ([]agentdata.PatchOperation, error) {
	var operations []agentdata.PatchOperation

	if req.Note != nil || req.Tags != nil {
		op := agentdata.PatchOperation{Type: "session_note.update", SessionKey: sessionKey, Note: req.Note}
		if req.Tags != nil {
			op.Tags = &agentdata.TagPatch{
				Set:    req.Tags.Set,
				Add:    req.Tags.Add,
				Remove: req.Tags.Remove,
			}
		}
		operations = append(operations, op)
	}

	if req.Title != nil {
		title := *req.Title
		operations = append(operations, agentdata.PatchOperation{
			Type:       "session_title.update",
			SessionKey: sessionKey,
			Title:      &title,
			Force:      req.Force,
		})
	}

	if len(req.Props) > 0 {
		props := make(map[string]agentdata.PropPatch, len(req.Props))
		for key, prop := range req.Props {
			props[key] = agentdata.PropPatch{Type: prop.Type, Value: prop.Value, Name: prop.Name, Scope: prop.Scope, AddOptions: prop.AddOptions}
		}
		operations = append(operations, agentdata.PatchOperation{
			Type:       "session_prop.update",
			SessionKey: sessionKey,
			Props:      props,
			Force:      req.Force,
		})
	}

	return operations, nil
}

// SetAgentCards writes N session cards through one agentdata patch.
//
// It exists so a patrol loop can replace N serial 'card set' RPCs (and their
// SQLite lock contention) with a single call: every operation is resolved,
// translated and then applied in ONE patch — one transaction, one backup, one
// audit entry. The batch is all-or-nothing: an unresolvable identifier, a
// missing or stale precondition, or a write error rejects every operation, so
// a partial patrol can never leave half its cards updated.
//
// Per-call semantics are exactly the single-call ones: dry-run unless Yes,
// force only on what the file asks for, prop scopes/add-options validated per
// operation, and a real apply requires every operation to carry its own
// expectedhash (or expectedupdatedat).
func SetAgentCards(ctx context.Context, req wshrpc.AgentCardBatchSetRequest) (*wshrpc.AgentCardBatchSetResult, error) {
	if len(req.Operations) == 0 {
		return nil, newError(CodeUsage, "batch requires at least one operation").
			WithHint("pass a JSON file with {\"operations\": [...]} via --json <file|->")
	}
	dryRun := req.DryRun || !req.Yes

	// prepared keeps the resolved shape of each request-level operation so the
	// flattened patch report can be sliced back per operation afterwards.
	type preparedOperation struct {
		operation  wshrpc.AgentCardBatchOperation
		sessionKey string
		patchCount int
	}
	prepared := make([]preparedOperation, 0, len(req.Operations))
	var operations []agentdata.PatchOperation

	for idx, batchOp := range req.Operations {
		identifier, err := ResolveSessionIdentifier(ctx, batchOp.Identifier, batchOp.BlockId)
		if err != nil {
			return nil, err
		}
		manager := aisessions.NewManager("", nil)
		summary, err := manager.Summary(ctx, identifier, false)
		if err != nil {
			return nil, newError(CodeNotFound, "operation %d: session %q not found", idx, identifier).
				WithHint("use 'wsh session live' to read the current session keys and their card hashes")
		}

		// Same normalization/validation order as SetAgentCard, wrapped with the
		// batch index so a rejected operation is identifiable in a 40-op call.
		for key, prop := range batchOp.Props {
			prop.Type = aisessions.NormalizePropertyType(prop.Type)
			batchOp.Props[key] = prop
		}
		if err := validateCardPropScopes(batchOp.Props); err != nil {
			return nil, newError(CodeUsage, "operation %d: %s", idx, err.Error()).
				WithHint("scope must be session (default), agent or all")
		}
		if err := validateCardPropAddOptions(batchOp.Props); err != nil {
			return nil, newError(CodeUsage, "operation %d: %s", idx, err.Error()).
				WithHint("adding options requires agent or all scope")
		}

		patchOps, err := buildCardOperations(summary.Key, wshrpc.AgentCardSetRequest{
			Identifier:        summary.Key,
			Note:              batchOp.Note,
			Tags:              batchOp.Tags,
			Title:             batchOp.Title,
			Props:             batchOp.Props,
			Force:             batchOp.Force,
			ExpectedHash:      batchOp.ExpectedHash,
			ExpectedUpdatedAt: batchOp.ExpectedUpdatedAt,
		})
		if err != nil {
			return nil, err
		}
		if len(patchOps) == 0 {
			return nil, newError(CodeUsage, "operation %d: nothing to set", idx).
				WithHint("pass note, tags, title or props for this operation")
		}
		// Mirrors the single-call precondition gate; a batch is only as safe as
		// its weakest member, so one blind operation rejects the whole batch.
		if !dryRun && strings.TrimSpace(batchOp.ExpectedHash) == "" && batchOp.ExpectedUpdatedAt == 0 {
			return nil, newError(CodeUsage, "operation %d: real apply requires a precondition", idx).
				WithHint("give every operation an expectedhash from a fresh 'wsh agent card get'")
		}
		for opIdx := range patchOps {
			if patchOps[opIdx].ExpectedHash == "" && patchOps[opIdx].ExpectedUpdatedAt == 0 {
				patchOps[opIdx].ExpectedHash = strings.TrimSpace(batchOp.ExpectedHash)
				patchOps[opIdx].ExpectedUpdatedAt = batchOp.ExpectedUpdatedAt
			}
		}

		prepared = append(prepared, preparedOperation{
			operation:  batchOp,
			sessionKey: summary.Key,
			patchCount: len(patchOps),
		})
		operations = append(operations, patchOps...)
	}

	patch := agentdata.Patch{
		Version:    agentdata.PatchVersion,
		Source:     "wsh agent card set --json",
		Operations: operations,
	}
	report, applyErr := agentdata.ApplyPatch(ctx, patch, agentdata.ApplyOptions{
		DryRun: dryRun,
		Yes:    req.Yes,
	})

	result := &wshrpc.AgentCardBatchSetResult{
		DryRun:     dryRun,
		Operations: make([]wshrpc.AgentCardBatchOperationResult, 0, len(prepared)),
	}
	// Slice the flattened patch report back per request-level operation. The
	// report can be shorter than the submitted patch when ApplyPatch failed
	// during preview/apply, so every slice is clamped.
	offset := 0
	for idx, p := range prepared {
		opResult := wshrpc.AgentCardBatchOperationResult{
			Index:      idx,
			Identifier: strings.TrimSpace(p.operation.Identifier),
			Target:     p.sessionKey,
		}
		end := offset + p.patchCount
		if end > len(report.Operations) {
			end = len(report.Operations)
		}
		if end > offset {
			for _, operation := range report.Operations[offset:end] {
				if operation.Target != "" {
					opResult.Target = operation.Target
				}
				if operation.Changed {
					opResult.Changed = true
					result.Changed = true
				}
				for _, change := range operation.Changes {
					opResult.Changes = append(opResult.Changes, wshrpc.AgentCardChangeReport{
						Field:  change.Field,
						Before: change.Before,
						After:  change.After,
					})
				}
				opResult.Messages = append(opResult.Messages, operation.Messages...)
				opResult.Skipped = append(opResult.Skipped, operation.Skipped...)
				if operation.Error != "" {
					opResult.Messages = append(opResult.Messages, "error: "+operation.Error)
				}
			}
			offset = end
		}
		result.Operations = append(result.Operations, opResult)
	}
	for _, backup := range report.Backups {
		result.BackupIds = append(result.BackupIds, backup.ID)
	}
	if applyErr != nil {
		return result, mapApplyError(applyErr)
	}

	if !dryRun {
		// Values are committed now; agent/all scopes additionally publish their
		// definitions. A schema failure is surfaced (never hidden) but never
		// rolls back the already-written per-session values.
		for idx := range prepared {
			props := prepared[idx].operation.Props
			if len(props) == 0 {
				continue
			}
			if err := syncPropertySchema(prepared[idx].sessionKey, props); err != nil {
				result.Operations[idx].Messages = append(result.Operations[idx].Messages, "schema write failed: "+err.Error())
				return result, newError(CodeInternal, "operation %d: schema write failed: %s", idx, err.Error())
			}
			result.Operations[idx].Messages = append(result.Operations[idx].Messages, schemaSyncMessages(prepared[idx].sessionKey, props)...)
		}
	}
	return result, nil
}

func flattenCardReport(report agentdata.Report, dryRun bool) *wshrpc.AgentCardSetResult {
	result := &wshrpc.AgentCardSetResult{DryRun: dryRun}
	for _, operation := range report.Operations {
		if operation.Target != "" {
			result.Target = operation.Target
		}
		if operation.Changed {
			result.Changed = true
		}
		for _, change := range operation.Changes {
			result.Changes = append(result.Changes, wshrpc.AgentCardChangeReport{
				Field:  change.Field,
				Before: change.Before,
				After:  change.After,
			})
		}
		result.Messages = append(result.Messages, operation.Messages...)
		result.Skipped = append(result.Skipped, operation.Skipped...)
		if operation.Error != "" {
			result.Messages = append(result.Messages, "error: "+operation.Error)
		}
	}
	for _, backup := range report.Backups {
		result.BackupIds = append(result.BackupIds, backup.ID)
	}
	return result
}

// mapApplyError turns agentdata failures into the stable control-surface codes
// agents branch on.
func mapApplyError(err error) error {
	if err == nil {
		return nil
	}
	message := err.Error()
	switch {
	case errors.Is(err, aisessions.ErrTitleProtected) || strings.Contains(message, "title conflict"):
		return newError(CodeConflict, "%s", message).
			WithHint("the existing title is user-authored; re-run with --force to overwrite")
	case strings.Contains(message, "hash mismatch"), strings.Contains(message, "updatedAt mismatch"):
		return newError(CodeConflict, "%s", message).
			WithHint("the session card changed since you read it; re-read the hash and retry")
	case strings.Contains(message, "requires expectedHash"):
		return newError(CodeUsage, "%s", message).
			WithHint("pass --expected-hash from 'wsh agent card get'")
	case strings.Contains(message, "not found"):
		return newError(CodeNotFound, "%s", message)
	case strings.Contains(message, "unsupported property type"),
		strings.Contains(message, "unsupported type"),
		strings.Contains(message, "unknown field"),
		strings.Contains(message, "is required"),
		strings.Contains(message, "has an empty property key"):
		return newError(CodeUsage, "%s", message)
	default:
		return newError(CodeInternal, "%s", message)
	}
}
