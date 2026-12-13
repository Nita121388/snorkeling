# Agent Headless Background Runtime Architecture (2026-12-13)

> Status: Confirmed design baseline (D1–D5 approved by user on 2026-12-13)
> Related docs: `docs/project/agent-harness-matrix.md`, `design/plans/agent-event-subscription-20261210.md`, `design/plans/agent-tui-startup-gate-and-control-2026-12-07.md`

## 1. Problem & Goal

Today Snorkeling has two ways to run an agent programmatically:

1. **TUI Block (`wsh agent launch` + `wsh agent send` + `pkg/agentdispatch`)**:
   - Creates a visible Electron `term` block (PTY + xterm/WebGL surface).
   - Must defeat TUI fragility: quiet windows, VT startup-gate parsing, bracketed paste, repeated CR retries, and hook confirmation.
   - Heavyweight on constrained Windows hosts (GPU/memory pressure, Tab switch overhead).
2. **One-shot headless (`wsh agent launch --headless` / `scheduler.RunHeadlessOnce`)**:
   - Synchronous `exec.CommandContext` + `CombinedOutput()` blocking up to 30m.
   - No live progress, no graceful abort, no multi-turn follow-up/steer, invisible to `session live` and AI Sessions UI.

Meanwhile, `pkg/aisessions/chat` + `pkg/service/aisessionsservice/chatsse.go` already implements ~60% of a real headless JSONL-RPC runtime (`pi --mode rpc`, `JsonlRpcProcess`, `Provider` registry, `Manager`, `Session`, `ChatEvent`), **except**:
- Turn lifecycle is coupled to the HTTP SSE connection (`r.Context().Done()` aborts the turn in `chatsse.go:246-248`).
- `Manager.sweepOnce()` ignores `StateRunning` and can evict a silent long-running tool turn after 10m.
- `Session` has no bounded event replay buffer or stderr tail capture.
- No background `Run` orchestration, log persistence, `wsh` CLI/RPC/MCP surface, or `sessionwatch` wake-up hook.

**Goal**: Deliver a TUI-free, silent background (headless) execution runtime for `pi` (and extensible to `claude`, `codex`, and one-shot harnesses) supporting:
- Detached background execution with zero `term` block / PTY / WebGL allocation;
- Unified status tracking aligned with `docs/project/agent-harness-matrix.md §4`;
- Event buffering, JSONL persistence, and structured result retrieval;
- Multi-turn `send` (`steer` / `followUp`), graceful `abort` (with kill fallback), and `close`;
- Event-driven wake-up via `wps` + `pkg/sessionwatch`;
- On-demand UI viewing (`follow` attach in AI Sessions without aborting on close) and TUI escape hatch (`wsh agent resume <sessionId>`).

---

## 2. Confirmed Decisions (D1–D5)

| ID | Decision |
|---|---|
| **D1** | Introduce a dedicated `wsh agent run` subcommand family (`start` / `list` / `get` / `logs` / `send` / `abort` / `close`). Keep `wsh agent launch --headless` backward compatible. |
| **D2** | SSE `follow` attaches to live background sessions in read-only replay+stream mode and **never** calls `Abort` on HTTP disconnect. Legacy GUI chat POST keeps its existing disconnect-abort default unless `detachOnDisconnect: true` is passed. |
| **D3** | P0 emits a dedicated `wps.Event_AgentRun` event and wires `pkg/sessionwatch` to wake subscribers on headless run transitions (zero synthetic `BlockId` pollution in `agentstatus` / `wstore.Block` lookups). Overview headless cards are deferred to Pack 5 UI work. |
| **D4** | Deliver incrementally in 5 `loop/` feature packs (see §6). |
| **D5** | Resource guardrails: max concurrent active headless sessions = `6` (configurable), idle auto-reclaim TTL = `10m` (counted only while `idle`), default per-turn timeout = `30m` (configurable), in-memory event ring buffer cap = `512` events, stderr tail cap = `16 KiB`. |

