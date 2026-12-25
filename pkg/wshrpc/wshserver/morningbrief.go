// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/hero"
	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// morningBriefPersistTaskFn persists the daily task; production delegates to
// the same ScheduledTask create/update path the settings UI uses, tests swap
// it so nothing touches a real settings.json.
var morningBriefPersistTaskFn = func(ctx context.Context, ws *WshServer, task wconfig.ScheduledTaskType) (wconfig.ScheduledTaskType, error) {
	created, err := ws.ScheduledTaskCreateCommand(ctx, task)
	if err == nil {
		return created, nil
	}
	// Idempotent install: an existing task is updated in place instead of
	// failing the whole hero install with E_CONFLICT.
	if strings.Contains(err.Error(), "E_CONFLICT") {
		if updErr := ws.ScheduledTaskUpdateCommand(ctx, task); updErr != nil {
			return task, updErr
		}
		return task, nil
	}
	return task, err
}

// morningBriefTask builds the 06:50 daily hero-bound task definition. The
// hero id (not the name) is what the scheduler resolves, so the task stays
// valid across hero renames.
func morningBriefTask(heroID string) wconfig.ScheduledTaskType {
	return wconfig.ScheduledTaskType{
		Id:       hero.MorningBriefTaskID,
		Name:     "跨仓脉冲晨报（" + hero.MorningBriefHeroName + "）",
		Enabled:  true,
		Mode:     "headless",
		Hero:     heroID,
		Prompt:   hero.MorningBriefTaskPrompt,
		Schedule: wconfig.ScheduledTaskScheduleType{Type: "daily", TimeOfDay: hero.MorningBriefScheduleTime},
		Tags:     []string{"morning-brief", "hero"},
	}
}

// buildMorningBriefInput composes the live snapshot the brief renders from:
// pending hub cards + agentrun runs updated in the last 24h. The single-repo
// loop morning output is deliberately NOT collected here (it is a Node-side
// script the hero itself runs at fire time per its charter).
func buildMorningBriefInput(ctx context.Context) (hero.MorningBriefInput, error) {
	in := hero.MorningBriefInput{Date: time.Now().Format("2006-01-02")}

	if mgr, err := hubManager(); err == nil {
		pending, listErr := mgr.List(ctx, hub.ListFilter{PendingOnly: true})
		if listErr == nil {
			for _, r := range pending {
				in.HubPending = append(in.HubPending, hero.MorningBriefHubItem{
					Title:  r.Title,
					Source: r.SourceID,
					Status: r.Status,
				})
			}
		}
	}

	runs := agentRunManager().List(agentrun.ListFilter{})
	cutoff := time.Now().Add(-24 * time.Hour).UnixMilli()
	for _, run := range runs {
		if run.UpdatedAt < cutoff {
			continue
		}
		in.AgentRuns = append(in.AgentRuns, hero.MorningBriefAgentRun{
			RunID:  run.RunID,
			Title:  run.Title,
			State:  string(run.State),
			HeroID: run.HeroID,
		})
	}
	return in, nil
}

// MorningBriefInstallCommand activates the built-in 06:50 cross-repo pulse
// morning-brief hero template (P6b 档2): it scaffolds the hero home base (with
// the distributable charter) and creates the daily scheduled task. It is an
// explicit, human-initiated action — nothing auto-activates the template, and
// the command is absent from the agentscope surface so scoped agent tokens
// cannot install it either.
func (ws *WshServer) MorningBriefInstallCommand(ctx context.Context, _ wshrpc.MorningBriefInstallRequest) (*wshrpc.MorningBriefInstallResult, error) {
	// Root resolution follows the production chain (HERO_ROOT env →
	// settings hero:rootdir → default); scaffolded under a temp root in tests.
	res, err := hero.Create(hero.MorningBriefOptions())
	if err != nil {
		return nil, fmt.Errorf("scaffolding morning-brief hero: %w", err)
	}

	task, err := morningBriefPersistTaskFn(ctx, ws, morningBriefTask(res.Hero.ID))
	if err != nil {
		return nil, fmt.Errorf("creating %s scheduled task: %w", hero.MorningBriefScheduleTime, err)
	}

	// The install preview shows what the first brief will look like (rendered
	// from the live snapshot) so the human sees the concrete output shape.
	input, err := buildMorningBriefInput(ctx)
	if err != nil {
		return nil, err
	}
	return &wshrpc.MorningBriefInstallResult{
		HeroId:          res.Hero.ID,
		HeroDir:         res.Dir,
		TaskId:          task.Id,
		ScheduleTime:    hero.MorningBriefScheduleTime,
		PreviewMarkdown: hero.RenderMorningBrief(input),
	}, nil
}
