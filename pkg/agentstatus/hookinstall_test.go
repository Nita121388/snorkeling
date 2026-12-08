// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentstatus

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
)

func TestInstallCodexHooksWritesScriptHooksAndConfig(t *testing.T) {
	tmpDir := t.TempDir()
	codexDir := filepath.Join(tmpDir, ".codex")
	if err := os.MkdirAll(codexDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(codexDir, "config.toml"), []byte("[features]\ncodex_hooks = true\nother = true\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv(codexHomeEnvVar, codexDir)

	result, err := InstallCodexHooks()
	if err != nil {
		t.Fatalf("InstallCodexHooks returned error: %v", err)
	}
	if result.Provider != HookTargetCodex {
		t.Fatalf("unexpected provider: %+v", result)
	}
	script, err := os.ReadFile(result.HookPath)
	if err != nil {
		t.Fatal(err)
	}
	expectedScriptToken := "wsh_bin"
	if runtime.GOOS == "windows" {
		expectedScriptToken = "WSH_BIN"
	}
	if !strings.Contains(string(script), expectedScriptToken) || !strings.Contains(string(script), "--provider") {
		t.Fatalf("hook script missing expected wsh call:\n%s", string(script))
	}
	if runtime.GOOS == "windows" && strings.Contains(string(script), "ReadToEnd") {
		t.Fatalf("windows hook script must not block while reading stdin:\n%s", string(script))
	}
	if runtime.GOOS == "windows" && strings.Contains(string(script), "powershell.exe") {
		t.Fatalf("windows hook command must not require PowerShell startup:\n%s", string(script))
	}
	if runtime.GOOS == "windows" && strings.Contains(string(script), "Get-Command") {
		t.Fatalf("windows hook script must not scan PATH while resolving wsh:\n%s", string(script))
	}
	if runtime.GOOS == "windows" && strings.Contains(string(script), `start "" /b`) {
		t.Fatalf("windows hook script must not background wsh with start /b:\n%s", string(script))
	}
	if strings.Contains(string(script), "%!(EXTRA") {
		t.Fatalf("hook script contains fmt residue:\n%s", string(script))
	}
	if strings.Contains(string(script), `[ "${WAVETERM:-}" = "1" ]`) {
		t.Fatalf("hook script should not require legacy WAVETERM=1:\n%s", string(script))
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(result.HookPath)
		if err != nil {
			t.Fatal(err)
		}
		if info.Mode()&0o111 == 0 {
			t.Fatalf("expected hook script to be executable, mode=%v", info.Mode())
		}
	}

	var hooksFile map[string]any
	hooksBytes, err := os.ReadFile(result.HooksPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(hooksBytes, &hooksFile); err != nil {
		t.Fatal(err)
	}
	hooks := hooksFile["hooks"].(map[string]any)
	if _, ok := hooks["PreToolUse"].([]any); !ok {
		t.Fatalf("expected PreToolUse hook in %#v", hooks)
	}
	if !commandHookInstalled(result.HooksPath, "PreToolUse", codexHookCommand(result.HookPath, agentStatusHookSpec{event: "PreToolUse", action: StateWorking, phase: PhaseTool})) {
		t.Fatalf("expected PreToolUse hook command to include tool phase")
	}
	if runtime.GOOS == "windows" && strings.Contains(codexHookCommand(result.HookPath, agentStatusHookSpec{event: "PreToolUse", action: StateWorking, phase: PhaseTool}), "powershell.exe") {
		t.Fatalf("windows hook command must not use PowerShell")
	}
	config, err := os.ReadFile(result.ConfigPath)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(config), "hooks = true") || strings.Contains(string(config), "codex_hooks") {
		t.Fatalf("unexpected config:\n%s", string(config))
	}

	statusResult, err := CheckHooks(HookTargetCodex)
	if err != nil {
		t.Fatalf("CheckHooks returned error: %v", err)
	}
	if len(statusResult.Statuses) != 1 || !statusResult.Statuses[0].Current || statusResult.Statuses[0].NeedsInstall {
		t.Fatalf("expected installed codex hook to be current: %+v", statusResult)
	}
}

func TestCheckCodexHooksDetectsLegacyScript(t *testing.T) {
	tmpDir := t.TempDir()
	codexDir := filepath.Join(tmpDir, ".codex")
	if err := os.MkdirAll(codexDir, 0o755); err != nil {
		t.Fatal(err)
	}
	legacyScript := "# SNORKELING_AGENT_STATUS_INTEGRATION_ID=codex\n# SNORKELING_AGENT_STATUS_INTEGRATION_VERSION=1\n[ \"${WAVETERM:-}\" = \"1\" ] || exit 0\n"
	if err := os.WriteFile(filepath.Join(codexDir, hookInstallName()), []byte(legacyScript), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(codexHomeEnvVar, codexDir)

	statusResult, err := CheckHooks(HookTargetCodex)
	if err != nil {
		t.Fatalf("CheckHooks returned error: %v", err)
	}
	if len(statusResult.Statuses) != 1 {
		t.Fatalf("expected one status: %+v", statusResult)
	}
	status := statusResult.Statuses[0]
	if !status.Installed || status.Current || !status.NeedsInstall {
		t.Fatalf("expected legacy hook to need install: %+v", status)
	}
}

func TestCheckCodexHooksDetectsVersionTwoScript(t *testing.T) {
	tmpDir := t.TempDir()
	codexDir := filepath.Join(tmpDir, ".codex")
	if err := os.MkdirAll(codexDir, 0o755); err != nil {
		t.Fatal(err)
	}
	legacyScript := "# SNORKELING_AGENT_STATUS_INTEGRATION_ID=codex\n# SNORKELING_AGENT_STATUS_INTEGRATION_VERSION=2\n$inputText = [Console]::In.ReadToEnd()\n"
	if err := os.WriteFile(filepath.Join(codexDir, hookInstallName()), []byte(legacyScript), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(codexHomeEnvVar, codexDir)

	statusResult, err := CheckHooks(HookTargetCodex)
	if err != nil {
		t.Fatalf("CheckHooks returned error: %v", err)
	}
	if len(statusResult.Statuses) != 1 {
		t.Fatalf("expected one status: %+v", statusResult)
	}
	status := statusResult.Statuses[0]
	if !status.Installed || status.Current || !status.NeedsInstall {
		t.Fatalf("expected version 2 hook to need install: %+v", status)
	}
	if status.InstalledVersion != 2 || status.RequiredVersion != hookInstallVersion {
		t.Fatalf("unexpected hook versions: %+v", status)
	}
}

func TestHookScriptVersionReadsWindowsBatchMarker(t *testing.T) {
	script := "rem SNORKELING_AGENT_STATUS_INTEGRATION_VERSION=6\n"
	if version := hookScriptVersion(script); version != 6 {
		t.Fatalf("expected windows batch hook version 6, got %d", version)
	}
}

func TestWindowsBatchHookFallsBackWhenWshBindirIsMissing(t *testing.T) {
	script := agentStatusBatchHookScript(HookTargetClaude)
	for _, want := range []string{
		`where.exe wsh.exe`,
		`%LOCALAPPDATA%\snorkeling\Data\bin\wsh.exe`,
		`%USERPROFILE%\.snorkeling\bin\wsh.exe`,
	} {
		if !strings.Contains(script, want) {
			t.Fatalf("expected windows hook script to contain %q:\n%s", want, script)
		}
	}
	if strings.Contains(script, `if "%WAVETERM_WSHBINDIR%"=="" exit /b 0`) {
		t.Fatalf("windows hook script should not require WAVETERM_WSHBINDIR before resolving wsh:\n%s", script)
	}
}

func TestInstallClaudeHooksUsesWindowsStdinSafeCommand(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("windows command quoting")
	}
	tmpDir := t.TempDir()
	claudeDir := filepath.Join(tmpDir, ".claude")
	if err := os.MkdirAll(claudeDir, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(claudeConfigEnvVar, claudeDir)

	result, err := InstallClaudeHooks()
	if err != nil {
		t.Fatalf("InstallClaudeHooks returned error: %v", err)
	}
	if filepath.Ext(result.HookPath) != ".ps1" {
		t.Fatalf("expected Claude windows hook path to be a PowerShell script, got %q", result.HookPath)
	}
	settingsBytes, err := os.ReadFile(result.SettingsPath)
	if err != nil {
		t.Fatal(err)
	}
	var settings map[string]any
	if err := json.Unmarshal(settingsBytes, &settings); err != nil {
		t.Fatal(err)
	}
	for _, command := range hookCommands(settings) {
		if !strings.HasPrefix(command, `powershell -NoProfile -ExecutionPolicy Bypass -File "`) {
			t.Fatalf("expected Claude windows hook command to call PowerShell hook directly: %q", command)
		}
		if !strings.Contains(command, hookInstallBaseName+".ps1") {
			t.Fatalf("expected Claude windows hook command to call the PowerShell hook script: %q", command)
		}
		for _, forbidden := range []string{"bash ", "bash.exe", "<nul", ">nul", hookInstallBaseName + ".cmd", hookInstallBaseName + ".sh"} {
			if strings.Contains(command, forbidden) {
				t.Fatalf("Claude windows hook command should not contain %q: %q", forbidden, command)
			}
		}
	}
}

func hookCommands(settings map[string]any) []string {
	hooks, _ := settings["hooks"].(map[string]any)
	var commands []string
	for _, entriesRaw := range hooks {
		entries, _ := entriesRaw.([]any)
		for _, entryRaw := range entries {
			entry, _ := entryRaw.(map[string]any)
			hookEntries, _ := entry["hooks"].([]any)
			for _, hookRaw := range hookEntries {
				hook, _ := hookRaw.(map[string]any)
				command, _ := hook["command"].(string)
				if command != "" {
					commands = append(commands, command)
				}
			}
		}
	}
	return commands
}

func TestInstallCodexHooksPrunesLegacyManagedCommands(t *testing.T) {
	tmpDir := t.TempDir()
	codexDir := filepath.Join(tmpDir, ".codex")
	if err := os.MkdirAll(codexDir, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(codexHomeEnvVar, codexDir)

	legacyCommand := "bash '" + filepath.Join(codexDir, hookInstallBaseName+".sh") + "' working"
	existing := map[string]any{
		"hooks": map[string]any{
			"PreToolUse": []any{
				map[string]any{
					"hooks": []any{
						map[string]any{
							"type":    "command",
							"command": legacyCommand,
							"timeout": float64(10),
						},
						map[string]any{
							"type":    "command",
							"command": "echo keep-me",
							"timeout": float64(10),
						},
					},
				},
			},
		},
	}
	hooksBytes, err := json.Marshal(existing)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(codexDir, "hooks.json"), hooksBytes, 0o644); err != nil {
		t.Fatal(err)
	}

	result, err := InstallCodexHooks()
	if err != nil {
		t.Fatalf("InstallCodexHooks returned error: %v", err)
	}

	if commandHookInstalled(result.HooksPath, "PreToolUse", legacyCommand) {
		t.Fatalf("legacy managed hook command should be pruned")
	}
	if !commandHookInstalled(result.HooksPath, "PreToolUse", "echo keep-me") {
		t.Fatalf("unmanaged hook command should be preserved")
	}
	if !commandHookInstalled(result.HooksPath, "PreToolUse", codexHookCommand(result.HookPath, agentStatusHookSpec{event: "PreToolUse", action: StateWorking, phase: PhaseTool})) {
		t.Fatalf("new managed hook command missing")
	}
}

func TestInstallClaudeHooksWritesSettings(t *testing.T) {
	tmpDir := t.TempDir()
	claudeDir := filepath.Join(tmpDir, ".claude")
	if err := os.MkdirAll(claudeDir, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(claudeConfigEnvVar, claudeDir)

	result, err := InstallClaudeHooks()
	if err != nil {
		t.Fatalf("InstallClaudeHooks returned error: %v", err)
	}
	script, err := os.ReadFile(result.HookPath)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(script), `--provider "claude"`) {
		t.Fatalf("hook script missing Claude-specific provider:\n%s", string(script))
	}

	var settings map[string]any
	settingsBytes, err := os.ReadFile(result.SettingsPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(settingsBytes, &settings); err != nil {
		t.Fatal(err)
	}
	hooks := settings["hooks"].(map[string]any)
	sessionEnd, ok := hooks["SessionEnd"].([]any)
	if !ok || len(sessionEnd) == 0 {
		t.Fatalf("expected SessionEnd hook in %#v", hooks)
	}
}

func TestBuildCodexConfigWithHooksOnlyTouchesTopLevelFeatures(t *testing.T) {
	config := "profile = \"work\"\n\n[profiles.work.features]\nhooks = false\ncodex_hooks = false\n\n[features]\ncodex_hooks = true\nother = true\n"
	updated := buildCodexConfigWithHooks(config)
	if !strings.Contains(updated, "[profiles.work.features]\nhooks = false\ncodex_hooks = false") {
		t.Fatalf("profile features should be unchanged:\n%s", updated)
	}
	if !strings.Contains(updated, "[features]\nhooks = true\nother = true") {
		t.Fatalf("top-level features should enable hooks and remove codex_hooks:\n%s", updated)
	}
}

func TestInstallOpenCodeHooksWritesPlugin(t *testing.T) {
	tmpDir := t.TempDir()
	cfgDir := filepath.Join(tmpDir, "opencode")
	if err := os.MkdirAll(filepath.Join(cfgDir, "plugin"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(openCodeConfigEnvVar, cfgDir)

	result, err := InstallOpenCodeHooks()
	if err != nil {
		t.Fatalf("InstallOpenCodeHooks returned error: %v", err)
	}
	if result.Provider != HookTargetOpenCode {
		t.Fatalf("unexpected provider: %+v", result)
	}
	if filepath.Base(result.HookPath) != openCodePluginInstallName() {
		t.Fatalf("unexpected plugin path: %q", result.HookPath)
	}
	script, err := os.ReadFile(result.HookPath)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		integrationIdMarker + HookTargetOpenCode,
		versionMarker,
		"--provider", "opencode",
		"agentstatus",
		"permission.asked",
		"properties.sessionID",
		"--session-id",
	} {
		if !strings.Contains(string(script), want) {
			t.Fatalf("plugin missing %q:\n%s", want, string(script))
		}
	}
	if strings.Contains(string(script), "%!(EXTRA") {
		t.Fatalf("plugin contains fmt residue:\n%s", string(script))
	}

	status, err := CheckHooks(HookTargetOpenCode)
	if err != nil {
		t.Fatalf("CheckHooks returned error: %v", err)
	}
	if len(status.Statuses) != 1 || !status.Statuses[0].Current || status.Statuses[0].NeedsInstall {
		t.Fatalf("expected installed opencode plugin to be current: %+v", status)
	}
}

func TestCheckOpenCodeHooksDetectsMissingDir(t *testing.T) {
	tmpDir := t.TempDir()
	t.Setenv(openCodeConfigEnvVar, filepath.Join(tmpDir, "nope"))
	statusResult, err := CheckHooks(HookTargetOpenCode)
	if err != nil {
		t.Fatalf("CheckHooks returned error: %v", err)
	}
	if len(statusResult.Statuses) != 1 {
		t.Fatalf("expected one status: %+v", statusResult)
	}
	status := statusResult.Statuses[0]
	if status.Supported || status.Installed || !status.NeedsInstall {
		t.Fatalf("expected missing opencode dir to need install: %+v", status)
	}
}

func TestInstallPiHooksWritesExtension(t *testing.T) {
	tmpDir := t.TempDir()
	agentDir := filepath.Join(tmpDir, "pi-agent")
	if err := os.MkdirAll(filepath.Join(agentDir, "extensions"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(piConfigEnvVar, agentDir)

	result, err := InstallPiHooks()
	if err != nil {
		t.Fatalf("InstallPiHooks returned error: %v", err)
	}
	if result.Provider != HookTargetPi {
		t.Fatalf("unexpected provider: %+v", result)
	}
	if filepath.Base(result.HookPath) != piExtensionInstallName() {
		t.Fatalf("unexpected extension path: %q", result.HookPath)
	}
	script, err := os.ReadFile(result.HookPath)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		integrationIdMarker + HookTargetPi,
		versionMarker,
		"--provider", "pi",
		"agentstatus",
		"agent_start",
		"agent_settled",
	} {
		if !strings.Contains(string(script), want) {
			t.Fatalf("extension missing %q:\n%s", want, string(script))
		}
	}
	if strings.Contains(string(script), "%!(EXTRA") {
		t.Fatalf("extension contains fmt residue:\n%s", string(script))
	}

	status, err := CheckHooks(HookTargetPi)
	if err != nil {
		t.Fatalf("CheckHooks returned error: %v", err)
	}
	if len(status.Statuses) != 1 || !status.Statuses[0].Current || status.Statuses[0].NeedsInstall {
		t.Fatalf("expected installed pi extension to be current: %+v", status)
	}
}

func TestCheckHooksAllReturnsFourProviders(t *testing.T) {
	result, err := CheckHooks(HookTargetAll)
	if err != nil {
		t.Fatalf("CheckHooks(all) returned error: %v", err)
	}
	if len(result.Statuses) != 5 {
		t.Fatalf("expected 5 provider statuses, got %d: %+v", len(result.Statuses), result)
	}
	providers := map[string]bool{}
	for _, status := range result.Statuses {
		providers[status.Provider] = true
	}
	for _, want := range []string{HookTargetCodex, HookTargetClaude, HookTargetOpenCode, HookTargetPi, HookTargetAntigravity} {
		if !providers[want] {
			t.Fatalf("CheckHooks(all) missing provider %q", want)
		}
	}
}

func TestOpenCodeAndPiProvidersSharePluginName(t *testing.T) {
	// Both opencode plugins and pi extensions are discovered as *.ts by their
	// respective runtimes; keep the filenames distinct so installing one provider
	// cannot clobber the other when BOTH config dirs alias to the same path.
	oc := openCodePluginInstallName()
	pi := piExtensionInstallName()
	if oc != pi {
		t.Fatalf("expected same install name, got %q vs %q", oc, pi)
	}
	if !strings.Contains(oc, hookInstallBaseName) {
		t.Fatalf("expected install name to include base name: %q", oc)
	}
}

func TestGeneratedAgentExtensionsTolerateMissingWsh(t *testing.T) {
	// Regression: when an agent is launched by Snorkeling's remote session the
	// env may lack WAVETERM_WSHBINDIR and ~/.snorkeling/bin on PATH, so wsh
	// resolves to nothing. spawn() then fails asynchronously with ENOENT; without
	// an "error" handler that becomes an uncaughtException that kills the agent
	// (pi exited with "spawn wsh ENOENT"). The generated extension must (a) not
	// crash on a missing wsh and (b) still find wsh via ~/.snorkeling/bin.
	for name, src := range map[string]string{
		"pi":       piExtensionSource(),
		"opencode": openCodePluginSource(),
	} {
		if !strings.Contains(src, `child.on("error"`) {
			t.Errorf("%s extension missing spawn error handler (uncaughtException kills agent):\n%s", name, src)
		}
		if !strings.Contains(src, `/.snorkeling/bin/wsh`) {
			t.Errorf("%s extension missing ~/.snorkeling/bin wsh fallback:\n%s", name, src)
		}
	}
}

func TestWindowsHookScriptsRotateLogBeforeGrowth(t *testing.T) {
	batch := agentStatusBatchHookScript(HookTargetCodex)
	if !strings.Contains(batch, "5242880") || !strings.Contains(batch, ".1") {
		t.Fatalf("batch hook script must cap/rotate snorkeling-agentstatus-hook.log at 5MB:\n%s", batch)
	}
	ps := agentStatusPowerShellHookScript(HookTargetClaude)
	if !strings.Contains(ps, "5242880") || !strings.Contains(ps, ".1") {
		t.Fatalf("PowerShell hook script must cap/rotate snorkeling-agentstatus-hook.log at 5MB:\n%s", ps)
	}
}

func TestOpenCodeConfigDirPrefersDotConfigOverAppData(t *testing.T) {
	home := t.TempDir()
	dotConfig := filepath.Join(home, ".config", "opencode")
	if err := os.MkdirAll(dotConfig, 0o755); err != nil {
		t.Fatal(err)
	}
	appData := filepath.Join(home, "AppData", "Roaming")
	t.Setenv(openCodeConfigEnvVar, "")
	t.Setenv("XDG_CONFIG_HOME", "")
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("APPDATA", appData)

	got, err := openCodeConfigDir()
	if err != nil {
		t.Fatalf("openCodeConfigDir: %v", err)
	}
	if got != dotConfig {
		t.Fatalf("openCodeConfigDir() = %q, want %q (opencode uses ~/.config/opencode on all OSes)", got, dotConfig)
	}
}

func TestInstallOpenCodeHooksWritesPluralPluginsDirAndRichHooks(t *testing.T) {
	cfgDir := filepath.Join(t.TempDir(), "opencode")
	legacyDir := filepath.Join(cfgDir, "plugin")
	if err := os.MkdirAll(legacyDir, 0o755); err != nil {
		t.Fatal(err)
	}
	legacyFile := filepath.Join(legacyDir, openCodePluginInstallName())
	if err := os.WriteFile(legacyFile, []byte("// "+integrationIdMarker+HookTargetOpenCode+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv(openCodeConfigEnvVar, cfgDir)

	result, err := InstallOpenCodeHooks()
	if err != nil {
		t.Fatalf("InstallOpenCodeHooks: %v", err)
	}
	wantPath := filepath.Join(cfgDir, "plugins", openCodePluginInstallName())
	if result.HookPath != wantPath {
		t.Fatalf("HookPath = %q, want %q (plural plugins/)", result.HookPath, wantPath)
	}
	if _, err := os.Stat(legacyFile); !os.IsNotExist(err) {
		t.Fatalf("expected legacy singular plugin file %q to be cleaned up, stat err=%v", legacyFile, err)
	}
	scriptBytes, err := os.ReadFile(wantPath)
	if err != nil {
		t.Fatal(err)
	}
	script := string(scriptBytes)
	for _, want := range []string{
		`import { spawn } from "node:child_process"`,
		`"tool.execute.before"`,
		`"tool.execute.after"`,
		`"chat.message"`,
		`"session.idle"`,
		`"session.error"`,
		`"permission.updated"`,
	} {
		if !strings.Contains(script, want) {
			t.Fatalf("opencode plugin missing %q:\n%s", want, script)
		}
	}
}

func TestInstallAndCheckAntigravityHooks(t *testing.T) {
	cliDir := filepath.Join(t.TempDir(), "antigravity-cli")
	hooksDir := filepath.Join(t.TempDir(), "config")
	if err := os.MkdirAll(cliDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(hooksDir, 0o755); err != nil {
		t.Fatal(err)
	}
	existingHooks := `{"my-custom-linter":{"PostToolUse":[{"matcher":"run_command","hooks":[{"type":"command","command":"echo ok"}]}]}}`
	if err := os.WriteFile(filepath.Join(hooksDir, "hooks.json"), []byte(existingHooks), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv(antigravityCliDirEnvVar, cliDir)
	t.Setenv(antigravityHooksDirEnvVar, hooksDir)

	res, err := InstallAntigravityHooks()
	if err != nil {
		t.Fatalf("InstallAntigravityHooks: %v", err)
	}
	if res.Provider != HookTargetAntigravity {
		t.Fatalf("provider = %q, want %q", res.Provider, HookTargetAntigravity)
	}

	raw, err := os.ReadFile(filepath.Join(hooksDir, "hooks.json"))
	if err != nil {
		t.Fatal(err)
	}
	var parsed map[string]any
	if err := json.Unmarshal(raw, &parsed); err != nil {
		t.Fatalf("invalid hooks.json: %v", err)
	}
	if _, ok := parsed["my-custom-linter"]; !ok {
		t.Fatalf("existing user hook my-custom-linter was clobbered: %s", string(raw))
	}
	if _, ok := parsed[antigravityHookEntryName]; !ok {
		t.Fatalf("missing %s entry in hooks.json: %s", antigravityHookEntryName, string(raw))
	}

	statusRes, err := CheckHooks(HookTargetAntigravity)
	if err != nil {
		t.Fatalf("CheckHooks(antigravity): %v", err)
	}
	if len(statusRes.Statuses) != 1 || !statusRes.Statuses[0].Current || statusRes.Statuses[0].NeedsInstall {
		t.Fatalf("expected antigravity hook current: %+v", statusRes)
	}
}

// normalizeHookCommands 把任意嵌套结构里的 command 字符串叶子归一成 <CMD>，
// 让形状断言不受安装路径/平台命令外壳影响。
func normalizeHookCommands(v any) any {
	switch x := v.(type) {
	case map[string]any:
		out := map[string]any{}
		for k, val := range x {
			if k == "command" {
				if _, ok := val.(string); ok {
					out[k] = "<CMD>"
					continue
				}
			}
			out[k] = normalizeHookCommands(val)
		}
		return out
	case []any:
		out := make([]any, len(x))
		for i, val := range x {
			out[i] = normalizeHookCommands(val)
		}
		return out
	default:
		return v
	}
}

// TestAntigravityHookEntryMatchesGoldenShape 锁 N-1203 的结构契约：
// agy（Antigravity CLI）会拒绝给非工具事件（SessionStart/PreInvocation/Stop）套
// {matcher, hooks:[...]} 包装 —— 报 "invalid hook ...: command hook must specify
// 'command'" 并**跳过整个 hooks.json**，于是状态 hook 从未触发（2026-12-03 已用
// `agy plugin validate` 离线复现）。唯一形状真源是
// fixtures/antigravity-hooks-entry.json，Go 侧与 scripts/verify/antigravity-hooks-format 双侧夹住。
func TestAntigravityHookEntryMatchesGoldenShape(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("fixtures", "antigravity-hooks-entry.json"))
	if err != nil {
		t.Fatalf("read golden fixture: %v", err)
	}
	var wantRoot map[string]any
	if err := json.Unmarshal(raw, &wantRoot); err != nil {
		t.Fatalf("parse golden fixture: %v", err)
	}

	entry := antigravityHookEntry(filepath.Join("C:", "hooks", "snorkeling-agent-status-antigravity.ps1"))
	gotRoot := map[string]any{antigravityHookEntryName: entry}

	gotJSON, _ := json.MarshalIndent(normalizeHookCommands(gotRoot), "", "  ")
	wantJSON, _ := json.MarshalIndent(normalizeHookCommands(wantRoot), "", "  ")
	if string(gotJSON) != string(wantJSON) {
		t.Fatalf("antigravity hooks entry shape drifted from golden fixture:\ngot (commands normalized):\n%s\nwant:\n%s", gotJSON, wantJSON)
	}

	// 结构硬断言（比黄金比对更直白，报错更好读）：
	// 非工具事件必须是裸 handler；工具事件必须是 matcher+hooks 包装。
	var hookEntry map[string]any
	if err := json.Unmarshal(gotJSON, &hookEntry); err != nil {
		t.Fatal(err)
	}
	entryMap, _ := hookEntry[antigravityHookEntryName].(map[string]any)
	if entryMap == nil {
		t.Fatalf("fixture missing %s: %s", antigravityHookEntryName, gotJSON)
	}
	for _, evt := range []string{"SessionStart", "PreInvocation", "Stop"} {
		items, _ := entryMap[evt].([]any)
		if len(items) == 0 {
			t.Fatalf("%s must be a non-empty array of bare handlers", evt)
		}
		for _, item := range items {
			handler, ok := item.(map[string]any)
			if !ok {
				t.Fatalf("%s item must be an object: %v", evt, item)
			}
			if _, hasHooks := handler["hooks"]; hasHooks {
				t.Fatalf("%s handler must be bare (no hooks wrapper): %v", evt, handler)
			}
			if _, hasMatcher := handler["matcher"]; hasMatcher {
				t.Fatalf("%s handler must not carry a matcher: %v", evt, handler)
			}
			if _, hasCommand := handler["command"]; !hasCommand {
				t.Fatalf("%s handler must specify command: %v", evt, handler)
			}
		}
	}
	for _, evt := range []string{"PreToolUse", "PostToolUse"} {
		items, _ := entryMap[evt].([]any)
		if len(items) == 0 {
			t.Fatalf("%s must be a non-empty array of matcher+hooks rules", evt)
		}
		for _, item := range items {
			rule, ok := item.(map[string]any)
			if !ok {
				t.Fatalf("%s rule must be an object: %v", evt, item)
			}
			if _, hasMatcher := rule["matcher"]; !hasMatcher {
				t.Fatalf("%s rule must carry a matcher: %v", evt, rule)
			}
			hooks, hasHooks := rule["hooks"].([]any)
			if !hasHooks || len(hooks) == 0 {
				t.Fatalf("%s rule must carry a non-empty hooks list: %v", evt, rule)
			}
			for _, h := range hooks {
				handler, ok := h.(map[string]any)
				if !ok {
					t.Fatalf("%s handler must be an object: %v", evt, h)
				}
				if _, hasCommand := handler["command"]; !hasCommand {
					t.Fatalf("%s handler must specify command: %v", evt, handler)
				}
			}
		}
	}
}

// --- pi extension runtime contract (N-1208-pi-error-hook-and-reply) ---
//
// A source-level substring assertion cannot prove the pi extension's state
// machine: the bug being fixed is *which* report wins after a turn fails (a
// provider slot with a 60s TTL vs a persistent hook slot), and that only shows
// up when the generated script actually runs. These tests execute the real
// generated extension under node with a stubbed `wsh` and assert on the argv it
// would spawn: state, --source, --ttl-ms (absent = persistent), --message and
// the monotonic --seq.

const piExtensionHarnessSource = `
const calls = [];
globalThis.require = (id) => {
  if (id === "node:fs") {
    return { existsSync: () => true };
  }
  if (id === "node:child_process") {
    return {
      spawn: (cmd, args) => {
        calls.push({ cmd: String(cmd), args: (args || []).map((a) => String(a)) });
        return { on() {}, unref() {} };
      },
    };
  }
  return {};
};
const mod = await import("./ext.mjs");
const handlers = new Map();
const pi = {
  on(name, fn) {
    if (!handlers.has(name)) handlers.set(name, []);
    handlers.get(name).push(fn);
  },
};
mod.default(pi);
const fire = (name, event) => {
  for (const fn of handlers.get(name) || []) fn(event);
};
const scenarios = {
  "terminal-error": () => {
    fire("agent_start", { type: "agent_start" });
    fire("turn_end", {
      type: "turn_end",
      outcome: "error",
      message: {
        role: "assistant",
        stopReason: "error",
        errorMessage:
          'Error: 400: {"code":"9","message":"safety check failed","type":"upstream_error"}' +
          "\nIf this looks like a pi bug, /bug sends a report to the developers.",
      },
    });
    fire("agent_before_settle", { type: "agent_before_settle", outcome: "error" });
    fire("agent_settled", { type: "agent_settled", aborted: false });
  },
  "aborted-turn": () => {
    fire("agent_start", { type: "agent_start" });
    fire("turn_end", { type: "turn_end", outcome: "aborted", message: { role: "assistant", stopReason: "aborted" } });
    fire("agent_before_settle", { type: "agent_before_settle", outcome: "aborted" });
    fire("agent_settled", { type: "agent_settled", aborted: true });
  },
  "rate-limit-recovered": () => {
    fire("agent_start", { type: "agent_start" });
    fire("after_provider_response", { type: "after_provider_response", status: 429 });
    fire("after_provider_response", { type: "after_provider_response", status: 200 });
    fire("turn_end", { type: "turn_end", outcome: "completed", message: { role: "assistant", stopReason: "stop" } });
    fire("agent_before_settle", { type: "agent_before_settle", outcome: "completed" });
    fire("agent_settled", { type: "agent_settled", aborted: false });
  },
  "error-then-new-turn": () => {
    fire("agent_start", { type: "agent_start" });
    fire("turn_end", {
      type: "turn_end",
      outcome: "error",
      message: { role: "assistant", stopReason: "error", errorMessage: "Error: 400: safety check failed" },
    });
    fire("agent_before_settle", { type: "agent_before_settle", outcome: "error" });
    fire("agent_settled", { type: "agent_settled", aborted: false });
    fire("agent_start", { type: "agent_start" });
  },
  "stream-error-without-http-status": () => {
    fire("agent_start", { type: "agent_start" });
    fire("after_provider_response", { type: "after_provider_response", status: 200 });
    fire("message_end", {
      type: "message_end",
      message: { role: "assistant", stopReason: "error", errorMessage: "upstream stream closed unexpectedly" },
    });
    fire("turn_end", {
      type: "turn_end",
      outcome: "error",
      message: { role: "assistant", stopReason: "error", errorMessage: "upstream stream closed unexpectedly" },
    });
    fire("agent_before_settle", { type: "agent_before_settle", outcome: "error" });
    fire("agent_settled", { type: "agent_settled", aborted: false });
  },
  "ui-prompt": () => {
    fire("agent_start", { type: "agent_start" });
    fire("ui_prompt_start", { type: "ui_prompt_start", reason: "ui_prompt", kind: "confirm", title: "Allow this command?" });
    fire("ui_prompt_end", { type: "ui_prompt_end", reason: "ui_prompt", kind: "confirm" });
  },
  "multi-turn-second-error": () => {
    fire("agent_start", { type: "agent_start" });
    fire("turn_end", { type: "turn_end", outcome: "completed" });
    fire("message_end", {
      type: "message_end",
      message: { role: "assistant", stopReason: "error", errorMessage: "second turn failed" },
    });
    fire("agent_settled", { type: "agent_settled", aborted: false });
  },
};
const name = process.argv[2];
if (!scenarios[name]) {
  console.error("unknown scenario " + name);
  process.exit(2);
}
scenarios[name]();
console.log(JSON.stringify(calls));
`

type piReport struct {
	state  string
	flags  map[string]string
	hasTtl bool
}

func (r piReport) source() string { return r.flags["--source"] }

func (r piReport) seq() string { return r.flags["--seq"] }

func (r piReport) String() string {
	return fmt.Sprintf("%s/%s%v", r.state, r.source(), r.flags)
}

// runPiExtensionScenario writes the generated extension plus the harness into a
// temp dir and returns the argv of every spawned wsh process, in order.
func runPiExtensionScenario(t *testing.T, scenario string) []piReport {
	t.Helper()
	nodePath, err := exec.LookPath("node")
	if err != nil {
		t.Skipf("node not found on PATH; the pi extension runtime contract cannot be asserted here: %v", err)
	}
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "ext.mjs"), []byte(piExtensionSource()), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "harness.mjs"), []byte(piExtensionHarnessSource), 0o644); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(nodePath, filepath.Join(dir, "harness.mjs"), scenario)
	cmd.Dir = dir
	var stdout, stderr strings.Builder
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("node harness %q failed: %v\nstderr:\n%s\nsrc:\n%s", scenario, err, stderr.String(), piExtensionSource())
	}
	var raw []struct {
		Cmd  string   `json:"cmd"`
		Args []string `json:"args"`
	}
	if err := json.Unmarshal([]byte(stdout.String()), &raw); err != nil {
		t.Fatalf("harness output is not JSON: %v\n%s", err, stdout.String())
	}
	var reports []piReport
	for _, call := range raw {
		if len(call.Args) < 2 || call.Args[0] != "agentstatus" {
			t.Fatalf("unexpected wsh argv: %v", call.Args)
		}
		r := piReport{state: call.Args[1], flags: map[string]string{}}
		for i := 2; i < len(call.Args); i++ {
			arg := call.Args[i]
			if !strings.HasPrefix(arg, "--") {
				continue
			}
			if i+1 >= len(call.Args) {
				t.Fatalf("flag %s has no value: %v", arg, call.Args)
			}
			r.flags[arg] = call.Args[i+1]
			if arg == "--ttl-ms" {
				r.hasTtl = true
			}
			i++
		}
		reports = append(reports, r)
	}
	if len(reports) == 0 {
		t.Fatalf("harness recorded no wsh spawn at all (extension did not call report)")
	}
	return reports
}

func piReportSummary(reports []piReport) string {
	parts := make([]string, 0, len(reports))
	for _, r := range reports {
		parts = append(parts, r.String())
	}
	return strings.Join(parts, " | ")
}

func TestPiExtensionReportsPersistentHookErrorOnFailedTurn(t *testing.T) {
	reports := runPiExtensionScenario(t, "terminal-error")
	last := reports[len(reports)-1]
	if last.state != StateError {
		t.Fatalf("a failed turn must end on a persistent error report, got %s\nreports: %s", last, piReportSummary(reports))
	}
	if last.source() != SourceHook {
		t.Fatalf("terminal error must go to the hook slot, got source %q", last.source())
	}
	if last.hasTtl {
		t.Fatalf("terminal error must be persistent (no --ttl-ms), got %q", last.flags["--ttl-ms"])
	}
	if msg := last.flags["--message"]; !strings.Contains(msg, "400: safety check failed") {
		t.Fatalf("expected a distilled one-line error summary, got %q", msg)
	}
	if strings.ContainsAny(last.flags["--message"], "\r\n\t") {
		t.Fatalf("error summary must be one line, got %q", last.flags["--message"])
	}
	if last.flags["--reason"] == "" {
		t.Fatalf("persistent error must carry a --reason classification")
	}
	for _, r := range reports {
		if r.source() == SourceHook && r.state == StateIdle {
			t.Fatalf("failed turn reported hook idle (that is the 60s whitewash bug)\nreports: %s", piReportSummary(reports))
		}
	}
}

func TestPiExtensionSendsMonotonicSeqOnEveryReport(t *testing.T) {
	for _, scenario := range []string{"terminal-error", "rate-limit-recovered", "ui-prompt"} {
		reports := runPiExtensionScenario(t, scenario)
		prev := int64(-1)
		for i, r := range reports {
			raw := r.seq()
			if raw == "" {
				t.Fatalf("%s: report %d (%s/%s) has no --seq: Windows detached spawns race, the newest report must win",
					scenario, i, r.state, r.source())
			}
			seq, err := strconv.ParseInt(raw, 10, 64)
			if err != nil {
				t.Fatalf("%s: report %d has non-numeric --seq %q", scenario, i, raw)
			}
			if seq <= prev {
				t.Fatalf("%s: --seq not strictly increasing (%d after %d) at report %d", scenario, seq, prev, i)
			}
			prev = seq
		}
	}
}

func TestPiExtensionAbortedTurnReportsIdleNotError(t *testing.T) {
	reports := runPiExtensionScenario(t, "aborted-turn")
	last := reports[len(reports)-1]
	if last.state != StateIdle || last.source() != SourceHook {
		t.Fatalf("Esc must settle to hook idle, got %s\nreports: %s", last, piReportSummary(reports))
	}
	for _, r := range reports {
		if r.state == StateError || r.state == StateRateLimited {
			t.Fatalf("aborted turn must never report an error: %s", piReportSummary(reports))
		}
	}
}

func TestPiExtensionRateLimitRecoveryReleasesProviderSlot(t *testing.T) {
	reports := runPiExtensionScenario(t, "rate-limit-recovered")
	last := reports[len(reports)-1]
	if last.state != StateIdle || last.source() != SourceHook {
		t.Fatalf("recovered turn must settle to hook idle, got %s\nreports: %s", last, piReportSummary(reports))
	}
	var sawRateLimited, sawRelease bool
	for _, r := range reports {
		if r.source() != SourceProvider {
			continue
		}
		if r.state == StateRateLimited && r.hasTtl {
			sawRateLimited = true
		}
		if r.state == StateRelease {
			sawRelease = true
		}
	}
	if !sawRateLimited {
		t.Fatalf("429 must surface as a short-TTL provider rate-limited report: %s", piReportSummary(reports))
	}
	if !sawRelease {
		t.Fatalf("a 2xx after 429 must release the provider slot, else the sticky provider error outranks the next hook working: %s", piReportSummary(reports))
	}
	for _, r := range reports {
		if r.source() == SourceHook && r.state == StateError {
			t.Fatalf("recovered turn must not stick a hook error: %s", piReportSummary(reports))
		}
	}
}

func TestPiExtensionNextAgentStartClearsStickyError(t *testing.T) {
	reports := runPiExtensionScenario(t, "error-then-new-turn")
	last := reports[len(reports)-1]
	if last.state != StateWorking || last.source() != SourceHook {
		t.Fatalf("a new turn must overwrite the persistent error with hook working, got %s\nreports: %s",
			last, piReportSummary(reports))
	}
}

func TestPiExtensionCatchesStreamErrorWithoutHTTPStatus(t *testing.T) {
	reports := runPiExtensionScenario(t, "stream-error-without-http-status")
	last := reports[len(reports)-1]
	if last.state != StateError || last.source() != SourceHook || last.hasTtl {
		t.Fatalf("an SSE-level error (HTTP 200, stopReason=error) must still end as a persistent hook error, got %s\nreports: %s",
			last, piReportSummary(reports))
	}
	if msg := last.flags["--message"]; !strings.Contains(msg, "upstream stream closed unexpectedly") {
		t.Fatalf("expected the stream error text, got %q", msg)
	}
}

func TestPiExtensionUIPromptReportsBlockedThenWorking(t *testing.T) {
	reports := runPiExtensionScenario(t, "ui-prompt")
	var sawBlocked bool
	for _, r := range reports {
		if r.state == StateBlocked && r.source() == SourceHook {
			sawBlocked = true
			if r.flags["--phase"] != PhaseApproval {
				t.Fatalf("ui prompt must report phase approval, got %q", r.flags["--phase"])
			}
		}
	}
	if !sawBlocked {
		t.Fatalf("ui_prompt_start must report hook blocked: %s", piReportSummary(reports))
	}
	if last := reports[len(reports)-1]; last.state != StateWorking {
		t.Fatalf("ui_prompt_end during a live turn must restore hook working, got %s\nreports: %s",
			last, piReportSummary(reports))
	}
}

func TestPiExtensionMultiTurnSecondErrorWithoutOutcome(t *testing.T) {
	reports := runPiExtensionScenario(t, "multi-turn-second-error")
	last := reports[len(reports)-1]
	if last.state != StateError || last.source() != SourceHook || last.hasTtl {
		t.Fatalf("turn 2 error after turn 1 completed must settle as persistent hook error, got %s\nreports: %s",
			last, piReportSummary(reports))
	}
	if msg := last.flags["--message"]; !strings.Contains(msg, "second turn failed") {
		t.Fatalf("expected second turn error message, got %q", msg)
	}
}
