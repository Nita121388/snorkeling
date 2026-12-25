// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agentplugin/builtin"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// PluginDirEnvVar overrides the external plugin discovery directory
// (<WaveConfigDir>/plugins/agents). Tests use it plus TrustFileEnvVar to stay
// fully isolated from the real user directories.
const PluginDirEnvVar = "SNORKELING_PLUGIN_DIR"

// DefaultPluginDir resolves the external plugin root:
// SNORKELING_PLUGIN_DIR > <WaveConfigDir>/plugins/agents.
func DefaultPluginDir() string {
	if p := strings.TrimSpace(os.Getenv(PluginDirEnvVar)); p != "" {
		return wavebase.ExpandHomeDirSafe(filepath.FromSlash(p))
	}
	return filepath.Join(wavebase.GetWaveConfigDir(), "plugins", "agents")
}

// waveDataDir is the trust-store default root (<WaveDataDir>).
func waveDataDir() string { return wavebase.GetWaveDataDir() }

// DiscoveredPlugin is one merged plugin record as surfaced by DiscoverPlugins.
// A record with a non-empty ParseError is an isolated, unusable plugin: it is
// kept in the result (management UIs show why it was quarantined) but nothing
// launches it.
type DiscoveredPlugin struct {
	Manifest AgentPluginManifest `json:"manifest"`
	// Dir is the external plugin's root directory ("" for compiled-in).
	Dir string `json:"dir,omitempty"`
	// Origin is the effective origin after the priority merge:
	// "builtin" (compiled-in, possibly settings-overridden) or "external"
	// (trusted external manifest replaced a same-id builtin / new entry).
	Origin string `json:"origin"`
	// TrustState is one of TrustBuiltin / TrustUntrusted / TrustTrusted /
	// TrustStale (design §4.1).
	TrustState string `json:"trustState"`
	// ManifestSha256 pins the on-disk manifest.json bytes (external only).
	ManifestSha256 string `json:"manifestSha256,omitempty"`
	// EntrySha256 pins the executable entry file bytes (external only).
	EntrySha256 string `json:"entrySha256,omitempty"`
	// EntryPath is the resolved absolute path of the pinned entry file.
	EntryPath string `json:"entryPath,omitempty"`
	// Disabled mirrors settings agent:profiles.<id>.disabled.
	Disabled bool `json:"disabled,omitempty"`
	// ParseError is non-empty for quarantined plugins (invalid manifest).
	ParseError string `json:"parseError,omitempty"`
}

// Usable reports whether this record may power agent surfaces: a valid
// manifest plus (for external plugins) a current trust pin. trust_stale and
// untrusted externals stay visible in listings but never spawn a subprocess.
func (p DiscoveredPlugin) Usable() bool {
	if p.ParseError != "" {
		return false
	}
	switch p.TrustState {
	case TrustBuiltin, TrustTrusted:
		return true
	default:
		return false
	}
}

// DiscoverOptions overrides the discovery roots (tests pass t.TempDir paths).
type DiscoverOptions struct {
	// PluginDir overrides the external plugin root. Empty = DefaultPluginDir().
	PluginDir string
	// TrustPath overrides the trust store file. Empty = TrustStorePath().
	TrustPath string
}

// BuiltinManifests parses the compiled-in manifest documents through the
// same ParseManifest path as external manifest.json files, so the builtin
// data can never drift from the schema. Errors are programming mistakes
// (bad const JSON) and are surfaced by callers as warnings.
func BuiltinManifests() ([]AgentPluginManifest, []error) {
	var out []AgentPluginManifest
	var errs []error
	for _, doc := range builtin.ManifestJSON() {
		m, err := ParseManifest([]byte(doc))
		if err != nil {
			errs = append(errs, err)
			continue
		}
		m.Origin = OriginBuiltin
		out = append(out, *m)
	}
	return out, errs
}

