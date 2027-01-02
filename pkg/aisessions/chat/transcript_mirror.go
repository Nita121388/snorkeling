// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// ---------------------------------------------------------------------------
// Local transcript mirror (agent-plugins P1, design §2.3.3)
//
// Agents whose own conversation store is opaque (Antigravity: protobuf blobs
// behind a summary-only sqlite view) keep a snorkeling-owned JSONL mirror of
// every GUI-chat turn under:
//
//	<WaveDataDir>/chat-transcripts/<source>/<safeSessionID>.jsonl
//
// The mirror is WRITE-adjacent to the chat layer only: the agent's own
// databases are never touched. The browsing layer (pkg/aisessions) reads the
// mirror back when the native provider cannot expose message bodies, so a
// reopened session shows its full text without pretending to read the
// vendor's private store.
// ---------------------------------------------------------------------------

// chatTranscriptsDirName is the mirror root under the wave data dir.
const chatTranscriptsDirName = "chat-transcripts"

// ChatTranscriptRecord is one JSONL line of a mirrored conversation turn.
type ChatTranscriptRecord struct {
	Seq    int    `json:"seq"`
	TS     int64  `json:"ts"`
	TurnID string `json:"turnId,omitempty"`
	Role   string `json:"role"` // "user" | "assistant"
	Text   string `json:"text,omitempty"`
	// Thinking carries the aggregated reasoning text of an assistant turn.
	Thinking string               `json:"thinking,omitempty"`
	Tools    []ChatTranscriptTool `json:"tools,omitempty"`
	Usage    *ChatTranscriptUsage `json:"usage,omitempty"`
	// Failed marks an assistant record produced by a turn_failed (the Text
	// then carries the error summary).
	Failed bool `json:"failed,omitempty"`
}

// ChatTranscriptTool is one aggregated tool step of an assistant turn.
type ChatTranscriptTool struct {
	Name   string `json:"name"`
	Status string `json:"status"` // running | completed | failed
	Detail string `json:"detail,omitempty"`
}

// ChatTranscriptUsage is the token accounting of one assistant turn.
type ChatTranscriptUsage struct {
	InputTokens     int `json:"input,omitempty"`
	OutputTokens    int `json:"output,omitempty"`
	CacheReadTokens int `json:"cacheRead,omitempty"`
}

// ChatTranscriptsRoot resolves the mirror root directory. It follows the
// established data-dir precedence (wavebase cache → WAVETERM_DATA_HOME env →
// SnorkelingHome fallback) so tests can isolate with t.Setenv.
func ChatTranscriptsRoot() string {
	if dataHome := wavebase.GetWaveDataDir(); dataHome != "" {
		return filepath.Join(dataHome, chatTranscriptsDirName)
	}
	if env := os.Getenv(wavebase.WaveDataHomeEnvVar); env != "" {
		return filepath.Join(env, chatTranscriptsDirName)
	}
	return filepath.Join(wavebase.SnorkelingHome(), chatTranscriptsDirName)
}

// safeTranscriptSessionID flattens an agent session id into a single path
// element (no separators, no traversal) while staying recognizable.
func safeTranscriptSessionID(sessionID string) string {
	id := strings.TrimSpace(sessionID)
	if id == "" {
		return ""
	}
	var b strings.Builder
	for _, r := range id {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9',
			r == '-', r == '_', r == '.':
			b.WriteRune(r)
		default:
			b.WriteRune('_')
		}
	}
	out := b.String()
	// Defend against traversal built entirely from dots.
	if out == "." || out == ".." || strings.HasPrefix(out, "../") || strings.HasPrefix(out, "..\\") {
		out = strings.ReplaceAll(out, ".", "_")
	}
	return out
}

// ChatTranscriptPath returns the mirror file path for one session. The path is
// deterministic across processes (writer and reader share it), and an empty
// sessionID yields "" (nothing to mirror yet).
func ChatTranscriptPath(source, sessionID string) string {
	safe := safeTranscriptSessionID(sessionID)
	if safe == "" {
		return ""
	}
	return filepath.Join(ChatTranscriptsRoot(), source, safe+".jsonl")
}

