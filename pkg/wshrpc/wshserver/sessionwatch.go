// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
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
		r.SetSourceRunningFn(func(blockId string) bool {
			st := blockcontroller.GetBlockControllerRuntimeStatus(blockId)
			// No controller object at all (block gone / never had a proc) counts
			// as dead for the recycle decision; a live one must be running.
			return st == nil || st.ShellProcStatus == blockcontroller.Status_Running
		})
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
