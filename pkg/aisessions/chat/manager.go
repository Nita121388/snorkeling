// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

// DefaultIdleTimeout is how long an un-attended ChatSession stays alive before
// the sweeper closes it. One Session == one agent subprocess == one model
// connection, so idle sessions are reclaimed (ponytail ceiling: a hard-coded
// constant; upgrade path = per-client leases).
const DefaultIdleTimeout = 10 * time.Minute

// sweepInterval controls how often the idle sweeper runs.
const sweepInterval = 1 * time.Minute

// Manager owns the live ChatSessions for the app. Sessions are keyed by
// source+sessionID: opening the same AI session in two GUI views reuses one
// subprocess; sending a new prompt while a turn is running returns an error.
type Manager struct {
	mu       sync.Mutex
	sessions map[string]*Session
	aliases  map[string]string
	idle     time.Duration
	started  bool
	// nowFn allows tests to inject a deterministic clock for the sweeper.
	// nil means time.Now.
	nowFn func() time.Time
}

// defaultManager is the app-wide GUI chat registry. The service layer started
// owning a package-level manager; exposing that same instance here lets the
// agent-control surface enumerate live chat sessions without importing the
// service package (which would create an import cycle through wshrpc).
var defaultManager = NewManager()

// DefaultManager returns the shared GUI chat manager.
func DefaultManager() *Manager { return defaultManager }

// NewManager builds a Manager with the default idle timeout.
func NewManager() *Manager {
	return NewManagerWithIdle(DefaultIdleTimeout)
}

// NewManagerWithIdle builds a Manager with a custom idle timeout (tests /
// tuning). idle <= 0 falls back to DefaultIdleTimeout.
func NewManagerWithIdle(idle time.Duration) *Manager {
	if idle <= 0 {
		idle = DefaultIdleTimeout
	}
	return &Manager{
		sessions: map[string]*Session{},
		aliases:  map[string]string{},
		idle:     idle,
	}
}

// sessionKey identifies one live chat session.
func sessionKey(source, sessionID string) string {
	return source + "/" + sessionID
}

// EnsureResult holds the result of Ensure: the session, whether it was newly created,
// the manager key (for later promotion), and any error.
type EnsureResult struct {
	Session *Session
	IsNew   bool
	Key     string
}

// Ensure returns the live Session for source+sessionID, starting it via the
// provider if absent. The returned session may already have a turn running.
//
// When opts.SessionID is empty (new chat), a unique transient key is generated
// so that multiple concurrent "new chat" requests each spawn their own subprocess
// instead of sharing one. Once pi assigns a real session ID via session_state,
// the caller promotes the session to the real key via PromoteSession.
func (m *Manager) Ensure(ctx context.Context, provider Provider, opts StartOptions) (*Session, bool, string, error) {
	if provider == nil {
		return nil, false, "", fmt.Errorf("no chat provider for source")
	}
	m.mu.Lock()
	if !m.started {
		m.started = true
		go m.sweepLoop()
	}
	key := sessionKey(provider.Source(), opts.SessionID)
	if opts.SessionID == "" {
		// Reuse one subprocess while the GUI is waiting for pi to assign its session ID.
		transientID := opts.ClientKey
		if transientID == "" {
			transientID = "new:" + uuid.NewString()
		}
		key = sessionKey(provider.Source(), transientID)
	}
	requestedKey := key
	if alias, ok := m.aliases[key]; ok {
		key = alias
	}
	if s, ok := m.sessions[key]; ok {
		m.mu.Unlock()
		if s.State() != StateClosed {
			return s, false, requestedKey, nil
		}
		m.mu.Lock()
		if m.sessions[key] == s {
			delete(m.sessions, key)
		}
		m.mu.Unlock()
	} else {
		m.mu.Unlock()
	}

	s, err := provider.Start(ctx, opts)
	if err != nil {
		return nil, false, "", err
	}
	m.mu.Lock()
	// Another goroutine may have won the race; if so, close ours and reuse theirs.
	if existing, ok := m.sessions[key]; ok {
		m.mu.Unlock()
		_ = s.Close()
		return existing, false, requestedKey, nil
	}
	m.sessions[key] = s
	m.mu.Unlock()
	return s, true, key, nil
}

// PromoteSession moves a session from its transient key to the real source+sessionID
// key once pi assigns a real session ID. This allows subsequent requests with the
// real session ID to find the existing subprocess.
func (m *Manager) PromoteSession(source, oldKey string, realSessionID string, session *Session) {
	if session == nil || realSessionID == "" {
		return
	}
	realKey := sessionKey(source, realSessionID)
	if realKey == oldKey {
		return // already at the right key
	}
	m.mu.Lock()
	// Only delete old key if it still maps to this session
	if m.sessions[oldKey] == session {
		delete(m.sessions, oldKey)
	}
	m.aliases[oldKey] = realKey
	// Don't overwrite an existing real-key entry
	winner := m.sessions[realKey]
	if winner == nil {
		m.sessions[realKey] = session
	}
	m.mu.Unlock()
	// Real key already occupied: this session lost the race — close it so its
	// duplicate subprocess and goroutines do not leak (it is no longer in the
	// map, so the sweeper can never see it).
	if winner != nil && winner != session {
		_ = session.Close()
	}
}