---

## 3. Layered Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Surfaces: wsh agent run | WshServer RPC | MCP (future) | AI Sessions UI │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │
┌───────────────────────────────▼─────────────────────────────────────────┐
│ Orchestration Layer: pkg/agentrun (Pack 2 & 3)                          │
│ - RunManager (concurrency cap=6, per-turn timeout=30m, run registry)    │
│ - Unified RunState: queued|sending|streaming|idle|error|aborted|closed  │
│ - Run JSONL log writer (~/.snorkeling/agent-runs/<runId>.jsonl)         │
│ - Bridges: aisessions.RegisterLiveSession, agentcontrol.BuildLiveSessions│
│ - Events: wps.Event_AgentRun → pkg/sessionwatch wake-up                 │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │
┌───────────────────────────────▼─────────────────────────────────────────┐
│ Harness Runtime Layer: pkg/aisessions/chat (Pack 1 & 4)                 │
│ - Manager (idle sweeper skips StateRunning/StateStarting)               │
│ - Session (seq-numbered event ring cap=512, atomic Attach, stderr 16KiB)│
│ - Provider registry:                                                    │
│     • pi      (existing: `pi --mode rpc`, bidirectional JSONL-RPC)      │
│     • claude  (Pack 4: `claude -p --output-format stream-json ...`)     │
│     • codex   (Pack 4: `codex exec --json` / `resume --json`)           │
│     • oneshot (Pack 4 fallback for gemini/custom CLIs)                  │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 4. State Machine & Data Contracts

### 4.1 Unified Run State (aligned with `docs/project/agent-harness-matrix.md §4`)

- `queued` — accepted by `RunManager`, awaiting spawn/slot
- `sending` — prompt dispatched to subprocess, awaiting first turn event
- `streaming` — agent actively producing text/thinking/tool calls (`phase`: `thinking` | `tool` | `reply`)
- `idle` — turn completed cleanly; underlying session stays warm until idle TTL (`10m`) or explicit `close`
- `aborted` — turn interrupted via `Abort` (session may remain warm or close depending on harness)
- `error` — turn or subprocess failed (`error` + `stderrTail` preserved)
- `closed` — subprocess terminated and cleaned up (terminal)

Legal transitions:
- `queued → sending | error | aborted | closed`
- `sending → streaming | idle | error | aborted | closed`
- `streaming → idle | error | aborted | closed`
- `idle → sending | closed` (multi-turn `send` re-enters `sending`)
- `aborted → sending | closed`
- `error → sending | closed` (when subprocess is still alive)

### 4.2 ChatEvent Sequence & Replay Contract (Pack 1)

- `ChatEvent.Seq` (`uint64`, `json:"seq,omitempty"`): monotonically increasing per-session sequence number assigned inside `Session.publish()` under `s.mu` (starting at `1`).
- `Session` keeps a bounded ring buffer (`DefaultEventBufferCap = 512`, configurable via option/test helper).
- `Session.Attach(sinceSeq uint64, cb func(ChatEvent)) (replayed []ChatEvent, dropped bool, unsub func())`:
  - Under `s.mu`: snapshots all buffered events with `evt.Seq > sinceSeq` (marking `dropped = true` if `sinceSeq > 0` and oldest buffered `Seq > sinceSeq+1`), and appends `cb` to `s.subs` atomically before releasing `s.mu`.
  - Guarantee: **no missed events and no duplicate delivery** across the replay→live boundary.
- `Session.StderrTail() string`: reads `cmd.StderrPipe()` on a dedicated goroutine into a mutex-protected bounded tail buffer (`DefaultStderrCap = 16 * 1024` bytes). On unexpected process exit while a turn is active, `TurnFailed.Error` includes the trimmed stderr tail (if non-empty).

### 4.3 SSE Follow & Detach Contract (Pack 1)

