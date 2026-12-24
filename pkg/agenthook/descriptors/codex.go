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

// codex.go owns the Codex CLI integration:
//
//   - <CODEX_HOME>/snorkeling-agent-status.{cmd,sh}   (managed hook script)
//   - <CODEX_HOME>/hooks.json                          (structured key merge)
//   - <CODEX_HOME>/config.toml                         ([features] hooks flag)
//
// Moved from pkg/agentstatus/hookinstall.go (Pack P3), behavior unchanged.

func codexConfigDir() (string, error) {
	return agenthook.ConfigDirFromEnvOrHome(agenthook.CodexHomeEnvVar, ".codex")
}

func CodexHookSpecs() []agenthook.HookSpec {
	return []agenthook.HookSpec{
		{Event: "SessionStart", Action: stateIdle, Phase: phaseNone},
		{Event: "UserPromptSubmit", Action: stateWorking, Phase: phaseThinking},
		{Event: "PreToolUse", Action: stateWorking, Phase: phaseTool},
		{Event: "PermissionRequest", Action: stateBlocked, Phase: phaseApproval},
		{Event: "Stop", Action: stateIdle, Phase: phaseNone},
	}
}

func CodexHookCommand(path string, spec agenthook.HookSpec) string {
	if runtime.GOOS == "windows" {
		return fmt.Sprintf(`cmd.exe /d /q /c "call ""%s"" %s %s >nul 2>nul & exit /b 0"`, path, spec.Action, spec.Phase)
	}
	return fmt.Sprintf("bash %s %s %s >/dev/null 2>&1; exit 0", agenthook.ShellSingleQuote(path), spec.Action, spec.Phase)
}

func codexHookCommandsInstalled(hooksPath string, hookPath string) bool {
	for _, spec := range CodexHookSpecs() {
		if !agenthook.CommandHookInstalled(hooksPath, spec.Event, CodexHookCommand(hookPath, spec)) {
			return false
		}
	}
	return true
}

// InstallCodex is the legacy install entry (no backup; see engine
// InstallWithBackup for the admin path).
func InstallCodex() (agenthook.HookInstallResult, error) {
	dir, err := codexConfigDir()
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	if !agenthook.IsDir(dir) {
		return agenthook.HookInstallResult{}, fmt.Errorf("codex config directory not found at %s. install Codex first", dir)
	}

	hookPath := filepath.Join(dir, agenthook.HookInstallName())
	if err := agenthook.WriteHookScriptContent(hookPath, agenthook.AgentStatusHookScript(agenthook.HookTargetCodex)); err != nil {
		return agenthook.HookInstallResult{}, err
	}

	hooksPath := filepath.Join(dir, "hooks.json")
	hooksFile, err := agenthook.ReadJSONObjectFile(hooksPath)
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	hooks, err := agenthook.EnsureHooksObject(hooksFile, hooksPath)
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	agenthook.PruneManagedCommandHooks(hooks)
	for _, spec := range CodexHookSpecs() {
		if err := agenthook.EnsureCommandHook(hooks, spec.Event, CodexHookCommand(hookPath, spec), 10, ""); err != nil {
			return agenthook.HookInstallResult{}, err
		}
	}
	if err := agenthook.WriteJSONObjectFile(hooksPath, hooksFile); err != nil {
		return agenthook.HookInstallResult{}, err
	}

	configPath := filepath.Join(dir, "config.toml")
	existingConfig, err := agenthook.ReadOptionalFile(configPath)
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	newConfig := agenthook.BuildCodexConfigWithHooks(existingConfig)
	if newConfig != existingConfig {
		if err := os.WriteFile(configPath, []byte(newConfig), 0o644); err != nil {
			return agenthook.HookInstallResult{}, err
		}
	}

	return agenthook.HookInstallResult{
		Provider:   agenthook.HookTargetCodex,
		HookPath:   hookPath,
		HooksPath:  hooksPath,
		ConfigPath: configPath,
	}, nil
}

