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
	"path/filepath"
	"strings"
	"sync"
)

// ---------------------------------------------------------------------------
// claude adapter (F-1213 Pack 4)
//
// Launch shape (official public Claude Code CLI only — no tokens, no private
// APIs; the subprocess runs with the user's own logged-in CLI session):
//
//	claude -p --output-format stream-json --input-format stream-json \
//	       --verbose [--resume <sessionID>] [--model <model>]
//
// The adapter never changes pkg Session/rpcprocess. Instead a "protocol
// bridge" sits between the Session's pi-style JSONL-RPC pipes and the claude
// subprocess: the session still speaks the pi frame vocabulary, and the bridge
// translates both directions. That keeps every consumer (agentrun, SSE follow,
// AI Sessions) unchanged and gives the pi event pipeline zero regression
// risk.
// ---------------------------------------------------------------------------

type claudeAdapter struct{}

// NewClaudeAdapter builds the claude chat provider.
func NewClaudeAdapter() Provider { return &claudeAdapter{} }

func (a *claudeAdapter) Source() string { return SourceClaude }

func (a *claudeAdapter) Capabilities() Capabilities {
	return Capabilities{
		SupportsStreaming:   true,
		SupportsAbort:       true,
		SupportsSetModel:    false,
		SupportsSetThinking: false,
		SupportsAskUser:     false,
		ProtocolStability:   "beta",
		// P1 capability bits: claude stream-json supports --model at startup,
		// --resume continuation and image content blocks. No dynamic slash
		// registry / no runtime model switch via the print-mode bridge.
		SupportsStartupModel:    true,
		SupportsSlashCommands:   false,
		SupportsImages:          true,
		SupportsSteer:           false,
		SupportsResume:          true,
		PersistedTranscriptMode: "native",
		StaticModels:            claudeStaticModels(),
		CLIBinary:               "claude",
		CLIAvailable:            ProbeCLIAvailable("claude"),
		UnavailableHint:         "Install Claude Code (npm i -g @anthropic-ai/claude-code), log in, and retry",
	}
}

// claudeDefaultModels is the fallback preset list when ~/.claude/settings.json
// pins no custom ANTHROPIC_*MODEL values. Keep in sync with the claude
// builtin manifest (pkg/agentplugin/builtin/builtin.go).
var claudeDefaultModels = []ModelPreset{
	{ID: "claude-sonnet-4-5", Name: "Claude Sonnet 4.5"},
	{ID: "claude-opus-4-1", Name: "Claude Opus 4.1"},
	{ID: "claude-haiku-4-5", Name: "Claude Haiku 4.5"},
}

// claudeConfigDir resolves the claude config directory (CLAUDE_CONFIG_DIR or
// ~/.claude).
func claudeConfigDir() string {
	if v := strings.TrimSpace(os.Getenv("CLAUDE_CONFIG_DIR")); v != "" {
		return v
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".claude")
}

// claudeStaticModels lists the model presets offered for pre-session model
// selection. claude -p has no dynamic registry, but users behind a gateway
// pin their models in <CLAUDE_CONFIG_DIR>/settings.json env (ANTHROPIC_MODEL
// plus the OPUS/SONNET/HAIKU slots — the same slots the launcher catalog
// discovers). With no pinned models the built-in fallback presets are
// returned.
func claudeStaticModels() []ModelPreset {
	return claudeStaticModelsFrom(claudeConfigDir())
}

// claudeStaticModelsFrom is claudeStaticModels against an explicit config dir
// (split out for offline tests).
func claudeStaticModelsFrom(dir string) []ModelPreset {
	var settings struct {
		Env map[string]string `json:"env"`
	}
	data, err := os.ReadFile(filepath.Join(dir, "settings.json"))
	if err != nil || json.Unmarshal(data, &settings) != nil {
		return claudeDefaultModels
	}
	env := settings.Env
	type slot struct{ modelKey, nameKey string }
	// Order matters: ANTHROPIC_MODEL is the active default, the tier models follow.
	slots := []slot{
		{"ANTHROPIC_MODEL", ""},
		{"ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL_NAME"},
		{"ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL_NAME"},
		{"ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME"},
	}
	var out []ModelPreset
	for _, s := range slots {
		id := strings.TrimSpace(env[s.modelKey])
		if id == "" || containsModelPreset(out, id) {
			continue
		}
		name := id
		if s.nameKey != "" {
			if n := strings.TrimSpace(env[s.nameKey]); n != "" {
				name = n
			}
		}
		out = append(out, ModelPreset{ID: id, Name: name})
	}
	if len(out) == 0 {
		return claudeDefaultModels
	}
	return out
}

