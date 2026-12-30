// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"
)

// AskUserSourceID is the Hub source id for agent permission requests synced
// from live chat sessions (Pack P6a: ACP session/request_permission →
// CommonText approval board).
const AskUserSourceID = "hub-askuser"

// AskUserTTL bounds how long an unanswered permission request stays on the
// board. After the TTL (or once the owning chat session closes) the entry is
// auto-revoked so no zombie pending cards remain.
const AskUserTTL = 30 * time.Minute

// askUserRiskByKind maps the ACP permission kind to a board risk level.
// Unknown kinds default to medium.
func askUserRiskByKind(kind string) string {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case "command", "exec", "shell", "bash":
		return RiskHigh
	case "read", "info", "status":
		return RiskLow
	default:
		return RiskMedium
	}
}

// AskUserEntry is one pending agent permission request. Resolve answers it
// (called by the board's Apply on approve/reject); Liveness reports whether
// the owning chat session is still alive (closed sessions revoke their
// pending cards on the next List).
type AskUserEntry struct {
	Source    string // chat source / plugin id (e.g. "echo-acp")
	SessionID string // agent session id
	AskUserID string // ACP requestId
	Title     string
	Kind      string
	Options   []string
	Body      string
	CreatedAt time.Time

	// Resolve answers the request; allow=true approves, allow=false denies.
	Resolve func(allow bool) error
	// Liveness false means the owning session is gone (auto-revoke).
	Liveness func() bool
}

// askUserRecord is the board's internal stored state.
type askUserRecord struct {
	id        string
	entry     AskUserEntry
	status    string // pending | done | rejected
	rev       int64
	updatedAt time.Time
	// resolveInFlight is set while one caller is inside entry.Resolve (which
	// runs outside the lock). Guards the concurrent double-resolve race
	// (N-1231-hub-askuser-concurrent-resolve): the late caller is a no-op.
	resolveInFlight bool
}

// AskUserBoard is the process-wide registry of pending agent permission
// requests. It is intentionally in-memory: entries are bound to live chat
// sessions, so a persisted pending card would be a zombie after restart.
type AskUserBoard struct {
	mu      sync.Mutex
	entries map[string]*askUserRecord // keyed by record id
	ttl     time.Duration
}

var (
	defaultAskUserBoardOnce sync.Once
	defaultAskUserBoardInst *AskUserBoard
)

// DefaultAskUserBoard returns the process-wide AskUser board that the chat
// SSE handler registers into and the Hub manager reads from.
func DefaultAskUserBoard() *AskUserBoard {
	defaultAskUserBoardOnce.Do(func() {
		defaultAskUserBoardInst = NewAskUserBoard()
	})
	return defaultAskUserBoardInst
}

// NewAskUserBoard creates a board with the default TTL.
func NewAskUserBoard() *AskUserBoard {
	return &AskUserBoard{entries: map[string]*askUserRecord{}, ttl: AskUserTTL}
}

// AskUserRecordID derives the stable record id for one permission request.
func AskUserRecordID(source, sessionID, askUserID string) string {
	return AskUserSourceID + ":" + source + ":" + sessionID + ":" + askUserID
}

// RegisterAskUser adds (or refreshes) one pending permission request. The
// record id embeds (source, sessionID, askUserID) so two sessions of the
// same plugin never collide even when the plugin reuses request ids. A
// re-registration of the same record refreshes the pending entry in place;
// an already-answered request stays answered (the card is never resurrected).
func (b *AskUserBoard) RegisterAskUser(entry AskUserEntry) (string, error) {
	entry.Source = strings.TrimSpace(entry.Source)
	entry.SessionID = strings.TrimSpace(entry.SessionID)
	entry.AskUserID = strings.TrimSpace(entry.AskUserID)
	if entry.Source == "" || entry.AskUserID == "" {
		return "", fmt.Errorf("%w: askUser register requires source and askUserId", ErrInvalidAction)
	}
	if entry.Resolve == nil {
		return "", fmt.Errorf("%w: askUser register requires a resolver", ErrInvalidAction)
	}
	if entry.Title == "" {
		entry.Title = "Agent permission request"
	}
	now := time.Now()
	if entry.CreatedAt.IsZero() {
		entry.CreatedAt = now
	}
	id := AskUserRecordID(entry.Source, entry.SessionID, entry.AskUserID)
	b.mu.Lock()
	defer b.mu.Unlock()
	if rec, ok := b.entries[id]; ok {
		if rec.status != StatusPending {
			return id, nil // already answered; never resurrect
		}
		rec.entry = entry
		rec.updatedAt = now
		rec.rev++
		return id, nil
	}
	b.entries[id] = &askUserRecord{
		id:        id,
		entry:     entry,
		status:    StatusPending,
		rev:       1,
		updatedAt: now,
	}
	return id, nil
}

