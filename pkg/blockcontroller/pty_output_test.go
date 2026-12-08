// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// N-1127-perf-pty-output-batch: PTY 输出合批的回归锁。
//
// 旧行为（改前实测）：PTY read loop 每个 4KB read 调一次 HandleAppendBlockFile
// —— 也就是每 4KB 输出 = 1 次 base64 编码 + 1 次 BlockFile 广播。32KB 连续输出
// 会打 8 次广播。合批后同一段输出只 flush 一次。
package blockcontroller

import (
	"sync"
	"testing"
	"time"
)

type batchSink struct {
	lock   sync.Mutex
	calls  int
	chunks [][]byte
}

func (s *batchSink) append(data []byte) error {
	s.lock.Lock()
	defer s.lock.Unlock()
	s.calls++
	cp := make([]byte, len(data))
	copy(cp, data)
	s.chunks = append(s.chunks, cp)
	return nil
}

func (s *batchSink) snapshot() (int, [][]byte) {
	s.lock.Lock()
	defer s.lock.Unlock()
	return s.calls, s.chunks
}

func newTestBatcher(sink *batchSink) *ptyOutputBatcher {
	b := newPtyOutputBatcher(sink.append)
	b.flushDelay = 25 * time.Millisecond
	return b
}

// TestPtyBatchMergesSmallChunks: 8 个 1KB chunk（共 8KB，未到 32KB 上限）在窗口内
// 到达只应产生 1 次 append（旧行为 8 次），且字节完全守恒、顺序不变。
func TestPtyBatchMergesSmallChunks(t *testing.T) {
	sink := &batchSink{}
	b := newTestBatcher(sink)

	payload := make([]byte, 0, 8*1024)
	for i := 0; i < 8; i++ {
		chunk := make([]byte, 1024)
		for j := range chunk {
			chunk[j] = byte(i)
		}
		payload = append(payload, chunk...)
		b.Push(chunk)
	}
	if calls, _ := sink.snapshot(); calls != 0 {
		t.Fatalf("expected no flush before the window elapses, got %d calls", calls)
	}

	time.Sleep(120 * time.Millisecond)
	calls, chunks := sink.snapshot()
	if calls != 1 {
		t.Fatalf("expected 1 batched append for 8KB of small reads, got %d (pre-change behavior was 8)", calls)
	}
	if len(chunks) != 1 || len(chunks[0]) != len(payload) {
		t.Fatalf("expected one %d-byte chunk, got %d chunks / %d bytes", len(payload), len(chunks), len(chunks[0]))
	}
	for idx, bte := range chunks[0] {
		if bte != payload[idx] {
			t.Fatalf("byte %d: expected %d, got %d (order/content not preserved)", idx, payload[idx], bte)
		}
	}
}

// TestPtyBatchFlushesAtMaxPending: 单次 Push 超过上限必须立刻 flush，不等定时器。
func TestPtyBatchFlushesAtMaxPending(t *testing.T) {
	sink := &batchSink{}
	b := newTestBatcher(sink)
	b.maxPending = 16 * 1024

	b.Push(make([]byte, 16*1024))
	calls, chunks := sink.snapshot()
	if calls != 1 || len(chunks[0]) != 16*1024 {
		t.Fatalf("expected immediate flush of 16KB at max pending, got calls=%d bytes=%d", calls, len(chunks[0]))
	}
}

// TestPtyBatchFlushDrainsAndIsIdempotent: 退出路径的强制 Flush 必须补齐残留数据，
// 重复 Flush 不产生空 append。
func TestPtyBatchFlushDrainsAndIsIdempotent(t *testing.T) {
	sink := &batchSink{}
	b := newTestBatcher(sink)

	b.Push([]byte("tail-bytes"))
	b.Flush()
	b.Flush()

	calls, chunks := sink.snapshot()
	if calls != 1 {
		t.Fatalf("expected exactly 1 append, got %d", calls)
	}
	if string(chunks[0]) != "tail-bytes" {
		t.Fatalf("expected tail bytes to be preserved, got %q", chunks[0])
	}
}

// TestPtyBatchInterleavedFlushPreservesOrder: flush 边界两侧的字节顺序不能乱。
func TestPtyBatchInterleavedFlushPreservesOrder(t *testing.T) {
	sink := &batchSink{}
	b := newTestBatcher(sink)

	b.Push([]byte("first-"))
	b.Flush()
	b.Push([]byte("second"))
	time.Sleep(120 * time.Millisecond)

	calls, chunks := sink.snapshot()
	if calls != 2 {
		t.Fatalf("expected 2 appends across a flush boundary, got %d", calls)
	}
	if string(chunks[0]) != "first-" || string(chunks[1]) != "second" {
		t.Fatalf("order not preserved: %q / %q", chunks[0], chunks[1])
	}
}
