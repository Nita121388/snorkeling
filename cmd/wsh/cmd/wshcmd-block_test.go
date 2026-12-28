// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"strings"
	"testing"
)

func TestBlockReadCompactFlagRegistered(t *testing.T) {
	flag := blockReadCmd.Flags().Lookup("compact")
	if flag == nil {
		t.Fatal("block read --compact flag is not registered")
	}
	if flag.DefValue != "false" {
		t.Fatalf("block read --compact default = %q, want false", flag.DefValue)
	}
}

func TestCompactBlockContentCollapsesBlankRunsAndTrimsTrailingWhitespace(t *testing.T) {
	input := "line one   \n\n\n\nline two\t \n\nline three   \n\n\n"
	want := "line one\n\nline two\n\nline three"
	if got := compactBlockContent(input); got != want {
		t.Fatalf("compactBlockContent = %q, want %q", got, want)
	}
}

func TestCompactBlockContentKeepsSingleBlankLine(t *testing.T) {
	input := "a  \n\nb"
	want := "a\n\nb"
	if got := compactBlockContent(input); got != want {
		t.Fatalf("compactBlockContent = %q, want %q", got, want)
	}
}

func TestCompactBlockContentTrimsLeadingBlankLinesAndKeepsIndent(t *testing.T) {
	input := "\n\n    indented   \n\n\n\ttabbed\t\n"
	want := "    indented\n\n\ttabbed"
	if got := compactBlockContent(input); got != want {
		t.Fatalf("compactBlockContent = %q, want %q", got, want)
	}
}

func TestCompactBlockContentHandlesCRLFTrailingSpaces(t *testing.T) {
	input := "hello   \r\n\r\n\r\nworld  \r\n"
	want := "hello\n\nworld"
	if got := compactBlockContent(input); got != want {
		t.Fatalf("compactBlockContent = %q, want %q", got, want)
	}
}

func TestCompactBlockReadPayloadOnlyTouchesTextFields(t *testing.T) {
	payload := map[string]any{
		"lines":      "a   \n\n\nb  ",
		"content":    "x  \n\n\ny",
		"totallines": 42,
		"other":      "untouched   ",
	}
	compactBlockReadPayload(payload)
	if payload["lines"] != "a\n\nb" {
		t.Fatalf("lines = %q, want %q", payload["lines"], "a\n\nb")
	}
	if payload["content"] != "x\n\ny" {
		t.Fatalf("content = %q, want %q", payload["content"], "x\n\ny")
	}
	if payload["totallines"] != 42 {
		t.Fatalf("totallines = %v, want 42", payload["totallines"])
	}
	if payload["other"] != "untouched   " {
		t.Fatalf("non-text field mutated: %q", payload["other"])
	}
}

func TestBlockCloseSyncHintOnlyForDbOnly(t *testing.T) {
	hint := blockCloseSyncHint("db-only")
	if hint == "" {
		t.Fatal("expected a hint for db-only syncstate")
	}
	for _, want := range []string{"--wait", "DB", "frontend"} {
		if !strings.Contains(hint, want) {
			t.Fatalf("hint %q missing %q", hint, want)
		}
	}
	if got := blockCloseSyncHint("layout-applied"); got != "" {
		t.Fatalf("no hint expected for layout-applied, got %q", got)
	}
	if got := blockCloseSyncHint("layout-queued"); got != "" {
		t.Fatalf("no hint expected for layout-queued, got %q", got)
	}
}
