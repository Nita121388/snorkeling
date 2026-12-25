// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

// sessions.go exposes the manifest sessions facet in a shape the AI Sessions
// scanning layer (pkg/aisessions) can consume without importing manifest
// types: which trusted plugins declare a sessions backend and with what
// parameters. pkg/aisessions stays in control of constructing its own
// providers (DeclarativeJSONLProvider / DeclarativeCmdProvider).

import (
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// SessionProviderSpec is one usable plugin's sessions-facet descriptor.
type SessionProviderSpec struct {
	Source string
	Label  string
	Mode   string
	// jsonl mode
	RootDir      string
	Glob         string
	MaxScanFiles int
	Fields       SessionsFieldMap
	// external-cmd mode
	ListCmd []string
	ReadCmd []string
}

// SessionProviderSpecs returns the sessions-facet specs of usable, enabled
// external plugins (design §4.3 rule 1 + §4.1 trust gate): only trusted
// plugins feed the AI Sessions scanner, so a trust_stale plugin can never
// execute its external-cmd scripts. Builtin plugins keep their existing
// compile-time / wconfig-declarative wiring and are not returned here.
func SessionProviderSpecs(settings wconfig.SettingsType) []SessionProviderSpec {
	plugins, _ := DiscoverPlugins(settings, DiscoverOptions{})
	var specs []SessionProviderSpec
	for _, p := range plugins {
		if !p.Usable() || p.Disabled || p.Origin != OriginExternal {
			continue
		}
		s := p.Manifest.Sessions
		if s == nil {
			continue
		}
		spec := SessionProviderSpec{
			Source: p.Manifest.ID,
			Label:  p.Manifest.Identity.Label,
			Mode:   s.Mode,
		}
		switch s.Mode {
		case SessionsModeJSONL:
			spec.RootDir = s.RootDir
			spec.Glob = s.Glob
			spec.MaxScanFiles = s.MaxScanFiles
			if s.Fields != nil {
				spec.Fields = *s.Fields
			}
		case SessionsModeExternalCmd:
			spec.ListCmd = s.ListCmd
			spec.ReadCmd = s.ReadCmd
		default:
			// sqlite declarative entries are configured through
			// settings.json["agent:sessionproviders"], not the manifest facet.
			continue
		}
		specs = append(specs, spec)
	}
	return specs
}
