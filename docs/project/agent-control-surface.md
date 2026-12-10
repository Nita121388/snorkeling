# Agent Control Surface

## Purpose

Agents (pi, codex, claude-code, opencode) run inside Snorkeling blocks but cannot see
what the app knows about them. The Agent Control Surface is the supported, read-first
way for an agent to answer "what is running right now, whose is it, and what is the
state of its session card" without touching the app databases.

Full design: `design/plans/agent-control-surface.md`.
Task tree: `.trellis/tasks/11-01-agent-control-surface/`.

## Current scope (P0.0, read-only)

`pkg/agentcontrol` merges four sources of truth into one flat record list:

| Source | What it contributes |
|---|---|
| `agentstatus.Get(blockId)` | TUI agent live state: state / phase / tool / message / freshness / seq |
| `chat.Manager` | GUI chat sessions: state, lastUsed, provisional flag |
| `aisessions.Manager` | sessionKey, title, titleSource, note, tags, props, projectPath, hash |
| `wstore` block meta + `blockcontroller` | which blocks exist and whether a controller is running |

Nothing here writes: no DB write, no wps event, no frontend file.

## Commands

```
wsh session live [--include-idle] [--max-rows N] [--json]
wsh session get <sessionKey|sessionId|this> [--block <id>] [--json]
wsh session list [--source ..] [--query ..] [--tag ..] [--project ..] [--marked ..] [--limit N] [--json]
wsh session for-block [<blockid|this>] [--json]
wsh session info <sessionKey|sessionId> [--refresh] [--json]
wsh session users <sessionKey|sessionId> [--limit 20] [--before-seq N] [--refresh] [--json]
wsh session turns <sessionKey|sessionId> --limit 5 [--before-turn N] [--refresh] [--json]
wsh session turn <sessionKey|sessionId> --turn N --chars 2000 [--refresh] [--json]
```

## Progressive session reading (`info` / `users` / `turns` / `turn`)

Four layers over one session. Every layer is a **single-session point read** on the
SQLite message index (`pkg/aisessions/sqlite_read.go`) with a seq/turn cursor and a
hard upper bound — none of them loads the whole transcript, and none of them goes
through the List/scan budget path.

| Layer | Command | MCP tool | Returns | Bound |
|---|---|---|---|---|
| 0 | `session info` | `snorkeling_session_info` | messageCount / userMessageCount / bytes / lastMessageAt / verdict / stale | <1KB, no content |
| 1 | `session users` | `snorkeling_session_users` | user prompts (seq/at/text) | limit 20 (max 100), text 120 runes |
| 2 | `session turns` | `snorkeling_session_turns` | turn summaries (turn/seq/at/text/tools/chars/ms) | limit **required** 1-10 |
| 3 | `session turn` | `snorkeling_session_turn` | one turn's original messages | chars **required** ≤8000 |

- `verdict`: `small` = ≤150 messages and ≤2MB; `large` = >1200 messages or >20MB;
  everything else `medium`. It tells the caller which layer to start at.
- **Turn definition** matches the GUI pager (`computeTurnPages`): a turn is a run of
  consecutive user messages plus every non-user message until the next user-segment
  start. Turn numbers start at 1. Rows before the first user message are the preface
  and never occupy a turn number.
- **Cursors**: `nextBeforeSeq` / `nextBeforeTurn` with `hasMore`. Pages walk backwards
  (`beforeSeq` / `beforeTurn`); nothing already read is re-sent.
- **Gate (stateless)**: `turns` requires an explicit `limit` (1-10) and `turn` an
  explicit `chars` (1-8000). Missing or out-of-range values are `E_USAGE` with a
  "run `session info` first" hint. This is the hard guarantee that one call can never
  pull a whole session — RPC has no memory of a previous `info` call.
- **Staleness is reported, never hidden**: when the message index lags the session file
  (`ai_files` mtime/size/`message_indexed` mismatch) the response carries
  `stale: true` (and the page is empty) instead of old rows. Add `--refresh` to
  re-parse **just that session** (one file, no directory scan) and retry.
- `UserOutline` now reads the same index (`SELECT ... WHERE role='user' ORDER BY seq
  DESC LIMIT n` + `COUNT(*)`) instead of loading the session and filtering in memory;
  a stale index still falls back to the old full-load path so its output is unchanged.

