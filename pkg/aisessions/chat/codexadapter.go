// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"sync"
)

// ---------------------------------------------------------------------------
// codex adapter (F-1213 Pack 4)
//
// codex has no persistent stdin protocol: each turn is one short-lived
// `codex exec` process. Launch shape (official public Codex CLI only; the
// subprocess runs with the user's own logged-in CLI session):
//
//	codex exec --json --skip-git-repo-check [--model <model>] <prompt>
//	codex exec resume <threadId> --json --skip-git-repo-check <prompt>
//
// The adapter keeps a normal *Session (pi frame vocabulary) in front and runs
// a per-turn bridge: a Session "prompt" command spawns one codex exec
// process, its NDJSON events are translated to pi frames, and abort kills the
// current process. No pkg/session.go or rpcprocess.go changes.
// ---------------------------------------------------------------------------

type codexAdapter struct{}

// NewCodexAdapter builds the codex chat provider.
func NewCodexAdapter() Provider { return &codexAdapter{} }

func (a *codexAdapter) Source() string { return SourceCodex }

func (a *codexAdapter) Capabilities() Capabilities {
	return Capabilities{
		SupportsStreaming:   true,
		SupportsAbort:       true,
		SupportsSetModel:    false,
		SupportsSetThinking: false, // P2: --config model_reasoning_effort wiring
		SupportsAskUser:     false,
		ProtocolStability:   "beta",
		// P1 capability bits. Codex exec accepts --model and `exec resume
		// <threadId>`; image flags / thinking-effort wiring land in Pack P2, so
		// they stay off until the adapter actually honors them.
		SupportsStartupModel:    true,
		SupportsSlashCommands:   false,
		SupportsImages:          false,
		SupportsSteer:           false,
		SupportsResume:          true,
		PersistedTranscriptMode: "native",
		CLIBinary:               "codex",
		CLIAvailable:            ProbeCLIAvailable("codex"),
		UnavailableHint:         "Install Codex (npm i -g @openai/codex), log in, and retry",
	}
}

// codexBuildArgv builds the per-turn argv. resumeThreadId is the thread being
// continued ("" for the first turn).
func codexBuildArgv(opts StartOptions, resumeThreadId string, prompt string) []string {
	argv := []string{"exec"}
	if resumeThreadId != "" {
		argv = append(argv, "resume", resumeThreadId)
	}
	argv = append(argv, "--json", "--skip-git-repo-check")
	if opts.Model != "" {
		argv = append(argv, "--model", opts.Model)
	}
	return append(argv, prompt)
}

func (a *codexAdapter) Start(ctx context.Context, opts StartOptions) (*Session, error) {
	if _, err := exec.LookPath("codex"); err != nil {
		return nil, fmt.Errorf("E_VENDOR_UNAVAILABLE: codex CLI not found in PATH; install Codex (npm i -g @openai/codex), log in, and retry")
	}
	stdinR, stdinW := io.Pipe()
	stdoutR, stdoutW := io.Pipe()
	s := NewSessionWithIO(SourceCodex, opts, stdinW, stdoutR)
	setBridgeMapper(s)
	b := &codexBridge{
		s:        s,
		emitW:    stdoutW,
		opts:     opts,
		threadID: opts.SessionID,
	}
	b.spawn = codexSpawnTurn(s, opts, func() string {
		b.mu.Lock()
		defer b.mu.Unlock()
		return b.threadID
	})
	go b.pumpCommands(stdinR)
	return s, nil
}

// codexTurnProc is one running `codex exec` turn.
type codexTurnProc struct {
	out  io.Reader
	kill func()
	done func() // reap (cmd.Wait); safe after out reaches EOF
}

// codexSpawnTurn builds the production per-turn spawner.
func codexSpawnTurn(s *Session, opts StartOptions, currentThread func() string) func(prompt string) (*codexTurnProc, error) {
	return func(prompt string) (*codexTurnProc, error) {
		argv := codexBuildArgv(opts, currentThread(), prompt)
		cmd := exec.Command("codex", argv...)
		if opts.ProjectPath != "" {
			cmd.Dir = opts.ProjectPath
		}
		cmd.Env = MergeProcessEnv(os.Environ(), opts.Env)
		stdout, err := cmd.StdoutPipe()
		if err != nil {
			return nil, err
		}
		stderr, err := cmd.StderrPipe()
		if err != nil {
			return nil, err
		}
		if err := cmd.Start(); err != nil {
			return nil, fmt.Errorf("spawn codex: %w", err)
		}
		go func() {
			buf := make([]byte, 4096)
			for {
				n, err := stderr.Read(buf)
				if n > 0 {
					s.appendStderrTail(buf[:n])
				}
				if err != nil {
					return
				}
			}
		}()
		return &codexTurnProc{
			out:  stdout,
			kill: func() { _ = cmd.Process.Kill() },
			done: func() { _, _ = cmd.Process.Wait() },
		}, nil
	}
}

