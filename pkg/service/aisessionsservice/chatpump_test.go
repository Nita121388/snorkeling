// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessionsservice

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
)

func TestChatEventPump_CoalescesAdjacentDeltas(t *testing.T) {
	var mu sync.Mutex
	var got []chat.ChatEvent
	pump := newChatEventPump(context.Background(), func(v any) error {
		if evt, ok := v.(chat.ChatEvent); ok {
			mu.Lock()
			got = append(got, evt)
			mu.Unlock()
		}
		return nil
	})
	pump.EnqueueEvent(chat.ChatEvent{Type: chat.TurnStart, TurnID: "t1", Seq: 1})
	var wantText strings.Builder
	for i := 0; i < 200; i++ {
		chunk := fmt.Sprintf("c%d ", i)
		wantText.WriteString(chunk)
		pump.EnqueueEvent(chat.ChatEvent{Type: chat.AssistantDelta, TurnID: "t1", Text: chunk, Seq: uint64(i + 2)})
	}
	pump.EnqueueEvent(chat.ChatEvent{Type: chat.ToolCallStart, TurnID: "t1", ToolCallID: "tc1", ToolName: "bash", Seq: 202})
	pump.EnqueueEvent(chat.ChatEvent{Type: chat.AssistantDelta, TurnID: "t1", Text: "after", Seq: 203})
	pump.EnqueueEvent(chat.ChatEvent{Type: chat.TurnEnd, TurnID: "t1", Seq: 204})
	pump.Close()

	mu.Lock()
	defer mu.Unlock()
	if len(got) == 0 || got[0].Type != chat.TurnStart || got[len(got)-1].Type != chat.TurnEnd {
		t.Fatalf("unexpected lifecycle framing: %+v", got)
	}
	var beforeTool strings.Builder
	var afterTool strings.Builder
	sawTool := false
	for _, e := range got {
		if e.Type == chat.ToolCallStart {
			sawTool = true
			continue
		}
		if e.Type == chat.AssistantDelta {
			if !sawTool {
				beforeTool.WriteString(e.Text)
			} else {
				afterTool.WriteString(e.Text)
			}
		}
	}
	if beforeTool.String() != wantText.String() {
		t.Fatalf("pre-tool text mismatch: got len=%d want len=%d", beforeTool.Len(), wantText.Len())
	}
	if afterTool.String() != "after" {
		t.Fatalf("post-tool text mismatch: got %q want %q", afterTool.String(), "after")
	}
}

func TestChatEventPump_CoalescesPreparingToolUpdatesOnly(t *testing.T) {
	var items []chatPumpItem
	delta, merged := tryCoalesceTail(items, chat.ChatEvent{Type: chat.ToolCallUpdate, TurnID: "t1", ToolCallID: "tc1", ToolPhase: "preparing", Detail: "a", Seq: 1})
	if merged || delta != 0 {
		t.Fatalf("empty queue should not coalesce")
	}
	items = append(items, chatPumpItem{isEvent: true, evt: chat.ChatEvent{Type: chat.ToolCallUpdate, TurnID: "t1", ToolCallID: "tc1", ToolPhase: "preparing", Detail: "a", Seq: 1}})
	_, merged = tryCoalesceTail(items, chat.ChatEvent{Type: chat.ToolCallUpdate, TurnID: "t1", ToolCallID: "tc1", ToolPhase: "preparing", Detail: "abc", Seq: 2})
	if !merged || items[0].evt.Detail != "abc" || items[0].evt.Seq != 2 {
		t.Fatalf("preparing updates should coalesce: %+v", items[0].evt)
	}
	_, merged = tryCoalesceTail(items, chat.ChatEvent{Type: chat.ToolCallUpdate, TurnID: "t1", ToolCallID: "tc1", ToolPhase: "executing", Detail: "out", Seq: 3})
	if merged {
		t.Fatalf("executing update must not coalesce with preparing update")
	}
}

