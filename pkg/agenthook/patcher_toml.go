// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"strings"
)

// patcher_toml.go owns the TOML side of the host-config patcher.
//
// Two distinct operations live here on purpose:
//
//  1. The codex `[features] hooks = true` flip (moved verbatim from
//     hookinstall.go) — a single key inside the top-level [features] table,
//     never touching [profiles.*.features] and dropping the deprecated
//     codex_hooks key.
//  2. The generic marker-fenced block (`# SNORKELING_AGENT_STATUS_BEGIN` …
//     `# SNORKELING_AGENT_STATUS_END`). Anything the engine appends to a TOML
//     host config beyond the feature flag lives only inside that fence, so an
//     uninstall removes exactly our lines and nothing else.

const (
	TOMLFenceBegin = "# SNORKELING_AGENT_STATUS_BEGIN"
	TOMLFenceEnd   = "# SNORKELING_AGENT_STATUS_END"
)

// CodexConfigHooksEnabled reports whether the top-level [features] table has
// hooks = true.
func CodexConfigHooksEnabled(path string) bool {
	content, err := ReadOptionalFile(path)
	if err != nil {
		return false
	}
	return codexConfigContentHooksEnabled(content)
}

// CodexConfigContentHooksEnabled is the pure content form (dry-run diff uses it).
func CodexConfigContentHooksEnabled(content string) bool {
	return codexConfigContentHooksEnabled(content)
}

func codexConfigContentHooksEnabled(content string) bool {
	inTopLevelFeatures := false
	for _, line := range strings.Split(content, "\n") {
		if header, ok := tomlTableHeader(line); ok {
			inTopLevelFeatures = header == "[features]"
			continue
		}
		if !inTopLevelFeatures || !isTOMLKey(line, "hooks") {
			continue
		}
		value := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(line), "hooks"))
		value = strings.TrimSpace(strings.TrimPrefix(value, "="))
		// N-1231-agenthook-toml-header-comment: TOML 允许值后行尾注释
		// （hooks = true # note）——剥注释后再比对，否则误判 disabled。
		if idx := strings.Index(value, "#"); idx >= 0 {
			value = strings.TrimSpace(value[:idx])
		}
		return strings.EqualFold(value, "true")
	}
	return false
}

// BuildCodexConfigWithHooks enables hooks in the top-level [features] table,
// replacing the deprecated codex_hooks key. Pure function on content.
func BuildCodexConfigWithHooks(content string) string {
	lines := strings.Split(strings.TrimSuffix(content, "\n"), "\n")
	if content == "" {
		lines = nil
	}
	trailingNewline := strings.HasSuffix(content, "\n")
	inTopLevelFeatures := false
	featuresHeaderIndex := -1
	hooksIndex := -1
	var deprecatedIndexes []int
	for idx, line := range lines {
		if header, ok := tomlTableHeader(line); ok {
			inTopLevelFeatures = header == "[features]"
			if inTopLevelFeatures && featuresHeaderIndex == -1 {
				featuresHeaderIndex = idx
			}
			continue
		}
		if !inTopLevelFeatures {
			continue
		}
		if isTOMLKey(line, "codex_hooks") {
			deprecatedIndexes = append(deprecatedIndexes, idx)
		} else if isTOMLKey(line, "hooks") {
			hooksIndex = idx
		}
	}
	if hooksIndex >= 0 {
		lines[hooksIndex] = "hooks = true"
	}
	for idx := len(deprecatedIndexes) - 1; idx >= 0; idx-- {
		removeIdx := deprecatedIndexes[idx]
		lines = append(lines[:removeIdx], lines[removeIdx+1:]...)
	}
	if hooksIndex == -1 {
		if featuresHeaderIndex >= 0 {
			lines = append(lines[:featuresHeaderIndex+1], append([]string{"hooks = true"}, lines[featuresHeaderIndex+1:]...)...)
			return joinConfigLines(lines, trailingNewline)
		}
		result := strings.TrimRight(content, "\n")
		if result != "" {
			result += "\n\n"
		}
		return result + "[features]\nhooks = true\n"
	}
	return joinConfigLines(lines, trailingNewline)
}

func joinConfigLines(lines []string, trailingNewline bool) string {
	result := strings.Join(lines, "\n")
	if trailingNewline || result == "" {
		result += "\n"
	}
	return result
}

