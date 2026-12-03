#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Antigravity hooks.json 结构校验台（离线，不启动 GUI、不花模型额度）。
//
//   node scripts/verify/antigravity-hooks-format/verify.mjs           # 校验黄金夹具
//   node scripts/verify/antigravity-hooks-format/verify.mjs --dry     # 只解析依赖
//   node scripts/verify/antigravity-hooks-format/verify.mjs --agy <path>   # 指定 agy 可执行文件
//
// 为什么要这个台：N-1203 的根因是「Snorkeling 写进 ~/.gemini/config/hooks.json 的结构 agy 拒绝，
// 整个文件被跳过」——hook 一次都没触发，状态永远不更新。agy 自带 `plugin validate`，
// 它用**同一个 loader** 读 hooks.json，所以只需把夹具包成临时插件跑一遍，就能离线拿到
// 「这个结构 agy 认不认」的机器答案。
//
// 单一路径真源：pkg/agentstatus/fixtures/antigravity-hooks-entry.json
//   - Go 侧 TestAntigravityHookEntryMatchesGoldenShape 断言生成结构与它一致
//   - 本台把它交给真 agy 校验 → 两侧夹住，任一侧漂移都会红
//
// 关键结构约定（2026-12-03 用 agy 1.5.22 逐变体验证）：
//   PreToolUse / PostToolUse → { matcher, hooks: [{ type, command, timeout }] }
//   SessionStart / PreInvocation / Stop → 裸 handler { type, command, timeout }
//   （给非工具事件套 matcher/hooks 包装 → agy 报 “command hook must specify 'command'”，整个文件被跳过）
//
// 退出码：0 全绿 / 1 断言失败 / 2 环境错误（找不到 agy / 夹具缺失）。

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createReporter, repoRoot } from "../lib/report.mjs";

const AREA = "antigravity-hooks-format";
const fixturePath = path.join(repoRoot, "pkg", "agentstatus", "fixtures", "antigravity-hooks-entry.json");
const workDir = path.join(repoRoot, "tmp", "antigravity-hooks-format");

const argv = process.argv.slice(2);
const dry = argv.includes("--dry");
const agyArgIdx = argv.indexOf("--agy");
const agyArg = agyArgIdx >= 0 ? argv[agyArgIdx + 1] : "";

const reporter = createReporter({ area: AREA, mode: "offline" });

function failEnv(message) {
    reporter.fatal(new Error(message), { cleanup: () => rmSync(workDir, { recursive: true, force: true }) });
}

function findAgy() {
    if (agyArg) {
        return existsSync(agyArg) ? agyArg : "";
    }
    if (process.env.AGY_BIN && existsSync(process.env.AGY_BIN)) {
        return process.env.AGY_BIN;
    }
    try {
        const out = execFileSync("where.exe", ["agy"], { encoding: "utf8", timeout: 10000, windowsHide: true });
        const first = out.split(/\r?\n/).map((s) => s.trim()).find((s) => s && existsSync(s));
        if (first) {
            return first;
        }
    } catch {
        // fall through to well-known locations
    }
    const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
    const candidates = [
        "D:\\Apps\\agy\\bin\\agy.exe",
        path.join(home, ".gemini", "antigravity-cli", "bin", "agy.exe"),
        path.join(home, ".local", "bin", "agy"),
        "/usr/local/bin/agy",
        "/opt/homebrew/bin/agy",
    ];
    return candidates.find((p) => p && existsSync(p)) ?? "";
}

function readFixture() {
    if (!existsSync(fixturePath)) {
        return null;
    }
    try {
        return JSON.parse(readFileSync(fixturePath, "utf8"));
    } catch {
        return null;
    }
}

/** 夹具里的 <CMD> 是占位符；agy 校验不执行命令，但填一个真实形状的 shell 命令更贴近实际。 */
function materializeFixture(fixture) {
    const text = JSON.stringify(fixture).replaceAll("<CMD>", "echo snorkeling-agent-status");
    return JSON.parse(text);
}

function buildPluginDir(fixture) {
    rmSync(workDir, { recursive: true, force: true });
    mkdirSync(workDir, { recursive: true });
    writeFileSync(
        path.join(workDir, "plugin.json"),
        `${JSON.stringify({ name: "snorkeling-hooks-format-check", version: "0.0.1", description: "temp validation fixture" }, null, 2)}\n`
    );
    writeFileSync(path.join(workDir, "hooks.json"), `${JSON.stringify(materializeFixture(fixture), null, 4)}\n`);
    return workDir;
}

function runValidate(agy, dir) {
    try {
        const out = execFileSync(agy, ["plugin", "validate", dir, "--strict"], {
            encoding: "utf8",
            timeout: 60000,
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
        });
        return { code: 0, out };
    } catch (err) {
        const out = `${err?.stdout ?? ""}${err?.stderr ?? ""}`;
        return { code: typeof err?.status === "number" ? err.status : 1, out };
    }
}

const fixture = readFixture();
if (fixture == null) {
    failEnv(`missing or invalid fixture: ${fixturePath}`);
}
const agy = findAgy();
if (!agy) {
    failEnv("agy binary not found (pass --agy <path> or set AGY_BIN)");
}

if (dry) {
    reporter.log(`agy: ${agy}`);
    reporter.log(`fixture: ${fixturePath}`);
    reporter.check("deps-resolve", true, "agy + fixture resolved (plugin validate not run)");
    reporter.finish({ cleanup: null });
    process.exit(0);
}

const entry = fixture["snorkeling-agentstatus"] ?? {};
const toolEvents = ["PreToolUse", "PostToolUse"];
const plainEvents = ["SessionStart", "PreInvocation", "Stop"];

reporter.check(
    "fixture-has-five-events",
    [...toolEvents, ...plainEvents].every((evt) => Array.isArray(entry[evt]) && entry[evt].length > 0),
    `events=${JSON.stringify(Object.keys(entry))}`
);
reporter.check(
    "fixture-tool-events-wrapped",
    toolEvents.every((evt) =>
        (entry[evt] ?? []).every((rule) => typeof rule?.matcher === "string" && Array.isArray(rule?.hooks) && rule.hooks.length > 0)
    ),
    "PreToolUse/PostToolUse must be { matcher, hooks: [...] }"
);
reporter.check(
    "fixture-plain-events-bare-handlers",
    plainEvents.every((evt) => (entry[evt] ?? []).every((h) => typeof h?.command === "string" && h?.hooks === undefined)),
    "SessionStart/PreInvocation/Stop must be bare { type, command, timeout } handlers"
);

const dir = buildPluginDir(fixture);
const result = runValidate(agy, dir);
reporter.log(`agy plugin validate exit=${result.code}`);
const compact = result.out.replace(/\r/g, "").split("\n").filter((l) => l.trim()).join("\n");
reporter.check("agy-validate-exit-0", result.code === 0, compact.slice(0, 2000));
reporter.check("agy-validate-no-invalid-hook", !/invalid hook/i.test(result.out), compact.slice(0, 2000));
reporter.check("agy-validate-loaded-one-hook", /hooks 1\b/.test(result.out), compact.slice(0, 2000));

rmSync(workDir, { recursive: true, force: true });
reporter.finish({ cleanup: null });
