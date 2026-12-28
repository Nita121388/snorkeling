// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessionsservice

import (
	"os"
	"path/filepath"
	"testing"
)

// writeSkillFile creates `<dir>/<skillName>/SKILL.md` with the given
// frontmatter body (without the surrounding `---` delimiters).
func writeSkillFile(t *testing.T, dir, skillName string, frontmatter string) {
	t.Helper()
	skillDir := filepath.Join(dir, skillName)
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatal(err)
	}
	content := "---\n" + frontmatter + "\n---\n\n# " + skillName + "\nbody text\n"
	if err := os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestDiscoverLocalSkills_ProjectOverridesGlobal(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)

	globalSkills := filepath.Join(home, ".agents", "skills")
	writeSkillFile(t, globalSkills, "alpha", "name: alpha\ndescription: global alpha")
	writeSkillFile(t, globalSkills, "globalonly", "name: globalonly\ndescription: only global")
	projectSkills := filepath.Join(project, ".agents", "skills")
	writeSkillFile(t, projectSkills, "alpha", "name: alpha\ndescription: project alpha wins")
	writeSkillFile(t, projectSkills, "beta", "name: beta")

	items := discoverLocalSkills(project)
	if len(items) != 3 {
		t.Fatalf("want 3 items, got %d: %+v", len(items), items)
	}
	// sorted by name: alpha, beta, globalonly
	if items[0].Name != "alpha" || items[0].Description != "project alpha wins" {
		t.Errorf("project-level alpha must win: %+v", items[0])
	}
	if items[1].Name != "beta" || items[1].Description != "" {
		t.Errorf("beta item mismatch: %+v", items[1])
	}
	if items[2].Name != "globalonly" || items[2].Description != "only global" {
		t.Errorf("globalonly item mismatch: %+v", items[2])
	}
	for _, item := range items {
		if item.Source != "skill" {
			t.Errorf("source must be \"skill\", got %q", item.Source)
		}
	}
}

func TestDiscoverLocalSkills_DedupCaseInsensitive(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)

	writeSkillFile(t, filepath.Join(home, ".agents", "skills"), "search", "name: search\ndescription: global")
	writeSkillFile(t, filepath.Join(project, ".agents", "skills"), "Search", "name: Search\ndescription: project")

	items := discoverLocalSkills(project)
	if len(items) != 1 {
		t.Fatalf("project Search must dedup against global search case-insensitively, got %d: %+v", len(items), items)
	}
	if items[0].Name != "Search" || items[0].Description != "project" {
		t.Errorf("project entry must win: %+v", items[0])
	}
}

func TestDiscoverLocalSkills_MissingNameFallsBackToDirName(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)

	writeSkillFile(t, filepath.Join(home, ".agents", "skills"), "my-skill-dir", "description: no name field here")

	items := discoverLocalSkills("")
	if len(items) != 1 {
		t.Fatalf("want 1 item, got %d: %+v", len(items), items)
	}
	if items[0].Name != "my-skill-dir" {
		t.Errorf("name must fall back to directory name, got %q", items[0].Name)
	}
	if items[0].Description != "no name field here" {
		t.Errorf("description must still parse, got %q", items[0].Description)
	}
}

func TestDiscoverLocalSkills_QuotedDescription(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)

	skills := filepath.Join(home, ".agents", "skills")
	writeSkillFile(t, skills, "double", "name: double\ndescription: \"colons: and 'quotes' inside\"")
	writeSkillFile(t, skills, "single", "name: 'single-quoted-name'\ndescription: 'single quoted desc'")

	items := discoverLocalSkills("")
	if len(items) != 2 {
		t.Fatalf("want 2 items, got %d: %+v", len(items), items)
	}
	if items[0].Name != "double" || items[0].Description != "colons: and 'quotes' inside" {
		t.Errorf("double-quoted description mismatch: %+v", items[0])
	}
	if items[1].Name != "single-quoted-name" || items[1].Description != "single quoted desc" {
		t.Errorf("single-quoted values mismatch: %+v", items[1])
	}
}

func TestDiscoverLocalSkills_MissingDirsReturnEmpty(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)

	items := discoverLocalSkills("")
	if len(items) != 0 {
		t.Errorf("want empty result for missing dirs, got %+v", items)
	}
}

func TestDiscoverLocalSkills_NoFrontmatterAndNonSkillFiles(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)

	skills := filepath.Join(home, ".agents", "skills")
	// SKILL.md without frontmatter: name falls back to dir, no description.
	if err := os.MkdirAll(filepath.Join(skills, "nofm"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(skills, "nofm", "SKILL.md"), []byte("# no frontmatter\nbody\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	// A plain file (not a dir) at the top level must be ignored.
	if err := os.WriteFile(filepath.Join(skills, "README.md"), []byte("not a skill\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	// A skill dir without SKILL.md must be ignored.
	if err := os.MkdirAll(filepath.Join(skills, "empty-dir"), 0o755); err != nil {
		t.Fatal(err)
	}

	items := discoverLocalSkills("")
	if len(items) != 1 {
		t.Fatalf("want 1 item, got %d: %+v", len(items), items)
	}
	if items[0].Name != "nofm" || items[0].Description != "" {
		t.Errorf("frontmatter-less skill mismatch: %+v", items[0])
	}
}
