// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package filewatch implements external file-watch -> Hero wake rules
// (INBOX L69: `wsh watch file <path> --hero <id> --prompt-file`).
//
// Deliberate design points:
//   - Watches the parent directory of each target file so atomic-rename writes
//     (temp file + rename, used by editors and browser extension exports) are
//     reliably observed on Windows, macOS, and Linux.
//   - Trailing debounce/coalescing collapses rapid write bursts into a single
//     wake-up.
//   - Content SHA-256 anti-loop guard skips firing when a rewrite leaves file
//     contents unchanged (e.g. touch or identical export).
//   - Every wake-up rides pkg/hub.TriggerDispatcher (idempotency key +
//     per-Hero cooldown) — never a raw bypass to HeroChatSendCommand.
//   - Rules can optionally persist to <WaveDataDir>/file-watches.json via
//     atomic temp+rename writes so they survive restarts.
package filewatch

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

const (
	// DefaultDebounceMs is the default trailing quiet window before firing.
	DefaultDebounceMs = 2000
	// MinDebounceMs clamps overly aggressive debounce values.
	MinDebounceMs = 100
	// MaxDebounceMs clamps excessively long debounce windows.
	MaxDebounceMs = 60000
	// maxHashBytes bounds full-file SHA-256 hashing; larger files fall back to size+mtime.
	maxHashBytes = 10 * 1024 * 1024
	// actionKeyPrefix namespaces file-watch keys inside TriggerDispatcher.
	actionKeyPrefix = "filewatch:"
)

// FileWatchSpec defines a persisted file-watch -> Hero wake rule.
type FileWatchSpec struct {
	ID         string `json:"id"`
	Path       string `json:"path"`
	HeroID     string `json:"heroId"`
	Prompt     string `json:"prompt,omitempty"`
	DebounceMs int    `json:"debounceMs"`
	CreatedAt  string `json:"createdAt"`
}

// FileWatchStats tracks observable delivery and suppression counts.
type FileWatchStats struct {
	FiredCount      int    `json:"firedCount"`
	CoalescedCount  int    `json:"coalescedCount"`
	UnchangedCount  int    `json:"unchangedCount"`
	SkippedCooldown int    `json:"skippedCooldown"`
	LastFiredAt     string `json:"lastFiredAt,omitempty"`
	LastHash        string `json:"lastHash,omitempty"`
	LastRunID       string `json:"lastRunId,omitempty"`
	LastError       string `json:"lastError,omitempty"`
}

// FileWatchInfo is the read model returned by Add / List.
type FileWatchInfo struct {
	Spec  FileWatchSpec  `json:"spec"`
	Stats FileWatchStats `json:"stats"`
}

type ruleState struct {
	spec         FileWatchSpec
	cleanPath    string
	parentDir    string
	baseName     string
	lastHash     string
	hasLastHash  bool
	timer        *time.Timer
	pendingBurst int
	rev          int
	stats        FileWatchStats
}

// Manager coordinates fsnotify watchers, trailing debounce timers, content
// hashing, persistence, and TriggerDispatcher-guarded Hero wakes.
type Manager struct {
	mu         sync.Mutex
	storePath  string
	dispatcher *hub.TriggerDispatcher
	wakeFn     hub.TriggerWakeFn
	nowFn      func() time.Time

	watcher   *fsnotify.Watcher
	dirCounts map[string]int
	rules     map[string]*ruleState
	stopCh    chan struct{}
	doneCh    chan struct{}
	started   bool
	closed    bool
}

// DefaultStorePath returns <WaveDataDir>/file-watches.json.
func DefaultStorePath() string {
	return filepath.Join(wavebase.GetWaveDataDir(), "file-watches.json")
}

// NewManager creates a Manager. When storePath is empty, rules stay in memory
// (useful for offline unit tests).
func NewManager(storePath string, dispatcher *hub.TriggerDispatcher, wakeFn hub.TriggerWakeFn) *Manager {
	if dispatcher == nil {
		dispatcher = hub.NewTriggerDispatcher(hub.DefaultTriggerCooldown, nil)
	}
	return &Manager{
		storePath:  strings.TrimSpace(storePath),
		dispatcher: dispatcher,
		wakeFn:     wakeFn,
		nowFn:      time.Now,
		dirCounts:  map[string]int{},
		rules:      map[string]*ruleState{},
		stopCh:     make(chan struct{}),
		doneCh:     make(chan struct{}),
	}
}

