#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 定时任务 send 模式真机验证台（12-07-schedtask-send-mode）。
//
// 为什么要有这个台子：send 模式的三条判据都落在真实后端——resolver 读真实块表、
// AgentSendCommand 往真实 PTY 注入（quiet 等待 + bracketed paste + 提交确认）、
// per-task in-flight 守卫在真实 RPC 并发下才成立。单测锁的是纯逻辑与 DTO，
// 锁不到「块真的收到文字、块数真的不变、并发第二发真的 skipped」。
//
// 播种/断言手法与 scheduled-hero 台同源：in-page `import()` 调 RpcApi + createBlock。
// 目标块固定为 meta 显式 cmd.exe 的 term 块（确定性 shell，不依赖默认 shell 配置）。
//
// 断言：
//   1. sched-clean-start           清掉既有定时任务（干净起点）
//   2. target-block-live           目标 term 块建出来（blockid 非空）
//   3. block-count-baseline        目标 Tab 块数基线
//   4. create-send-task            create mode=send + block → 返回 task.block 一致
//   5. list-json-block-roundtrip   ScheduledTaskListCommand 回来带 block 字段（持久化 + wire 字段）
//   6. run-first-success           run → status=success + output="sent to block <id>"
//   7. prompt-in-term              目标块 term 尾部出现 SEND_PROBE_OK（真注入 + 真回车）
//   8. block-count-unchanged       run 前后目标 Tab 块数不变（send 绝不新建块）
//   9. run-concurrent-skipped      长输出占住 TUI 时并发第二发 → skipped + "previous run in flight"
//  10. error-not-found             不存在的 blockid → status=error + E_NOT_FOUND + 任务名 + 期望 block
//  11. cli-help-send               `wsh scheduledtask create --help` 含 --block，主帮助含 send
//
// 用法：
//   node scripts/verify/scheduled-send/verify.mjs              # 干净实例 → 跑 → 自动关
//   node scripts/verify/scheduled-send/verify.mjs --attach      # 复用已起实例（迭代用）
//   node scripts/verify/scheduled-send/verify.mjs --keep-open
//   node scripts/verify/scheduled-send/verify.mjs --rebuild-wsh
//   node scripts/verify/scheduled-send/verify.mjs --dry         # 只解析依赖
// 退出码：0 全绿 / 1 断言失败 / 2 环境错误

import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { connectToTarget, listPageTargets } from "../lib/cdp.mjs";
import { ensureInstance, DEFAULTS, dismissOverlays, waitForReady } from "../lib/launch.mjs";
import { createReporter } from "../lib/report.mjs";
import { dismissOnboarding, pickLiveRenderer, sleep } from "../lib/probes.mjs";

const AREA = "scheduled-send";
const argv = process.argv.slice(2);
const attach = argv.includes("--attach");
const keepOpen = argv.includes("--keep-open");
const dry = argv.includes("--dry");
const rebuildWsh = argv.includes("--rebuild-wsh");

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");
const workDir = path.join(repoRoot, "tmp", `verify-${AREA}`);
const wshExe = path.join(workDir, "wsh.exe");

const reporter = createReporter({ area: AREA, mode: attach ? "attach" : "launch+reset" });
let instance = null;
let client = null;

