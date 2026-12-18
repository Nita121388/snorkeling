//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"strings"
	"testing"

	"github.com/spf13/cobra"
)

// N63-1219 residual argv text flags: the round-59 survey found more commands
// whose text payload still had to ride argv. This test locks that every one of
// them now offers a --<x>-file variant (with "-" = stdin) whose help says why
// the file path is recommended on Windows. Pre-change this is the red contract:
// none of the flags existed, so CJK/emoji via argv was the only option.
func TestResidualUtf8TextFileFlagsRegistered(t *testing.T) {
	cases := []struct {
		cmdName  string
		flagName string
		cmd      *cobra.Command
	}{
		{"session annotate", "body-file", sessionAnnotateCmd},
		{"hero memory add", "text-file", heroMemoryAddCmd},
		{"hero journal append", "text-file", heroJournalAppendCmd},
		{"agentstatus", "message-file", agentStatusCmd},
		{"notify", "message-file", setNotifyCmd},
		{"agent card set", "note-file", agentCardSetCmd},
		{"emoji alias set", "note-file", emojiAliasSetCmd},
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

// resetResidualTextFlags resets every residual --<x>-file global (and the
// inline text globals they interact with) so one test cannot leak into
// another.
func resetResidualTextFlags() {
	sessionAnnotateBody = ""
	sessionAnnotateBodyFile = ""
	heroText = ""
	heroTextFile = ""
	agentStatusMessage = ""
	agentStatusMessageFile = ""
	notifyMessageFile = ""
	agentCardNote = ""
	agentCardNoteFile = ""
	emojiAliasNote = ""
	emojiAliasNoteFile = ""
}

// TestResidualUtf8TextFilePayloadByteExact drives every residual --<x>-file
// entry with the real payload file and asserts the resolved text is
// byte-exact, same contract as the round-59 entries (wshcmd-utf8-text_test.go).
func TestResidualUtf8TextFilePayloadByteExact(t *testing.T) {
	path := writeUtf8PayloadFile(t)
	cases := []struct {
		name string
		set  func()
		call func() (string, error)
	}{
		{
			name: "session annotate --body-file",
			set:  func() { sessionAnnotateBodyFile = path },
			call: func() (string, error) {
				if err := resolveSessionAnnotateBody(); err != nil {
					return "", err
				}
				return sessionAnnotateBody, nil
			},
		},
		{
			name: "hero memory add / journal append --text-file",
			set:  func() { heroTextFile = path },
			call: func() (string, error) {
				if err := resolveHeroText(); err != nil {
					return "", err
				}
				return heroText, nil
			},
		},
		{
			name: "agentstatus --message-file",
			set:  func() { agentStatusMessageFile = path },
			call: func() (string, error) {
				if err := resolveAgentStatusMessage(); err != nil {
					return "", err
				}
				return agentStatusMessage, nil
			},
		},
		{
			name: "notify --message-file",
			set:  func() { notifyMessageFile = path },
			call: func() (string, error) { return resolveNotifyMessage(nil) },
		},
		{
			name: "agent card set --note-file",
			set:  func() { agentCardNoteFile = path },
			call: func() (string, error) {
				if err := resolveAgentCardNote(); err != nil {
					return "", err
				}
				return agentCardNote, nil
			},
		},
		{
			name: "emoji alias set --note-file",
			set:  func() { emojiAliasNoteFile = path },
			call: func() (string, error) {
				if err := resolveEmojiAliasNote(); err != nil {
					return "", err
				}
				return emojiAliasNote, nil
			},
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			resetResidualTextFlags()
			defer resetResidualTextFlags()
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

// TestResidualUtf8TextFileStdinDash pins the '-' convention on the residual
// entries: --<x>-file - reads the whole of stdin, same bytes, no argv involved.
func TestResidualUtf8TextFileStdinDash(t *testing.T) {
	sub := func(name string, set func(), call func(t *testing.T)) {
		t.Run(name, func(t *testing.T) {
			redirectStdin(t, utf8TextPayload)
			resetResidualTextFlags()
			defer resetResidualTextFlags()
			set()
			call(t)
		})
	}
	sub("session annotate --body-file -", func() { sessionAnnotateBodyFile = "-" }, func(t *testing.T) {
		if err := resolveSessionAnnotateBody(); err != nil {
			t.Fatalf("session annotate --body-file -: %v", err)
		}
		if sessionAnnotateBody != utf8TextPayload {
			t.Fatalf("session annotate stdin payload must be byte-exact, got %q", sessionAnnotateBody)
		}
	})
	sub("hero --text-file -", func() { heroTextFile = "-" }, func(t *testing.T) {
		if err := resolveHeroText(); err != nil {
			t.Fatalf("hero --text-file -: %v", err)
		}
		if heroText != utf8TextPayload {
			t.Fatalf("hero stdin payload must be byte-exact, got %q", heroText)
		}
	})
	sub("notify --message-file -", func() { notifyMessageFile = "-" }, func(t *testing.T) {
		text, err := resolveNotifyMessage(nil)
		if err != nil || text != utf8TextPayload {
			t.Fatalf("notify stdin payload must be byte-exact, got %q err=%v", text, err)
		}
	})
}

// TestResidualUtf8TextFileMutualExclusion pins the guards: the file source
// cannot be combined with the inline flag (or, for notify, the positional
// message) on any residual entry.
func TestResidualUtf8TextFileMutualExclusion(t *testing.T) {
	path := writeUtf8PayloadFile(t)
	cases := []struct {
		name string
		set  func()
		call func() error
	}{
		{
			name: "session annotate --body + --body-file",
			set:  func() { sessionAnnotateBody = "x"; sessionAnnotateBodyFile = path },
			call: resolveSessionAnnotateBody,
		},
		{
			name: "hero --text + --text-file",
			set:  func() { heroText = "x"; heroTextFile = path },
			call: resolveHeroText,
		},
		{
			name: "agentstatus --message + --message-file",
			set:  func() { agentStatusMessage = "x"; agentStatusMessageFile = path },
			call: resolveAgentStatusMessage,
		},
		{
			name: "notify <message> + --message-file",
			set:  func() { notifyMessageFile = path },
			call: func() error { _, err := resolveNotifyMessage([]string{"x"}); return err },
		},
		{
			name: "agent card set --note + --note-file",
			set:  func() { agentCardNote = "x"; agentCardNoteFile = path },
			call: resolveAgentCardNote,
		},
		{
			name: "emoji alias set --note + --note-file",
			set:  func() { emojiAliasNote = "x"; emojiAliasNoteFile = path },
			call: resolveEmojiAliasNote,
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			resetResidualTextFlags()
			defer resetResidualTextFlags()
			c.set()
			err := c.call()
			if err == nil || !strings.Contains(err.Error(), "mutually exclusive") {
				t.Fatalf("%s must be rejected, got %v", c.name, err)
			}
		})
	}
}

// TestNotifyMessageSourceRequirement pins that notify still demands exactly
// one message source: the positional argument alone keeps working, and neither
// source is an error.
func TestNotifyMessageSourceRequirement(t *testing.T) {
	resetResidualTextFlags()
	defer resetResidualTextFlags()
	if _, err := resolveNotifyMessage(nil); err == nil {
		t.Fatal("notify with no message and no --message-file must be an error")
	}
	got, err := resolveNotifyMessage([]string{"plain positional still works"})
	if err != nil || got != "plain positional still works" {
		t.Fatalf("positional message must be untouched, got %q err=%v", got, err)
	}
}
