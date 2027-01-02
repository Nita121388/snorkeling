// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/commontextstore"
	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/sessionwatch"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

var sessionWatchOnce sync.Once

// ensureSessionWatch lazily wires the process-level subscription registry:
// the wake-up seam rides AgentSendCommand{Async:true} (the proven agent wake
// channel — 400ms quiet window, busy queueing and the waiting_user gate are
// all solved there), and the event source subscribes through the same
// in-process bare rpc client blockcontroller uses. Init happens on first RPC
// (not at process start) to avoid startup-order races.
// sourceRunningForRecycle reports whether the target block's controller is
// confirmed running, for the owner-dead recycle decision: no controller
// object at all (block gone / never had a proc) counts as dead; a live one
// must be running.
func sourceRunningForRecycle(blockId string) bool {
	st := blockcontroller.GetBlockControllerRuntimeStatus(blockId)
	// No controller object at all (block gone / never had a proc) counts
	// as dead for the recycle decision; a live one must be running.
	return st != nil && st.ShellProcStatus == blockcontroller.Status_Running
}

func ensureSessionWatch() {
	sessionWatchOnce.Do(func() {
		r := sessionwatch.GetRegistry()
		r.SetNotifyFn(func(ctx context.Context, blockId string, text string) error {
			_, err := WshServerImpl.AgentSendCommand(ctx, wshrpc.AgentSendRequest{
				BlockId: blockId,
				Text:    text,
				Async:   true,
			})
			return err
		})
		r.SetSourceRunningFn(sourceRunningForRecycle)
		r.Start(context.Background(), &bareRpcEventSource{rpc: wshclient.GetBareRpcClient()})
		// Headless run state changes ride the same broker; wire the publisher
		// here so `session watch` consumers see them from first use.
		ensureAgentRunEventBridge()
	})
}

// bareRpcEventSource adapts the in-process bare rpc client (EventListener +
// eventsub) to the sessionwatch event source seam — the same route shape
// blockcontroller/jobcontroller already use for backend-internal events.
type bareRpcEventSource struct {
	rpc *wshutil.WshRpc
}

func (s *bareRpcEventSource) On(event string, fn func(*wps.WaveEvent)) string {
	return s.rpc.EventListener.On(event, fn)
}

func (s *bareRpcEventSource) Subscribe(req wps.SubscriptionRequest) {
	_ = wshclient.EventSubCommand(s.rpc, req, nil)
}

// resolveWatchBlockId resolves "this" against the calling block (the same
// convention as agent send).
func resolveWatchBlockId(ctx context.Context, id string, field string) (string, error) {
	trimmed := strings.TrimSpace(id)
	if trimmed != "this" {
		return trimmed, nil
	}
	resolved := ""
	if handler := wshutil.GetRpcResponseHandlerFromContext(ctx); handler != nil {
		resolved = strings.TrimSpace(handler.GetRpcContext().BlockId)
	}
	if resolved == "" {
		return "", fmt.Errorf("E_NOT_FOUND: 'this' requires running inside a block (%s)", field)
	}
	return resolved, nil
}

// SessionWatchCommand registers (or idempotently re-finds) a session event
// subscription (`wsh session watch`, N-1210 P0).
func (ws *WshServer) SessionWatchCommand(ctx context.Context, data wshrpc.SessionWatchRequest) (*wshrpc.SessionWatchResult, error) {
	ensureSessionWatch()
	owner, err := resolveWatchBlockId(ctx, data.OwnerBlockId, "owner")
	if err != nil {
		return nil, err
	}
	if owner == "" {
		return nil, fmt.Errorf("E_USAGE: owner block is required (use 'this' for the calling block)")
	}
	data.OwnerBlockId = owner
	notify := strings.TrimSpace(data.NotifyBlockId)
	if notify == "" {
		data.NotifyBlockId = owner
	} else if notify == "this" {
		// Only resolve --notify when it is explicitly "this"; the default
		// (owner) was already resolved above.
		resolved, err := resolveWatchBlockId(ctx, data.NotifyBlockId, "notify")
		if err != nil {
			return nil, err
		}
		data.NotifyBlockId = resolved
	}
	return sessionwatch.GetRegistry().Subscribe(data)
}

