// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentcap

import "strings"

const DataGuideCommand = "wsh data guide"

const guideText = `
Snorkeling Agent Data Guide

Purpose
- Use wsh data as the supported write path for Snorkeling AI session notes, session tags, and Common Text.
- Do not write directly to Snorkeling SQLite databases.
- Prefer dry-run reports and explicit user confirmation over implicit edits.

Agent Catalog
- wsh agent list --json  -> the agent catalog: profile name, label, cmd, modelflag,
  default model, and the configured model list.
- This is the single source of truth for which agents exist and which models each agent
  can run. It merges the built-in profiles with the user's agent:profiles settings.
- The scheduled-task editor consumes the same catalog, so a task and an agent block that
  name the same profile+model run identically.

Discovery
- This guidance is loaded on demand. It is not added to every AI chat or terminal agent by default.
- Start with: wsh data guide
- Get the patch JSON schema: wsh data schema
- Get copyable examples: wsh data examples
- Get a compact prompt for another AI/agent: wsh data prompt
- Import the compact prompt into the current Wave AI chat only when needed: wsh data import-ai

Workflow
1. Export current data:
   wsh data export --domain sessions --out sessions.json
   wsh data export --domain commontext --out commontext.json
   wsh data export --domain all --out snorkeling-data.json
2. Build a JSON patch with version 1 and an operations array.
3. Always preview first:
   wsh data apply --dry-run patch.json
   wsh data apply --dry-run patch.json --format summary
4. Apply only after explicit confirmation:
   wsh data apply patch.json --yes
   wsh data apply patch.json --yes --format summary

Supported Operations
- session_note.update: update a session note and/or tags.
- session_title.update: set a session title with titleSource="ai". Refused when the
  existing title is user-authored unless "force": true (title contract: user > ai).
- session_prop.update: set custom session properties (map of key -> {type, value}).
  Built-in keys (note/tags/starred/title_source/created_at/updated_at) are refused;
  values whose source is "user" are skipped unless "force": true.
- common_text.create: create a Common Text card through the human-approval gate. Use the CLI
  shortcut: wsh data create --title "..." --text "..." (or --text-file <path|-> for non-ASCII
  text on Windows). New cards start in pending-review state and are hidden until a human
  approves them in the Common Text UI; the patch surface cannot set or clear that flag.
- common_text.update: update Common Text title, text/content, and/or tags.
- tag.rename: rename a tag in sessions, common_text, or all.

Session Card Shortcut
- wsh agent card get <sessionKey|sessionId|this> --json   -> title/note/tags/props + hash
- wsh agent card set <...> --note ... --tags-add ... --dry-run
- wsh agent card set <...> --note ... --yes --expected-hash <hash>
- wsh agent card set <...> --title "..." --yes --expected-hash <hash>
- wsh agent card set <...> --title "..." --force --yes --expected-hash <hash>
- wsh agent card set <...> --prop 优先级=select:P1 --yes --expected-hash <hash>
- Writes are dry-run unless --yes; a real write requires --expected-hash. The CLI
  builds the same patch these operations describe, so backups/audit apply too.

Reading Live Agent Sessions (read-only)
- These commands never write. Use them to discover what is running before touching data.
- wsh session live --json                  -> every live session (agent TUI + GUI chat), merged from
  agentstatus, the GUI chat registry and the AI session index.
  Add --include-idle to keep idle rows; --max-rows N caps the list.
- wsh session get <sessionKey|sessionId|this> --json -> one row; 'this' resolves from the
  current block. The row carries card.hash, usable directly as a precondition below.
- wsh session list --source pi --limit 5 --json    -> indexed (not necessarily live) sessions.
- wsh session for-block [blockid|this] --json      -> block to session mapping.
- wsh session info <key|id> --json   -> size probe: messageCount/userMessageCount/bytes/
  lastMessageAt/verdict (small|medium|large)/stale. No content. Call this first.
- wsh session users <key|id> --limit 20 [--before-seq N] --json
                              -> one page of user prompts (120 chars each), newest first page,
                              page backwards with nextBeforeSeq until hasMore=false.
- wsh session turns <key|id> --limit 5 [--before-turn N] --json
                              -> one page of turn summaries (turn/seq/at/user text/tools/chars/ms).
                              --limit is REQUIRED (1-10). A turn = one user segment plus its replies.
- wsh session turn <key|id> --turn N --chars 2000 --json
                              -> that turn's original messages; --chars is REQUIRED (1-8000) and
                              the response reports truncated + totalChars.
- wsh session annotate <key|id|this> --anchor tail --kind milestone --title "..." --body "..." --json
                              -> WRITE one AI annotation draft onto the timeline. source is always ai,
                              status defaults to draft (accepted needs --force), and a real write needs
                              --yes --expected-hash <card.hash from 'session get'>. Repeating the same
                              (session, kind, anchor) replaces the previous machine annotation instead
                              of stacking another. A human-authored/edited annotation is E_CONFLICT and
                              is never overwritten (even with --force). A hallucinated --anchor is
                              E_NOT_FOUND and writes nothing. Keep it to <=10 writes per shift.
- Every read layer is a single-session point read. A stale message index is reported as
  stale=true (empty page) instead of silently answering from old rows; add --refresh to
  re-index just that session, then retry.
- Fields per row: provider, sessionId, sessionKey, title, titleSource, projectPath,
  issue (TUI live state: state/phase/tool/message/freshness), chat (GUI chat state/model/context),
  card (note/tags/props/hash), warnings.
- issue/message and issue/reason are credential-redacted. A missing source is reported as null,
  and degraded rows carry warnings such as orphan-chat / summary-unavailable /
  remote-summary-unavailable rather than disappearing.

Observing And Navigating The UI (read-only except structure changes)
- Nothing here writes user data; block open / tab create only change the UI structure.
- wsh ui active --json        -> two objects on purpose: self (the block you run in, from
  WAVETERM_BLOCKID) and active (the window/workspace/tab/block the user is actually looking at).
  When they differ, the user is somewhere else - check before acting on "the current block".
- wsh ui state --json         -> backend snapshot of windows/tabs/blocks with per-block runtime and
  agent state. Block meta is allowlisted (view/controller/connection/file/url/agent:*), never raw:
  cmd:env and credential-looking values are stripped.
- wsh block read <block|this> --tail 80 --json
                              -> bounded content, dispatched by view: lines (term), file+content
                              (preview/edit), url (web), session fields (agent). Unreadable is a
                              warning, not an error: term-route-unavailable / remote-file-unsupported.
                              content is capped by --max-bytes and reports truncated/bytes.
- wsh block open --view preview --file <path> --split right --wait --json
                              -> opens a block through the same path as the UI. --tab active|new|<id>,
                              --split right|down|left|up (mutually exclusive with --replace),
                              --dedupe returns an identical open block instead of a second one.
                              syncState tells you how far it got: db-only (written, nothing claimed),
                              layout-queued (wait timed out: written, the frontend has NOT applied it),
                              layout-applied (frontend consumed the action and the block is in its
                              layout leaf order). Do not treat layout-queued as "on screen".
- wsh block shot <block|this> --out <name>.png --json
                              -> captures one block as a PNG (width/height/bytes included).
                              Without --out the result is a data:image/png;base64 url capped by
                              --max-bytes (default 8 MiB); prefer --out so a big shot does not
                              flood the context. --out is a bare file name: the PNG is written
                              under <data-dir>/agent-shots and the path comes back (observe
                              scope must not write outside the app data dir). The block must be
                              in a rendered tab; if the route is unavailable, run
                              wsh tab activate <tabid> first. warnings[tab-not-active] means
                              the captured rect may be stale.
- wsh block key <block|this> <key1> [key2...] [--step-delay 80] [--wait-after 400] [--read-tail 40] --json
                              -> presses named keys in a term block and returns the post-write
                              screen (redacted) so you can verify the menu moved. Named keys only:
                              up down left right enter esc tab shift+tab space backspace ctrl+c
                              ctrl+d, plus single visible ASCII chars (2, y, n...). Raw escape
                              sequences are rejected (E_USAGE). Max 8 keys per call, 20 key
                              writes per 10s per block (E_RATE_LIMITED). Use wsh block read
                              first to see the menu, then press, then check the returned screen.
- wsh block close <block|this> [--force] [--wait] --json
                              -> closes one block through the same backend path the UI uses.
                              Refused without --force for preview/edit/aifilediff blocks (they
                              may hold unsaved state the backend cannot see) and for the last
                              block of a tab (it would leave an empty tab behind). syncState has
                              the same meaning as block open; only layout-applied means gone.
- wsh tab list|create|activate [--wait] --json -> tab management. --wait polls the backend
  Workspace.ActiveTabId, never a frontend claim.

Launching Agent Blocks And Sending Text
- wsh agent launch --profile pi --model deepseek/deepseek-v4-flash [--tab new|<tabid>] [--cwd <dir>]
  [--split right] [--no-focus] [--wait] --json
                              -> create a TUI agent block (a normal, visible block) from the agent
  catalog. Profile and model MUST come from 'wsh agent list --json'; there is no way to inject a raw
  command, args or env. --send "<text>" additionally delivers the text to the new TUI.
- wsh agent send --block <id|this> --text "<text>" [--no-submit] [--no-wait] --json
                              -> deliver text to an existing term/agent block: one bracketed paste
  (multi-line safe) plus a real Enter, after the TUI goes quiet. Paste without submit means the agent
  never receives the text. --text accepts newlines; use --stdin for larger payloads.
- The block is visible in its tab by default; --no-focus / a non-active tab keeps it in the
  background without hiding it.
- Errors: E_PROFILE_UNKNOWN / E_MODEL_NOT_IN_CATALOG (nothing is created), E_BLOCK_NOT_READY
  (no live pty), E_AGENT_NOT_READY (TUI never went quiet; the block stays, retry with agent send).
- Errors use stable codes: E_USAGE / E_NOT_FOUND / E_CONFLICT / E_FORBIDDEN / E_UNSUPPORTED /
  E_NO_ROUTE / E_TIMEOUT / E_INTERNAL. Branch on the code, not on the message.

Concurrency Safety
- Real session_note.update and common_text.update operations require expectedHash or expectedUpdatedAt from a fresh export.
- Dry-run may omit preconditions, but it will warn.
- tag.rename does not require per-record preconditions.

Tag Rules
- tags.set replaces tags; tags.set: [] explicitly clears tags.
- tags.add and tags.remove make incremental changes.
- Unknown operation fields and unknown tags fields are rejected.

Backups And Audit
- Real apply creates SQLite backups before writing.
- If a later operation fails, Snorkeling attempts a table-level restore from that apply's backups.
- Real apply writes an audit entry under agent-data/audit/patch-audit.jsonl.
- Use wsh data backup list and wsh data backup prune to inspect or prune patch backups.
`

