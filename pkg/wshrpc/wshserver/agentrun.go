// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// agentRunManagerFn is the manager indirection. Production always resolves to
// agentrun.DefaultManager(); tests swap it for a manager built from fakes so
// the RPC surface is verifiable offline (never spawning a real agent).
var agentRunManagerFn = func() *agentrun.Manager { return agentrun.DefaultManager() }

func agentRunManager() *agentrun.Manager { return agentRunManagerFn() }

var agentRunBridgeOnce sync.Once

// ensureAgentRunEventBridge publishes one Event_AgentRun per real state
// transition of a headless run. Wired lazily from AgentRunStartCommand and the
// sessionwatch init so the broker never depends on process startup order.
func ensureAgentRunEventBridge() {
	agentRunBridgeOnce.Do(func() {
		mgr := agentrun.DefaultManager()
		mgr.SetEnvProvider(headlessAgentRunEnvProvider)
		mgr.SetOnStateChange(func(snap agentrun.RunSnapshot) {
			syncHeroBotRunSnapshot(snap)
			wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_AgentRun, Data: snap})
		})
		mgr.SetOnProgress(func(snap agentrun.RunSnapshot) {
			syncHeroBotRunSnapshot(snap)
			wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_AgentRun, Data: snap})
		})
	})
}

// ---------------------------------------------------------------------------
// conversions between pkg/agentrun types and the flat RPC DTOs
// ---------------------------------------------------------------------------

func agentRunUsageToRPC(u *chat.ChatUsage) *wshrpc.AgentRunUsage {
	if u == nil {
		return nil
	}
	return &wshrpc.AgentRunUsage{
		InputTokens:       u.InputTokens,
		OutputTokens:      u.OutputTokens,
		CacheReadTokens:   u.CacheReadTokens,
		CacheWriteTokens:  u.CacheWriteTokens,
		TotalCostUsd:      u.TotalCostUsd,
		ContextWindowMax:  u.ContextWindowMax,
		ContextWindowUsed: u.ContextWindowUsed,
	}
}

func agentRunSnapshotToRPC(s agentrun.RunSnapshot) wshrpc.AgentRunSnapshot {
	return wshrpc.AgentRunSnapshot{
		RunId:             s.RunID,
		Source:            s.Source,
		SessionId:         s.SessionID,
		SessionFile:       s.SessionFile,
		ProjectPath:       s.ProjectPath,
		Provider:          s.Provider,
		Model:             s.Model,
		HeroId:            s.HeroID,
		Requester:         s.Requester,
		Title:             s.Title,
		State:             string(s.State),
		PrevState:         string(s.PrevState),
		Phase:             string(s.Phase),
		AgentActive:       s.AgentActive,
		ToolName:          s.ToolName,
		TurnCount:         s.TurnCount,
		LastSeq:           s.LastSeq,
		LastAssistantText: s.LastAssistantText,
		Error:             s.Error,
		StderrTail:        s.StderrTail,
		LogPath:           s.LogPath,
		Usage:             agentRunUsageToRPC(s.Usage),
		CreatedAt:         s.CreatedAt,
		UpdatedAt:         s.UpdatedAt,
		StartedAt:         s.StartedAt,
		EndedAt:           s.EndedAt,
	}
}

func agentRunSnapshotsToRPC(snaps []agentrun.RunSnapshot) []wshrpc.AgentRunSnapshot {
	rtn := make([]wshrpc.AgentRunSnapshot, 0, len(snaps))
	for _, s := range snaps {
		rtn = append(rtn, agentRunSnapshotToRPC(s))
	}
	return rtn
}

func chatEventToRPC(evt chat.ChatEvent) wshrpc.AgentRunLogEvent {
	return wshrpc.AgentRunLogEvent{
		Seq:        evt.Seq,
		Type:       string(evt.Type),
		TurnId:     evt.TurnID,
		Text:       evt.Text,
		Role:       evt.Role,
		Usage:      agentRunUsageToRPC(evt.Usage),
		ToolName:   evt.ToolName,
		ToolCallId: evt.ToolCallID,
		ToolStatus: evt.ToolStatus,
		Detail:     evt.Detail,
		Error:      evt.Error,
		Notice:     evt.Notice,
		Persisted:  evt.Persisted,
		AskUserId:  evt.AskUserID,
	}
}

// decodeBase64Prompt resolves the two prompt transports (plain text / base64).
func decodeBase64Prompt(plain string, b64 string) (string, error) {
	if strings.TrimSpace(b64) == "" {
		return plain, nil
	}
	decoded, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return "", fmt.Errorf("%w: base64 payload is invalid: %v", agentrun.ErrUsage, err)
	}
	return string(decoded), nil
}

