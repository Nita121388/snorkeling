// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentguide is the single source of truth for the external control
// surface: which commands exist, which scope each one needs, and what each is
// for.
//
// Two renderings come out of the same table — `wsh agent guide` (terminal /
// JSON) and the skill document shipped to agents. If they were written by hand
// in two places they would drift the first time a flag changed, and the agent
// reading the skill would call a command that no longer exists. The test in
// pkg/agentskill fails when the shipped skill stops matching this table.
package agentguide

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
)

// Version tracks the shape of this guide, not the app version.
const Version = 1

// Command describes one control-surface command.
type Command struct {
	// Cmd is the CLI invocation without the leading "wsh".
	Cmd string `json:"cmd"`
	// Scope is the minimum scope that permits it (observe < navigate < data).
	Scope string `json:"scope"`
	// Summary is one line, imperative, describing what it answers or does.
	Summary string `json:"summary"`
	// Flags are the flags that matter for agents (not exhaustive help output).
	Flags []string `json:"flags,omitempty"`
	// Notes carries the honest caveats (what a result does NOT mean).
	Notes []string `json:"notes,omitempty"`
}

// Commands is the authoritative list, in teaching order: observe first, then
// navigate, then data, then administration.
func Commands() []Command {
	return []Command{
		{
			Cmd:     "ui active",
			Scope:   "observe",
			Summary: "Where the calling block is versus where the user is looking.",
			Flags:   []string{"--json"},
			Notes: []string{
				"Returns two objects: self (you) and active (the user). They usually differ.",
				"Prefer this over `ui state` for polling: it is a few hundred bytes.",
			},
		},
		{
			Cmd:     "ui state",
			Scope:   "observe",
			Summary: "Backend snapshot of windows, tabs, blocks and their runtime state.",
			Flags:   []string{"--json"},
			Notes:   []string{"Large. Do not poll it; use `ui active`."},
		},
		{
			Cmd:     "block read",
			Scope:   "observe",
			Summary: "Bounded content of one block, by view type.",
			Flags:   []string{"<block|this>", "--tail N", "--max-bytes N", "--json"},
			Notes: []string{
				"A missing source is null, not an absent key.",
				"Check payload.warning: term-route-unavailable and remote-file-unsupported mean the read degraded.",
				"truncated: true means you hit --max-bytes.",
				"To act on a TUI menu you see here, press named keys with `wsh block key <block> <key...>` (named keys only; raw escapes are rejected).",
			},
		},
		{
			Cmd:     "session live",
			Scope:   "observe",
			Summary: "Every running agent session (TUI and GUI chat).",
			Flags:   []string{"--include-idle", "--max-rows N", "--json"},
			Notes:   []string{"issue.freshness == \"stale\" means the state is old, not that it is running now."},
		},
		{
			Cmd:     "session get",
			Scope:   "observe",
			Summary: "One session: live state plus card summary and hash.",
			Flags:   []string{"<key|id|this>", "--json"},
		},
		{
			Cmd:     "session list",
			Scope:   "observe",
			Summary: "Indexed sessions with filters.",
			Flags:   []string{"--source", "--query", "--tag", "--project", "--limit", "--json"},
		},
		{
			Cmd:     "session for-block",
			Scope:   "observe",
			Summary: "Which session a block is bound to.",
			Flags:   []string{"[<blockid|this>]", "--json"},
		},
		{
			Cmd:     "session info",
			Scope:   "observe",
			Summary: "Size probe for one session: counts, bytes, verdict (small|medium|large), stale. No content.",
			Flags:   []string{"<key|id>", "--refresh", "--json"},
			Notes:   []string{"Call this before users/turns/turn.", "stale: true means the message index is behind; re-run with --refresh."},
		},
		{
			Cmd:     "session users",
			Scope:   "observe",
			Summary: "One page of user prompts (120 chars each), newest page first.",
			Flags:   []string{"<key|id>", "--limit N (max 100)", "--before-seq N", "--refresh", "--json"},
			Notes:   []string{"Page backwards with nextBeforeSeq until hasMore is false."},
		},
		{
			Cmd:     "session turns",
			Scope:   "observe",
			Summary: "One page of turn summaries (turn/seq/at/user text/tools/chars/ms).",
			Flags:   []string{"<key|id>", "--limit N (REQUIRED 1-10)", "--before-turn N", "--refresh", "--json"},
			Notes:   []string{"A turn = one user segment plus its replies.", "Turn numbers start at 1 and exclude the preface."},
		},
		{
			Cmd:     "session turn",
			Scope:   "observe",
			Summary: "One turn's original messages under a chars budget.",
			Flags:   []string{"<key|id>", "--turn N", "--chars N (REQUIRED 1-8000)", "--refresh", "--json"},
			Notes:   []string{"The response reports truncated and totalChars."},
		},
		{
			Cmd:     "tab list",
			Scope:   "observe",
			Summary: "Tabs in a workspace, marking the active one.",
			Flags:   []string{"--workspace", "--json"},
		},
		{
			Cmd:     "blocks list",
			Scope:   "observe",
			Summary: "Blocks across workspaces, filterable down to one tab.",
			Flags:   []string{"--workspace", "--window", "--tab <tabid>", "--view <type>", "--json"},
			Notes: []string{
				"The scoped answer to 'how many blocks are in this tab'; pair it with tab list for the tab id.",
				"Large. For polling use ui active; use ui state for the full snapshot.",
			},
		},
		{
			Cmd:     "agent card get",
			Scope:   "observe",
			Summary: "Title, note, tags and props of a session card, plus its hash.",
			Flags:   []string{"<key|id|this>", "--json"},
			Notes:   []string{"The hash is required to write: pass it back as --expected-hash."},
		},
		{
			Cmd:     "hero list",
			Scope:   "observe",
			Summary: "Every hero home base on this machine, from a directory scan.",
			Flags:   []string{"--json"},
			Notes:   []string{"Reads plain files; works even when the app is not running."},
		},
		{
			Cmd:     "hero get",
			Scope:   "observe",
			Summary: "One hero identity card (hero.json) and its CHARTER.",
			Flags:   []string{"<id>", "--json"},
		},
		{
			Cmd:     "hero memory inbox",
			Scope:   "observe",
			Summary: "List pending / approved / dismissed long-term-memory proposals.",
			Flags:   []string{"<id>", "--json"},
			Notes:   []string{"Old proposal blocks without a 状态 line are parsed as pending."},
		},
		{
			Cmd:     "hero sync status",
			Scope:   "observe",
			Summary: "Rootdir git state: clean, branch, remote and unmerged paths.",
			Flags:   []string{"--json"},
			Notes:   []string{"A bare rootdir reports initialized=false; it is a valid state, not an error."},
		},
		{
			Cmd:     "session watch",
			Scope:   "launch",
			Summary: "Subscribe to session events; wake-ups are injected into your block as one message per batch.",
			Flags:   []string{"--events state,block-closed,session-created", "--session <key|id|this>", "--lease 30m", "--include-self", "--list", "--cancel <id>", "--renew <id>", "--json"},
			Notes: []string{
				"Default skips events produced by your own notify block: subscribing to all state must not be woken by your own working→idle edge (that loop would only be braked by the 5/min limiter). Pass --include-self when you really want your own edges.",
				"Wake-up lines are machine-parseable: [sessionwatch wid=<id> eid=<n>] state <session> from→to provider=<p> \"title\". Dedupe by eid: delivery is at-least-once.",
				"Events carry sessionKey/sessionId/blockId/provider/title only — no note bodies, no terminal content; payloads are redacted.",
				"State events are the same canonical merge `session live` uses and are debounced per session (5s, latest edge wins); →blocked/error/rate-limited edges skip the debounce.",
				"The subscription is anchored to your block: closing it cancels the watch. A lease (default 30m) recycles abandoned watches; each delivery renews it. Nothing is persisted across app restarts — re-subscribe with the same args and you get the same watch id.",
				"On any doubt (or after a gap line), reconcile with `session live` — wake-ups are hints, not state.",
				"--cancel <id> means no FUTURE deliveries: a wake-up already queued in flight can still arrive afterward. Treat that late line as a normal event and do not re-cancel / assume cancel failed.",
			},
		},
		{
			Cmd:     "agent run start",
			Scope:   "launch",
			Summary: "Start one headless background agent run — no TUI block, no view; the agent keeps working after your command returns.",
			Flags:   []string{"--profile <p>", "--model <m>", "--cwd <dir>", "--session <id>", "--prompt <text>|--stdin", "--prompt-file <path|->", "--timeout <dur>", "--wait", "--json"},
			Notes: []string{
				"Returns immediately with runId/state/logPath. --wait blocks until the first turn leaves the active states (idle/aborted/error/closed).",
				"Every event streams into a per-run JSONL log (~/.snorkeling/agent-runs/<runId>.jsonl) and the run shows in `session live` as a headless row.",
				"Completion wake-ups ride `session watch --events state`: the run reports working→idle/error under pseudo block id run:<runId>.",
				"Concurrent headless runs are capped (default 6); a run whose session stays in a project dir keeps one subprocess per session file.",
				"Non-ASCII text (CJK, emoji): pass it with --prompt-file <path|-> (or '-' for stdin), not --prompt — Windows argv re-encoding can corrupt it.",
			},
		},
		{
			Cmd:     "agent run list|get|logs",
			Scope:   "observe",
			Summary: "Inspect headless runs: list them, read one snapshot, or tail a run's event log by sequence number.",
			Flags:   []string{"<runId>", "--source <p>", "--state <s>", "--all", "--since-seq <n>", "--limit <n>", "--json"},
			Notes: []string{
				"logs answers from the live session ring first and falls back to the JSONL file after eviction or close; events carry seq for resuming.",
				"A run stays listed (state closed) after teardown unless filtered; pass --all to include closed runs in list.",
			},
		},
		{
			Cmd:     "agent run send|abort|close",
			Scope:   "launch",
			Summary: "Continue or stop a headless run: send another message (steer/follow-up), abort the current turn, or close the subprocess.",
			Flags:   []string{"<runId>", "--text <text>|--stdin", "--text-file <path|->", "--steer", "--follow-up", "--wait", "--json"},
			Notes: []string{
				"send without --steer/--follow-up while a turn is running fails with E_BUSY; abort only interrupts the current turn, close tears the whole run down.",
				"Resuming the same session as a TUI block auto-closes the headless run first (one writer per session file).",
				"Non-ASCII text (CJK, emoji): pass it with --text-file <path|-> (or '-' for stdin), not --text — Windows argv re-encoding can corrupt it.",
			},
		},
		{
			Cmd:     "block key",
			Scope:   "launch",
			Summary: "Press named keys in a term block (TUI menu navigation) and return the post-write redacted screen.",
			Flags:   []string{"<block|this>", "<key1> [key2...]", "--step-delay <ms>", "--wait-after <ms>", "--read-tail <n>", "--json"},
			Notes: []string{
				"Named keys only: up down left right enter esc tab shift+tab space backspace ctrl+c ctrl+d, plus one visible ASCII letter/digit (menu numbers, y/n). Raw escape sequences are rejected with E_USAGE.",
				"Up to 8 keys per call, at most 20 key writes per 10s per block (E_RATE_LIMITED).",
				"The result carries the post-write screen (default last 40 lines, redacted) + contenthash: read first, press, then verify the menu moved.",
				"Use it for TUI menus the text channel (agent send) cannot address; do not use it to inject prompts or control sequences.",
			},
		},
		{
			Cmd:     "block open",
			Scope:   "navigate",
			Summary: "Open a block: file, url, terminal, preview or agent view.",
			Flags: []string{
				"--view <term|web|preview|edit|agent>", "--tab active|new|<id>",
				"--split right|down|left|up", "--replace <blockid>", "--join <blockid>", "--dedupe",
				"--magnified", "--no-focus", "--wait", "--file", "--url", "--cwd", "--conn", "--meta k=v", "--json",
			},
			Notes: []string{
				"--split and --replace are mutually exclusive.",
				"--join is mutually exclusive with --split/--replace: the new block is appended to the inline tab group holding the target block and activated.",
				"syncState: db-only = written; layout-queued = written but NOT drawn yet; layout-applied = on screen.",
				"Never report a block as open on layout-queued.",
			},
		},
		{
			Cmd:     "block close",
			Scope:   "navigate",
			Summary: "Close one block through the same backend path the UI uses (delete + queued layout remove).",
			Flags:   []string{"<block|this>", "--force", "--wait", "--wait-ms <ms>", "--json"},
			Notes: []string{
				"Refused without --force for preview/edit/aifilediff blocks (they may hold unsaved state) and for the last block of a tab (it would leave an empty tab).",
				"syncState: db-only = deleted; layout-queued = deleted but the frontend has not dropped it yet; layout-applied = gone from the screen.",
				"Never report a block as closed on layout-queued.",
			},
		},
		{
			Cmd:     "block shot",
			Scope:   "observe",
			Summary: "Capture one block as a PNG (width/height included); returns a data url or writes --out <file>.",
			Flags:   []string{"<block|this>", "--out <name>.png", "--max-bytes <n>", "--json"},
			Notes: []string{
				"The block must be in a rendered tab; if the route is unavailable, run tab activate first.",
				"The block rectangle comes from the layout model; a single-block tab carries one since 2026-12-07 (N-1207-block-shot-single-rect), so the old whole-container fallback is a safety net only.",
				"Prefer --out for big screenshots: a base64 data url floods the context. --out takes a bare file name; the PNG lands under <data-dir>/agent-shots and the path comes back in `path`.",
				"The command is observe-scope, so outfile cannot leave the agent-shots directory.",
			},
		},
		{
			Cmd:     "block refresh",
			Scope:   "navigate",
			Summary: "Bump a block's refresh marker so it re-reads its source (Files tree: index.md + .index/badges.js).",
			Flags:   []string{"[<block|this>]", "--key K", "--value V", "--json"},
			Notes: []string{
				"Use after rewriting a folder index document or badges script; the tree recomputes without user interaction.",
				"Folder index badges are off by default: wsh setmeta -b this preview:idxbadges=on enables them (index.md status table + .index/badges.js).",
				"Default marker is preview:idxrefresh. Writing meta only: no new RPC, no new event type.",
			},
		},
		{
			Cmd:     "tab shot",
			Scope:   "observe",
			Summary: "Capture a whole tab (all blocks) as one PNG; returns a data url or writes --out <file>.",
			Flags:   []string{"<tabid|active>", "--out <name>.png", "--max-bytes <n>", "--json"},
			Notes: []string{
				"An empty argument and 'active' both mean the workspace's active tab.",
				"The tab must be rendered; if the route is unavailable, run tab activate first.",
				"A non-active tab can capture a stale rect: warnings[tab-not-active] means the pixels may be out of date.",
				"Prefer --out for big screenshots: a base64 data url floods the context. --out takes a bare file name; the PNG lands under <data-dir>/agent-shots and the path comes back in `path`.",
				"The command is observe-scope, so outfile cannot leave the agent-shots directory.",
				"A single-block tab shot is visually the same as that block's shot; use block shot when one block is all you need.",
			},
		},
		{
			Cmd:     "tab create",
			Scope:   "navigate",
			Summary: "Create a tab (optionally activate it).",
			Flags:   []string{"--name", "--activate", "--wait", "--json"},
		},
		{
			Cmd:     "tab activate",
			Scope:   "navigate",
			Summary: "Switch to a tab and confirm the backend agrees.",
			Flags:   []string{"<tabid>", "--wait", "--json"},
		},
		{
			Cmd:     "agent card set",
			Scope:   "data",
			Summary: "Update a session card: title, note, tags, props.",
			Flags: []string{
				"--note", "--note-file <path|->", "--title", "--tags-add", "--tags-set", "--tags-remove",
				"--prop k=type:v", "--force", "--dry-run", "--yes", "--expected-hash <h>",
			},
			Notes: []string{
				"Dry-run unless --yes, and a real write needs --expected-hash from a fresh get.",
				"E_CONFLICT means someone else edited: re-read, do not pass --force.",
				"titleSource=user is refused without --force.",
				"Non-ASCII text (CJK, emoji): pass the note with --note-file <path|-> (or '-' for stdin), not --note — Windows argv re-encoding can corrupt it.",
			},
		},
		{
			Cmd:     "session annotate",
			Scope:   "data",
			Summary: "Write one AI annotation draft onto a session timeline node (note/milestone/decision/question).",
			Flags: []string{
				"<key|id|this>", "--anchor tail|<itemKey>", "--kind note|milestone|decision|question",
				"--title", "--body", "--body-file <path|->", "--tags a,b", "--status draft|accepted", "--force",
				"--dry-run", "--yes", "--expected-hash <h>", "--ai-model", "--json",
			},
			Notes: []string{
				"source is always ai and status defaults to draft; accepted needs --force, so a machine cannot accept its own annotation.",
				"Dry-run unless --yes; a real write needs --expected-hash from a fresh session get.",
				"A hallucinated --anchor is E_NOT_FOUND and writes nothing; --anchor tail picks the last anchorable message.",
				"Repeating the same (session, kind, anchor) replaces the previous machine annotation; the count does not grow.",
				"A human-authored or human-edited annotation is E_CONFLICT and is never overwritten, even with --force.",
				"At most ~10 writes per shift: only annotate sessions whose phase clearly advanced.",
				"Non-ASCII text (CJK, emoji): pass the body with --body-file <path|-> (or '-' for stdin), not --body — Windows argv re-encoding can corrupt it.",
			},
		},
		{
			Cmd:     "hero create",
			Scope:   "data",
			Summary: "Propose a new hero home base (agents never scaffold directly).",
			Flags: []string{
				"--name", "--emoji", "--role", "--provider", "--model",
				"--from-session <key|this>", "--agent-name", "--charter-file",
				"--memory-from-session", "--dry-run", "--yes", "--json",
			},
			Notes: []string{
				"With --from-session/--agent-name and no --yes this writes .index/proposals/<slug>.json, not a hero: a human must run `hero approve <slug> --yes`.",
				"Idempotent: an existing slug is reused; a pending identical proposal is read back.",
				"Quota: 2 proposals per agent session per UTC day; the 3rd fails with zero writes.",
			},
		},
		{
			Cmd:     "hero memory add",
			Scope:   "data",
			Summary: "Append hero memory: journal directly, facts/lessons as inbox proposals.",
			Flags:   []string{"<id>", "--section facts|lessons|journal", "--text", "--text-file <path|->", "--from-session <key|this>", "--agent-name", "--yes", "--json"},
			Notes: []string{
				"journal needs --yes; facts/lessons always land in MEMORY/inbox.md and exit 1 — --yes does not override that.",
				"That exit 1 is BY DESIGN (a proposal was written, not an error): do not retry the same add in a loop — repeated calls create duplicate proposals.",
				"Never write facts.md/lessons.md/CHARTER.md directly; propose through inbox.md.",
				"Non-ASCII text (CJK, emoji): pass it with --text-file <path|-> (or '-' for stdin), not --text — Windows argv re-encoding can corrupt it.",
			},
		},
		{
			Cmd:     "hero journal append",
			Scope:   "data",
			Summary: "Append one shift-journal line (timestamp + state + summary + source).",
			Flags:   []string{"<id>", "--text", "--text-file <path|->", "--state working|blocked|done|stale", "--from-session <key|this>", "--agent-name", "--yes", "--json"},
			Notes:   []string{"Dry-run unless --yes; the journal is the last-active proxy for the 💤 dormant marker.", "Non-ASCII text (CJK, emoji): pass it with --text-file <path|-> (or '-' for stdin), not --text — Windows argv re-encoding can corrupt it."},
		},
		{
			Cmd:     "hero memory approve",
			Scope:   "data",
			Summary: "Human gate: append a pending proposal to facts/lessons/CHARTER and audit it in the journal.",
			Flags:   []string{"<id>", "<stamp>", "--yes", "--json"},
			Notes:   []string{"--yes is mandatory: agents may propose, never approve.", "Idempotent: approving twice never duplicates the fact.", "hero memory reject keeps the proposal marked dismissed for audit."},
		},
		{
			Cmd:     "hero distill",
			Scope:   "data",
			Summary: "De-duplicate facts/lessons, refresh the ≤5-entry TL;DR, and back up for --undo.",
			Flags:   []string{"<id>", "--threshold", "--dry-run", "--yes", "--undo", "--json"},
			Notes:   []string{"Below the threshold with no duplicates it is a byte-for-byte no-op.", "--undo restores the exact previous bytes from MEMORY/archive/.distill-backup-*.json."},
		},
		{
			Cmd:     "hero sync init",
			Scope:   "data",
			Summary: "Initialize the rootdir git repo with the §3.2 .gitignore and an initial archive commit.",
			Flags:   []string{"--json"},
			Notes:   []string{"Only the first init commits; later calls never commit in-flight user edits."},
		},
		{
			Cmd:     "hero sync rebuild",
			Scope:   "data",
			Summary: "After a clone, rebuild HEROES.md and generated provider contracts.",
			Flags:   []string{"--json"},
			Notes:   []string{"Writes only GENERATED files; CHARTER / MEMORY / hero.json are never touched."},
		},
		{
			Cmd:     "hero sync pull|push",
			Scope:   "data",
			Summary: "git pull / git push the rootdir repo (remote must be configured by a human).",
			Flags:   []string{"--json"},
			Notes:   []string{"A missing remote surfaces git's own error; it is never swallowed.", "work/, *.local.json, agents/, AGENTS.md and .index/ are ignored and never leave the machine."},
		},
		{
			Cmd:     "hero approve",
			Scope:   "data",
			Summary: "Approve a pending hero proposal and scaffold it.",
			Flags:   []string{"<slug>", "--yes", "--json"},
			Notes: []string{
				"--yes is mandatory: approval is a human decision.",
				"createdBy keeps the agent identity; approvedBy records the human.",
			},
		},
		{
			Cmd:     "hub sources",
			Scope:   "observe",
			Summary: "List mounted federated Hub sources (CommonText, Hero Memory, project Markdown).",
			Flags:   []string{"--json"},
		},
		{
			Cmd:     "hub list",
			Scope:   "observe",
			Summary: "Query federated Hub records across all mounted sources.",
			Flags:   []string{"--source <id>", "--project <name>", "--type <type>", "--status <status>", "--hero <id>", "--pending", "--query <text>", "--json"},
		},
		{
			Cmd:     "hub act",
			Scope:   "data",
			Summary: "Preview (dry-run) or execute a writeback action on a Hub record.",
			Flags:   []string{"<recordId>", "<actionKey>", "--hero <id>", "--edit <text>", "--hash <sha>", "--rev <n>", "--actor <name>", "--yes", "--json"},
			Notes: []string{
				"Dry-run by default: pass --yes to write back to external files or Hero inbox.",
				"Human-gate actions (accept_g7/authorize/decide/approve) are in-app only: an agent token confirming them is refused.",
			},
		},
		{
			Cmd:     "hub propose-mount",
			Scope:   "data",
			Summary: "Propose mounting a new external project Markdown source into Hub (requires human approval).",
			Flags:   []string{"--id <id>", "--path <file>", "--project <name>", "--name <label>", "--kind project-inbox", "--hero <id>", "--actor <name>", "--reason <text>", "--json"},
			Notes: []string{
				"Never edits settings.json directly: queues a schema_mount card for human approval.",
			},
		},
		{
			Cmd:     "session tail",
			Scope:   "observe",
			Summary: "Read trailing messages directly from an active session's JSONL file in O(tail bytes).",
			Flags:   []string{"<sessionKey|sessionId>", "--limit <n>", "--bytes <n>", "--json"},
			Notes: []string{
				"Skips SQLite full-index rebuild so large active sessions never hit EC-TIME.",
			},
		},
		{
			Cmd:     "agent run wait",
			Scope:   "observe",
			Summary: "Block until a headless agent run finishes its current turn (no polling).",
			Flags:   []string{"<runId>", "--timeout <duration>", "--json"},
		},
		{
			Cmd:     "agent doctor",
			Scope:   "observe",
			Summary: "Diagnose wsh token, socket discovery, scopes, RPC health, and local agent harnesses.",
			Flags:   []string{"--json"},
			Notes: []string{
				"Prints actionable fix commands without exposing token secrets.",
			},
		},
		{
			Cmd:     "hook status",
			Scope:   "observe",
			Summary: "List the managed-hook footprint per provider: files, versions, managed entries, backup snapshots.",
			Flags:   []string{"--provider <codex|claude|opencode|pi|antigravity|all>", "--json"},
			Notes: []string{
				"Read-only: it answers exactly which host files Snorkeling wrote, and which can be reverted from a backup.",
				"opencode and pi are single plugin files; codex/claude/antigravity also merge entries into host hook configs.",
			},
		},
		{
			Cmd:     "hook diff",
			Scope:   "observe",
			Summary: "Dry-run unified diff of what an install (or uninstall) would change in host configs. Never writes.",
			Flags:   []string{"<provider>", "--action install|uninstall"},
			Notes: []string{
				"Computed in memory: the on-disk bytes are guaranteed unchanged.",
				"After a current install, `--action install` reports no changes.",
			},
		},
		{
			Cmd:     "hook logs",
			Scope:   "observe",
			Summary: "Read the live hook event ring (last 200 reports, probes, installs).",
			Flags:   []string{"--provider <p>", "--errors-only", "--limit <n>"},
			Notes:   []string{"In-memory ring only; it resets when the backend restarts."},
		},
		{
			Cmd:     "hook ping",
			Scope:   "observe",
			Summary: "Run an installed hook script as a real probe (exit code, stdout/stderr, round-trip ms).",
			Flags:   []string{"<codex|claude|antigravity>"},
			Notes: []string{
				"5s timeout; SNORKELING_HOOK_PROBE=1 is injected and block identity is stripped, so a probe never reports status for a real block.",
				"opencode/pi are TypeScript plugins with no standalone executable; ping them is unsupported by design.",
			},
		},
		{
			Cmd:     "hook install",
			Scope:   "destructive",
			Summary: "Backup host configs (timestamped), then install/upgrade one provider's status hooks.",
			Flags:   []string{"<provider|all>", "--yes"},
			Notes: []string{
				"Backups land in <WaveDataDir>/hook-backups/<provider>/<ts>-<filename> before anything is written.",
				"--yes is mandatory: it rewrites host agent configs (~/.codex, ~/.claude, ~/.gemini).",
			},
		},
		{
			Cmd:     "hook uninstall",
			Scope:   "destructive",
			Summary: "Remove one provider's managed hooks: precise strip by default, or restore the pre-install backups.",
			Flags:   []string{"<provider>", "--restore-backup", "--yes"},
			Notes: []string{
				"Precise mode removes only Snorkeling entries; the user's own hooks in the same file survive.",
				"--restore-backup puts the host config back byte for byte instead of stripping.",
			},
		},
		{
			Cmd:     "auth grant",
			Scope:   "in-app only",
			Summary: "Mint a short-lived scoped token for a process outside the app.",
			Flags:   []string{"--name", "--scope observe,navigate,data,launch", "--ttl 30m", "--out <file>"},
			Notes: []string{
				"Run inside a Snorkeling block: the app embeds your socket, so the token can only point back here.",
				"The file is written 0600 and the token is never printed.",
				"Default TTL 30m, maximum 24h. destructive is never granted.",
			},
		},
		{
			Cmd:     "auth list",
			Scope:   "in-app only",
			Summary: "List granted tokens (never the token itself).",
			Flags:   []string{"--all", "--json"},
		},
		{
			Cmd:     "auth revoke",
			Scope:   "in-app only",
			Summary: "Revoke by name, jti prefix, or everything.",
			Flags:   []string{"--name", "--jti", "--all"},
			Notes:   []string{"Takes effect on the token's next call."},
		},
		{
			Cmd:     "mcp serve",
			Scope:   "in-app only",
			Summary: "Serve the surface as MCP tools over stdio.",
			Flags:   []string{"--stdio", "--token-file <file>"},
			Notes:   []string{"stdio only: no listener is opened."},
		},
		{
			Cmd:     "agent install-skill",
			Scope:   "in-app only",
			Summary: "Install the bundled skill into local agent directories.",
			Flags:   []string{"--root <dir>", "--dry-run", "--json"},
		},
		{
			Cmd:     "agent mcp-config",
			Scope:   "in-app only",
			Summary: "Print the MCP server entry for a host.",
			Flags:   []string{"--host claude|cursor|codex", "--out <file>"},
			Notes:   []string{"The token goes in env, never in args."},
		},
	}
}

