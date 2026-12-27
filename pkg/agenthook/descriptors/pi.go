// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package descriptors

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
)

// pi.go owns the Pi integration: one managed extension file
// <agent-dir>/extensions/snorkeling-agent-status.ts. Pi auto-discovers
// global extensions from that directory; no host config merge is needed.
//
// Moved from pkg/agentstatus/hookinstall.go (Pack P3), behavior unchanged.

// PiAgentConfigDir returns the Pi agent config directory where global
// extensions are auto-discovered from <dir>/extensions/*.ts. Pi honors
// PI_CODING_AGENT_DIR; the default is ~/.pi/agent.
func PiAgentConfigDir() (string, error) {
	if value := strings.TrimSpace(os.Getenv(agenthook.PiConfigEnvVar)); value != "" {
		return agenthook.ExpandTilde(value)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".pi", "agent"), nil
}

func PiExtensionInstallName() string {
	return agenthook.HookInstallBaseName + ".ts"
}

// InstallPi is the legacy install entry (no backup).
func InstallPi() (agenthook.HookInstallResult, error) {
	dir, err := PiAgentConfigDir()
	if err != nil {
		return agenthook.HookInstallResult{}, err
	}
	if !agenthook.IsDir(dir) {
		return agenthook.HookInstallResult{}, fmt.Errorf("pi config directory not found at %s. install Pi first", dir)
	}
	extDir := filepath.Join(dir, "extensions")
	if err := os.MkdirAll(extDir, 0o755); err != nil {
		return agenthook.HookInstallResult{}, err
	}
	hookPath := filepath.Join(extDir, PiExtensionInstallName())
	if err := agenthook.WriteHookScriptContent(hookPath, PiExtensionSource()); err != nil {
		return agenthook.HookInstallResult{}, err
	}
	return agenthook.HookInstallResult{
		Provider:  agenthook.HookTargetPi,
		HookPath:  hookPath,
		HooksPath: extDir,
	}, nil
}

func CheckPi() agenthook.HookStatus {
	status := agenthook.HookStatus{
		Provider:        agenthook.HookTargetPi,
		RequiredVersion: agenthook.HookInstallVersion,
	}
	dir, err := PiAgentConfigDir()
	if err != nil {
		status.Reason = err.Error()
		status.NeedsInstall = true
		return status
	}
	status.HookPath = filepath.Join(dir, "extensions", PiExtensionInstallName())
	if !agenthook.IsDir(dir) {
		status.Reason = fmt.Sprintf("pi config directory not found at %s", dir)
		status.NeedsInstall = true
		return status
	}
	status.Supported = true
	script, err := os.ReadFile(status.HookPath)
	if err != nil {
		if os.IsNotExist(err) {
			status.Reason = "extension not installed"
		} else {
			status.Reason = err.Error()
		}
		status.NeedsInstall = true
		return status
	}
	status.Installed = true
	status.InstalledVersion = agenthook.HookScriptVersion(string(script))
	hookOk := strings.Contains(string(script), agenthook.IntegrationIdMarker+agenthook.HookTargetPi) &&
		status.InstalledVersion >= agenthook.HookInstallVersion &&
		strings.Contains(string(script), "agentstatus")
	status.Current = hookOk
	status.NeedsInstall = !status.Current
	if !status.Current {
		status.Reason = "pi extension is missing or outdated"
	}
	return status
}

func piExtensionPath() (string, error) {
	dir, err := PiAgentConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "extensions", PiExtensionInstallName()), nil
}

