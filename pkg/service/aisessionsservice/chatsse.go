// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessionsservice

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/web/sse"
)

// chatManager is the app-wide registry of live GUI chat sessions. It lives at
// package scope so both the SSE handler and the service control methods
// (ChatAbort / ChatClose) share one manager.
var chatManager = chat.DefaultManager()

// modelsCacheTTL bounds the process-level cache of get_available_models
// results. The model registry is near-static (pi config/auth), so re-spawning
// a pi subprocess (seconds of startup) just to list models is wasted latency.
const modelsCacheTTL = 10 * time.Minute

type modelsCacheEntry struct {
	data      any
	fetchedAt time.Time
}

var modelsCache = struct {
	sync.Mutex
	bySource map[string]modelsCacheEntry
}{bySource: map[string]modelsCacheEntry{}}

func getCachedModels(source string) (any, bool) {
	modelsCache.Lock()
	defer modelsCache.Unlock()
	entry, ok := modelsCache.bySource[source]
	if !ok || time.Since(entry.fetchedAt) > modelsCacheTTL {
		return nil, false
	}
	return entry.data, true
}

func putCachedModels(source string, data any) {
	modelsCache.Lock()
	defer modelsCache.Unlock()
	modelsCache.bySource[source] = modelsCacheEntry{data: data, fetchedAt: time.Now()}
}

// ChatImage is one base64-encoded image attachment (pi ImageContent shape).
type ChatImage struct {
	Data     string `json:"data"`     // base64-encoded bytes
	MimeType string `json:"mimeType"` // e.g. image/png
}

// ChatCommand is one allowlisted agent control call (model/thinking/compaction/
// command discovery). Executed instead of a prompt when set.
type ChatCommand struct {
	Name string         `json:"name"`           // e.g. get_commands, set_model, compact
	Args map[string]any `json:"args,omitempty"` // e.g. {"provider":"anthropic","modelId":"..."}
}

// AISessionsChatRequest is the POST body for the streaming chat endpoint.
// SessionID is optional: omit it to create a new chat session; pi will assign
// a session UUID accessible via the session_state snapshot event.
type AISessionsChatRequest struct {
	Source            string       `json:"source"`                      // "pi" (others TBD)
	SessionID         string       `json:"sessionId,omitempty"`         // existing session uuid to resume; omit for new
	ClientKey         string       `json:"clientKey,omitempty"`         // stable GUI key while creating a new session
	ProjectPath       string       `json:"projectPath,omitempty"`       // cwd
	Provider          string       `json:"provider,omitempty"`          // model provider
	Model             string       `json:"model,omitempty"`             // model id
	SessionDir        string       `json:"sessionDir,omitempty"`        // override (tests/isolated)
	Message           string       `json:"message,omitempty"`           // user text; empty = attach/command only
	Images            []ChatImage  `json:"images,omitempty"`            // inline image attachments for Message
	StreamingBehavior string       `json:"streamingBehavior,omitempty"` // steer/followUp when a turn is running
	NoExtensions      bool         `json:"noExtensions,omitempty"`      // suppress agent extensions
	Command           *ChatCommand `json:"command,omitempty"`           // control call (no prompt)
	// Follow switches the endpoint to read-only "attach to an already-live
	// session" mode: replay buffered events since SinceSeq, then stream live
	// events. It never spawns a subprocess and never aborts on disconnect.
	Follow             bool   `json:"follow,omitempty"`
	SinceSeq           uint64 `json:"sinceSeq,omitempty"`
	DetachOnDisconnect bool   `json:"detachOnDisconnect,omitempty"` // keep the turn running when the SSE client disconnects
}

type aiSessionsChatSourcesResponse struct {
	Sources []chat.ProviderDescriptor `json:"sources"`
}

