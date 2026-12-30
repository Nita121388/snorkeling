// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
)

// LoopSourceConfig configures one federated mount of a repository's loop/ data
// directory (items/*.md + gates credentials + LEDGER-*.jsonl).
type LoopSourceConfig struct {
	ID          string
	Name        string
	Project     string
	RepoRoot    string
	LoopBin     string
	DefaultHero string
}

// LoopAdapter federates <RepoRoot>/loop/ into Hub records for the approval deck
// and engineering views. Reads are direct; writebacks MUST go through the loop
// engine CLI via LoopRunner — this adapter NEVER edits gates.json or
// LEDGER-*.jsonl directly (single-writer contract).
type LoopAdapter struct {
	cfg     LoopSourceConfig
	trellis *TrellisAdapter
	runner  LoopRunner

	cacheMu       sync.Mutex
	cachedSig     string
	cachedRecords []Record
	cacheValid    bool
}

// NewLoopAdapter builds a federated Loop adapter. A nil trellis auto-creates a
// read-only TrellisAdapter rooted at cfg.RepoRoot; a nil runner uses the
// subprocess ExecLoopRunner.
func NewLoopAdapter(cfg LoopSourceConfig, trellis *TrellisAdapter, runner LoopRunner) *LoopAdapter {
	if trellis == nil {
		trellis = NewTrellisAdapter(TrellisSourceConfig{
			ID:       cfg.ID + "-trellis",
			Project:  cfg.Project,
			RepoRoot: cfg.RepoRoot,
		})
	}
	if runner == nil {
		runner = NewExecLoopRunner(cfg.LoopBin)
	}
	return &LoopAdapter{cfg: cfg, trellis: trellis, runner: runner}
}

func (a *LoopAdapter) loopDir() string {
	return filepath.Join(a.cfg.RepoRoot, "loop")
}

func (a *LoopAdapter) Spec() SourceSpec {
	short := a.loopDir()
	if a.cfg.Project != "" {
		short = a.cfg.Project + "/loop"
	}
	name := a.cfg.Name
	if name == "" {
		name = short
	}
	return SourceSpec{
		ID:        a.cfg.ID,
		Name:      name,
		Short:     short,
		Kind:      SourceKindProjectFile,
		Ownership: OwnershipExternal,
		Project:   a.cfg.Project,
		Path:      a.loopDir(),
		Parser:    "loop-v2 (touch auto-map)",
		Writeback: "loop CLI single-writer with hash check",
	}
}

func (a *LoopAdapter) invalidateCache() {
	a.cacheMu.Lock()
	a.cacheValid = false
	a.cachedRecords = nil
	a.cacheMu.Unlock()
}

func cloneLoopRecords(src []Record) []Record {
	out := cloneRecords(src)
	for i := range out {
		if len(out[i].Actions) > 0 {
			out[i].Actions = append([]ActionDef(nil), out[i].Actions...)
		}
		if e := out[i].Engineering; e != nil {
			cp := *e
			if len(e.Gates) > 0 {
				cp.Gates = make(map[string]string, len(e.Gates))
				for k, v := range e.Gates {
					cp.Gates[k] = v
				}
			}
			if len(e.Options) > 0 {
				cp.Options = append([]string(nil), e.Options...)
			}
			if len(e.Touch) > 0 {
				cp.Touch = append([]string(nil), e.Touch...)
			}
			if len(e.MatchedSpecs) > 0 {
				cp.MatchedSpecs = append([]string(nil), e.MatchedSpecs...)
			}
			out[i].Engineering = &cp
		}
	}
	return out
}

func (a *LoopAdapter) List(ctx context.Context) ([]Record, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	loopDir := a.loopDir()
	if _, err := os.Stat(loopDir); err != nil {
		if os.IsNotExist(err) {
			a.invalidateCache()
			return nil, nil // graceful degrade: source not yet initialized
		}
		return nil, err
	}
	sig, err := a.computeSignature()
	if err != nil {
		return nil, err
	}
	a.cacheMu.Lock()
	if a.cacheValid && a.cachedSig == sig {
		cached := cloneLoopRecords(a.cachedRecords)
		a.cacheMu.Unlock()
		return cached, nil
	}
	a.cacheMu.Unlock()

	recs, err := a.scan(ctx, loopDir)
	if err != nil {
		return nil, err
	}
	a.cacheMu.Lock()
	a.cachedSig = sig
	a.cachedRecords = cloneLoopRecords(recs)
	a.cacheValid = true
	a.cacheMu.Unlock()
	return recs, nil
}

