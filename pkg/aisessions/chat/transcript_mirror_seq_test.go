// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat_test

import (
	"bufio"
	"encoding/json"
	"os"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
)

// The SSE handler builds a NEW LocalTranscriptMirror per POST (every GUI turn
// is its own request). The mirror must continue the transcript's seq numbers
// across requests: restarting at 1 every turn produces duplicate Seq and
// duplicate ItemKeys ("mirror-1:m0" ...) in the same JSONL file, which breaks
// message anchors, Seq ordering, annotation anchors and DetailDelta paging
// for any conversation with two or more turns.
func TestMirrorSeqContinuesAcrossRequests(t *testing.T) {
	isolateMirrorDataHome(t)

	// Request 1 (fresh session, round one): user + assistant records -> seq 1, 2.
	m1 := chat.NewLocalTranscriptMirror("agy", "")
	mirrorRound(t, m1, "turn-1", "sess-seq-cont-1", "hello", "hi there")

	// Request 2: the handler builds a fresh mirror for the next POST.
	m2 := chat.NewLocalTranscriptMirror("agy", "sess-seq-cont-1")
	m2.RecordUserPrompt("turn-2", "second question")
	m2.ObserveEvent(chat.ChatEvent{Type: chat.TurnStart, TurnID: "turn-2"})
	m2.ObserveEvent(chat.ChatEvent{Type: chat.AssistantDelta, Text: "answer two"})
	m2.ObserveEvent(chat.ChatEvent{Type: chat.TurnEnd, TurnID: "turn-2"})

	path := chat.ChatTranscriptPath("agy", "sess-seq-cont-1")
	f, err := os.Open(path)
	if err != nil {
		t.Fatalf("open transcript: %v", err)
	}
	defer f.Close()

	seen := map[int]bool{}
	maxSeq := 0
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 0, 1<<20), 1<<20)
	for scanner.Scan() {
		var rec chat.ChatTranscriptRecord
		if err := json.Unmarshal(scanner.Bytes(), &rec); err != nil {
			continue
		}
		if seen[rec.Seq] {
			t.Fatalf("duplicate seq %d across mirror instances: seq/ItemKey must continue across requests, not restart", rec.Seq)
		}
		seen[rec.Seq] = true
		if rec.Seq > maxSeq {
			maxSeq = rec.Seq
		}
	}
	if len(seen) != 4 {
		t.Fatalf("expected 4 records (2 turns × user+assistant), got %d: %v", len(seen), seen)
	}
	if maxSeq != 4 {
		t.Fatalf("max seq = %d, want 4 (continuation)", maxSeq)
	}
}
