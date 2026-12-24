// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package descriptors holds the five per-provider hook integrations (codex,
// claude, opencode, pi, antigravity). Each file owns one provider's install /
// check / footprint / diff / uninstall / probe logic and registers it into
// the agenthook engine at init time.
//
// The install/check code was moved verbatim from the 2053-line
// pkg/agentstatus/hookinstall.go monolith (Pack P3); the agentstatus tests,
// which now run against the facade, pin its behavior.
package descriptors

import (
	"os"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
)

// Host status action/phase strings (mirror of agentstatus.State*/Phase*;
// duplicated here so pkg/agenthook does not import pkg/agentstatus).
const (
	stateWorking = "working"
	stateIdle    = "idle"
	stateBlocked = "blocked"
	stateRelease = "release"

	phaseNone     = "none"
	phaseThinking = "thinking"
	phaseTool     = "tool"
	phaseApproval = "approval"
)

func init() {
	agenthook.RegisterDescriptors([]agenthook.HookDescriptor{
		codexDescriptor(),
		claudeDescriptor(),
		openCodeDescriptor(),
		piDescriptor(),
		antigravityDescriptor(),
	})
}

// All returns the five provider descriptors in registration order.
func All() []agenthook.HookDescriptor {
	return []agenthook.HookDescriptor{
		codexDescriptor(),
		claudeDescriptor(),
		openCodeDescriptor(),
		piDescriptor(),
		antigravityDescriptor(),
	}
}

// scriptFileFootprint builds the script/plugin row of a provider footprint.
// managedMarker is the integration id marker value ("codex", "claude", ...)
// the installed script must carry.
func scriptFileFootprint(provider string, path string, kind string, managedMarker string) agenthook.ManagedFileFootprint {
	row := agenthook.ManagedFileFootprint{
		Provider:        provider,
		Path:            path,
		Kind:            kind,
		RequiredVersion: agenthook.HookInstallVersion,
	}
	content, err := os.ReadFile(path)
	if err != nil {
		return row
	}
	script := string(content)
	row.Exists = true
	row.Installed = true
	row.InstalledVersion = agenthook.HookScriptVersion(script)
	row.Current = strings.Contains(script, agenthook.IntegrationIdMarker+managedMarker) &&
		row.InstalledVersion >= agenthook.HookInstallVersion
	return row
}

// hostJSONFootprint builds the row for a JSON host config file.
func hostJSONFootprint(provider string, path string, managedEntries bool) agenthook.ManagedFileFootprint {
	row := agenthook.ManagedFileFootprint{
		Provider:        provider,
		Path:            path,
		Kind:            agenthook.FootprintKindHostJSON,
		RequiredVersion: agenthook.HookInstallVersion,
	}
	if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() {
		row.Exists = true
	}
	row.ManagedEntries = managedEntries
	if backup, ok := agenthook.LatestBackup(provider, path); ok {
		row.BackupPath = backup.Path
		row.BackupAt = backup.ModTime.UnixMilli()
	}
	return row
}

// restoreOrStrip applies the uninstall policy to one JSON host config file:
//
//  1. a pre-install backup exists -> restore it (byte-for-byte revert);
//  2. otherwise strip only our managed entries; if the document is now empty
//     (we created the file), remove the file instead of leaving a `{}` husk.
//
// The returned action classifies the outcome for HookUninstallResult.
func restoreOrStrip(provider string, path string, restoreBackup bool, strip func(map[string]any)) (action string, err error) {
	if restoreBackup {
		if _, ok := agenthook.LatestBackup(provider, path); ok {
			if _, err := agenthook.RestoreBackup(provider, path); err != nil {
				return "", err
			}
			return "restored", nil
		}
	}
	data, err := agenthook.ReadJSONObjectFile(path)
	if err != nil {
		return "", err
	}
	if len(data) == 0 {
		// File missing or empty: nothing to strip.
		return "", nil
	}
	strip(data)
	if len(data) == 0 {
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return "", err
		}
		return "removed", nil
	}
	if err := agenthook.WriteJSONObjectFile(path, data); err != nil {
		return "", err
	}
	return "pruned", nil
}

// removeManagedFile deletes a wholly managed script/plugin file.
func removeManagedFile(path string) (string, error) {
	if _, err := os.Stat(path); os.IsNotExist(err) {
		return "", nil
	}
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return "", err
	}
	return path, nil
}
