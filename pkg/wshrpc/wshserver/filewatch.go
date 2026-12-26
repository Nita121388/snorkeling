// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/filewatch"
	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

var (
	fileWatchMu      sync.Mutex
	fileWatchManager *filewatch.Manager
	// fileWatchManagerFn is the manager indirection; production lazily wires
	// the shared TriggerDispatcher and HeroChatSendCommand seam. Tests swap it.
	fileWatchManagerFn = func() (*filewatch.Manager, error) {
		fileWatchMu.Lock()
		defer fileWatchMu.Unlock()
		if fileWatchManager == nil {
			mgr := filewatch.NewManager(
				filewatch.DefaultStorePath(),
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
			)
			if err := mgr.Start(); err != nil {
				return nil, err
			}
			fileWatchManager = mgr
		}
		return fileWatchManager, nil
	}
)

func fileWatchInfoToRPC(info filewatch.FileWatchInfo) wshrpc.FileWatchInfoDTO {
	return wshrpc.FileWatchInfoDTO{
		Id:         info.Spec.ID,
		Path:       info.Spec.Path,
		HeroId:     info.Spec.HeroID,
		Prompt:     info.Spec.Prompt,
		DebounceMs: info.Spec.DebounceMs,
		CreatedAt:  info.Spec.CreatedAt,
		Stats: wshrpc.FileWatchStatsDTO{
			FiredCount:      info.Stats.FiredCount,
			CoalescedCount:  info.Stats.CoalescedCount,
			UnchangedCount:  info.Stats.UnchangedCount,
			SkippedCooldown: info.Stats.SkippedCooldown,
			LastFiredAt:     info.Stats.LastFiredAt,
			LastHash:        info.Stats.LastHash,
			LastRunId:       info.Stats.LastRunID,
			LastError:       info.Stats.LastError,
		},
	}
}

// FileWatchAddCommand registers or updates a file-watch -> Hero wake rule.
func (ws *WshServer) FileWatchAddCommand(_ context.Context, data wshrpc.FileWatchAddRequest) (*wshrpc.FileWatchInfoDTO, error) {
	mgr, err := fileWatchManagerFn()
	if err != nil {
		return nil, err
	}
	info, err := mgr.Add(filewatch.FileWatchSpec{
		ID:         data.Id,
		Path:       data.Path,
		HeroID:     data.HeroId,
		Prompt:     data.Prompt,
		DebounceMs: data.DebounceMs,
	})
	if err != nil {
		return nil, err
	}
	out := fileWatchInfoToRPC(info)
	return &out, nil
}

// FileWatchListCommand lists active file-watch rules with delivery stats.
func (ws *WshServer) FileWatchListCommand(_ context.Context, data wshrpc.FileWatchListRequest) (*wshrpc.FileWatchListResult, error) {
	mgr, err := fileWatchManagerFn()
	if err != nil {
		return nil, err
	}
	items := mgr.List(strings.TrimSpace(data.HeroId))
	out := &wshrpc.FileWatchListResult{Watches: make([]wshrpc.FileWatchInfoDTO, 0, len(items))}
	for _, it := range items {
		out.Watches = append(out.Watches, fileWatchInfoToRPC(it))
	}
	return out, nil
}

// FileWatchCancelCommand cancels a file-watch rule by ID (idempotent).
func (ws *WshServer) FileWatchCancelCommand(_ context.Context, data wshrpc.FileWatchCancelRequest) (*wshrpc.FileWatchCancelResult, error) {
	id := strings.TrimSpace(data.Id)
	if id == "" {
		return nil, fmt.Errorf("E_USAGE: watch id is required")
	}
	mgr, err := fileWatchManagerFn()
	if err != nil {
		return nil, err
	}
	removed, err := mgr.Cancel(id)
	if err != nil {
		return nil, err
	}
	return &wshrpc.FileWatchCancelResult{
		Id:      id,
		Removed: removed,
	}, nil
}