// gcLocked revokes dead (session closed) and expired (TTL) entries. Called
// from List so stale cards disappear without any extra sweeper goroutine.
func (b *AskUserBoard) gcLocked(now time.Time) {
	ttl := b.ttl
	if ttl <= 0 {
		ttl = AskUserTTL
	}
	for id, rec := range b.entries {
		dead := rec.entry.Liveness != nil && !rec.entry.Liveness()
		expired := now.Sub(rec.updatedAt) > ttl
		if dead || expired {
			delete(b.entries, id)
		}
	}
}

// ResolveAskUser answers one pending request via its resolver. The second
// resolution of the same request is a no-op returning changed=false (both
// the board and the in-GUI channel may answer; the late one must not
// double-write to the agent).
func (b *AskUserBoard) ResolveAskUser(recordID string, allow bool) (changed bool, status string, err error) {
	b.mu.Lock()
	rec, ok := b.entries[recordID]
	if !ok {
		b.mu.Unlock()
		return false, "", fmt.Errorf("%w: %s", ErrNotFound, recordID)
	}
	if rec.status != StatusPending || rec.resolveInFlight {
		status := rec.status
		b.mu.Unlock()
		return false, status, nil
	}
	// Claim the resolution under the lock: a concurrent caller (board Apply
	// vs in-GUI channel) that passes the pending check must not also enter
	// the resolver (N-1231-hub-askuser-concurrent-resolve).
	rec.resolveInFlight = true
	resolve := rec.entry.Resolve
	b.mu.Unlock()

	nextStatus := StatusDone
	if !allow {
		nextStatus = StatusRejected
	}
	if err := resolve(allow); err != nil {
		b.mu.Lock()
		if rec, ok := b.entries[recordID]; ok {
			rec.resolveInFlight = false // resolver failed: back to pending (retryable)
		}
		b.mu.Unlock()
		return false, StatusPending, err
	}

	b.mu.Lock()
	defer b.mu.Unlock()
	// Re-check under the lock: a concurrent resolution may have won.
	rec, ok = b.entries[recordID]
	if !ok || rec.status != StatusPending {
		if ok {
			rec.resolveInFlight = false
			return false, rec.status, nil
		}
		return false, nextStatus, nil
	}
	rec.resolveInFlight = false
	rec.status = nextStatus
	rec.updatedAt = time.Now()
	rec.rev++
	return true, nextStatus, nil
}

// AskUserAdapter exposes the process-wide AskUser board as a native managed
// Hub source: pending agent permission requests appear as ask_user records
// in the approval queue; approve/deny write back a permission/respond to the
// owning chat session.
type AskUserAdapter struct {
	board *AskUserBoard
}

// NewAskUserAdapter wraps the default board (used by the production Hub
// manager); tests construct boards via NewAskUserBoard directly.
func NewAskUserAdapter() *AskUserAdapter {
	return &AskUserAdapter{board: DefaultAskUserBoard()}
}

// NewAskUserAdapterOver exposes an explicit board (tests).
func NewAskUserAdapterOver(board *AskUserBoard) *AskUserAdapter {
	return &AskUserAdapter{board: board}
}

func (a *AskUserAdapter) Spec() SourceSpec {
	return SourceSpec{
		ID:        AskUserSourceID,
		Name:      "Agent 权限请求",
		Short:     "hub-askuser",
		Kind:      SourceKindNative,
		Ownership: OwnershipManaged,
		Path:      "in-process askUser board",
		Parser:    "chat ask_user events",
		Writeback: "permission/respond to the live chat session",
	}
}

