// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 连接 typeahead 来源徽标 title/aria-label i18n 契约（12-17-typeahead-source-badge-i18n）。
//
// 回归背景：`typeaheadmodal.tsx` 的 `ConnectionSourceBadge` 常量对象三个来源徽标
// title（同时用作 aria-label）硬编码英文，`scripts/i18n/scan-hardcoded.mjs` 只扫
// JSX 文本与 JSX 属性，对象字面量逃过闸门 —— zh 界面悬停连接行右侧徽标一直是英文
// （Configured in Snorkeling (settings.json) / From ~/.ssh/config /
// No current config; this machine connected to it before）。本契约锁三件事：
//   1. zh 界面徽标 title/aria-label 是自然中文；
//   2. en 界面与迁移前逐字一致（观感零变化）；
//   3. en/zh 的 connTypeahead 键集 parity（含本轮 3 个新键）。

// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it } from "vitest";
import enModals from "@/i18n/locales/en/modals.json";
import zhModals from "@/i18n/locales/zh/modals.json";
import { i18n, initI18n } from "@/i18n/config";
import { Suggestions } from "./typeaheadmodal";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SOURCES = ["settings", "sshconfig", "history"];
const EN_TITLES: Record<string, string> = {
    settings: "Configured in Snorkeling (settings.json)",
    sshconfig: "From ~/.ssh/config",
    history: "No current config; this machine connected to it before",
};

function mountBadges(sources: string[] = SOURCES) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const suggestions = [
        {
            value: "nita@10.0.0.1",
            label: "nita@10.0.0.1",
            status: "disconnected",
            sources,
        } as any,
    ];
    act(() => {
        root.render(<Suggestions suggestions={suggestions} selectIndex={-1} onSelect={() => {}} />);
    });
    const icons = () =>
        Array.from(container.querySelectorAll<HTMLElement>("i[data-conn-source]")).map((el) => ({
            source: el.dataset.connSource,
            title: el.getAttribute("title"),
            ariaLabel: el.getAttribute("aria-label"),
        }));
    const unmount = () => {
        act(() => root.unmount());
        container.remove();
    };
    return { icons, unmount };
}

beforeEach(async () => {
    await initI18n("zh");
});

describe("zh 文案：来源徽标 title/aria-label 不再弹英文", () => {
    it("settings 徽标悬停标题为中文", () => {
        const { icons, unmount } = mountBadges();
        const settings = icons().find((i) => i.source === "settings");
        expect(settings?.title).toBe("在 Snorkeling 中配置（settings.json）");
        expect(settings?.ariaLabel).toBe("在 Snorkeling 中配置（settings.json）");
        unmount();
    });

    it("sshconfig 徽标悬停标题为中文", () => {
        const { icons, unmount } = mountBadges();
        expect(icons().find((i) => i.source === "sshconfig")?.title).toBe("来自 ~/.ssh/config");
        unmount();
    });

    it("history 徽标悬停标题为中文", () => {
        const { icons, unmount } = mountBadges();
        expect(icons().find((i) => i.source === "history")?.title).toBe("无当前配置；此机器此前连接过");
        unmount();
    });

    it("未知来源仍被过滤（基线不变）", () => {
        const { icons, unmount } = mountBadges(["settings", "bogus"]);
        expect(icons().map((i) => i.source)).toEqual(["settings"]);
        unmount();
    });
});

describe("en 文案：与迁移前逐字一致", () => {
    it("三个来源徽标保持英文原文", async () => {
        await i18n.changeLanguage("en");
        const { icons, unmount } = mountBadges();
        for (const source of SOURCES) {
            const badge = icons().find((i) => i.source === source);
            expect(badge?.title).toBe(EN_TITLES[source]);
            expect(badge?.ariaLabel).toBe(EN_TITLES[source]);
        }
        unmount();
    });
});

describe("locale 键集 parity：en/zh 各含 3 个新键", () => {
    const flatKeys = (obj: Record<string, unknown>): string[] => Object.keys(obj);
    const enKeys = flatKeys(enModals.connTypeahead as Record<string, unknown>);
    const zhKeys = flatKeys(zhModals.connTypeahead as Record<string, unknown>);

    it("en/zh 键集一致", () => {
        expect(enKeys).toEqual(zhKeys);
    });

    it("本轮 3 个新键都在（防回潮删键）", () => {
        for (const key of ["sourceSettings", "sourceSshConfig", "sourceHistory"]) {
            expect(enKeys).toContain(key);
            expect(zhKeys).toContain(key);
        }
    });
});
