// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1211-overview-timeline-history：per-block 状态环形历史（G2）的规则测试。
//
// 写点唯一性由「presented 变化才 append」锁定；容量由 200/块 + 全局 1MB LRU 锁定。
// 这些测试在 history.go 实现前是 not-implemented 红（build 失败），实现后转绿。

package agentstatus

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func histOf(t *testing.T, blockId string) []AgentStatusSegment {
	t.Helper()
	h := History([]string{blockId})[blockId]
	if h == nil {
		return nil
	}
	return h
}

// presented 变化（working→idle）才 append；关闭段的 state = 变化前的状态。
func TestHistoryAppendOnPresentedChange(t *testing.T) {
	ResetForTesting()
	setTestNow(1_700_000_000_000)

	if _, _, err := Report(AgentStatusReport{BlockId: "b1", Source: SourceHook, State: StateWorking, Seq: 1}, ""); err != nil {
		t.Fatalf("report: %v", err)
	}
	setTestNow(1_700_000_000_000 + 30_000)
	if _, _, err := Report(AgentStatusReport{BlockId: "b1", Source: SourceHook, State: StateIdle, Seq: 2}, ""); err != nil {
		t.Fatalf("report: %v", err)
	}

	h := histOf(t, "b1")
	if len(h) != 1 {
		t.Fatalf("expected 1 closed segment after working→idle, got %d (%+v)", len(h), h)
	}
	if h[0].State != StateWorking {
		t.Fatalf("closed segment state = %q, want %q", h[0].State, StateWorking)
	}
	if h[0].FromMs != 1_700_000_000_000 || h[0].ToMs != 1_700_000_000_000+30_000 {
		t.Fatalf("closed segment bounds = %+v", h[0])
	}
}

// 同 state 的重复上报（只动 UpdatedAt/ActiveSince）不许 append。
// 注意 sameStatus() 比较 seq：带新 seq 的同态上报会 emit（事件面要刷新徽章）。
// 不 append 的真实场景 = 无序列（Seq=0）同态重报 —— 历史段与事件解耦就锁这一条。
func TestHistoryNoAppendOnSameState(t *testing.T) {
	ResetForTesting()
	setTestNow(1_700_000_000_000)

	for i := int64(1); i <= 3; i++ {
		setTestNow(1_700_000_000_000 + i*10_000)
		if _, _, err := Report(AgentStatusReport{BlockId: "b2", Source: SourceHook, State: StateWorking}, ""); err != nil {
			t.Fatalf("report %d: %v", i, err)
		}
	}
	if got := histOf(t, "b2"); len(got) != 0 {
		t.Fatalf("same-state re-reports must not append, got %+v", got)
	}
}

// 每块最多保留 HistoryMaxSegmentsPerBlock 段（最旧的先丢）。
func TestHistoryPerBlockCap(t *testing.T) {
	ResetForTesting()
	base := int64(1_700_000_000_000)
	setTestNow(base)

	// working→idle→working… 交替 N 次制造 N 个关闭段。
	states := []string{StateWorking, StateIdle}
	for i := 0; i < HistoryMaxSegmentsPerBlock+25; i++ {
		setTestNow(base + int64(i)*10_000)
		state := states[i%2]
		if _, _, err := Report(AgentStatusReport{BlockId: "b3", Source: SourceHook, State: state, Seq: int64(i + 1)}, ""); err != nil {
			t.Fatalf("report %d: %v", i, err)
		}
	}

	h := histOf(t, "b3")
	if len(h) != HistoryMaxSegmentsPerBlock {
		t.Fatalf("cap: len=%d want %d", len(h), HistoryMaxSegmentsPerBlock)
	}
	// 最旧的被裁掉：首段的 FromMs 应大于最早一次切换。
	if h[0].FromMs <= base {
		t.Fatalf("oldest segments must be trimmed, first FromMs=%d base=%d", h[0].FromMs, base)
	}
	// 保留的是最新 HistoryMaxSegmentsPerBlock 段，且时间顺序单调不减。
	for i := 1; i < len(h); i++ {
		if h[i].FromMs < h[i-1].FromMs {
			t.Fatalf("history must be time-ordered: [%d]=%+v after [%d]=%+v", i, h[i], i-1, h[i-1])
		}
	}
}

// release 关块：前一段按其状态在关块时刻收口（bar 右端明确；不整段重涂 release 灰）。
func TestHistoryReleaseClosesSegment(t *testing.T) {
	ResetForTesting()
	base := int64(1_700_000_000_000)
	setTestNow(base)
	if _, _, err := Report(AgentStatusReport{BlockId: "b4", Source: SourceHook, State: StateWorking, Seq: 1}, ""); err != nil {
		t.Fatalf("report: %v", err)
	}
	setTestNow(base + 60_000)
	if _, _, err := Release("b4", SourceHook, 2); err != nil {
		t.Fatalf("release: %v", err)
	}

	h := histOf(t, "b4")
	if len(h) != 1 || h[0].State != StateWorking {
		t.Fatalf("release must close the working segment with its own state, got %+v", h)
	}
	if h[0].ToMs != base+60_000 {
		t.Fatalf("release segment ToMs=%d want %d", h[0].ToMs, base+60_000)
	}
}

