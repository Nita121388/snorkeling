// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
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
// codex adapter (F-1213 Pack 4)
//
// codex has no persistent stdin protocol: each turn is one short-lived
// `codex exec` process. Launch shape (official public Codex CLI only; the
// subprocess runs with the user's own logged-in CLI session):
//
//	codex exec --json --skip-git-repo-check [--model <model>] [--image <file>]... <prompt>
//	codex exec resume <threadId> --json --skip-git-repo-check [--image <file>]... <prompt>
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
		// P1/P3 capability bits. Codex exec accepts --model, `exec resume
		// <threadId>` and --image <file> (base64 attachments are materialized
		// to per-turn temp files). No dynamic slash registry / no runtime model
		// switch / no steering via the per-turn exec bridge. Thinking-effort
		// wiring stays off until a UI entry feeds it (-c
		// model_reasoning_effort would be dead argv without one).
		SupportsStartupModel:    true,
		SupportsSlashCommands:   false,
		SupportsImages:          true,
		SupportsSteer:           false,
		SupportsResume:          true,
		PersistedTranscriptMode: "native",
		StaticModels:            codexStaticModels(),
		CLIBinary:               "codex",
		CLIAvailable:            ProbeCLIAvailable("codex"),
		UnavailableHint:         "Install Codex (npm i -g @openai/codex), log in, and retry",
	}
}

// ---------------------------------------------------------------------------
// static models (B3-A)
// ---------------------------------------------------------------------------

// codexDefaultModels is the fallback preset list when Codex's own model
// cache is unavailable. Keep in sync with the codex builtin manifest
// (pkg/agentplugin/builtin/builtin.go).
var codexDefaultModels = []ModelPreset{
	{ID: "gpt-5.5", Name: "GPT-5.5"},
	{ID: "gpt-5.4", Name: "GPT-5.4"},
	{ID: "gpt-5.4-mini", Name: "GPT-5.4 Mini"},
	{ID: "gpt-5.3-codex", Name: "GPT-5.3 Codex"},
	{ID: "gpt-5.2", Name: "GPT-5.2"},
}

// codexConfigDir resolves the codex home directory (CODEX_HOME or ~/.codex).
func codexConfigDir() string {
	if v := strings.TrimSpace(os.Getenv("CODEX_HOME")); v != "" {
		return v
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".codex")
}

// codexStaticModels lists the model presets offered for pre-session model
// selection. codex exec has no dynamic registry, but Codex persists its own
// catalog in <CODEX_HOME>/models_cache.json (visibility=list entries), and
// the user's default model in the root config.toml `model` key. When neither
// is present the built-in fallback presets are returned.
func codexStaticModels() []ModelPreset {
	return codexStaticModelsFrom(codexConfigDir())
}

// codexStaticModelsFrom is codexStaticModels against an explicit config dir
// (split out for offline tests).
func codexStaticModelsFrom(dir string) []ModelPreset {
	var cache struct {
		Models []struct {
			Slug        string `json:"slug"`
			DisplayName string `json:"display_name"`
			Visibility  string `json:"visibility"`
		} `json:"models"`
	}
	var out []ModelPreset
	if data, err := os.ReadFile(filepath.Join(dir, "models_cache.json")); err == nil {
		if json.Unmarshal(data, &cache) == nil {
			for _, m := range cache.Models {
				// "hide" entries are internal/unlisted; only advertise listable ones.
				if m.Slug == "" || (m.Visibility != "" && m.Visibility != "list") {
					continue
				}
				name := m.DisplayName
				if name == "" {
					name = m.Slug
				}
				out = append(out, ModelPreset{ID: m.Slug, Name: name})
			}
		}
	}
	// The configured model may be a custom-provider model that is not in the
	// official cache; keep it selectable and first in the list.
	if configured := codexRootModel(filepath.Join(dir, "config.toml")); configured != "" && !containsModelPreset(out, configured) {
		out = append([]ModelPreset{{ID: configured, Name: configured}}, out...)
	}
	if len(out) == 0 {
		return codexDefaultModels
	}
	return out
}