// transcriptAppendMu serializes appends per mirror file (process-wide, keyed
// by path) so two concurrent GUI views of one session cannot interleave
// partial JSON lines.
var transcriptAppendMu = struct {
	sync.Mutex
	locks map[string]*sync.Mutex
}{locks: map[string]*sync.Mutex{}}

func lockForPath(path string) *sync.Mutex {
	transcriptAppendMu.Lock()
	defer transcriptAppendMu.Unlock()
	mu, ok := transcriptAppendMu.locks[path]
	if !ok {
		mu = &sync.Mutex{}
		transcriptAppendMu.locks[path] = mu
	}
	return mu
}

// AppendChatTranscriptRecord appends one record as a single JSON line to the
// session's mirror file (creating the file and parent directories, 0600).
func AppendChatTranscriptRecord(source, sessionID string, rec ChatTranscriptRecord) error {
	path := ChatTranscriptPath(source, sessionID)
	if path == "" {
		return fmt.Errorf("mirror append requires a session id")
	}
	line, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	mu := lockForPath(path)
	mu.Lock()
	defer mu.Unlock()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = f.Write(append(line, '\n'))
	return err
}

// DeleteChatTranscript removes the mirror file for one session (no error when
// absent — deletion is idempotent).
func DeleteChatTranscript(source, sessionID string) error {
	path := ChatTranscriptPath(source, sessionID)
	if path == "" {
		return nil
	}
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

// ---------------------------------------------------------------------------
// LocalTranscriptMirror: one live GUI chat's writer
// ---------------------------------------------------------------------------

// LocalTranscriptMirror aggregates the ChatEvents of one live GUI-chat session
// into mirror records. It is created by the SSE handler when the provider's
// PersistedTranscriptMode is "local-mirror"; all methods are safe for
// concurrent use and cheap no-ops after Close.
//
// Event → record mapping:
//   - ThreadStart with SessionID: learn the id (mid-turn); flush a pending
//     user record buffered before the id existed.
//   - TurnStart: stamp the turn id; flush the pending user record.
//   - AssistantDelta / ThinkingDelta / ToolCall* / Usage: aggregate.
//   - TurnEnd: append the aggregated assistant record.
//   - TurnFailed: append the error as a failed assistant record.
type LocalTranscriptMirror struct {
	source string
	mu     sync.Mutex
	// sessionID is the agent's own conversation id; "" until observed.
	sessionID string
	// seq numbers records within this process's view (1-based).
	seq int
	// pendingUserText is the user prompt buffered while sessionID is still
	// unknown (first round, before agy emits init).
	pendingUserText string
	pendingTurnID   string
	// turn aggregation state
	agg     transcriptTurnAgg
	closed  bool
	records int
}

// transcriptTurnAgg accumulates one in-flight assistant turn. Tools are
// keyed by ChatEvent.ToolCallID so repeated invocations of the same tool
// name (two bash calls) keep separate cards.
type transcriptTurnAgg struct {
	turnID   string
	text     strings.Builder
	thinking strings.Builder
	tools    []transcriptAggTool
	usage    *ChatTranscriptUsage
}

type transcriptAggTool struct {
	callID string
	tool   ChatTranscriptTool
}

func transcriptToolIndex(tools []transcriptAggTool, callID string) int {
	for i := range tools {
		if tools[i].callID == callID {
			return i
		}
	}
	return -1
}

func transcriptToolsFlat(tools []transcriptAggTool) []ChatTranscriptTool {
	if len(tools) == 0 {
		return nil
	}
	out := make([]ChatTranscriptTool, len(tools))
	for i := range tools {
		out[i] = tools[i].tool
	}
	return out
}

func transcriptUsageOf(u *ChatUsage) *ChatTranscriptUsage {
	if u == nil {
		return nil
	}
	return &ChatTranscriptUsage{
		InputTokens:     u.InputTokens,
		OutputTokens:   u.OutputTokens,
		CacheReadTokens: u.CacheReadTokens,
	}
}

// loadLastMirrorSeq scans the existing transcript file for its highest seq,
// so a new mirror instance continues the sequence instead of restarting at 1
// (every GUI turn is its own POST and the handler builds a fresh mirror).
// One full scan per mirror creation is acceptable at current transcript sizes.
func loadLastMirrorSeq(source, sessionID string) int {
	path := ChatTranscriptPath(source, sessionID)
	if path == "" {
		return 0
	}
	f, err := os.Open(path)
	if err != nil {
		return 0
	}
	defer f.Close()
	maxSeq := 0
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 0, 1<<20), 1<<20)
	for scanner.Scan() {
		var rec ChatTranscriptRecord
		if json.Unmarshal(scanner.Bytes(), &rec) != nil {
			continue
		}
		if rec.Seq > maxSeq {
			maxSeq = rec.Seq
		}
	}
	return maxSeq
}

