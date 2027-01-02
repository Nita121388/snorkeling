package chat

import (
	"bytes"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// overlapWriter records whether two Write calls ever overlap. Real pipes
// guarantee atomicity only up to PIPE_BUF; larger frames (prompt with image
// attachments) interleave when written concurrently, corrupting the JSONL
// stream. JsonlRpcProcess must serialize every stdin write.
type overlapWriter struct {
	inWrite atomic.Bool
	overlap atomic.Int32
	bufMu   sync.Mutex
	buf     bytes.Buffer
}

func (w *overlapWriter) Write(p []byte) (int, error) {
	if !w.inWrite.CompareAndSwap(false, true) {
		w.overlap.Add(1)
	}
	time.Sleep(2 * time.Millisecond) // widen the interleaving window
	w.bufMu.Lock()
	n, _ := w.buf.Write(p)
	w.bufMu.Unlock()
	w.inWrite.Store(false)
	return n, nil
}

func (w *overlapWriter) Close() error { return nil }

// Concurrent Send calls must never interleave their stdin writes: the
// per-frame line would be spliced mid-line, the agent's reader skips both
// malformed lines and both requests time out (the prompt is silently lost).
func TestJsonlRpcProcessSendSerializesWrites(t *testing.T) {
	w := &overlapWriter{}
	rpc := &JsonlRpcProcess{stdin: w, pending: make(map[string]*promise)}

	const senders = 4
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < senders; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			_, _ = rpc.Send("", "prompt", map[string]any{
				"message": fmt.Sprintf("m-%d", i),
				"images":  strings.Repeat("y", 8192), // > PIPE_BUF on macOS
			}, 100*time.Millisecond)
		}(i)
	}
	close(start)
	wg.Wait()

	if n := w.overlap.Load(); n != 0 {
		t.Fatalf("concurrent stdin writes detected (%d overlapping Write calls): JSONL frames interleave and corrupt the stream", n)
	}
}