// AISessionsChatStreamHandler implements POST /api/aisessions-chat (SSE).
//
// One POST = attach to (or spawn) one chat session and optionally start one
// turn. The response streams ChatEvents as SSE `data:` lines until the turn
// ends, the process exits, or the client disconnects. The session itself stays
// alive in chatManager between requests, so follow-up prompts are cheap.
//
// On client disconnect mid-turn the running turn is aborted so the agent is
// never left doing orphaned work after the GUI view closed.
func AISessionsChatStreamHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(aiSessionsChatSourcesResponse{Sources: chat.AvailableProviders()})
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req AISessionsChatRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, fmt.Sprintf("invalid request body: %v", err), http.StatusBadRequest)
		return
	}
	if req.Source == "" {
		http.Error(w, "source is required", http.StatusBadRequest)
		return
	}
	provider, err := chat.ProviderForSource(req.Source)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	caps := provider.Capabilities()

	sseHandler := sse.MakeSSEHandlerCh(w, r.Context())
	defer sseHandler.Close()
	if err := sseHandler.SetupSSE(); err != nil {
		return
	}

	// get_local_skills is served entirely from the local filesystem scan
	// (project + global .agents/skills): it needs no provider capability,
	// no live session, and never spawns a subprocess, so it is short-
	// circuited before the capability gate and Ensure() below.
	if req.Command != nil && req.Command.Name == "get_local_skills" {
		projectPath := wavebase.ExpandHomeDirSafe(req.ProjectPath)
		_ = sseHandler.WriteJsonData(map[string]any{
			"type":    "command_result",
			"command": "get_local_skills",
			"data":    map[string]any{"commands": discoverLocalSkills(projectPath)},
		})
		return
	}

	// Capability gate (design §2.6): a control command the provider does not
	// support gets a structured `unsupported: true` result instead of a hard
	// error, and never spawns a subprocess. The frontend normally hides these
	// controls already; this keeps stray callers honest.
	if req.Command != nil && !chat.CommandSupported(caps, req.Command.Name) {
		_ = sseHandler.WriteJsonData(map[string]any{
			"type":        "command_result",
			"command":     req.Command.Name,
			"unsupported": true,
			"error":       fmt.Sprintf("%s does not support %q", req.Source, req.Command.Name),
		})
		return
	}

	// Follow mode: read-only mount on an existing live session. No spawn,
	// no prompt, no abort on disconnect — the session keeps running for its
	// current (possibly headless) owner.
	pump := newChatEventPump(r.Context(), sseHandler.WriteJsonDataBlocking)
	defer pump.Close()

	if req.Follow {
		handleChatFollowStream(pump, r, req)
		return
	}

	// The GUI may pass shell-style abbreviated paths ("~/proj"); Go's exec
	// does not expand ~, so chdir would fail with "no such file or directory".
	projectPath := wavebase.ExpandHomeDirSafe(req.ProjectPath)
	sessionDir := wavebase.ExpandHomeDirSafe(req.SessionDir)
	// Serve the model list from the process cache when warm — a cache hit
	// skips Ensure() entirely, so no pi subprocess is spawned for this request.
	if req.Command != nil && req.Command.Name == "get_available_models" {
		if data, ok := getCachedModels(req.Source); ok {
			pump.EnqueueRaw(map[string]any{"type": "command_result", "command": req.Command.Name, "data": data})
			return
		}
	}

	opts := chat.StartOptions{
		SessionID:    req.SessionID,
		ClientKey:    req.ClientKey,
		ProjectPath:  projectPath,
		Provider:     req.Provider,
		Model:        req.Model,
		SessionDir:   sessionDir,
		NoExtensions: req.NoExtensions,
	}
	session, isNew, sessionKey, err := chatManager.Ensure(r.Context(), provider, opts)
	if err != nil {
		pump.EnqueueRaw(map[string]any{"type": sse.AiMsgError, "errorText": fmt.Sprintf("chat session start failed: %v", err)})
		return
	}
	if isNew {
		svrDebugf("chat session spawned: source=%q session=%q key=%q", req.Source, req.SessionID, sessionKey)
	}

	// local-mirror transcript writer (design §2.3.3): sources with opaque
	// stores (antigravity) persist the GUI conversation through the
	// snorkeling-owned JSONL mirror instead of the agent's database.
	var mirror *chat.LocalTranscriptMirror
	if caps.PersistedTranscriptMode == "local-mirror" {
		mirror = chat.NewLocalTranscriptMirror(req.Source, req.SessionID)
	}

	// Emit a session snapshot so the frontend can prime the header without
	// waiting for the first turn. For an existing warm session sending a prompt,
	// reuse the cached state to avoid blocking TTFT on a synchronous get_state RPC.
	var state *chat.SessionStateInfo
	if req.Message != "" && req.Command == nil && !isNew {
		if cached := session.CachedState(); cached != nil {
			state = cached
			pump.EnqueueRaw(map[string]any{"type": "session_state", "state": cached})
		}
	}
	if state == nil {
		if st, err := session.GetState(r.Context()); err == nil {
			state = st
			pump.EnqueueRaw(map[string]any{"type": "session_state", "state": st})
			// If the agent assigned a real session ID up front (pi), promote the
			// session from its transient key so subsequent requests with the real
			// ID can find it.
			if st.SessionID != "" && req.SessionID == "" {
				chatManager.PromoteSession(req.Source, sessionKey, st.SessionID, session)
				if mirror != nil {
					mirror.ObserveSessionID(st.SessionID)
				}
			}
		}
	}
	registerLiveChatSession(req, state, projectPath)

	if req.Command != nil {
		data, err := session.Control(r.Context(), req.Command.Name, req.Command.Args)
		result := map[string]any{"type": "command_result", "command": req.Command.Name}
		if err != nil {
			result["error"] = err.Error()
		} else {
			result["data"] = data
			if req.Command.Name == "get_available_models" {
				putCachedModels(req.Source, data)
			}
			// Model/thinking changes are reflected in a fresh state snapshot.
			if req.Command.Name == "set_model" || req.Command.Name == "set_thinking_level" {
				if st, err := session.GetState(r.Context()); err == nil {
					pump.EnqueueRaw(map[string]any{"type": "session_state", "state": st})
				}
			}
		}
		pump.EnqueueRaw(result)
		return
	}

	if req.Message == "" {
		// Attach-only: snapshot emitted, stream ends. The GUI keeps the session
		// alive for a later prompt via another POST.
		return
	}

	// Mirror writer subscribes BEFORE the SSE subscriber: publish() notifies in
	// subscription order, so the assistant record is guaranteed on disk before
	// the turn_done channel closes and TurnPersisted{Persisted: true} is sent.
	// The subscription self-releases after the terminal turn event (and on
	// handler exit), so detach-on-disconnect turns still get their final
	// record.
	if mirror != nil {
		var unsubMirror func()
		unsubMirror = session.OnEvent(func(evt chat.ChatEvent) {
			mirror.ObserveEvent(evt)
			if evt.Type == chat.TurnEnd || evt.Type == chat.TurnFailed {
				if unsubMirror != nil {
					unsubMirror()
				}
			}
		})
		defer func() {
			if unsubMirror != nil {
				unsubMirror()
			}
		}()
	}

	// Wire mapped ChatEvents to the SSE stream.
	turnDone := make(chan struct{})
	var endType chat.ChatEventType
	// hubSessionID tracks the promoted real session id for the AskUser→Hub
	// board sync (Pack P6a). Written and read only on the session reader
	// goroutine (the OnEvent callback below), so no extra lock is needed.
	hubSessionID := req.SessionID
	unsub := session.OnEvent(func(evt chat.ChatEvent) {
		if evt.Type == chat.TurnEnd || evt.Type == chat.TurnFailed {
			endType = evt.Type
			select {
			case <-turnDone:
			default:
				close(turnDone)
			}
		}
		// B1: adapters that learn the agent session id mid-turn (agy init,
		// codex thread.started, claude system init) promote the chat session
		// to its real key immediately, so the very next request (or a
		// reconnecting view) resolves to the same subprocess.
		if evt.Type == chat.ThreadStart && evt.SessionID != "" && evt.SessionID != req.SessionID {
			if req.SessionID == "" {
				chatManager.PromoteSession(req.Source, sessionKey, evt.SessionID, session)
			}
			if mirror != nil {
				mirror.ObserveSessionID(evt.SessionID)
			}
			hubSessionID = evt.SessionID
			registerLiveChatSession(req, &chat.SessionStateInfo{SessionID: evt.SessionID}, projectPath)
		}
		// P6a: an AskUser permission request is mirrored into the Hub approval
		// board (CommonText 审批牌桌). The in-session SSE card path stays the
		// primary channel; the board is an additive, idempotent second channel.
		if evt.Type == chat.AskUser {
			syncAskUserToHub(req.Source, session, hubSessionID, evt)
		}
		pump.EnqueueEvent(evt)
	})
	defer unsub()

	promptOpts := chat.PromptOptions{Message: req.Message, StreamingBehavior: req.StreamingBehavior}
	for _, img := range req.Images {
		promptOpts.Images = append(promptOpts.Images, chat.ImageContent{Type: "image", Data: img.Data, MimeType: img.MimeType})
	}
	if mirror != nil && req.Message != "" {
		mirror.RecordUserPrompt("", req.Message)
	}
	recordsBefore := 0
	if mirror != nil {
		recordsBefore = mirror.Records()
	}
	if err := session.PromptWithOptions(r.Context(), promptOpts); err != nil {
		pump.EnqueueRaw(map[string]any{"type": sse.AiMsgError, "errorText": fmt.Sprintf("prompt rejected: %v", err)})
		return
	}

	select {
	case <-turnDone:
		// Normal turn end: confirm the transcript was flushed to disk before
		// handing control back to the GUI, then emit a terminal turn_persisted
		// event so the frontend can swap the streaming view for the persisted
		// one without polling. Failures skip the wait (file state uncertain).
		// Local-mirror sessions (antigravity) have no readable agent file to
		// wait for — their "persisted" is the mirror record itself.
		if endType == chat.TurnEnd {
			var persisted bool
			if mirror != nil {
				persisted = mirror.Records() > recordsBefore
			} else {
				persistCtx, cancel := context.WithTimeout(context.Background(), chat.DefaultPersistTimeout)
				persisted = session.WaitPersisted(persistCtx, chat.DefaultPersistTimeout)
				cancel()
			}
			if st, err := session.GetState(context.Background()); err == nil {
				// B1: agents that only reveal their session id during the first
				// turn (Antigravity, Codex) must still be promoted after it — the
				// pre-P1 handler refreshed the state for the frontend but never
				// re-keyed the chat manager, so the second round spawned a new
				// subprocess and lost the conversation thread.
				if st.SessionID != "" && req.SessionID == "" {
					chatManager.PromoteSession(req.Source, sessionKey, st.SessionID, session)
					registerLiveChatSession(req, st, projectPath)
				}
				if mirror != nil {
					mirror.ObserveSessionID(st.SessionID)
				}
				pump.EnqueueRaw(map[string]any{"type": "session_state", "state": st})
			}
			pump.EnqueueEvent(chat.ChatEvent{Type: chat.TurnPersisted, Persisted: persisted})
		}
	case <-r.Context().Done():
		// Client vanished mid-turn. Default: stop the agent so it doesn't
		// keep working for a view nobody is watching. Detach mode (headless
		// callers) leaves the turn running instead.
		if !req.DetachOnDisconnect {
			_ = session.Abort(r.Context())
		}
	}
}

