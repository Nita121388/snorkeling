// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentplugin implements the plugin-style agent architecture
// (AgentPluginManifest v1): discovery of compiled-in and external agent
// plugins, SHA-256 trust pinning for external plugins, and the ACP sidecar
// chat driver (Tier 2: stdin/stdout newline JSON-RPC).
//
// The manifest is the single declarative description of one agent plugin,
// split into five facets:
//
//   - identity (required): label, emoji/icon, CLI binary, install hint
//   - launch: how to launch the agent CLI (args, model flag, resume template)
//   - hooks: declarative host-config hook install description
//   - sessions: how to browse persisted sessions (sqlite | jsonl | external-cmd)
//   - chat: how to drive GUI chat (declarative-cli | sidecar-acp)
//
// Every facet except identity is optional: a minimal plugin with only
// identity+launch already appears in the agent launcher; each additional facet
// lights up another surface.
package agentplugin

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
)

// SchemaVersionV1 is the only manifest schema version this build accepts.
const SchemaVersionV1 = 1

// Plugin origins.
const (
	OriginBuiltin  = "builtin"
	OriginExternal = "external"
)

// Chat tiers (design §4.3 "chat 两档驱动模式").
const (
	ChatTierDeclarativeCLI = "declarative-cli"
	ChatTierSidecarACP     = "sidecar-acp"
)

// Sessions backend modes (design §4.3 "sessions 三种后端模式").
const (
	SessionsModeSQLite      = "sqlite"
	SessionsModeJSONL       = "jsonl"
	SessionsModeExternalCmd = "external-cmd"
)

// Hooks modes.
const HooksModeDeclarative = "declarative"

// Host config formats for hook install.
const (
	HooksFormatJSONMerge = "json-merge"
	HooksFormatTOMLFence = "toml-fence"
)

var pluginIDPattern = regexp.MustCompile(`^[a-z][a-z0-9-]{0,63}$`)

// AgentPluginManifest is the v1 plugin manifest (design §4.2).
type AgentPluginManifest struct {
	SchemaVersion int            `json:"schemaVersion"`
	ID            string         `json:"id"`
	Version       string         `json:"version"`
	Origin        string         `json:"origin"`
	Identity      IdentityFacet  `json:"identity"`
	Launch        *LaunchFacet   `json:"launch,omitempty"`
	Hooks         *HooksFacet    `json:"hooks,omitempty"`
	Sessions      *SessionsFacet `json:"sessions,omitempty"`
	Chat          *ChatFacet     `json:"chat,omitempty"`
}

// IdentityFacet is the only required facet: it is what every surface needs to
// render an agent entry.
type IdentityFacet struct {
	Label       string   `json:"label"`
	Emoji       string   `json:"emoji,omitempty"`
	IconSVG     string   `json:"iconSvg,omitempty"`
	AccentColor string   `json:"accentColor,omitempty"`
	CLIBinary   string   `json:"cliBinary,omitempty"`
	VersionArgs []string `json:"versionArgs,omitempty"`
	InstallHint string   `json:"installHint,omitempty"`
}

// LaunchFacet describes how to launch the agent CLI.
type LaunchFacet struct {
	DefaultArgs    []string `json:"defaultArgs,omitempty"`
	ModelFlag      string   `json:"modelFlag,omitempty"`
	ResumeTemplate []string `json:"resumeTemplate,omitempty"`
	CWDMode        string   `json:"cwdMode,omitempty"` // process-dir | home | plugin-dir
	EnvPassthrough []string `json:"envPassthrough,omitempty"`
}

// HooksFacet describes the declarative hook install for this plugin.
type HooksFacet struct {
	Mode            string            `json:"mode"`
	RequiredVersion int               `json:"requiredVersion,omitempty"`
	ScriptTemplate  string            `json:"scriptTemplate,omitempty"`
	HostConfig      HooksHostConfig   `json:"hostConfig"`
	ProbeEnv        map[string]string `json:"probeEnv,omitempty"`
}

// HooksHostConfig points at the host agent's config file that receives the
// managed hook entry.
type HooksHostConfig struct {
	Path        string `json:"path"`
	Format      string `json:"format"`
	JSONPointer string `json:"jsonPointer,omitempty"`
	MarkerKey   string `json:"markerKey,omitempty"`
}

