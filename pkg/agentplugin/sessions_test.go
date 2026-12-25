// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

func TestSessionProviderSpecsTrustGate(t *testing.T) {
	pluginsRoot, trustPath, opts := newTestRoots(t)
	// Route the default discovery path (DiscoverOptions{}) at the isolated
	// roots too, since SessionProviderSpecs never takes explicit options.
	t.Setenv(PluginDirEnvVar, pluginsRoot)
	t.Setenv(TrustFileEnvVar, trustPath)
	_ = opts
	manifest := `{
		"schemaVersion": 1,
		"id": "cursor-cli",
		"version": "0.1.0",
		"identity": {"label": "Cursor CLI"},
		"sessions": {"mode": "external-cmd",
			"listCmd": ["node", "list.mjs"], "readCmd": ["node", "read.mjs"]},
		"chat": {"tier": "sidecar-acp", "entry": ["node", "acp.mjs"], "capabilities": {}}
	}`
	dir := writePlugin(t, pluginsRoot, "cursor-cli", manifest, map[string]string{
		"list.mjs": "// list", "read.mjs": "// read", "acp.mjs": "// sidecar",
	})

	// Untrusted: no specs (the external-cmd scripts must not run).
	if specs := SessionProviderSpecs(wconfig.SettingsType{}); len(specs) != 0 {
		t.Fatalf("untrusted plugin yielded specs: %+v", specs)
	}

	// Approve current bytes → spec exposed with the resolved command paths.
	manifestData, err := os.ReadFile(filepath.Join(dir, "manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	store, err := LoadTrustStore(trustPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Approve("cursor-cli", Sha256Hex(manifestData), Sha256Hex([]byte("// sidecar")), ApprovedByCLI); err != nil {
		t.Fatal(err)
	}
	specs := SessionProviderSpecs(wconfig.SettingsType{})
	if len(specs) != 1 {
		t.Fatalf("specs = %+v, want 1", specs)
	}
	spec := specs[0]
	if spec.Source != "cursor-cli" || spec.Label != "Cursor CLI" || spec.Mode != SessionsModeExternalCmd {
		t.Fatalf("spec = %+v", spec)
	}
	if len(spec.ListCmd) != 2 || spec.ListCmd[1] != filepath.Join(dir, "list.mjs") {
		t.Fatalf("listCmd = %v (plugin-relative paths must resolve)", spec.ListCmd)
	}
	if len(spec.ReadCmd) != 2 || spec.ReadCmd[1] != filepath.Join(dir, "read.mjs") {
		t.Fatalf("readCmd = %v", spec.ReadCmd)
	}

	// Disabled plugin: no specs.
	settings := wconfig.SettingsType{}
	settings.AgentProfiles = map[string]wconfig.AgentProfileConfigType{"cursor-cli": {Disabled: true}}
	if specs := SessionProviderSpecs(settings); len(specs) != 0 {
		t.Fatalf("disabled plugin yielded specs: %+v", specs)
	}
}
