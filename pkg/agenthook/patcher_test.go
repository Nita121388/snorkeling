// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"strings"
	"testing"
)

func TestTOMLFencedBlockRoundTrip(t *testing.T) {
	original := "model = \"gpt-5\"\n\n[features]\nother = true\n"
	body := "# snorkeling managed settings\nhooks = true"

	withBlock := InjectTOMLFencedBlock(original, body)
	if !HasTOMLFencedBlock(withBlock) {
		t.Fatalf("fence missing after inject:\n%s", withBlock)
	}
	// The user's own lines must survive untouched.
	if !strings.Contains(withBlock, "model = \"gpt-5\"") || !strings.Contains(withBlock, "other = true") {
		t.Fatalf("inject clobbered user content:\n%s", withBlock)
	}
	// Replace the fence in place.
	replaced := InjectTOMLFencedBlock(withBlock, "# second body\nhooks = true")
	if strings.Count(replaced, TOMLFenceBegin) != 1 {
		t.Fatalf("inject must replace, not append, the fence:\n%s", replaced)
	}
	// Stripping the fence must return the original bytes exactly.
	stripped := StripTOMLFencedBlock(replaced)
	if stripped != original {
		t.Fatalf("strip not byte-equal:\n--- want\n%q\n--- got\n%q", original, stripped)
	}
}

func TestStripTOMLNoFenceUnchanged(t *testing.T) {
	content := "model = \"gpt-5\"\n[features]\nhooks = true\n"
	if got := StripTOMLFencedBlock(content); got != content {
		t.Fatalf("strip without fence changed the file:\n%q", got)
	}
}

func TestUnifiedDiffBasics(t *testing.T) {
	if got := UnifiedDiff("a\nb\nc\n", "a\nb\nc\n", "x.toml"); got != "" {
		t.Fatalf("identical content must render empty diff, got %q", got)
	}
	before := "line1\nline2\nline3\n"
	after := "line1\nline2-changed\nline3\n"
	got := UnifiedDiff(before, after, "config.toml")
	if !strings.Contains(got, "--- config.toml") || !strings.Contains(got, "+++ config.toml") {
		t.Fatalf("diff must carry file headers:\n%s", got)
	}
	if !strings.Contains(got, "@@ -1,3 +1,3 @@") {
		t.Fatalf("diff hunk header wrong:\n%s", got)
	}
	if !strings.Contains(got, "-line2\n") || !strings.Contains(got, "+line2-changed\n") {
		t.Fatalf("diff body wrong:\n%s", got)
	}
}

func TestUnifiedDiffInsertAndDelete(t *testing.T) {
	got := UnifiedDiff("a\nb\n", "a\nb\nc\n", "f")
	if !strings.Contains(got, "+c") {
		t.Fatalf("insertion diff wrong:\n%s", got)
	}
	got = UnifiedDiff("a\nb\nc\n", "a\nb\n", "f")
	if !strings.Contains(got, "-c") {
		t.Fatalf("deletion diff wrong:\n%s", got)
	}
	if strings.Contains(got, "\n+c") || strings.Contains(got, "\n+c\n") {
		t.Fatalf("unexpected add in deletion-only diff:\n%s", got)
	}
}

func TestBuildCodexConfigWithHooksPure(t *testing.T) {
	config := "profile = \"work\"\n\n[profiles.work.features]\nhooks = false\ncodex_hooks = false\n\n[features]\ncodex_hooks = true\nother = true\n"
	updated := BuildCodexConfigWithHooks(config)
	if !strings.Contains(updated, "[profiles.work.features]\nhooks = false\ncodex_hooks = false") {
		t.Fatalf("profile features should be unchanged:\n%s", updated)
	}
	if !strings.Contains(updated, "[features]\nhooks = true\nother = true") {
		t.Fatalf("top-level features should enable hooks and remove codex_hooks:\n%s", updated)
	}
	if !CodexConfigContentHooksEnabled(updated) {
		t.Fatalf("updated config must report hooks enabled:\n%s", updated)
	}
	if CodexConfigContentHooksEnabled(config) {
		t.Fatalf("legacy codex_hooks config must not count as enabled:\n%s", config)
	}
}

func TestStripManagedHooksKeepsForeignEntries(t *testing.T) {
	doc := map[string]any{
		"model": "opus",
		"hooks": map[string]any{
			"Stop": []any{
				map[string]any{
					"hooks": []any{
						map[string]any{"type": "command", "command": "echo user", "timeout": float64(10)},
						map[string]any{"type": "command", "command": "bash /x/snorkeling-agent-status.sh idle none", "timeout": float64(10)},
					},
				},
			},
		},
	}
	StripManagedHooks(doc)
	hooks, ok := doc["hooks"].(map[string]any)
	if !ok {
		t.Fatalf("hooks key removed entirely: %#v", doc)
	}
	if !CommandHookInstalled("", "Stop", "echo user") && !hooksContain(hooks, "echo user") {
		t.Fatalf("user hook pruned: %#v", hooks)
	}
	if HasManagedHookCommand(doc) {
		t.Fatalf("managed hook survived strip: %#v", hooks)
	}
}

func hooksContain(hooks map[string]any, command string) bool {
	for _, raw := range hooks {
		entries, ok := raw.([]any)
		if !ok {
			continue
		}
		for _, entry := range entries {
			entryObj, ok := entry.(map[string]any)
			if !ok {
				continue
			}
			list, ok := entryObj["hooks"].([]any)
			if !ok {
				continue
			}
			for _, h := range list {
				hookObj, ok := h.(map[string]any)
				if !ok {
					continue
				}
				if hookObj["command"] == command {
					return true
				}
			}
		}
	}
	return false
}

// N-1231-agenthook-toml-header-comment：TOML 表头尾注释/内部空格与值尾注释的识别缺口。
// 改前实现（tomlTableHeader 要求 "]" 后只剩空白 + header 原样比对 + 值整串比对）
// 会把合法 TOML 误判为 hooks disabled，进而 BuildCodexConfigWithHooks 追加第二个
// [features] 表（表重定义 = 非法 TOML）写坏用户 config.toml。
func TestTOMLHeaderTrailingCommentEnabled(t *testing.T) {
	// TOML 合法：表头行尾允许注释。
	if !CodexConfigContentHooksEnabled("[features] # my settings\nhooks = true\n") {
		t.Errorf("[features] with trailing comment must be recognized as hooks-enabled (合法 TOML 被误判 disabled)")
	}
	// TOML 合法：表头内部允许空格。
	if !CodexConfigContentHooksEnabled("[ features ]\nhooks = true\n") {
		t.Errorf("[ features ] (inner spaces) must be recognized as hooks-enabled (合法 TOML 被误判 disabled)")
	}
}

func TestTOMLHeaderTrailingCommentValueComment(t *testing.T) {
	// TOML 合法：值后允许行尾注释。
	if !CodexConfigContentHooksEnabled("[features]\nhooks = true # enabled by admin\n") {
		t.Fatalf("hooks value with trailing comment must still be recognized as true")
	}
}

func TestTOMLHeaderTrailingCommentNoDuplicateTable(t *testing.T) {
	in := "[features] # my settings\nhooks = true\n"
	out := BuildCodexConfigWithHooks(in)
	if n := strings.Count(out, "[features]"); n != 1 {
		t.Fatalf("BuildCodexConfigWithHooks must not append a second [features] table (表重定义=非法 TOML), count=%d:\n%s", n, out)
	}
	if !CodexConfigContentHooksEnabled(out) {
		t.Fatalf("output must still be recognized as hooks-enabled:\n%s", out)
	}
}