`this` resolves through block meta `agent:sessionid`, then `agentstatus.SessionId`.
Outside an agent block it returns `E_NOT_FOUND` with a hint rather than a guess.

## Record shape

See the golden snapshot `pkg/agentcontrol/testdata/session_live.golden.json` — it is
the executable contract for field names, `null`-vs-omitted semantics and redaction.

Key semantics:

- `issue` / `chat` / `card` are always present; a missing source is `null`, never an
  omitted key, so an agent can distinguish "unknown" from "not applicable".
- `issue.freshness` is `stale` once `expiresAt <= now`. Stale rows are surfaced, not
  dropped: an agent needs to know the state *was* working and is now uncertain.
- Default output drops `idle` rows; `--include-idle` keeps everything.
- `card.hash` comes from `agentdata.HashSession`, so it is directly usable as the
  `expectedHash` precondition for a future `agent card set`.
- Degradation is per-row via `warnings`: `orphan-chat` (chat alive, block gone),
  `summary-unavailable`, `remote-summary-unavailable` (remote block: agentstatus
  arrives over wsh but the summary cannot be parsed on the app host).

## Scan budget contract

`pkg/agentcontrol` must not turn a session count into a scan count. The rule
(`.trellis/spec/snorkeling-docs/backend/aisessions-scan-contract.md`) is enforced by
`aisessions.Manager.ResolveSummaries`:

1. live-registry lookup (in-memory, free),
2. one SQLite open, one primary-key `GetSession` per unresolved identifier,
3. bounded-concurrency `Summary` only for what the index genuinely does not know.

Never call `Manager.Summary` in a loop over live sessions — each cache miss runs
`resolveSession` → `refreshAllSummaries` → a budgeted full scan.

## Concurrency limits

- `GetState` (GUI chat): 4 in flight, 1.5s each. Failure drops model/thinking/context
  fields only, never the row.
- Summary batch: 4 in flight, 2s each.

## Adding a surface

1. Add the DTO to `pkg/wshrpc/wshrpctypes.go` next to the existing `Session*` types.
2. Add a thin read-only handler in `pkg/wshrpc/wshserver/session_commands.go`.
3. Walk the CLI in `cmd/wsh/cmd/wshcmd-session.go`.
4. Run `node scripts/run-task.mjs generate` to refresh the wshclient + TS bindings.
5. Advertise the command in `pkg/agentcap` (`GuideText`, `ExternalAgentPrompt`) —
   an undiscoverable capability does not exist.
6. Extend `pkg/agentcontrol/testdata/session_live.golden.json` if the wire shape changed.

## Session card (P0.1, read/write)

```
wsh agent card get <sessionKey|sessionId|this> [--block <id>] [--json]
wsh agent card set <...> [--note <s>] [--title <s>] [--tags-set|--tags-add|--tags-remove <s>...]
                         [--prop key=type:value]... [--prop-scope session|agent|all] [--force]
                         [--dry-run | --yes --expected-hash <hash>]
```

There is no second write path. `agent card set` translates its flags into one
`agentdata.Patch` and calls `agentdata.ApplyPatch`, so it inherits validation,
dry-run, SQLite backup, `patch-audit.jsonl` and `expectedHash` preconditions.
Note+tags share one `session_note.update` operation (they are stored together and
must stay atomic); title and props get their own operations so each keeps its own
force and precondition semantics.

Write safety:

- Dry-run unless `--yes`. A real apply additionally requires `--expected-hash`
  (or `--expected-updated-at`) taken from a fresh `agent card get`; without it the
  call fails with `E_USAGE` before touching anything.
- `titleSource == "user"` is refused with `E_CONFLICT`; `--force` overwrites and
  lands as `titleSource = "ai"` (title contract: `user > ai`).
- A custom property whose `source == "user"` is skipped, reported in `skipped[]`;
  `--force` overwrites.
- **Property scope** (`--prop-scope`, default `session`): where the property
  *definition* becomes visible. `session` writes the value only (legacy
  behaviour, byte-identical); `agent` additionally upserts the definition into
  the `agent:propertyschema` config with `scope="agent:<provider>"` (e.g.
  `agent:pi`, derived from the target session); `all` upserts it with an empty
  scope (global template). Unknown scope values are rejected with `E_USAGE`
  instead of silently degrading. The schema write happens only after a
  successful real apply; `agent card get` returns the scope-filtered schema
  (`schema: key (type, scope=...)`) so callers can read definitions back.
