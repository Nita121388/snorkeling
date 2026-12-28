// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessionsservice

import (
	"context"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
)

const (
	// Hard safety limits for a wedged/dead socket when non-coalescable frames
	// pile up. Adjacent text/thinking/preparing updates coalesce in-place and
	// stay at 1 pending frame under burst load.
	chatPumpMaxPendingFrames = 10000
	chatPumpMaxPendingBytes  = 8 * 1024 * 1024
)

type chatPumpItem struct {
	isEvent bool
	evt     chat.ChatEvent
	raw     any
}

// chatEventPump decouples non-blocking Session event callbacks from SSE writes.
// Enqueue calls are O(1) and never block the RPC reader loop. A single writer
// goroutine drains pending frames in FIFO order via a blocking write function
// so burst streams never silently drop frames.
type chatEventPump struct {
	ctx   context.Context
	write func(any) error

	mu      sync.Mutex
	pending []chatPumpItem
	bytes   int
	dropped bool
	closed  bool

	wakeCh chan struct{}
	doneCh chan struct{}
}

func newChatEventPump(ctx context.Context, write func(any) error) *chatEventPump {
	p := &chatEventPump{
		ctx:    ctx,
		write:  write,
		wakeCh: make(chan struct{}, 1),
		doneCh: make(chan struct{}),
	}
	go p.run()
	return p
}

func (p *chatEventPump) signal() {
	select {
	case p.wakeCh <- struct{}{}:
	default:
	}
}

func eventSizeBytes(evt chat.ChatEvent) int {
	return len(evt.Text) + len(evt.Detail)
}

// tryCoalesceTail merges evt into the tail item when both are adjacent
// high-frequency streaming deltas that can be combined without crossing any
// lifecycle boundary.
func tryCoalesceTail(pending []chatPumpItem, evt chat.ChatEvent) (deltaBytes int, merged bool) {
	if len(pending) == 0 || !pending[len(pending)-1].isEvent {
		return 0, false
	}
	prev := &pending[len(pending)-1].evt
	if prev.TurnID != evt.TurnID {
		return 0, false
	}
	switch evt.Type {
	case chat.AssistantDelta:
		if prev.Type == chat.AssistantDelta {
			prev.Text += evt.Text
			if evt.Seq > 0 {
				prev.Seq = evt.Seq
			}
			return len(evt.Text), true
		}
	case chat.ThinkingDelta:
		if prev.Type == chat.ThinkingDelta {
			prev.Text += evt.Text
			if evt.Seq > 0 {
				prev.Seq = evt.Seq
			}
			return len(evt.Text), true
		}
	case chat.ToolCallUpdate:
		if prev.Type == chat.ToolCallUpdate &&
			evt.ToolCallID != "" &&
			prev.ToolCallID == evt.ToolCallID &&
			evt.ToolPhase == "preparing" &&
			prev.ToolPhase == "preparing" {
			oldLen := len(prev.Detail)
			if evt.Detail != "" {
				prev.Detail = evt.Detail
			}
			if evt.ToolName != "" {
				prev.ToolName = evt.ToolName
			}
			if evt.ToolStatus != "" {
				prev.ToolStatus = evt.ToolStatus
			}
			if evt.Seq > 0 {
				prev.Seq = evt.Seq
			}
			return len(prev.Detail) - oldLen, true
		}
	}
	return 0, false
}

// EnqueueEvent queues a ChatEvent without blocking. Adjacent compatible
// deltas are coalesced in place to prevent frame loss and reduce churn.
func (p *chatEventPump) EnqueueEvent(evt chat.ChatEvent) {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return
	}
	if deltaBytes, merged := tryCoalesceTail(p.pending, evt); merged {
		if p.bytes+deltaBytes >= 0 {
			p.bytes += deltaBytes
		}
		p.mu.Unlock()
		p.signal()
		return
	}
	sz := eventSizeBytes(evt)
	if len(p.pending) >= chatPumpMaxPendingFrames || (p.bytes > 0 && p.bytes+sz > chatPumpMaxPendingBytes) {
		p.dropped = true
		p.mu.Unlock()
		p.signal()
		return
	}
	p.pending = append(p.pending, chatPumpItem{isEvent: true, evt: evt})
	p.bytes += sz
	p.mu.Unlock()
	p.signal()
}

// EnqueueRaw queues a non-ChatEvent JSON frame (such as session_state) in FIFO
// order with surrounding ChatEvents.
func (p *chatEventPump) EnqueueRaw(v any) {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return
	}
	if len(p.pending) >= chatPumpMaxPendingFrames {
		p.dropped = true
		p.mu.Unlock()
		p.signal()
		return
	}
	p.pending = append(p.pending, chatPumpItem{raw: v})
	p.mu.Unlock()
	p.signal()
}

// Close stops accepting new items, drains everything already queued (unless
// ctx is cancelled or a write fails), and waits for the writer goroutine.
func (p *chatEventPump) Close() {
	p.mu.Lock()
	if !p.closed {
		p.closed = true
	}
	p.mu.Unlock()
	p.signal()
	<-p.doneCh
}

func (p *chatEventPump) run() {
	defer close(p.doneCh)
	for {
		p.mu.Lock()
		batch := p.pending
		dropped := p.dropped
		closed := p.closed
		p.pending = nil
		p.bytes = 0
		p.dropped = false
		p.mu.Unlock()

		if dropped {
			if err := p.write(chat.ChatEvent{Type: chat.SystemNotice, Notice: "earlier events truncated"}); err != nil {
				return
			}
		}
		for i := range batch {
			var payload any
			if batch[i].isEvent {
				payload = batch[i].evt
			} else {
				payload = batch[i].raw
			}
			if err := p.write(payload); err != nil {
				return
			}
		}

		if closed {
			// Re-check once in case nothing remained (Enqueue rejects when closed).
			p.mu.Lock()
			empty := len(p.pending) == 0 && !p.dropped
			p.mu.Unlock()
			if empty {
				return
			}
			continue
		}

		select {
		case <-p.wakeCh:
		case <-p.ctx.Done():
			return
		}
	}
}
