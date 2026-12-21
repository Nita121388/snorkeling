> 状态：▲ 评审候选稿（未合入根目录 `README.md`）
> 镜像源：`README.md`
> 配套方案：[readme-redesign-2026-12-21.md](./readme-redesign-2026-12-21.md)
> 说明：正式合入根目录 `README.md` 时，移除此评审头即可；文中图片与文档路径均按仓库根目录编写。

---

<p align="center">
  <a href="https://github.com/Nita121388/snorkeling">
    <img alt="Snorkeling Logo" src="./assets/snorkeling-icon.svg" width="180">
  </a>
</p>

<h1 align="center">Snorkeling</h1>

<p align="center">
  <strong>The AI-Agent-Native Terminal Workbench.</strong><br/>
  Launch, monitor, orchestrate, and resume Codex, Claude Code, OpenCode, Pi, and Gemini — alongside files, Git/SVN diffs, notes, and durable SSH — without leaving your terminal.
</p>

<p align="center">
  <a href="https://github.com/Nita121388/snorkeling/releases"><img alt="GitHub Release" src="https://img.shields.io/github/v/release/Nita121388/snorkeling?include_prereleases&label=Release&color=2ea44f"></a>
  <img alt="Platforms" src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-1f6feb">
  <a href="./LICENSE"><img alt="License" src="https://img.shields.io/github/license/Nita121388/snorkeling?color=6e7781"></a>
  <a href="https://nita121388.github.io/snorkeling/"><img alt="Docs" src="https://img.shields.io/badge/Docs-Snorkeling%20Docsite-0969da"></a>
</p>

<div align="center">

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [한국어](README.ko.md)

</div>

<p align="center">
  <em>Built on <a href="https://github.com/wavetermdev/waveterm">Wave Terminal</a>, deeply re-engineered for multi-agent coding workflows.</em>
</p>

<!-- 📸 P0 必补头图：替换为真实截图 assets/readme/hero-workspace.png -->
![Snorkeling Workspace Overview](./assets/readme/hero-workspace.png)

---

## Why Snorkeling?

Modern coding increasingly means juggling multiple terminal agents across local repos and remote SSH servers — while still inspecting files, reviewing diffs, reusing prompts, and tracking which agent is waiting for approval.

Snorkeling turns your terminal into a unified **multi-agent command center**:

| Capability | Plain Terminal | Upstream Wave | **Snorkeling** |
|---|---|---|---|
| Context-aware multi-agent launch (Local & SSH) | Manual `cd` & CLI | Manual | **One-click sidebar `Agent` + Files/Terminal context inheritance** |
| Multi-provider & vendor isolation (`cc-switch`) | Global env conflicts | — | **Per-block isolated vendor configs (Codex / Claude / OpenCode / Pi / Gemini)** |
| Live multi-agent monitoring & phase timeline | Tab-hopping | — | **Session Overview board, phase-colored timeline, inline-tab status dots, smart OS toasts** |
| Cross-tool AI session history & resume | Scattered files | — | **Unified SQLite-indexed Sessions Hub with search, outline, `#tags`, notes & 1-click resume** |
| Persistent AI personas & scheduled runs | Ad-hoc scripts | — | **Hero workspaces (`CHARTER.md` + `MEMORY/`) & cron Scheduled Tasks** |
| Agent-to-App automation (`wsh` CLI & MCP) | None | Workspace CLI | **Scoped control surface (`observe` / `data` / `launch`), progressive reads & `session watch`** |
| Built-in VCS, Diff, Common Text & Inline Notes | External IDE | Editor & preview | **Git/SVN VCS + visual Diff/History, Common Text sync + approval gate, inline Markdown Notes** |
| Daily-driver ergonomics | Varies | Dark theme, EN | **Inline Tabs, Dark/Light/Monochrome themes, EN/中文 i18n, 1-click Data Dir Migration** |

---

## Core Capabilities

### 1. Context-Aware Multi-Agent Launch & Vendor Isolation

Stop opening blank terminals, re-typing `cd`, and colliding global API configurations.

