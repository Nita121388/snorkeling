package hero

import (
	"strings"
	"testing"
	"unicode/utf8"
)

// clipRunes (called by ResetDistillSummary → firstRoleText/lastRoleText) must
// bound by runes, not bytes: byte-slicing at 500/1500 splits a multi-byte
// CJK/emoji rune and pushes U+FFFD into the pending summary card.
func TestClipRunesUTF8Safe(t *testing.T) {
	// 600 CJK chars = 1800 bytes, 600 runes > 500: byte 500 lands mid-rune.
	in := strings.Repeat("中", 600)
	got := clipRunes(in, 500)
	if !utf8.ValidString(got) || strings.Contains(got, "\uFFFD") {
		t.Fatalf("clipRunes produced invalid UTF-8: %q", got)
	}
	if !strings.HasSuffix(got, "…(截断)") {
		t.Fatalf("clipped text must keep the truncation suffix, got %q", got)
	}
	// 4-byte runes with a 1-byte prefix, 601 runes > 500: byte 500 also cuts mid-rune.
	emoji := "a" + strings.Repeat("😀", 600)
	gotE := clipRunes(emoji, 500)
	if !utf8.ValidString(gotE) || strings.Contains(gotE, "\uFFFD") {
		t.Fatalf("clipRunes produced invalid UTF-8 for emoji: %q", gotE)
	}
	// Short text is untouched.
	if short := "hello"; clipRunes(short, 500) != "hello" {
		t.Fatalf("short text must pass through unchanged")
	}
}
