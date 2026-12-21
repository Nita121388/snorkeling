// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestWriteAgentRpcSockDiscoveryPublishesAddress(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sub", "agent-rpc-sock")
	if err := WriteAgentRpcSockDiscovery(path, "127.0.0.1:12345"); err != nil {
		t.Fatal(err)
	}
	if got := ReadAgentRpcSockDiscovery(path); got != "127.0.0.1:12345" {
		t.Fatalf("discovery read = %q, want 127.0.0.1:12345", got)
	}
	// No temp residue: the publish is rename-based, so a torn state would leave
	// *.tmp files behind.
	entries, err := os.ReadDir(filepath.Dir(path))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 {
		t.Fatalf("discovery dir should hold exactly the published file, got %d entries", len(entries))
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		if info.Mode().Perm() != 0o600 {
			t.Errorf("discovery file mode = %v, want 0600", info.Mode().Perm())
		}
	}
}

func TestWriteAgentRpcSockDiscoveryOverwrites(t *testing.T) {
	path := filepath.Join(t.TempDir(), "agent-rpc-sock")
	if err := WriteAgentRpcSockDiscovery(path, "127.0.0.1:1"); err != nil {
		t.Fatal(err)
	}
	if err := WriteAgentRpcSockDiscovery(path, "127.0.0.1:2"); err != nil {
		t.Fatal(err)
	}
	if got := ReadAgentRpcSockDiscovery(path); got != "127.0.0.1:2" {
		t.Fatalf("discovery read = %q, want the rewritten address", got)
	}
}

func TestReadAgentRpcSockDiscoveryRejectsMalformed(t *testing.T) {
	dir := t.TempDir()
	for name, content := range map[string]string{
		"empty":       "",
		"blank":       "   \n",
		"multi-line":  "127.0.0.1:1\n127.0.0.1:2\n",
		"second-word": "127.0.0.1:1 127.0.0.1:2",
	} {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		if got := ReadAgentRpcSockDiscovery(path); got != "" {
			t.Errorf("%s: ReadAgentRpcSockDiscovery = %q, want \"\"", name, got)
		}
	}
	if got := ReadAgentRpcSockDiscovery(filepath.Join(dir, "missing")); got != "" {
		t.Errorf("missing file: got %q, want \"\"", got)
	}
	if got := ReadAgentRpcSockDiscovery("  "); got != "" {
		t.Errorf("empty path: got %q, want \"\"", got)
	}
	// A unix socket path is a valid address line too (the unix listener
	// publishes its absolute socket path).
	path := filepath.Join(dir, "unix-sock")
	if err := os.WriteFile(path, []byte("/home/u/.snorkeling/wave.sock\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := ReadAgentRpcSockDiscovery(path); got != "/home/u/.snorkeling/wave.sock" {
		t.Errorf("unix socket path read = %q", got)
	}
	if strings.Contains(ReadAgentRpcSockDiscovery(path), "\n") {
		t.Errorf("unix socket path read must be trimmed")
	}
}
