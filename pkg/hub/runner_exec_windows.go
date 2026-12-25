// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package hub

import (
	"os/exec"
	"syscall"
)

// applyHiddenWindow suppresses the console window flash when the desktop app
// spawns node on Windows.
func applyHiddenWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
}
