package chat

import (
	"io"
	"testing"
)

// When PromoteSession loses the race (the real key is already occupied by
// another session for the same session id), the losing session must be
// closed: today it is removed from the old key but never stored nor closed —
// its subprocess, rpc readLoop and stderr drain goroutines leak for the
// process lifetime, invisible to the sweeper (it is no longer in m.sessions).
func TestPromoteSessionClosesLoserWhenRealKeyOccupied(t *testing.T) {
	m := NewManager()

	loserR, loserW := io.Pipe()
	winnerR, winnerW := io.Pipe()
	defer func() {
		_ = loserR.Close()
		_ = loserW.Close()
		_ = winnerR.Close()
		_ = winnerW.Close()
	}()

	loser := NewSessionWithIO("pi", StartOptions{}, loserW, loserR)
	winner := NewSessionWithIO("pi", StartOptions{SessionID: "real-1"}, winnerW, winnerR)

	oldKey := sessionKey("pi", "new:client-1")
	m.sessions[oldKey] = loser
	m.sessions[sessionKey("pi", "real-1")] = winner

	m.PromoteSession("pi", oldKey, "real-1", loser)

	if got := m.sessions[oldKey]; got != nil {
		t.Fatalf("old key should no longer hold the loser, got %v", got)
	}
	if m.sessions[sessionKey("pi", "real-1")] != winner {
		t.Fatalf("the winner must keep the real key")
	}
	if st := loser.State(); st != StateClosed {
		t.Fatalf("the losing duplicate session must be closed (its subprocess would otherwise leak), got state %s", st)
	}
	// The winner stays untouched.
	if st := winner.State(); st == StateClosed {
		t.Fatalf("the winner must not be closed")
	}
}
