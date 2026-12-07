// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
)

//go:embed builtin/rules.json
var builtinRulesJSON []byte

// RuleAction / RuleResult / RuleMatch / Rule mirror the declarative JSON rule
// schema from the design doc §4.6. Field names are wire-stable: users author
// these files by hand and the diagnostic pack (later pack) ships the template.
type RuleAction struct {
	Type string   `json:"type"`
	Keys []string `json:"keys,omitempty"`
}

type RuleResult struct {
	State      string      `json:"state"`
	Kind       string      `json:"kind,omitempty"`
	Confidence float64     `json:"confidence,omitempty"`
	Summary    string      `json:"summary,omitempty"`
	Action     *RuleAction `json:"action,omitempty"`
}

type RuleMatch struct {
	AllContains  []string `json:"allContains,omitempty"`
	AnyContains  []string `json:"anyContains,omitempty"`
	NoneContains []string `json:"noneContains,omitempty"`
	AnyRegex     []string `json:"anyRegex,omitempty"`
	NoneRegex    []string `json:"noneRegex,omitempty"`
	InAltScreen  *bool    `json:"inAltScreen,omitempty"`
}

type Rule struct {
	Id       string     `json:"id"`
	Provider string     `json:"provider,omitempty"`
	Priority int        `json:"priority,omitempty"`
	Disabled bool       `json:"disabled,omitempty"`
	Match    RuleMatch  `json:"match,omitempty"`
	Result   RuleResult `json:"result"`
}

type ruleFile struct {
	Version  int    `json:"version"`
	Provider string `json:"provider,omitempty"`
	Rules    []Rule `json:"rules"`
}

type fileStamp struct {
	Mod  int64
	Size int64
}

// compiledRule is an immutable, regex-compiled rule. Instances are shared
// across Evaluate calls without locks.
type compiledRule struct {
	id       string
	provider string // resolved: rule-level, else file-level; "" never happens (file default "*")
	source   string // "builtin" | "user:<filename>"
	priority int

	all    []string // lowercased contains
	any    []string
	none   []string
	anyRe  []*regexp.Regexp
	noneRe []*regexp.Regexp
	inAlt  *bool

	result RuleResult
}

func (r *compiledRule) detectorLabel() string {
	return r.source + ":" + r.id
}

type fileEntry struct {
	path     string
	stamp    fileStamp
	provider string
	rules    []Rule
	err      string
}

// RuleStore evaluates GateInputs against the built-in rules plus the user's
// hot-reloadable <config>/agent-gates/*.json rules. Refreshes are stat-based:
// unchanged files are never re-read (design doc §4.6 Layer 1).
type RuleStore struct {
	dir string

	mu       sync.Mutex
	dirMod   int64
	entries  map[string]*fileEntry // abs path -> entry
	builtin  []Rule
	builtinP string
	cached   []*compiledRule
}

// NewRuleStore creates a store over a user rule directory (may not exist yet).
// The directory is only touched on the first Evaluate/Reload.
func NewRuleStore(dir string) *RuleStore {
	return &RuleStore{dir: dir}
}

// UserRulesDir returns the directory this store reads user rules from.
func (s *RuleStore) UserRulesDir() string { return s.dir }

// Reload forces a full re-read of the user rule directory (tests, diagnostics).
func (s *RuleStore) Reload() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entries = nil
	s.dirMod = 0
	s.refreshLocked()
}

func (s *RuleStore) refreshIfChanged() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.refreshLocked()
}

// refreshLocked rebuilds the merged rule list. Stat-only when nothing changed;
// a file whose content did not change is never re-read. A file that fails to
// parse keeps its previous rules (last-good, L-0002) and records the error.
func (s *RuleStore) refreshLocked() {
	if s.builtin == nil {
		var bf ruleFile
		if err := json.Unmarshal(builtinRulesJSON, &bf); err != nil {
			// impossible: embedded JSON is test-locked; still, never panic
			bf = ruleFile{Rules: nil}
		}
		s.builtin = bf.Rules
		s.builtinP = bf.Provider
		if s.builtinP == "" {
			s.builtinP = "*"
		}
	}
	userDir := s.dir
	dirMod := int64(0)
	if st, err := os.Stat(userDir); err == nil {
		dirMod = st.ModTime().UnixNano()
	}
	if s.entries == nil {
		s.entries = map[string]*fileEntry{}
	}
	// directory add/remove is visible through the dir mtime
	if dirMod != s.dirMod {
		ents, err := os.ReadDir(userDir)
		if err != nil && !os.IsNotExist(err) {
			// unreadable dir: keep whatever we had
			return
		}
		keep := map[string]bool{}
		for _, e := range ents {
			if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
				continue
			}
			path := filepath.Join(userDir, e.Name())
			keep[path] = true
			if _, ok := s.entries[path]; !ok {
				s.entries[path] = &fileEntry{path: path}
			}
		}
		for path := range s.entries {
			if !keep[path] {
				delete(s.entries, path)
			}
		}
		s.dirMod = dirMod
	}
	// stat each known file; re-read only changed ones
	for _, entry := range s.entries {
		st, err := os.Stat(entry.path)
		if err != nil {
			if os.IsNotExist(err) {
				entry.rules = nil
				entry.err = ""
			} else {
				entry.err = fmt.Sprintf("stat: %v", err)
			}
			continue
		}
		stamp := fileStamp{Mod: st.ModTime().UnixNano(), Size: st.Size()}
		if stamp == entry.stamp && entry.err == "" {
			continue
		}
		data, err := os.ReadFile(entry.path)
		if err != nil {
			entry.err = fmt.Sprintf("read: %v", err)
			continue // keep last-good rules
		}
		var rf ruleFile
		if err := json.Unmarshal(data, &rf); err != nil {
			entry.err = fmt.Sprintf("parse: %v", err)
			continue // keep last-good rules
		}
		entry.stamp = stamp
		entry.err = ""
		entry.provider = rf.Provider
		if entry.provider == "" {
			entry.provider = "*"
		}
		entry.rules = rf.Rules
	}
	s.rebuildLocked()
}

