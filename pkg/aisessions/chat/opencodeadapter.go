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
	"sort"
	"strconv"
	"strings"
	"sync"
)

// ---------------------------------------------------------------------------
// opencode adapter (agent-plugins P2, design §2.5)
//
// opencode has no persistent stdin protocol either: each turn is one short
// `opencode run` process, mirrored on the codex per-turn bridge architecture.
// Launch shape (official public OpenCode CLI only; the subprocess runs with
// the user's own logged-in CLI session):
//
//	opencode run --format json [--session <id>] [--model <provider/model>] <prompt>
//
// Wire format (JSON event stream on stdout, one event per line):
//
//	{"type":"session","sessionID":"ses_..."}       session id capture
//	{"type":"text","text":"..."}                    assistant text delta
//	{"type":"tool_use","id":..,"tool":..,"input":..} tool call starts
//	{"type":"step_finish","usage":{...}}           step (turn) finished
//
// The current Session (pi frame vocabulary) sits in front; the bridge
// translates events both ways. The session id captured from the stream
// surfaces through get_state and the thread_started frame so the SSE handler
// can PromoteSession mid-turn (B1).
// ---------------------------------------------------------------------------

type opencodeAdapter struct{}

// NewOpencodeAdapter builds the opencode chat provider.
func NewOpencodeAdapter() Provider { return &opencodeAdapter{} }

func (a *opencodeAdapter) Source() string { return SourceOpencode }

func (a *opencodeAdapter) Capabilities() Capabilities {
	return Capabilities{
		SupportsStreaming:   true,
		SupportsAbort:       true,
		SupportsSetModel:    false,
		SupportsSetThinking: false,
		SupportsAskUser:     false,
		ProtocolStability:   "beta",
		// Design §2.2 matrix: opencode run accepts --model at startup and
		// --session to resume; no runtime model switch, no slash registry, no
		// GUI image input, no steering.
		SupportsStartupModel:    true,
		SupportsSlashCommands:   false,
		SupportsImages:          false,
		SupportsSteer:           false,
		SupportsResume:          true,
		PersistedTranscriptMode: "native",
		StaticModels:            opencodeStaticModels(),
		CLIBinary:               "opencode",
		CLIAvailable:            ProbeCLIAvailable("opencode"),
		UnavailableHint:         "Install OpenCode (https://opencode.ai), log in, and retry",
	}
}

// ---------------------------------------------------------------------------
// static models (B3-A)
// ---------------------------------------------------------------------------

// opencodeDefaultModels is the fallback preset list when neither opencode's
// config nor its recent-model state file lists any models. OpenCode models
// are provider-qualified ("provider/model"), and the full string is what
// `opencode run --model` expects. Keep in sync with the opencode builtin
// manifest (pkg/agentplugin/builtin/builtin.go).
var opencodeDefaultModels = []ModelPreset{
	{ID: "anthropic/claude-sonnet-4-5", Name: "Claude Sonnet 4.5", Provider: "anthropic"},
	{ID: "openai/gpt-5.2", Name: "GPT-5.2", Provider: "openai"},
	{ID: "google/gemini-3.1-pro", Name: "Gemini 3.1 Pro", Provider: "google"},
}

// resolveOpencodeConfigDir mirrors the launcher catalog's opencode dir lookup
// (OPENCODE_HOME / OPENCODE_CONFIG_DIR, then XDG_CONFIG_HOME, then
// ~/.config/opencode).
func resolveOpencodeConfigDir() string {
	for _, envVar := range []string{"OPENCODE_HOME", "OPENCODE_CONFIG_DIR"} {
		if v := strings.TrimSpace(os.Getenv(envVar)); v != "" {
			return v
		}
	}
	if v := strings.TrimSpace(os.Getenv("XDG_CONFIG_HOME")); v != "" {
		return filepath.Join(v, "opencode")
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".config", "opencode")
}

