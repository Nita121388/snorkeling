// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package builtin holds the compiled-in agent plugin manifests shipped with
// Snorkeling (design §4.1: antigravity, codex, pi, claude, opencode, gemini)
// as raw manifest-v1 JSON documents.
//
// The data mirrors what the existing compiled adapters actually support today
// (pkg/aisessions/chat/*adapter.go, frontend/app/workspace/agent-launch.ts
// BuiltinAgentProfiles, and pkg/aisessions/provider_declarative_config.go) —
// it is deliberately a *description* of current capability, not an aspirational
// target: capability bits the adapters do not implement stay false/omitted.
//
// The package intentionally carries no Go struct dependency on the parent
// package (pkg/agentplugin imports builtin, so builtin must stay leaf-level);
// pkg/agentplugin parses these documents with ParseManifest, exercising the
// exact same validation path as external manifest.json files.
//
// Builtin hooks are intentionally NOT declared here: pkg/agenthook/descriptors
// stays the single source of truth for the five builtin hook descriptors until
// they are migrated to the manifest-driven engine (P6+).
package builtin

// ManifestJSON returns the six compiled-in manifest documents as JSON.
func ManifestJSON() []string {
	return []string{
		antigravityManifest,
		codexManifest,
		claudeManifest,
		opencodeManifest,
		piManifest,
		geminiManifest,
	}
}

const antigravityManifest = `{
  "schemaVersion": 1,
  "id": "antigravity",
  "version": "0.0.160",
  "origin": "builtin",
  "identity": {
    "label": "Antigravity",
    "cliBinary": "agy",
    "installHint": "Install Antigravity (https://antigravity.google), run ` + "`agy`" + ` once to log in, then retry"
  },
  "launch": {
    "modelFlag": "--model",
    "resumeTemplate": ["--conversation", "{{sessionId}}"],
    "cwdMode": "process-dir"
  },
  "sessions": {
    "mode": "sqlite",
    "db": "~/.gemini/antigravity-cli/conversation_summaries.db",
    "table": "conversation_summaries",
    "columns": {
      "id": "conversation_id",
      "title": "title",
      "updated": "last_modified_time",
      "created": "last_user_input_time",
      "project": "workspace_uris",
      "parentid": "parent_conversation_id",
      "status": "status"
    }
  },
  "chat": {
    "tier": "declarative-cli",
    "dialect": "agy-stream-json",
    "protocol": "builtin-adapter",
    "capabilities": {
      "supportsStreaming": true,
      "supportsAbort": true,
      "supportsStartupModel": true,
      "supportsAskUser": false,
      "persistedTranscriptMode": "local-mirror",
      "protocolStability": "beta"
    },
    "staticModels": [
      {"id": "gemini-3.1-pro", "name": "Gemini 3.1 Pro"},
      {"id": "gemini-3.0-flash", "name": "Gemini 3.0 Flash"},
      {"id": "claude-sonnet-4", "name": "Claude Sonnet 4"}
    ]
  }
}`

const codexManifest = `{
  "schemaVersion": 1,
  "id": "codex",
  "version": "0.0.160",
  "origin": "builtin",
  "identity": {
    "label": "Codex",
    "cliBinary": "codex",
    "installHint": "Install Codex (npm i -g @openai/codex), log in, and retry"
  },
  "launch": {
    "modelFlag": "--model",
    "resumeTemplate": ["resume", "{{sessionId}}"],
    "cwdMode": "process-dir"
  },
  "chat": {
    "tier": "declarative-cli",
    "dialect": "codex-exec-jsonl",
    "protocol": "builtin-adapter",
    "capabilities": {
      "supportsStreaming": true,
      "supportsAbort": true,
      "supportsStartupModel": true,
      "supportsAskUser": false,
      "supportsImages": true,
      "persistedTranscriptMode": "native",
      "protocolStability": "beta"
    },
    "staticModels": [
      {"id": "gpt-5.5", "name": "GPT-5.5"},
      {"id": "gpt-5.4", "name": "GPT-5.4"},
      {"id": "gpt-5.4-mini", "name": "GPT-5.4 Mini"},
      {"id": "gpt-5.3-codex", "name": "GPT-5.3 Codex"},
      {"id": "gpt-5.2", "name": "GPT-5.2"}
    ]
  }
}`

