// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 派发队列的 RPC 面 + 后台 worker。
//
// 契约：提交（AgentSendCommand async:true）立即返回 dispatchid；投递在后台按
// 「就绪门 → 一次粘贴 → 回车 → hook 确认」执行；回执三段可查询（accepted/submitted/confirmed），
// failed 可按 dispatchid 重试（不新建记录）。桌面 / CLI / MCP / 将来手机端共用这套状态。

package wshserver

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"log"
	"path/filepath"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentdispatch"
	"github.com/wavetermdev/waveterm/pkg/agentgate"
	"github.com/wavetermdev/waveterm/pkg/agentstatus"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// async 投递的窗口：没有 UI 在等，可以把就绪门放宽到分钟级（pi 慢网络启动实测 40s+）。
// 是 var 而不是 const：单元测试把窗口缩到百毫秒级，真实默认不变。
var (
	asyncQuietWaitMs  = 120_000
	asyncSubmitWaitMs = 600_000
	asyncJobTimeout   = 30 * time.Minute
)

func asyncSendParams(params sendParams) sendParams {
	if params.WaitMs < asyncQuietWaitMs {
		params.WaitMs = asyncQuietWaitMs
	}
	if params.SubmitWaitMs < asyncSubmitWaitMs {
		params.SubmitWaitMs = asyncSubmitWaitMs
	}
	return params
}

// runAgentDispatch 是 worker 入口：由 async 分支或 retry 启动。
func runAgentDispatch(rec agentdispatch.Record, text string, params sendParams) {
	params = asyncSendParams(params)
	store := agentdispatch.DefaultStore
	if err := store.Transition(rec.DispatchId, agentdispatch.StateDelivering, ""); err != nil {
		log.Printf("[agentdispatch] %s transition failed: %v", rec.DispatchId, err)
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), asyncJobTimeout)
	defer cancel()

	fail := func(format string, args ...any) {
		msg := fmt.Sprintf(format, args...)
		log.Printf("[agentdispatch] %s failed: %s", rec.DispatchId, msg)
		_ = store.Transition(rec.DispatchId, agentdispatch.StateFailed, msg)
	}

	blockObj, err := wstore.DBMustGet[*waveobj.Block](ctx, rec.BlockId)
	if err != nil {
		fail("E_NOT_FOUND: block %q not found", rec.BlockId)
		return
	}
	if view := blockObj.Meta.GetString(waveobj.MetaKey_View, ""); view != "term" {
		fail("E_BLOCK_NOT_READY: block %q is view %q, not a term block", rec.BlockId, view)
		return
	}
	if conn := strings.TrimSpace(blockObj.Meta.GetString(waveobj.MetaKey_Connection, "")); conn != "" && conn != "local" {
		fail("E_UNSUPPORTED: block %q runs on connection %q (local only)", rec.BlockId, conn)
		return
	}

	progress := &deliveryProgress{
		OnAccepted: func() {
			store.Update(rec.DispatchId, func(r *agentdispatch.Record) { r.AcceptedAt = time.Now().UnixMilli() })
		},
		OnSubmitted: func(retries int, confirmed bool) {
			store.Update(rec.DispatchId, func(r *agentdispatch.Record) {
				r.SubmitRetries = retries
				r.SubmittedAt = time.Now().UnixMilli()
				if !confirmed && r.Error == "" {
					r.Error = "submit-unconfirmed"
				}
			})
		},
	}
	store.Update(rec.DispatchId, func(r *agentdispatch.Record) { r.Attempts++ })

	provider := strings.TrimSpace(blockObj.Meta.GetString("agent:provider", ""))
	for {
		result, err := deliverAgentSend(ctx, rec.BlockId, blockObj, text, params, progress)
		var gateErr *gateBlockedError
		if errors.As(err, &gateErr) {
			// Startup interaction gate: nothing was written to the PTY. Suspend
			// as waiting_user, push the reason to the board (agentstatus) and
			// keep a low-frequency resume watch in THIS worker (single deliverer).
			_ = store.SetGate(rec.DispatchId, gateErr.Decision.Kind, gateErr.Decision.Summary, gateErr.Decision.Detector, gateErr.Screen)
			if terr := store.Transition(rec.DispatchId, agentdispatch.StateWaitingUser, ""); terr != nil {
				log.Printf("[agentdispatch] %s enter waiting_user failed: %v", rec.DispatchId, terr)
				return
			}
			reportGateBlocked(rec.BlockId, provider, gateErr.Decision)
			log.Printf(
				"[agentdispatch] %s waiting_user kind=%s detector=%s summary=%q",
				rec.DispatchId, gateErr.Decision.Kind, gateErr.Decision.Detector, gateErr.Decision.Summary,
			)
			outcome := waitForUserResume(ctx, store, rec.DispatchId, blockObj, provider, gateErr.Decision, gateErr.BlockedHash)
			releaseGateBlock(rec.BlockId)
			switch outcome {
			case resumeManual:
				// The user handled the prompt and asked to send now: skip the
				// gate decision for this attempt, but keep the quiet window.
				params.gateBypass = true
			case resumeAuto:
			default:
				fail("E_WAITING_USER_TIMEOUT: startup gate kind=%q never resolved within %v", gateErr.Decision.Kind, asyncJobTimeout)
				return
			}
			if terr := store.Transition(rec.DispatchId, agentdispatch.StateDelivering, ""); terr != nil {
				log.Printf("[agentdispatch] %s resume transition failed: %v", rec.DispatchId, terr)
				return
			}
			continue
		}
		if err != nil {
			fail("%v", err)
			return
		}
		state, msg := dispatchFinalState(result)
		log.Printf(
			"[agentdispatch] %s delivered confirmed=%v retries=%d -> state=%s err=%q",
			rec.DispatchId, result.SubmitConfirmed, result.SubmitRetries, state, msg,
		)
		_ = store.Transition(rec.DispatchId, state, msg)
		return
	}
}

