# Command reference

<!-- Generated from pkg/agentguide. Do not edit by hand: run `node scripts/run-task.mjs generate`. -->

All commands accept `--json` and `--timeout <ms>`. Outside the app, add
`--token-file <path>` (or set `SNORKELING_AGENT_TOKEN_FILE`).

## Observe

### `wsh ui active`

Where the calling block is versus where the user is looking.

Flags: `--json`

- Returns two objects: self (you) and active (the user). They usually differ.
- Prefer this over `ui state` for polling: it is a few hundred bytes.

### `wsh ui state`

Backend snapshot of windows, tabs, blocks and their runtime state.

Flags: `--json`

- Large. Do not poll it; use `ui active`.

### `wsh block read`

Bounded content of one block, by view type.

Flags: `<block|this>`, `--tail N`, `--max-bytes N`, `--json`

- A missing source is null, not an absent key.
- Check payload.warning: term-route-unavailable and remote-file-unsupported mean the read degraded.
- truncated: true means you hit --max-bytes.
- To act on a TUI menu you see here, press named keys with `wsh block key <block> <key...>` (named keys only; raw escapes are rejected).

### `wsh session live`

Every running agent session (TUI and GUI chat).

Flags: `--include-idle`, `--max-rows N`, `--json`

- issue.freshness == "stale" means the state is old, not that it is running now.

### `wsh session get`

One session: live state plus card summary and hash.

Flags: `<key|id|this>`, `--json`

### `wsh session list`

Indexed sessions with filters.

Flags: `--source`, `--query`, `--tag`, `--project`, `--limit`, `--json`

### `wsh session for-block`

Which session a block is bound to.

Flags: `[<blockid|this>]`, `--json`

### `wsh session info`

Size probe for one session: counts, bytes, verdict (small|medium|large), stale. No content.

Flags: `<key|id>`, `--refresh`, `--json`

- Call this before users/turns/turn.
- stale: true means the message index is behind; re-run with --refresh.

### `wsh session users`

One page of user prompts (120 chars each), newest page first.

Flags: `<key|id>`, `--limit N (max 100)`, `--before-seq N`, `--refresh`, `--json`

- Page backwards with nextBeforeSeq until hasMore is false.

### `wsh session turns`

One page of turn summaries (turn/seq/at/user text/tools/chars/ms).

Flags: `<key|id>`, `--limit N (REQUIRED 1-10)`, `--before-turn N`, `--refresh`, `--json`

- A turn = one user segment plus its replies.
- Turn numbers start at 1 and exclude the preface.

### `wsh session turn`

One turn's original messages under a chars budget.

Flags: `<key|id>`, `--turn N`, `--chars N (REQUIRED 1-8000)`, `--refresh`, `--json`

- The response reports truncated and totalChars.

### `wsh tab list`

Tabs in a workspace, marking the active one.

Flags: `--workspace`, `--json`

### `wsh blocks list`

Blocks across workspaces, filterable down to one tab.

Flags: `--workspace`, `--window`, `--tab <tabid>`, `--view <type>`, `--json`

- The scoped answer to 'how many blocks are in this tab'; pair it with tab list for the tab id.
- Large. For polling use ui active; use ui state for the full snapshot.

### `wsh agent card get`

Title, note, tags and props of a session card, plus its hash.

Flags: `<key|id|this>`, `--json`

- The hash is required to write: pass it back as --expected-hash.

### `wsh hero list`

Every hero home base on this machine, from a directory scan.

Flags: `--json`

- Reads plain files; works even when the app is not running.

### `wsh hero get`

One hero identity card (hero.json) and its CHARTER.

Flags: `<id>`, `--json`

### `wsh hero memory inbox`

List pending / approved / dismissed long-term-memory proposals.

Flags: `<id>`, `--json`

- Old proposal blocks without a 状态 line are parsed as pending.

### `wsh hero sync status`

Rootdir git state: clean, branch, remote and unmerged paths.

Flags: `--json`

- A bare rootdir reports initialized=false; it is a valid state, not an error.

### `wsh agent run list|get|logs`

Inspect headless runs: list them, read one snapshot, or tail a run's event log by sequence number.

Flags: `<runId>`, `--source <p>`, `--state <s>`, `--all`, `--since-seq <n>`, `--limit <n>`, `--json`

- logs answers from the live session ring first and falls back to the JSONL file after eviction or close; events carry seq for resuming.
- A run stays listed (state closed) after teardown unless filtered; pass --all to include closed runs in list.

### `wsh block shot`

Capture one block as a PNG (width/height included); returns a data url or writes --out <file>.

