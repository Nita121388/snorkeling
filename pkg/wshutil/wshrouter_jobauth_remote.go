//go:build wshremote

// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshutil

import (
	"context"
	"fmt"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// lookupJobForRouterAuth is the wshremote stub: the slim remote build has no
// local wstore. It is only reachable from IsRootRouter() branches, and a
// remote connserver is never the root router (those requests are forwarded to
// ControlRootRoute instead), so this error should never fire in practice.
func lookupJobForRouterAuth(ctx context.Context, jobId string) (*waveobj.Job, error) {
	return nil, fmt.Errorf("job auth store lookup is not available in wshremote build")
}