- Built-in keys (`note`/`tags`/`starred`/`title_source`/`created_at`/`updated_at`)
  are refused outright — they are virtually mapped by the UI, never custom props.
- A stale hash (the user edited the card meanwhile) fails with `E_CONFLICT` and no
  partial write happens.

`hero` is always `null`: avatar/hero live only in frontend localStorage
(design §15 D3), so the backend cannot read or write them.

### Precondition semantics (important)

`ApplyPatch` validates every operation's precondition against the **pre-patch**
state, before applying anything. Per-operation re-validation inside
`applyOperation` would compare the caller's hash against state already mutated by
earlier operations of the same patch, which makes multi-operation patches
impossible to apply. Do not reintroduce it.

## Session annotate (`session annotate`, write)

```
wsh session annotate <sessionKey|sessionId|this>
    --anchor tail|<itemKey> --kind note|milestone|decision|question
    --title <s> --body <s> [--tags a,b] [--status draft|accepted] [--force]
    [--dry-run | --yes --expected-hash <card.hash>] [--ai-model <s>] [--json]
```

Writes one **AI draft annotation** onto a timeline node (`Message.ItemKey`).
This is the write side of the progressive read surface: an external agent reads
turns, then records a milestone/decision it found.

- **Source is always `ai`** (never accepted from the caller); status defaults to
  `draft`. `--status accepted` is refused with `E_USAGE` unless `--force` — a
  machine cannot accept its own annotation.
- **Anchor validation**: `--anchor tail` is the last anchorable message;
  `--anchor <itemKey>` must exist in the current anchor set. A hallucinated key
  fails with `E_NOT_FOUND` and writes nothing.
- **Replacement, not accumulation**: the same `(session_key, kind, anchor_key)`
  machine row is replaced in one transaction (`UpsertMachineAnnotation`), so the
  row count does not grow and `updated_at` changes. The frozen `CanReplace` rule
  still decides: a `source=user` row or an `source=ai` row with `user_edited=1`
  is refused with `E_CONFLICT` and is never overwritten — `--force` does not
  bypass that. Unrelated AI drafts are left alone (unlike
  `ReplaceReplaceableAnnotations`, which wipes every replaceable draft in the
  session).
- **Preconditions**: dry-run unless `--yes`; a real write requires
  `--expected-hash` from a fresh `wsh session get` (`card.hash`), compared
  against `agentdata.HashSession(summary)`. A stale hash is `E_CONFLICT`.
- Body is clamped at the storage limit (`AnnotationBodyMaxChars`).
- MCP: `snorkeling_session_annotate`, same arguments with `confirm` in place of
  `--yes`; `ScopeData`, `destructiveHint: true`.
- Budget: the CLI/MCP do not impose a quota; callers (e.g. a watch agent) should
  cap themselves at ~10 writes per shift and only annotate sessions whose phase
  clearly advanced.

## UI observe + navigate (P0.2)

```
wsh ui active [--json]                         # where am I vs where is the user
wsh ui state  [--window <id>] [--workspace <id>] [--json]
wsh block read <block|this> [--tail 80] [--max-bytes 65536] [--lastcommand] [--json]
wsh block open --view <term|web|preview|edit|agent>
               [--tab active|new|<tabid>|<tab-name>] [--workspace <id>]
               [--split right|down|left|up] [--replace <blockid>] [--join <blockid>]
               [--magnified] [--no-focus] [--wait] [--wait-ms N] [--dedupe]
               [--url <u>] [--file <path>] [--cwd <dir>] [--conn <conn>]
               [--meta key=value]... [--json]
wsh tab list     [--workspace <id>] [--json]
wsh tab create   [--workspace <id>] [--name <s>] [--activate] [--wait] [--json]
wsh tab activate <tabid> [--wait] [--json]
wsh block shot   <block|this> [--out <name>.png] [--max-bytes 8388608] [--json]
wsh block close  <block|this> [--force] [--wait] [--wait-ms N] [--json]
```

Nothing here writes user data: it observes, changes UI structure, and captures
pixels. Two writes need the `--force` override — closing a `preview/edit/aifilediff`
block (may hold unsaved state the backend cannot see) and closing a tab's last
block (would leave an empty tab). `block shot --out` only writes under
`<data-dir>/agent-shots/`; the shot of a non-active tab carries the
`tab-not-active` warning (the frontend rect may be stale).