// writeChatSessionNotLive emits the terminal frame telling a follow-mode
// client the requested session is not available for live attachment.
func writeChatSessionNotLive(pump *chatEventPump, req AISessionsChatRequest) {
	pump.EnqueueRaw(map[string]any{
		"type":      "session_not_live",
		"source":    req.Source,
		"sessionId": req.SessionID,
	})
}

// chatFollowClosePoll is how often the follow loop checks whether the session
// died quietly (process exit without a closing event).
const chatFollowClosePoll = 500 * time.Millisecond

// handleChatFollowStream implements req.Follow: look up an existing live
// session, replay buffered events after req.SinceSeq, then forward live
// events until the client disconnects or the session closes. Never spawns a
// subprocess and never calls session.Abort.
func handleChatFollowStream(pump *chatEventPump, r *http.Request, req AISessionsChatRequest) {
	if req.SessionID == "" {
		writeChatSessionNotLive(pump, req)
		return
	}
	session := chatManager.Get(req.Source, req.SessionID)
	if session == nil || session.State() == chat.StateClosed {
		writeChatSessionNotLive(pump, req)
		return
	}
	// Best-effort state snapshot (bounded so a wedged agent can't stall the
	// stream from opening).
	stateCtx, cancelState := context.WithTimeout(context.Background(), 1500*time.Millisecond)
	if st, err := session.GetState(stateCtx); err == nil {
		pump.EnqueueRaw(map[string]any{"type": "session_state", "state": st})
	}
	cancelState()

	var attachMu sync.Mutex
	var liveBuf []chat.ChatEvent
	replayedDone := false
	replayed, dropped, unsub := session.Attach(req.SinceSeq, func(evt chat.ChatEvent) {
		if evt.Type == chat.AskUser {
			syncAskUserToHub(req.Source, session, req.SessionID, evt)
		}
		attachMu.Lock()
		if !replayedDone {
			liveBuf = append(liveBuf, evt)
			attachMu.Unlock()
			return
		}
		attachMu.Unlock()
		pump.EnqueueEvent(evt)
	})
	defer unsub()
	if dropped {
		pump.EnqueueEvent(chat.ChatEvent{Type: chat.SystemNotice, Notice: "earlier events truncated"})
	}
	for i := range replayed {
		// P6a: replayed AskUser events register idempotently on the Hub board
		// (resolved requests are never resurrected).
		if replayed[i].Type == chat.AskUser {
			syncAskUserToHub(req.Source, session, req.SessionID, replayed[i])
		}
		pump.EnqueueEvent(replayed[i])
	}
	attachMu.Lock()
	for i := range liveBuf {
		pump.EnqueueEvent(liveBuf[i])
	}
	liveBuf = nil
	replayedDone = true
	attachMu.Unlock()

	closeTicker := time.NewTicker(chatFollowClosePoll)
	defer closeTicker.Stop()
	for {
		select {
		case <-r.Context().Done():
			// Client went away: drop the stream, keep the session alive.
			return
		case <-closeTicker.C:
			if session.State() == chat.StateClosed {
				return
			}
		}
	}
}

