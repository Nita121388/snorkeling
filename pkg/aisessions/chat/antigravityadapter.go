// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"context"
	"fmt"
	"os"
	"os/exec"
)

// ---------------------------------------------------------------------------
// antigravity adapter (F-1213 Pack 4b; agent-plugins P1)
//
// Compliance red line: only the user's own logged-in official `agy` CLI with
// its public flags is invoked. No token extraction, no private endpoints, no
// client spoofing. The subprocess inherits the user's authenticated CLI
// session, exactly as if they ran `agy` themselves.
//
// Launch shape (verified 2026-12-13 against agy 1.5.25 --help + live probe):
//
//	agy --print= --input-format stream-json --output-format stream-json \
//	    [--conversation <sessionID>] [--model <model>]
//
// Wire format (from the live probe):
//
//	input:  {"event":"user","message":{"role":"user","content":[{"type":"text","text":"..."}]}}
//	output: {"event":"init","conversation_id":"...","init":{...}}
//	        {"event":"step_update","step_update":{step_index, state, step_type, text_delta?, usage?}}
//	        {"event":"result","result":{conversation_id, status, response, usage, finished_reason}}
//
// The empty --print= value is required: `--print` is a string flag and a bare
// flag swallows the next argv entry (verified).
//
// P1: agy's own conversation store is a protobuf blob with no public schema,
// so GUI-chat transcripts persist through the snorkeling-side
// LocalTranscriptMirror (<WaveDataDir>/chat-transcripts/antigravity/<id>.jsonl)
// instead of the agent's database (PersistedTranscriptMode "local-mirror").
// ---------------------------------------------------------------------------

// antigravityStaticModels mirrors the model presets the agy CLI accepts for
// --model. agy has no dynamic model registry; the GUI offers these for
// pre-session selection (SupportsStartupModel).
var antigravityStaticModels = []ModelPreset{
	{ID: "gemini-3.1-pro", Name: "Gemini 3.1 Pro"},
	{ID: "gemini-3.0-flash", Name: "Gemini 3.0 Flash"},
	{ID: "claude-sonnet-4", Name: "Claude Sonnet 4"},
}

type antigravityAdapter struct{}

// NewAntigravityAdapter builds the antigravity chat provider.
func NewAntigravityAdapter() Provider { return &antigravityAdapter{} }

func (a *antigravityAdapter) Source() string { return SourceAntigravity }

func (a *antigravityAdapter) Capabilities() Capabilities {
	return Capabilities{
		SupportsStreaming:   true,
		SupportsAbort:       true,
		SupportsSetModel:    false,
		SupportsSetThinking: false,
		SupportsAskUser:     false,
		ProtocolStability:   "beta",
		// P1 capability bits (design §2.2 matrix): --model pre-selection and
		// --conversation resume are supported; no dynamic slash commands, no
		// GUI image input, no steering. The body is persisted through the
		// local transcript mirror because agy's own store is opaque.
		SupportsStartupModel:    true,
		SupportsSlashCommands:   false,
		SupportsImages:          false,
		SupportsSteer:           false,
		SupportsResume:          true,
		PersistedTranscriptMode: "local-mirror",
		StaticModels:            antigravityStaticModels,
		CLIBinary:               "agy",
		CLIAvailable:            ProbeCLIAvailable("agy"),
		UnavailableHint:         "Install Antigravity (https://antigravity.google), run `agy` once to log in, then retry",
	}
}

// antigravityBuildArgv is split out so the launch shape is testable offline.
func antigravityBuildArgv(opts StartOptions) []string {
	argv := []string{"--print=", "--input-format", "stream-json", "--output-format", "stream-json"}
	if opts.SessionID != "" {
		argv = append(argv, "--conversation", opts.SessionID)
	}
	if opts.Model != "" {
		argv = append(argv, "--model", opts.Model)
	}
	return argv
}

func (a *antigravityAdapter) Start(ctx context.Context, opts StartOptions) (*Session, error) {
	if _, err := exec.LookPath("agy"); err != nil {
		return nil, fmt.Errorf("E_VENDOR_UNAVAILABLE: agy CLI not found in PATH; install Antigravity (https://antigravity.google), run `agy` once to log in, then retry")
	}
	cmd := exec.Command("agy", antigravityBuildArgv(opts)...)
	if opts.ProjectPath != "" {
		cmd.Dir = opts.ProjectPath
	}
	cmd.Env = MergeProcessEnv(os.Environ(), opts.Env)
	return newStreamCmdSession(SourceAntigravity, opts, cmd, &agyDialect{})
}