Flags: `<block|this>`, `--out <name>.png`, `--max-bytes <n>`, `--json`

- The block must be in a rendered tab; if the route is unavailable, run tab activate first.
- The block rectangle comes from the layout model; a single-block tab carries one since 2026-12-07 (N-1207-block-shot-single-rect), so the old whole-container fallback is a safety net only.
- Prefer --out for big screenshots: a base64 data url floods the context. --out takes a bare file name; the PNG lands under <data-dir>/agent-shots and the path comes back in `path`.
- The command is observe-scope, so outfile cannot leave the agent-shots directory.

### `wsh tab shot`

Capture a whole tab (all blocks) as one PNG; returns a data url or writes --out <file>.

Flags: `<tabid|active>`, `--out <name>.png`, `--max-bytes <n>`, `--json`

- An empty argument and 'active' both mean the workspace's active tab.
- The tab must be rendered; if the route is unavailable, run tab activate first.
- A non-active tab can capture a stale rect: warnings[tab-not-active] means the pixels may be out of date.
- Prefer --out for big screenshots: a base64 data url floods the context. --out takes a bare file name; the PNG lands under <data-dir>/agent-shots and the path comes back in `path`.
- The command is observe-scope, so outfile cannot leave the agent-shots directory.
- A single-block tab shot is visually the same as that block's shot; use block shot when one block is all you need.

### `wsh hub sources`

List mounted federated Hub sources (CommonText, Hero Memory, project Markdown).

Flags: `--json`

### `wsh hub list`

Query federated Hub records across all mounted sources.

Flags: `--source <id>`, `--project <name>`, `--type <type>`, `--status <status>`, `--hero <id>`, `--pending`, `--query <text>`, `--json`

### `wsh session tail`

Read trailing messages directly from an active session's JSONL file in O(tail bytes).

Flags: `<sessionKey|sessionId>`, `--limit <n>`, `--bytes <n>`, `--json`

- Skips SQLite full-index rebuild so large active sessions never hit EC-TIME.

### `wsh agent run wait`

Block until a headless agent run finishes its current turn (no polling).

Flags: `<runId>`, `--timeout <duration>`, `--json`

### `wsh agent doctor`

Diagnose wsh token, socket discovery, scopes, RPC health, and local agent harnesses.

Flags: `--json`

- Prints actionable fix commands without exposing token secrets.

### `wsh hook status`

List the managed-hook footprint per provider: files, versions, managed entries, backup snapshots.

Flags: `--provider <codex|claude|opencode|pi|antigravity|all>`, `--json`

- Read-only: it answers exactly which host files Snorkeling wrote, and which can be reverted from a backup.
- opencode and pi are single plugin files; codex/claude/antigravity also merge entries into host hook configs.

### `wsh hook diff`

Dry-run unified diff of what an install (or uninstall) would change in host configs. Never writes.

Flags: `<provider>`, `--action install|uninstall`

- Computed in memory: the on-disk bytes are guaranteed unchanged.
- After a current install, `--action install` reports no changes.

### `wsh hook logs`

Read the live hook event ring (last 200 reports, probes, installs).

Flags: `--provider <p>`, `--errors-only`, `--limit <n>`

- In-memory ring only; it resets when the backend restarts.

### `wsh hook ping`

Run an installed hook script as a real probe (exit code, stdout/stderr, round-trip ms).

Flags: `<codex|claude|antigravity>`

- 5s timeout; SNORKELING_HOOK_PROBE=1 is injected and block identity is stripped, so a probe never reports status for a real block.
- opencode/pi are TypeScript plugins with no standalone executable; ping them is unsupported by design.


## Navigate

### `wsh block open`

Open a block: file, url, terminal, preview or agent view.

Flags: `--view <term|web|preview|edit|agent>`, `--tab active|new|<id>`, `--split right|down|left|up`, `--replace <blockid>`, `--join <blockid>`, `--dedupe`, `--magnified`, `--no-focus`, `--wait`, `--file`, `--url`, `--cwd`, `--conn`, `--meta k=v`, `--json`

- --split and --replace are mutually exclusive.
- --join is mutually exclusive with --split/--replace: the new block is appended to the inline tab group holding the target block and activated.
- syncState: db-only = written; layout-queued = written but NOT drawn yet; layout-applied = on screen.
- Never report a block as open on layout-queued.

### `wsh block close`

Close one block through the same backend path the UI uses (delete + queued layout remove).

Flags: `<block|this>`, `--force`, `--wait`, `--wait-ms <ms>`, `--json`

