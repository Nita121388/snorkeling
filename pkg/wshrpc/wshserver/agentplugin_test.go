// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentplugin"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// isolatePluginEnv points the plugin discovery dir, trust store, and settings
// config home at fresh temp dirs so no plugin handler test can ever read or
// write the developer's real config.
func isolatePluginEnv(t *testing.T) string {
	t.Helper()
	tmp := t.TempDir()
	pluginDir := filepath.Join(tmp, "plugins", "agents")
	if err := os.MkdirAll(pluginDir, 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv(agentplugin.PluginDirEnvVar, pluginDir)
	t.Setenv(agentplugin.TrustFileEnvVar, filepath.Join(tmp, "plugin-trust.json"))
	oldHome := wavebase.ConfigHome_VarCache
	wavebase.ConfigHome_VarCache = filepath.Join(tmp, "config")
	if err := os.MkdirAll(wavebase.ConfigHome_VarCache, 0700); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { wavebase.ConfigHome_VarCache = oldHome })
	return pluginDir
}

// copyEchoACPExample installs the repo's unmodified example plugin into the
// isolated plugin dir.
func copyEchoACPExample(t *testing.T, pluginDir string) {
	t.Helper()
	if _, err := exec.LookPath("node"); err != nil {
		t.Skipf("node not on PATH: %v", err)
	}
	dest := filepath.Join(pluginDir, "echo-acp")
	if err := os.MkdirAll(dest, 0700); err != nil {
		t.Fatal(err)
	}
	src := filepath.Join("..", "..", "..", "examples", "agent-plugins", "echo-acp")
	for _, name := range []string{"manifest.json", "acp.mjs"} {
		data, err := os.ReadFile(filepath.Join(src, name))
		if err != nil {
			t.Fatalf("read example %s: %v", name, err)
		}
		if err := os.WriteFile(filepath.Join(dest, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
}

func findListedPlugin(plugins []wshrpc.AgentPluginInfo, id string) (wshrpc.AgentPluginInfo, bool) {
	for _, p := range plugins {
		if p.ID == id {
			return p, true
		}
	}
	return wshrpc.AgentPluginInfo{}, false
}

func TestAgentPluginListIncludesBuiltinsAndExternal(t *testing.T) {
	pluginDir := isolatePluginEnv(t)
	copyEchoACPExample(t, pluginDir)

	ws := &WshServer{}
	result, err := ws.AgentPluginListCommand(context.Background(), wshrpc.AgentPluginListRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Plugins) != 7 {
		t.Fatalf("plugin count = %d, want 7 (6 builtin + echo-acp)", len(result.Plugins))
	}
	for _, id := range []string{"antigravity", "codex", "claude", "opencode", "pi", "gemini"} {
		p, ok := findListedPlugin(result.Plugins, id)
		if !ok {
			t.Errorf("builtin %q missing", id)
			continue
		}
		if p.Origin != "builtin" || p.TrustState != agentplugin.TrustBuiltin {
			t.Errorf("builtin %q origin=%q trust=%q", id, p.Origin, p.TrustState)
		}
	}
	echo, ok := findListedPlugin(result.Plugins, "echo-acp")
	if !ok {
		t.Fatal("echo-acp missing")
	}
	if echo.TrustState != agentplugin.TrustUntrusted || echo.Origin != "external" {
		t.Fatalf("echo-acp trust=%q origin=%q", echo.TrustState, echo.Origin)
	}
	if echo.Chat == nil || !echo.Chat.SupportsAskUser || echo.Chat.Tier != "sidecar-acp" {
		t.Fatalf("echo-acp chat info = %+v", echo.Chat)
	}
	if !echo.HasChat || echo.HasHooks || echo.HasSessions {
		t.Fatalf("echo-acp facet flags wrong: launch=%v hooks=%v sessions=%v chat=%v", echo.HasLaunch, echo.HasHooks, echo.HasSessions, echo.HasChat)
	}
	if echo.ManifestSha256 == "" || echo.EntrySha256 == "" {
		t.Fatalf("echo-acp hashes missing: %+v", echo)
	}
}

func TestAgentPluginListQuarantinedManifestShowsWarning(t *testing.T) {
	pluginDir := isolatePluginEnv(t)
	bad := filepath.Join(pluginDir, "broken-plugin")
	if err := os.MkdirAll(bad, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(bad, "manifest.json"), []byte(`{"schemaVersion": 9}`), 0600); err != nil {
		t.Fatal(err)
	}

	ws := &WshServer{}
	result, err := ws.AgentPluginListCommand(context.Background(), wshrpc.AgentPluginListRequest{})
	if err != nil {
		t.Fatal(err)
	}
	rec, ok := findListedPlugin(result.Plugins, "broken-plugin")
	if !ok {
		t.Fatal("quarantined plugin missing from listing")
	}
	if rec.ParseError == "" {
		t.Fatal("ParseError missing")
	}
	if len(result.Warnings) != 1 || !strings.Contains(result.Warnings[0], "broken-plugin") {
		t.Fatalf("warnings = %v", result.Warnings)
	}
}

func TestAgentPluginTrustRequiresConfirmAndValidatesDigest(t *testing.T) {
	pluginDir := isolatePluginEnv(t)
	copyEchoACPExample(t, pluginDir)
	ws := &WshServer{}

	if _, err := ws.AgentPluginTrustCommand(context.Background(), wshrpc.AgentPluginTrustRequest{PluginID: "echo-acp"}); err == nil || !strings.Contains(err.Error(), "E_FORBIDDEN") {
		t.Fatalf("trust without confirm: got %v, want E_FORBIDDEN", err)
	}
	if _, err := ws.AgentPluginTrustCommand(context.Background(), wshrpc.AgentPluginTrustRequest{PluginID: ""}); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("trust without id: got %v, want E_USAGE", err)
	}
	if _, err := ws.AgentPluginTrustCommand(context.Background(), wshrpc.AgentPluginTrustRequest{PluginID: "does-not-exist", Confirm: true}); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("unknown plugin: got %v, want E_USAGE", err)
	}
	if _, err := ws.AgentPluginTrustCommand(context.Background(), wshrpc.AgentPluginTrustRequest{PluginID: "codex", Confirm: true}); err == nil || !strings.Contains(err.Error(), "compiled-in") {
		t.Fatalf("builtin plugin: got %v, want compiled-in rejection", err)
	}
	if _, err := ws.AgentPluginTrustCommand(context.Background(), wshrpc.AgentPluginTrustRequest{PluginID: "echo-acp", Confirm: true, Digest: "deadbeef"}); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("digest mismatch: got %v, want E_USAGE", err)
	}

	// Approve with the current manifest digest.
	list, err := ws.AgentPluginListCommand(context.Background(), wshrpc.AgentPluginListRequest{})
	if err != nil {
		t.Fatal(err)
	}
	echo, _ := findListedPlugin(list.Plugins, "echo-acp")
	trust, err := ws.AgentPluginTrustCommand(context.Background(), wshrpc.AgentPluginTrustRequest{PluginID: "echo-acp", Confirm: true, Digest: echo.ManifestSha256})
	if err != nil {
		t.Fatal(err)
	}
	if trust.TrustState != agentplugin.TrustTrusted {
		t.Fatalf("trust state = %q", trust.TrustState)
	}

	// The chat registry picked the plugin up through SyncChatProviders.
	provider, err := chat.ProviderForSource("echo-acp")
	if err != nil {
		t.Fatalf("dynamic provider not registered: %v", err)
	}
	if provider.Source() != "echo-acp" {
		t.Fatalf("provider source = %q", provider.Source())
	}

	// Revoke (also requires confirm) → untrusted + registration withdrawn.
	if _, err := ws.AgentPluginTrustCommand(context.Background(), wshrpc.AgentPluginTrustRequest{PluginID: "echo-acp", Revoke: true}); err == nil || !strings.Contains(err.Error(), "E_FORBIDDEN") {
		t.Fatalf("revoke without confirm: got %v, want E_FORBIDDEN", err)
	}
	if _, err := ws.AgentPluginTrustCommand(context.Background(), wshrpc.AgentPluginTrustRequest{PluginID: "echo-acp", Revoke: true, Confirm: true}); err != nil {
		t.Fatal(err)
	}
	list, err = ws.AgentPluginListCommand(context.Background(), wshrpc.AgentPluginListRequest{})
	if err != nil {
		t.Fatal(err)
	}
	echo, _ = findListedPlugin(list.Plugins, "echo-acp")
	if echo.TrustState != agentplugin.TrustUntrusted {
		t.Fatalf("after revoke: trust = %q", echo.TrustState)
	}
	if _, err := chat.ProviderForSource("echo-acp"); err == nil {
		t.Fatal("revoked plugin must be withdrawn from the chat registry")
	}
}

