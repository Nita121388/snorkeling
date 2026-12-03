#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// agent-1130-trio —— 2026-11-30 三个 Agent 能力包的联合真机验收台。
//
// 覆盖包：
//   包 1 N-1130-agent-registry-toggle   统一注册表 + 一键启停开关（隐藏创建/探测/Hook，保留 AI Sessions）
//   包 2 N-1130-opencode-status-model   OpenCode `plugins/` 路径 + 完整事件插件 + model.json 模型识别
//   包 3 N-1130-antigravity-cli-parity  Antigravity `agy` 一等公民（探测/Logo/模型/hooks.json/`--conversation`/R8 守卫）
//
// 隔离策略（不碰用户真实配置；判据也借此验到 env 优先分支）：
//   - 独立 profile `verify-agent-1130` + 独立端口；profile 每轮手动 reset（不用 ensureInstance 的
//     resetProfile：它会在启动前 rm 掉本台预写的 fixture settings）。
//   - `OPENCODE_CONFIG_DIR`    → tmp/verify-agent-1130/opencode-config（R1：env 优先于 ~/.config）
//   - `ANTIGRAVITY_HOOKS_DIR`  → tmp/verify-agent-1130/gemini-config（先预置一个用户自定义 hook 键，
//                                用来断言合并写入不破坏既有键）
//   - R8 未知来源 → fixture sqlite + `agent:sessionproviders` 预写（provider 在 manager 构造时固定，
//     必须启动前写入；`--attach` 无法注入，相关判据整体 skipped）
//
// 用法：
//   node scripts/verify/agent-1130-trio/verify.mjs              # 干净实例 → 全量 → 结束自动关
//   node scripts/verify/agent-1130-trio/verify.mjs --keep-open  # 跑完留实例手工看
//   node scripts/verify/agent-1130-trio/verify.mjs --attach     # 只跑只读判据（不安装、不改隔离目录）
//   node scripts/verify/agent-1130-trio/verify.mjs --live       # 追加真跑 opencode / agy（会消耗额度）
//   node scripts/verify/agent-1130-trio/verify.mjs --dry        # 只解析依赖，不启动 GUI
//
// 退出码：0 全绿 / 1 断言失败 / 2 环境错误。

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { connectToTarget, listPageTargets } from "../lib/cdp.mjs";
import { ensureInstance } from "../lib/launch.mjs";
import { createReporter } from "../lib/report.mjs";
import { dismissOnboarding, pickLiveRenderer, sleep, waitForProbe } from "../lib/probes.mjs";

const AREA = "agent-1130-trio";
const argv = process.argv.slice(2);
const attach = argv.includes("--attach");
const keepOpen = argv.includes("--keep-open");
const dry = argv.includes("--dry");
const live = argv.includes("--live");

const PROFILE = "verify-agent-1130";
// 独立档位（避开既有 area：overview-ux 9261 / overview-refresh 9263 / tab-agent-status-modes 9265）
const CDP_PORT = 9267;
const VITE_PORT = 51890;
const ENDPOINT = `http://127.0.0.1:${CDP_PORT}`;

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");
const workDir = path.join(repoRoot, "tmp", "verify-agent-1130");
const opencodeCfgDir = path.join(workDir, "opencode-config");
const opencodeLegacyPlugin = path.join(opencodeCfgDir, "plugin", "snorkeling-agent-status.ts");
const geminiHooksDir = path.join(workDir, "gemini-config");
const hookLogSandbox = path.join(workDir, "hooklog");
const profileDir = path.join(repoRoot, ".runcfg", PROFILE);
const fixtureDir = path.join(profileDir, "fixture-1130");
const fixtureDbPath = path.join(fixtureDir, "conversation_summaries.db");
const settingsPath = path.join(profileDir, "config", "settings.json");

const FIXTURE_SOURCE = "custom-sqlite";
const FIXTURE_LABEL = "VerifyCustomSource";
const ROW_LABELS = ["Antigravity", "OpenCode", "Claude Code", "Codex", "Pi", "Gemini"];
const PLUGIN_EVENTS = [
    "chat.message",
    "tool.execute.before",
    "tool.execute.after",
    "permission.ask",
    "session.idle",
    "session.error",
];

const reporter = createReporter({
    area: AREA,
    endpoint: ENDPOINT,
    mode: attach ? "attach" : "launch+reset",
    meta: { profile: PROFILE, cdpPort: CDP_PORT, vitePort: VITE_PORT, live },
});
const { log, check, shot } = reporter;

const skipped = [];
let instance = null;
let client = null;
const createdBlockIds = [];

// ── 通用助手 ────────────────────────────────────────────────────────────────

const normPath = (value) => String(value ?? "").replace(/\\/g, "/").toLowerCase();
const readJsonFile = (file) => {
    try {
        return JSON.parse(readFileSync(file, "utf8"));
    } catch {
        return null;
    }
};

function run(cmd, args, { timeoutMs = 30000, env = process.env } = {}) {
    return new Promise((resolve) => {
        execFile(
            cmd,
            args,
            { timeout: timeoutMs, windowsHide: true, encoding: "utf8", env, maxBuffer: 4 * 1024 * 1024 },
            (err, stdout, stderr) =>
                resolve({ code: err?.code ?? (err ? 1 : 0), stdout: stdout ?? "", stderr: stderr ?? "" })
        );
    });
}

async function evalJs(js) {
    return client.evaluate(js);
}

const inAppStatus = (target) => `(async () => {
    const { BlockServiceType } = await import("/frontend/app/store/services.ts");
    return await new BlockServiceType().CheckAgentStatusHooks(${JSON.stringify(target)});
})()`;

