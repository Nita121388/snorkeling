// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// dag.go is the persistent session DAG (ADE control plane Pack A6 part 2):
// rules that chain one session's terminal outcome into the next action —
// "when session X ends done, wake Hero Y" / "when session X ends done but
// actually failed, escalate to the human approval queue instead".
//
// Deliberate design points:
//   - The store is a tiny JSON file (<WaveDataDir>/session-dags.json) written
//     atomically (temp + rename) under a mutex, so a rule marked fired
//     survives a restart and can never fire twice.
//   - A hero-dispatch ALWAYS rides pkg/hub.TriggerDispatcher: the
//     (SourceEventID, RuleID) idempotency key plus the per-Hero cooldown are
//     the anti-ping-pong guardrails shared with the Hub writeback and the
//     workflow-hook runtime — never a second implementation here.
//   - The failure guard is a hard rule: a rule waiting for "done" whose
//     upstream ends in failed/error/timed-out/aborted NEVER wakes the Hero;
//     it escalates through OnFailureAction (default: a high-risk
//     hub-enqueue pending record) and is marked failed_escalated.
//
// Everything that can fail outside this package (Hero wake, hub enqueue) is
// an injected seam, so the whole DAG engine is offline-testable; production
// wiring lives in pkg/wshrpc/wshserver (sessionwatch.go), never here.

package sessionwatch

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// DAG wait outcomes. "done" and "failed" match the corresponding terminal
// outcomes; "any" fires on whichever terminal outcome arrives first.
const (
	DAGWaitOutcomeDone   = "done"
	DAGWaitOutcomeFailed = "failed"
	DAGWaitOutcomeAny    = "any"
)

// DAG then-actions (what fires when the wait is satisfied).
const (
	DAGActionHeroDispatch = "hero-dispatch"
	DAGActionHubEnqueue   = "hub-enqueue"
)

// DAG rule lifecycle. Everything except "armed" is terminal.
const (
	DAGStatusArmed           = "armed"
	DAGStatusFired           = "fired"
	DAGStatusFailedEscalated = "failed_escalated"
	DAGStatusCancelled       = "cancelled"
)

// dagFailureOutcomes are the terminal outcomes that count as an upstream
// failure for the WaitOutcome=="done" failure guard.
var dagFailureOutcomes = map[string]bool{
	"failed":    true,
	"error":     true,
	"timed-out": true,
	"aborted":   true,
}

// dagActionKeyPrefix namespaces a rule id inside the hub dispatcher's action
// key so DAG dedup keys can never collide with hub writeback or
// workflow-hook keys.
const dagActionKeyPrefix = "sessiondag:"

// SessionDAGRule is one persisted chained dependency: wait for a session to
// end, then do something. JSON field names are the persisted schema.
type SessionDAGRule struct {
	ID              string `json:"id"`
	WaitSessionID   string `json:"waitSessionId"`
	WaitOutcome     string `json:"waitOutcome"` // done | failed | any
	ThenAction      string `json:"thenAction"`  // hero-dispatch | hub-enqueue
	TargetHeroID    string `json:"targetHeroId"`
	PromptText      string `json:"promptText,omitempty"`
	OnFailureAction string `json:"onFailureAction,omitempty"` // default hub-enqueue
	Status          string `json:"status"`                    // armed | fired | failed_escalated | cancelled
	CreatedAt       string `json:"createdAt"`
	FiredAt         string `json:"firedAt,omitempty"`
}

// SessionDAGTerminalEvent describes one terminal session outcome handed to
// OnSessionTerminal. Risk is always "high" on failure escalations so the
// production enqueue seam can queue a high-risk approval record.
type SessionDAGTerminalEvent struct {
	SessionID string
	Outcome   string // done | failed | error | timed-out | aborted | ...
	Summary   string
	Escalated bool // true = this is an OnFailureAction escalation, not the happy path
	Risk      string
}

// SessionDAGEnqueueFn delivers one hub-enqueue action (happy path or failure
// escalation); production queues a pending approval record.
type SessionDAGEnqueueFn func(ctx context.Context, rule SessionDAGRule, event SessionDAGTerminalEvent) error

// SessionDAGStore persists the rule list. The zero value is not usable; build
// one with NewSessionDAGStore (or DefaultSessionDAGStore).
type SessionDAGStore struct {
	mu   sync.Mutex
	path string
}

var (
	defaultSessionDAGStoreOnce sync.Once
	defaultSessionDAGStoreInst *SessionDAGStore
)

