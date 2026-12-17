// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 选区复制工具条文案 i18n 契约（12-17-selection-copy-overlay-i18n）。
//
// 回归背景：`selection-copy-overlay.tsx`（选中文字后的快捷操作工具条 / 右键菜单 /
// 反馈气泡，用户高频面）里 9 处用户可见文案硬编码英文，全在纯工厂的对象字面量与
// 回调里，`scripts/i18n/scan-hardcoded.mjs` 只扫 JSX 文本与 JSX 属性所以逃过闸门
// （第 40/41 轮同族）。本契约锁四件事：
//   1. zh 界面四菜单项 + Copy Context + 搜索菜单项 + 三反馈气泡 + 无引用 alert 都是中文；
//   2. en 界面与迁移前逐字一致（观感零变化）；
//   3. en/zh 的 element:selectionOverlay 键集 parity（含本轮 9 个新键）；
//   4. 新键防回潮（键在 locale 里且值非空）。

// @vitest-environment jsdom

import { addSelectionToCommonText, findDuplicateCommonText } from "@/app/commontext/commontext-model";
import { i18n, initI18n } from "@/i18n/config";
import enElement from "@/i18n/locales/en/element.json";
import zhElement from "@/i18n/locales/zh/element.json";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    makeCopyContextMenuItem,
    makeSelectionQuickActionMenu,
    makeSelectionSearchInFilesMenuItem,
} from "./selection-copy-overlay";

vi.mock("@/app/commontext/commontext-model", () => ({
    addSelectionToCommonText: vi.fn(),
    getCommonTextItems: () => [],
    findDuplicateCommonText: vi.fn(() => null),
}));

// 搜索走文件引用解析链路，与本契约的文案面无关：只保留「无引用 → alert」这一条同步分支
// 需要真实逻辑，真正的 tab 路由用 mock 切断（避免把 globalStore / RPC 拖进来）。
vi.mock("@/app/element/selection-search-in-files", () => ({
    searchSelectionInFiles: vi.fn(async () => {}),
}));

const NEW_KEYS = [
    "copyContext",
    "copy",
    "searchInFiles",
    "addSelection",
    "findRelated",
    "feedbackExists",
    "feedbackSaved",
    "feedbackFailed",
    "alertNoFileReference",
] as const;

function labels(menu: ReturnType<typeof makeSelectionQuickActionMenu>): string[] {
    return menu.map((item) => item.label).filter((label): label is string => label != null);
}

function findClick(menu: ReturnType<typeof makeSelectionQuickActionMenu>, label: string) {
    const item = menu.find((i) => i.label === label);
    if (item == null || item.click == null) {
        throw new Error(`menu item not found: ${label}`);
    }
    return item.click;
}

beforeEach(async () => {
    vi.clearAllMocks();
    (findDuplicateCommonText as ReturnType<typeof vi.fn>).mockReturnValue(null);
    await initI18n("zh");
});

