@.kilocode/rules/rules.md

## 🔁 开发流程 = `loop/` 门链（与 AGENTS.md 同口径）

动手前先确认自己在队列里是哪一包；没有工作项就先建。

```bash
node loop/queue.mjs list / pending / run --id X --dry-run / prove --id X
```

门不清不许取件 · 判据必须有数字 · 白名单外不写 · 子 agent 不记台账。规则见 `loop/RUNBOOK.md`。


---

## Electron UI inspection

For actual Electron UI layout, style, hover/click, and modal overflow issues, inspect the running app through CDP instead of asking the user to open DevTools and report DOM details.

- Use `node scripts/inspect-electron-ui.mjs ...` from the repo root. The app must be running with a CDP port, usually `--remote-debugging-port=9222`.
- Use `http://127.0.0.1:9222/json/list` to verify targets when the script cannot find the app.
- The right vertical widget strip is called `WidgetsBar`, or the right Widgets bar.
- Do not use `opencli operate state` for this workflow; it controls OpenCLI's own automation browser and may return `about:blank`.

Useful commands:

```powershell
node scripts/inspect-electron-ui.mjs state
node scripts/inspect-electron-ui.mjs elements --limit 40
node scripts/inspect-electron-ui.mjs style "Common Text"
node scripts/inspect-electron-ui.mjs click 1796 296
node scripts/inspect-electron-ui.mjs screenshot
```

For style bugs, gather both visual and layout evidence: `getBoundingClientRect()`, `clientHeight`, `scrollHeight`, computed `display`, `flex`, `minHeight`, `height`, `maxHeight`, `overflow`, `overflowY`, element text, `aria-label`, `title`, classes, and coordinates.

### Launching isolated dev with a CDP port

`npm run dev` enters the isolated launcher, which eventually runs `npm run dev:electron` (`electron-vite dev`). `electron-vite` does **not** read `ELECTRON_EXTRA_LAUNCH_ARGS`, so setting that env var alone won't open `--remote-debugging-port=9222` on the launched Electron — the main process command line stays `electron.exe .` with no CDP switch. Two reliable ways to get CDP in dev:

1. **Predefined entry:** `npm run dev:cdp` uses profile `cdp` and starts searching from Vite port `51742` and CDP port `9222`.
2. **Custom instance:** `npm run dev -- --profile review --vite-port 51742 --cdp-port 9223`.
3. **Environment override:** set `SNORKELING_DEV_PROFILE`, `SNORKELING_VITE_PORT`, and/or `SNORKELING_CDP_PORT` before launching `npm run dev`.

The launcher probes Vite and CDP ports and advances to the next available number by default; `--strict-port` or `SNORKELING_STRICT_PORT=1` makes a collision fail. It prints the actual URLs and CDP check command. Vite still uses `strictPort: true` after probing so a race cannot silently move the renderer again. The main process consumes the actual `SNORKELING_CDP_PORT` and appends Electron's `remote-debugging-port` switch. Do not edit `emain/emain.ts` for routine CDP sessions.

