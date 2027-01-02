// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"
)

// SessionState mirrors the coarse lifecycle of one GUI chat session.
type SessionState string

const (
	StateStarting SessionState = "starting"
	StateIdle     SessionState = "idle"
	StateRunning  SessionState = "running" // a turn is in flight
	StateClosed   SessionState = "closed"
)

// DefaultEventBufferCap bounds the per-session event replay ring: the last
// DefaultEventBufferCap published ChatEvents stay available for SSE followers
// reconnecting with a sinceSeq cursor.
const DefaultEventBufferCap = 512

// DefaultStderrCap bounds how many bytes of agent-subprocess stderr the
// session keeps in its tail buffer (the "last words" of a crashed agent).
const DefaultStderrCap = 16 * 1024

// stderrTailInErrorLimit bounds how much of the stderr tail is embedded in a
// TurnFailed error message (the full bounded tail stays in StderrTail()).
const stderrTailInErrorLimit = 1024

// stderrDrainGrace bounds how long handleProcessExit waits for the stderr
// drain goroutine to reach EOF before assembling the TurnFailed error. The
// wait is normally instantaneous (the writer is already dead), it only
// expires on the pathological path where a child closes stdout but keeps
// stderr open.
const stderrDrainGrace = 2 * time.Second

// SessionStateInfo is the subset of the agent get_state payload the GUI shows.
type SessionStateInfo struct {
	SessionID       string     `json:"sessionId,omitempty"`
	SessionName     string     `json:"sessionName,omitempty"`
	SessionFile     string     `json:"sessionFile,omitempty"`
	MessageCount    int        `json:"messageCount,omitempty"`
	IsStreaming     bool       `json:"isStreaming,omitempty"`
	ThinkingLevel   string     `json:"thinkingLevel,omitempty"`
	Model           *ModelInfo `json:"model,omitempty"`
	ContextUsagePct *float64   `json:"contextUsagePercent,omitempty"`
}

// ModelInfo is the model descriptor returned by get_state.
type ModelInfo struct {
	Provider      string `json:"provider,omitempty"`
	ID            string `json:"id,omitempty"`
	Name          string `json:"name,omitempty"`
	ContextWindow int    `json:"contextWindow,omitempty"`
}

// Session is one live agent subprocess behind a GUI chat. It wraps a
// JsonlRpcProcess plus adapter-level event mapping. All methods are safe for
// concurrent use.
type Session struct {
	source   string
	opts     StartOptions
	stateMu  sync.Mutex
	state    SessionState
	lastUsed time.Time

	mu     sync.Mutex
	subs   []*eventSub
	closed bool

	// Event replay ring (guarded by mu): seq-numbered bounded buffer of the
	// most recent published events plus the next sequence number. New
	// subscribers use Attach(sinceSeq) for an atomic replay + live handoff.
	nextSeq     uint64
	eventBufCap int
	eventBuf    []ChatEvent

	// Bounded stderr tail (guarded by stderrMu): the last DefaultStderrCap
	// bytes the agent subprocess wrote to stderr. Kept independent of mu so
	// the drain goroutine never contends with event publishing.
	stderrMu   sync.Mutex
	stderrTail []byte
	// stderrDone is closed once the drain goroutine has consumed everything
	// the process wrote to stderr (EOF / read error). nil for sessions
	// without stderr capture (NewSessionWithIO).
	stderrDone chan struct{}

	turnMu sync.Mutex // serializes prompt submission per session
	active bool       // a turn is currently running

	// stdinMu serializes raw single-frame stdin writes (pi's
	// extension_ui_response) against each other. JsonlRpcProcess.Send's own
	// request writes are single short lines too, which the underlying pipe
	// delivers atomically, so the two paths do not interleave.
	stdinMu sync.Mutex

	rpc     *JsonlRpcProcess
	cmd     *exec.Cmd
	stdin   io.WriteCloser
	mapper  func(RpcEvent) *ChatEvent
	usage   *ChatUsage
	lastMsg map[string]any

	// lastState caches the most recent get_state snapshot (session id/file
	// path, message count) so WaitPersisted and session registration do not
	// need an extra RPC round-trip. lastStateAt records when that snapshot was
	// fetched, so list-style fan-outs (session live) can reuse a fresh-enough
	// snapshot instead of re-RPCing every session.
	lastState   *SessionStateInfo
	lastStateAt time.Time
}