// claudeBuildArgv is split out so the launch shape is testable offline.
func claudeBuildArgv(opts StartOptions) []string {
	argv := []string{"-p", "--output-format", "stream-json", "--input-format", "stream-json", "--verbose"}
	if opts.SessionID != "" {
		argv = append(argv, "--resume", opts.SessionID)
	}
	if opts.Model != "" {
		argv = append(argv, "--model", opts.Model)
	}
	return argv
}

func (a *claudeAdapter) Start(ctx context.Context, opts StartOptions) (*Session, error) {
	if _, err := exec.LookPath("claude"); err != nil {
		return nil, fmt.Errorf("E_VENDOR_UNAVAILABLE: claude CLI not found in PATH; install Claude Code (npm i -g @anthropic-ai/claude-code), log in, and retry")
	}
	cmd := exec.Command("claude", claudeBuildArgv(opts)...)
	if opts.ProjectPath != "" {
		cmd.Dir = opts.ProjectPath
	}
	cmd.Env = MergeProcessEnv(os.Environ(), opts.Env)
	return newStreamCmdSession(SourceClaude, opts, cmd, &claudeDialect{})
}

// ---------------------------------------------------------------------------
// stream-json protocol bridge (shared by the antigravity adapter)
// ---------------------------------------------------------------------------

// streamJsonDialect abstracts the per-harness differences of a persistent
// stream-json CLI (claude / agy): how user input is framed and how output
// frames map onto the pi event vocabulary. The bridge machinery below is
// shared.
type streamJsonDialect interface {
	// userFrame wraps one user message into the harness's input frame.
	userFrame(message string) map[string]any
	// translate maps one harness output frame onto pi-vocabulary frames
	// (emitted via b.emit) and may update bridge state (e.g. session ids).
	translate(raw map[string]any, b *streamCmdBridge)
}

// imageSupportingDialect is the optional extension a dialect implements when
// its harness accepts image attachments in user frames (claude stream-json
// image content blocks). Dialects that do not implement it get a clear
// "images not supported" rejection instead of a silently dropped image.
type imageSupportingDialect interface {
	userFrameWithImages(message string, images []ImageContent) map[string]any
}

// streamCmdBridge bridges one Session's pi-style JSONL-RPC pipes to a
// persistent stream-json subprocess. Two goroutines:
//
//   - pumpCommands: session stdin (pi frames: prompt/get_state/abort) →
//     harness stdin (dialect user frames) + RPC responses + synthetic
//     turn_start / message_start events.
//   - pumpEvents: harness stdout (dialect frames) → session stdout as
//     pi-vocabulary events (agent_start, deltas, tool calls, agent_end,
//     turn_failed).
type streamCmdBridge struct {
	dialect streamJsonDialect
	emitW   io.WriteCloser // bridge → session rpc stdout
	procIn  io.Writer      // harness stdin
	kill    func()         // terminate the harness subprocess

	mu        sync.Mutex
	sessionID string
}

func (b *streamCmdBridge) setSessionID(id string) {
	if id == "" {
		return
	}
	b.mu.Lock()
	b.sessionID = id
	b.mu.Unlock()
}

func (b *streamCmdBridge) getSessionID() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.sessionID
}

// emit writes one pi-vocabulary frame to the session rpc reader.
func (b *streamCmdBridge) emit(frame map[string]any) {
	line, err := json.Marshal(frame)
	if err != nil {
		return
	}
	_, _ = b.emitW.Write(append(line, '\n'))
}

// respond answers one session RPC request.
func (b *streamCmdBridge) respond(id string, success bool, data map[string]any) {
	frame := map[string]any{"id": id, "type": "response", "success": success}
	if data != nil {
		frame["data"] = data
	}
	if !success && data != nil {
		if errMsg, ok := data["error"].(string); ok {
			frame["error"] = errMsg
		}
	}
	b.emit(frame)
}

// pumpCommands translates the session's pi commands to the harness input.
func (b *streamCmdBridge) pumpCommands(r io.Reader) {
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
		case "prompt", "steer", "follow_up":
			msg, _ := frame["message"].(string)
			images := decodeImages(frame["images"])
			var userFrame map[string]any
			if len(images) > 0 {
				imageDialect, ok := b.dialect.(imageSupportingDialect)
				if !ok {
					b.respond(id, false, map[string]any{"error": "agent does not support image attachments"})
					continue
				}
				userFrame = imageDialect.userFrameWithImages(msg, images)
			} else {
				userFrame = b.dialect.userFrame(msg)
			}
			// Forward to the harness first; a dead stdin surfaces as a prompt
			// rejection instead of a silent hang.
			if err := writeJsonLine(b.procIn, userFrame); err != nil {
				b.respond(id, false, map[string]any{"error": fmt.Sprintf("harness stdin closed: %v", err)})
				continue
			}
			b.respond(id, true, nil)
			// Synthetic turn bookkeeping in the pi vocabulary: turn_start
			// (turn counting, phase) + the user's own message bubble.
			b.emit(map[string]any{"type": "turn_start", "turnId": id})
			b.emit(map[string]any{
				"type":    "message_start",
				"message": map[string]any{"role": "user", "content": msg},
			})
		case "get_state":
			b.respond(id, true, map[string]any{
				"sessionId":    b.getSessionID(),
				"messageCount": 0,
			})
		case "abort":
			b.respond(id, true, nil)
			// stream-json print mode has no in-protocol abort: kill the
			// process; the stdout EOF then closes the session.
			b.kill()
		default:
			b.respond(id, true, nil)
		}
	}
	// The session closed (rpc.Close): nothing may keep the subprocess alive.
	b.kill()
}

