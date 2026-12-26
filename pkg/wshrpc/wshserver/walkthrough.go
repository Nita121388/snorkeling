// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// walkthroughPublishFn allows unit tests to inspect published walkthrough events.
var walkthroughPublishFn = func(ev wps.WaveEvent) {
	wps.Broker.Publish(ev)
}

// WalkthroughCommand validates and broadcasts a guided code walkthrough event
// to the app-wide draggable WalkthroughCard overlay (L65 Option 2 Step 1).
func (ws *WshServer) WalkthroughCommand(ctx context.Context, data wshrpc.WalkthroughEvent) error {
	action := strings.TrimSpace(strings.ToLower(data.Action))
	if action == "" {
		action = "show"
	}
	switch action {
	case "clear", "goto":
	case "show":
		if data.Step == nil && len(data.Steps) == 0 {
			return fmt.Errorf("E_USAGE: walkthrough show requires step or steps")
		}
		if data.Step != nil {
			if strings.TrimSpace(data.Step.File) == "" {
				return fmt.Errorf("E_USAGE: walkthrough step file is required")
			}
			if strings.TrimSpace(data.Step.Id) == "" {
				data.Step.Id = fmt.Sprintf("step-%d", time.Now().UnixNano())
			}
			if strings.TrimSpace(data.Step.Timestamp) == "" {
				data.Step.Timestamp = time.Now().UTC().Format(time.RFC3339)
			}
		}
	default:
		return fmt.Errorf("E_USAGE: unsupported walkthrough action %q (want show|goto|clear)", action)
	}
	data.Action = action
	walkthroughPublishFn(wps.WaveEvent{
		Event: wps.Event_Walkthrough,
		Data:  data,
	})
	return nil
}
