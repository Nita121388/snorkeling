// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

// script.go owns the shared hook-script machinery: the three per-platform
// script templates (batch / PowerShell / POSIX sh), their writers, and the
// generic file helpers every descriptor reuses. It was moved verbatim from
// pkg/agentstatus/hookinstall.go (Pack P3); behavior is pinned by the
// agentstatus tests, which now run against the facade over this package.

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

func WriteHookScriptContent(path string, content string) error {
	if err := os.WriteFile(path, []byte(HookScriptContentForWrite(content)), 0o755); err != nil {
		return err
	}
	return MakeExecutable(path)
}

// HookScriptContentForWrite renders exactly the bytes WriteHookScriptContent
// puts on disk (CRLF on Windows so cmd.exe parses if/goto blocks reliably,
// LF elsewhere). Dry-run diffs use it so the preview matches a real write.
func HookScriptContentForWrite(content string) string {
	data := []byte(content)
	if runtime.GOOS == "windows" {
		data = bytes.ReplaceAll(data, []byte("\r\n"), []byte("\n"))
		data = bytes.ReplaceAll(data, []byte("\n"), []byte("\r\n"))
	}
	return string(data)
}

func HookInstallName() string {
	if runtime.GOOS == "windows" {
		return HookInstallBaseName + ".cmd"
	}
	return HookInstallBaseName + ".sh"
}

func ClaudeHookInstallName() string {
	if runtime.GOOS == "windows" {
		return HookInstallBaseName + ".ps1"
	}
	return HookInstallBaseName + ".sh"
}

func HookCommand(path string, action string, phase string) string {
	if runtime.GOOS == "windows" {
		return fmt.Sprintf(`cmd.exe /d /q /c ""%s" %s %s"`, path, action, phase)
	}
	return fmt.Sprintf("bash %s %s %s", ShellSingleQuote(path), action, phase)
}

func AgentStatusHookScript(provider string) string {
	if runtime.GOOS == "windows" {
		if provider == HookTargetClaude || provider == HookTargetAntigravity {
			return AgentStatusPowerShellHookScript(provider)
		}
		return AgentStatusBatchHookScript(provider)
	}
	return AgentStatusShellHookScript(provider)
}