// codexRootModel reads the top-level `model = "..."` from config.toml. Only
// the root table is relevant; `model =` under [profiles.*] or
// [model_providers.*] must not win, so the scan stops at the first table
// header. Keys like `model_reasoning_effort` are rejected by requiring `=`
// right after the key.
func codexRootModel(path string) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(data), "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "[") {
			return "" // tables have started; the root model has been passed
		}
		if !strings.HasPrefix(trimmed, "model") {
			continue
		}
		rest := strings.TrimSpace(trimmed[len("model"):])
		if !strings.HasPrefix(rest, "=") {
			continue
		}
		value := strings.TrimSpace(rest[1:])
		if idx := strings.Index(value, "#"); idx >= 0 {
			value = strings.TrimSpace(value[:idx])
		}
		if len(value) >= 2 && (value[0] == '"' || value[0] == '\'') {
			quote := value[0]
			if end := strings.IndexByte(value[1:], quote); end >= 0 {
				return value[1 : 1+end]
			}
		}
	}
	return ""
}

// containsModelPreset reports whether the preset list already carries an id.
func containsModelPreset(list []ModelPreset, id string) bool {
	for _, m := range list {
		if m.ID == id {
			return true
		}
	}
	return false
}

// ---------------------------------------------------------------------------
// image attachments (B3-A)
// ---------------------------------------------------------------------------

// codexImageExt maps an image mime type onto the temp-file extension codex
// should see for the attachment ("" for unknown types: codex sniffs them).
func codexImageExt(mimeType string) string {
	switch strings.ToLower(strings.TrimSpace(mimeType)) {
	case "image/png":
		return ".png"
	case "image/jpeg", "image/jpg":
		return ".jpg"
	case "image/gif":
		return ".gif"
	case "image/webp":
		return ".webp"
	default:
		return ""
	}
}

// codexMaterializeImages writes the base64 image attachments of one turn to
// temp files (mode 0600) so they can be passed as repeatable
// `--image <file>` argv values: codex exec takes image paths, not inline
// base64. The returned cleanup removes every written file and is a no-op for
// the zero-image path.
func codexMaterializeImages(images []ImageContent) ([]string, func(), error) {
	if len(images) == 0 {
		return nil, func() {}, nil
	}
	var files []string
	cleanup := func() {
		for _, f := range files {
			_ = os.Remove(f)
		}
	}
	for _, img := range images {
		data, err := base64.StdEncoding.DecodeString(strings.TrimSpace(img.Data))
		if err != nil {
			cleanup()
			return nil, nil, fmt.Errorf("decode image attachment: %w", err)
		}
		f, err := os.CreateTemp("", "snorkeling-codex-img-*"+codexImageExt(img.MimeType))
		if err != nil {
			cleanup()
			return nil, nil, fmt.Errorf("create image temp file: %w", err)
		}
		_ = f.Chmod(0o600)
		if _, err := f.Write(data); err != nil {
			_ = f.Close()
			_ = os.Remove(f.Name())
			cleanup()
			return nil, nil, fmt.Errorf("write image temp file: %w", err)
		}
		if err := f.Close(); err != nil {
			_ = os.Remove(f.Name())
			cleanup()
			return nil, nil, fmt.Errorf("close image temp file: %w", err)
		}
		files = append(files, f.Name())
	}
	return files, cleanup, nil
}

