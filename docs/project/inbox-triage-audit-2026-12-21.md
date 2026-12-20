# Snorkeling INBOX 逐条对账与审计报告（2026-12-21）

> 审计基准：对照主仓 `loop/INBOX.md`（共 53 行）、`HANDOFF.md`（至第 68 轮）以及 2026-12-20/21 `feat/hero-bot-hub` 夜间收口交付。
> 本文件只读审计、不直接删改主仓 `loop/INBOX.md`；合并后可按「可直接归档」表一键勾选搬入 `loop/INBOX-ARCHIVE/2026-12.md`。

---

## 一、已完成、可直接勾选归档的条目（15 条）

| INBOX 行号 | 简述 | 兑现轮次 / Commit | 证据摘要 |
|---|---|---|---|
| L10 | 看板 Drawer 缺 redproof/set-priority；4 依赖零引用 | `loop` `1cacdd5` + `deps-policy.json` | 已在 `INBOX-PROGRESS.md` #2 核实过期 |
| L30①② | `session watch` 缺 `lastdeliveredat`/`lasteid` + `--session !<id>` 否定 selector | R61 (`N60-1219-watch-negation-selector`) | `deliver.go` + 否定语法 4 契约绿 |
| **L31** | **headless (`scheduledtask`/Hero Bot) 无 `wsh` 凭据** | **本轮 `3bc6a2745`** | `MintHeadlessScopedTokenFile` 自动签发 `0600` `observe+data` token 注入 `SNORKELING_AGENT_TOKEN_FILE`，退出即删文件+吊销 `jti` |
| **L32** | **活跃大会话调 `session info/users/turns` 必 `EC-TIME`** | **本轮 P0 `wsh` 易用性** | 新增 `wsh session tail <id>`（`pkg/aisessions/session_tail.go`），直接 `Seek` 读尾部 O(maxBytes)，跳过 SQLite 重建 |
| L33 | Windows `wsh` 中文 argv 乱码 | R59 + R64 (`N58` / `N63`) | 全链路 14 入口统一 `--*-file` / stdin UTF-8 |
| L34 / L37 | `session list --json` 补 ISO 时间戳 + 查询 ISO/epoch 统一 | R57 (`N56-1218-session-timestamp-unify`) | `timestamp_query.go` + `createdAt`/`updatedAt` |
| L35 | CommonText agent 侧带人批闸门的建卡入口 | R65 (`N64-1219-commontext-create-gate`) + 本轮 i18n 修复 | `wsh data create` + `PendingReview` + 本轮补齐 `commontext:compose.pendingReview` 双语键 |
| L36 | `block refresh` 支持 webview 重载同 URL | R62 (`N61-1219-webview-block-refresh`) | `webview.tsx` 订阅 `preview:idxrefresh` |
| L39 | `loop map` 过时扫描 + `loop/README.md` `--root` bug | R49 (`N48-1218-loop-map-staleness`) | 报告与 `map.html` 已重建（数据补齐清单仍待批） |
| L41 / L42 | Overview 时间线按 phase 着色 | R53 (`N52-1218-timeline-phase-colors`) | thinking 紫 / shell 青 / approval 黄 |
| L43 | agent TUI 块头按钮 redraw 误显 start | R66 (`N65-1219-term-header-status-fix`) | 中性态 + 有限重试 + resync 补偿 |
| L44 | `wsh token` socket 绑定导致重启全灭 + TTL 偏短 | R67 (`N66-1219-wsh-token-fix`) | `agent-rpc-sock` 发现文件 + 默认 7d / 上限 30d |
| L46 | 外部 agent 用 `wsh` 四点不便 | R58 (`N57-1218-wsh-cli-four`) | `agentprofilelist`/`setmeta`/`session wait` 1800s + launch help |
| L47 | webview Block 显示网页自身 favicon 与标题 | R68 (`N67-1219-webview-icon-title`) | `web:pagetitle` / `web:favicon` 四面同步 |
| **L53（1–3 层）** | **会话终态标准化与 `session wait` JSON 产物** | **本轮 P0 `wsh` 易用性** | `SessionWaitResult` 增量补齐 `outcome`（`done/matched/timed-out/cancelled`）与 `reason`，并新增 `wsh agent run wait <runId>` |

---

## 二、仍开放的高价值待办（按优先级排序）

