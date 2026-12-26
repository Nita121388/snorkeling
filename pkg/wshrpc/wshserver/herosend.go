// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/hero"
	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// heroSendWakeFn is the wake seam used by HeroSendCommand (swappable in tests).
var heroSendWakeFn = func(ws *WshServer, ctx context.Context, heroID, prompt string) (string, error) {
	chatState, err := ws.HeroChatSendCommand(ctx, wshrpc.HeroChatSendRequest{
		HeroId:  heroID,
		Message: prompt,
	})
	if err != nil {
		return "", err
	}
	if chatState != nil && chatState.ActiveRun != nil {
		return chatState.ActiveRun.RunId, nil
	}
	return "", nil
}

// HeroSendCommand delivers a message to a Hero (Pack HC-1 / L67):
//   - AsInbox=true appends to MEMORY/inbox.md without waking the Hero.
//   - Default routes through TriggerDispatcher.DispatchFrom so AL-2b
//     reverse-wake loop protection, idempotency, and cooldowns always apply.
func (ws *WshServer) HeroSendCommand(ctx context.Context, data wshrpc.HeroSendRequest) (*wshrpc.HeroSendResult, error) {
	heroID := strings.TrimSpace(data.HeroId)
	msg := strings.TrimSpace(data.Message)
	if heroID == "" {
		return nil, fmt.Errorf("E_USAGE: heroId is required")
	}
	if msg == "" {
		return nil, fmt.Errorf("E_USAGE: message is required")
	}
	fromHero := strings.TrimSpace(data.FromHeroId)

	if data.AsInbox {
		root := heroBotRootFn()
		var prov *hero.Provenance
		if fromHero != "" {
			prov = &hero.Provenance{Kind: "agent", Name: fromHero}
		}
		if _, err := hero.AddMemory(root, heroID, "inbox", msg, prov, false); err != nil {
			return nil, err
		}
		return &wshrpc.HeroSendResult{
			HeroId: heroID,
			Mode:   "inbox",
		}, nil
	}

	disp := hubTriggerDispatcherFn()
	applyRes := &hub.ApplyResult{
		RecordID:          fmt.Sprintf("herosend:%s:%d", heroID, time.Now().UnixNano()),
		RecordTitle:       fmt.Sprintf("Hero message to %s", heroID),
		ActionKey:         "herosend:" + heroID,
		Status:            "pending",
		Changed:           true,
		ShouldTriggerHero: true,
		HeroID:            heroID,
		RecordRev:         1,
	}
	wake := func(ctx context.Context, target, _ string, _ *hub.ApplyResult) (string, error) {
		return heroSendWakeFn(ws, ctx, target, msg)
	}
	var (
		outcome hub.TriggerOutcome
		err     error
	)
	if fromHero != "" && fromHero != heroID {
		outcome, err = disp.DispatchFrom(ctx, fromHero, applyRes, wake)
	} else {
		outcome, err = disp.Dispatch(ctx, applyRes, wake)
	}
	if err != nil {
		if outcome.SkippedBy != "" {
			return &wshrpc.HeroSendResult{
				HeroId:    heroID,
				Mode:      "wake",
				SkippedBy: outcome.SkippedBy,
			}, err
		}
		return nil, err
	}
	return &wshrpc.HeroSendResult{
		HeroId:    heroID,
		RunId:     outcome.RunID,
		Mode:      "wake",
		SkippedBy: outcome.SkippedBy,
	}, nil
}