- **Smart context inheritance**: Clicking `Agent` in the right sidebar automatically detects your focused local terminal, remote SSH session, or focused `Files` directory — auto-launching when contexts align, or presenting a clean chooser when multiple contexts exist.
- **Built-in multi-agent profiles**: Supports **Codex**, **Claude Code**, **OpenCode**, **Pi**, and **Gemini**, customizable via `agent:defaultprofile` and `agent:profiles` in `settings.json`.
- **Per-block `cc-switch` vendor isolation**: Reads `~/.cc-switch/cc-switch.db` read-only and isolates per-vendor config/environment variables per block — run different providers or accounts side by side without mutating global config files.
- **Automatic session resume**: Captures provider and session IDs on agent blocks (including Windows PowerShell/CMD quirks) for reliable resume across restarts.

<!-- 📸 P1 推荐图：Agent 启动器 & cc-switch 供应商选择 -->
![Agent Launch & Vendor Picker](./assets/readme/agent-picker.png)

---

### 2. Live Multi-Agent Command Center

Run several agents in parallel without losing track of what is thinking, running commands, finished, or blocked on your approval.

- **Session Overview board**: Inspect all active agent blocks across tabs from one workspace view and jump directly to any block.
- **Phase-colored activity timeline**: Visually distinguish working segments by phase — **thinking**, **shell command**, **waiting for approval**, and **tool execution**.
- **Ambient status indicators**: Live status dots appear directly on **Inline Tabs** and block headers, with unread indicators when an agent transitions state.
- **Smart desktop notifications**: Native OS toasts for `done` and `blocked` events with **OS idle detection** (stays quiet while you're actively typing) and **cooldown merging** (rolls rapid completions into a single summary).

<!-- 📸 P0 必补图：Session Overview 面板 + 阶段着色时间线 -->
![Session Overview & Phase Timeline](./assets/readme/session-overview.png)

---

### 3. Unified AI Sessions Hub

Every local coding conversation across your AI tools, searchable and resumable in one place.

- **Multi-provider aggregation**: Indexes local sessions from **Codex**, **Claude Code**, **OpenCode**, **Pi**, plus config-declared custom SQLite providers — without modifying original provider files.
- **Fast search & timestamp queries**: Backed by an optimized SQLite index with streaming full-text search and ISO 8601 / epoch timestamp prefix matching.
- **Navigate long sessions effortlessly**: Jump via the auto-generated **Conversation Outline**, inspect tool calls on demand, collapse long messages, and copy exact turns.
- **Organize & resume**: Add freeform **Notes** with inline `#tags`, star/mark important sessions, filter by provider/project/Hero, safely soft-delete with confirmation, and **resume** directly in a new agent block at the original project path.

> *Current scope: local session files. Remote SSH host session browsing is a planned extension.*

<!-- 📸 P0 必补图：AI Sessions 历史列表 + 详情 + 对话大纲 -->
![Unified AI Sessions Hub](./assets/readme/ai-sessions.png)

---

### 4. Hero Personas & Scheduled Agent Tasks

Move beyond one-off chats into durable, repeatable agent workflows.

- **Hero System (Persistent Agent Roles)**: Give recurring roles (e.g. reviewer, docs maintainer, release helper) their own directory with human-authored `CHARTER.md`, structured `MEMORY/` (`facts` / `lessons` / `journal` / `inbox`), isolated `work/`, and a live `HEROES.md` roster. Launch directly from the sidebar `Hero` widget and group session history by `🎭 Hero` in AI Sessions.
- **Scheduled Tasks**: Create cron-driven recurring agent tasks from the sidebar `Scheduled Tasks` manager or CLI (`wsh scheduledtask`), complete with human-readable schedules and run history logs.

<!-- 📸 P1 推荐图：Hero 名册视图（可按需再附 scheduled-tasks.png） -->
![Hero Roster](./assets/readme/hero-roster.png)

---

### 5. Agent-to-App Control Surface (`wsh` CLI & MCP)

Agents running inside Snorkeling (or external orchestrators) can safely observe and interact with the workspace — without touching internal SQLite databases.

```mermaid
flowchart LR
    A["External Agent / Script<br/>(wsh CLI or MCP)"] --> B["Scoped Auth Gate<br/>(default-deny: observe / data / launch)"]
    B --> C["wavesrv RPC Control Surface"]
    C --> D["Live Sessions & Watch<br/>(info / users / turns / wait / watch)"]
    C --> E["Agent Lifecycle & Blocks<br/>(launch / send / resume / refresh)"]
    C --> F["Structured Data & Gates<br/>(Card Patch / Hero / CommonText Review)"]
```

- **Default-deny permission model**: Granular `observe`, `data`, and `launch` scopes with explicit whitelist grants and restart-resilient RPC discovery tokens.
- **Progressive session reading**: Bounded single-session reads (`session info` → `users` → `turns` → `turn`) prevent accidental context blowups.
- **Real-time coordination**: `wsh session live --json`, `wsh session wait` (up to 30 min with documented exit codes), and `wsh session watch` with include / `!`exclude selectors.
- **Safe writes & Windows UTF-8 ergonomics**: Optimistic concurrency (`--expected-hash`) + dry-run by default on card/hero writes; `--send-file` / `--text-file` / `--prompt-file` / `--message-file` (`-` = stdin) prevent Windows argv CJK/emoji corruption.

```sh
# Inspect live agents and wait for a session milestone
wsh session live --json
wsh session wait <sessionKey> --timeout 600000

# Send UTF-8 prompts safely on Windows/macOS/Linux
wsh agent send <blockId> --send-file prompt.md

# Propose a Common Text snippet (lands in Pending Review for human approval)
wsh data create --title "PR Review Checklist" --text-file checklist.md --tags review
```

---

### 6. Stay-in-Terminal Dev Workbench

Everything around your agents — files, diffs, prompts, notes, and layout — engineered to eliminate window-switching.

- **Git & SVN Version Control**: Dedicated `VCS`, `File Diff` (side-by-side & inline), `File History`, and `Repo Commits` blocks for both local and remote SSH repos — commit selected files, fetch/pull/push, and open diffs straight from history.
- **Enhanced Files & `Copy Context`**: Natural directory sorting, directional open targets (`🧭 ← → ↑ ↓`), `Open VS Code Here`, selection-to-file search, and `🪧 Copy Context` (copies absolute path + line number + fenced code snippet ready to paste to any agent).
- **Common Text Prompt Library**: Searchable, tagged snippet/prompt hub with compose modal, cross-device sync, and an inline **human approval gate** (`✓` / `✗`) for agent-created drafts.
- **Inline Markdown Notes**: Dedicated `Note` blocks with double-click inline editing, `/` slash commands, `::` emoji picker, ordered-list helper, and outline navigation.
- **Workspace Ergonomics**: **Inline Tabs** inside blocks, block minimization drawer, `Move Tab to New Window`, live webview favicon & page title, **Dark / Light / Monochrome** visual theme picker, **English / 简体中文** UI i18n, and **One-Click Data Directory Migration** (`Settings → Data Location`) with `VACUUM INTO` snapshots and automatic rollback.

<!-- 📸 P1 推荐图：VCS + Diff + Common Text / Note 同屏展示 -->
![In-Terminal Dev Workbench](./assets/readme/dev-workbench.png)

<!-- 📸 P2 可选图：Dark / Light / Monochrome 三主题对比（如有补图可取消注释）
![Themes Showcase](./assets/readme/themes-showcase.png)
-->

---

<details>
<summary><strong>Engineered for Daily-Driver Performance (Click to expand)</strong></summary>

- **Lean startup bundle**: Monaco and Shiki decoupled from the entry closure (`31.52 MB → 10.62 MB`) with lazy-loaded heavy views.
- **Fast large-history indexing**: AI Sessions SQLite index reworked (duplicate index dropped, partial user index ~95% smaller) with streaming full-text search that stops at the first hit.
- **Low idle overhead**: Virtualized directory lists, narrowed terminal hot-update paths, hidden-timer sleep, zero-subscriber `sysinfo` pause, and cached RPC reflection.
- **CJK & IME polish**: Centralized IME composition guards in `keyutil` across input surfaces so composition keystrokes are never swallowed.

</details>

---

## Inherited Wave Terminal Foundations

Snorkeling preserves the rock-solid core that makes [Wave Terminal](https://github.com/wavetermdev/waveterm) great:

- **Durable SSH Sessions**: Remote terminal sessions survive network drops and app restarts with automatic reconnection.
- **Flexible Block Layout**: Drag, drop, split, and full-screen terminals, editors, file previews, web browsers, and monitors in any arrangement.
- **Built-in Editor & Rich Previews**: Edit remote files with Monaco syntax highlighting and preview Markdown, images, videos, PDFs, and CSVs inline.
- **Wave AI (BYOK & Local Models)**: Built-in context-aware chat supporting OpenAI, Claude, Gemini, Azure, Ollama, LM Studio, and OpenAI-compatible endpoints.
- **Native Secret Storage & `wsh file`**: OS-backed credential storage and seamless file sync between local and remote hosts.

---

## Installation

Download the latest Snorkeling installer for your platform from **[GitHub Releases](https://github.com/Nita121388/snorkeling/releases)** (automatic updates are delivered directly from GitHub Releases):

- **macOS**: `.dmg` (Apple Silicon `arm64` & Intel `x64`)
- **Windows**: `.exe` installer (`x64`)
- **Linux**: `.AppImage` / `.deb` / `.rpm` (`x64` & `arm64`)

### Minimum Requirements

| Component | macOS | Windows | Linux |
|---|---|---|---|
| **Snorkeling App** | macOS 11+ (`arm64`, `x64`) | Windows 10 1809+ (`x64`) | glibc 2.28+ (`arm64`, `x64`) |
| **`wsh` Helper** | macOS 11+ (`arm64`, `x64`) | Windows 10+ (`x64`) | Kernel 2.6.32+ (`x64`) / 3.1+ (`arm64`) |

> **Tip — Running low on system-drive space?** Open **Settings → Data Location** (`app:datadir`) to relocate AI sessions, workspace databases, and Electron user data to another drive with one-click verified migration and automatic rollback. See [Data Directory & Migration](https://nita121388.github.io/snorkeling/datadir).

---

## Documentation

### Snorkeling Docsite

- [Snorkeling Features](https://nita121388.github.io/snorkeling/snorkeling-features) · [Agent Workflow](https://nita121388.github.io/snorkeling/agent-workflow) · [AI Sessions](https://nita121388.github.io/snorkeling/ai-sessions) · [Agent Notifications](https://nita121388.github.io/snorkeling/agent-notifications)
- [cc-switch Vendor Setup](https://nita121388.github.io/snorkeling/cc-switch) · [Version Control](https://nita121388.github.io/snorkeling/version-control) · [Data Directory & Migration](https://nita121388.github.io/snorkeling/datadir) · [wsh Reference](https://nita121388.github.io/snorkeling/wsh)

### Repository Engineering Docs

| Document | Scope |
|---|---|
| [Project Charter (CN)](./docs/project/snorkeling-project-charter.md) | Fork goals, constraints, and baseline requirements |
| [Agent Control Surface](./docs/project/agent-control-surface.md) | `wsh` / MCP read-write contracts, progressive reading, and card patches |
| [Hero System (CN)](./docs/project/hero-system.md) | Hero data model, roster, memory discipline, and AISessions integration |
| [Agent Config (CN)](./docs/project/agent-config.md) | Profile configuration and launch resolution |
| [AI Sessions (CN)](./docs/project/ai-sessions.md) | Session indexing, providers, and metadata storage |
| [CI/CD & Release (CN)](./docs/project/ci-cd-release.md) | Multi-platform GitHub Actions build and release pipeline |
| [Upstream Sync Playbook (CN)](./docs/project/upstream-sync-playbook.md) | Strategy for syncing upstream `wavetermdev/waveterm` updates |

---

## Building from Source

Install **Git** and **Node.js 22.12+**, then run from the repository root (see [BUILD.md](./BUILD.md) for full details):

```sh
npm run setup
npm run dev
```

- `npm run setup` installs the pinned Task, Go, and Zig toolchain into `.tools/` without modifying your system `PATH`.
- `npm run dev` runs an isolated development instance with data stored under `.runcfg/`.
- Launch an additional isolated instance:
  ```sh
  npm run dev -- --profile review --vite-port 51742
  ```
- Launch with Electron CDP enabled for UI inspection:
  ```sh
  npm run dev:cdp
  ```

---

## Contributing, Attribution & License

- **Issues & PRs**: Please open bug reports and feature requests on [Nita121388/snorkeling/issues](https://github.com/Nita121388/snorkeling/issues) and review [CONTRIBUTING.md](./CONTRIBUTING.md).
- **Upstream Attribution**: Snorkeling is an independent fork built on [Wave Terminal](https://github.com/wavetermdev/waveterm) by Command Line Inc. Branding assets use Twemoji snorkel (`🤿`, `1f93f`, source at [`assets/snorkeling-icon.svg`](./assets/snorkeling-icon.svg)).
- **License**: Licensed under the [Apache-2.0 License](./LICENSE). See [ACKNOWLEDGEMENTS.md](./ACKNOWLEDGEMENTS.md) for third-party notices.