func (a *LoopAdapter) computeSignature() (string, error) {
	loopDir := a.loopDir()
	var parts []string
	addFile := func(p, label string) error {
		fi, err := os.Stat(p)
		if err != nil {
			if os.IsNotExist(err) {
				return nil
			}
			return err
		}
		if fi.IsDir() {
			return nil
		}
		parts = append(parts, fmt.Sprintf("%s|%d|%d", label, fi.ModTime().UnixNano(), fi.Size()))
		return nil
	}
	addDir := func(dir, label string, accept func(name string) bool) error {
		entries, err := os.ReadDir(dir)
		if err != nil {
			if os.IsNotExist(err) {
				return nil
			}
			return err
		}
		for _, de := range entries {
			if de.IsDir() {
				continue
			}
			if accept != nil && !accept(de.Name()) {
				continue
			}
			if err := addFile(filepath.Join(dir, de.Name()), label+"/"+de.Name()); err != nil {
				return err
			}
		}
		return nil
	}
	mdOnly := func(name string) bool { return strings.HasSuffix(strings.ToLower(name), ".md") }
	jsonOnly := func(name string) bool { return strings.HasSuffix(strings.ToLower(name), ".json") }
	ledgerOnly := func(name string) bool {
		return strings.HasPrefix(name, "LEDGER-") && strings.HasSuffix(name, ".jsonl")
	}

	if err := addFile(filepath.Join(loopDir, "gates.json"), "gates.json"); err != nil {
		return "", err
	}
	if err := addFile(filepath.Join(loopDir, ".gates.last-good.json"), ".gates.last-good.json"); err != nil {
		return "", err
	}
	if err := addDir(filepath.Join(loopDir, "items"), "items", mdOnly); err != nil {
		return "", err
	}
	if err := addDir(filepath.Join(loopDir, "gates"), "gates", jsonOnly); err != nil {
		return "", err
	}
	if err := addDir(loopDir, "loop", ledgerOnly); err != nil {
		return "", err
	}
	if err := addFile(filepath.Join(loopDir, "map", "subsystems.json"), "map/subsystems.json"); err != nil {
		return "", err
	}
	if err := addDir(filepath.Join(loopDir, "map", "features"), "map/features", mdOnly); err != nil {
		return "", err
	}
	tDir := filepath.Join(a.cfg.RepoRoot, ".trellis")
	if fi, err := os.Stat(tDir); err == nil && fi.IsDir() {
		tsig, err := computeDirSignature(tDir)
		if err != nil {
			return "", err
		}
		parts = append(parts, "trellis|"+tsig)
	}
	sort.Strings(parts)
	return ComputeTextHash(strings.Join(parts, "\n")), nil
}

