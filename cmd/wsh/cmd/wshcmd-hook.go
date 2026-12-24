//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/agenthook"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// wsh hook * — the managed-hook center CLI (footprint / diff / install with
// backup / uninstall / live event log / probe). The engine is pkg/agenthook;
// every subcommand here is a thin RPC client over wshserver.HookCenter.

var (
	hookStatusProvider   string
	hookStatusJSON       bool
	hookDiffAction       string
	hookUninstallRestore bool
	hookYes              bool
	hookLogsProvider     string
	hookLogsErrorsOnly   bool
	hookLogsLimit        int
)

// RPC seams so the command layer is testable without a live server.
var (
	hookFootprintRPC = wshclient.HookFootprintCommand
	hookDiffRPC      = wshclient.HookDiffCommand
	hookInstallRPC   = wshclient.HookInstallCommand
	hookUninstallRPC = wshclient.HookUninstallCommand
	hookEventsRPC    = wshclient.HookEventsCommand
	hookPingRPC      = wshclient.HookPingCommand
)

var hookCmd = &cobra.Command{
	Use:   "hook",
	Short: "Inspect and manage the agent status hooks Snorkeling installs",
	Long: `Managed-hook center: what files Snorkeling put on this machine for
codex / claude / opencode / pi / antigravity, preview the exact diff before
writing, install with an automatic timestamped backup, uninstall (precise
strip or backup restore), read the live hook event ring, and probe an
installed hook script end to end.`,
}

var hookStatusCmd = &cobra.Command{
	Use:     "status",
	Short:   "Show the managed-hook footprint per provider (files, versions, backups)",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    hookStatusRun,
}

var hookDiffCmd = &cobra.Command{
	Use:     "diff <provider>",
	Short:   "Preview the unified diff an install/uninstall would write (dry-run, nothing touches disk)",
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE:    hookDiffRun,
}

var hookInstallCmd = &cobra.Command{
	Use:     "install <provider>",
	Short:   "Backup host configs, then install/upgrade the provider's hooks",
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE:    hookInstallRun,
}

var hookUninstallCmd = &cobra.Command{
	Use:     "uninstall <provider>",
	Short:   "Remove the provider's managed hooks (precise strip, or --restore-backup)",
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE:    hookUninstallRun,
}

var hookLogsCmd = &cobra.Command{
	Use:     "logs",
	Short:   "Read the live hook event ring (reports, probes, installs)",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    hookLogsRun,
}

var hookPingCmd = &cobra.Command{
	Use:     "ping <provider>",
	Short:   "Run the installed hook script as a real probe (5s timeout, no block side effects)",
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE:    hookPingRun,
}

func init() {
	hookStatusCmd.Flags().StringVar(&hookStatusProvider, "provider", "", "limit to one provider (codex|claude|opencode|pi|antigravity|all)")
	hookStatusCmd.Flags().BoolVar(&hookStatusJSON, "json", false, "output the full footprint as JSON")

	hookDiffCmd.Flags().StringVar(&hookDiffAction, "action", "install", "which write to preview: install|uninstall")

	hookInstallCmd.Flags().BoolVar(&hookYes, "yes", false, "confirm the write (required: install modifies host agent configs)")

	hookUninstallCmd.Flags().BoolVar(&hookUninstallRestore, "restore-backup", false, "restore host configs from their pre-install backups instead of stripping entries")
	hookUninstallCmd.Flags().BoolVar(&hookYes, "yes", false, "confirm the write (required: uninstall modifies host agent configs)")

	hookLogsCmd.Flags().StringVar(&hookLogsProvider, "provider", "", "filter by provider")
	hookLogsCmd.Flags().BoolVar(&hookLogsErrorsOnly, "errors-only", false, "only events with an error or non-zero exit code")
	hookLogsCmd.Flags().IntVar(&hookLogsLimit, "limit", 50, "show the newest N events (0 = all)")

	hookCmd.AddCommand(hookStatusCmd, hookDiffCmd, hookInstallCmd, hookUninstallCmd, hookLogsCmd, hookPingCmd)
	rootCmd.AddCommand(hookCmd)
}

func buildHookFootprintRequest() wshrpc.HookFootprintRequest {
	return wshrpc.HookFootprintRequest{Provider: strings.TrimSpace(hookStatusProvider)}
}

func buildHookDiffRequest(provider string) wshrpc.HookDiffRequest {
	return wshrpc.HookDiffRequest{Provider: strings.TrimSpace(provider), Action: strings.TrimSpace(hookDiffAction)}
}

func buildHookInstallRequest(provider string) wshrpc.HookInstallRequest {
	return wshrpc.HookInstallRequest{Provider: strings.TrimSpace(provider), Confirm: hookYes}
}

func buildHookUninstallRequest(provider string) wshrpc.HookUninstallRequest {
	return wshrpc.HookUninstallRequest{
		Provider:      strings.TrimSpace(provider),
		RestoreBackup: hookUninstallRestore,
		Confirm:       hookYes,
	}
}

func buildHookEventsRequest() wshrpc.HookEventsRequest {
	return wshrpc.HookEventsRequest{
		Provider:   strings.TrimSpace(hookLogsProvider),
		ErrorsOnly: hookLogsErrorsOnly,
		Limit:      hookLogsLimit,
	}
}

func hookStatusRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("hook status", rtnErr == nil) }()
	res, err := hookFootprintRPC(RpcClient, buildHookFootprintRequest(), &wshrpc.RpcOpts{Timeout: 15000})
	if err != nil {
		return err
	}
	if hookStatusJSON {
		return writeJSONResult(res)
	}
	for _, p := range res.Providers {
		state := "not-installed"
		if p.Installed && p.Current {
			state = "current"
		} else if p.Installed {
			state = "update-available"
		} else if !p.Supported && p.Reason != "" {
			state = "unsupported"
		}
		WriteStdout("%s\t%s\tv%d/%d\t%s\n", p.Provider, state, p.InstalledVersion, p.RequiredVersion, hookReasonOr(p.Reason, "ok"))
		for _, f := range p.Files {
			marker := "user"
			if f.Kind == agenthook.FootprintKindScript || f.Kind == agenthook.FootprintKindPlugin {
				marker = "managed"
			} else if f.ManagedEntries {
				marker = "managed-entries"
			}
			backup := "-"
			if f.BackupPath != "" {
				backup = time.UnixMilli(f.BackupAt).UTC().Format(time.RFC3339)
			}
			WriteStdout("    %-16s %-9s backup=%s %s\n", f.Kind, marker, backup, f.Path)
		}
	}
	return nil
}

func hookReasonOr(reason string, fallback string) string {
	if strings.TrimSpace(reason) == "" {
		return fallback
	}
	return reason
}

func hookDiffRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("hook diff", rtnErr == nil) }()
	if hookDiffAction != agenthook.DiffActionInstall && hookDiffAction != agenthook.DiffActionUninstall {
		return fmt.Errorf("E_USAGE: --action must be %q or %q", agenthook.DiffActionInstall, agenthook.DiffActionUninstall)
	}
	results, err := hookDiffRPC(RpcClient, buildHookDiffRequest(args[0]), &wshrpc.RpcOpts{Timeout: 15000})
	if err != nil {
		return err
	}
	for _, result := range results {
		if !result.HasChanges {
			WriteStdout("%s (%s): no changes\n", result.Provider, result.Action)
			continue
		}
		for _, fileDiff := range result.Files {
			if !fileDiff.Changed {
				continue
			}
			WriteStdout("%s\n", strings.TrimSuffix(fileDiff.UnifiedDiff, "\n"))
		}
	}
	return nil
}

func hookInstallRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("hook install", rtnErr == nil) }()
	if !hookYes {
		return fmt.Errorf("E_FORBIDDEN: install modifies host agent configs; pass --yes")
	}
	results, err := hookInstallRPC(RpcClient, buildHookInstallRequest(args[0]), &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	for _, result := range results {
		WriteStdout("installed %s agent status hook: %s\n", result.Provider, result.HookPath)
		if result.HooksPath != "" {
			WriteStdout("updated hooks: %s\n", result.HooksPath)
		}
		if result.SettingsPath != "" {
			WriteStdout("updated settings: %s\n", result.SettingsPath)
		}
		if result.ConfigPath != "" {
			WriteStdout("updated config: %s\n", result.ConfigPath)
		}
	}
	return nil
}

func hookUninstallRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("hook uninstall", rtnErr == nil) }()
	if !hookYes {
		return fmt.Errorf("E_FORBIDDEN: uninstall modifies host agent configs; pass --yes")
	}
	results, err := hookUninstallRPC(RpcClient, buildHookUninstallRequest(args[0]), &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	for _, result := range results {
		for _, path := range result.RemovedFiles {
			WriteStdout("removed %s\n", path)
		}
		for _, path := range result.RestoredFiles {
			WriteStdout("restored (backup) %s\n", path)
		}
		for _, path := range result.PrunedFiles {
			WriteStdout("pruned managed entries %s\n", path)
		}
		for _, warning := range result.Warnings {
			WriteStdout("warning: %s\n", warning)
		}
	}
	return nil
}

func hookLogsRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("hook logs", rtnErr == nil) }()
	res, err := hookEventsRPC(RpcClient, buildHookEventsRequest(), &wshrpc.RpcOpts{Timeout: 15000})
	if err != nil {
		return err
	}
	for _, ev := range res.Events {
		at := time.UnixMilli(ev.At).UTC().Format(time.RFC3339)
		detail := fmt.Sprintf("provider=%s event=%s", hookReasonOr(ev.Provider, "-"), ev.Event)
		if ev.State != "" {
			detail += fmt.Sprintf(" state=%s", ev.State)
		}
		if ev.BlockId != "" {
			detail += fmt.Sprintf(" block=%s", ev.BlockId)
		}
		if ev.ExitCode != 0 {
			detail += fmt.Sprintf(" exit=%d", ev.ExitCode)
		}
		if ev.DurationMs != 0 {
			detail += fmt.Sprintf(" ms=%d", ev.DurationMs)
		}
		if ev.Error != "" {
			detail += fmt.Sprintf(" error=%q", ev.Error)
		}
		WriteStdout("%s %s\n", at, detail)
	}
	if len(res.Events) == 0 {
		WriteStdout("no hook events (ring capacity %d)\n", res.Capacity)
	}
	return nil
}

func hookPingRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("hook ping", rtnErr == nil) }()
	res, err := hookPingRPC(RpcClient, wshrpc.HookPingRequest{Provider: strings.TrimSpace(args[0])}, &wshrpc.RpcOpts{Timeout: 15000})
	if err != nil {
		return err
	}
	status := "ok"
	if res.TimedOut {
		status = "timeout"
	} else if !res.Ok {
		status = "failed"
	}
	WriteStdout("%s\t%s\texit=%d\trtt=%dms\n", res.Provider, status, res.ExitCode, res.RttMs)
	if res.HookPath != "" {
		WriteStdout("hook: %s\n", res.HookPath)
	}
	if res.Stdout != "" {
		WriteStdout("stdout: %s\n", strings.TrimSuffix(res.Stdout, "\n"))
	}
	if res.Stderr != "" {
		WriteStdout("stderr: %s\n", strings.TrimSuffix(res.Stderr, "\n"))
	}
	if res.Error != "" {
		WriteStdout("error: %s\n", res.Error)
	}
	return nil
}
