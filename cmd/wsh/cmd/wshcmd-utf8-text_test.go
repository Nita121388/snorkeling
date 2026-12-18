//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/spf13/cobra"
)

// utf8TextPayload pins the roundtrip contract: CJK + emoji + math letters +
// newline + tab must survive verbatim (byte-exact) when delivered through a
// file or stdin. This is the text that gets mangled when it rides argv on
// Windows (INBOX #16, steward 2026-12-11: MSYS/cmd re-encode CJK before Go
// ever sees the flag value), so every new --<x>-file entry must carry it
// without a single byte changing.
const utf8TextPayload = "你好🌊世界 𝒜𝒷𝒸\n第二行\ttab"

// TestUtf8TextFileFlagsRegistered locks the Windows-safe text entries: every
// command that takes a message/prompt as an argv flag must also offer a
// --<x>-file variant (with "-" = stdin) and the flag help must say why the
// file path is recommended on Windows. Pre-change this is the red contract:
// none of the flags existed, so CJK via argv was the only option.
func TestUtf8TextFileFlagsRegistered(t *testing.T) {
	cases := []struct {
		cmdName  string
		flagName string
		cmd      *cobra.Command
	}{
		{"agent launch", "send-file", agentLaunchCmd},
		{"agent send", "text-file", agentSendCmd},
		{"agent resume", "send-file", agentResumeCmd},
		{"agent run start", "prompt-file", agentRunStartCmd},
		{"agent run send", "text-file", agentRunSendCmd},
		{"scheduledtask create", "prompt-file", scheduledTaskCreateCmd},
		{"scheduledtask update", "prompt-file", scheduledTaskUpdateCmd},
		{"ai", "message-file", aiCmd},
	}
	for _, c := range cases {
		t.Run(c.cmdName+" --"+c.flagName, func(t *testing.T) {
			f := c.cmd.Flags().Lookup(c.flagName)
			if f == nil {
				t.Fatalf("--%s flag missing (CJK text via argv is corrupted on Windows; the file/stdin entry is the fix)", c.flagName)
			}
			if !strings.Contains(f.Usage, "UTF-8") {
				t.Fatalf("--%s help must recommend the UTF-8 file path, got %q", c.flagName, f.Usage)
			}
		})
	}
}

// writeUtf8PayloadFile writes utf8TextPayload to a temp file as raw UTF-8
// bytes and returns its path.
func writeUtf8PayloadFile(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "utf8-payload.txt")
	if err := os.WriteFile(path, []byte(utf8TextPayload), 0o644); err != nil {
		t.Fatalf("writing payload file: %v", err)
	}
	return path
}

// redirectStdin swaps os.Stdin for a file holding payload, restoring the real
// stdin when the test ends. readStdinText reads os.Stdin directly, so this is
// how the '-reads-stdin contract is exercised in-process.
func redirectStdin(t *testing.T, payload string) {
	t.Helper()
	f, err := os.CreateTemp(t.TempDir(), "utf8-stdin")
	if err != nil {
		t.Fatalf("creating stdin file: %v", err)
	}
	if _, err := f.WriteString(payload); err != nil {
		t.Fatalf("writing stdin file: %v", err)
	}
	if _, err := f.Seek(0, 0); err != nil {
		t.Fatalf("seeking stdin file: %v", err)
	}
	old := os.Stdin
	os.Stdin = f
	t.Cleanup(func() {
		os.Stdin = old
		f.Close()
	})
}

// restoreUtf8EntryFlags resets every new --<x>-file global (and the inline
// text globals they interact with) so one test cannot leak into another.
func restoreUtf8EntryFlags() {
	agentLaunchSend = ""
	agentLaunchSendStdin = false
	agentLaunchSendFile = ""
	agentSendText = ""
	agentSendStdin = false
	agentSendTextFile = ""
	agentResumeSend = ""
	agentResumeSendStdin = false
	agentResumeSendFile = ""
	agentRunPrompt = ""
	agentRunStdin = false
	agentRunPromptFile = ""
	agentRunText = ""
	agentRunTextFile = ""
	schedTaskPrompt = ""
	schedTaskPromptFile = ""
	aiMessageFlag = ""
	aiMessageFileFlag = ""
}