// SetNowFn overrides the clock (used by tests).
func (m *Manager) SetNowFn(fn func() time.Time) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if fn != nil {
		m.nowFn = fn
	}
}

// Start initializes the fsnotify watcher, loads persisted rules (if any), and
// begins listening. Calling Start multiple times is a no-op.
func (m *Manager) Start() error {
	m.mu.Lock()
	if m.started || m.closed {
		m.mu.Unlock()
		return nil
	}
	w, err := fsnotify.NewWatcher()
	if err != nil {
		m.mu.Unlock()
		return fmt.Errorf("create fsnotify watcher: %w", err)
	}
	m.watcher = w
	m.started = true
	storePath := m.storePath
	m.mu.Unlock()

	if storePath != "" {
		if err := m.loadPersisted(storePath); err != nil {
			// Best-effort load: do not prevent starting the watcher for new rules.
			_ = err
		}
	}
	go m.eventLoop()
	return nil
}

// Close stops all pending debounce timers and closes the fsnotify watcher.
func (m *Manager) Close() error {
	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return nil
	}
	m.closed = true
	wasStarted := m.started
	w := m.watcher
	for _, r := range m.rules {
		if r.timer != nil {
			r.timer.Stop()
			r.timer = nil
		}
	}
	close(m.stopCh)
	m.mu.Unlock()

	var err error
	if w != nil {
		err = w.Close()
	}
	if wasStarted {
		<-m.doneCh
	}
	return err
}

func (m *Manager) ensureStartedLocked() error {
	if m.closed {
		return fmt.Errorf("E_CLOSED: filewatch manager is closed")
	}
	if m.started {
		return nil
	}
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return fmt.Errorf("create fsnotify watcher: %w", err)
	}
	m.watcher = w
	m.started = true
	go m.eventLoop()
	return nil
}

func generateRuleID() string {
	var b [4]byte
	if _, err := rand.Read(b[:]); err != nil {
		return fmt.Sprintf("fw-%d", time.Now().UnixNano())
	}
	return "fw-" + hex.EncodeToString(b[:])
}

func clampDebounce(ms int) int {
	if ms <= 0 {
		return DefaultDebounceMs
	}
	if ms < MinDebounceMs {
		return MinDebounceMs
	}
	if ms > MaxDebounceMs {
		return MaxDebounceMs
	}
	return ms
}

// Add registers (or updates by ID) a file-watch rule and starts watching its
// parent directory.
func (m *Manager) Add(spec FileWatchSpec) (FileWatchInfo, error) {
	rawPath := strings.TrimSpace(spec.Path)
	if rawPath == "" {
		return FileWatchInfo{}, fmt.Errorf("E_USAGE: file path is required")
	}
	heroID := strings.TrimSpace(spec.HeroID)
	if heroID == "" {
		return FileWatchInfo{}, fmt.Errorf("E_USAGE: hero id is required")
	}
	absPath, err := filepath.Abs(rawPath)
	if err != nil {
		return FileWatchInfo{}, fmt.Errorf("E_USAGE: invalid file path %q: %w", rawPath, err)
	}
	cleanPath := filepath.Clean(absPath)
	parentDir := filepath.Dir(cleanPath)
	baseName := filepath.Base(cleanPath)

	info, err := os.Stat(parentDir)
	if err != nil || !info.IsDir() {
		return FileWatchInfo{}, fmt.Errorf("E_NOT_FOUND: parent directory does not exist: %s", parentDir)
	}

	id := strings.TrimSpace(spec.ID)
	if id == "" {
		id = generateRuleID()
	}

	m.mu.Lock()
	if err := m.ensureStartedLocked(); err != nil {
		m.mu.Unlock()
		return FileWatchInfo{}, err
	}
	normalized := FileWatchSpec{
		ID:         id,
		Path:       cleanPath,
		HeroID:     heroID,
		Prompt:     strings.TrimSpace(spec.Prompt),
		DebounceMs: clampDebounce(spec.DebounceMs),
		CreatedAt:  m.nowFn().UTC().Format(time.RFC3339),
	}
	if existing, ok := m.rules[id]; ok {
		normalized.CreatedAt = existing.spec.CreatedAt
		m.removeDirRefLocked(existing.parentDir)
		if existing.timer != nil {
			existing.timer.Stop()
			existing.timer = nil
		}
	}
	if err := m.addDirRefLocked(parentDir); err != nil {
		m.mu.Unlock()
		return FileWatchInfo{}, fmt.Errorf("watch directory %q: %w", parentDir, err)
	}
	st := &ruleState{
		spec:      normalized,
		cleanPath: cleanPath,
		parentDir: parentDir,
		baseName:  baseName,
	}
	if h, ok := computeFileFingerprint(cleanPath); ok {
		st.lastHash = h
		st.hasLastHash = true
		st.stats.LastHash = h
	}
	m.rules[id] = st
	snapshot := cloneInfo(st)
	persistErr := m.persistLocked()
	m.mu.Unlock()

	if persistErr != nil {
		return snapshot, persistErr
	}
	return snapshot, nil
}