func AgentStatusBatchHookScript(provider string) string {
	return fmt.Sprintf(`@echo off
rem installed by Snorkeling
rem managed by Snorkeling; reinstalling the integration overwrites this file.
rem %s%s
rem %s%d
rem ENTER line written before setlocal to distinguish cmd-not-started from call-parse-failure
if not "%%LOCALAPPDATA%%"=="" (for %%%%A in ("%%LOCALAPPDATA%%\snorkeling-agentstatus-hook.log") do if %%%%~zA GTR 5242880 move /y "%%LOCALAPPDATA%%\snorkeling-agentstatus-hook.log" "%%LOCALAPPDATA%%\snorkeling-agentstatus-hook.log.1" >nul 2>nul) else if not "%%TEMP%%"=="" (for %%%%A in ("%%TEMP%%\snorkeling-agentstatus-hook.log") do if %%%%~zA GTR 5242880 move /y "%%TEMP%%\snorkeling-agentstatus-hook.log" "%%TEMP%%\snorkeling-agentstatus-hook.log.1" >nul 2>nul)
if not "%%LOCALAPPDATA%%"=="" (echo [%%DATE%% %%TIME%%] ENTER provider=%s args=[%%~1] [%%~2] block=%%WAVETERM_BLOCKID%% cwd=%%CD%% >>"%%LOCALAPPDATA%%\snorkeling-agentstatus-hook.log" 2>nul) else if not "%%TEMP%%"=="" (echo [%%DATE%% %%TIME%%] ENTER provider=%s args=[%%~1] [%%~2] block=%%WAVETERM_BLOCKID%% cwd=%%CD%% >>"%%TEMP%%\snorkeling-agentstatus-hook.log" 2>nul)

setlocal
set "ACTION=%%~1"
set "PHASE=%%~2"
set "DEBUG_LOG="
if not "%%LOCALAPPDATA%%"=="" set "DEBUG_LOG=%%LOCALAPPDATA%%\snorkeling-agentstatus-hook.log"
if "%%DEBUG_LOG%%"=="" if not "%%TEMP%%"=="" set "DEBUG_LOG=%%TEMP%%\snorkeling-agentstatus-hook.log"
call :debug_log "alive provider=%s action=%%ACTION%% phase=%%PHASE%% block=%%WAVETERM_BLOCKID%% localappdata-set=%%LOCALAPPDATA%%-nonempty jwt-set=%%WAVETERM_JWT%%-nonempty cwd=%%CD%% wshbindir=%%WAVETERM_WSHBINDIR%%"
call :debug_log "start provider=%s action=%%ACTION%% phase=%%PHASE%%"

if "%%ACTION%%"=="" (
    call :debug_log "exit missing-action"
    exit /b 0
)
if not "%%ACTION%%"=="working" if not "%%ACTION%%"=="idle" if not "%%ACTION%%"=="blocked" if not "%%ACTION%%"=="release" if not "%%ACTION%%"=="unknown" (
    call :debug_log "exit invalid-action action=%%ACTION%%"
    exit /b 0
)
if "%%WAVETERM_BLOCKID%%"=="" (
    call :debug_log "exit missing-block"
    exit /b 0
)
if "%%WAVETERM_JWT%%"=="" (
    call :debug_log "exit missing-jwt block=%%WAVETERM_BLOCKID%%"
    exit /b 0
)
set "WSH_BIN="
if not "%%WAVETERM_WSHBINDIR%%"=="" if exist "%%WAVETERM_WSHBINDIR%%\wsh.exe" set "WSH_BIN=%%WAVETERM_WSHBINDIR%%\wsh.exe"
if not "%%WSH_BIN%%"=="" goto wsh_ready

for /f "delims=" %%%%I in ('where.exe wsh.exe 2^>nul') do (
    set "WSH_BIN=%%%%I"
    goto wsh_ready
)

if "%%LOCALAPPDATA%%"=="" goto check_userprofile_wsh
if exist "%%LOCALAPPDATA%%\snorkeling\Data\bin\wsh.exe" set "WSH_BIN=%%LOCALAPPDATA%%\snorkeling\Data\bin\wsh.exe"
if not "%%WSH_BIN%%"=="" goto wsh_ready

:check_userprofile_wsh
if "%%USERPROFILE%%"=="" (
    call :debug_log "exit missing-userprofile"
    exit /b 0
)
if exist "%%USERPROFILE%%\.snorkeling\bin\wsh.exe" set "WSH_BIN=%%USERPROFILE%%\.snorkeling\bin\wsh.exe"
if "%%WSH_BIN%%"=="" (
    call :debug_log "exit missing-wsh"
    exit /b 0
)

:wsh_ready

if "%%PHASE%%"=="thinking" goto report
if "%%PHASE%%"=="tool" goto report
if "%%PHASE%%"=="shell-command" goto report
if "%%PHASE%%"=="approval" goto report
if "%%PHASE%%"=="none" goto report
if "%%PHASE%%"=="unknown" goto report

if "%%ACTION%%"=="idle" set "PHASE=none"
if "%%ACTION%%"=="release" set "PHASE=none"
if "%%ACTION%%"=="blocked" set "PHASE=approval"
if "%%ACTION%%"=="working" set "PHASE=thinking"
if "%%ACTION%%"=="unknown" set "PHASE=unknown"

:report
call :debug_log "report provider=%s action=%%ACTION%% phase=%%PHASE%% block=%%WAVETERM_BLOCKID%% wsh=%%WSH_BIN%%"
if "%%ACTION%%"=="working" (
  if "%%PHASE%%"=="thinking" (
    "%%WSH_BIN%%" agentstatus "%%ACTION%%" --provider "%s" --source hook --phase "%%PHASE%%" --ttl-ms 120000 <nul >nul 2>nul
  ) else (
    "%%WSH_BIN%%" agentstatus "%%ACTION%%" --provider "%s" --source hook --phase "%%PHASE%%" --ttl-ms 300000 <nul >nul 2>nul
  )
) else (
"%%WSH_BIN%%" agentstatus "%%ACTION%%" --provider "%s" --source hook --phase "%%PHASE%%" <nul >nul 2>nul
)
set "WSH_EXIT=%%ERRORLEVEL%%"
call :debug_log "done exit=%%WSH_EXIT%%"
exit /b 0

:debug_log
if not "%%DEBUG_LOG%%"=="" echo [%%DATE%% %%TIME%%] %%~1>>"%%DEBUG_LOG%%" 2>nul
exit /b 0
`, IntegrationIdMarker, provider, VersionMarker, HookInstallVersion, provider, provider, provider, provider, provider, provider, provider, provider)
}

