// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

// agentplugin.go implements the agent-plugin center RPC surface (wsh plugin
// *): discovery + trust pinning + enable/disable live in pkg/agentplugin.
// list is observe; trust additionally demands Confirm (the CLI maps it from
// --yes so a stray command cannot pin unreviewed bytes); toggle writes the
// settings `agent:profiles.<id>.disabled` flag.

import (
	"context"
	"fmt"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agentplugin"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// AgentPluginListCommand returns the merged plugin catalog. It also reconciles
// the dynamic chat-provider registrations so the listing and the chat
// registry can never disagree.
func (ws *WshServer) AgentPluginListCommand(ctx context.Context, data wshrpc.AgentPluginListRequest) (*wshrpc.AgentPluginListResult, error) {
	settings := wconfig.ReadFullConfig().Settings
	plugins, warnings := agentplugin.DiscoverPlugins(settings, agentplugin.DiscoverOptions{})
	_ = agentplugin.SyncChatProviders(plugins)

	out := make([]wshrpc.AgentPluginInfo, 0, len(plugins))
	for _, p := range plugins {
		info := wshrpc.AgentPluginInfo{
			ID:             p.Manifest.ID,
			Version:        p.Manifest.Version,
			Origin:         p.Origin,
			Label:          p.Manifest.Identity.Label,
			Emoji:          p.Manifest.Identity.Emoji,
			AccentColor:    p.Manifest.Identity.AccentColor,
			CLIBinary:      p.Manifest.Identity.CLIBinary,
			InstallHint:    p.Manifest.Identity.InstallHint,
			TrustState:     p.TrustState,
			Disabled:       p.Disabled,
			Dir:            p.Dir,
			ManifestSha256: p.ManifestSha256,
			EntrySha256:    p.EntrySha256,
			EntryPath:      p.EntryPath,
			ParseError:     p.ParseError,
			HasLaunch:      p.Manifest.Launch != nil,
			HasHooks:       p.Manifest.Hooks != nil,
			HasSessions:    p.Manifest.Sessions != nil,
			HasChat:        p.Manifest.Chat != nil,
		}
		if p.Manifest.Launch != nil {
			info.ResumeTemplate = p.Manifest.Launch.ResumeTemplate
			info.ModelFlag = p.Manifest.Launch.ModelFlag
			info.DefaultArgs = p.Manifest.Launch.DefaultArgs
		}
		if p.Manifest.Chat != nil {
			caps := p.Manifest.Chat.ChatCapabilities()
			chatInfo := &wshrpc.AgentPluginChatInfo{
				Tier:                    p.Manifest.Chat.Tier,
				Protocol:                p.Manifest.Chat.Protocol,
				Entry:                   p.Manifest.Chat.Entry,
				Dialect:                 p.Manifest.Chat.Dialect,
				SupportsStreaming:       caps.SupportsStreaming,
				SupportsAbort:           caps.SupportsAbort,
				SupportsStartupModel:    caps.SupportsStartupModel,
				SupportsAskUser:         caps.SupportsAskUser,
				PersistedTranscriptMode: caps.PersistedTranscriptMode,
				ProtocolStability:       caps.ProtocolStability,
				CLIBinary:               caps.CLIBinary,
				CLIAvailable:            caps.CLIAvailable,
			}
			for _, m := range p.Manifest.Chat.StaticModels {
				chatInfo.StaticModels = append(chatInfo.StaticModels, wshrpc.AgentPluginModelInfo{ID: m.ID, Name: m.Name})
			}
			info.Chat = chatInfo
		}
		out = append(out, info)
	}
	return &wshrpc.AgentPluginListResult{Plugins: out, Warnings: warnings}, nil
}

// AgentPluginTrustCommand approves or revokes an external plugin's trust pin.
// Approval pins the CURRENT on-disk manifest + entry bytes; the optional
// Digest must match the on-disk manifest hash so callers can prove they
// reviewed the exact bytes.
func (ws *WshServer) AgentPluginTrustCommand(ctx context.Context, data wshrpc.AgentPluginTrustRequest) (*wshrpc.AgentPluginTrustResult, error) {
	pluginID := strings.TrimSpace(data.PluginID)
	if pluginID == "" {
		return nil, fmt.Errorf("E_USAGE: pluginId is required")
	}
	if !data.Confirm {
		return nil, fmt.Errorf("E_FORBIDDEN: plugin trust changes gate subprocess execution; pass --yes")
	}
	store, err := agentplugin.LoadTrustStore("")
	if err != nil {
		return nil, fmt.Errorf("E_INTERNAL: %v", err)
	}
	if data.Revoke {
		if err := store.Revoke(pluginID); err != nil {
			return nil, err
		}
		plugins, _ := agentplugin.DiscoverPlugins(wconfig.SettingsType{}, agentplugin.DiscoverOptions{})
		_ = agentplugin.SyncChatProviders(plugins)
		return &wshrpc.AgentPluginTrustResult{PluginID: pluginID, TrustState: agentplugin.TrustUntrusted}, nil
	}

	plugins, _ := agentplugin.DiscoverPlugins(wconfig.SettingsType{}, agentplugin.DiscoverOptions{})
	var rec agentplugin.DiscoveredPlugin
	found := false
	for _, p := range plugins {
		if p.Manifest.ID == pluginID {
			rec = p
			found = true
			break
		}
	}
	if !found {
		return nil, fmt.Errorf("E_USAGE: unknown plugin %q", pluginID)
	}
	if rec.ParseError != "" {
		return nil, fmt.Errorf("E_USAGE: plugin %q is quarantined (%s); fix the manifest first", pluginID, rec.ParseError)
	}
	if rec.Dir == "" {
		return nil, fmt.Errorf("E_USAGE: plugin %q is compiled-in; builtin plugins need no trust pin", pluginID)
	}
	if data.Digest != "" && !strings.EqualFold(data.Digest, rec.ManifestSha256) {
		return nil, fmt.Errorf("E_USAGE: digest mismatch: manifest is %s (requested %s)", rec.ManifestSha256, data.Digest)
	}
	approvedBy := data.ApprovedBy
	if approvedBy == "" {
		approvedBy = agentplugin.ApprovedByCLI
	}
	record, err := store.Approve(pluginID, rec.ManifestSha256, rec.EntrySha256, approvedBy)
	if err != nil {
		return nil, fmt.Errorf("E_INTERNAL: %v", err)
	}
	// Reconcile the dynamic chat registry so a freshly trusted plugin can
	// drive GUI chat immediately (and a stale one is withdrawn).
	plugins, _ = agentplugin.DiscoverPlugins(wconfig.SettingsType{}, agentplugin.DiscoverOptions{})
	_ = agentplugin.SyncChatProviders(plugins)
	return &wshrpc.AgentPluginTrustResult{
		PluginID:       pluginID,
		TrustState:    agentplugin.TrustTrusted,
		ManifestSha256: record.ManifestSha256,
		EntrySha256:    record.EntrySha256,
	}, nil
}

// AgentPluginToggleCommand enables/disables a plugin by writing the settings
// `agent:profiles.<id>.disabled` flag (whole-key atomic write via wconfig).
func (ws *WshServer) AgentPluginToggleCommand(ctx context.Context, data wshrpc.AgentPluginToggleRequest) (*wshrpc.AgentPluginToggleResult, error) {
	pluginID := strings.TrimSpace(data.PluginID)
	if pluginID == "" {
		return nil, fmt.Errorf("E_USAGE: pluginId is required")
	}
	settings := wconfig.ReadFullConfig().Settings
	if settings.AgentProfiles == nil {
		settings.AgentProfiles = map[string]wconfig.AgentProfileConfigType{}
	}
	profile, ok := settings.AgentProfiles[pluginID]
	if !ok {
		profile = wconfig.AgentProfileConfigType{}
	}
	profile.Disabled = !data.Enable
	settings.AgentProfiles[pluginID] = profile
	if err := wconfig.SetBaseConfigValue(waveobj.MetaMapType{
		wconfig.ConfigKey_AgentProfiles: settings.AgentProfiles,
	}); err != nil {
		return nil, fmt.Errorf("E_INTERNAL: writing %s: %v", wconfig.ConfigKey_AgentProfiles, err)
	}
	return &wshrpc.AgentPluginToggleResult{PluginID: pluginID, Disabled: !data.Enable}, nil
}
