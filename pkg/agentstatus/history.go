// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// per-block 状态环形历史（N-1211 G2；设计依据 design/plans/overview-board-timeline.md §4）.
//
// 为什么需要：Overview 甘特只能读到 AgentStatus 的**当前态**，没有历史时
// buildTimelineSegments 最多切出「activeSince 之后」一段，activeSince 早于窗口起点就塌成单色块。
//
// 写点唯一（改这里前先读）：
//   report() / releaseLocked() 里 willEmit == true 的分支调用 recordTransitionLocked()。
//   sameStatus() 已把 UpdatedAt/ActiveSince 排除在比较外，所以 willEmit 就是「呈现态真的变了」。
//   不要在前端订阅 agentstatus 事件累积历史：同 state 只改 ActiveSince 时 willEmit=false，
//   前端会静默漏段（见 design/plans/overview-board-timeline.md §4.5 的结论）。
//
// 容量：
//   每块 200 段（≈8KB）；全局 1MB，超限按「最久未活动块」LRU 淘汰整块。
//   刚写入的那一块不许被本轮淘汰（受每块 cap 兜底），否则热块会把自己的历史删光。
//
// 持久化：<waveDataDir>/agentstatus-history.jsonl，append-only 一段一行；
//   启动时（懒加载一次）读全文件 → 30 天保留 + 每块 200 段 → 压缩重写（tmp + rename）。

package agentstatus