To run dev detached from a background shell (so the Bash `&` exit doesn't kill the dev process tree), launch the Node entry with `Start-Process node -ArgumentList @('scripts/dev-isolated.mjs','--profile','cdp','--vite-port','51742','--cdp-port','9222') -WindowStyle Hidden`. Identify an instance by `CommandLine -like '*dev-isolated.mjs*--profile*cdp*'` or its `.runcfg\cdp` path before stopping the matching process tree.

After main rebuild, use the actual CDP port printed by the launcher (for example `curl.exe http://127.0.0.1:9222/json/version`). Two page targets are normal — pick the one titled `Wave Terminal - T<id>` (the real UI; the bare `Wave` target is a spare/empty window).

## `session.note` semantics — tags live *inside* the note string

In `frontend/app/view/aisessions/`, `session.note` is a **single freeform string that may contain `#tag` tokens inline** (e.g. `"#fix #snorkeling\nnext: hook"` or just `"#减熵"`). It is *not* a structured `{ body, tags }` object, and pure-tags notes are stored as the literal `"#tag1 #tag2"` string — non-empty even though there's no prose.

This means **`Boolean(session.note)` is not "has note content"**. To check whether a note has real prose (text beyond tags), use `stripSessionTagHashes(session.note).trim().length > 0` (helper in `session-tags.ts`). Tag extraction is `extractSessionTagsFromNote`, hash-stripping for display is `stripSessionTagHashes`. Treat any visual decoration that should mean "this session has a note" (e.g. the accent stripe on the row) as a *prose* check, not a *note field present* check — pure-tag notes will otherwise wrongly light up the decoration.

## Sinking implementation details (user-triggered)

When the user says something like *"记一笔" / "把这次细节沉淀一下" / "落到开发细节"* after a code change, sink a `devdoc` note into the Obsidian vault at `E:\File\NitaFile\Obsidians\Obsidian\My Projects\Snorkling\开发细节\<业务模块>\` — **do not ask for confirmation; just write it**. The full rule set (when to sink, business module list, frontmatter, six-section body, file naming, README indexing) lives in `开发细节/README.md` in that vault; read it before the first sink. Subdirectory names mirror the `方案/` subdirs (`UI布局与Block`, `Sessions与列表`, `Common Text`, `Agent状态与识别`, `Agent数据与标签`, `wsh安装与上传`, `架构与文档`, `竞品与生态调研`). Do **not** sink unless asked — this is user-triggered, not hook-driven.

## Skill Guides

This project uses a set of "skill" guides — focused how-to documents for common implementation tasks. When your task matches one of the descriptions below, **read the linked SKILL.md file before proceeding** and follow its instructions precisely.

| Skill        | File                                     | Description                                                                                                                                                                                                                                 |
| ------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| add-config   | `.kilocode/skills/add-config/SKILL.md`   | Guide for adding new configuration settings to Wave Terminal. Use when adding a new setting to the configuration system, implementing a new config key, or adding user-customizable settings.                                               |
| add-rpc      | `.kilocode/skills/add-rpc/SKILL.md`      | Guide for adding new RPC calls to Wave Terminal. Use when implementing new RPC commands, adding server-client communication methods, or extending the RPC interface with new functionality.                                                 |
| add-wshcmd   | `.kilocode/skills/add-wshcmd/SKILL.md`   | Guide for adding new wsh commands to Wave Terminal. Use when implementing new CLI commands, adding command-line functionality, or extending the wsh command interface.                                                                      |
| context-menu | `.kilocode/skills/context-menu/SKILL.md` | Guide for creating and displaying context menus in Wave Terminal. Use when implementing right-click menus, adding context menu items, creating submenus, or handling menu interactions with checkboxes and separators.                      |
| create-view  | `.kilocode/skills/create-view/SKILL.md`  | Guide for implementing a new view type in Wave Terminal. Use when creating a new view component, implementing the ViewModel interface, registering a new view type in BlockRegistry, or adding a new content type to display within blocks. |
| electron-api | `.kilocode/skills/electron-api/SKILL.md` | Guide for adding new Electron APIs to Wave Terminal. Use when implementing new frontend-to-electron communications via preload/IPC.                                                                                                         |
| waveenv      | `.kilocode/skills/waveenv/SKILL.md`      | Guide for creating WaveEnv narrowings in Wave Terminal. Use when writing a named subset type of WaveEnv for a component tree, documenting environmental dependencies, or enabling mock environments for preview/test server usage.          |
| wps-events   | `.kilocode/skills/wps-events/SKILL.md`   | Guide for working with Wave Terminal's WPS (Wave PubSub) event system. Use when implementing new event types, publishing events, subscribing to events, or adding asynchronous communication between components.                            |

<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **snorkeling** (67904 symbols, 191630 relationships, 1144 execution flows).

> Index stale? Run `node .gitnexus/run.cjs analyze --index-only` from the project root — it auto-selects an available runner. No `.gitnexus/run.cjs` yet? Bootstrap with `npx`, `bunx`, or `pnpm dlx` — e.g. `bunx gitnexus@latest analyze` (npm 11 npx crash; #1939).

## Always Do

- **MUST run impact before editing.** Use `impact({target: "symbolName", direction: "upstream"})` or `node .gitnexus/run.cjs impact "symbolName" --direction upstream --repo .`; report callers, processes, and risk. Never substitute grep for graph analysis.
- **MUST analyze graph changes before committing.** Use `detect_changes({scope: "all"})` (MCP) or `node .gitnexus/run.cjs detect-changes --scope all --repo .` (CLI fallback). `partial: true` or `truncated: true` is not a clean check — a zero means unseen, not unaffected; re-run it. For regression review: `detect_changes({scope: "compare", base_ref: "main"})` or `node .gitnexus/run.cjs detect-changes --scope compare --base-ref "main" --repo .`.
- MUST warn on HIGH/CRITICAL `risk` pre-edit; never use `riskSharedAxes` to waive a HIGH/CRITICAL `risk` warning. Compare File/symbol: MCP File omits axes; Graph-RAG expands File.
- **MUST treat `risk: UNKNOWN` as unresolved, not as low.** An empty caller set is not evidence the symbol is unused — it can also mean the callers are not resolvable by the index (plain-object property access, dynamic dispatch, cross-language calls). `impact` pairs `UNKNOWN` with a `riskNote` saying so. Confirm with a text search before treating the symbol as safe to change or delete; do not proceed on the strength of a zero.
- **MUST use `query({search_query: "concept"})` for concepts/flows, `context({name: "symbolName"})` for a named symbol, or `impact` for blast radius, on read-only callers, dependencies, imports, or execution flow.** Graph first; text search only for empty/`UNKNOWN`/literals.
- For security review, `explain({target: "fileOrSymbol"})` lists taint findings (source→sink flows; needs `analyze --pdg`).

## Never Do

- NEVER edit a function, class, or method before MCP/CLI impact analysis.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis, and never read `UNKNOWN` as an all-clear — it means the walk could not answer, which is the one verdict that requires confirming by other means.
- NEVER rename symbols with find-and-replace — use `rename` which understands the call graph.
- NEVER commit before MCP/CLI graph change analysis.

## Resources

| Resource | Use for |
| --- | --- |
| `gitnexus://repo/snorkeling/context` | Codebase overview, check index freshness |
| `gitnexus://repo/snorkeling/clusters` | All functional areas |
| `gitnexus://repo/snorkeling/processes` | All execution flows |
| `gitnexus://repo/snorkeling/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
| --- | --- |
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->
