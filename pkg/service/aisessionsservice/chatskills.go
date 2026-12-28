// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessionsservice

import (
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// localSkillItem is one skill advertised to the chat composer's slash menu
// from the local filesystem (no agent subprocess involved). Source is always
// "skill" so the frontend can badge it like pi-registry skills.
type localSkillItem struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Source      string `json:"source"` // "skill"
}

// skillFrontmatterReadLimit bounds how much of a SKILL.md is read: the
// frontmatter (name/description) lives at the top, so reading beyond the
// first few KB is wasted I/O for skill dirs with megabytes of body text.
const skillFrontmatterReadLimit = 4096

// discoverLocalSkills scans project-level (`<projectPath>/.agents/skills`)
// and global (`~/.agents/skills`) skill directories and returns one item per
// skill, deduplicated case-insensitively by name with the project level
// winning. Only single-level `*/SKILL.md` children are considered (no
// recursive walk), missing directories are silently skipped, and the result
// is sorted by name.
func discoverLocalSkills(projectPath string) []localSkillItem {
	byName := map[string]localSkillItem{}
	// Project level first so those entries win the case-insensitive dedup
	// against the global scan below.
	if projectPath != "" {
		discoverSkillsFromDir(filepath.Join(projectPath, ".agents", "skills"), byName)
	}
	if homeDir, err := os.UserHomeDir(); err == nil && homeDir != "" {
		discoverSkillsFromDir(filepath.Join(homeDir, ".agents", "skills"), byName)
	}
	items := make([]localSkillItem, 0, len(byName))
	for _, item := range byName {
		items = append(items, item)
	}
	sort.Slice(items, func(i, j int) bool {
		if c := strings.Compare(strings.ToLower(items[i].Name), strings.ToLower(items[j].Name)); c != 0 {
			return c < 0
		}
		return items[i].Name < items[j].Name
	})
	return items
}

// discoverSkillsFromDir adds one entry per `<dir>/<subdir>/SKILL.md` found to
// byName. Existing map entries are kept (project level scanned first wins),
// a missing dir or read error returns silently.
func discoverSkillsFromDir(dir string, byName map[string]localSkillItem) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		item, ok := readLocalSkill(filepath.Join(dir, entry.Name(), "SKILL.md"), entry.Name())
		if !ok {
			continue
		}
		key := strings.ToLower(item.Name)
		if _, exists := byName[key]; exists {
			continue
		}
		byName[key] = item
	}
}

// readLocalSkill reads at most skillFrontmatterReadLimit bytes of path and
// parses the YAML frontmatter for name/description. When the frontmatter has
// no name, fallbackName (the skill directory) is used instead.
func readLocalSkill(path, fallbackName string) (localSkillItem, bool) {
	f, err := os.Open(path)
	if err != nil {
		return localSkillItem{}, false
	}
	defer f.Close()
	buf := make([]byte, skillFrontmatterReadLimit)
	n, _ := io.ReadFull(f, buf)
	if n == 0 {
		return localSkillItem{}, false
	}
	name, description := parseSkillFrontmatter(string(buf[:n]))
	if name == "" {
		name = fallbackName
	}
	return localSkillItem{Name: name, Description: description, Source: "skill"}, true
}

// parseSkillFrontmatter extracts `name` and `description` from a leading
// `--- ... ---` YAML frontmatter block using simple line parsing (no YAML
// dependency). Quoted scalar values are unquoted; any other shape falls back
// to the raw remainder of the line. A missing closing `---` within the read
// window yields empty values (the caller falls back to the directory name).
func parseSkillFrontmatter(content string) (name, description string) {
	lines := strings.Split(content, "\n")
	if len(lines) == 0 || strings.TrimSpace(strings.TrimSuffix(lines[0], "\r")) != "---" {
		return "", ""
	}
	closed := false
	for _, rawLine := range lines[1:] {
		line := strings.TrimSuffix(rawLine, "\r")
		trimmed := strings.TrimSpace(line)
		if trimmed == "---" {
			closed = true
			break
		}
		key, value, found := strings.Cut(trimmed, ":")
		if !found || strings.ContainsAny(key, " \t") {
			continue // nested/named keys and non `key: value` lines are ignored
		}
		value = unquoteScalar(value)
		switch key {
		case "name":
			if name == "" {
				name = value
			}
		case "description":
			if description == "" {
				description = value
			}
		}
	}
	if !closed {
		return "", ""
	}
	return name, description
}

// unquoteScalar trims whitespace and strips one matching pair of surrounding
// double or single quotes from a YAML scalar.
func unquoteScalar(value string) string {
	value = strings.TrimSpace(value)
	if len(value) >= 2 {
		first, last := value[0], value[len(value)-1]
		if (first == '"' && last == '"') || (first == '\'' && last == '\'') {
			return value[1 : len(value)-1]
		}
	}
	return value
}