func AgentStatusPowerShellHookScript(provider string) string {
	return fmt.Sprintf(`# installed by Snorkeling
# managed by Snorkeling; reinstalling the integration overwrites this file.
# %s%s
# %s%d

param(
    [string]$Action = "",
    [string]$Phase = ""
)

$fireLog = ""
if ($env:LOCALAPPDATA) {
    $fireLog = Join-Path $env:LOCALAPPDATA "snorkeling-agentstatus-hook.log"
} elseif ($env:TEMP) {
    $fireLog = Join-Path $env:TEMP "snorkeling-agentstatus-hook.log"
}
if ($fireLog) {
    if ((Test-Path $fireLog -PathType Leaf) -and ((Get-Item $fireLog -ErrorAction SilentlyContinue).Length -gt 5242880)) {
        Move-Item -Path $fireLog -Destination ($fireLog + ".1") -Force -ErrorAction SilentlyContinue
    }
    $dateStr = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    Add-Content -Path $fireLog -Value ("$dateStr [ENTER] provider=%s args=[$Action] [$Phase] block=$env:WAVETERM_BLOCKID cwd=$PWD") -ErrorAction SilentlyContinue
}

if ($Action -notin @("working", "idle", "blocked", "release", "unknown")) {
    exit 0
}

if ([string]::IsNullOrEmpty($env:WAVETERM_BLOCKID)) { exit 0 }
if ([string]::IsNullOrEmpty($env:WAVETERM_JWT)) { exit 0 }

$wshBin = ""
if ($env:WAVETERM_WSHBINDIR) {
    $candidate = Join-Path $env:WAVETERM_WSHBINDIR "wsh.exe"
    if (Test-Path $candidate -PathType Leaf) { $wshBin = $candidate }
}
if (-not $wshBin) {
    $found = Get-Command "wsh.exe" -ErrorAction SilentlyContinue
    if ($found) { $wshBin = $found.Source }
}
if (-not $wshBin -and $env:LOCALAPPDATA) {
    $candidate = Join-Path $env:LOCALAPPDATA "snorkeling\Data\bin\wsh.exe"
    if (Test-Path $candidate -PathType Leaf) { $wshBin = $candidate }
}
if (-not $wshBin -and $env:USERPROFILE) {
    $candidate = Join-Path $env:USERPROFILE ".snorkeling\bin\wsh.exe"
    if (Test-Path $candidate -PathType Leaf) { $wshBin = $candidate }
}
if (-not $wshBin) { exit 0 }

$validPhases = @("thinking", "tool", "shell-command", "approval", "none", "unknown")
if ($Phase -notin $validPhases) {
    if ($Action -eq "idle") { $Phase = "none" }
    elseif ($Action -eq "release") { $Phase = "none" }
    elseif ($Action -eq "blocked") { $Phase = "approval" }
    elseif ($Action -eq "working") { $Phase = "thinking" }
    else { $Phase = "unknown" }
}

$sessionId = ""
$toolName = ""
try {
    if ([Console]::IsInputRedirected) {
        $stdinText = [Console]::In.ReadToEnd()
        if (-not [string]::IsNullOrWhiteSpace($stdinText)) {
            $parsed = $stdinText | ConvertFrom-Json -ErrorAction SilentlyContinue
            if ($parsed) {
                if ($parsed.session_id) { $sessionId = [string]$parsed.session_id }
                elseif ($parsed.conversationId) { $sessionId = [string]$parsed.conversationId }
                if ($parsed.tool_name) { $toolName = [string]$parsed.tool_name }
                elseif ($parsed.toolName) { $toolName = [string]$parsed.toolName }
            }
        }
    }
} catch {}

$extraArgs = @()
if ($sessionId) { $extraArgs += @("--session-id", $sessionId.Trim()) }
if ($toolName) { $extraArgs += @("--tool", $toolName.Trim()) }
if ($Action -eq "working") {
    if ($Phase -eq "thinking") {
        $extraArgs += @("--ttl-ms", "120000")
    } else {
        $extraArgs += @("--ttl-ms", "300000")
    }
}
& $wshBin agentstatus $Action --provider "%s" --source hook --phase $Phase @extraArgs *> $null
exit $LASTEXITCODE
`, IntegrationIdMarker, provider, VersionMarker, HookInstallVersion, provider, provider)
}

