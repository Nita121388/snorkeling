// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hero

import (
	"strings"
	"testing"
)

func TestThreadStoreRoundtripAndDedupe(t *testing.T) {
	store := NewThreadStore(t.TempDir())

	// Missing file loads cleanly as empty thread.
	empty, err := store.Get("nita")
	if err != nil {
		t.Fatalf("Get empty failed: %v", err)
	}
	if empty.HeroID != "nita" || len(empty.Turns) != 0 {
		t.Fatalf("unexpected initial thread: %+v", empty)
	}

	// Update user turn and record assistant reply with dedupe.
	_, err = store.Update("nita", func(bt *BotThread) {
		bt.ActiveRunID = "run-1"
		bt.LastSessionID = "sess-1"
		bt.Turns = append(bt.Turns, BotThreadTurn{Role: "user", Text: "hello", Timestamp: 100})
	})
	if err != nil {
		t.Fatalf("Update failed: %v", err)
	}

	_, added, err := store.RecordAssistantTurn("nita", "run-1", "sess-1", 1, "hi human", 200)
	if err != nil || !added {
		t.Fatalf("expected first assistant turn recorded, added=%v err=%v", added, err)
	}
	_, addedAgain, err := store.RecordAssistantTurn("nita", "run-1", "sess-1", 1, "hi human", 201)
	if err != nil || addedAgain {
		t.Fatalf("expected duplicate assistant turn ignored, added=%v err=%v", addedAgain, err)
	}

	loaded, err := store.Get("nita")
	if err != nil {
		t.Fatal(err)
	}
	if len(loaded.Turns) != 2 || loaded.LastSessionID != "sess-1" {
		t.Fatalf("unexpected loaded thread: %+v", loaded)
	}

	if err := store.Clear("nita"); err != nil {
		t.Fatal(err)
	}
	cleared, err := store.Get("nita")
	if err != nil {
		t.Fatal(err)
	}
	if len(cleared.Turns) != 0 || cleared.ActiveRunID != "" {
		t.Fatalf("expected cleared thread, got %+v", cleared)
	}
}

// TestResetDistillSummary (Pack P6b 档3): the pre-reset snapshot renders as a
// CommonText card body; empty threads yield ok=false.
func TestResetDistillSummary(t *testing.T) {
	if _, _, ok := ResetDistillSummary("nita", BotThread{}); ok {
		t.Fatal("empty thread must not be distillable")
	}
	thread := BotThread{
		HeroID:   "nita",
		Provider: "pi",
		Model:    "deepseek-v4-pro",
		Turns: []BotThreadTurn{
			{Role: "user", Text: "帮我巡检各仓 loop 状态", SessionID: "sess-1"},
			{Role: "assistant", Text: "N69 在 G4，N70 在 G2", SessionID: "sess-1"},
			{Role: "user", Text: "继续", SessionID: "sess-2"},
			{Role: "assistant", Text: "N71 已过 H 门", SessionID: "sess-2"},
		},
	}
	title, text, ok := ResetDistillSummary("nita", thread)
	if !ok {
		t.Fatal("thread with turns must be distillable")
	}
	if !strings.Contains(title, "Hero nita 对话重置蒸馏（4 轮）") {
		t.Errorf("title = %q", title)
	}
	for _, want := range []string{
		"- 轮次：4（用户 2 / 助手 2）",
		"- 会话：sess-1 → sess-2",
		"- 模型：pi / deepseek-v4-pro",
		"## 首条用户消息",
		"帮我巡检各仓 loop 状态",
		"## 末条助手回复（结论快照）",
		"N71 已过 H 门",
	} {
		if !strings.Contains(text, want) {
			t.Errorf("distilled body missing %q in:\n%s", want, text)
		}
	}
	// A user-only thread still distills; an assistant-less thread omits the section.
	_, text2, ok2 := ResetDistillSummary("solo", BotThread{Turns: []BotThreadTurn{{Role: "user", Text: "hi"}}})
	if !ok2 || strings.Contains(text2, "末条助手回复") {
		t.Errorf("user-only thread distill = ok=%v body=\n%s", ok2, text2)
	}
}
