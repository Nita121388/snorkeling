// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 连接 typeahead 动作行 / 组头文案 i18n 契约（12-17-conntypeahead-actions-i18n）。
//
// 回归背景：`conntypeahead.tsx` 的 6 处用户可见文案走纯工厂函数的 label/headerText
// 对象字面量，`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本与 JSX 属性，对象字面量
// 逃过闸门 —— zh 界面里 Reconnect to X / Disconnect X / Edit Connections /
// X (New Connection) / Local / Remote 一直是英文。本契约锁三件事：
//   1. zh 文案是自然中文（弹窗不再弹英文）；
//   2. en 文案与迁移前逐字一致（en 界面观感零变化）；
//   3. en/zh 的 connTypeahead 键集 parity（含本轮 6 个新键）。

// @vitest-environment jsdom

import enModals from "@/i18n/locales/en/modals.json";
import zhModals from "@/i18n/locales/zh/modals.json";
import { initI18n } from "@/i18n/config";
import * as jotai from "jotai";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
    getConnectionsEditItem,
    getDisconnectItem,
    getLocalSuggestions,
    getNewConnectionSuggestionItem,
    getReconnectItem,
    getRemoteSuggestions,
} from "./conntypeahead";

const FULL_CONFIG = { connections: {} } as any;
const CONN_NAME = "nita@10.0.0.1";

function connectedStatus(): ConnStatus {
    return { status: "connected", connection: CONN_NAME } as ConnStatus;
}

beforeAll(async () => {
    await initI18n("zh");
});

describe("zh 文案：动作行与组头不再弹英文", () => {
    // 乱序安全（N-1230-vitest-shuffle-order-fix）：en 用例会 changeLanguage("en")，
    // 每个 zh 用例前都把语言钉回 zh，不依赖用例顺序。
    beforeEach(async () => {
        await initI18n("zh");
    });

    it("Reconnect 行：重新连接到 {{conn}}", () => {
        const item = getReconnectItem({ ...connectedStatus(), status: "disconnected" }, "", "block1", jotai.atom(false));
        expect(item).not.toBeNull();
        expect(item.label).toBe(`重新连接到 ${CONN_NAME}`);
    });

    it("Disconnect 行：断开 {{conn}}", () => {
        const connStatusMap = new Map([[CONN_NAME, connectedStatus()]]);
        const item = getDisconnectItem(CONN_NAME, connStatusMap, jotai.atom(false));
        expect(item).not.toBeNull();
        expect(item.label).toBe(`断开 ${CONN_NAME}`);
    });

    it("Edit Connections 行：编辑连接", () => {
        const item = getConnectionsEditItem(jotai.atom(false), "");
        expect(item).not.toBeNull();
        expect(item.label).toBe("编辑连接");
    });

    it("New Connection 行：{{conn}}（新建连接）", () => {
        const item = getNewConnectionSuggestionItem("devbox", "MacBook-Pro", [], [], async () => {}, jotai.atom(false));
        expect(item).not.toBeNull();
        expect(item.label).toBe("devbox（新建连接）");
    });

    it("Local 组头：本机", () => {
        const scope = getLocalSuggestions(
            "MacBook-Pro",
            [],
            "",
            "",
            new Map(),
            FULL_CONFIG,
            true,
            false
        );
        expect(scope).not.toBeNull();
        expect(scope.headerText).toBe("本机");
    });

    it("Remote 组头：远程", () => {
        const scope = getRemoteSuggestions([CONN_NAME], "", "", new Map(), FULL_CONFIG, true, new Map());
        expect(scope).not.toBeNull();
        expect(scope.headerText).toBe("远程");
    });
});

describe("en 文案：与迁移前逐字一致", () => {
    it("动作行与组头保持英文", async () => {
        const { i18n } = await import("@/i18n/config");
        await i18n.changeLanguage("en");
        const connStatusMap = new Map([[CONN_NAME, connectedStatus()]]);
        expect(getReconnectItem({ ...connectedStatus(), status: "disconnected" }, "", "block1", jotai.atom(false)).label).toBe(
            `Reconnect to ${CONN_NAME}`
        );
        expect(getDisconnectItem(CONN_NAME, connStatusMap, jotai.atom(false)).label).toBe(`Disconnect ${CONN_NAME}`);
        expect(getConnectionsEditItem(jotai.atom(false), "").label).toBe("Edit Connections");
        expect(getNewConnectionSuggestionItem("devbox", "MacBook-Pro", [], [], async () => {}, jotai.atom(false)).label).toBe(
            "devbox (New Connection)"
        );
        expect(getLocalSuggestions("MacBook-Pro", [], "", "", new Map(), FULL_CONFIG, true, false).headerText).toBe("Local");
        expect(getRemoteSuggestions([CONN_NAME], "", "", new Map(), FULL_CONFIG, true, new Map()).headerText).toBe("Remote");
    });
});

describe("locale 键集 parity：en/zh 各含 6 个新键", () => {
    const flat = (obj: Record<string, unknown>, prefix = ""): string[] =>
        Object.entries(obj).flatMap(([k, v]) =>
            typeof v === "object" && v !== null ? flat(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`]
        );
    const enKeys = flat(enModals.connTypeahead as Record<string, unknown>);
    const zhKeys = flat(zhModals.connTypeahead as Record<string, unknown>);

    it("en/zh 键集一致", () => {
        expect(enKeys).toEqual(zhKeys);
    });

    it("本轮 6 个新键都在（防回潮删键）", () => {
        for (const key of ["reconnect", "localHeader", "remoteHeader", "disconnect", "editConnections", "newConnection"]) {
            expect(enKeys).toContain(key);
            expect(zhKeys).toContain(key);
        }
    });
});