// DiscoverPlugins merges the three plugin sources with the priority chain
// from design §4.1:
//
//	builtin  <  settings.json["agent:profiles"][id] partial override
//	        <  external same-id plugin (only while its trust pin is current)
//
// Invalid external manifests are isolated into quarantined records with a
// warning instead of failing the whole discovery.
func DiscoverPlugins(settings wconfig.SettingsType, opts DiscoverOptions) ([]DiscoveredPlugin, []string) {
	var warnings []string

	byID := map[string]DiscoveredPlugin{}
	var order []string

	register := func(rec DiscoveredPlugin) {
		if _, exists := byID[rec.Manifest.ID]; !exists {
			order = append(order, rec.Manifest.ID)
		}
		byID[rec.Manifest.ID] = rec
	}

	// 1. compiled-in manifests (+ settings overlay).
	builtinManifests, builtinErrs := BuiltinManifests()
	for _, err := range builtinErrs {
		// A broken builtin manifest is a programming error, not user
		// input: report it loudly but keep discovery alive.
		warnings = append(warnings, fmt.Sprintf("builtin plugin: %v", err))
	}
	for _, m := range builtinManifests {
		if err := ValidateManifest(&m); err != nil {
			warnings = append(warnings, fmt.Sprintf("builtin plugin %q: %v", m.ID, err))
			continue
		}
		m.Origin = OriginBuiltin
		overlaySettings(&m, settings.AgentProfiles[m.ID])
		register(DiscoveredPlugin{Manifest: m, Origin: OriginBuiltin, TrustState: TrustBuiltin,
			Disabled: settings.AgentProfiles[m.ID].Disabled})
	}

	// 2. external plugins.
	pluginDir := opts.PluginDir
	if pluginDir == "" {
		pluginDir = DefaultPluginDir()
	}
	entries, err := os.ReadDir(pluginDir)
	if err == nil {
		sort.Slice(entries, func(i, j int) bool { return entries[i].Name() < entries[j].Name() })
		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			dirName := entry.Name()
			dir := filepath.Join(pluginDir, dirName)
			rec, warn := discoverExternal(dir, dirName, opts)
			if warn != "" {
				warnings = append(warnings, warn)
			}
			if rec.Manifest.ID == "" && rec.ParseError == "" {
				continue // no manifest.json: not a plugin
			}
			if prev, exists := byID[rec.Manifest.ID]; exists && prev.Origin == OriginExternal {
				// Duplicate external id (dir name differs from manifest id):
				// first wins, warn about the shadowed one.
				warnings = append(warnings, fmt.Sprintf("external plugin %q in %s shadowed by another external plugin with the same id", rec.Manifest.ID, dir))
				continue
			}
			_, hasPrev := byID[rec.Manifest.ID]
			if !hasPrev {
				register(rec)
				continue
			}
			// Priority: a *trusted* external plugin replaces a same-id
			// builtin. Untrusted/stale externals never take over — the
			// builtin keeps serving until trust is (re)approved.
			if rec.TrustState == TrustTrusted {
				register(rec)
			} else {
				// Surface the external override state through the warnings
				// channel so management UIs can prompt for (re)approval.
				warnings = append(warnings, fmt.Sprintf("external plugin %q is %s; builtin entry remains active", rec.Manifest.ID, rec.TrustState))
			}
		}
	} else if !os.IsNotExist(err) {
		warnings = append(warnings, fmt.Sprintf("read plugin dir %s: %v", pluginDir, err))
	}

	// 3. settings overlay for external records that won the merge.
	for id, rec := range byID {
		if rec.Origin != OriginExternal {
			continue
		}
		overlaySettings(&rec.Manifest, settings.AgentProfiles[id])
		rec.Disabled = settings.AgentProfiles[id].Disabled
		byID[id] = rec
	}

	out := make([]DiscoveredPlugin, 0, len(order))
	sort.Strings(order)
	for _, id := range order {
		out = append(out, byID[id])
	}
	return out, warnings
}

