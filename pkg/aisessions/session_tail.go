// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
)

const (
	sessionTailDefaultLimit    = 8
	sessionTailMaxLimit        = 50
	sessionTailDefaultMaxBytes = int64(256 * 1024)
	sessionTailMaxBytesCap     = int64(2 * 1024 * 1024)
	sessionTailRowMaxRunes     = 2000
)

// SessionTailRow is one trailing message extracted directly from the tail of a
// live JSONL session file without rebuilding the full SQLite message index.
type SessionTailRow struct {
	Role      string `json:"role"`
	Text      string `json:"text"`
	At        string `json:"at,omitempty"`
	Truncated bool   `json:"truncated,omitempty"`
}

// SessionTailResult is returned by Manager.ReadTail (`wsh session tail`),
// solving INBOX.md L32 (EC-TIME when probing active large sessions).
type SessionTailResult struct {
	SessionKey   string           `json:"sessionKey"`
	FilePath     string           `json:"filePath"`
	FileBytes    int64            `json:"fileBytes"`
	ScannedBytes int64            `json:"scannedBytes"`
	Truncated    bool             `json:"truncated,omitempty"`
	Rows         []SessionTailRow `json:"rows"`
}

// ReadTail resolves the session file path via metadata-only lookup (no full
// index rebuild) and scans only the trailing bytes of the JSONL file in O(maxBytes).
func (m *Manager) ReadTail(ctx context.Context, identifier string, limit int, maxBytes int64) (*SessionTailResult, error) {
	if strings.TrimSpace(identifier) == "" {
		return nil, fmt.Errorf("E_USAGE: session id is required")
	}
	summary, err := m.Summary(ctx, identifier, false)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(summary.FilePath) == "" {
		return nil, fmt.Errorf("E_NOT_FOUND: session %q has no backing file path", identifier)
	}
	res, err := ReadTailFromFile(summary.FilePath, limit, maxBytes)
	if err != nil {
		return nil, err
	}
	res.SessionKey = summary.Key
	if res.SessionKey == "" {
		res.SessionKey = summary.ID
	}
	return res, nil
}

// ReadTailFromFile seeks directly to the trailing window of a JSONL session
// file and extracts the last `limit` user/assistant messages.
func ReadTailFromFile(filePath string, limit int, maxBytes int64) (*SessionTailResult, error) {
	if limit <= 0 {
		limit = sessionTailDefaultLimit
	}
	if limit > sessionTailMaxLimit {
		limit = sessionTailMaxLimit
	}
	if maxBytes <= 0 {
		maxBytes = sessionTailDefaultMaxBytes
	}
	if maxBytes > sessionTailMaxBytesCap {
		maxBytes = sessionTailMaxBytesCap
	}

	f, err := os.Open(filePath)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	fi, err := f.Stat()
	if err != nil {
		return nil, err
	}
	fileSize := fi.Size()
	offset := int64(0)
	truncated := false
	if fileSize > maxBytes {
		offset = fileSize - maxBytes
		truncated = true
		if _, err := f.Seek(offset, io.SeekStart); err != nil {
			return nil, err
		}
	}
	buf, err := io.ReadAll(io.LimitReader(f, maxBytes))
	if err != nil {
		return nil, err
	}
	// If we landed mid-line, skip the partial first line cleanly.
	if truncated {
		if nl := bytes.IndexByte(buf, '\n'); nl >= 0 && nl+1 < len(buf) {
			buf = buf[nl+1:]
		}
	}

	lines := bytes.Split(buf, []byte("\n"))
	rows := make([]SessionTailRow, 0, limit)
	for _, raw := range lines {
		line := bytes.TrimSpace(raw)
		if len(line) == 0 || line[0] != '{' {
			continue
		}
		if row, ok := parseTailJSONLLine(line); ok {
			rows = append(rows, row)
		}
	}
	if len(rows) > limit {
		rows = append([]SessionTailRow(nil), rows[len(rows)-limit:]...)
	}
	return &SessionTailResult{
		FilePath:     filePath,
		FileBytes:    fileSize,
		ScannedBytes: int64(len(buf)),
		Truncated:    truncated,
		Rows:         rows,
	}, nil
}

func parseTailJSONLLine(line []byte) (SessionTailRow, bool) {
	var obj map[string]any
	if err := json.Unmarshal(line, &obj); err != nil {
		return SessionTailRow{}, false
	}
	ts, _ := obj["timestamp"].(string)

	// Shape 1: Pi / Claude JSONL (`{"type":"message","message":{"role":"assistant","content":...}}`
	// or `{"type":"user","message":{"role":"user","content":...}}`).
	if msgObj, ok := obj["message"].(map[string]any); ok {
		role, _ := msgObj["role"].(string)
		if role == "user" || role == "assistant" {
			text := extractTailContentText(msgObj["content"])
			if text != "" {
				return makeTailRow(role, text, ts), true
			}
		}
	}

	// Shape 2: Codex / flat JSONL (`{"role":"assistant","content":...}` or `{"type":"response_item","payload":{...}}`).
	if role, _ := obj["role"].(string); role == "user" || role == "assistant" {
		text := extractTailContentText(obj["content"])
		if text == "" {
			text, _ = obj["text"].(string)
		}
		if strings.TrimSpace(text) != "" {
			return makeTailRow(role, text, ts), true
		}
	}
	if payload, ok := obj["payload"].(map[string]any); ok {
		if role, _ := payload["role"].(string); role == "user" || role == "assistant" {
			text := extractTailContentText(payload["content"])
			if text != "" {
				return makeTailRow(role, text, ts), true
			}
		}
	}
	return SessionTailRow{}, false
}

func extractTailContentText(v any) string {
	switch c := v.(type) {
	case string:
		return strings.TrimSpace(c)
	case []any:
		var parts []string
		for _, item := range c {
			m, ok := item.(map[string]any)
			if !ok {
				continue
			}
			typ, _ := m["type"].(string)
			if typ == "text" || typ == "output_text" || typ == "input_text" || typ == "" {
				if t, ok := m["text"].(string); ok && strings.TrimSpace(t) != "" {
					parts = append(parts, strings.TrimSpace(t))
				}
			}
		}
		return strings.Join(parts, "\n")
	default:
		return ""
	}
}

func makeTailRow(role, text, ts string) SessionTailRow {
	trimmed := strings.TrimSpace(text)
	runes := []rune(trimmed)
	trunc := false
	if len(runes) > sessionTailRowMaxRunes {
		trimmed = string(runes[:sessionTailRowMaxRunes]) + "…"
		trunc = true
	}
	return SessionTailRow{
		Role:      role,
		Text:      trimmed,
		At:        ts,
		Truncated: trunc,
	}
}
