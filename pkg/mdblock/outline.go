// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package mdblock

import (
	"strings"
)

// BlockKind identifies the type of a top-level block.
type BlockKind string

const (
	BlockFrontmatter   BlockKind = "frontmatter"
	BlockCode          BlockKind = "code"
	BlockHeading       BlockKind = "heading"
	BlockThematicBreak BlockKind = "thematic-break"
	BlockQuote         BlockKind = "quote"
	BlockTable         BlockKind = "table"
	BlockList          BlockKind = "list"
	BlockParagraph     BlockKind = "paragraph"
)

// Block is one top-level Markdown block with exact positions.
//
// StartByte/EndByte delimit the block's own lines, including the trailing
// newline of its last line (when the file has one there). Blank separator
// lines between blocks belong to no block, which is what lets a patch
// replace or delete a block without eating the spacing around it.
type Block struct {
	Index       int       `json:"index"`
	Kind        BlockKind `json:"kind"`
	Level       int       `json:"level,omitempty"`
	StartByte   int       `json:"startByte"`
	EndByte     int       `json:"endByte"`
	StartLine   int       `json:"startLine"`
	EndLine     int       `json:"endLine"`
	Raw         string    `json:"raw"`
	Preview     string    `json:"preview"`
	Fingerprint string    `json:"fingerprint"`
	Ref         string    `json:"ref"`
}

// previewMaxRunes caps the preview at 80 runes.
const previewMaxRunes = 80

// line is one physical line of the document, without its EOL.
type line struct {
	start    int // byte offset of first character
	end      int // byte offset just past the last character (before EOL)
	eolLen   int // 0 (EOF), 1 (\n), or 2 (\r\n)
	number   int // 1-based line number
	blank    bool
	content  string // document[start:end]
	fullLen  int    // end - start + eolLen
	indented bool   // starts with a space or tab
}

type linesSlice struct {
	lines   []line
	content []byte
}

func splitLines(content []byte) linesSlice {
	var ls linesSlice
	ls.content = content
	n := len(content)
	i := 0
	num := 0
	for i < n {
		start := i
		j := i
		for j < n && content[j] != '\n' {
			j++
		}
		eolLen := 0
		if j < n {
			eolLen = 1
			if j > start && content[j-1] == '\r' {
				eolLen = 2
			}
		}
		num++
		l := line{
			start:  start,
			end:    j + 1 - eolLen, // if eolLen>0, exclude \r too
			eolLen: eolLen,
			number: num,
		}
		if eolLen == 0 {
			l.end = j
		}
		l.content = string(content[l.start:l.end])
		l.fullLen = (l.end - l.start) + eolLen
		l.blank = strings.TrimSpace(l.content) == ""
		l.indented = len(l.content) > 0 && (l.content[0] == ' ' || l.content[0] == '\t')
		ls.lines = append(ls.lines, l)
		i = l.end + eolLen
	}
	return ls
}

// hasTrailingEOL reports whether the line's EOL was part of the content.
func (l line) hasTrailingEOL() bool { return l.eolLen > 0 }

func indentWidth(s string) int {
	w := 0
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case ' ':
			w++
		case '\t':
			w += 4
		default:
			return w
		}
	}
	return w
}

// isATXHeading returns (level, true) when the line is an ATX heading.
func isATXHeading(s string) (int, bool) {
	trimmed := strings.TrimLeft(s, " ")
	hashes := 0
	for hashes < len(trimmed) && trimmed[hashes] == '#' {
		hashes++
	}
	if hashes < 1 || hashes > 6 {
		return 0, false
	}
	rest := trimmed[hashes:]
	if rest == "" || rest[0] == ' ' || rest[0] == '\t' {
		return hashes, true
	}
	return 0, false
}

// isThematicBreak reports whether the line is a `---`/`***`/`___` rule.
func isThematicBreak(s string) bool {
	stripped := strings.Map(func(r rune) rune {
		if r == ' ' || r == '\t' {
			return -1
		}
		return r
	}, s)
	if len(stripped) < 3 {
		return false
	}
	c := stripped[0]
	if c != '-' && c != '*' && c != '_' {
		return false
	}
	for i := 0; i < len(stripped); i++ {
		if stripped[i] != c {
			return false
		}
	}
	return true
}

