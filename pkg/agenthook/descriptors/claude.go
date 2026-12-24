// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package descriptors

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
)

// claude.go owns the Claude Code integration:
//
//   - <CLAUDE_CONFIG_DIR>/hooks/snorkeling-agent-status.{ps1,sh} (managed hook script)
//   - <CLAUDE_CONFIG_DIR>/settings.json                          (structured key merge)
//
// Moved from pkg/agentstatus/hookinstall.go (Pack P3), behavior unchanged.

func claudeConfigDir() (string, error) {
	return agenthook.ConfigDirFromEnvOrHome(agenthook.ClaudeConfigEnvVar, ".claude")
}

func ClaudeHookSpecs() []agenthook.HookSpec {
	return []agenthook.HookSpec{
		{Event: "SessionStart", Action: stateIdle, Phase: phaseNone, Matcher: "*"},
		{Event: "UserPromptSubmit", Action: stateWorking, Phase: phaseThinking, Matcher: "*"},
		{Event: "PreToolUse", Action: stateWorking, Phase: phaseTool, Matcher: "*"},
		{Event: "PermissionRequest", Action: stateBlocked, Phase: phaseApproval, Matcher: "*"},
		{Event: "Stop", Action: stateIdle, Phase: phaseNone, Matcher: "*"},
		{Event: "SessionEnd", Action: stateRelease, Phase: phaseNone, Matcher: "*"},
	}
}

func ClaudeHookCommand(path string, action string, phase string) string {
	if runtime.GOOS == "windows" {
		return fmt.Sprintf(`powershell -NoProfile -ExecutionPolicy Bypass -File "%s" "%s" "%s"`, path, action, phase)
	}
	return agenthook.HookCommand(path, action, phase)
}

func claudeHookCommandsInstalled(settingsPath string, hookPath string) bool {
	for _, spec := range ClaudeHookSpecs() {
		if !agenthook.CommandHookInstalled(settingsPath, spec.Event, ClaudeHookCommand(hookPath, spec.Action, spec.Phase)) {
			return false
		}
	}
	return true
}

// InstallClaude is the legacy install entry (no backup).
func InstallClaude() (agenthook.HookInstallResult, error) {
	dir, err := claudeConfigDir()
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	if !agenthook.IsDir(dir) {
		return agenthook.HookInstallResult{}, fmt.Errorf("claude config directory not found at %s. install Claude Code first", dir)
	}

	hooksDir := filepath.Join(dir, "hooks")
	if err := os.MkdirAll(hooksDir, 0o755); err != nil {
		return agenthook.HookInstallResult{}, err
	}
	hookPath := filepath.Join(hooksDir, agenthook.ClaudeHookInstallName())
	if err := agenthook.WriteHookScriptContent(hookPath, agenthook.AgentStatusHookScript(agenthook.HookTargetClaude)); err != nil {
		return agenthook.HookInstallResult{}, err
	}

	settingsPath := filepath.Join(dir, "settings.json")
	settings, err := agenthook.ReadJSONObjectFile(settingsPath)
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	hooks, err := agenthook.EnsureHooksObject(settings, settingsPath)
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	agenthook.PruneManagedCommandHooks(hooks)
	for _, spec := range ClaudeHookSpecs() {
		if err := agenthook.EnsureCommandHook(hooks, spec.Event, ClaudeHookCommand(hookPath, spec.Action, spec.Phase), 10, spec.Matcher); err != nil {
			return agenthook.HookInstallResult{}, err
		}
	}
	if err := agenthook.WriteJSONObjectFile(settingsPath, settings); err != nil {
		return agenthook.HookInstallResult{}, err
	}

	return agenthook.HookInstallResult{
		Provider:     agenthook.HookTargetClaude,
		HookPath:     hookPath,
		SettingsPath: settingsPath,
	}, nil
}

func CheckClaude() agenthook.HookStatus {
	status := agenthook.HookStatus{
		Provider:        agenthook.HookTargetClaude,
		RequiredVersion: agenthook.HookInstallVersion,
	}
	dir, err := claudeConfigDir()
	if err != nil {
		status.Reason = err.Error()
		status.NeedsInstall = true
		return status
	}
	status.HookPath = filepath.Join(dir, "hooks", agenthook.ClaudeHookInstallName())
	status.SettingsPath = filepath.Join(dir, "settings.json")
	if !agenthook.IsDir(dir) {
		status.Reason = fmt.Sprintf("claude config directory not found at %s", dir)
		status.NeedsInstall = true
		return status
	}
	status.Supported = true
	script, err := os.ReadFile(status.HookPath)
	if err != nil {
		if os.IsNotExist(err) {
			status.Reason = "hook script not installed"
		} else {
			status.Reason = err.Error()
		}
		status.NeedsInstall = true
		return status
	}
	status.Installed = true
	status.InstalledVersion = agenthook.HookScriptVersion(string(script))
	hookOk := strings.Contains(string(script), agenthook.IntegrationIdMarker+agenthook.HookTargetClaude) &&
		status.InstalledVersion >= agenthook.HookInstallVersion &&
		!strings.Contains(string(script), `[ "${WAVETERM:-}" = "1" ]`) &&
		!strings.Contains(string(script), `start "" /b`)
	settingsOk := claudeHookCommandsInstalled(status.SettingsPath, status.HookPath)
	status.Current = hookOk && settingsOk
	status.NeedsInstall = !status.Current
	if !status.Current {
		if !hookOk {
			status.Reason = "hook script is missing or outdated"
		} else {
			status.Reason = "claude hook commands are missing"
		}
	}
	return status
}

