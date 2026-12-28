// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	declarativeBrainDir             = "brain"
	declarativeTranscriptMaxLineLen = 16 * 1024 * 1024
)

type antigravityTranscriptRecord struct {
	StepIndex int    `json:"step_index"`
	Source    string `json:"source"`
	Type      string `json:"type"`
	CreatedAt string `json:"created_at"`
	Model     string `json:"model"`
	Content   string `json:"content"`
	Thinking  string `json:"thinking"`
	ToolCalls []struct {
		Name string         `json:"name"`
		Args map[string]any `json:"args"`
	} `json:"tool_calls"`
}

// antigravityTranscriptPath locates the plaintext JSONL transcript Antigravity
// writes under <dbDir>/brain/<id>/.system_generated/logs/transcript.jsonl.
// Returns "" when the id is unsafe or the file does not exist.
func antigravityTranscriptPath(dbPath, id string) string {
	dbPath = strings.TrimSpace(dbPath)
	id = strings.TrimSpace(id)
	if dbPath == "" || id == "" {
		return ""
	}
	if strings.ContainsAny(id, `/\`) || id == "." || id == ".." || strings.Contains(id, "..") {
		return ""
	}
	path := filepath.Join(filepath.Dir(dbPath), declarativeBrainDir, id, ".system_generated", "logs", "transcript.jsonl")
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return ""
	}
	return path
}

// parseAntigravityTranscript converts an Antigravity plaintext transcript.jsonl
// into the browsing layer's Message + ToolCall slices.
//
// Mapping notes:
//   - USER_INPUT: extracts the body inside <USER_REQUEST>...</USER_REQUEST>
//     (falls back to raw content when tags are absent).
//   - PLANNER_RESPONSE: emits assistant messages for readable content and
//     "[Tool: <name>]" anchor messages paired positionally with ToolCall rows
//     so the frontend's buildSessionDetailTimeline renders tools inline and
//     collapses consecutive calls into ToolGroup. Thinking on tool-only steps
//     is carried forward onto the next readable assistant message so it is not
//     dropped by the UI's non-empty-text filter.
//   - GENERIC / SYSTEM_MESSAGE: skipped to keep the transcript focused on the
//     conversation rather than raw tool stdout / harness notifications.
func parseAntigravityTranscript(ctx context.Context, path string) ([]Message, []ToolCall, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, nil, err
	}
	defer f.Close()

	reader := bufio.NewReaderSize(f, 64*1024)
	messages := make([]Message, 0, 32)
	toolCalls := make([]ToolCall, 0, 32)
	msgSeq := 0
	toolSeq := 0
	var pendingThinking []string

	flushPendingThinking := func(own string) string {
		own = strings.TrimSpace(own)
		if len(pendingThinking) == 0 {
			return own
		}
		if own != "" {
			pendingThinking = append(pendingThinking, own)
		}
		joined := strings.Join(pendingThinking, "\n\n")
		pendingThinking = nil
		return joined
	}

	for {
		if ctx.Err() != nil {
			return messages, toolCalls, ctx.Err()
		}
		line, readErr := reader.ReadBytes('\n')
		if len(line) > 0 && len(line) <= declarativeTranscriptMaxLineLen {
			trimmed := bytes.TrimSpace(line)
			if len(trimmed) > 0 {
				var rec antigravityTranscriptRecord
				if err := json.Unmarshal(trimmed, &rec); err == nil {
					ts := parseDeclarativeTimeString(rec.CreatedAt)
					stepID := strconv.Itoa(rec.StepIndex)
					switch rec.Type {
					case "USER_INPUT":
						text := extractAntigravityUserRequest(rec.Content)
						if text != "" {
							msgSeq++
							messages = append(messages, Message{
								Seq:       msgSeq,
								EntryID:   stepID,
								ItemKey:   "agy-" + stepID + ":u0",
								Role:      RoleUser,
								Text:      text,
								Timestamp: ts,
								CharCount: len([]rune(text)),
							})
						}
					case "PLANNER_RESPONSE":
						model := strings.TrimSpace(rec.Model)
						content := strings.TrimSpace(rec.Content)
						thinking := strings.TrimSpace(rec.Thinking)
						if content != "" {
							mergedThinking := flushPendingThinking(thinking)
							msgSeq++
							messages = append(messages, Message{
								Seq:       msgSeq,
								EntryID:   stepID,
								ItemKey:   "agy-" + stepID + ":m0",
								Role:      RoleAssistant,
								Text:      content,
								Thinking:  mergedThinking,
								Model:     model,
								Timestamp: ts,
								CharCount: len([]rune(content)),
							})
						} else if thinking != "" {
							pendingThinking = append(pendingThinking, thinking)
						}
						for i, tc := range rec.ToolCalls {
							name := strings.TrimSpace(tc.Name)
							if name == "" {
								name = "tool"
							}
							itemKey := fmt.Sprintf("agy-%s:t%d", stepID, i)
							summary := formatAntigravityToolArgs(tc.Args)
							toolSeq++
							toolCalls = append(toolCalls, ToolCall{
								Seq:     toolSeq,
								EntryID: stepID,
								ItemKey: itemKey,
								Name:    name,
								Summary: summary,
							})
							anchorText := "[Tool: " + name + "]"
							msgSeq++
							messages = append(messages, Message{
								Seq:       msgSeq,
								EntryID:   stepID,
								ItemKey:   itemKey,
								Role:      RoleAssistant,
								Text:      anchorText,
								ToolName:  name,
								Model:     model,
								Timestamp: ts,
								CharCount: len([]rune(anchorText)),
							})
						}
					}
				}
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return messages, toolCalls, readErr
		}
	}
	return messages, toolCalls, nil
}

// extractAntigravityUserRequest strips the harness wrapper
// (<ADDITIONAL_METADATA>, <USER_SETTINGS_CHANGE>, etc.) and returns the user's
// prompt inside <USER_REQUEST>...</USER_REQUEST>. Falls back to raw content
// when those tags are absent.
func extractAntigravityUserRequest(raw string) string {
	const openTag = "<USER_REQUEST>"
	const closeTag = "</USER_REQUEST>"
	start := strings.Index(raw, openTag)
	if start >= 0 {
		rest := raw[start+len(openTag):]
		if end := strings.Index(rest, closeTag); end >= 0 {
			return strings.TrimSpace(rest[:end])
		}
		return strings.TrimSpace(rest)
	}
	return strings.TrimSpace(raw)
}

// formatAntigravityToolArgs serializes tool call arguments as a bounded JSON
// preview, unwrapping Antigravity's double-quoted string values when present.
func formatAntigravityToolArgs(args map[string]any) string {
	if len(args) == 0 {
		return ""
	}
	cleaned := make(map[string]any, len(args))
	for k, v := range args {
		if s, ok := v.(string); ok {
			if len(s) >= 2 && s[0] == '"' && s[len(s)-1] == '"' {
				var unwrapped string
				if err := json.Unmarshal([]byte(s), &unwrapped); err == nil {
					cleaned[k] = unwrapped
					continue
				}
			}
		}
		cleaned[k] = v
	}
	b, err := json.Marshal(cleaned)
	if err != nil {
		return ""
	}
	s := string(b)
	runes := []rune(s)
	if len(runes) > toolSummaryMaxChars {
		return string(runes[:toolSummaryMaxChars]) + "…"
	}
	return s
}
