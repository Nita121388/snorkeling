// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

// provider_declarative_cmd.go implements the "external-cmd" declarative
// sessions backend (Pack P5, design §4.3): the plugin ships its own list/read
// scripts and Snorkeling invokes them with a strict wall-clock timeout and a
// stdout byte cap:
//
//	<listCmd...> --limit <N>   → session summaries as a JSON array or JSONL
//	<readCmd...> --id <id>      → messages as a JSON array, {"messages": [...]} or JSONL
//
// Both commands are hard-bounded (5s timeout, 10 MiB stdout) so a misbehaving
// third-party script can never hang or OOM the scanner.

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

// Bounds for the external-cmd sessions mode.
const (
	declarativeCmdTimeout      = 5 * time.Second
	declarativeCmdMaxOutput    = 10 << 20 // 10 MiB stdout cap
	declarativeCmdDefaultLimit = 200
	declarativeCmdStderrCap    = 1024
)

// DeclarativeCmdConfig is one external-cmd session source.
type DeclarativeCmdConfig struct {
	Source  string
	Label   string
	ListCmd []string
	ReadCmd []string
}

// DeclarativeCmdProvider lists/loads sessions through a plugin's own scripts.
type DeclarativeCmdProvider struct {
	cfg DeclarativeCmdConfig
}

// NewDeclarativeCmdProvider builds the external-cmd sessions provider.
func NewDeclarativeCmdProvider(cfg DeclarativeCmdConfig) *DeclarativeCmdProvider {
	return &DeclarativeCmdProvider{cfg: cfg}
}

func (p *DeclarativeCmdProvider) Source() string { return p.cfg.Source }

// Label implements LabeledProvider.
func (p *DeclarativeCmdProvider) Label() string {
	if strings.TrimSpace(p.cfg.Label) != "" {
		return p.cfg.Label
	}
	return p.cfg.Source
}

// List runs `<listCmd> --limit N` and maps each JSON record to a summary.
func (p *DeclarativeCmdProvider) List(ctx context.Context) ([]SessionSummary, error) {
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if len(p.cfg.ListCmd) == 0 {
		return nil, fmt.Errorf("external-cmd provider %q: empty listCmd", p.cfg.Source)
	}
	argv := append(append([]string(nil), p.cfg.ListCmd...), "--limit", strconv.Itoa(declarativeCmdDefaultLimit))
	out, err := runDeclarativeCmd(ctx, argv)
	if err != nil {
		return nil, fmt.Errorf("external-cmd provider %q list: %w", p.cfg.Source, err)
	}
	records, err := parseCmdJSONRecords(out)
	if err != nil {
		return nil, fmt.Errorf("external-cmd provider %q list: %w", p.cfg.Source, err)
	}
	summaries := make([]SessionSummary, 0, len(records))
	for _, rec := range records {
		summary, ok := p.summaryFromRecord(rec)
		if ok {
			summaries = append(summaries, summary)
		}
	}
	return summaries, nil
}

// LoadMessages runs `<readCmd> --id <filePath>` (filePath carries the session
// id for cmd-backed sessions) and maps the output to Messages.
func (p *DeclarativeCmdProvider) LoadMessages(ctx context.Context, filePath string) ([]Message, error) {
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if len(p.cfg.ReadCmd) == 0 {
		return nil, fmt.Errorf("external-cmd provider %q: empty readCmd", p.cfg.Source)
	}
	argv := append(append([]string(nil), p.cfg.ReadCmd...), "--id", filePath)
	out, err := runDeclarativeCmd(ctx, argv)
	if err != nil {
		return nil, fmt.Errorf("external-cmd provider %q read: %w", p.cfg.Source, err)
	}
	records, err := parseCmdJSONRecords(out)
	if err != nil {
		return nil, fmt.Errorf("external-cmd provider %q read: %w", p.cfg.Source, err)
	}
	var messages []Message
	for _, rec := range records {
		// Support {"messages": [...]} envelopes by flattening them first.
		if nested, ok := rec["messages"].([]any); ok {
			for _, item := range nested {
				if m, ok := item.(map[string]any); ok {
					if msg, ok := p.messageFromRecord(m); ok {
						messages = append(messages, msg)
					}
				}
			}
			continue
		}
		if msg, ok := p.messageFromRecord(rec); ok {
			messages = append(messages, msg)
		}
	}
	for i := range messages {
		messages[i].Seq = i + 1
	}
	return messages, nil
}

func (p *DeclarativeCmdProvider) summaryFromRecord(rec map[string]any) (SessionSummary, bool) {
	id := cmdFirstString(rec, "id", "sessionId", "session_id")
	if id == "" {
		return SessionSummary{}, false
	}
	title := cmdFirstString(rec, "title", "name")
	projectPath := cmdFirstString(rec, "projectPath", "project_path", "cwd")
	summary := SessionSummary{
		Source:      p.cfg.Source,
		ID:          id,
		Title:       title,
		ProjectPath: projectPath,
		CreatedAt:   parseTimestampToMS(cmdFirstValue(rec, "createdAt", "created_at")),
		UpdatedAt:   parseTimestampToMS(cmdFirstValue(rec, "updatedAt", "updated_at")),
		// filePath carries the id for cmd-backed sessions: LoadMessages passes
		// it back to the read command as --id.
		FilePath: cmdFirstString(rec, "filePath", "file_path"),
	}
	if summary.FilePath == "" {
		summary.FilePath = id
	}
	summary.Key = StableKey(summary.Source, summary.ID, summary.FilePath)
	return summary, summary.Validate() == nil
}

