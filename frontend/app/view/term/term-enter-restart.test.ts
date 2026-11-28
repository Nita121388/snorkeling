// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { shouldRestartControllerOnEnter } from "./term-enter-restart";

describe("shouldRestartControllerOnEnter", () => {
    // R1: 只有确定 done + agent 非 working 才允许 Enter 重启块。
    it("restarts only on explicit done with an idle agent", () => {
        expect(shouldRestartControllerOnEnter("done", false)).toBe(true);
    });

    // 回归红证：首屏 controllerstatus 事件丢失时 shellProcStatus 停在 init。
    // 旧实现把 init 当 done 处理，按 Enter 直接 SIGTERM 掉刚启动的 pi。
    it("never restarts from init (stale/unknown status must not kill a live agent)", () => {
        expect(shouldRestartControllerOnEnter("init", false)).toBe(false);
        expect(shouldRestartControllerOnEnter("init", true)).toBe(false);
    });

    it("never restarts while running", () => {
        expect(shouldRestartControllerOnEnter("running", false)).toBe(false);
        expect(shouldRestartControllerOnEnter("running", true)).toBe(false);
    });

    it("never restarts from missing status", () => {
        expect(shouldRestartControllerOnEnter(null, false)).toBe(false);
        expect(shouldRestartControllerOnEnter(undefined, false)).toBe(false);
        expect(shouldRestartControllerOnEnter("", false)).toBe(false);
    });

    it("never restarts while the agent is working, even on done", () => {
        expect(shouldRestartControllerOnEnter("done", true)).toBe(false);
    });

    it("treats unknown status strings as non-restartable", () => {
        expect(shouldRestartControllerOnEnter("unknown", false)).toBe(false);
        expect(shouldRestartControllerOnEnter("DONE", false)).toBe(false);
    });
});

describe("term-model Enter wiring", () => {
    // 纯函数正确但调用点还留着 `status == "init"` 的旧判断，同样会误杀。锁住接线。
    it("gates restart on the helper and prevents default before killing the controller", () => {
        const source = readFileSync(path.resolve(__dirname, "term-model.ts"), "utf8");
        expect(source).toContain("shouldRestartControllerOnEnter(shellProcStatus, agentWorking)");
        // 只锁 Enter 分支：header 的 "Click to Start" 按钮在 init 时重启是用户显式点击，合法。
        const handler = source.slice(
            source.indexOf("handleTerminalKeydown(event: KeyboardEvent)"),
            source.indexOf("setTerminalTheme(themeName: string)"),
        );
        expect(handler).toContain("shouldRestartControllerOnEnter(shellProcStatus, agentWorking)");
        expect(handler).not.toContain('shellProcStatus == "init"');
        expect(handler).toContain("event.preventDefault()");
        expect(handler).toContain("event.stopPropagation()");
    });
});
