// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"unicode"
	"unicode/utf8"
)

// ScreenSnapshot is the rendered "what is on screen right now" for a term
// block, recovered from the raw output tail. Lines are redacted and trailing
// blank lines are trimmed; at most MaxSnapshotLines lines (the tail of the
// screen) are kept.
type ScreenSnapshot struct {
	Lines       []string `json:"screenLines"`
	InAltScreen bool     `json:"inAltScreen"`
	CursorRow   int      `json:"cursorRow"`
	CursorCol   int      `json:"cursorCol"`
	RawTailSize int64    `json:"rawTailSize"`
	ContentHash string   `json:"contentHash"`
}

// RenderSnapshot replays raw terminal output bytes onto an in-memory screen
// and returns the visible screen. It is a deliberately small VT subset (see
// the design doc §4.2): SGR/OSC are stripped, cursor movement and erase
// sequences are applied, alt-screen switches are tracked, printable runes are
// placed at the cursor with wrap and scroll. Unknown CSI sequences are
// consumed and ignored, never echoed as text.
func RenderSnapshot(raw []byte, rows int, cols int) ScreenSnapshot {
	if rows <= 0 {
		rows = DefaultRows
	}
	if rows > MaxScreenRows {
		rows = MaxScreenRows
	}
	if cols <= 0 {
		cols = DefaultCols
	}
	if cols > 1024 {
		cols = 1024
	}
	p := &screenParser{rows: rows, cols: cols, buf: make([][]rune, rows)}
	for i := range p.buf {
		p.buf[i] = make([]rune, cols)
	}
	p.feed(raw)
	lines := RedactScreenLines(p.visibleLines())
	hash := sha256.Sum256([]byte(strings.Join(lines, "\n")))
	return ScreenSnapshot{
		Lines:       lines,
		InAltScreen: p.inAlt,
		CursorRow:   p.row,
		CursorCol:   p.col,
		RawTailSize: int64(len(raw)),
		ContentHash: hex.EncodeToString(hash[:])[:16],
	}
}

// alignTail skips a truncated leading fragment: the tail slice may start in
// the middle of a frame, so everything before the first \n, \r or ESC (which
// almost certainly resumes a partial line/sequence) is dropped.
func alignTail(raw []byte) []byte {
	for i := 0; i < len(raw); i++ {
		switch raw[i] {
		case '\n', '\r', 0x1b:
			return raw[i:]
		}
	}
	return raw
}

// wideFill marks the second cell of a double-width rune so visibleLines
// neither prints it as text nor pads it with a space.
const wideFill = rune(-1)

type screenParser struct {
	rows, cols int
	buf        [][]rune
	row, col   int
	savedRow   int
	savedCol   int
	inAlt      bool
}

const (
	stateGround  = iota
	stateEsc     // saw ESC, waiting for the next byte
	stateCsi     // inside CSI parameters, waiting for final byte
	stateOsc     // inside OSC, until BEL or ST
	stateStr     // inside DCS/SOS/PM/APC, until ST
	stateCharset // ESC ( ) * + : one more byte selects a charset
)

func (p *screenParser) feed(raw []byte) {
	state := stateGround
	var csiStart int
	i := 0
	for i < len(raw) {
		b := raw[i]
		switch state {
		case stateGround:
			switch b {
			case 0x1b:
				state = stateEsc
				i++
			case '\r':
				p.col = 0
				i++
			case '\n', 0x0b, 0x0c:
				p.lineFeed()
				i++
			case '\b':
				if p.col > 0 {
					p.col--
				}
				i++
			case '\t':
				p.col = ((p.col / 8) + 1) * 8
				if p.col >= p.cols {
					p.col = p.cols - 1
				}
				i++
			case 0x00, 0x07:
				i++
			default:
				r, size := utf8.DecodeRune(raw[i:])
				if r == utf8.RuneError && size <= 1 {
					// invalid/partial UTF-8 in the tail: skip one byte
					i++
					continue
				}
				p.put(r)
				i += size
			}
		case stateEsc:
			switch b {
			case '[':
				state = stateCsi
				csiStart = i + 1
				i++
			case ']', 'P', 'X', '^', '_':
				// OSC / DCS / SOS / PM / APC: swallow until BEL or ST
				state = stateOsc
				i++
			case '(', ')', '*', '+':
				state = stateCharset
				i++
			case '7':
				p.savedRow, p.savedCol = p.row, p.col
				state = stateGround
				i++
			case '8':
				p.row, p.col = p.savedRow, p.savedCol
				state = stateGround
				i++
			default:
				// ESC =, ESC >, ESC M (reverse LF), ESC E, ...: one-shot
				if b == 'M' && p.row > 0 {
					p.row--
				}
				state = stateGround
				i++
			}
		case stateCsi:
			if b >= 0x40 && b <= 0x7e {
				p.applyCsi(string(raw[csiStart:i]), b)
				state = stateGround
			}
			// bytes 0x30..0x3f are parameters, 0x20..0x2f intermediates
			i++
		case stateOsc:
			if b == 0x07 {
				state = stateGround
				i++
			} else if b == 0x1b && i+1 < len(raw) && raw[i+1] == '\\' {
				state = stateGround
				i += 2
			} else {
				i++
			}
		case stateCharset:
			state = stateGround
			i++
		default:
			state = stateGround
			i++
		}
	}
}

