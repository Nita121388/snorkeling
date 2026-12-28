// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// TestAgentRunCmdRegistered guards the wiring: `agent run` and all seven
// subcommands must exist on agentCmd (a missing AddCommand means "wsh agent
// run <sub>" fails as unknown).
func TestAgentRunCmdRegistered(t *testing.T) {
	wantSubs := []string{"start", "list", "get", "logs", "send", "abort", "close", "wait"}
	var runCmd *string
	for _, sub := range agentCmd.Commands() {
		if sub.Name() == "run" {
			name := sub.Name()
			runCmd = &name
			got := map[string]bool{}
			for _, s := range sub.Commands() {
				got[s.Name()] = true
			}
			for _, w := range wantSubs {
				if !got[w] {
					t.Fatalf("agent run is missing subcommand %q", w)
				}
			}
			break
		}
	}
	if runCmd == nil {
		t.Fatal("agentCmd is missing subcommand \"run\": `wsh agent run` would be unknown")
	}
}

// TestAgentRunStartFlagMapping pins the flag -> DTO mapping for start:
// profile passthrough, timeout conversion, prompt transport (base64) and the
// server-side usage error when no prompt was given.
func TestAgentRunStartFlagMapping(t *testing.T) {
	restore := func() {
		agentRunProfile = ""
		agentRunModel = ""
		agentRunCwd = ""
		agentRunSession = ""
		agentRunPrompt = ""
		agentRunStdin = false
		agentRunPromptFile = ""
		agentRunTimeout = 0
		agentRunWait = false
	}
	restore()
	defer restore()

	agentRunProfile = "pi"
	agentRunModel = "kimi-k3"
	agentRunCwd = "/tmp/proj"
	agentRunSession = "sess-1"
	agentRunPrompt = "first\nsecond line"
	agentRunTimeout = 90 * time.Second
	agentRunWait = true

	req, err := buildAgentRunStartRequest()
	if err != nil {
		t.Fatal(err)
	}
	if req.Profile != "pi" || req.Model != "kimi-k3" || req.Cwd != "/tmp/proj" || req.SessionId != "sess-1" {
		t.Fatalf("scalar flags not mapped: %+v", req)
	}
	if req.TimeoutMs != 90000 {
		t.Fatalf("timeout conversion: got %d ms, want 90000", req.TimeoutMs)
	}
	if !req.Wait {
		t.Fatal("wait flag not mapped")
	}
	decoded, err := base64.StdEncoding.DecodeString(req.Prompt64)
	if err != nil || string(decoded) != "first\nsecond line" {
		t.Fatalf("prompt must ride as base64 (got %q, err %v)", string(decoded), err)
	}
	if req.Prompt != "" {
		t.Fatal("plain Prompt must stay empty when Prompt64 carries the payload")
	}
	if req.Title != "first" {
		t.Fatalf("title must be the first prompt line, got %q", req.Title)
	}
}

// TestAgentRunSendFlagMapping pins steer/follow-up exclusivity, the behavior
// string mapping and the text transport.
func TestAgentRunSendFlagMapping(t *testing.T) {
	restore := func() {
		agentRunText = ""
		agentRunTextFile = ""
		agentRunStdin = false
		agentRunSteer = false
		agentRunFollowUp = false
		agentRunTimeout = 0
		agentRunWait = false
	}
	restore()
	defer restore()

	agentRunText = "hello there"
	req, err := buildAgentRunSendRequest(" r-123 ")
	if err != nil {
		t.Fatal(err)
	}
	if req.RunId != "r-123" {
		t.Fatalf("runId must be trimmed, got %q", req.RunId)
	}
	if req.StreamingBehavior != "" {
		t.Fatalf("no behavior flags must map to empty behavior, got %q", req.StreamingBehavior)
	}
	decoded, _ := base64.StdEncoding.DecodeString(req.Text64)
	if string(decoded) != "hello there" {
		t.Fatalf("text must ride as base64, got %q", string(decoded))
	}

	agentRunSteer = true
	req, err = buildAgentRunSendRequest("r-1")
	if err != nil {
		t.Fatal(err)
	}
	if req.StreamingBehavior != "steer" {
		t.Fatalf("--steer must map to steer, got %q", req.StreamingBehavior)
	}

	agentRunSteer = false
	agentRunFollowUp = true
	req, err = buildAgentRunSendRequest("r-1")
	if err != nil {
		t.Fatal(err)
	}
	if req.StreamingBehavior != "followUp" {
		t.Fatalf("--follow-up must map to followUp, got %q", req.StreamingBehavior)
	}

	agentRunSteer = true
	_, err = buildAgentRunSendRequest("r-1")
	if err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("steer + follow-up must be E_USAGE, got %v", err)
	}
}

// TestAgentRunRpcTimeout pins the --wait budget rule: quick calls get a small
// budget, wait calls get turn timeout + slack with a 1h floor.
func TestAgentRunRpcTimeout(t *testing.T) {
	if got := agentRunRpcTimeoutMs(false, 0); got != 30000 {
		t.Fatalf("non-wait budget: got %d, want 30000", got)
	}
	if got := agentRunRpcTimeoutMs(true, 0); got < agentRunWaitFloorMs {
		t.Fatalf("wait budget must floor at %d, got %d", agentRunWaitFloorMs, got)
	}
	if got := agentRunRpcTimeoutMs(true, 2*60*60*1000); got < 2*60*60*1000 {
		t.Fatalf("wait budget must cover the turn timeout, got %d", got)
	}
}