// SessionsFacet declares how persisted sessions of this agent are discovered.
type SessionsFacet struct {
	Mode         string            `json:"mode"`
	RootDir      string            `json:"rootDir,omitempty"`
	Glob         string            `json:"glob,omitempty"`
	MaxScanFiles int               `json:"maxScanFiles,omitempty"`
	Fields       *SessionsFieldMap `json:"fields,omitempty"`
	// sqlite mode: mirrors the declarative session provider mapping.
	DB      string            `json:"db,omitempty"`
	Table   string            `json:"table,omitempty"`
	Columns map[string]string `json:"columns,omitempty"`
	// external-cmd mode: argv of the plugin's own list/read scripts.
	ListCmd []string `json:"listCmd,omitempty"`
	ReadCmd []string `json:"readCmd,omitempty"`
}

// SessionsFieldMap maps summary/message fields onto JSON paths inside one
// session record (jsonl mode) — dot-separated, e.g. "meta.title".
type SessionsFieldMap struct {
	ID          string `json:"id,omitempty"`
	Title       string `json:"title,omitempty"`
	UpdatedAt   string `json:"updatedAt,omitempty"`
	ProjectPath string `json:"projectPath,omitempty"`
	MessageRole string `json:"messageRole,omitempty"`
	MessageText string `json:"messageText,omitempty"`
}

// ChatFacet declares how GUI chat drives this agent (design §4.3).
type ChatFacet struct {
	Tier         string              `json:"tier"`
	Entry        []string            `json:"entry,omitempty"`
	Protocol     string              `json:"protocol,omitempty"`
	Dialect      string              `json:"dialect,omitempty"`
	ArgvTemplate []string            `json:"argvTemplate,omitempty"`
	Capabilities ChatCapabilityFacet `json:"capabilities"`
	StaticModels []chat.ModelPreset  `json:"staticModels,omitempty"`
}

// ChatCapabilityFacet is the manifest-side capability declaration that the
// sidecar-acp chat provider advertises to the GUI.
type ChatCapabilityFacet struct {
	SupportsStreaming       bool   `json:"supportsStreaming"`
	SupportsAbort           bool   `json:"supportsAbort"`
	SupportsStartupModel    bool   `json:"supportsStartupModel"`
	SupportsAskUser         bool   `json:"supportsAskUser"`
	PersistedTranscriptMode string `json:"persistedTranscriptMode,omitempty"`
	ProtocolStability       string `json:"protocolStability,omitempty"`
}

// ParseManifest decodes and strictly validates one manifest.json payload.
// Any schema violation is returned as an error; callers isolate the plugin
// (record a warning, keep it out of the active set) rather than crashing.
func ParseManifest(data []byte) (*AgentPluginManifest, error) {
	var m AgentPluginManifest
	if err := json.Unmarshal(data, &m); err != nil {
		return nil, fmt.Errorf("manifest: invalid JSON: %w", err)
	}
	if err := ValidateManifest(&m); err != nil {
		return nil, err
	}
	return &m, nil
}

// ValidateManifest enforces the v1 schema rules:
//   - schemaVersion must be 1
//   - id must match [a-z][a-z0-9-]{0,63}
//   - version and identity.label must be non-empty
//   - every optional facet, when present, must be internally consistent
func ValidateManifest(m *AgentPluginManifest) error {
	if m == nil {
		return fmt.Errorf("manifest: nil")
	}
	if m.SchemaVersion != SchemaVersionV1 {
		return fmt.Errorf("manifest: unsupported schemaVersion %d (want %d)", m.SchemaVersion, SchemaVersionV1)
	}
	if !pluginIDPattern.MatchString(m.ID) {
		return fmt.Errorf("manifest: invalid id %q (must match %s)", m.ID, pluginIDPattern.String())
	}
	if strings.TrimSpace(m.Version) == "" {
		return fmt.Errorf("manifest %q: version is required", m.ID)
	}
	if strings.TrimSpace(m.Identity.Label) == "" {
		return fmt.Errorf("manifest %q: identity.label is required", m.ID)
	}
	if m.Origin == "" {
		// Origin is descriptive (builtin vs external); the loader stamps the
		// real value for compiled-in plugins and external manifests may omit
		// it. Normalize blank to external so records stay comparable.
		m.Origin = OriginExternal
	}
	if m.Hooks != nil {
		if err := validateHooksFacet(m.ID, m.Hooks); err != nil {
			return err
		}
	}
	if m.Sessions != nil {
		if err := validateSessionsFacet(m.ID, m.Sessions); err != nil {
			return err
		}
	}
	if m.Chat != nil {
		if err := validateChatFacet(m.ID, m.Origin, m.Chat); err != nil {
			return err
		}
	}
	return nil
}

