// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

// N-1231-hubact-human-gate-guard（2026-12-31 第 99 轮）：hubact 人审翻转类
// actionKey（accept_g7/authorize/decide/approve）的 agent 门契约。
//
// 背景：hub act 是文档化 agent 面（agentscope hubact=Data，其余 actionKey 与
// dry-run 预览合法），但人审翻转类 Confirm=true 必须来自 in-app 人工操作——
// 外部 agent token 自我接受 G7 / 自我授权人审门 / 自我批准 AskUser 权限请求
// 是定义上的权限提升（auth_commands.go requireInApp 注释原文）。
// RpcResponseHandler 字段私有、withRespHandler 未导出，包测试无法构造真实
// agent caller，故经 hubActCallerIsAgentFn seam 锁定守卫（缺调用型缺口，
// 红证为静态锚点实证：改前 hub.go 无 human-gate 守卫，见 loop/red/）。

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// stubHubActCaller pins the agent-caller seam for one test and restores it.
func stubHubActCaller(t *testing.T, agentCaller bool) {
	t.Helper()
	orig := hubActCallerIsAgentFn
	hubActCallerIsAgentFn = func(context.Context) bool { return agentCaller }
	t.Cleanup(func() { hubActCallerIsAgentFn = orig })
}

// stubHubManagerSentinel replaces the manager seam with a sentinel error so
// guard-pass tests can prove the request got PAST the guard (and past the
// usage validation) without needing a mounted hub manager.
func stubHubManagerSentinel(t *testing.T) error {
	t.Helper()
	sentinel := errors.New("sentinel: manager reached")
	orig := hubManagerFn
	hubManagerFn = func() (*hub.Manager, error) { return nil, sentinel }
	t.Cleanup(func() { hubManagerFn = orig })
	return sentinel
}

// TestHubActHumanGateGuardRefusesAgentConfirm: an agent caller confirming any
// human-gate actionKey must be refused with E_FORBIDDEN before the hub manager
// is touched (self-confirming G7 / gate authorize / human decide / ask-user
// approve is privilege escalation by definition).
func TestHubActHumanGateGuardRefusesAgentConfirm(t *testing.T) {
	stubHubActCaller(t, true)
	// The refusal must fire before the manager is touched, but keep the sentinel
	// stub anyway so a regression that skips the guard fails loudly instead of
	// reaching a real manager.
	stubHubManagerSentinel(t)
	ws := &WshServer{}
	for _, actionKey := range []string{"accept_g7", "authorize", "decide", "approve"} {
		_, err := ws.HubActCommand(context.Background(), wshrpc.HubApplyRequest{
			RecordId:  "rec-1",
			ActionKey: actionKey,
			Confirm:   true,
		})
		if err == nil {
			t.Fatalf("actionKey %q: agent confirm accepted, want E_FORBIDDEN", actionKey)
		}
		if !strings.Contains(err.Error(), "E_FORBIDDEN") {
			t.Fatalf("actionKey %q: error = %v, want E_FORBIDDEN", actionKey, err)
		}
		if !strings.Contains(err.Error(), "human gates") {
			t.Fatalf("actionKey %q: error = %v, want it to name the human-gate refusal", actionKey, err)
		}
	}
}

// TestHubActHumanGateGuardAllowsAgentDryRun: dry-run previews stay
// agent-usable (agentguide documents "Dry-run by default") — Confirm=false on
// a human-gate actionKey passes the guard (the sentinel manager error proves
// the request went past the guard into the manager layer).
func TestHubActHumanGateGuardAllowsAgentDryRun(t *testing.T) {
	stubHubActCaller(t, true)
	sentinel := stubHubManagerSentinel(t)
	ws := &WshServer{}
	for _, actionKey := range []string{"accept_g7", "authorize", "decide", "approve"} {
		_, err := ws.HubActCommand(context.Background(), wshrpc.HubApplyRequest{
			RecordId:  "rec-1",
			ActionKey: actionKey,
			Confirm:   false,
		})
		if err == nil || !errors.Is(err, sentinel) {
			t.Fatalf("actionKey %q: error = %v, want the sentinel manager error (guard must pass dry-run)", actionKey, err)
		}
	}
}

// TestHubActHumanGateGuardAllowsInAppConfirm: the in-app (non-agent) caller
// confirms human-gate actions freely — the deck/cockpit/hero-hover surfaces
// all run in-app, so the guard must never block the desktop UI.
func TestHubActHumanGateGuardAllowsInAppConfirm(t *testing.T) {
	stubHubActCaller(t, false)
	sentinel := stubHubManagerSentinel(t)
	ws := &WshServer{}
	_, err := ws.HubActCommand(context.Background(), wshrpc.HubApplyRequest{
		RecordId:  "rec-1",
		ActionKey: "accept_g7",
		Confirm:   true,
	})
	if err == nil || !errors.Is(err, sentinel) {
		t.Fatalf("error = %v, want the sentinel manager error (in-app confirm must pass the guard)", err)
	}
}

// TestHubActHumanGateGuardTable pins the guard table: exactly the four
// human-gate actionKeys, so ordinary agent-usable writebacks (submit/enqueue/
// reject etc.) never regress behind the in-app gate.
func TestHubActHumanGateGuardTable(t *testing.T) {
	for _, k := range []string{"accept_g7", "authorize", "decide", "approve"} {
		if !hubActHumanGateActions[k] {
			t.Fatalf("actionKey %q missing from hubActHumanGateActions", k)
		}
	}
	for _, k := range []string{"submit", "enqueue", "reject", "reject_g7", "propose", "respond"} {
		if hubActHumanGateActions[k] {
			t.Fatalf("actionKey %q must stay agent-usable (not a human-gate flip)", k)
		}
	}
}
