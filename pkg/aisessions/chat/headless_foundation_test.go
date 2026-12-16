// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"fmt"
	"io"
	"os"
	"os/exec"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"
)

// newSweepTestSession builds a Session backed by an open io.Pipe pair so
// Close() has a real rpc to tear down, pinned to the given state with a
// lastUsed timestamp far in the past.
func newSweepTestSession(st SessionState) *Session {
	s := &Session{lastUsed: time.Now().Add(-time.Hour)}
	// The stdin pipe satisfies Close()'s rpc teardown; stdout stays open so
	// the reader loop parks on Read (no spurious onExit racing the state).
	stdinR, stdinW := io.Pipe()
	_ = stdinR
	stdoutR, _ := io.Pipe()
	s.rpc = NewJsonlRpcProcess(stdinW, stdoutR, func(err error) {
		s.handleProcessExit(err)
	})
	s.setState(st)
	return s
}

// TestHeadlessFoundation_SweepSkipsRunning verifies the idle sweeper can never
// reap a session with a turn in flight (StateRunning) or still booting
// (StateStarting), no matter how stale LastUsed is; StateIdle sessions past the
// idle timeout and already-closed sessions are reclaimed.
func TestHeadlessFoundation_SweepSkipsRunning(t *testing.T) {
	m := NewManagerWithIdle(50 * time.Millisecond)
	if m.idle != 50*time.Millisecond {
		t.Fatalf("expected idle=50ms, got %s", m.idle)
	}
	// idle <= 0 falls back to DefaultIdleTimeout.
	if fallback := NewManagerWithIdle(0); fallback.idle != DefaultIdleTimeout {
		t.Fatalf("expected idle fallback to %s, got %s", DefaultIdleTimeout, fallback.idle)
	}

	// Deterministic clock: everything below looks 1h "old" to the sweeper.
	fakeNow := time.Now().Add(time.Hour)
	m.nowFn = func() time.Time { return fakeNow }

	runKey := sessionKey("pi", "run")
	startKey := sessionKey("pi", "start")
	idleKey := sessionKey("pi", "idle-old")
	closedKey := sessionKey("pi", "closed")
	m.sessions[runKey] = newSweepTestSession(StateRunning)
	m.sessions[startKey] = newSweepTestSession(StateStarting)
	m.sessions[idleKey] = newSweepTestSession(StateIdle)
	m.sessions[closedKey] = newSweepTestSession(StateClosed)
	m.aliases[sessionKey("pi", "new:transient")] = idleKey

	m.sweepOnce()

	if _, ok := m.sessions[runKey]; !ok {
		t.Fatal("running session must never be reaped, even past the idle timeout")
	}
	if _, ok := m.sessions[startKey]; !ok {
		t.Fatal("starting session must never be reaped")
	}
	if _, ok := m.sessions[idleKey]; ok {
		t.Fatal("idle session past the timeout must be reaped")
	}
	if _, ok := m.sessions[closedKey]; ok {
		t.Fatal("closed session must be dropped from the registry immediately")
	}
	if _, ok := m.aliases[sessionKey("pi", "new:transient")]; ok {
		t.Fatal("alias pointing at a reclaimed key must be cleaned up")
	}
	m.CloseAll()
}