In `pkg/service/aisessionsservice/chatsse.go`:
- `AISessionsChatRequest` adds:
  - `Follow bool` (`json:"follow,omitempty"`)
  - `SinceSeq uint64` (`json:"sinceSeq,omitempty"`)
  - `DetachOnDisconnect bool` (`json:"detachOnDisconnect,omitempty"`)
- When `req.Follow` is `true`:
  - Looks up an existing live session via `chatManager.Get(req.Source, req.SessionID)` — **never spawns a new subprocess**.
  - If absent or `StateClosed`: emits `{"type":"session_not_live","source":...,"sessionId":...}` and returns cleanly.
  - If present: emits `session_state` (best-effort `GetState`), calls `session.Attach(req.SinceSeq, ...)`, flushes `replayed` events (plus a `system_notice` if `dropped`), then streams live events until `r.Context().Done()` or session closes. **Never calls `session.Abort()` on disconnect.**
- When `req.Follow` is `false` and `req.Message != ""`:
  - If `req.DetachOnDisconnect` is `true`, `case <-r.Context().Done():` returns without calling `session.Abort()`.
  - If `req.DetachOnDisconnect` is `false` (default), legacy disconnect-abort behavior is preserved unchanged.

---

## 5. On-Demand UI Viewing & TUI Escape Hatch

1. **Silent execution**: Running a headless task creates zero `waveobj.Block` entries.
2. **Discovery**: `agentrun` calls `aisessions.RegisterLiveSession(...)` so the session immediately appears in AI Sessions and `agentcontrol.BuildLiveSessions` (upgrading `orphan-chat` to structured `headless` metadata).
3. **On-demand UI attach (Pack 5)**: Opening a running headless session in AI Sessions connects to `/api/aisessions-chat` with `{ source, sessionId, follow: true }`. Closing the view simply drops the SSE stream; only clicking "Stop" calls `ChatAbort` / `AgentRunAbort`.
4. **TUI Escape Hatch**: Because `pi`, `claude`, and `codex` write their native session JSONL files, users can promote any session into a full TUI block at any time via existing `wsh agent resume <sessionId>`.

---

## 6. Pack Breakdown (`loop/` Roadmap)

| Pack | Loop ID | Scope | Key Acceptance Proof |
|---|---|---|---|
| **Pack 1** | `F-1213-chat-headless-foundation` | `pkg/aisessions/chat` (sweeper skips running, stderr tail capture, seq-numbered event ring + atomic `Attach`), `pkg/service/aisessionsservice/chatsse.go` (`follow` + `detachOnDisconnect`) | `go test ./pkg/aisessions/chat/... ./pkg/service/aisessionsservice/...` + `go vet` |
| **Pack 2** | `F-1213-agentrun-core` | New `pkg/agentrun` (`RunManager`, unified state machine, concurrency/TTL/timeout guardrails, JSONL run log writer), `aisessions.RegisterLiveSession` + `agentcontrol.BuildLiveSessions` wiring | `go test ./pkg/agentrun/... ./pkg/agentcontrol/...` + `go vet` |
| **Pack 3** | `F-1213-agentrun-cli-rpc-watch` | `wshrpc` types/commands + `wshserver` handlers + `wsh agent run` CLI + `agentscope` + `wps.Event_AgentRun` + `sessionwatch` wake-up + `task generate` | `go test ./pkg/sessionwatch/... ./pkg/agentscope/... ./pkg/wshrpc/wshserver/...` + `go build ./cmd/wsh/` |
| **Pack 4** | `F-1213-agentrun-multi-harness` | `claudeAdapter` (`stream-json`) & `codexAdapter` (`exec --json`) in `pkg/aisessions/chat` + `scheduler` integration | `go test ./pkg/aisessions/chat/... ./pkg/scheduler/...` |
| **Pack 5** | `F-1213-agentrun-ui-attach` | AI Sessions live badge + `follow` live stream viewer + explicit Stop/Send + Overview headless cards | vitest unit/DOM tests + `check-tsc-baseline.mjs` + i18n parity |