`ui active` returns **two separate objects**, because the interesting case is that
they differ (`self` = the calling block, from `WAVETERM_BLOCKID`; `active` = the
window/workspace/activeTab/focusedBlock the user is actually looking at):

```json
{
  "version": 1,
  "self":   { "tabid": "tabB", "blockid": "blk7", "blocknum": 3 },
  "active": { "windowid": "win1", "workspaceid": "ws1", "tabid": "tabA",
              "tabname": "调研", "blockid": "blk2", "view": "term", "title": "claude" },
  "warnings": []
}
```

`ui state` is a backend-only snapshot (`windows` / `tabs` / `blocks`), where each
block carries `runtime` (`blockcontroller.GetBlockControllerRuntimeStatus`) and
`agent` (`agentstatus.Get`) plus **allowlisted** meta. No content, no `--live`
(that is P0.3).

`block read` dispatches by view and is always bounded:

| view | payload |
|---|---|
| `term` | `lines` (string, newline-joined), `totallines` |
| `preview` / `edit` | `file`, `content`, `isdir` |
| `web` | `url` |
| `agent` | `sessionid`, `sessionkey`, `title`, `agentstate` / `agentphase` |
| unknown | `error: "unsupported view"` (exit 0, still returns view) |

Degradation is a warning, never a failure: a missing frontend route yields
`lines: []` + `warning: term-route-unavailable`; a remote file yields
`warning: remote-file-unsupported`. Agents need to tell "nothing there" from
"could not read".

`block open` is an **orchestration layer**, not a second create path — it resolves
`--tab`, validates meta, optionally dedupes (`view` + `file`/`url`/`connection`
signature), then calls the existing `CreateBlockCommand`, so the frontend sees
exactly the same events as `wsh createblock`. `--split` targets the last block in
the tab; `--split`, `--replace` and `--join` are mutually exclusive.

`--wait` deliberately does **not** trust `tab.BlockIds` alone: the block row exists
as soon as the backend writes it, while the frontend may not have consumed the
layout action yet (measured: `BlockIds=4` with `leaforder=1`). It polls
`wcore.LayoutAppliedToFrontend` — pending-action queue drained **and** the block
present in `leaforder` — and reports one of three states:

| syncState | meaning |
|---|---|
| `db-only` | no `--wait`; the row is written, nothing about the frontend is claimed |
| `layout-queued` | `--wait` timed out: written, but the frontend has not applied it (adds `layout-not-applied`) |
| `layout-applied` | the frontend consumed the action and the block is in its leaf order |

Reporting `layout-applied` before the frontend catches up would make an agent
believe a block is on screen when it is not, so the queued state is a hard
requirement, not a nicety.

`wsh blocks list` and `wsh ui state` share `wcore.ListBlocksScoped` — the same walk
feeds both, so they cannot drift.

## Agent block launch + text delivery (P0.4)

```
wsh agent launch --profile <p> [--model <id|provider/id>] [--tab active|new|<tabid>|<tab-name>]
                 [--workspace <id>] [--split right|down|left|up] [--join <blockid>] [--cwd <dir>]
                 [--magnified] [--no-focus] [--wait] [--wait-ms N]
                 [--emoji <emoji>] [--send <text> | --send-stdin] [--json]
wsh agent send --block <id|this> [--text <s> | --stdin]
               [--no-submit] [--no-wait] [--wait-ms N] [--quiet-ms N]
               [--submit-delay-ms N] [--json]
```

Two halves of one capability:

| Half | Contract |
|---|---|
| create | catalog-constrained: `--profile` must exist in `agentcatalog` (`E_PROFILE_UNKNOWN`), `--model` must match `models[]` by exact `id` or `provider/id` (`E_MODEL_NOT_IN_CATALOG`). Failing validation creates **nothing**. The block is a normal term block + `agent:*` meta written through `CreateBlockCommand`, i.e. the same path the GUI "New Agent" flow uses. |
| deliver | one bracketed paste (`ESC[200~ … ESC[201~`) + a real `CR` through `blockcontroller.SendInput` — the single PTY write path. It does **not** go through the frontend pending-input chain, so the two paths cannot double-inject. |

Key semantics:

- **Visible block**: `--no-focus` / `--tab new` keep it in the background; they never hide it.
  The block is an ordinary Tab member and shows up in AISessions/Overview like any other.
- **No command injection**: callers cannot pass `cmd` / `cmd:env` / arbitrary meta. Command,
  args and env come from the catalog profile only.
