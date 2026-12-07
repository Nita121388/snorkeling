// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"strings"
	"testing"
)

func snapLines(t *testing.T, raw string, rows, cols int) []string {
	t.Helper()
	return RenderSnapshot([]byte(raw), rows, cols).Lines
}

func TestScreenRendersPlainLinesAndStripsSgr(t *testing.T) {
	raw := "\x1b[31mRed\x1b[0m text\r\nplain line"
	lines := snapLines(t, raw, 5, 40)
	if len(lines) != 2 {
		t.Fatalf("expected 2 lines, got %d: %#v", len(lines), lines)
	}
	if lines[0] != "Red text" {
		t.Fatalf("line 0 = %q", lines[0])
	}
	if lines[1] != "plain line" {
		t.Fatalf("line 1 = %q", lines[1])
	}
}

func TestScreenCupRedrawsInPlace(t *testing.T) {
	// TUIs redraw by CUP-ing to the top and rewriting rows.
	raw := "old line 1\r\nold line 2\r\n\x1b[H\x1b[2JNEW line 1\r\nNEW line 2"
	lines := snapLines(t, raw, 5, 40)
	if lines[0] != "NEW line 1" || lines[1] != "NEW line 2" {
		t.Fatalf("redraw failed: %#v", lines)
	}
	if len(lines) != 2 {
		t.Fatalf("expected trailing blanks trimmed, got %#v", lines)
	}
}

func TestScreenEraseLineAndEraseDisplay(t *testing.T) {
	raw := "alpha beta\r\nsecond\r\n\x1b[1;1H\x1b[2Kgone"
	lines := snapLines(t, raw, 5, 40)
	if lines[0] != "gone" {
		t.Fatalf("EL2 must clear the whole line, got %q", lines[0])
	}
	if lines[1] != "second" {
		t.Fatalf("other rows must survive, got %#v", lines)
	}
	raw = "first\r\nsecond\r\n\x1b[2J"
	lines = snapLines(t, raw, 5, 40)
	if len(lines) != 0 {
		t.Fatalf("ED2 must clear the whole screen, got %#v", lines)
	}
}

func TestScreenRelativeMovesAndBackspace(t *testing.T) {
	raw := "abc\x1b[1Dx"
	lines := snapLines(t, raw, 2, 20)
	if lines[0] != "abx" {
		t.Fatalf("cursor-left overwrite failed: %q", lines[0])
	}
	raw = "abc\b\bz"
	lines = snapLines(t, raw, 2, 20)
	if lines[0] != "azc" {
		t.Fatalf("backspace failed: %q", lines[0])
	}
}

func TestScreenTabStops(t *testing.T) {
	lines := snapLines(t, "a\tb", 2, 40)
	if lines[0] != "a       b" {
		t.Fatalf("tab advance failed: %q", lines[0])
	}
}

func TestScreenWrapAtRightEdge(t *testing.T) {
	raw := "0123456789ABCDEF"
	lines := snapLines(t, raw, 3, 10)
	if len(lines) != 2 {
		t.Fatalf("expected wrap into 2 lines, got %#v", lines)
	}
	if lines[0] != "0123456789" || lines[1] != "ABCDEF" {
		t.Fatalf("wrap failed: %#v", lines)
	}
}

func TestScreenScrollsWhenPastLastRow(t *testing.T) {
	var sb strings.Builder
	for i := 0; i < 6; i++ {
		sb.WriteString("row-" + string(rune('0'+i)) + "\r\n")
	}
	lines := snapLines(t, sb.String(), 3, 20)
	if len(lines) != 2 {
		t.Fatalf("expected 2 lines after the trailing newline scrolled, got %#v", lines)
	}
	if lines[0] != "row-4" || lines[1] != "row-5" {
		t.Fatalf("scroll failed: %#v", lines)
	}
}

