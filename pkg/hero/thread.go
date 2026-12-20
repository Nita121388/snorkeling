// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hero

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

const maxBotThreadTurns = 24

// BotThreadTurn is a lightweight turn record persisted across headless run
// idle-evictions and app restarts so the Hero Bot drawer retains context.
type BotThreadTurn struct {
	Role      string `json:"role"` // user | assistant
	Text      string `json:"text"`
	Timestamp int64  `json:"timestamp"`
	SessionID string `json:"sessionId,omitempty"`
	RunID     string `json:"runId,omitempty"`
	TurnCount int    `json:"turnCount,omitempty"`
}

// BotThread persists a Hero's human-facing Bot conversation continuity state.
type BotThread struct {
	HeroID            string          `json:"heroId"`
	ActiveRunID       string          `json:"activeRunId,omitempty"`
	LastSessionID     string          `json:"lastSessionId,omitempty"`
	Source            string          `json:"source,omitempty"`
	Provider          string          `json:"provider,omitempty"`
	Model             string          `json:"model,omitempty"`
	LastSyncedRunID   string          `json:"lastSyncedRunId,omitempty"`
	LastSyncedTurnCnt int             `json:"lastSyncedTurnCount,omitempty"`
	Turns             []BotThreadTurn `json:"turns,omitempty"`
	UpdatedAt         int64           `json:"updatedAt,omitempty"`
}

// ThreadStore persists BotThread files under a local state directory
// (defaulting to <WaveDataDir>/hero-threads so transient session IDs do not
// pollute synced hero git repositories).
type ThreadStore struct {
	mu  sync.Mutex
	dir string
}

var (
	defaultThreadStoreOnce sync.Once
	defaultThreadStoreInst *ThreadStore
)

// DefaultThreadStore returns the process-wide Hero Bot thread store.
func DefaultThreadStore() *ThreadStore {
	defaultThreadStoreOnce.Do(func() {
		defaultThreadStoreInst = NewThreadStore(filepath.Join(wavebase.GetWaveDataDir(), "hero-threads"))
	})
	return defaultThreadStoreInst
}

// NewThreadStore creates a store rooted at dir.
func NewThreadStore(dir string) *ThreadStore {
	return &ThreadStore{dir: dir}
}

func sanitizeThreadID(heroID string) string {
	trimmed := strings.TrimSpace(heroID)
	var b strings.Builder
	for _, r := range trimmed {
		switch {
		case (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_':
			b.WriteRune(r)
		default:
			b.WriteByte('_')
		}
	}
	return b.String()
}

func (s *ThreadStore) pathFor(heroID string) string {
	return filepath.Join(s.dir, sanitizeThreadID(heroID)+".json")
}

// Get loads a Hero's BotThread (returning an empty initialized thread if none exists yet).
func (s *ThreadStore) Get(heroID string) (BotThread, error) {
	if strings.TrimSpace(heroID) == "" {
		return BotThread{}, fmt.Errorf("heroId is required")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.getLocked(heroID)
}

func (s *ThreadStore) getLocked(heroID string) (BotThread, error) {
	p := s.pathFor(heroID)
	raw, err := os.ReadFile(p)
	if err != nil {
		if os.IsNotExist(err) {
			return BotThread{HeroID: strings.TrimSpace(heroID)}, nil
		}
		return BotThread{}, err
	}
	var t BotThread
	if err := json.Unmarshal(raw, &t); err != nil {
		return BotThread{HeroID: strings.TrimSpace(heroID)}, nil
	}
	if t.HeroID == "" {
		t.HeroID = strings.TrimSpace(heroID)
	}
	return t, nil
}

// Save atomically persists a BotThread.
func (s *ThreadStore) Save(t BotThread) error {
	if strings.TrimSpace(t.HeroID) == "" {
		return fmt.Errorf("heroId is required")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.saveLocked(t)
}

func (s *ThreadStore) saveLocked(t BotThread) error {
	if len(t.Turns) > maxBotThreadTurns {
		t.Turns = append([]BotThreadTurn(nil), t.Turns[len(t.Turns)-maxBotThreadTurns:]...)
	}
	if t.UpdatedAt == 0 {
		t.UpdatedAt = time.Now().UnixMilli()
	}
	if err := os.MkdirAll(s.dir, 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(t, "", "  ")
	if err != nil {
		return err
	}
	p := s.pathFor(t.HeroID)
	tmp, err := os.CreateTemp(s.dir, ".hero-thread-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpName, p); err != nil {
		return err
	}
	cleanup = false
	return nil
}

// Update mutates the thread for heroID under the store mutex and persists it.
func (s *ThreadStore) Update(heroID string, fn func(*BotThread)) (BotThread, error) {
	if strings.TrimSpace(heroID) == "" {
		return BotThread{}, fmt.Errorf("heroId is required")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	t, err := s.getLocked(heroID)
	if err != nil {
		return BotThread{}, err
	}
	if fn != nil {
		fn(&t)
	}
	t.UpdatedAt = time.Now().UnixMilli()
	if err := s.saveLocked(t); err != nil {
		return BotThread{}, err
	}
	return t, nil
}

// RecordAssistantTurn records one finished assistant reply cleanly (idempotent by runId + turnCount).
func (s *ThreadStore) RecordAssistantTurn(heroID, runID, sessionID string, turnCount int, text string, ts int64) (BotThread, bool, error) {
	trimmed := strings.TrimSpace(text)
	if strings.TrimSpace(heroID) == "" || trimmed == "" {
		t, err := s.Get(heroID)
		return t, false, err
	}
	var updated bool
	t, err := s.Update(heroID, func(cur *BotThread) {
		if sessionID != "" {
			cur.LastSessionID = sessionID
		}
		if runID != "" && cur.LastSyncedRunID == runID && turnCount > 0 && cur.LastSyncedTurnCnt == turnCount {
			return
		}
		// Avoid duplicate trailing turn if TurnCount == 0 (e.g. unit test fake)
		if n := len(cur.Turns); n > 0 {
			last := cur.Turns[n-1]
			if last.Role == "assistant" && last.RunID == runID && last.TurnCount == turnCount && last.Text == trimmed {
				return
			}
		}
		if ts == 0 {
			ts = time.Now().UnixMilli()
		}
		cur.Turns = append(cur.Turns, BotThreadTurn{
			Role:      "assistant",
			Text:      trimmed,
			Timestamp: ts,
			SessionID: sessionID,
			RunID:     runID,
			TurnCount: turnCount,
		})
		cur.LastSyncedRunID = runID
		cur.LastSyncedTurnCnt = turnCount
		updated = true
	})
	return t, updated, err
}

// Clear resets a Hero's Bot conversation thread.
func (s *ThreadStore) Clear(heroID string) error {
	if strings.TrimSpace(heroID) == "" {
		return fmt.Errorf("heroId is required")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	err := os.Remove(s.pathFor(heroID))
	if os.IsNotExist(err) {
		return nil
	}
	return err
}
