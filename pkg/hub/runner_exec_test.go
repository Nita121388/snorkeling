// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// ExecLoopRunner hard-timeout contracts (N-1231-hub-runner-hard-timeout).
//
// The comment on ExecLoopRunner promises a "hard timeout". exec.CommandContext
// only kills the direct child; when a grandchild inherits the stdout/stderr
// pipes, cmd.Run()'s internal Wait blocks on the pipe copiers until the
// grandchild exits — pre-fix a 200ms timeout measures ~3s. The fix is the same
// one as agenthook N-1231-agenthook-probe-hard-timeout (8bb620b18):
// cmd.WaitDelay = 500ms bounds the post-cancel/post-exit pipe drain.

package hub

import (
	"context"
	"errors"
	"os/exec"
	"runtime"
	"strings"
	"testing"
	"time"
)

// runnerDescendantHoldsPipeCommand returns (nodeBin, loopBin, args) that make
// ExecLoopRunner.Run spawn a direct child that exits immediately while a
// grandchild keeps holding the inherited stdout/stderr pipes for a few seconds.
// Unix: sh -c "sleep 3 & echo hi". Windows: cmd.exe /c "start /b ping ... & echo hi".
func runnerDescendantHoldsPipeCommand() (string, string, []string) {
	if runtime.GOOS == "windows" {
		return "cmd.exe", "/c", []string{"start /b ping -n 3 127.0.0.1 & echo hi"}
	}
	return "sh", "-c", []string{"sleep 3 & echo hi"}
}

func runnerEchoCommand(text string) (string, string, []string) {
	if runtime.GOOS == "windows" {
		return "cmd.exe", "/c", []string{"echo " + text}
	}
	return "sh", "-c", []string{"echo " + text}
}

func runnerSleepCommand() (string, string, []string) {
	if runtime.GOOS == "windows" {
		return "cmd.exe", "/c", []string{"ping -n 4 127.0.0.1"}
	}
	return "sh", "-c", []string{"sleep 3"}
}

// TestExecLoopRunnerHardTimeoutDescendantHoldsPipe pins the "hard" in hard
// timeout: a pipe-holding grandchild must not stretch a 200ms timeout to the
// grandchild's own lifetime. Pre-fix this measures ~3s (deterministic red: the
// descendant holds the pipe for 3s, the assert ceiling is 1.5s).
func TestExecLoopRunnerHardTimeoutDescendantHoldsPipe(t *testing.T) {
	nodeBin, loopBin, args := runnerDescendantHoldsPipeCommand()
	r := &ExecLoopRunner{NodeBin: nodeBin, LoopBin: loopBin, Timeout: 200 * time.Millisecond}
	start := time.Now()
	_, _, err := r.Run(context.Background(), t.TempDir(), args)
	elapsed := time.Since(start)
	if err == nil {
		t.Fatalf("expected an error when the pipe-holding descendant outlives the timeout, got nil (elapsed %s)", elapsed)
	}
	if !errors.Is(err, exec.ErrWaitDelay) && !strings.Contains(err.Error(), "timed out") {
		t.Fatalf("expected a timeout/WaitDelay-bounded error, got %v", err)
	}
	if elapsed >= 1500*time.Millisecond {
		t.Fatalf("hard timeout violated: 200ms runner took %s to return (descendant still holds pipes)", elapsed)
	}
}

// TestExecLoopRunnerHardTimeoutStillReportsTimeout locks the timeout error
// text: a direct child that outlives the timeout is killed and surfaced as a
// "timed out after" error, not a bare signal error.
func TestExecLoopRunnerHardTimeoutStillReportsTimeout(t *testing.T) {
	nodeBin, loopBin, args := runnerSleepCommand()
	r := &ExecLoopRunner{NodeBin: nodeBin, LoopBin: loopBin, Timeout: 200 * time.Millisecond}
	start := time.Now()
	_, _, err := r.Run(context.Background(), t.TempDir(), args)
	elapsed := time.Since(start)
	if err == nil || !strings.Contains(err.Error(), "timed out after") {
		t.Fatalf("expected 'timed out after' error, got %v", err)
	}
	if elapsed >= 1500*time.Millisecond {
		t.Fatalf("timeout path took %s (want < 1.5s)", elapsed)
	}
}

// TestExecLoopRunnerHardTimeoutNormalExit guards against over-fixing: an
// ordinary fast command still completes normally with captured stdout.
func TestExecLoopRunnerHardTimeoutNormalExit(t *testing.T) {
	nodeBin, loopBin, args := runnerEchoCommand("hard-timeout-ok")
	r := &ExecLoopRunner{NodeBin: nodeBin, LoopBin: loopBin, Timeout: 2 * time.Second}
	stdout, _, err := r.Run(context.Background(), t.TempDir(), args)
	if err != nil {
		t.Fatalf("normal exit should not error: %v", err)
	}
	if !strings.Contains(stdout, "hard-timeout-ok") {
		t.Fatalf("stdout missing hard-timeout-ok: %q", stdout)
	}
}