// TestUtf8TextFilePayloadByteExact drives every --<x>-file entry with the real
// payload file and asserts the resolved text is byte-exact (decode of the
// base64 DTO where one exists, so the whole file -> flag -> DTO path is
// locked, not just the reader).
func TestUtf8TextFilePayloadByteExact(t *testing.T) {
	path := writeUtf8PayloadFile(t)
	cases := []struct {
		name string
		set  func()
		call func() (string, error)
	}{
		{
			name: "agent launch --send-file",
			set:  func() { agentLaunchSendFile = path },
			call: func() (string, error) {
				req, err := buildAgentLaunchRequest()
				if err != nil {
					return "", err
				}
				if req.Send == nil {
					return "", base64.CorruptInputError(0)
				}
				decoded, err := base64.StdEncoding.DecodeString(req.Send.Text64)
				return string(decoded), err
			},
		},
		{
			name: "agent send --text-file",
			set:  func() { agentSendTextFile = path },
			call: resolveAgentSendText,
		},
		{
			name: "agent resume --send-file",
			set:  func() { agentResumeSendFile = path },
			call: func() (string, error) {
				req, err := buildAgentResumeRequest("pi:abc:/tmp/x.jsonl")
				if err != nil {
					return "", err
				}
				decoded, err := base64.StdEncoding.DecodeString(req.SendText64)
				return string(decoded), err
			},
		},
		{
			name: "agent run start --prompt-file",
			set:  func() { agentRunPromptFile = path },
			call: func() (string, error) {
				req, err := buildAgentRunStartRequest()
				if err != nil {
					return "", err
				}
				decoded, err := base64.StdEncoding.DecodeString(req.Prompt64)
				return string(decoded), err
			},
		},
		{
			name: "agent run send --text-file",
			set:  func() { agentRunTextFile = path },
			call: func() (string, error) {
				req, err := buildAgentRunSendRequest("r-1")
				if err != nil {
					return "", err
				}
				decoded, err := base64.StdEncoding.DecodeString(req.Text64)
				return string(decoded), err
			},
		},
		{
			name: "scheduledtask --prompt-file",
			set:  func() { schedTaskPromptFile = path },
			call: func() (string, error) {
				if err := resolveSchedTaskPrompt(); err != nil {
					return "", err
				}
				return schedTaskPrompt, nil
			},
		},
		{
			name: "ai --message-file",
			set:  func() { aiMessageFileFlag = path },
			call: func() (string, error) {
				if err := resolveAiMessageFlag(); err != nil {
					return "", err
				}
				return aiMessageFlag, nil
			},
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			restoreUtf8EntryFlags()
			defer restoreUtf8EntryFlags()
			c.set()
			got, err := c.call()
			if err != nil {
				t.Fatalf("%s: %v", c.name, err)
			}
			if got != utf8TextPayload {
				t.Fatalf("%s: payload must be byte-exact, got %q want %q (len %d vs %d)", c.name, got, utf8TextPayload, len(got), len(utf8TextPayload))
			}
		})
	}
}

// TestUtf8TextFileStdinDash pins the '-' convention: --<x>-file - reads the
// whole of stdin, same bytes, no argv involved. Stdin can only be consumed
// once, so each entry runs as its own subtest with a fresh redirect.
func TestUtf8TextFileStdinDash(t *testing.T) {
	sub := func(name string, set func(), call func(t *testing.T)) {
		t.Run(name, func(t *testing.T) {
			redirectStdin(t, utf8TextPayload)
			restoreUtf8EntryFlags()
			defer restoreUtf8EntryFlags()
			set()
			call(t)
		})
	}
	sub("agent launch --send-file -", func() { agentLaunchSendFile = "-" }, func(t *testing.T) {
		req, err := buildAgentLaunchRequest()
		if err != nil {
			t.Fatalf("agent launch --send-file -: %v", err)
		}
		decoded, err := base64.StdEncoding.DecodeString(req.Send.Text64)
		if err != nil || string(decoded) != utf8TextPayload {
			t.Fatalf("agent launch stdin payload must be byte-exact, got %q err=%v", string(decoded), err)
		}
	})
	sub("agent send --text-file -", func() { agentSendTextFile = "-" }, func(t *testing.T) {
		text, err := resolveAgentSendText()
		if err != nil || text != utf8TextPayload {
			t.Fatalf("agent send stdin payload must be byte-exact, got %q err=%v", text, err)
		}
	})
	sub("scheduledtask --prompt-file -", func() { schedTaskPromptFile = "-" }, func(t *testing.T) {
		if err := resolveSchedTaskPrompt(); err != nil {
			t.Fatalf("scheduledtask --prompt-file -: %v", err)
		}
		if schedTaskPrompt != utf8TextPayload {
			t.Fatalf("scheduledtask stdin payload must be byte-exact, got %q", schedTaskPrompt)
		}
	})
}

