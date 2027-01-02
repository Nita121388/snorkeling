package chat

import (
	"io"
	"testing"
)

// Manager.Close must clean aliases pointing at (or held by) the closed key:
// sweepOnce already does this for idle reaps, but Close (the ChatClose RPC
// path) leaves stale aliases behind. A stale alias then redirects the NEXT
// "new chat" reusing the same transient client key into spawning a fresh
// subprocess under the OLD real session key.
func TestManagerCloseCleansAliases(t *testing.T) {
	t.Run("close by real key removes alias pointing to it", func(t *testing.T) {
		m := NewManager()
		r, w := io.Pipe()
		defer func() { _ = r.Close(); _ = w.Close() }()
		realKey := sessionKey("pi", "real-1")
		oldKey := sessionKey("pi", "new:client-1")
		m.sessions[realKey] = NewSessionWithIO("pi", StartOptions{SessionID: "real-1"}, w, r)
		m.aliases[oldKey] = realKey

		m.Close("pi", "real-1")

		m.mu.Lock()
		stale, ok := m.aliases[oldKey]
		m.mu.Unlock()
		if ok {
			t.Fatalf("alias %q -> %q must be removed when its target key is closed (stale alias redirects the next new chat)", oldKey, stale)
		}
	})

	t.Run("close by alias key removes the alias itself", func(t *testing.T) {
		m := NewManager()
		r, w := io.Pipe()
		defer func() { _ = r.Close(); _ = w.Close() }()
		realKey := sessionKey("pi", "real-2")
		oldKey := sessionKey("pi", "new:client-2")
		m.sessions[realKey] = NewSessionWithIO("pi", StartOptions{SessionID: "real-2"}, w, r)
		m.aliases[oldKey] = realKey

		m.Close("pi", "new:client-2")

		m.mu.Lock()
		_, ok := m.aliases[oldKey]
		m.mu.Unlock()
		if ok {
			t.Fatalf("alias %q must be removed when closing by the alias key", oldKey)
		}
	})
}
