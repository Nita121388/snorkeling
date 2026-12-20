// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/agentaccess"
	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/agentscope"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wavejwt"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const defaultHeadlessTokenTTL = 2 * time.Hour

// headlessTokenDirFn resolves the directory holding ephemeral 0600 scoped
// token files for headless agent runs (Hero Bot & ScheduledTask). Swappable
// in unit tests so tests never touch the user's real data dir.
var headlessTokenDirFn = func() string {
	return filepath.Join(wavebase.GetWaveDataDir(), "headless-tokens")
}

// headlessMainSocketFn returns the main RPC socket name when wavesrv is running.
var headlessMainSocketFn = wavebase.GetMainRpcSocketName

// MintHeadlessScopedTokenFile issues a short-lived least-privilege scoped
// token (observe + data; never launch/destructive) written 0600 to disk and
// returns the file path plus a cleanup function that deletes the file and
// revokes the jti immediately when the headless subprocess exits.
//
// Addresses INBOX.md L31 (headless scheduledtask / Hero Bot runs failing all
// wsh RPC calls due to missing credentials).
func MintHeadlessScopedTokenFile(label string, ttl time.Duration) (tokenPath string, cleanup func(), err error) {
	sockName := strings.TrimSpace(headlessMainSocketFn())
	if sockName == "" {
		return "", nil, fmt.Errorf("headless token unavailable: main RPC socket not initialized")
	}
	if ttl <= 0 {
		ttl = defaultHeadlessTokenTTL
	}
	if ttl > maxAgentTokenTTL {
		ttl = maxAgentTokenTTL
	}
	safeLabel := sanitizeRouteSegment(label)
	if safeLabel == "" {
		safeLabel = "headless"
	}
	name := "headless-" + safeLabel
	scopes := []string{agentscope.Observe, agentscope.Data}
	jti := uuid.New().String()
	now := time.Now()
	routeId := fmt.Sprintf("agent:%s:%s", safeLabel, jti[:8])

	claims := buildAgentTokenClaims(name, scopes, routeId, jti, now, ttl)
	token, err := wavejwt.Sign(claims)
	if err != nil {
		return "", nil, fmt.Errorf("sign headless token: %w", err)
	}
	if err := agentaccess.Record(agentaccess.Entry{
		Jti:       jti,
		Name:      name,
		Scopes:    scopes,
		RouteId:   routeId,
		CreatedAt: now.UnixMilli(),
		ExpiresAt: now.Add(ttl).UnixMilli(),
	}); err != nil {
		return "", nil, fmt.Errorf("record headless token grant: %w", err)
	}

	tokenDir := headlessTokenDirFn()
	filePath := filepath.Join(tokenDir, fmt.Sprintf("%s-%s.json", safeLabel, jti[:8]))
	writtenPath, err := agentaccess.WriteTokenFile(filePath, agentaccess.TokenFile{
		Version:   wshrpc.AgentControlVersion,
		Name:      name,
		Token:     token,
		Socket:    sockName,
		Scopes:    scopes,
		ExpiresAt: now.Add(ttl).UnixMilli(),
		CreatedAt: now.UnixMilli(),
	})
	if err != nil {
		_, _ = agentaccess.RevokeByJti(jti)
		return "", nil, err
	}

	cleanup = func() {
		_ = os.Remove(writtenPath)
		_, _ = agentaccess.RevokeByJti(jti)
	}
	return writtenPath, cleanup, nil
}

// buildHeadlessWshEnv returns SNORKELING_AGENT_TOKEN_FILE env injection for
// one headless run. Failures degrade gracefully (log + no env) so offline
// environments or unit tests without signing keys never break agent execution.
func buildHeadlessWshEnv(label string) ([]string, func()) {
	path, cleanup, err := MintHeadlessScopedTokenFile(label, defaultHeadlessTokenTTL)
	if err != nil {
		log.Printf("[headless-auth] skipped scoped token for %q: %v", label, err)
		return nil, nil
	}
	return []string{"SNORKELING_AGENT_TOKEN_FILE=" + path}, cleanup
}

func headlessAgentRunEnvProvider(req agentrun.StartRequest) ([]string, func()) {
	label := strings.TrimSpace(req.HeroID)
	if label == "" {
		label = strings.TrimSpace(req.Requester)
	}
	if label == "" {
		label = strings.TrimSpace(req.Source)
	}
	return buildHeadlessWshEnv(label)
}
