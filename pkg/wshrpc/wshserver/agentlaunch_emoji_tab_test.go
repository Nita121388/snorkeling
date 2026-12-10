// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// ---- --emoji (block header icon) ----

// TestNormalizeLaunchEmoji pins the --emoji contract: empty means "no icon
// requested" (not an error, nothing written), a single color emoji grapheme is
// accepted and trimmed, and everything else is rejected up front with
// E_INVALID_EMOJI so the launch writes no tab and no block.
func TestNormalizeLaunchEmoji(t *testing.T) {
	okCases := map[string]string{
		"":      "",
		"   ":   "",
		"🧰":     "🧰",
		" 🧰 ":   "🧰",
		"🦊":     "🦊",
		"❤️":    "❤️",   // VS16 upgrades a text-default symbol to color emoji
		"🏳️‍🌈":  "🏳️‍🌈", // one grapheme, ZWJ joined
		"👨‍👩‍👧": "👨‍👩‍👧",
	}
	for raw, want := range okCases {
		got, err := normalizeLaunchEmoji(raw)
		if err != nil {
			t.Fatalf("normalizeLaunchEmoji(%q) unexpected err: %v", raw, err)
		}
		if got != want {
			t.Fatalf("normalizeLaunchEmoji(%q) = %q, want %q", raw, got, want)
		}
	}

	for _, bad := range []string{"🦊🦊", "ab", "42", "9", "#", "©", "\u200d", "\u200d🦊", "🦊\u200d"} {
		if _, err := normalizeLaunchEmoji(bad); err == nil {
			t.Fatalf("normalizeLaunchEmoji(%q) must fail", bad)
		} else if !strings.Contains(err.Error(), "E_INVALID_EMOJI") {
			t.Fatalf("normalizeLaunchEmoji(%q) err must be E_INVALID_EMOJI, got %v", bad, err)
		}
	}
}

// TestAgentEmojiMetaKey pins the meta key: it must stay the key the frontend
// block title reads (frontend/app/block/block-title.ts), or the icon silently
// disappears.
func TestAgentEmojiMetaKey(t *testing.T) {
	if agentEmojiMetaKey != "agent:emoji" {
		t.Fatalf("agentEmojiMetaKey = %q, want agent:emoji", agentEmojiMetaKey)
	}
}

// ---- --tab by name ----

// TestOrderTabNameCandidates pins the preference order used when several tabs
// share a name: current workspace first, then the active tab, then the newest
// tab (TabIds appends on create), all deterministic.
func TestOrderTabNameCandidates(t *testing.T) {
	cands := []tabNameCandidate{
		{TabId: "other-old", Name: "snorkeling", WorkspaceId: "ws-other", Seq: 0},
		{TabId: "other-new", Name: "snorkeling", WorkspaceId: "ws-other", Seq: 3},
		{TabId: "cur-old", Name: "snorkeling", WorkspaceId: "ws-cur", Seq: 1},
		{TabId: "cur-active", Name: "snorkeling", WorkspaceId: "ws-cur", Seq: 0, Active: true},
		{TabId: "cur-new", Name: "snorkeling", WorkspaceId: "ws-cur", Seq: 5},
	}
	ordered := orderTabNameCandidates(cands, "ws-cur")
	var got []string
	for _, cand := range ordered {
		got = append(got, cand.TabId)
	}
	want := []string{"cur-active", "cur-new", "cur-old", "other-new", "other-old"}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("order = %v, want %v", got, want)
	}
	// unknown current workspace: the active tab still wins over newer siblings
	ordered = orderTabNameCandidates(cands, "")
	if ordered[0].TabId != "cur-active" {
		t.Fatalf("without a current workspace the active tab must lead, got %q", ordered[0].TabId)
	}
	// the input slice itself must not be reordered (callers keep their data)
	if cands[0].TabId != "other-old" {
		t.Fatalf("orderTabNameCandidates must not mutate its input, got %q first", cands[0].TabId)
	}
}