// NewLocalTranscriptMirror builds the mirror writer for one chat session.
// knownSessionID may be "" (round one of a fresh session).
func NewLocalTranscriptMirror(source, knownSessionID string) *LocalTranscriptMirror {
	seq := 0
	if knownSessionID != "" {
		// Every GUI turn is its own POST and the handler builds a fresh mirror:
		// continue the transcript's seq numbers instead of restarting at 1
		// (duplicate seq breaks message anchors, annotation anchors and
		// DetailDelta paging in the same JSONL file).
		seq = loadLastMirrorSeq(source, knownSessionID)
	}
	return &LocalTranscriptMirror{source: source, sessionID: knownSessionID, seq: seq}
}

// ObserveSessionID records the agent's own session id once it exists (from a
// ThreadStart event or a get_state snapshot) and flushes a user record that
// was buffered while the id was still unknown.
func (m *LocalTranscriptMirror) ObserveSessionID(sessionID string) {
	if sessionID == "" {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return
	}
	if m.sessionID == "" {
		m.sessionID = sessionID
		// Defensive continuation: a mirror constructed without an id whose
		// session id is only observed later must also continue the existing
		// transcript file (construction could not seed it). Only seed when no
		// records have been written through this instance yet (m.seq == 0).
		if m.seq == 0 {
			m.seq = loadLastMirrorSeq(m.source, sessionID)
		}
	}
	if m.pendingUserText != "" && m.sessionID != "" {
		m.flushPendingUserLocked()
	}
}

// RecordUserPrompt buffers the user prompt as the turn's user record. When
// the session id is already known the record is appended immediately;
// otherwise it waits for ObserveSessionID (agy only reveals the
// conversation_id in the init frame after the first prompt).
func (m *LocalTranscriptMirror) RecordUserPrompt(turnID, text string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed || text == "" {
		return
	}
	if m.sessionID == "" {
		m.pendingUserText = text
		m.pendingTurnID = turnID
		return
	}
	m.appendLocked(ChatTranscriptRecord{
		Seq: m.nextSeqLocked(), TS: time.Now().UnixMilli(), TurnID: turnID,
		Role: "user", Text: text,
	})
}

// flushPendingUserLocked appends the buffered user record (m.mu held).
func (m *LocalTranscriptMirror) flushPendingUserLocked() {
	if m.pendingUserText == "" {
		return
	}
	m.appendLocked(ChatTranscriptRecord{
		Seq: m.nextSeqLocked(), TS: time.Now().UnixMilli(), TurnID: m.pendingTurnID,
		Role: "user", Text: m.pendingUserText,
	})
	m.pendingUserText = ""
	m.pendingTurnID = ""
}