// rebuildLocked merges builtin + user rules (user wins by id, disabled drops)
// and compiles them into the evaluation order.
func (s *RuleStore) rebuildLocked() {
	userRules := map[string]Rule{}
	// deterministic order across files: sort paths
	paths := make([]string, 0, len(s.entries))
	for path := range s.entries {
		paths = append(paths, path)
	}
	sort.Strings(paths)
	for _, path := range paths {
		entry := s.entries[path]
		for _, rule := range entry.rules {
			userRules[rule.Id] = rule
		}
	}
	var compiled []*compiledRule
	addRule := func(rule Rule, source, fileProvider string) {
		if rule.Id == "" || rule.Disabled {
			return
		}
		if source != "builtin" {
			// user rule with the same id as a builtin replaces it; that is
			// handled by dropping overridden builtins before compiling them
		}
		provider := rule.Provider
		if provider == "" {
			provider = fileProvider
		}
		if provider == "" {
			provider = "*"
		}
		cr := &compiledRule{
			id:       rule.Id,
			provider: provider,
			source:   source,
			priority: rule.Priority,
			inAlt:    rule.Match.InAltScreen,
			result:   rule.Result,
		}
		for _, p := range rule.Match.AllContains {
			cr.all = append(cr.all, strings.ToLower(p))
		}
		for _, p := range rule.Match.AnyContains {
			cr.any = append(cr.any, strings.ToLower(p))
		}
		for _, p := range rule.Match.NoneContains {
			cr.none = append(cr.none, strings.ToLower(p))
		}
		badRegex := false
		for _, p := range rule.Match.AnyRegex {
			re, err := regexp.Compile(p)
			if err != nil {
				badRegex = true
				break
			}
			cr.anyRe = append(cr.anyRe, re)
		}
		for _, p := range rule.Match.NoneRegex {
			re, err := regexp.Compile(p)
			if err != nil {
				badRegex = true
				break
			}
			cr.noneRe = append(cr.noneRe, re)
		}
		if badRegex {
			return // skip rule entirely; the builtins are test-locked, user rules with bad regex are dropped
		}
		compiled = append(compiled, cr)
	}
	for _, rule := range s.builtin {
		if _, overridden := userRules[rule.Id]; overridden {
			continue
		}
		addRule(rule, "builtin", s.builtinP)
	}
	for _, path := range paths {
		entry := s.entries[path]
		_, file := filepath.Split(path)
		for _, rule := range entry.rules {
			addRule(rule, "user:"+file, entry.provider)
		}
	}
	sort.SliceStable(compiled, func(i, j int) bool {
		if compiled[i].priority != compiled[j].priority {
			return compiled[i].priority > compiled[j].priority
		}
		return compiled[i].id < compiled[j].id
	})
	s.cached = compiled
}

// Evaluate runs the rule pipeline over the input. First non-unknown match wins
// (priority descending); unknown matches are recorded in the trace and do not
// short-circuit. No match => unknown/ask_user.
func (s *RuleStore) Evaluate(in GateInput) GateDecision {
	s.refreshIfChanged()
	s.mu.Lock()
	rules := make([]*compiledRule, len(s.cached))
	copy(rules, s.cached)
	s.mu.Unlock()

	d := GateDecision{
		State:  StateUnknown,
		Kind:   KindUnknown,
		Action: &Action{Type: ActionAskUser},
	}
	text := strings.Join(in.ScreenLines, "\n")
	for _, r := range rules {
		if !providerMatches(r.provider, in.Provider) {
			continue
		}
		if !r.matches(&in, text) {
			continue
		}
		d.Trace = append(d.Trace, TraceEntry{
			Detector: r.detectorLabel(),
			State:    r.result.State,
			Kind:     r.result.Kind,
			Matched:  true,
		})
		if r.result.State == StateUnknown || r.result.State == "" {
			continue
		}
		d.State = r.result.State
		d.Kind = r.result.Kind
		d.Confidence = r.result.Confidence
		d.Summary = r.result.Summary
		d.Detector = r.detectorLabel()
		if r.result.Action != nil {
			d.Action = &Action{
				Type: r.result.Action.Type,
				Keys: append([]string(nil), r.result.Action.Keys...),
			}
		} else {
			d.Action = &Action{Type: ActionAskUser}
		}
		return d
	}
	return d
}

func providerMatches(ruleProvider, inputProvider string) bool {
	if ruleProvider == "" || ruleProvider == "*" {
		return true
	}
	return strings.EqualFold(ruleProvider, inputProvider)
}

func (r *compiledRule) matches(in *GateInput, text string) bool {
	lower := strings.ToLower(text)
	for _, p := range r.all {
		if !strings.Contains(lower, p) {
			return false
		}
	}
	if len(r.any) > 0 {
		hit := false
		for _, p := range r.any {
			if strings.Contains(lower, p) {
				hit = true
				break
			}
		}
		if !hit {
			return false
		}
	}
	for _, p := range r.none {
		if strings.Contains(lower, p) {
			return false
		}
	}
	if len(r.anyRe) > 0 {
		hit := false
		for _, re := range r.anyRe {
			if re.MatchString(text) {
				hit = true
				break
			}
		}
		if !hit {
			return false
		}
	}
	for _, re := range r.noneRe {
		if re.MatchString(text) {
			return false
		}
	}
	if r.inAlt != nil && *r.inAlt != in.InAltScreen {
		return false
	}
	return true
}