// discoverExternal loads and pins one external plugin directory. dirName is
// the directory name (used as fallback id for quarantine records).
func discoverExternal(dir, dirName string, opts DiscoverOptions) (DiscoveredPlugin, string) {
	manifestPath := filepath.Join(dir, "manifest.json")
	data, err := os.ReadFile(manifestPath)
	if err != nil {
		if os.IsNotExist(err) {
			return DiscoveredPlugin{}, ""
		}
		return DiscoveredPlugin{Manifest: AgentPluginManifest{ID: dirName}, Dir: dir, ParseError: err.Error()},
			fmt.Sprintf("plugin dir %q: %v", dirName, err)
	}
	m, err := ParseManifest(data)
	if err != nil {
		return DiscoveredPlugin{Manifest: AgentPluginManifest{ID: dirName, SchemaVersion: SchemaVersionV1}, Dir: dir,
				ParseError: err.Error()},
			fmt.Sprintf("plugin dir %q: %v (plugin quarantined)", dirName, err)
	}
	if m.ID != dirName {
		return DiscoveredPlugin{Manifest: AgentPluginManifest{ID: dirName, SchemaVersion: SchemaVersionV1}, Dir: dir,
				ParseError: fmt.Sprintf("manifest id %q does not match directory name %q", m.ID, dirName)},
			fmt.Sprintf("plugin dir %q: manifest id %q does not match directory name (plugin quarantined)", dirName, m.ID)
	}
	m.Origin = OriginExternal
	ExpandManifestPaths(m, dir)

	manifestSha := Sha256Hex(data)
	entryPath := EntryFilePath(m, dir)
	entrySha := ""
	if entryPath != "" {
		entrySha, err = Sha256File(entryPath)
		if err != nil {
			return DiscoveredPlugin{Manifest: *m, Dir: dir, ParseError: err.Error()},
				fmt.Sprintf("plugin %q: read entry file: %v", m.ID, err)
		}
	}

	rec := DiscoveredPlugin{
		Manifest:       *m,
		Dir:            dir,
		Origin:         OriginExternal,
		ManifestSha256: manifestSha,
		EntrySha256:    entrySha,
		EntryPath:      entryPath,
	}
	store, err := LoadTrustStore(opts.TrustPath)
	if err != nil {
		// A corrupt trust file must not silently downgrade every plugin to
		// "untrusted" (that would hide pins the user approved). Quarantine
		// the external side and surface the error.
		rec.ParseError = fmt.Sprintf("trust store unavailable: %v", err)
		return rec, fmt.Sprintf("plugin %q: %v (plugin quarantined)", m.ID, err)
	}
	rec.TrustState = store.Verify(m.ID, manifestSha, entrySha)
	return rec, ""
}

// overlaySettings applies the user's settings.json["agent:profiles"][id]
// partial override onto one manifest (design §4.1 priority tier 2): label,
// cliBinary (cmd), default args, model flag, and the disabled flag.
func overlaySettings(m *AgentPluginManifest, cfg wconfig.AgentProfileConfigType) {
	if m == nil {
		return
	}
	empty := wconfig.AgentProfileConfigType{}
	if cfg.Label == empty.Label && cfg.Cmd == empty.Cmd && len(cfg.Args) == 0 &&
		cfg.Model == empty.Model && cfg.ModelFlag == empty.ModelFlag && len(cfg.Models) == 0 &&
		len(cfg.CmdEnv) == 0 && !cfg.Disabled {
		return
	}
	if v := strings.TrimSpace(cfg.Label); v != "" {
		m.Identity.Label = v
	}
	if v := strings.TrimSpace(cfg.Cmd); v != "" {
		m.Identity.CLIBinary = v
	}
	if len(cfg.Args) > 0 {
		if m.Launch == nil {
			m.Launch = &LaunchFacet{}
		}
		m.Launch.DefaultArgs = append([]string(nil), cfg.Args...)
	}
	if v := strings.TrimSpace(cfg.ModelFlag); v != "" {
		if m.Launch == nil {
			m.Launch = &LaunchFacet{}
		}
		m.Launch.ModelFlag = v
	}
}

// IsDisabledFromSettings reports whether settings mark this plugin disabled.
func IsDisabledFromSettings(pluginID string, settings wconfig.SettingsType) bool {
	return settings.AgentProfiles[pluginID].Disabled
}

