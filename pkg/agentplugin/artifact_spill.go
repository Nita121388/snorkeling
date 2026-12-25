// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

// artifact_spill.go implements the ACP sidecar output-cap policy (design
// §4.3 tier-2 hardening): tool call output (session/update tool_start /
// tool_update / tool_end "detail") is capped at MaxInlineToolOutputBytes for
// the in-memory ChatEvent stream; anything larger is written verbatim to
// <baseDir>/plugin-artifacts/<safeToolCallID>.txt (0600, dir 0700) and the
// inline copy is replaced by a rune-safe head prefix plus a truncation notice
// pointing at the on-disk artifact.
//
// Invariants, enforced even when the disk write fails:
//   - len(inlineText) <= MaxInlineToolOutputBytes whenever text exceeds it,
//   - inlineText is always valid UTF-8 (truncation backs off to rune
//     boundaries instead of slicing mid-rune),
//   - the artifact file name is path-traversal sanitized (only
//     [a-zA-Z0-9._-] survive; leading/trailing dots are stripped so the name
//     can never be "." or ".."),
//   - files are written 0600 inside a 0700 directory.

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// MaxInlineToolOutputBytes is the hard cap on tool output carried inline in
// ChatEvents (16KiB). Larger outputs spill to disk.
const MaxInlineToolOutputBytes = 16 * 1024

// PluginArtifactsDirName is the spill directory under the wave data dir.
const PluginArtifactsDirName = "plugin-artifacts"

// sanitizeArtifactID reduces a tool call id to the safe file-name alphabet
// [a-zA-Z0-9._-]. Everything else (path separators most importantly) is
// dropped and surrounding dots are stripped, so the result can never escape
// the plugin-artifacts directory through traversal. It returns "" when
// nothing safe remains.
func sanitizeArtifactID(id string) string {
	var b strings.Builder
	b.Grow(len(id))
	for _, r := range id {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9':
			b.WriteRune(r)
		case r == '.', r == '_', r == '-':
			b.WriteRune(r)
		}
	}
	safe := strings.Trim(b.String(), ".")
	if safe == "" {
		return ""
	}
	// Bound the generated/sanitized name so pathological ids cannot create
	// absurdly long file names.
	const maxNameLen = 120
	if len(safe) > maxNameLen {
		safe = safe[:maxNameLen]
	}
	return safe
}

// fallbackArtifactID derives a safe id for tool calls whose id is empty or
// fully unsafe: time-ordered plus a short hash of the payload so two distinct
// oversized outputs from an id-less sidecar do not overwrite each other
// within the same nanosecond.
func fallbackArtifactID(text string) string {
	sum := sha256.Sum256([]byte(text))
	return fmt.Sprintf("tool-%d-%s", time.Now().UnixNano(), hex.EncodeToString(sum[:4]))
}

// truncateUTF8 returns the longest prefix of s that is at most maxBytes long
// and never splits a UTF-8 rune.
func truncateUTF8(s string, maxBytes int) string {
	if maxBytes <= 0 {
		return ""
	}
	if len(s) <= maxBytes {
		return s
	}
	i := maxBytes
	for i > 0 && !utf8.RuneStart(s[i]) {
		i--
	}
	return s[:i]
}

// writeToolArtifact persists text to <baseDir>/plugin-artifacts/<safeID>.txt
// (0600 file inside a 0700 directory) and returns the absolute artifact path.
func writeToolArtifact(baseDir, safeID, text string) (string, error) {
	if strings.TrimSpace(baseDir) == "" {
		baseDir = wavebase.GetWaveDataDir()
	}
	if baseDir == "" {
		return "", fmt.Errorf("no wave data dir available for plugin artifacts")
	}
	dir := filepath.Join(baseDir, PluginArtifactsDirName)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return "", fmt.Errorf("create %s: %w", dir, err)
	}
	path := filepath.Join(dir, safeID+".txt")
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0600)
	if err != nil {
		return "", fmt.Errorf("open %s: %w", path, err)
	}
	if _, err := f.WriteString(text); err != nil {
		f.Close()
		return "", fmt.Errorf("write %s: %w", path, err)
	}
	if err := f.Close(); err != nil {
		return "", fmt.Errorf("close %s: %w", path, err)
	}
	return path, nil
}

// SpillToolOutput caps one tool output for the inline ChatEvent stream. Text
// at or under MaxInlineToolOutputBytes passes through untouched. Larger
// output is spilled verbatim to <baseDir>/plugin-artifacts/<safeID>.txt and
// the returned inlineText is a rune-safe head prefix (<= the cap, always
// valid UTF-8) followed by a notice naming the artifact (or the spill
// failure — a failed disk write never lifts the inline cap).
func SpillToolOutput(baseDir, toolCallID, text string) (inlineText string, artifactPath string, spilled bool) {
	if len(text) <= MaxInlineToolOutputBytes {
		return text, "", false
	}
	safeID := sanitizeArtifactID(toolCallID)
	if safeID == "" {
		safeID = fallbackArtifactID(text)
	}
	var notice string
	path, err := writeToolArtifact(baseDir, safeID, text)
	if err != nil {
		notice = fmt.Sprintf("\n... [truncated: full output (%d bytes) spill failed: %v]", len(text), err)
	} else {
		artifactPath = path
		notice = fmt.Sprintf("\n... [truncated: full output (%d bytes) saved to %s]", len(text), path)
	}
	budget := MaxInlineToolOutputBytes - len(notice)
	var head string
	if budget > 0 {
		head = truncateUTF8(text, budget)
	}
	inline := head + notice
	if len(inline) > MaxInlineToolOutputBytes {
		// Only reachable when the notice itself outgrows the cap (absurdly
		// long artifact paths / error text); the cap is never lifted.
		inline = truncateUTF8(inline, MaxInlineToolOutputBytes)
	}
	return inline, artifactPath, true
}
