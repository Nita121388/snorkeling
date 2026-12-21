// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package commontextstore

import (
	"context"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// The human-approval gate (INBOX #18): `wsh data create` writes cards in the
// pending-review state, normal lists hide them, and only the whole-array
// settings write (the UI approve action) can formalize one.

func createPendingCardForTest(t *testing.T) commonTextItem {
	t.Helper()
	item, err := CreatePending(context.Background(), CreatePendingRequest{
		Title:     "Prefs quick reference",
		Text:      "model preference card body",
		Tags:      []string{"prefs", "Prefs"},
		AgentName: "prefs-auditor",
	})
	if err != nil {
		t.Fatal(err)
	}
	return item
}

func TestCreatePendingWritesAgentPendingCard(t *testing.T) {
	resetCommonTextTestState(t, nil)
	item := createPendingCardForTest(t)
	if !item.PendingReview {
		t.Fatalf("expected created card to be pending review")
	}
	if item.CreatedBy == nil || item.CreatedBy.Kind != "agent" || item.CreatedBy.Name != "prefs-auditor" {
		t.Fatalf("expected agent provenance, got %#v", item.CreatedBy)
	}
	if got := strings.Join(item.Tags, ","); got != "prefs" {
		t.Fatalf("expected tags normalized+deduped, got %q", got)
	}
	if item.Title != "Prefs quick reference" {
		t.Fatalf("expected title kept, got %q", item.Title)
	}
	if item.Id == "" || item.Origin == nil || item.Origin.DeviceId != "local" {
		t.Fatalf("expected uuid + local origin, got %#v", item)
	}
}

func TestCreatePendingRequiresText(t *testing.T) {
	resetCommonTextTestState(t, nil)
	if _, err := CreatePending(context.Background(), CreatePendingRequest{Title: "x"}); err == nil {
		t.Fatal("expected empty text to be rejected")
	}
	if _, err := CreatePending(context.Background(), CreatePendingRequest{Text: "   "}); err == nil {
		t.Fatal("expected whitespace-only text to be rejected")
	}
}

func TestPendingCardHiddenFromNormalListAndTags(t *testing.T) {
	resetCommonTextTestState(t, nil)
	item := createPendingCardForTest(t)

	visible, err := List(context.Background(), ListOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if len(visible) != 0 {
		t.Fatalf("expected pending card hidden from default list, got %#v", visible)
	}

	// Tag summaries count formal cards only: a pending draft must not pollute
	// the creator's tag filters.
	tags, err := ListTags(context.Background(), ListOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if len(tags) != 0 {
		t.Fatalf("expected no tags from pending card, got %#v", tags)
	}

	hidden, err := List(context.Background(), ListOptions{IncludePending: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(hidden) != 1 || hidden[0].Id != item.Id || !hidden[0].PendingReview {
		t.Fatalf("expected pending card visible with IncludePending, got %#v", hidden)
	}

	got, found, err := Get(context.Background(), item.Id)
	if err != nil || !found {
		t.Fatalf("Get must still resolve a pending card by id: found=%v err=%v", found, err)
	}
	if !got.PendingReview {
		t.Fatalf("Get must report the pending flag, got %#v", got)
	}
}

func TestPendingCardNotPushedBySyncPendingItems(t *testing.T) {
	resetCommonTextTestState(t, nil)
	item := createPendingCardForTest(t)

	pending, err := PendingItems(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range pending {
		if p.Id == item.Id {
			t.Fatal("pending-review card must not be pushed by sync before approval")
		}
	}
}

func TestEditAndWholeArraySavePreservePendingReview(t *testing.T) {
	resetCommonTextTestState(t, nil)
	item := createPendingCardForTest(t)

	// Agent patch path: `wsh data apply` (common_text.update) rewrites text/tags
	// through Update — the pending flag must survive.
	revised := "revised body"
	updated, err := Update(context.Background(), UpdateRequest{ID: item.Id, Text: &revised})
	if err != nil {
		t.Fatal(err)
	}
	if !updated.PendingReview {
		t.Fatalf("Update must keep the pending flag, got %#v", updated)
	}

	// Renderer whole-array settings write (SetConfigCommand) carrying the card
	// unchanged must not silently approve it.
	updatedAgain, err := SaveFromConfigMap(waveobj.MetaMapType{
		wconfig.ConfigKey_CommonTextItems: []wconfig.CommonTextItemType{updated},
	})
	if err != nil || !updatedAgain {
		t.Fatalf("SaveFromConfigMap failed: %v", err)
	}
	reloaded, found, err := Get(context.Background(), item.Id)
	if err != nil || !found {
		t.Fatalf("reload failed: %v", err)
	}
	if !reloaded.PendingReview {
		t.Fatalf("whole-array save must preserve the pending flag, got %#v", reloaded)
	}
}

func TestApproveThroughSettingsWriteFlipsToFormal(t *testing.T) {
	resetCommonTextTestState(t, nil)
	item := createPendingCardForTest(t)

	// The UI approve action: the renderer's whole-array write clears the flag.
	approved := item
	approved.PendingReview = false
	approved.UpdatedAt += 1
	updated, err := SaveFromConfigMap(waveobj.MetaMapType{
		wconfig.ConfigKey_CommonTextItems: []wconfig.CommonTextItemType{approved},
	})
	if err != nil || !updated {
		t.Fatalf("SaveFromConfigMap failed: %v", err)
	}

	visible, err := List(context.Background(), ListOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if len(visible) != 1 || visible[0].Id != item.Id || visible[0].PendingReview {
		t.Fatalf("approved card must appear as a formal card, got %#v", visible)
	}

	// After approval the card becomes syncable like any formal card.
	pending, err := PendingItems(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	foundApproved := false
	for _, p := range pending {
		if p.Id == item.Id {
			foundApproved = true
		}
	}
	if !foundApproved {
		t.Fatal("approved card should be pushed by the next sync run")
	}
}

func TestPreGateRowsAndPendingRowsReadConsistently(t *testing.T) {
	resetCommonTextTestState(t, nil)
	// A pre-gate row (NULL pendingreview, e.g. restored from a pre-000015
	// backup) must read as a formal card.
	legacy, err := SaveFromConfigMap(waveobj.MetaMapType{
		wconfig.ConfigKey_CommonTextItems: []wconfig.CommonTextItemType{{
			Id:        "99999999-9999-9999-9999-999999999999",
			Title:     "Legacy",
			Text:      "legacy body",
			CreatedAt: 1700000000000,
			UpdatedAt: 1700000000000,
		}},
	})
	if err != nil || !legacy {
		t.Fatalf("legacy save failed: %v", err)
	}
	visible, err := List(context.Background(), ListOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if len(visible) != 1 || visible[0].PendingReview {
		t.Fatalf("legacy row must read as formal, got %#v", visible)
	}
}