func TestAgentPluginToggleWritesSettings(t *testing.T) {
	pluginDir := isolatePluginEnv(t)
	copyEchoACPExample(t, pluginDir)
	ws := &WshServer{}

	res, err := ws.AgentPluginToggleCommand(context.Background(), wshrpc.AgentPluginToggleRequest{PluginID: "echo-acp", Enable: false})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Disabled {
		t.Fatalf("result = %+v", res)
	}
	list, err := ws.AgentPluginListCommand(context.Background(), wshrpc.AgentPluginListRequest{})
	if err != nil {
		t.Fatal(err)
	}
	echo, _ := findListedPlugin(list.Plugins, "echo-acp")
	if !echo.Disabled {
		t.Fatal("disabled flag not reflected in listing")
	}
	// A disabled plugin is not registered as a dynamic chat provider.
	if _, err := chat.ProviderForSource("echo-acp"); err == nil {
		t.Fatal("disabled plugin must not be a chat provider")
	}

	// Re-enable.
	if _, err := ws.AgentPluginToggleCommand(context.Background(), wshrpc.AgentPluginToggleRequest{PluginID: "echo-acp", Enable: true}); err != nil {
		t.Fatal(err)
	}
	list, err = ws.AgentPluginListCommand(context.Background(), wshrpc.AgentPluginListRequest{})
	if err != nil {
		t.Fatal(err)
	}
	echo, _ = findListedPlugin(list.Plugins, "echo-acp")
	if echo.Disabled {
		t.Fatal("plugin still disabled after enable")
	}
}
