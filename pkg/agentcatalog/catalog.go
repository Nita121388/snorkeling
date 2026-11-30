// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentcatalog is the single source of truth for "which agents exist and
// which models each agent can run". It merges built-in agent profiles with the
// user's `agent:profiles` settings and is consumed by:
//
//   - the scheduled-task editor (AgentProfileListCommand)
//   - the headless task runner (model flag + default model resolution)
//   - wsh agent list (so arbitrary agents can discover the same catalog)
//
// It only reads configuration; it never probes external CLIs or writes user data.
package agentcatalog

import (
	"sort"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// defaultAgentProfile mirrors the frontend DefaultAgentProfile.
const defaultAgentProfile = "pi"

// ModelInfo is one selectable model for an agent profile.
type ModelInfo struct {
	Id       string `json:"id"`
	Label    string `json:"label"`
	Provider string `json:"provider,omitempty"`
	Default  bool   `json:"default,omitempty"`
	// Source records where this entry came from: "config", "discovery",
	// "resolver", or "profile-model".
	Source string `json:"source"`
}

// ProfileInfo is the resolved agent profile. The same shape is returned by the
// RPC, `wsh agent list --json`, and (in the future) agent-block creation.
type ProfileInfo struct {
	Name         string      `json:"name"`
	Label        string      `json:"label"`
	Cmd          string      `json:"cmd"`
	Args         []string    `json:"args,omitempty"`
	ModelFlag    string      `json:"modelflag,omitempty"`
	DefaultModel string      `json:"defaultModel,omitempty"`
	Models       []ModelInfo `json:"models"`
	// Env is the profile's `agent:profiles.<name>.env` map. It is surfaced so a
	// programmatic launch produces the same `cmd:env` the GUI produces; without
	// it an agent block created by `wsh agent launch` would silently lose the
	// profile's environment.
	Env map[string]string `json:"env,omitempty"`
	// Source is "builtin" for built-in profiles and "config" for user-defined ones.
	Source string `json:"source"`
	// Default marks the profile named by `agent:defaultprofile` (defaults to "pi").
	Default bool `json:"default,omitempty"`
	// Disabled marks profiles hidden from launch/creation surfaces via `agent:profiles.<name>.disabled`.
	Disabled bool `json:"disabled,omitempty"`
}

type builtinProfile struct {
	Label     string
	Cmd       string
	ModelFlag string
}

var builtinProfiles = map[string]builtinProfile{
	"antigravity": {Label: "Antigravity", Cmd: "agy", ModelFlag: "--model"},
	"codex":       {Label: "Codex", Cmd: "codex", ModelFlag: "--model"},
	"claude":      {Label: "Claude Code", Cmd: "claude", ModelFlag: "--model"},
	"gemini":      {Label: "Gemini", Cmd: "gemini", ModelFlag: "--model"},
	"opencode":    {Label: "OpenCode", Cmd: "opencode", ModelFlag: "--model"},
	"pi":          {Label: "Pi", Cmd: "pi", ModelFlag: "--model"},
}

// ModelResolver is the extension point for slow/dynamic discovery (CLI probes
// such as `pi --list-models`, cc-switch vendor catalogs). Resolvers are consulted
// only when neither the user config nor the per-agent file discovery produced models.
type ModelResolver func(name string, cfg wconfig.AgentProfileConfigType) []wconfig.AgentModelConfigType

var modelResolvers []ModelResolver

// RegisterModelResolver appends a resolver. Intended for future extension points;
// no resolver is registered today.
func RegisterModelResolver(r ModelResolver) {
	if r != nil {
		modelResolvers = append(modelResolvers, r)
	}
}

// List returns every active (non-disabled) known profile, sorted by name.
func List() []ProfileInfo {
	settings := wconfig.ReadFullConfig().Settings
	return ListWithSettings(settings)
}

// ListWithSettings is List for an already-loaded settings snapshot. Disabled
// profiles are omitted from creation/launch listings while remaining resolvable
// via ResolveWithSettings and visible via ListAllWithSettings.
func ListWithSettings(settings wconfig.SettingsType) []ProfileInfo {
	return listWithSettings(settings, false)
}

// ListAllWithSettings returns every known profile (including disabled ones),
// sorted by name, for management UIs that need to toggle disabled agents back on.
func ListAllWithSettings(settings wconfig.SettingsType) []ProfileInfo {
	return listWithSettings(settings, true)
}

func listWithSettings(settings wconfig.SettingsType, includeDisabled bool) []ProfileInfo {
	configured := settings.AgentProfiles

	names := make([]string, 0, len(builtinProfiles)+len(configured))
	seen := make(map[string]bool, len(builtinProfiles)+len(configured))
	for name := range builtinProfiles {
		names = append(names, name)
		seen[name] = true
	}
	for name, cfg := range configured {
		if name == "" || seen[name] {
			continue
		}
		// A profile with no command cannot be launched, so it is not advertised.
		if cfg.Cmd == "" {
			continue
		}
		names = append(names, name)
	}
	sort.Strings(names)

	defaultName := strings.TrimSpace(settings.AgentDefaultProfile)
	if defaultName == "" {
		defaultName = defaultAgentProfile
	}
	result := make([]ProfileInfo, 0, len(names))
	for _, name := range names {
		info := resolveWithConfig(name, configured[name])
		if !includeDisabled && info.Disabled {
			continue
		}
		info.Default = name == defaultName
		result = append(result, info)
	}
	return result
}

// Resolve returns the merged profile for a single agent name. Unknown names fall
// back to "run this binary with --model", which matches the previous runner behavior.
func Resolve(name string) ProfileInfo {
	return ResolveWithSettings(name, wconfig.ReadFullConfig().Settings)
}

// ResolveWithSettings is Resolve for an already-loaded settings snapshot.
func ResolveWithSettings(name string, settings wconfig.SettingsType) ProfileInfo {
	var cfg wconfig.AgentProfileConfigType
	if settings.AgentProfiles != nil {
		cfg = settings.AgentProfiles[name]
	}
	return resolveWithConfig(name, cfg)
}

func resolveWithConfig(name string, cfg wconfig.AgentProfileConfigType) ProfileInfo {
	builtin, hasBuiltin := builtinProfiles[name]
	info := ProfileInfo{
		Name:   name,
		Source: "config",
	}
	if hasBuiltin {
		info.Source = "builtin"
		info.Cmd = builtin.Cmd
		info.ModelFlag = builtin.ModelFlag
		info.Label = builtin.Label
	}
	info.Disabled = cfg.Disabled
	if cfg.Cmd != "" {
		info.Cmd = cfg.Cmd
		info.Source = "config"
	}
	if cfg.ModelFlag != "" {
		info.ModelFlag = cfg.ModelFlag
	}
	if cfg.Label != "" {
		info.Label = cfg.Label
	}
	if info.Label == "" {
		info.Label = name
	}
	if info.Cmd == "" {
		info.Cmd = name
	}
	if info.ModelFlag == "" {
		info.ModelFlag = "--model"
	}
	info.Args = append([]string(nil), cfg.Args...)
	if len(cfg.CmdEnv) > 0 {
		info.Env = make(map[string]string, len(cfg.CmdEnv))
		for k, v := range cfg.CmdEnv {
			info.Env[k] = v
		}
	}

	models := resolveModels(name, cfg)
	info.DefaultModel = pickDefaultModel(models, cfg.Model)
	normalizeDefaults(models, info.DefaultModel)
	info.Models = models
	return info
}

// resolveModels applies the precedence: explicit config models -> per-agent
// file discovery -> registered resolvers -> single profile.model -> empty.
func resolveModels(name string, cfg wconfig.AgentProfileConfigType) []ModelInfo {
	var source []wconfig.AgentModelConfigType
	sourceName := ""
	switch {
	case len(cfg.Models) > 0:
		source = cfg.Models
		sourceName = "config"
	default:
		if discovered := discoverModels(name); len(discovered) > 0 {
			source = discovered
			sourceName = "discovery"
		} else {
			for _, resolver := range modelResolvers {
				if resolved := resolver(name, cfg); len(resolved) > 0 {
					source = resolved
					sourceName = "resolver"
					break
				}
			}
		}
	}

	models := make([]ModelInfo, 0, len(source)+1)
	index := make(map[string]int, len(source)+1)
	for _, m := range source {
		if m.Id == "" {
			continue
		}
		if _, ok := index[m.Id]; ok {
			continue
		}
		label := m.Label
		if label == "" {
			label = m.Id
		}
		index[m.Id] = len(models)
		models = append(models, ModelInfo{
			Id:       m.Id,
			Label:    label,
			Provider: m.Provider,
			Default:  m.Default,
			Source:   sourceName,
		})
	}

	// A configured default model must always be selectable, even when it is not
	// part of the configured/builtin list.
	if cfg.Model != "" {
		if _, ok := index[cfg.Model]; !ok {
			models = append([]ModelInfo{{
				Id:     cfg.Model,
				Label:  cfg.Model,
				Source: "profile-model",
			}}, models...)
		}
	}
	return models
}

func pickDefaultModel(models []ModelInfo, configuredModel string) string {
	// An explicit `default: true` on a user-configured model is the strongest signal.
	for _, m := range models {
		if m.Default && m.Source == "config" {
			return m.Id
		}
	}
	// The profile-level `model` then wins over a built-in default, so changing
	// `agent:profiles.<name>.model` actually changes the default model.
	if configuredModel != "" {
		return configuredModel
	}
	for _, m := range models {
		if m.Default {
			return m.Id
		}
	}
	if len(models) > 0 {
		return models[0].Id
	}
	return ""
}

// normalizeDefaults makes exactly one model carry Default=true so the UI and
// runner agree on the default without re-deriving it.
func normalizeDefaults(models []ModelInfo, defaultModel string) {
	for i := range models {
		models[i].Default = models[i].Id == defaultModel && defaultModel != ""
	}
}
