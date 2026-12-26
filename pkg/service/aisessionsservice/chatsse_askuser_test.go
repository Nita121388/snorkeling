// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
package aisessionsservice

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/hub"
)

// ---------------------------------------------------------------------------
// Pack P6a: ChatEvent{AskUser} → Hub approval board → permission/respond
// ---------------------------------------------------------------------------

// askuFakeProvider is an in-process chat provider that implements
// chat.PermissionResponder (like agentplugin's ACPAdapter) and records
// permission/respond writebacks instead of talking to a real sidecar.
type askuFakeProvider struct {
	mu       sync.Mutex
	session  *chat.Session
	responds []string // "requestId:outcome" in order
}

func (p *askuFakeProvider) Source() string { return "asku-fake" }
func (p *askuFakeProvider) Capabilities() chat.Capabilities {
	return chat.Capabilities{SupportsStreaming: true, SupportsAbort: true, SupportsAskUser: true}
}
func (p *askuFakeProvider) Start(_ context.Context, _ chat.StartOptions) (*chat.Session, error) {
	return p.session, nil
}

// RespondPermission implements chat.PermissionResponder: the board writeback path.
func (p *askuFakeProvider) RespondPermission(_ context.Context, _ *chat.Session, requestID, outcome string, _ map[string]any) error {
	p.mu.Lock()
	p.responds = append(p.responds, requestID+":"+outcome)
	p.mu.Unlock()
	return nil
}

func (p *askuFakeProvider) respondsSnapshot() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]string(nil), p.responds...)
}

// askuFakeServer plays one turn: prompt ack → turn_start → two
// session/request_permission notifications (two AskUser requests, to cover
// both approve and deny paths in one turn) → turn/done.
type askuFakeServer struct {
	pw io.Writer
}

func (s *askuFakeServer) emit(evt map[string]any) {
	b, _ := json.Marshal(evt)
	_, _ = s.pw.Write(append(b, '\n'))
}

func (s *askuFakeServer) respond(id string, data map[string]any) {
	resp := map[string]any{"id": id, "type": "response", "success": true}
	if data != nil {
		resp["data"] = data
	}
	b, _ := json.Marshal(resp)
	_, _ = s.pw.Write(append(b, '\n'))
}

