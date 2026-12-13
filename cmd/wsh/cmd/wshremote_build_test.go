// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// This file is deliberately NOT tagged with //go:build: it must run in both
// the full build and the wshremote slim build. It locks the contract that the
// slim build keeps every command a remote host actually needs, so stripping
// local-only commands can never silently strip a remote-core one.

package cmd

import (
	"bytes"
	"testing"
)

// remoteCoreCommands are the commands the remote wsh must keep: the connserver
// itself, RPC plumbing, and the file/run/ssh/conn surface used over remote
// connections. `file`, `run`, `ssh` etc. are RPC-forwarding commands whose
// weight is the routing client, not local app data.
var remoteCoreCommands = []string{
	"connserver",
	"version",
	"file",
	"readfile",
	"edit",
	"setmeta",
	"getmeta",
	"setvar",
	"getvar",
	"run",
	"ssh",
	"conn",
	"term",
	"block",
	"tab",
	"session",
	"agent",
	"rcfiles",
	"jobmanager",
	"token",
	"notify",
	"badge",
	"ai",
	"web",
	"view",
	"workspace",
}

// TestRemoteCoreCommandsRegistered asserts that every remote-core command is
// attached to rootCmd. Under -tags wshremote this is the regression gate for
// the slim build; in the full build it additionally guards against anyone
// moving a remote-core command into a !wshremote file.
func TestRemoteCoreCommandsRegistered(t *testing.T) {
	registered := make(map[string]bool)
	for _, c := range rootCmd.Commands() {
		registered[c.Name()] = true
	}
	for _, name := range remoteCoreCommands {
		if !registered[name] {
			t.Errorf("remote-core command %q is not registered on rootCmd (build tags stripped it?)", name)
		}
	}
}

// TestVersionCmdProtoStillWorksInWshremoteBuild runs the protocol-version
// path directly: the remote install/version-check flow depends on
// `wsh version --proto` working in whatever binary is on the remote host,
// including the wshremote slim build.
func TestVersionCmdProtoStillWorksInWshremoteBuild(t *testing.T) {
	prevStdout := WrappedStdout
	var out bytes.Buffer
	WrappedStdout = &out
	defer func() { WrappedStdout = prevStdout }()

	prevProto := versionProto
	versionProto = true
	defer func() { versionProto = prevProto }()

	if err := runVersionCmd(versionCmd, nil); err != nil {
		t.Fatalf("runVersionCmd(--proto) failed: %v", err)
	}
	if out.Len() == 0 {
		t.Fatalf("--proto output must not be empty")
	}
}