func (a *AskUserAdapter) List(ctx context.Context) ([]Record, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	a.board.mu.Lock()
	a.board.gcLocked(time.Now())
	out := make([]Record, 0, len(a.board.entries))
	for _, rec := range a.board.entries {
		// Resolved records stay readable so a late second decision (double
		// click, retry, or the other approval channel) reaches Apply and
		// resolves to a no-op instead of ErrNotFound. PendingOnly filtering
		// and the UI keep showing only pending cards.
		out = append(out, a.recordFor(rec))
	}
	a.board.mu.Unlock()
	// Deterministic order: newest request first (top of the deck).
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].UpdatedAt != out[j].UpdatedAt {
			return out[i].UpdatedAt > out[j].UpdatedAt
		}
		return out[i].ID < out[j].ID
	})
	return out, nil
}

func (a *AskUserAdapter) recordFor(rec *askUserRecord) Record {
	e := rec.entry
	body := e.Body
	if body == "" {
		var b strings.Builder
		if e.Kind != "" {
			fmt.Fprintf(&b, "kind: %s\n", e.Kind)
		}
		for _, opt := range e.Options {
			fmt.Fprintf(&b, "option: %s\n", opt)
		}
		if e.SessionID != "" {
			fmt.Fprintf(&b, "session: %s\n", e.SessionID)
		}
		if e.Source != "" {
			fmt.Fprintf(&b, "agent: %s\n", e.Source)
		}
		body = strings.TrimRight(b.String(), "\n")
	}
	updated := rec.updatedAt.UTC().Format(time.RFC3339)
	r := Record{
		ID:        rec.id,
		Title:     e.Title,
		Type:      TypeAskUser,
		SourceID:  AskUserSourceID,
		Project:   e.Source,
		Status:    rec.status,
		Risk:      askUserRiskByKind(e.Kind),
		SourceURI: fmt.Sprintf("askuser://%s/%s/%s", e.Source, e.SessionID, e.AskUserID),
		Rev:       rec.rev,
		Summary:   e.Kind,
		Body:      body,
		Tags:      []string{"agent:" + e.Source, "session:" + e.SessionID},
		UpdatedAt: updated,
		Diff: &WritebackDiff{
			File:   "permission/respond (ACP)",
			Before: fmt.Sprintf("pending request %s (agent blocked waiting)", e.AskUserID),
			After:  "permission/respond sent to the agent session",
		},
	}
	r.Actions = askUserActionDefs()
	return r
}

// askUserActionDefs are the approve/reject definitions offered for every
// ask_user record status: on a resolved record the board answers them as an
// idempotent no-op instead of rejecting the late caller.
func askUserActionDefs() []ActionDef {
	return []ActionDef{
		{Key: "approve", Label: "Allow", Primary: true, NextStatus: StatusDone},
		{Key: "reject", Label: "Deny", Danger: true, NextStatus: StatusRejected},
	}
}

func (a *AskUserAdapter) Apply(ctx context.Context, rec Record, req ApplyRequest) (*ApplyResult, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	allow := false
	nextStatus := StatusRejected
	switch req.ActionKey {
	case "approve":
		allow = true
		nextStatus = StatusDone
	case "reject":
		allow = false
		nextStatus = StatusRejected
	default:
		return nil, fmt.Errorf("%w: %s", ErrInvalidAction, req.ActionKey)
	}
	diff := &WritebackDiff{
		File:   "permission/respond (ACP)",
		Before: fmt.Sprintf("pending request %s (agent blocked waiting)", rec.ID),
		After:  fmt.Sprintf("permission/respond outcome=%s", map[bool]string{true: "allow", false: "deny"}[allow]),
	}
	if !req.Confirm {
		return &ApplyResult{
			RecordID:  rec.ID,
			SourceID:  AskUserSourceID,
			ActionKey: req.ActionKey,
			DryRun:    true,
			Changed:   true,
			Status:    nextStatus,
			SourceURI: rec.SourceURI,
			Diff:      diff,
		}, nil
	}
	changed, status, err := a.board.ResolveAskUser(rec.ID, allow)
	if err != nil {
		return nil, err
	}
	return &ApplyResult{
		RecordID:  rec.ID,
		SourceID:  AskUserSourceID,
		ActionKey: req.ActionKey,
		DryRun:    false,
		Changed:   changed,
		Status:    status,
		SourceURI: rec.SourceURI,
		Diff:      diff,
	}, nil
}
