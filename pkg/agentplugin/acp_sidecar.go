// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

// acp_sidecar.go implements the Tier-2 chat driver for chat.tier =
// "sidecar-acp" plugins (design §4.3): Snorkeling spawns the plugin's
// `chat.entry` child process and speaks a newline-delimited JSON-RPC 2.0
// subset over its stdin/stdout (aligned with ACP — Agent Client Protocol):
//
//	Snorkeling -> plugin requests
//	  initialize           {protocolVersion, clientInfo, cwd, model}
//	  session/new          {cwd, sessionId?}
//	  session/prompt       {sessionId, message}
//	  session/cancel       {sessionId}
//	  permission/respond   {requestId, outcome, args?}
//
//	plugin -> Snorkeling notifications
//	  session/update       {sessionId, update:{type: text_delta | thinking_delta |
//	                        tool_start | tool_update | tool_end, ...}}
//	  session/request_permission {requestId, kind, title, options}
//	  turn/done            {sessionId, usage?}
//	  turn/error           {sessionId, message}
//
// The chat.Session (pkg/aisessions/chat) speaks its fixed pi-style JSONL-RPC
// frame vocabulary ("prompt"/"abort"/"get_state"). The driver therefore sits
// as a translating proxy between the Session's in-process pipes and the real
// child process: Session requests are translated to ACP requests, plugin
// notifications pass through as events the acpMapper turns into ChatEvents.
// Import direction stays one-way: pkg/agentplugin -> pkg/aisessions/chat.

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
)

// ACP protocol identifiers.
const (
	ACPProtocolVersion = "acp-v1"
	ACPClientName      = "snorkeling"
)

// ACP request timeouts.
const (
	acpHandshakeTimeout = 30 * time.Second
	acpPromptAckTimeout = 30 * time.Second
	acpCancelTimeout    = 10 * time.Second
)

// Permission outcomes understood by `permission/respond`.
const (
	PermissionAllow = "allow"
	PermissionDeny  = "deny"
)

// ACPAdapter is the chat.Provider implementation for one sidecar-acp plugin.
// It keeps a registry of live drivers keyed by their chat.Session so
// RespondPermission can reach the sidecar that asked.
type ACPAdapter struct {
	manifest AgentPluginManifest
	dir      string

	// ArtifactBaseDir overrides where oversize tool output spills. Empty
	// (the default) resolves to wavebase.GetWaveDataDir() at spill time.
	// Tests inject a temp dir; production leaves it unset.
	ArtifactBaseDir string
}

// NewACPAdapter builds the sidecar-acp provider for one plugin manifest.
// dir is the plugin root directory (empty for compiled-in manifests).
func NewACPAdapter(manifest AgentPluginManifest, dir string) *ACPAdapter {
	return &ACPAdapter{
		manifest: manifest,
		dir:      dir,
	}
}

// Source implements chat.Provider: the plugin id is the chat source id
// (it must match SessionSummary.Source for the same plugin).
func (a *ACPAdapter) Source() string { return a.manifest.ID }

// Capabilities implements chat.Provider from the manifest chat facet.
func (a *ACPAdapter) Capabilities() chat.Capabilities {
	if a.manifest.Chat == nil {
		return chat.Capabilities{}
	}
	return a.manifest.Chat.ChatCapabilities()
}

// liveDrivers maps an active *chat.Session to its driver.
var liveDrivers = struct {
	mu      sync.Mutex
	drivers map[*chat.Session]*acpDriver
}{drivers: map[*chat.Session]*acpDriver{}}

func attachDriver(sess *chat.Session, drv *acpDriver) {
	liveDrivers.mu.Lock()
	liveDrivers.drivers[sess] = drv
	liveDrivers.mu.Unlock()
}

func detachDriver(sess *chat.Session) {
	liveDrivers.mu.Lock()
	delete(liveDrivers.drivers, sess)
	liveDrivers.mu.Unlock()
}