func requireRunId(runId string) (string, error) {
	trimmed := strings.TrimSpace(runId)
	if trimmed == "" {
		return "", fmt.Errorf("%w: runId is required", agentrun.ErrUsage)
	}
	return trimmed, nil
}

// ---------------------------------------------------------------------------
// RPC commands
// ---------------------------------------------------------------------------

// AgentRunStartCommand starts one headless agent run through pkg/agentrun. The
// profile/model pair is validated against the agent catalog first (same rules
// as agent launch), so a typo can never turn into arbitrary process execution.
// Returns immediately with the initial snapshot unless Wait is set.
func (ws *WshServer) AgentRunStartCommand(ctx context.Context, data wshrpc.AgentRunStartRequest) (*wshrpc.AgentRunSnapshot, error) {
	ensureAgentRunEventBridge()
	profile, resolvedModel, err := resolveLaunchProfile(data.Profile, data.Model)
	if err != nil {
		return nil, err
	}
	prompt, err := decodeBase64Prompt(data.Prompt, data.Prompt64)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(prompt) == "" {
		return nil, fmt.Errorf("%w: prompt is required (pass --prompt or --stdin)", agentrun.ErrUsage)
	}
	var timeout time.Duration
	if data.TimeoutMs > 0 {
		timeout = time.Duration(data.TimeoutMs) * time.Millisecond
	}
	snap, err := agentRunManager().Start(ctx, agentrun.StartRequest{
		Source:       profile.Name,
		SessionID:    strings.TrimSpace(data.SessionId),
		ProjectPath:  strings.TrimSpace(data.Cwd),
		Model:        resolvedModel,
		SessionDir:   strings.TrimSpace(data.SessionDir),
		HeroID:       strings.TrimSpace(data.HeroId),
		Requester:    strings.TrimSpace(data.Requester),
		Prompt:       prompt,
		NoExtensions: data.NoExtensions,
		Timeout:      timeout,
		Title:        strings.TrimSpace(data.Title),
	})
	if err != nil {
		return nil, err
	}
	if data.Wait {
		final, waitErr := agentRunManager().Wait(ctx, snap.RunID)
		rtn := agentRunSnapshotToRPC(final)
		if waitErr != nil {
			return &rtn, waitErr
		}
		return &rtn, nil
	}
	rtn := agentRunSnapshotToRPC(snap)
	return &rtn, nil
}

// AgentRunListCommand lists headless runs, newest first. Closed runs are
// filtered out unless All is set.
func (ws *WshServer) AgentRunListCommand(ctx context.Context, data wshrpc.AgentRunListRequest) ([]wshrpc.AgentRunSnapshot, error) {
	snaps := agentRunManager().List(agentrun.ListFilter{
		Source:     strings.TrimSpace(data.Source),
		State:      agentrun.RunState(strings.TrimSpace(data.State)),
		ActiveOnly: !data.All,
		Limit:      data.Limit,
	})
	// Always return a non-nil slice: a nil list marshals as null and breaks
	// callers that iterate without a guard.
	if snaps == nil {
		snaps = []agentrun.RunSnapshot{}
	}
	return agentRunSnapshotsToRPC(snaps), nil
}

// AgentRunGetCommand returns one run snapshot.
func (ws *WshServer) AgentRunGetCommand(ctx context.Context, data wshrpc.AgentRunGetRequest) (*wshrpc.AgentRunSnapshot, error) {
	runId, err := requireRunId(data.RunId)
	if err != nil {
		return nil, err
	}
	snap, ok := agentRunManager().Get(runId)
	if !ok {
		return nil, fmt.Errorf("%w: run %q", agentrun.ErrNotFound, runId)
	}
	rtn := agentRunSnapshotToRPC(snap)
	return &rtn, nil
}

// AgentRunLogsCommand returns a run's events after sinceSeq. Live sessions
// answer from their in-memory ring; overflowed or closed runs read the JSONL.
func (ws *WshServer) AgentRunLogsCommand(ctx context.Context, data wshrpc.AgentRunLogsRequest) (*wshrpc.AgentRunLogsResult, error) {
	runId, err := requireRunId(data.RunId)
	if err != nil {
		return nil, err
	}
	events, dropped, err := agentRunManager().Logs(runId, data.SinceSeq, data.Limit)
	if err != nil {
		return nil, err
	}
	rtn := &wshrpc.AgentRunLogsResult{
		Version: wshrpc.AgentControlVersion,
		RunId:   runId,
		Events:  make([]wshrpc.AgentRunLogEvent, 0, len(events)),
		Dropped: dropped,
	}
	for _, evt := range events {
		rtn.Events = append(rtn.Events, chatEventToRPC(evt))
	}
	return rtn, nil
}

