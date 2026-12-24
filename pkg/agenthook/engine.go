// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"fmt"
	"os"
	"sort"
	"strings"
	"sync"
)

// engine.go is the dispatch layer: target ("codex"/"claude"/"opencode"/"pi"/
// "antigravity"/"all") -> descriptor, then the engine-level entry points the
// RPC/CLI surface calls (install with backup, footprint, diff, uninstall,
// ping) plus the two legacy entry points the agentstatus facade forwards to.

var (
	registryMu    sync.Mutex
	registryOrder []string
	registry      = map[string]HookDescriptor{}
)

// RegisterDescriptor adds one provider to the engine registry. Called from
// the descriptors package init; duplicate providers keep the last
// registration (idempotent order-wise).
func RegisterDescriptor(d HookDescriptor) {
	if d.Provider == "" {
		return
	}
	registryMu.Lock()
	defer registryMu.Unlock()
	if _, exists := registry[d.Provider]; !exists {
		registryOrder = append(registryOrder, d.Provider)
	}
	registry[d.Provider] = d
}

// RegisterDescriptors registers a batch.
func RegisterDescriptors(list []HookDescriptor) {
	for _, d := range list {
		RegisterDescriptor(d)
	}
}

func normalizedTarget(target string) string {
	return strings.TrimSpace(strings.ToLower(target))
}

// descriptorsFor resolves a target to its descriptor list. "" and "all" map
// to every registered provider, in registration order.
func descriptorsFor(target string) ([]HookDescriptor, error) {
	name := normalizedTarget(target)
	registryMu.Lock()
	defer registryMu.Unlock()
	if name == "" || name == HookTargetAll {
		out := make([]HookDescriptor, 0, len(registryOrder))
		for _, provider := range registryOrder {
			out = append(out, registry[provider])
		}
		return out, nil
	}
	d, ok := registry[name]
	if !ok {
		return nil, fmt.Errorf("unsupported agentstatus hook target %q", target)
	}
	return []HookDescriptor{d}, nil
}

// DescriptorFor resolves one provider.
func DescriptorFor(provider string) (HookDescriptor, error) {
	name := normalizedTarget(provider)
	if name == "" || name == HookTargetAll {
		return HookDescriptor{}, fmt.Errorf("a single provider is required")
	}
	registryMu.Lock()
	defer registryMu.Unlock()
	d, ok := registry[name]
	if !ok {
		return HookDescriptor{}, fmt.Errorf("unsupported agentstatus hook target %q", provider)
	}
	return d, nil
}

// Install is the legacy multi-provider install (no backup). The original
// agentstatus.InstallHooks forwarded here; the admin `wsh hook install` path
// uses InstallWithBackup instead.
func Install(target string) ([]HookInstallResult, error) {
	descriptors, err := descriptorsFor(target)
	if err != nil {
		return nil, err
	}
	var results []HookInstallResult
	for _, d := range descriptors {
		result, err := d.Install()
		if err != nil {
			return nil, err
		}
		results = append(results, result)
	}
	return results, nil
}

// Check is the legacy multi-provider status check.
func Check(target string) (*HookStatusResult, error) {
	descriptors, err := descriptorsFor(target)
	if err != nil {
		return nil, err
	}
	statuses := make([]HookStatus, 0, len(descriptors))
	for _, d := range descriptors {
		statuses = append(statuses, d.Check())
	}
	return &HookStatusResult{Statuses: statuses}, nil
}