// dispatchFinalState 把投递结果映射成回执终态。未确认必须落 failed（可 AgentDispatchRetry 重试），
// 绝不能用 StateConfirmed —— Store.Transition 在 confirmed 分支会把 Error 清空，等于谎报成功，
// UI / CLI / MCP 再也拿不到失败信号（2026-11-23 真机事故）。
func dispatchFinalState(result *wshrpc.AgentSendResult) (agentdispatch.State, string) {
	if result != nil && result.SubmitConfirmed {
		return agentdispatch.StateConfirmed, ""
	}
	retries := 0
	if result != nil {
		retries = result.SubmitRetries
	}
	return agentdispatch.StateFailed, fmt.Sprintf(
		"E_SUBMIT_UNCONFIRMED: the TUI never confirmed the submit after %d retries; retry once the agent TUI is ready (AgentDispatchRetry)",
		retries,
	)
}

// ---- RPC 面 ----

func (ws *WshServer) AgentDispatchListCommand(ctx context.Context, data wshrpc.AgentDispatchListRequest) ([]agentdispatch.Record, error) {
	return agentdispatch.DefaultStore.List(strings.TrimSpace(data.BlockId), data.Limit), nil
}

func (ws *WshServer) AgentDispatchGetCommand(ctx context.Context, data wshrpc.AgentDispatchGetRequest) (*agentdispatch.Record, error) {
	id := strings.TrimSpace(data.DispatchId)
	if id == "" {
		return nil, fmt.Errorf("E_USAGE: dispatchid is required")
	}
	rec, ok := agentdispatch.DefaultStore.Get(id)
	if !ok {
		return nil, fmt.Errorf("E_NOT_FOUND: dispatch %q not found", id)
	}
	return &rec, nil
}

