// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package sessionwatch is the process-level session event subscription
// registry (N-1210 P0).
//
// External agents (e.g. the status Hero) need "wake me when a session state
// changes" instead of polling. This package owns that subscription lifecycle:
// idempotent subscribe / cancel, lease TTL + block-close + delivery-health
// three-layer death recovery, and delivery through the existing
// `wsh agent send` async dispatch (never a new push channel).
//
// Design source of truth: design/plans/agent-event-subscription-20261210.md.
// The wshserver layer only transfers RPC calls in; all logic and test seams
// live here (mirrors pkg/agentcontrol's orchestration-layer positioning).
//
// P0 deliberately does NOT persist anything: a restart loses subscriptions and
// callers rebuild with an idempotent subscribe (the patrol pattern). Do not
// add persistence here without a new design pass (P2 --persist).
package sessionwatch

import (
	"context"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Event kinds a watch can subscribe to (P0 set).
const (
	WatchEventState          = "state"           // canonical agentstatus state transition (From -> To)
	WatchEventBlockClosed    = "block-closed"    // a watched block was closed
	WatchEventSessionCreated = "session-created" // first status report of an unseen block/session
	WatchEventGap            = "gap"             // synthetic: backpressure/restart hint, reconcile with `session live`
)

// AllEventKinds is the P0 subscription surface (used to validate --events).
var AllEventKinds = []string{WatchEventState, WatchEventBlockClosed, WatchEventSessionCreated}

// Watch lifecycle states. Everything except "active" is terminal; terminal
// watches are kept in the registry map only until the next sweep removes them.
const (
	WatchStateActive    = "active"
	WatchStateCancelled = "cancelled"
	WatchStateExpired   = "expired"
	WatchStateOwnerGone = "owner-gone"
)

const (
	// DefaultLeaseMs is the default subscription lease (30 min): long enough to
	// cover several patrol cycles, short enough that an abandoned watch heals
	// itself within half an hour.
	DefaultLeaseMs = 30 * 60_000
	// MinLeaseMs / MaxLeaseMs bound --lease (clamped at the RPC layer).
	MinLeaseMs = 60_000
	MaxLeaseMs = 7 * 24 * 60 * 60_000
	// DefaultDebounceMs is the per-(watch, session) coalescing window: multiple
	// state transitions inside the window deliver only the latest edge.
	DefaultDebounceMs = 5000
	// WatchQueueCap bounds the per-watch pending queue. Overflow drops the
	// oldest same-session event and appends a synthetic gap event (never
	// silently).
	WatchQueueCap = 100
	// NotifyBatchCap is the maximum number of events packed into one wake-up
	// message (each agent send pays one quiet window; batching merges them).
	NotifyBatchCap = 20
	// MaxWatchesPerOwner / MaxWatchesGlobal are leak guards.
	MaxWatchesPerOwner = 50
	MaxWatchesGlobal   = 500
	// RingCap is the per-kind event ring buffer (P1 --since-seq replay reads
	// it; P0 only keeps LastSeq honest).
	RingCap = 256
	// NotifyFailureRecycle is the consecutive delivery-failure count that
	// triggers early recycle when the target block process is confirmed dead.
	NotifyFailureRecycle = 3
)

// state machine: transitions only out of "active" are terminal.

// NotifyFn delivers one wake-up message to a block (production wiring calls
// AgentSendCommand{Async:true}; tests replace it). It must be safe to call
// from the per-watch worker goroutine.
type NotifyFn func(ctx context.Context, notifyBlockId string, text string) error

// SourceRunningFn reports whether a block's controller process is running
// (production wiring reads blockcontroller; tests replace it).
type SourceRunningFn func(blockId string) bool

// Stats is the observable delivery bookkeeping (`--list` shows it).
type Stats = wshrpc.SessionWatchStats