// pumpEvents translates the harness stdout stream to session events.
func (b *streamCmdBridge) pumpEvents(r io.Reader) {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 0, 1<<20), 64<<20)
	for scanner.Scan() {
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		var raw map[string]any
		if err := json.Unmarshal(line, &raw); err != nil {
			continue // tolerate non-JSON noise
		}
		b.dialect.translate(raw, b)
	}
	// Harness exited: close the session pipe so the rpc loop sees EOF and
	// handleProcessExit publishes the final state.
	_ = b.emitW.Close()
}

// writeJsonLine marshals frame and appends it as one NDJSON line.
func writeJsonLine(w io.Writer, frame map[string]any) error {
	line, err := json.Marshal(frame)
	if err != nil {
		return err
	}
	_, err = w.Write(append(line, '\n'))
	return err
}

// decodeImages rebuilds the []ImageContent attachments from a prompt RPC
// frame (they arrive as generic JSON after the wire round-trip).
func decodeImages(v any) []ImageContent {
	arr, ok := v.([]any)
	if !ok {
		return nil
	}
	var out []ImageContent
	for _, item := range arr {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		img := ImageContent{
			Type:     str(m["type"]),
			Data:     str(m["data"]),
			MimeType: str(m["mimeType"]),
		}
		if img.Data == "" {
			continue
		}
		if img.Type == "" {
			img.Type = "image"
		}
		out = append(out, img)
	}
	return out
}

// setBridgeMapper wraps the default pi mapper with the one extra frame the
// bridges emit: turn_failed (in-protocol harness failures, distinct from
// process death).
func setBridgeMapper(s *Session) {
	pm := &piMapper{session: s}
	s.SetMapper(func(evt RpcEvent) *ChatEvent {
		if evt.Type == "turn_failed" {
			return &ChatEvent{Type: TurnFailed, TurnID: pm.turnID, Error: str(evt.Raw["error"])}
		}
		return pm.mapEvent(evt)
	})
}

// newStreamCmdSession spawns cmd (a persistent stream-json CLI) and bridges it
// behind a regular *Session. The session speaks pi frames; the bridge
// translates. Stderr is captured into the session's bounded tail buffer.
func newStreamCmdSession(source string, opts StartOptions, cmd *exec.Cmd, dialect streamJsonDialect) (*Session, error) {
	stdinR, stdinW := io.Pipe()   // rpc → bridge commands
	stdoutR, stdoutW := io.Pipe() // bridge events → rpc
	s := NewSessionWithIO(source, opts, stdinW, stdoutR)
	setBridgeMapper(s)

	procStdin, err := cmd.StdinPipe()
	if err != nil {
		_ = stdinR.Close()
		_ = stdinW.Close()
		_ = stdoutR.Close()
		_ = stdoutW.Close()
		return nil, err
	}
	procStdout, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdinR.Close()
		_ = stdinW.Close()
		_ = stdoutR.Close()
		_ = stdoutW.Close()
		return nil, err
	}
	var stderrPipe io.ReadCloser
	if cmd.Stderr == nil {
		stderrPipe, _ = cmd.StderrPipe()
	}
	if err := cmd.Start(); err != nil {
		_ = stdinR.Close()
		_ = stdinW.Close()
		_ = stdoutR.Close()
		_ = stdoutW.Close()
		return nil, fmt.Errorf("spawn %s: %w", source, err)
	}
	if stderrPipe != nil {
		go func() {
			buf := make([]byte, 4096)
			for {
				n, err := stderrPipe.Read(buf)
				if n > 0 {
					s.appendStderrTail(buf[:n])
				}
				if err != nil {
					return
				}
			}
		}()
	}
	b := &streamCmdBridge{
		dialect:   dialect,
		emitW:     stdoutW,
		procIn:    procStdin,
		kill:      func() { _ = cmd.Process.Kill() },
		sessionID: opts.SessionID,
	}
	go b.pumpCommands(stdinR)
	go b.pumpEvents(procStdout)
	return s, nil
}

// ---------------------------------------------------------------------------
// claude stream-json dialect
// ---------------------------------------------------------------------------

type claudeDialect struct{}