// eventSub is the subscription identity for ChatEvent callbacks.
type eventSub struct {
	cb func(ChatEvent)
}

// NewSession spawns cmd and wraps it. The adapter is responsible for argv; the
// session owns stdin/stdout pipes, the JSONL-RPC loop, and the mapper. The
// default mapper handles the pi event vocabulary; other adapters call SetMapper.
func NewSession(source string, opts StartOptions, cmd *exec.Cmd) (*Session, error) {
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	// Capture stderr when the caller hasn't wired it: a crashing agent's
	// last words are the only diagnostic a headless run will ever get.
	var stderrPipe io.ReadCloser
	if cmd.Stderr == nil {
		if p, pipeErr := cmd.StderrPipe(); pipeErr == nil {
			stderrPipe = p
		}
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("spawn %s: %w", source, err)
	}
	s := &Session{
		source:      source,
		opts:        opts,
		state:       StateStarting,
		lastUsed:    time.Now(),
		cmd:         cmd,
		stdin:       stdin,
		eventBufCap: DefaultEventBufferCap,
	}
	if stderrPipe != nil {
		s.stderrDone = make(chan struct{})
		go s.drainStderr(stderrPipe)
	}
	// One mapper instance per session so turn/usage state survives across events.
	pm := &piMapper{session: s}
	s.mapper = pm.mapEvent
	s.rpc = NewJsonlRpcProcess(stdin, stdout, func(err error) {
		s.handleProcessExit(err)
	})
	s.rpc.OnEvent(func(evt RpcEvent) {
		if cevt := s.mapEvent(evt); cevt != nil {
			// TurnEnd/TurnFailed reset the turn state centrally so mappers
			// outside this package (agentplugin's ACP sidecar) do not need
			// access to the private turnFinished hook. In-package mappers
			// still call it; turnFinished is idempotent.
			if cevt.Type == TurnEnd || cevt.Type == TurnFailed {
				s.turnFinished()
			}
			s.publish(*cevt)
		}
	})
	s.setState(StateIdle)
	return s, nil
}

// NewSessionWithIO builds a Session around an in-process JSONL-RPC transport
// (arbitrary io streams) instead of a spawned subprocess. Tests and future
// headless transports use it to drive the full session/publish/Attach
// pipeline without an exec.Cmd; there is no stderr capture and no process
// kill on Close (the caller owns the streams' lifecycle).
func NewSessionWithIO(source string, opts StartOptions, stdin io.WriteCloser, stdout io.Reader) *Session {
	s := &Session{
		source:      source,
		opts:        opts,
		state:       StateIdle,
		lastUsed:    time.Now(),
		stdin:       stdin,
		eventBufCap: DefaultEventBufferCap,
	}
	pm := &piMapper{session: s}
	s.mapper = pm.mapEvent
	s.rpc = NewJsonlRpcProcess(stdin, stdout, func(err error) {
		s.handleProcessExit(err)
	})
	s.rpc.OnEvent(func(evt RpcEvent) {
		if cevt := s.mapEvent(evt); cevt != nil {
			// Same centralized turn-end reset as NewSession (see comment there).
			if cevt.Type == TurnEnd || cevt.Type == TurnFailed {
				s.turnFinished()
			}
			s.publish(*cevt)
		}
	})
	return s
}

// Source returns the agent source ("pi", ...).
func (s *Session) Source() string { return s.source }

// Options returns the launch options (for diagnostics / re-attach).
func (s *Session) Options() StartOptions { return s.opts }

// SetMapper replaces the default pi event mapper (adapters use their own).
func (s *Session) SetMapper(m func(RpcEvent) *ChatEvent) { s.mapper = m }