// codexBridge bridges a Session to per-turn codex exec processes.
type codexBridge struct {
	s     *Session
	emitW io.WriteCloser
	opts  StartOptions
	spawn func(prompt string) (*codexTurnProc, error)

	mu        sync.Mutex
	threadID  string
	cur       *codexTurnProc
	curActive bool
	// followUps holds messages queued while a turn ran (followUp semantics);
	// each fires as its own turn when the current one ends.
	followUps []string
}

func (b *codexBridge) getThreadID() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.threadID
}

func (b *codexBridge) setThreadID(id string) {
	if id == "" {
		return
	}
	b.mu.Lock()
	b.threadID = id
	b.mu.Unlock()
}

func (b *codexBridge) emit(frame map[string]any) {
	line, err := json.Marshal(frame)
	if err != nil {
		return
	}
	_, _ = b.emitW.Write(append(line, '\n'))
}

func (b *codexBridge) respond(id string, success bool, data map[string]any) {
	frame := map[string]any{"id": id, "type": "response", "success": success}
	if data != nil {
		frame["data"] = data
		if errMsg, ok := data["error"].(string); ok {
			frame["error"] = errMsg
		}
	}
	b.emit(frame)
}

// pumpCommands handles session RPC commands; teardown on stdin EOF.
func (b *codexBridge) pumpCommands(r io.Reader) {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 0, 1<<20), 64<<20)
	for scanner.Scan() {
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		var frame map[string]any
		if err := json.Unmarshal(line, &frame); err != nil {
			continue
		}
		typ, _ := frame["type"].(string)
		id, _ := frame["id"].(string)
		switch typ {
		case "prompt":
			b.startTurn(id, str(frame["message"]), "")
		case "follow_up":
			// codex exec takes the prompt as an argv value, so a message can
			// never be injected into a running process: follow_up queues it
			// for the next turn instead.
			b.mu.Lock()
			b.followUps = append(b.followUps, str(frame["message"]))
			b.mu.Unlock()
			b.respond(id, true, nil)
		case "steer":
			b.respond(id, false, map[string]any{"error": "codex does not support steering a running turn; use followUp to queue the next message"})
		case "get_state":
			b.respond(id, true, map[string]any{
				"sessionId":    b.getThreadID(),
				"messageCount": 0,
			})
		case "abort":
			b.mu.Lock()
			cur := b.cur
			active := b.curActive
			b.mu.Unlock()
			if cur != nil && active {
				cur.kill()
			}
			b.respond(id, true, nil)
		default:
			b.respond(id, true, nil)
		}
	}
	// Session closed: no more turns may run.
	b.mu.Lock()
	cur := b.cur
	b.mu.Unlock()
	if cur != nil {
		cur.kill()
	}
	_ = b.emitW.Close()
}

// startTurn spawns one codex exec process and streams its events. source
// labels why the turn started ("" for a normal prompt, "followUp" for a
// queued message).
func (b *codexBridge) startTurn(id string, message string, source string) {
	b.mu.Lock()
	prev := b.cur
	prevActive := b.curActive
	b.mu.Unlock()
	if prev != nil && prevActive {
		b.respond(id, false, map[string]any{"error": "agent is busy: a codex turn is still running"})
		return
	}
	proc, err := b.spawn(message)
	if err != nil {
		b.respond(id, false, map[string]any{"error": err.Error()})
		return
	}
	b.mu.Lock()
	b.cur = proc
	b.curActive = true
	b.mu.Unlock()

	b.respond(id, true, nil)
	b.emit(map[string]any{"type": "turn_start", "turnId": id})
	b.emit(map[string]any{
		"type":    "message_start",
		"message": map[string]any{"role": "user", "content": message},
	})
	go b.pumpTurn(proc)
}

// pumpTurn streams one codex turn's NDJSON and finishes the turn exactly once
// (agent_end on turn.completed, turn_failed on turn.failed / EOF).
func (b *codexBridge) pumpTurn(proc *codexTurnProc) {
	scanner := bufio.NewScanner(proc.out)
	scanner.Buffer(make([]byte, 0, 1<<20), 64<<20)
	ended := false
	for scanner.Scan() {
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		var raw map[string]any
		if err := json.Unmarshal(line, &raw); err != nil {
			continue
		}
		if codexTranslateEvent(raw, b) {
			ended = true
		}
	}
	// EOF: reap the process and finish the turn if codex did not.
	proc.done()
	b.mu.Lock()
	b.curActive = false
	b.cur = nil
	queued := b.followUps
	b.followUps = nil
	b.mu.Unlock()
	if !ended {
		b.emit(map[string]any{"type": "turn_failed", "error": "codex exited before the turn completed"})
	}
	// Fire queued follow-up messages as their own turns.
	for _, msg := range queued {
		b.startTurn("followup", msg, "followUp")
	}
}

