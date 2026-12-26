// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// isolateWaveData pins the wave data dir (the default spill base when no
// explicit baseDir is passed) to a fresh temp dir so the test never writes
// into the developer's real data directory.
func isolateWaveData(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	old := wavebase.DataHome_VarCache
	wavebase.DataHome_VarCache = dir
	t.Setenv(wavebase.WaveDataHomeEnvVar, dir)
	t.Cleanup(func() { wavebase.DataHome_VarCache = old })
	return dir
}

// oversizedChinese returns text whose byte length is exactly 64KiB, mixing
// multi-byte UTF-8 runes so a naive byte-slice truncation would split runes.
func oversizedChinese() string {
	// 21845 * 3 bytes ("中") = 65535 bytes, plus one ASCII byte = 65536.
	text := strings.Repeat("中", 21845) + "x"
	if len(text) != 64*1024 {
		panic("test fixture must be exactly 64KiB")
	}
	return text
}

func TestSpillToolOutputInlineUnchanged(t *testing.T) {
	base := t.TempDir()
	text := strings.Repeat("a", MaxInlineToolOutputBytes) // exactly at the cap
	inline, artifactPath, spilled := SpillToolOutput(base, "call-1", text)
	if spilled {
		t.Fatalf("text at cap must not spill, spilled=%v path=%q", spilled, artifactPath)
	}
	if inline != text || artifactPath != "" {
		t.Fatalf("inline changed: len=%d (want %d), artifactPath=%q", len(inline), len(text), artifactPath)
	}
	if _, err := os.Stat(filepath.Join(base, "plugin-artifacts")); err == nil {
		t.Fatalf("plugin-artifacts dir must not be created for inline output")
	}
}

func TestSpillToolOutputSpillsOversizeUTF8(t *testing.T) {
	isolateWaveData(t)
	base := t.TempDir()
	text := oversizedChinese()

	inline, artifactPath, spilled := SpillToolOutput(base, "call-64k", text)
	if !spilled {
		t.Fatal("64KiB text must spill")
	}
	if len(inline) > MaxInlineToolOutputBytes {
		t.Fatalf("inline len = %d, exceeds %d", len(inline), MaxInlineToolOutputBytes)
	}
	if !utf8.ValidString(inline) {
		t.Fatalf("inline truncation split a UTF-8 rune")
	}
	if !strings.Contains(inline, "truncated") || !strings.Contains(inline, artifactPath) {
		t.Fatalf("inline missing truncation notice/path: %q", inline[maxInt(0, len(inline)-160):])
	}
	artifactsDir := filepath.Join(base, "plugin-artifacts")
	if filepath.Dir(artifactPath) != artifactsDir {
		t.Fatalf("artifact dir = %q, want %q", filepath.Dir(artifactPath), artifactsDir)
	}
	onDisk, err := os.ReadFile(artifactPath)
	if err != nil {
		t.Fatalf("read artifact: %v", err)
	}
	if len(onDisk) != len(text) || string(onDisk) != text {
		t.Fatalf("artifact bytes mismatch: got %d bytes, want %d", len(onDisk), len(text))
	}
	info, err := os.Stat(artifactPath)
	if err != nil {
		t.Fatalf("stat artifact: %v", err)
	}
	// Windows has no POSIX permission bits (Go reports 0666 for writable
	// files regardless of the requested mode), so the 0600 assertion only
	// applies on unix-like platforms.
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0600 {
		t.Fatalf("artifact mode = %o, want 0600", info.Mode().Perm())
	}
}