import (
	"bufio"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// AgentStatusSegment 是一段**已关闭**的状态区间。
//
// 当前开段（正在进行的 state）不进历史：它由 AgentStatus.ActiveSince + State 表达，
// 两处都存会让「这段什么时候关闭」出现二义。
type AgentStatusSegment struct {
	FromMs int64  `json:"fromMs"`
	ToMs   int64  `json:"toMs"`
	State  string `json:"state"`
	Phase  string `json:"phase,omitempty"`
}

const (
	// HistoryMaxSegmentsPerBlock 每块保留的最大段数（约 8KB）。
	HistoryMaxSegmentsPerBlock = 200
	// HistoryMaxTotalBytes 全局预算（超限按 LRU 淘汰整块历史）。
	HistoryMaxTotalBytes = 1 << 20
	// HistoryRetentionMs 启动加载时的保留窗口。
	HistoryRetentionMs = int64(30 * 24 * 3600 * 1000)
)

// 全局淘汰后的目标水位（80%）：避免每次 append 都贴着上限反复淘汰。
const historyEvictLowWater = HistoryMaxTotalBytes / 5 * 4

type blockHistory struct {
	segments     []AgentStatusSegment
	lastActiveMs int64
}

// historyPersistState 是 jsonl 持久化的运行时状态（append 句柄 + 一次性禁用标记）。
type historyPersistState struct {
	once     sync.Once
	file     *os.File
	disabled bool
	path     string
}

// 测试钩子（生产路径不写这些变量）。
var historyFileOverride string

func setHistoryBudgetForTesting(budget int64) {
	manager.lock.Lock()
	defer manager.lock.Unlock()
	if budget <= 0 {
		budget = HistoryMaxTotalBytes
	}
	manager.histBudget = budget
}

func setHistoryFileForTesting(path string) {
	manager.lock.Lock()
	defer manager.lock.Unlock()
	closeHistoryFileLocked()
	historyFileOverride = path
	manager.persist = historyPersistState{} // 显式给路径 = 打开持久化
	manager.history = make(map[string]*blockHistory)
	manager.histBytes = 0
	manager.historyLoaded = false
}

// resetHistoryForTesting 模拟进程重启：丢内存态并允许从 jsonl 重新加载。
func resetHistoryForTesting() {
	manager.lock.Lock()
	defer manager.lock.Unlock()
	closeHistoryFileLocked()
	manager.history = make(map[string]*blockHistory)
	manager.histBytes = 0
	manager.historyLoaded = false
	manager.persist = historyPersistState{}
}

func closeHistoryFileLocked() {
	if manager.persist.file != nil {
		_ = manager.persist.file.Close()
		manager.persist.file = nil
	}
}

func historyBudgetOf(m *statusManager) int64 {
	if m.histBudget > 0 {
		return m.histBudget
	}
	return HistoryMaxTotalBytes
}

// historyFilePath 解析 jsonl 路径：测试覆盖优先，否则落在 wave 数据目录。
// 数据目录为空（无 WAVETERM_DATA_HOME 的进程，如 go test / 裸 wsh）→ 返回 "" 表示不持久化：
// 不允许把历史写进当前工作目录（曾把 agentstatus-history.jsonl 落在仓库根）。
func historyFilePath() string {
	if historyFileOverride != "" {
		return historyFileOverride
	}
	dir := wavebase.GetWaveDataDir()
	if dir == "" {
		return ""
	}
	return filepath.Join(dir, "agentstatus-history.jsonl")
}

func approxSegmentBytes(blockId string) int64 {
	// 粗略估值：blockId + state/phase 字段 + JSON 语法。用于全局预算，不追求精确。
	return int64(96 + len(blockId))
}

// History 返回若干块的状态历史（拷贝，调用方改返回值不会污染内部 ring）。
// 不存在的块返回空切片（键存在，便于前端直接索引）。
func History(blockIds []string) map[string][]AgentStatusSegment {
	manager.lock.Lock()
	defer manager.lock.Unlock()
	manager.ensureHistoryLoadedLocked()

	result := make(map[string][]AgentStatusSegment, len(blockIds))
	for _, raw := range blockIds {
		blockId := strings.TrimSpace(raw)
		bh := manager.history[blockId]
		if bh == nil || len(bh.segments) == 0 {
			result[blockId] = []AgentStatusSegment{}
			continue
		}
		copied := make([]AgentStatusSegment, len(bh.segments))
		copy(copied, bh.segments)
		result[blockId] = copied
	}
	return result
}

// recordTransitionLocked 关闭上一个开段（prev 的 ActiveSince → now）。
//
// 只在 willEmit 时调用。release 也走这里：前一段按其自身状态收口，
// 关块后的 bar 拿到明确右端；不整段重涂 release 色（会抹掉最后的运行色）。
func (m *statusManager) recordTransitionLocked(blockId string, prev *AgentStatus, nowMs int64) {
	if prev == nil || prev.ActiveSince <= 0 || prev.ActiveSince >= nowMs {
		return
	}
	state := NormalizeState(prev.State)
	m.appendSegmentLocked(blockId, AgentStatusSegment{
		FromMs: prev.ActiveSince,
		ToMs:   nowMs,
		State:  state,
		Phase:  prev.Phase,
	})
}

// appendSegmentLocked 追加一段并维护容量（每块 cap + 全局 LRU）。调用方必须持有 m.lock。
func (m *statusManager) appendSegmentLocked(blockId string, seg AgentStatusSegment) {
	if blockId == "" || seg.ToMs <= seg.FromMs {
		return
	}
	m.ensureHistoryLoadedLocked()
	if m.history == nil {
		m.history = make(map[string]*blockHistory)
	}
	bh := m.history[blockId]
	if bh == nil {
		bh = &blockHistory{}
		m.history[blockId] = bh
	}
	bh.segments = append(bh.segments, seg)
	bh.lastActiveMs = seg.ToMs
	m.histBytes += approxSegmentBytes(blockId)

	// 每块 cap：最旧的先丢。
	if len(bh.segments) > HistoryMaxSegmentsPerBlock {
		drop := len(bh.segments) - HistoryMaxSegmentsPerBlock
		bh.segments = append([]AgentStatusSegment(nil), bh.segments[drop:]...)
		m.histBytes -= int64(drop) * approxSegmentBytes(blockId)
	}

	// 全局预算：按 lastActiveMs 升序淘汰整块，但不动刚写入的块。
	budget := historyBudgetOf(m)
	if m.histBytes > budget {
		type victim struct {
			blockId string
			lastAt  int64
		}
		var victims []victim
		for id, other := range m.history {
			if id == blockId {
				continue
			}
			victims = append(victims, victim{blockId: id, lastAt: other.lastActiveMs})
		}
		sort.Slice(victims, func(i, j int) bool { return victims[i].lastAt < victims[j].lastAt })
		lowWater := budget / 5 * 4
		for _, v := range victims {
			if m.histBytes <= lowWater {
				break
			}
			other := m.history[v.blockId]
			if other == nil {
				continue
			}
			m.histBytes -= int64(len(other.segments)) * approxSegmentBytes(v.blockId)
			delete(m.history, v.blockId)
		}
	}

	persistSegment(blockId, seg)
}

// ── jsonl 持久化 ───────────────────────────────────────────────────

type historyLine struct {
	BlockId string `json:"blockId"`
	AgentStatusSegment
}

func (m *statusManager) ensureHistoryLoadedLocked() {
	if m.historyLoaded {
		return
	}
	m.historyLoaded = true
	if m.history == nil {
		m.history = make(map[string]*blockHistory)
	}
	path := historyFilePath()
	if path == "" {
		return
	}
	data, err := os.ReadFile(path)
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("[agentstatus] history: 读取失败（忽略，从空历史开始）: %v", err)
		}
		return
	}
	nowMs := m.nowMs()
	cutoff := nowMs - HistoryRetentionMs
	type blockAgg struct {
		segments []AgentStatusSegment
		lastAt   int64
	}
	agg := make(map[string]*blockAgg)
	scanner := bufio.NewScanner(strings.NewReader(string(data)))
	scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var hl historyLine
		if err := json.Unmarshal([]byte(line), &hl); err != nil {
			continue // 坏行容忍：跳过而不是整份丢弃
		}
		blockId := strings.TrimSpace(hl.BlockId)
		if blockId == "" || hl.ToMs <= hl.FromMs || hl.ToMs < cutoff {
			continue
		}
		entry := agg[blockId]
		if entry == nil {
			entry = &blockAgg{}
			agg[blockId] = entry
		}
		entry.segments = append(entry.segments, AgentStatusSegment{
			FromMs: hl.FromMs,
			ToMs:   hl.ToMs,
			State:  hl.State,
			Phase:  hl.Phase,
		})
		if hl.ToMs > entry.lastAt {
			entry.lastAt = hl.ToMs
		}
	}
	for blockId, entry := range agg {
		segs := entry.segments
		if len(segs) > HistoryMaxSegmentsPerBlock {
			segs = segs[len(segs)-HistoryMaxSegmentsPerBlock:]
		}
		m.history[blockId] = &blockHistory{segments: segs, lastActiveMs: entry.lastAt}
		m.histBytes += int64(len(segs)) * approxSegmentBytes(blockId)
	}
	// 加载后压缩重写一次：丢掉坏行/过期行/超限旧段。
	m.compactHistoryFileLocked(path, nowMs)
}

