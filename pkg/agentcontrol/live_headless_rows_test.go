package agentcontrol

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
)

// Two same-source headless runs whose SessionID has not resolved yet (cold
// start: get_state timing out, resolveSessionIDAsync waiting for TurnEnd) must
// both surface in `session live`. Keying them by chatKey("pi","") collapses
// them into one and the older run disappears from the control plane.
func TestAppendHeadlessRowsKeepsUnresolvedRuns(t *testing.T) {
	runs := []agentrun.RunSnapshot{
		{RunID: "r-older", Source: "pi", SessionID: "", Title: "older", State: agentrun.StateStreaming},
		{RunID: "r-newer", Source: "pi", SessionID: "", Title: "newer", State: agentrun.StateSending},
	}
	got := appendHeadlessRows(nil, map[string]chat.LiveChatInfo{}, runs)
	if len(got) != 2 {
		t.Fatalf("two unresolved headless runs must both surface, got %d rows: %#v", len(got), got)
	}
	titles := map[string]bool{}
	for _, rec := range got {
		if rec.View != "headless" {
			t.Fatalf("expected headless view, got %q", rec.View)
		}
		titles[rec.Title] = true
	}
	if !titles["older"] || !titles["newer"] {
		t.Fatalf("both runs must be present, got %#v", titles)
	}
}

// A resolved headless run must still join its chat-manager entry into a
// single View "headless" row (existing behavior must not regress).
func TestAppendHeadlessRowsJoinsResolvedSession(t *testing.T) {
	runs := []agentrun.RunSnapshot{
		{RunID: "r-1", Source: "pi", SessionID: "sess-1", Title: "run one", State: agentrun.StateStreaming},
	}
	chatByKey := map[string]chat.LiveChatInfo{
		chatKey("pi", "sess-1"): {Source: "pi", SessionID: "sess-1"},
	}
	got := appendHeadlessRows(nil, chatByKey, runs)
	if len(got) != 1 {
		t.Fatalf("resolved run joins into one row, got %d: %#v", len(got), got)
	}
	if got[0].View != "headless" {
		t.Fatalf("expected headless view, got %q", got[0].View)
	}
	if got[0].SessionId != "sess-1" {
		t.Fatalf("expected sess-1, got %q", got[0].SessionId)
	}
}