// State returns the current lifecycle state.
func (s *Session) State() SessionState {
	s.stateMu.Lock()
	defer s.stateMu.Unlock()
	return s.state
}

func (s *Session) setState(st SessionState) {
	s.stateMu.Lock()
	s.state = st
	s.stateMu.Unlock()
}

// LastUsed returns the last activity timestamp (idle-sweeper input).
func (s *Session) LastUsed() time.Time {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.lastUsed
}

// OnEvent subscribes to mapped ChatEvents. Returns an unsubscribe function.
func (s *Session) OnEvent(cb func(ChatEvent)) func() {
	s.mu.Lock()
	sub := &eventSub{cb: cb}
	s.subs = append(s.subs, sub)
	s.mu.Unlock()
	return func() { s.unsubscribe(sub) }
}

func (s *Session) unsubscribe(sub *eventSub) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.subs {
		if s.subs[i] == sub {
			s.subs = append(s.subs[:i], s.subs[i+1:]...)
			return
		}
	}
}

func (s *Session) publish(evt ChatEvent) {
	s.mu.Lock()
	s.nextSeq++
	evt.Seq = s.nextSeq
	capN := s.eventBufCap
	if capN <= 0 {
		capN = DefaultEventBufferCap
	}
	s.eventBuf = append(s.eventBuf, evt)
	if n := len(s.eventBuf); n > capN {
		// Keep the most recent capN events; compact to the front of the
		// backing array so long-lived sessions don't grow memory unboundedly.
		keep := copy(s.eventBuf, s.eventBuf[n-capN:])
		s.eventBuf = s.eventBuf[:keep]
	}
	s.lastUsed = time.Now()
	subs := make([]*eventSub, len(s.subs))
	copy(subs, s.subs)
	s.mu.Unlock()
	for _, sub := range subs {
		sub.cb(evt)
	}
}

// Attach atomically combines a replay of buffered events with a live
// subscription: in one s.mu critical section it snapshots every buffered
// event with Seq > sinceSeq, determines whether older events were already
// evicted from the ring (dropped), and registers cb. The guarantee is that
// replayed + live never miss and never duplicate an event: every event
// published after Attach returns is delivered via cb, and everything up to
// then with Seq > sinceSeq is in replayed. cb == nil yields a replay-only
// call with a no-op unsubscribe.
func (s *Session) Attach(sinceSeq uint64, cb func(ChatEvent)) (replayed []ChatEvent, dropped bool, unsub func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if sinceSeq > 0 {
		if len(s.eventBuf) == 0 {
			// Nothing buffered: if events existed after sinceSeq they were lost.
			dropped = s.nextSeq > sinceSeq
		} else if s.eventBuf[0].Seq > sinceSeq+1 {
			// The ring no longer holds the event right after sinceSeq.
			dropped = true
		}
	}
	for i := range s.eventBuf {
		if s.eventBuf[i].Seq > sinceSeq {
			replayed = append(replayed, s.eventBuf[i])
		}
	}
	if cb == nil {
		return replayed, dropped, func() {}
	}
	sub := &eventSub{cb: cb}
	s.subs = append(s.subs, sub)
	return replayed, dropped, func() { s.unsubscribe(sub) }
}

// LastSeq returns the sequence number of the most recent published event (0
// if none yet).
func (s *Session) LastSeq() uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.nextSeq
}

// EventBufferCap returns the effective event ring capacity.
func (s *Session) EventBufferCap() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.eventBufCap <= 0 {
		return DefaultEventBufferCap
	}
	return s.eventBufCap
}

// StderrTail returns the captured stderr tail of the agent subprocess
// (bounded to DefaultStderrCap bytes; empty when nothing was captured).
func (s *Session) StderrTail() string {
	s.stderrMu.Lock()
	defer s.stderrMu.Unlock()
	return string(s.stderrTail)
}

// drainStderr continuously reads the process stderr pipe into the bounded
// tail buffer until EOF. Runs on its own goroutine from NewSession.
func (s *Session) drainStderr(r io.Reader) {
	defer func() {
		if s.stderrDone != nil {
			close(s.stderrDone)
		}
	}()
	buf := make([]byte, 4096)
	for {
		n, err := r.Read(buf)
		if n > 0 {
			s.appendStderrTail(buf[:n])
		}
		if err != nil {
			return
		}
	}
}

