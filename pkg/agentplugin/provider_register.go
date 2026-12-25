// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

// provider_register.go is the dynamic chat-provider bridge between plugin
// discovery and the chat registry (pkg/aisessions/chat). Import direction is
// one-way: pkg/agentplugin imports chat and calls RegisterProviderFactory;
// chat never imports agentplugin, so no cycle is possible.
//
// Builtin plugins keep their compile-time adapters (their declarative-cli
// dialects are implemented inside package chat); only *usable trusted*
// external plugins with a sidecar-acp chat facet register here. An earlier
// dynamic registration is withdrawn when the plugin disappears, loses trust
// (trust_stale), or is disabled.

import (
	"sort"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
)

var (
	dynProviderMu sync.Mutex
	dynPrev       = map[string]chat.ProviderFactory{}
)

// SyncChatProviders reconciles the dynamically registered chat providers
// with a fresh discovery pass. It returns the sorted list of external source
// ids that are currently registered.
func SyncChatProviders(plugins []DiscoveredPlugin) []string {
	dynProviderMu.Lock()
	defer dynProviderMu.Unlock()

	active := map[string]bool{}
	var registered []string
	for _, p := range plugins {
		if !p.Usable() || p.Disabled || p.Origin != OriginExternal {
			continue
		}
		if p.Manifest.Chat == nil || p.Manifest.Chat.Tier != ChatTierSidecarACP {
			continue
		}
		if _, already := dynPrev[p.Manifest.ID]; !already {
			manifest := p.Manifest
			dir := p.Dir
			dynPrev[p.Manifest.ID] = chat.RegisterProviderFactory(p.Manifest.ID, func() chat.Provider {
				return NewACPAdapter(manifest, dir)
			})
		}
		active[p.Manifest.ID] = true
		registered = append(registered, p.Manifest.ID)
	}
	// Withdraw registrations whose plugin is no longer active (removed,
	// trust_stale, quarantined, or disabled): restore whatever factory was
	// registered before us (nil for a previously unknown source).
	for id, prev := range dynPrev {
		if !active[id] {
			chat.RegisterProviderFactory(id, prev)
			delete(dynPrev, id)
		}
	}
	sort.Strings(registered)
	return registered
}