// Errors are the stable codes an agent should branch on.
func Errors() []struct{ Code, Meaning string } {
	return []struct{ Code, Meaning string }{
		{"E_USAGE", "bad arguments"},
		{"E_NOT_FOUND", "no such block / session / token"},
		{"E_CONFLICT", "someone else changed it; re-read"},
		{"E_FORBIDDEN", "scope too low, rate limited (60/min per token), or the command is not part of the agent surface"},
		{"E_UNSUPPORTED", "this view cannot do that"},
		{"E_NO_ROUTE", "no backend route; usually not inside the app"},
		{"E_TIMEOUT", "the app did not answer in time"},
		{"E_INTERNAL", "bug; report it"},
		{"E_UNAUTHORIZED", "token revoked or expired; ask for a new one"},
	}
}

// RedLines are the behaviours that must not happen. They are stated in the
// guide and in the skill from this one list.
func RedLines() []string {
	return []string{
		"Never write a token into a skill file, script, repo, or commit.",
		"Dangerous operations go dry-run → ask → apply.",
		"Do not poll. Prefer `ui active`; a token is rate limited to 60 calls/minute.",
		"If the token is missing, stop and ask. Never look for WAVETERM_AUTH_KEY.",
		"Assume the UI moved: read `ui active` first, and pass --expected-hash when writing.",
	}
}