// registerLiveChatSession records the freshly spawned chat session in the
// aisessions live registry so Summary/Detail resolve it even before the
// agent flushes its transcript file (pi defers file creation until the first
// assistant message). The title is seeded from the first prompt line, which
// is also what the scan-based title derivation would produce later.
func registerLiveChatSession(req AISessionsChatRequest, state *chat.SessionStateInfo, projectPath string) {
	if state == nil || state.SessionID == "" || req.Source == "" {
		return
	}
	nowMS := time.Now().UnixMilli()
	filePath := strings.TrimSpace(state.SessionFile)
	if filePath != "" && !filepath.IsAbs(filePath) && projectPath != "" {
		filePath = filepath.Join(projectPath, filePath)
	}
	summary := aisessions.SessionSummary{
		Source:      req.Source,
		ID:          state.SessionID,
		Title:       provisionalChatTitle(req.Message),
		TitleSource: "live",
		ProjectPath: projectPath,
		CreatedAt:   nowMS,
		UpdatedAt:   nowMS,
		FilePath:    filePath,
	}
	summary.Key = aisessions.StableKey(summary.Source, summary.ID, summary.FilePath)
	aisessions.RegisterLiveSession(summary)
}

// provisionalChatTitle derives the provisional session title from the user's
// prompt: first non-empty line, whitespace-normalized, bounded to 60 chars
// (same shape as the scan-based first_user_message title).
func provisionalChatTitle(message string) string {
	for _, line := range strings.Split(message, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		normalized := strings.Join(strings.Fields(trimmed), " ")
		// Bound by runes, not bytes: byte-slicing at 60 splits a multi-byte
		// rune and pushes U+FFFD into the title (agentrun runTitle, N71).
		runes := []rune(normalized)
		if len(runes) > 60 {
			normalized = string(runes[:60])
		}
		return normalized
	}
	return ""
}

