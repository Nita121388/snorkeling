package aisessionsservice

import (
	"strings"
	"testing"
	"unicode/utf8"
)

// A CJK/emoji prompt longer than 60 bytes must be bounded by runes, not by
// bytes: byte-slicing at 60 splits a multi-byte rune and pushes U+FFFD into
// the live session title (same bug already fixed in agentrun runTitle, N71).
func TestProvisionalChatTitleUTF8Safe(t *testing.T) {
	// "x" + 30 CJK chars: byte 60 lands mid-rune (1 + 19*3 = 58, byte 60 is
	// inside the 20th 3-byte rune).
	prompt := "x" + strings.Repeat("中", 30)
	got := provisionalChatTitle(prompt)
	if !utf8.ValidString(got) || strings.Contains(got, "\uFFFD") {
		t.Fatalf("title must stay valid UTF-8 without U+FFFD, got %q", got)
	}
	if n := len([]rune(got)); n > 61 { // 60 runes plus an optional ellipsis
		t.Fatalf("title too long: %d runes (%q)", n, got)
	}

	// 4-byte runes with a 1-byte prefix: byte 60 also lands mid-rune.
	emoji := "a" + strings.Repeat("😀", 20)
	gotE := provisionalChatTitle(emoji)
	if !utf8.ValidString(gotE) || strings.Contains(gotE, "\uFFFD") {
		t.Fatalf("emoji title must stay valid UTF-8 without U+FFFD, got %q", gotE)
	}

	// Short titles keep their existing normalization shape.
	if short := provisionalChatTitle("  hello   world \nsecond line"); short != "hello world" {
		t.Fatalf("short title = %q, want %q", short, "hello world")
	}
}