const patchSchemaJSON = `
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://snorkeling.local/schemas/agent-data-patch-v1.json",
  "title": "Snorkeling Agent Data Patch",
  "type": "object",
  "additionalProperties": false,
  "required": ["version", "operations"],
  "properties": {
    "version": {
      "const": 1
    },
    "source": {
      "type": "string"
    },
    "operations": {
      "type": "array",
      "minItems": 1,
      "items": {
        "oneOf": [
          { "$ref": "#/$defs/sessionNoteUpdate" },
          { "$ref": "#/$defs/sessionTitleUpdate" },
          { "$ref": "#/$defs/sessionPropUpdate" },
          { "$ref": "#/$defs/commonTextUpdate" },
          { "$ref": "#/$defs/tagRename" }
        ]
      }
    }
  },
  "$defs": {
    "tags": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "set": {
          "type": "array",
          "items": { "type": "string" }
        },
        "add": {
          "type": "array",
          "items": { "type": "string" }
        },
        "remove": {
          "type": "array",
          "items": { "type": "string" }
        }
      }
    },
    "sessionNoteUpdate": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "sessionKey"],
      "properties": {
        "type": {
          "const": "session_note.update"
        },
        "sessionKey": {
          "type": "string"
        },
        "note": {
          "type": "string"
        },
        "tags": {
          "$ref": "#/$defs/tags"
        },
        "expectedHash": {
          "type": "string"
        },
        "expectedUpdatedAt": {
          "type": "integer"
        }
      }
    },
    "sessionTitleUpdate": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "sessionKey", "title"],
      "properties": {
        "type": {
          "const": "session_title.update"
        },
        "sessionKey": {
          "type": "string"
        },
        "title": {
          "type": "string"
        },
        "force": {
          "type": "boolean"
        },
        "expectedHash": {
          "type": "string"
        },
        "expectedUpdatedAt": {
          "type": "integer"
        }
      }
    },
    "propPatch": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "value"],
      "properties": {
        "type": {
          "enum": ["text", "number", "select", "multi_select", "status", "date", "checkbox", "url"]
        },
        "value": {},
        "name": {
          "type": "string"
        }
      }
    },
    "sessionPropUpdate": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "sessionKey", "props"],
      "properties": {
        "type": {
          "const": "session_prop.update"
        },
        "sessionKey": {
          "type": "string"
        },
        "props": {
          "type": "object",
          "minProperties": 1,
          "additionalProperties": { "$ref": "#/$defs/propPatch" }
        },
        "force": {
          "type": "boolean"
        },
        "expectedHash": {
          "type": "string"
        },
        "expectedUpdatedAt": {
          "type": "integer"
        }
      }
    },
    "commonTextUpdate": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "id"],
      "properties": {
        "type": {
          "const": "common_text.update"
        },
        "id": {
          "type": "string"
        },
        "title": {
          "type": "string"
        },
        "text": {
          "type": "string"
        },
        "content": {
          "type": "string"
        },
        "tags": {
          "$ref": "#/$defs/tags"
        },
        "expectedHash": {
          "type": "string"
        },
        "expectedUpdatedAt": {
          "type": "integer"
        }
      }
    },
    "tagRename": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "domain", "from", "to"],
      "properties": {
        "type": {
          "const": "tag.rename"
        },
        "domain": {
          "enum": ["session", "sessions", "common_text", "commontext", "all"]
        },
        "from": {
          "type": "string"
        },
        "to": {
          "type": "string"
        }
      }
    }
  }
}
`

