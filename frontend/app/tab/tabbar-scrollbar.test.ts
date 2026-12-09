// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 回归锁 (N-1209-perf-tabswitch-fe-batch-reinit):
// TabBar.setSizeAndPosition 每次重排都会走 OverlayScrollbars 同步：
// 旧实现 `scrollable=true` 时每次都 new 一个实例（重复实例化），`scrollable=false`
// 时 destroy() 后不置 null（悬挂引用，之后 scrollable 再翻回 true 时旧实例已销毁，
// current ?? create() 的防重语义就建立不起来）。
// 本文件锁死纯引用同步函数 syncOverlayScrollbarInstance 的行为。

import { describe, expect, it, vi } from "vitest";
import { syncOverlayScrollbarInstance } from "./tabbar";

function makeInstance() {
    return { destroy: vi.fn() };
}

describe("syncOverlayScrollbarInstance", () => {
    it("连续多次 scrollable=true 只 create 1 次（防重复实例化）", () => {
        const create = vi.fn(() => makeInstance());
        let current = syncOverlayScrollbarInstance(true, null, create);
        current = syncOverlayScrollbarInstance(true, current, create);
        current = syncOverlayScrollbarInstance(true, current, create);
        expect(create).toHaveBeenCalledTimes(1);
        expect(current).not.toBeNull();
    });

    it("scrollable=false 时 destroy 并返回 null", () => {
        const instance = makeInstance();
        const current = syncOverlayScrollbarInstance(false, instance, () => makeInstance());
        expect(instance.destroy).toHaveBeenCalledTimes(1);
        expect(current).toBeNull();
    });

    it("null current + scrollable=false 时不炸、不 create", () => {
        const create = vi.fn(() => makeInstance());
        expect(syncOverlayScrollbarInstance(false, null, create)).toBeNull();
        expect(create).not.toHaveBeenCalled();
    });

    it("destroy 之后再翻回 scrollable=true 能重新 create（引用已置 null）", () => {
        const create = vi.fn(() => makeInstance());
        let current = syncOverlayScrollbarInstance(true, null, create);
        current = syncOverlayScrollbarInstance(false, current, create);
        expect(current).toBeNull();
        current = syncOverlayScrollbarInstance(true, current, create);
        expect(create).toHaveBeenCalledTimes(2);
        expect(current).not.toBeNull();
    });

    it("create 返回 null（如 tabBarRef 未挂载）时保持 null，不缓存假实例", () => {
        const create = vi.fn(() => null);
        expect(syncOverlayScrollbarInstance(true, null, create)).toBeNull();
        // 下一次仍会尝试 create（current 仍是 null，不误判已有实例）
        syncOverlayScrollbarInstance(true, null, create);
        expect(create).toHaveBeenCalledTimes(2);
    });
});