function run(bin, args, { timeoutMs = 120000 } = {}) {
    return new Promise((resolve) => {
        execFile(bin, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
            resolve({ code: err == null ? 0 : err.code ?? 1, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
        });
    });
}

/** 用当前源码重编 wsh（--block 帮助文本与 CLI 校验是本包的判据之一）。 */
async function ensureWsh() {
    mkdirSync(workDir, { recursive: true });
    if (existsSync(wshExe) && !rebuildWsh) {
        reporter.log(`wsh.exe exists: ${wshExe}`);
        return;
    }
    reporter.log("building wsh.exe (go build ./cmd/wsh)…");
    const res = await new Promise((resolve) => {
        execFile(
            "powershell",
            [
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                `. .\\scripts\\use-local-env.ps1 -Quiet; go build -o tmp/verify-${AREA}/wsh.exe ./cmd/wsh`,
            ],
            { cwd: repoRoot, timeout: 600000, windowsHide: true },
            (err, stdout, stderr) => resolve({ code: err == null ? 0 : 1, stdout, stderr })
        );
    });
    if (res.code !== 0 || !existsSync(wshExe)) {
        throw new Error(`go build wsh 失败 (exit=${res.code}): ${res.stderr || res.stdout}`);
    }
    reporter.log(`wsh.exe built: ${wshExe}`);
}

if (dry) {
    reporter.log("dry-run: 依赖解析成功（未启动 GUI）");
    reporter.check("deps-resolve", true, "lib/{cdp,launch,report,probes}.mjs");
    reporter.finish({ cleanup: null });
}

try {
    const endpoint = `http://127.0.0.1:${DEFAULTS.cdpPort}`;
    if (attach) {
        const pages = await listPageTargets(endpoint);
        if (pages.length === 0) throw new Error(`attach: ${endpoint} 没有 page target`);
        client = (await pickLiveRenderer(pages, connectToTarget, endpoint)).client;
        instance = { client, spawned: false, cleanup: () => client.close() };
    } else {
        instance = await ensureInstance({ attach, resetProfile: true });
        client = instance.client;
        const pages = await listPageTargets(endpoint);
        if (pages.length > 1) {
            client = (await pickLiveRenderer(pages, connectToTarget, endpoint)).client;
        }
    }
    await client.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    if (!attach) {
        await waitForReady(client);
    }
    await dismissOverlays(client).catch(() => []);
    await dismissOnboarding(client, { log: reporter.log }).catch(() => {});
    reporter.log(`instance ready (${attach ? "attach" : "launch"})`);

    // ── S0. 清掉既有定时任务（历次失败跑残留会干扰 list/run 断言）────────────
    const purged = await client.evaluate(`(async () => {
        try {
            const { RpcApi } = await import("/frontend/app/store/wshclientapi.ts");
            const { TabRpcClient } = await import("/frontend/app/store/wshrpcutil.ts");
            const list = await RpcApi.ScheduledTaskListCommand(TabRpcClient);
            for (const task of Array.isArray(list) ? list : []) {
                await RpcApi.ScheduledTaskDeleteCommand(TabRpcClient, task.id);
            }
            return { ok: true, removed: Array.isArray(list) ? list.length : 0 };
        } catch (err) {
            return { ok: false, err: String(err && err.message ? err.message : err) };
        }
    })()`);
    reporter.check("sched-clean-start", purged?.ok === true, `清掉既有任务 ${purged?.removed ?? "?"} 个`);

    // ── S1. 目标块：显式 cmd.exe 的 term 块（确定性 shell）──────────────────
    // meta 形状与 buildAgentBlockMeta 对齐（view/controller/cmd/cmd:shell/cmd:runonstart），
    // 只是不带 agent:* 身份 —— send 的显式 block 目标接受普通 term 块。
    const target = await client.evaluate(`(async () => {
        const out = { ok: false, blockId: "", tabId: "", err: "" };
        try {
            const globalMod = await import("/frontend/app/store/global.ts");
            out.blockId = await globalMod.createBlock(
                {
                    meta: {
                        view: "term",
                        controller: "cmd",
                        cmd: "cmd.exe",
                        "cmd:shell": false,
                        "cmd:runonstart": true,
                        "cmd:jwt": true,
                    },
                },
                false,
                false
            );
            const storeMod = await import("/frontend/app/store/jotaiStore.ts");
            const ws = storeMod.globalStore.get(globalMod.atoms.workspace);
            out.tabId = (ws?.tabids ?? [])[0] ?? "";
            out.ok = out.blockId != null && out.tabId !== "";
        } catch (err) {
            out.err = String(err && err.message ? err.message : err);
        }
        return out;
    })()`);
    if (target?.ok !== true) throw new Error(`播种目标 term 块失败: ${JSON.stringify(target)}`);
    const targetBlockId = target.blockId;
    const targetTabId = target.tabId;
    reporter.log(`target term block ${targetBlockId} in tab ${targetTabId}`);
    // 让控制器起来并打印首个提示符（send 的 quiet 判定才能有基线）。
    await sleep(2500);

    const countBlocks = () =>
        client.evaluate(`(async () => {
            try {
                const { RpcApi } = await import("/frontend/app/store/wshclientapi.ts");
                const { TabRpcClient } = await import("/frontend/app/store/wshrpcutil.ts");
                const globalMod = await import("/frontend/app/store/global.ts");
                const storeMod = await import("/frontend/app/store/jotaiStore.ts");
                const ws = storeMod.globalStore.get(globalMod.atoms.workspace);
                const list = await RpcApi.BlocksListCommand(TabRpcClient, { workspaceid: ws?.oid ?? "" });
                const inTab = (Array.isArray(list) ? list : []).filter((b) => b.tabid === ${JSON.stringify(targetTabId)});
                return { ok: true, count: inTab.length };
            } catch (err) {
                return { ok: false, err: String(err && err.message ? err.message : err) };
            }
        })()`);

    const baseline = await countBlocks();
    reporter.check("target-block-live", targetBlockId.length > 0, `blockid=${targetBlockId}`);
    reporter.check("block-count-baseline", baseline?.ok === true && baseline.count >= 1, `tab 块数=${baseline?.count ?? "?"}`);

    // ── S2. create send 任务 + 持久化 round-trip ────────────────────────────
    const created = await client.evaluate(`(async () => {
        try {
            const { RpcApi } = await import("/frontend/app/store/wshclientapi.ts");
            const { TabRpcClient } = await import("/frontend/app/store/wshrpcutil.ts");
            const task = await RpcApi.ScheduledTaskCreateCommand(TabRpcClient, {
                id: "verify-send-" + Date.now(),
                name: "verify-send-probe",
                enabled: false,
                prompt: "echo SEND_PROBE_OK",
                mode: "send",
                block: ${JSON.stringify(targetBlockId)},
                schedule: { type: "interval", intervalMs: 300000 },
            });
            const list = await RpcApi.ScheduledTaskListCommand(TabRpcClient);
            const found = (Array.isArray(list) ? list : []).find((t) => t.id === task?.id) ?? null;
            return { ok: true, task, found };
        } catch (err) {
            return { ok: false, err: String(err && err.message ? err.message : err) };
        }
    })()`);
    const sendTaskId = created?.task?.id ?? "";
    reporter.check(
        "create-send-task",
        created?.ok === true && created.task?.mode === "send" && created.task?.block === targetBlockId,
        `task=${sendTaskId} mode=${created?.task?.mode ?? "?"} block=${created?.task?.block ?? "?"}`
    );
    reporter.check(
        "list-json-block-roundtrip",
        created?.found?.block === targetBlockId && created?.found?.mode === "send",
        `list 回来 block=${created?.found?.block ?? "?"} mode=${created?.found?.mode ?? "?"}`
    );

    // ── S3. 首发：真实注入 + 真回车 + 块数不变 ──────────────────────────────
    // enabled=false：任务只被手动 run，不让 5m 计时器参与本轮断言。
    const firstRun = await client.evaluate(`(async () => {
        try {
            const { RpcApi } = await import("/frontend/app/store/wshclientapi.ts");
            const { TabRpcClient } = await import("/frontend/app/store/wshrpcutil.ts");
            const res = await RpcApi.ScheduledTaskRunCommand(TabRpcClient, ${JSON.stringify(sendTaskId)}, { timeout: 120000 });
            return { ok: true, res };
        } catch (err) {
            return { ok: false, err: String(err && err.message ? err.message : err) };
        }
    })()`);
    const run = firstRun?.res;
    reporter.check(
        "run-first-success",
        firstRun?.ok === true && run?.status === "success" && String(run?.output ?? "") === `sent to block ${targetBlockId}`,
        `status=${run?.status ?? firstRun?.err ?? "?"} output=${run?.output ?? "?"}`
    );

    const termTail = await client.evaluate(`(async () => {
        try {
            const { RpcApi } = await import("/frontend/app/store/wshclientapi.ts");
            const { TabRpcClient } = await import("/frontend/app/store/wshrpcutil.ts");
            const rtn = await RpcApi.DebugTermCommand(
                TabRpcClient,
                { blockid: ${JSON.stringify(targetBlockId)}, size: 8000 },
                { timeout: 5000 }
            );
            return { ok: true, data64: rtn?.data64 ?? "" };
        } catch (err) {
            return { ok: false, err: String(err && err.message ? err.message : err) };
        }
    })()`);
    const tailText = termTail?.ok === true ? Buffer.from(termTail.data64 ?? "", "base64").toString("utf8") : "";
    reporter.check(
        "prompt-in-term",
        tailText.includes("SEND_PROBE_OK"),
        termTail?.ok === true ? `term 尾部 ${tailText.length}B，命中 SEND_PROBE_OK=${tailText.includes("SEND_PROBE_OK")}` : `debugterm 失败: ${termTail?.err}`
    );

    const afterRun = await countBlocks();
    reporter.check(
        "block-count-unchanged",
        afterRun?.ok === true && afterRun.count === baseline?.count,
        `run 前=${baseline?.count ?? "?"} run 后=${afterRun?.count ?? "?"}`
    );

    // ── S4. 并发守卫：让 TUI 持续输出（quiet 永不成立）→ 第一发卡在 wait ──────
    // 第二发紧接着打进来，必须 skipped（不排队）；第一发最终以 error 收场
    // （E_AGENT_NOT_READY/等待超时都是可接受的"没发出去"），守卫本身是本条判据。
    const busyPrompt = "for /l %i in (1,1,600000) do @echo SEND_BUSY_OUTPUT";
    const guard = await client.evaluate(`(async () => {
        const out = { ok: false, first: null, second: null, err: "" };
        try {
            const { RpcApi } = await import("/frontend/app/store/wshclientapi.ts");
            const { TabRpcClient } = await import("/frontend/app/store/wshrpcutil.ts");
            const id = "verify-send-guard-" + Date.now();
            await RpcApi.ScheduledTaskCreateCommand(TabRpcClient, {
                id,
                name: "verify-send-guard",
                enabled: false,
                prompt: ${JSON.stringify(busyPrompt)},
                mode: "send",
                block: ${JSON.stringify(targetBlockId)},
                schedule: { type: "interval", intervalMs: 300000 },
            });
            const firstPromise = RpcApi.ScheduledTaskRunCommand(TabRpcClient, id, { timeout: 180000 });
            // 给第一发 3s 进入 AgentSendCommand 的 quiet 等待，再打第二发。
            await new Promise((r) => setTimeout(r, 3000));
            const second = await RpcApi.ScheduledTaskRunCommand(TabRpcClient, id, { timeout: 30000 });
            const first = await firstPromise;
            out.first = first;
            out.second = second;
            out.ok = true;
            await RpcApi.ScheduledTaskDeleteCommand(TabRpcClient, id);
        } catch (err) {
            out.err = String(err && err.message ? err.message : err);
        }
        return out;
    })()`);
    const second = guard?.second;
    reporter.check(
        "run-concurrent-skipped",
        guard?.ok === true && second?.status === "skipped" && String(second?.output ?? "") === "previous run in flight",
        guard?.ok === true
            ? `second status=${second?.status ?? "?"} output=${second?.output ?? "?"}; first status=${guard.first?.status ?? "?"}`
            : `并发取证失败: ${guard?.err}`
    );
    if (guard?.ok === true && guard.first?.status === "success") {
        reporter.log("note: 第一发在 3s 内已完成（TUI 未持续输出），并发窗口未覆盖 —— 记录但不判失败");
    }

    // ── S5. 目标块不存在：E_NOT_FOUND（不猜、不偷偷新建块）─────────────────
    const missing = await client.evaluate(`(async () => {
        try {
            const { RpcApi } = await import("/frontend/app/store/wshclientapi.ts");
            const { TabRpcClient } = await import("/frontend/app/store/wshrpcutil.ts");
            const id = "verify-send-missing-" + Date.now();
            await RpcApi.ScheduledTaskCreateCommand(TabRpcClient, {
                id,
                name: "verify-send-missing",
                enabled: false,
                prompt: "echo NOPE",
                mode: "send",
                block: "block-does-not-exist-xyz",
                schedule: { type: "interval", intervalMs: 300000 },
            });
            const res = await RpcApi.ScheduledTaskRunCommand(TabRpcClient, id, { timeout: 60000 });
            const list = await RpcApi.ScheduledTaskListCommand(TabRpcClient);
            const still = (Array.isArray(list) ? list : []).some((t) => t.id === id);
            await RpcApi.ScheduledTaskDeleteCommand(TabRpcClient, id);
            return { ok: true, res, still };
        } catch (err) {
            return { ok: false, err: String(err && err.message ? err.message : err) };
        }
    })()`);
    const missingErr = String(missing?.res?.error ?? "");
    reporter.check(
        "error-not-found",
        missing?.ok === true &&
            missing.res?.status === "error" &&
            missingErr.includes("E_NOT_FOUND") &&
            missingErr.includes("verify-send-missing") &&
            missingErr.includes("block-does-not-exist-xyz"),
        `status=${missing?.res?.status ?? missing?.err ?? "?"} error=${missingErr.slice(0, 200)}`
    );

    // ── S6. CLI 帮助面（真机 wsh.exe，走当前源码）───────────────────────────
    try {
        await ensureWsh();
        const createHelp = await run(wshExe, ["scheduledtask", "create", "--help"]);
        const mainHelp = await run(wshExe, ["scheduledtask", "--help"]);
        reporter.check(
            "cli-help-send",
            createHelp.code === 0 &&
                mainHelp.code === 0 &&
                createHelp.stdout.includes("--block") &&
                /send/.test(mainHelp.stdout) &&
                mainHelp.stdout.includes("EXISTING agent block"),
            `create --help 含 --block=${createHelp.stdout.includes("--block")}；主帮助含 send=${/send/.test(mainHelp.stdout)}`
        );
    } catch (err) {
        reporter.check("cli-help-send", false, `wsh 构建/执行失败: ${err.message}`);
    }

    reporter.finish({
        skipped: [
            "tab+hero 目标解析（真机）：需要在隔离 profile 里造带 hero meta 的 agent 块（hero 名册为开发机数据），由 TestResolveSendTargetByTabHero / TestResolveSendTargetMultipleCandidatesError 单测覆盖",
            "agent TUI（pi）目标（真机）：send 的注入链路与 agent-resume / commontext 台共用 AgentSendCommand；本台用确定性 cmd.exe term 块验证注入 + 回车 + 块数不变，避免模型调用与 pi 启动期抖动",
            "5m 周期自动触发（真机）：本台用 enabled=false + 手动 run 取证，周期语义由 scheduler 既有台覆盖",
        ],
        cleanup: () => {
            client?.close?.();
            if (instance?.spawned && !keepOpen) instance.cleanup?.();
        },
    });
} catch (err) {
    reporter.fatal(err, {
        cleanup: () => {
            client?.close?.();
            if (instance?.spawned && !keepOpen) instance?.cleanup?.();
        },
    });
}