// appendStderrTail adds p to the bounded tail buffer, keeping at most
// DefaultStderrCap bytes of the most recent output.
func (s *Session) appendStderrTail(p []byte) {
	s.stderrMu.Lock()
	defer s.stderrMu.Unlock()
	s.stderrTail = append(s.stderrTail, p...)
	if excess := len(s.stderrTail) - DefaultStderrCap; excess > 0 {
		n := copy(s.stderrTail, s.stderrTail[excess:])
		s.stderrTail = s.stderrTail[:n]
	}
}

// ImageContent is one inline image attachment (pi ImageContent wire shape).
type ImageContent struct {
	Type     string `json:"type"`     // always "image"
	Data     string `json:"data"`     // base64-encoded bytes
	MimeType string `json:"mimeType"` // e.g. image/png
}

// PromptOptions is one user turn: text plus optional image attachments. When
// a turn is already running, StreamingBehavior ("steer"/"followUp") queues
// the message instead of failing.
type PromptOptions struct {
	Message           string
	Images            []ImageContent
	StreamingBehavior string // "", "steer", "followUp"
}

// controlMethods is the RPC allowlist for GUI-driven session commands.
// Anything outside it is rejected before reaching the agent subprocess.
var controlMethods = map[string]bool{
	"get_commands":                  true,
	"get_available_models":          true,
	"set_model":                     true,
	"get_available_thinking_levels": true,
	"set_thinking_level":            true,
	"compact":                       true,
	"get_state":                     true,
}

// Prompt sends a user message. It returns after the agent acknowledges the
// prompt; the resulting events stream through OnEvent subscribers. Returns an
// error if another turn is already running.
func (s *Session) Prompt(ctx context.Context, text string) error {
	return s.PromptWithOptions(ctx, PromptOptions{Message: text})
}

// PromptWithOptions sends a user message with optional images and queueing
// behavior. With no behavior set while a turn is running, the prompt is
// rejected (same contract as pi's raw "prompt").
func (s *Session) PromptWithOptions(ctx context.Context, opts PromptOptions) error {
	s.turnMu.Lock()
	defer s.turnMu.Unlock()
	if s.State() == StateClosed {
		return fmt.Errorf("session closed")
	}
	args := map[string]any{"message": opts.Message}
	if len(opts.Images) > 0 {
		args["images"] = opts.Images
	}
	method := "prompt"
	wasActive := s.active
	if s.active {
		switch opts.StreamingBehavior {
		case "steer":
			method = "steer"
		case "followUp":
			method = "follow_up"
		default:
			return fmt.Errorf("agent is busy: pass streamingBehavior steer/followUp to queue this message")
		}
		args["streamingBehavior"] = opts.StreamingBehavior
	} else {
		s.active = true
		s.setState(StateRunning)
	}
	resp, err := s.rpc.Send("", method, args, defaultRequestTimeout)
	if err != nil {
		// Only the call that actually started the turn rolls it back on
		// failure; a rejected steer/followUp leaves the still-running turn
		// alone (active stays true, state stays Running).
		if !wasActive {
			s.active = false
			s.setState(StateIdle)
		}
		return fmt.Errorf("prompt rejected: %w", err)
	}
	if !resp.Success {
		if !wasActive {
			s.active = false
			s.setState(StateIdle)
		}
		return fmt.Errorf("prompt rejected: %s", resp.Error)
	}
	return nil
}

// Control runs one allowlisted agent RPC command (model/thinking/compaction/
// command discovery) and returns its raw data payload.
func (s *Session) Control(ctx context.Context, method string, args map[string]any) (any, error) {
	if !controlMethods[method] {
		return nil, fmt.Errorf("control method %q not allowed", method)
	}
	if s.State() == StateClosed {
		return nil, fmt.Errorf("session closed")
	}
	s.mu.Lock()
	rpc := s.rpc
	s.mu.Unlock()
	if rpc == nil {
		return nil, fmt.Errorf("session rpc not initialized")
	}
	resp, err := rpc.Send("", method, args, defaultRequestTimeout)
	if err != nil {
		return nil, err
	}
	if !resp.Success {
		return nil, fmt.Errorf("%s failed: %s", method, resp.Error)
	}
	return resp.Data, nil
}

