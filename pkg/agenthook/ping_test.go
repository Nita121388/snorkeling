// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"context"
	"os"
	"runtime"
	"strings"
	"testing"
	"time"
)

// TestRunProbeSuccessFailureTimeout is the P3 acceptance case: the probe
// executor reports success, non-zero exit and hard timeout as three distinct
// states without ever returning an error for a well-formed command.
func TestRunProbeSuccessFailureTimeout(t *testing.T) {
	ResetTelemetryForTesting()
	defer ResetTelemetryForTesting()

	t.Run("success", func(t *testing.T) {
		name, args := probeEchoCommand("probe-ok")
		res, err := RunProbe(context.Background(), name, args, 5*time.Second, "codex")
		if err != nil {
			t.Fatalf("RunProbe(success): %v", err)
		}
		if !res.Ok || res.ExitCode != 0 || res.TimedOut {
			t.Fatalf("expected success probe, got %+v", res)
		}
		if !strings.Contains(res.Stdout, "probe-ok") {
			t.Fatalf("stdout missing probe-ok: %q", res.Stdout)
		}
		if res.Provider != "codex" || res.At == 0 {
			t.Fatalf("result metadata missing: %+v", res)
		}
	})

	t.Run("failure", func(t *testing.T) {
		name, args := probeExitCommand(3)
		res, err := RunProbe(context.Background(), name, args, 5*time.Second, "claude")
		if err != nil {
			t.Fatalf("RunProbe(failure): %v", err)
		}
		if res.Ok || res.TimedOut || res.ExitCode != 3 {
			t.Fatalf("expected exit-code 3 probe, got %+v", res)
		}
	})

	t.Run("timeout", func(t *testing.T) {
		name, args := probeSleepCommand()
		res, err := RunProbe(context.Background(), name, args, 250*time.Millisecond, "antigravity")
		if err != nil {
			t.Fatalf("RunProbe(timeout): %v", err)
		}
		if res.Ok || !res.TimedOut {
			t.Fatalf("expected timed-out probe, got %+v", res)
		}
		if res.Error == "" {
			t.Fatalf("expected timeout error text: %+v", res)
		}
	})

	// Each probe must have appended one telemetry record.
	events := Events(HookEventsQuery{Provider: "antigravity"})
	if events.Total != 1 || events.Events[0].Event != TelemetryEventProbe {
		t.Fatalf("probe telemetry missing: %+v", events)
	}
}

func TestSanitizeProbeEnv(t *testing.T) {
	t.Setenv("WAVETERM_BLOCKID", "blk-should-not-leak")
	t.Setenv("WAVETERM_JWT", "jwt-should-not-leak")
	t.Setenv("SNORKELING_TEST_INHERITED", "kept")
	env := SanitizeProbeEnv()
	for _, kv := range env {
		if strings.HasPrefix(kv, "WAVETERM_BLOCKID=") || strings.HasPrefix(kv, "WAVETERM_JWT=") {
			t.Fatalf("block identity leaked into probe env: %q", kv)
		}
	}
	if !containsEnv(env, HookProbeEnvVar+"="+HookProbeValue) {
		t.Fatalf("missing probe marker in env: %v", env)
	}
	if !containsEnv(env, "SNORKELING_TEST_INHERITED=kept") {
		t.Fatalf("inherited env was dropped: %v", env)
	}
}

func containsEnv(env []string, want string) bool {
	for _, kv := range env {
		if kv == want {
			return true
		}
	}
	return false
}

func probeEchoCommand(text string) (string, []string) {
	if runtime.GOOS == "windows" {
		return "cmd.exe", []string{"/d", "/q", "/c", "echo " + text}
	}
	return "sh", []string{"-c", "echo " + text}
}

func probeExitCommand(code int) (string, []string) {
	if runtime.GOOS == "windows" {
		return "cmd.exe", []string{"/d", "/q", "/c", "exit " + itoa(code)}
	}
	return "sh", []string{"-c", "exit " + itoa(code)}
}

func probeSleepCommand() (string, []string) {
	if runtime.GOOS == "windows" {
		// ping is present on every Windows host; -n 3 takes ~2s.
		return "ping.exe", []string{"-n", "3", "127.0.0.1"}
	}
	return "sleep", []string{"3"}
}