describe("zh 文案：选区快捷操作工具条不再弹英文", () => {
    it("复制上下文菜单项是中文", () => {
        expect(makeCopyContextMenuItem("ctx").label).toBe("复制上下文");
    });

    it("快捷操作菜单四项都是中文", () => {
        expect(labels(makeSelectionQuickActionMenu("selected"))).toEqual([
            "复制",
            "在文件中搜索",
            "添加到 Common Text",
            "查找相关 Common Text",
        ]);
    });

    it("右键搜索菜单项是中文", () => {
        expect(makeSelectionSearchInFilesMenuItem("text").label).toBe("在文件中搜索");
    });

    it("重复提示气泡是中文", async () => {
        (findDuplicateCommonText as ReturnType<typeof vi.fn>).mockReturnValue({
            id: "item-dup",
            title: "Existing",
            text: "selected",
            tags: [],
        });
        const onCommonTextFeedback = vi.fn();
        await findClick(makeSelectionQuickActionMenu("selected", { onCommonTextFeedback }), "添加到 Common Text")();
        expect(onCommonTextFeedback).toHaveBeenCalledWith("已存在", "warn", true, "item-dup");
    });

    it("保存成功气泡是中文", async () => {
        (addSelectionToCommonText as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "item-1",
            title: "",
            text: "selected",
            tags: [],
        });
        const onCommonTextFeedback = vi.fn();
        await findClick(makeSelectionQuickActionMenu("selected", { onCommonTextFeedback }), "添加到 Common Text")();
        expect(onCommonTextFeedback).toHaveBeenCalledWith("已保存", "success", true, "item-1");
    });

    it("保存失败气泡是中文", async () => {
        (addSelectionToCommonText as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("boom"));
        const onCommonTextFeedback = vi.fn();
        await findClick(makeSelectionQuickActionMenu("selected", { onCommonTextFeedback }), "添加到 Common Text")();
        expect(onCommonTextFeedback).toHaveBeenCalledWith("保存失败", "error", false, undefined);
    });

    it("无文件引用时的 alert 是中文", async () => {
        const alertSpy = vi.fn();
        vi.stubGlobal("alert", alertSpy);
        await findClick(makeSelectionQuickActionMenu("just plain words"), "在文件中搜索")();
        expect(alertSpy).toHaveBeenCalledWith("所选文本中未找到文件引用。");
        vi.unstubAllGlobals();
    });
});

describe("en 文案：与迁移前逐字一致", () => {
    beforeEach(async () => {
        await initI18n("en");
    });

    it("菜单项英文逐字不变", () => {
        expect(makeCopyContextMenuItem("ctx").label).toBe("Copy Context");
        expect(makeSelectionSearchInFilesMenuItem("text").label).toBe("Search In Files");
        expect(labels(makeSelectionQuickActionMenu("selected"))).toEqual([
            "Copy",
            "Search In Files",
            "Add Selection to Common Text",
            "Find Related Common Text",
        ]);
    });

    it("反馈气泡与 alert 英文逐字不变", async () => {
        const onCommonTextFeedback = vi.fn();
        (addSelectionToCommonText as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "item-1", title: "", text: "s", tags: [] });
        await findClick(makeSelectionQuickActionMenu("selected", { onCommonTextFeedback }), "Add Selection to Common Text")();
        expect(onCommonTextFeedback).toHaveBeenCalledWith("Saved", "success", true, "item-1");

        const alertSpy = vi.fn();
        vi.stubGlobal("alert", alertSpy);
        await findClick(makeSelectionQuickActionMenu("just plain words"), "Search In Files")();
        expect(alertSpy).toHaveBeenCalledWith("No file reference found in the selected text.");
        vi.unstubAllGlobals();
    });
});

describe("locale 键集", () => {
    it("en/zh 的 selectionOverlay 键集 parity", () => {
        const enSection = (enElement as unknown as Record<string, Record<string, string>>).selectionOverlay;
        const zhSection = (zhElement as unknown as Record<string, Record<string, string>>).selectionOverlay;
        expect(Object.keys(zhSection).sort()).toEqual(Object.keys(enSection).sort());
    });

    it("本轮 9 个新键两种语言都在且非空", () => {
        const enSection = (enElement as unknown as Record<string, Record<string, string>>).selectionOverlay;
        const zhSection = (zhElement as unknown as Record<string, Record<string, string>>).selectionOverlay;
        for (const key of NEW_KEYS) {
            expect(enSection[key], `en:selectionOverlay.${key}`).toBeTruthy();
            expect(zhSection[key], `zh:selectionOverlay.${key}`).toBeTruthy();
        }
    });

    it("i18n 实例能解析 9 个新键（防回潮）", async () => {
        await initI18n("zh");
        for (const key of NEW_KEYS) {
            // as const 联合让模板字面量落在键类型联合内，t() 才会接受（同 Pattern C）
            expect(i18n.t(`element:selectionOverlay.${key}`), key).not.toBe(`element:selectionOverlay.${key}`);
        }
    });
});
