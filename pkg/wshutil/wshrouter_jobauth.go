//go:build !wshremote

// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshutil

import (
	"context"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// lookupJobForRouterAuth fetches a Job by id for job-manager authentication.
// Full builds look it up in the local wstore; the wshremote build cannot
// (remote connservers are never the root router, so the lookup is never used
// there — see wshrouter_jobauth_remote.go).
func lookupJobForRouterAuth(ctx context.Context, jobId string) (*waveobj.Job, error) {
	return wstore.DBMustGet[*waveobj.Job](ctx, jobId)
}
