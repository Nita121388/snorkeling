// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshutil

import (
	"context"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/baseds"
)

// gateTestImpl only needs the commands the declarative map knows about: one that
// is NOT in agentscope.commandScopes (networkonline — stands in for the whole
// class of unregistered commands: deleteblock, createblock, setconfig, ...) and
// one that is connection plumbing (wshactivity).
type gateTestImpl struct {
	called         atomic.Bool
	activityCalled atomic.Bool
}

func (g *gateTestImpl) NetworkOnlineCommand(ctx context.Context) (bool, error) {
	g.called.Store(true)
	return true, nil
}

func (g *gateTestImpl) WshActivityCommand(ctx context.Context, data map[string]int) error {
	g.activityCalled.Store(true)
	return nil
}

func newGateTestHandler(command string, linkId baseds.LinkId) *RpcResponseHandler {
	wshRpc := &WshRpc{
		OutputCh:  make(chan []byte, 8),
		CtxDoneCh: make(chan string, 8),
	}
	return &RpcResponseHandler{
		w:               wshRpc,
		ctx:             context.Background(),
		contextCancelFn: new(atomic.Pointer[context.CancelFunc]),
		reqId:           "gate-test-req",
		command:         command,
		ingressLinkId:   linkId,
		canceled:        new(atomic.Bool),
		done:            new(atomic.Bool),
	}
}

// drainOutput returns the first RPC message the handler wrote back.
func drainOutput(handler *RpcResponseHandler) (string, bool) {
	select {
	case raw := <-handler.w.OutputCh:
		return string(raw), true
	default:
		return "", false
	}
}

// TestAgentGateDefaultDeny — an external agent link (one that authenticated with
// a scoped token) must not reach a command that is absent from
// agentscope.commandScopes. Today the gate is `if required, ok := ...; ok` so an
// unregistered command skips scope, rate limit and audit entirely, i.e. an
// observe-only token can call deleteblock and bypass block close's guards.
// This test is red on HEAD: the impl runs and a success response comes back.
func TestAgentGateDefaultDeny(t *testing.T) {
	const linkId = baseds.LinkId(90011)
	SetLinkGrant(linkId, Grant{Scopes: []string{"observe"}, AgentName: "redtest", Jti: "redjti"})
	t.Cleanup(func() { ClearLinkGrant(linkId) })

	impl := &gateTestImpl{}
	handler := newGateTestHandler("networkonline", linkId)

	handled := serverImplAdapter(impl)(handler)
	if !handled {
		t.Fatal("expected handler to report the request as handled")
	}
	if impl.called.Load() {
		t.Fatal("unregistered command reached the impl for an external agent link (default-deny missing)")
	}
	out, ok := drainOutput(handler)
	if !ok {
		t.Fatal("expected an error response for the refused command")
	}
	if !strings.Contains(out, "E_FORBIDDEN") {
		t.Fatalf("expected E_FORBIDDEN in the refusal, got %q", out)
	}
	if !strings.Contains(out, "not registered") {
		t.Fatalf("expected the refusal to name the missing registration, got %q", out)
	}
}

// TestAgentGateConnectionCommandExempt — wshactivity is emitted by every wsh
// invocation. It must reach the impl even on an external link, otherwise each
// command would burn a rate-limit slot and write a denied audit line.
func TestAgentGateConnectionCommandExempt(t *testing.T) {
	const linkId = baseds.LinkId(90013)
	SetLinkGrant(linkId, Grant{Scopes: []string{"observe"}, AgentName: "redtest", Jti: "redjti"})
	t.Cleanup(func() { ClearLinkGrant(linkId) })

	impl := &gateTestImpl{}
	handler := newGateTestHandler("wshactivity", linkId)

	serverImplAdapter(impl)(handler)
	if !impl.activityCalled.Load() {
		t.Fatal("connection plumbing wshactivity must bypass the default-deny")
	}
	if out, ok := drainOutput(handler); ok && strings.Contains(out, "E_FORBIDDEN") {
		t.Fatalf("wshactivity must not be refused, got %q", out)
	}
}

// TestAgentGateAppLevelUnaffected — an app-level connection (no grant, i.e. the
// user's own in-app token) keeps its old behaviour: unregistered commands run.
// This guards the default-deny change against over-blocking in-app sessions.
func TestAgentGateAppLevelUnaffected(t *testing.T) {
	const linkId = baseds.LinkId(90012)
	ClearLinkGrant(linkId)

	impl := &gateTestImpl{}
	handler := newGateTestHandler("networkonline", linkId)

	serverImplAdapter(impl)(handler)
	if !impl.called.Load() {
		t.Fatal("app-level link must still reach unregistered commands")
	}
	if out, ok := drainOutput(handler); ok && strings.Contains(out, "E_FORBIDDEN") {
		t.Fatalf("app-level link must not be refused, got %q", out)
	}
}
