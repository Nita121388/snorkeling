// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentrun

import (
	"errors"
	"fmt"
)

// AL-2a (INBOX N74-1226): a hero-triggered agent may itself start another
// headless run, which may start another, and so on. Without a budget the
// chain can grow unboundedly (runaway delegation: each hop burns a model
// connection and the human loses track of who spawned whom). The chain depth
// budget caps the recursion at a hard limit with an early soft warning.

// DefaultMaxChainDepth is the hard limit on hero→agent delegation hops.
// depth >= max rejects the Start outright with ErrChainDepthExceeded.
const DefaultMaxChainDepth = 16

// ChainBudgetSoftThreshold is the advisory depth at which snapshots start
// carrying a ChainBudget info so controllers can surface "chain nearly
// exhausted" before the hard stop.
const ChainBudgetSoftThreshold = 8

// ErrChainDepthExceeded is the non-retryable error code surfaced when a run
// is started at or beyond the chain depth limit. Retrying with the same
// depth can never succeed; only a human reset (ResetChainDepth) or a
// shallower chain can.
var ErrChainDepthExceeded = errors.New("E_CHAIN_DEPTH_EXCEEDED")

// ChainBudgetInfo is the advisory chain-depth view carried by RunSnapshot
// once a run is at or past ChainBudgetSoftThreshold.
type ChainBudgetInfo struct {
	Current   int `json:"current"`
	Max       int `json:"max"`
	Remaining int `json:"remaining"`
}

// CheckChainDepth validates a delegation depth against the chain budget.
//
// max <= 0 falls back to DefaultMaxChainDepth; negative depth normalizes to
// 0. Returns:
//   - (nil, ErrChainDepthExceeded-wrapped error) when depth >= max (hard stop);
//   - (*ChainBudgetInfo, nil) when depth >= ChainBudgetSoftThreshold (advisory);
//   - (nil, nil) otherwise (shallow chain, nothing to report).
func CheckChainDepth(depth, max int) (*ChainBudgetInfo, error) {
	if max <= 0 {
		max = DefaultMaxChainDepth
	}
	if depth < 0 {
		depth = 0
	}
	if depth >= max {
		return nil, fmt.Errorf("%w: chain depth %d reached limit %d", ErrChainDepthExceeded, depth, max)
	}
	if depth >= ChainBudgetSoftThreshold {
		return &ChainBudgetInfo{Current: depth, Max: max, Remaining: max - depth}, nil
	}
	return nil, nil
}