func itoa(v int) string {
	if v == 0 {
		return "0"
	}
	neg := v < 0
	if neg {
		v = -v
	}
	var buf [20]byte
	i := len(buf)
	for v > 0 {
		i--
		buf[i] = byte('0' + v%10)
		v /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}

// TestPingProviderPluginIntegrationUnsupported pins the honest behavior for
// opencode/pi: their integration is a TypeScript plugin with no standalone
// executable, so a probe reports unsupported instead of pretending success.
func TestPingProviderPluginIntegrationUnsupported(t *testing.T) {
	ResetTelemetryForTesting()
	defer ResetTelemetryForTesting()
	t.Setenv("OPENCODE_CONFIG_DIR", t.TempDir())
	res, err := PingProvider("opencode")
	if err != nil {
		t.Fatalf("PingProvider(opencode): %v", err)
	}
	if res.Ok {
		t.Fatalf("expected unsupported probe result, got ok: %+v", res)
	}
	if !strings.Contains(res.Error, "unsupported") {
		t.Fatalf("expected unsupported reason, got %+v", res)
	}
}

func TestPingProviderUnknown(t *testing.T) {
	if _, err := PingProvider("no-such-agent"); err == nil {
		t.Fatal("expected error for unknown provider")
	}
}

// TestPingProviderMissingScriptFails cleanly: probing a provider whose script
// was never installed yields a failed result (no panic, no block side effect).
func TestPingProviderMissingScriptFails(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("CODEX_HOME", dir)
	t.Setenv("HOME", t.TempDir())
	t.Setenv("USERPROFILE", t.TempDir())
	res, err := PingProvider("codex")
	if err != nil {
		t.Fatalf("PingProvider(codex): %v", err)
	}
	if res.Ok {
		t.Fatalf("probe of missing hook script must not report ok: %+v", res)
	}
	_ = os.Getenv("UNUSED")
}

// probeDescendantHoldsPipeCommand returns a command whose direct child exits
// immediately while a grandchild keeps holding the inherited stdout/stderr
// pipes for a few seconds. Unix: background sleep. Windows: start /b ping.
func probeDescendantHoldsPipeCommand() (string, []string) {
	if runtime.GOOS == "windows" {
		return "cmd.exe", []string{"/d", "/q", "/c", "start /b ping -n 3 127.0.0.1 & echo hi"}
	}
	return "sh", []string{"-c", "sleep 3 & echo hi"}
}

// TestRunProbeHardTimeoutDescendantHoldsPipe pins the "hard" in hard timeout:
// when a grandchild inherits the probe's stdout/stderr pipes, RunProbe must
// still return at (roughly) the timeout, not wait for the pipe to see EOF.
// exec.CommandContext only kills the direct child; without cmd.WaitDelay,
// cmd.Run()'s internal Wait blocks on the pipe copiers until the grandchild
// exits — pre-fix this test measures ~3s for a 200ms timeout (deterministic
// red: the descendant holds the pipe for 3s, the assert ceiling is 1s).
func TestRunProbeHardTimeoutDescendantHoldsPipe(t *testing.T) {
	ResetTelemetryForTesting()
	defer ResetTelemetryForTesting()

	name, args := probeDescendantHoldsPipeCommand()
	start := time.Now()
	res, err := RunProbe(context.Background(), name, args, 200*time.Millisecond, "test")
	elapsed := time.Since(start)
	if err != nil {
		t.Fatalf("RunProbe(descendant): %v", err)
	}
	if elapsed >= 1*time.Second {
		t.Fatalf("hard timeout violated: 200ms probe took %s to return (descendant still holds pipes; TimedOut=%v)", elapsed, res.TimedOut)
	}
}

// TestRunProbeHardTimeoutStillReportsTimedOut locks the semantic that a
// pipe-holding descendant still reports the timeout result (not a launch
// error), so the UI shows a timeout rather than a silent hang or a probe
// failure.
func TestRunProbeHardTimeoutStillReportsTimedOut(t *testing.T) {
	ResetTelemetryForTesting()
	defer ResetTelemetryForTesting()

	name, args := probeDescendantHoldsPipeCommand()
	res, err := RunProbe(context.Background(), name, args, 200*time.Millisecond, "test")
	if err != nil {
		t.Fatalf("RunProbe(descendant): %v", err)
	}
	if !res.TimedOut {
		t.Fatalf("expected TimedOut=true, got %+v", res)
	}
	if res.Error == "" {
		t.Fatalf("expected timeout error text: %+v", res)
	}
}

// TestRunProbeHardTimeoutNormalExit guards against over-fixing: an ordinary
// fast command still completes normally with captured stdout.
func TestRunProbeHardTimeoutNormalExit(t *testing.T) {
	ResetTelemetryForTesting()
	defer ResetTelemetryForTesting()

	name, args := probeEchoCommand("hard-timeout-ok")
	res, err := RunProbe(context.Background(), name, args, 1*time.Second, "test")
	if err != nil {
		t.Fatalf("RunProbe(normal): %v", err)
	}
	if !res.Ok || res.TimedOut {
		t.Fatalf("expected normal success, got %+v", res)
	}
	if !strings.Contains(res.Stdout, "hard-timeout-ok") {
		t.Fatalf("stdout missing hard-timeout-ok: %q", res.Stdout)
	}
}