// Guide is the machine-readable shape of `wsh agent guide --json`.
type Guide struct {
	Version  int                              `json:"version"`
	Commands []Command                        `json:"commands"`
	Errors   []struct{ Code, Meaning string } `json:"errors"`
	RedLines []string                         `json:"redlines"`
}

// JSON returns the machine-readable guide.
func JSON() (string, error) {
	g := Guide{Version: Version, Commands: Commands(), Errors: Errors(), RedLines: RedLines()}
	data, err := json.MarshalIndent(g, "", "  ")
	if err != nil {
		return "", err
	}
	return string(data) + "\n", nil
}

// Text returns the one-page human/agent-readable guide.
func Text() string {
	var b strings.Builder
	b.WriteString("Snorkeling control surface — what you can do from outside the app\n")
	b.WriteString("\n")
	b.WriteString("Outside the app there is no WAVETERM_JWT: get a scoped token first.\n")
	b.WriteString("  (inside a Snorkeling block) wsh auth grant --name <you> --scope observe --ttl 30m --out <file>\n")
	b.WriteString("  wsh --token-file <file> ui active --json\n")
	b.WriteString("\n")
	b.WriteString("Red lines\n")
	for i, line := range RedLines() {
		fmt.Fprintf(&b, "  %d. %s\n", i+1, line)
	}
	b.WriteString("\n")
	b.WriteString("Commands\n")
	for _, c := range Commands() {
		fmt.Fprintf(&b, "  wsh %-22s [%s]  %s\n", c.Cmd, c.Scope, c.Summary)
		for _, f := range c.Flags {
			fmt.Fprintf(&b, "      %s\n", f)
		}
		for _, n := range c.Notes {
			fmt.Fprintf(&b, "      ! %s\n", n)
		}
	}
	b.WriteString("\nErrors\n")
	for _, e := range Errors() {
		fmt.Fprintf(&b, "  %-15s %s\n", e.Code, e.Meaning)
	}
	return b.String()
}