const claudeManifest = `{
  "schemaVersion": 1,
  "id": "claude",
  "version": "0.0.160",
  "origin": "builtin",
  "identity": {
    "label": "Claude Code",
    "cliBinary": "claude",
    "installHint": "Install Claude Code (npm i -g @anthropic-ai/claude-code), log in, and retry"
  },
  "launch": {
    "modelFlag": "--model",
    "resumeTemplate": ["--resume", "{{sessionId}}"],
    "cwdMode": "process-dir"
  },
  "chat": {
    "tier": "declarative-cli",
    "dialect": "claude-stream-json",
    "protocol": "builtin-adapter",
    "capabilities": {
      "supportsStreaming": true,
      "supportsAbort": true,
      "supportsStartupModel": true,
      "supportsAskUser": false,
      "supportsImages": true,
      "persistedTranscriptMode": "native",
      "protocolStability": "beta"
    },
    "staticModels": [
      {"id": "claude-sonnet-4-5", "name": "Claude Sonnet 4.5"},
      {"id": "claude-opus-4-1", "name": "Claude Opus 4.1"},
      {"id": "claude-haiku-4-5", "name": "Claude Haiku 4.5"}
    ]
  }
}`

const opencodeManifest = `{
  "schemaVersion": 1,
  "id": "opencode",
  "version": "0.0.160",
  "origin": "builtin",
  "identity": {
    "label": "OpenCode",
    "cliBinary": "opencode",
    "installHint": "Install OpenCode (https://opencode.ai), log in, and retry"
  },
  "launch": {
    "modelFlag": "--model",
    "resumeTemplate": ["--session", "{{sessionId}}"],
    "cwdMode": "process-dir"
  },
  "chat": {
    "tier": "declarative-cli",
    "dialect": "opencode-json",
    "protocol": "builtin-adapter",
    "capabilities": {
      "supportsStreaming": true,
      "supportsAbort": true,
      "supportsStartupModel": true,
      "supportsAskUser": false,
      "persistedTranscriptMode": "native",
      "protocolStability": "beta"
    },
    "staticModels": [
      {"id": "anthropic/claude-sonnet-4-5", "name": "Claude Sonnet 4.5", "provider": "anthropic"},
      {"id": "openai/gpt-5.2", "name": "GPT-5.2", "provider": "openai"},
      {"id": "google/gemini-3.1-pro", "name": "Gemini 3.1 Pro", "provider": "google"}
    ]
  }
}`

const piManifest = `{
  "schemaVersion": 1,
  "id": "pi",
  "version": "0.0.160",
  "origin": "builtin",
  "identity": {
    "label": "Pi",
    "cliBinary": "pi",
    "installHint": "Install pi and log in, then retry"
  },
  "launch": {
    "defaultArgs": ["--mode", "rpc"],
    "modelFlag": "--model",
    "resumeTemplate": ["--session-id", "{{sessionId}}"],
    "cwdMode": "process-dir"
  },
  "chat": {
    "tier": "declarative-cli",
    "dialect": "pi-rpc",
    "protocol": "builtin-adapter",
    "capabilities": {
      "supportsStreaming": true,
      "supportsAbort": true,
      "supportsSetModel": true,
      "supportsSetThinking": true,
      "supportsAskUser": true,
      "supportsStartupModel": true,
      "supportsSlashCommands": true,
      "supportsImages": true,
      "supportsSteer": true,
      "supportsResume": true,
      "persistedTranscriptMode": "native",
      "protocolStability": "stable"
    }
  }
}`

// gemini has no GUI chat adapter yet: identity + launch only, which already
// puts it in the agent launcher catalog (design §4.3 rule 1).
const geminiManifest = `{
  "schemaVersion": 1,
  "id": "gemini",
  "version": "0.0.160",
  "origin": "builtin",
  "identity": {
    "label": "Gemini",
    "cliBinary": "gemini",
    "installHint": "Install the Gemini CLI (npm i -g @google/gemini-cli), log in, and retry"
  },
  "launch": {
    "modelFlag": "--model",
    "cwdMode": "process-dir"
  }
}`
