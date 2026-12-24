// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package descriptors

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
)

// opencode.go owns the OpenCode integration: one managed plugin file
// <config>/plugins/snorkeling-agent-status.ts. OpenCode auto-discovers
// plugins from that directory; no host config merge is needed.
//
// Moved from pkg/agentstatus/hookinstall.go (Pack P3), behavior unchanged.

// OpenCodeConfigDir returns the OpenCode global config directory (where
// plugins/ and opencode.json[c] live). OpenCode resolves it as
// <xdgConfig>/opencode (which defaults to ~/.config/opencode on all OSes
// including Windows, confirmed via `opencode debug paths`), honoring
// OPENCODE_CONFIG_DIR overrides. On Windows, %APPDATA%\opencode is retained
// only as a fallback when ~/.config/opencode does not exist.
func OpenCodeConfigDir() (string, error) {
	if value := strings.TrimSpace(os.Getenv(agenthook.OpenCodeConfigEnvVar)); value != "" {
		return agenthook.ExpandTilde(value)
	}
	if xdg := strings.TrimSpace(os.Getenv("XDG_CONFIG_HOME")); xdg != "" {
		return filepath.Join(xdg, "opencode"), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	dotConfig := filepath.Join(home, ".config", "opencode")
	if agenthook.IsDir(dotConfig) {
		return dotConfig, nil
	}
	if runtime.GOOS == "windows" {
		if appData := strings.TrimSpace(os.Getenv("APPDATA")); appData != "" {
			legacy := filepath.Join(appData, "opencode")
			if agenthook.IsDir(legacy) {
				return legacy, nil
			}
		}
		legacyRoaming := filepath.Join(home, "AppData", "Roaming", "opencode")
		if agenthook.IsDir(legacyRoaming) {
			return legacyRoaming, nil
		}
	}
	return dotConfig, nil
}

func OpenCodePluginInstallName() string {
	return agenthook.HookInstallBaseName + ".ts"
}

// InstallOpenCode is the legacy install entry (no backup).
func InstallOpenCode() (agenthook.HookInstallResult, error) {
	dir, err := OpenCodeConfigDir()
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	if !agenthook.IsDir(dir) {
		return agenthook.HookInstallResult{}, fmt.Errorf("opencode config directory not found at %s. install OpenCode first", dir)
	}
	pluginDir := filepath.Join(dir, "plugins")
	if err := os.MkdirAll(pluginDir, 0o755); err != nil {
		return agenthook.HookInstallResult{}, err
	}
	hookPath := filepath.Join(pluginDir, OpenCodePluginInstallName())
	if err := agenthook.WriteHookScriptContent(hookPath, OpenCodePluginSource()); err != nil {
		return agenthook.HookInstallResult{}, err
	}
	// Clean up obsolete singular plugin/ file if Snorkeling previously wrote one.
	legacyPath := filepath.Join(dir, "plugin", OpenCodePluginInstallName())
	if legacyBytes, readErr := os.ReadFile(legacyPath); readErr == nil &&
		strings.Contains(string(legacyBytes), agenthook.IntegrationIdMarker+agenthook.HookTargetOpenCode) {
		_ = os.Remove(legacyPath)
	}
	return agenthook.HookInstallResult{
		Provider:  agenthook.HookTargetOpenCode,
		HookPath:  hookPath,
		HooksPath: pluginDir,
	}, nil
}

func CheckOpenCode() agenthook.HookStatus {
	status := agenthook.HookStatus{
		Provider:        agenthook.HookTargetOpenCode,
		RequiredVersion: agenthook.HookInstallVersion,
	}
	dir, err := OpenCodeConfigDir()
	if err != nil {
		status.Reason = err.Error()
		status.NeedsInstall = true
		return status
	}
	status.HookPath = filepath.Join(dir, "plugins", OpenCodePluginInstallName())
	if !agenthook.IsDir(dir) {
		status.Reason = fmt.Sprintf("opencode config directory not found at %s", dir)
		status.NeedsInstall = true
		return status
	}
	status.Supported = true
	script, err := os.ReadFile(status.HookPath)
	if err != nil {
		if os.IsNotExist(err) {
			status.Reason = "plugin not installed"
		} else {
			status.Reason = err.Error()
		}
		status.NeedsInstall = true
		return status
	}
	status.Installed = true
	status.InstalledVersion = agenthook.HookScriptVersion(string(script))
	hookOk := strings.Contains(string(script), agenthook.IntegrationIdMarker+agenthook.HookTargetOpenCode) &&
		status.InstalledVersion >= agenthook.HookInstallVersion &&
		strings.Contains(string(script), "agentstatus")
	status.Current = hookOk
	status.NeedsInstall = !status.Current
	if !status.Current {
		status.Reason = "opencode plugin is missing or outdated"
	}
	return status
}

func openCodePluginPath() (string, error) {
	dir, err := OpenCodeConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "plugins", OpenCodePluginInstallName()), nil
}

