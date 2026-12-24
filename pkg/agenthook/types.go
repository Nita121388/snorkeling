// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agenthook is the managed-hook engine behind Snorkeling's agent
// status integrations.
//
// It owns the five provider integrations (codex / claude / opencode / pi /
// antigravity): how each host config is patched (JSON structured key merge,
// TOML fenced block), how a pre-write backup snapshot is taken and restored,
// how a dry-run unified diff is computed in memory, the bounded telemetry ring
// that records every hook report, and the real-subprocess probe executor.
//
// pkg/agentstatus is the legacy facade over this package: it keeps the
// original exported names so existing callers and tests do not move.
package agenthook

const (
	HookTargetAll         = "all"
	HookTargetCodex       = "codex"
	HookTargetClaude      = "claude"
	HookTargetOpenCode    = "opencode"
	HookTargetPi          = "pi"
	HookTargetAntigravity = "antigravity"

	HookInstallBaseName = "snorkeling-agent-status"
	HookInstallVersion  = 25

	CodexHomeEnvVar           = "CODEX_HOME"
	ClaudeConfigEnvVar        = "CLAUDE_CONFIG_DIR"
	OpenCodeConfigEnvVar      = "OPENCODE_CONFIG_DIR"
	PiConfigEnvVar            = "PI_CODING_AGENT_DIR"
	AntigravityCliDirEnvVar   = "ANTIGRAVITY_CLI_CONFIG_DIR"
	AntigravityHooksDirEnvVar = "ANTIGRAVITY_HOOKS_DIR"
	AntigravityHookEntryName  = "snorkeling-agentstatus"

	IntegrationIdMarker = "SNORKELING_AGENT_STATUS_INTEGRATION_ID="
	VersionMarker       = "SNORKELING_AGENT_STATUS_INTEGRATION_VERSION="
)

// HookSpec is one host lifecycle event that reports agent status.
type HookSpec struct {
	Event   string
	Action  string
	Phase   string
	Matcher string
}

// HookInstallResult is what one provider install produced (legacy shape).
type HookInstallResult struct {
	Provider     string
	HookPath     string
	ConfigPath   string
	SettingsPath string
	HooksPath    string
}

// HookStatus is the per-provider install/health snapshot (legacy shape).
type HookStatus struct {
	Provider           string `json:"provider"`
	Supported          bool   `json:"supported"`
	Installed          bool   `json:"installed"`
	Current            bool   `json:"current"`
	NeedsInstall       bool   `json:"needsInstall"`
	HookPath           string `json:"hookPath,omitempty"`
	ConfigPath         string `json:"configPath,omitempty"`
	HooksPath          string `json:"hooksPath,omitempty"`
	SettingsPath       string `json:"settingsPath,omitempty"`
	Reason             string `json:"reason,omitempty"`
	InstalledVersion   int    `json:"installedVersion,omitempty"`
	RequiredVersion    int    `json:"requiredVersion,omitempty"`
	ConfigHooksEnabled bool   `json:"configHooksEnabled,omitempty"`
}

type HookStatusResult struct {
	Statuses []HookStatus `json:"statuses"`
}

// Footprint file kinds.
const (
	FootprintKindScript   = "script"
	FootprintKindPlugin   = "plugin"
	FootprintKindHostJSON = "host-config-json"
	FootprintKindHostTOML = "host-config-toml"
	FootprintKindHostDir  = "host-config-dir"
)

// ManagedFileFootprint is one file Snorkeling owns or touches for a provider.
type ManagedFileFootprint struct {
	Provider         string `json:"provider"`
	Path             string `json:"path"`
	Kind             string `json:"kind"`
	Exists           bool   `json:"exists"`
	Installed        bool   `json:"installed"`
	Current          bool   `json:"current,omitempty"`
	InstalledVersion int    `json:"installedVersion,omitempty"`
	RequiredVersion  int    `json:"requiredVersion,omitempty"`
	ManagedEntries   bool   `json:"managedEntries,omitempty"`
	BackupPath       string `json:"backupPath,omitempty"`
	BackupAt         int64  `json:"backupAt,omitempty"`
}

