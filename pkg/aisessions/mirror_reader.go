// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"bufio"
	"encoding/json"
	"os"
	"strconv"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
)

// ---------------------------------------------------------------------------
// Local transcript mirror reader (agent-plugins P1, design §2.3.3)
//
// The write side lives in pkg/aisessions/chat/transcript_mirror.go: GUI chats
// with agents whose own conversation store is opaque (antigravity) persist a
// JSONL mirror under <WaveDataDir>/chat-transcripts/<source>/<id>.jsonl. This
// reader turns a mirror file back into the standard []Message shape so
// Manager.loadMessages can fall back to it when the native provider yields no
// message bodies (DeclarativeSQLiteProvider.LoadMessages is intentionally
// empty for antigravity).
// ---------------------------------------------------------------------------

// TranscriptSourceLocalMirror is the transcriptSource metadata value the
// detail/delta responses carry when the message list was served from the
// local mirror.
const TranscriptSourceLocalMirror = "local-mirror"

// ReadChatTranscriptMessages parses the local mirror for source+sessionID.
// ok is false when no mirror exists (the common case for sources with native
// transcripts); parse errors of an existing file also return ok=false so a
// corrupt mirror degrades to the provider path instead of failing the detail.
func ReadChatTranscriptMessages(source, sessionID string) (messages []Message, ok bool) {
	path := chat.ChatTranscriptPath(source, sessionID)
	if path == "" {
		return nil, false
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, false
	}
	defer f.Close()
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
	var records []chat.ChatTranscriptRecord
	for scanner.Scan() {
		line := scanner.Bytes()
		if len(line) == 0 {
			continue
		}
		var rec chat.ChatTranscriptRecord
		if err := json.Unmarshal(line, &rec); err != nil {
			// One corrupt line must not discard the rest of the conversation.
			continue
		}
		records = append(records, rec)
	}
	if err := scanner.Err(); err != nil {
		return nil, false
	}
	if len(records) == 0 {
		return nil, false
	}
	return chatTranscriptToMessages(records), true
}

// chatTranscriptToMessages converts mirror records into the browsing
// layer's Message shape. ItemKey derives from the record seq so message
// anchors stay stable across re-reads (deltas / UI anchors key on ItemKey).
func chatTranscriptToMessages(records []chat.ChatTranscriptRecord) []Message {
	messages := make([]Message, 0, len(records))
	for _, rec := range records {
		if rec.Role != RoleUser && rec.Role != RoleAssistant {
			continue
		}
		text := rec.Text // failed turns keep their error text visible on reopen
	msg := Message{
			Seq:       rec.Seq,
			ItemKey:   chatTranscriptItemKey(rec.Seq),
			Role:      rec.Role,
			Text:      text,
			Thinking:  rec.Thinking,
			Timestamp: rec.TS,
			CharCount: len([]rune(text)),
		}
		messages = append(messages, msg)
	}
	return messages
}

// chatTranscriptItemKey is the stable display identity of one mirror message.
func chatTranscriptItemKey(seq int) string {
	return "mirror-" + strconv.Itoa(seq) + ":m0"
}

// deleteChatTranscriptMirror removes the local mirror of a session (called
// from Manager.Delete / DeletePermanently so a deleted session leaves no
// orphan mirror behind).
func deleteChatTranscriptMirror(summary SessionSummary) {
	if summary.Source == "" || summary.ID == "" {
		return
	}
	if err := chat.DeleteChatTranscript(summary.Source, summary.ID); err != nil {
		debugf("mirror delete error source=%q id=%q err=%v", summary.Source, summary.ID, err)
	}
}

// mirrorMessagesFor is the Manager-level lookup used by loadMessages: one
// stat-cheap check that returns the mirrored messages when present.
func mirrorMessagesFor(summary SessionSummary) ([]Message, bool) {
	if summary.Source == "" || summary.ID == "" {
		return nil, false
	}
	return ReadChatTranscriptMessages(summary.Source, summary.ID)
}