func piDescriptor() agenthook.HookDescriptor {
	return agenthook.HookDescriptor{
		Provider: agenthook.HookTargetPi,
		Install:  InstallPi,
		Check:    CheckPi,
		BackupTargets: func() []string {
			// The extension file is wholly owned and created, never merged;
			// an uninstall removes it, so no backup target exists.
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
				scriptFileFootprint(status.Provider, status.HookPath, agenthook.FootprintKindPlugin, agenthook.HookTargetPi))
			return footprint
		},
		DiffInstall: func() ([]agenthook.HookFileDiff, error) {
			hookPath, err := piExtensionPath()
			if err != nil {
				return nil, err
			}
			before, _ := agenthook.ReadOptionalFile(hookPath)
			return []agenthook.HookFileDiff{agenthook.MakeFileDiff(hookPath, before, agenthook.HookScriptContentForWrite(PiExtensionSource()))}, nil
		},
		DiffUninstall: func() ([]agenthook.HookFileDiff, error) {
			hookPath, err := piExtensionPath()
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
			result := agenthook.HookUninstallResult{Provider: agenthook.HookTargetPi}
			hookPath, err := piExtensionPath()
			if err != nil {
				return result, err
			}
			if removed, err := removeManagedFile(hookPath); err != nil {
				return result, err
			} else if removed != "" {
				result.RemovedFiles = append(result.RemovedFiles, removed)
			}
			return result, nil
		},
		// Probe is nil: the extension is TypeScript loaded by the pi host,
		// not a standalone executable; PingProvider reports it unsupported.
	}
}

