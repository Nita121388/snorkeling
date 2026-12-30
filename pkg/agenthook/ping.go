// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

// ping.go is the real-subprocess probe executor behind HookPingCommand.
//
// Red line: a probe must never report agent status for a real block. The
// child environment strips WAVETERM_BLOCKID / WAVETERM_JWT (the hook scripts
// exit 0 immediately without them) and injects SNORKELING_HOOK_PROBE=1 so a
// future probe-aware script can branch on it.

const (
	HookProbeEnvVar  = "SNORKELING_HOOK_PROBE"
	HookProbeValue   = "1"
	HookProbeTimeout = 5 * time.Second
)

// SanitizeProbeEnv builds the child environment: inherit everything except
// the block identity vars, then add the probe marker.
func SanitizeProbeEnv() []string {
	drop := map[string]bool{
		"WAVETERM_BLOCKID": true,
		"WAVETERM_JWT":     true,
	}
	env := make([]string, 0, len(os.Environ())+1)
	for _, kv := range os.Environ() {
		key, _, _ := strings.Cut(kv, "=")
		if drop[key] {
			continue
		}
		env = append(env, kv)
	}
	return append(env, HookProbeEnvVar+"="+HookProbeValue)
}

// RunProbe executes one command with the probe environment under a hard
// timeout, capturing stdout, stderr, exit code and wall-clock round trip.
// A non-zero exit is a result (Ok=false), not an error; err is reserved for
// failures to launch (missing binary, unsupported integration).
func RunProbe(ctx context.Context, name string, args []string, timeout time.Duration, provider string) (HookPingResult, error) {
	if name == "" {
		return HookPingResult{}, fmt.Errorf("probe target is empty")
	}
	if timeout <= 0 {
		timeout = HookProbeTimeout
	}
	result := HookPingResult{
		Provider: provider,
		Command:  strings.TrimSpace(name + " " + strings.Join(args, " ")),
		At:       time.Now().UnixMilli(),
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	// N-1231-agenthook-probe-hard-timeout：CommandContext 只杀直接子进程，孙进程继承
	// stdout/stderr 管道时 Wait 会被管道 copier 阻塞到孙进程退出；WaitDelay 让 ctx
	// 超时后再给管道一小段排空时间即强制返回（残余内容丢弃）。
	cmd.WaitDelay = 500 * time.Millisecond
	cmd.Env = SanitizeProbeEnv()
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	start := time.Now()
	runErr := cmd.Run()
	result.RttMs = time.Since(start).Milliseconds()
	result.Stdout = stdout.String()
	result.Stderr = stderr.String()
	if ctx.Err() == context.DeadlineExceeded {
		result.TimedOut = true
		result.Error = fmt.Sprintf("probe timed out after %s", timeout)
		RecordProbe(result)
		return result, nil
	}
	if runErr != nil {
		if exitErr, ok := runErr.(*exec.ExitError); ok {
			result.ExitCode = exitErr.ExitCode()
		} else {
			result.Error = runErr.Error()
			RecordProbe(result)
			return result, nil
		}
	}
	result.Ok = result.ExitCode == 0 && result.Error == ""
	RecordProbe(result)
	return result, nil
}

// ProbeScriptCommand returns the exact shell invocation the host config
// would run for a managed hook script (the same quoting path install uses).
func ProbeScriptCommand(scriptPath string) (string, []string) {
	switch {
	case runtime.GOOS == "windows" && strings.HasSuffix(scriptPath, ".ps1"):
		return "powershell", []string{"-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath, "working", "thinking"}
	case runtime.GOOS == "windows":
		return "cmd.exe", []string{"/d", "/q", "/c", fmt.Sprintf(`"%s" working thinking`, scriptPath)}
	default:
		return "bash", []string{scriptPath, "working", "thinking"}
	}
}

// PingProvider probes one provider's installed hook script. Plugin-type
// integrations (opencode .ts plugin, pi .ts extension) have no standalone
// executable, so they report an explicit unsupported result instead of
// pretending: an error to the caller, with the reason recorded.
func PingProvider(provider string) (HookPingResult, error) {
	descriptor, err := DescriptorFor(provider)
	if err != nil {
		return HookPingResult{}, err
	}
	if descriptor.Probe == nil {
		result := HookPingResult{
			Provider: provider,
			At:       time.Now().UnixMilli(),
			Error:    "plugin-type integration has no executable hook script; probe unsupported",
		}
		RecordProbe(result)
		return result, nil
	}
	return descriptor.Probe()
}

// Ping probes one target ("all" fans out to every provider that supports it).
func Ping(target string) ([]HookPingResult, error) {
	descriptors, err := descriptorsFor(target)
	if err != nil {
		return nil, err
	}
	var results []HookPingResult
	for _, descriptor := range descriptors {
		if descriptor.Probe == nil {
			continue
		}
		result, err := descriptor.Probe()
		if err != nil {
			return results, err
		}
		results = append(results, result)
	}
	return results, nil
}
