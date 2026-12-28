// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentplugin/builtin"
)

func validManifestJSON() string {
	return `{
		"schemaVersion": 1,
		"id": "cursor-cli",
		"version": "0.1.0",
		"origin": "external",
		"identity": {"label": "Cursor CLI", "cliBinary": "cursor-agent"},
		"launch": {"modelFlag": "--model", "resumeTemplate": ["resume", "{{sessionId}}"], "cwdMode": "process-dir"},
		"sessions": {"mode": "jsonl", "rootDir": "~/.cursor/sessions", "glob": "**/*.jsonl", "maxScanFiles": 2000,
			"fields": {"id": "session_id", "title": "title", "updatedAt": "updated_at", "projectPath": "cwd", "messageRole": "role", "messageText": "content"}},
		"chat": {"tier": "sidecar-acp", "entry": ["node", "bridge/acp-bridge.mjs"], "protocol": "acp-v1",
			"capabilities": {"supportsStreaming": true, "supportsAbort": true, "supportsAskUser": true},
			"staticModels": [{"id": "m1", "name": "Model One"}]}
	}`
}

func TestParseManifestValid(t *testing.T) {
	m, err := ParseManifest([]byte(validManifestJSON()))
	if err != nil {
		t.Fatalf("ParseManifest: %v", err)
	}
	if m.ID != "cursor-cli" || m.SchemaVersion != 1 || m.Identity.Label != "Cursor CLI" {
		t.Fatalf("unexpected manifest core: %+v", m)
	}
	if m.Launch == nil || m.Launch.ModelFlag != "--model" {
		t.Fatalf("launch facet not parsed: %+v", m.Launch)
	}
	if m.Sessions == nil || m.Sessions.Mode != SessionsModeJSONL || m.Sessions.RootDir != "~/.cursor/sessions" {
		t.Fatalf("sessions facet not parsed: %+v", m.Sessions)
	}
	if m.Chat == nil || m.Chat.Tier != ChatTierSidecarACP || len(m.Chat.Entry) != 2 {
		t.Fatalf("chat facet not parsed: %+v", m.Chat)
	}
	// Defaults filled by validation.
	if m.Chat.Capabilities.ProtocolStability != "experimental" {
		t.Fatalf("protocolStability default = %q, want experimental", m.Chat.Capabilities.ProtocolStability)
	}
	if m.Chat.Capabilities.PersistedTranscriptMode != "memory-only" {
		t.Fatalf("persistedTranscriptMode default = %q, want memory-only", m.Chat.Capabilities.PersistedTranscriptMode)
	}
}

func TestParseManifestSchemaViolations(t *testing.T) {
	cases := []struct {
		name   string
		mutate func(m map[string]any)
		want   string
	}{
		{"schemaVersion 2", func(m map[string]any) { m["schemaVersion"] = 2 }, "schemaVersion"},
		{"missing version", func(m map[string]any) { m["version"] = "" }, "version"},
		{"bad id chars", func(m map[string]any) { m["id"] = "Cursor_CLI" }, "invalid id"},
		{"empty id", func(m map[string]any) { m["id"] = "" }, "invalid id"},
		{"missing identity label", func(m map[string]any) { m["identity"] = map[string]any{} }, "identity.label"},
		{"sessions unknown mode", func(m map[string]any) {
			m["sessions"].(map[string]any)["mode"] = "oracle"
		}, "sessions.mode"},
		{"sessions jsonl without rootDir", func(m map[string]any) {
			s := m["sessions"].(map[string]any)
			delete(s, "rootDir")
		}, "rootDir"},
		{"chat unknown tier", func(m map[string]any) {
			m["chat"].(map[string]any)["tier"] = "magic"
		}, "chat.tier"},
		{"chat sidecar without entry", func(m map[string]any) {
			c := m["chat"].(map[string]any)
			delete(c, "entry")
		}, "entry"},
		{"chat declarative without dialect", func(m map[string]any) {
			c := m["chat"].(map[string]any)
			c["tier"] = "declarative-cli"
			delete(c, "entry")
		}, "dialect"},
		{"hooks bad format", func(m map[string]any) {
			m["hooks"] = map[string]any{"mode": "declarative", "hostConfig": map[string]any{"path": "~/x.json", "format": "yaml"}}
		}, "hostConfig.format"},
		{"hooks missing path", func(m map[string]any) {
			m["hooks"] = map[string]any{"mode": "declarative", "hostConfig": map[string]any{"format": "json-merge"}}
		}, "hostConfig.path"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var m map[string]any
			if err := json.Unmarshal([]byte(validManifestJSON()), &m); err != nil {
				t.Fatal(err)
			}
			tc.mutate(m)
			data, _ := json.Marshal(m)
			_, err := ParseManifest(data)
			if err == nil {
				t.Fatalf("expected error containing %q, got nil", tc.want)
			}
			if !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("error %q does not contain %q", err.Error(), tc.want)
			}
		})
	}
}