// SessionWatchListCommand lists active watches with delivery stats.
func (ws *WshServer) SessionWatchListCommand(ctx context.Context, data wshrpc.SessionWatchListRequest) (*wshrpc.SessionWatchListResult, error) {
	ensureSessionWatch()
	owner, err := resolveWatchBlockId(ctx, data.OwnerBlockId, "owner")
	if err != nil {
		return nil, err
	}
	return sessionwatch.GetRegistry().List(owner), nil
}

// SessionWatchCancelCommand cancels one watch or every watch of an owner.
// Idempotent by design: repeating a cancel is ok, not an error.
func (ws *WshServer) SessionWatchCancelCommand(ctx context.Context, data wshrpc.SessionWatchCancelRequest) (*wshrpc.SessionWatchCancelResult, error) {
	ensureSessionWatch()
	if data.All {
		owner, err := resolveWatchBlockId(ctx, data.OwnerBlockId, "owner")
		if err != nil {
			return nil, err
		}
		if owner == "" {
			return nil, fmt.Errorf("E_USAGE: --cancel-all requires --owner")
		}
		return sessionwatch.GetRegistry().CancelAll(owner), nil
	}
	watchId := strings.TrimSpace(data.WatchId)
	if watchId == "" {
		return nil, fmt.Errorf("E_USAGE: --cancel <watchid> is required")
	}
	return sessionwatch.GetRegistry().Cancel(watchId), nil
}

// SessionWatchRenewCommand explicitly extends one watch lease.
func (ws *WshServer) SessionWatchRenewCommand(ctx context.Context, data wshrpc.SessionWatchRenewRequest) (*wshrpc.SessionWatchRenewResult, error) {
	ensureSessionWatch()
	watchId := strings.TrimSpace(data.WatchId)
	if watchId == "" {
		return nil, fmt.Errorf("E_USAGE: --renew <watchid> is required")
	}
	return sessionwatch.GetRegistry().Renew(watchId, data.LeaseMs)
}

// ---------------------------------------------------------------------------
// Session DAG (ADE control plane A6 part 2): persistent session-outcome
// rules over <WaveDataDir>/session-dags.json.
// ---------------------------------------------------------------------------

var (
	// sessionDAGManagerFn is the manager indirection; production lazily wires
	// the shared trigger dispatcher (anti-ping-pong guardrails), the Hero Bot
	// wake seam and a high-risk pending CommonText card as the hub-enqueue
	// destination. Tests swap it for an offline store.
	sessionDAGManagerFn = func() *sessionwatch.SessionDAGManager {
		if sessionDAGManager == nil {
			sessionDAGManager = newProductionSessionDAGManager()
		}
		return sessionDAGManager
	}
	sessionDAGManager *sessionwatch.SessionDAGManager
)

