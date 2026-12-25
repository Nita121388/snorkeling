// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentplugin"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

func writeJSONLFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestDeclarativeJSONLProviderListAndLoadMessages(t *testing.T) {
	root := t.TempDir()
	writeJSONLFile(t, filepath.Join(root, "s1.jsonl"), `{"type":"meta","session_id":"abc-123","title":"My Session","updated_at":"2026-12-25T10:00:00Z","cwd":"/proj/x"}
{"role":"user","text":"hello"}
{"role":"assistant","text":"world"}
`)
	writeJSONLFile(t, filepath.Join(root, "sub", "s2.jsonl"), `{"session_id":"def-456","title":"Nested","updated_at":1766000000000}
{"role":"user","content":"nested user"}
`)
	writeJSONLFile(t, filepath.Join(root, "ignored.txt"), `not a session`)
	writeJSONLFile(t, filepath.Join(root, "sub", "ignored.log"), `{"role":"user","text":"x"}`)

	provider := NewDeclarativeJSONLProvider(DeclarativeJSONLConfig{
		Source:  "cursor-cli",
		Label:   "Cursor CLI",
		RootDir: root,
		Glob:    "**/*.jsonl",
		Fields: DeclarativeJSONLFields{
			ID:          "session_id",
			Title:       "title",
			UpdatedAt:   "updated_at",
			ProjectPath: "cwd",
			MessageRole: "role",
			MessageText: "text",
		},
	})
	if provider.Source() != "cursor-cli" || provider.Label() != "Cursor CLI" {
		t.Fatalf("source/label = %q/%q", provider.Source(), provider.Label())
	}
	summaries, err := provider.List(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(summaries) != 2 {
		t.Fatalf("summary count = %d, want 2 (glob must match nested dir, skip .txt/.log): %+v", len(summaries), summaries)
	}
	byID := map[string]SessionSummary{}
	for _, s := range summaries {
		byID[s.ID] = s
	}
	s1 := byID["abc-123"]
	if s1.Title != "My Session" || s1.ProjectPath != "/proj/x" {
		t.Fatalf("s1 = %+v", s1)
	}
	if s1.UpdatedAt == 0 || s1.MTime == 0 || s1.FilePath == "" {
		t.Fatalf("s1 timestamps/path missing: %+v", s1)
	}
	if s1.Key != StableKey("cursor-cli", s1.ID, s1.FilePath) {
		t.Fatalf("s1 key = %q", s1.Key)
	}
	s2 := byID["def-456"]
	if s2.Title != "Nested" {
		t.Fatalf("s2 = %+v", s2)
	}

	// LoadMessages maps role/text paths.
	messages, err := provider.LoadMessages(context.Background(), s1.FilePath)
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 2 {
		t.Fatalf("message count = %d, want 2", len(messages))
	}
	if messages[0].Role != RoleUser || messages[0].Text != "hello" || messages[0].Seq != 1 {
		t.Fatalf("messages[0] = %+v", messages[0])
	}
	if messages[1].Role != "assistant" || messages[1].Text != "world" {
		t.Fatalf("messages[1] = %+v", messages[1])
	}

	// Nested file with content-block messageText path ("content" default).
	nested := NewDeclarativeJSONLProvider(DeclarativeJSONLConfig{
		Source:  "cursor-cli",
		RootDir: root,
		Glob:    "**/*.jsonl",
		Fields: DeclarativeJSONLFields{
			ID:          "session_id",
			MessageRole: "role",
			MessageText: "content",
		},
	})
	messages, err = nested.LoadMessages(context.Background(), s2.FilePath)
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 1 || messages[0].Text != "nested user" {
		t.Fatalf("nested messages = %+v", messages)
	}
}

func TestDeclarativeJSONLProviderDefaults(t *testing.T) {
	root := t.TempDir()
	writeJSONLFile(t, filepath.Join(root, "only-file.jsonl"), `{"role":"user","text":"hi"}
{"role":"assistant","text":"yo"}
`)
	provider := NewDeclarativeJSONLProvider(DeclarativeJSONLConfig{Source: "plain", RootDir: root})
	summaries, err := provider.List(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(summaries) != 1 {
		t.Fatalf("summary count = %d", len(summaries))
	}
	s := summaries[0]
	if s.ID != "only-file" {
		t.Fatalf("fallback id = %q, want file base name", s.ID)
	}
	if s.UpdatedAt != s.MTime || s.MTime == 0 {
		t.Fatalf("updatedAt should fall back to mtime: %+v", s)
	}
	// First user message becomes the fallback title.
	if s.Title != "hi" {
		t.Fatalf("fallback title = %q", s.Title)
	}
	messages, err := provider.LoadMessages(context.Background(), s.FilePath)
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 2 || messages[0].Role != RoleUser || messages[1].Text != "yo" {
		t.Fatalf("default message mapping = %+v", messages)
	}
}

func TestDeclarativeJSONLProviderMissingRootIsEmpty(t *testing.T) {
	provider := NewDeclarativeJSONLProvider(DeclarativeJSONLConfig{
		Source:  "x",
		RootDir: filepath.Join(t.TempDir(), "does-not-exist"),
	})
	summaries, err := provider.List(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(summaries) != 0 {
		t.Fatalf("summaries = %+v", summaries)
	}
}

func TestDeclarativeJSONLProviderMaxScanFiles(t *testing.T) {
	root := t.TempDir()
	for i := 0; i < 5; i++ {
		writeJSONLFile(t, filepath.Join(root, "s"+string(rune('0'+i))+".jsonl"), `{"role":"user","text":"x"}`)
	}
	provider := NewDeclarativeJSONLProvider(DeclarativeJSONLConfig{
		Source:       "capped",
		RootDir:      root,
		MaxScanFiles: 3,
	})
	summaries, err := provider.List(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(summaries) != 3 {
		t.Fatalf("summary count = %d, want 3 (maxScanFiles cap)", len(summaries))
	}
}

func TestDeclarativeJSONLProviderContentBlockText(t *testing.T) {
	root := t.TempDir()
	writeJSONLFile(t, filepath.Join(root, "blocks.jsonl"), `{"role":"user","content":[{"type":"text","text":"part one "},{"type":"text","text":"part two"}]}
{"role":"assistant","content":[{"type":"image","source":"..."}]}
`)
	provider := NewDeclarativeJSONLProvider(DeclarativeJSONLConfig{
		Source:  "blocks",
		RootDir: root,
		Fields:  DeclarativeJSONLFields{MessageRole: "role", MessageText: "content"},
	})
	summaries, _ := provider.List(context.Background())
	if len(summaries) != 1 {
		t.Fatalf("summaries = %+v", summaries)
	}
	messages, err := provider.LoadMessages(context.Background(), summaries[0].FilePath)
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 1 {
		t.Fatalf("only the readable text block should map: %+v", messages)
	}
	if messages[0].Text != "part one \npart two" {
		t.Fatalf("text = %q", messages[0].Text)
	}
}

// TestDefaultProvidersIncludesTrustedPluginJSONL proves the manifest-driven
// wiring (Pack P5): a *trusted* external plugin with a jsonl sessions facet
// registers a provider through the generic DefaultProviders path, while the
// same plugin stays invisible while untrusted.
func TestDefaultProvidersIncludesTrustedPluginJSONL(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not available; manifest trust hashing path is exercised in pkg/agentplugin tests")
	}
	tmp := t.TempDir()
	pluginDir := filepath.Join(tmp, "plugins", "agents")
	agentDir := filepath.Join(pluginDir, "jsonl-agent")
	sessionsRoot := filepath.Join(tmp, "agent-sessions")
	writeJSONLFile(t, filepath.Join(sessionsRoot, "s1.jsonl"), `{"session_id":"p-1","title":"Plugin Session"}
{"role":"user","text":"hello plugin"}
`)
	t.Setenv(agentplugin.PluginDirEnvVar, pluginDir)
	t.Setenv(agentplugin.TrustFileEnvVar, filepath.Join(tmp, "plugin-trust.json"))
	manifest := `{
		"schemaVersion": 1,
		"id": "jsonl-agent",
		"version": "0.1.0",
		"identity": {"label": "JSONL Agent"},
		"sessions": {"mode": "jsonl", "rootDir": "` + filepath.ToSlash(sessionsRoot) + `", "glob": "**/*.jsonl",
			"fields": {"id": "session_id", "title": "title", "messageRole": "role", "messageText": "text"}}
	}`
	if err := os.MkdirAll(agentDir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(agentDir, "manifest.json"), []byte(manifest), 0o600); err != nil {
		t.Fatal(err)
	}

	findProvider := func() Provider {
		for _, p := range defaultProvidersWithSettings(wconfig.SettingsType{}) {
			if p.Source() == "jsonl-agent" {
				return p
			}
		}
		return nil
	}
	// Untrusted: not registered.
	if p := findProvider(); p != nil {
		t.Fatalf("untrusted plugin registered as provider: %T", p)
	}
	// Approve the current bytes → registered → lists sessions.
	store, err := agentplugin.LoadTrustStore("")
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(agentDir, "manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Approve("jsonl-agent", agentplugin.Sha256Hex(data), "", agentplugin.ApprovedByCLI); err != nil {
		t.Fatal(err)
	}
	provider := findProvider()
	if provider == nil {
		t.Fatal("trusted plugin not registered as sessions provider")
	}
	if _, ok := provider.(*DeclarativeJSONLProvider); !ok {
		t.Fatalf("provider type = %T", provider)
	}
	summaries, err := provider.List(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(summaries) != 1 || summaries[0].ID != "p-1" || summaries[0].Title != "Plugin Session" {
		t.Fatalf("summaries = %+v", summaries)
	}
}
