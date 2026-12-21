// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentdata

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/commontextstore"
)

// The human-approval gate from the agent side (INBOX #18): the patch surface can
// edit a pending card's content, but it has no field that can flip the
// pending-review flag. Only the UI's whole-array settings write approves one.

func TestPatchCannotTouchPendingReviewFlag(t *testing.T) {
	setupAgentDataCommonText(t)
	pending, err := commontextstore.CreatePending(context.Background(), commontextstore.CreatePendingRequest{
		Title:     "Prefs quick reference",
		Text:      "model preference card body",
		AgentName: "prefs-auditor",
	})
	if err != nil {
		t.Fatal(err)
	}

	// common_text.update schema has no pendingreview field: an agent trying to
	// self-approve its card gets an unknown-field error at unmarshal time,
	// before any validation or write can happen.
	rawPatch := fmt.Sprintf(
		`{"version":1,"operations":[{"type":"common_text.update","id":%q,"pendingreview":false}]}`,
		pending.Id,
	)
	var rejected Patch
	err = json.Unmarshal([]byte(rawPatch), &rejected)
	if err == nil {
		t.Fatal("expected unknown-field rejection for pendingreview, got nil")
	}
	if !strings.Contains(err.Error(), "pendingreview") {
		t.Fatalf("expected the rejection to name pendingreview, got %v", err)
	}

	// And a legal patch on the pending card keeps it pending.
	title := "Agent edited"
	patch := Patch{
		Version: PatchVersion,
		Operations: []PatchOperation{{
			Type:         "common_text.update",
			ID:           pending.Id,
			Title:        &title,
			ExpectedHash: HashCommonText(pending),
		}},
	}
	if _, err := ApplyPatch(context.Background(), patch, ApplyOptions{Yes: true}); err != nil {
		t.Fatal(err)
	}
	item, found, err := commontextstore.Get(context.Background(), pending.Id)
	if err != nil || !found {
		t.Fatal(err)
	}
	if !item.PendingReview {
		t.Fatalf("patching a pending card must keep it pending, got %#v", item)
	}
	if item.Title != title {
		t.Fatalf("expected patched title, got %q", item.Title)
	}
}