// resolveOpencodeStateDir mirrors the launcher catalog's opencode state dir
// (XDG_STATE_HOME, then ~/.local/state/opencode).
func resolveOpencodeStateDir() string {
	if v := strings.TrimSpace(os.Getenv("XDG_STATE_HOME")); v != "" {
		return filepath.Join(v, "opencode")
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".local", "state", "opencode")
}

// opencodeStaticModels lists the model presets offered for pre-session model
// selection. opencode run has no dynamic registry in-process, so the list is
// read from the user's own files: models declared in opencode.json (or
// opencode.jsonc) providers plus the favorite/recent entries in its state
// model.json (~/.local/state/opencode/model.json). With nothing configured
// the built-in fallback presets are returned.
func opencodeStaticModels() []ModelPreset {
	return opencodeStaticModelsFrom(resolveOpencodeConfigDir(), resolveOpencodeStateDir())
}

// opencodeConfigFile is the subset of opencode.json[c] that declares models.
type opencodeConfigFile struct {
	Model    string `json:"model"`
	Provider map[string]struct {
		Models map[string]struct {
			Name string `json:"name"`
		} `json:"models"`
	} `json:"provider"`
}

// opencodeStateFile is the subset of the opencode state model.json that
// records the user's picked models.
type opencodeStateFile struct {
	Favorite []opencodeStateModel `json:"favorite"`
	Recent   []opencodeStateModel `json:"recent"`
}

type opencodeStateModel struct {
	ProviderID string `json:"providerID"`
	ModelID    string `json:"modelID"`
}

// opencodeStaticModelsFrom is opencodeStaticModels against explicit dirs
// (split out for offline tests).
func opencodeStaticModelsFrom(configDir, stateDir string) []ModelPreset {
	var out []ModelPreset
	appendPreset := func(id, name, provider string) {
		if id == "" || containsModelPreset(out, id) {
			return
		}
		if name == "" {
			name = id
		}
		out = append(out, ModelPreset{ID: id, Name: name, Provider: provider})
	}

	var cfg opencodeConfigFile
	if data, err := os.ReadFile(filepath.Join(configDir, "opencode.json")); err == nil {
		if json.Unmarshal(data, &cfg) != nil {
			// opencode.jsonc with comments is not plain JSON; fall back to the
			// presets/state instead of failing the capability probe.
			cfg = opencodeConfigFile{}
		}
	}
	if len(cfg.Provider) > 0 {
		providers := make([]string, 0, len(cfg.Provider))
		for p := range cfg.Provider {
			providers = append(providers, p)
		}
		sort.Strings(providers)
		for _, p := range providers {
			ids := make([]string, 0, len(cfg.Provider[p].Models))
			for id := range cfg.Provider[p].Models {
				ids = append(ids, id)
			}
			sort.Strings(ids)
			for _, id := range ids {
				appendPreset(p+"/"+id, cfg.Provider[p].Models[id].Name, p)
			}
		}
	}
	// A configured root model (provider/model or bare id) wins as the first
	// entry, like the root config.toml model does for codex. An entry already
	// discovered from the provider list keeps its friendly name.
	if configured := strings.TrimSpace(cfg.Model); configured != "" {
		var head *ModelPreset
		var kept []ModelPreset
		for _, m := range out {
			if m.ID == configured {
				found := m
				head = &found
				continue
			}
			kept = append(kept, m)
		}
		if head == nil {
			provider := ""
			if idx := strings.LastIndex(configured, "/"); idx >= 0 {
				provider = configured[:idx]
			}
			head = &ModelPreset{ID: configured, Name: configured, Provider: provider}
		}
		out = append([]ModelPreset{*head}, kept...)
	}

	// OpenCode's lightweight state file records the models the user actually
	// picked (favorite before recent); capture them as provider/model.
	var state opencodeStateFile
	if data, err := os.ReadFile(filepath.Join(stateDir, "model.json")); err == nil && json.Unmarshal(data, &state) == nil {
		addEntry := func(providerID, modelID string) {
			providerID = strings.TrimSpace(providerID)
			modelID = strings.TrimSpace(modelID)
			if modelID == "" {
				return
			}
			canonical := modelID
			if providerID != "" && !strings.Contains(modelID, "/") {
				canonical = providerID + "/" + modelID
			}
			appendPreset(canonical, modelID, providerID)
		}
		for _, e := range state.Favorite {
			addEntry(e.ProviderID, e.ModelID)
		}
		for _, e := range state.Recent {
			addEntry(e.ProviderID, e.ModelID)
		}
	}

	if len(out) == 0 {
		return opencodeDefaultModels
	}
	return out
}

