// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package mdblock gives structure-aware access to Markdown documents:
// split a file into top-level blocks, fingerprint each one so it can be
// referenced later, diff two versions at block granularity, and patch a
// single block by byte range without touching the rest of the file.
//
// The block model is intentionally pragmatic: it covers the constructs that
// matter for machine editing of real-world notes (frontmatter, fences,
// headings, thematic breaks, quotes, GFM tables, lists, paragraphs) and
// guarantees that every block records exact byte offsets into the original
// content, so a patch replaces only the target byte range and every other
// byte is preserved as-is.
package mdblock

import (
	"crypto/sha1"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
)

// fpAlphabet is the 32-character unambiguous alphabet used for block
// fingerprints: no 0/1/O/l/I, so a ref survives being read back by a human
// or re-typed by an agent.
const fpAlphabet = "23456789abcdefghijkmnpqrstuvwxyz"

// ComputeRev returns the revision string for a whole document: the first
// 6 bytes of SHA-1 as lowercase hex (12 characters). Two revisions are equal
// iff the bytes are equal, so a rev is a cheap optimistic-concurrency token.
func ComputeRev(data []byte) string {
	sum := sha1.Sum(data)
	return hex.EncodeToString(sum[:6])
}

// BlockFingerprint returns a 4-character fingerprint for one block, derived
// from the block kind plus its trimmed text. Two blocks with the same kind
// and the same text (ignoring surrounding whitespace) produce the same
// fingerprint, which is what lets a ref keep resolving after the block moved
// elsewhere in the document. 4 chars over a 32-char alphabet is 20 bits:
// collisions matter only within one document, and ResolveRef refuses
// non-unique matches instead of guessing.
func BlockFingerprint(kind BlockKind, rawText string) string {
	h := sha1.Sum([]byte(string(kind) + "\x00" + strings.TrimSpace(rawText)))
	var sb strings.Builder
	for _, b := range h[:4] {
		sb.WriteByte(fpAlphabet[b%32])
	}
	return sb.String()
}

// FormatRef renders a block reference as `#<index>~<fingerprint>`.
func FormatRef(index int, fp string) string {
	return fmt.Sprintf("#%d~%s", index, fp)
}

// ParseRef parses a block reference in either `#3~k7f2` or `3~k7f2` form.
// It validates the index (>= 1) and the fingerprint (exactly 4 characters
// from the fingerprint alphabet) and refuses anything else.
func ParseRef(ref string) (int, string, error) {
	s := strings.TrimSpace(ref)
	s = strings.TrimPrefix(s, "#")
	idx := strings.IndexByte(s, '~')
	if idx < 0 {
		return 0, "", fmt.Errorf("E_USAGE: invalid block ref %q: want #<index>~<fingerprint>", ref)
	}
	indexStr, fp := s[:idx], s[idx+1:]
	index, err := strconv.Atoi(indexStr)
	if err != nil || index < 1 {
		return 0, "", fmt.Errorf("E_USAGE: invalid block ref %q: bad index", ref)
	}
	if len(fp) != 4 {
		return 0, "", fmt.Errorf("E_USAGE: invalid block ref %q: fingerprint must be 4 characters", ref)
	}
	for i := 0; i < len(fp); i++ {
		if !strings.ContainsRune(fpAlphabet, rune(fp[i])) {
			return 0, "", fmt.Errorf("E_USAGE: invalid block ref %q: bad fingerprint character %q", ref, fp[i])
		}
	}
	return index, fp, nil
}