// svrDebugf mirrors aiSessionsDebugf (kept local to the chat file to avoid
// touching the browsing service file in this experimental branch).
func svrDebugf(format string, args ...any) {
	log.Printf("[aisessions-chat] "+format, args...)
}

// ---------------------------------------------------------------------------
// Pack P6a: AskUser permission requests ↔ CommonText approval board
// ---------------------------------------------------------------------------

// askUserRespondTimeout bounds the permission/respond writeback triggered by
// a confirmed board action (HubActCommand).
const askUserRespondTimeout = 15 * time.Second

// syncAskUserToHub mirrors one ChatEvent{AskUser} onto the process-wide Hub
// AskUser board so the permission request appears on the CommonText approval
// deck. Registration is idempotent: a replayed or re-observed event refreshes
// the pending entry, and an already-answered request is never resurrected.
//
// It must stay non-blocking: it runs on the session event-reader goroutine.
func syncAskUserToHub(source string, session *chat.Session, sessionID string, evt chat.ChatEvent) {
	if session == nil || strings.TrimSpace(evt.AskUserID) == "" {
		return
	}
	body := evt.AskUserBody
	if sid := askUserString(body["sessionId"]); sid != "" {
		sessionID = sid
	}
	kind := askUserString(body["kind"])
	title := askUserString(body["title"])
	if title == "" {
		if kind != "" {
			title = fmt.Sprintf("权限请求（%s）", kind)
		} else {
			title = "Agent 权限请求"
		}
	}
	options := askUserOptionLabels(body["options"])
	entry := hub.AskUserEntry{
		Source:    source,
		SessionID: sessionID,
		AskUserID: evt.AskUserID,
		Title:     title,
		Kind:      kind,
		Options:   options,
		Body:      formatAskUserBody(source, sessionID, kind, options),
		CreatedAt: time.Now(),
		Resolve: func(allow bool) error {
			// Pass the AskUser body through: the adapter needs kind/options/value
			// to answer select/input dialogs with {value}/{cancelled:true} shapes
			// instead of the confirm-dialog {confirmed:bool} shape.
			return respondChatPermission(source, session, evt.AskUserID, allow, body)
		},
		Liveness: func() bool { return session.State() != chat.StateClosed },
	}
	if _, err := hub.DefaultAskUserBoard().RegisterAskUser(entry); err != nil {
		svrDebugf("askuser hub sync failed: %v", err)
	}
}

