// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"strings"
	"testing"
)

func TestEncodeNamedKeys(t *testing.T) {
	cases := map[string]string{
		"Up":        "\x1b[A",
		"DOWN":      "\x1b[B",
		"right":     "\x1b[C",
		"left":      "\x1b[D",
		"Enter":     "\r",
		"return":    "\r",
		"Esc":       "\x1b",
		"escape":    "\x1b",
		"Tab":       "\t",
		"Shift+Tab": "\x1b[Z",
		"space":     " ",
		"Backspace": "\x7f",
		"Ctrl+C":    "\x03",
		"Ctrl+D":    "\x04",
		"2":         "2",
		"y":         "y",
	}
	for name, want := range cases {
		got, err := EncodeKeys([]string{name})
		if err != nil {
			t.Fatalf("EncodeKeys(%q) error: %v", name, err)
		}
		if string(got) != want {
			t.Fatalf("EncodeKeys(%q) = %q, want %q", name, string(got), want)
		}
	}
}

func TestEncodeKeySequenceConcatenates(t *testing.T) {
	got, err := EncodeKeys([]string{"2", "Enter"})
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "2\r" {
		t.Fatalf("got %q", string(got))
	}
}

func TestEncodeKeysRejectsRawEscapesAndUnknown(t *testing.T) {
	bad := [][]string{
		{"\x1b[A"}, // raw escape sequence
		{"abc"},    // multi-char, not in the table
		{"ctrl+x"}, // unknown named key
		{"\x03"},   // raw control byte
		{"ü"},      // single non-ASCII char (not in the visible-ASCII whitelist)
	}
	for _, keys := range bad {
		if _, err := EncodeKeys(keys); err == nil {
			t.Fatalf("EncodeKeys(%q) must fail", keys[0])
		} else if !strings.Contains(err.Error(), "E_USAGE") {
			t.Fatalf("error must be E_USAGE, got %v", err)
		}
	}
	// documented aliases must be accepted
	if _, err := EncodeKeys([]string{"ctrl-c"}); err != nil {
		t.Fatalf("alias ctrl-c must be accepted, got %v", err)
	}
}

func TestEncodeKeysEnforcesBounds(t *testing.T) {
	if _, err := EncodeKeys(nil); err == nil {
		t.Fatal("empty key list must fail")
	}
	tooMany := make([]string, MaxKeysPerCall+1)
	for i := range tooMany {
		tooMany[i] = "1"
	}
	if _, err := EncodeKeys(tooMany); err == nil {
		t.Fatal("more than MaxKeysPerCall must fail")
	}
	atLimit := tooMany[:MaxKeysPerCall]
	if _, err := EncodeKeys(atLimit); err != nil {
		t.Fatalf("exactly MaxKeysPerCall must pass: %v", err)
	}
}

func TestNamedKeyNamesCoversWhitelist(t *testing.T) {
	names := NamedKeyNames()
	if len(names) != len(namedKeys) {
		t.Fatalf("NamedKeyNames mismatch: %d != %d", len(names), len(namedKeys))
	}
	for _, required := range []string{"up", "down", "left", "right", "enter", "esc", "tab", "shift+tab", "space", "backspace", "ctrl+c", "ctrl+d"} {
		if _, ok := namedKeys[required]; !ok {
			t.Fatalf("whitelist is missing %q", required)
		}
	}
}