func (ws *WshServer) AgentDispatchRetryCommand(ctx context.Context, data wshrpc.AgentDispatchRetryRequest) (*agentdispatch.Record, error) {
	id := strings.TrimSpace(data.DispatchId)
	if id == "" {
		return nil, fmt.Errorf("E_USAGE: dispatchid is required")
	}
	// waiting_user = "I handled the prompt, send now": signal the owning worker
	// (never start a second delivery, that would double-post the message).
	if cur, ok := agentdispatch.DefaultStore.Get(id); ok && cur.State == agentdispatch.StateWaitingUser {
		if !agentdispatch.DefaultStore.RequestResume(id) {
			return nil, fmt.Errorf("E_INVALID_STATE: dispatch %q already has a resume in flight", id)
		}
		updated, _ := agentdispatch.DefaultStore.Get(id)
		return &updated, nil
	}
	rec, err := agentdispatch.DefaultStore.Retry(id)
	if err != nil {
		return nil, err
	}
	text, decErr := base64.StdEncoding.DecodeString(rec.Text64)
	if decErr != nil {
		_ = agentdispatch.DefaultStore.Transition(id, agentdispatch.StateFailed, "E_USAGE: stored text is not base64")
		return nil, fmt.Errorf("E_USAGE: stored text is not base64: %w", decErr)
	}
	params, normErr := normalizeSendParams(wshrpc.AgentSendRequest{Submit: boolPtr(true)})
	if normErr != nil {
		return nil, normErr
	}
	go runAgentDispatch(rec, string(text), params)
	return &rec, nil
}

func boolPtr(v bool) *bool { return &v }

// AgentDispatchDiagnosticCommand renders the paste-ready diagnostic pack for a
// dispatch (redacted screen + local rule/plugin paths + templates). It never
// exposes credentials: screen lines go through agentgate's redactor.
func (ws *WshServer) AgentDispatchDiagnosticCommand(ctx context.Context, data wshrpc.AgentDispatchDiagnosticRequest) (*wshrpc.AgentDispatchDiagnosticResult, error) {
	id := strings.TrimSpace(data.DispatchId)
	if id == "" {
		return nil, fmt.Errorf("E_USAGE: dispatchid is required")
	}
	rec, ok := agentdispatch.DefaultStore.Get(id)
	if !ok {
		return nil, fmt.Errorf("E_NOT_FOUND: dispatch %q not found", id)
	}
	diag := agentgate.GateDiagnostic{
		Version:      1,
		BlockId:      rec.BlockId,
		TabId:        rec.TabId,
		DispatchId:   rec.DispatchId,
		ElapsedMs:    time.Now().UnixMilli() - rec.CreatedAt,
		Decision:     agentgate.GateDecision{State: agentgate.StateBlocked, Kind: rec.GateKind, Summary: rec.GateSummary, Detector: rec.GateDetector},
		ScreenLines:  append([]string(nil), rec.ScreenExcerpt...),
		RulesDir:     filepath.Join(wavebase.GetWaveConfigDir(), "agent-gates"),
		DetectorsDir: filepath.Join(wavebase.GetWaveConfigDir(), "plugins", "gate-detectors"),
	}
	if rec.GateKind == "" {
		diag.Decision.Kind = agentgate.KindUnknown
	}
	if diag.Decision.Summary == "" {
		diag.Decision.Summary = "startup gate (no summary recorded)"
	}
	// Refresh against the live block when it still exists: newer screen and meta.
	if blk, err := wstore.DBMustGet[*waveobj.Block](ctx, rec.BlockId); err == nil {
		diag.Provider = blk.Meta.GetString("agent:provider", "")
		diag.Profile = blk.Meta.GetString("agent:profile", "")
		diag.Cmd = blk.Meta.GetString(waveobj.MetaKey_Cmd, "")
		if args := blk.Meta.GetString(waveobj.MetaKey_CmdArgs, ""); args != "" {
			diag.Args = strings.Fields(args)
		}
		if snap, ok := readGateSnapshot(ctx, blk); ok {
			diag.ScreenLines = snap.Lines
			diag.InAltScreen = snap.InAltScreen
		}
		if st := agentstatus.Get(rec.BlockId); st != nil {
			diag.HookSeen = true
			diag.HookState = st.State
		}
	}
	return &wshrpc.AgentDispatchDiagnosticResult{
		Version:        wshrpc.AgentControlVersion,
		DispatchId:     rec.DispatchId,
		DiagnosticText: agentgate.FormatDiagnosticForAgent(diag),
	}, nil
}
