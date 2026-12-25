// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"unicode"
)

const (
	prdGoalAnchor = "## Goal"
	prdSignAnchor = "## G1 签字"
)

// TrellisSourceConfig configures one read-only federated .trellis/ directory mount.
type TrellisSourceConfig struct {
	ID       string
	Name     string
	Project  string
	RepoRoot string // repository root containing .trellis/
}

// TrellisSpecEntry represents one spec document under .trellis/spec/**/*.md.
type TrellisSpecEntry struct {
	RelPath     string   `json:"relPath"`
	Description string   `json:"description,omitempty"`
	Paths       []string `json:"paths,omitempty"`
	Subsystem   string   `json:"subsystem,omitempty"`
}

// TrellisTaskEntry represents one task directory under .trellis/tasks/<slug>/.
type TrellisTaskEntry struct {
	Slug          string `json:"slug"`
	Title         string `json:"title,omitempty"`
	Status        string `json:"status,omitempty"`
	PrdPath       string `json:"prdPath,omitempty"`
	PrdHash       string `json:"prdHash,omitempty"`
	ConfirmedLine string `json:"confirmedLine,omitempty"`
	HasPrd        bool   `json:"hasPrd"`
}

// TrellisIndex is an immutable snapshot of specs and tasks parsed from .trellis/.
type TrellisIndex struct {
	Specs []TrellisSpecEntry
	Tasks map[string]TrellisTaskEntry
}

// MatchSpecsForTouch returns every spec relative path whose `paths:` globs match
// at least one entry in touch (sorted, deduplicated).
func (idx *TrellisIndex) MatchSpecsForTouch(touch []string) []string {
	if idx == nil || len(touch) == 0 || len(idx.Specs) == 0 {
		return nil
	}
	seen := make(map[string]struct{})
	var out []string
	for _, spec := range idx.Specs {
		matched := false
		for _, pat := range spec.Paths {
			for _, t := range touch {
				if MatchPathGlob(pat, t) {
					matched = true
					break
				}
			}
			if matched {
				break
			}
		}
		if matched {
			if _, ok := seen[spec.RelPath]; !ok {
				seen[spec.RelPath] = struct{}{}
				out = append(out, spec.RelPath)
			}
		}
	}
	sort.Strings(out)
	return out
}

// SubsystemRules derives SubsystemRule entries from specs declaring `paths:`.
func (idx *TrellisIndex) SubsystemRules() []SubsystemRule {
	if idx == nil || len(idx.Specs) == 0 {
		return nil
	}
	var out []SubsystemRule
	for _, s := range idx.Specs {
		if s.Subsystem == "" || len(s.Paths) == 0 {
			continue
		}
		out = append(out, SubsystemRule{
			ID:    s.Subsystem,
			Paths: append([]string(nil), s.Paths...),
		})
	}
	return out
}

// ComputeTextHash matches E:/primary/projects/loop/lib/hash.mjs textHash():
// CRLF -> LF, TrimEnd whitespace, sha256 hex prefix length 12.
func ComputeTextHash(raw string) string {
	norm := strings.ReplaceAll(raw, "\r\n", "\n")
	norm = strings.TrimRightFunc(norm, unicode.IsSpace)
	sum := sha256.Sum256([]byte(norm))
	return hex.EncodeToString(sum[:])[:12]
}

// ComputePrdHash matches E:/primary/projects/loop/lib/hash.mjs prdHash()
// byte-for-byte (L-0001): anchors "## Goal" through before "## G1 签字" so
// signing metadata above "## Goal" never invalidates the frozen hash.
func ComputePrdHash(raw string) (string, error) {
	norm := strings.ReplaceAll(raw, "\r\n", "\n")
	start := strings.Index(norm, prdGoalAnchor)
	if start < 0 {
		return "", fmt.Errorf("prd.md missing %q", prdGoalAnchor)
	}
	body := norm[start:]
	if end := strings.Index(body, prdSignAnchor); end >= 0 {
		body = body[:end]
	}
	body = strings.TrimRightFunc(body, unicode.IsSpace)
	sum := sha256.Sum256([]byte(body))
	return hex.EncodeToString(sum[:])[:12], nil
}

// TrellisAdapter mounts an external repository's .trellis/ directory read-only.
// Mutations to .trellis/tasks/*/prd.md MUST go through the loop engine CLI
// (single-writer contract), never directly through TrellisAdapter.Apply.
type TrellisAdapter struct {
	cfg           TrellisSourceConfig
	cacheMu       sync.Mutex
	cachedSig     string
	cachedIndex   *TrellisIndex
	cachedRecords []Record
	cacheValid    bool
}

// NewTrellisAdapter builds a read-only Trellis federated adapter.
func NewTrellisAdapter(cfg TrellisSourceConfig) *TrellisAdapter {
	return &TrellisAdapter{cfg: cfg}
}

