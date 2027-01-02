package sessionwatch

import (
	"context"
	"runtime"
	"testing"
	"time"
)

// The sweeper goroutine must stop after Shutdown and must not read the
// stopSweeperCh field without the registry lock. Today the goroutine
// re-evaluates `case <-r.stopSweeperCh` on every select iteration: an
// unlocked read racing Shutdown's locked write (flagged by -race), and
// after Shutdown the nil channel disables that case so the goroutine keeps
// ticking forever (leak) — with the production context.Background it never
// exits.
func TestSweeperShutdownStopsSweeper(t *testing.T) {
	r := NewRegistry()
	r.sweepInterval = 2 * time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	r.StartSweeper(ctx)

	// Let the sweeper loop run a few ticks so its select has read the field.
	time.Sleep(10 * time.Millisecond)

	before := runtime.NumGoroutine()
	r.Shutdown()

	// Functional part: the sweeper goroutine must exit shortly after
	// Shutdown (it currently keeps ticking on the nil-channel path).
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if runtime.NumGoroutine() <= before {
			return // sweeper goroutine exited
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("sweeper goroutine still running %v after Shutdown (goroutines %d -> grew past %d)", time.Since(deadline.Add(-2*time.Second)), runtime.NumGoroutine(), before)
}