func validateHooksFacet(id string, h *HooksFacet) error {
	if h.Mode != HooksModeDeclarative {
		return fmt.Errorf("manifest %q: hooks.mode must be %q", id, HooksModeDeclarative)
	}
	if strings.TrimSpace(h.HostConfig.Path) == "" {
		return fmt.Errorf("manifest %q: hooks.hostConfig.path is required", id)
	}
	switch h.HostConfig.Format {
	case HooksFormatJSONMerge, HooksFormatTOMLFence:
	default:
		return fmt.Errorf("manifest %q: hooks.hostConfig.format must be %q or %q", id, HooksFormatJSONMerge, HooksFormatTOMLFence)
	}
	return nil
}

func validateSessionsFacet(id string, s *SessionsFacet) error {
	switch s.Mode {
	case SessionsModeSQLite:
		if strings.TrimSpace(s.DB) == "" || strings.TrimSpace(s.Table) == "" {
			return fmt.Errorf("manifest %q: sessions sqlite mode requires db and table", id)
		}
		if strings.TrimSpace(s.Columns["id"]) == "" {
			return fmt.Errorf("manifest %q: sessions sqlite mode requires columns.id", id)
		}
	case SessionsModeJSONL:
		if strings.TrimSpace(s.RootDir) == "" {
			return fmt.Errorf("manifest %q: sessions jsonl mode requires rootDir", id)
		}
		if s.MaxScanFiles < 0 {
			return fmt.Errorf("manifest %q: sessions maxScanFiles must be >= 0", id)
		}
	case SessionsModeExternalCmd:
		if len(s.ListCmd) == 0 || len(s.ReadCmd) == 0 {
			return fmt.Errorf("manifest %q: sessions external-cmd mode requires listCmd and readCmd", id)
		}
	default:
		return fmt.Errorf("manifest %q: unknown sessions.mode %q", id, s.Mode)
	}
	return nil
}

func validateChatFacet(id, origin string, c *ChatFacet) error {
	switch c.Tier {
	case ChatTierSidecarACP:
		if len(c.Entry) == 0 {
			return fmt.Errorf("manifest %q: chat tier %q requires entry", id, ChatTierSidecarACP)
		}
	case ChatTierDeclarativeCLI:
		if strings.TrimSpace(c.Dialect) == "" {
			return fmt.Errorf("manifest %q: chat tier %q requires dialect", id, ChatTierDeclarativeCLI)
		}
		// External declarative-cli plugins must declare their argv explicitly;
		// compiled-in manifests delegate argv construction to the builtin
		// adapter for their dialect.
		if origin != OriginBuiltin && len(c.ArgvTemplate) == 0 {
			return fmt.Errorf("manifest %q: chat tier %q requires argvTemplate", id, ChatTierDeclarativeCLI)
		}
	default:
		return fmt.Errorf("manifest %q: unknown chat.tier %q", id, c.Tier)
	}
	if c.Capabilities.ProtocolStability == "" {
		c.Capabilities.ProtocolStability = "experimental"
	}
	if c.Capabilities.PersistedTranscriptMode == "" {
		c.Capabilities.PersistedTranscriptMode = "memory-only"
	}
	return nil
}

// ChatCapabilities converts the manifest facet into the chat-layer
// capabilities the GUI reads. CLIAvailable is probed from the entry binary.
func (c *ChatFacet) ChatCapabilities() chat.Capabilities {
	if c == nil {
		return chat.Capabilities{}
	}
	caps := chat.Capabilities{
		SupportsStreaming:       c.Capabilities.SupportsStreaming,
		SupportsAbort:           c.Capabilities.SupportsAbort,
		SupportsAskUser:         c.Capabilities.SupportsAskUser,
		SupportsStartupModel:    c.Capabilities.SupportsStartupModel,
		ProtocolStability:       c.Capabilities.ProtocolStability,
		PersistedTranscriptMode: c.Capabilities.PersistedTranscriptMode,
		StaticModels:            c.StaticModels,
	}
	if len(c.Entry) > 0 {
		caps.CLIBinary = c.Entry[0]
		caps.CLIAvailable = chat.ProbeCLIAvailable(c.Entry[0])
	}
	return caps
}