// ExpandManifestPaths normalizes every path-ish manifest field: "~/" is
// expanded via wavebase.ExpandHomeDirSafe and forward slashes converted to
// native separators (Windows risk #1). Relative paths inside chat.entry,
// sessions listCmd/readCmd, and hooks.scriptTemplate resolve against the
// plugin dir.
func ExpandManifestPaths(m *AgentPluginManifest, pluginDir string) {
	if m == nil {
		return
	}
	if m.Sessions != nil {
		m.Sessions.RootDir = expandPluginPath(m.Sessions.RootDir, pluginDir)
		m.Sessions.DB = expandPluginPath(m.Sessions.DB, pluginDir)
		if len(m.Sessions.ListCmd) > 0 {
			m.Sessions.ListCmd = expandArgv(m.Sessions.ListCmd, pluginDir)
		}
		if len(m.Sessions.ReadCmd) > 0 {
			m.Sessions.ReadCmd = expandArgv(m.Sessions.ReadCmd, pluginDir)
		}
	}
	if m.Hooks != nil {
		m.Hooks.HostConfig.Path = expandPluginPath(m.Hooks.HostConfig.Path, pluginDir)
		m.Hooks.ScriptTemplate = expandPluginPath(m.Hooks.ScriptTemplate, pluginDir)
	}
	if m.Chat != nil {
		m.Chat.Entry = expandArgv(m.Chat.Entry, pluginDir)
		m.Chat.ArgvTemplate = expandArgv(m.Chat.ArgvTemplate, pluginDir)
	}
}

func expandPluginPath(p, pluginDir string) string {
	p = strings.TrimSpace(p)
	if p == "" {
		return p
	}
	native := filepath.FromSlash(p)
	if strings.HasPrefix(native, "~") {
		return wavebase.ExpandHomeDirSafe(native)
	}
	if filepath.IsAbs(native) {
		return filepath.Clean(native)
	}
	// Relative paths are plugin-relative (external) or kept as-is (builtin
	// manifests carry only "~/" or absolute paths today).
	if pluginDir != "" {
		return filepath.Clean(filepath.Join(pluginDir, native))
	}
	return native
}

// expandArgv rewrites file-like arguments to plugin-relative absolute paths.
// Interpreter names (node, python, …) and flags stay untouched.
func expandArgv(argv []string, pluginDir string) []string {
	if len(argv) == 0 || pluginDir == "" {
		return argv
	}
	out := make([]string, len(argv))
	copy(out, argv)
	for i, arg := range out {
		if i == 0 {
			continue // interpreter / binary name
		}
		if arg == "" || strings.HasPrefix(arg, "-") || filepath.IsAbs(filepath.FromSlash(arg)) {
			continue
		}
		candidate := filepath.Join(pluginDir, filepath.FromSlash(arg))
		if st, err := os.Stat(candidate); err == nil && !st.IsDir() {
			out[i] = candidate
		}
	}
	return out
}

// EntryFilePath resolves the executable entry file whose bytes the trust pin
// covers: the chat sidecar script when present, else the hook script. The
// heuristic scans chat.entry (skipping flags and the interpreter in argv[0])
// for the first argument that exists as a file under the plugin dir.
func EntryFilePath(m *AgentPluginManifest, pluginDir string) string {
	if m == nil || pluginDir == "" {
		return ""
	}
	if m.Chat != nil && m.Chat.Tier == ChatTierSidecarACP {
		for i, arg := range m.Chat.Entry {
			if i == 0 || strings.HasPrefix(arg, "-") {
				continue
			}
			candidate := filepath.Join(pluginDir, filepath.FromSlash(arg))
			if filepath.IsAbs(filepath.FromSlash(arg)) {
				candidate = filepath.FromSlash(arg)
			}
			if st, err := os.Stat(candidate); err == nil && !st.IsDir() {
				return candidate
			}
		}
	}
	if m.Hooks != nil && strings.TrimSpace(m.Hooks.ScriptTemplate) != "" {
		p := m.Hooks.ScriptTemplate
		if !filepath.IsAbs(p) {
			p = filepath.Join(pluginDir, filepath.FromSlash(p))
		}
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p
		}
	}
	return ""
}

// ManifestSummaryJSON is a compact one-line debug rendering of a manifest.
func ManifestSummaryJSON(m AgentPluginManifest) string {
	data, err := json.Marshal(m)
	if err != nil {
		return "{}"
	}
	return string(data)
}
