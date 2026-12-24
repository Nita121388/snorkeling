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

// antigravity.go owns the Antigravity CLI (agy) integration:
//
//   - <hooks-dir>/hooks/snorkeling-agent-status-antigravity.{ps1,sh} (managed hook script)
//   - <hooks-dir>/hooks.json                                     (one managed entry)
//
// Moved from pkg/agentstatus/hookinstall.go (Pack P3), behavior unchanged.

func AntigravityCliDir() (string, error) {
	if value := strings.TrimSpace(os.Getenv(agenthook.AntigravityCliDirEnvVar)); value != "" {
		return agenthook.ExpandTilde(value)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".gemini", "antigravity-cli"), nil
}

func AntigravityHooksDir() (string, error) {
	if value := strings.TrimSpace(os.Getenv(agenthook.AntigravityHooksDirEnvVar)); value != "" {
		return agenthook.ExpandTilde(value)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".gemini", "config"), nil
}

func AntigravityHookInstallName() string {
	if runtime.GOOS == "windows" {
		return agenthook.HookInstallBaseName + "-antigravity.ps1"
	}
	return agenthook.HookInstallBaseName + "-antigravity.sh"
}

func AntigravityHookSpecs() []agenthook.HookSpec {
	return []agenthook.HookSpec{
		{Event: "SessionStart", Action: stateWorking, Phase: phaseThinking},
		{Event: "PreInvocation", Action: stateWorking, Phase: phaseThinking},
		{Event: "PreToolUse", Action: stateWorking, Phase: phaseTool, Matcher: "*"},
		{Event: "PostToolUse", Action: stateWorking, Phase: phaseThinking, Matcher: "*"},
		{Event: "Stop", Action: stateIdle, Phase: phaseNone},
	}
}

// AntigravityHookEntry 生成 agy（Antigravity CLI）接受的 hooks.json entry。
//
// 结构契约（N-1203，官方文档 https://antigravity.google/docs/hooks + agy 1.5.22
// `plugin validate` 离线逐变体验证，黄金夹具 fixtures/antigravity-hooks-entry.json）：
//   - 工具事件（PreToolUse / PostToolUse，spec.Matcher != ""）→ 条目是
//     { "matcher": "*", "hooks": [ { type, command, timeout } ] }
//   - 非工具事件（SessionStart / PreInvocation / Stop）→ 条目是**裸 handler**
//     { "type": "command", "command": ..., "timeout": ... }。
//     给它们套 matcher/hooks 包装会被 agy 当 handler 解析，报
//     「invalid hook ...: command hook must specify 'command'」并**跳过整个
//     hooks.json**（2026-12-03 生产事故根因：hook 从未触发，状态永不更新）。
func AntigravityHookEntry(hookPath string) map[string]any {
	entry := map[string]any{
		"enabled": true,
	}
	for _, spec := range AntigravityHookSpecs() {
		handler := map[string]any{
			"type":    "command",
			"command": ClaudeHookCommand(hookPath, spec.Action, spec.Phase),
			"timeout": 10,
		}
		if spec.Matcher != "" {
			// 工具事件：matcher + hooks 包装。
			entry[spec.Event] = []any{map[string]any{
				"matcher": spec.Matcher,
				"hooks":   []any{handler},
			}}
		} else {
			// 非工具事件：裸 handler，绝不套包装（见函数注释）。
			entry[spec.Event] = []any{handler}
		}
	}
	return entry
}

// AntigravityEventCommands 从一个事件条目数组里抽出全部 command 字符串，
// 同时容忍包装式（rule.hooks[].command）与裸式（item.command）两种形态 ——
// 这样 check 逻辑不用关心某个事件属于哪一类。
func AntigravityEventCommands(items []any) []string {
	var cmds []string
	for _, item := range items {
		obj, ok := item.(map[string]any)
		if !ok {
			continue
		}
		if handlerList, ok := obj["hooks"].([]any); ok {
			for _, h := range handlerList {
				if hm, ok := h.(map[string]any); ok {
					if cmd, _ := hm["command"].(string); cmd != "" {
						cmds = append(cmds, cmd)
					}
				}
			}
			continue
		}
		if cmd, _ := obj["command"].(string); cmd != "" {
			cmds = append(cmds, cmd)
		}
	}
	return cmds
}