const inAppInstall = (target) => `(async () => {
    const { BlockServiceType } = await import("/frontend/app/store/services.ts");
    return await new BlockServiceType().InstallAgentStatusHooks(${JSON.stringify(target)});
})()`;

const inAppProfileList = `(async () => {
    const { RpcApi } = await import("/frontend/app/store/wshclientapi.ts");
    const { TabRpcClient } = await import("/frontend/app/store/wshrpcutil.ts");
    return await RpcApi.AgentProfileListCommand(TabRpcClient);
})()`;

const inAppCreateBlock = (meta) => `(async () => {
    const g = await import("/frontend/app/store/global.ts");
    return await g.createBlock({ meta: ${JSON.stringify(meta)} }, false, false);
})()`;

const inAppDeleteBlock = (blockId) => `(async () => {
    const { RpcApi } = await import("/frontend/app/store/wshclientapi.ts");
    const { TabRpcClient } = await import("/frontend/app/store/wshrpcutil.ts");
    await RpcApi.DeleteBlockCommand(TabRpcClient, { blockid: ${JSON.stringify(blockId)} });
    return true;
})()`;

const inAppBlockMeta = (blockId) => `(async () => {
    const { RpcApi } = await import("/frontend/app/store/wshclientapi.ts");
    const { TabRpcClient } = await import("/frontend/app/store/wshrpcutil.ts");
    const meta = await RpcApi.GetMetaCommand(TabRpcClient, { oref: ${JSON.stringify(`block:${blockId}`)} });
    return meta ?? null;
})()`;

const inAppPushModal = (name, props = {}) => `(async () => {
    const { modalsModel } = await import("/frontend/app/store/modalmodel.ts");
    modalsModel.pushModal(${JSON.stringify(name)}, ${JSON.stringify(props)});
    return true;
})()`;

const inAppCloseModals = `(async () => {
    const { modalsModel } = await import("/frontend/app/store/modalmodel.ts");
    let n = 0;
    while (modalsModel.hasOpenModals() && n < 10) { modalsModel.cancelTopModal() || modalsModel.popModal(); n++; }
    return n;
})()`;

const blockIdsProbe = `(() => [...document.querySelectorAll(".block[data-blockid]")].map((el) => el.getAttribute("data-blockid")))()`;

// 可见按钮文案计数（用于 New Agent 浮窗 / Overview 弹窗的 chip 断言）。
const chipCountsProbe = `(() => {
    const labels = ${JSON.stringify(ROW_LABELS)};
    const counts = {};
    const svg = {};
    for (const label of labels) { counts[label] = 0; svg[label] = 0; }
    for (const b of document.querySelectorAll("button")) {
        const text = (b.textContent || "").trim();
        if (!(text in counts)) continue;
        const r = b.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        counts[text] += 1;
        if (b.querySelector("svg") != null) svg[text] += 1;
    }
    return { counts, svg };
})()`;

const openAgentPopupJs = `(async () => {
    const bus = await import("/frontend/app/workspace/launch-popup-bus.ts");
    const anchor = { getBoundingClientRect: () => new DOMRect(380, 260, 8, 8) };
    bus.requestLaunchPopup({ mode: "agent", anchorEl: anchor, centered: true });
    return true;
})()`;

async function closeAllModals() {
    await evalJs(inAppCloseModals).catch(() => 0);
    await evalJs(`(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return true; })()`).catch(() => false);
    await sleep(350);
}

async function openAgentPopup() {
    await closeAllModals();
    await evalJs(openAgentPopupJs);
    return waitForProbe(client, chipCountsProbe, (v) => v != null && Object.values(v.counts ?? {}).some((n) => n > 0), {
        timeoutMs: 15000,
    });
}

async function clickButtonByText(text) {
    const ok = await evalJs(`(() => {
        const target = ${JSON.stringify(text)};
        for (const b of document.querySelectorAll("button")) {
            if ((b.textContent || "").trim() !== target) continue;
            const r = b.getBoundingClientRect();
            if (r.width < 4 || r.height < 4) continue;
            b.click();
            return true;
        }
        return false;
    })()`);
    await sleep(400);
    return ok === true;
}

/** 轮询 settings.json（wavesrv 异步落盘），返回最后一次读到的内容。 */
async function waitForSettings(predicate, timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
        last = readJsonFile(settingsPath);
        if (last != null && predicate(last)) return last;
        await sleep(300);
    }
    return last;
}

// ── fixture 与隔离目录（仅干净实例模式）─────────────────────────────────────

function buildFixtureDb() {
    mkdirSync(path.dirname(fixtureDbPath), { recursive: true });
    rmSync(fixtureDbPath, { force: true });
    const db = new DatabaseSync(fixtureDbPath);
    db.exec(`
        CREATE TABLE conversation_summaries (
            conversation_id TEXT PRIMARY KEY,
            title TEXT,
            last_modified_time TEXT,
            last_user_input_time TEXT,
            workspace_uris TEXT,
            parent_conversation_id TEXT,
            status TEXT
        )
    `);
    const stamp = new Date().toISOString().replace("T", " ").replace("Z", "+00:00");
    db.prepare(
        "INSERT INTO conversation_summaries (conversation_id, title, last_modified_time, last_user_input_time, workspace_uris, parent_conversation_id, status) VALUES (?, ?, ?, ?, ?, '', ?)"
    ).run(
        `verify-custom-${Date.now().toString(36)}`,
        "VerifyCustomSource session (R8 guard)",
        stamp,
        stamp,
        JSON.stringify([`file:///${repoRoot.replace(/\\/g, "/")}`]),
        "CASCADE_RUN_STATUS_IDLE"
    );
    db.close();
}