const examplesText = `
Snorkeling Agent Data Patch Examples

Safety:
- Do not edit Snorkeling SQLite databases directly.
- Use these examples only with wsh data apply dry-run/apply.

Export data:

  wsh data export --domain sessions --out sessions.json
  wsh data export --domain commontext --out commontext.json
  wsh data export --domain all --out snorkeling-data.json

Update a session note and tags:

  {
    "version": 1,
    "source": "agent",
    "operations": [
      {
        "type": "session_note.update",
        "sessionKey": "codex:SESSION_ID:/path/to/session.jsonl",
        "note": "Reviewed and summarized.",
        "tags": { "add": ["reviewed"], "remove": ["todo"] },
        "expectedHash": "hash-from-export"
      }
    ]
  }

Update a Common Text item:

  {
    "version": 1,
    "source": "agent",
    "operations": [
      {
        "type": "common_text.update",
        "id": "88888888-8888-8888-8888-888888888888",
        "title": "Research prompt",
        "content": "New reusable prompt text.",
        "tags": { "set": ["prompt", "research"] },
        "expectedUpdatedAt": 1700000000000
      }
    ]
  }

Set a session title (refused when the title is user-authored; add "force": true):

  {
    "version": 1,
    "source": "agent",
    "operations": [
      {
        "type": "session_title.update",
        "sessionKey": "codex:SESSION_ID:/path/to/session.jsonl",
        "title": "ACS 设计",
        "expectedHash": "hash-from-export"
      }
    ]
  }

Set custom session properties (built-in keys are refused; user values need "force"):

  {
    "version": 1,
    "source": "agent",
    "operations": [
      {
        "type": "session_prop.update",
        "sessionKey": "codex:SESSION_ID:/path/to/session.jsonl",
        "props": {
          "priority": { "type": "select", "value": "P1" },
          "owner": { "type": "text", "value": "nita" }
        },
        "expectedHash": "hash-from-export"
      }
    ]
  }

Rename a tag everywhere:

  {
    "version": 1,
    "source": "agent",
    "operations": [
      {
        "type": "tag.rename",
        "domain": "all",
        "from": "todo",
        "to": "next"
      }
    ]
  }

Preview and apply:

  wsh data apply --dry-run patch.json --format summary
  wsh data apply patch.json --yes --format summary

Inspect backups:

  wsh data backup list --format summary
  wsh data backup prune --dry-run --format summary
`