// SkillMarkdown renders the command reference that ships inside the skill.
//
// The skill document is generated from this table, so an agent reading the skill
// and a human reading `wsh agent guide` cannot be told different things.
func SkillMarkdown() string {
	var b strings.Builder
	b.WriteString("# Command reference\n")
	b.WriteString("\n")
	b.WriteString("<!-- Generated from pkg/agentguide. Do not edit by hand: run `node scripts/run-task.mjs generate`. -->\n")
	b.WriteString("\n")
	b.WriteString("All commands accept `--json` and `--timeout <ms>`. Outside the app, add\n")
	b.WriteString("`--token-file <path>` (or set `SNORKELING_AGENT_TOKEN_FILE`).\n")

	// group by scope, keeping the teaching order inside each group
	groups := []struct{ scope, title string }{
		{"observe", "Observe"},
		{"navigate", "Navigate"},
		{"data", "Data"},
		{"in-app only", "Inside the app only"},
	}
	for _, g := range groups {
		var rows []Command
		for _, c := range Commands() {
			if c.Scope == g.scope {
				rows = append(rows, c)
			}
		}
		if len(rows) == 0 {
			continue
		}
		fmt.Fprintf(&b, "\n## %s\n\n", g.title)
		for _, c := range rows {
			fmt.Fprintf(&b, "### `wsh %s`\n\n", c.Cmd)
			fmt.Fprintf(&b, "%s\n\n", c.Summary)
			if len(c.Flags) > 0 {
				flags := make([]string, len(c.Flags))
				for i, f := range c.Flags {
					flags[i] = "`" + f + "`"
				}
				fmt.Fprintf(&b, "Flags: %s\n\n", strings.Join(flags, ", "))
			}
			for _, n := range c.Notes {
				fmt.Fprintf(&b, "- %s\n", n)
			}
			if len(c.Notes) > 0 {
				b.WriteString("\n")
			}
		}
	}

	b.WriteString("## Errors\n\n")
	b.WriteString("Stable codes; branch on them.\n\n")
	b.WriteString("| Code | Meaning |\n|---|---|\n")
	errs := Errors()
	sort.SliceStable(errs, func(i, j int) bool { return errs[i].Code < errs[j].Code })
	for _, e := range errs {
		fmt.Fprintf(&b, "| `%s` | %s |\n", e.Code, e.Meaning)
	}
	return b.String()
}