function prepareFixtures() {
    rmSync(profileDir, { recursive: true, force: true });
    rmSync(workDir, { recursive: true, force: true });
    mkdirSync(path.join(profileDir, "config"), { recursive: true });
    mkdirSync(opencodeCfgDir, { recursive: true });
    mkdirSync(geminiHooksDir, { recursive: true });
    mkdirSync(hookLogSandbox, { recursive: true });

    buildFixtureDb();

    // R8 fixture provider（启动前写入：provider 在 manager 构造时固定）。
    writeFileSync(
        settingsPath,
        `${JSON.stringify(
            {
                "agent:sessionproviders": {
                    [FIXTURE_SOURCE]: {
                        label: FIXTURE_LABEL,
                        type: "sqlite",
                        db: fixtureDbPath,
                        table: "conversation_summaries",
                        columns: {
                            id: "conversation_id",
                            title: "title",
                            updated: "last_modified_time",
                            created: "last_user_input_time",
                            project: "workspace_uris",
                            parentid: "parent_conversation_id",
                            status: "status",
                        },
                    },
                },
            },
            null,
            4
        )}\n`
    );

    // 旧版单数 plugin/ 文件（带集成 marker）→ 安装后应被清理。
    mkdirSync(path.dirname(opencodeLegacyPlugin), { recursive: true });
    writeFileSync(opencodeLegacyPlugin, "// SNORKELING_AGENT_STATUS_INTEGRATION_ID=opencode\nlegacy\n");

    // 预置一个用户自定义 hook 键：安装后必须原样保留。
    writeFileSync(
        path.join(geminiHooksDir, "hooks.json"),
        `${JSON.stringify(
            {
                // N-1203：agy 接受的合法结构 —— SessionStart 非工具事件要裸 handler，不能套 hooks 包装。
                "user-custom-hook": {
                    enabled: true,
                    SessionStart: [{ type: "command", command: "echo user-hook" }],
                },
            },
            null,
            4
        )}\n`
    );

    process.env.OPENCODE_CONFIG_DIR = opencodeCfgDir;
    process.env.ANTIGRAVITY_HOOKS_DIR = geminiHooksDir;
}

// ── 主流程 ─────────────────────────────────────────────────────────────────