func TestPickTabByName(t *testing.T) {
	ordered := []tabNameCandidate{
		{TabId: "a", Name: "Snorkeling", WorkspaceId: "ws-1", Active: true},
		{TabId: "b", Name: "scratch", WorkspaceId: "ws-1"},
		{TabId: "c", Name: "snorkeling", WorkspaceId: "ws-2"},
		{TabId: "d", Name: "", WorkspaceId: "ws-2"},
	}

	// case-insensitive, first in preference order wins
	chosen, others, ok := pickTabByName(ordered, "SNORKELING")
	if !ok || chosen.TabId != "a" {
		t.Fatalf("expected case-insensitive hit on a, got %q ok=%v", chosen.TabId, ok)
	}
	if len(others) != 1 || others[0].TabId != "c" {
		t.Fatalf("expected the duplicate to be reported as other, got %+v", others)
	}

	chosen, others, ok = pickTabByName(ordered, "scratch")
	if !ok || chosen.TabId != "b" || len(others) != 0 {
		t.Fatalf("unique name must pick exactly one, got %q others=%v ok=%v", chosen.TabId, others, ok)
	}

	if _, _, ok := pickTabByName(ordered, "nope"); ok {
		t.Fatal("unknown name must not match")
	}
	// an empty query (and a tab without a name) never matches
	if _, _, ok := pickTabByName(ordered, "  "); ok {
		t.Fatal("blank query must not match")
	}
	if _, _, ok := pickTabByName(ordered, ""); ok {
		t.Fatal("empty query must not match")
	}
}

// TestTabNameNotFoundErrorListsNames pins the self-diagnosing error: the old
// E_NOT_FOUND prefix stays (existing callers match on it) and the available tab
// names are listed, deduped and bounded.
func TestTabNameNotFoundErrorListsNames(t *testing.T) {
	cands := []tabNameCandidate{
		{TabId: "1", Name: "snorkeling"},
		{TabId: "2", Name: "snorkeling"},
		{TabId: "3", Name: "scratch"},
		{TabId: "4", Name: ""},
	}
	err := tabNameNotFoundError("typo", cands)
	if err == nil || !strings.Contains(err.Error(), "E_NOT_FOUND") {
		t.Fatalf("expected E_NOT_FOUND, got %v", err)
	}
	msg := err.Error()
	if !strings.Contains(msg, `"scratch"`) || strings.Count(msg, `"snorkeling"`) != 1 {
		t.Fatalf("expected deduped names in %q", msg)
	}
	if strings.Contains(msg, `""`) {
		t.Fatalf("nameless tabs must not be listed: %q", msg)
	}

	many := make([]tabNameCandidate, 0, maxTabNameCandidates+5)
	for i := 0; i < maxTabNameCandidates+5; i++ {
		many = append(many, tabNameCandidate{TabId: fmt.Sprintf("t%d", i), Name: fmt.Sprintf("tab-%02d", i)})
	}
	hint := tabNameNotFoundError("typo", many).Error()
	if got := strings.Count(hint, `"tab-`); got != maxTabNameCandidates {
		t.Fatalf("expected the hint capped at %d names, got %d", maxTabNameCandidates, got)
	}
}

// TestTabResolutionWarnings pins what the caller sees when a name was matched:
// the resolved tab id is always echoed, ambiguity is called out.
func TestTabResolutionWarnings(t *testing.T) {
	if warnings := tabResolutionWarnings(tabTarget{TabId: "t1"}); len(warnings) != 0 {
		t.Fatalf("id/active/new resolution must not warn, got %v", warnings)
	}
	warnings := tabResolutionWarnings(tabTarget{TabId: "t1", MatchedName: "snorkeling"})
	if len(warnings) != 1 || !strings.Contains(warnings[0], "tab-resolved-by-name") || !strings.Contains(warnings[0], "t1") {
		t.Fatalf("name match must warn with the tab id, got %v", warnings)
	}
	warnings = tabResolutionWarnings(tabTarget{TabId: "t1", MatchedName: "snorkeling", AmbiguousTabIds: []string{"t2", "t3"}})
	if len(warnings) != 1 || !strings.Contains(warnings[0], "ambiguous") || !strings.Contains(warnings[0], "t2") {
		t.Fatalf("ambiguity must be reported, got %v", warnings)
	}
}