// registerAskuFakeProvider wires the fake agent (source "asku-fake") into the
// chatManager and provider registry. The fake session's mapper turns the raw
// "request_permission" frames into ChatEvent{AskUser} (same shape the ACP
// sidecar's mapper produces). reqPrefix keeps the permission request ids
// unique per test: the process-wide default board never resurrects answered
// requests.
func registerAskuFakeProvider(t *testing.T, reqPrefix string) (*askuFakeProvider, *askuFakeServer) {
	t.Helper()
	stdinR, stdinW := io.Pipe()
	stdoutR, stdoutW := io.Pipe()
	srv := &askuFakeServer{pw: stdoutW}
	provider := &askuFakeProvider{}

	var promptMu sync.Mutex
	prompted := false
	go func() {
		scanner := bufio.NewScanner(stdinR)
		scanner.Buffer(make([]byte, 0, 1<<20), 1<<20)
		for scanner.Scan() {
			var frame map[string]any
			if err := json.Unmarshal(scanner.Bytes(), &frame); err != nil {
				continue
			}
			typ, _ := frame["type"].(string)
			id, _ := frame["id"].(string)
			switch typ {
			case "get_state":
				srv.respond(id, map[string]any{"sessionId": "asku-sess-1", "messageCount": 0})
			case "prompt":
				srv.respond(id, nil)
				promptMu.Lock()
				first := !prompted
				prompted = true
				promptMu.Unlock()
				if !first {
					continue
				}
				srv.emit(map[string]any{"type": "turn_start", "turnId": "t"})
				srv.emit(map[string]any{
					"type": "request_permission",
					"params": map[string]any{
						"sessionId":  "asku-sess-1",
						"requestId":  "au-" + reqPrefix + "-allow-1",
						"kind":       "command",
						"title":      "Allow fake agent to run the command?",
						"options":    []any{map[string]any{"id": "allow", "name": "Allow"}, map[string]any{"id": "deny", "name": "Deny"}},
					},
				})
				srv.emit(map[string]any{
					"type": "request_permission",
					"params": map[string]any{
						"sessionId": "asku-sess-1",
						"requestId":  "au-" + reqPrefix + "-deny-1",
						"kind":       "read",
						"title":      "Allow fake agent to read the file?",
						"options":    []any{map[string]any{"id": "allow", "name": "Allow"}},
					},
				})
				srv.emit(map[string]any{"type": "turn_end"})
			default:
				srv.respond(id, nil)
			}
		}
	}()

	sess := chat.NewSessionWithIO("asku-fake", chat.StartOptions{}, stdinW, stdoutR)
	sess.SetMapper(func(evt chat.RpcEvent) *chat.ChatEvent {
		switch evt.Type {
		case "request_permission":
			params, _ := evt.Raw["params"].(map[string]any)
			body := map[string]any{}
			for k, v := range params {
				body[k] = v
			}
			return &chat.ChatEvent{Type: chat.AskUser, AskUserID: fmt.Sprint(body["requestId"]), AskUserBody: body}
		case "turn_start":
			return &chat.ChatEvent{Type: chat.TurnStart}
		case "turn_end":
			return &chat.ChatEvent{Type: chat.TurnEnd}
		default:
			return nil
		}
	})
	provider.session = sess
	prev := chat.RegisterProviderFactory("asku-fake", func() chat.Provider { return provider })
	t.Cleanup(func() {
		chat.RegisterProviderFactory("asku-fake", prev)
		chatManager.Close("asku-fake", "asku-sess-1")
		aisessions.RemoveLiveSession("asku-sess-1")
		_ = stdoutW.Close()
		_ = stdinW.Close()
	})
	return provider, srv
}

// boardPending returns the pending ask_user records from the process-wide
// board through the production adapter.
func boardPending(t *testing.T) []hub.Record {
	t.Helper()
	recs, err := hub.NewAskUserAdapter().List(context.Background())
	if err != nil {
		t.Fatalf("board list: %v", err)
	}
	out := make([]hub.Record, 0, len(recs))
	for _, r := range recs {
		if r.Type == hub.TypeAskUser && r.Status == hub.StatusPending && strings.Contains(r.ID, "asku-fake") {
			out = append(out, r)
		}
	}
	return out
}

