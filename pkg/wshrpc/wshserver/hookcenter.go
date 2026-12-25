// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

// hookcenter.go implements the managed-hook RPC surface (wsh hook *): the
// engine lives in pkg/agenthook, the five provider descriptors in
// pkg/agenthook/descriptors. Read-only commands pass straight through; the
// admin writes (install/uninstall) additionally require Confirm -- the
// CLI maps it from --yes so a stray command never rewrites a host config.

import (
	"context"
	"fmt"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
	_ "github.com/wavetermdev/waveterm/pkg/agenthook/descriptors" // registers the five provider descriptors
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// HookFootprintCommand returns the managed-file footprint per provider.
func (ws *WshServer) HookFootprintCommand(ctx context.Context, data wshrpc.HookFootprintRequest) (*agenthook.HookFootprintResult, error) {
	return agenthook.Footprint(data.Provider)
}

// HookDiffCommand computes the pure in-memory unified diff for one provider
// (or all). It never writes to disk.
func (ws *WshServer) HookDiffCommand(ctx context.Context, data wshrpc.HookDiffRequest) ([]agenthook.HookDiffResult, error) {
	provider := strings.TrimSpace(data.Provider)
	if provider == "" {
		provider = agenthook.HookTargetAll
	}
	if data.Action != "" && data.Action != agenthook.DiffActionInstall && data.Action != agenthook.DiffActionUninstall {
		return nil, fmt.Errorf("E_USAGE: action must be %q or %q", agenthook.DiffActionInstall, agenthook.DiffActionUninstall)
	}
	return agenthook.Diff(provider, data.Action)
}

// HookInstallCommand is the admin install: pre-write backup, then install.
func (ws *WshServer) HookInstallCommand(ctx context.Context, data wshrpc.HookInstallRequest) ([]agenthook.HookInstallResult, error) {
	provider := strings.TrimSpace(data.Provider)
	if provider == "" {
		provider = agenthook.HookTargetAll
	}
	if !data.Confirm {
		return nil, fmt.Errorf("E_FORBIDDEN: hook install modifies host agent configs; pass --yes")
	}
	results, _, err := agenthook.InstallWithBackup(provider)
	return results, err
}

// HookUninstallCommand is the admin uninstall: precise strip, or backup
// restore when requested.
func (ws *WshServer) HookUninstallCommand(ctx context.Context, data wshrpc.HookUninstallRequest) ([]agenthook.HookUninstallResult, error) {
	provider := strings.TrimSpace(data.Provider)
	if provider == "" {
		return nil, fmt.Errorf("E_USAGE: provider is required")
	}
	if !data.Confirm {
		return nil, fmt.Errorf("E_FORBIDDEN: hook uninstall modifies host agent configs; pass --yes")
	}
	return agenthook.Uninstall(provider, agenthook.UninstallOptions{RestoreBackup: data.RestoreBackup})
}

// HookEventsCommand reads the bounded telemetry ring.
func (ws *WshServer) HookEventsCommand(ctx context.Context, data wshrpc.HookEventsRequest) (*agenthook.HookEventsResult, error) {
	result := agenthook.Events(agenthook.HookEventsQuery{
		Provider:   strings.TrimSpace(data.Provider),
		ErrorsOnly: data.ErrorsOnly,
		Limit:      data.Limit,
	})
	return &result, nil
}

// HookPingCommand runs one real-subprocess probe of a provider's hook script.
func (ws *WshServer) HookPingCommand(ctx context.Context, data wshrpc.HookPingRequest) (*agenthook.HookPingResult, error) {
	provider := strings.TrimSpace(data.Provider)
	if provider == "" {
		return nil, fmt.Errorf("E_USAGE: provider is required")
	}
	result, err := agenthook.PingProvider(provider)
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// WorkflowHookListCommand reads the stored workflow-hook rules.
func (ws *WshServer) WorkflowHookListCommand(ctx context.Context, data wshrpc.WorkflowHookListRequest) (*wshrpc.WorkflowHookListResult, error) {
	return &wshrpc.WorkflowHookListResult{Rules: agenthook.ListRules()}, nil
}

// WorkflowHookSaveCommand validates and atomically replaces the rule set.
// A validation failure returns E_USAGE without touching settings.json.
func (ws *WshServer) WorkflowHookSaveCommand(ctx context.Context, data wshrpc.WorkflowHookSaveRequest) (*wshrpc.WorkflowHookSaveResult, error) {
	rules, err := agenthook.SaveRules(data.Rules)
	if err != nil {
		return nil, fmt.Errorf("E_USAGE: %v", err)
	}
	return &wshrpc.WorkflowHookSaveResult{Rules: rules}, nil
}

// WorkflowHookPreviewCommand is the pure dry-run matcher behind the settings
// UI's "simulate trigger" button; it never reads or writes settings.
func (ws *WshServer) WorkflowHookPreviewCommand(ctx context.Context, data wshrpc.WorkflowHookPreviewRequest) (*wshrpc.WorkflowHookPreviewResult, error) {
	if !agenthook.ValidWorkflowTriggerEvent(data.Rule.TriggerEvent) {
		return nil, fmt.Errorf("E_USAGE: unknown trigger event %q", data.Rule.TriggerEvent)
	}
	matched, reason := agenthook.PreviewMatchReason(data.Rule, data.Sample)
	return &wshrpc.WorkflowHookPreviewResult{Matched: matched, Reason: reason}, nil
}