// TestHeadlessFoundation_EventRingAndAtomicAttach covers the seq-numbered
// event ring: Seq starts at 1 and is strictly monotonic, the ring evicts the
// oldest events past its cap, Attach(sinceSeq) replays only Seq > sinceSeq,
// ring overflow is reported via dropped, and Attach is atomic under concurrent
// publish (replayed + live never miss or duplicate an event).
func TestHeadlessFoundation_EventRingAndAtomicAttach(t *testing.T) {
	t.Run("SeqMonotonicRingEvictionSinceSeq", func(t *testing.T) {
		s := &Session{eventBufCap: 4}
		var got []uint64
		unsub := s.OnEvent(func(evt ChatEvent) {
			got = append(got, evt.Seq)
		})
		defer unsub()
		for i := 0; i < 10; i++ {
			s.publish(ChatEvent{Type: AssistantDelta, Text: fmt.Sprintf("m%d", i)})
		}
		if len(got) != 10 {
			t.Fatalf("expected 10 events, got %d", len(got))
		}
		for i, seq := range got {
			if seq != uint64(i+1) {
				t.Fatalf("seq must be strictly monotonic from 1: got[%d]=%d", i, seq)
			}
		}
		if s.LastSeq() != 10 {
			t.Fatalf("LastSeq: expected 10, got %d", s.LastSeq())
		}
		if s.EventBufferCap() != 4 {
			t.Fatalf("EventBufferCap: expected 4, got %d", s.EventBufferCap())
		}

		// Ring keeps only the last 4 events (seq 7..10).
		replayed, dropped, unsub2 := s.Attach(0, nil)
		unsub2()
		if dropped {
			t.Fatal("sinceSeq=0 must never report dropped")
		}
		if len(replayed) != 4 {
			t.Fatalf("expected ring cap 4, got %d replayed", len(replayed))
		}
		for i, evt := range replayed {
			if evt.Seq != uint64(7+i) {
				t.Fatalf("replayed[%d].Seq: expected %d, got %d", i, 7+i, evt.Seq)
			}
		}

		// sinceSeq=1: the event right after seq 1 (seq 2) was evicted -> dropped.
		replayed, dropped, _ = s.Attach(1, nil)
		if !dropped {
			t.Fatal("expected dropped=true after ring eviction")
		}
		if len(replayed) != 4 || replayed[0].Seq != 7 {
			t.Fatalf("expected replay of seq 7..10, got %d events starting at %d", len(replayed), replayed[0].Seq)
		}

		// sinceSeq=7 replays only events after 7.
		replayed, _, _ = s.Attach(7, nil)
		if len(replayed) != 3 || replayed[0].Seq != 8 {
			t.Fatalf("expected replay of seq 8..10, got %d events starting at %d", len(replayed), replayed[0].Seq)
		}

		// sinceSeq at the head of the buffer: no drop, nothing lost.
		replayed, dropped, _ = s.Attach(6, nil)
		if dropped {
			t.Fatal("sinceSeq=6 is contiguous with the ring head; dropped must be false")
		}
		if len(replayed) != 4 {
			t.Fatalf("expected full replay of seq 7..10, got %d", len(replayed))
		}

		// sinceSeq beyond nextSeq: empty replay, no drop.
		replayed, dropped, _ = s.Attach(99, nil)
		if dropped || len(replayed) != 0 {
			t.Fatalf("sinceSeq beyond nextSeq: expected empty/no-drop, got %d events, dropped=%v", len(replayed), dropped)
		}
	})

	t.Run("ZeroValueSessionUsesDefaultCap", func(t *testing.T) {
		s := &Session{}
		if s.EventBufferCap() != DefaultEventBufferCap {
			t.Fatalf("expected default cap %d, got %d", DefaultEventBufferCap, s.EventBufferCap())
		}
		s.publish(ChatEvent{Type: SystemNotice})
		if s.LastSeq() != 1 {
			t.Fatalf("zero-value session publish must still assign seq, got %d", s.LastSeq())
		}
	})

	t.Run("AtomicAttachUnderConcurrentPublish", func(t *testing.T) {
		s := &Session{}
		const publishers = 4
		const perPub = 500 // 2000 total > ring cap: attachers see a contiguous tail
		var pubWG sync.WaitGroup
		stop := make(chan struct{})
		var attacherWG sync.WaitGroup
		const attachers = 3
		for a := 0; a < attachers; a++ {
			attacherWG.Add(1)
			go func() {
				defer attacherWG.Done()
				evCh := make(chan ChatEvent, 8192)
				replayed, _, unsub := s.Attach(0, func(evt ChatEvent) {
					evCh <- evt
				})
				var seqs []uint64
				for _, e := range replayed {
					seqs = append(seqs, e.Seq)
				}
				<-stop
				unsub()
			drain:
				for {
					select {
					case e := <-evCh:
						seqs = append(seqs, e.Seq)
					default:
						break drain
					}
				}
				if len(seqs) == 0 {
					t.Error("attacher saw no events at all")
					return
				}
				// Concurrent publishers invoke cb from different goroutines, so
				// delivery order across goroutines is not deterministic. The
				// atomic-Attach guarantee is about the SET: replayed + live must
				// cover every sequence number exactly once. Sort and require a
				// strictly consecutive run (a miss shows up as a gap, a duplicate
				// as a repeat).
				sort.Slice(seqs, func(i, j int) bool { return seqs[i] < seqs[j] })
				for i := 1; i < len(seqs); i++ {
					if seqs[i] != seqs[i-1]+1 {
						t.Errorf("attach view has a gap/duplicate at index %d: %d -> %d", i, seqs[i-1], seqs[i])
						return
					}
				}
			}()
		}
		for p := 0; p < publishers; p++ {
			pubWG.Add(1)
			go func() {
				defer pubWG.Done()
				for i := 0; i < perPub; i++ {
					s.publish(ChatEvent{Type: AssistantDelta, Text: "x"})
				}
			}()
		}
		pubWG.Wait()
		close(stop)
		attacherWG.Wait()
		if s.LastSeq() != publishers*perPub {
			t.Fatalf("expected nextSeq=%d, got %d", publishers*perPub, s.LastSeq())
		}
	})
}

