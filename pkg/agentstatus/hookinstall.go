// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentstatus

import (
	"github.com/wavetermdev/waveterm/pkg/agenthook"
	"github.com/wavetermdev/waveterm/pkg/agenthook/descriptors"
)

// hookinstall.go is a thin facade (Pack P3): the managed-hook engine moved to
// pkg/agenthook (+ pkg/agenthook/descriptors). Every symbol below — public
// and test-used internal — keeps its original name and signature so
// existing callers and the hookinstall tests run unchanged against the new
// engine. New capabilities (footprint / diff / backup-uninstall / telemetry /
// ping) live in pkg/agenthook and are exposed through the wsh hook RPC/CLI,
// not here.

const (
	HookTargetAll         = agenthook.HookTargetAll
	HookTargetCodex       = agenthook.HookTargetCodex
	HookTargetClaude      = agenthook.HookTargetClaude
	HookTargetOpenCode    = agenthook.HookTargetOpenCode
	HookTargetPi          = agenthook.HookTargetPi
	HookTargetAntigravity = agenthook.HookTargetAntigravity

	hookInstallBaseName = agenthook.HookInstallBaseName
	hookInstallVersion  = agenthook.HookInstallVersion

	codexHomeEnvVar           = agenthook.CodexHomeEnvVar
	claudeConfigEnvVar        = agenthook.ClaudeConfigEnvVar
	openCodeConfigEnvVar      = agenthook.OpenCodeConfigEnvVar
	piConfigEnvVar            = agenthook.PiConfigEnvVar
	antigravityCliDirEnvVar   = agenthook.AntigravityCliDirEnvVar
	antigravityHooksDirEnvVar = agenthook.AntigravityHooksDirEnvVar
	antigravityHookEntryName  = agenthook.AntigravityHookEntryName

	integrationIdMarker = agenthook.IntegrationIdMarker
	versionMarker       = agenthook.VersionMarker
)

// HookInstallResult, HookStatus and HookStatusResult keep their agentstatus
// identity through aliases; the definitions live in pkg/agenthook.
type (
	HookInstallResult = agenthook.HookInstallResult
	HookStatus        = agenthook.HookStatus
	HookStatusResult  = agenthook.HookStatusResult
)

func InstallHooks(target string) ([]HookInstallResult, error) {
	return agenthook.Install(target)
}

func CheckHooks(target string) (*HookStatusResult, error) {
	return agenthook.Check(target)
}

func InstallCodexHooks() (HookInstallResult, error) {
	return descriptors.InstallCodex()
}

func InstallClaudeHooks() (HookInstallResult, error) {
	return descriptors.InstallClaude()
}

func InstallOpenCodeHooks() (HookInstallResult, error) {
	return descriptors.InstallOpenCode()
}

func InstallPiHooks() (HookInstallResult, error) {
	return descriptors.InstallPi()
}

func InstallAntigravityHooks() (HookInstallResult, error) {
	return descriptors.InstallAntigravity()
}

// --- test-used internal surface (byte-for-byte behavior preserved) --------

func hookInstallName() string {
	return agenthook.HookInstallName()
}

func claudeHookInstallName() string {
	return agenthook.ClaudeHookInstallName()
}

func openCodePluginInstallName() string {
	return descriptors.OpenCodePluginInstallName()
}

func piExtensionInstallName() string {
	return descriptors.PiExtensionInstallName()
}

// agentStatusHookSpec mirrors agenthook.HookSpec with the original lowercase
// field names the hookinstall tests construct directly.
type agentStatusHookSpec struct {
	event   string
	action  string
	phase   string
	matcher string
}

func toEngineSpec(spec agentStatusHookSpec) agenthook.HookSpec {
	return agenthook.HookSpec{
		Event:   spec.event,
		Action:  spec.action,
		Phase:   spec.phase,
		Matcher: spec.matcher,
	}
}

func codexHookCommand(path string, spec agentStatusHookSpec) string {
	return descriptors.CodexHookCommand(path, toEngineSpec(spec))
}

func claudeHookCommand(path string, action string, phase string) string {
	return descriptors.ClaudeHookCommand(path, action, phase)
}

func antigravityHookEntry(hookPath string) map[string]any {
	return descriptors.AntigravityHookEntry(hookPath)
}

func commandHookInstalled(path string, event string, command string) bool {
	return agenthook.CommandHookInstalled(path, event, command)
}

func hookEntries(raw any, event string) ([]any, error) {
	return agenthook.HookEntries(raw, event)
}

func hookScriptVersion(script string) int {
	return agenthook.HookScriptVersion(script)
}

func buildCodexConfigWithHooks(content string) string {
	return agenthook.BuildCodexConfigWithHooks(content)
}

func openCodePluginSource() string {
	return descriptors.OpenCodePluginSource()
}

func piExtensionSource() string {
	return descriptors.PiExtensionSource()
}

func openCodeConfigDir() (string, error) {
	return descriptors.OpenCodeConfigDir()
}

func agentStatusBatchHookScript(provider string) string {
	return agenthook.AgentStatusBatchHookScript(provider)
}

func agentStatusPowerShellHookScript(provider string) string {
	return agenthook.AgentStatusPowerShellHookScript(provider)
}