// opencodeBuildArgv builds the per-turn argv. resumeSessionID is the opencode
// session being continued ("" for the first turn).
func opencodeBuildArgv(opts StartOptions, resumeSessionID string, prompt string) []string {
	argv := []string{"run", "--format", "json"}
	if resumeSessionID != "" {
		argv = append(argv, "--session", resumeSessionID)
	}
	if opts.Model != "" {
		argv = append(argv, "--model", opts.Model)
	}
	return append(argv, prompt)
}

func (a *opencodeAdapter) Start(ctx context.Context, opts StartOptions) (*Session, error) {
	if _, err := exec.LookPath("opencode"); err != nil {
		return nil, fmt.Errorf("E_VENDOR_UNAVAILABLE: opencode CLI not found in PATH; install OpenCode (https://opencode.ai), log in, and retry")
	}
	stdinR, stdinW := io.Pipe()
	stdoutR, stdoutW := io.Pipe()
	s := NewSessionWithIO(SourceOpencode, opts, stdinW, stdoutR)
	setBridgeMapper(s)
	b := &opencodeBridge{
		s:         s,
		emitW:     stdoutW,
		opts:      opts,
		sessionID: opts.SessionID,
	}
	b.spawn = opencodeSpawnTurn(s, opts, func() string {
		b.mu.Lock()
		defer b.mu.Unlock()
		return b.sessionID
	})
	go b.pumpCommands(stdinR)
	return s, nil
}

// opencodeTurnProc is one running `opencode run` turn.
type opencodeTurnProc struct {
	out  io.Reader
	kill func()
	done func() // reap (cmd.Wait); safe after out reaches EOF
}

// opencodeSpawnTurn builds the production per-turn spawner. Like codex, the
// child gets a process-tree scope so abort leaves no orphaned node children.
func opencodeSpawnTurn(s *Session, opts StartOptions, currentSession func() string) func(prompt string) (*opencodeTurnProc, error) {
	return func(prompt string) (*opencodeTurnProc, error) {
		argv := opencodeBuildArgv(opts, currentSession(), prompt)
		cmd := exec.Command("opencode", argv...)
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
			return nil, fmt.Errorf("spawn opencode: %w", err)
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
		return &opencodeTurnProc{
			out:  stdout,
			kill: func() { _ = KillProcessTree(cmd.Process.Pid) },
			done: func() {
				_, _ = cmd.Process.Wait()
				untrackTree()
			},
		}, nil
	}
}

// opencodeOpenTool is one tool call still awaiting its ToolCallEnd.
type opencodeOpenTool struct {
	id   string
	name string
}

// opencodeBridge bridges a Session to per-turn opencode run processes.
type opencodeBridge struct {
	s     *Session
	emitW io.WriteCloser
	opts  StartOptions
	spawn func(prompt string) (*opencodeTurnProc, error)

	mu        sync.Mutex
	sessionID string
	cur       *opencodeTurnProc
	curActive bool
	// openTools / toolSeq (guarded by mu) track the tool calls started in the
	// current turn so step_finish can close them and anonymous tool_use
	// frames get a stable id.
	openTools []opencodeOpenTool
	toolSeq   int
	// followUps holds messages queued while a turn ran; each fires as its own
	// turn when the current one ends.
	followUps []string
}