- Refused without --force for preview/edit/aifilediff blocks (they may hold unsaved state) and for the last block of a tab (it would leave an empty tab).
- syncState: db-only = deleted; layout-queued = deleted but the frontend has not dropped it yet; layout-applied = gone from the screen.
- Never report a block as closed on layout-queued.

### `wsh block refresh`

Bump a block's refresh marker so it re-reads its source (Files tree: index.md + .index/badges.js).

Flags: `[<block|this>]`, `--key K`, `--value V`, `--json`

- Use after rewriting a folder index document or badges script; the tree recomputes without user interaction.
- Folder index badges are off by default: wsh setmeta -b this preview:idxbadges=on enables them (index.md status table + .index/badges.js).
- Default marker is preview:idxrefresh. Writing meta only: no new RPC, no new event type.

### `wsh tab create`

Create a tab (optionally activate it).

Flags: `--name`, `--activate`, `--wait`, `--json`

### `wsh tab activate`

Switch to a tab and confirm the backend agrees.

Flags: `<tabid>`, `--wait`, `--json`


## Data

### `wsh agent card set`

Update a session card: title, note, tags, props.

Flags: `--note`, `--note-file <path|->`, `--title`, `--tags-add`, `--tags-set`, `--tags-remove`, `--prop k=type:v`, `--force`, `--dry-run`, `--yes`, `--expected-hash <h>`

- Dry-run unless --yes, and a real write needs --expected-hash from a fresh get.
- E_CONFLICT means someone else edited: re-read, do not pass --force.
- titleSource=user is refused without --force.
- Non-ASCII text (CJK, emoji): pass the note with --note-file <path|-> (or '-' for stdin), not --note — Windows argv re-encoding can corrupt it.

### `wsh session annotate`

Write one AI annotation draft onto a session timeline node (note/milestone/decision/question).

Flags: `<key|id|this>`, `--anchor tail|<itemKey>`, `--kind note|milestone|decision|question`, `--title`, `--body`, `--body-file <path|->`, `--tags a,b`, `--status draft|accepted`, `--force`, `--dry-run`, `--yes`, `--expected-hash <h>`, `--ai-model`, `--json`

- source is always ai and status defaults to draft; accepted needs --force, so a machine cannot accept its own annotation.
- Dry-run unless --yes; a real write needs --expected-hash from a fresh session get.
- A hallucinated --anchor is E_NOT_FOUND and writes nothing; --anchor tail picks the last anchorable message.
- Repeating the same (session, kind, anchor) replaces the previous machine annotation; the count does not grow.
- A human-authored or human-edited annotation is E_CONFLICT and is never overwritten, even with --force.
- At most ~10 writes per shift: only annotate sessions whose phase clearly advanced.
- Non-ASCII text (CJK, emoji): pass the body with --body-file <path|-> (or '-' for stdin), not --body — Windows argv re-encoding can corrupt it.

### `wsh hero create`

Propose a new hero home base (agents never scaffold directly).

Flags: `--name`, `--emoji`, `--role`, `--provider`, `--model`, `--from-session <key|this>`, `--agent-name`, `--charter-file`, `--memory-from-session`, `--dry-run`, `--yes`, `--json`

- With --from-session/--agent-name and no --yes this writes .index/proposals/<slug>.json, not a hero: a human must run `hero approve <slug> --yes`.
- Idempotent: an existing slug is reused; a pending identical proposal is read back.
- Quota: 2 proposals per agent session per UTC day; the 3rd fails with zero writes.

### `wsh hero memory add`

Append hero memory: journal directly, facts/lessons as inbox proposals.

Flags: `<id>`, `--section facts|lessons|journal`, `--text`, `--text-file <path|->`, `--from-session <key|this>`, `--agent-name`, `--yes`, `--json`

- journal needs --yes; facts/lessons always land in MEMORY/inbox.md and exit 1 — --yes does not override that.
- That exit 1 is BY DESIGN (a proposal was written, not an error): do not retry the same add in a loop — repeated calls create duplicate proposals.
- Never write facts.md/lessons.md/CHARTER.md directly; propose through inbox.md.
- Non-ASCII text (CJK, emoji): pass it with --text-file <path|-> (or '-' for stdin), not --text — Windows argv re-encoding can corrupt it.

### `wsh hero journal append`

Append one shift-journal line (timestamp + state + summary + source).

Flags: `<id>`, `--text`, `--text-file <path|->`, `--state working|blocked|done|stale`, `--from-session <key|this>`, `--agent-name`, `--yes`, `--json`

