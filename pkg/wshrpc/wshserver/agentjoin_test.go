// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wcore"
)

// TestPlacementTargetActionJoin pins the --join mapping and its mutual exclusion
// with --split / --replace. N-1208-agentjoin-inline-tab.
func TestPlacementTargetActionJoin(t *testing.T) {
	tests := []struct {
		name       string
		split      string
		replace    string
		join       string
		wantTarget string
		wantAction string
		wantErr    string
	}{
		{"join alone targets the group block", "", "", "blk-group", "blk-group", "join", ""},
		{"join keeps the id verbatim", "", "", "blk-A_b", "blk-A_b", "join", ""},
		{"empty join keeps the append default", "", "", "", "", "splitright", ""},
		{"join+split mutually exclusive", "right", "", "blk-1", "", "", "E_USAGE"},
		{"join+replace mutually exclusive", "", "blk-2", "blk-1", "", "", "E_USAGE"},
		{"replace still works", "", "blk-2", "", "blk-2", "replace", ""},
		{"split still works", "down", "", "", "", "splitdown", ""},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			target, action, err := placementTargetAction(tc.split, tc.replace, tc.join)
			if tc.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("expected %s, got err=%v", tc.wantErr, err)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if target != tc.wantTarget || action != tc.wantAction {
				t.Fatalf("got (%q, %q), want (%q, %q)", target, action, tc.wantTarget, tc.wantAction)
			}
		})
	}
}

// TestValidateJoinTarget pins that a join target must already belong to the
// resolved tab, otherwise the queued layout action would point at a node the
// frontend cannot find.
func TestValidateJoinTarget(t *testing.T) {
	tabBlockIds := []string{"b1", "b2", "b3"}

	if err := validateJoinTarget(tabBlockIds, "b2"); err != nil {
		t.Fatalf("existing block should pass, got %v", err)
	}
	if err := validateJoinTarget(tabBlockIds, "nope"); err == nil || !strings.Contains(err.Error(), "E_NOT_FOUND") {
		t.Fatalf("expected E_NOT_FOUND for a block outside the tab, got %v", err)
	}
	if err := validateJoinTarget(tabBlockIds, ""); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("expected E_USAGE for an empty target, got %v", err)
	}
	if err := validateJoinTarget(nil, "b1"); err == nil || !strings.Contains(err.Error(), "E_NOT_FOUND") {
		t.Fatalf("expected E_NOT_FOUND for an empty tab, got %v", err)
	}
}

// TestMergeInlineTabActionConstant pins the string the frontend switches on.
// The backend constant and frontend LayoutTreeActionType.MergeInlineTab must stay
// equal ("mergeinlinetab"), otherwise the new layout action is silently dropped by
// the frontend's default branch.
func TestMergeInlineTabActionConstant(t *testing.T) {
	if wcore.LayoutActionDataType_MergeInlineTab != "mergeinlinetab" {
		t.Fatalf("layout action constant drifted: %q", wcore.LayoutActionDataType_MergeInlineTab)
	}
}
