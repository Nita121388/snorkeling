// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
package aisessionsservice

import (
	"context"
	"io"
	"sync"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/hub"
)

// askuSelRecorder records the args the board writeback passes to the
// provider's RespondPermission (the pi adapter needs kind/options from the
// AskUser body to answer select/input dialogs with value/cancelled shapes).
type askuSelRecorder struct {
	mu     sync.Mutex
	session *chat.Session
	args   []map[string]any
}

func (p *askuSelRecorder) Source() string { return "asku-sel" }
func (p *askuSelRecorder) Capabilities() chat.Capabilities {
	return chat.Capabilities{SupportsStreaming: true, SupportsAbort: true, SupportsAskUser: true}
}
func (p *askuSelRecorder) Start(_ context.Context, _ chat.StartOptions) (*chat.Session, error) {
	return p.session, nil
}
func (p *askuSelRecorder) RespondPermission(_ context.Context, _ *chat.Session, _ string, _ string, args map[string]any) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	c := map[string]any{}
	for k, v := range args {
		c[k] = v
	}
	p.args = append(p.args, c)
	return nil
}

// A select-style AskUser approved/denied from the Hub board must reach the
// adapter with the AskUser body (kind/options) so the adapter can answer with
// {value}/{cancelled:true} instead of the confirm-dialog {confirmed:bool}
// shape. Today the Resolve closure passes args=nil and every dialog is
// answered as a plain confirm.
func TestAskUserBoardResolvePassesSelectBodyToAdapter(t *testing.T) {
	stdinR, stdinW := io.Pipe()
	stdoutR, stdoutW := io.Pipe()
	defer func() { _ = stdinR.Close(); _ = stdinW.Close(); _ = stdoutR.Close(); _ = stdoutW.Close() }()

	sess := chat.NewSessionWithIO("asku-sel", chat.StartOptions{SessionID: "sel-sess"}, stdinW, stdoutR)
	defer sess.Close()
	provider := &askuSelRecorder{session: sess}
	prev := chat.RegisterProviderFactory("asku-sel", func() chat.Provider { return provider })
	t.Cleanup(func() {
		chat.RegisterProviderFactory("asku-sel", prev)
		chatManager.Close("asku-sel", "sel-sess")
	})

	evt := chat.ChatEvent{
		Type:      chat.AskUser,
		AskUserID: "au-sel-body-1",
		AskUserBody: map[string]any{
			"sessionId": "sel-sess",
			"requestId": "au-sel-body-1",
			"kind":      "select",
			"title":     "Pick one",
			"options":   []any{map[string]any{"id": "opt1", "name": "Option 1"}},
		},
	}
	syncAskUserToHub("asku-sel", sess, "sel-sess", evt)

	recID := hub.AskUserRecordID("asku-sel", "sel-sess", "au-sel-body-1")
	if changed, _, err := hub.DefaultAskUserBoard().ResolveAskUser(recID, false); err != nil || !changed {
		t.Fatalf("board deny failed: changed=%v err=%v", changed, err)
	}

	provider.mu.Lock()
	got := append([]map[string]any(nil), provider.args...)
	provider.mu.Unlock()
	if len(got) != 1 {
		t.Fatalf("expected exactly one RespondPermission writeback, got %d", len(got))
	}
	if got[0]["kind"] != "select" || got[0]["options"] == nil {
		t.Fatalf("RespondPermission args must carry the AskUser body (kind/options) so the adapter can answer select dialogs with value/cancelled shapes, got %v", got[0])
	}
}