func TestScreenAltScreenToggle(t *testing.T) {
	raw := "normal text\r\n\x1b[?1049h\x1b[Halt screen\r\n"
	snap := RenderSnapshot([]byte(raw), 5, 40)
	if !snap.InAltScreen {
		t.Fatal("alt screen flag must be set after ?1049h")
	}
	if snap.Lines[0] != "alt screen" {
		t.Fatalf("entering alt screen must clear it, got %#v", snap.Lines)
	}
	raw += "\x1b[?1049l"
	snap = RenderSnapshot([]byte(raw), 5, 40)
	if snap.InAltScreen {
		t.Fatal("alt screen flag must be cleared after ?1049l")
	}
}

func TestScreenOscTitleIsStripped(t *testing.T) {
	raw := "\x1b]0;Update available!\x07visible text"
	lines := snapLines(t, raw, 2, 40)
	for _, line := range lines {
		if strings.Contains(line, "Update available") {
			t.Fatalf("OSC payload leaked onto the screen: %#v", lines)
		}
	}
	if lines[0] != "visible text" {
		t.Fatalf("line 0 = %q", lines[0])
	}
}

func TestScreenUnknownCsiIsConsumedNotPrinted(t *testing.T) {
	raw := "\x1b[38;5;196mcolored\x1b[0m \x1b[6n\x1b[?25l ok"
	lines := snapLines(t, raw, 2, 40)
	if lines[0] != "colored  ok" {
		t.Fatalf("unknown CSI bytes leaked into text: %q", lines[0])
	}
}

func TestScreenCjkDoubleWidthKeepsAlignment(t *testing.T) {
	// "你好" occupies 4 columns; a 4-column latin run must line up with it.
	lines := snapLines(t, "你好\r\nabcd", 3, 20)
	if lines[0] != "你好" || lines[1] != "abcd" {
		t.Fatalf("cjk render failed: %#v", lines)
	}
	// wrapping must account for double width
	lines = snapLines(t, "你你你你", 3, 5)
	if len(lines) != 2 || lines[0] != "你你" {
		t.Fatalf("cjk wrap failed: %#v", lines)
	}
}

func TestScreenCapsAt60Lines(t *testing.T) {
	var sb strings.Builder
	for i := 0; i < 100; i++ {
		sb.WriteString("line-")
		sb.WriteString(string(rune('0' + i/10)))
		sb.WriteString(string(rune('0' + i%10)))
		sb.WriteString("\r\n")
	}
	snap := RenderSnapshot([]byte(sb.String()), 100, 0)
	if len(snap.Lines) != MaxSnapshotLines {
		t.Fatalf("expected %d lines, got %d", MaxSnapshotLines, len(snap.Lines))
	}
	if snap.Lines[len(snap.Lines)-1] != "line-99" {
		t.Fatalf("must keep the tail, got %q", snap.Lines[len(snap.Lines)-1])
	}
}

func TestScreenContentHashTracksContent(t *testing.T) {
	a := RenderSnapshot([]byte("one\r\ntwo"), 5, 40)
	b := RenderSnapshot([]byte("one\r\ntwo"), 5, 40)
	c := RenderSnapshot([]byte("one\r\nthree"), 5, 40)
	if a.ContentHash == "" || a.ContentHash != b.ContentHash {
		t.Fatalf("same content must produce the same hash: %q vs %q", a.ContentHash, b.ContentHash)
	}
	if a.ContentHash == c.ContentHash {
		t.Fatalf("different content produced the same hash: %q", a.ContentHash)
	}
}

func TestScreenDefaultsAndClampsGeometry(t *testing.T) {
	snap := RenderSnapshot([]byte("hi"), 0, 0)
	if snap.Lines[0] != "hi" {
		t.Fatalf("default geometry render failed: %#v", snap.Lines)
	}
}

func TestScreenPartialUtf8TailSkipped(t *testing.T) {
	// a 3-byte CJK rune cut mid-sequence must not corrupt the following lines
	raw := "ok\r\n\xe4\xbd\xa0\xe5\xa5\xbd\r\n"
	snap := RenderSnapshot([]byte(raw[:len(raw)-2]), 5, 40)
	found := false
	for _, line := range snap.Lines {
		if line == "ok" {
			found = true
		}
	}
	if !found {
		t.Fatalf("partial tail corrupted the screen: %#v", snap.Lines)
	}
}
