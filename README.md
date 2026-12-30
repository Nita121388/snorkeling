<p align="center">
  <a href="https://github.com/Nita121388/snorkeling">
	<picture>
		<source media="(prefers-color-scheme: dark)" srcset="./assets/snorkeling-icon.svg">
		<source media="(prefers-color-scheme: light)" srcset="./assets/snorkeling-icon.svg">
		<img alt="Snorkeling Logo" src="./assets/snorkeling-icon.svg" width="220">
	</picture>
  </a>
  <br/>
</p>

# Snorkeling (Wave-based)

<div align="center">

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [한국어](README.ko.md)

</div>

[![FOSSA Status](https://app.fossa.com/api/projects/git%2Bgithub.com%2Fwavetermdev%2Fwaveterm.svg?type=shield)](https://app.fossa.com/projects/git%2Bgithub.com%2Fwavetermdev%2Fwaveterm?ref=badge_shield)

## Snorkeling Custom Highlights

- This repo is based on upstream `wavetermdev/waveterm` and maintained on branch `main` (default branch); archived branches: `archive/upstream-main` (upstream mirror), `archive/refactor-snorkeling` (legacy dev line). Upstream sync via the `upstream` remote.
- Product goal: stay in Terminal for core workflows (open, edit, compare, commit, and launch Agent) whenever possible.
- Branding: Snorkeling icon pipeline uses Twemoji snorkel (`🤿`, `1f93f`) with SVG source at [`assets/snorkeling-icon.svg`](./assets/snorkeling-icon.svg).

**Agent workflow**

- Dedicated `Agent` entry in the right sidebar; launch considers both terminal context and the focused Files path — auto-launch on match, a selector on mismatch.
- Agent profiles (`agent:defaultprofile`, `agent:profiles`) plus automatic session resume.
- External-agent control surface: `wsh` CLI and MCP tools to launch/send/resume agents, gated by an observe/data scope model (default-deny with explicit whitelist grants).
- Hero Bot (dual-mode): always-on headless conversation drawer backed by `pkg/agentrun` with 3-stage continuity (warm reuse -> cold session resume -> CHARTER+digest restore) and one-click upgrade to an interactive TUI block via `AgentResumeCommand` (`pkg/hero/thread.go`, `frontend/app/view/hero/hero-bot-chat.tsx`).
- Federated data-driven Hub: multi-view hub inside CommonText (Round-Table Approval Deck, Approval List, Cross-Project Inbox, Note, Hero Studio, Sources) that queries external project `INBOX.md` files without taking ownership, performs hash-locked in-place writebacks, enforces `schema_mount` approval gates, and triggers Hero wakeups with anti-ping-pong cooldowns (`pkg/hub`, `frontend/app/commontext/hub/`).
- External plugin system for agents: Manifest v1 with install-scoped trust states, ACP sidecar lifecycle, and the zero-config `echo-acp` example loop (`pkg/agentplugin/manifest.go`, `pkg/agentplugin/trust.go`, `pkg/agentplugin/acp_sidecar.go`).
- Hook engine with declarative workflow rules and a settings "Plugins & Hooks" center (`pkg/agenthook/workflow_runner.go`, `frontend/app/view/waveconfig/agentpluginshooks/plugins-tab.tsx`).
- Human-in-the-loop content: agent-created CommonText cards carry a Pending review badge and only sync after approval, and agent AskUser permission requests land on the round-table deck with bidirectional approve/reject writeback (`pkg/commontextstore`, `pkg/hub/adapter_askuser.go`).
- Declarative `hub:views` data views: review-before-mount, approved only from the desktop UI — agents cannot self-confirm (`pkg/hub/views.go`).
- Built-in morning brief hero: a 06:50 daily cross-repo pulse template, installed via `wsh hero morning-brief install` (`pkg/hero/morningbrief.go`).

**AI Sessions**

- Dedicated `Sessions` entry in the right sidebar for browsing local Codex, Claude Code, OpenCode, and Pi conversation history, plus config-declared SQLite providers.
- Search, source filters, newest/oldest sorting, outline navigation, notes, marks, delete confirmation, and resume actions.
- Search also matches timestamps (ISO 8601 or epoch prefix); the session overview timeline colors working segments by phase (thinking / shell command / approval).
- Session search can use an FTS5 trigram prefilter when built with `-tags sqlite_fts5`; default builds fall back to the existing scan path with no behavior change (`pkg/aisessions/fts5_index.go`).
- Settings "Data Location" maintenance: usage display plus one-click VACUUM for the session index (-44% measured on a test index) (`pkg/wshrpc/wshserver/session_commands.go`).
- Current scope is local session files only; remote host session browsing is a planned extension.

**Files and version control**

- Directional open targets (`🧭`, `←`, `→`, `↑`, `↓`) for opening files/folders into target blocks.
- `🪧 Copy Context` in editor and diff views (absolute path + line + snippet); `Open VS Code Here` in the Files context menu (local connection).
- Dedicated `VCS`, `File History`, and `File Diff` blocks: side-by-side / inline visual diffs, direct diff open from history, and repository path/link utilities.

**Input and usability**

- IME composition guards centralized in `keyutil` and applied across input surfaces, so composition keystrokes are no longer swallowed.
- `Move Tab to New Window` support.

**Performance and stability**

- Entry chunk layout: Monaco/shiki moved out of the entry closure (31.52MB → 10.62MB) with heavy views lazy-loaded.
- Virtualized directory listing, narrowed terminal hot-update paths, and hidden-timer sleep.
- AI Sessions SQLite index rework: duplicate index dropped, user index made partial (~95% smaller), and full-text search streamed to stop at the first hit.
- Backend CPU subsetting: sysinfo collection stops with zero subscribers, and RPC reflection results are cached.
- Data directory migration wizard: preflight checks, snapshot copy with VACUUM INTO, row-count parity verification, and full rollback on failure (`pkg/datamigrate`).

**wsh CLI and integration**

- UTF-8 text payload flags (`--send-file` / `--text-file` / `--prompt-file` / `--message-file`, `-` = stdin) across agent / run / scheduledtask / ai entry points, so non-ASCII text avoids Windows argv corruption.
- Session watch with include / `!`exclude selectors for process-level session events.
- `wsh block refresh` reloads web blocks in place (same blockId, same URL).
- External-agent ergonomics: `wsh agent list --json`, and `wsh session wait` with a 30-minute cap and documented exit codes.
- `wsh hub sources|list|act|propose-mount` with dry-run by default, plus automatic ephemeral `observe+data` `SNORKELING_AGENT_TOKEN_FILE` injection for headless Hero Bot and ScheduledTask runs (`cmd/wsh/cmd/wshcmd-hub.go`, `pkg/wshrpc/wshserver/headless_auth.go`).
- New headless entry points: `wsh agent run` (background runs: start/list/get/logs/send/abort/close), `wsh agentstatus`, `wsh hero`, `wsh data create`, and `wsh session annotate` (`cmd/wsh/cmd/wshcmd-agent-run.go`, `cmd/wsh/cmd/wshcmd-agentstatus.go`, `cmd/wsh/cmd/wshcmd-hero.go`, `cmd/wsh/cmd/wshcmd-data.go`, `cmd/wsh/cmd/wshcmd-session.go`).

Wave is an open-source, AI-integrated terminal for macOS, Linux, and Windows. It works with any AI model. Bring your own API keys for OpenAI, Claude, or Gemini, or run local models via Ollama and LM Studio. No accounts required.

Wave also supports durable SSH sessions that survive network interruptions and restarts, with automatic reconnection. Edit remote files with a built-in graphical editor and preview files inline without leaving the terminal.

### UI Preview

Snorkeling custom screenshot:

![Snorkeling Custom Screenshot](./assets/snorkeling-custom-screenshot.png)

Original Wave screenshot:

![WaveTerm Screenshot](./assets/wave-screenshot.webp)

## Key Features

- Wave AI - Context-aware terminal assistant that reads your terminal output, analyzes widgets, and performs file operations
- Durable SSH Sessions - Remote terminal sessions survive connection interruptions, network changes, and Wave restarts with automatic reconnection
- Flexible drag & drop interface to organize terminal blocks, editors, web browsers, and AI assistants
- Built-in editor for editing remote files with syntax highlighting and modern editor features
- Rich file preview system for remote files (markdown, images, video, PDFs, CSVs, directories)
- Quick full-screen toggle for any block - expand terminals, editors, and previews for better visibility, then instantly return to multi-block view
- AI chat widget with support for multiple models (OpenAI, Claude, Azure, Perplexity, Ollama)
- Command Blocks for isolating and monitoring individual commands
- One-click remote connections with full terminal and file system access
- Secure secret storage using native system backends - store API keys and credentials locally, access them across SSH sessions
- Rich customization including tab themes, terminal styles, and background images
- Powerful `wsh` command system for managing your workspace from the CLI and sharing data between terminal sessions
- Connected file management with `wsh file` - seamlessly copy and sync files between local and remote SSH hosts
- Local AI session browser for Codex and Claude Code conversations

## Wave AI

Wave AI is your context-aware terminal assistant with access to your workspace:

- **Terminal Context**: Reads terminal output and scrollback for debugging and analysis
- **File Operations**: Read, write, and edit files with automatic backups and user approval
- **CLI Integration**: Use `wsh ai` to pipe output or attach files directly from the command line
- **BYOK Support**: Bring your own API keys for OpenAI, Claude, Gemini, Azure, and other providers
- **Local Models**: Run local models with Ollama, LM Studio, and other OpenAI-compatible providers
- **Free Beta**: Included AI credits while we refine the experience
- **Coming Soon**: Command execution (with approval)

Learn more in our [Wave AI documentation](https://nita121388.github.io/snorkeling/waveai) and [Wave AI Modes documentation](https://nita121388.github.io/snorkeling/waveai-modes).

For Snorkeling-specific features, see the [Snorkeling docsite](https://nita121388.github.io/snorkeling/) pages: [Snorkeling Features](https://nita121388.github.io/snorkeling/snorkeling-features), [Agent Workflow](https://nita121388.github.io/snorkeling/agent-workflow), [AI Sessions](https://nita121388.github.io/snorkeling/ai-sessions), and [Version Control](https://nita121388.github.io/snorkeling/version-control).

## Installation

Wave Terminal works on macOS, Linux, and Windows.

Platform-specific installation instructions can be found [here](https://docs.waveterm.dev/gettingstarted).

You can also install Wave Terminal directly from: [www.waveterm.dev/download](https://www.waveterm.dev/download).

### Minimum requirements

Wave Terminal runs on the following platforms:

- macOS 11 or later (arm64, x64)
- Windows 10 1809 or later (x64)
- Linux based on glibc-2.28 or later (Debian 10, RHEL 8, Ubuntu 20.04, etc.) (arm64, x64)

The WSH helper runs on the following platforms:

- macOS 11 or later (arm64, x64)
- Windows 10 or later (x64)
- Linux Kernel 2.6.32 or later (x64), Linux Kernel 3.1 or later (arm64)

## Roadmap

Wave is constantly improving! Our roadmap will be continuously updated with our goals for each release. You can find it [here](./ROADMAP.md).

Want to provide input to our future releases? Connect with us on [Discord](https://discord.gg/XfvZ334gwU) or open a [Feature Request](https://github.com/wavetermdev/waveterm/issues/new/choose)!

## Snorkeling Project Docs

- Project Charter (CN): [docs/project/snorkeling-project-charter.md](./docs/project/snorkeling-project-charter.md)
- Agent Config (CN): [docs/project/agent-config.md](./docs/project/agent-config.md)
- AI Sessions (CN): [docs/project/ai-sessions.md](./docs/project/ai-sessions.md)
- CI/CD & Release (CN): [docs/project/ci-cd-release.md](./docs/project/ci-cd-release.md)
- Upstream Sync Playbook (CN): [docs/project/upstream-sync-playbook.md](./docs/project/upstream-sync-playbook.md)

## Links

- Homepage &mdash; https://www.waveterm.dev
- Download Page &mdash; https://www.waveterm.dev/download
- Documentation &mdash; https://docs.waveterm.dev
- X &mdash; https://x.com/wavetermdev
- Discord Community &mdash; https://discord.gg/XfvZ334gwU

## Building from Source

See [Building Snorkeling](BUILD.md).

### Development quick start

Install Git and Node.js 22.12 or later, then run from the repository root:

```sh
npm run setup
npm run dev
```

`npm run setup` installs the pinned Task, Go, and Zig toolchain into the repository `.tools/` directory without changing the system PATH. `npm run dev` uses that toolchain and keeps development data under `.runcfg/`.

Run a second instance with an explicit profile and Vite port:

```sh
npm run dev -- --profile review --vite-port 51742
```

For Electron CDP inspection, use the predefined debug entry:

```sh
npm run dev:cdp
```

It uses profile `cdp` and starts searching from Vite port `51742` and CDP port `9222`. The launcher automatically advances past occupied ports and prints the actual Vite/CDP URLs; use those printed values for `curl.exe .../json/version` and `inspect-electron-ui.mjs`. Profile data lives under `.runcfg/<profile>/`. Add `--strict-port` when a collision should fail instead of switching automatically.

## Contributing

Wave uses GitHub Issues for issue tracking.

Find more information in our [Contributions Guide](CONTRIBUTING.md), which includes:

- [Ways to contribute](CONTRIBUTING.md#contributing-to-wave-terminal)
- [Contribution guidelines](CONTRIBUTING.md#high-level-expectations)

### Sponsoring Wave ❤️

If Wave Terminal is useful to you or your company, consider sponsoring development.

Sponsorship helps support the time spent building and maintaining the project.

- https://github.com/sponsors/wavetermdev

## License

Wave Terminal is licensed under the Apache-2.0 License. For more information on our dependencies, see [here](./ACKNOWLEDGEMENTS.md).
