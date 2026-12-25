// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"encoding/json"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// SubsystemRule maps file path globs to a logical repository subsystem.
type SubsystemRule struct {
	ID    string   `json:"id"`
	Name  string   `json:"name,omitempty"`
	Emoji string   `json:"emoji,omitempty"`
	Paths []string `json:"paths"`
}

// SubsystemMatch is the deterministic output of touch-based subsystem mapping.
type SubsystemMatch struct {
	Subsystem   string `json:"subsystem"`
	MappedBy    string `json:"mappedBy"` // explicit-feature | touch:subsystems.json | touch:trellis-spec | touch:path-heuristic | unassigned
	MatchedRule string `json:"matchedRule,omitempty"`
}

const UnassignedSubsystem = "_unassigned"

// NormalizeRepoPath normalizes slashes, trims leading "./", and strips trailing "/".
func NormalizeRepoPath(p string) string {
	s := strings.TrimSpace(p)
	s = strings.ReplaceAll(s, "\\", "/")
	for strings.HasPrefix(s, "./") {
		s = strings.TrimPrefix(s, "./")
	}
	s = strings.TrimPrefix(s, "/")
	s = strings.TrimSuffix(s, "/")
	return s
}

// MatchPathGlob reports whether targetPath matches glob using Windows-safe,
// case-insensitive forward-slash semantics:
//   - "dir/**" matches "dir" itself and any descendant under "dir/"
//   - "dir/*" or single-segment wildcards use path.Match
//   - exact prefix / glob symmetry handles work-item touch globs (e.g. "pkg/hub/**"
//     matching rule "pkg/hub/**")
func MatchPathGlob(glob, targetPath string) bool {
	g := strings.ToLower(NormalizeRepoPath(glob))
	t := strings.ToLower(NormalizeRepoPath(targetPath))
	if g == "" || t == "" {
		return false
	}
	if g == "**" || g == "*" {
		return true
	}
	if g == t {
		return true
	}

	// Unwrap trailing "/**" on target too when comparing two glob patterns (touch vs rule).
	tBase := strings.TrimSuffix(t, "/**")
	tBase = strings.TrimSuffix(tBase, "/*")
	tBase = strings.TrimSuffix(tBase, "/")

	if strings.HasSuffix(g, "/**") {
		prefix := strings.TrimSuffix(g, "/**")
		prefix = strings.TrimSuffix(prefix, "/")
		if prefix == "" {
			return true
		}
		if t == prefix || strings.HasPrefix(t, prefix+"/") {
			return true
		}
		if tBase == prefix || strings.HasPrefix(tBase, prefix+"/") {
			return true
		}
		return false
	}
	if strings.HasSuffix(g, "/*") {
		prefix := strings.TrimSuffix(g, "/*")
		prefix = strings.TrimSuffix(prefix, "/")
		if strings.HasPrefix(t, prefix+"/") {
			rest := strings.TrimPrefix(t, prefix+"/")
			if !strings.Contains(rest, "/") {
				return true
			}
		}
		if tBase == prefix {
			return true
		}
	}
	// If target itself is a subtree glob (e.g. "pkg/agent*"), match against glob prefix.
	if ok, err := path.Match(g, t); err == nil && ok {
		return true
	}
	if tBase != t {
		if ok, err := path.Match(g, tBase); err == nil && ok {
			return true
		}
	}
	// Directory prefix match when glob has no wildcards.
	if !strings.ContainsAny(g, "*?[") && strings.HasPrefix(t, g+"/") {
		return true
	}
	return false
}

// LoadSubsystemRules reads optional <repoRoot>/loop/map/subsystems.json.
// Missing file returns (nil, nil) so callers cleanly fall back to spec/heuristic rules.
func LoadSubsystemRules(repoRoot string) ([]SubsystemRule, error) {
	if strings.TrimSpace(repoRoot) == "" {
		return nil, nil
	}
	p := filepath.Join(repoRoot, "loop", "map", "subsystems.json")
	raw, err := os.ReadFile(p)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	var rules []SubsystemRule
	if err := json.Unmarshal(raw, &rules); err != nil {
		return nil, err
	}
	return rules, nil
}

// globSpecificity ranks more specific patterns higher so "frontend/app/commontext/**"
// always beats "frontend/app/**".
func globSpecificity(glob string) int {
	g := NormalizeRepoPath(glob)
	clean := strings.TrimSuffix(g, "/**")
	clean = strings.TrimSuffix(clean, "/*")
	segs := strings.Split(clean, "/")
	score := len(segs) * 100
	if !strings.ContainsAny(g, "*?[") {
		score += 50
	}
	score += len(clean)
	return score
}