// applyCsi handles one complete CSI sequence. params excludes the final byte.
func (p *screenParser) applyCsi(params string, final byte) {
	// strip intermediates (0x20..0x2f) from params for numeric parsing
	clean := make([]byte, 0, len(params))
	hasQuestion := false
	for i := 0; i < len(params); i++ {
		c := params[i]
		if c == '?' {
			hasQuestion = true
			continue
		}
		if (c >= '0' && c <= '9') || c == ';' {
			clean = append(clean, c)
		}
	}
	parts := strings.Split(string(clean), ";")
	num := func(idx, def int) int {
		if idx >= len(parts) {
			return def
		}
		s := strings.TrimSpace(parts[idx])
		if s == "" {
			return def
		}
		n := 0
		for _, ch := range s {
			if ch < '0' || ch > '9' {
				return def
			}
			n = n*10 + int(ch-'0')
		}
		if n > 1_000_000 {
			n = 1_000_000
		}
		return n
	}
	switch final {
	case 'H', 'f': // CUP / HVP (1-based)
		p.row = clampInt(num(0, 1)-1, 0, p.rows-1)
		p.col = clampInt(num(1, 1)-1, 0, p.cols-1)
	case 'A': // CUU
		p.row = clampInt(p.row-num(0, 1), 0, p.rows-1)
	case 'B': // CUD
		p.row = clampInt(p.row+num(0, 1), 0, p.rows-1)
	case 'C': // CUF
		p.col = clampInt(p.col+num(0, 1), 0, p.cols-1)
	case 'D': // CUB
		p.col = clampInt(p.col-num(0, 1), 0, p.cols-1)
	case 'E': // CNL
		p.row = clampInt(p.row+num(0, 1), 0, p.rows-1)
		p.col = 0
	case 'F': // CPL
		p.row = clampInt(p.row-num(0, 1), 0, p.rows-1)
		p.col = 0
	case 'G': // CHA (1-based)
		p.col = clampInt(num(0, 1)-1, 0, p.cols-1)
	case 'd': // VPA (1-based)
		p.row = clampInt(num(0, 1)-1, 0, p.rows-1)
	case 'J': // ED
		switch num(0, 0) {
		case 0: // cursor to end
			p.clearCells(p.row, p.col, p.row, p.cols-1)
			for r := p.row + 1; r < p.rows; r++ {
				p.clearCells(r, 0, r, p.cols-1)
			}
		case 1: // start to cursor
			for r := 0; r < p.row; r++ {
				p.clearCells(r, 0, r, p.cols-1)
			}
			p.clearCells(p.row, 0, p.row, p.col)
		default: // 2, 3: whole screen
			for r := 0; r < p.rows; r++ {
				p.clearCells(r, 0, r, p.cols-1)
			}
		}
	case 'K': // EL
		switch num(0, 0) {
		case 0:
			p.clearCells(p.row, p.col, p.row, p.cols-1)
		case 1:
			p.clearCells(p.row, 0, p.row, p.col)
		default:
			p.clearCells(p.row, 0, p.row, p.cols-1)
		}
	case 'X': // ECH
		n := num(0, 1)
		p.clearCells(p.row, p.col, p.row, clampInt(p.col+n-1, 0, p.cols-1))
	case 'h', 'l': // set/reset private modes
		if hasQuestion {
			switch num(0, -1) {
			case 47, 1047, 1049:
				if final == 'h' {
					if !p.inAlt {
						p.inAlt = true
						// entering alt screen clears it (xterm 1049 semantics)
						for r := 0; r < p.rows; r++ {
							p.clearCells(r, 0, r, p.cols-1)
						}
					}
				} else {
					p.inAlt = false
				}
			}
		}
	case 's': // save cursor
		p.savedRow, p.savedCol = p.row, p.col
	case 'u': // restore cursor
		p.row, p.col = p.savedRow, p.savedCol
	default:
		// SGR ('m'), scrolling regions ('r'), insert/delete ('L','M','P','@'),
		// scroll ('S','T'), ...: consumed and ignored
	}
}

