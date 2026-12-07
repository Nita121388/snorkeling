// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// BlockSendKeys is the controlled TUI key primitive for the Agent Control
// Surface (design/plans/agent-tui-startup-gate-and-control-2026-12-07.md §4.14-4.15).
//
// Why a separate primitive: AgentSendCommand deliberately strips every C0
// control byte and wraps text in a bracketed paste, so it can never carry a
// menu keystroke. Conversely, an arbitrary "write these raw bytes to the PTY"
// API would let a model smuggle escape sequences. This command is the narrow
// middle: named keys only (agentgate.EncodeKeys is the single whitelist),
// bounded count, rate limited, and it always returns the post-write screen so
// the caller can verify the keypress did what it expected.
package agentcontrol

import (
	"context"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentgate"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/remote/conncontroller"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const (
	blockKeysDefaultStepDelayMs = 80
	blockKeysMinStepDelayMs     = 20
	blockKeysMaxStepDelayMs     = 1000
	blockKeysDefaultWaitAfterMs = 400
	blockKeysMaxWaitAfterMs     = 3000
	blockKeysDefaultReadTail    = 40
	blockKeysMaxReadTail        = 80
	blockKeysMaxPerCall         = 8
	// sliding-window rate limit: at most maxKeys writes per window per block
	blockKeysRateWindowMs = 10_000
	blockKeysRateMaxKeys  = 20
)

// CodeRateLimited is the agent-readable code for the key-write rate limiter.
const CodeRateLimited = "E_RATE_LIMITED"

// Seams so unit tests can drive the write path without a live blockcontroller.
var (
	blockKeysSendInputFn = func(ctx context.Context, blockId string, data []byte) error {
		return blockcontroller.SendInput(blockId, &blockcontroller.BlockInputUnion{InputData: data})
	}
	blockKeysSnapshotFn = func(ctx context.Context, blockId string, rows, cols int) (agentgate.ScreenSnapshot, error) {
		return agentgate.ReadTermSnapshot(ctx, blockId, agentgate.DefaultTailBytes, rows, cols)
	}
	blockKeysNowFn   = time.Now
	blockKeysSleepFn = func(ctx context.Context, d time.Duration) bool {
		select {
		case <-ctx.Done():
			return false
		case <-time.After(d):
			return true
		}
	}
)

// blockKeysRate is the per-block sliding window. Process-local by design: it
// bounds accidental key storms, not security.
var blockKeysRate = struct {
	mu   sync.Mutex
	hits map[string][]time.Time
}{hits: make(map[string][]time.Time)}

func resetBlockKeysRateForTesting() {
	blockKeysRate.mu.Lock()
	defer blockKeysRate.mu.Unlock()
	blockKeysRate.hits = make(map[string][]time.Time)
}

func blockKeysRateCheck(blockId string, count int) bool {
	now := blockKeysNowFn()
	cutoff := now.Add(-time.Duration(blockKeysRateWindowMs) * time.Millisecond)
	blockKeysRate.mu.Lock()
	defer blockKeysRate.mu.Unlock()
	kept := blockKeysRate.hits[blockId][:0]
	for _, t := range blockKeysRate.hits[blockId] {
		if t.After(cutoff) {
			kept = append(kept, t)
		}
	}
	if len(kept)+count > blockKeysRateMaxKeys {
		blockKeysRate.hits[blockId] = kept
		return false
	}
	for i := 0; i < count; i++ {
		kept = append(kept, now)
	}
	blockKeysRate.hits[blockId] = kept
	return true
}

func clampBlockKeys(value, def, lo, hi int) int {
	if value <= 0 && def > 0 {
		value = def
	}
	if value < lo {
		return lo
	}
	if value > hi {
		return hi
	}
	return value
}

// SendBlockKeys validates, rate limits, presses the keys one by one and returns
// the post-write screen snapshot (redacted) for the see-send-see loop.
func SendBlockKeys(ctx context.Context, req wshrpc.BlockSendKeysRequest) (*wshrpc.BlockSendKeysResult, error) {
	blockId := strings.TrimSpace(req.BlockId)
	if blockId == "" {
		return nil, newError(CodeUsage, "blockid is required")
	}
	blk, err := wstore.DBMustGet[*waveobj.Block](ctx, blockId)
	if err != nil {
		return nil, newError(CodeNotFound, "block %q not found", blockId).
			WithHint("use `wsh ui state` to list block ids")
	}
	if view := blk.Meta.GetString(waveobj.MetaKey_View, ""); view != "term" {
		return nil, newError(CodeUsage, "block %q is view %q; keys only apply to term blocks", blockId, view)
	}
	if conn := strings.TrimSpace(blk.Meta.GetString(waveobj.MetaKey_Connection, "")); !conncontroller.IsLocalConnName(conn) {
		return nil, newError(CodeUnsupported, "block %q runs on connection %q (local only for now)", blockId, conn)
	}

	// Single whitelist: named keys / single visible ASCII only, 1..8 per call.
	// Encode per key (not joined) so the inter-key delay applies between
	// individual presses and the log can attribute each write.
	if len(req.Keys) > blockKeysMaxPerCall {
		return nil, newError(CodeUsage, "at most %d keys per call (got %d)", blockKeysMaxPerCall, len(req.Keys))
	}
	var encodedKeys [][]byte
	for _, key := range req.Keys {
		b, encErr := agentgate.EncodeKeys([]string{key})
		if encErr != nil {
			return nil, newError(CodeUsage, "%v", encErr)
		}
		encodedKeys = append(encodedKeys, b)
	}
	if !blockKeysRateCheck(blockId, len(req.Keys)) {
		return nil, newError(CodeRateLimited, "more than %d key writes per %d ms on block %q",
			blockKeysRateMaxKeys, blockKeysRateWindowMs, blockId).
			WithHint("spread key presses over time; the window is per block")
	}

	stepDelay := clampBlockKeys(req.StepDelayMs, blockKeysDefaultStepDelayMs, blockKeysMinStepDelayMs, blockKeysMaxStepDelayMs)
	waitAfter := clampBlockKeys(req.WaitAfterMs, blockKeysDefaultWaitAfterMs, 0, blockKeysMaxWaitAfterMs)
	readTail := clampBlockKeys(req.ReadTail, blockKeysDefaultReadTail, 1, blockKeysMaxReadTail)

	rtn := &wshrpc.BlockSendKeysResult{
		Version:  wshrpc.AgentControlVersion,
		BlockId:  blockId,
		SentKeys: append([]string(nil), req.Keys...),
	}

	// EncodeKeys returns one concatenated byte string in caller order; split it
	// back per key so the inter-key delay applies between individual presses.
	// (Each encoded key is still exactly one whitelist entry.)
	for i, key := range req.Keys {
		if i > 0 {
			if !blockKeysSleepFn(ctx, time.Duration(stepDelay)*time.Millisecond) {
				return nil, newError(CodeTimeout, "cancelled while pressing keys on block %q", blockId)
			}
		}
		if sendErr := blockKeysSendInputFn(ctx, blockId, encodedKeys[i]); sendErr != nil {
			return nil, newError(CodeConflict, "writing key %q to block %q: %v", key, blockId, sendErr)
		}
	}
	rtn.Ok = true

	if waitAfter > 0 {
		if !blockKeysSleepFn(ctx, time.Duration(waitAfter)*time.Millisecond) {
			return nil, newError(CodeTimeout, "cancelled while waiting for the screen to settle on block %q", blockId)
		}
	}

	rows, cols := 0, 0
	if blk.RuntimeOpts != nil {
		rows = blk.RuntimeOpts.TermSize.Rows
		cols = blk.RuntimeOpts.TermSize.Cols
	}
	snap, snapErr := blockKeysSnapshotFn(ctx, blockId, rows, cols)
	if snapErr != nil || len(snap.Lines) == 0 {
		rtn.Warnings = append(rtn.Warnings, "keys-snapshot-unavailable")
	} else {
		// Defense in depth: agentgate already redacts at the snapshot exit, but
		// this payload leaves the process, so redact again before returning.
		lines := agentgate.RedactScreenLines(snap.Lines)
		if len(lines) > readTail {
			lines = lines[len(lines)-readTail:]
		}
		rtn.ScreenLines = append([]string(nil), lines...)
		rtn.InAltScreen = snap.InAltScreen
		rtn.ContentHash = snap.ContentHash
	}

	log.Printf(
		"[blockkeys] block=%s keys=%v stepdelayms=%d waitafterms=%d hash=%q snapshot=%d",
		blockId, rtn.SentKeys, stepDelay, waitAfter, rtn.ContentHash, len(rtn.ScreenLines),
	)
	return rtn, nil
}