// DefaultSessionDAGStore returns the process-wide store backed by
// <WaveDataDir>/session-dags.json.
func DefaultSessionDAGStore() *SessionDAGStore {
	defaultSessionDAGStoreOnce.Do(func() {
		defaultSessionDAGStoreInst = NewSessionDAGStore(filepath.Join(wavebase.GetWaveDataDir(), "session-dags.json"))
	})
	return defaultSessionDAGStoreInst
}

// NewSessionDAGStore creates a store backed by path (the path is injectable
// so tests never touch the developer's real WaveDataDir).
func NewSessionDAGStore(path string) *SessionDAGStore {
	return &SessionDAGStore{path: path}
}

// Path reports the backing file path.
func (s *SessionDAGStore) Path() string { return s.path }

func (s *SessionDAGStore) loadLocked() ([]SessionDAGRule, error) {
	raw, err := os.ReadFile(s.path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	var out []SessionDAGRule
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("session-dags.json: %w", err)
	}
	return out, nil
}

// saveLocked writes the rule list atomically (temp file + rename in the same
// directory), so a crash mid-write can never leave a torn rule store.
func (s *SessionDAGStore) saveLocked(rules []SessionDAGRule) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(rules, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(s.path), ".session-dags-*")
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
	if err := os.Rename(tmpName, s.path); err != nil {
		return err
	}
	cleanup = false
	return nil
}

// List returns every persisted rule (all statuses; filtering is the
// caller's job).
func (s *SessionDAGStore) List() ([]SessionDAGRule, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLocked()
}

// SessionDAGManager evaluates terminal session outcomes against the armed
// rule set and fires matched rules through injected, guarded seams. All
// dependencies are injectable; nothing in here touches settings, the
// network, or a running Hero directly.
type SessionDAGManager struct {
	store      *SessionDAGStore
	dispatcher *hub.TriggerDispatcher
	wakeFn     hub.TriggerWakeFn
	enqueueFn  SessionDAGEnqueueFn
}

// NewSessionDAGManager builds a manager over store. dispatcher is
// mandatory for hero-dispatch rules (nil + a hero-dispatch rule fires an
// explicit error instead of bypassing the guardrail); wakeFn and enqueueFn
// are the delivery seams.
func NewSessionDAGManager(store *SessionDAGStore, dispatcher *hub.TriggerDispatcher, wakeFn hub.TriggerWakeFn, enqueueFn SessionDAGEnqueueFn) *SessionDAGManager {
	return &SessionDAGManager{
		store:      store,
		dispatcher: dispatcher,
		wakeFn:     wakeFn,
		enqueueFn:  enqueueFn,
	}
}

// Validate checks one rule before it can be persisted.
func (m *SessionDAGManager) validate(rule SessionDAGRule) (SessionDAGRule, error) {
	rule.ID = strings.TrimSpace(rule.ID)
	rule.WaitSessionID = strings.TrimSpace(rule.WaitSessionID)
	rule.WaitOutcome = strings.TrimSpace(rule.WaitOutcome)
	rule.ThenAction = strings.TrimSpace(rule.ThenAction)
	rule.TargetHeroID = strings.TrimSpace(rule.TargetHeroID)
	rule.OnFailureAction = strings.TrimSpace(rule.OnFailureAction)
	if rule.ID == "" {
		return rule, fmt.Errorf("session dag rule: id is required")
	}
	if rule.WaitSessionID == "" {
		return rule, fmt.Errorf("session dag rule %q: waitSessionId is required", rule.ID)
	}
	switch rule.WaitOutcome {
	case DAGWaitOutcomeDone, DAGWaitOutcomeFailed, DAGWaitOutcomeAny:
	default:
		return rule, fmt.Errorf("session dag rule %q: waitOutcome %q must be one of done|failed|any", rule.ID, rule.WaitOutcome)
	}
	switch rule.ThenAction {
	case DAGActionHeroDispatch, DAGActionHubEnqueue:
	default:
		return rule, fmt.Errorf("session dag rule %q: thenAction %q must be one of hero-dispatch|hub-enqueue", rule.ID, rule.ThenAction)
	}
	if rule.ThenAction == DAGActionHeroDispatch && rule.TargetHeroID == "" {
		return rule, fmt.Errorf("session dag rule %q: hero-dispatch requires targetHeroId", rule.ID)
	}
	if rule.OnFailureAction == "" {
		rule.OnFailureAction = DAGActionHubEnqueue
	}
	if rule.OnFailureAction != DAGActionHubEnqueue {
		return rule, fmt.Errorf("session dag rule %q: onFailureAction %q is not supported (hub-enqueue only)", rule.ID, rule.OnFailureAction)
	}
	return rule, nil
}

