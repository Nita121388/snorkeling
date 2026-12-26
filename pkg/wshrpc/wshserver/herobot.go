// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"log"
	"path/filepath"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/aiusechat"
	"github.com/wavetermdev/waveterm/pkg/commontextstore"
	"github.com/wavetermdev/waveterm/pkg/hero"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func init() {
	aiusechat.HeroListFn = func(_ context.Context) ([]aiusechat.HeroToolSummary, error) {
		root := heroBotRootFn()
		entries, err := hero.List(root)
		if err != nil {
			return nil, err
		}
		out := make([]aiusechat.HeroToolSummary, 0, len(entries))
		for _, h := range entries {
			out = append(out, aiusechat.HeroToolSummary{
				ID:       h.ID,
				Name:     h.Name,
				Emoji:    h.Emoji,
				Role:     h.Role,
				Provider: h.Provider,
			})
		}
		return out, nil
	}
	aiusechat.HeroSendFn = func(ctx context.Context, heroID, message string, asInbox bool) (aiusechat.HeroToolDispatchResult, error) {
		res, err := WshServerImpl.HeroSendCommand(ctx, wshrpc.HeroSendRequest{
			HeroId:     heroID,
			FromHeroId: "waveai",
			Message:    message,
			AsInbox:    asInbox,
		})
		if err != nil {
			return aiusechat.HeroToolDispatchResult{}, err
		}
		return aiusechat.HeroToolDispatchResult{
			HeroID:    res.HeroId,
			RunID:     res.RunId,
			Mode:      res.Mode,
			SkippedBy: res.SkippedBy,
		}, nil
	}
}

var (
	heroThreadStoreFn = func() *hero.ThreadStore { return hero.DefaultThreadStore() }
	heroBotRootFn     = func() string {
		cfg := wconfig.GetWatcher().GetFullConfig()
		return resolveHubHeroRoot(cfg.Settings)
	}
)

// heroResetDistillFn is the Bot-reset auto-distill hook (Pack P6b 档3): before
// Clear wipes a hero bot thread with real conversation history, the old
// memory is distilled into a PENDING CommonText summary card through the same
// one-way gate as `wsh data create` — the card only becomes formal when a
// human approves it on the hub board.
var heroResetDistillFn = func(ctx context.Context, heroID string, thread hero.BotThread) error {
	title, text, ok := hero.ResetDistillSummary(heroID, thread)
	if !ok {
		return nil
	}
	_, err := commontextstore.CreatePending(ctx, commontextstore.CreatePendingRequest{
		Title:     title,
		Text:      text,
		Tags:      []string{"hero-reset-distill", "hero:" + heroID},
		AgentName: "herobot:" + heroID,
	})
	return err
}

var headlessCapableSources = map[string]bool{
	"pi":          true,
	"claude":      true,
	"codex":       true,
	"antigravity": true,
}

func heroBotResolveSource(explicitSource, heroProvider string) string {
	for _, candidate := range []string{explicitSource, heroProvider} {
		s := strings.ToLower(strings.TrimSpace(candidate))
		if headlessCapableSources[s] {
			return s
		}
	}
	return "pi"
}

func heroBotTurnsToRPC(turns []hero.BotThreadTurn) []wshrpc.HeroChatTurn {
	if len(turns) == 0 {
		return nil
	}
	out := make([]wshrpc.HeroChatTurn, 0, len(turns))
	for _, t := range turns {
		out = append(out, wshrpc.HeroChatTurn{
			Role:      t.Role,
			Text:      t.Text,
			Timestamp: t.Timestamp,
			SessionId: t.SessionID,
			RunId:     t.RunID,
			TurnCount: t.TurnCount,
		})
	}
	return out
}

func trimRunes(s string, max int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) <= max {
		return string(r)
	}
	return string(r[:max]) + "…"
}