const externalAgentPrompt = `
You are working with Snorkeling local data.

This guidance was loaded on demand for this task. Do not assume every task needs Snorkeling-specific context.

Rules:
- Do not edit Snorkeling SQLite databases directly.
- Use wsh data for AI session notes, session tags, and Common Text edits.
- Use wsh session live --json to discover which agent sessions are running right now.
- To see what a session is doing, probe it first with wsh session info --json, then read it
  layer by layer: wsh session users --limit 20, wsh session turns --limit 5, and
  wsh session turn --turn N --chars 2000. Never expect the whole transcript in one call.
- Use wsh ui active to learn where you are versus where the user is, and wsh block read
  to inspect a block instead of guessing.
- Use wsh block open / wsh tab create to navigate; check syncState (layout-queued means
  the frontend has not applied it yet).
- Use wsh block shot to capture a block as a PNG (pass --out <name>.png for big shots), and
  wsh block close to close a block; closing a preview/edit/aifilediff block or the last
  block of a tab needs --force.
- Use wsh agent card get for a session card, and wsh agent card set to write it;
  writes are dry-run unless --yes and require --expected-hash, and never overwrite
  a user-authored title/property without --force.
- Use wsh session annotate to write an AI draft (milestone/decision/question/note) onto
  a session timeline node. It is dry-run unless --yes, requires --expected-hash, defaults
  to status=draft, and never overwrites a human-authored or human-edited annotation.
- Export current data before creating a patch.
- Run a dry-run before any real apply.
- Apply only after explicit user confirmation.
- For update operations, use expectedHash or expectedUpdatedAt from a fresh export.

Start here:
  wsh data guide
  wsh data schema
  wsh data examples
  wsh session live --json
  wsh session get this --json
  wsh ui active --json
  wsh block read this --tail 20 --json
  wsh agent card get this --json

Recommended workflow:
  wsh data export --domain all --out snorkeling-data.json
  wsh data apply --dry-run patch.json --format summary
  wsh data apply patch.json --yes --format summary
`

func GuideText() string {
	return withTrailingNewline(guideText)
}

func SchemaText() string {
	return withTrailingNewline(patchSchemaJSON)
}

func ExamplesText() string {
	return withTrailingNewline(examplesText)
}

func ExternalAgentPrompt() string {
	return withTrailingNewline(externalAgentPrompt)
}

func withTrailingNewline(text string) string {
	return strings.TrimSpace(text) + "\n"
}