// ---------------------------------------------------------------------------
// agy stream-json dialect
// ---------------------------------------------------------------------------

type agyDialect struct{}

func (d *agyDialect) userFrame(message string) map[string]any {
	return map[string]any{
		"event": "user",
		"message": map[string]any{
			"role":    "user",
			"content": []any{map[string]any{"type": "text", "text": message}},
		},
	}
}

// translate maps one agy output frame onto pi frames.
func (d *agyDialect) translate(raw map[string]any, b *streamCmdBridge) {
	switch typ, _ := raw["event"].(string); typ {
	case "init":
		if cid, _ := raw["conversation_id"].(string); cid != "" {
			b.setSessionID(cid)
		}
		b.emit(map[string]any{"type": "agent_start", "sessionid": b.getSessionID()})
	case "step_update":
		su, _ := raw["step_update"].(map[string]any)
		if su == nil {
			return
		}
		d.translateStepUpdate(su, b)
	case "result":
		d.translateResult(raw["result"], b)
	}
}

// agyThinkingStepTypes are the step types that carry reasoning text rather
// than a tool interaction (design §2.3.2).
var agyThinkingStepTypes = map[string]bool{
	"thought":         true,
	"thinking":        true,
	"planner_thought": true,
}

// agyStepDetail extracts a compact argument preview from a tool step frame.
// agy carries the payload under different keys per step type; pick the first
// non-empty one so the tool card shows what ran.
func agyStepDetail(su map[string]any) string {
	for _, key := range []string{"command", "query", "path", "file_path", "input", "args"} {
		if s := str(su[key]); s != "" {
			return s
		}
	}
	return ""
}

// translateStepUpdate maps a step_update. Thought-family steps stream thinking
// deltas; agent_response streams assistant text; every other step type is a
// tool call lifecycle (start on ACTIVE, incremental output on RUNNING, end on
// DONE/ERROR with status).
func (d *agyDialect) translateStepUpdate(su map[string]any, b *streamCmdBridge) {
	stepType, _ := su["step_type"].(string)
	state, _ := su["state"].(string)
	toolCallId := fmt.Sprintf("step-%v", su["step_index"])
	switch {
	case stepType == "user_input":
		// our own input echo; the synthetic message_start already covers it.
	case stepType == "agent_response":
		if delta, _ := su["text_delta"].(string); delta != "" {
			b.emit(textDeltaFrame(delta))
		}
	case agyThinkingStepTypes[stepType]:
		if delta, _ := su["text_delta"].(string); delta != "" {
			b.emit(thinkingDeltaFrame(delta))
		}
	default:
		switch state {
		case "ACTIVE":
			b.emit(map[string]any{
				"type":       "tool_execution_start",
				"toolCallId": toolCallId,
				"toolName":   stepType,
				"args":       agyStepDetail(su),
			})
		case "RUNNING":
			if delta, _ := su["text_delta"].(string); delta != "" {
				b.emit(map[string]any{
					"type":           "tool_execution_update",
					"toolCallId":     toolCallId,
					"toolName":       stepType,
					"partialResult":  delta,
				})
			}
		case "DONE":
			b.emit(map[string]any{
				"type":       "tool_execution_end",
				"toolCallId": toolCallId,
				"toolName":   stepType,
				"result":     str(su["text_delta"]),
			})
		case "ERROR":
			b.emit(map[string]any{
				"type":       "tool_execution_end",
				"toolCallId": toolCallId,
				"toolName":   stepType,
				"isError":    true,
				"result":     str(su["text_delta"]),
			})
		}
	}
}

func (d *agyDialect) translateResult(v any, b *streamCmdBridge) {
	result, ok := v.(map[string]any)
	if !ok {
		return
	}
	usage, _ := result["usage"].(map[string]any)
	status, _ := result["status"].(string)
	if status == "ERROR" {
		errMsg := str(result["error"])
		if errMsg == "" {
			errMsg = status
		}
		b.emit(map[string]any{"type": "turn_failed", "error": errMsg})
		return
	}
	b.emit(map[string]any{
		"type": "agent_end",
		"messages": []any{map[string]any{
			"role": "assistant",
			"usage": map[string]any{
				"input":      intNum(usage["input_tokens"]),
				"output":     intNum(usage["output_tokens"]),
				"cacheRead":  intNum(usage["cache_read_tokens"]),
			},
		}},
	})
}
