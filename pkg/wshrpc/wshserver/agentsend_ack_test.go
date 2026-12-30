// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"testing"
	"time"
)

// N-1230-agentsend-ack-spin-fix: confirmSubmit 的 ack 等待循环里 agent 分支
// 只查一次内存 map（agentStatusConfirmsSubmit）就立刻回到循环头——没有任何
// sleep/yield。每个 ack 窗口（默认 700ms）烧满一个核；INBOX #15① 实测 28-42 次
// 重试即 20-30s 全核自旋。本契约锁定：agent 分支轮询必须带 ≥sendPollInterval
// 的间隔（非 agent 分支的 termOutputMoved 内部本就有 100ms 轮询）。
//
// 判定：200ms ack 窗口内（外加窗口头一次外层检查）状态查询次数必须 ≤10；
// 忙等实现会达到数万次（确定性红），带 100ms 间隔的实现约 2-3 次。
func TestConfirmSubmitAckLoopDoesNotSpin(t *testing.T) {
	setupGateStore(t)
	resetSendGateSeams()

	polls := 0
	agentStatusConfirmsSubmitFn = func(blockId string, baselineSeq int64) bool {
		polls++
		return false
	}
	sendInputReadyFn = func(ctx context.Context, blockId string, data []byte) error {
		return nil
	}
	t.Cleanup(func() {
		agentStatusConfirmsSubmitFn = agentStatusConfirmsSubmit
		resetSendGateSeams()
	})

	start := time.Now()
	retries, confirmed := confirmSubmit(context.Background(), "blk-ackspin-n1230", sendParams{
		SubmitWaitMs:   100, // 早于 ack 窗口到期：第一轮 ack 窗口结束后即收口
		SubmitVerifyMs: 200,
	}, true)
	elapsed := time.Since(start)

	if confirmed {
		t.Fatal("no status report exists, submit cannot be confirmed")
	}
	if retries < 1 {
		t.Fatalf("expected at least one CR attempt, got retries=%d", retries)
	}
	if elapsed < 200*time.Millisecond {
		t.Fatalf("ack window must elapse, took %v", elapsed)
	}
	if polls > 10 {
		t.Fatalf("ack loop busy-spun for agent blocks: %d status polls within a %dms window (want <=10 with 100ms poll interval)", polls, 200)
	}
	t.Logf("polls=%d elapsed=%v retries=%d", polls, elapsed, retries)
}
