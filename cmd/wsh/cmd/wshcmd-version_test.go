// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"fmt"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// TestVersionCmdBareOutputKeepsTwoTokenContract locks the most fragile external
// contract in this area: bare `wsh version` must print EXACTLY "wsh v<WaveVersion>"
// (two whitespace-separated tokens, and the value equals the app build version).
// Old clients (IsWshVersionUpToDate's 2-field parse) and the Windows/POSIX install
// scripts (exact-line version verification) all depend on this exact shape. The
// protocol decoupling must NEVER change it.
func TestVersionCmdBareOutputKeepsTwoTokenContract(t *testing.T) {
	prevStdout := WrappedStdout
	var out bytes.Buffer
	WrappedStdout = &out
	defer func() { WrappedStdout = prevStdout }()

	prevVerbose, prevJSON, prevProto := versionVerbose, versionJSON, versionProto
	versionVerbose, versionJSON, versionProto = false, false, false
	defer func() { versionVerbose, versionJSON, versionProto = prevVerbose, prevJSON, prevProto }()

	if err := runVersionCmd(versionCmd, nil); err != nil {
		t.Fatalf("runVersionCmd returned error: %v", err)
	}
	want := fmt.Sprintf("wsh v%s\n", wavebase.WaveVersion)
	if out.String() != want {
		t.Fatalf("bare `wsh version` must stay exactly %q (2-token contract), got %q", want, out.String())
	}
}

// TestVersionCmdProtoOutput locks the new explicit probe: `wsh version --proto`
// prints one line "wsh-proto <WshRemoteProtocolVersion>" and performs no RPC.
func TestVersionCmdProtoOutput(t *testing.T) {
	prevStdout := WrappedStdout
	var out bytes.Buffer
	WrappedStdout = &out
	defer func() { WrappedStdout = prevStdout }()

	prevVerbose, prevJSON, prevProto := versionVerbose, versionJSON, versionProto
	versionVerbose, versionJSON, versionProto = false, false, true
	defer func() { versionVerbose, versionJSON, versionProto = prevVerbose, prevJSON, prevProto }()

	if err := runVersionCmd(versionCmd, nil); err != nil {
		t.Fatalf("runVersionCmd returned error: %v", err)
	}
	want := fmt.Sprintf("wsh-proto %s\n", wavebase.WshRemoteProtocolVersion)
	if out.String() != want {
		t.Fatalf("expected %q, got %q", want, out.String())
	}
}