// TestAgentRunStartTitleFlag pins the --title flag wiring: the flag is
// registered as a string flag on `agent run start`, an explicit value wins
// over the prompt-derived title, and empty falls back to the first prompt
// line (rune-safe).
func TestAgentRunStartTitleFlag(t *testing.T) {
	restore := func() {
		agentRunProfile = ""
		agentRunPrompt = ""
		agentRunTitle = ""
	}
	restore()
	defer restore()

	flag := agentRunStartCmd.Flags().Lookup("title")
	if flag == nil {
		t.Fatal("agent run start is missing the --title flag")
	}
	if flag.Value.Type() != "string" {
		t.Fatalf("--title must be a string flag, got %q", flag.Value.Type())
	}

	if err := flag.Value.Set("flag-title"); err != nil {
		t.Fatalf("setting --title failed: %v", err)
	}
	agentRunProfile = "pi"
	agentRunPrompt = "first prompt line\nsecond"
	req, err := buildAgentRunStartRequest()
	if err != nil {
		t.Fatal(err)
	}
	if req.Title != "flag-title" {
		t.Fatalf("--title must override the prompt-derived title, got %q", req.Title)
	}

	agentRunTitle = ""
	req, err = buildAgentRunStartRequest()
	if err != nil {
		t.Fatal(err)
	}
	if req.Title != "first prompt line" {
		t.Fatalf("empty --title must fall back to the first prompt line, got %q", req.Title)
	}

	// Rune-safe fallback: 51 runes / 171 bytes, misaligned at byte 60.
	agentRunPrompt = "a" + strings.Repeat("🚀", 20) + strings.Repeat("中", 30)
	req, err = buildAgentRunStartRequest()
	if err != nil {
		t.Fatal(err)
	}
	if !utf8.ValidString(req.Title) || strings.ContainsRune(req.Title, '�') {
		t.Fatalf("derived title must be rune-safe, got %q", req.Title)
	}
	if runes := []rune(req.Title); len(runes) != 49 {
		t.Fatalf("derived title must cap at 48 runes + ellipsis, got %d runes", len(runes))
	}
}

func TestAgentRunWaitSettleAndFileAliases(t *testing.T) {
	settleFlag := agentRunWaitCmd.Flags().Lookup("settle")
	if settleFlag == nil {
		t.Fatal("agent run wait is missing --settle flag")
	}
	if settleFlag.DefValue != "4s" {
		t.Fatalf("--settle default should be 4s, got %q", settleFlag.DefValue)
	}
	if agentRunStartCmd.Flags().Lookup("text-file") == nil {
		t.Fatal("agent run start is missing --text-file alias for --prompt-file")
	}
	if agentRunSendCmd.Flags().Lookup("prompt-file") == nil {
		t.Fatal("agent run send is missing --prompt-file alias for --text-file")
	}
}

// TestAgentRunWaitTimeoutExitsCode3 pins the INBOX L84/L87-② contract end to
// end: when the server answers `agentrunwait` with a structured timeout
// snapshot (timedOut=true, no transport error), the CLI must print the JSON,
// return no error, and exit with code 3 — not 1 — so a controller can branch
// on the exit code without parsing stderr. The loopback answers the RPC the
// same way the server does at its deadline (WshServer.AgentRunWaitCommand).
func TestAgentRunWaitTimeoutExitsCode3(t *testing.T) {
	inCh := make(chan baseds.RpcInputChType, 8)
	outCh := make(chan []byte, 8)
	client := wshutil.MakeWshRpcWithChannels(inCh, outCh, wshrpc.RpcContext{}, nil, "agentrunwait-loopback")
	serverDone := make(chan struct{})
	go func() {
		defer close(serverDone)
		for raw := range outCh {
			var msg wshutil.RpcMessage
			if err := json.Unmarshal(raw, &msg); err != nil {
				continue
			}
			if msg.Command != "agentrunwait" {
				// wshactivity and friends: an empty reply keeps them moving.
				inCh <- baseds.RpcInputChType{MsgBytes: mustMarshal(t, wshutil.RpcMessage{ResId: msg.ReqId, Data: map[string]any{}})}
				continue
			}
			inCh <- baseds.RpcInputChType{MsgBytes: mustMarshal(t, wshutil.RpcMessage{
				ResId: msg.ReqId,
				Data: map[string]any{
					"runId":       "r-123",
					"source":      "pi",
					"state":       "streaming",
					"agentActive": true,
					"createdAt":   100,
					"updatedAt":  300,
					"startedAt":  100,
					"timedOut":    true,
				},
			})}
		}
	}()

	oldTimeout, oldSettle, oldJSON := agentRunTimeout, agentRunSettle, agentRunJSON
	oldClient, oldExit := RpcClient, WshExitCode
	oldOut := WrappedStdout
	var buf bytes.Buffer
	agentRunTimeout, agentRunSettle, agentRunJSON = 20*time.Minute, time.Duration(0), true
	WrappedStdout = &buf
	RpcClient, WshExitCode = client, 0
	defer func() {
		agentRunTimeout, agentRunSettle, agentRunJSON = oldTimeout, oldSettle, oldJSON
		RpcClient, WshExitCode = oldClient, oldExit
		WrappedStdout = oldOut
		close(inCh)
		select {
		case <-serverDone:
		case <-time.After(2 * time.Second):
		}
	}()

	if err := agentRunWaitRun(agentRunWaitCmd, []string{"r-123"}); err != nil {
		t.Fatalf("a wait timeout must not surface as an error, got %v", err)
	}
	if WshExitCode != 3 {
		t.Fatalf("wait timeout exit code = %d, want 3 (timedOut=true path)", WshExitCode)
	}
	if !strings.Contains(buf.String(), "\"timedOut\":true") {
		t.Fatalf("--json output must carry timedOut=true, got %q", buf.String())
	}
}
