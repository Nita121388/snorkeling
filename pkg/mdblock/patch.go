// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package mdblock

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// Sentinel errors returned by the patch pipeline. Callers match with
// errors.Is; each name is also the human-readable code printed by the CLI.
var (
	// ErrStaleRef: the ref no longer resolves (no block, or the fingerprint
	// is ambiguous because the same block content appears twice).
	ErrStaleRef = errors.New("E_STALE_REF")
	// ErrConflict: the document on disk does not match ExpectedRev.
	ErrConflict = errors.New("E_CONFLICT")
	// ErrUsage: the patch request itself is malformed (bad op, missing
	// payload, missing rev, unparseable ref).
	ErrUsage = errors.New("E_USAGE")
)

// PatchOp selects what a patch does to the target block.
type PatchOp string

const (
	OpReplace      PatchOp = "replace"
	OpInsertAfter  PatchOp = "insert-after"
	OpInsertBefore PatchOp = "insert-before"
	OpDelete       PatchOp = "delete"
)

// PatchRequest describes one block-level edit.
//
// Ref is a block reference (`#<index>~<fp>`); ExpectedRev is the revision
// the caller last saw (from outline/read), required for every op so two
// agents cannot clobber each other. NewText carries the replacement or
// inserted content (required for replace/insert ops); its line endings are
// normalized to the document's own (CRLF stays CRLF).
type PatchRequest struct {
	Ref         string
	Op          PatchOp
	NewText     string
	ExpectedRev string
	DryRun      bool
}

// PatchResult reports what a patch did (or, on DryRun, would do).
type PatchResult struct {
	OldRev  string        `json:"oldRev"`
	Rev     string        `json:"rev"`
	Drifted bool          `json:"drifted"`
	Changes []BlockChange `json:"changes"`
	DryRun  bool          `json:"dryRun"`
}

// ResolveRef resolves a block reference against a parsed document.
//
// Returns (block, drifted=false, nil) when the index and fingerprint both
// match; (block, drifted=true, nil) when the fingerprint matches exactly
// one block that is now at a different position (the block moved); and
// ErrStaleRef when nothing resolves — including the ambiguous case where
// the same fingerprint appears more than once anywhere in the document.
func ResolveRef(blocks []Block, ref string) (Block, bool, error) {
	index, fp, err := ParseRef(ref)
	if err != nil {
		return Block{}, false, err
	}
	if index >= 1 && index <= len(blocks) && blocks[index-1].Fingerprint == fp {
		return blocks[index-1], false, nil
	}
	var candidate Block
	found := 0
	for _, b := range blocks {
		if b.Fingerprint == fp {
			candidate = b
			found++
		}
	}
	if found == 1 {
		return candidate, true, nil
	}
	return Block{}, false, fmt.Errorf("%w: ref %q does not resolve uniquely in this document (matches: %d)", ErrStaleRef, ref, found)
}

// applyPatch is the shared core of PatchBytes/PatchFile: it validates the
// request, resolves the ref, and returns the new document bytes plus the
// result. It never touches the filesystem.
func applyPatch(orig []byte, req PatchRequest) ([]byte, PatchResult, error) {
	switch req.Op {
	case OpReplace, OpInsertAfter, OpInsertBefore, OpDelete:
	default:
		return nil, PatchResult{}, fmt.Errorf("%w: unknown patch op %q", ErrUsage, req.Op)
	}
	if req.Ref == "" {
		return nil, PatchResult{}, fmt.Errorf("%w: missing --ref", ErrUsage)
	}
	if req.ExpectedRev == "" {
		return nil, PatchResult{}, fmt.Errorf("%w: missing expected rev", ErrUsage)
	}
	oldRev := ComputeRev(orig)
	if req.ExpectedRev != oldRev {
		return nil, PatchResult{}, fmt.Errorf("%w: document rev is %s, expected %s", ErrConflict, oldRev, req.ExpectedRev)
	}
	if req.Op != OpDelete && strings.TrimSpace(req.NewText) == "" {
		return nil, PatchResult{}, fmt.Errorf("%w: %s requires non-empty new text", ErrUsage, req.Op)
	}

	blocks := ParseBlocks(orig)
	block, drifted, err := ResolveRef(blocks, req.Ref)
	if err != nil {
		return nil, PatchResult{}, err
	}

	eol := detectEOL(orig)
	newText := normalizeEOL(req.NewText, eol)
	// Whether the block's last line ended with an EOL (it does not when the
	// block is the file's last block and the file has no trailing newline).
	blockHasEOL := block.EndByte < len(orig) || strings.HasSuffix(block.Raw, "\n")

	var out []byte
	switch req.Op {
	case OpReplace:
		body := stripTrailingEOLs(newText, eol)
		if blockHasEOL {
			body += eol
		}
		out = concat3(orig[:block.StartByte], []byte(body), orig[block.EndByte:])
	case OpInsertBefore:
		// New block first, then one blank line, then the target. The blank
		// line is added explicitly so separation does not depend on which
		// side owns the (unowned) separator lines.
		out = concat3(orig[:block.StartByte], []byte(ensureEOL(newText, eol)+eol), orig[block.StartByte:])
	case OpInsertAfter:
		// One blank line, then the new block; the target's own EOL first when
		// it is missing (a block at EOF without a trailing newline).
		prefix := orig[:block.EndByte]
		sep := ""
		if len(prefix) == 0 || prefix[len(prefix)-1] != '\n' {
			sep = eol
		}
		out = concat3(prefix, []byte(sep+eol+ensureEOL(newText, eol)), orig[block.EndByte:])
	case OpDelete:
		// The block's own bytes plus the blank lines that immediately follow
		// it, so deleting a block between two blank-separated neighbours does
		// not leave a doubled blank line.
		end := extendPastBlankLines(orig, block.EndByte)
		out = concat3(orig[:block.StartByte], nil, orig[end:])
	}

	result := PatchResult{
		OldRev:  oldRev,
		Rev:     ComputeRev(out),
		Drifted: drifted,
		Changes: DiffBlocks(blocks, ParseBlocks(out)),
		DryRun:  req.DryRun,
	}
	return out, result, nil
}