// InstallWithBackup is the admin install: snapshot every host config file
// the provider's install will touch, then run the install. Returns the
// install results and the backup paths that were taken.
func InstallWithBackup(target string) ([]HookInstallResult, []string, error) {
	descriptors, err := descriptorsFor(target)
	if err != nil {
		return nil, nil, err
	}
	var results []HookInstallResult
	var backups []string
	for _, d := range descriptors {
		if d.BackupTargets != nil {
			for _, path := range d.BackupTargets() {
				backupPath, err := BackupFile(d.Provider, path)
				if err != nil {
					RecordInstall(TelemetryEventInstall, d.Provider, "backup: "+err.Error())
					return nil, backups, fmt.Errorf("backup %s for %s: %w", path, d.Provider, err)
				}
				if backupPath != "" {
					backups = append(backups, backupPath)
				}
			}
		}
		result, err := d.Install()
		if err != nil {
			RecordInstall(TelemetryEventInstall, d.Provider, err.Error())
			return nil, backups, err
		}
		RecordInstall(TelemetryEventInstall, d.Provider, "")
		results = append(results, result)
	}
	return results, backups, nil
}

// Footprint answers "what files does Snorkeling manage for this provider,
// what version are they, and can each be reverted from a backup".
func Footprint(target string) (*HookFootprintResult, error) {
	descriptors, err := descriptorsFor(target)
	if err != nil {
		return nil, err
	}
	out := make([]ProviderFootprint, 0, len(descriptors))
	for _, d := range descriptors {
		status := d.Check()
		footprint := d.Footprint(status)
		out = append(out, footprint)
	}
	return &HookFootprintResult{Providers: out}, nil
}

// Diff computes the in-memory before/after unified diff for one provider
// (or every provider when target is "all"). It never writes to disk.
func Diff(target string, action string) ([]HookDiffResult, error) {
	switch action {
	case "", DiffActionInstall:
		action = DiffActionInstall
	case DiffActionUninstall:
	default:
		return nil, fmt.Errorf("E_USAGE: unsupported diff action %q (install|uninstall)", action)
	}
	descriptors, err := descriptorsFor(target)
	if err != nil {
		return nil, err
	}
	var results []HookDiffResult
	for _, d := range descriptors {
		var diffs []HookFileDiff
		if action == DiffActionUninstall {
			diffs, err = d.DiffUninstall()
		} else {
			diffs, err = d.DiffInstall()
		}
		if err != nil {
			return nil, err
		}
		result := HookDiffResult{Provider: d.Provider, Action: action, Files: diffs}
		for _, fileDiff := range diffs {
			if fileDiff.Changed {
				result.HasChanges = true
				break
			}
		}
		results = append(results, result)
	}
	return results, nil
}

// Uninstall removes a provider's managed integration. Default mode strips
// exactly the managed entries/scripts; RestoreBackup mode additionally puts
// every backed-up host config file back byte for byte.
func Uninstall(target string, opts UninstallOptions) ([]HookUninstallResult, error) {
	descriptors, err := descriptorsFor(target)
	if err != nil {
		return nil, err
	}
	var results []HookUninstallResult
	for _, d := range descriptors {
		result, err := d.Uninstall(opts)
		if err != nil {
			RecordInstall(TelemetryEventUninstall, d.Provider, err.Error())
			return nil, err
		}
		RecordInstall(TelemetryEventUninstall, d.Provider, "")
		results = append(results, result)
	}
	return results, nil
}

// ManagedFileFootprintFor enriches one file row with the newest backup
// snapshot, when one exists.
func ManagedFileFootprintFor(provider string, path string, kind string) ManagedFileFootprint {
	footprint := ManagedFileFootprint{
		Provider:        provider,
		Path:            path,
		Kind:            kind,
		RequiredVersion: HookInstallVersion,
	}
	info, err := os.Stat(path)
	if err == nil && info.Mode().IsRegular() {
		footprint.Exists = true
		content, err := os.ReadFile(path)
		if err == nil {
			footprint.InstalledVersion = HookScriptVersion(string(content))
			footprint.Installed = true
		}
	}
	if backup, ok := LatestBackup(provider, path); ok {
		footprint.BackupPath = backup.Path
		footprint.BackupAt = backup.ModTime.UnixMilli()
	}
	return footprint
}

// SortedProviderNames returns the registered providers in a stable order.
func SortedProviderNames() []string {
	registryMu.Lock()
	defer registryMu.Unlock()
	names := append([]string(nil), registryOrder...)
	sort.Strings(names)
	return names
}