func (b *opencodeBridge) getSessionID() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.sessionID
}

func (b *opencodeBridge) setSessionID(id string) {
	if id == "" {
		return
	}
	b.mu.Lock()
	b.sessionID = id
	b.mu.Unlock()
}

func (b *opencodeBridge) emit(frame map[string]any) {
	line, err := json.Marshal(frame)
	if err != nil {
		return
	}
	_, _ = b.emitW.Write(append(line, '\n'))
}

func (b *opencodeBridge) respond(id string, success bool, data map[string]any) {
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
func (b *opencodeBridge) pumpCommands(r io.Reader) {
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
			b.startTurn(id, str(frame["message"]))
		case "follow_up":
			// opencode run takes the prompt as an argv value, so a message can
			// never be injected into a running process: queue it for the next
			// turn instead.
			b.mu.Lock()
			b.followUps = append(b.followUps, str(frame["message"]))
			b.mu.Unlock()
			b.respond(id, true, nil)
		case "steer":
			b.respond(id, false, map[string]any{"error": "opencode does not support steering a running turn; use followUp to queue the next message"})
		case "get_state":
			b.respond(id, true, map[string]any{
				"sessionId":    b.getSessionID(),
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

// startTurn spawns one opencode run process and streams its events.
func (b *opencodeBridge) startTurn(id string, message string) {
	b.mu.Lock()
	prev := b.cur
	prevActive := b.curActive
	b.mu.Unlock()
	if prev != nil && prevActive {
		b.respond(id, false, map[string]any{"error": "agent is busy: an opencode turn is still running"})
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
	b.openTools = nil
	b.mu.Unlock()

	b.respond(id, true, nil)
	b.emit(map[string]any{"type": "turn_start", "turnId": id})
	b.emit(map[string]any{
		"type":    "message_start",
		"message": map[string]any{"role": "user", "content": message},
	})
	go b.pumpTurn(proc)
}

// pumpTurn streams one opencode turn's JSON events and finishes the turn
// exactly once (agent_end on step_finish, turn_failed on EOF).
func (b *opencodeBridge) pumpTurn(proc *opencodeTurnProc) {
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
		if opencodeTranslateEvent(raw, b) {
			ended = true
		}
	}
	// EOF: reap the process and finish the turn if opencode did not.
	proc.done()
	b.mu.Lock()
	b.curActive = false
	b.cur = nil
	queued := b.followUps
	b.followUps = nil
	b.mu.Unlock()
	if !ended {
		b.emit(map[string]any{"type": "turn_failed", "error": opencodeFailureError(b, "opencode exited before the turn completed")})
	}
	for _, msg := range queued {
		b.startTurn("followup", msg)
	}
}

// opencodeTranslateEvent maps one opencode JSON event onto pi frames. Returns
// true when the event terminated the turn (step_finish).
func opencodeTranslateEvent(raw map[string]any, b *opencodeBridge) bool {
	typ, _ := raw["type"].(string)
	if sid := opencodeSessionID(raw); sid != "" && (typ == "session" || sid != b.getSessionID()) {
		b.setSessionID(sid)
		b.emit(map[string]any{"type": "agent_start", "sessionid": sid})
	}
	switch typ {
	case "session":
		// session id already captured + surfaced above.
	case "text":
		if delta := str(raw["text"]); delta != "" {
			b.emit(textDeltaFrame(delta))
		}
	case "tool_use":
		b.translateToolUse(raw)
	case "step_finish":
		b.closeOpenTools()
		b.emit(map[string]any{"type": "agent_end", "messages": []any{opencodeUsageMessage(raw["usage"])}})
		return true
	}
	return false
}

// opencodeSessionID extracts the opencode session id from a frame carrying
// one (the dedicated session event or any frame tagged with it).
func opencodeSessionID(raw map[string]any) string {
	if sid := str(raw["sessionID"]); sid != "" {
		return sid
	}
	return str(raw["sessionId"])
}

// translateToolUse maps one tool_use event onto the ToolCall lifecycle. A
// tool_use frame carrying an explicit completed/failed status closes the call
// immediately (start + end); otherwise the call stays open until step_finish.
func (b *opencodeBridge) translateToolUse(raw map[string]any) {
	b.mu.Lock()
	id := str(raw["id"])
	if id == "" {
		b.toolSeq++
		id = "tool-" + strconv.Itoa(b.toolSeq)
	}
	b.openTools = append(b.openTools, opencodeOpenTool{id: id})
	b.mu.Unlock()
	toolName := firstNonEmpty(str(raw["tool"]), str(raw["name"]))
	b.setOpenToolName(id, toolName)
	args := raw["input"]
	if args == nil {
		args = raw["arguments"]
	}
	b.emit(map[string]any{
		"type":       "tool_execution_start",
		"toolCallId": id,
		"toolName":   toolName,
		"args":       args,
	})
	status := str(raw["status"])
	if status == "completed" || status == "failed" {
		b.finishTool(id, toolName, status == "failed", firstNonEmpty(str(raw["output"]), str(raw["result"]), str(raw["message"])))
	}
}

// setOpenToolName records the display name of a tool call just registered by
// translateToolUse (the id is minted under the lock before the name is known).
func (b *opencodeBridge) setOpenToolName(id, name string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for i := range b.openTools {
		if b.openTools[i].id == id {
			b.openTools[i].name = name
			return
		}
	}
}

// finishTool emits the ToolCallEnd for one open tool call and drops it from
// the open set.
func (b *opencodeBridge) finishTool(id, toolName string, isError bool, result string) {
	b.mu.Lock()
	for i, open := range b.openTools {
		if open.id == id {
			b.openTools = append(b.openTools[:i], b.openTools[i+1:]...)
			break
		}
	}
	b.mu.Unlock()
	b.emit(map[string]any{
		"type":       "tool_execution_end",
		"toolCallId": id,
		"toolName":   toolName,
		"isError":    isError,
		"result":     result,
	})
}

// closeOpenTools ends every tool call still open when the step finishes.
func (b *opencodeBridge) closeOpenTools() {
	b.mu.Lock()
	open := b.openTools
	b.openTools = nil
	b.mu.Unlock()
	for _, tool := range open {
		b.emit(map[string]any{
			"type":       "tool_execution_end",
			"toolCallId": tool.id,
			"toolName":   tool.name,
			"result":     "",
		})
	}
}

// opencodeFailureError composes a TurnFailed error message with the session's
// stderr tail (last 4 KiB) appended.
func opencodeFailureError(b *opencodeBridge, msg string) string {
	if b == nil || b.s == nil {
		return msg
	}
	if tail := codexStderrTailSummary(b.s); tail != "" {
		return msg + "\nstderr tail:\n" + tail
	}
	return msg
}

// opencodeUsageMessage builds the pi agent_end "messages" entry from a
// step_finish usage object ({input, output, cache.read} or the token-suffixed
// aliases).
func opencodeUsageMessage(v any) map[string]any {
	usage, _ := v.(map[string]any)
	input := opencodeTokenCount(usage, "input", "inputTokens", "input_tokens")
	output := opencodeTokenCount(usage, "output", "outputTokens", "output_tokens")
	cached := 0
	if cache, ok := usage["cache"].(map[string]any); ok {
		cached = intNum(cache["read"])
	} else {
		cached = opencodeTokenCount(usage, "cacheRead", "cachedInput", "cache_read")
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

// opencodeTokenCount reads the first present token-count key from usage.
func opencodeTokenCount(usage map[string]any, keys ...string) int {
	for _, key := range keys {
		if v, ok := usage[key]; ok {
			if n := intNum(v); n > 0 {
				return n
			}
		}
	}
	return 0
}