// Get returns an existing session without starting one (nil if absent).
func (m *Manager) Get(source, sessionID string) *Session {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.sessions[sessionKey(source, sessionID)]
}

// Close shuts down the session for a key.
func (m *Manager) Close(source, sessionID string) {
	m.mu.Lock()
	key := sessionKey(source, sessionID)
	s := m.sessions[key]
	delete(m.sessions, key)
	// Clean aliases held by or pointing at the closed key (sweepOnce already
	// does this for idle reaps): a stale alias would redirect the next "new
	// chat" reusing the same transient client key to the dead real key.
	for alias, target := range m.aliases {
		if alias == key || target == key {
			delete(m.aliases, alias)
		}
	}
	m.mu.Unlock()
	if s != nil {
		_ = s.Close()
	}
}

// CloseAll tears down every session (server shutdown).
func (m *Manager) CloseAll() {
	m.mu.Lock()
	sessions := m.sessions
	m.sessions = map[string]*Session{}
	m.aliases = map[string]string{}
	m.mu.Unlock()
	for _, s := range sessions {
		_ = s.Close()
	}
}

// LiveChatInfo is a read-only snapshot of one live GUI chat session.
// It deliberately does not call GetState (that is an RPC round-trip); callers
// that need model/thinking/context info should fetch it explicitly.
type LiveChatInfo struct {
	Source      string       `json:"source"`
	SessionID   string       `json:"sessionID"`
	State       SessionState `json:"state"`
	LastUsed    int64        `json:"lastUsed"`
	Provisional bool         `json:"provisional"`
}

// ActiveSessions returns every currently live chat session, sorted by
// source then session id for stable output.
func (m *Manager) ActiveSessions() []LiveChatInfo {
	m.mu.Lock()
	rtn := make([]LiveChatInfo, 0, len(m.sessions))
	for key, s := range m.sessions {
		if s == nil || s.State() == StateClosed {
			continue
		}
		source, sessionID, ok := strings.Cut(key, "/")
		if !ok {
			continue
		}
		rtn = append(rtn, LiveChatInfo{
			Source:      source,
			SessionID:   sessionID,
			State:       s.State(),
			LastUsed:    s.LastUsed().UnixMilli(),
			Provisional: strings.HasPrefix(sessionID, "new:"),
		})
	}
	m.mu.Unlock()
	sort.Slice(rtn, func(i, j int) bool {
		if rtn[i].Source != rtn[j].Source {
			return rtn[i].Source < rtn[j].Source
		}
		return rtn[i].SessionID < rtn[j].SessionID
	})
	return rtn
}

// ActiveCount returns how many live sessions exist (diagnostics).
func (m *Manager) ActiveCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.sessions)
}

func (m *Manager) sweepLoop() {
	ticker := time.NewTicker(sweepInterval)
	defer ticker.Stop()
	for range ticker.C {
		m.sweepOnce()
	}
}

// now returns the manager clock (injectable via nowFn for deterministic tests).
func (m *Manager) now() time.Time {
	if m.nowFn == nil {
		return time.Now()
	}
	return m.nowFn()
}

// sweepOnce reclaims dead sessions immediately and idle sessions past the
// idle timeout. Sessions with a turn in flight (StateRunning) or still
// booting (StateStarting) are never reaped, no matter how stale their
// LastUsed is — killing a running agent subprocess would orphan real work.
func (m *Manager) sweepOnce() {
	now := m.now()
	m.mu.Lock()
	var toClose []*Session
	for key, s := range m.sessions {
		if s == nil {
			delete(m.sessions, key)
			continue
		}
		switch s.State() {
		case StateClosed:
			// Already dead: drop the registry entry immediately.
		case StateRunning, StateStarting:
			// Never reap an in-flight/booting session.
			continue
		default:
			// StateIdle: reclaim only past the idle timeout.
			if now.Sub(s.LastUsed()) <= m.idle {
				continue
			}
		}
		toClose = append(toClose, s)
		delete(m.sessions, key)
		// Clean aliases that pointed at the removed key.
		for alias, target := range m.aliases {
			if target == key {
				delete(m.aliases, alias)
			}
		}
	}
	m.mu.Unlock()
	for _, s := range toClose {
		_ = s.Close()
	}
}
