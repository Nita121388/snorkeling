// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package scheduler

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

const (
	maxRunsPerTask        = 200
	maxStoredOutputBytes  = 64 * 1024
	maxHistoryCompactSize = 4 * 1024 * 1024 // 4 MiB
	maxHistoryScanBytes   = 2 * 1024 * 1024 // bufio scanner line limit per JSONL record
)

// DefaultHistoryPath returns <SnorkelingHome>/scheduledtask-runs/history.jsonl.
func DefaultHistoryPath() string {
	return filepath.Join(wavebase.SnorkelingHome(), "scheduledtask-runs", "history.jsonl")
}

// RunStore holds scheduled task execution history in memory and optionally
// persists records as append-only JSONL on disk (survives app restarts).
type RunStore struct {
	mu          sync.Mutex
	runs        map[string][]wconfig.ScheduledTaskRunRecord // taskId -> records (oldest first)
	historyPath string
}

// NewRunStore creates an in-memory-only RunStore (kept for tests and callers
// that do not configure persistence).
func NewRunStore() *RunStore {
	return &RunStore{runs: make(map[string][]wconfig.ScheduledTaskRunRecord)}
}

// NewPersistentRunStore creates a RunStore backed by historyPath (JSONL) and
// loads any existing records from disk. Missing files are treated as empty;
// corrupt lines are skipped with a warning so history never blocks startup.
func NewPersistentRunStore(historyPath string) *RunStore {
	s := &RunStore{
		runs:        make(map[string][]wconfig.ScheduledTaskRunRecord),
		historyPath: strings.TrimSpace(historyPath),
	}
	if s.historyPath != "" {
		s.loadFromDiskLocked()
	}
	return s
}

func (s *RunStore) RecordRun(taskId string, status string, durationMs int64, errMsg string, output string) {
	s.RecordRunRecord(wconfig.ScheduledTaskRunRecord{
		TaskId:     taskId,
		Status:     status,
		DurationMs: durationMs,
		Error:      errMsg,
		Output:     output,
	})
}

func (s *RunStore) RecordRunRecord(record wconfig.ScheduledTaskRunRecord) {
	if record.RunAt == "" {
		record.RunAt = time.Now().UTC().Format(time.RFC3339)
	}
	if len(record.Output) > maxStoredOutputBytes {
		record.Output = record.Output[:maxStoredOutputBytes] + "...(truncated)"
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.appendInMemoryLocked(record)
	if s.historyPath != "" {
		s.persistRecordLocked(record)
	}
	log.Printf("[scheduler] recorded run taskId=%s status=%s mode=%s trigger=%s dur=%dms runId=%s blockId=%s",
		record.TaskId, record.Status, record.Mode, record.Trigger, record.DurationMs, record.RunId, record.BlockId)
}

func (s *RunStore) appendInMemoryLocked(record wconfig.ScheduledTaskRunRecord) {
	list := append(s.runs[record.TaskId], record)
	if len(list) > maxRunsPerTask {
		list = list[len(list)-maxRunsPerTask:]
	}
	s.runs[record.TaskId] = list
}

func (s *RunStore) loadFromDiskLocked() {
	f, err := os.Open(s.historyPath)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			log.Printf("[scheduler] warning: could not open run history %s: %v", s.historyPath, err)
		}
		return
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 0, 64*1024), maxHistoryScanBytes)
	lineNo := 0
	badLines := 0
	for scanner.Scan() {
		lineNo++
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var rec wconfig.ScheduledTaskRunRecord
		if err := json.Unmarshal([]byte(line), &rec); err != nil {
			badLines++
			continue
		}
		if rec.TaskId == "" {
			badLines++
			continue
		}
		s.appendInMemoryLocked(rec)
	}
	if err := scanner.Err(); err != nil {
		log.Printf("[scheduler] warning: error scanning run history %s: %v", s.historyPath, err)
	}
	if badLines > 0 {
		log.Printf("[scheduler] warning: skipped %d malformed line(s) in %s", badLines, s.historyPath)
	}
}

func (s *RunStore) persistRecordLocked(record wconfig.ScheduledTaskRunRecord) {
	dir := filepath.Dir(s.historyPath)
	if err := os.MkdirAll(dir, 0700); err != nil {
		log.Printf("[scheduler] warning: could not create run history dir %s: %v", dir, err)
		return
	}
	data, err := json.Marshal(record)
	if err != nil {
		log.Printf("[scheduler] warning: could not marshal run record: %v", err)
		return
	}
	data = append(data, '\n')
	f, err := os.OpenFile(s.historyPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		log.Printf("[scheduler] warning: could not open run history %s for append: %v", s.historyPath, err)
		return
	}
	_, werr := f.Write(data)
	cerr := f.Close()
	if werr != nil {
		log.Printf("[scheduler] warning: could not write run history %s: %v", s.historyPath, werr)
		return
	}
	if cerr != nil {
		log.Printf("[scheduler] warning: could not close run history %s: %v", s.historyPath, cerr)
		return
	}
	if fi, err := os.Stat(s.historyPath); err == nil && fi.Size() > maxHistoryCompactSize {
		s.compactLocked()
	}
}