// RespondPermission answers a pending session/request_permission (the
// ChatEvent{Type: AskUser} the GUI showed). outcome is PermissionAllow or
// PermissionDeny. P6 routes this from the CommonText approval table; this
// pack exposes the programmatic path used by the closed-loop test.
func (a *ACPAdapter) RespondPermission(ctx context.Context, session *chat.Session, requestID, outcome string, args map[string]any) error {
	liveDrivers.mu.Lock()
	drv := liveDrivers.drivers[session]
	liveDrivers.mu.Unlock()
	if drv == nil {
		return fmt.Errorf("no active acp driver for session")
	}
	if drv.manifest.ID != a.manifest.ID {
		return fmt.Errorf("session belongs to plugin %q, not %q", drv.manifest.ID, a.manifest.ID)
	}
	return drv.respondPermission(ctx, requestID, outcome, args)
}

// acpDriver is the per-session translating proxy plus JSON-RPC client for one
// spawned sidecar process.
type acpDriver struct {
	manifest AgentPluginManifest
	opts     chat.StartOptions
	sess     *chat.Session

	cmd      *exec.Cmd
	childIn  io.WriteCloser
	childOut io.Reader

	// Session-side pipes: reqR is what the Session writes its requests into,
	// evtW is where the driver writes events/responses back to the Session.
	reqR io.ReadCloser
	evtW io.WriteCloser

	childWriteMu sync.Mutex
	evtWriteMu   sync.Mutex

	// artifactBaseDir is the spill base dir forwarded to the event mapper
	// (mirrors ACPAdapter.ArtifactBaseDir; empty = wave data dir).
	artifactBaseDir string

	mu        sync.Mutex
	nextID    int
	pending   map[string]*pendingRequest
	sessionID string
	closed    bool
	sessionMu sync.Mutex
	stderrBuf *boundedBuffer
}

// pendingRequest is one in-flight JSON-RPC request to the sidecar. onReply,
// when set, runs on the childReadLoop goroutine at the exact moment the
// response frame arrives — crucially BEFORE any later child frame
// (notifications) is forwarded to the chat Session. That ordering is what
// guarantees a prompt's ack reaches the Session before the same turn's
// TurnEnd event (see handlePrompt).
type pendingRequest struct {
	ch      chan acpResponse
	onReply func(acpResponse)
}

type acpResponse struct {
	Result map[string]any
	Err    string
}