func (p *screenParser) clearCells(r0, c0, r1, c1 int) {
	if r0 < 0 || r0 >= p.rows {
		return
	}
	if r1 < 0 || r1 >= p.rows {
		r1 = p.rows - 1
	}
	if r0 == r1 {
		for c := c0; c >= 0 && c <= c1 && c < p.cols; c++ {
			p.buf[r0][c] = 0
		}
		return
	}
	// multi-row clear (only used by ED): clear the span row by row
	p.clearCells(r0, c0, r0, p.cols-1)
	for r := r0 + 1; r < r1; r++ {
		p.clearCells(r, 0, r, p.cols-1)
	}
	p.clearCells(r1, 0, r1, c1)
}

func (p *screenParser) put(r rune) {
	w := runeWidth(r)
	if w == 0 {
		return // combining marks / zero-width: not placed
	}
	if p.col+w > p.cols {
		p.wrap()
	}
	p.buf[p.row][p.col] = r
	if w == 2 && p.col+1 < p.cols {
		p.buf[p.row][p.col+1] = wideFill // second cell of a double-width rune
	}
	p.col += w
}

func (p *screenParser) wrap() {
	p.col = 0
	p.lineFeed()
}

func (p *screenParser) lineFeed() {
	p.row++
	if p.row >= p.rows {
		// scroll the screen up one line; the freed row must be a NEW buffer
		// (copying slice headers would alias the last two rows)
		copy(p.buf, p.buf[1:])
		p.buf[p.rows-1] = make([]rune, p.cols)
		p.row = p.rows - 1
	}
}

func (p *screenParser) visibleLines() []string {
	lines := make([]string, 0, p.rows)
	for r := 0; r < p.rows; r++ {
		// find the last non-empty cell so gaps inside a line render as spaces
		last := -1
		for c := p.cols - 1; c >= 0; c-- {
			if p.buf[r][c] != 0 {
				last = c
				break
			}
		}
		if last < 0 {
			lines = append(lines, "")
			continue
		}
		var sb strings.Builder
		for c := 0; c <= last; c++ {
			ch := p.buf[r][c]
			if ch == wideFill {
				continue // covered by the preceding double-width rune
			}
			if ch != 0 {
				sb.WriteRune(ch)
			} else {
				sb.WriteByte(' ')
			}
		}
		lines = append(lines, sb.String())
	}
	// trim trailing blank lines
	for len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	// keep the tail of the screen
	if len(lines) > MaxSnapshotLines {
		lines = lines[len(lines)-MaxSnapshotLines:]
	}
	return lines
}

func clampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// runeWidth is a compact terminal-cell width approximation:
//   - combining marks and zero-width chars: 0
//   - CJK / Hangul / Kana / fullwidth forms / common emoji: 2
//   - everything else: 1
//
// It is not a full wcwidth implementation; it only needs to keep column
// alignment of the snapshot close enough for text recognition.
func runeWidth(r rune) int {
	if r == 0 {
		return 0
	}
	if r < 0x20 {
		return 0
	}
	if r >= 0x7f && r < 0xa0 {
		return 0 // DEL / C1 control
	}
	if unicode.In(r, unicode.Mn, unicode.Me) {
		return 0
	}
	switch r {
	case 0x200B, 0x200C, 0x200D, 0x200E, 0x200F, 0xFEFF:
		return 0
	}
	if isWideRune(r) {
		return 2
	}
	return 1
}

func isWideRune(r rune) bool {
	switch {
	case r >= 0x1100 && r <= 0x115F: // Hangul Jamo
		return true
	case r == 0x2329 || r == 0x232A:
		return true
	case r >= 0x2E80 && r <= 0x303E: // CJK radicals, Kangxi, CJK symbols
		return true
	case r >= 0x3041 && r <= 0x33FF: // Kana, CJK compatibility
		return true
	case r >= 0x3400 && r <= 0x4DBF: // CJK ext A
		return true
	case r >= 0x4E00 && r <= 0x9FFF: // CJK unified
		return true
	case r >= 0xA000 && r <= 0xA4CF: // Yi
		return true
	case r >= 0xAC00 && r <= 0xD7A3: // Hangul syllables
		return true
	case r >= 0xF900 && r <= 0xFAFF: // CJK compatibility ideographs
		return true
	case r >= 0xFE10 && r <= 0xFE19:
		return true
	case r >= 0xFE30 && r <= 0xFE6F:
		return true
	case r >= 0xFF00 && r <= 0xFF60: // fullwidth forms
		return true
	case r >= 0xFFE0 && r <= 0xFFE6:
		return true
	case r >= 0x1F300 && r <= 0x1FAFF: // emoji blocks
		return true
	case r >= 0x20000 && r <= 0x3FFFD: // CJK ext B+
		return true
	}
	return false
}