func claudeDescriptor() agenthook.HookDescriptor {
	return agenthook.HookDescriptor{
		Provider: agenthook.HookTargetClaude,
		Install:  InstallClaude,
		Check:    CheckClaude,
		BackupTargets: func() []string {
			dir, err := claudeConfigDir()
			if err != nil {
				return nil
			}
			return []string{filepath.Join(dir, "settings.json")}
		},
		Footprint: func(status agenthook.HookStatus) agenthook.ProviderFootprint {
			footprint := agenthook.ProviderFootprint{
				Provider:         status.Provider,
				Supported:        status.Supported,
				Installed:        status.Installed,
				Current:          status.Current,
				NeedsInstall:     status.NeedsInstall,
				Reason:           status.Reason,
				InstalledVersion: status.InstalledVersion,
				RequiredVersion:  status.RequiredVersion,
				HookPath:         status.HookPath,
			}
			footprint.Files = append(footprint.Files,
				scriptFileFootprint(status.Provider, status.HookPath, agenthook.FootprintKindScript, agenthook.HookTargetClaude),
				hostJSONFootprint(status.Provider, status.SettingsPath, claudeHookCommandsInstalled(status.SettingsPath, status.HookPath)),
			)
			return footprint
		},
		DiffInstall: func() ([]agenthook.HookFileDiff, error) {
			dir, err := claudeConfigDir()
			if err != nil {
				return nil, err
			}
			settingsPath := filepath.Join(dir, "settings.json")
			hookPath := filepath.Join(dir, "hooks", agenthook.ClaudeHookInstallName())
			before, _ := agenthook.ReadOptionalFile(settingsPath)
			after, _, err := agenthook.PlanJSONTransform([]byte(before), func(data map[string]any) error {
				hooks, err := agenthook.EnsureHooksObject(data, settingsPath)
				if err != nil {
					return err
				}
				agenthook.PruneManagedCommandHooks(hooks)
				for _, spec := range ClaudeHookSpecs() {
					if err := agenthook.EnsureCommandHook(hooks, spec.Event, ClaudeHookCommand(hookPath, spec.Action, spec.Phase), 10, spec.Matcher); err != nil {
						return err
					}
				}
				return nil
			})
			if err != nil {
				return nil, err
			}
			return []agenthook.HookFileDiff{agenthook.DiffJSONFile(settingsPath, before, string(after))}, nil
		},
		DiffUninstall: func() ([]agenthook.HookFileDiff, error) {
			dir, err := claudeConfigDir()
			if err != nil {
				return nil, err
			}
			settingsPath := filepath.Join(dir, "settings.json")
			before, err := agenthook.ReadOptionalFile(settingsPath)
			if err != nil {
				return nil, err
			}
			if before == "" {
				return nil, nil
			}
			after, _, err := agenthook.PlanJSONTransform([]byte(before), func(data map[string]any) error {
				agenthook.StripManagedHooks(data)
				return nil
			})
			if err != nil {
				return nil, err
			}
			return []agenthook.HookFileDiff{agenthook.DiffJSONFile(settingsPath, before, string(after))}, nil
		},
		Uninstall: func(opts agenthook.UninstallOptions) (agenthook.HookUninstallResult, error) {
			result := agenthook.HookUninstallResult{Provider: agenthook.HookTargetClaude}
			dir, err := claudeConfigDir()
			if err != nil {
				return result, err
			}
			hookPath := filepath.Join(dir, "hooks", agenthook.ClaudeHookInstallName())
			if removed, err := removeManagedFile(hookPath); err != nil {
				return result, err
			} else if removed != "" {
				result.RemovedFiles = append(result.RemovedFiles, removed)
			}
			settingsPath := filepath.Join(dir, "settings.json")
			action, err := restoreOrStrip(agenthook.HookTargetClaude, settingsPath, opts.RestoreBackup, agenthook.StripManagedHooks)
			if err != nil {
				return result, err
			}
			switch action {
			case "restored":
				result.RestoredFiles = append(result.RestoredFiles, settingsPath)
			case "pruned":
				result.PrunedFiles = append(result.PrunedFiles, settingsPath)
			case "removed":
				result.RemovedFiles = append(result.RemovedFiles, settingsPath)
			}
			return result, nil
		},
		Probe: func() (agenthook.HookPingResult, error) {
			dir, err := claudeConfigDir()
			if err != nil {
				return agenthook.HookPingResult{}, err
			}
			hookPath := filepath.Join(dir, "hooks", agenthook.ClaudeHookInstallName())
			name, args := agenthook.ProbeScriptCommand(hookPath)
			result, err := agenthook.RunProbe(context.Background(), name, args, agenthook.HookProbeTimeout, agenthook.HookTargetClaude)
			if err == nil {
				result.HookPath = hookPath
			}
			return result, err
		},
	}
}