async function main() {
    if (dry) {
        const syntax = await run(process.execPath, ["--check", path.join(here, "verify.mjs")]);
        check("dry-deps-resolve", syntax.code === 0, `syntax exit=${syntax.code}；lib/{cdp,launch,report,probes} 可直接加载`);
        reporter.finish({ skipped, cleanup: null, ledger: false });
        return;
    }

    if (!attach) {
        prepareFixtures();
        log(`fixtures ready: opencode=${opencodeCfgDir} antigravityHooks=${geminiHooksDir}`);
    } else {
        skipped.push("安装/合并类判据（--attach 的实例没有 OPENCODE_CONFIG_DIR / ANTIGRAVITY_HOOKS_DIR 隔离，不动真实配置）");
        skipped.push("R8 fixture 判据（provider 在 manager 构造时固定，attach 无法注入）");
    }

    instance = await ensureInstance({
        attach,
        cdpPort: CDP_PORT,
        vitePort: VITE_PORT,
        profile: PROFILE,
        resetProfile: false,
    });
    client = instance.client;
    const pages = await listPageTargets(ENDPOINT).catch(() => []);
    if (pages.length > 1) {
        client = (await pickLiveRenderer(pages, connectToTarget, ENDPOINT)).client;
    }
    await client.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    await dismissOnboarding(client, { log });
    await closeAllModals();
    log(`instance ready (${attach ? "attach" : "launch"})`);

    // ── G0 契约：OpenCode hook 路径 / 插件内容 / 模型发现 ─────────────────
    const opencodeStatus = await evalJs(inAppStatus("opencode"));
    const ocStatus = opencodeStatus?.statuses?.find((s) => (s.provider ?? "").toLowerCase() === "opencode");
    check(
        "opencode-hook-path-plugins-plural",
        ocStatus?.supported === true && normPath(ocStatus?.hookPath).endsWith("plugins/snorkeling-agent-status.ts"),
        `hookPath=${ocStatus?.hookPath}`
    );
    check(
        "opencode-hook-path-under-config-dir",
        normPath(ocStatus?.hookPath).startsWith(normPath(opencodeCfgDir)),
        `${normPath(ocStatus?.hookPath)} startsWith ${normPath(opencodeCfgDir)} (env 优先分支)`
    );

    if (!attach) {
        const ocInstall = await evalJs(inAppInstall("opencode"));
        const ocInstallPath = ocInstall?.[0]?.hookPath ?? ocStatus?.hookPath;
        check("opencode-install-writes-plugin", existsSync(ocInstallPath), `file=${ocInstallPath}`);
        const pluginSrc = existsSync(ocInstallPath) ? readFileSync(ocInstallPath, "utf8") : "";
        const hasEsm = /\bimport\b/.test(pluginSrc) && /\bexport\b/.test(pluginSrc);
        const missingEvents = PLUGIN_EVENTS.filter((evt) => !pluginSrc.includes(evt));
        check(
            "opencode-plugin-esm-events",
            hasEsm && missingEvents.length === 0,
            `esm=${hasEsm} missing=${JSON.stringify(missingEvents)} bytes=${pluginSrc.length}`
        );
        check("opencode-legacy-plugin-cleaned", !existsSync(opencodeLegacyPlugin), `legacy=${opencodeLegacyPlugin}`);
        const ocAfter = await evalJs(inAppStatus("opencode"));
        const ocAfterStatus = ocAfter?.statuses?.find((s) => (s.provider ?? "").toLowerCase() === "opencode");
        check(
            "opencode-check-current",
            ocAfterStatus?.current === true && ocAfterStatus?.needsInstall === false,
            `current=${ocAfterStatus?.current} needsInstall=${ocAfterStatus?.needsInstall}`
        );
    }

    // ── G0b 契约：Antigravity hooks.json 合并 / 守卫 / 模型 ─────────────────
    const agStatus = await evalJs(inAppStatus("antigravity"));
    const agStatusRow = agStatus?.statuses?.find((s) => (s.provider ?? "").toLowerCase() === "antigravity");
    check(
        "antigravity-status-supported",
        agStatusRow?.supported === true && normPath(agStatusRow?.hooksPath).endsWith("/hooks.json"),
        `supported=${agStatusRow?.supported} hooksPath=${agStatusRow?.hooksPath}`
    );
    check(
        "antigravity-hooks-path-isolated",
        normPath(agStatusRow?.hooksPath).startsWith(normPath(geminiHooksDir)),
        `${agStatusRow?.hooksPath} (ANTIGRAVITY_HOOKS_DIR 隔离生效)`
    );

    if (!attach) {
        const hooksBefore = readJsonFile(path.join(geminiHooksDir, "hooks.json")) ?? {};
        await evalJs(inAppInstall("antigravity"));
        const hooksAfter = readJsonFile(path.join(geminiHooksDir, "hooks.json")) ?? {};
        const userKeyKept = JSON.stringify(hooksAfter["user-custom-hook"]) === JSON.stringify(hooksBefore["user-custom-hook"]);
        const entry = hooksAfter["snorkeling-agentstatus"];
        const wantedEvents = ["SessionStart", "PreInvocation", "PreToolUse", "PostToolUse", "Stop"];
        const missing = wantedEvents.filter((evt) => !Array.isArray(entry?.[evt]) || entry[evt].length === 0);
        const commandsOk = wantedEvents.every((evt) =>
            (entry?.[evt] ?? []).some((item) => {
                // N-1203：非工具事件是裸 handler（command 在条目上），工具事件是 matcher+hooks 包装。
                if (typeof item?.command === "string" && item.command.includes("agentstatus")) {
                    return true;
                }
                return (item?.hooks ?? []).some(
                    (h) => typeof h?.command === "string" && h.command.includes("agentstatus")
                );
            })
        );
        check(
            "antigravity-install-preserves-user-hook",
            userKeyKept && Object.keys(hooksAfter).includes("user-custom-hook"),
            `userKeyKept=${userKeyKept} keys=${JSON.stringify(Object.keys(hooksAfter))}`
        );
        check(
            "antigravity-hooks-five-events",
            missing.length === 0 && commandsOk && entry?.enabled === true,
            `missing=${JSON.stringify(missing)} commandsOk=${commandsOk}`
        );
        const agAfter = await evalJs(inAppStatus("antigravity"));
        const agAfterRow = agAfter?.statuses?.find((s) => (s.provider ?? "").toLowerCase() === "antigravity");
        check(
            "antigravity-check-current",
            agAfterRow?.current === true && agAfterRow?.needsInstall === false,
            `current=${agAfterRow?.current} needsInstall=${agAfterRow?.needsInstall}`
        );

        // 守卫：脱离 WAVETERM_BLOCKID/JWT 直接执行一次 hook 脚本 → 立即 exit 0 且不产生副作用。
        const hookPath = agAfterRow?.hookPath ?? "";
        if (existsSync(hookPath) && hookPath.toLowerCase().endsWith(".ps1")) {
            const sandboxEnv = { ...process.env, LOCALAPPDATA: hookLogSandbox, TEMP: hookLogSandbox, TMP: hookLogSandbox };
            delete sandboxEnv.WAVETERM_BLOCKID;
            delete sandboxEnv.WAVETERM_JWT;
            const runAt = Date.now();
            const res = await run(
                "powershell",
                ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", hookPath, "working", "thinking"],
                { timeoutMs: 15000, env: sandboxEnv }
            );
            const elapsed = Date.now() - runAt;
            const logFile = path.join(hookLogSandbox, "snorkeling-agentstatus-hook.log");
            const logText = existsSync(logFile) ? readFileSync(logFile, "utf8") : "";
            const noPostGuard = !/\b(start provider|exec|wsh|report)\b/i.test(logText);
            check(
                "antigravity-hook-guard-exit0",
                res.code === 0 && elapsed < 10000 && noPostGuard,
                `exit=${res.code} ${elapsed}ms 守卫后无动作=${noPostGuard} log=${JSON.stringify(logText.trim().slice(0, 120))}`
            );
        } else {
            skipped.push(`antigravity-hook-guard-exit0：hookPath 不可执行（${hookPath}）`);
        }
    }

    // 模型发现（只读真实文件；隔离不影响 state / settings 读取）
    const profiles = await evalJs(inAppProfileList);
    const catalog = Array.isArray(profiles) ? profiles : [];
    const ocProfile = catalog.find((p) => (p.name ?? "").toLowerCase() === "opencode");
    const ocModels = ocProfile?.models ?? [];
    check(
        "opencode-models-from-state-json",
        ocModels.length > 0,
        `opencode.models=${ocModels.length} sample=${JSON.stringify(ocModels.slice(0, 3).map((m) => m.id))}`
    );
    const agProfile = catalog.find((p) => (p.name ?? "").toLowerCase() === "antigravity");
    const agModels = agProfile?.models ?? [];
    const agSettings = readJsonFile(path.join(process.env.USERPROFILE ?? "", ".gemini", "antigravity-cli", "settings.json"));
    const agDefaultModel =
        typeof agSettings?.model === "string" ? agSettings.model : (agSettings?.model?.name ?? "");
    check(
        "antigravity-models-discovered",
        agModels.length > 0 && (agDefaultModel === "" || agModels.some((m) => m.id === agDefaultModel)),
        `antigravity.models=${agModels.length} default=${JSON.stringify(agDefaultModel)} ids=${JSON.stringify(agModels.map((m) => m.id).slice(0, 4))}`
    );

    // ── G1 包 1：管理面板 6 行 + 启停开关 ─────────────────────────────────
    async function openSettingsModal() {
        await closeAllModals();
        await evalJs(inAppPushModal("AgentHookSettingsModal", {}));
        return waitForProbe(
            client,
            `(() => {
                const switches = [...document.querySelectorAll('[role="switch"]')];
                return {
                    count: switches.length,
                    rows: switches.map((sw) => {
                        const row = sw.closest("div.grid");
                        return {
                            aria: sw.getAttribute("aria-label") ?? "",
                            checked: sw.getAttribute("aria-checked"),
                            text: (row?.textContent ?? "").replace(/\\s+/g, " ").trim(),
                        };
                    }),
                };
            })()`,
            (v) => v != null && v.count >= ROW_LABELS.length,
            { timeoutMs: 20000 }
        );
    }

    const modalRows = await openSettingsModal();
    const rowByLabel = new Map();
    for (const row of modalRows?.rows ?? []) {
        const label = ROW_LABELS.find((l) => row.aria.includes(l));
        if (label != null) rowByLabel.set(label, row);
    }
    check(
        "settings-modal-lists-six-agents",
        ROW_LABELS.every((label) => rowByLabel.has(label)),
        `rows=${modalRows?.count} found=${JSON.stringify([...rowByLabel.keys()])}`
    );
    const rowDetailOk = ROW_LABELS.every((label) => {
        const row = rowByLabel.get(label);
        if (row == null) return false;
        const cmdHint = { Antigravity: "agy", OpenCode: "opencode", "Claude Code": "claude", Codex: "codex", Pi: "pi", Gemini: "gemini" }[label];
        const hasCli = row.text.includes(cmdHint) || /CLI|未检测|not detected/i.test(row.text);
        const hasHookCol = /最新|current|未安装|not installed|无需|no hook|安装|install|更新|update|修复|repair/i.test(row.text);
        return hasCli && hasHookCol;
    });
    check("settings-modal-row-cli-and-hook-columns", rowDetailOk, `每行 CLI 文案 + Hook 状态列=${rowDetailOk}`);
    await shot(client, "01-settings-modal");

    // 关闭 opencode 开关 → settings.json 落 disabled:true
    const toggledOff = await evalJs(`(() => {
        for (const sw of document.querySelectorAll('[role="switch"]')) {
            if (!(sw.getAttribute("aria-label") ?? "").includes("OpenCode")) continue;
            sw.click();
            return true;
        }
        return false;
    })()`);
    const settingsAfterOff = toggledOff === true ? await waitForSettings((s) => s?.["agent:profiles"]?.opencode?.disabled === true) : null;
    check(
        "toggle-off-writes-disabled",
        toggledOff === true && settingsAfterOff?.["agent:profiles"]?.opencode?.disabled === true,
        `click=${toggledOff} disabled=${JSON.stringify(settingsAfterOff?.["agent:profiles"]?.opencode?.disabled)} file=${settingsPath}`
    );
    await closeAllModals();

    // New Agent 浮窗：OpenCode 消失、其余仍在
    const popupAfterOff = await openAgentPopup();
    const countsOff = popupAfterOff?.counts ?? {};
    check(
        "launch-popup-hides-disabled",
        (countsOff.OpenCode ?? 0) === 0 && (countsOff.Antigravity ?? 0) >= 1 && (countsOff["Claude Code"] ?? 0) >= 1,
        `counts=${JSON.stringify(countsOff)}`
    );
    await shot(client, "02-launch-popup-opencode-off");

    // 定时任务编辑器：Agent 下拉不含 opencode
    await closeAllModals();
    await evalJs(
        inAppPushModal("ScheduledTaskEditorModal", {
            task: {
                id: "verify-1130",
                name: "verify-1130",
                enabled: true,
                prompt: "echo verify",
                mode: "headless",
                schedule: { type: "interval", intervalMs: 3600000 },
            },
            isNew: true,
            onSave: null,
        })
    );
    const schedSelect = await waitForProbe(
        client,
        `(() => {
            for (const sel of document.querySelectorAll("select")) {
                const values = [...sel.options].map((o) => o.value);
                if (values.includes("antigravity") || values.includes("codex")) {
                    return { values, labels: [...sel.options].map((o) => o.textContent.trim()) };
                }
            }
            return null;
        })()`,
        (v) => v != null,
        { timeoutMs: 20000 }
    );
    check(
        "sched-editor-hides-disabled",
        schedSelect != null && !schedSelect.values.includes("opencode") && schedSelect.values.includes("antigravity"),
        `values=${JSON.stringify(schedSelect?.values)}`
    );
    await closeAllModals();

    // Overview「＋ 新建 Agent」：chip 不含 OpenCode
    const overviewBlockId = await evalJs(inAppCreateBlock({ view: "sessionoverview" }));
    createdBlockIds.push(overviewBlockId);
    await sleep(2500);
    const addAgentClicked = await evalJs(`(() => {
        for (const b of document.querySelectorAll("button[aria-label]")) {
            const label = b.getAttribute("aria-label") ?? "";
            if (!/agent/i.test(label)) continue;
            const r = b.getBoundingClientRect();
            if (r.width < 4 || r.height < 4) continue;
            b.click();
            return label;
        }
        return null;
    })()`);
    const addAgentChips = await waitForProbe(
        client,
        `(() => {
            const boxes = [...document.querySelectorAll(".session-overview-add-agent-chips")];
            if (boxes.length === 0) return null;
            const names = [...boxes[0].querySelectorAll(".session-overview-add-agent-chip-btn")].map((b) => (b.textContent || "").trim());
            return { names };
        })()`,
        (v) => v != null,
        { timeoutMs: 20000 }
    );
    check(
        "overview-add-agent-hides-disabled",
        addAgentChips != null && !addAgentChips.names.includes("OpenCode") && addAgentChips.names.includes("Antigravity"),
        `click=${JSON.stringify(addAgentClicked)} chips=${JSON.stringify(addAgentChips?.names)}`
    );

    // Antigravity 品牌 SVG + 模型下拉真实模型（同一弹窗内点选）
    if (addAgentChips != null) {
        const selectAg = await evalJs(`(() => {
            for (const b of document.querySelectorAll(".session-overview-add-agent-chip-btn")) {
                if ((b.textContent || "").trim() !== "Antigravity") continue;
                b.click();
                return true;
            }
            return false;
        })()`);
        const modelState = await waitForProbe(
            client,
            `(() => {
                const sel = document.querySelector(".session-overview-add-agent-model-select");
                if (sel != null) return { kind: "select", values: [...sel.options].map((o) => o.value).filter((v) => v !== ""), texts: [...sel.options].map((o) => o.textContent.trim()) };
                const input = document.querySelector(".session-overview-add-agent-model-input");
                return input == null ? null : { kind: "input", placeholder: input.getAttribute("placeholder") ?? "" };
            })()`,
            (v) => v != null,
            { timeoutMs: 15000 }
        );
        const modelIds = modelState?.values ?? [];
        check(
            "overview-add-agent-antigravity-model-list",
            selectAg === true && modelState?.kind === "select" && modelIds.length > 0 && (agDefaultModel === "" || modelIds.includes(agDefaultModel)),
            `click=${selectAg} kind=${modelState?.kind} ids=${JSON.stringify(modelIds.slice(0, 4))} default=${JSON.stringify(agDefaultModel)}`
        );
        await shot(client, "03-overview-add-agent-antigravity");
    }
    await closeAllModals();

    // AI Sessions：禁用后来源筛选项与历史会话仍在
    const sessionsBlockId = await evalJs(inAppCreateBlock({ view: "aisessions" }));
    createdBlockIds.push(sessionsBlockId);
    const sessionsReady = await waitForProbe(
        client,
        `(() => {
            const rows = [...document.querySelectorAll("[data-session-key]")];
            const sourceTitles = [...document.querySelectorAll("button[title]")].map((b) => b.getAttribute("title"));
            return {
                rows: rows.length,
                keys: rows.slice(0, 40).map((r) => r.getAttribute("data-session-key")),
                hasOpencodeFilter: sourceTitles.includes("OpenCode"),
                hasAntigravityFilter: sourceTitles.includes("Antigravity"),
            };
        })()`,
        (v) => v != null && v.rows > 0,
        { timeoutMs: 60000 }
    );
    check(
        "aisessions-source-filter-keeps-disabled",
        sessionsReady?.hasOpencodeFilter === true,
        `OpenCode 来源筛选项=${sessionsReady?.hasOpencodeFilter} Antigravity=${sessionsReady?.hasAntigravityFilter}`
    );
    const opencodeRows = (sessionsReady?.keys ?? []).filter((k) => String(k).startsWith("opencode:"));
    check(
        "aisessions-opencode-rows-still-listed",
        opencodeRows.length > 0,
        `opencode rows in first page=${opencodeRows.length}/${sessionsReady?.rows}`
    );

    // 重新打开开关 → 浮窗恢复
    await closeAllModals();
    const modalRows2 = await openSettingsModal();
    const toggledOn = await evalJs(`(() => {
        for (const sw of document.querySelectorAll('[role="switch"]')) {
            if (!(sw.getAttribute("aria-label") ?? "").includes("OpenCode")) continue;
            sw.click();
            return true;
        }
        return false;
    })()`);
    const settingsAfterOn = toggledOn === true ? await waitForSettings((s) => s?.["agent:profiles"]?.opencode?.disabled !== true) : null;
    await closeAllModals();
    const popupAfterOn = await openAgentPopup();
    check(
        "toggle-on-restores",
        toggledOn === true &&
            settingsAfterOn?.["agent:profiles"]?.opencode?.disabled !== true &&
            (popupAfterOn?.counts?.OpenCode ?? 0) >= 1,
        `click=${toggledOn} disabled=${JSON.stringify(settingsAfterOn?.["agent:profiles"]?.opencode?.disabled)} popupOpenCode=${popupAfterOn?.counts?.OpenCode}`
    );

    // ── G2 包 3：Antigravity Logo / 启动 meta / 恢复命令 / R8 守卫 ─────────
    const agChipSvg = popupAfterOn?.svg?.Antigravity ?? 0;
    check("launch-popup-antigravity-brand-svg", (popupAfterOn?.counts?.Antigravity ?? 0) >= 1 && agChipSvg >= 1, `chips=${popupAfterOn?.counts?.Antigravity} svg=${agChipSvg}`);
    await shot(client, "04-launch-popup-antigravity");

    // 从浮窗真实启动 Antigravity 块 → meta 断言
    const beforeIds = await evalJs(blockIdsProbe);
    await clickButtonByText("Antigravity");
    const launched = await clickButtonByText("当前 Tab").then(async (ok) => (ok ? true : clickButtonByText("Current Tab")));
    const newBlockId = await waitForProbe(
        client,
        blockIdsProbe,
        (v) => Array.isArray(v) && v.some((id) => !beforeIds.includes(id)),
        { timeoutMs: 30000 }
    ).then((v) => (Array.isArray(v) ? v.find((id) => !beforeIds.includes(id)) : null));
    if (launched !== true || newBlockId == null) {
        skipped.push(`antigravity-launch-meta：浮窗启动按钮未命中（launched=${launched} block=${newBlockId}）`);
    } else {
        createdBlockIds.push(newBlockId);
        const meta = await evalJs(inAppBlockMeta(newBlockId));
        check(
            "antigravity-launch-meta",
            (meta?.["cmd"] ?? "") === "agy" &&
                (meta?.["agent:provider"] ?? "") === "antigravity" &&
                meta?.["agent:autoresume"] === true,
            `cmd=${JSON.stringify(meta?.["cmd"])} provider=${JSON.stringify(meta?.["agent:provider"])} autoresume=${JSON.stringify(meta?.["agent:autoresume"])}`
        );
        await shot(client, "05-antigravity-launch-meta");
    }

    // 会话恢复命令：优先取真实 antigravity 行；R8 用 fixture 行
    const restoreState = await evalJs(`(async () => {
        const utils = await import("/frontend/app/view/aisessions/utils.ts");
        const { AISessionsServiceType } = await import("/frontend/app/store/services.ts");
        const svc = new AISessionsServiceType();
        const list = await svc.List({ limit: 200, includeProjectPaths: true });
        const sessions = list?.sessions ?? list?.items ?? [];
        const ag = sessions.filter((s) => (s.source ?? "") === "antigravity");
        const custom = sessions.filter((s) => (s.source ?? "") === ${JSON.stringify(FIXTURE_SOURCE)});
        const first = ag[0];
        return {
            counts: { antigravity: ag.length, custom: custom.length, total: sessions.length },
            antigravity: first == null ? null : {
                id: first.id,
                projectPath: first.projectPath ?? null,
                resumable: utils.isResumableSource(first.source),
                command: utils.restoreCommandForSession(first),
            },
            custom: custom[0] == null ? null : {
                id: custom[0].id,
                resumable: utils.isResumableSource(custom[0].source),
                command: utils.restoreCommandForSession(custom[0]),
            },
        };
    })()`);

    if (restoreState?.antigravity == null) {
        skipped.push("aisessions-antigravity-resume-*：本机会话索引里没有 antigravity 会话（conversation_summaries.db 未产出可解析行）");
    } else {
        const ag = restoreState.antigravity;
        const cmdOk = ag.resumable === true && String(ag.command).startsWith("agy --conversation ") && String(ag.command).includes(ag.id);
        const cdOk = ag.projectPath == null || ag.projectPath === "" || String(ag.command).includes("cd ");
        check("aisessions-antigravity-restore-command", cmdOk && cdOk, `resumable=${ag.resumable} cmd=${JSON.stringify(String(ag.command).slice(0, 90))} projectPath=${JSON.stringify(ag.projectPath)}`);
        // 行内按钮：按来源筛出 antigravity 后，行内 Resume / 复制命令按钮各 ≥1
        await closeAllModals();
        const clickedFilter = await evalJs(`(() => {
            for (const b of document.querySelectorAll("button[title]")) {
                if ((b.getAttribute("title") ?? "") !== "Antigravity") continue;
                const r = b.getBoundingClientRect();
                if (r.width < 4 || r.height < 4) continue;
                b.click();
                return true;
            }
            return false;
        })()`);
        const agRows = await waitForProbe(
            client,
            `(() => {
                const rows = [...document.querySelectorAll('[data-session-key^="antigravity:"]')];
                if (rows.length === 0) return { rows: 0 };
                const first = rows[0];
                const buttons = [...first.querySelectorAll("button, [role=button]")];
                const resume = buttons.filter((b) => /恢复|Resume/.test((b.getAttribute("title") ?? "") + (b.getAttribute("aria-label") ?? "")) && !/复制|Copy/.test((b.getAttribute("title") ?? "") + (b.getAttribute("aria-label") ?? "")));
                const copy = buttons.filter((b) => /复制 resume|Copy resume/i.test((b.getAttribute("title") ?? "") + (b.getAttribute("aria-label") ?? "")));
                return { rows: rows.length, resume: resume.length, copy: copy.length };
            })()`,
            (v) => v != null && v.rows > 0,
            { timeoutMs: 30000 }
        );
        check(
            "aisessions-antigravity-resume-buttons",
            clickedFilter === true && (agRows?.resume ?? 0) >= 1 && (agRows?.copy ?? 0) >= 1,
            `filter=${clickedFilter} rows=${agRows?.rows} resume=${agRows?.resume} copy=${agRows?.copy}`
        );
        await shot(client, "06-antigravity-resume-buttons");
    }

    if (restoreState?.custom == null) {
        skipped.push("aisessions-r8-*：fixture custom-sqlite 会话未出现在索引里（检查 settings.json 预写与 db 路径）");
    } else {
        const custom = restoreState.custom;
        check(
            "aisessions-r8-unknown-source-empty-command",
            custom.resumable === false && custom.command === "",
            `resumable=${custom.resumable} command=${JSON.stringify(custom.command)}`
        );
        await closeAllModals();
        const clickedCustomFilter = await evalJs(`(() => {
            for (const b of document.querySelectorAll("button[title]")) {
                if ((b.getAttribute("title") ?? "") !== ${JSON.stringify(FIXTURE_LABEL)}) continue;
                const r = b.getBoundingClientRect();
                if (r.width < 4 || r.height < 4) continue;
                b.click();
                return true;
            }
            return false;
        })()`);
        const customRows = await waitForProbe(
            client,
            `(() => {
                const rows = [...document.querySelectorAll('[data-session-key]')];
                const target = rows.filter((r) => (r.getAttribute("data-session-key") ?? "").startsWith(${JSON.stringify(`${FIXTURE_SOURCE}:`)}));
                if (target.length === 0) return { rows: 0 };
                const first = target[0];
                const buttons = [...first.querySelectorAll("button, [role=button]")];
                const resumeLike = buttons.filter((b) => /恢复|Resume|复制 resume|Copy resume/i.test((b.getAttribute("title") ?? "") + (b.getAttribute("aria-label") ?? "")));
                return { rows: target.length, resumeLike: resumeLike.length, text: (first.textContent ?? "").includes("codex") };
            })()`,
            (v) => v != null && v.rows > 0,
            { timeoutMs: 30000 }
        );
        check(
            "aisessions-r8-unknown-source-no-resume",
            clickedCustomFilter === true && customRows != null && (customRows.resumeLike ?? 0) === 0 && customRows.text !== true,
            `filter=${clickedCustomFilter} rows=${customRows?.rows} resumeLike=${customRows?.resumeLike} codexText=${customRows?.text}`
        );
        await shot(client, "07-r8-unknown-source");
    }

    // ── G3（可选 --live）：真跑 opencode / agy 观察状态与模型 ─────────────
    if (!live) {
        skipped.push("live-*：默认不真跑 agent（加 --live 才执行，会消耗模型额度）");
    } else {
        const opencodeLive = await liveRunAgent("OpenCode", "opencode-live");
        check(
            "opencode-live-status-chip",
            opencodeLive != null && opencodeLive.sawWorking && opencodeLive.sawIdleOrDone,
            `states=${JSON.stringify(opencodeLive?.states ?? [])} model=${JSON.stringify(opencodeLive?.modelText ?? "")}`
        );
        check(
            "opencode-live-model-row",
            opencodeLive != null && (opencodeLive.modelText ?? "").trim() !== "",
            `modelText=${JSON.stringify(opencodeLive?.modelText ?? "")}`
        );
        const agLive = await liveRunAgent("Antigravity", "antigravity-live");
        check(
            "antigravity-live-status-chip",
            agLive != null && (agLive.sawWorking || agLive.states.length > 0),
            `states=${JSON.stringify(agLive?.states ?? [])}`
        );
    }

    // 先删本台创建的块（不碰用户块），再收尾。
    for (const blockId of createdBlockIds) {
        await evalJs(inAppDeleteBlock(blockId)).catch(() => false);
    }
    await sleep(500);

    reporter.finish({
        skipped,
        cleanup: keepOpen ? null : instance.cleanup,
        ledger: true,
    });
}