func buildHeroDigestPrompt(h *hero.Hero, charter string, priorTurns []hero.BotThreadTurn, userMsg string) string {
	var b strings.Builder
	b.WriteString("[Hero Bot Identity]")
	if h != nil {
		label := strings.TrimSpace(strings.TrimSpace(h.Emoji) + " " + strings.TrimSpace(h.Name))
		if label == "" {
			label = h.ID
		}
		fmt.Fprintf(&b, "\nYou are %s (heroId=%s).", label, h.ID)
		if strings.TrimSpace(h.Role) != "" {
			fmt.Fprintf(&b, " Role: %s.", strings.TrimSpace(h.Role))
		}
	}
	if strings.TrimSpace(charter) != "" {
		b.WriteString("\nCHARTER summary:\n")
		b.WriteString(trimRunes(charter, 900))
	}
	if len(priorTurns) > 0 {
		start := 0
		if len(priorTurns) > 6 {
			start = len(priorTurns) - 6
		}
		b.WriteString("\n\n[Recent Bot Conversation Digest]")
		for _, turn := range priorTurns[start:] {
			fmt.Fprintf(&b, "\n- %s: %s", turn.Role, trimRunes(turn.Text, 280))
		}
	}
	b.WriteString("\n\n[User Message]\n")
	b.WriteString(strings.TrimSpace(userMsg))
	return b.String()
}

// syncHeroBotRunSnapshot persists finished assistant turns and latest session
// metadata for Hero-bound headless runs so Bot continuity survives idle
// subprocess reclamation and app restarts.
func syncHeroBotRunSnapshot(snap agentrun.RunSnapshot) {
	if strings.TrimSpace(snap.HeroID) == "" {
		return
	}
	store := heroThreadStoreFn()
	if store == nil {
		return
	}
	_, _ = store.Update(snap.HeroID, func(cur *hero.BotThread) {
		if snap.State == agentrun.StateClosed {
			if cur.ActiveRunID == snap.RunID {
				cur.ActiveRunID = ""
			}
		} else {
			cur.ActiveRunID = snap.RunID
		}
		if snap.SessionID != "" {
			cur.LastSessionID = snap.SessionID
		}
		if snap.Source != "" {
			cur.Source = snap.Source
		}
		if snap.Provider != "" {
			cur.Provider = snap.Provider
		}
		if snap.Model != "" {
			cur.Model = snap.Model
		}
	})
	if snap.LastAssistantText != "" && (snap.State == agentrun.StateIdle || snap.State == agentrun.StateError || snap.State == agentrun.StateAborted || snap.State == agentrun.StateClosed) {
		ts := snap.EndedAt
		if ts == 0 {
			ts = snap.UpdatedAt
		}
		_, _, _ = store.RecordAssistantTurn(snap.HeroID, snap.RunID, snap.SessionID, snap.TurnCount, snap.LastAssistantText, ts)
	}
}

func resolveActiveHeroRun(mgr *agentrun.Manager, heroID string, thread hero.BotThread) (agentrun.RunSnapshot, bool) {
	if thread.ActiveRunID != "" {
		if snap, ok := mgr.Get(thread.ActiveRunID); ok && snap.State != agentrun.StateClosed {
			return snap, true
		}
	}
	matches := mgr.List(agentrun.ListFilter{
		HeroID:     heroID,
		ActiveOnly: true,
		Limit:      1,
	})
	if len(matches) > 0 {
		return matches[0], true
	}
	return agentrun.RunSnapshot{}, false
}

func buildHeroChatState(thread hero.BotThread, active *agentrun.RunSnapshot, continued string) *wshrpc.HeroChatState {
	state := &wshrpc.HeroChatState{
		HeroId:        thread.HeroID,
		LastSessionId: thread.LastSessionID,
		Source:        thread.Source,
		Provider:      thread.Provider,
		Model:         thread.Model,
		Continued:     continued,
		Turns:         heroBotTurnsToRPC(thread.Turns),
		UpdatedAt:     thread.UpdatedAt,
	}
	if active != nil {
		rpcSnap := agentRunSnapshotToRPC(*active)
		state.ActiveRun = &rpcSnap
		if active.SessionID != "" {
			state.LastSessionId = active.SessionID
		}
		if active.State == agentrun.StateSending || active.State == agentrun.StateStreaming {
			state.StreamingText = active.LastAssistantText
		}
	}
	return state
}