func TestParseManifestInvalidJSON(t *testing.T) {
	if _, err := ParseManifest([]byte("{not json")); err == nil {
		t.Fatal("expected error for invalid JSON")
	}
}

func TestBuiltinManifestsValidate(t *testing.T) {
	manifests, errs := BuiltinManifests()
	if len(errs) != 0 {
		t.Fatalf("builtin manifest parse errors: %v", errs)
	}
	if len(manifests) != 6 {
		t.Fatalf("builtin manifests = %d, want 6", len(manifests))
	}
	want := map[string]bool{"antigravity": false, "codex": false, "claude": false, "opencode": false, "pi": false, "gemini": false}
	for _, m := range manifests {
		if err := ValidateManifest(&m); err != nil {
			t.Errorf("builtin %q invalid: %v", m.ID, err)
		}
		if m.Origin != OriginBuiltin {
			t.Errorf("builtin %q origin = %q", m.ID, m.Origin)
		}
		if _, ok := want[m.ID]; !ok {
			t.Errorf("unexpected builtin id %q", m.ID)
			continue
		}
		want[m.ID] = true
	}
	for id, seen := range want {
		if !seen {
			t.Errorf("builtin manifest %q missing", id)
		}
	}
}

func TestBuiltinChatCapabilityDataAccurate(t *testing.T) {
	// The builtin chat facets must mirror the compiled adapters' actual
	// capabilities (P5 principle: describe reality, not aspiration).
	manifests, errs := BuiltinManifests()
	if len(errs) != 0 {
		t.Fatalf("builtin manifest parse errors: %v", errs)
	}
	for _, m := range manifests {
		if m.Chat == nil {
			continue
		}
		switch m.ID {
		case "pi":
			if !m.Chat.Capabilities.SupportsAskUser || !m.Chat.Capabilities.SupportsStreaming {
				t.Errorf("pi chat facet lost capability bits: %+v", m.Chat.Capabilities)
			}
			if m.Chat.Capabilities.PersistedTranscriptMode != "native" {
				t.Errorf("pi persistedTranscriptMode = %q", m.Chat.Capabilities.PersistedTranscriptMode)
			}
		case "antigravity":
			if m.Chat.Capabilities.PersistedTranscriptMode != "local-mirror" {
				t.Errorf("antigravity persistedTranscriptMode = %q", m.Chat.Capabilities.PersistedTranscriptMode)
			}
			if len(m.Chat.StaticModels) != 3 {
				t.Errorf("antigravity staticModels = %d, want 3", len(m.Chat.StaticModels))
			}
		case "codex", "claude", "opencode":
			// B3-A: every declarative-cli harness with supportsStartupModel
			// must offer real static models for the pre-session picker.
			if len(m.Chat.StaticModels) == 0 {
				t.Errorf("%s staticModels is empty", m.ID)
			}
		}
	}
}

// TestBuiltinPiManifestDeclaresFullMatrix pins the pi manifest's declared
// capability bits against the pi adapter's actual Capabilities() (B3-A). The
// set-model / thinking / slash-commands / images / steer / resume bits live
// in chat.Capabilities but ChatCapabilityFacet does not parse them yet, so
// the assertion reads the raw manifest document: once the facet struct grows
// the fields, this test can switch to the typed path.
func TestBuiltinPiManifestDeclaresFullMatrix(t *testing.T) {
	var piDoc string
	for _, doc := range builtin.ManifestJSON() {
		var probe struct {
			ID string `json:"id"`
		}
		if json.Unmarshal([]byte(doc), &probe) == nil && probe.ID == "pi" {
			piDoc = doc
			break
		}
	}
	if piDoc == "" {
		t.Fatal("pi builtin manifest missing")
	}
	var raw struct {
		Chat struct {
			Capabilities map[string]any `json:"capabilities"`
		} `json:"chat"`
	}
	if err := json.Unmarshal([]byte(piDoc), &raw); err != nil {
		t.Fatal(err)
	}
	// Every bit the compiled pi adapter (pkg/aisessions/chat/piadapter.go)
	// reports as true must be declared true in the manifest.
	for _, key := range []string{
		"supportsSetModel", "supportsSetThinking", "supportsSlashCommands",
		"supportsImages", "supportsSteer", "supportsResume",
	} {
		if raw.Chat.Capabilities[key] != true {
			t.Errorf("pi manifest capability %q = %v, want true", key, raw.Chat.Capabilities[key])
		}
	}
}