// ObserveEvent folds one ChatEvent into the mirror. Turn-terminal events
// (TurnEnd / TurnFailed) flush the aggregated assistant record.
func (m *LocalTranscriptMirror) ObserveEvent(evt ChatEvent) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return
	}
	switch evt.Type {
	case ThreadStart:
		if evt.SessionID != "" && m.sessionID == "" {
			m.sessionID = evt.SessionID
		}
		if m.pendingUserText != "" && m.sessionID != "" {
			m.flushPendingUserLocked()
		}
	case TurnStart:
		m.agg.turnID = evt.TurnID
	case AssistantDelta:
		m.agg.text.WriteString(evt.Text)
	case ThinkingDelta:
		m.agg.thinking.WriteString(evt.Text)
	case ToolCallStart:
		m.agg.tools = append(m.agg.tools, transcriptAggTool{
			callID: evt.ToolCallID,
			tool:   ChatTranscriptTool{Name: evt.ToolName, Status: "running", Detail: evt.Detail},
		})
	case ToolCallUpdate:
		if idx := transcriptToolIndex(m.agg.tools, evt.ToolCallID); idx >= 0 && evt.Detail != "" {
			m.agg.tools[idx].tool.Detail = evt.Detail
		}
	case ToolCallEnd:
		// A tool end either closes a started card or, if the agent never sent
		// a start, records the tool as a one-shot entry.
		if idx := transcriptToolIndex(m.agg.tools, evt.ToolCallID); idx >= 0 {
			m.agg.tools[idx].tool.Status = evt.ToolStatus
			if evt.Detail != "" {
				m.agg.tools[idx].tool.Detail = evt.Detail
			}
		} else {
			m.agg.tools = append(m.agg.tools, transcriptAggTool{
				callID: evt.ToolCallID,
				tool:   ChatTranscriptTool{Name: evt.ToolName, Status: evt.ToolStatus, Detail: evt.Detail},
			})
		}
	case Usage:
		m.agg.usage = transcriptUsageOf(evt.Usage)
	case TurnEnd:
		if evt.Usage != nil {
			m.agg.usage = transcriptUsageOf(evt.Usage)
		}
		rec := ChatTranscriptRecord{
			Seq: m.nextSeqLocked(), TS: time.Now().UnixMilli(), TurnID: m.agg.turnID,
			Role: "assistant", Text: m.agg.text.String(), Thinking: m.agg.thinking.String(),
			Tools: transcriptToolsFlat(m.agg.tools), Usage: m.agg.usage,
		}
		if rec.Text != "" || rec.Thinking != "" || len(rec.Tools) > 0 || rec.Usage != nil {
			m.appendLocked(rec)
		}
		m.resetAggLocked()
	case TurnFailed:
		rec := ChatTranscriptRecord{
			Seq: m.nextSeqLocked(), TS: time.Now().UnixMilli(), TurnID: m.agg.turnID,
			Role: "assistant", Text: evt.Error, Failed: true,
		}
		if rec.Text != "" {
			m.appendLocked(rec)
		}
		m.resetAggLocked()
	}
}

func (m *LocalTranscriptMirror) resetAggLocked() {
	m.agg = transcriptTurnAgg{}
}

func (m *LocalTranscriptMirror) nextSeqLocked() int {
	m.seq++
	return m.seq
}

// appendLocked persists one record (m.mu held).
func (m *LocalTranscriptMirror) appendLocked(rec ChatTranscriptRecord) {
	if m.sessionID == "" {
		return
	}
	if err := AppendChatTranscriptRecord(m.source, m.sessionID, rec); err != nil {
		// Mirror failures never break the chat stream; the SSE handler logs.
		return
	}
	m.records++
}

// Records returns how many records this writer has persisted (diagnostics).
func (m *LocalTranscriptMirror) Records() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.records
}

// SessionID returns the observed agent session id ("" until known).
func (m *LocalTranscriptMirror) SessionID() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.sessionID
}

// Close stops aggregation. Already-written records stay on disk.
func (m *LocalTranscriptMirror) Close() {
	m.mu.Lock()
	m.closed = true
	m.mu.Unlock()
}