| 优先级 | INBOX 行号 | 问题 / 需求 | 现状与建议切入方式 |
|---|---|---|---|
| **P1** | L48 | `C:/Users/chemclin/bin/nblk.mjs` 解析 `--tab <name>` 两个坑 | 仓外脚本，已在下方给出精确 15 行 fail-fast 补丁，确认后直接覆盖即可 |
| **P1** | L40 | `aisessions` 新建/恢复会话支持选 Tab + Tab 化 Block（F-1209 尾项） | `agent.tsx` 恢复路径目前写死落当前 Tab；建议先在恢复按钮旁加「目标 Tab 下拉」 |
| **P1** | L50 | 文件打开逻辑统一梳理（乱码/二进制兜底/默认程序/预览策略） | 详见 `design/plans/snorkeling-next-roadmap-2026-12-21.md` §3 |
| **P2** | L51 / L52 | Block 跨 agent 精准移动落位 + 单 TUI 块原地新建并入内联组 | 复用现有 `layout` 树 split/tab-group 原语，详见蓝图 §4 |
| **P2** | L45 + L53④ | `wsh` 面向 Agent 通信总设计（#28）+ 终态事件钩子 | 基于本轮 `agent doctor` / `session tail` / `Hub TriggerDispatcher` 统一演进 |
| **P2** | L25 / L28 / L29 | 存量 i18n 72 条 CJK 清零 + macOS 2 处历史单测隔离 | 适合拆成 2 个独立 `fix-small` 小包 |
| **P3** | L11–L16 / L20 | `loop` 引擎仓 `--root` 报错、多仓 merge `g8`、历史回填包入库 | 归属 `E:/primary/projects/loop` 引擎仓维护 |

---

## 三、本轮实测 `wsh` Agent 易用性痛点新条目（建议补录 INBOX）

1. **`piadapter.go` 多工具循环期间 `state` 瞬时回落风险**：在 `wsh 0.0.155` 实测多轮工具调用的 Pi Worker 时，子轮间隙快照会出现短暂 `state: "idle"`（`turn_end`）随后立刻继续下一轮工具调用；主控若只看一次 `get` 见到 `idle` 就 `close`，会误杀仍在干活的 Worker。建议在 `agentrun` 区分 `turn_idle` 与 `agent_idle`（仅 `agent_end` 才置稳态 `idle`），并在 `wsh agent run get` 返回 `agentActive: bool`。
2. **Windows `wsh.exe` 默认不在用户 `PATH`**：外部 agent（Antigravity / Codex / Claude）每次调用必须硬编码 `%LOCALAPPDATA%\snorkeling\Data\bin\wsh.exe`，建议安装包可选写入 User PATH 或在 `wsh agent doctor` 提示一键 `PATH` 配置。
3. **`agent-token.json` 跨版本升级过渡期提示**：在安装版尚未升级到 R67（含 `agent-rpc-sock`）前，重启 Snorkeling 会导致旧 token 报裸 `connection refused`；本轮新增 `wsh agent doctor` 已在客户端层给出清晰诊断与一键重签指引，发版 `0.0.156+` 后该问题将从根上消除。

---

## 四、`C:\Users\chemclin\bin\nblk.mjs` 精确修复补丁（兑现 INBOX L48）

原代码 L79–87 存在两个坑：
1. `--dry-run` 时仍执行 `execFileSync(WSH, ['tab', 'list'])`；
2. `catch { tab = 'active'; }` 静默吞掉 token 过期/RPC 失败，导致把新块开到错误 Tab。

建议将 `C:\Users\chemclin\bin\nblk.mjs` 第 77–88 行替换为：

```js
let tab = String(arg('tab', 'active'));
const isDryRun = flag('dry-run');
// wsh 只认 active|new|<tabid>；名字在这里解析成 id（dry-run 不触发实时 RPC）
if (!isDryRun && !/^(active|new)$/i.test(tab) && !/^[0-9a-f]{8}-/.test(tab)) {
  let rawTabs;
  try {
    rawTabs = execFileSync(WSH, ['tab', 'list'], {encoding: 'utf8', timeout: 15000});
  } catch (err) {
    console.error(`错误：调用 wsh tab list 解析 Tab「${tab}」失败（请先跑 wsh agent doctor 检查 token/连通性）：`,
      ((err.stdout || '') + (err.stderr || '') || err.message).toString().slice(0, 300));
    process.exit(1);
  }
  const tabs = rawTabs.split('\n').map(l => l.trim()).filter(Boolean);
  const hit = tabs.find(l => l.toLowerCase().includes(tab.toLowerCase()));
  if (!hit) {
    console.error(`错误：找不到名为「${tab}」的 Tab（拒绝静默回退到 active，请检查 tab 名称）`);
    process.exit(1);
  }
  tab = hit.split(/\s+/)[0];
}
```