func (a *LoopAdapter) scan(ctx context.Context, loopDir string) ([]Record, error) {
	items, err := loadLoopItems(loopDir)
	if err != nil {
		return nil, err
	}
	gates, err := loadLoopGates(loopDir)
	if err != nil {
		return nil, err
	}
	states, err := loadLoopStates(loopDir)
	if err != nil {
		return nil, err
	}
	trellisIdx, err := a.trellis.Index(ctx)
	if err != nil {
		return nil, err
	}
	if trellisIdx == nil {
		trellisIdx = &TrellisIndex{Tasks: map[string]TrellisTaskEntry{}}
	}
	repoRules, err := LoadSubsystemRules(a.cfg.RepoRoot)
	if err != nil {
		return nil, err
	}
	featureModules := loadFeatureModules(a.cfg.RepoRoot)
	specRules := trellisIdx.SubsystemRules()

	out := make([]Record, 0, len(items))
	for _, item := range items {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		st := states[item.ID]
		if st == nil {
			st = &loopRunState{RunState: "idle"}
		}
		runState := st.RunState
		if runState == "" {
			runState = "idle"
		}
		if runState == "dropped" {
			continue // terminal dropped items are not part of the work surface
		}

		prdHashNow := ""
		if task, ok := trellisIdx.Tasks[item.Task]; ok {
			prdHashNow = task.PrdHash
		}
		gateState, gateMap, prdDrift := deriveLoopGates(item, gates[item.ID], prdHashNow)
		sub := MapTouchToSubsystem(item.Feature, featureModules, item.Touch, repoRules, specRules)
		matchedSpecs := trellisIdx.MatchSpecsForTouch(item.Touch)

		heroID := strings.TrimSpace(item.Hero)
		if heroID == "" {
			heroID = strings.TrimSpace(a.cfg.DefaultHero)
		}

		ask := ""
		var options []string
		if st.HasAsk && !st.AskAnswered {
			ask = st.Ask
			options = append([]string(nil), st.Options...)
		}

		recType, status, risk, actions := projectLoopRecord(item, runState, st.ParkReason, gateState, prdDrift)

		eng := &EngineeringMeta{
			ItemID:        item.ID,
			ItemType:      item.Type,
			Priority:      item.Priority,
			Severity:      item.Severity,
			Subsystem:     sub.Subsystem,
			MappedBy:      sub.MappedBy,
			GateState:     gateState,
			RunState:      runState,
			ParkReason:    st.ParkReason,
			Gates:         gateMap,
			Ask:           ask,
			Options:       options,
			Touch:         append([]string(nil), item.Touch...),
			TrellisTask:   item.Task,
			MatchedSpecs:  matchedSpecs,
			ProveEvidence: st.Evidence,
			PrdDrift:      prdDrift,
		}
		gatesJSON, _ := json.Marshal(gateMap)
		lineHash := ComputeTextHash(item.Raw + "\n" + string(gatesJSON) + "\n" + st.LastLine)
		rev := int64(st.Events)
		if rev < 1 {
			rev = 1
		}
		title := item.Title
		if title == "" {
			title = item.ID
		}
		rec := Record{
			ID:          fmt.Sprintf("%s:item:%s", a.cfg.ID, item.ID),
			Title:       title,
			Type:        recType,
			SourceID:    a.cfg.ID,
			Project:     a.cfg.Project,
			HeroID:      heroID,
			Status:      status,
			Risk:        risk,
			SourceURI:   filepath.ToSlash(item.Path),
			LineHash:    lineHash,
			Rev:         rev,
			Summary:     item.Summary,
			Tags:        loopRecordTags(item),
			UpdatedAt:   st.LastTs,
			Actions:     actions,
			Engineering: eng,
		}
		out = append(out, rec)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

func loopRecordTags(item loopItemMeta) []string {
	var tags []string
	if item.Type != "" {
		tags = append(tags, item.Type)
	}
	if item.Feature != "" {
		tags = append(tags, item.Feature)
	}
	if len(tags) == 0 {
		return nil
	}
	return tags
}

// ---------------------------------------------------------------------------
// loop data model + parsers
// ---------------------------------------------------------------------------

type loopItemMeta struct {
	ID        string
	Title     string
	Type      string
	Priority  string
	Severity  string
	Status    string
	Task      string
	Feature   string
	Hero      string
	CreatedAt string
	Touch     []string
	Summary   string
	Raw       string
	Path      string
}

type loopGateCred struct {
	At         string `json:"at"`
	By         string `json:"by"`
	Verdict    string `json:"verdict"`
	PrdHash    string `json:"prdHash"`
	PlanHash   string `json:"planHash"`
	RubricHash string `json:"rubricHash"`
	RedProof   string `json:"redProof"`
	Ref        string `json:"ref"`
	Ok         *bool  `json:"ok"`
	ExecutedAt string `json:"executedAt"`
}

type loopLedgerEvent struct {
	Ts       string   `json:"ts"`
	ID       string   `json:"id"`
	Task     string   `json:"task"`
	Action   string   `json:"action"`
	From     *string  `json:"from"`
	To       *string  `json:"to"`
	Verdict  *string  `json:"verdict"`
	Evidence *string  `json:"evidence"`
	Commit   *string  `json:"commit"`
	Ask      *string  `json:"ask"`
	Options  []string `json:"options"`
}

type loopRunState struct {
	RunState    string
	ParkReason  string
	LastTs      string
	Evidence    string
	Events      int
	LastLine    string
	HasAsk      bool
	Ask         string
	Options     []string
	AskAnswered bool
}

func loadLoopItems(loopDir string) ([]loopItemMeta, error) {
	itemsDir := filepath.Join(loopDir, "items")
	entries, err := os.ReadDir(itemsDir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	var out []loopItemMeta
	for _, de := range entries {
		if de.IsDir() || !strings.HasSuffix(strings.ToLower(de.Name()), ".md") {
			continue
		}
		p := filepath.Join(itemsDir, de.Name())
		raw, err := os.ReadFile(p)
		if err != nil {
			return nil, err
		}
		it, ok := parseLoopItem(string(raw))
		if !ok {
			continue // not a loop item frontmatter document (e.g. README.md)
		}
		if it.ID == "" {
			it.ID = strings.TrimSuffix(de.Name(), filepath.Ext(de.Name()))
		}
		it.Path = p
		out = append(out, it)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

func isLoopItemMarkdown(norm string) (fm, body string, ok bool) {
	if !strings.HasPrefix(norm, "---\n") {
		return "", "", false
	}
	rest := norm[4:]
	end := strings.Index(rest, "\n---")
	if end < 0 {
		return "", "", false
	}
	fm = rest[:end]
	after := rest[end+4:]
	after = strings.TrimPrefix(after, "\n")
	return fm, after, true
}

func parseLoopItem(raw string) (loopItemMeta, bool) {
	norm := strings.ReplaceAll(raw, "\r\n", "\n")
	fm, body, ok := isLoopItemMarkdown(norm)
	if !ok {
		return loopItemMeta{}, false
	}
	meta := loopItemMeta{Raw: raw}
	fields := map[string]string{}
	inTouchBlock := false
	for _, line := range strings.Split(fm, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		if inTouchBlock {
			if strings.HasPrefix(trimmed, "- ") {
				v := unquoteFrontmatter(strings.TrimSpace(strings.TrimPrefix(trimmed, "- ")))
				if v != "" {
					meta.Touch = append(meta.Touch, NormalizeRepoPath(v))
				}
				continue
			}
			inTouchBlock = false
		}
		idx := strings.Index(trimmed, ":")
		if idx <= 0 {
			continue
		}
		key := strings.TrimSpace(trimmed[:idx])
		val := strings.TrimSpace(trimmed[idx+1:])
		if key == "touch" {
			if val == "" {
				inTouchBlock = true
				continue
			}
			if strings.HasPrefix(val, "[") && strings.HasSuffix(val, "]") {
				inner := strings.TrimSpace(val[1 : len(val)-1])
				for _, part := range splitInlineYAMLList(inner) {
					v := unquoteFrontmatter(part)
					if v != "" {
						meta.Touch = append(meta.Touch, NormalizeRepoPath(v))
					}
				}
			} else {
				v := unquoteFrontmatter(val)
				if v != "" {
					meta.Touch = append(meta.Touch, NormalizeRepoPath(v))
				}
			}
			continue
		}
		fields[key] = unquoteFrontmatter(val)
	}
	meta.ID = fields["id"]
	if meta.ID == "" {
		return loopItemMeta{}, false
	}
	meta.Title = fields["title"]
	meta.Type = fields["type"]
	meta.Priority = fields["priority"]
	meta.Severity = fields["severity"]
	meta.Status = fields["status"]
	meta.Task = fields["task"]
	meta.Feature = fields["feature"]
	meta.Hero = fields["hero"]
	meta.CreatedAt = fields["createdAt"]
	meta.Summary = extractBackgroundSummary(body)
	return meta, true
}

func unquoteFrontmatter(s string) string {
	s = strings.TrimSpace(s)
	if len(s) >= 2 {
		if s[0] == '"' && s[len(s)-1] == '"' {
			s = s[1 : len(s)-1]
			s = strings.ReplaceAll(s, `\"`, `"`)
			s = strings.ReplaceAll(s, `\\`, `\`)
			return s
		}
		if s[0] == '\'' && s[len(s)-1] == '\'' {
			return strings.ReplaceAll(s[1:len(s)-1], `''`, `'`)
		}
	}
	return s
}

// splitInlineYAMLList splits a comma-separated inline YAML list, respecting
// single/double quoted segments so paths or titles with commas survive.
func splitInlineYAMLList(s string) []string {
	var out []string
	var cur strings.Builder
	var quote rune
	escaped := false
	for _, r := range s {
		switch {
		case escaped:
			cur.WriteRune(r)
			escaped = false
		case r == '\\' && quote == '"':
			cur.WriteRune(r)
			escaped = true
		case quote != 0:
			cur.WriteRune(r)
			if r == quote {
				quote = 0
			}
		case r == '"' || r == '\'':
			quote = r
			cur.WriteRune(r)
		case r == ',':
			out = append(out, strings.TrimSpace(cur.String()))
			cur.Reset()
		default:
			cur.WriteRune(r)
		}
	}
	if remaining := strings.TrimSpace(cur.String()); remaining != "" {
		out = append(out, remaining)
	}
	return out
}

func extractBackgroundSummary(body string) string {
	lines := strings.Split(body, "\n")
	inBg := false
	var para []string
	for _, line := range lines {
		t := strings.TrimSpace(line)
		if strings.HasPrefix(t, "## ") || strings.HasPrefix(t, "# ") {
			if inBg {
				break
			}
			if strings.HasPrefix(t, "## 背景") {
				inBg = true
			}
			continue
		}
		if !inBg {
			continue
		}
		if t == "" {
			if len(para) > 0 {
				break
			}
			continue
		}
		para = append(para, t)
	}
	return strings.Join(para, " ")
}

func parseSimpleFrontmatter(raw string) map[string]string {
	norm := strings.ReplaceAll(raw, "\r\n", "\n")
	fm, _, ok := isLoopItemMarkdown(norm)
	if !ok {
		return nil
	}
	out := map[string]string{}
	for _, line := range strings.Split(fm, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") || strings.HasPrefix(trimmed, "- ") {
			continue
		}
		idx := strings.Index(trimmed, ":")
		if idx <= 0 {
			continue
		}
		key := strings.TrimSpace(trimmed[:idx])
		val := strings.TrimSpace(trimmed[idx+1:])
		out[key] = unquoteFrontmatter(val)
	}
	return out
}

func loadFeatureModules(repoRoot string) map[string]string {
	dir := filepath.Join(repoRoot, "loop", "map", "features")
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	out := map[string]string{}
	for _, de := range entries {
		if de.IsDir() || !strings.HasSuffix(strings.ToLower(de.Name()), ".md") {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(dir, de.Name()))
		if err != nil {
			continue
		}
		fields := parseSimpleFrontmatter(string(raw))
		id := strings.TrimSpace(fields["id"])
		mod := strings.TrimSpace(fields["module"])
		if id != "" && mod != "" {
			out[id] = mod
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func parseLegacyGatesJSON(raw []byte) (map[string]map[string]loopGateCred, error) {
	var doc struct {
		Gates map[string]map[string]loopGateCred `json:"gates"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, err
	}
	if doc.Gates == nil {
		doc.Gates = map[string]map[string]loopGateCred{}
	}
	return doc.Gates, nil
}

// loadLoopGates reads gate credentials. Modern layout (loop/gates/<id>.json,
// one file per item) is preferred when the gates/ directory exists; the legacy
// single-file loop/gates.json stays readable with the L-0002 last-good fallback:
// corrupt gates.json MUST fall back to .gates.last-good.json, and If neither
// parses it returns an error — never silently treat corrupt JSON as empty.
func loadLoopGates(loopDir string) (map[string]map[string]loopGateCred, error) {
	gatesDir := filepath.Join(loopDir, "gates")
	if fi, err := os.Stat(gatesDir); err == nil && fi.IsDir() {
		gates := map[string]map[string]loopGateCred{}
		entries, rerr := os.ReadDir(gatesDir)
		if rerr != nil {
			return nil, rerr
		}
		for _, de := range entries {
			if de.IsDir() {
				continue
			}
			name := de.Name()
			if !strings.HasSuffix(name, ".json") || name == "_meta.json" {
				continue
			}
			id := strings.TrimSuffix(name, ".json")
			raw, rerr := os.ReadFile(filepath.Join(gatesDir, name))
			if rerr != nil {
				return nil, rerr
			}
			var creds map[string]loopGateCred
			if uerr := json.Unmarshal(raw, &creds); uerr != nil {
				// Single corrupt credential file only drops that item's gates
				// (same tolerance as the engine's loadStoreDetailed corrupt[]);
				// the rest of the store keeps working.
				continue
			}
			gates[id] = creds
		}
		return gates, nil
	}

	gatesFile := filepath.Join(loopDir, "gates.json")
	raw, err := os.ReadFile(gatesFile)
	if err != nil {
		if os.IsNotExist(err) {
			return map[string]map[string]loopGateCred{}, nil
		}
		return nil, err
	}
	gates, perr := parseLegacyGatesJSON(raw)
	if perr == nil {
		return gates, nil
	}
	lastGoodPath := filepath.Join(loopDir, ".gates.last-good.json")
	lgRaw, lgErr := os.ReadFile(lastGoodPath)
	if lgErr != nil {
		return nil, fmt.Errorf("L-0002: gates.json parse failed (%v) and no usable .gates.last-good.json fallback: %v", perr, lgErr)
	}
	gates, lgPerr := parseLegacyGatesJSON(lgRaw)
	if lgPerr != nil {
		return nil, fmt.Errorf("L-0002: gates.json parse failed (%v) and .gates.last-good.json fallback also failed (%v)", perr, lgPerr)
	}
	return gates, nil
}

func loadLoopStates(loopDir string) (map[string]*loopRunState, error) {
	entries, err := os.ReadDir(loopDir)
	if err != nil {
		if os.IsNotExist(err) {
			return map[string]*loopRunState{}, nil
		}
		return nil, err
	}
	var ledgerFiles []string
	for _, de := range entries {
		if de.IsDir() {
			continue
		}
		name := de.Name()
		if strings.HasPrefix(name, "LEDGER-") && strings.HasSuffix(name, ".jsonl") {
			ledgerFiles = append(ledgerFiles, name)
		}
	}
	sort.Strings(ledgerFiles)

	states := map[string]*loopRunState{}
	for _, name := range ledgerFiles {
		raw, rerr := os.ReadFile(filepath.Join(loopDir, name))
		if rerr != nil {
			return nil, rerr
		}
		for _, line := range strings.Split(string(raw), "\n") {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" {
				continue
			}
			var ev loopLedgerEvent
			if uerr := json.Unmarshal([]byte(trimmed), &ev); uerr != nil {
				continue // bad ledger line is skipped, matching the engine's tolerant reader
			}
			id := strings.TrimSpace(ev.ID)
			if id == "" {
				continue
			}
			st := states[id]
			if st == nil {
				st = &loopRunState{RunState: "idle"}
				states[id] = st
			}
			st.LastLine = trimmed

			// Structured ask tracking (mirrors loop/lib/notes.mjs pendingAsk).
			if ev.Ask != nil && strings.TrimSpace(*ev.Ask) != "" {
				st.HasAsk = true
				st.Ask = strings.TrimSpace(*ev.Ask)
				st.Options = append([]string(nil), ev.Options...)
				st.AskAnswered = false
			} else if ev.Action == "note" && ev.Evidence != nil && *ev.Evidence == "decide" && st.HasAsk {
				st.AskAnswered = true
			}

			// State folding (mirrors loop/lib/derive.mjs deriveRunStates).
			if ev.From == nil && ev.To == nil {
				continue
			}
			st.Events++
			if ev.Ts != "" {
				st.LastTs = ev.Ts
			}
			if ev.Evidence != nil && *ev.Evidence != "" {
				st.Evidence = *ev.Evidence
			}
			if ev.To != nil && *ev.To != "" {
				st.RunState = *ev.To
			}
			if ev.Action == "park" {
				if ev.Verdict != nil && *ev.Verdict != "" {
					st.ParkReason = *ev.Verdict
				} else {
					st.ParkReason = "unspecified"
				}
			} else if st.RunState != "parked" {
				st.ParkReason = ""
			}
		}
	}
	return states, nil
}

// ---------------------------------------------------------------------------
// gate chain evaluation (mirrors loop/lib/gates.mjs)
// ---------------------------------------------------------------------------

var loopGateMatrix = map[string][]string{
	"bug":         {"g2", "g7"},
	"fix-small":   {"g2", "g7"},
	"docs":        {"g5", "g7"},
	"chore":       {"g5", "g7"},
	"question":    {"g5", "g7"},
	"feature":     {"g1", "g2", "g5", "g7"},
	"redesign":    {"g1", "g2", "g3", "g4", "g5", "g7"},
	"new-surface": {"g1", "g2", "g3", "g4", "g5", "g7"},
	"arch":        {"g1", "g2", "g5", "g6", "g7"},
}

var (
	loopGateOrder      = []string{"g1", "g2", "g3", "g4", "g5", "g6", "g7"}
	loopPreAcceptGates = []string{"g1", "g2", "g3", "g4", "g5", "g6"}
	loopHumanGates     = map[string]bool{"g1": true, "g3": true, "g4": true, "g6": true}
	loopBlockingGates  = map[string]bool{"g1": true, "g3": true, "g4": true, "g6": true}
)

func loopRequiredGates(itemType string) []string {
	if g, ok := loopGateMatrix[itemType]; ok {
		return g
	}
	return loopGateMatrix["fix-small"]
}

func loopGateRequired(required []string, gate string) bool {
	for _, g := range required {
		if g == gate {
			return true
		}
	}
	return false
}

func loopCheckGate(gate string, cred loopGateCred, hasCred bool, prdHashNow string) (ok bool, drift bool) {
	if !hasCred {
		return false, false
	}
	switch gate {
	case "g1":
		if cred.Verdict != "confirmed" {
			return false, false
		}
		if cred.PrdHash != "" && prdHashNow != "" && cred.PrdHash != prdHashNow {
			return false, true
		}
		return true, false
	case "g2":
		p := strings.TrimSpace(cred.RedProof)
		return p != "" && p != "PENDING", false
	case "g3":
		return cred.Verdict == "confirmed" && strings.TrimSpace(cred.Ref) != "", false
	case "g4":
		return cred.Verdict == "confirmed", false
	case "g5":
		return cred.Ok != nil && *cred.Ok && strings.TrimSpace(cred.ExecutedAt) != "", false
	case "g6":
		return cred.Verdict == "confirmed", false
	case "g7":
		return cred.Verdict == "confirmed", false
	}
	return false, false
}

func deriveLoopGates(item loopItemMeta, creds map[string]loopGateCred, prdHashNow string) (gateState string, gates map[string]string, prdDrift bool) {
	required := loopRequiredGates(item.Type)
	gates = make(map[string]string, len(loopGateOrder))
	for _, g := range loopGateOrder {
		if !loopGateRequired(required, g) {
			gates[g] = "na"
			continue
		}
		cred, has := creds[g]
		ok, drift := loopCheckGate(g, cred, has, prdHashNow)
		switch {
		case drift:
			gates[g] = "drift"
		case ok:
			gates[g] = "pass"
		case loopHumanGates[g] || g == "g7":
			gates[g] = "human"
		default:
			gates[g] = "auto"
		}
	}
	gateState = "clear"
	for _, g := range loopPreAcceptGates {
		if !loopGateRequired(required, g) {
			continue
		}
		cred, has := creds[g]
		ok, _ := loopCheckGate(g, cred, has, prdHashNow)
		if !ok {
			gateState = "blocked:" + g
			break
		}
	}
	// Drift rule (L-0001): a signed g1 whose prdHash differs from the Trellis
	// task's current prd.md hash always blocks at g1 and surfaces as drift.
	if cred, has := creds["g1"]; has && cred.PrdHash != "" && prdHashNow != "" && cred.PrdHash != prdHashNow {
		prdDrift = true
		gates["g1"] = "drift"
		gateState = "blocked:g1"
	}
	return gateState, gates, prdDrift
}

// ---------------------------------------------------------------------------
// projection to Hub records
// ---------------------------------------------------------------------------

func projectLoopRecord(item loopItemMeta, runState, parkReason, gateState string, prdDrift bool) (recType, status, risk string, actions []ActionDef) {
	if runState == "accepted" || runState == "released" {
		return TypeWorkItem, StatusDone, "", nil
	}
	blockedGate := strings.TrimPrefix(gateState, "blocked:")
	isHumanBlocked := strings.HasPrefix(gateState, "blocked:") && loopBlockingGates[blockedGate]
	if prdDrift || isHumanBlocked {
		if blockedGate == "" || !loopBlockingGates[blockedGate] {
			blockedGate = "g1"
		}
		return TypeGate, StatusPending, RiskMedium, []ActionDef{
			{Key: "authorize", Label: "Authorize " + strings.ToUpper(blockedGate), Primary: true, NextStatus: StatusDone, TriggersHero: true},
			{Key: "reject", Label: "Reject", Danger: true, NextStatus: StatusRejected},
		}
	}
	if runState == "parked" && parkReason == "human-wall" {
		risk = RiskMedium
		if item.Severity == "S0" || item.Severity == "S1" {
			risk = RiskHigh
		}
		return TypeProposal, StatusPending, risk, []ActionDef{
			{Key: "decide", Label: "Decide", Primary: true, NextStatus: StatusDone, TriggersHero: true},
			{Key: "reject", Label: "Reject", Danger: true, NextStatus: StatusRejected},
		}
	}
	if runState == "green" {
		return TypeApproval, StatusPending, RiskLow, ActionsFor(Record{Type: TypeApproval, Status: StatusPending})
	}
	status = StatusUnread
	if runState == "running" || runState == "committed" {
		status = StatusDoing
	}
	return TypeWorkItem, status, "", nil
}

// ---------------------------------------------------------------------------
// single-writer CLI writeback
// ---------------------------------------------------------------------------

// parseAcceptG7EditText extracts the required loop CLI --score (1..5) and
// optional --solution code from Hub's editText field.
// Accepted forms: "" (defaults to 5), "4", "4 fixed", "score=4 solution=fixed",
// or "<solution>" (defaults score to 5).
func parseAcceptG7EditText(raw string) (int, string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 5, "", nil
	}
	if n, err := strconv.Atoi(trimmed); err == nil {
		if n < 1 || n > 5 {
			return 0, "", fmt.Errorf("%w: accept_g7 score %d must be in 1..5", ErrInvalidAction, n)
		}
		return n, "", nil
	}
	score := 5
	solution := ""
	tokens := strings.Fields(trimmed)
	for i, tok := range tokens {
		if strings.HasPrefix(tok, "score=") {
			val := strings.TrimPrefix(tok, "score=")
			n, err := strconv.Atoi(val)
			if err != nil || n < 1 || n > 5 {
				return 0, "", fmt.Errorf("%w: accept_g7 score %q must be in 1..5", ErrInvalidAction, val)
			}
			score = n
			continue
		}
		if strings.HasPrefix(tok, "solution=") {
			solution = strings.TrimPrefix(tok, "solution=")
			continue
		}
		if i == 0 {
			if n, err := strconv.Atoi(tok); err == nil {
				if n < 1 || n > 5 {
					return 0, "", fmt.Errorf("%w: accept_g7 score %d must be in 1..5", ErrInvalidAction, n)
				}
				score = n
				continue
			}
		}
		// N-1231-hub-acceptg7-solution-truncation：裸 token 全部收进 solution（多词修复说明
		// 属合法输入——12-26 补 score 解析时曾只收第一个 token，其余词静默丢弃）。
		solution = strings.TrimSpace(solution + " " + tok)
	}
	return score, strings.TrimSpace(solution), nil
}

func buildLoopCLIArgs(actionKey, itemID, gateState string, options []string, actor, editText string) ([]string, string, error) {
	switch actionKey {
	case "authorize":
		gate := strings.TrimPrefix(gateState, "blocked:")
		if gate == gateState || !loopBlockingGates[gate] {
			return nil, "", fmt.Errorf("%w: no blocking human gate to authorize (gateState=%q)", ErrInvalidAction, gateState)
		}
		return []string{"queue", "gate", "--id", itemID, "--gate", gate, "--by", actor}, StatusDone, nil
	case "decide":
		pick := strings.TrimSpace(editText)
		if pick == "" {
			pick = "1"
		}
		n, err := strconv.Atoi(pick)
		if err != nil || n < 1 {
			return nil, "", fmt.Errorf("%w: decide pick %q must be a positive integer option index", ErrInvalidAction, pick)
		}
		if len(options) > 0 && n > len(options) {
			return nil, "", fmt.Errorf("%w: decide pick %d is out of range 1..%d", ErrInvalidAction, n, len(options))
		}
		return []string{"queue", "decide", "--id", itemID, "--pick", strconv.Itoa(n), "--by", actor}, StatusDone, nil
	case "accept_g7":
		score, sol, err := parseAcceptG7EditText(editText)
		if err != nil {
			return nil, "", err
		}
		args := []string{"queue", "accept", "--id", itemID, "--score", strconv.Itoa(score), "--by", actor}
		if sol != "" {
			args = append(args, "--solution", sol)
		}
		return args, StatusDone, nil
	case "reject_g7":
		reason := strings.TrimSpace(editText)
		if reason == "" {
			reason = "hub-reject"
		}
		return []string{"ledger", "add", "--id", itemID, "--action", "note", "--to", "running", "--verdict", reason}, StatusRejected, nil
	case "reject":
		reason := strings.TrimSpace(editText)
		if reason == "" {
			reason = "rejected via hub"
		}
		return []string{"ledger", "add", "--id", itemID, "--action", "note", "--verdict", "hub-rejected:" + reason}, StatusRejected, nil
	default:
		return nil, "", fmt.Errorf("%w: unsupported loop action %q", ErrInvalidAction, actionKey)
	}
}

func (a *LoopAdapter) Apply(ctx context.Context, rec Record, req ApplyRequest) (*ApplyResult, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	itemID := ""
	gateState := ""
	runState := ""
	var options []string
	if rec.Engineering != nil {
		itemID = rec.Engineering.ItemID
		gateState = rec.Engineering.GateState
		runState = rec.Engineering.RunState
		options = rec.Engineering.Options
	}
	if itemID == "" {
		prefix := a.cfg.ID + ":item:"
		if strings.HasPrefix(rec.ID, prefix) {
			itemID = strings.TrimPrefix(rec.ID, prefix)
		}
	}
	if itemID == "" {
		return nil, fmt.Errorf("%w: loop record %q is missing its loop item id", ErrInvalidAction, rec.ID)
	}
	actor := strings.TrimSpace(req.Actor)
	if actor == "" {
		actor = "human"
	}
	args, nextStatus, err := buildLoopCLIArgs(req.ActionKey, itemID, gateState, options, actor, req.EditText)
	if err != nil {
		return nil, err
	}

	loopBin, _ := resolveLoopBin(a.cfg.LoopBin, a.cfg.RepoRoot)
	binLabel := loopBin
	if binLabel == "" {
		binLabel = "loop"
	}
	targetURI := rec.SourceURI
	if targetURI == "" {
		targetURI = filepath.ToSlash(filepath.Join(a.loopDir(), "items", itemID+".md"))
	}
	diff := &WritebackDiff{
		File:   targetURI,
		Before: fmt.Sprintf("runState=%s gateState=%s", runState, gateState),
		After:  fmt.Sprintf("node %s %s", binLabel, strings.Join(args, " ")),
	}
	res := &ApplyResult{
		RecordID:  rec.ID,
		SourceID:  a.cfg.ID,
		ActionKey: req.ActionKey,
		DryRun:    !req.Confirm,
		Changed:   true,
		Status:    nextStatus,
		SourceURI: targetURI,
		Diff:      diff,
	}
	if !req.Confirm {
		return res, nil
	}
	stdout, stderr, runErr := a.runner.Run(ctx, a.cfg.RepoRoot, args)
	if runErr != nil {
		detail := strings.TrimSpace(stderr)
		if detail == "" {
			detail = strings.TrimSpace(stdout)
		}
		if detail != "" {
			return nil, fmt.Errorf("loop CLI %s failed: %w: %s", strings.Join(args, " "), runErr, detail)
		}
		return nil, fmt.Errorf("loop CLI %s failed: %w", strings.Join(args, " "), runErr)
	}
	a.invalidateCache()
	return res, nil
}
