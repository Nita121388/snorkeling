//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import "testing"

func TestBuildBlockMoveRequest(t *testing.T) {
	req, err := buildBlockMoveRequest("blk-1", "my-tab", "blk-grp", 2, true)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if req.BlockId != "blk-1" || req.Tab != "my-tab" || req.Join != "blk-grp" || !req.NoFocus {
		t.Fatalf("unexpected req: %+v", req)
	}
	if req.Index == nil || *req.Index != 2 {
		t.Fatalf("expected index=2, got %v", req.Index)
	}

	// Default append (-1) omits Index pointer.
	reqAppend, err := buildBlockMoveRequest("blk-1", "active", "", -1, false)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if reqAppend.Index != nil {
		t.Fatalf("expected nil Index for append, got %v", *reqAppend.Index)
	}

	// Negative index < -1 rejected.
	if _, err := buildBlockMoveRequest("blk-1", "active", "", -2, false); err == nil {
		t.Fatalf("expected error for index < -1")
	}
}