// List returns active rules, optionally filtered by Hero ID.
func (m *Manager) List(heroID string) []FileWatchInfo {
	filter := strings.TrimSpace(heroID)
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]FileWatchInfo, 0, len(m.rules))
	for _, st := range m.rules {
		if filter != "" && st.spec.HeroID != filter {
			continue
		}
		out = append(out, cloneInfo(st))
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].Spec.ID < out[j].Spec.ID
	})
	return out
}

// Cancel stops watching and removes a rule by ID. Idempotent: cancelling a
// non-existent rule returns (false, nil).
func (m *Manager) Cancel(id string) (bool, error) {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return false, fmt.Errorf("E_USAGE: watch id is required")
	}
	m.mu.Lock()
	st, ok := m.rules[trimmed]
	if !ok {
		m.mu.Unlock()
		return false, nil
	}
	if st.timer != nil {
		st.timer.Stop()
		st.timer = nil
	}
	delete(m.rules, trimmed)
	m.removeDirRefLocked(st.parentDir)
	err := m.persistLocked()
	m.mu.Unlock()
	return true, err
}

func (m *Manager) addDirRefLocked(dir string) error {
	if m.dirCounts[dir] == 0 {
		if err := m.watcher.Add(dir); err != nil {
			return err
		}
	}
	m.dirCounts[dir]++
	return nil
}

func (m *Manager) removeDirRefLocked(dir string) {
	count := m.dirCounts[dir]
	if count <= 1 {
		delete(m.dirCounts, dir)
		if m.watcher != nil {
			_ = m.watcher.Remove(dir)
		}
		return
	}
	m.dirCounts[dir] = count - 1
}

func (m *Manager) eventLoop() {
	defer close(m.doneCh)
	for {
		select {
		case <-m.stopCh:
			return
		case ev, ok := <-m.watcher.Events:
			if !ok {
				return
			}
			if ev.Op&(fsnotify.Write|fsnotify.Create|fsnotify.Rename) == 0 {
				continue
			}
			m.handleFsEvent(ev.Name)
		case _, ok := <-m.watcher.Errors:
			if !ok {
				return
			}
		}
	}
}

func (m *Manager) handleFsEvent(evPath string) {
	cleanEv := filepath.Clean(evPath)
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return
	}
	for _, st := range m.rules {
		if !sameTargetPath(st.cleanPath, cleanEv) {
			continue
		}
		if st.timer != nil {
			st.timer.Stop()
			st.stats.CoalescedCount++
		}
		st.pendingBurst++
		ruleID := st.spec.ID
		delay := time.Duration(st.spec.DebounceMs) * time.Millisecond
		st.timer = time.AfterFunc(delay, func() {
			m.fireRule(ruleID)
		})
	}
}