// Abort interrupts the in-flight turn, if any.
func (s *Session) Abort(ctx context.Context) error {
	if s.State() == StateClosed {
		return nil
	}
	_, err := s.rpc.Send("", "abort", nil, defaultRequestTimeout)
	return err
}

// GetState queries the agent's current session state (model, streaming, etc.).
// The last successful snapshot is cached so WaitPersisted can find the session
// file without another RPC round-trip.
func (s *Session) GetState(ctx context.Context) (*SessionStateInfo, error) {
	s.mu.Lock()
	rpc := s.rpc
	s.mu.Unlock()
	if rpc == nil {
		return nil, fmt.Errorf("session rpc not initialized")
	}
	resp, err := rpc.SendContext(ctx, "", "get_state", nil, defaultRequestTimeout)
	if err != nil {
		return nil, err
	}
	if !resp.Success {
		return nil, fmt.Errorf("get_state failed: %s", resp.Error)
	}
	raw, _ := json.Marshal(resp.Data)
	var info SessionStateInfo
	if err := json.Unmarshal(raw, &info); err != nil {
		return nil, err
	}
	s.mu.Lock()
	s.lastState = &info
	s.lastStateAt = time.Now()
	s.mu.Unlock()
	return &info, nil
}

// CachedState returns a copy of the most recent get_state snapshot, or nil if
// none has been observed yet.
func (s *Session) CachedState() *SessionStateInfo {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.lastState == nil {
		return nil
	}
	cp := *s.lastState
	if s.lastState.Model != nil {
		m := *s.lastState.Model
		cp.Model = &m
	}
	if s.lastState.ContextUsagePct != nil {
		pct := *s.lastState.ContextUsagePct
		cp.ContextUsagePct = &pct
	}
	return &cp
}

// CachedStateFresh returns the cached snapshot only when it was fetched
// within ttl, so a back-to-back `session live`/`session get` batch reuses the
// previous get_state round-trip instead of fanning out one RPC per session
// (INBOX L88: 40+ active blocks made those round-trips add up to EC-TIME).
func (s *Session) CachedStateFresh(ttl time.Duration) (*SessionStateInfo, bool) {
	if ttl <= 0 {
		return nil, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.lastState == nil || s.lastStateAt.IsZero() || time.Since(s.lastStateAt) > ttl {
		return nil, false
	}
	cp := *s.lastState
	if s.lastState.Model != nil {
		m := *s.lastState.Model
		cp.Model = &m
	}
	if s.lastState.ContextUsagePct != nil {
		pct := *s.lastState.ContextUsagePct
		cp.ContextUsagePct = &pct
	}
	return &cp, true
}

// cachedSessionFile returns the session file path from the last get_state
// snapshot, or "" if none was observed yet.
func (s *Session) cachedSessionFile() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.lastState != nil {
		return s.lastState.SessionFile
	}
	return ""
}

// DefaultPersistTimeout bounds WaitPersisted.
const DefaultPersistTimeout = 5 * time.Second

// persistPollInterval controls how often WaitPersisted re-stats the file.
const persistPollInterval = 150 * time.Millisecond

// WaitPersisted blocks until the session's transcript file has been flushed
// with this turn's output (file exists and its size is stable across two
// consecutive polls), the context is cancelled, or the timeout expires. The
// bool result reports whether the file was confirmed in time; callers treat
// false as "unknown" and fall back to their existing refresh logic.
func (s *Session) WaitPersisted(ctx context.Context, timeout time.Duration) bool {
	if s.State() == StateClosed {
		return false
	}
	if timeout <= 0 {
		timeout = DefaultPersistTimeout
	}
	deadline := time.Now().Add(timeout)
	var file string
	var lastSize int64 = -1
	for {
		if ctx.Err() != nil {
			return false
		}
		if file == "" {
			file = s.cachedSessionFile()
		}
		if file != "" {
			if info, err := os.Stat(file); err == nil && info.Size() > 0 {
				if info.Size() == lastSize {
					return true
				}
				lastSize = info.Size()
			}
		}
		if !time.Now().Before(deadline) {
			return false
		}
		select {
		case <-ctx.Done():
			return false
		case <-time.After(persistPollInterval):
		}
	}
}

