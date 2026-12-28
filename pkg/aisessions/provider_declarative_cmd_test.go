// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// writeCmdScript writes a small Node script that emulates a plugin's
// list/read commands and returns the node binary + script path as argv.
func writeCmdScript(t *testing.T, script string) (nodePath, scriptPath string) {
	t.Helper()
	nodePath, err := exec.LookPath("node")
	if err != nil {
		t.Skipf("node not found on PATH; external-cmd provider tests need it: %v", err)
	}
	scriptPath = filepath.Join(t.TempDir(), "cmd.mjs")
	if err := os.WriteFile(scriptPath, []byte(script), 0o600); err != nil {
		t.Fatal(err)
	}
	return nodePath, scriptPath
}

const cmdListScript = `
const args = process.argv.slice(2);
if (args.includes("--limit")) {
  // list command
  console.log(JSON.stringify([
    { id: "cmd-1", title: "From Script", updatedAt: 1766000000000, cwd: "/proj/one" },
    { id: "cmd-2", title: "Second", updatedAt: "2026-12-25T00:00:00Z" },
  ]));
  process.exit(0);
}
if (args.includes("--id")) {
  const id = args[args.indexOf("--id") + 1];
  console.log(JSON.stringify({ messages: [
    { role: "user", text: "hi from " + id },
    { role: "assistant", text: "reply" },
  ]}));
  process.exit(0);
}
process.exit(2);
`

func TestDeclarativeCmdProviderListAndRead(t *testing.T) {
	nodePath, scriptPath := writeCmdScript(t, cmdListScript)
	provider := NewDeclarativeCmdProvider(DeclarativeCmdConfig{
		Source:  "script-agent",
		Label:   "Script Agent",
		ListCmd: []string{nodePath, scriptPath},
		ReadCmd: []string{nodePath, scriptPath},
	})
	if provider.Source() != "script-agent" || provider.Label() != "Script Agent" {
		t.Fatalf("source/label = %q/%q", provider.Source(), provider.Label())
	}
	summaries, err := provider.List(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(summaries) != 2 {
		t.Fatalf("summaries = %+v", summaries)
	}
	first := summaries[0]
	if first.ID != "cmd-1" || first.Title != "From Script" || first.ProjectPath != "/proj/one" || first.UpdatedAt == 0 {
		t.Fatalf("first summary = %+v", first)
	}
	if first.FilePath != "cmd-1" || first.Key != StableKey("script-agent", "cmd-1", "cmd-1") {
		t.Fatalf("cmd summary identity = %q / %q", first.FilePath, first.Key)
	}
	if summaries[1].UpdatedAt == 0 {
		t.Fatalf("ISO updatedAt not parsed: %+v", summaries[1])
	}

	// Read command: {"messages":[...]} envelope.
	messages, err := provider.LoadMessages(context.Background(), first.FilePath)
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 2 {
		t.Fatalf("messages = %+v", messages)
	}
	if messages[0].Role != RoleUser || messages[0].Text != "hi from cmd-1" || messages[1].Seq != 2 {
		t.Fatalf("messages = %+v", messages)
	}
}

func TestDeclarativeCmdProviderJSONLOutput(t *testing.T) {
	script := `
const args = process.argv.slice(2);
if (args.includes("--limit")) {
  // JSONL (one object per line)
  console.log('{"id":"j-1","title":"Line One","updatedAt":1766000000000}');
  console.log('{"id":"j-2","title":"Line Two"}');
  process.exit(0);
}
if (args.includes("--id")) {
  console.log('{"role":"user","text":"line message"}');
  process.exit(0);
}
process.exit(2);
`
	nodePath, scriptPath := writeCmdScript(t, script)
	provider := NewDeclarativeCmdProvider(DeclarativeCmdConfig{
		Source:  "jsonl-script",
		ListCmd: []string{nodePath, scriptPath},
		ReadCmd: []string{nodePath, scriptPath},
	})
	summaries, err := provider.List(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(summaries) != 2 || summaries[0].Title != "Line One" || summaries[1].ID != "j-2" {
		t.Fatalf("JSONL list = %+v", summaries)
	}
	messages, err := provider.LoadMessages(context.Background(), "j-1")
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 1 || messages[0].Text != "line message" {
		t.Fatalf("JSONL messages = %+v", messages)
	}
}

func TestDeclarativeCmdProviderErrors(t *testing.T) {
	nodePath, scriptPath := writeCmdScript(t, cmdListScript)
	// Unknown read id → script exits 2 with no stdout JSON.
	provider := NewDeclarativeCmdProvider(DeclarativeCmdConfig{
		Source:  "bad-script",
		ListCmd: []string{nodePath, scriptPath},
		ReadCmd: []string{nodePath, filepath.Join(t.TempDir(), "missing.mjs")},
	})
	if _, err := provider.LoadMessages(context.Background(), "x"); err == nil {
		t.Fatal("expected error for failing read command")
	}
	empty := NewDeclarativeCmdProvider(DeclarativeCmdConfig{Source: "empty"})
	if _, err := empty.List(context.Background()); err == nil || !strings.Contains(err.Error(), "listCmd") {
		t.Fatalf("empty listCmd: got %v", err)
	}

	// Oversized stdout is rejected by the 10 MiB cap. Write synchronously:
	// on macOS async pipe writes are truncated when process.exit(0) runs.
	flood := `
import fs from "node:fs";
if (process.argv.includes("--limit")) {
  const chunk = "x".repeat(1024 * 1024);
  for (let i = 0; i < 12; i++) fs.writeSync(1, chunk);
  process.exit(0);
}
process.exit(0);
`
	nodeFlood, floodPath := writeCmdScript(t, flood)
	big := NewDeclarativeCmdProvider(DeclarativeCmdConfig{
		Source:  "flood",
		ListCmd: []string{nodeFlood, floodPath},
		ReadCmd: []string{nodeFlood, floodPath},
	})
	if _, err := big.List(context.Background()); err == nil || !strings.Contains(err.Error(), "stdout exceeded") {
		t.Fatalf("oversize stdout: got %v", err)
	}
}

func TestParseCmdJSONRecordsShapes(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want int
	}{
		{"array", `[{"id":"a"},{"id":"b"}]`, 2},
		{"messages envelope", `{"messages":[{"role":"user","text":"x"},{"role":"assistant","text":"y"}]}`, 2},
		{"sessions envelope", `{"sessions":[{"id":"a"}]}`, 1},
		{"single object", `{"id":"only"}`, 1},
		{"jsonl", "{\"id\":\"a\"}\n{\"id\":\"b\"}\n", 2},
		{"empty", "  \n", 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			recs, err := parseCmdJSONRecords([]byte(tc.in))
			if err != nil {
				t.Fatal(err)
			}
			if len(recs) != tc.want {
				t.Fatalf("records = %d, want %d (%+v)", len(recs), tc.want, recs)
			}
		})
	}
}

func TestDeclarativeCmdProviderTimeout(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping 5s timeout test in -short mode")
	}
	nodePath, scriptPath := writeCmdScript(t, `
// Hang until killed: the provider must abort after its 5s timeout.
setTimeout(() => {}, 60000);
`)
	provider := NewDeclarativeCmdProvider(DeclarativeCmdConfig{
		Source:  "slow-script",
		ListCmd: []string{nodePath, scriptPath},
		ReadCmd: []string{nodePath, scriptPath},
	})
	_, err := provider.List(context.Background())
	if err == nil {
		t.Fatal("expected timeout error")
	}
	if !strings.Contains(err.Error(), "timed out") {
		t.Fatalf("timeout error = %v", err)
	}
}
