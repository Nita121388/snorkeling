// Copyright 2026, Command Lab Inc.
// SPDX-License-Identifier: Apache-2.0

// 连接 typeahead（块头连接下拉）IME 合成期按键守卫契约。
//
// 锁定的回归点（G2 红证，实现前必须红）：
//  1. 合成期 Enter（nativeEvent.isComposing=true）不得选行提交（不得把 block 切到高亮连接）、
//     处理器返回 false（keydownWrapper 不会 preventDefault，输入法确认候选不被吞）。
//  2. 合成期 Enter（keyCode=229，Safari/Windows 口径）同上。
//  3. 合成期 Enter（key="Process"）同上（防未来 key 归一化回退的契约）。
//  4. 合成期 Escape 不得关弹窗/清搜索（合成期 Esc 是「取消候选」）。
//  5. 合成期 ArrowDown 不得移动高亮行（↑↓ 属于输入法候选导航）。
//  6. 非合成 Enter 仍选中高亮行并切换连接（行为不变）。
//  7. 非合成 Escape 仍关弹窗（行为不变）。
//  8. 非合成 ArrowDown 仍移动高亮行（行为不变）。
//
// 真实场景：用户用中文输入法打拼音过滤连接名，按 Enter 本意是确认输入法候选，
// 旧实现直接把 block 的 connection 切到高亮行（SetMetaCommand 落盘）。
// 挂载整组件在 jsdom 会死循环（RPC/jotai 环境过重），处理器已抽为纯工厂
// createTypeAheadKeyDownHandler，直接对真实处理器（含 keyutil 适配层）签契约。

// @vitest-environment jsdom

import * as jotai from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { globalStoreSet, globalRefocus } = vi.hoisted(() => {
    return { globalStoreSet: vi.fn(), globalRefocus: vi.fn() };
});

vi.mock("@/app/store/global", () => ({
    atoms: {},
    createBlock: vi.fn(),
    getConnStatusAtom: vi.fn(),
    getLocalHostDisplayNameAtom: vi.fn(),
    globalStore: { get: vi.fn(), set: globalStoreSet },
    WOS: { useWaveObjectValue: vi.fn(), makeOref: vi.fn() },
}));
vi.mock("@/app/store/keymodel", () => ({ globalRefocusWithTimeout: globalRefocus }));

import { adaptFromReactOrNativeKeyEvent } from "@/util/keyutil";
import { createTypeAheadKeyDownHandler } from "./conntypeahead";

let changeConnModalAtom: jotai.PrimitiveAtom<boolean>;
let changeConnection: ReturnType<typeof vi.fn>;
let setRowIndex: ReturnType<typeof vi.fn>;
let setConnSelected: ReturnType<typeof vi.fn>;
let onActionSelect: ReturnType<typeof vi.fn>;

beforeEach(() => {
    vi.clearAllMocks();
    changeConnModalAtom = jotai.atom(true);
    changeConnection = vi.fn(async () => {});
    setRowIndex = vi.fn();
    setConnSelected = vi.fn();
    onActionSelect = vi.fn();
});

function makeHandler(rowIndex: number): (ev: WaveKeyboardEvent) => boolean {
    const remoteRow = {
        status: "connected",
        icon: "arrow-right-arrow-left",
        value: "nita@server-cn",
        label: "nita@server-cn",
        copyText: "nita@server-cn",
        current: false,
    } as unknown as SuggestionConnectionItem;
    const actionRow = {
        status: "disconnected",
        icon: "gear",
        value: "Edit Connections",
        label: "Edit Connections",
        onSelect: onActionSelect,
    } as unknown as SuggestionConnectionItem;
    return createTypeAheadKeyDownHandler({
        selectionList: [remoteRow, actionRow],
        rowIndex,
        setRowIndex: setRowIndex as any,
        changeConnModalAtom,
        changeConnection,
        setConnSelected,
    });
}