func TestSpillToolOutputSanitizesToolCallID(t *testing.T) {
	base := t.TempDir()
	text := strings.Repeat("b", MaxInlineToolOutputBytes+100)

	_, artifactPath, spilled := SpillToolOutput(base, "../../evil", text)
	if !spilled {
		t.Fatal("oversize text must spill")
	}
	artifactsDir := filepath.Join(base, "plugin-artifacts")
	rel, err := filepath.Rel(artifactsDir, artifactPath)
	if err != nil || strings.HasPrefix(rel, "..") || strings.ContainsAny(rel, `/\`) {
		t.Fatalf("artifact escaped plugin-artifacts/: %q (rel=%q err=%v)", artifactPath, rel, err)
	}
	for _, r := range filepath.Base(artifactPath) {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '.' || r == '_' || r == '-') {
			t.Fatalf("unsanitized char %q in artifact name %q", r, filepath.Base(artifactPath))
		}
	}

	// Empty toolCallID gets a generated safe name, never a bare ".txt".
	_, emptyPath, spilled := SpillToolOutput(base, "", text)
	if !spilled {
		t.Fatal("oversize text must spill for empty id")
	}
	if filepath.Dir(emptyPath) != artifactsDir || strings.TrimSuffix(filepath.Base(emptyPath), ".txt") == "" {
		t.Fatalf("empty id artifact path = %q", emptyPath)
	}
}

func TestSpillToolOutputSpillFailureStillTruncates(t *testing.T) {
	base := t.TempDir()
	// A regular file where the base dir is expected makes MkdirAll fail,
	// simulating an unwritable artifact location.
	blocker := filepath.Join(base, "blocked")
	if err := os.WriteFile(blocker, []byte("x"), 0600); err != nil {
		t.Fatal(err)
	}
	text := oversizedChinese()
	inline, artifactPath, spilled := SpillToolOutput(blocker, "call-fail", text)
	if !spilled {
		t.Fatal("oversize text must report spilled=true even on write failure")
	}
	if artifactPath != "" && filepath.IsAbs(artifactPath) {
		// A failed spill must not claim a real artifact exists.
		if _, err := os.Stat(artifactPath); err == nil {
			t.Fatalf("spill failure reported an existing artifact %q", artifactPath)
		}
	}
	if len(inline) > MaxInlineToolOutputBytes {
		t.Fatalf("inline len = %d, exceeds cap after spill failure", len(inline))
	}
	if !utf8.ValidString(inline) {
		t.Fatal("inline invalid UTF-8 after spill failure")
	}
	if !strings.Contains(inline, "truncated") {
		t.Fatalf("inline missing truncation notice after spill failure: %q", inline[maxInt(0, len(inline)-160):])
	}
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// spillSidecarScript is a minimal ACP sidecar that floods tool_* updates with
// an oversize detail so the host-side spill path is exercised end to end.
const spillSidecarScript = `#!/usr/bin/env node
import readline from "node:readline";
const rl = readline.createInterface({ input: process.stdin, terminal: false });
let sessionId = null;
function send(obj) { process.stdout.write(JSON.stringify(obj) + "\n"); }
function reply(id, result) { send({ jsonrpc: "2.0", id, result }); }
function notify(method, params) { send({ jsonrpc: "2.0", method, params }); }
const big = "中".repeat(21845) + "x"; // exactly 64KiB of UTF-8
rl.on("line", (line) => {
    line = line.trim();
    if (!line) return;
    let frame;
    try { frame = JSON.parse(line); } catch { return; }
    const { id, method, params } = frame;
    switch (method) {
        case "initialize":
            reply(id, { protocolVersion: "acp-v1", agentInfo: { name: "spill-acp", version: "0.1.0" } });
            break;
        case "session/new":
            sessionId = "spill-1";
            reply(id, { sessionId });
            break;
        case "session/prompt":
            reply(id, { sessionId });
            notify("session/update", { sessionId, update: { type: "tool_start", toolCallId: "call-1", toolName: "bash", detail: big } });
            notify("session/update", { sessionId, update: { type: "tool_update", toolCallId: "call-1", toolName: "bash", detail: big } });
            notify("session/update", { sessionId, update: { type: "tool_end", toolCallId: "call-1", toolName: "bash", status: "completed", detail: big } });
            notify("turn/done", { sessionId, usage: { input: 1, output: 1 } });
            break;
        default:
            if (id !== undefined) reply(id, {});
    }
});
rl.on("close", () => process.exit(0));
`

func setupSpillSidecarPlugin(t *testing.T) DiscoveredPlugin {
	t.Helper()
	if _, err := exec.LookPath("node"); err != nil {
		t.Skipf("node not on PATH: %v", err)
	}
	tmp := t.TempDir()
	pluginsRoot := filepath.Join(tmp, "plugins", "agents")
	pluginDir := filepath.Join(pluginsRoot, "spill-acp")
	if err := os.MkdirAll(pluginDir, 0700); err != nil {
		t.Fatal(err)
	}
	manifest := map[string]any{
		"schemaVersion": 1,
		"id":            "spill-acp",
		"version":       "0.1.0",
		"origin":        "external",
		"identity":      map[string]any{"label": "Spill ACP", "emoji": "🔁"},
		"chat": map[string]any{
			"tier":         "sidecar-acp",
			"entry":        []string{"node", "sidecar.mjs"},
			"protocol":     "acp-v1",
			"capabilities": map[string]any{"supportsStreaming": true},
		},
	}
	manifestBytes, err := json.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pluginDir, "manifest.json"), manifestBytes, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pluginDir, "sidecar.mjs"), []byte(spillSidecarScript), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv(PluginDirEnvVar, pluginsRoot)
	t.Setenv(TrustFileEnvVar, filepath.Join(tmp, "plugin-trust.json"))

	plugins, _ := DiscoverPlugins(wconfig.SettingsType{}, DiscoverOptions{})
	rec, ok := findPlugin(plugins, "spill-acp")
	if !ok {
		t.Fatal("spill-acp not discovered")
	}
	store, err := LoadTrustStore("")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Approve("spill-acp", rec.ManifestSha256, rec.EntrySha256, ApprovedByCLI); err != nil {
		t.Fatal(err)
	}
	return rec
}

func TestACPSidecarOutputSpill(t *testing.T) {
	isolateWaveData(t)
	isolateWaveData2 := t.TempDir()
	rec := setupSpillSidecarPlugin(t)

	adapter := NewACPAdapter(rec.Manifest, rec.Dir)
	adapter.ArtifactBaseDir = isolateWaveData2

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	session, err := adapter.Start(ctx, chat.StartOptions{ProjectPath: t.TempDir()})
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer session.Close()

	collector := newEventCollector()
	unsub := session.OnEvent(collector.onEvent)
	defer unsub()

	if err := session.Prompt(ctx, "flood"); err != nil {
		t.Fatalf("Prompt: %v", err)
	}
	collector.waitForCount(t, chat.ToolCallEnd, 1, 15*time.Second)
	collector.waitFor(t, chat.TurnEnd, 15*time.Second)

	events := collector.snapshot()
	sawUpdate, sawEnd := false, false
	for _, evt := range events {
		switch evt.Type {
		case chat.ToolCallStart, chat.ToolCallUpdate, chat.ToolCallEnd:
			if len(evt.Detail) > MaxInlineToolOutputBytes {
				t.Fatalf("%s Detail len = %d, exceeds %d", evt.Type, len(evt.Detail), MaxInlineToolOutputBytes)
			}
			if !utf8.ValidString(evt.Detail) {
				t.Fatalf("%s Detail is not valid UTF-8", evt.Type)
			}
		}
		if evt.Type == chat.ToolCallUpdate {
			sawUpdate = true
		}
		if evt.Type == chat.ToolCallEnd {
			sawEnd = true
		}
	}
	if !sawUpdate || !sawEnd {
		t.Fatalf("expected ToolCallUpdate and ToolCallEnd, saw update=%v end=%v (events=%d)", sawUpdate, sawEnd, len(events))
	}

	// The spilled 64KiB payload must exist on disk under the injected base dir.
	artifacts, err := os.ReadDir(filepath.Join(isolateWaveData2, "plugin-artifacts"))
	if err != nil {
		t.Fatalf("read plugin-artifacts: %v", err)
	}
	if len(artifacts) == 0 {
		t.Fatal("expected at least one spilled artifact on disk")
	}
	data, err := os.ReadFile(filepath.Join(isolateWaveData2, "plugin-artifacts", artifacts[0].Name()))
	if err != nil {
		t.Fatal(err)
	}
	if len(data) != 64*1024 {
		t.Fatalf("spilled artifact size = %d bytes, want 65536", len(data))
	}
}