// AgentRunSendCommand delivers another user message into a run. While a turn
// runs, StreamingBehavior must be steer/followUp (E_BUSY otherwise).
func (ws *WshServer) AgentRunSendCommand(ctx context.Context, data wshrpc.AgentRunSendRequest) (*wshrpc.AgentRunSnapshot, error) {
	runId, err := requireRunId(data.RunId)
	if err != nil {
		return nil, err
	}
	text, err := decodeBase64Prompt(data.Text, data.Text64)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(text) == "" {
		return nil, fmt.Errorf("%w: text is required (pass --text or --stdin)", agentrun.ErrUsage)
	}
	var timeout time.Duration
	if data.TimeoutMs > 0 {
		timeout = time.Duration(data.TimeoutMs) * time.Millisecond
	}
	snap, err := agentRunManager().Send(ctx, agentrun.SendRequest{
		RunID:             runId,
		Message:           text,
		StreamingBehavior: strings.TrimSpace(data.StreamingBehavior),
		Timeout:           timeout,
	})
	if err != nil {
		return nil, err
	}
	rtn := agentRunSnapshotToRPC(snap)
	if data.Wait {
		final, waitErr := agentRunManager().Wait(ctx, runId)
		rtn = agentRunSnapshotToRPC(final)
		if waitErr != nil {
			return &rtn, waitErr
		}
	}
	return &rtn, nil
}

// AgentRunAbortCommand interrupts the current turn of a run. Idempotent on a
// closed run.
func (ws *WshServer) AgentRunAbortCommand(ctx context.Context, data wshrpc.AgentRunAbortRequest) (*wshrpc.AgentRunSnapshot, error) {
	runId, err := requireRunId(data.RunId)
	if err != nil {
		return nil, err
	}
	snap, err := agentRunManager().Abort(ctx, runId)
	if err != nil {
		return nil, err
	}
	rtn := agentRunSnapshotToRPC(snap)
	return &rtn, nil
}

// AgentRunCloseCommand tears a run down (kills the subprocess, detaches).
// Idempotent on a closed run.
func (ws *WshServer) AgentRunCloseCommand(ctx context.Context, data wshrpc.AgentRunCloseRequest) (*wshrpc.AgentRunSnapshot, error) {
	runId, err := requireRunId(data.RunId)
	if err != nil {
		return nil, err
	}
	snap, err := agentRunManager().Close(runId)
	if err != nil {
		return nil, err
	}
	rtn := agentRunSnapshotToRPC(snap)
	return &rtn, nil
}

// AgentRunWaitCommand blocks until a headless run leaves the active states
// (idle / aborted / error / closed) or timeout expires, eliminating polling
// loops for orchestrator agents. When SettleMs > 0, transient idle dips
// between multi-turn tool calls must stay quiet for SettleMs before returning.
// When data.TimeoutMs expires while the run is still active, the current
// snapshot is returned with TimedOut=true (no transport error) so callers can
// emit structured timeout JSON and exit with code 3.
func (ws *WshServer) AgentRunWaitCommand(ctx context.Context, data wshrpc.AgentRunWaitRequest) (*wshrpc.AgentRunSnapshot, error) {
	runId, err := requireRunId(data.RunId)
	if err != nil {
		return nil, err
	}
	waitCtx := ctx
	var cancel context.CancelFunc
	if data.TimeoutMs > 0 {
		waitCtx, cancel = context.WithTimeout(ctx, time.Duration(data.TimeoutMs)*time.Millisecond)
		defer cancel()
	}
	var settle time.Duration
	if data.SettleMs > 0 {
		settle = time.Duration(data.SettleMs) * time.Millisecond
	}
	snap, err := agentRunManager().WaitSettled(waitCtx, runId, settle)
	if err != nil {
		if data.TimeoutMs > 0 && errors.Is(err, context.DeadlineExceeded) && snap.RunID != "" {
			rtn := agentRunSnapshotToRPC(snap)
			rtn.TimedOut = true
			return &rtn, nil
		}
		return nil, err
	}
	rtn := agentRunSnapshotToRPC(snap)
	return &rtn, nil
}