// Create validates and persists a new armed rule. An id collision with a
// non-terminal rule is rejected (one armed rule per id); a terminal id is
// simply replaced, the same upsert semantics the proposal store uses.
func (m *SessionDAGManager) Create(rule SessionDAGRule) (SessionDAGRule, error) {
	rule, err := m.validate(rule)
	if err != nil {
		return SessionDAGRule{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339)
	rule.Status = DAGStatusArmed
	m.store.mu.Lock()
	defer m.store.mu.Unlock()
	rules, err := m.store.loadLocked()
	if err != nil {
		return SessionDAGRule{}, err
	}
	for i := range rules {
		if rules[i].ID == rule.ID && rules[i].Status == DAGStatusArmed {
			return SessionDAGRule{}, fmt.Errorf("session dag rule %q: an armed rule with this id already exists", rule.ID)
		}
	}
	replaced := false
	next := make([]SessionDAGRule, 0, len(rules)+1)
	for _, r := range rules {
		if r.ID == rule.ID {
			rule.CreatedAt = r.CreatedAt
			next = append(next, rule)
			replaced = true
			continue
		}
		next = append(next, r)
	}
	if !replaced {
		rule.CreatedAt = now
		next = append(next, rule)
	}
	if err := m.store.saveLocked(next); err != nil {
		return SessionDAGRule{}, err
	}
	return rule, nil
}

// List returns every persisted rule, newest-created first.
func (m *SessionDAGManager) List() ([]SessionDAGRule, error) {
	m.store.mu.Lock()
	defer m.store.mu.Unlock()
	rules, err := m.store.loadLocked()
	if err != nil {
		return nil, err
	}
	out := make([]SessionDAGRule, 0, len(rules))
	for i := len(rules) - 1; i >= 0; i-- {
		out = append(out, rules[i])
	}
	return out, nil
}

// Cancel disarms one armed rule. Cancelling an unknown / already-terminal id
// is an error naming the current status (unlike sessionwatch watches, a DAG
// rule is long-lived and explicit — silently ignoring a cancel would hide a
// typo in the rule id).
func (m *SessionDAGManager) Cancel(ruleID string) (SessionDAGRule, error) {
	id := strings.TrimSpace(ruleID)
	m.store.mu.Lock()
	defer m.store.mu.Unlock()
	rules, err := m.store.loadLocked()
	if err != nil {
		return SessionDAGRule{}, err
	}
	for i := range rules {
		if rules[i].ID != id {
			continue
		}
		if rules[i].Status != DAGStatusArmed {
			return rules[i], fmt.Errorf("session dag rule %q is %s, only armed rules can be cancelled", id, rules[i].Status)
		}
		rules[i].Status = DAGStatusCancelled
		if err := m.store.saveLocked(rules); err != nil {
			return SessionDAGRule{}, err
		}
		return rules[i], nil
	}
	return SessionDAGRule{}, fmt.Errorf("session dag rule %q not found", id)
}

// dagOutcomeMatches reports whether a terminal outcome satisfies a rule's
// wait. "failed" waits also accept the whole failure family (error,
// timed-out, aborted) — a rule waiting for a failure wants to handle any
// failure, not just the exact word.
func dagOutcomeMatches(waitOutcome, outcome string) bool {
	switch waitOutcome {
	case DAGWaitOutcomeAny:
		return true
	case DAGWaitOutcomeDone:
		return outcome == DAGWaitOutcomeDone
	case DAGWaitOutcomeFailed:
		return dagFailureOutcomes[outcome]
	default:
		return false
	}
}

// OnSessionTerminal processes one terminal session outcome: every armed rule
// waiting on that session fires (or escalates) exactly once. Errors from the
// delivery seams are returned per rule but never stop the other rules — and a
// rule whose delivery errored stays armed so a retry is possible.
func (m *SessionDAGManager) OnSessionTerminal(ctx context.Context, sessionID, outcome, summary string) ([]SessionDAGRule, error) {
	sessionID = strings.TrimSpace(sessionID)
	if sessionID == "" {
		return nil, fmt.Errorf("session dag: sessionID is required")
	}
	outcome = strings.TrimSpace(outcome)
	if outcome == "" {
		return nil, fmt.Errorf("session dag: outcome is required")
	}
	m.store.mu.Lock()
	rules, err := m.store.loadLocked()
	if err != nil {
		m.store.mu.Unlock()
		return nil, err
	}

	// Collect the touched rules first, then act: the seams (wake / enqueue)
	// are called while holding the store lock so the check-status /
	// set-status / persist sequence is atomic per rule — the "never fires
	// twice, survives reload" contract.
	var touched []SessionDAGRule
	var firstErr error
	now := time.Now().UTC().Format(time.RFC3339)
	for i := range rules {
		rule := rules[i]
		if rule.WaitSessionID != sessionID || rule.Status != DAGStatusArmed {
			continue
		}
		failure := dagFailureOutcomes[outcome]
		// The failure guard: a rule waiting for "done" whose upstream failed
		// must NEVER wake the Hero. Escalate instead — and a rule whose
		// escalation delivery errored stays armed so a retry is possible
		// (same contract as the fire path below).
		if failure && rule.WaitOutcome == DAGWaitOutcomeDone {
			if m.enqueueFn == nil {
				if firstErr == nil {
					firstErr = fmt.Errorf("session dag: escalation for rule %s dropped: no enqueue function installed", rule.ID)
				}
				continue
			}
			err := m.enqueueFn(ctx, rules[i], SessionDAGTerminalEvent{
				SessionID: sessionID,
				Outcome:   outcome,
				Summary:   summary,
				Escalated: true,
				Risk:      hub.RiskHigh,
			})
			if err != nil {
				if firstErr == nil {
					firstErr = err
				}
				continue
			}
			rules[i].Status = DAGStatusFailedEscalated
			rules[i].FiredAt = now
			touched = append(touched, rules[i])
			continue
		}
		if !dagOutcomeMatches(rule.WaitOutcome, outcome) {
			continue
		}
		event := SessionDAGTerminalEvent{
			SessionID: sessionID,
			Outcome:   outcome,
			Summary:   summary,
			Risk:      hub.RiskMedium,
		}
		err := m.fireLocked(ctx, rule, event)
		if err != nil {
			// Delivery failed: leave the rule armed so a retry can succeed.
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		rules[i].Status = DAGStatusFired
		rules[i].FiredAt = now
		touched = append(touched, rules[i])
	}
	if len(touched) > 0 {
		if err := m.store.saveLocked(rules); err != nil {
			m.store.mu.Unlock()
			return touched, err
		}
	}
	m.store.mu.Unlock()
	return touched, firstErr
}

// fireLocked delivers one matched rule's ThenAction. It is called with the
// store mutex held (the atomic mark-fired contract) but must never persist.
func (m *SessionDAGManager) fireLocked(ctx context.Context, rule SessionDAGRule, event SessionDAGTerminalEvent) error {
	switch rule.ThenAction {
	case DAGActionHeroDispatch:
		if m.dispatcher == nil {
			return fmt.Errorf("session dag rule %q: no TriggerDispatcher configured (hero-dispatch refused)", rule.ID)
		}
		sourceEventID := fmt.Sprintf("sessiondag:%s:%s", rule.WaitSessionID, event.Outcome)
		res := &hub.ApplyResult{
			RecordID:          sourceEventID,
			SourceID:          "session-dag",
			ActionKey:         dagActionKeyPrefix + rule.ID,
			Changed:           true,
			Status:            "triggered",
			ShouldTriggerHero: true,
			HeroID:            rule.TargetHeroID,
			RecordTitle:       "Session DAG: " + rule.ID,
			RecordRev:         1,
			SourceURI:         "session:" + rule.WaitSessionID,
		}
		outcome, err := m.dispatcher.Dispatch(ctx, res, m.wakeFn)
		if err != nil {
			return err
		}
		// Triggered OR swallowed by the dispatcher's own guardrails
		// (idempotency / cooldown): the guardrail doing its job is not a
		// failure, the rule has been satisfied.
		if !outcome.Triggered && outcome.SkippedBy == "" {
			return fmt.Errorf("session dag rule %q: hero-dispatch was not triggerable", rule.ID)
		}
		return nil
	case DAGActionHubEnqueue:
		if m.enqueueFn == nil {
			return fmt.Errorf("session dag rule %q: no enqueue function installed", rule.ID)
		}
		return m.enqueueFn(ctx, rule, event)
	default:
		return fmt.Errorf("session dag rule %q: unknown action %q", rule.ID, rule.ThenAction)
	}
}