func openCodeDescriptor() agenthook.HookDescriptor {
	return agenthook.HookDescriptor{
		Provider: agenthook.HookTargetOpenCode,
		Install:  InstallOpenCode,
		Check:    CheckOpenCode,
		BackupTargets: func() []string {
			// The plugin file is wholly owned and created, never merged; an
			// uninstall removes it, so no backup target exists.
			return nil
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
				scriptFileFootprint(status.Provider, status.HookPath, agenthook.FootprintKindPlugin, agenthook.HookTargetOpenCode))
			return footprint
		},
		DiffInstall: func() ([]agenthook.HookFileDiff, error) {
			hookPath, err := openCodePluginPath()
			if err != nil {
				return nil, err
			}
			before, _ := agenthook.ReadOptionalFile(hookPath)
			return []agenthook.HookFileDiff{agenthook.MakeFileDiff(hookPath, before, agenthook.HookScriptContentForWrite(OpenCodePluginSource()))}, nil
		},
		DiffUninstall: func() ([]agenthook.HookFileDiff, error) {
			hookPath, err := openCodePluginPath()
			if err != nil {
				return nil, err
			}
			before, err := agenthook.ReadOptionalFile(hookPath)
			if err != nil || before == "" {
				return nil, nil
			}
			return []agenthook.HookFileDiff{agenthook.MakeFileDiff(hookPath, before, "")}, nil
		},
		Uninstall: func(opts agenthook.UninstallOptions) (agenthook.HookUninstallResult, error) {
			result := agenthook.HookUninstallResult{Provider: agenthook.HookTargetOpenCode}
			hookPath, err := openCodePluginPath()
			if err != nil {
				return result, err
			}
			if removed, err := removeManagedFile(hookPath); err != nil {
				return result, err
			} else if removed != "" {
				result.RemovedFiles = append(result.RemovedFiles, removed)
			}
			// Also sweep the obsolete singular plugin/ copy if it still exists.
			dir, err := OpenCodeConfigDir()
			if err != nil {
				return result, err
			}
			legacyPath := filepath.Join(dir, "plugin", OpenCodePluginInstallName())
			if legacyBytes, readErr := os.ReadFile(legacyPath); readErr == nil &&
				strings.Contains(string(legacyBytes), agenthook.IntegrationIdMarker+agenthook.HookTargetOpenCode) {
				if err := os.Remove(legacyPath); err == nil {
					result.RemovedFiles = append(result.RemovedFiles, legacyPath)
				}
			}
			return result, nil
		},
		// Probe is nil: the plugin is TypeScript loaded by the OpenCode host,
		// not a standalone executable; PingProvider reports it unsupported.
	}
}

