// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/base64"
	"strings"
	"testing"
)

// restoreLaunchFlags resets the --emoji/--tab/... globals so one test's flags
// cannot leak into the next (same pattern as the resume flag tests).
func restoreLaunchFlags() {
	agentLaunchProfile = ""
	agentLaunchModel = ""
	agentLaunchTab = "active"
	agentLaunchWsId = ""
	agentLaunchSplit = ""
	agentLaunchJoin = ""
	agentLaunchCwd = ""
	agentLaunchConn = ""
	agentLaunchMagnified = false
	agentLaunchNoFocus = false
	agentLaunchWait = false
	agentLaunchWaitMs = 0
	agentLaunchSend = ""
	agentLaunchSendStdin = false
	agentLaunchSendFile = ""
	agentLaunchEmoji = ""
}

// TestAgentLaunchCmdRegistered guards the wiring: `launch` must stay attached to
// agentCmd (an unattached command would be a silent no-op for `wsh agent`).
func TestAgentLaunchCmdRegistered(t *testing.T) {
	for _, sub := range agentCmd.Commands() {
		if sub.Name() == "launch" {
			return
		}
	}
	t.Fatal("agentCmd is missing subcommand \"launch\": `wsh agent launch` would be unknown")
}

// TestAgentLaunchFlagMapping pins the flag -> DTO mapping. --tab and --emoji are
// the external-agent surfaces: --tab now also carries a tab NAME (server-side
// case-insensitive resolution), --emoji becomes the block header icon.
func TestAgentLaunchFlagMapping(t *testing.T) {
	restoreLaunchFlags()
	defer restoreLaunchFlags()

	req, err := buildAgentLaunchRequest()
	if err != nil {
		t.Fatal(err)
	}
	if req.Profile != "" || req.Tab != "active" || req.Emoji != "" || req.WorkspaceId != "" {
		t.Fatalf("defaults: profile=%q tab=%q emoji=%q ws=%q", req.Profile, req.Tab, req.Emoji, req.WorkspaceId)
	}
	if req.Send != nil {
		t.Fatalf("send must stay nil without --send/--send-stdin: %+v", req)
	}

	agentLaunchProfile = " pi "
	agentLaunchModel = " deepseek/x "
	agentLaunchTab = "snorkeling"
	agentLaunchWsId = "ws-1"
	agentLaunchSplit = "right"
	agentLaunchJoin = "blk-1"
	agentLaunchCwd = "/work"
	agentLaunchConn = "local"
	agentLaunchMagnified = true
	agentLaunchNoFocus = true
	agentLaunchWait = true
	agentLaunchWaitMs = 2500
	agentLaunchEmoji = " 🧰 "
	req, err = buildAgentLaunchRequest()
	if err != nil {
		t.Fatal(err)
	}
	if req.Profile != "pi" || req.Model != "deepseek/x" {
		t.Fatalf("profile/model must be trimmed: %+v", req)
	}
	if req.Tab != "snorkeling" {
		t.Fatalf("--tab passthrough: %q", req.Tab)
	}
	if req.Emoji != "🧰" {
		t.Fatalf("--emoji must be trimmed and passed through: %q", req.Emoji)
	}
	if req.WorkspaceId != "ws-1" || req.Split != "right" || req.Join != "blk-1" || req.Cwd != "/work" || req.Connection != "local" {
		t.Fatalf("placement passthrough: %+v", req)
	}
	if !req.Magnified || !req.NoFocus || !req.Wait || req.WaitMs != 2500 {
		t.Fatalf("window flags passthrough: %+v", req)
	}

	agentLaunchSend = "run the tests"
	req, err = buildAgentLaunchRequest()
	if err != nil {
		t.Fatal(err)
	}
	if req.Send == nil {
		t.Fatal("--send must set req.Send")
	}
	if decoded, derr := base64.StdEncoding.DecodeString(req.Send.Text64); derr != nil || string(decoded) != "run the tests" {
		t.Fatalf("--send must arrive as intact Text64, got %q err=%v", req.Send.Text64, derr)
	}
}

// TestAgentLaunchSendWhitespaceRejected pins the guard: whitespace-only --send
// is a usage error, not an empty injection that looks successful.
func TestAgentLaunchSendWhitespaceRejected(t *testing.T) {
	restoreLaunchFlags()
	defer restoreLaunchFlags()
	agentLaunchSend = "   "
	_, err := buildAgentLaunchRequest()
	if err == nil || !strings.Contains(err.Error(), "no text") {
		t.Fatalf("whitespace-only --send must be rejected, got %v", err)
	}
}

// TestAgentLaunchFlagHelp pins the flags the external-agent launch contract
// documents: --tab advertises the name form, --emoji exists with no shorthand
// (an accidental shorthand would collide with other flags on the parent set).
func TestAgentLaunchFlagHelp(t *testing.T) {
	tabFlag := agentLaunchCmd.Flags().Lookup("tab")
	if tabFlag == nil {
		t.Fatal("--tab flag missing")
	}
	if !strings.Contains(tabFlag.Usage, "<tab-name>") {
		t.Fatalf("--tab help must document the name form: %q", tabFlag.Usage)
	}
	emojiFlag := agentLaunchCmd.Flags().Lookup("emoji")
	if emojiFlag == nil {
		t.Fatal("--emoji flag missing")
	}
	if emojiFlag.Shorthand != "" {
		t.Fatalf("--emoji must not have a shorthand: %q", emojiFlag.Shorthand)
	}
	if emojiFlag.DefValue != "" {
		t.Fatalf("--emoji default must be empty (no icon): %q", emojiFlag.DefValue)
	}
}