//	stale.
//   - model errors are reported on their own "provider" source with a short
//     TTL, so they surface immediately (rank above working) without clobbering
//     the working report slot, and self-clear when the error passes.
func PiExtensionSource() string {
	return fmt.Sprintf(`// installed by Snorkeling
// managed by Snorkeling; reinstalling the integration overwrites this file.
// %s%s
// %s%d

const THINK_TTL_MS = 120000; // thinking reports expire after 2min without renewal (model hang)
const TOOL_TTL_MS = 300000;  // tool reports expire after 5min without renewal (long tools)
const ERROR_TTL_MS = 60000; // model-error reports self-clear after 1min
const RENEW_MIN_MS = 30000; // rate-limit event-driven working renewals
const ERROR_TEXT_MAX = 160; // one-line error summary budget (the backend re-truncates at 200 runes)

let current = null; // {phase, toolName} of the last working report
let lastRenewAt = 0;
// Monotonic per-process sequence: every report carries --seq. Each report is a
// detached wsh spawn (Windows), so two events 100ms apart can arrive out of
// order; without a sequence a slow working report overwrites a fast error report.
let reportSeq = Date.now() * 1000;
// Turn memory. turn_end / message_end / agent_before_settle only record here
// (zero extra spawns); agent_settled is the single publish point for the final
// state of the turn.
let runError = "";
let runReason = "";
let lastOutcome = "";
let lastHttpStatus = 0;
// providerSlotDirty remembers whether this turn wrote the short-TTL provider
// slot, so a normal turn pays no extra spawn for a provider release.
let providerSlotDirty = false;

export default function (pi) {
  pi.on("agent_start", () => {
    runError = "";
    runReason = "";
    lastOutcome = "";
    lastHttpStatus = 0;
    // hook: working shares the source with hook: error but carries a higher seq,
    // so a new turn self-heals the red badge.
    report("working", "thinking", null, { ttlMs: THINK_TTL_MS });
    releaseProviderSlot();
  });
  pi.on("tool_call", (event) => report("working", "tool", event?.toolName, { ttlMs: TOOL_TTL_MS }));
  // Renew on activity: streaming tokens, finished tools. A hung provider request
  // fires none of these, so the working TTL runs out and the status decays to
  // stale instead of spinning forever.
  pi.on("message_update", () => renewWorking());
  pi.on("tool_execution_end", () => renewWorking());
  pi.on("message_end", (event) => recordMessage(event?.message));
  pi.on("turn_end", (event) => {
    recordMessage(event?.message);
    recordOutcome(event?.outcome);
    if (event?.outcome !== "error") renewWorking();
  });
  pi.on("agent_before_settle", (event) => recordOutcome(event?.outcome));
  pi.on("agent_settled", (event) => settleTurn(event));
  pi.on("ui_prompt_start", (event) =>
    report("blocked", "approval", null, { reason: "ui-prompt", message: event?.title })
  );
  pi.on("ui_prompt_end", () => {
    if (!current) {
      report("idle", "none");
      return;
    }
    const phase = current.phase === "tool" ? "tool" : "thinking";
    report("working", phase, phase === "tool" ? current.toolName : null, {
      ttlMs: phase === "tool" ? TOOL_TTL_MS : THINK_TTL_MS,
    });
  });
  pi.on("session_shutdown", () => report("release", "none"));
  // after_provider_response only fires when an HTTP response arrives. It is a
  // *transient* signal: pi retries 429/5xx itself, so it lands on the provider
  // slot with a short TTL and is released as soon as a 2xx shows up.
  pi.on("after_provider_response", (event) => {
    const status = event && typeof event.status === "number" ? event.status : 0;
    if (status === 429) {
      lastHttpStatus = status;
      report("rate-limited", "none", null, { ttlMs: ERROR_TTL_MS, source: "provider", reason: "model-http-429" });
    } else if (status >= 400) {
      lastHttpStatus = status;
      report("error", "none", null, { ttlMs: ERROR_TTL_MS, source: "provider", reason: "model-http-" + status });
    } else if (status >= 200 && status < 400) {
      lastHttpStatus = status;
      releaseProviderSlot();
    }
  });
}

// settleTurn publishes the final state of a turn. pi's own outcome is
// authoritative: an SSE-level failure after a 200 response never reaches
// after_provider_response, but turn_end / agent_before_settle still carry
// outcome=error plus the assistant message's errorMessage.
function settleTurn(event) {
  const aborted = event?.aborted === true || lastOutcome === "aborted";
  const failed =
    !aborted && (lastOutcome === "error" || (lastOutcome !== "completed" && runError !== ""));
  if (aborted) {
    // Esc: the user interrupted on purpose, so this is idle, not an error.
    report("idle", "none");
  } else if (failed) {
    // Persistent hook error: NO --ttl-ms, so it cannot be whitewashed into a
    // green "Done" 60s later. Only a new turn (agent_start) may clear it.
    report("error", "none", null, {
      source: "hook",
      reason: runReason || "agent-turn-error",
      message: runError,
    });
  } else {
    report("idle", "none");
  }
  runError = "";
  runReason = "";
  lastOutcome = "";
  lastHttpStatus = 0;
  current = null;
  releaseProviderSlot();
}

function recordMessage(message) {
  if (!message) return;
  const stopReason = typeof message.stopReason === "string" ? message.stopReason : "";
  const errorMessage = typeof message.errorMessage === "string" ? message.errorMessage : "";
  if (errorMessage !== "" || stopReason === "error") {
    const summary = extractErrorSummary(errorMessage);
    if (summary !== "") runError = summary;
    runReason = classifyErrorReason(errorMessage, lastHttpStatus);
    lastOutcome = "error";
  }
}

function recordOutcome(outcome) {
  if (typeof outcome !== "string" || outcome === "") return;
  lastOutcome = outcome;
  if (outcome === "completed") {
    // pi recovered on its own (internal retry / compaction): an earlier error
    // must not stick to the final state.
    runError = "";
    runReason = "";
  }
}

// releaseProviderSlot clears the short-TTL provider slot, but only when this
// turn actually wrote it — a normal turn must not pay an extra wsh spawn.
function releaseProviderSlot() {
  if (!providerSlotDirty) return;
  providerSlotDirty = false;
  report("release", "none", null, { source: "provider" });
}

// Renew the working report at its current phase. Renewing mid-tool as
// "thinking" would wrongly shrink the TTL from 5min to 2min, so preserve the
// phase from the last working report (tool stays tool until it ends).
function renewWorking() {
  const now = Date.now();
  if (now - lastRenewAt < RENEW_MIN_MS) return;
  lastRenewAt = now;
  const phase = current && current.phase === "tool" ? "tool" : "thinking";
  report("working", phase, phase === "tool" ? current.toolName : null, {
    ttlMs: phase === "tool" ? TOOL_TTL_MS : THINK_TTL_MS,
  });
}

// cleanText folds every newline/tab into a single space: a status message is
// rendered on one line, and the backend truncates by rune afterwards.
function cleanText(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
}

// extractErrorSummary turns the upstream body into one short human line:
//   Error: 400: {"code":"9","message":"safety check failed",...}
// becomes "400: safety check failed". When the JSON cannot be understood the
// original text survives (truncated) — a raw body beats an empty tooltip.
function extractErrorSummary(raw) {
  let text = cleanText(raw);
  if (text === "") return "";
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1));
      const inner =
        typeof parsed?.message === "string"
          ? parsed.message
          : typeof parsed?.error?.message === "string"
            ? parsed.error.message
            : typeof parsed?.error === "string"
              ? parsed.error
              : "";
      if (inner) {
        const status = /\b(\d{3})\b/.exec(text.slice(0, start));
        text = status ? status[1] + ": " + inner : inner;
      }
    } catch {}
  }
  const chars = Array.from(text);
  if (chars.length > ERROR_TEXT_MAX) text = chars.slice(0, ERROR_TEXT_MAX).join("") + "…";
  return text;
}

function classifyErrorReason(raw, httpStatus) {
  const text = cleanText(raw).toLowerCase();
  if (text.indexOf("safety") >= 0 && text.indexOf("check") >= 0) return "model-safety-check";
  if (httpStatus === 429 || text.indexOf("429") >= 0 || text.indexOf("rate limit") >= 0) return "model-http-429";
  if (httpStatus >= 400) return "model-http-" + httpStatus;
  if (text.indexOf("context") >= 0 && (text.indexOf("overflow") >= 0 || text.indexOf("window") >= 0)) {
    return "model-context-overflow";
  }
  if (text.indexOf("overloaded") >= 0) return "model-overloaded";
  if (text.indexOf("stream") >= 0) return "model-stream-error";
  return "agent-turn-error";
}

function nextSeq() {
  // Advance with wall-clock microseconds so a later-starting child/subagent
  // exiting in the same block (sending release with a newer timestamp seq)
  // cannot permanently poison the parent pi process's future status reports.
  reportSeq = Math.max(reportSeq + 1, Date.now() * 1000);
  return reportSeq;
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
    return require("node:fs").existsSync(p);
  } catch {
    return false;
  }
}

function report(state, phase, toolName, opts) {
  const wsh = resolveWsh();
  const source = opts?.source || "hook";
  const args = ["agentstatus", state, "--provider", "pi", "--source", source, "--phase", phase];
  if (toolName) args.push("--tool", String(toolName));
  if (opts?.ttlMs) args.push("--ttl-ms", String(opts.ttlMs));
  if (opts?.reason) args.push("--reason", opts.reason);
  const message = cleanText(opts?.message);
  if (message) args.push("--message", message);
  args.push("--seq", String(nextSeq()));
  if (state === "working") current = { phase, toolName: toolName || null };
  if (source === "provider" && state !== "release") providerSlotDirty = true;
  try {
    const { spawn } = require("node:child_process");
    const child = spawn(wsh, args, { stdio: "ignore", detached: true });
    // spawn failures (e.g. wsh missing from PATH) surface async via the "error"
    // event; with no handler they become an uncaughtException that kills the
    // agent. Status reporting is best-effort — never let it crash the agent.
    child.on("error", () => {});
    child.unref();
  } catch {}
}
`, agenthook.IntegrationIdMarker, agenthook.HookTargetPi, agenthook.VersionMarker, agenthook.HookInstallVersion)
}