// codexBuildArgv builds the per-turn argv. resumeThreadId is the thread being
// continued ("" for the first turn); imageFiles are the temp files the base64
// attachments were materialized into (repeatable `--image <file>`, accepted
// both on the first turn and on `exec resume`).
func codexBuildArgv(opts StartOptions, resumeThreadId string, prompt string, imageFiles []string) []string {
	argv := []string{"exec"}
	if resumeThreadId != "" {
		argv = append(argv, "resume", resumeThreadId)
	}
	argv = append(argv, "--json", "--skip-git-repo-check")
	if opts.Model != "" {
		argv = append(argv, "--model", opts.Model)
	}
	for _, file := range imageFiles {
		argv = append(argv, "--image", file)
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

// codexSpawnTurn builds the production per-turn spawner. The child is put
// in a process tree scope (process group on Unix, kill-on-close Job Object
// on Windows) so abort terminates the whole spawned tree, not just the
// `codex` process itself (codex spawns node/powershell/cargo children that
// would otherwise survive a bare Process.Kill).
func codexSpawnTurn(s *Session, opts StartOptions, currentThread func() string) func(prompt string, images []ImageContent) (*codexTurnProc, error) {
	return func(prompt string, images []ImageContent) (*codexTurnProc, error) {
		imageFiles, cleanupImages, err := codexMaterializeImages(images)
		if err != nil {
			return nil, err
		}
		ok := false
		defer func() {
			if !ok {
				cleanupImages()
			}
		}()
		argv := codexBuildArgv(opts, currentThread(), prompt, imageFiles)
		cmd := exec.Command("codex", argv...)
		if opts.ProjectPath != "" {
			cmd.Dir = opts.ProjectPath
		}
		cmd.Env = MergeProcessEnv(os.Environ(), opts.Env)
		SetupChildSysProc(cmd)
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
		untrackTree := TrackProcessTree(cmd.Process.Pid)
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
		ok = true
		return &codexTurnProc{
			out:  stdout,
			kill: func() { _ = KillProcessTree(cmd.Process.Pid) },
			done: func() {
				_, _ = cmd.Process.Wait()
				untrackTree()
				// The attachment temp files live exactly as long as the turn
				// process that reads them.
				cleanupImages()
			},
		}, nil
	}
}

// codexQueuedTurn is one follow-up message waiting for the current turn to
// finish (message plus any attachments, so follow_up keeps its images).
type codexQueuedTurn struct {
	message string
	images  []ImageContent
}

// codexBridge bridges a Session to per-turn codex exec processes.
type codexBridge struct {
	s     *Session
	emitW io.WriteCloser
	opts  StartOptions
	spawn func(prompt string, images []ImageContent) (*codexTurnProc, error)

	mu        sync.Mutex
	threadID  string
	cur       *codexTurnProc
	curActive bool
	// itemText / itemOut (guarded by mu) track per-item streaming state within
	// the current turn: codex repeats the accumulated text/output on every
	// item.updated frame, so only the growth is emitted as deltas.
	itemText map[string]string
	itemOut  map[string]int
	// followUps holds messages queued while a turn ran (followUp semantics);
	// each fires as its own turn when the current one ends.
	followUps []codexQueuedTurn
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
			b.startTurn(id, str(frame["message"]), decodeImages(frame["images"]), "")
		case "follow_up":
			// codex exec takes the prompt as an argv value, so a message can
			// never be injected into a running process: follow_up queues it
			// for the next turn instead (attachments ride along).
			b.mu.Lock()
			b.followUps = append(b.followUps, codexQueuedTurn{
				message: str(frame["message"]),
				images:  decodeImages(frame["images"]),
			})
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
func (b *codexBridge) startTurn(id string, message string, images []ImageContent, source string) {
	b.mu.Lock()
	prev := b.cur
	prevActive := b.curActive
	b.mu.Unlock()
	if prev != nil && prevActive {
		b.respond(id, false, map[string]any{"error": "agent is busy: a codex turn is still running"})
		return
	}
	proc, err := b.spawn(message, images)
	if err != nil {
		b.respond(id, false, map[string]any{"error": err.Error()})
		return
	}
	b.mu.Lock()
	b.cur = proc
	b.curActive = true
	b.itemText = nil
	b.itemOut = nil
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
		b.emit(map[string]any{"type": "turn_failed", "error": codexFailureError(b, "codex exited before the turn completed")})
	}
	// Fire queued follow-up messages as their own turns.
	for _, queue := range queued {
		b.startTurn("followup", queue.message, queue.images, "followUp")
	}
}

// codexTranslateEvent maps one codex --json event onto pi frames. Returns true
// when the event terminated the turn (turn.completed / turn.failed / error).
// Full mapping per design §2.4: reasoning / agent_message stream incremental
// deltas (codex repeats the accumulated text), command_execution / file_change
// / mcp_tool_call map onto the structured ToolCall lifecycle, and failure
// frames carry the stderr tail summary.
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
		case "command_execution":
			b.outputDeltaFor(str(item["id"]), str(item["aggregated_output"])) // baseline the output length
			b.emit(map[string]any{
				"type":       "tool_execution_start",
				"toolCallId": str(item["id"]),
				"toolName":   "bash",
				"args":       str(item["command"]),
			})
		case "file_change":
			b.emit(map[string]any{
				"type":       "tool_execution_start",
				"toolCallId": str(item["id"]),
				"toolName":   "file_change",
				"args":       codexFileChangePaths(item),
			})
		case "mcp_tool_call":
			b.emit(map[string]any{
				"type":       "tool_execution_start",
				"toolCallId": str(item["id"]),
				"toolName":   codexMcpToolName(item),
				"args":       item["arguments"],
			})
		case "web_search":
			b.emit(map[string]any{
				"type":       "tool_execution_start",
				"toolCallId": str(item["id"]),
				"toolName":   kind,
				"args":       item["command"],
			})
		}
	case "item.updated":
		item, _ := raw["item"].(map[string]any)
		if item == nil {
			return false
		}
		switch kind, _ := item["type"].(string); kind {
		case "agent_message":
			if d := b.textDeltaFor(str(item["id"]), str(item["text"])); d != "" {
				b.emit(textDeltaFrame(d))
			}
		case "reasoning":
			if d := b.textDeltaFor(str(item["id"]), codexReasoningText(item)); d != "" {
				b.emit(thinkingDeltaFrame(d))
			}
		case "command_execution":
			if d := b.outputDeltaFor(str(item["id"]), str(item["aggregated_output"])); d != "" {
				b.emit(map[string]any{
					"type":          "tool_execution_update",
					"toolCallId":    str(item["id"]),
					"toolName":      "bash",
					"partialResult": d,
				})
			}
		}
	case "item.completed":
		item, _ := raw["item"].(map[string]any)
		if item == nil {
			return false
		}
		switch kind, _ := item["type"].(string); kind {
		case "agent_message":
			if d := b.textDeltaFor(str(item["id"]), str(item["text"])); d != "" {
				b.emit(textDeltaFrame(d))
			}
		case "reasoning":
			if d := b.textDeltaFor(str(item["id"]), codexReasoningText(item)); d != "" {
				b.emit(thinkingDeltaFrame(d))
			}
		case "command_execution":
			b.emit(map[string]any{
				"type":       "tool_execution_end",
				"toolCallId": str(item["id"]),
				"toolName":   "bash",
				"isError":    codexItemFailed(item),
				"result":     codexCommandDetail(str(item["command"]), str(item["aggregated_output"])),
			})
		case "file_change":
			b.emit(map[string]any{
				"type":       "tool_execution_end",
				"toolCallId": str(item["id"]),
				"toolName":   "file_change",
				"isError":    codexItemFailed(item),
				"result":     codexFileChangePaths(item),
			})
		case "mcp_tool_call":
			b.emit(map[string]any{
				"type":       "tool_execution_end",
				"toolCallId": str(item["id"]),
				"toolName":   codexMcpToolName(item),
				"isError":    codexItemFailed(item),
				"result":     firstNonEmpty(str(item["aggregated_output"]), str(item["message"]), str(item["text"])),
			})
		case "web_search":
			b.emit(map[string]any{
				"type":       "tool_execution_end",
				"toolCallId": str(item["id"]),
				"toolName":   kind,
				"isError":    codexItemFailed(item),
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
		b.emit(map[string]any{"type": "turn_failed", "error": codexFailureError(b, errMsg)})
		return true
	case "error":
		errMsg := str(raw["message"])
		if errMsg == "" {
			errMsg = "codex error"
		}
		b.emit(map[string]any{"type": "turn_failed", "error": codexFailureError(b, errMsg)})
		return true
	}
	return false
}

// textDeltaFor returns the incremental text for one streaming item, tracking
// the last emitted value per item id so codex's repeated accumulated-text
// frames only emit the new suffix (never the full text again). Guarded by
// the bridge mutex because startTurn resets the state from another
// goroutine.
func (b *codexBridge) textDeltaFor(itemID, text string) string {
	if text == "" {
		return ""
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.itemText == nil {
		b.itemText = map[string]string{}
	}
	prev, seen := b.itemText[itemID]
	b.itemText[itemID] = text
	if seen && text == prev {
		return ""
	}
	if seen && strings.HasPrefix(text, prev) {
		return text[len(prev):]
	}
	return text
}

// outputDeltaFor returns the aggregated_output growth for one
// command_execution item (the new tail since the last frame), used for
// ToolCallUpdate partial results.
func (b *codexBridge) outputDeltaFor(itemID, output string) string {
	if output == "" {
		return ""
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.itemOut == nil {
		b.itemOut = map[string]int{}
	}
	prevLen := b.itemOut[itemID]
	b.itemOut[itemID] = len(output)
	if len(output) <= prevLen {
		return ""
	}
	return output[prevLen:]
}

// codexItemFailed reports whether a completed item ended in a failure state.
func codexItemFailed(item map[string]any) bool {
	if status, _ := item["status"].(string); status == "failed" || status == "error" {
		return true
	}
	if exitCode, ok := item["exit_code"].(float64); ok && exitCode != 0 {
		return true
	}
	return false
}

// codexMcpToolName renders "<server>/<tool>" for one mcp_tool_call item.
func codexMcpToolName(item map[string]any) string {
	server := str(item["server"])
	tool := str(item["tool"])
	if server == "" {
		return tool
	}
	return server + "/" + tool
}

// codexFileChangePaths renders the change list of one file_change item as
// newline-joined paths.
func codexFileChangePaths(item map[string]any) string {
	changes, _ := item["changes"].([]any)
	paths := make([]string, 0, len(changes))
	for _, c := range changes {
		if m, ok := c.(map[string]any); ok {
			paths = append(paths, str(m["path"]))
		}
	}
	return joinNonEmpty(paths)
}

// codexOutputDetailCap bounds the aggregated_output tail embedded in a
// command_execution tool call Detail. Kept below previewAny's 2000-char cap
// so the JSON-quoted detail (quotes + escaped newlines) is never re-truncated
// from the head after we tail-truncated it.
const codexOutputDetailCap = 1500

// codexCommandDetail renders one bash tool call's Detail: the command line
// followed by the tail of the aggregated output (tail-truncated so long runs
// keep the most recent lines).
func codexCommandDetail(command, output string) string {
	if output == "" {
		return command
	}
	budget := codexOutputDetailCap - len(command) - 1
	if budget < 0 {
		budget = 0
	}
	if len(output) > budget {
		output = output[len(output)-budget:]
	}
	return command + "\n" + output
}

// codexStderrTailLimit bounds the stderr tail embedded in TurnFailed errors.
const codexStderrTailLimit = 4 * 1024

// codexStderrTailSummary renders the last codexStderrTailLimit bytes of the
// session's bounded stderr buffer.
func codexStderrTailSummary(s *Session) string {
	tail := strings.TrimSpace(s.StderrTail())
	if tail == "" {
		return ""
	}
	if len(tail) > codexStderrTailLimit {
		tail = tail[len(tail)-codexStderrTailLimit:]
	}
	return tail
}

// codexFailureError composes a TurnFailed error message with the session's
// stderr tail (the process's last words) appended.
func codexFailureError(b *codexBridge, msg string) string {
	if b == nil || b.s == nil {
		return msg
	}
	if tail := codexStderrTailSummary(b.s); tail != "" {
		return msg + "\nstderr tail:\n" + tail
	}
	return msg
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
// ({input_tokens, cached_input_tokens, output_tokens}; some versions report
// arrays of per-turn usage objects).
func codexUsageMessage(v any) map[string]any {
	input, output, cached := 0, 0, 0
	if usage, ok := v.(map[string]any); ok {
		input = codexTokenCount(usage["input_tokens"])
		output = codexTokenCount(usage["output_tokens"])
		cached = codexTokenCount(usage["cached_input_tokens"])
	}
	return map[string]any{
		"role": "assistant",
		"usage": map[string]any{
			"input":     input,
			"output":    output,
			"cacheRead": cached,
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
