// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// writePlugin writes a minimal external plugin dir with the given manifest
// content and optional extra files, returning the plugin dir.
func writePlugin(t *testing.T, pluginsRoot, id, manifest string, files map[string]string) string {
	t.Helper()
	dir := filepath.Join(pluginsRoot, id)
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "manifest.json"), []byte(manifest), 0600); err != nil {
		t.Fatal(err)
	}
	for name, content := range files {
		p := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

const minimalSidecarManifest = `{
	"schemaVersion": 1,
	"id": "echo-acp",
	"version": "0.1.0",
	"identity": {"label": "Echo ACP"},
	"chat": {"tier": "sidecar-acp", "entry": ["node", "acp.mjs"], "protocol": "acp-v1",
		"capabilities": {"supportsStreaming": true, "supportsAskUser": true}}
}`

func newTestRoots(t *testing.T) (pluginsRoot, trustPath string, opts DiscoverOptions) {
	t.Helper()
	tmp := t.TempDir()
	pluginsRoot = filepath.Join(tmp, "plugins", "agents")
	if err := os.MkdirAll(pluginsRoot, 0700); err != nil {
		t.Fatal(err)
	}
	trustPath = filepath.Join(tmp, "plugin-trust.json")
	return pluginsRoot, trustPath, DiscoverOptions{PluginDir: pluginsRoot, TrustPath: trustPath}
}

func findPlugin(plugins []DiscoveredPlugin, id string) (DiscoveredPlugin, bool) {
	for _, p := range plugins {
		if p.Manifest.ID == id {
			return p, true
		}
	}
	return DiscoveredPlugin{}, false
}

func TestDiscoverPluginsBuiltinBaseline(t *testing.T) {
	_, _, opts := newTestRoots(t)
	plugins, warnings := DiscoverPlugins(wconfig.SettingsType{}, opts)
	if len(warnings) != 0 {
		t.Fatalf("unexpected warnings: %v", warnings)
	}
	if len(plugins) != 6 {
		t.Fatalf("plugin count = %d, want 6 (builtin only)", len(plugins))
	}
	for _, p := range plugins {
		if p.Origin != OriginBuiltin || p.TrustState != TrustBuiltin {
			t.Errorf("plugin %q origin=%q trust=%q, want builtin/builtin", p.Manifest.ID, p.Origin, p.TrustState)
		}
		if !p.Usable() {
			t.Errorf("builtin plugin %q not usable", p.Manifest.ID)
		}
	}
	// Sorted by id.
	for i := 1; i < len(plugins); i++ {
		if plugins[i-1].Manifest.ID > plugins[i].Manifest.ID {
			t.Fatalf("plugins not sorted: %v", plugins)
		}
	}
}

func TestDiscoverPluginsSettingsOverlay(t *testing.T) {
	_, _, opts := newTestRoots(t)
	settings := wconfig.SettingsType{}
	settings.AgentProfiles = map[string]wconfig.AgentProfileConfigType{
		"codex": {Label: "My Codex", Cmd: "codex2", Args: []string{"--x"}, ModelFlag: "-m"},
		"pi":    {Disabled: true},
	}
	plugins, _ := DiscoverPlugins(settings, opts)
	codex, ok := findPlugin(plugins, "codex")
	if !ok {
		t.Fatal("codex missing")
	}
	if codex.Manifest.Identity.Label != "My Codex" || codex.Manifest.Identity.CLIBinary != "codex2" {
		t.Fatalf("settings overlay not applied: %+v", codex.Manifest.Identity)
	}
	if codex.Manifest.Launch == nil || codex.Manifest.Launch.ModelFlag != "-m" || len(codex.Manifest.Launch.DefaultArgs) != 1 {
		t.Fatalf("launch overlay not applied: %+v", codex.Manifest.Launch)
	}
	if codex.Disabled {
		t.Error("codex unexpectedly disabled (settings had no disabled flag)")
	}
	pi, _ := findPlugin(plugins, "pi")
	if !pi.Disabled {
		t.Error("pi disabled flag not recorded")
	}
	// Untouched builtin keeps its data.
	claude, _ := findPlugin(plugins, "claude")
	if claude.Manifest.Identity.CLIBinary != "claude" || claude.Disabled {
		t.Fatalf("claude unexpectedly modified: %+v", claude.Manifest.Identity)
	}
}

func TestDiscoverPluginsExternalUntrustedAndTrusted(t *testing.T) {
	pluginsRoot, trustPath, opts := newTestRoots(t)
	writePlugin(t, pluginsRoot, "echo-acp", minimalSidecarManifest, map[string]string{"acp.mjs": "// sidecar"})

	// Untrusted: present in listing, not usable.
	plugins, _ := DiscoverPlugins(wconfig.SettingsType{}, opts)
	rec, ok := findPlugin(plugins, "echo-acp")
	if !ok {
		t.Fatal("untrusted external plugin missing from listing")
	}
	if rec.TrustState != TrustUntrusted || rec.Usable() {
		t.Fatalf("untrusted state = %q usable=%v", rec.TrustState, rec.Usable())
	}
	if rec.ManifestSha256 == "" || rec.EntrySha256 == "" {
		t.Fatalf("hashes not computed: %+v", rec)
	}
	if rec.EntryPath != filepath.Join(pluginsRoot, "echo-acp", "acp.mjs") {
		t.Fatalf("entry path = %q", rec.EntryPath)
	}

	// Approve → trusted.
	store, err := LoadTrustStore(trustPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Approve("echo-acp", rec.ManifestSha256, rec.EntrySha256, ApprovedByCLI); err != nil {
		t.Fatal(err)
	}
	plugins, _ = DiscoverPlugins(wconfig.SettingsType{}, opts)
	rec, ok = findPlugin(plugins, "echo-acp")
	if !ok || rec.TrustState != TrustTrusted || !rec.Usable() {
		t.Fatalf("after approve: ok=%v state=%q", ok, rec.TrustState)
	}
	if rec.Origin != OriginExternal {
		t.Fatalf("origin = %q", rec.Origin)
	}
	// Capability metadata from the manifest is surfaced.
	if rec.Manifest.Chat == nil || !rec.Manifest.Chat.Capabilities.SupportsStreaming {
		t.Fatalf("chat facet not carried: %+v", rec.Manifest.Chat)
	}
}

func TestDiscoverPluginsExternalSameIDPriority(t *testing.T) {
	pluginsRoot, trustPath, opts := newTestRoots(t)
	// External plugin with a builtin's id (codex).
	manifest := strings.Replace(minimalSidecarManifest, `"id": "echo-acp"`, `"id": "codex"`, 1)
	dir := writePlugin(t, pluginsRoot, "codex", manifest, map[string]string{"acp.mjs": "// sidecar"})

	// Untrusted external does NOT replace the builtin.
	plugins, warnings := DiscoverPlugins(wconfig.SettingsType{}, opts)
	rec, ok := findPlugin(plugins, "codex")
	if !ok {
		t.Fatal("codex missing")
	}
	if rec.Origin != OriginBuiltin {
		t.Fatalf("untrusted external took over builtin: %+v", rec)
	}
	foundWarning := false
	for _, w := range warnings {
		if strings.Contains(w, "untrusted") {
			foundWarning = true
		}
	}
	if !foundWarning {
		t.Fatalf("expected untrusted-override warning, got %v", warnings)
	}

	// Approving the external plugin makes it win the same-id merge.
	store, err := LoadTrustStore(trustPath)
	if err != nil {
		t.Fatal(err)
	}
	manifestData, err := os.ReadFile(filepath.Join(dir, "manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	entrySha, err := Sha256File(filepath.Join(dir, "acp.mjs"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Approve("codex", Sha256Hex(manifestData), entrySha, ApprovedByUI); err != nil {
		t.Fatal(err)
	}

	plugins, warnings = DiscoverPlugins(wconfig.SettingsType{}, opts)
	rec, ok = findPlugin(plugins, "codex")
	if !ok {
		t.Fatal("codex missing after approve")
	}
	if rec.Origin != OriginExternal || rec.TrustState != TrustTrusted {
		t.Fatalf("trusted external did not replace builtin: origin=%q trust=%q warnings=%v", rec.Origin, rec.TrustState, warnings)
	}
	if rec.Dir != dir {
		t.Fatalf("external dir = %q, want %q", rec.Dir, dir)
	}
	if rec.Manifest.Identity.Label != "Echo ACP" {
		t.Fatalf("manifest replaced? %+v", rec.Manifest.Identity)
	}
}

func TestDiscoverPluginsTamperBecomesStale(t *testing.T) {
	pluginsRoot, trustPath, opts := newTestRoots(t)
	dir := writePlugin(t, pluginsRoot, "echo-acp", minimalSidecarManifest, map[string]string{"acp.mjs": "// sidecar"})

	plugins, _ := DiscoverPlugins(wconfig.SettingsType{}, opts)
	rec, _ := findPlugin(plugins, "echo-acp")
	store, err := LoadTrustStore(trustPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Approve("echo-acp", rec.ManifestSha256, rec.EntrySha256, ApprovedByCLI); err != nil {
		t.Fatal(err)
	}

	// Tamper the entry file → trust_stale, unusable.
	if err := os.WriteFile(filepath.Join(dir, "acp.mjs"), []byte("// tampered"), 0600); err != nil {
		t.Fatal(err)
	}
	plugins, _ = DiscoverPlugins(wconfig.SettingsType{}, opts)
	rec, ok := findPlugin(plugins, "echo-acp")
	if !ok {
		t.Fatal("stale plugin missing from listing")
	}
	if rec.TrustState != TrustStale {
		t.Fatalf("tampered entry trust = %q, want trust_stale", rec.TrustState)
	}
	if rec.Usable() {
		t.Fatal("trust_stale plugin must not be usable")
	}

	// Tamper the manifest instead → also stale.
	if err := os.WriteFile(filepath.Join(dir, "acp.mjs"), []byte("// sidecar"), 0600); err != nil {
		t.Fatal(err)
	}
	tampered := strings.Replace(minimalSidecarManifest, `"label": "Echo ACP"`, `"label": "Echo ACP v2"`, 1)
	if err := os.WriteFile(filepath.Join(dir, "manifest.json"), []byte(tampered), 0600); err != nil {
		t.Fatal(err)
	}
	plugins, _ = DiscoverPlugins(wconfig.SettingsType{}, opts)
	rec, _ = findPlugin(plugins, "echo-acp")
	if rec.TrustState != TrustStale {
		t.Fatalf("tampered manifest trust = %q, want trust_stale", rec.TrustState)
	}
}

func TestDiscoverPluginsQuarantinesInvalidManifests(t *testing.T) {
	pluginsRoot, _, opts := newTestRoots(t)
	// 1. Schema violation.
	writePlugin(t, pluginsRoot, "bad-schema", `{"schemaVersion": 2, "id": "bad-schema", "version": "1", "identity": {"label": "X"}}`, nil)
	// 2. Missing identity.
	writePlugin(t, pluginsRoot, "no-identity", `{"schemaVersion": 1, "id": "no-identity", "version": "1"}`, nil)
	// 3. Manifest id does not match dir name.
	writePlugin(t, pluginsRoot, "wrong-dir", `{"schemaVersion": 1, "id": "other-id", "version": "1", "identity": {"label": "X"}}`, nil)
	// 4. Not JSON at all.
	writePlugin(t, pluginsRoot, "garbage", `not json`, nil)

	plugins, warnings := DiscoverPlugins(wconfig.SettingsType{}, opts)
	if len(warnings) != 4 {
		t.Fatalf("warnings = %d (%v), want 4", len(warnings), warnings)
	}
	for _, id := range []string{"bad-schema", "no-identity", "wrong-dir", "garbage"} {
		rec, ok := findPlugin(plugins, id)
		if !ok {
			t.Errorf("quarantined plugin %q missing from listing", id)
			continue
		}
		if rec.ParseError == "" {
			t.Errorf("plugin %q quarantined without ParseError", id)
		}
		if rec.Usable() {
			t.Errorf("plugin %q must not be usable", id)
		}
		if rec.TrustState != "" && rec.TrustState != TrustUntrusted {
			t.Errorf("plugin %q trust = %q", id, rec.TrustState)
		}
	}
	// Builtins still discovered alongside the quarantined entries.
	for _, id := range []string{"codex", "pi"} {
		if _, ok := findPlugin(plugins, id); !ok {
			t.Errorf("builtin %q lost", id)
		}
	}
}

func TestDiscoverPluginsDirWithoutManifestIgnored(t *testing.T) {
	pluginsRoot, _, opts := newTestRoots(t)
	if err := os.MkdirAll(filepath.Join(pluginsRoot, "not-a-plugin"), 0700); err != nil {
		t.Fatal(err)
	}
	plugins, warnings := DiscoverPlugins(wconfig.SettingsType{}, opts)
	if len(warnings) != 0 {
		t.Fatalf("warnings = %v", warnings)
	}
	if _, ok := findPlugin(plugins, "not-a-plugin"); ok {
		t.Fatal("dir without manifest must not become a plugin")
	}
	if len(plugins) != 6 {
		t.Fatalf("plugin count = %d, want 6", len(plugins))
	}
}

func TestPluginDirEnvOverride(t *testing.T) {
	tmp := t.TempDir()
	t.Setenv(PluginDirEnvVar, tmp)
	if got := DefaultPluginDir(); got != filepath.Clean(tmp) {
		t.Fatalf("DefaultPluginDir() = %q, want %q", got, tmp)
	}
	// "~/" in the env value expands too.
	t.Setenv(PluginDirEnvVar, "~/plugins-here")
	want := wavebase.ExpandHomeDirSafe(filepath.FromSlash("~/plugins-here"))
	if got := DefaultPluginDir(); got != want {
		t.Fatalf("DefaultPluginDir() = %q, want %q", got, want)
	}
}

func TestExpandManifestPathsNormalization(t *testing.T) {
	dir := t.TempDir()
	m, err := ParseManifest([]byte(`{
		"schemaVersion": 1, "id": "p1", "version": "1",
		"identity": {"label": "P1"},
		"sessions": {"mode": "jsonl", "rootDir": "sessions/here", "glob": "**/*.jsonl",
			"listCmd": ["node", "list.mjs"]},
		"hooks": {"mode": "declarative", "hostConfig": {"path": "~/.x/hooks.json", "format": "json-merge"},
			"scriptTemplate": "hooks/hook.mjs"},
		"chat": {"tier": "sidecar-acp", "entry": ["node", "bridge/acp.mjs"], "capabilities": {}}
	}`))
	if err != nil {
		t.Fatal(err)
	}
	// Create the referenced files so argv file detection sees them.
	for _, rel := range []string{"list.mjs", "hooks/hook.mjs", "bridge/acp.mjs"} {
		p := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("x"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	ExpandManifestPaths(m, dir)

	if m.Sessions.RootDir != filepath.Join(dir, "sessions", "here") {
		t.Fatalf("rootDir = %q", m.Sessions.RootDir)
	}
	if m.Sessions.ListCmd[1] != filepath.Join(dir, "list.mjs") {
		t.Fatalf("listCmd = %v", m.Sessions.ListCmd)
	}
	if !filepath.IsAbs(m.Hooks.HostConfig.Path) || strings.Contains(m.Hooks.HostConfig.Path, "~") {
		t.Fatalf("hostConfig.path = %q", m.Hooks.HostConfig.Path)
	}
	if m.Hooks.ScriptTemplate != filepath.Join(dir, "hooks", "hook.mjs") {
		t.Fatalf("scriptTemplate = %q", m.Hooks.ScriptTemplate)
	}
	if m.Chat.Entry[1] != filepath.Join(dir, "bridge", "acp.mjs") {
		t.Fatalf("entry = %v", m.Chat.Entry)
	}

	// Entry file resolution prefers the chat entry, falls back to the hook script.
	if got := EntryFilePath(m, dir); got != filepath.Join(dir, "bridge", "acp.mjs") {
		t.Fatalf("EntryFilePath = %q", got)
	}
	m.Chat = nil
	if got := EntryFilePath(m, dir); got != filepath.Join(dir, "hooks", "hook.mjs") {
		t.Fatalf("EntryFilePath(hooks fallback) = %q", got)
	}
	// Windows-style separators in entry survive FromSlash conversion.
	m2, _ := ParseManifest([]byte(`{"schemaVersion":1,"id":"p2","version":"1","identity":{"label":"P"},
		"chat":{"tier":"sidecar-acp","entry":["node","sub/acp.mjs"],"capabilities":{}}}`))
	if err := os.MkdirAll(filepath.Join(dir, "sub"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "sub", "acp.mjs"), []byte("x"), 0600); err != nil {
		t.Fatal(err)
	}
	ExpandManifestPaths(m2, dir)
	if m2.Chat.Entry[1] != filepath.Join(dir, "sub", "acp.mjs") {
		t.Fatalf("FromSlash conversion failed: %q", m2.Chat.Entry[1])
	}
}
