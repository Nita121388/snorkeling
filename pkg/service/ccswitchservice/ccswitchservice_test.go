// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package ccswitchservice

import (
	"context"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	_ "github.com/mattn/go-sqlite3"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// setupIsolatedImport prepares an isolated HOME (for cc-switch DB resolution)
// and config home (for waveai.json), and seeds a single eligible provider.
func setupIsolatedImport(t *testing.T, apiKey string) string {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)

	configDir := t.TempDir()
	oldConfig := wavebase.ConfigHome_VarCache
	wavebase.ConfigHome_VarCache = configDir
	t.Cleanup(func() { wavebase.ConfigHome_VarCache = oldConfig })

	dbPath := filepath.Join(home, ".cc-switch", "cc-switch.db")
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o700); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite3", "file:"+dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.ExecContext(context.Background(), `CREATE TABLE providers (
		id TEXT NOT NULL, app_type TEXT NOT NULL, name TEXT NOT NULL,
		settings_config TEXT NOT NULL, category TEXT, is_current BOOLEAN NOT NULL DEFAULT 0,
		PRIMARY KEY (id, app_type))`); err != nil {
		t.Fatal(err)
	}
	settings := map[string]any{
		"baseUrl": "https://example.invalid/v1",
		"api":     "openai-completions",
		"models":  []map[string]string{{"id": "test-model", "name": "test-model"}},
	}
	if apiKey != "" {
		settings["apiKey"] = apiKey
	}
	settingsJSON, _ := json.Marshal(settings)
	if _, err := db.ExecContext(context.Background(),
		`INSERT INTO providers (id, app_type, name, settings_config, category, is_current) VALUES (?,?,?,?,?,0)`,
		"test-vendor", "pi", "Test Vendor", string(settingsJSON), nil); err != nil {
		t.Fatal(err)
	}
	return configDir
}

func readWaveAIConfig(t *testing.T, configDir string) map[string]map[string]any {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(configDir, "waveai.json"))
	if err != nil {
		t.Fatal(err)
	}
	raw := map[string]map[string]any{}
	if err := json.Unmarshal(b, &raw); err != nil {
		t.Fatal(err)
	}
	return raw
}

func TestImportWaveAIDefaultCapabilities(t *testing.T) {
	configDir := setupIsolatedImport(t, "")
	resp, err := (&CcSwitchService{}).ImportWaveAI(context.Background(), &ImportWaveAIRequest{VendorID: "test-vendor", AppType: "pi"})
	if err != nil {
		t.Fatal(err)
	}
	cfg := readWaveAIConfig(t, configDir)[resp.ModeKey]
	got, ok := cfg["ai:capabilities"].([]any)
	if !ok {
		t.Fatalf("ai:capabilities missing or wrong type: %#v", cfg["ai:capabilities"])
	}
	if len(got) != 1 || got[0] != "tools" {
		t.Fatalf("ai:capabilities = %#v, want [tools]", got)
	}
}

func TestImportWaveAIPreservesExistingModes(t *testing.T) {
	configDir := setupIsolatedImport(t, "")
	existing := map[string]map[string]any{
		"other@mode": {"ai:provider": "custom", "ai:capabilities": []string{"images"}},
	}
	b, _ := json.MarshalIndent(existing, "", "  ")
	if err := os.WriteFile(filepath.Join(configDir, "waveai.json"), b, 0o600); err != nil {
		t.Fatal(err)
	}
	resp, err := (&CcSwitchService{}).ImportWaveAI(context.Background(), &ImportWaveAIRequest{VendorID: "test-vendor", AppType: "pi"})
	if err != nil {
		t.Fatal(err)
	}
	raw := readWaveAIConfig(t, configDir)
	other, ok := raw["other@mode"]
	if !ok {
		t.Fatal("existing mode was removed")
	}
	if other["ai:provider"] != "custom" {
		t.Fatalf("existing mode changed: %#v", other)
	}
	caps, _ := json.Marshal(other["ai:capabilities"])
	if string(caps) != `["images"]` {
		t.Fatalf("existing mode capabilities changed: %s", caps)
	}
	if _, ok := raw[resp.ModeKey]; !ok {
		t.Fatal("imported mode not written")
	}
}

func TestImportWaveAICustomCapabilities(t *testing.T) {
	configDir := setupIsolatedImport(t, "")
	resp, err := (&CcSwitchService{}).ImportWaveAI(context.Background(), &ImportWaveAIRequest{
		VendorID:     "test-vendor",
		AppType:      "pi",
		Capabilities: []string{" tools ", "images", "", "tools", "  "},
	})
	if err != nil {
		t.Fatal(err)
	}
	cfg := readWaveAIConfig(t, configDir)[resp.ModeKey]
	gotAny, ok := cfg["ai:capabilities"].([]any)
	if !ok {
		t.Fatalf("ai:capabilities missing or wrong type: %#v", cfg["ai:capabilities"])
	}
	got := make([]string, len(gotAny))
	for i, v := range gotAny {
		got[i], _ = v.(string)
	}
	want := []string{"tools", "images"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("ai:capabilities = %#v, want %#v", got, want)
	}
}