- **Tab by name**: a `--tab` value that is neither `active`/`new` nor an existing tab id is
  matched against tab names case-insensitively (the same data `wsh tab list` reports; shared
  `resolveTabTarget`, so `block open` / `agent resume` get it too). Tab ids
  always win over names; duplicates resolve by preference (current workspace → its active tab
  → newest) and the agent launch result echoes a `tab-resolved-by-name` warning (+ ambiguous
  tab ids), so a name-based pick is visible. A miss is `E_NOT_FOUND` listing the available tab
  names.
- **Header icon**: `--emoji` must be one color emoji grapheme (shared
  `aisessions.NormalizeEmoji` validator; invalid = `E_INVALID_EMOJI` before anything is
  created). It is written to block meta `agent:emoji` right after creation and read back from
  the store; the result echoes the normalized value.
- **Inline tab join**: `--join <blockid>` (mutually exclusive with `--split`/`--replace`) puts the
  new block into the inline tab group that already holds `<blockid>`. The backend validates the
  target belongs to the resolved tab (`E_NOT_FOUND` otherwise) and queues a `mergeinlinetab`
  layout action; the frontend appends the new blockId to the target leaf and activates it, so the
  result matches a drag-to-center merge. Headless launch rejects `--join` (it never creates a block).
- **Model canonicalization**: when the catalog entry carries a provider, a bare model id is
  expanded to `provider/id` before the flag is built. pi refuses a bare id that is ambiguous
  across its authenticated providers (`Model "deepseek-v4.1-flash" is ambiguous across
  providers …`), and the catalog already knows the provider. Claude/Codex catalog entries carry
  no provider, so their bare model names are untouched.
- **Headless start**: a term block only has a PTY once its controller runs. `agent send` starts
  it (`blockcontroller.ResyncController`) when needed, so a block in a background tab can be
  addressed without the user ever looking at it.
- **Readiness is a backend fact**, not a frontend claim: the handler polls the block's
  `term` output file (`filestore.WFS.Stat`) until it stops growing for `--quiet-ms`
  (default 400ms), bounded by `--wait-ms` (default 30s). Timeout is `E_AGENT_NOT_READY`
  and the block is kept — retry with `wsh agent send`.
- **Submit matters**: paste without `CR` means the agent never receives the text (measured:
  text lands in the TUI input box and stays there). `--submit-delay-ms` (default 150ms)
  is the paste→enter gap; `--no-submit` is the explicit "fill the draft" mode.
- **Input-channel race**: `ShellController` reports `running` before its input channel exists,
  so the first write can fail with `no shell input chan`; the handler retries that one error
  for up to 3s instead of failing a freshly launched block.
- **Input sanitation**: C0 control characters and ESC are stripped (tab/newline kept), so an
  injected payload cannot smuggle terminal escape sequences; 64KB cap → `E_USAGE`.
- **Remote blocks** are refused (`E_UNSUPPORTED`) until the remote PTY route is verified.
- Scope: `launch` (between `data` and `destructive`) covers both `agentlaunch` and `agentsend`.
- MCP: `snorkeling_agent_create` (`emoji` sets the same `agent:emoji` header icon, `tab`
  accepts a tab name, `message` delivers text in the same call) and
  `snorkeling_agent_send`.

## Cross-surface acceptance script

The two P0 surfaces are only useful together: discover a live session, read its
state, then read/write its card — all with `wsh`, from inside a block.

```bash
# 1. discover
wsh session live --json | jq '.records | length'          # matches the UI's running agents
wsh session live --json | jq '.records[] | {provider, state: .issue.state, phase: .issue.phase, title}'

# 2. resolve the session of the block you are standing in
wsh session get this --json
wsh session for-block this --json

# 3. read the card + the hash you need to write it
wsh agent card get this --json                            # -> .hash

# 4. preview, then write
wsh agent card set this --note "整理完成" --tags-add 已整理 --dry-run
wsh agent card set this --note "整理完成" --tags-add 已整理 --yes --expected-hash <hash>

# 5. prove the write is auditable
wsh data backup list --format summary
tail -1 <userdata>/agent-data/audit/patch-audit.jsonl

# 6. prove user content is protected
wsh agent card set this --title "x" --yes --expected-hash <hash>              # user title -> E_CONFLICT
wsh agent card set this --title "x" --force --yes --expected-hash <hash>      # lands as ai
```
