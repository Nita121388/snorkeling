// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"
)

// ---------------------------------------------------------------------------
// P2: real-subprocess tests for the cross-platform process-tree killer.
// Everything runs against a shell fixture under t.TempDir() (no developer
// directories are touched). On Windows these exercise the Job Object path and
// the taskkill fallback natively; on Unix they exercise the process-group
// SIGTERM→SIGKILL path (cross-compiled on Windows CI).
// ---------------------------------------------------------------------------

// prockillFixture is a started two-level process tree: a parent shell that
// spawns one long-lived child and reports the child's pid via a file in dir.
type prockillFixture struct {
	cmd     *exec.Cmd
	dir     string
	pidFile string
	waitCh  chan struct{}
}

// startProckillFixture launches the tree with SetupChildSysProc applied. The
// child pid is discovered by polling pidFile, since the shell writes it after
// spawning the sleeper.
func startProckillFixture(t *testing.T) *prockillFixture {
	t.Helper()
	dir := t.TempDir()
	pidFile := filepath.Join(dir, "child.pid")
	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		// powershell spawns a long-lived ping child and records its pid.
		script := "$p = Start-Process -FilePath ping -ArgumentList '-n','120','127.0.0.1' -PassThru -WindowStyle Hidden; " +
			"Set-Content -Path '" + pidFile + "' -Value $p.Id -Encoding ascii; Wait-Process -Id $p.Id"
		cmd = exec.Command("powershell", "-NoProfile", "-NonInteractive", "-Command", script)
	} else {
		// sh spawns a long-lived sleep child in the background and waits.
		script := "sleep 120 & echo $! > '" + pidFile + "'; wait"
		cmd = exec.Command("sh", "-c", script)
	}
	SetupChildSysProc(cmd)
	if err := cmd.Start(); err != nil {
		t.Fatalf("start fixture tree: %v", err)
	}
	fx := &prockillFixture{cmd: cmd, dir: dir, pidFile: pidFile, waitCh: make(chan struct{})}
	go func() {
		_ = cmd.Wait()
		close(fx.waitCh)
	}()
	t.Cleanup(func() {
		// Best-effort teardown if the test failed before killing the tree.
		_ = KillProcessTree(cmd.Process.Pid)
		select {
		case <-fx.waitCh:
		case <-time.After(5 * time.Second):
		}
	})
	return fx
}

// childPid waits until the fixture's sleeper child reported its pid and
// returns it (failing the test if it never appears).
func (fx *prockillFixture) childPid(t *testing.T) int {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for time.Now().Before(deadline) {
		data, err := os.ReadFile(fx.pidFile)
		if err == nil {
			if pid, convErr := strconv.Atoi(strings.TrimSpace(string(data))); convErr == nil && pid > 0 {
				return pid
			}
		}
		time.Sleep(25 * time.Millisecond)
	}
	t.Fatal("fixture child never reported its pid")
	return 0
}

// waitProcessDead polls processAlive until pid is gone or timeout expires.
func waitProcessDead(pid int, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if !processAlive(pid) {
			return true
		}
		time.Sleep(25 * time.Millisecond)
	}
	return !processAlive(pid)
}

// TestProckillTrackedTree pins the preferred path: a tree started with
// SetupChildSysProc + TrackProcessTree must lose BOTH the root process and
// its spawned child when KillProcessTree runs.
func TestProckillTrackedTree(t *testing.T) {
	fx := startProckillFixture(t)
	untrack := TrackProcessTree(fx.cmd.Process.Pid)
	t.Cleanup(untrack)

	childPid := fx.childPid(t)
	if !processAlive(childPid) {
		t.Fatalf("child pid %d is not alive before kill", childPid)
	}
	if err := KillProcessTree(fx.cmd.Process.Pid); err != nil {
		t.Fatalf("KillProcessTree: %v", err)
	}
	if !waitProcessDead(fx.cmd.Process.Pid, 10*time.Second) {
		t.Fatalf("root process %d survived KillProcessTree", fx.cmd.Process.Pid)
	}
	if !waitProcessDead(childPid, 10*time.Second) {
		t.Fatalf("child process %d survived KillProcessTree (orphan left behind)", childPid)
	}
}

// TestProckillUntrackedFallbackTree pins the degraded path: a tree that was
// never registered with TrackProcessTree (no Job Object on Windows → taskkill
// /T /F fallback; process-group kill on Unix) still loses the whole tree.
func TestProckillUntrackedFallbackTree(t *testing.T) {
	fx := startProckillFixture(t)
	childPid := fx.childPid(t)
	if !processAlive(childPid) {
		t.Fatalf("child pid %d is not alive before kill", childPid)
	}
	if err := KillProcessTree(fx.cmd.Process.Pid); err != nil {
		t.Fatalf("KillProcessTree fallback: %v", err)
	}
	if !waitProcessDead(fx.cmd.Process.Pid, 10*time.Second) {
		t.Fatalf("root process %d survived fallback kill", fx.cmd.Process.Pid)
	}
	if !waitProcessDead(childPid, 10*time.Second) {
		t.Fatalf("child process %d survived fallback kill (orphan left behind)", childPid)
	}
}

// TestProckillRejectsInvalidPid pins the no-op guards.
func TestProckillRejectsInvalidPid(t *testing.T) {
	if err := KillProcessTree(0); err != nil {
		t.Fatalf("KillProcessTree(0) = %v, want nil", err)
	}
	if err := KillProcessTree(-5); err != nil {
		t.Fatalf("KillProcessTree(-5) = %v, want nil", err)
	}
	if processAlive(0) || processAlive(-1) {
		t.Fatal("processAlive must be false for non-positive pids")
	}
}