- Dry-run unless --yes; the journal is the last-active proxy for the 💤 dormant marker.
- Non-ASCII text (CJK, emoji): pass it with --text-file <path|-> (or '-' for stdin), not --text — Windows argv re-encoding can corrupt it.

### `wsh hero memory approve`

Human gate: append a pending proposal to facts/lessons/CHARTER and audit it in the journal.

Flags: `<id>`, `<stamp>`, `--yes`, `--json`

- --yes is mandatory: agents may propose, never approve.
- Idempotent: approving twice never duplicates the fact.
- hero memory reject keeps the proposal marked dismissed for audit.

### `wsh hero distill`

De-duplicate facts/lessons, refresh the ≤5-entry TL;DR, and back up for --undo.

Flags: `<id>`, `--threshold`, `--dry-run`, `--yes`, `--undo`, `--json`

- Below the threshold with no duplicates it is a byte-for-byte no-op.
- --undo restores the exact previous bytes from MEMORY/archive/.distill-backup-*.json.

### `wsh hero sync init`

Initialize the rootdir git repo with the §3.2 .gitignore and an initial archive commit.

Flags: `--json`

- Only the first init commits; later calls never commit in-flight user edits.

### `wsh hero sync rebuild`

After a clone, rebuild HEROES.md and generated provider contracts.

Flags: `--json`

- Writes only GENERATED files; CHARTER / MEMORY / hero.json are never touched.

### `wsh hero sync pull|push`

git pull / git push the rootdir repo (remote must be configured by a human).

Flags: `--json`

- A missing remote surfaces git's own error; it is never swallowed.
- work/, *.local.json, agents/, AGENTS.md and .index/ are ignored and never leave the machine.

### `wsh hero approve`

Approve a pending hero proposal and scaffold it.

Flags: `<slug>`, `--yes`, `--json`

- --yes is mandatory: approval is a human decision.
- createdBy keeps the agent identity; approvedBy records the human.

### `wsh hub act`

Preview (dry-run) or execute a writeback action on a Hub record.

Flags: `<recordId>`, `<actionKey>`, `--hero <id>`, `--edit <text>`, `--hash <sha>`, `--rev <n>`, `--actor <name>`, `--yes`, `--json`

- Dry-run by default: pass --yes to write back to external files or Hero inbox.
- Human-gate actions (accept_g7/authorize/decide/approve) are in-app only: an agent token confirming them is refused.

### `wsh hub propose-mount`

Propose mounting a new external project Markdown source into Hub (requires human approval).

Flags: `--id <id>`, `--path <file>`, `--project <name>`, `--name <label>`, `--kind project-inbox`, `--hero <id>`, `--actor <name>`, `--reason <text>`, `--json`

- Never edits settings.json directly: queues a schema_mount card for human approval.


## Inside the app only

### `wsh auth grant`

Mint a short-lived scoped token for a process outside the app.

Flags: `--name`, `--scope observe,navigate,data,launch`, `--ttl 30m`, `--out <file>`

- Run inside a Snorkeling block: the app embeds your socket, so the token can only point back here.
- The file is written 0600 and the token is never printed.
- Default TTL 30m, maximum 24h. destructive is never granted.

### `wsh auth list`

List granted tokens (never the token itself).

Flags: `--all`, `--json`

### `wsh auth revoke`

Revoke by name, jti prefix, or everything.

Flags: `--name`, `--jti`, `--all`

- Takes effect on the token's next call.

### `wsh mcp serve`

Serve the surface as MCP tools over stdio.

Flags: `--stdio`, `--token-file <file>`

- stdio only: no listener is opened.

### `wsh agent install-skill`

Install the bundled skill into local agent directories.

Flags: `--root <dir>`, `--dry-run`, `--json`

### `wsh agent mcp-config`

Print the MCP server entry for a host.

Flags: `--host claude|cursor|codex`, `--out <file>`

- The token goes in env, never in args.

## Errors

Stable codes; branch on them.

| Code | Meaning |
|---|---|
| `E_CONFLICT` | someone else changed it; re-read |
| `E_FORBIDDEN` | scope too low, rate limited (60/min per token), or the command is not part of the agent surface |
| `E_INTERNAL` | bug; report it |
| `E_NOT_FOUND` | no such block / session / token |
| `E_NO_ROUTE` | no backend route; usually not inside the app |
| `E_TIMEOUT` | the app did not answer in time |
| `E_UNAUTHORIZED` | token revoked or expired; ask for a new one |
| `E_UNSUPPORTED` | this view cannot do that |
| `E_USAGE` | bad arguments |
