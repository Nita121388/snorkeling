// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"os"
	"path/filepath"
	"testing"
)

func TestMatchPathGlob_WindowsAndSubtree(t *testing.T) {
	cases := []struct {
		glob   string
		target string
		want   bool
	}{
		{"pkg/hub/**", "pkg/hub/types.go", true},
		{"pkg/hub/**", `PKG\Hub\adapter_loop.go`, true},
		{"pkg/hub/**", "pkg/hub", true},
		{"pkg/hub/**", "pkg/hubx/types.go", false},
		{"frontend/app/commontext/**", "frontend/app/commontext/hub/hub-views.tsx", true},
		{"pkg/remote/sshclient.go", "pkg/remote/sshclient.go", true},
		{"pkg/agent*/**", "pkg/agentrun/manager.go", false}, // single segment glob vs nested path
		{"pkg/agent*", "pkg/agentrun", true},
		{"loop/**", "loop/items/N-1210.md", true},
	}
	for _, tc := range cases {
		got := MatchPathGlob(tc.glob, tc.target)
		if got != tc.want {
			t.Errorf("MatchPathGlob(%q, %q) = %v, want %v", tc.glob, tc.target, got, tc.want)
		}
	}
}

func TestMapTouchToSubsystem_PrecedenceAndSpecificity(t *testing.T) {
	featureMap := map[string]string{"agent-card": "agents"}
	repoRules := []SubsystemRule{
		{ID: "frontend-generic", Paths: []string{"frontend/app/**"}},
		{ID: "commontext", Paths: []string{"frontend/app/commontext/**", "pkg/hub/**"}},
		{ID: "workspace", Paths: []string{"frontend/app/tab/**", "pkg/wcore/**"}},
	}
	specRules := []SubsystemRule{
		{ID: "platform", Paths: []string{"pkg/sessionwatch/**"}},
	}

	// 1. Explicit feature wins when valid.
	m1 := MapTouchToSubsystem("agent-card", featureMap, []string{"pkg/hub/types.go"}, repoRules, specRules)
	if m1.Subsystem != "agents" || m1.MappedBy != "explicit-feature" {
		t.Fatalf("expected explicit-feature -> agents, got %+v", m1)
	}

	// 2. Longest-prefix specificity wins inside subsystems.json.
	m2 := MapTouchToSubsystem("", featureMap, []string{"frontend/app/commontext/hub/hub-views.tsx"}, repoRules, specRules)
	if m2.Subsystem != "commontext" || m2.MappedBy != "touch:subsystems.json" {
		t.Fatalf("expected commontext via subsystems.json, got %+v", m2)
	}

	// 3. Trellis spec rule catches items outside subsystems.json.
	m3 := MapTouchToSubsystem("", featureMap, []string{"pkg/sessionwatch/deliver.go"}, repoRules, specRules)
	if m3.Subsystem != "platform" || m3.MappedBy != "touch:trellis-spec" {
		t.Fatalf("expected platform via trellis-spec, got %+v", m3)
	}

	// 4. Heuristic fallback maps unknown paths cleanly without becoming orphan.
	m4 := MapTouchToSubsystem("", nil, []string{"frontend/app/view/vcs/vcs-graph.tsx"}, nil, nil)
	if m4.Subsystem != "vcs" || m4.MappedBy != "touch:path-heuristic" {
		t.Fatalf("expected vcs via heuristic, got %+v", m4)
	}

	// 5. Empty touch maps to _unassigned.
	m5 := MapTouchToSubsystem("", nil, nil, repoRules, specRules)
	if m5.Subsystem != UnassignedSubsystem || m5.MappedBy != "unassigned" {
		t.Fatalf("expected unassigned, got %+v", m5)
	}
}

func TestMapTouchToSubsystem_EliminatesOrphanRate(t *testing.T) {
	// Representative 20 real-world Snorkeling items with NO explicit feature: field.
	// Legacy map.html would dump 20/20 (100%) into _orphan; Path-First mapper
	// must automatically map >= 95%.
	samples := [][]string{
		{"pkg/agentrun/manager.go", "pkg/agentrun/types.go"},
		{"pkg/aisessions/chat/codexadapter.go"},
		{"pkg/hub/types.go", "pkg/wshrpc/wshserver/hub.go"},
		{"frontend/app/commontext/commontext-compose-modal.tsx"},
		{"frontend/app/tab/tabbar.tsx", "emain/emain-tabview.ts"},
		{"pkg/remote/sshclient.go"},
		{"frontend/app/view/preview/preview-directory-utils.tsx"},
		{"frontend/app/view/hero/hero-bot-chat.tsx"},
		{"pkg/datamigrate/migrate.go"},
		{"pkg/sessionwatch/deliver.go"},
		{"cmd/wsh/cmd/wshcmd-hub.go"},
		{"pkg/agenthook/workflow.go"},
		{"pkg/agentplugin/manifest.go"},
		{"frontend/app/view/aisessions/utils.ts"},
		{"frontend/app/view/overview/overview-timeline-model.ts"},
		{"frontend/app/view/vcs/vcs.tsx"},
		{"pkg/wcore/block.go"},
		{"loop/INBOX.md"},
		{"scripts/verify/overview-board/verify.mjs"},
		{}, // 1 genuine draft without touch
	}
	assigned := 0
	for _, touch := range samples {
		m := MapTouchToSubsystem("", nil, touch, nil, nil)
		if m.Subsystem != UnassignedSubsystem {
			assigned++
		}
	}
	if assigned < 19 {
		t.Fatalf("expected >= 19/20 (95%%) auto-mapped, got %d/20", assigned)
	}
}

func TestLoadSubsystemRules(t *testing.T) {
	dir := t.TempDir()
	// Missing file is non-error.
	rules, err := LoadSubsystemRules(dir)
	if err != nil || len(rules) != 0 {
		t.Fatalf("missing subsystems.json expected (nil, nil), got (%v, %v)", rules, err)
	}
	subDir := filepath.Join(dir, "loop", "map")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatal(err)
	}
	data := `[{"id":"hub","name":"Federated Hub","paths":["pkg/hub/**"]}]`
	if err := os.WriteFile(filepath.Join(subDir, "subsystems.json"), []byte(data), 0o644); err != nil {
		t.Fatal(err)
	}
	rules, err = LoadSubsystemRules(dir)
	if err != nil || len(rules) != 1 || rules[0].ID != "hub" {
		t.Fatalf("unexpected rules: %+v, err=%v", rules, err)
	}
}