func AgentStatusShellHookScript(provider string) string {
	return fmt.Sprintf(`#!/bin/sh
# installed by Snorkeling
# managed by Snorkeling; reinstalling the integration overwrites this file.
# %s%s
# %s%d

action="${1:-}"
phase_arg="${2:-}"
case "$action" in
  working|idle|blocked|release|unknown) ;;
  *) exit 0 ;;
esac

[ -n "${WAVETERM_BLOCKID:-}" ] || exit 0
[ -n "${WAVETERM_JWT:-}" ] || exit 0

resolve_hook_path() {
  candidate="$1"
  if [ -e "$candidate" ]; then
    printf '%%s\n' "$candidate"
    return 0
  fi
  if command -v cygpath >/dev/null 2>&1; then
    converted="$(cygpath -u "$candidate" 2>/dev/null)"
    if [ -n "$converted" ] && [ -e "$converted" ]; then
      printf '%%s\n' "$converted"
      return 0
    fi
  fi
  if command -v wslpath >/dev/null 2>&1; then
    converted="$(wslpath -u "$candidate" 2>/dev/null)"
    if [ -n "$converted" ] && [ -e "$converted" ]; then
      printf '%%s\n' "$converted"
      return 0
    fi
  fi
  return 1
}

check_wsh_candidate() {
  candidate="$1"
  [ -n "$candidate" ] || return 1
  resolved="$(resolve_hook_path "$candidate")" || return 1
  [ -x "$resolved" ] || return 1
  wsh_bin="$resolved"
  return 0
}

wsh_bin=""
if [ -n "${WAVETERM_WSHBINDIR:-}" ]; then
  check_wsh_candidate "${WAVETERM_WSHBINDIR}/wsh" || check_wsh_candidate "${WAVETERM_WSHBINDIR}/wsh.exe" || true
fi
if [ -z "$wsh_bin" ] && command -v wsh >/dev/null 2>&1; then
  wsh_bin="$(command -v wsh)"
fi
if [ -z "$wsh_bin" ] && command -v wsh.exe >/dev/null 2>&1; then
  wsh_bin="$(command -v wsh.exe)"
fi
if [ -z "$wsh_bin" ] && [ -n "${LOCALAPPDATA:-}" ]; then
  check_wsh_candidate "${LOCALAPPDATA}\snorkeling\Data\bin\wsh.exe" || true
fi
if [ -z "$wsh_bin" ] && [ -n "${USERPROFILE:-}" ]; then
  check_wsh_candidate "${USERPROFILE}\.snorkeling\bin\wsh.exe" || true
fi
[ -n "$wsh_bin" ] || exit 0

hook_input_file="$(mktemp "${TMPDIR:-/tmp}/snorkeling-agent-status.XXXXXX")" || exit 0
trap 'rm -f "$hook_input_file"' EXIT HUP INT TERM
cat >"$hook_input_file" 2>/dev/null || true

if command -v python3 >/dev/null 2>&1; then
  SNORKELING_AGENT_ACTION="$action" \
  SNORKELING_AGENT_PHASE="$phase_arg" \
  SNORKELING_AGENT_PROVIDER="%s" \
  SNORKELING_HOOK_INPUT_FILE="$hook_input_file" \
  SNORKELING_WSH_BIN="$wsh_bin" \
  python3 - <<'PY'
import json
import os
import subprocess
import time

action = os.environ.get("SNORKELING_AGENT_ACTION", "")
phase_arg = os.environ.get("SNORKELING_AGENT_PHASE", "")
provider = os.environ.get("SNORKELING_AGENT_PROVIDER", "")
wsh_bin = os.environ.get("SNORKELING_WSH_BIN", "wsh")
hook_input_file = os.environ.get("SNORKELING_HOOK_INPUT_FILE", "")

hook_input = {}
if hook_input_file:
    try:
        with open(hook_input_file, encoding="utf-8") as handle:
            content = handle.read()
        if content.strip():
            hook_input = json.loads(content)
    except Exception:
        hook_input = {}

hook_event_name = str(hook_input.get("hook_event_name") or "")
if provider == "claude" and hook_event_name == "SubagentStop":
    raise SystemExit(0)
if provider == "claude" and hook_input.get("agent_id") and action in ("idle", "release"):
    raise SystemExit(0)

tool_name = hook_input.get("tool_name") or hook_input.get("toolName")
if not isinstance(tool_name, str):
    tool_name = ""
tool_name = tool_name.strip()

session_id = hook_input.get("session_id") or hook_input.get("conversationId")
if not isinstance(session_id, str):
    session_id = ""
session_id = session_id.strip()

phase = phase_arg if phase_arg in ("thinking", "tool", "shell-command", "approval", "none", "unknown") else "unknown"
if phase == "unknown":
    if action in ("idle", "release"):
        phase = "none"
    elif action == "blocked":
        phase = "approval"
    elif action == "working":
        phase = "tool" if tool_name or hook_event_name == "PreToolUse" else "thinking"

cmd = [
    wsh_bin,
    "agentstatus",
    action,
    "--provider",
    provider,
    "--source",
    "hook",
    "--phase",
    phase,
    "--seq",
    str(time.time_ns()),
]
if tool_name:
    cmd.extend(["--tool", tool_name])
if session_id:
    cmd.extend(["--session-id", session_id])
if action == "working":
    # watchdog: thinking 2min (model hang), tool/shell-command 5min (long tools)
    ttl_ms = "120000" if phase == "thinking" else "300000"
    cmd.extend(["--ttl-ms", ttl_ms])

try:
    subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2)
except Exception:
    pass
PY
else
  case "$phase_arg" in
    thinking|tool|shell-command|approval|none|unknown) phase="$phase_arg" ;;
    *) phase="unknown" ;;
  esac
  [ "$phase" = "unknown" ] && [ "$action" = "idle" ] && phase="none"
  [ "$phase" = "unknown" ] && [ "$action" = "release" ] && phase="none"
  [ "$phase" = "unknown" ] && [ "$action" = "blocked" ] && phase="approval"
  [ "$phase" = "unknown" ] && [ "$action" = "working" ] && phase="thinking"
  if [ "$action" = "working" ]; then
    if [ "$phase" = "thinking" ]; then
      "$wsh_bin" agentstatus "$action" --provider "%s" --source hook --phase "$phase" --ttl-ms 120000 >/dev/null 2>&1 || true
    else
      "$wsh_bin" agentstatus "$action" --provider "%s" --source hook --phase "$phase" --ttl-ms 300000 >/dev/null 2>&1 || true
    fi
  else
    "$wsh_bin" agentstatus "$action" --provider "%s" --source hook --phase "$phase" >/dev/null 2>&1 || true
  fi
fi
`, IntegrationIdMarker, provider, VersionMarker, HookInstallVersion, provider, provider, provider, provider)
}

