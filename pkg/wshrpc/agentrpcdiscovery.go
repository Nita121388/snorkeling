// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// AgentRpcSockFileName is the fixed name of the wsh RPC discovery file: the
// address of the app's current wsh RPC listener, published by wavesrv at every
// startup so external-agent tokens keep working when the random TCP port
// changes across a Windows restart (N66-1219).
const AgentRpcSockFileName = "agent-rpc-sock"

// AgentRpcSockDiscoveryPath returns the discovery file path that both wavesrv
// (writer) and wsh (reader) agree on: next to the default agent-token.json,
// under <home>/.config/snorkeling. Empty string when the home dir is unknown.
func AgentRpcSockDiscoveryPath() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, ".config", "snorkeling", AgentRpcSockFileName)
}

// ReadAgentRpcSockDiscovery returns the advertised wsh RPC address, or "" when
// the file is missing or malformed. The file holds no credential: reading it
// only says where to dial, and the token still has to verify.
func ReadAgentRpcSockDiscovery(path string) string {
	if strings.TrimSpace(path) == "" {
		return ""
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	addr := strings.TrimSpace(string(data))
	if addr == "" || strings.ContainsAny(addr, " \t\r\n") {
		return ""
	}
	return addr
}

// WriteAgentRpcSockDiscovery atomically publishes the wsh RPC address: a
// unique temp file (so two racing writers cannot interleave) plus rename (the
// atomic publish), with 0600 permissions throughout.
func WriteAgentRpcSockDiscovery(path, sockName string) error {
	sockName = strings.TrimSpace(sockName)
	if sockName == "" {
		return fmt.Errorf("E_USAGE: empty sock name")
	}
	if strings.TrimSpace(path) == "" {
		return fmt.Errorf("E_USAGE: empty discovery path")
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return fmt.Errorf("E_INTERNAL: cannot create discovery dir: %w", err)
	}
	tmp, err := os.CreateTemp(dir, AgentRpcSockFileName+".*.tmp")
	if err != nil {
		return fmt.Errorf("E_INTERNAL: cannot create discovery temp file: %w", err)
	}
	tmpName := tmp.Name()
	if _, err := tmp.WriteString(sockName + "\n"); err != nil {
		tmp.Close()
		os.Remove(tmpName)
		return fmt.Errorf("E_INTERNAL: cannot write discovery file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmpName)
		return err
	}
	if err := os.Chmod(tmpName, 0o600); err != nil {
		os.Remove(tmpName)
		return err
	}
	if err := os.Rename(tmpName, path); err != nil {
		os.Remove(tmpName)
		return fmt.Errorf("E_INTERNAL: cannot publish discovery file: %w", err)
	}
	return nil
}
