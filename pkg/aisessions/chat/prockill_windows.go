// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package chat

import (
	"bytes"
	"fmt"
	"os/exec"
	"strconv"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// jobRegistry maps the tracked root pid to its kill-on-close Job Object so
// KillProcessTree(pid) can terminate the whole tree without walking the
// parent-child graph. Windows cannot signal process groups, so the tree is
// scoped at spawn time instead.
var jobRegistry = struct {
	sync.Mutex
	byPid map[int]windows.Handle
}{byPid: map[int]windows.Handle{}}

// SetupChildSysProc is a no-op on Windows: the tree is scoped post-Start by
// attaching a Job Object (TrackProcessTree), which is what
// JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE operates on. It exists so spawn sites
// compile unchanged across platforms.
func SetupChildSysProc(cmd *exec.Cmd) {}

// TrackProcessTree assigns pid to a fresh Job Object configured with
// JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE and must be called right after Start:
// children spawned by the tracked process inherit the job, so closing the job
// handle terminates the entire tree. The returned untrack func detaches the
// registration; because the job is kill-on-close, it also terminates any
// still-running member (use it as cleanup only once the tree is done/dead).
// On any failure the tree stays untracked and KillProcessTree falls back to
// taskkill.
func TrackProcessTree(pid int) func() {
	if pid <= 0 {
		return func() {}
	}
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return func() {}
	}
	var info windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
	info.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if ret, err := windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&info)), uint32(unsafe.Sizeof(info))); ret == 0 || err != nil {
		_ = windows.CloseHandle(job)
		return func() {}
	}
	proc, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(pid))
	if err != nil {
		_ = windows.CloseHandle(job)
		return func() {}
	}
	defer windows.CloseHandle(proc)
	if err := windows.AssignProcessToJobObject(job, proc); err != nil {
		_ = windows.CloseHandle(job)
		return func() {}
	}
	jobRegistry.Lock()
	jobRegistry.byPid[pid] = job
	jobRegistry.Unlock()
	return func() {
		jobRegistry.Lock()
		cur, ok := jobRegistry.byPid[pid]
		if ok {
			delete(jobRegistry.byPid, pid)
		}
		jobRegistry.Unlock()
		if ok && cur == job {
			// kill-on-close: terminates any member still alive in the job.
			_ = windows.CloseHandle(cur)
		}
	}
}

// KillProcessTree terminates the process tree of pid. Preferred path: close
// the tracked kill-on-close Job Object (JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
// kills every member, children included). Fallback: `taskkill /PID <pid> /T
// /F` walks the parent-child tree and force-terminates it.
func KillProcessTree(pid int) error {
	if pid <= 0 {
		return nil
	}
	jobRegistry.Lock()
	job, tracked := jobRegistry.byPid[pid]
	if tracked {
		delete(jobRegistry.byPid, pid)
	}
	jobRegistry.Unlock()
	if tracked {
		return windows.CloseHandle(job)
	}
	cmd := exec.Command("taskkill", "/PID", strconv.Itoa(pid), "/T", "/F")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("taskkill /PID %d /T /F: %w: %s", pid, err, bytes.TrimSpace(out))
	}
	return nil
}

// processAlive reports whether pid still exists (best-effort liveness probe
// used by the process-tree tests; a terminated-but-unclosed handle still
// counts as alive until the OS reaps it).
func processAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		return false
	}
	defer windows.CloseHandle(h)
	var code uint32
	if err := windows.GetExitCodeProcess(h, &code); err != nil {
		return false
	}
	return code == 259 // STILL_ACTIVE
}