func (a *TrellisAdapter) trellisDir() string {
	return filepath.Join(a.cfg.RepoRoot, ".trellis")
}

func (a *TrellisAdapter) Spec() SourceSpec {
	short := a.trellisDir()
	if a.cfg.Project != "" {
		short = a.cfg.Project + "/.trellis"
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
		Path:      a.trellisDir(),
		Parser:    "trellis-spec-tasks",
		Writeback: "read-only (G1 signing flows through loop CLI single-writer)",
	}
}

// Index returns the cached parsed .trellis/ spec and task snapshot.
func (a *TrellisAdapter) Index(ctx context.Context) (*TrellisIndex, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	tDir := a.trellisDir()
	if _, err := os.Stat(tDir); err != nil {
		if os.IsNotExist(err) {
			return &TrellisIndex{Tasks: map[string]TrellisTaskEntry{}}, nil
		}
		return nil, err
	}
	sig, err := computeDirSignature(tDir)
	if err != nil {
		return nil, err
	}

	a.cacheMu.Lock()
	if a.cacheValid && a.cachedSig == sig && a.cachedIndex != nil {
		idx := a.cachedIndex
		a.cacheMu.Unlock()
		return idx, nil
	}
	a.cacheMu.Unlock()

	idx, recs, err := a.scan(ctx, tDir)
	if err != nil {
		return nil, err
	}
	a.cacheMu.Lock()
	a.cachedSig = sig
	a.cachedIndex = idx
	a.cachedRecords = cloneTrellisRecords(recs)
	a.cacheValid = true
	a.cacheMu.Unlock()
	return idx, nil
}

func (a *TrellisAdapter) List(ctx context.Context) ([]Record, error) {
	if _, err := a.Index(ctx); err != nil {
		return nil, err
	}
	a.cacheMu.Lock()
	defer a.cacheMu.Unlock()
	return cloneTrellisRecords(a.cachedRecords), nil
}

