package chat

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"testing"
)

// A steer/followUp whose RPC is rejected (or times out) must not clear
// `active` or flip the state to Idle: the ORIGINAL turn is still running on
// the agent. Clearing it makes the still-running session reapable by the idle
// sweeper and sends the next prompt as method "prompt" instead of steer.
func TestPromptSteerFailureKeepsActiveTurn(t *testing.T) {
	reqR, reqW := io.Pipe() // session rpc -> fake agent
	respR, respW := io.Pipe()
	defer func() { _ = reqR.Close(); _ = reqW.Close(); _ = respR.Close(); _ = respW.Close() }()

	s := NewSessionWithIO("pi", StartOptions{SessionID: "sess-steer-1"}, reqW, respR)
	defer s.Close()

	// Fake agent loop: answer "prompt" with success, "steer" with failure.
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
			if typ != "prompt" && typ != "steer" && typ != "follow_up" {
				continue
			}
			resp := map[string]any{"id": id, "type": "response"}
			if typ == "steer" {
				resp["success"] = false
				resp["error"] = "agent busy"
			} else {
				resp["success"] = true
			}
			line, _ := json.Marshal(resp)
			_, _ = respW.Write(append(line, '\n'))
		}
	}()

	ctx := context.Background()
	if err := s.PromptWithOptions(ctx, PromptOptions{Message: "first turn"}); err != nil {
		t.Fatalf("first prompt: %v", err)
	}
	if st := s.State(); st != StateRunning {
		t.Fatalf("expected running after the first prompt, got %s", st)
	}

	err := s.PromptWithOptions(ctx, PromptOptions{Message: "steer pls", StreamingBehavior: "steer"})
	if err == nil {
		t.Fatal("expected the rejected steer to surface an error")
	}
	// The original turn is still running: state must stay Running.
	if st := s.State(); st != StateRunning {
		t.Fatalf("a rejected steer must not flip the running turn to %s (the agent never stopped)", st)
	}
	// And the next queued message must still be routed as steer, not prompt.
	// (If active were cleared, this prompt would be accepted as a fresh "prompt".)
	if err := s.PromptWithOptions(ctx, PromptOptions{Message: "plain while busy"}); err == nil {
		t.Fatal("a plain prompt while the original turn is still running must be rejected as busy")
	}
}