func (ws *WshServer) HeroChatGetCommand(ctx context.Context, data wshrpc.HeroChatGetRequest) (*wshrpc.HeroChatState, error) {
	heroID := strings.TrimSpace(data.HeroId)
	if heroID == "" {
		return nil, fmt.Errorf("E_USAGE: heroId is required")
	}
	store := heroThreadStoreFn()
	thread, err := store.Get(heroID)
	if err != nil {
		return nil, err
	}
	mgr := agentRunManager()
	var activePtr *agentrun.RunSnapshot
	if snap, ok := resolveActiveHeroRun(mgr, heroID, thread); ok {
		syncHeroBotRunSnapshot(snap)
		if refreshed, rErr := store.Get(heroID); rErr == nil {
			thread = refreshed
		}
		activePtr = &snap
	}
	return buildHeroChatState(thread, activePtr, ""), nil
}

func (ws *WshServer) HeroChatSendCommand(ctx context.Context, data wshrpc.HeroChatSendRequest) (*wshrpc.HeroChatState, error) {
	heroID := strings.TrimSpace(data.HeroId)
	msg := strings.TrimSpace(data.Message)
	if heroID == "" {
		return nil, fmt.Errorf("E_USAGE: heroId is required")
	}
	if msg == "" {
		return nil, fmt.Errorf("E_USAGE: message is required")
	}
	root := heroBotRootFn()
	h, charter, err := hero.Get(root, heroID)
	if err != nil {
		return nil, fmt.Errorf("E_NOT_FOUND: hero %q not found (%v)", heroID, err)
	}
	ensureAgentRunEventBridge()

	store := heroThreadStoreFn()
	thread, err := store.Get(heroID)
	if err != nil {
		return nil, err
	}
	if data.ResetSession {
		if active, ok := resolveActiveHeroRun(agentRunManager(), heroID, thread); ok {
			_, _ = agentRunManager().Close(active.RunID)
		}
		_ = store.Clear(heroID)
		thread = hero.BotThread{HeroID: heroID}
	}

	source := heroBotResolveSource(data.Source, h.Provider)
	explicitSource := strings.TrimSpace(data.Source) != ""
	model := strings.TrimSpace(data.Model)
	if model == "" {
		model = strings.TrimSpace(h.Model)
	}
	provider := strings.TrimSpace(data.Provider)
	homeDir := filepath.Join(root, heroID)
	workDir := strings.TrimSpace(data.ProjectPath)
	if workDir == "" {
		workDir = homeDir
	}

	mgr := agentRunManager()
	var snap agentrun.RunSnapshot
	var continued string
	dispatched := false

	// 1. Warm run reuse (no new subprocess spawned unless caller explicitly switched source).
	if !data.ResetSession {
		if active, ok := resolveActiveHeroRun(mgr, heroID, thread); ok {
			syncHeroBotRunSnapshot(active)
			if refreshed, rErr := store.Get(heroID); rErr == nil {
				thread = refreshed
			}
			if explicitSource && active.Source != "" && !strings.EqualFold(active.Source, source) {
				_, _ = mgr.Close(active.RunID)
			} else {
				behavior := ""
				if active.State == agentrun.StateSending || active.State == agentrun.StateStreaming {
					behavior = "followUp"
				}
				sendSnap, sendErr := mgr.Send(ctx, agentrun.SendRequest{
					RunID:             active.RunID,
					Message:           msg,
					StreamingBehavior: behavior,
				})
				if sendErr != nil && behavior == "" && strings.Contains(strings.ToLower(sendErr.Error()), "already processing") {
					// Agent is still mid-tool-loop despite transient idle state: queue as followUp
					// instead of falling through and spawning a duplicate subprocess.
					sendSnap, sendErr = mgr.Send(ctx, agentrun.SendRequest{
						RunID:             active.RunID,
						Message:           msg,
						StreamingBehavior: "followUp",
					})
				}
				if sendErr == nil {
					snap = sendSnap
					continued = "warm-run"
					dispatched = true
				}
			}
		}
	}

	// 2. Cold session resume using persisted LastSessionID (skip if caller explicitly switched source).
	if !dispatched && !data.ResetSession && thread.LastSessionID != "" {
		sourceCompatible := !explicitSource || thread.Source == "" || strings.EqualFold(thread.Source, source)
		if sourceCompatible {
			resumeSource := heroBotResolveSource(thread.Source, source)
			resumeSnap, resumeErr := mgr.Start(ctx, agentrun.StartRequest{
				Source:      resumeSource,
				SessionID:   thread.LastSessionID,
				ProjectPath: workDir,
				Provider:    provider,
				Model:       model,
				HeroID:      heroID,
				Requester:   "hero-bot",
				Title:       strings.TrimSpace(h.Name) + " Bot",
				Prompt:      msg,
			})
			if resumeErr == nil {
				snap = resumeSnap
				source = resumeSource
				continued = "resumed-session"
				dispatched = true
			}
		}
	}

	// 3. Fresh headless session with Hero CHARTER + recent turns digest.
	if !dispatched {
		prompt := buildHeroDigestPrompt(h, charter, thread.Turns, msg)
		if len(thread.Turns) > 0 && !data.ResetSession {
			continued = "fresh-with-digest"
		} else {
			continued = "fresh"
		}
		startSnap, startErr := mgr.Start(ctx, agentrun.StartRequest{
			Source:      source,
			ProjectPath: workDir,
			Provider:    provider,
			Model:       model,
			HeroID:      heroID,
			Requester:   "hero-bot",
			Title:       strings.TrimSpace(h.Name) + " Bot",
			Prompt:      prompt,
		})
		if startErr != nil {
			return nil, startErr
		}
		snap = startSnap
	}

	nowMS := time.Now().UnixMilli()
	updatedThread, err := store.Update(heroID, func(cur *hero.BotThread) {
		cur.ActiveRunID = snap.RunID
		if snap.SessionID != "" {
			cur.LastSessionID = snap.SessionID
		}
		cur.Source = source
		cur.Provider = provider
		cur.Model = model
		cur.Turns = append(cur.Turns, hero.BotThreadTurn{
			Role:      "user",
			Text:      msg,
			Timestamp: nowMS,
			SessionID: snap.SessionID,
			RunID:     snap.RunID,
		})
	})
	if err != nil {
		return nil, err
	}
	return buildHeroChatState(updatedThread, &snap, continued), nil
}

func (ws *WshServer) HeroChatResetCommand(ctx context.Context, data wshrpc.HeroChatGetRequest) (*wshrpc.HeroChatState, error) {
	heroID := strings.TrimSpace(data.HeroId)
	if heroID == "" {
		return nil, fmt.Errorf("E_USAGE: heroId is required")
	}
	store := heroThreadStoreFn()
	thread, err := store.Get(heroID)
	if err != nil {
		return nil, err
	}
	// Pack P6b 档3: distill the old thread into a pending CommonText card
	// before it is wiped. Best-effort: a failing card write must never block
	// the user's explicit reset.
	if len(thread.Turns) > 0 {
		if err := heroResetDistillFn(ctx, heroID, thread); err != nil {
			log.Printf("herobot reset auto-distill for %s failed: %v", heroID, err)
		}
	}
	if active, ok := resolveActiveHeroRun(agentRunManager(), heroID, thread); ok {
		_, _ = agentRunManager().Close(active.RunID)
	}
	if err := store.Clear(heroID); err != nil {
		return nil, err
	}
	return &wshrpc.HeroChatState{
		HeroId:    heroID,
		Continued: "reset",
		UpdatedAt: time.Now().UnixMilli(),
	}, nil
}