// HookScriptVersion reads the SNORKELING_AGENT_STATUS_INTEGRATION_VERSION
// marker out of any installed hook script (comment markers tolerate #, //
// and rem prefixes).
func HookScriptVersion(script string) int {
	for _, line := range strings.Split(script, "\n") {
		line = strings.TrimSpace(line)
		for _, prefix := range []string{"#", "//", "rem"} {
			if strings.HasPrefix(line, prefix) {
				line = strings.TrimSpace(strings.TrimPrefix(line, prefix))
				break
			}
		}
		if !strings.HasPrefix(line, VersionMarker) {
			continue
		}
		var version int
		if _, err := fmt.Sscanf(strings.TrimSpace(strings.TrimPrefix(line, VersionMarker)), "%d", &version); err == nil {
			return version
		}
	}
	return 0
}

func ConfigDirFromEnvOrHome(envName string, homeRelative string) (string, error) {
	if value := strings.TrimSpace(os.Getenv(envName)); value != "" {
		return ExpandTilde(value)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, homeRelative), nil
}

// openCodeConfigDir returns the OpenCode global config directory (where plugins/
// and opencode.json[c] live). OpenCode resolves it as <xdgConfig>/opencode (which
// defaults to ~/.config/opencode on all OSes including Windows, confirmed via
// `opencode debug paths`), honoring OPENCODE_CONFIG_DIR overrides. On Windows,
// %APPDATA%\opencode is retained only as a fallback when ~/.config/opencode does

func ExpandTilde(path string) (string, error) {
	if path == "~" {
		return os.UserHomeDir()
	}
	if strings.HasPrefix(path, "~/") {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		return filepath.Join(home, strings.TrimPrefix(path, "~/")), nil
	}
	return path, nil
}

func IsDir(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

func ReadOptionalFile(path string) (string, error) {
	barr, err := os.ReadFile(path)
	if err == nil {
		return string(barr), nil
	}
	if os.IsNotExist(err) {
		return "", nil
	}
	return "", err

}

func ShellSingleQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "'\"'\"'") + "'"
}

func ShellDoubleQuote(value string) string {
	return `"` + strings.ReplaceAll(value, `"`, `\"`) + `"`
}

func MakeExecutable(path string) error {
	info, err := os.Stat(path)
	if err != nil {
		return err
	}
	return os.Chmod(path, info.Mode()|0o755)
}