// TestUtf8TextFileMutualExclusion pins the guards: the file source cannot be
// combined with the inline flag or the bool stdin switch on any entry.
func TestUtf8TextFileMutualExclusion(t *testing.T) {
	path := writeUtf8PayloadFile(t)
	cases := []struct {
		name string
		set  func()
		call func() error
	}{
		{
			name: "agent launch --send + --send-file",
			set:  func() { agentLaunchSend = "x"; agentLaunchSendFile = path },
			call: func() error { _, err := buildAgentLaunchRequest(); return err },
		},
		{
			name: "agent launch --send-stdin + --send-file",
			set:  func() { agentLaunchSendStdin = true; agentLaunchSendFile = path },
			call: func() error { _, err := buildAgentLaunchRequest(); return err },
		},
		{
			name: "agent send --text + --text-file",
			set:  func() { agentSendText = "x"; agentSendTextFile = path },
			call: func() error { _, err := resolveAgentSendText(); return err },
		},
		{
			name: "agent resume --send + --send-file",
			set:  func() { agentResumeSend = "x"; agentResumeSendFile = path },
			call: func() error { _, err := buildAgentResumeRequest("pi:abc:/tmp/x.jsonl"); return err },
		},
		{
			name: "agent run start --prompt + --prompt-file",
			set:  func() { agentRunPrompt = "x"; agentRunPromptFile = path },
			call: func() error { _, err := buildAgentRunStartRequest(); return err },
		},
		{
			name: "agent run send --text + --text-file",
			set:  func() { agentRunText = "x"; agentRunTextFile = path },
			call: func() error { _, err := buildAgentRunSendRequest("r-1"); return err },
		},
		{
			name: "scheduledtask --prompt + --prompt-file",
			set:  func() { schedTaskPrompt = "x"; schedTaskPromptFile = path },
			call: resolveSchedTaskPrompt,
		},
		{
			name: "ai -m + --message-file",
			set:  func() { aiMessageFlag = "x"; aiMessageFileFlag = path },
			call: resolveAiMessageFlag,
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			restoreUtf8EntryFlags()
			defer restoreUtf8EntryFlags()
			c.set()
			err := c.call()
			if err == nil || !strings.Contains(err.Error(), "mutually exclusive") {
				t.Fatalf("%s must be rejected, got %v", c.name, err)
			}
		})
	}
}

// TestUtf8TextFileMissing pins the clear-error contract for a bad path.
func TestUtf8TextFileMissing(t *testing.T) {
	restoreUtf8EntryFlags()
	defer restoreUtf8EntryFlags()
	agentLaunchSendFile = filepath.Join(t.TempDir(), "no-such-file.txt")
	_, err := buildAgentLaunchRequest()
	if err == nil {
		t.Fatal("a missing --send-file path must be an error, not an empty send")
	}
	if !strings.Contains(err.Error(), "no-such-file.txt") {
		t.Fatalf("the error must name the file, got %v", err)
	}
}

// TestUtf8TextFileWhitespaceRejected keeps the old --send guard shape: a
// whitespace-only payload file is a usage error, same as whitespace-only --send.
func TestUtf8TextFileWhitespaceRejected(t *testing.T) {
	restoreUtf8EntryFlags()
	defer restoreUtf8EntryFlags()
	path := filepath.Join(t.TempDir(), "blank.txt")
	if err := os.WriteFile(path, []byte(" \n\t "), 0o644); err != nil {
		t.Fatal(err)
	}
	agentLaunchSendFile = path
	_, err := buildAgentLaunchRequest()
	if err == nil || !strings.Contains(err.Error(), "no text") {
		t.Fatalf("whitespace-only --send-file must be rejected, got %v", err)
	}
}
