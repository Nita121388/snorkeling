// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hero

import "testing"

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