// TestHeadlessFoundation_StderrTailCapturedOnCrash spawns a helper subprocess
// (this test binary itself, cross-platform) that dumps >16KiB onto stderr and
// exits non-zero while a turn is active. The session must keep a bounded
// stderr tail, and the TurnFailed error for the active turn must embed the
// tail (including the trailing marker).
func TestHeadlessFoundation_StderrTailCapturedOnCrash(t *testing.T) {
	if os.Getenv("GO_WAVETERM_CHAT_CRASH_HELPER") == "1" {
		// Give the parent a moment to flag the turn active, then crash loudly.
		time.Sleep(750 * time.Millisecond)
		fmt.Fprintln(os.Stderr, strings.Repeat("x", 48*1024))
		fmt.Fprintln(os.Stderr, "STDERR_TAIL_MARKER_BOOM")
		// Let the parent's drain goroutine consume before stdout EOF fires.
		time.Sleep(1 * time.Second)
		os.Exit(3)
	}

	cmd := exec.Command(os.Args[0], "-test.run", "TestHeadlessFoundation_StderrTailCapturedOnCrash")
	cmd.Env = append(os.Environ(), "GO_WAVETERM_CHAT_CRASH_HELPER=1")
	s, err := NewSession("pi", StartOptions{}, cmd)
	if err != nil {
		t.Fatalf("NewSession: %v", err)
	}
	defer s.Close()

	failed := make(chan ChatEvent, 1)
	unsub := s.OnEvent(func(evt ChatEvent) {
		if evt.Type == TurnFailed {
			select {
			case failed <- evt:
			default:
			}
		}
	})
	defer unsub()

	// Flag an in-flight turn (white-box: simulates a crash mid-turn without
	// racing the prompt-ack path).
	s.turnMu.Lock()
	s.active = true
	s.setState(StateRunning)
	s.turnMu.Unlock()

	select {
	case evt := <-failed:
		if !strings.Contains(evt.Error, "STDERR_TAIL_MARKER_BOOM") {
			t.Fatalf("TurnFailed.Error must contain the stderr marker, got: %q", evt.Error)
		}
		if !strings.Contains(evt.Error, "stderr:") {
			t.Fatalf("TurnFailed.Error must mention stderr, got: %q", evt.Error)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("no TurnFailed event after process crash")
	}

	tail := s.StderrTail()
	if tail == "" {
		t.Fatal("StderrTail must capture crash output")
	}
	if len(tail) > DefaultStderrCap {
		t.Fatalf("StderrTail must be bounded to %d bytes, got %d", DefaultStderrCap, len(tail))
	}
	if !strings.Contains(tail, "STDERR_TAIL_MARKER_BOOM") {
		t.Fatal("StderrTail must keep the tail end (marker) of the output")
	}
	// sanity: the tail must end with the marker line and be pure x-run before
	// it (i.e. exactly the trailing bytes, not an arbitrary head/tail mix).
	if !strings.HasSuffix(tail, "STDERR_TAIL_MARKER_BOOM\n") || !strings.HasPrefix(tail, "x") {
		t.Fatalf("StderrTail is not the bounded tail end: len=%d first=%q", len(tail), tail[:min(40, len(tail))])
	}
}

// TestHeadlessFoundation_TurnFailedWaitsForStderrDrain pins the fix for the
// CI-only flake seen in pkg/agentrun's crash test: the rpc read loop observes
// stdout EOF (process death) on its own goroutine, and the stderr drain
// goroutine may not have been scheduled to read the process's final write
// out of the pipe buffer when handleProcessExit assembles the TurnFailed
// error. The helper here closes stdout *first*, then writes the crash marker
// to stderr a full second later, which deterministically widens that window:
// the unfixed implementation reports "agent process exited" with no stderr
// at all, the fixed one waits for the drain to finish and carries the marker.
func TestHeadlessFoundation_TurnFailedWaitsForStderrDrain(t *testing.T) {
	if os.Getenv("GO_WAVETERM_CHAT_EXIT_BEFORE_STDERR_HELPER") == "1" {
		// Give the parent a moment to flag the turn active, then let the
		// parent observe "process exit" (stdout EOF) before the last words
		// land on stderr.
		time.Sleep(750 * time.Millisecond)
		os.Stdout.Close()
		time.Sleep(1 * time.Second)
		fmt.Fprintln(os.Stderr, "STDERR_DRAIN_RACE_MARKER")
		os.Exit(3)
	}

	cmd := exec.Command(os.Args[0], "-test.run", "TestHeadlessFoundation_TurnFailedWaitsForStderrDrain")
	cmd.Env = append(os.Environ(), "GO_WAVETERM_CHAT_EXIT_BEFORE_STDERR_HELPER=1")
	s, err := NewSession("pi", StartOptions{}, cmd)
	if err != nil {
		t.Fatalf("NewSession: %v", err)
	}
	defer s.Close()

	failed := make(chan ChatEvent, 1)
	unsub := s.OnEvent(func(evt ChatEvent) {
		if evt.Type == TurnFailed {
			select {
			case failed <- evt:
			default:
			}
		}
	})
	defer unsub()

	// Flag an in-flight turn (white-box: same as the crash test above).
	s.turnMu.Lock()
	s.active = true
	s.setState(StateRunning)
	s.turnMu.Unlock()

	select {
	case evt := <-failed:
		if !strings.Contains(evt.Error, "STDERR_DRAIN_RACE_MARKER") {
			t.Fatalf("TurnFailed.Error must wait for the stderr drain and carry the marker, got: %q", evt.Error)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("no TurnFailed event after process exit")
	}

	if tail := s.StderrTail(); !strings.Contains(tail, "STDERR_DRAIN_RACE_MARKER") {
		t.Fatalf("StderrTail must capture the post-exit marker, got %q", tail)
	}
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