func AntigravityHookCommandsInstalled(hooksPath string, hookPath string) bool {
	root, err := agenthook.ReadJSONObjectFile(hooksPath)
	if err != nil {
		return false
	}
	entry, ok := root[agenthook.AntigravityHookEntryName].(map[string]any)
	if !ok {
		return false
	}
	for _, spec := range AntigravityHookSpecs() {
		wantCmd := ClaudeHookCommand(hookPath, spec.Action, spec.Phase)
		rawList, ok := entry[spec.Event].([]any)
		if !ok || len(rawList) == 0 {
			return false
		}
		matched := false
		for _, cmd := range AntigravityEventCommands(rawList) {
			if cmd == wantCmd {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}
	return true
}

// InstallAntigravity is the legacy install entry (no backup).
func InstallAntigravity() (agenthook.HookInstallResult, error) {
	cliDir, err := AntigravityCliDir()
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	if !agenthook.IsDir(cliDir) {
		return agenthook.HookInstallResult{}, fmt.Errorf("antigravity config directory not found at %s. install Antigravity CLI first", cliDir)
	}
	hooksDir, err := AntigravityHooksDir()
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	scriptsDir := filepath.Join(hooksDir, "hooks")
	if err := os.MkdirAll(scriptsDir, 0o755); err != nil {
		return agenthook.HookInstallResult{}, err
	}
	hookPath := filepath.Join(scriptsDir, AntigravityHookInstallName())
	if err := agenthook.WriteHookScriptContent(hookPath, agenthook.AgentStatusHookScript(agenthook.HookTargetAntigravity)); err != nil {
		return agenthook.HookInstallResult{}, err
	}
	hooksPath := filepath.Join(hooksDir, "hooks.json")
	root, err := agenthook.ReadJSONObjectFile(hooksPath)
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	root[agenthook.AntigravityHookEntryName] = AntigravityHookEntry(hookPath)
	if err := agenthook.WriteJSONObjectFile(hooksPath, root); err != nil {
		return agenthook.HookInstallResult{}, err
	}
	return agenthook.HookInstallResult{
		Provider:  agenthook.HookTargetAntigravity,
		HookPath:  hookPath,
		HooksPath: hooksPath,
	}, nil
}

func CheckAntigravity() agenthook.HookStatus {
	status := agenthook.HookStatus{
		Provider:        agenthook.HookTargetAntigravity,
		RequiredVersion: agenthook.HookInstallVersion,
	}
	cliDir, err := AntigravityCliDir()
	if err != nil {
		status.Reason = err.Error()
		status.NeedsInstall = true
		return status
	}
	hooksDir, err := AntigravityHooksDir()
	if err != nil {
		status.Reason = err.Error()
		status.NeedsInstall = true
		return status
	}
	status.HookPath = filepath.Join(hooksDir, "hooks", AntigravityHookInstallName())
	status.HooksPath = filepath.Join(hooksDir, "hooks.json")
	if !agenthook.IsDir(cliDir) {
		status.Reason = fmt.Sprintf("antigravity config directory not found at %s", cliDir)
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
	hookOk := strings.Contains(string(script), agenthook.IntegrationIdMarker+agenthook.HookTargetAntigravity) &&
		status.InstalledVersion >= agenthook.HookInstallVersion
	hooksFileOk := AntigravityHookCommandsInstalled(status.HooksPath, status.HookPath)
	status.Current = hookOk && hooksFileOk
	status.NeedsInstall = !status.Current
	if !status.Current {
		if !hookOk {
			status.Reason = "hook script is missing or outdated"
		} else {
			status.Reason = "antigravity hook commands are missing"
		}
	}
	return status
}

func antigravityDescriptor() agenthook.HookDescriptor {
	return agenthook.HookDescriptor{
		Provider: agenthook.HookTargetAntigravity,
		Install:  InstallAntigravity,
		Check:    CheckAntigravity,
		BackupTargets: func() []string {
			hooksDir, err := AntigravityHooksDir()
			if err != nil {
				return nil
			}
			return []string{filepath.Join(hooksDir, "hooks.json")}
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
			managedEntries := false
			if root, err := agenthook.ReadJSONObjectFile(status.HooksPath); err == nil {
				_, managedEntries = root[agenthook.AntigravityHookEntryName].(map[string]any)
			}
			footprint.Files = append(footprint.Files,
				scriptFileFootprint(status.Provider, status.HookPath, agenthook.FootprintKindScript, agenthook.HookTargetAntigravity),
				hostJSONFootprint(status.Provider, status.HooksPath, managedEntries))
			return footprint
		},
		DiffInstall: func() ([]agenthook.HookFileDiff, error) {
			hooksDir, err := AntigravityHooksDir()
			if err != nil {
				return nil, err
			}
			hooksPath := filepath.Join(hooksDir, "hooks.json")
			hookPath := filepath.Join(hooksDir, "hooks", AntigravityHookInstallName())
			before, _ := agenthook.ReadOptionalFile(hooksPath)
			after, _, err := agenthook.PlanJSONTransform([]byte(before), func(data map[string]any) error {
				data[agenthook.AntigravityHookEntryName] = AntigravityHookEntry(hookPath)
				return nil
			})
			if err != nil {
				return nil, err
			}
			return []agenthook.HookFileDiff{agenthook.DiffJSONFile(hooksPath, before, string(after))}, nil
		},
		DiffUninstall: func() ([]agenthook.HookFileDiff, error) {
			hooksDir, err := AntigravityHooksDir()
			if err != nil {
				return nil, err
			}
			hooksPath := filepath.Join(hooksDir, "hooks.json")
			before, err := agenthook.ReadOptionalFile(hooksPath)
			if err != nil || before == "" {
				return nil, nil
			}
			root, err := agenthook.ReadJSONObjectFile(hooksPath)
			if err != nil {
				return nil, err
			}
			if _, ok := root[agenthook.AntigravityHookEntryName]; !ok {
				return nil, nil
			}
			after, _, err := agenthook.PlanJSONTransform([]byte(before), func(data map[string]any) error {
				delete(data, agenthook.AntigravityHookEntryName)
				return nil
			})
			if err != nil {
				return nil, err
			}
			return []agenthook.HookFileDiff{agenthook.DiffJSONFile(hooksPath, before, string(after))}, nil
		},
		Uninstall: func(opts agenthook.UninstallOptions) (agenthook.HookUninstallResult, error) {
			result := agenthook.HookUninstallResult{Provider: agenthook.HookTargetAntigravity}
			hooksDir, err := AntigravityHooksDir()
			if err != nil {
				return result, err
			}
			hookPath := filepath.Join(hooksDir, "hooks", AntigravityHookInstallName())
			if removed, err := removeManagedFile(hookPath); err != nil {
				return result, err
			} else if removed != "" {
				result.RemovedFiles = append(result.RemovedFiles, removed)
			}
			hooksPath := filepath.Join(hooksDir, "hooks.json")
			action, err := restoreOrStrip(agenthook.HookTargetAntigravity, hooksPath, opts.RestoreBackup, func(data map[string]any) {
				delete(data, agenthook.AntigravityHookEntryName)
			})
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
			return result, nil
		},
		Probe: func() (agenthook.HookPingResult, error) {
			hooksDir, err := AntigravityHooksDir()
			if err != nil {
				return agenthook.HookPingResult{}, err
			}
			hookPath := filepath.Join(hooksDir, "hooks", AntigravityHookInstallName())
			name, args := agenthook.ProbeScriptCommand(hookPath)
			result, err := agenthook.RunProbe(context.Background(), name, args, agenthook.HookProbeTimeout, agenthook.HookTargetAntigravity)
			if err == nil {
				result.HookPath = hookPath
			}
			return result, err
		},
	}
}
