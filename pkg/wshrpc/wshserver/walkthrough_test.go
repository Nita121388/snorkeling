// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestWalkthroughCommandValidatesAndPublishes(t *testing.T) {
	orig := walkthroughPublishFn
	defer func() { walkthroughPublishFn = orig }()

	var got []wps.WaveEvent
	walkthroughPublishFn = func(ev wps.WaveEvent) {
		got = append(got, ev)
	}

	ws := &WshServer{}
	if err := ws.WalkthroughCommand(context.Background(), wshrpc.WalkthroughEvent{Action: "show"}); err == nil {
		t.Fatalf("expected error for show without step/steps")
	}
	if err := ws.WalkthroughCommand(context.Background(), wshrpc.WalkthroughEvent{
		Action: "show",
		Step:   &wshrpc.WalkthroughStep{File: "", Line: 10, Explanation: "hi"},
	}); err == nil {
		t.Fatalf("expected error for empty file")
	}
	if err := ws.WalkthroughCommand(context.Background(), wshrpc.WalkthroughEvent{Action: "bogus"}); err == nil {
		t.Fatalf("expected error for unsupported action")
	}

	if err := ws.WalkthroughCommand(context.Background(), wshrpc.WalkthroughEvent{
		Action:    "show",
		SessionId: "s1",
		Step: &wshrpc.WalkthroughStep{
			File:        "pkg/util/fileutil/fileutil.go",
			Line:        150,
			Explanation: "Checks binary bytes.",
			Vars:        []wshrpc.WalkthroughVar{{Name: "isBin", Prev: "false", Value: "true", Changed: true}},
		},
	}); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(got) != 1 || got[0].Event != wps.Event_Walkthrough {
		t.Fatalf("expected 1 walkthrough event, got %#v", got)
	}

	if err := ws.WalkthroughCommand(context.Background(), wshrpc.WalkthroughEvent{Action: "clear"}); err != nil {
		t.Fatalf("unexpected clear error: %v", err)
	}
	if len(got) != 2 {
		t.Fatalf("expected 2 events, got %d", len(got))
	}
}
