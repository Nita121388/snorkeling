// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { decideInitStart } from "./term-init-start";

// 决策表（design §1）唯一真相：
//   ok=false            → noop   （复核失败：状态未知，不许杀进程）
//   ok=true + 空/init   → start  （后端确认没有存活 controller，启动无害）
//   ok=true + 其它状态  → adopt  （只是前端状态未知，采纳后端状态、不碰进程）
describe("decideInitStart", () => {
    it("starts when the backend reports no controller at all", () => {
        expect(decideInitStart({ ok: true, status: null })).toBe("start");
        expect(decideInitStart({ ok: true })).toBe("start");
        expect(decideInitStart({ ok: true, status: "" })).toBe("start");
    });

    it("starts when the backend controller exists but has not started the process", () => {
        expect(decideInitStart({ ok: true, status: "init" })).toBe("start");
    });

    it("adopts the backend status instead of restarting a live controller", () => {
        expect(decideInitStart({ ok: true, status: "running" })).toBe("adopt");
        expect(decideInitStart({ ok: true, status: "done" })).toBe("adopt");
        // 未来后端新增状态也必须走 adopt（默认不杀进程）
        expect(decideInitStart({ ok: true, status: "suspended" })).toBe("adopt");
    });

    it("never restarts when the probe itself failed", () => {
        expect(decideInitStart({ ok: false, status: "running" })).toBe("noop");
        expect(decideInitStart({ ok: false, status: null })).toBe("noop");
        expect(decideInitStart({ ok: false })).toBe("noop");
    });

    it("is case/whitespace tolerant about the init status", () => {
        expect(decideInitStart({ ok: true, status: " INIT " })).toBe("start");
    });
});