// compactHistoryFileLocked 用当前内存 ring 重写 jsonl（tmp + rename）。
func (m *statusManager) compactHistoryFileLocked(path string, nowMs int64) {
	cutoff := nowMs - HistoryRetentionMs
	tmp := path + ".tmp"
	f, err := os.Create(tmp)
	if err != nil {
		log.Printf("[agentstatus] history: 压缩写失败（保留原文件）: %v", err)
		return
	}
	w := bufio.NewWriter(f)
	buf := make([]byte, 0, 256)
	for blockId, bh := range m.history {
		for _, seg := range bh.segments {
			if seg.ToMs < cutoff {
				continue
			}
			buf = buf[:0]
			buf = append(buf, `{"blockId":`...)
			buf = appendJSONString(buf, blockId)
			buf = append(buf, `,"fromMs":`...)
			buf = appendInt(buf, seg.FromMs)
			buf = append(buf, `,"toMs":`...)
			buf = appendInt(buf, seg.ToMs)
			buf = append(buf, `,"state":`...)
			buf = appendJSONString(buf, seg.State)
			if seg.Phase != "" {
				buf = append(buf, `,"phase":`...)
				buf = appendJSONString(buf, seg.Phase)
			}
			buf = append(buf, "}\n"...)
			if _, err := w.Write(buf); err != nil {
				break
			}
		}
	}
	if err := w.Flush(); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		return
	}
	_ = f.Close()
	if err := os.Rename(tmp, path); err != nil {
		log.Printf("[agentstatus] history: 压缩 rename 失败: %v", err)
		_ = os.Remove(tmp)
	}
}

func appendJSONString(buf []byte, s string) []byte {
	encoded, err := json.Marshal(s)
	if err != nil {
		return append(buf, `""`...)
	}
	return append(buf, encoded...)
}

func appendInt(buf []byte, v int64) []byte {
	return append(buf, []byte(fmt.Sprintf("%d", v))...)
}

// persistSegment 追加一行到 jsonl；失败只记一次并禁用（内存 ring 不受影响）。
func persistSegment(blockId string, seg AgentStatusSegment) {
	st := &manager.persist
	if st.disabled {
		return
	}
	st.once.Do(func() {
		path := historyFilePath()
		st.path = path
		if path == "" {
			st.disabled = true
			return
		}
		if err := wavebase.CacheEnsureDir(filepath.Dir(path), "history", 0o700, "agentstatus history dir"); err != nil {
			log.Printf("[agentstatus] history: 目录准备失败（持久化禁用）: %v", err)
			st.disabled = true
			return
		}
		f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		if err != nil {
			log.Printf("[agentstatus] history: 打开失败（持久化禁用）: %v", err)
			st.disabled = true
			return
		}
		st.file = f
	})
	if st.disabled || st.file == nil {
		return
	}
	line, err := json.Marshal(historyLine{BlockId: blockId, AgentStatusSegment: seg})
	if err != nil {
		return
	}
	if _, err := st.file.Write(append(line, '\n')); err != nil {
		log.Printf("[agentstatus] history: 写入失败（持久化禁用，内存 ring 继续）: %v", err)
		st.disabled = true
		_ = st.file.Close()
		st.file = nil
	}
}