// TestChatAskUserSyncsToHubBoard is the P6a acceptance case: the SSE chat
// stream's AskUser event lands on the Hub approval board; approving/denying
// there writes permission/respond back into the provider; a second decision
// on the same request is an idempotent no-op.
func TestChatAskUserSyncsToHubBoard(t *testing.T) {
	provider, _ := registerAskuFakeProvider(t, "sync")
	h := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer h.Close()

	stream := openChatSSE(t, h.URL, `{"source":"asku-fake","sessionId":"asku-sess-1","message":"guarded turn"}`, context.Background())

	// Both ask_user frames reach the GUI stream (primary channel stays live).
	stream.waitForFrame(t, func(m map[string]any) bool {
		return m["type"] == string(chat.AskUser) && m["askUserId"] == "au-sync-deny-1"
	}, 15*time.Second)

	// ...and both landed on the Hub board (second channel) with agent/session
	// metadata and option bodies.
	deadline := time.Now().Add(15 * time.Second)
	var pending []hub.Record
	for {
		pending = boardPending(t)
		if len(pending) == 2 || time.Now().After(deadline) {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if len(pending) != 2 {
		t.Fatalf("expected 2 pending ask_user cards on the board, got %d", len(pending))
	}
	var allowRec, denyRec hub.Record
	for _, r := range pending {
		if r.ID == hub.AskUserRecordID("asku-fake", "asku-sess-1", "au-sync-allow-1") {
			allowRec = r
		}
		if r.ID == hub.AskUserRecordID("asku-fake", "asku-sess-1", "au-sync-deny-1") {
			denyRec = r
		}
	}
	if allowRec.ID == "" || denyRec.ID == "" {
		t.Fatalf("board records missing expected ids: %+v", pending)
	}
	if allowRec.Project != "asku-fake" || allowRec.Risk != hub.RiskHigh {
		t.Fatalf("allow card metadata wrong: %+v", allowRec)
	}
	if !strings.Contains(allowRec.Body, "kind: command") || !strings.Contains(allowRec.Body, "session: asku-sess-1") {
		t.Fatalf("allow card body = %q", allowRec.Body)
	}
	if denyRec.Risk != hub.RiskLow { // kind "read" maps to low risk
		t.Fatalf("deny card risk = %q, want low", denyRec.Risk)
	}

	// Approve / deny through the Hub manager (the HubActCommand path).
	mgr := hub.NewManager(filepath.Join(t.TempDir(), "audit.jsonl"), hub.NewAskUserAdapter())
	ctx := context.Background()
	res, err := mgr.Apply(ctx, hub.ApplyRequest{RecordID: allowRec.ID, ActionKey: "approve", Confirm: true})
	if err != nil || !res.Changed || res.Status != hub.StatusDone {
		t.Fatalf("board approve failed: res=%+v err=%v", res, err)
	}
	res, err = mgr.Apply(ctx, hub.ApplyRequest{RecordID: denyRec.ID, ActionKey: "reject", Confirm: true})
	if err != nil || !res.Changed || res.Status != hub.StatusRejected {
		t.Fatalf("board reject failed: res=%+v err=%v", res, err)
	}
	responds := provider.respondsSnapshot()
	if len(responds) != 2 || responds[0] != "au-sync-allow-1:allow" || responds[1] != "au-sync-deny-1:deny" {
		t.Fatalf("permission/respond writebacks = %v, want [au-sync-allow-1:allow au-sync-deny-1:deny]", responds)
	}

	// A late second decision on the same request is an idempotent no-op: no
	// error, no extra writeback.
	res, err = mgr.Apply(ctx, hub.ApplyRequest{RecordID: allowRec.ID, ActionKey: "approve", Confirm: true})
	if err != nil || res.Changed {
		t.Fatalf("late second approve must be a no-op: res=%+v err=%v", res, err)
	}
	if got := provider.respondsSnapshot(); len(got) != 2 {
		t.Fatalf("late second approve must not write back again: %v", got)
	}

	// Resolved cards leave the pending queue.
	if pending := boardPending(t); len(pending) != 0 {
		t.Fatalf("resolved cards must leave the pending queue, got %+v", pending)
	}

	stream.waitEnd(t, 15*time.Second)
}

// TestChatAskUserBoardRevokesOnSessionClose: after ChatClose tears the live
// session down, the board no longer offers its pending cards (no zombies).
func TestChatAskUserBoardRevokesOnSessionClose(t *testing.T) {
	_, _ = registerAskuFakeProvider(t, "revoke")
	h := httptest.NewServer(http.HandlerFunc(AISessionsChatStreamHandler))
	defer h.Close()

	stream := openChatSSE(t, h.URL, `{"source":"asku-fake","sessionId":"asku-sess-1","message":"guarded turn"}`, context.Background())
	stream.waitForFrame(t, func(m map[string]any) bool {
		return m["type"] == string(chat.AskUser)
	}, 15*time.Second)
	deadline := time.Now().Add(15 * time.Second)
	for {
		if len(boardPending(t)) > 0 || time.Now().After(deadline) {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if len(boardPending(t)) == 0 {
		t.Fatal("expected the ask_user card on the board")
	}
	// Close the live session: the pending card must be revoked.
	chatManager.Close("asku-fake", "asku-sess-1")
	if pending := boardPending(t); len(pending) != 0 {
		t.Fatalf("closed session must revoke its pending board cards, got %+v", pending)
	}
}
