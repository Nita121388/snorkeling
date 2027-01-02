package chat

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"testing"
	"time"
)

// Closing a session while a turn is still running must publish a terminal
// event: the SSE handler waits on TurnEnd/TurnFailed to close its turnDone
// channel, and Close() (ChatClose / agentcontrol) sets StateClosed before the
// process dies, so handleProcessExit early-returns without publishing — the
// handler then blocks forever (the client watches a spinner until it gives
// up).
func TestCloseDuringActiveTurnPublishesTerminalEvent(t *testing.T) {
	reqR, reqW := io.Pipe() // session rpc -> fake agent
	respR, respW := io.Pipe()
	defer func() { _ = reqR.Close(); _ = reqW.Close(); _ = respR.Close(); _ = respW.Close() }()

	s := NewSessionWithIO("pi", StartOptions{SessionID: "sess-close-1"}, reqW, respR)

	// Fake agent: ack the prompt with success, emit turn_start, never end.
	go func() {
		scanner := bufio.NewScanner(reqR)
		scanner.Buffer(make([]byte, 0, 1<<20), 1<<20)
		for scanner.Scan() {
			var frame map[string]any
			if err := json.Unmarshal(scanner.Bytes(), &frame); err != nil {
				continue
			}
			id, _ := frame["id"].(string)
			typ, _ := frame["type"].(string)
			switch typ {
			case "prompt":
				resp := map[string]any{"id": id, "type": "response", "success": true}
				line, _ := json.Marshal(resp)
				_, _ = respW.Write(append(line, '\n'))
				evt := map[string]any{"type": "turn_start", "turnId": "t1"}
				eline, _ := json.Marshal(evt)
				_, _ = respW.Write(append(eline, '\n'))
			case "get_state":
				resp := map[string]any{"id": id, "type": "response", "success": true, "data": map[string]any{"sessionId": "sess-close-1", "messageCount": 0}}
				line, _ := json.Marshal(resp)
				_, _ = respW.Write(append(line, '\n'))
			default:
				resp := map[string]any{"id": id, "type": "response", "success": true}
				line, _ := json.Marshal(resp)
				_, _ = respW.Write(append(line, '\n'))
			}
		}
	}()

	terminal := make(chan ChatEventType, 1)
	unsub := s.OnEvent(func(evt ChatEvent) {
		if evt.Type == TurnEnd || evt.Type == TurnFailed {
			select {
			case terminal <- evt.Type:
			default:
			}
		}
	})
	defer unsub()

	ctx := context.Background()
	if err := s.PromptWithOptions(ctx, PromptOptions{Message: "slow turn"}); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	if st := s.State(); st != StateRunning {
		t.Fatalf("expected running, got %s", st)
	}

	s.Close()
	// Close() killed the process (in production: cmd.Process.Kill closes the
	// agent's stdout); simulate the process's stdout EOF so the rpc readLoop
	// exits and fires onExit -> handleProcessExit, exactly like a real kill.
	_ = respW.Close()

	select {
	case typ := <-terminal:
		if typ != TurnFailed {
			t.Fatalf("expected TurnFailed for a close during an active turn, got %s", typ)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("close during an active turn must publish a terminal event (the SSE handler waits on TurnEnd/TurnFailed forever otherwise)")
	}
}