// respondChatPermission writes a board decision back into the live chat
// session through the adapter's permission/respond round-trip. args carries
// the original AskUser body (kind/options/value) so adapters can pick the
// correct wire shape per dialog type.
func respondChatPermission(source string, session *chat.Session, requestID string, allow bool, args map[string]any) error {
	provider, err := chat.ProviderForSource(source)
	if err != nil {
		return fmt.Errorf("chat source %q unavailable: %w", source, err)
	}
	responder, ok := provider.(chat.PermissionResponder)
	if !ok {
		return fmt.Errorf("chat source %q cannot answer permission requests", source)
	}
	outcome := chat.PermissionOutcomeDeny
	if allow {
		outcome = chat.PermissionOutcomeAllow
	}
	ctx, cancel := context.WithTimeout(context.Background(), askUserRespondTimeout)
	defer cancel()
	return responder.RespondPermission(ctx, session, requestID, outcome, args)
}

func askUserString(v any) string {
	if s, ok := v.(string); ok {
		return strings.TrimSpace(s)
	}
	return ""
}

// askUserOptionLabels normalizes the ACP options list ({id, name} objects or
// bare strings) into human labels for the board card.
func askUserOptionLabels(v any) []string {
	items, ok := v.([]any)
	if !ok {
		return nil
	}
	out := make([]string, 0, len(items))
	for _, item := range items {
		switch opt := item.(type) {
		case string:
			if s := strings.TrimSpace(opt); s != "" {
				out = append(out, s)
			}
		case map[string]any:
			id := askUserString(opt["id"])
			name := askUserString(opt["name"])
			switch {
			case id != "" && name != "" && id != name:
				out = append(out, fmt.Sprintf("%s (%s)", id, name))
			case id != "":
				out = append(out, id)
			case name != "":
				out = append(out, name)
			}
		}
	}
	return out
}

func formatAskUserBody(source, sessionID, kind string, options []string) string {
	var b strings.Builder
	if kind != "" {
		fmt.Fprintf(&b, "kind: %s\n", kind)
	}
	if len(options) > 0 {
		b.WriteString("options:\n")
		for _, opt := range options {
			fmt.Fprintf(&b, "  - %s\n", opt)
		}
	}
	if sessionID != "" {
		fmt.Fprintf(&b, "session: %s\n", sessionID)
	}
	if source != "" {
		fmt.Fprintf(&b, "agent: %s", source)
	}
	return strings.TrimRight(b.String(), "\n")
}
