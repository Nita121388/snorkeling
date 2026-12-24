// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build !windows

package chat

import (
	"os/exec"
	"syscall"
	"time"
)

// prockillGrace bounds how long KillProcessTree waits after SIGTERM before
// escalating to SIGKILL.
const prockillGrace = 2 * time.Second

// prockillPollInterval is the liveness poll cadence inside the grace window.
const prockillPollInterval = 25 * time.Millisecond

// SetupChildSysProc must be called on the *exec.Cmd before Start: it puts the
// CLI in its own process group (Setpgid) so the whole spawned tree (node /
// powershell / cargo children) can be signaled together via the negative pid.
func SetupChildSysProc(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.Setpgid = true
}

// TrackProcessTree is a no-op on Unix: the process group established by
// SetupChildSysProc already scopes the tree. It exists so spawn sites compile
// unchanged on Windows, where a Job Object is attached instead. The returned
// untrack func is a no-op.
func TrackProcessTree(pid int) func() {
	return func() {}
}

// KillProcessTree terminates the process tree of pid: SIGTERM to the whole
// process group first, then SIGKILL after prockillGrace if any member
// survives. When pid is not a process-group leader (SetupChildSysProc was
// not applied), it falls back to signaling just pid so the caller's own group
// is never hit.
func KillProcessTree(pid int) error {
	if pid <= 0 {
		return nil
	}
	target := pid
	if pgid, err := syscall.Getpgid(pid); err == nil && pgid == pid {
		target = -pid
	}
	_ = syscall.Kill(target, syscall.SIGTERM)
	deadline := time.Now().Add(prockillGrace)
	for time.Now().Before(deadline) {
		if err := syscall.Kill(target, 0); err == syscall.ESRCH {
			return nil
		}
		time.Sleep(prockillPollInterval)
	}
	return syscall.Kill(target, syscall.SIGKILL)
}

// processAlive reports whether pid still exists (best-effort liveness probe
// used by the process-tree tests; a not-yet-reaped zombie counts as alive).
func processAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	return syscall.Kill(pid, 0) == nil
}