// newProductionSessionDAGManager wires the delivery seams the A6 design
// mandates: hero-dispatch rides the SAME hub.TriggerDispatcher as the Hub
// writeback path (idempotency key + per-Hero cooldown, design red line), the
// wake itself is HeroChatSendCommand, and hub-enqueue escalations land as a
// pending-review CommonText card (the unified approval queue's high-risk
// pending record surface).
func newProductionSessionDAGManager() *sessionwatch.SessionDAGManager {
	return sessionwatch.NewSessionDAGManager(
		sessionwatch.DefaultSessionDAGStore(),
		hubTriggerDispatcherFn(),
		func(ctx context.Context, heroID, prompt string, _ *hub.ApplyResult) (string, error) {
			chatState, err := WshServerImpl.HeroChatSendCommand(ctx, wshrpc.HeroChatSendRequest{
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
		},
		func(ctx context.Context, rule sessionwatch.SessionDAGRule, event sessionwatch.SessionDAGTerminalEvent) error {
			title := fmt.Sprintf("[DAG %s] upstream %s: %s", rule.ID, event.Outcome, event.Summary)
			if title == "" {
				title = fmt.Sprintf("Session DAG rule %s fired", rule.ID)
			}
			_, err := commontextstore.CreatePending(ctx, commontextstore.CreatePendingRequest{
				Title:     title,
				Text:      event.Summary,
				Tags:      []string{"sessiondag", "risk:" + event.Risk},
				AgentName: "sessiondag",
			})
			return err
		},
	)
}

func sessionDAGRuleToRPC(r sessionwatch.SessionDAGRule) wshrpc.SessionDAGRuleDTO {
	return wshrpc.SessionDAGRuleDTO{
		Id:              r.ID,
		WaitSessionId:   r.WaitSessionID,
		WaitOutcome:     r.WaitOutcome,
		ThenAction:      r.ThenAction,
		TargetHeroId:    r.TargetHeroID,
		PromptText:      r.PromptText,
		OnFailureAction: r.OnFailureAction,
		Status:          r.Status,
		CreatedAt:       r.CreatedAt,
		FiredAt:         r.FiredAt,
	}
}

// SessionDAGCreateCommand creates one armed session DAG rule (validated and
// persisted by the manager; defaults land in the manager, not here).
func (ws *WshServer) SessionDAGCreateCommand(_ context.Context, data wshrpc.SessionDAGCreateRequest) (*wshrpc.SessionDAGRuleDTO, error) {
	waitOutcome := strings.TrimSpace(data.WaitOutcome)
	if waitOutcome == "" {
		waitOutcome = sessionwatch.DAGWaitOutcomeDone
	}
	thenAction := strings.TrimSpace(data.ThenAction)
	if thenAction == "" {
		thenAction = sessionwatch.DAGActionHeroDispatch
	}
	rule, err := sessionDAGManagerFn().Create(sessionwatch.SessionDAGRule{
		ID:              data.Id,
		WaitSessionID:   data.WaitSessionId,
		WaitOutcome:     waitOutcome,
		ThenAction:      thenAction,
		TargetHeroID:    data.TargetHeroId,
		PromptText:      data.PromptText,
		OnFailureAction: data.OnFailureAction,
	})
	if err != nil {
		return nil, err
	}
	out := sessionDAGRuleToRPC(rule)
	return &out, nil
}

// SessionDAGListCommand lists persisted rules (all statuses), optionally
// narrowed to one upstream session.
func (ws *WshServer) SessionDAGListCommand(_ context.Context, data wshrpc.SessionDAGListRequest) (*wshrpc.SessionDAGListResult, error) {
	rules, err := sessionDAGManagerFn().List()
	if err != nil {
		return nil, err
	}
	filter := strings.TrimSpace(data.WaitSessionId)
	out := wshrpc.SessionDAGListResult{Rules: []wshrpc.SessionDAGRuleDTO{}}
	for _, r := range rules {
		if filter != "" && r.WaitSessionID != filter {
			continue
		}
		out.Rules = append(out.Rules, sessionDAGRuleToRPC(r))
	}
	return &out, nil
}

// SessionDAGCancelCommand disarms one armed rule by id.
func (ws *WshServer) SessionDAGCancelCommand(_ context.Context, data wshrpc.SessionDAGCancelRequest) (*wshrpc.SessionDAGRuleDTO, error) {
	id := strings.TrimSpace(data.Id)
	if id == "" {
		return nil, fmt.Errorf("E_USAGE: rule id is required")
	}
	rule, err := sessionDAGManagerFn().Cancel(id)
	if err != nil {
		return nil, err
	}
	out := sessionDAGRuleToRPC(rule)
	return &out, nil
}