// PatchBytes applies a patch to an in-memory document and returns the diff
// result. The new document bytes are NOT returned (the caller already owns
// orig; use PatchFile when the goal is to write). Untouched bytes are
// preserved exactly: only the target block's byte range is rewritten.
func PatchBytes(orig []byte, req PatchRequest) (PatchResult, error) {
	_, res, err := applyPatch(orig, req)
	return res, err
}

// PatchFile applies a patch to a document on disk.
//
// DryRun=true computes and returns the preview without writing. Otherwise it
// re-checks the document's rev on disk a second time (right before writing),
// then writes via a temp file + rename in the target's directory so the
// write is atomic. The file's mode is preserved.
func PatchFile(path string, req PatchRequest) (PatchResult, error) {
	orig, err := os.ReadFile(path)
	if err != nil {
		return PatchResult{}, fmt.Errorf("E_USAGE: reading %s: %w", path, err)
	}
	if req.DryRun {
		return applyPatchDry(orig, req)
	}
	out, res, err := applyPatch(orig, req)
	if err != nil {
		return res, err
	}
	// Second check: re-read from disk to make sure the file did not change
	// between the first read and the write.
	fresh, err := os.ReadFile(path)
	if err != nil {
		return res, fmt.Errorf("E_CONFLICT: re-reading %s: %w", path, err)
	}
	if ComputeRev(fresh) != req.ExpectedRev {
		return res, fmt.Errorf("%w: %s changed on disk while the patch was being computed", ErrConflict, path)
	}
	info, err := os.Stat(path)
	mode := os.FileMode(0644)
	if err == nil {
		mode = info.Mode().Perm()
	}
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, ".mdblock-patch-*")
	if err != nil {
		return res, fmt.Errorf("E_USAGE: creating temp file in %s: %w", dir, err)
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName) // no-op after a successful rename
	if _, err := tmp.Write(out); err != nil {
		tmp.Close()
		return res, fmt.Errorf("E_USAGE: writing temp file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return res, fmt.Errorf("E_USAGE: closing temp file: %w", err)
	}
	if err := os.Chmod(tmpName, mode); err != nil {
		return res, fmt.Errorf("E_USAGE: chmod temp file: %w", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return res, fmt.Errorf("E_USAGE: renaming %s onto %s: %w", tmpName, path, err)
	}
	return res, nil
}

// applyPatchDry runs applyPatch with DryRun forced true (the result's
// DryRun field reflects the request).
func applyPatchDry(orig []byte, req PatchRequest) (PatchResult, error) {
	req.DryRun = true
	_, res, err := applyPatch(orig, req)
	return res, err
}

func concat3(a, b, c []byte) []byte {
	out := make([]byte, 0, len(a)+len(b)+len(c))
	out = append(out, a...)
	out = append(out, b...)
	out = append(out, c...)
	return out
}

// detectEOL returns the document's dominant line ending: CRLF when the
// content contains at least one \r\n, otherwise LF.
func detectEOL(data []byte) string {
	if strings.Contains(string(data), "\r\n") {
		return "\r\n"
	}
	return "\n"
}

// normalizeEOL converts text to the document's line ending.
func normalizeEOL(text, eol string) string {
	// Collapse CRLF to LF first so a CRLF payload into an LF document also
	// normalizes, then expand LF to the document's EOL.
	s := strings.ReplaceAll(text, "\r\n", "\n")
	if eol == "\r\n" {
		s = strings.ReplaceAll(s, "\n", "\r\n")
	}
	return s
}

// extendPastBlankLines advances a byte offset past every blank line it
// lands on (a blank line is empty or whitespace-only). It stops at the
// first non-blank line or at EOF.
func extendPastBlankLines(data []byte, off int) int {
	n := len(data)
	for off < n {
		lineEnd := off
		for lineEnd < n && data[lineEnd] != '\n' {
			lineEnd++
		}
		if lineEnd < n {
			lineEnd++ // include the EOL
		}
		if !isBlankLineBytes(data[off:lineEnd]) {
			return off
		}
		off = lineEnd
	}
	return off
}

// isBlankLineBytes reports whether a slice (EOL included) is blank.
func isBlankLineBytes(b []byte) bool {
	for _, c := range b {
		if c != '\n' && c != '\r' && c != ' ' && c != '\t' {
			return false
		}
	}
	return true
}

// ensureEOL makes block content end with exactly one EOL.
func ensureEOL(text, eol string) string {
	return stripTrailingEOLs(text, eol) + eol
}

// stripTrailingEOLs removes every trailing EOL (either the document's EOL
// or a stray \r/\n) so content can be re-terminated cleanly.
func stripTrailingEOLs(text, eol string) string {
	for {
		if eol != "" && strings.HasSuffix(text, eol) {
			text = text[:len(text)-len(eol)]
			continue
		}
		if strings.HasSuffix(text, "\n") || strings.HasSuffix(text, "\r") {
			text = text[:len(text)-1]
			continue
		}
		return text
	}
}