/** 构造带 IME 合成痕迹的 WaveKeyboardEvent（走真实 keyutil 适配层）。 */
function waveEvent(key: string, patch: { isComposing?: boolean; keyCode?: number } = {}): WaveKeyboardEvent {
    const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    if (patch.isComposing != null) Object.defineProperty(ev, "isComposing", { value: patch.isComposing });
    if (patch.keyCode != null) Object.defineProperty(ev, "keyCode", { value: patch.keyCode });
    return adaptFromReactOrNativeKeyEvent(ev);
}

describe("连接 typeahead 键盘处理器 — IME 合成期按键守卫", () => {
    it("isComposing=true 的 Enter 不选行、不切连接、返回 false（不吞候选）", () => {
        const handle = makeHandler(0);
        const rtn = handle(waveEvent("Enter", { isComposing: true }));
        expect(rtn).toBe(false);
        expect(changeConnection).not.toHaveBeenCalled();
        expect(onActionSelect).not.toHaveBeenCalled();
        expect(globalStoreSet).not.toHaveBeenCalledWith(changeConnModalAtom, false);
        expect(setRowIndex).not.toHaveBeenCalled();
    });

    it("keyCode=229 的 Enter 不选行、不切连接", () => {
        const handle = makeHandler(0);
        const rtn = handle(waveEvent("Enter", { keyCode: 229 }));
        expect(rtn).toBe(false);
        expect(changeConnection).not.toHaveBeenCalled();
        expect(globalStoreSet).not.toHaveBeenCalledWith(changeConnModalAtom, false);
    });

    it('key="Process" 的 Enter 不选行（契约：防未来 key 归一化回退）', () => {
        const handle = makeHandler(0);
        const rtn = handle(waveEvent("Process"));
        expect(rtn).toBe(false);
        expect(changeConnection).not.toHaveBeenCalled();
        expect(onActionSelect).not.toHaveBeenCalled();
    });

    it("合成期 Escape 不关弹窗、不清搜索", () => {
        const handle = makeHandler(0);
        const rtn = handle(waveEvent("Escape", { isComposing: true }));
        expect(rtn).toBe(false);
        expect(globalStoreSet).not.toHaveBeenCalledWith(changeConnModalAtom, false);
        expect(setConnSelected).not.toHaveBeenCalled();
    });

    it("合成期 ArrowDown 不移动高亮行（候选导航留给输入法）", () => {
        const handle = makeHandler(0);
        const rtn = handle(waveEvent("ArrowDown", { isComposing: true }));
        expect(rtn).toBe(false);
        expect(setRowIndex).not.toHaveBeenCalled();
    });

    it("非合成 Enter 仍选中高亮行并切换连接", () => {
        const handle = makeHandler(0);
        const rtn = handle(waveEvent("Enter"));
        expect(rtn).toBe(true);
        expect(changeConnection).toHaveBeenCalledTimes(1);
        expect(changeConnection).toHaveBeenCalledWith("nita@server-cn");
        expect(globalStoreSet).toHaveBeenCalledWith(changeConnModalAtom, false);
        expect(setRowIndex).toHaveBeenCalledWith(0);
    });

    it("非合成 Escape 仍关弹窗、清搜索", () => {
        const handle = makeHandler(0);
        const rtn = handle(waveEvent("Escape"));
        expect(rtn).toBe(true);
        expect(globalStoreSet).toHaveBeenCalledWith(changeConnModalAtom, false);
        expect(setConnSelected).toHaveBeenCalledWith("");
    });

    it("非合成 ArrowDown 仍移动高亮行（选到动作行时 Enter 走 onSelect）", () => {
        const handle = makeHandler(0);
        const rtn = handle(waveEvent("ArrowDown"));
        expect(rtn).toBe(true);
        const updater = setRowIndex.mock.calls[0][0] as (idx: number) => number;
        expect(updater(0)).toBe(1);
        // 高亮第 1 行（动作行）：非合成 Enter 走 onSelect，不切连接
        const rtn2 = makeHandler(1)(waveEvent("Enter"));
        expect(rtn2).toBe(true);
        expect(onActionSelect).toHaveBeenCalledTimes(1);
        expect(onActionSelect).toHaveBeenCalledWith("Edit Connections");
        expect(changeConnection).not.toHaveBeenCalled();
    });
});