// codexTranslateEvent maps one codex --json event onto pi frames. Returns true
// when the event terminated the turn (turn.completed / turn.failed).
func codexTranslateEvent(raw map[string]any, b *codexBridge) bool {
	switch typ, _ := raw["type"].(string); typ {
	case "thread.started":
		tid := str(raw["thread_id"])
		b.setThreadID(tid)
		b.emit(map[string]any{"type": "agent_start", "sessionid": tid})
	case "turn.started":
		// turn_start is synthesized when the process spawns; nothing to do.
	case "item.started":
		item, _ := raw["item"].(map[string]any)
		if item == nil {
			return false
		}
		switch kind, _ := item["type"].(string); kind {
		case "command_execution", "mcp_tool_call", "web_search", "file_change":
			b.emit(map[string]any{
				"type":       "tool_execution_start",
				"toolCallId": str(item["id"]),
				"toolName":   kind,
				"args":       item["command"],
			})
		}
	case "item.completed":
		item, _ := raw["item"].(map[string]any)
		if item == nil {
			return false
		}
		switch kind, _ := item["type"].(string); kind {
		case "agent_message":
			if text, _ := item["text"].(string); text != "" {
				b.emit(textDeltaFrame(text))
			}
		case "reasoning":
			if text := codexReasoningText(item); text != "" {
				b.emit(thinkingDeltaFrame(text))
			}
		case "command_execution", "mcp_tool_call", "web_search", "file_change":
			isError := false
			if status, _ := item["status"].(string); status == "failed" || status == "error" {
				isError = true
			}
			if exitCode, ok := item["exit_code"].(float64); ok && exitCode != 0 {
				isError = true
			}
			b.emit(map[string]any{
				"type":       "tool_execution_end",
				"toolCallId": str(item["id"]),
				"isError":    isError,
				"result":     firstNonEmpty(str(item["aggregated_output"]), str(item["text"]), str(item["message"])),
			})
		case "error":
			// codex reports non-fatal warnings as error items; surface them as
			// a system notice instead of failing the turn.
			if msg := str(item["message"]); msg != "" {
				b.emit(map[string]any{"type": "command_output", "text": msg})
			}
		}
	case "turn.completed":
		b.emit(map[string]any{"type": "agent_end", "messages": []any{codexUsageMessage(raw["usage"])}})
		return true
	case "turn.failed":
		errMsg := ""
		if e, ok := raw["error"].(map[string]any); ok {
			errMsg = str(e["message"])
		}
		if errMsg == "" {
			errMsg = "codex turn failed"
		}
		b.emit(map[string]any{"type": "turn_failed", "error": errMsg})
		return true
	case "error":
		// Top-level error frames are usually recoverable transport notices.
		if msg := str(raw["message"]); msg != "" {
			b.emit(map[string]any{"type": "command_output", "text": msg})
		}
	}
	return false
}

func codexReasoningText(item map[string]any) string {
	if text := str(item["text"]); text != "" {
		return text
	}
	if summary, ok := item["summary"].([]any); ok {
		parts := make([]string, 0, len(summary))
		for _, s := range summary {
			if m, ok := s.(map[string]any); ok {
				parts = append(parts, str(m["text"]))
			}
		}
		return joinNonEmpty(parts)
	}
	return ""
}

// codexUsageMessage builds the pi agent_end "messages" entry from codex usage
// ({input_tokens, output_tokens}; some versions report arrays of per-turn
// usage objects).
func codexUsageMessage(v any) map[string]any {
	input, output := 0, 0
	switch usage := v.(type) {
	case map[string]any:
		input = codexTokenCount(usage["input_tokens"])
		output = codexTokenCount(usage["output_tokens"])
	}
	return map[string]any{
		"role": "assistant",
		"usage": map[string]any{
			"input":  input,
			"output": output,
		},
	}
}

func codexTokenCount(v any) int {
	switch val := v.(type) {
	case float64:
		return int(val)
	case []any:
		sum := 0
		for _, item := range val {
			if f, ok := item.(float64); ok {
				sum += int(f)
			}
		}
		return sum
	}
	return 0
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}
	return ""
}

func joinNonEmpty(parts []string) string {
	rtn := ""
	for _, p := range parts {
		if p == "" {
			continue
		}
		if rtn != "" {
			rtn += "\n"
		}
		rtn += p
	}
	return rtn
}
