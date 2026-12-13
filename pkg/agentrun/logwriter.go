// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentrun

import (
	"bufio"
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
)

// runLogWriter appends one JSONL line per chat.ChatEvent to a per-run log
// file. Writes are serialized by the session's own event delivery (one reader
// goroutine per session), so a plain mutex is enough.
type runLogWriter struct {
	mu   sync.Mutex
	path string
	f    *os.File
}

// newRunLogWriter creates <logDir>/<runId>.jsonl (dir 0700, file 0600) in
// append mode.
func newRunLogWriter(logDir, runId string) (*runLogWriter, error) {
	if err := os.MkdirAll(logDir, 0o700); err != nil {
		return nil, err
	}
	path := filepath.Join(logDir, runId+".jsonl")
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return nil, err
	}
	return &runLogWriter{path: path, f: f}, nil
}

// Path returns the log file path.
func (w *runLogWriter) Path() string {
	if w == nil {
		return ""
	}
	return w.path
}

// Append writes evt as one JSONL line. Appends after Close are dropped
// silently (a run closed for good does not need late events).
func (w *runLogWriter) Append(evt chat.ChatEvent) error {
	if w == nil {
		return nil
	}
	line, err := json.Marshal(evt)
	if err != nil {
		return err
	}
	line = append(line, '\n')
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.f == nil {
		return nil
	}
	_, err = w.f.Write(line)
	return err
}

// Close closes the log file. Idempotent.
func (w *runLogWriter) Close() error {
	if w == nil {
		return nil
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.f == nil {
		return nil
	}
	err := w.f.Close()
	w.f = nil
	return err
}

// ReadLogEvents scans a run log file and returns every event with
// evt.Seq > sinceSeq. A missing file yields an empty slice and no error.
//
// When limit > 0 and the result exceeds it: with sinceSeq > 0 the FIRST
// limit matches are returned (resume reading forward); with sinceSeq == 0 the
// LAST limit matches are returned (tail viewing).
func ReadLogEvents(logPath string, sinceSeq uint64, limit int) ([]chat.ChatEvent, error) {
	rtn := []chat.ChatEvent{}
	if logPath == "" {
		return rtn, nil
	}
	f, err := os.Open(logPath)
	if err != nil {
		if os.IsNotExist(err) {
			return rtn, nil
		}
		return nil, err
	}
	defer f.Close()
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 0, 1<<20), 64<<20)
	for scanner.Scan() {
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		var evt chat.ChatEvent
		if err := json.Unmarshal(line, &evt); err != nil {
			continue // tolerate stray lines (partial writes, future fields)
		}
		if evt.Seq > sinceSeq {
			rtn = append(rtn, evt)
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	if limit > 0 && len(rtn) > limit {
		if sinceSeq > 0 {
			rtn = rtn[:limit]
		} else {
			rtn = rtn[len(rtn)-limit:]
		}
	}
	return rtn, nil
}