type acpFrame struct {
	JSONRPC string          `json:"jsonrpc,omitempty"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  map[string]any  `json:"params,omitempty"`
	Result  map[string]any  `json:"result,omitempty"`
	Error   *acpError       `json:"error,omitempty"`
}

type acpError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

// boundedBuffer keeps the last max bytes written (child stderr tail).
type boundedBuffer struct {
	mu  sync.Mutex
	max int
	buf []byte
}

func (b *boundedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.buf = append(b.buf, p...)
	if b.max > 0 && len(b.buf) > b.max {
		b.buf = b.buf[len(b.buf)-b.max:]
	}
	return len(p), nil
}

func (b *boundedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return string(b.buf)
}

// Start implements chat.Provider: spawns the sidecar child and returns a
// chat.Session wired to it through the translating proxy.
func (a *ACPAdapter) Start(ctx context.Context, opts chat.StartOptions) (*chat.Session, error) {
	if a.manifest.Chat == nil || a.manifest.Chat.Tier != ChatTierSidecarACP {
		return nil, fmt.Errorf("plugin %q has no sidecar-acp chat facet", a.manifest.ID)
	}
	entry := expandArgv(a.manifest.Chat.Entry, a.dir)
	if len(entry) == 0 {
		return nil, fmt.Errorf("plugin %q: empty chat.entry", a.manifest.ID)
	}
	// Trust gate (design §4.1): an external plugin is re-verified against its
	// pinned SHA-256 bytes at spawn time, not just at discovery time — nothing
	// can swap the script on disk between listing and launching.
	if a.dir != "" {
		if err := a.verifyCurrentTrust(); err != nil {
			return nil, err
		}
	}
	cmd := exec.Command(entry[0], entry[1:]...)
	if a.dir != "" {
		cmd.Dir = a.dir
	} else if opts.ProjectPath != "" {
		cmd.Dir = opts.ProjectPath
	}
	cmd.Env = chat.MergeProcessEnv(os.Environ(), opts.Env)

	childIn, err := cmd.StdinPipe()
	if err != nil {
		return nil, fmt.Errorf("plugin %q: stdin pipe: %w", a.manifest.ID, err)
	}
	childOut, err := cmd.StdoutPipe()
	if err != nil {
		return nil, fmt.Errorf("plugin %q: stdout pipe: %w", a.manifest.ID, err)
	}
	stderrBuf := &boundedBuffer{max: 8 * 1024}
	cmd.Stderr = stderrBuf
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("plugin %q: spawn sidecar %q: %w", a.manifest.ID, entry[0], err)
	}

	// Pipe A: Session -> driver (requests). Pipe B: driver -> Session (events).
	reqR, reqW := io.Pipe()
	evtR, evtW := io.Pipe()

	sess := chat.NewSessionWithIO(a.manifest.ID, opts, reqW, evtR)
	mapper := &acpMapper{artifactBaseDir: a.ArtifactBaseDir}
	sess.SetMapper(mapper.mapEvent)

	drv := &acpDriver{
		manifest:        a.manifest,
		opts:            opts,
		sess:            sess,
		cmd:             cmd,
		childIn:         childIn,
		childOut:        childOut,
		reqR:            reqR,
		evtW:            evtW,
		pending:         map[string]*pendingRequest{},
		stderrBuf:       stderrBuf,
		artifactBaseDir: a.ArtifactBaseDir,
	}
	attachDriver(sess, drv)
	go drv.run()
	return sess, nil
}

// verifyCurrentTrust recomputes the manifest + entry SHA-256 from disk and
// requires a current trust pin. It runs before any child is spawned.
func (a *ACPAdapter) verifyCurrentTrust() error {
	manifestData, err := os.ReadFile(filepath.Join(a.dir, "manifest.json"))
	if err != nil {
		return fmt.Errorf("plugin %q: read manifest: %w", a.manifest.ID, err)
	}
	manifestSha := Sha256Hex(manifestData)
	entrySha := ""
	entryPath := EntryFilePath(&a.manifest, a.dir)
	if entryPath != "" {
		entrySha, err = Sha256File(entryPath)
		if err != nil {
			return fmt.Errorf("plugin %q: read entry: %w", a.manifest.ID, err)
		}
	}
	store, err := LoadTrustStore(TrustStorePath())
	if err != nil {
		return fmt.Errorf("plugin %q: trust store: %w", a.manifest.ID, err)
	}
	state := store.Verify(a.manifest.ID, manifestSha, entrySha)
	if state != TrustTrusted {
		return fmt.Errorf("plugin %q is %s: refusing to spawn sidecar (re-approve in the plugin center after reviewing the diff)", a.manifest.ID, state)
	}
	return nil
}

// respondPermission sends permission/respond to the sidecar.
func (d *acpDriver) respondPermission(ctx context.Context, requestID, outcome string, args map[string]any) error {
	if strings.TrimSpace(requestID) == "" {
		return fmt.Errorf("requestId is required")
	}
	if outcome == "" {
		outcome = PermissionDeny
	}
	params := map[string]any{
		"sessionId": d.currentSessionID(),
		"requestId": requestID,
		"outcome":   outcome,
	}
	if len(args) > 0 {
		params["args"] = args
	}
	_, err := d.request(ctx, "permission/respond", params, acpCancelTimeout)
	return err
}

func (d *acpDriver) currentSessionID() string {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.sessionID
}

// run starts the child stdout reader and serves Session requests until the
// session closes or the child dies.
func (d *acpDriver) run() {
	go d.childReadLoop()
	d.sessionRequestLoop()
}

// sessionRequestLoop reads request frames from the Session-side pipe:
// {"id": "...", "type": "prompt", "message": "..."} and translates them.
func (d *acpDriver) sessionRequestLoop() {
	scanner := bufio.NewScanner(d.reqR)
	scanner.Buffer(make([]byte, 0, 64*1024), 16*1024*1024)
	for scanner.Scan() {
		line := scanner.Bytes()
		if len(line) == 0 {
			continue
		}
		var frame map[string]any
		if err := json.Unmarshal(line, &frame); err != nil {
			continue
		}
		id := acpString(frame["id"])
		method := acpString(frame["type"])
		switch method {
		case "prompt", "steer", "follow_up":
			d.handlePrompt(id, acpString(frame["message"]))
		case "abort":
			d.handleCancel(id)
		case "get_state":
			d.writeSessionResponse(id, map[string]any{"sessionId": d.currentSessionID()}, true, "")
		default:
			// Control methods not supported by the sidecar tier: report an
			// explicit rejection (the manifest capabilities already gate them
			// off in the GUI; this is defense in depth).
			d.writeSessionResponse(id, nil, false, fmt.Sprintf("method %q not supported by sidecar-acp", method))
		}
	}
	// Session closed (its stdin pipe was closed): tear the child down.
	d.shutdown()
}

func (d *acpDriver) handlePrompt(requestID, message string) {
	ctx, cancel := context.WithTimeout(context.Background(), acpHandshakeTimeout)
	defer cancel()
	sid, err := d.ensureSession(ctx)
	if err != nil {
		d.writeSessionResponse(requestID, nil, false, err.Error())
		return
	}
	// Emit TurnStart before the prompt so the GUI brackets the turn.
	d.writeEvent("turn/start", map[string]any{"sessionId": sid})

	// replied (CAS) makes the ack write-once: exactly one of the onReply
	// callback (child's response) or the error path below writes the Session
	// response frame.
	var replied atomic.Bool
	reply := func(resp acpResponse) {
		if !replied.CompareAndSwap(false, true) {
			return
		}
		if resp.Err != "" {
			d.writeSessionResponse(requestID, nil, false, resp.Err)
			return
		}
		result := resp.Result
		if result == nil {
			result = map[string]any{}
		}
		if _, ok := result["sessionId"]; !ok {
			result["sessionId"] = sid
		}
		d.writeSessionResponse(requestID, result, true, "")
	}
	ackCtx, ackCancel := context.WithTimeout(context.Background(), acpPromptAckTimeout)
	defer ackCancel()
	// The ack is written from childReadLoop via onReply so that, on the
	// Session-side event pipe, the prompt response frame ALWAYS precedes any
	// notification the sidecar emits for this turn (turn/done above all).
	// If it could be written afterwards, the Session's readLoop might process
	// TurnEnd while the in-flight Prompt still holds the session turn lock —
	// a deadlock (observed as a rare flake before this ordering guarantee).
	_, err = d.requestWithReply(ackCtx, "session/prompt", map[string]any{
		"sessionId": sid,
		"message":   message,
	}, acpPromptAckTimeout, reply)
	if err != nil {
		reply(acpResponse{Err: err.Error()})
	}
}

func (d *acpDriver) handleCancel(requestID string) {
	sid := d.currentSessionID()
	if sid != "" {
		ctx, cancel := context.WithTimeout(context.Background(), acpCancelTimeout)
		defer cancel()
		_, _ = d.request(ctx, "session/cancel", map[string]any{"sessionId": sid}, acpCancelTimeout)
	}
	d.writeSessionResponse(requestID, map[string]any{}, true, "")
}

// ensureSession performs the initialize -> session/new handshake once per
// process. The session/new result's sessionId is announced to the chat
// Session as a synthetic "session/started" event (ThreadStart + SessionID),
// which drives the PromoteSession flow.
func (d *acpDriver) ensureSession(ctx context.Context) (string, error) {
	d.sessionMu.Lock()
	defer d.sessionMu.Unlock()
	if sid := d.currentSessionID(); sid != "" {
		return sid, nil
	}
	initParams := map[string]any{
		"protocolVersion": ACPProtocolVersion,
		"clientInfo": map[string]any{
			"name": ACPClientName,
		},
	}
	if d.opts.ProjectPath != "" {
		initParams["cwd"] = d.opts.ProjectPath
	}
	if d.opts.Model != "" {
		initParams["model"] = d.opts.Model
	}
	if _, err := d.request(ctx, "initialize", initParams, acpHandshakeTimeout); err != nil {
		return "", fmt.Errorf("acp initialize: %w", err)
	}
	newParams := map[string]any{}
	if d.opts.ProjectPath != "" {
		newParams["cwd"] = d.opts.ProjectPath
	}
	if d.opts.SessionID != "" {
		newParams["sessionId"] = d.opts.SessionID
	}
	result, err := d.request(ctx, "session/new", newParams, acpHandshakeTimeout)
	if err != nil {
		return "", fmt.Errorf("acp session/new: %w", err)
	}
	sid := acpString(result["sessionId"])
	if sid == "" {
		return "", fmt.Errorf("acp session/new: sidecar returned no sessionId")
	}
	d.mu.Lock()
	d.sessionID = sid
	d.mu.Unlock()
	d.writeEvent("session/started", map[string]any{"sessionId": sid})
	return sid, nil
}

// request sends one JSON-RPC request to the sidecar and waits for its
// response, the timeout, or driver shutdown.
func (d *acpDriver) request(ctx context.Context, method string, params map[string]any, timeout time.Duration) (map[string]any, error) {
	return d.requestWithReply(ctx, method, params, timeout, nil)
}

// requestWithReply is request with an onReply hook executed on the
// childReadLoop goroutine when the response frame arrives, before any later
// child frame is forwarded to the Session (ordering guarantee, see
// pendingRequest).
func (d *acpDriver) requestWithReply(ctx context.Context, method string, params map[string]any, timeout time.Duration, onReply func(acpResponse)) (map[string]any, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	d.mu.Lock()
	if d.closed {
		d.mu.Unlock()
		return nil, fmt.Errorf("acp sidecar closed")
	}
	d.nextID++
	id := fmt.Sprintf("acp-%d", d.nextID)
	pr := &pendingRequest{ch: make(chan acpResponse, 1), onReply: onReply}
	d.pending[id] = pr
	d.mu.Unlock()

	frame := map[string]any{
		"jsonrpc": "2.0",
		"id":      id,
		"method":  method,
	}
	if params != nil {
		frame["params"] = params
	}
	line, err := json.Marshal(frame)
	if err != nil {
		d.removePending(id)
		return nil, err
	}
	if err := d.writeChild(append(line, '\n')); err != nil {
		d.removePending(id)
		return nil, err
	}

	var timer *time.Timer
	var timerCh <-chan time.Time
	if timeout > 0 {
		timer = time.NewTimer(timeout)
		defer timer.Stop()
		timerCh = timer.C
	}
	select {
	case resp := <-pr.ch:
		if resp.Err != "" {
			return nil, fmt.Errorf("%s", resp.Err)
		}
		return resp.Result, nil
	case <-timerCh:
		d.removePending(id)
		return nil, fmt.Errorf("acp %s timed out after %s", method, timeout)
	case <-ctx.Done():
		d.removePending(id)
		return nil, ctx.Err()
	}
}

func (d *acpDriver) removePending(id string) {
	d.mu.Lock()
	delete(d.pending, id)
	d.mu.Unlock()
}

// childReadLoop reads the sidecar's stdout: responses resolve pending
// requests; everything else (notifications) is forwarded to the chat Session
// as an event frame.
func (d *acpDriver) childReadLoop() {
	scanner := bufio.NewScanner(d.childOut)
	scanner.Buffer(make([]byte, 0, 64*1024), 16*1024*1024)
	for scanner.Scan() {
		line := scanner.Bytes()
		if len(line) == 0 {
			continue
		}
		var frame acpFrame
		if err := json.Unmarshal(line, &frame); err != nil {
			continue // tolerate non-JSON noise on stdout
		}
		if frame.Method != "" {
			// Plugin -> Snorkeling notification (session/update,
			// session/request_permission, turn/done, turn/error).
			d.writeEvent(frame.Method, frame.Params)
			continue
		}
		if len(frame.ID) > 0 {
			id := rawIDToString(frame.ID)
			d.mu.Lock()
			pr := d.pending[id]
			delete(d.pending, id)
			d.mu.Unlock()
			if pr == nil {
				continue
			}
			resp := acpResponse{Result: frame.Result}
			if frame.Error != nil {
				resp.Err = frame.Error.Message
				if resp.Err == "" {
					resp.Err = fmt.Sprintf("acp error code %d", frame.Error.Code)
				}
			}
			// onReply runs here — before any later child frame (notifications)
			// is forwarded — so the Session sees the prompt ack before the
			// same turn's events (ordering guarantee, see pendingRequest).
			if pr.onReply != nil {
				pr.onReply(resp)
			}
			pr.ch <- resp
		}
	}
	// Stdout EOF: child exited. Fail pending requests, tell the Session the
	// process is gone, and release the process handle.
	d.failPending(fmt.Errorf("acp sidecar exited"))
	d.shutdown()
}

func (d *acpDriver) failPending(err error) {
	d.mu.Lock()
	pending := d.pending
	d.pending = map[string]*pendingRequest{}
	d.mu.Unlock()
	for _, pr := range pending {
		select {
		case pr.ch <- acpResponse{Err: err.Error()}:
		default:
		}
	}
}

// shutdown closes the child stdin, kills the process, fails pending requests,
// and closes the event pipe so the chat Session observes the process exit.
func (d *acpDriver) shutdown() {
	d.mu.Lock()
	if d.closed {
		d.mu.Unlock()
		return
	}
	d.closed = true
	d.mu.Unlock()

	_ = d.childIn.Close()
	if d.cmd != nil && d.cmd.Process != nil {
		_ = d.cmd.Process.Kill()
		_, _ = d.cmd.Process.Wait()
	}
	d.failPending(fmt.Errorf("acp sidecar closed"))
	detachDriver(d.sess)
	_ = d.evtW.Close()
	_ = d.reqR.Close()
}

func (d *acpDriver) writeChild(line []byte) error {
	d.childWriteMu.Lock()
	defer d.childWriteMu.Unlock()
	_, err := d.childIn.Write(line)
	return err
}

// writeEvent forwards one plugin notification to the chat Session as
// {"type": <method>, "params": <params>}.
func (d *acpDriver) writeEvent(method string, params map[string]any) {
	frame := map[string]any{"type": method}
	if params != nil {
		frame["params"] = params
	}
	line, err := json.Marshal(frame)
	if err != nil {
		return
	}
	d.evtWriteMu.Lock()
	_, _ = d.evtW.Write(append(line, '\n'))
	d.evtWriteMu.Unlock()
}

// writeSessionResponse replies to one Session request frame in the
// JsonlRpcProcess response vocabulary: {"id","type":"response","success",...}.
func (d *acpDriver) writeSessionResponse(id string, data map[string]any, success bool, errMsg string) {
	frame := map[string]any{
		"id":      id,
		"type":    "response",
		"success": success,
	}
	if data != nil {
		frame["data"] = data
	}
	if errMsg != "" {
		frame["error"] = errMsg
	}
	line, err := json.Marshal(frame)
	if err != nil {
		return
	}
	d.evtWriteMu.Lock()
	_, _ = d.evtW.Write(append(line, '\n'))
	d.evtWriteMu.Unlock()
}

// acpMapper turns ACP notification events into the ChatEvent vocabulary.
// Tool call detail fields are routed through SpillToolOutput so an
// oversized sidecar output can never balloon the in-memory event stream:
// the inline Detail stays <= MaxInlineToolOutputBytes and the full payload
// spills to <artifactBaseDir>/plugin-artifacts.
type acpMapper struct {
	artifactBaseDir string
}

// spillDetail caps one tool update's detail field (see SpillToolOutput).
func (m *acpMapper) spillDetail(upd map[string]any) string {
	detail, _, _ := SpillToolOutput(m.artifactBaseDir, acpString(upd["toolCallId"]), acpString(upd["detail"]))
	return detail
}

func (m *acpMapper) mapEvent(evt chat.RpcEvent) *chat.ChatEvent {
	params, _ := evt.Raw["params"].(map[string]any)
	switch evt.Type {
	case "turn/start":
		return &chat.ChatEvent{Type: chat.TurnStart}
	case "session/started":
		return &chat.ChatEvent{Type: chat.ThreadStart, SessionID: acpString(params["sessionId"])}
	case "session/update":
		upd, _ := params["update"].(map[string]any)
		if upd == nil {
			return nil
		}
		switch acpString(upd["type"]) {
		case "text_delta":
			return &chat.ChatEvent{Type: chat.AssistantDelta, Text: acpString(upd["delta"])}
		case "thinking_delta":
			return &chat.ChatEvent{Type: chat.ThinkingDelta, Text: acpString(upd["delta"])}
		case "tool_start":
			return &chat.ChatEvent{
				Type: chat.ToolCallStart, ToolCallID: acpString(upd["toolCallId"]),
				ToolName: acpString(upd["toolName"]), ToolStatus: "running",
				Detail: m.spillDetail(upd),
			}
		case "tool_update":
			return &chat.ChatEvent{
				Type: chat.ToolCallUpdate, ToolCallID: acpString(upd["toolCallId"]),
				ToolName: acpString(upd["toolName"]), ToolStatus: "running",
				Detail: m.spillDetail(upd),
			}
		case "tool_end":
			status := acpString(upd["status"])
			if status == "" {
				status = "completed"
			}
			return &chat.ChatEvent{
				Type: chat.ToolCallEnd, ToolCallID: acpString(upd["toolCallId"]),
				ToolName: acpString(upd["toolName"]), ToolStatus: status,
				Detail: m.spillDetail(upd),
			}
		default:
			return nil // tolerate unknown update kinds
		}
	case "session/request_permission":
		body := map[string]any{}
		for k, v := range params {
			body[k] = v
		}
		return &chat.ChatEvent{Type: chat.AskUser, AskUserID: acpString(params["requestId"]), AskUserBody: body}
	case "turn/done":
		return &chat.ChatEvent{Type: chat.TurnEnd, Usage: acpParseUsage(params["usage"])}
	case "turn/error":
		msg := acpString(params["message"])
		if msg == "" {
			msg = "acp sidecar reported turn/error"
		}
		return &chat.ChatEvent{Type: chat.TurnFailed, Error: msg}
	default:
		return nil
	}
}

func acpParseUsage(v any) *chat.ChatUsage {
	m, ok := v.(map[string]any)
	if !ok {
		return nil
	}
	return &chat.ChatUsage{
		InputTokens:      acpInt(m["input"]),
		OutputTokens:     acpInt(m["output"]),
		CacheReadTokens:  acpInt(m["cacheRead"]),
		CacheWriteTokens: acpInt(m["cacheWrite"]),
		TotalCostUsd:     acpFloat(m["cost"]),
	}
}

func acpString(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}

func acpInt(v any) int {
	switch n := v.(type) {
	case float64:
		return int(n)
	case int:
		return n
	case int64:
		return int(n)
	}
	return 0
}

func acpFloat(v any) float64 {
	if f, ok := v.(float64); ok {
		return f
	}
	return 0
}

func rawIDToString(raw json.RawMessage) string {
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return s
	}
	return strings.TrimSpace(string(raw))
}