func cloneTrellisRecords(src []Record) []Record {
	out := cloneRecords(src)
	for i := range out {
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

func (a *TrellisAdapter) Apply(_ context.Context, _ Record, _ ApplyRequest) (*ApplyResult, error) {
	return nil, fmt.Errorf("%w: trellis source %q is read-only; sign G1 via loop adapter", ErrInvalidAction, a.cfg.ID)
}

func (a *TrellisAdapter) scan(ctx context.Context, tDir string) (*TrellisIndex, []Record, error) {
	idx := &TrellisIndex{
		Tasks: make(map[string]TrellisTaskEntry),
	}
	var recs []Record

	specRoot := filepath.Join(tDir, "spec")
	if _, err := os.Stat(specRoot); err == nil {
		err = filepath.WalkDir(specRoot, func(p string, d fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if d.IsDir() || !strings.HasSuffix(strings.ToLower(d.Name()), ".md") {
				return nil
			}
			rawBytes, err := os.ReadFile(p)
			if err != nil {
				return err
			}
			desc, paths := parseFrontmatterSpec(string(rawBytes))
			rel, _ := filepath.Rel(a.cfg.RepoRoot, p)
			relSlash := filepath.ToSlash(rel)
			sub := inferSpecSubsystem(relSlash, paths)
			entry := TrellisSpecEntry{
				RelPath:     relSlash,
				Description: desc,
				Paths:       paths,
				Subsystem:   sub,
			}
			idx.Specs = append(idx.Specs, entry)
			title := desc
			if title == "" {
				title = filepath.Base(p)
			}
			recs = append(recs, Record{
				ID:        fmt.Sprintf("%s:spec:%s", a.cfg.ID, relSlash),
				Title:     title,
				Type:      TypeNote,
				SourceID:  a.cfg.ID,
				Project:   a.cfg.Project,
				Status:    StatusRead,
				SourceURI: filepath.ToSlash(p),
				Rev:       1,
				Summary:   desc,
				Tags:      append([]string{"trellis-spec"}, paths...),
				Engineering: &EngineeringMeta{
					Subsystem:    sub,
					MappedBy:     "touch:trellis-spec",
					Touch:        append([]string(nil), paths...),
					MatchedSpecs: []string{relSlash},
				},
			})
			return nil
		})
		if err != nil {
			return nil, nil, err
		}
	}

	tasksRoot := filepath.Join(tDir, "tasks")
	if entries, err := os.ReadDir(tasksRoot); err == nil {
		for _, de := range entries {
			if ctx.Err() != nil {
				return nil, nil, ctx.Err()
			}
			if !de.IsDir() {
				continue
			}
			slug := de.Name()
			taskDir := filepath.Join(tasksRoot, slug)
			te := TrellisTaskEntry{Slug: slug}
			if tjBytes, err := os.ReadFile(filepath.Join(taskDir, "task.json")); err == nil {
				var meta struct {
					Title  string `json:"title"`
					Name   string `json:"name"`
					Status string `json:"status"`
				}
				if json.Unmarshal(tjBytes, &meta) == nil {
					te.Title = strings.TrimSpace(meta.Title)
					if te.Title == "" {
						te.Title = strings.TrimSpace(meta.Name)
					}
					te.Status = strings.TrimSpace(meta.Status)
				}
			}
			prdPath := filepath.Join(taskDir, "prd.md")
			if prdBytes, err := os.ReadFile(prdPath); err == nil {
				raw := string(prdBytes)
				te.HasPrd = true
				te.PrdPath = filepath.ToSlash(prdPath)
				if h, herr := ComputePrdHash(raw); herr == nil {
					te.PrdHash = h
				}
				te.ConfirmedLine = extractConfirmedLine(raw)
			}
			idx.Tasks[slug] = te
		}
	}

	sort.Slice(idx.Specs, func(i, j int) bool { return idx.Specs[i].RelPath < idx.Specs[j].RelPath })
	return idx, recs, nil
}

func computeDirSignature(tDir string) (string, error) {
	var parts []string
	for _, sub := range []string{"spec", "tasks"} {
		root := filepath.Join(tDir, sub)
		if _, err := os.Stat(root); err != nil {
			if os.IsNotExist(err) {
				continue
			}
			return "", err
		}
		err := filepath.WalkDir(root, func(p string, d fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if d.IsDir() {
				return nil
			}
			name := strings.ToLower(d.Name())
			if !strings.HasSuffix(name, ".md") && name != "task.json" {
				return nil
			}
			fi, err := d.Info()
			if err != nil {
				return err
			}
			rel, _ := filepath.Rel(tDir, p)
			parts = append(parts, fmt.Sprintf("%s|%d|%d", filepath.ToSlash(rel), fi.ModTime().UnixNano(), fi.Size()))
			return nil
		})
		if err != nil {
			return "", err
		}
	}
	sort.Strings(parts)
	return ComputeTextHash(strings.Join(parts, "\n")), nil
}

// parseFrontmatterSpec extracts YAML frontmatter `description:` and `paths:`
// (both inline `[a, b]` and block `- a` list formats) without external YAML deps.
func parseFrontmatterSpec(raw string) (desc string, paths []string) {
	norm := strings.ReplaceAll(raw, "\r\n", "\n")
	if !strings.HasPrefix(norm, "---\n") {
		return "", nil
	}
	rest := norm[4:]
	end := strings.Index(rest, "\n---")
	if end < 0 {
		return "", nil
	}
	fm := rest[:end]
	lines := strings.Split(fm, "\n")
	inPaths := false
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		if inPaths {
			if strings.HasPrefix(trimmed, "- ") {
				val := strings.Trim(strings.TrimSpace(strings.TrimPrefix(trimmed, "- ")), `"'`)
				if val != "" {
					paths = append(paths, NormalizeRepoPath(val))
				}
				continue
			}
			inPaths = false
		}
		if strings.HasPrefix(trimmed, "description:") {
			val := strings.TrimSpace(strings.TrimPrefix(trimmed, "description:"))
			desc = strings.Trim(val, `"'`)
			continue
		}
		if strings.HasPrefix(trimmed, "paths:") {
			val := strings.TrimSpace(strings.TrimPrefix(trimmed, "paths:"))
			if val == "" {
				inPaths = true
				continue
			}
			if strings.HasPrefix(val, "[") && strings.HasSuffix(val, "]") {
				inner := strings.TrimSpace(val[1 : len(val)-1])
				for _, part := range strings.Split(inner, ",") {
					v := strings.Trim(strings.TrimSpace(part), `"'`)
					if v != "" {
						paths = append(paths, NormalizeRepoPath(v))
					}
				}
			} else {
				v := strings.Trim(val, `"'`)
				if v != "" {
					paths = append(paths, NormalizeRepoPath(v))
				}
			}
		}
	}
	return desc, paths
}

func extractConfirmedLine(raw string) string {
	norm := strings.ReplaceAll(raw, "\r\n", "\n")
	for _, line := range strings.Split(norm, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "Confirmed:") || strings.HasPrefix(trimmed, "> Confirmed:") {
			return trimmed
		}
	}
	return ""
}

func inferSpecSubsystem(relSlash string, paths []string) string {
	for _, p := range paths {
		if sub := HeuristicSubsystemFromPath(p); sub != "" {
			return sub
		}
	}
	base := strings.TrimSuffix(filepath.Base(relSlash), ".md")
	base = strings.TrimSuffix(base, "-contract")
	base = strings.TrimSuffix(base, "-guidelines")
	if base == "index" {
		return ""
	}
	return cleanSlug(base)
}