func matchRuleSet(touch []string, rules []SubsystemRule, mappedBy string) (SubsystemMatch, bool) {
	bestScore := -1
	var best SubsystemMatch
	for _, t := range touch {
		normT := NormalizeRepoPath(t)
		if normT == "" {
			continue
		}
		for _, r := range rules {
			id := strings.TrimSpace(r.ID)
			if id == "" {
				continue
			}
			for _, pat := range r.Paths {
				if MatchPathGlob(pat, normT) {
					score := globSpecificity(pat)
					if score > bestScore {
						bestScore = score
						best = SubsystemMatch{
							Subsystem:   id,
							MappedBy:    mappedBy,
							MatchedRule: pat,
						}
					}
				}
			}
		}
	}
	if bestScore >= 0 {
		return best, true
	}
	return SubsystemMatch{}, false
}

// HeuristicSubsystemFromPath derives a clean subsystem slug from a repository
// relative file path when neither explicit rules nor Trellis specs match.
func HeuristicSubsystemFromPath(rawPath string) string {
	norm := strings.ToLower(NormalizeRepoPath(rawPath))
	if norm == "" {
		return ""
	}
	norm = strings.TrimSuffix(norm, "/**")
	norm = strings.TrimSuffix(norm, "/*")
	segs := strings.Split(norm, "/")
	if len(segs) == 0 {
		return ""
	}
	switch segs[0] {
	case "pkg":
		if len(segs) >= 2 && segs[1] != "" {
			return cleanSlug(segs[1])
		}
	case "frontend":
		// frontend/app/view/<name>/... -> <name>
		if len(segs) >= 4 && segs[1] == "app" && segs[2] == "view" {
			return cleanSlug(segs[3])
		}
		// frontend/app/<name>/... -> <name>
		if len(segs) >= 3 && segs[1] == "app" {
			return cleanSlug(segs[2])
		}
		if len(segs) >= 2 {
			return cleanSlug(segs[1])
		}
	case "cmd":
		if len(segs) >= 2 && segs[1] != "" {
			return cleanSlug(segs[1])
		}
	case "emain":
		return "workspace"
	case "loop", ".trellis":
		return "engineering"
	case "docs", "design":
		return "docs"
	case "scripts":
		if len(segs) >= 3 && segs[1] == "verify" {
			return cleanSlug(segs[2])
		}
		return "engineering"
	default:
		if !strings.Contains(segs[0], ".") {
			return cleanSlug(segs[0])
		}
	}
	return ""
}

func cleanSlug(s string) string {
	s = strings.TrimSpace(s)
	s = strings.TrimSuffix(s, "*")
	s = strings.TrimSuffix(s, filepath.Ext(s))
	return strings.Trim(s, "-_.")
}

// MapTouchToSubsystem resolves a work item's owning subsystem using deterministic
// Path-First precedence:
//  1. explicit feature -> module mapping (when feature exists in featureToModule)
//  2. explicit repo subsystem rules (loop/map/subsystems.json)
//  3. Trellis spec path rules (.trellis/spec/** paths: frontmatter)
//  4. path-based directory heuristic (pkg/<x>, frontend/app/view/<x>, etc.)
//  5. _unassigned (only when touch is empty or unclassifiable)
func MapTouchToSubsystem(
	explicitFeature string,
	featureToModule map[string]string,
	touch []string,
	repoRules []SubsystemRule,
	specRules []SubsystemRule,
) SubsystemMatch {
	feat := strings.TrimSpace(explicitFeature)
	if feat != "" && feat != "_orphan" && len(featureToModule) > 0 {
		if mod := strings.TrimSpace(featureToModule[feat]); mod != "" && mod != "_orphan" {
			return SubsystemMatch{
				Subsystem:   mod,
				MappedBy:    "explicit-feature",
				MatchedRule: feat,
			}
		}
	}
	if m, ok := matchRuleSet(touch, repoRules, "touch:subsystems.json"); ok {
		return m
	}
	if m, ok := matchRuleSet(touch, specRules, "touch:trellis-spec"); ok {
		return m
	}
	for _, t := range touch {
		if sub := HeuristicSubsystemFromPath(t); sub != "" {
			return SubsystemMatch{
				Subsystem:   sub,
				MappedBy:    "touch:path-heuristic",
				MatchedRule: NormalizeRepoPath(t),
			}
		}
	}
	return SubsystemMatch{
		Subsystem: UnassignedSubsystem,
		MappedBy:  "unassigned",
	}
}