func OpenCodePluginSource() string {
	return fmt.Sprintf(`// installed by Snorkeling
// managed by Snorkeling; reinstalling the integration overwrites this file.
// %s%s
// %s%d

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

const THINK_TTL_MS = 120000; // thinking reports expire after 2min without renewal
const TOOL_TTL_MS = 300000;  // tool reports expire after 5min without renewal
const ERROR_TTL_MS = 60000;  // model-error reports self-clear after 1min
const RENEW_MIN_MS = 30000;  // rate-limit event-driven working renewals

let current = null; // {phase, toolName, sessionId}
let lastRenewAt = 0;

function hasSnorkelingEnv() {
  return Boolean(process.env.WAVETERM_BLOCKID && process.env.WAVETERM_JWT);
}

export const SnorkelingAgentStatusPlugin = async () => ({
  event: async ({ event }) => {
    if (!hasSnorkelingEnv() || !event) return;
    if (event.type === "message.part.updated") {
      renewWorking(extractSessionId(event));
      return;
    }
    const mapped = mapEvent(event);
    if (!mapped) return;
    report(mapped.state, mapped.phase, mapped.sessionId, mapped.opts);
  },
  "chat.message": async (input) => {
    if (!hasSnorkelingEnv()) return;
    const sessionId = typeof input?.sessionID === "string" ? input.sessionID : "";
    report("release", "none", sessionId, { source: "provider" });
    report("working", "thinking", sessionId, { ttlMs: THINK_TTL_MS });
  },
  "tool.execute.before": async (input) => {
    if (!hasSnorkelingEnv()) return;
    const sessionId = typeof input?.sessionID === "string" ? input.sessionID : "";
    const toolName = typeof input?.tool === "string" ? input.tool : "";
    report("working", "tool", sessionId, { toolName, ttlMs: TOOL_TTL_MS });
  },
  "tool.execute.after": async (input) => {
    if (!hasSnorkelingEnv()) return;
    const sessionId = typeof input?.sessionID === "string" ? input.sessionID : "";
    report("working", "thinking", sessionId, { ttlMs: THINK_TTL_MS });
  },
  "permission.ask": async (input) => {
    if (!hasSnorkelingEnv()) return;
    const sessionId = typeof input?.sessionID === "string" ? input.sessionID : "";
    report("blocked", "approval", sessionId);
  },
});

export default SnorkelingAgentStatusPlugin;

function extractSessionId(event) {
  const props = event?.properties;
  if (typeof props?.sessionID === "string") return props.sessionID;
  if (typeof event?.properties.sessionID === "string") return event.properties.sessionID;
  if (typeof props?.part?.sessionID === "string") return props.part.sessionID;
  return "";
}

function mapEvent(event) {
  if (!event) return null;
  // OpenCode carries the conversation id on every event's properties. Reporting
  // it lets Snorkeling bind the block to the live session (model + emoji persona).
  const sessionId = extractSessionId(event);
  if (event.type === "permission.asked" || event.type === "permission.updated") {
    return { state: "blocked", phase: "approval", sessionId };
  }
  if (event.type === "permission.replied") {
    return { state: "working", phase: "thinking", sessionId, opts: { ttlMs: THINK_TTL_MS } };
  }
  if (event.type === "session.idle") {
    return { state: "idle", phase: "none", sessionId };
  }
  if (event.type === "session.error") {
    const errName = typeof event?.properties?.error?.name === "string" ? event.properties.error.name : "session-error";
    return {
      state: "error",
      phase: "none",
      sessionId,
      opts: { ttlMs: ERROR_TTL_MS, source: "provider", reason: errName },
    };
  }
  if (event.type !== "session.status") return null;
  const statusType = event?.properties?.status?.type;
  if (statusType === "busy") {
    return { state: "working", phase: "thinking", sessionId, opts: { ttlMs: THINK_TTL_MS } };
  }
  if (statusType === "retry") {
    const msg = String(event?.properties?.status?.message || "").toLowerCase();
    if (msg.includes("429") || msg.includes("rate")) {
      return {
        state: "rate-limited",
        phase: "none",
        sessionId,
        opts: { ttlMs: ERROR_TTL_MS, source: "provider", reason: "retry-rate-limit" },
      };
    }
    return { state: "working", phase: "thinking", sessionId, opts: { ttlMs: THINK_TTL_MS } };
  }
  if (statusType === "idle") {
    return { state: "idle", phase: "none", sessionId };
  }
  return null;
}

function renewWorking(sessionId) {
  if (!current) return;
  const now = Date.now();
  if (now - lastRenewAt < RENEW_MIN_MS) return;
  lastRenewAt = now;
  const phase = current.phase === "tool" ? "tool" : "thinking";
  report("working", phase, sessionId || current.sessionId, {
    toolName: phase === "tool" ? current.toolName : "",
    ttlMs: phase === "tool" ? TOOL_TTL_MS : THINK_TTL_MS,
  });
}

function resolveWsh() {
  const bindir = process.env.WAVETERM_WSHBINDIR;
  const candidates = [];
  if (bindir) {
    candidates.push(bindir + "/wsh", bindir + "/wsh.exe");
  }
  if (process.platform === "win32") {
    candidates.push(
      (process.env.LOCALAPPDATA || "") + "\\snorkeling\\Data\\bin\\wsh.exe",
      (process.env.USERPROFILE || "") + "\\.snorkeling\\bin\\wsh.exe"
    );
  } else {
    // Snorkeling installs wsh to ~/.snorkeling/bin even when the launch env
    // (e.g. a remote agent session) does not put that dir on PATH.
    candidates.push((process.env.HOME || "") + "/.snorkeling/bin/wsh");
  }
  candidates.push("wsh", "wsh.exe");
  return candidates.find((c) => c && exists(c)) || "wsh";
}

function exists(p) {
  try {
    return existsSync(p);
  } catch {
    return false;
  }
}

function report(state, phase, sessionId, opts) {
  const wsh = resolveWsh();
  const source = opts?.source || "hook";
  const args = [
    "agentstatus", state,
    "--provider", "opencode",
    "--source", source,
    "--phase", phase,
  ];
  if (sessionId) args.push("--session-id", sessionId);
  if (opts?.toolName) args.push("--tool", opts.toolName);
  if (opts?.reason) args.push("--reason", opts.reason);
  const ttlMs = opts?.ttlMs ?? (state === "working" ? TOOL_TTL_MS : 0);
  if (ttlMs > 0) args.push("--ttl-ms", String(ttlMs));
  if (state === "working") {
    current = { phase, toolName: opts?.toolName || "", sessionId: sessionId || current?.sessionId || "" };
    lastRenewAt = Date.now();
  } else if (state === "idle" || state === "release") {
    if (source === "hook") current = null;
  }
  try {
    const child = spawn(wsh, args, { stdio: "ignore", detached: true });
    // spawn failures (e.g. wsh missing from PATH) surface async via the "error"
    // event; with no handler they become an uncaughtException that kills the
    // agent. Status reporting is best-effort — never let it crash the agent.
    child.on("error", () => {});
    child.unref();
  } catch {}
}
`, agenthook.IntegrationIdMarker, agenthook.HookTargetOpenCode, agenthook.VersionMarker, agenthook.HookInstallVersion)
}
