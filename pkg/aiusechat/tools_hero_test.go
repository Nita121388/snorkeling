// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aiusechat

import (
	"context"
	"testing"
)

func TestHeroToolsListAndSend(t *testing.T) {
	origList, origSend := HeroListFn, HeroSendFn
	defer func() {
		HeroListFn, HeroSendFn = origList, origSend
	}()

	HeroListFn = func(_ context.Context) ([]HeroToolSummary, error) {
		return []HeroToolSummary{
			{ID: "steward", Name: "Release Steward", Emoji: "🌸", Role: "Release gate"},
		}, nil
	}
	var gotHero, gotMsg string
	var gotInbox bool
	HeroSendFn = func(_ context.Context, heroID, message string, asInbox bool) (HeroToolDispatchResult, error) {
		gotHero, gotMsg, gotInbox = heroID, message, asInbox
		return HeroToolDispatchResult{HeroID: heroID, RunID: "run-42", Mode: "wake"}, nil
	}

	listTool := GetListHeroesToolDefinition()
	res, err := listTool.ToolAnyCallback(map[string]any{}, nil)
	if err != nil {
		t.Fatalf("list_heroes failed: %v", err)
	}
	m := res.(map[string]any)
	if m["count"] != 1 {
		t.Fatalf("expected count=1, got %v", m["count"])
	}

	sendTool := GetSendToHeroToolDefinition()
	if _, err := sendTool.ToolAnyCallback(map[string]any{"hero_id": "", "message": "hi"}, nil); err == nil {
		t.Fatalf("expected error on empty hero_id")
	}
	sres, err := sendTool.ToolAnyCallback(map[string]any{
		"hero_id":  "steward",
		"message":  "check release",
		"as_inbox": false,
	}, nil)
	if err != nil {
		t.Fatalf("send_to_hero failed: %v", err)
	}
	if gotHero != "steward" || gotMsg != "check release" || gotInbox {
		t.Fatalf("unexpected send args: %q %q %v", gotHero, gotMsg, gotInbox)
	}
	if sres.(HeroToolDispatchResult).RunID != "run-42" {
		t.Fatalf("unexpected result: %+v", sres)
	}
}