func CheckCodex() agenthook.HookStatus {
	status := agenthook.HookStatus{
		Provider:        agenthook.HookTargetCodex,
		RequiredVersion: agenthook.HookInstallVersion,
	}
	dir, err := codexConfigDir()
	if err != nil {
		status.Reason = err.Error()
		status.NeedsInstall = true
		return status
	}
	status.HookPath = filepath.Join(dir, agenthook.HookInstallName())
	status.HooksPath = filepath.Join(dir, "hooks.json")
	status.ConfigPath = filepath.Join(dir, "config.toml")
	if !agenthook.IsDir(dir) {
		status.Reason = fmt.Sprintf("codex config directory not found at %s", dir)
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
	scriptText := string(script)
	status.InstalledVersion = agenthook.HookScriptVersion(scriptText)
	hookOk := strings.Contains(scriptText, agenthook.IntegrationIdMarker+agenthook.HookTargetCodex) &&
		status.InstalledVersion >= agenthook.HookInstallVersion &&
		!strings.Contains(scriptText, `[ "${WAVETERM:-}" = "1" ]`) &&
		!strings.Contains(scriptText, `start "" /b`)
	hooksOk := codexHookCommandsInstalled(status.HooksPath, status.HookPath)
	status.ConfigHooksEnabled = agenthook.CodexConfigHooksEnabled(status.ConfigPath)
	status.Current = hookOk && hooksOk && status.ConfigHooksEnabled
	status.NeedsInstall = !status.Current
	if !status.Current {
		switch {
		case !hookOk:
			status.Reason = "hook script is missing or outdated"
		case !hooksOk:
			status.Reason = "codex hook commands are missing"
		case !status.ConfigHooksEnabled:
			status.Reason = "codex hooks feature is disabled"
		}
	}
	return status
}

func codexDescriptor() agenthook.HookDescriptor {
	return agenthook.HookDescriptor{
		Provider: agenthook.HookTargetCodex,
		Install:  InstallCodex,
		Check:    CheckCodex,
		BackupTargets: func() []string {
			dir, err := codexConfigDir()
			if err != nil {
				return nil
			}
			return []string{filepath.Join(dir, "hooks.json"), filepath.Join(dir, "config.toml")}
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
				scriptFileFootprint(status.Provider, status.HookPath, agenthook.FootprintKindScript, agenthook.HookTargetCodex))
			hooksRow := hostJSONFootprint(status.Provider, status.HooksPath, codexHookCommandsInstalled(status.HooksPath, status.HookPath))
			footprint.Files = append(footprint.Files, hooksRow)
			if status.ConfigPath != "" {
				row := agenthook.ManagedFileFootprint{
					Provider:        status.Provider,
					Path:            status.ConfigPath,
					Kind:            agenthook.FootprintKindHostTOML,
					RequiredVersion: agenthook.HookInstallVersion,
					ManagedEntries:  status.ConfigHooksEnabled,
				}
				if info, err := os.Stat(status.ConfigPath); err == nil && info.Mode().IsRegular() {
					row.Exists = true
				}
				if backup, ok := agenthook.LatestBackup(status.Provider, status.ConfigPath); ok {
					row.BackupPath = backup.Path
					row.BackupAt = backup.ModTime.UnixMilli()
				}
				footprint.Files = append(footprint.Files, row)
			}
			return footprint
		},
		DiffInstall: func() ([]agenthook.HookFileDiff, error) {
			dir, err := codexConfigDir()
			if err != nil {
				return nil, err
			}
			hooksPath := filepath.Join(dir, "hooks.json")
			hookPath := filepath.Join(dir, agenthook.HookInstallName())
			before, _ := agenthook.ReadOptionalFile(hooksPath)
			after, _, err := agenthook.PlanJSONTransform([]byte(before), func(data map[string]any) error {
				hooks, err := agenthook.EnsureHooksObject(data, hooksPath)
				if err != nil {
					return err
				}
				agenthook.PruneManagedCommandHooks(hooks)
				for _, spec := range CodexHookSpecs() {
					if err := agenthook.EnsureCommandHook(hooks, spec.Event, CodexHookCommand(hookPath, spec), 10, ""); err != nil {
						return err
					}
				}
				return nil
			})
			if err != nil {
				return nil, err
			}
			diffs := []agenthook.HookFileDiff{agenthook.DiffJSONFile(hooksPath, before, string(after))}
			configPath := filepath.Join(dir, "config.toml")
			configBefore, _ := agenthook.ReadOptionalFile(configPath)
			configAfter := agenthook.BuildCodexConfigWithHooks(configBefore)
			diffs = append(diffs, agenthook.DiffTOMLFile(configPath, configBefore, configAfter))
			return diffs, nil
		},
		DiffUninstall: func() ([]agenthook.HookFileDiff, error) {
			dir, err := codexConfigDir()
			if err != nil {
				return nil, err
			}
			hooksPath := filepath.Join(dir, "hooks.json")
			before, err := agenthook.ReadOptionalFile(hooksPath)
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
			// Precise uninstall does not touch [features] hooks (the user may
			// have their own codex hooks); --restore-backup reverts it.
			return []agenthook.HookFileDiff{agenthook.DiffJSONFile(hooksPath, before, string(after))}, nil
		},
		Uninstall: func(opts agenthook.UninstallOptions) (agenthook.HookUninstallResult, error) {
			result := agenthook.HookUninstallResult{Provider: agenthook.HookTargetCodex}
			dir, err := codexConfigDir()
			if err != nil {
				return result, err
			}
			hookPath := filepath.Join(dir, agenthook.HookInstallName())
			if removed, err := removeManagedFile(hookPath); err != nil {
				return result, err
			} else if removed != "" {
				result.RemovedFiles = append(result.RemovedFiles, removed)
			}
			hooksPath := filepath.Join(dir, "hooks.json")
			action, err := restoreOrStrip(agenthook.HookTargetCodex, hooksPath, opts.RestoreBackup, agenthook.StripManagedHooks)
			if err != nil {
				return result, err
			}
			switch action {
			case "restored":
				result.RestoredFiles = append(result.RestoredFiles, hooksPath)
			case "pruned":
				result.PrunedFiles = append(result.PrunedFiles, hooksPath)
			case "removed":
				result.RemovedFiles = append(result.RemovedFiles, hooksPath)
			}
			configPath := filepath.Join(dir, "config.toml")
			if opts.RestoreBackup {
				if backup, ok := agenthook.LatestBackup(agenthook.HookTargetCodex, configPath); ok {
					if _, err := agenthook.RestoreBackup(agenthook.HookTargetCodex, configPath); err != nil {
						return result, err
					}
					_ = backup
					result.RestoredFiles = append(result.RestoredFiles, configPath)
				}
			} else {
				result.Warnings = append(result.Warnings,
					fmt.Sprintf("%s: [features] hooks flag left as-is (use --restore-backup to revert config.toml)", configPath))
			}
			return result, nil
		},
		Probe: func() (agenthook.HookPingResult, error) {
			dir, err := codexConfigDir()
			if err != nil {
				return agenthook.HookPingResult{}, err
			}
			hookPath := filepath.Join(dir, agenthook.HookInstallName())
			name, args := agenthook.ProbeScriptCommand(hookPath)
			result, err := agenthook.RunProbe(context.Background(), name, args, agenthook.HookProbeTimeout, agenthook.HookTargetCodex)
			if err == nil {
				result.HookPath = hookPath
			}
			return result, err
		},
	}
}