// TestResolveTabTargetByNameAgainstStore exercises the DB-backed path end to
// end: tab ids keep winning over names, a name resolves case-insensitively, and
// an unknown value reports the available names.
func TestResolveTabTargetByNameAgainstStore(t *testing.T) {
	setupGateStore(t)
	ctx := context.Background()

	const wsA, wsB = "launchtab-ws-a", "launchtab-ws-b"
	tabIDs := []string{"launchtab-tab-1", "launchtab-tab-2", "launchtab-tab-3", "launchtab-tab-4"}
	if err := wstore.DBInsert(ctx, &waveobj.Workspace{OID: wsA, Name: "launchtab-a", TabIds: tabIDs[:2], ActiveTabId: tabIDs[0]}); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, &waveobj.Workspace{OID: wsB, Name: "launchtab-b", TabIds: tabIDs[2:], ActiveTabId: tabIDs[2]}); err != nil {
		t.Fatal(err)
	}
	tabs := []struct {
		id   string
		name string
	}{
		{tabIDs[0], "LaunchTab Snorkeling"},
		{tabIDs[1], "launchtab scratch"},
		{tabIDs[2], "launchtab snorkeling"}, // same name, case differs -> ambiguity
		{tabIDs[3], "launchtab other"},
	}
	for _, tab := range tabs {
		if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tab.id, Name: tab.name}); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() {
		for _, tabID := range tabIDs {
			_ = wstore.DBDelete(ctx, waveobj.OType_Tab, tabID)
		}
		_ = wstore.DBDelete(ctx, waveobj.OType_Workspace, wsA)
		_ = wstore.DBDelete(ctx, waveobj.OType_Workspace, wsB)
	})

	// 1. a tab id still resolves verbatim (no name involved)
	target, err := resolveTabTargetDetail(ctx, tabIDs[3], "")
	if err != nil || target.TabId != tabIDs[3] || target.MatchedName != "" {
		t.Fatalf("tab id must pass through, got %+v err=%v", target, err)
	}
	// 2. unique name, case-insensitive
	target, err = resolveTabTargetDetail(ctx, "LAUNCHTAB SCRATCH", "")
	if err != nil || target.TabId != tabIDs[1] || target.MatchedName != "launchtab scratch" {
		t.Fatalf("unique name must resolve, got %+v err=%v", target, err)
	}
	// 3. duplicate name: one wins by preference, the rest are reported
	target, err = resolveTabTargetDetail(ctx, "launchtab SNORKELING", "")
	if err != nil {
		t.Fatalf("duplicate name must still resolve, got %v", err)
	}
	if target.TabId != tabIDs[0] && target.TabId != tabIDs[2] {
		t.Fatalf("duplicate name resolved to an unrelated tab: %+v", target)
	}
	if len(target.AmbiguousTabIds) != 1 {
		t.Fatalf("expected exactly one other tab reported, got %+v", target)
	}
	if target.AmbiguousTabIds[0] == target.TabId {
		t.Fatalf("ambiguity list must not contain the chosen tab: %+v", target)
	}
	// 4. unknown value: E_NOT_FOUND with the available names
	_, err = resolveTabTargetByName(ctx, "no-such-tab-at-all")
	if err == nil || !strings.Contains(err.Error(), "E_NOT_FOUND") {
		t.Fatalf("expected E_NOT_FOUND, got %v", err)
	}
	if !strings.Contains(err.Error(), "launchtab other") || !strings.Contains(err.Error(), "launchtab scratch") {
		t.Fatalf("error must list available tab names, got %v", err)
	}
	// 5. the old signature keeps behaving like the detail variant
	tabId, err := resolveTabTarget(ctx, "launchtab other", "")
	if err != nil || tabId != tabIDs[3] {
		t.Fatalf("resolveTabTarget name path = %q err=%v", tabId, err)
	}
}