func (m *Manager) fireRule(ruleID string) {
	m.mu.Lock()
	st, ok := m.rules[ruleID]
	if !ok || m.closed {
		m.mu.Unlock()
		return
	}
	st.timer = nil
	burst := st.pendingBurst
	st.pendingBurst = 0
	cleanPath := st.cleanPath
	prevHash := st.lastHash
	hadHash := st.hasLastHash
	spec := st.spec
	disp := m.dispatcher
	wakeFn := m.wakeFn
	now := m.nowFn()
	m.mu.Unlock()

	hash, readable := computeFileFingerprint(cleanPath)
	if !readable {
		m.mu.Lock()
		if cur, ok := m.rules[ruleID]; ok {
			cur.stats.LastError = fmt.Sprintf("file unreadable after event: %s", cleanPath)
		}
		m.mu.Unlock()
		return
	}

	if hadHash && hash == prevHash {
		m.mu.Lock()
		if cur, ok := m.rules[ruleID]; ok {
			cur.stats.UnchangedCount++
		}
		m.mu.Unlock()
		return
	}

	m.mu.Lock()
	cur, ok := m.rules[ruleID]
	if !ok || m.closed {
		m.mu.Unlock()
		return
	}
	cur.rev++
	rev := cur.rev
	m.mu.Unlock()

	prompt := buildWakePrompt(spec, hash, burst, now)
	applyRes := &hub.ApplyResult{
		RecordID:          fmt.Sprintf("filewatch:%s:%s", spec.ID, hash[:minLen(len(hash), 12)]),
		RecordTitle:       fmt.Sprintf("File changed: %s", filepath.Base(cleanPath)),
		ActionKey:         actionKeyPrefix + spec.ID,
		Status:            "changed",
		SourceURI:         cleanPath,
		Changed:           true,
		ShouldTriggerHero: true,
		HeroID:            spec.HeroID,
		RecordRev:         int64(rev),
		Diff:              &hub.WritebackDiff{File: cleanPath, After: prompt},
	}

	outcome, err := disp.Dispatch(context.Background(), applyRes, func(ctx context.Context, heroID, _ string, r *hub.ApplyResult) (string, error) {
		if wakeFn == nil {
			return "", nil
		}
		return wakeFn(ctx, heroID, prompt, r)
	})

	m.mu.Lock()
	defer m.mu.Unlock()
	cur, ok = m.rules[ruleID]
	if !ok {
		return
	}
	if err != nil {
		cur.stats.LastError = err.Error()
		return
	}
	cur.lastHash = hash
	cur.hasLastHash = true
	cur.stats.LastHash = hash
	cur.stats.LastError = ""
	if outcome.Triggered {
		cur.stats.FiredCount++
		cur.stats.LastFiredAt = now.UTC().Format(time.RFC3339)
		cur.stats.LastRunID = outcome.RunID
	} else if outcome.SkippedBy == "cooldown" {
		cur.stats.SkippedCooldown++
	}
}

func buildWakePrompt(spec FileWatchSpec, hash string, burst int, now time.Time) string {
	shortHash := hash
	if len(shortHash) > 12 {
		shortHash = shortHash[:12]
	}
	var b strings.Builder
	b.WriteString("[File Watch Triggered]")
	fmt.Fprintf(&b, "\nRuleID: %s | Path: %s | Hash: %s", spec.ID, spec.Path, shortHash)
	if burst > 1 {
		fmt.Fprintf(&b, " | CoalescedEvents: %d", burst)
	}
	fmt.Fprintf(&b, " | At: %s", now.UTC().Format(time.RFC3339))
	if spec.Prompt != "" {
		b.WriteString("\n\n")
		b.WriteString(spec.Prompt)
	} else {
		b.WriteString("\n\nThe watched file has changed. Please review and handle the update.")
	}
	return b.String()
}

func computeFileFingerprint(path string) (string, bool) {
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return "", false
	}
	if info.Size() <= maxHashBytes {
		data, err := os.ReadFile(path)
		if err == nil {
			sum := sha256.Sum256(data)
			return "sha256:" + hex.EncodeToString(sum[:]), true
		}
	}
	return fmt.Sprintf("stat:%d:%d", info.Size(), info.ModTime().UnixNano()), true
}

func sameTargetPath(a, b string) bool {
	if a == b {
		return true
	}
	// Windows NTFS is case-insensitive.
	return strings.EqualFold(filepath.Clean(a), filepath.Clean(b)) && os.PathSeparator == '\\'
}

func minLen(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func cloneInfo(st *ruleState) FileWatchInfo {
	return FileWatchInfo{
		Spec:  st.spec,
		Stats: st.stats,
	}
}

func (m *Manager) loadPersisted(storePath string) error {
	data, err := os.ReadFile(storePath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	var specs []FileWatchSpec
	if err := json.Unmarshal(data, &specs); err != nil {
		return err
	}
	for _, spec := range specs {
		_, _ = m.Add(spec)
	}
	return nil
}

func (m *Manager) persistLocked() error {
	if m.storePath == "" {
		return nil
	}
	specs := make([]FileWatchSpec, 0, len(m.rules))
	for _, st := range m.rules {
		specs = append(specs, st.spec)
	}
	sort.Slice(specs, func(i, j int) bool {
		return specs[i].ID < specs[j].ID
	})
	data, err := json.MarshalIndent(specs, "", "  ")
	if err != nil {
		return err
	}
	dir := filepath.Dir(m.storePath)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	tmp := m.storePath + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, m.storePath)
}