// History() 返回拷贝：调用方改返回值不许污染内部 ring。
func TestHistorySnapshotReturnsCopy(t *testing.T) {
	ResetForTesting()
	base := int64(1_700_000_000_000)
	setTestNow(base)
	if _, _, err := Report(AgentStatusReport{BlockId: "b5", Source: SourceHook, State: StateWorking, Seq: 1}, ""); err != nil {
		t.Fatalf("report: %v", err)
	}
	setTestNow(base + 10_000)
	if _, _, err := Report(AgentStatusReport{BlockId: "b5", Source: SourceHook, State: StateIdle, Seq: 2}, ""); err != nil {
		t.Fatalf("report: %v", err)
	}

	h := histOf(t, "b5")
	if len(h) == 0 {
		t.Fatalf("expected 1 segment")
	}
	h[0].State = "tampered"

	if again := histOf(t, "b5"); again[0].State == "tampered" {
		t.Fatalf("History() must return a copy, internal state was mutated")
	}
}

// 全局字节上限：超限时按「最久未活动块」淘汰整块历史（刚写入的块不被淘汰，受每块 cap 兜底）。
func TestHistoryGlobalLRUEviction(t *testing.T) {
	ResetForTesting()
	// 默认 1MB 预算下 2 个块（≈20KB）永远碰不到上限，测试里压小预算制造淘汰。
	setHistoryBudgetForTesting(8 * 1024)
	defer setHistoryBudgetForTesting(HistoryMaxTotalBytes)
	base := int64(1_700_000_000_000)

	// 旧块先活动：b-old 制造一段历史后不再动。
	setTestNow(base)
	if _, _, err := Report(AgentStatusReport{BlockId: "b-old", Source: SourceHook, State: StateWorking, Seq: 1}, ""); err != nil {
		t.Fatalf("report: %v", err)
	}
	setTestNow(base + 5_000)
	if _, _, err := Report(AgentStatusReport{BlockId: "b-old", Source: SourceHook, State: StateIdle, Seq: 2}, ""); err != nil {
		t.Fatalf("report: %v", err)
	}

	// 新块大量活动，把全局预算吃满 → b-old 应被整块淘汰、b-hot 保留。
	setTestNow(base + 10_000)
	states := []string{StateWorking, StateIdle}
	for i := 0; i < HistoryMaxSegmentsPerBlock+5; i++ {
		setTestNow(base + int64(i)*10_000)
		state := states[i%2]
		if _, _, err := Report(AgentStatusReport{BlockId: "b-hot", Source: SourceHook, State: state, Seq: int64(i + 1)}, ""); err != nil {
			t.Fatalf("report %d: %v", i, err)
		}
	}

	all := History([]string{"b-old", "b-hot"})
	if len(all["b-old"]) != 0 {
		t.Fatalf("cold block should be LRU-evicted, got %d segments", len(all["b-old"]))
	}
	if len(all["b-hot"]) == 0 {
		t.Fatalf("hot block must retain history (刚写入的块不许被本轮回淘汰)")
	}
}

// 多块查询：不存在的块返回空（nil 值不 panic），键集合只含请求的块。
func TestHistoryMultiBlockQuery(t *testing.T) {
	ResetForTesting()
	base := int64(1_700_000_000_000)
	setTestNow(base)
	if _, _, err := Report(AgentStatusReport{BlockId: "bm1", Source: SourceHook, State: StateWorking, Seq: 1}, ""); err != nil {
		t.Fatalf("report: %v", err)
	}
	setTestNow(base + 10_000)
	if _, _, err := Report(AgentStatusReport{BlockId: "bm1", Source: SourceHook, State: StateIdle, Seq: 2}, ""); err != nil {
		t.Fatalf("report: %v", err)
	}

	all := History([]string{"bm1", "bm-missing"})
	if _, ok := all["bm-missing"]; !ok {
		t.Fatalf("missing block must be present as empty slice, got keys %v", reflect.ValueOf(all).MapKeys())
	}
	if len(all["bm-missing"]) != 0 {
		t.Fatalf("missing block must be empty, got %+v", all["bm-missing"])
	}
	if len(all["bm1"]) != 1 {
		t.Fatalf("bm1 want 1 segment, got %+v", all["bm1"])
	}
}

// jsonl 持久化：重载后历史还原（进程重启后 8h/24h 窗口不该退回单色）。
// 项目纪律：不写系统临时目录，落仓库 tmp/（gitignore）。
func TestHistoryPersistReload(t *testing.T) {
	ResetForTesting()
	histDir := filepath.Join("..", "..", "..", "tmp", "agentstatus-history-test")
	if err := os.MkdirAll(histDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	histFile := filepath.Join(histDir, "history.jsonl")
	// 残留会污染重载断言，先清。
	if err := os.Remove(histFile); err != nil && !os.IsNotExist(err) {
		t.Fatalf("clean: %v", err)
	}
	setHistoryFileForTesting(histFile)
	defer setHistoryFileForTesting("")

	base := int64(1_700_000_000_000)
	setTestNow(base)
	if _, _, err := Report(AgentStatusReport{BlockId: "bp", Source: SourceHook, State: StateWorking, Seq: 1}, ""); err != nil {
		t.Fatalf("report: %v", err)
	}
	setTestNow(base + 20_000)
	if _, _, err := Report(AgentStatusReport{BlockId: "bp", Source: SourceHook, State: StateIdle, Seq: 2}, ""); err != nil {
		t.Fatalf("report: %v", err)
	}
	before := histOf(t, "bp")
	if len(before) != 1 {
		t.Fatalf("expected 1 segment before reload, got %d", len(before))
	}

	// 模拟进程重启：丢内存态 → 从 jsonl 重新加载。
	resetHistoryForTesting()
	after := histOf(t, "bp")
	if len(after) != 1 {
		t.Fatalf("reload must restore 1 segment, got %d (%+v)", len(after), after)
	}
	if after[0].State != before[0].State || after[0].FromMs != before[0].FromMs || after[0].ToMs != before[0].ToMs {
		t.Fatalf("reloaded segment mismatch: before=%+v after=%+v", before[0], after[0])
	}
}
