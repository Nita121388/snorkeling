// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// countingReadCloser counts how many bytes the codex session capture actually
// pulls out of a rollout jsonl file. The capture poll runs for up to ~30
// minutes (codexSessionCaptureMaxAttempts * 2s) and used to re-read the head of
// every candidate rollout file on each attempt.
type countingReadCloser struct {
	inner   io.ReadCloser
	counter *codexCaptureReadCounter
}

func (c *countingReadCloser) Read(p []byte) (int, error) {
	n, err := c.inner.Read(p)
	if n > 0 {
		c.counter.mu.Lock()
		c.counter.bytes += int64(n)
		c.counter.mu.Unlock()
	}
	return n, err
}

func (c *countingReadCloser) Close() error {
	return c.inner.Close()
}

type codexCaptureReadCounter struct {
	mu    sync.Mutex
	opens int
	bytes int64
}

func (c *codexCaptureReadCounter) snapshot() (int, int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.opens, c.bytes
}

func (c *codexCaptureReadCounter) reset() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.opens = 0
	c.bytes = 0
}

// installCodexCaptureReadCounter swaps the readCodexSessionMeta open seam for a
// counting wrapper. Every byte/ open below is real filesystem traffic.
func installCodexCaptureReadCounter(t *testing.T) *codexCaptureReadCounter {
	t.Helper()
	counter := &codexCaptureReadCounter{}
	prev := codexSessionMetaOpen
	codexSessionMetaOpen = func(name string) (io.ReadCloser, error) {
		inner, err := prev(name)
		if err != nil {
			return nil, err
		}
		counter.mu.Lock()
		counter.opens++
		counter.mu.Unlock()
		return &countingReadCloser{inner: inner, counter: counter}, nil
	}
	t.Cleanup(func() { codexSessionMetaOpen = prev })
	return counter
}

func codexRolloutBody(sessionId string, cwd string, ts time.Time, extraLines int) string {
	meta := map[string]any{
		"timestamp": ts.Format(time.RFC3339Nano),
		"type":      "session_meta",
		"payload": map[string]any{
			"id":        sessionId,
			"cwd":       cwd,
			"timestamp": ts.Format(time.RFC3339Nano),
		},
	}
	encoded, _ := json.Marshal(meta)
	var sb strings.Builder
	sb.Write(encoded)
	sb.WriteByte('\n')
	filler := `{"type":"response_item","payload":{"text":"` + strings.Repeat("x", 160) + `"}}`
	for i := 0; i < extraLines; i++ {
		sb.WriteString(filler)
		sb.WriteByte('\n')
	}
	return sb.String()
}

func writeCodexRolloutFile(t *testing.T, path string, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir for rollout failed: %v", err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatalf("write rollout failed: %v", err)
	}
}

func appendCodexRolloutFile(t *testing.T, path string, chunk string) {
	t.Helper()
	fd, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatalf("open rollout for append failed: %v", err)
	}
	defer fd.Close()
	if _, err := fd.WriteString(chunk); err != nil {
		t.Fatalf("append rollout failed: %v", err)
	}
}

func codexRolloutPath(sessionsRoot string, ts time.Time, suffix string) string {
	return filepath.Join(
		sessionsRoot,
		ts.Format("2006"),
		ts.Format("01"),
		ts.Format("02"),
		"rollout-"+ts.Format("2006-01-02T15-04-05")+"-"+suffix+".jsonl",
	)
}

// TestCodexCapturePollSkipsUnchangedRollout is the red/green gate for
// N-1127-perf-codex-capture-poll: once a rollout file has been parsed, an
// unchanged poll iteration (same size + mtime) must read zero bytes from it.
func TestCodexCapturePollSkipsUnchangedRollout(t *testing.T) {
	sessionsRoot := t.TempDir()
	cwd := t.TempDir()
	startTs := time.Now().Add(-2 * time.Second)
	rolloutPath := codexRolloutPath(sessionsRoot, startTs, "unchanged")
	body := codexRolloutBody("sess-unchanged", cwd, startTs, 24)
	writeCodexRolloutFile(t, rolloutPath, body)

	counter := installCodexCaptureReadCounter(t)

	sessionId, matchCount, err := findUniqueCodexSessionIdInRoot(sessionsRoot, cwd, startTs)
	if err != nil {
		t.Fatalf("cold poll returned error: %v", err)
	}
	if sessionId != "sess-unchanged" || matchCount != 1 {
		t.Fatalf("cold poll: expected sess-unchanged/1, got %q/%d", sessionId, matchCount)
	}
	coldOpens, coldBytes := counter.snapshot()
	if coldOpens == 0 || coldBytes == 0 {
		t.Fatalf("cold poll did not read the rollout file (opens=%d bytes=%d)", coldOpens, coldBytes)
	}

	counter.reset()
	for attempt := 0; attempt < 3; attempt++ {
		sessionId, matchCount, err = findUniqueCodexSessionIdInRoot(sessionsRoot, cwd, startTs)
		if err != nil {
			t.Fatalf("unchanged poll #%d returned error: %v", attempt+2, err)
		}
		if sessionId != "sess-unchanged" || matchCount != 1 {
			t.Fatalf("unchanged poll #%d: expected sess-unchanged/1, got %q/%d", attempt+2, sessionId, matchCount)
		}
	}
	opens, bytesRead := counter.snapshot()
	if opens != 0 || bytesRead != 0 {
		t.Fatalf(
			"unchanged rollout re-read by poll: 3 no-change polls read opens=%d bytes=%d (cold poll read opens=%d bytes=%d, file size=%d)",
			opens, bytesRead, coldOpens, coldBytes, len(body),
		)
	}
}