func (s *RunStore) compactLocked() {
	tmp := s.historyPath + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0600)
	if err != nil {
		log.Printf("[scheduler] warning: could not create temp file for run history compaction: %v", err)
		return
	}
	bw := bufio.NewWriter(f)
	for _, list := range s.runs {
		for _, rec := range list {
			b, merr := json.Marshal(rec)
			if merr != nil {
				continue
			}
			if _, werr := bw.Write(b); werr != nil {
				_ = f.Close()
				_ = os.Remove(tmp)
				return
			}
			if werr := bw.WriteByte('\n'); werr != nil {
				_ = f.Close()
				_ = os.Remove(tmp)
				return
			}
		}
	}
	if err := bw.Flush(); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		return
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(tmp)
		return
	}
	if err := os.Rename(tmp, s.historyPath); err != nil {
		log.Printf("[scheduler] warning: could not replace run history after compaction: %v", err)
		_ = os.Remove(tmp)
	}
}

func (s *RunStore) GetRuns(taskId string, limit int) []wconfig.ScheduledTaskRunRecord {
	s.mu.Lock()
	defer s.mu.Unlock()
	all := s.runs[taskId]
	if len(all) == 0 {
		return []wconfig.ScheduledTaskRunRecord{}
	}
	if limit <= 0 || limit > len(all) {
		limit = len(all)
	}
	out := make([]wconfig.ScheduledTaskRunRecord, limit)
	copy(out, all[len(all)-limit:])
	// reverse so newest first
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out
}

// AllowedRunLogRoots returns the directories from which run logs may safely
// be read via RPC (prevents arbitrary local file read).
func AllowedRunLogRoots() []string {
	home := wavebase.SnorkelingHome()
	return []string{
		filepath.Join(home, "scheduledtask-runs"),
		filepath.Join(home, "agent-runs"),
	}
}

// ValidateRunLogPath ensures targetPath resolves strictly inside one of the
// allowed log roots and points to a .log or .jsonl file.
func ValidateRunLogPath(targetPath string, allowedRoots []string) (string, error) {
	p := strings.TrimSpace(targetPath)
	if p == "" {
		return "", fmt.Errorf("E_USAGE: log path is required")
	}
	absTarget, err := filepath.Abs(filepath.Clean(p))
	if err != nil {
		return "", fmt.Errorf("E_USAGE: invalid log path: %w", err)
	}
	ext := strings.ToLower(filepath.Ext(absTarget))
	if ext != ".log" && ext != ".jsonl" {
		return "", fmt.Errorf("E_FORBIDDEN: unsupported log file extension %q", ext)
	}
	if eval, evalErr := filepath.EvalSymlinks(absTarget); evalErr == nil {
		absTarget = eval
	}
	for _, root := range allowedRoots {
		absRoot, rerr := filepath.Abs(filepath.Clean(root))
		if rerr != nil {
			continue
		}
		if evalRoot, evalErr := filepath.EvalSymlinks(absRoot); evalErr == nil {
			absRoot = evalRoot
		}
		rel, relErr := filepath.Rel(absRoot, absTarget)
		if relErr == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) && !filepath.IsAbs(rel) {
			return absTarget, nil
		}
	}
	return "", fmt.Errorf("E_FORBIDDEN: log path %q is outside allowed run log directories", targetPath)
}

// ReadTextLogTail reads up to maxBytes from the end of a plain text log file.
// When the file exceeds maxBytes, truncated is true and leading partial UTF-8
// or bytes before maxBytes are omitted.
func ReadTextLogTail(path string, maxBytes int) (content string, truncated bool, err error) {
	if maxBytes <= 0 {
		maxBytes = 128 * 1024
	}
	f, err := os.Open(path)
	if err != nil {
		return "", false, err
	}
	defer f.Close()
	fi, err := f.Stat()
	if err != nil {
		return "", false, err
	}
	size := fi.Size()
	if size > int64(maxBytes) {
		truncated = true
		if _, err := f.Seek(size-int64(maxBytes), io.SeekStart); err != nil {
			return "", false, err
		}
	}
	b, err := io.ReadAll(io.LimitReader(f, int64(maxBytes)+1))
	if err != nil {
		return "", false, err
	}
	if len(b) > maxBytes {
		truncated = true
		b = b[len(b)-maxBytes:]
	}
	return string(b), truncated, nil
}
