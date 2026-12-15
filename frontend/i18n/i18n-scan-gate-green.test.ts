// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 判据测试（12-16-i18n-scan-gate-green）：本轮把三处用户可见硬编码中文 i18n 化
// （preview-explorer 索引徽标开关 / agent-emoji-picker 推荐行 aria-label /
// emain-wavesrv OOM 原生对话框）。本测试锁定三个契约：
//   1. en/zh 键集一致（check-parity 的最小闭环）；
//   2. zh 文案保留原中文（zh 界面观感零变化）；
//   3. en 文案非空且不含 CJK（en 界面不再弹中文）。

import { describe, expect, test } from "vitest";

import enPreview from "./locales/en/preview.json";
import zhPreview from "./locales/zh/preview.json";
import enTerm from "./locales/en/term.json";
import zhTerm from "./locales/zh/term.json";
import enCommon from "./locales/en/common.json";
import zhCommon from "./locales/zh/common.json";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

describe("12-16 i18n scan gate green: user-visible keys", () => {
    test("preview explorer 索引徽标开关：en 非 CJK、zh 保留原文", () => {
        expect(enPreview.explorer.idxBadgesEnable).toBe("Enable Index Badges (Experimental)");
        expect(enPreview.explorer.idxBadgesDisable).toBe("Disable Index Badges (Experimental)");
        expect(zhPreview.explorer.idxBadgesEnable).toBe("开启索引徽标（实验）");
        expect(zhPreview.explorer.idxBadgesDisable).toBe("关闭索引徽标（实验）");
    });

    test("term agentEmoji 推荐行 aria-label：en 非 CJK、zh 保留原文", () => {
        expect(enTerm.agentEmoji.recommended).toBe("Recommended");
        expect(zhTerm.agentEmoji.recommended).toBe("推荐");
        expect(CJK_RE.test(enTerm.agentEmoji.recommended)).toBe(false);
    });

    test("common wavesrv.respawnLimit 原生对话框四条：en 无 CJK、zh 保留原文", () => {
        const en = enCommon.wavesrv.respawnLimit;
        const zh = zhCommon.wavesrv.respawnLimit;
        for (const key of ["title", "message", "detail", "quit"] as const) {
            expect(typeof en[key]).toBe("string");
            expect((en[key] as string).length).toBeGreaterThan(0);
            expect(CJK_RE.test(en[key] as string)).toBe(false);
        }
        expect(zh.title).toBe("天波 (Snorkeling)");
        expect(zh.message).toBe("wavesrv 在短时间内异常退出多次，已停止自动恢复。");
        expect(zh.detail).toBe("可能原因：系统内存不足。请尝试：关闭部分常驻程序、增大页面文件或重启。");
        expect(zh.quit).toBe("退出");
    });

    test("en/zh 键集一致（本轮触碰的三个 namespace）", () => {
        const flat = (obj: Record<string, unknown>, prefix = ""): string[] =>
            Object.entries(obj).flatMap(([k, v]) =>
                typeof v === "object" && v !== null ? flat(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`]
            );
        expect(flat(enPreview)).toEqual(flat(zhPreview));
        expect(flat(enTerm)).toEqual(flat(zhTerm));
        expect(flat(enCommon)).toEqual(flat(zhCommon));
    });
});
