// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// setupEchoACP copies the repository's examples/agent-plugins/echo-acp plugin
// verbatim (byte-for-byte, zero modification) into an isolated t.TempDir
// plugin root and points the plugin/trust env overrides at it.
func setupEchoACP(t *testing.T) (pluginsRoot, trustPath, echoDir string) {
	t.Helper()
	if _, err := exec.LookPath("node"); err != nil {
		t.Skipf("node not on PATH: %v", err)
	}
	tmp := t.TempDir()
	pluginsRoot = filepath.Join(tmp, "plugins", "agents")
	echoDir = filepath.Join(pluginsRoot, "echo-acp")
	if err := os.MkdirAll(echoDir, 0700); err != nil {
		t.Fatal(err)
	}
	src := filepath.Join("..", "..", "examples", "agent-plugins", "echo-acp")
	for _, name := range []string{"manifest.json", "acp.mjs"} {
		data, err := os.ReadFile(filepath.Join(src, name))
		if err != nil {
			t.Fatalf("read example %s: %v", name, err)
		}
		if err := os.WriteFile(filepath.Join(echoDir, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	trustPath = filepath.Join(tmp, "plugin-trust.json")
	t.Setenv(PluginDirEnvVar, pluginsRoot)
	t.Setenv(TrustFileEnvVar, trustPath)
	return pluginsRoot, trustPath, echoDir
}

// approveEchoACP runs one discovery pass and approves the current echo-acp
// bytes, returning the approved record.
func approveEchoACP(t *testing.T) DiscoveredPlugin {
	t.Helper()
	plugins, _ := DiscoverPlugins(wconfig.SettingsType{}, DiscoverOptions{})
	rec, ok := findPlugin(plugins, "echo-acp")
	if !ok {
		t.Fatal("echo-acp not discovered")
	}
	store, err := LoadTrustStore("")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Approve("echo-acp", rec.ManifestSha256, rec.EntrySha256, ApprovedByCLI); err != nil {
		t.Fatal(err)
	}
	return rec
}

// eventCollector is a lock-free ChatEvent log: the subscriber callback only
// performs a buffered send (never blocks the session read loop), and a single
// drain goroutine appends under mu for snapshot readers.
type eventCollector struct {
	ch     chan chat.ChatEvent
	mu     sync.Mutex
	events []chat.ChatEvent
}

func newEventCollector() *eventCollector {
	c := &eventCollector{ch: make(chan chat.ChatEvent, 4096)}
	go func() {
		for evt := range c.ch {
			c.mu.Lock()
			c.events = append(c.events, evt)
			c.mu.Unlock()
		}
	}()
	return c
}

func (c *eventCollector) onEvent(evt chat.ChatEvent) {
	select {
	case c.ch <- evt:
	default: // buffer full: never block the session pipeline
	}
}

func (c *eventCollector) snapshot() []chat.ChatEvent {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]chat.ChatEvent(nil), c.events...)
}

func (c *eventCollector) waitFor(t *testing.T, typ chat.ChatEventType, timeout time.Duration) chat.ChatEvent {
	return c.waitForCount(t, typ, 1, timeout)
}

func (c *eventCollector) waitForCount(t *testing.T, typ chat.ChatEventType, want int, timeout time.Duration) chat.ChatEvent {
	t.Helper()
	deadline := time.Now().Add(timeout)
	var events []chat.ChatEvent
	for time.Now().Before(deadline) {
		events = c.snapshot()
		count := 0
		var last chat.ChatEvent
		for _, evt := range events {
			if evt.Type == typ {
				count++
				last = evt
			}
		}
		if count >= want {
			return last
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %d x %q; events so far: %+v", want, typ, events)
	return chat.ChatEvent{}
}

// TestEchoACPZeroModificationDiscovery proves acceptance criterion 2's first
// half: the unmodified example plugin from examples/agent-plugins/echo-acp
// appears in the generic loader's listing with its capability metadata after
// trust approval — without touching any Go or TS source for it.
func TestEchoACPZeroModificationDiscovery(t *testing.T) {
	_, _, echoDir := setupEchoACP(t)

	// Before approval: listed but not usable.
	plugins, _ := DiscoverPlugins(wconfig.SettingsType{}, DiscoverOptions{})
	rec, ok := findPlugin(plugins, "echo-acp")
	if !ok {
		t.Fatal("echo-acp not discovered")
	}
	if rec.TrustState != TrustUntrusted {
		t.Fatalf("initial trust = %q, want untrusted", rec.TrustState)
	}

	// Approve via the trust API, then re-discover through the generic path.
	rec = approveEchoACP(t)
	plugins, _ = DiscoverPlugins(wconfig.SettingsType{}, DiscoverOptions{})
	rec, ok = findPlugin(plugins, "echo-acp")
	if !ok || rec.TrustState != TrustTrusted {
		t.Fatalf("after approve: ok=%v trust=%q", ok, rec.TrustState)
	}

	// Zero-modification evidence: the pinned bytes are the repo example's
	// bytes, and the record came from the generic external loader.
	srcManifest, err := os.ReadFile(filepath.Join("..", "..", "examples", "agent-plugins", "echo-acp", "manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	if rec.ManifestSha256 != Sha256Hex(srcManifest) {
		t.Fatalf("manifest sha %q != example sha %q (plugin was modified?)", rec.ManifestSha256, Sha256Hex(srcManifest))
	}
	if rec.EntryPath != filepath.Join(echoDir, "acp.mjs") {
		t.Fatalf("entry = %q", rec.EntryPath)
	}
	if rec.Manifest.Origin != OriginExternal || rec.Origin != OriginExternal {
		t.Fatalf("origin = %q/%q", rec.Manifest.Origin, rec.Origin)
	}

	// Capability metadata surfaced from the manifest.
	if rec.Manifest.Identity.Label != "Echo ACP" || rec.Manifest.Identity.Emoji != "🔁" {
		t.Fatalf("identity facet = %+v", rec.Manifest.Identity)
	}
	caps := rec.Manifest.Chat.ChatCapabilities()
	if !caps.SupportsStreaming || !caps.SupportsAskUser || caps.CLIBinary != "node" || !caps.CLIAvailable {
		t.Fatalf("capabilities = %+v", caps)
	}
	if len(caps.StaticModels) != 1 || caps.StaticModels[0].ID != "echo-1" {
		t.Fatalf("staticModels = %+v", caps.StaticModels)
	}

	// All six builtins still present next to the external plugin.
	if len(plugins) != 7 {
		t.Fatalf("plugin count = %d, want 7 (6 builtin + echo-acp)", len(plugins))
	}
}

// TestEchoACPClosedLoop drives the full ACP conversation through the generic
// loader + chat registry: initialize → session/new → session/prompt →
// stream → AskUser (session/request_permission) → permission/respond →
// turn/done, asserting the ChatEvent sequence. A second plain prompt proves
// the turn state machine resets between turns.
func TestEchoACPClosedLoop(t *testing.T) {
	setupEchoACP(t)
	rec := approveEchoACP(t)

	// Dynamic chat-provider registration (RegisterProviderFactory hook, pack
	// P5): the plugin enters the central registry without any compile-time
	// table change.
	adapter := NewACPAdapter(rec.Manifest, rec.Dir)
	prevFactory := chat.RegisterProviderFactory("echo-acp", func() chat.Provider { return adapter })
	defer chat.RegisterProviderFactory("echo-acp", prevFactory)

	provider, err := chat.ProviderForSource("echo-acp")
	if err != nil {
		t.Fatal(err)
	}
	if provider.Source() != "echo-acp" {
		t.Fatalf("source = %q", provider.Source())
	}
	caps := provider.Capabilities()
	if !caps.SupportsAskUser || caps.CLIBinary != "node" {
		t.Fatalf("capabilities = %+v", caps)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	session, err := provider.Start(ctx, chat.StartOptions{ProjectPath: t.TempDir()})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer session.Close()

	collector := newEventCollector()
	unsub := session.OnEvent(collector.onEvent)
	defer unsub()

	// --- Turn 1: guarded prompt (asks permission once). ---
	if err := session.Prompt(ctx, "guarded permission echo"); err != nil {
		t.Fatalf("prompt 1: %v", err)
	}
	ask := collector.waitFor(t, chat.AskUser, 15*time.Second)
	if ask.AskUserID == "" || ask.AskUserBody == nil {
		t.Fatalf("AskUser event malformed: %+v", ask)
	}
	if _, ok := ask.AskUserBody["options"]; !ok {
		t.Fatalf("AskUser body missing options: %+v", ask.AskUserBody)
	}

	// Answer the permission request through the ACP provider.
	if err := adapter.RespondPermission(ctx, session, ask.AskUserID, PermissionAllow, nil); err != nil {
		t.Fatalf("RespondPermission: %v", err)
	}
	collector.waitFor(t, chat.TurnEnd, 15*time.Second)

	// --- Turn 2: plain echo (no permission). If the turn state had not
	// reset after turn 1, this prompt would fail with "agent is busy". ---
	if err := session.Prompt(ctx, "second plain echo"); err != nil {
		t.Fatalf("prompt 2 (turn state must have reset after turn 1): %v", err)
	}
	collector.waitForCount(t, chat.TurnEnd, 2, 15*time.Second)

	// --- Sequence assertions. ---
	events := collector.snapshot()
	var seq []string
	for _, evt := range events {
		seq = append(seq, string(evt.Type))
	}
	joined := strings.Join(seq, ",")
	// Turn 1: thread_started → turn_start → thinking → ask_user → assistant
	// deltas (24-char chunks) → turn_end. Turn 2: turn_start → assistant
	// deltas → turn_end.
	wantPrefix := []string{
		string(chat.ThreadStart),
		string(chat.TurnStart),
		string(chat.ThinkingDelta),
		string(chat.AskUser),
	}
	for i, want := range wantPrefix {
		if i >= len(seq) || seq[i] != want {
			t.Fatalf("event sequence mismatch at %d: got %q, want %q (full: %s)", i, seq[i], want, joined)
		}
	}
	// After ask_user: at least one assistant delta, then turn_end, then the
	// second turn.
	rest := seq[len(wantPrefix):]
	sawDelta := false
	turnEnds := 0
	for _, typ := range rest {
		switch typ {
		case string(chat.AssistantDelta):
			if turnEnds == 0 {
				sawDelta = true
			}
		case string(chat.TurnEnd):
			turnEnds++
		}
	}
	if !sawDelta || turnEnds != 2 {
		t.Fatalf("turn structure wrong: delta=%v turnEnds=%d (full: %s)", sawDelta, turnEnds, joined)
	}
	// Turn 1 text streamed in deltas: "echo (allowed): guarded permission echo".
	var text1 strings.Builder
	for _, evt := range events {
		if evt.Type == chat.AssistantDelta && !strings.Contains(evt.Text, "second plain echo") {
			text1.WriteString(evt.Text)
		}
	}
	if got := text1.String(); !strings.Contains(got, "echo (allowed): guarded permission echo") {
		t.Fatalf("turn 1 assistant text = %q (events: %s)", got, joined)
	}
	// The promoted session id from session/new flowed through ThreadStart.
	if !strings.HasPrefix(events[0].SessionID, "echo-") {
		t.Fatalf("ThreadStart session id = %q", events[0].SessionID)
	}
	// Turn 2 produced its own deltas.
	var text2 strings.Builder
	for _, evt := range events {
		if evt.Type == chat.AssistantDelta && strings.Contains(evt.Text, "second plain echo") {
			text2.WriteString(evt.Text)
		}
	}
	if !strings.Contains(text2.String(), "echo: second plain echo") {
		t.Fatalf("turn 2 assistant text = %q", text2.String())
	}
}

// TestEchoACPTamperRefusesSpawn proves acceptance criterion 1's trust_stale
// gate end to end: after the entry bytes change, the generic loader marks the
// plugin trust_stale and the ACP provider refuses to spawn the sidecar.
func TestEchoACPTamperRefusesSpawn(t *testing.T) {
	_, _, echoDir := setupEchoACP(t)
	approveEchoACP(t)

	entry := filepath.Join(echoDir, "acp.mjs")
	if err := os.WriteFile(entry, []byte("// tampered by test\n"), 0600); err != nil {
		t.Fatal(err)
	}

	plugins, _ := DiscoverPlugins(wconfig.SettingsType{}, DiscoverOptions{})
	stale, ok := findPlugin(plugins, "echo-acp")
	if !ok || stale.TrustState != TrustStale {
		t.Fatalf("tampered plugin state = %q (ok=%v), want trust_stale", stale.TrustState, ok)
	}

	adapter := NewACPAdapter(stale.Manifest, stale.Dir)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := adapter.Start(ctx, chat.StartOptions{})
	if err == nil {
		t.Fatal("stale plugin must refuse to spawn the sidecar")
	}
	if !strings.Contains(err.Error(), TrustStale) {
		t.Fatalf("refusal error = %q, want it to mention trust_stale", err)
	}
}

// TestEchoACPUntrustedRefusesSpawn: approval is mandatory before any spawn.
func TestEchoACPUntrustedRefusesSpawn(t *testing.T) {
	setupEchoACP(t)
	plugins, _ := DiscoverPlugins(wconfig.SettingsType{}, DiscoverOptions{})
	rec, ok := findPlugin(plugins, "echo-acp")
	if !ok || rec.TrustState != TrustUntrusted {
		t.Fatalf("state = %q (ok=%v)", rec.TrustState, ok)
	}
	adapter := NewACPAdapter(rec.Manifest, rec.Dir)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := adapter.Start(ctx, chat.StartOptions{})
	if err == nil {
		t.Fatal("untrusted plugin must refuse to spawn the sidecar")
	}
	if !strings.Contains(err.Error(), TrustUntrusted) {
		t.Fatalf("refusal error = %q", err)
	}
}

// TestEchoACPPermissionDenied is the P6a deny path: answering the AskUser
// request with deny must send permission/respond {outcome: "deny"} and end
// the turn with TurnFailed (the echo sidecar reports turn/error on denial),
// and the turn state must reset so the next prompt still works.
func TestEchoACPPermissionDenied(t *testing.T) {
	setupEchoACP(t)
	rec := approveEchoACP(t)

	adapter := NewACPAdapter(rec.Manifest, rec.Dir)
	prevFactory := chat.RegisterProviderFactory("echo-acp", func() chat.Provider { return adapter })
	defer chat.RegisterProviderFactory("echo-acp", prevFactory)

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	session, err := adapter.Start(ctx, chat.StartOptions{ProjectPath: t.TempDir()})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer session.Close()

	collector := newEventCollector()
	unsub := session.OnEvent(collector.onEvent)
	defer unsub()

	if err := session.Prompt(ctx, "guarded permission echo"); err != nil {
		t.Fatalf("prompt: %v", err)
	}
	ask := collector.waitFor(t, chat.AskUser, 15*time.Second)
	if ask.AskUserID == "" {
		t.Fatalf("AskUser event malformed: %+v", ask)
	}

	// Deny through the same writeback channel the Hub approval board uses.
	if err := adapter.RespondPermission(ctx, session, ask.AskUserID, PermissionDeny, nil); err != nil {
		t.Fatalf("RespondPermission(deny): %v", err)
	}
	fail := collector.waitFor(t, chat.TurnFailed, 15*time.Second)
	if !strings.Contains(fail.Error, "denied") {
		t.Fatalf("TurnFailed error = %q, want it to mention denial", fail.Error)
	}

	// The turn state must have reset: a plain second prompt is accepted.
	if err := session.Prompt(ctx, "second plain echo"); err != nil {
		t.Fatalf("prompt 2 (turn state must reset after denial): %v", err)
	}
	collector.waitFor(t, chat.TurnEnd, 15*time.Second)
	var text2 strings.Builder
	for _, evt := range collector.snapshot() {
		if evt.Type == chat.AssistantDelta {
			text2.WriteString(evt.Text)
		}
	}
	if !strings.Contains(text2.String(), "echo: second plain echo") {
		t.Fatalf("turn 2 assistant text = %q", text2.String())
	}
}