// TestCodexCapturePollReadsOnlyAppendedTail covers the growing-file case: codex
// appends to a rollout jsonl, and the session_meta line lives in the immutable
// head, so the poll must not re-read the previously parsed prefix.
func TestCodexCapturePollReadsOnlyAppendedTail(t *testing.T) {
	sessionsRoot := t.TempDir()
	cwd := t.TempDir()
	startTs := time.Now().Add(-2 * time.Second)
	rolloutPath := codexRolloutPath(sessionsRoot, startTs, "appended")
	body := codexRolloutBody("sess-appended", cwd, startTs, 24)
	writeCodexRolloutFile(t, rolloutPath, body)

	counter := installCodexCaptureReadCounter(t)

	if sessionId, matchCount, err := findUniqueCodexSessionIdInRoot(sessionsRoot, cwd, startTs); err != nil || sessionId != "sess-appended" || matchCount != 1 {
		t.Fatalf("cold poll: expected sess-appended/1, got %q/%d (err=%v)", sessionId, matchCount, err)
	}

	appendix := `{"type":"event_msg","payload":{"n":1}}` + "\n"
	appendCodexRolloutFile(t, rolloutPath, appendix)
	counter.reset()

	sessionId, matchCount, err := findUniqueCodexSessionIdInRoot(sessionsRoot, cwd, startTs)
	if err != nil {
		t.Fatalf("post-append poll returned error: %v", err)
	}
	if sessionId != "sess-appended" || matchCount != 1 {
		t.Fatalf("post-append poll: expected sess-appended/1, got %q/%d", sessionId, matchCount)
	}
	opens, bytesRead := counter.snapshot()
	if bytesRead > int64(len(appendix)) {
		t.Fatalf(
			"post-append poll re-read the parsed prefix: read opens=%d bytes=%d, appended=%d bytes (total file=%d bytes)",
			opens, bytesRead, len(appendix), len(body)+len(appendix),
		)
	}
}

// TestCodexCapturePollFindsNewlyAppearingRollout guards the "no lost message"
// side of the cache: files that show up after a poll was already warmed up must
// still be discovered, while already-parsed files are not read again.
func TestCodexCapturePollFindsNewlyAppearingRollout(t *testing.T) {
	sessionsRoot := t.TempDir()
	cwd := t.TempDir()
	otherCwd := t.TempDir()
	startTs := time.Now().Add(-2 * time.Second)

	otherPath := codexRolloutPath(sessionsRoot, startTs, "other-cwd")
	writeCodexRolloutFile(t, otherPath, codexRolloutBody("sess-other", otherCwd, startTs, 8))

	counter := installCodexCaptureReadCounter(t)

	sessionId, matchCount, err := findUniqueCodexSessionIdInRoot(sessionsRoot, cwd, startTs)
	if err != nil {
		t.Fatalf("cold poll returned error: %v", err)
	}
	if sessionId != "" || matchCount != 0 {
		t.Fatalf("cold poll: expected no candidate, got %q/%d", sessionId, matchCount)
	}

	matchPath := codexRolloutPath(sessionsRoot, startTs, "matching")
	writeCodexRolloutFile(t, matchPath, codexRolloutBody("sess-new", cwd, startTs, 8))
	counter.reset()

	sessionId, matchCount, err = findUniqueCodexSessionIdInRoot(sessionsRoot, cwd, startTs)
	if err != nil {
		t.Fatalf("post-create poll returned error: %v", err)
	}
	if sessionId != "sess-new" || matchCount != 1 {
		t.Fatalf("post-create poll: expected sess-new/1, got %q/%d", sessionId, matchCount)
	}
	opens, _ := counter.snapshot()
	if opens != 1 {
		t.Fatalf("post-create poll should only read the new rollout (opens=%d, want 1)", opens)
	}
}