// ProviderFootprint is the per-provider answer to "what did Snorkeling put on
// this machine, and can it be reverted".
type ProviderFootprint struct {
	Provider         string                 `json:"provider"`
	Supported        bool                   `json:"supported"`
	Installed        bool                   `json:"installed"`
	Current          bool                   `json:"current"`
	NeedsInstall     bool                   `json:"needsInstall"`
	Reason           string                 `json:"reason,omitempty"`
	InstalledVersion int                    `json:"installedVersion,omitempty"`
	RequiredVersion  int                    `json:"requiredVersion,omitempty"`
	HookPath         string                 `json:"hookPath,omitempty"`
	Files            []ManagedFileFootprint `json:"files,omitempty"`
}

type HookFootprintResult struct {
	Providers []ProviderFootprint `json:"providers"`
}

// Diff action values.
const (
	DiffActionInstall   = "install"
	DiffActionUninstall = "uninstall"
)

// HookFileDiff is the in-memory before/after of one host config file plus its
// unified diff. Computing it never writes to disk.
type HookFileDiff struct {
	Path        string `json:"path"`
	Before      string `json:"before,omitempty"`
	After       string `json:"after,omitempty"`
	UnifiedDiff string `json:"unifiedDiff,omitempty"`
	Changed     bool   `json:"changed"`
}

type HookDiffRequestSpec struct {
	Provider string `json:"provider"`
	Action   string `json:"action"`
}

type HookDiffResult struct {
	Provider   string         `json:"provider"`
	Action     string         `json:"action"`
	Files      []HookFileDiff `json:"files,omitempty"`
	HasChanges bool           `json:"hasChanges"`
}

// UninstallOptions selects precise strip (default) or backup restore.
type UninstallOptions struct {
	RestoreBackup bool
}

type HookUninstallResult struct {
	Provider      string   `json:"provider"`
	RemovedFiles  []string `json:"removedFiles,omitempty"`
	RestoredFiles []string `json:"restoredFiles,omitempty"`
	PrunedFiles   []string `json:"prunedFiles,omitempty"`
	Warnings      []string `json:"warnings,omitempty"`
}

// HookTelemetryEvent is one bounded diagnostic record in the hook ring.
type HookTelemetryEvent struct {
	At         int64  `json:"at"`
	Provider   string `json:"provider,omitempty"`
	Event      string `json:"event"`
	BlockId    string `json:"blockId,omitempty"`
	SessionId  string `json:"sessionId,omitempty"`
	State      string `json:"state,omitempty"`
	Phase      string `json:"phase,omitempty"`
	Source     string `json:"source,omitempty"`
	ExitCode   int    `json:"exitCode,omitempty"`
	DurationMs int64  `json:"durationMs,omitempty"`
	Error      string `json:"error,omitempty"`
}

const (
	TelemetryEventReport    = "report"
	TelemetryEventProbe     = "probe"
	TelemetryEventInstall   = "install"
	TelemetryEventUninstall = "uninstall"
)

type HookEventsQuery struct {
	Provider   string `json:"provider,omitempty"`
	ErrorsOnly bool   `json:"errorsOnly,omitempty"`
	Limit      int    `json:"limit,omitempty"`
}

type HookEventsResult struct {
	Events   []HookTelemetryEvent `json:"events"`
	Total    int                  `json:"total"`
	Capacity int                  `json:"capacity"`
}

// HookPingResult is the outcome of one real-subprocess probe run.
type HookPingResult struct {
	Provider string `json:"provider"`
	Ok       bool   `json:"ok"`
	HookPath string `json:"hookPath,omitempty"`
	Command  string `json:"command,omitempty"`
	ExitCode int    `json:"exitCode"`
	RttMs    int64  `json:"rttMs"`
	TimedOut bool   `json:"timedOut,omitempty"`
	Stdout   string `json:"stdout,omitempty"`
	Stderr   string `json:"stderr,omitempty"`
	Error    string `json:"error,omitempty"`
	At       int64  `json:"at"`
}

// HookDescriptor is the contract every provider integration implements. The
// engine dispatches through the descriptor registry; the provider files under
// descriptors/ own the actual per-provider logic.
type HookDescriptor struct {
	Provider      string
	Install       func() (HookInstallResult, error)
	Check         func() HookStatus
	Footprint     func(status HookStatus) ProviderFootprint
	DiffInstall   func() ([]HookFileDiff, error)
	DiffUninstall func() ([]HookFileDiff, error)
	Uninstall     func(opts UninstallOptions) (HookUninstallResult, error)
	BackupTargets func() []string
	Probe         func() (HookPingResult, error)
}
