// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/hero"
	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// TestMorningBriefTaskDefinition pins the 06:50 daily hero-bound task shape.
func TestMorningBriefTaskDefinition(t *testing.T) {
	task := morningBriefTask("pulse-morning-brief")
	if task.Id != hero.MorningBriefTaskID {
		t.Errorf("task id = %q", task.Id)
	}
	if !task.Enabled || task.Mode != "headless" || task.Hero != "pulse-morning-brief" {
		t.Errorf("task binding = %+v", task)
	}
	if task.Schedule.Type != "daily" || task.Schedule.TimeOfDay != "06:50" {
		t.Errorf("schedule = %+v, want daily 06:50", task.Schedule)
	}
	if strings.TrimSpace(task.Prompt) == "" {
		t.Error("task prompt must not be empty")
	}
}

// TestMorningBriefInstallCommand wires the activation path end-to-end under
// isolated roots (HERO_ROOT temp dir, stub task persistence, stub hub/agentrun).
func TestMorningBriefInstallCommand(t *testing.T) {
	root := t.TempDir()
	t.Setenv("HERO_ROOT", root)

	store := hub.NewViewStore(filepath.Join(t.TempDir(), "hub-views.json"))
	if _, err := store.SubmitView(hub.ViewSpec{
		ID:      "deploy-pulse",
		Title:   "Deploy pulse",
		Columns: []string{"repo", "state"},
		Rows:    [][]string{{"snorkeling", "green"}},
	}); err != nil {
		t.Fatal(err)
	}
	mgr := hub.NewManager("", hub.NewViewsAdapter(store))

	testMgr := agentrun.NewManager(agentrun.ManagerConfig{LogDir: t.TempDir()})

	origHub, origRun := hubManagerFn, agentRunManagerFn
	hubManagerFn = func() (*hub.Manager, error) { return mgr, nil }
	agentRunManagerFn = func() *agentrun.Manager { return testMgr }
	t.Cleanup(func() {
		hubManagerFn = origHub
		agentRunManagerFn = origRun
	})

	var persisted []wconfig.ScheduledTaskType
	origPersist := morningBriefPersistTaskFn
	morningBriefPersistTaskFn = func(_ context.Context, _ *WshServer, task wconfig.ScheduledTaskType) (wconfig.ScheduledTaskType, error) {
		persisted = append(persisted, task)
		return task, nil
	}
	t.Cleanup(func() { morningBriefPersistTaskFn = origPersist })

	ws := &WshServer{}
	res, err := ws.MorningBriefInstallCommand(context.Background(), wshrpc.MorningBriefInstallRequest{})
	if err != nil {
		t.Fatalf("MorningBriefInstallCommand failed: %v", err)
	}
	if res.HeroId != "pulse-morning-brief" {
		t.Errorf("heroId = %q", res.HeroId)
	}
	if res.TaskId != hero.MorningBriefTaskID || res.ScheduleTime != "06:50" {
		t.Errorf("task binding = %+v", res)
	}
	if !strings.HasPrefix(res.HeroDir, root) {
		t.Errorf("hero dir %q must live under the test HERO_ROOT %q", res.HeroDir, root)
	}
	if len(persisted) != 1 || persisted[0].Schedule.TimeOfDay != "06:50" || persisted[0].Hero != res.HeroId {
		t.Errorf("persisted tasks = %+v", persisted)
	}
	// The preview renders from the live snapshot: the pending view shows up.
	if !strings.Contains(res.PreviewMarkdown, "# 跨仓脉冲晨报") {
		t.Errorf("preview missing headline:\n%s", res.PreviewMarkdown)
	}
	if !strings.Contains(res.PreviewMarkdown, "[hub-views] Deploy pulse（pending）") {
		t.Errorf("preview should include the pending hub view:\n%s", res.PreviewMarkdown)
	}

	// Idempotent second install: hero home reused, task re-persisted in place.
	res2, err := ws.MorningBriefInstallCommand(context.Background(), wshrpc.MorningBriefInstallRequest{})
	if err != nil {
		t.Fatalf("second install failed: %v", err)
	}
	if res2.HeroDir != res.HeroDir || len(persisted) != 2 {
		t.Errorf("second install not idempotent: dir %q vs %q, persisted=%d", res2.HeroDir, res.HeroDir, len(persisted))
	}
}