func TestChatStreamHandler_BurstDeltasNoLoss(t *testing.T) {
	const sid = "fake-burst-200"
	_, srv := registerFakeChatSession(t, sid)
	h := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer h.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	stream := openChatSSE(t, h.URL, `{"source":"pi","sessionId":"`+sid+`","message":"burst"}`, ctx)
	srv.waitRequest(t, "prompt", 10*time.Second)

	var want strings.Builder
	srv.sendEvent(t, map[string]any{"type": "turn_start", "turnId": "t-burst"})
	for i := 0; i < 200; i++ {
		chunk := fmt.Sprintf("tok%03d ", i)
		want.WriteString(chunk)
		srv.sendEvent(t, map[string]any{
			"type":                  "message_update",
			"assistantMessageEvent": map[string]any{"type": "text_delta", "delta": chunk},
		})
	}
	srv.sendEvent(t, map[string]any{"type": "agent_end", "messages": []any{}})

	var got strings.Builder
	for {
		frame, ok := <-stream.frames
		if !ok {
			break
		}
		if typ, _ := frame["type"].(string); typ == string(chat.AssistantDelta) {
			txt, _ := frame["text"].(string)
			got.WriteString(txt)
		}
	}
	if got.String() != want.String() {
		t.Fatalf("burst delta stream lost or reordered bytes: got len=%d want len=%d", got.Len(), want.Len())
	}
}

func TestChatStreamHandler_FollowReplay300EventsNoLoss(t *testing.T) {
	const sid = "fake-follow-replay-300"
	sess, srv := registerFakeChatSession(t, sid)

	var want strings.Builder
	for i := 0; i < 300; i++ {
		chunk := fmt.Sprintf("%03d-", i)
		want.WriteString(chunk)
		srv.sendEvent(t, map[string]any{
			"type":                  "message_update",
			"assistantMessageEvent": map[string]any{"type": "text_delta", "delta": chunk},
		})
	}
	waitForLastSeq(t, sess, 300, 10*time.Second)

	h := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer h.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	stream := openChatSSE(t, h.URL, `{"source":"pi","sessionId":"`+sid+`","follow":true,"sinceSeq":0}`, ctx)

	var got strings.Builder
	var lastSeq uint64
	deadline := time.After(10 * time.Second)
	for got.Len() < want.Len() {
		select {
		case frame, ok := <-stream.frames:
			if !ok {
				t.Fatalf("follow stream closed early: got len=%d want len=%d", got.Len(), want.Len())
			}
			if typ, _ := frame["type"].(string); typ == string(chat.AssistantDelta) {
				txt, _ := frame["text"].(string)
				got.WriteString(txt)
			}
			if rawSeq, ok := frame["seq"].(float64); ok && uint64(rawSeq) > lastSeq {
				lastSeq = uint64(rawSeq)
			}
		case <-deadline:
			t.Fatalf("timed out waiting for 300 replayed deltas: got len=%d want len=%d lastSeq=%d", got.Len(), want.Len(), lastSeq)
		}
	}
	if got.String() != want.String() {
		t.Fatalf("replayed text mismatch: got len=%d want len=%d", got.Len(), want.Len())
	}
	if lastSeq != 300 {
		t.Fatalf("expected final replayed seq=300, got %d", lastSeq)
	}
	cancel()
	stream.waitEnd(t, 10*time.Second)
}

func TestChatStreamHandler_WarmSessionSkipsGetStateBeforePrompt(t *testing.T) {
	const sid = "fake-warm-ttft-1"
	sess, srv := registerFakeChatSession(t, sid)
	if _, err := sess.GetState(context.Background()); err != nil {
		t.Fatalf("prime cached state: %v", err)
	}

	h := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer h.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	stream := openChatSSE(t, h.URL, `{"source":"pi","sessionId":"`+sid+`","message":"hi"}`, ctx)
	srv.waitRequest(t, "prompt", 10*time.Second)
	reqs := srv.requests()
	if len(reqs) != 2 || reqs[0] != "get_state" || reqs[1] != "prompt" {
		t.Fatalf("expected warm prompt to skip redundant get_state, got requests=%v", reqs)
	}
	cancel()
	stream.waitEnd(t, 10*time.Second)
}