func (d *claudeDialect) userFrame(message string) map[string]any {
	return d.userFrameWithImages(message, nil)
}

// userFrameWithImages encodes one user turn as claude stream-json content
// blocks: the text block first, then one image content block per attachment
// (base64 source with media_type, the shape claude's input-format accepts).
func (d *claudeDialect) userFrameWithImages(message string, images []ImageContent) map[string]any {
	content := []any{map[string]any{"type": "text", "text": message}}
	for _, img := range images {
		content = append(content, map[string]any{
			"type": "image",
			"source": map[string]any{
				"type":       "base64",
				"media_type": img.MimeType,
				"data":       img.Data,
			},
		})
	}
	return map[string]any{
		"type": "user",
		"message": map[string]any{
			"role":    "user",
			"content": content,
		},
	}
}

// claudeSessionID extracts the agent session id from any frame carrying one.
func claudeSessionID(raw map[string]any) string {
	if sid, ok := raw["session_id"].(string); ok && sid != "" {
		return sid
	}
	return ""
}

// translate maps one claude stream-json output frame onto pi frames.
func (d *claudeDialect) translate(raw map[string]any, b *streamCmdBridge) {
	if sid := claudeSessionID(raw); sid != "" {
		b.setSessionID(sid)
	}
	switch typ, _ := raw["type"].(string); typ {
	case "system":
		// subtype=init carries the session id (already captured above).
		b.emit(map[string]any{"type": "agent_start", "sessionid": b.getSessionID()})
	case "assistant":
		d.translateAssistantMessage(raw["message"], b)
	case "user":
		// user frames in the output stream carry tool_results (and the echo of
		// our own input, which the synthetic message_start already covers).
		translateToolResults(raw["message"], b)
	case "result":
		d.translateResult(raw, b)
	}
}

func (d *claudeDialect) translateAssistantMessage(v any, b *streamCmdBridge) {
	msg, ok := v.(map[string]any)
	if !ok {
		return
	}
	switch content := msg["content"].(type) {
	case string:
		if content != "" {
			b.emit(textDeltaFrame(content))
		}
	case []any:
		for _, blockAny := range content {
			block, ok := blockAny.(map[string]any)
			if !ok {
				continue
			}
			switch blockType, _ := block["type"].(string); blockType {
			case "text":
				if text, _ := block["text"].(string); text != "" {
					b.emit(textDeltaFrame(text))
				}
			case "thinking":
				if text, _ := block["thinking"].(string); text != "" {
					b.emit(thinkingDeltaFrame(text))
				}
			case "tool_use":
				b.emit(map[string]any{
					"type":       "tool_execution_start",
					"toolCallId": str(block["id"]),
					"toolName":   str(block["name"]),
				})
			}
		}
	}
}

// translateToolResults closes tool calls from user-frame tool_result blocks.
func translateToolResults(v any, b *streamCmdBridge) {
	msg, ok := v.(map[string]any)
	if !ok {
		return
	}
	content, ok := msg["content"].([]any)
	if !ok {
		return
	}
	for _, blockAny := range content {
		block, ok := blockAny.(map[string]any)
		if !ok {
			continue
		}
		if blockType, _ := block["type"].(string); blockType != "tool_result" {
			continue
		}
		b.emit(map[string]any{
			"type":       "tool_execution_end",
			"toolCallId": str(block["tool_use_id"]),
			"isError":    isTrue(block["is_error"]),
			"result":     contentText(block["content"]),
		})
	}
}

func (d *claudeDialect) translateResult(raw map[string]any, b *streamCmdBridge) {
	// usage/cost live on the result frame (total_cost_usd is documented).
	usage, _ := raw["usage"].(map[string]any)
	costTotal, _ := raw["total_cost_usd"].(float64)
	endMsgs := []any{map[string]any{
		"role": "assistant",
		"usage": map[string]any{
			"input":  intNum(usage["input_tokens"]),
			"output": intNum(usage["output_tokens"]),
			"cost":   map[string]any{"total": costTotal},
		},
	}}
	isError := isTrue(raw["is_error"])
	subtype, _ := raw["subtype"].(string)
	if isError || strings.HasPrefix(subtype, "error") {
		errMsg := str(raw["result"])
		if errMsg == "" {
			errMsg = subtype
		}
		b.emit(map[string]any{"type": "turn_failed", "error": errMsg})
		return
	}
	b.emit(map[string]any{"type": "agent_end", "messages": endMsgs})
}

func textDeltaFrame(delta string) map[string]any {
	return map[string]any{
		"type":                  "message_update",
		"assistantMessageEvent": map[string]any{"type": "text_delta", "delta": delta},
	}
}

func thinkingDeltaFrame(delta string) map[string]any {
	return map[string]any{
		"type":                  "message_update",
		"assistantMessageEvent": map[string]any{"type": "thinking_delta", "delta": delta},
	}
}