// fenceInfo returns (char, length, ok) when the line opens a fenced code
// block (also matches a closing fence; callers check context).
func fenceInfo(s string) (byte, int, bool) {
	trimmed := strings.TrimLeft(s, " ")
	if len(trimmed) < 3 {
		return 0, 0, false
	}
	c := trimmed[0]
	if c != '`' && c != '~' {
		return 0, 0, false
	}
	n := 0
	for n < len(trimmed) && trimmed[n] == c {
		n++
	}
	if n < 3 {
		return 0, 0, false
	}
	// An opening fence may carry an info string (except backticks inside a
	// backtick fence); a bare run of the char with nothing after is a valid
	// opening or closing fence.
	rest := trimmed[n:]
	if c == '`' && strings.ContainsRune(rest, '`') {
		return 0, 0, false
	}
	return c, n, true
}

// isBlockQuoteLine reports whether the line carries a `>` marker.
func isBlockQuoteLine(s string) bool {
	trimmed := strings.TrimLeft(s, " ")
	return strings.HasPrefix(trimmed, ">")
}

// isTableDelimiterRow reports whether the line looks like a GFM table
// delimiter row: only `:`, `-`, `|` and whitespace, at least one `-`.
func isTableDelimiterRow(s string) bool {
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return false
	}
	hasDash := false
	for i := 0; i < len(trimmed); i++ {
		switch trimmed[i] {
		case '-':
			hasDash = true
		case ':', '|', ' ', '\t':
		default:
			return false
		}
	}
	return hasDash
}

// isListItem returns true when the line starts an ordered or unordered list
// item at indent < 4.
func isListItem(s string) bool {
	if indentWidth(s) >= 4 {
		return false
	}
	trimmed := strings.TrimLeft(s, " \t")
	if len(trimmed) == 0 {
		return false
	}
	if trimmed[0] == '-' || trimmed[0] == '*' || trimmed[0] == '+' {
		rest := trimmed[1:]
		return rest != "" && (rest[0] == ' ' || rest[0] == '\t')
	}
	digits := 0
	for digits < len(trimmed) && trimmed[digits] >= '0' && trimmed[digits] <= '9' {
		digits++
	}
	if digits == 0 || digits > 9 {
		return false
	}
	if digits >= len(trimmed) {
		return false
	}
	if trimmed[digits] != '.' && trimmed[digits] != ')' {
		return false
	}
	rest := trimmed[digits+1:]
	return rest != "" && (rest[0] == ' ' || rest[0] == '\t')
}

// startsOtherBlock reports whether a non-blank line would interrupt a
// paragraph (i.e. it opens a construct that is not plain paragraph text).
func startsOtherBlock(s string) bool {
	if _, ok := isATXHeading(s); ok {
		return true
	}
	if isThematicBreak(s) {
		return true
	}
	if _, _, ok := fenceInfo(s); ok {
		return true
	}
	if isBlockQuoteLine(s) {
		return true
	}
	if isListItem(s) {
		return true
	}
	return false
}