func tomlTableHeader(line string) (string, bool) {
	trimmed := strings.TrimSpace(line)
	if strings.HasPrefix(trimmed, "#") || !strings.HasPrefix(trimmed, "[") {
		return "", false
	}
	// N-1231-agenthook-toml-header-comment: TOML 合法表头允许尾注释
	// （[features] # note）与括号内空格（[ features ]）——归一为紧凑形式
	// （[features]）返回，并把 "]" 后的注释剥掉再判空，否则误判 disabled →
	// BuildCodexConfigWithHooks 走追加分支产出表重定义（非法 TOML）。
	// 裸键不允许 '#'，取首个 '#' 前的部分不会误伤表名。
	restIsEmpty := func(s string) bool {
		if idx := strings.Index(s, "#"); idx >= 0 {
			s = s[:idx]
		}
		return strings.TrimSpace(s) == ""
	}
	if strings.HasPrefix(trimmed, "[[") {
		end := strings.Index(trimmed, "]]")
		if end < 0 {
			return "", false
		}
		if !restIsEmpty(trimmed[end+2:]) {
			return "", false
		}
		return "[[" + strings.TrimSpace(trimmed[2:end]) + "]]", true
	}
	end := strings.Index(trimmed, "]")
	if end < 0 {
		return "", false
	}
	if !restIsEmpty(trimmed[end+1:]) {
		return "", false
	}
	return "[" + strings.TrimSpace(trimmed[1:end]) + "]", true
}

func isTOMLKey(line string, key string) bool {
	trimmed := strings.TrimSpace(line)
	if strings.HasPrefix(trimmed, "#") || !strings.HasPrefix(trimmed, key) {
		return false
	}
	return strings.HasPrefix(strings.TrimSpace(trimmed[len(key):]), "=")
}

// StripTOMLFencedBlock removes the marker-fenced Snorkeling block (plus the
// single blank separator line the injector inserts before it, when present).
// A file without a fence is returned unchanged, byte for byte.
func StripTOMLFencedBlock(content string) string {
	lines := strings.Split(content, "\n")
	start, end := findFence(lines)
	if start < 0 {
		return content
	}
	// Drop the blank line immediately above the fence (our own separator) so a
	// round trip leaves no stray trailing blank line.
	if start > 0 && strings.TrimSpace(lines[start-1]) == "" {
		start--
	}
	out := make([]string, 0, len(lines)-(end-start))
	out = append(out, lines[:start]...)
	out = append(out, lines[end+1:]...)
	return strings.Join(out, "\n")
}

// InjectTOMLFencedBlock inserts or replaces the marker-fenced block with body.
// The fence is appended at the end of the document after one blank separator.
// Empty body keeps any existing fence removed (equivalent to strip).
func InjectTOMLFencedBlock(content string, body string) string {
	stripped := StripTOMLFencedBlock(content)
	body = strings.TrimRight(body, "\n")
	if body == "" {
		return stripped
	}
	if stripped != "" && !strings.HasSuffix(stripped, "\n") {
		stripped += "\n"
	}
	block := TOMLFenceBegin + "\n" + body + "\n" + TOMLFenceEnd + "\n"
	if stripped == "" {
		return block
	}
	return stripped + "\n" + block
}

// HasTOMLFencedBlock reports whether content carries the Snorkeling fence.
func HasTOMLFencedBlock(content string) bool {
	lines := strings.Split(content, "\n")
	start, _ := findFence(lines)
	return start >= 0
}

func findFence(lines []string) (int, int) {
	start := -1
	for i, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == TOMLFenceBegin {
			start = i
			continue
		}
		if trimmed == TOMLFenceEnd && start >= 0 {
			return start, i
		}
	}
	return -1, -1
}

// DiffTOMLFile builds a HookFileDiff for a TOML host config. Pure: the caller
// supplies the current on-disk content and the target content.
func DiffTOMLFile(path string, before string, after string) HookFileDiff {
	return MakeFileDiff(path, before, after)
}

// DiffJSONFile builds a HookFileDiff for a JSON host config. Pure.
func DiffJSONFile(path string, before string, after string) HookFileDiff {
	return MakeFileDiff(path, before, after)
}

// WriteTOMLFileAtomically writes TOML content through a temp file + rename so
// a crash mid-write never truncates the user's config.
func WriteTOMLFileAtomically(path string, content string) error {
	return writeFileAtomic(path, []byte(content), 0o644)
}