func (p *DeclarativeCmdProvider) messageFromRecord(rec map[string]any) (Message, bool) {
	role := normalizeRole(cmdFirstString(rec, "role"))
	if role == "" {
		role = "assistant"
	}
	text, _ := cmdFirstValue(rec, "text", "content").(string)
	if strings.TrimSpace(text) == "" {
		return Message{}, false
	}
	return Message{
		Role:      role,
		Text:      text,
		CharCount: len(text),
		Timestamp: parseTimestampToMS(cmdFirstValue(rec, "timestamp", "ts")),
	}, true
}

// runDeclarativeCmd executes one plugin command bounded by the 5s timeout and
// the 10 MiB stdout cap. Stderr is captured (bounded) for error messages.
func runDeclarativeCmd(ctx context.Context, argv []string) ([]byte, error) {
	if len(argv) == 0 || strings.TrimSpace(argv[0]) == "" {
		return nil, fmt.Errorf("empty command")
	}
	runCtx, cancel := context.WithTimeout(ctx, declarativeCmdTimeout)
	defer cancel()
	cmd := exec.CommandContext(runCtx, argv[0], argv[1:]...)
	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	var stderr bytes.Buffer
	cmd.Stderr = &boundedWriter{w: &stderr, remaining: declarativeCmdStderrCap}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	out, readErr := io.ReadAll(io.LimitReader(stdoutPipe, declarativeCmdMaxOutput+1))
	if readErr != nil {
		_ = cmd.Wait()
		return nil, readErr
	}
	waitErr := cmd.Wait()
	if len(out) > declarativeCmdMaxOutput {
		return nil, fmt.Errorf("stdout exceeded %d bytes", declarativeCmdMaxOutput)
	}
	if waitErr != nil {
		if runCtx.Err() == context.DeadlineExceeded {
			return nil, fmt.Errorf("timed out after %s", declarativeCmdTimeout)
		}
		msg := strings.TrimSpace(stderr.String())
		if msg != "" {
			return nil, fmt.Errorf("%v (stderr: %s)", waitErr, msg)
		}
		return nil, waitErr
	}
	return out, nil
}

// boundedWriter keeps at most remaining bytes and silently drops the rest.
type boundedWriter struct {
	w         io.Writer
	remaining int
}

func (b *boundedWriter) Write(p []byte) (int, error) {
	total := len(p)
	if b.remaining <= 0 {
		return total, nil
	}
	chunk := p
	if len(chunk) > b.remaining {
		chunk = chunk[:b.remaining]
	}
	n, err := b.w.Write(chunk)
	b.remaining -= n
	if err != nil {
		return n, err
	}
	return total, nil
}

// parseCmdJSONRecords accepts either a JSON array of objects, {"messages": [...]}
// or JSONL (one object per line) as printed by a plugin script.
func parseCmdJSONRecords(out []byte) ([]map[string]any, error) {
	trimmed := bytes.TrimSpace(out)
	if len(trimmed) == 0 {
		return nil, nil
	}
	if trimmed[0] == '[' {
		var arr []map[string]any
		if err := json.Unmarshal(trimmed, &arr); err == nil {
			return arr, nil
		}
	}
	if trimmed[0] == '{' {
		var obj map[string]any
		if err := json.Unmarshal(trimmed, &obj); err == nil {
			// Single object: either {messages:[...]} or {sessions:[...]} or one record.
			if nested, ok := obj["messages"].([]any); ok {
				recs := make([]map[string]any, 0, len(nested))
				for _, item := range nested {
					if m, ok := item.(map[string]any); ok {
						recs = append(recs, m)
					}
				}
				return recs, nil
			}
			if nested, ok := obj["sessions"].([]any); ok {
				recs := make([]map[string]any, 0, len(nested))
				for _, item := range nested {
					if m, ok := item.(map[string]any); ok {
						recs = append(recs, m)
					}
				}
				return recs, nil
			}
			// JSONL that happens to have one line: treat as a single record
			// only when no trailing content exists (the unmarshal above
			// rejects trailing lines outright, so reaching here means exactly
			// one object).
			return []map[string]any{obj}, nil
		}
	}
	// JSONL: one object per non-empty line.
	var recs []map[string]any
	for _, line := range bytes.Split(trimmed, []byte("\n")) {
		line = bytes.TrimSpace(line)
		if len(line) == 0 {
			continue
		}
		var obj map[string]any
		if err := json.Unmarshal(line, &obj); err != nil {
			continue
		}
		recs = append(recs, obj)
	}
	return recs, nil
}

func cmdFirstString(rec map[string]any, keys ...string) string {
	v := cmdFirstValue(rec, keys...)
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}

func cmdFirstValue(rec map[string]any, keys ...string) any {
	for _, k := range keys {
		if v, ok := rec[k]; ok && v != nil {
			return v
		}
	}
	return nil
}