// WriteRawFrame marshals frame to JSON and writes it as one LF-terminated
// line to the agent's stdin. It is the writeback channel for frames that live
// outside the request/response correlation loop (pi resolves
// extension_ui_response frames directly in its input handler, without ever
// emitting a "response" reply, so JsonlRpcProcess.Send cannot be used).
// Safe for concurrent use.
func (s *Session) WriteRawFrame(frame map[string]any) error {
	line, err := json.Marshal(frame)
	if err != nil {
		return fmt.Errorf("marshal raw frame: %w", err)
	}
	line = append(line, '\n')
	s.stdinMu.Lock()
	defer s.stdinMu.Unlock()
	if s.rpc == nil {
		return fmt.Errorf("session has no stdin")
	}
	// Route through the process-level write lock so raw frames serialize with
	// request sends (s.stdinMu alone never covered the Send path).
	if err := s.rpc.WriteFrame(line); err != nil {
		return fmt.Errorf("write raw frame: %w", err)
	}
	return nil
}

// Close tears down the subprocess. Safe to call multiple times.
func (s *Session) Close() error {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return nil
	}
	s.closed = true
	s.mu.Unlock()
	s.setState(StateClosed)
	s.rpc.Close()
	if s.cmd != nil && s.cmd.Process != nil {
		_ = s.cmd.Process.Kill()
		_, _ = s.cmd.Process.Wait()
	}
	return nil
}

// handleProcessExit is the onExit hook for the underlying rpc process.
func (s *Session) handleProcessExit(err error) {
	s.turnMu.Lock()
	defer s.turnMu.Unlock()
	if s.State() == StateClosed {
		// Close() set the state before killing the process. A turn that was
		// still active must still get a terminal event: the SSE handler waits
		// on TurnEnd/TurnFailed to close its turnDone channel and would hang
		// forever otherwise.
		if s.active {
			s.active = false
			s.publish(ChatEvent{Type: TurnFailed, Error: "session closed"})
		}
		return
	}
	wasActive := s.active
	s.active = false
	s.setState(StateClosed)
	// The stderr drain runs on its own goroutine; when the read loop observes
	// stdout EOF (process death) the drain may not have been scheduled yet,
	// so the process's last words can still be sitting in the pipe buffer.
	// Wait (bounded) for the drain to finish before assembling the error so
	// crash diagnostics are not silently lost.
	if s.stderrDone != nil {
		select {
		case <-s.stderrDone:
		case <-time.After(stderrDrainGrace):
		}
	}
	if wasActive {
		msg := "agent process exited"
		if err != nil {
			msg = fmt.Sprintf("agent process exited: %v", err)
		}
		if tail := strings.TrimSpace(s.StderrTail()); tail != "" {
			if len(tail) > stderrTailInErrorLimit {
				tail = tail[len(tail)-stderrTailInErrorLimit:]
			}
			msg = fmt.Sprintf("%s (stderr: %s)", msg, tail)
		}
		s.publish(ChatEvent{Type: TurnFailed, Error: msg})
	}
}

// turnFinished is called by adapters when a turn ends normally (agent_end).
func (s *Session) turnFinished() {
	s.turnMu.Lock()
	defer s.turnMu.Unlock()
	s.active = false
	if s.State() != StateClosed {
		s.setState(StateIdle)
	}
}

// mapEvent converts a raw RPC event to a ChatEvent.
func (s *Session) mapEvent(evt RpcEvent) *ChatEvent {
	if s.mapper == nil {
		return nil
	}
	return s.mapper(evt)
}
