// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// TestSessionCmdSubcommandsRegistered guards against the wiring bug where a
// session subcommand is defined (and its own children attached) but never
// added to sessionCmd itself, making the whole command group unreachable from
// the CLI while still showing up in `strings` of the shipped binary.
func TestSessionCmdSubcommandsRegistered(t *testing.T) {
	// Every subcommand that is expected to be reachable as `wsh session <name>`.
	expected := []string{
		"live", "get", "list", "for-block", "info", "users", "turns", "turn", "annotate", "emoji",
	}
	for _, name := range expected {
		found := false
		for _, sub := range sessionCmd.Commands() {
			if sub.Name() == name {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("sessionCmd is missing subcommand %q: `wsh session %s` would be unknown", name, name)
		}
	}
}

// TestSessionEmojiCmdSubcommandsRegistered pins the emoji command group shape:
// the five tools must hang off sessionEmojiCmd, and (via the test above)
// sessionEmojiCmd must hang off sessionCmd.
func TestSessionEmojiCmdSubcommandsRegistered(t *testing.T) {
	expected := []string{"get", "set", "inject", "recommendations", "prefs"}
	for _, name := range expected {
		found := false
		for _, sub := range sessionEmojiCmd.Commands() {
			if sub.Name() == name {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("sessionEmojiCmd is missing subcommand %q", name)
		}
	}
}

// TestSessionWaitHelpAndCapDocumented pins ③ of N57-1218 (INBOX #29):
// the wait budget cap is 30 minutes (300000ms was too short for long turns),
// the flag help states it, and the Long help keeps help and implementation
// aligned on the exit codes: 3 = wait timed out (matched=false), 1 = errors
// (usage, unknown session, transport failure).
func TestSessionWaitHelpAndCapDocumented(t *testing.T) {
	if sessionWaitMaxTimeoutMs != 1800000 {
		t.Errorf("sessionWaitMaxTimeoutMs = %d, want 1800000 (300000 was too short for long turns)", sessionWaitMaxTimeoutMs)
	}
	flag := sessionWaitCmd.Flags().Lookup("timeout-ms")
	if flag == nil {
		t.Fatal("session wait is missing --timeout-ms")
	}
	if !strings.Contains(flag.Usage, "1800000") {
		t.Errorf("--timeout-ms help %q must state the 1800000 max", flag.Usage)
	}
	long := sessionWaitCmd.Long
	for _, needle := range []string{"code 3", "code 1", "1800000"} {
		if !strings.Contains(long, needle) {
			t.Errorf("session wait Long help must document %q; got:\n%s", needle, long)
		}
	}
}

// TestSessionWaitOverCapUsageError: --timeout-ms over the cap is a usage
// error (exit 1), not a wait timeout (exit 3) — the help text above says so.
// It must fail before any RPC, so a nil client is fine.
func TestSessionWaitOverCapUsageError(t *testing.T) {
	restore := sessionWaitVars(2000000, "idle", false, "")
	defer restore()
	err := sessionWaitRun(sessionWaitCmd, []string{"some-session"})
	if err == nil {
		t.Fatal("--timeout-ms over the cap must be an error")
	}
	if !strings.Contains(err.Error(), "1800000") {
		t.Errorf("over-cap error should name the cap: %v", err)
	}
	if WshExitCode == 3 {
		t.Error("a usage error must not take the wait-timeout exit code")
	}
}

// TestSessionWaitTimeoutExitsCode3 pins the ③ contract end to end: a wait
// that runs out of budget is NOT an error — matched=false comes back and the
// CLI exits 3 (WshExitCode), so a caller can tell "still working" from
// "broken" without parsing stderr. The loopback answers the sessionwait RPC
// the same way the server does at its deadline.
func TestSessionWaitTimeoutExitsCode3(t *testing.T) {
	inCh := make(chan baseds.RpcInputChType, 8)
	outCh := make(chan []byte, 8)
	client := wshutil.MakeWshRpcWithChannels(inCh, outCh, wshrpc.RpcContext{}, nil, "sessionwait-loopback")
	serverDone := make(chan struct{})
	go func() {
		defer close(serverDone)
		for raw := range outCh {
			var msg wshutil.RpcMessage
			if err := json.Unmarshal(raw, &msg); err != nil {
				continue
			}
			if msg.Command != "sessionwait" {
				// wshactivity and friends: an empty reply keeps them moving.
				inCh <- baseds.RpcInputChType{MsgBytes: mustMarshal(t, wshutil.RpcMessage{ResId: msg.ReqId, Data: map[string]any{}})}
				continue
			}
			inCh <- baseds.RpcInputChType{MsgBytes: mustMarshal(t, wshutil.RpcMessage{
				ResId: msg.ReqId,
				Data: map[string]any{
					"version":  1,
					"matched":  false,
					"state":    "working",
					"until":    "idle",
					"waitedms": 60000,
					"warnings": []string{"wait-timeout"},
				},
			})}
		}
	}()

	restore := sessionWaitVars(1000, "idle", false, "")
	oldClient, oldExit := RpcClient, WshExitCode
	RpcClient, WshExitCode = client, 0
	defer func() {
		RpcClient, WshExitCode = oldClient, oldExit
		restore()
		close(inCh)
		select {
		case <-serverDone:
		case <-time.After(2 * time.Second):
		}
	}()

	if err := sessionWaitRun(sessionWaitCmd, []string{"some-session"}); err != nil {
		t.Fatalf("a wait timeout must not surface as an error, got %v", err)
	}
	if WshExitCode != 3 {
		t.Fatalf("wait timeout exit code = %d, want 3 (matched=false path)", WshExitCode)
	}
}

func mustMarshal(t *testing.T, v any) []byte {
	t.Helper()
	barr, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	return barr
}

// sessionWaitVars sets the session-wait flag globals and returns a restore fn.
func sessionWaitVars(timeoutMs int, until string, asJSON bool, block string) func() {
	oldTimeout, oldUntil, oldJSON, oldBlock := sessionWaitTimeoutMs, sessionWaitUntil, sessionJSON, sessionBlockId
	sessionWaitTimeoutMs, sessionWaitUntil, sessionJSON, sessionBlockId = timeoutMs, until, asJSON, block
	return func() {
		sessionWaitTimeoutMs, sessionWaitUntil, sessionJSON, sessionBlockId = oldTimeout, oldUntil, oldJSON, oldBlock
	}
}

// TestSessionListCmdDocumentsTimestampMapping pins the #17/#20 field mapping
// documentation (N56-1218): the JSON "sessionkey" is the sqlite ai_sessions.key
// column (unchanged for compatibility), createdAt/updatedAt are ISO 8601, and
// --query accepts both ISO prefixes and epoch-millisecond digit prefixes.
func TestSessionListCmdDocumentsTimestampMapping(t *testing.T) {
	long := sessionListCmd.Long
	for _, needle := range []string{
		"createdAt",
		"updatedAt",
		"ISO 8601",
		"sessionkey",
		"ai_sessions.key",
		"epoch milliseconds",
		"pure-digit prefix",
	} {
		if !strings.Contains(long, needle) {
			t.Fatalf("sessionListCmd.Long must document %q (field/timestamp mapping); got:\n%s", needle, long)
		}
	}
}

// TestSessionDAGCmdRegistered guards the `wsh session dag` group wiring.
func TestSessionDAGCmdRegistered(t *testing.T) {
	var dagFound bool
	for _, sub := range sessionCmd.Commands() {
		if sub.Name() != "dag" {
			continue
		}
		dagFound = true
		got := map[string]bool{}
		for _, s := range sub.Commands() {
			got[s.Name()] = true
		}
		for _, want := range []string{"create", "list", "cancel"} {
			if !got[want] {
				t.Fatalf("session dag command missing subcommand %q", want)
			}
		}
	}
	if !dagFound {
		t.Fatal("sessionCmd is missing subcommand \"dag\"")
	}
	// The failure guard must be documented on the group (a done-wait rule
	// never wakes the Hero on upstream failure).
	if !strings.Contains(sessionDAGCmd.Long, "NEVER woken") {
		t.Fatalf("sessionDAGCmd.Long must document the failure guard, got:\n%s", sessionDAGCmd.Long)
	}
}

func TestSessionDAGFlagMapping(t *testing.T) {
	restore := func() {
		sessionDAGCancelID = ""
		sessionDAGWaitSession = ""
		sessionDAGWaitOutcome = ""
		sessionDAGThenAction = ""
		sessionDAGTargetHero = ""
		sessionDAGPrompt = ""
		sessionDAGOnFailure = ""
	}
	restore()
	defer restore()

	// Required flags.
	if _, err := buildSessionDAGCreateRequest(); err == nil {
		t.Fatal("expected error when --id/--wait-session are missing")
	}
	sessionDAGCancelID = "dag-1"
	if _, err := buildSessionDAGCreateRequest(); err == nil {
		t.Fatal("expected error when --wait-session is missing")
	}

	// hero-dispatch (default) requires a target hero.
	sessionDAGWaitSession = "sess-up"
	if _, err := buildSessionDAGCreateRequest(); err == nil {
		t.Fatal("expected error when --target-hero is missing for hero-dispatch")
	}

	// Defaults: wait-outcome=done, then-action=hero-dispatch once target-hero is set.
	sessionDAGTargetHero = "steward"
	req, err := buildSessionDAGCreateRequest()
	if err != nil {
		t.Fatal(err)
	}
	if req.WaitOutcome != "done" || req.ThenAction != "hero-dispatch" {
		t.Fatalf("unexpected defaults: %+v", req)
	}

	// Full flag mapping.
	sessionDAGWaitOutcome = "any"
	sessionDAGThenAction = "hub-enqueue"
	sessionDAGTargetHero = "steward"
	sessionDAGPrompt = "take over"
	sessionDAGOnFailure = "hub-enqueue"
	req, err = buildSessionDAGCreateRequest()
	if err != nil {
		t.Fatal(err)
	}
	want := wshrpc.SessionDAGCreateRequest{
		Id:              "dag-1",
		WaitSessionId:   "sess-up",
		WaitOutcome:     "any",
		ThenAction:      "hub-enqueue",
		TargetHeroId:    "steward",
		PromptText:      "take over",
		OnFailureAction: "hub-enqueue",
	}
	if req != want {
		t.Fatalf("request mapping mismatch:\n got: %+v\nwant: %+v", req, want)
	}
}