/**
 * live：从 New Agent 浮窗启动 + 送一条最小消息 + 轮询状态 chip。
 * 只读 DOM；结束后删块。返回 {states, sawWorking, sawIdleOrDone, modelText}。
 */
async function liveRunAgent(chipLabel, tag) {
    await closeAllModals();
    const beforeIds = await evalJs(blockIdsProbe);
    const popup = await openAgentPopup();
    if ((popup?.counts?.[chipLabel] ?? 0) < 1) {
        skipped.push(`live-${tag}：浮窗里没有 ${chipLabel} chip（CLI 未探测到）`);
        return null;
    }
    await clickButtonByText(chipLabel);
    const launched = (await clickButtonByText("当前 Tab")) || (await clickButtonByText("Current Tab"));
    const blockId = await waitForProbe(
        client,
        blockIdsProbe,
        (v) => Array.isArray(v) && v.some((id) => !beforeIds.includes(id)),
        { timeoutMs: 30000 }
    ).then((v) => (Array.isArray(v) ? v.find((id) => !beforeIds.includes(id)) : null));
    if (launched !== true || blockId == null) {
        skipped.push(`live-${tag}：启动按钮未命中（launched=${launched}）`);
        return null;
    }
    createdBlockIds.push(blockId);
    // 等 agent 起来再发一句话
    await sleep(8000);
    const sendOk = await evalJs(`(async () => {
        const { RpcApi } = await import("/frontend/app/store/wshclientapi.ts");
        const { TabRpcClient } = await import("/frontend/app/store/wshrpcutil.ts");
        try {
            await RpcApi.AgentSendCommand(TabRpcClient, { blockid: ${JSON.stringify(blockId)}, message: "Reply with exactly: VERIFY_OK" });
            return true;
        } catch (err) { return String(err && err.message ? err.message : err); }
    })()`);
    log(`live ${tag}: block=${blockId} send=${JSON.stringify(sendOk)}`);
    const states = [];
    let modelText = "";
    const deadline = Date.now() + 180000;
    while (Date.now() < deadline) {
        const snap = await evalJs(`(() => {
            const block = document.querySelector('[data-blockid="${blockId}"]');
            if (block == null) return null;
            const text = (block.textContent ?? "").replace(/\\s+/g, " ").trim();
            return {
                text: text.slice(0, 400),
                status: [...block.querySelectorAll("[data-agent-status], [data-status]")].map((e) => e.getAttribute("data-agent-status") ?? e.getAttribute("data-status")),
            };
        })()`);
        if (snap != null) {
            for (const s of snap.status ?? []) if (s != null && !states.includes(s)) states.push(s);
            const m = snap.text.match(/[a-z0-9._-]+\/[a-z0-9._-]+/i);
            if (m != null) modelText = m[0];
            const hasIdle = states.some((s) => /idle|done/i.test(s));
            const hasWorking = states.some((s) => /working|thinking|tool/i.test(s));
            if (hasWorking && hasIdle) break;
        }
        await sleep(3000);
    }
    await shot(client, `08-${tag}`);
    return {
        states,
        sawWorking: states.some((s) => /working|thinking|tool/i.test(s)),
        sawIdleOrDone: states.some((s) => /idle|done/i.test(s)),
        modelText,
    };
}

main().catch((err) => {
    reporter.fatal(err, { cleanup: keepOpen ? null : (instance?.cleanup ?? null) });
});