// ParseBlocks splits content into top-level blocks, in document order.
//
// Rules (pragmatic CommonMark/GFM subset, tuned for machine editing of real
// notes rather than spec compliance):
//   - YAML frontmatter: only at byte 0, from `---` to the next `---` line.
//   - Fenced code: ``` or ~~~ with >= 3 markers; blank lines inside the
//     fence do not end the block; runs to the matching closing fence or EOF.
//   - ATX headings, thematic breaks, blockquotes, GFM tables (header row
//     containing `|` followed by a delimiter row), lists (items plus
//     indented continuation lines), and paragraphs for everything else.
//   - Blank lines between blocks belong to no block.
//
// Every block records exact byte offsets; slicing the original content with
// them reproduces Raw byte for byte.
func ParseBlocks(content []byte) []Block {
	ls := splitLines(content)
	var blocks []Block
	makeBlock := func(kind BlockKind, from, to int) Block {
		b := Block{
			Kind: kind,
		}
		b.StartByte = ls.lines[from].start
		last := ls.lines[to]
		b.EndByte = last.end + last.eolLen
		b.StartLine = ls.lines[from].number
		b.EndLine = last.number
		b.Raw = string(content[b.StartByte:b.EndByte])
		b.Preview = previewOf(b.Raw)
		b.Fingerprint = BlockFingerprint(kind, b.Raw)
		b.Index = len(blocks) + 1
		b.Ref = FormatRef(b.Index, b.Fingerprint)
		if kind == BlockHeading {
			lv, _ := isATXHeading(ls.lines[from].content)
			b.Level = lv
		}
		return b
	}
	appendBlock := func(kind BlockKind, from, to int) {
		blocks = append(blocks, makeBlock(kind, from, to))
	}

	n := len(ls.lines)
	i := 0
	// Frontmatter: only if the very first line of the file is `---`.
	if n > 0 && strings.TrimSpace(ls.lines[0].content) == "---" {
		closeIdx := -1
		for j := 1; j < n; j++ {
			if strings.TrimSpace(ls.lines[j].content) == "---" {
				closeIdx = j
				break
			}
		}
		if closeIdx > 0 {
			appendBlock(BlockFrontmatter, 0, closeIdx)
			i = closeIdx + 1
		}
	}
	for i < n {
		if ls.lines[i].blank {
			i++
			continue
		}
		cur := ls.lines[i].content

		// Fenced code block
		if fc, flen, ok := fenceInfo(cur); ok {
			j := i + 1
			for j < n {
				cc, clen, ok := fenceInfo(ls.lines[j].content)
				if ok && cc == fc && clen >= flen && strings.TrimSpace(strings.TrimLeft(ls.lines[j].content, " \t")[clen:]) == "" {
					break
				}
				j++
			}
			end := j
			if end >= n {
				end = n - 1
			}
			appendBlock(BlockCode, i, end)
			i = end + 1
			continue
		}

		// ATX heading
		if lv, ok := isATXHeading(cur); ok {
			_ = lv
			appendBlock(BlockHeading, i, i)
			i++
			continue
		}

		// Thematic break
		if isThematicBreak(cur) {
			appendBlock(BlockThematicBreak, i, i)
			i++
			continue
		}

		// GFM table: current line has a pipe, next line is a delimiter row.
		if strings.ContainsRune(cur, '|') && i+1 < n && isTableDelimiterRow(ls.lines[i+1].content) {
			j := i + 2
			for j < n && !ls.lines[j].blank {
				j++
			}
			appendBlock(BlockTable, i, j-1)
			i = j
			continue
		}

		// Blockquote: consecutive `>` lines.
		if isBlockQuoteLine(cur) {
			j := i + 1
			for j < n && isBlockQuoteLine(ls.lines[j].content) {
				j++
			}
			appendBlock(BlockQuote, i, j-1)
			i = j
			continue
		}

		// List: items plus indented/lazy continuations.
		if isListItem(cur) {
			j := i + 1
			for j < n {
				l := ls.lines[j]
				if l.blank {
					// A blank line continues the list only when it is
					// followed by an indented line or another item.
					k := j + 1
					for k < n && ls.lines[k].blank {
						k++
					}
					if k < n && (ls.lines[k].indented || isListItem(ls.lines[k].content)) {
						j = k
						continue
					}
					break
				}
				// A new construct at indent 0 ends the list (but another
				// list item at the same level continues it).
				if !l.indented && startsOtherBlock(l.content) && !isListItem(l.content) {
					break
				}
				j++
			}
			appendBlock(BlockList, i, j-1)
			i = j
			continue
		}

		// Paragraph: consecutive non-blank lines that do not start another
		// block construct (table starts count too, checked below).
		j := i + 1
		for j < n && !ls.lines[j].blank && !startsOtherBlock(ls.lines[j].content) {
			c := ls.lines[j].content
			if strings.ContainsRune(c, '|') && j+1 < n && isTableDelimiterRow(ls.lines[j+1].content) {
				break
			}
			j++
		}
		appendBlock(BlockParagraph, i, j-1)
		i = j
	}
	return blocks
}

// previewOf extracts the first non-empty line of a raw block, trimmed and
// capped at 80 runes.
func previewOf(raw string) string {
	for _, ln := range strings.Split(raw, "\n") {
		ln = strings.TrimRight(strings.TrimSpace(ln), "\r")
		if ln == "" {
			continue
		}
		r := []rune(ln)
		if len(r) > previewMaxRunes {
			r = r[:previewMaxRunes]
		}
		return string(r)
	}
	return ""
}
