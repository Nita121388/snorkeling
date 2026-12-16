// @vitest-environment jsdom
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// keyutil.adaptFromReactOrNativeKeyEvent 的 React 合成事件解包契约。
//
// 背景（第 22 轮发现、第 24 轮仍挂账）：keydownWrapper / React `onKeyDown` 路径把
// waveEvent.nativeEvent 记成 **React 合成事件本身**，而真原生 KeyboardEvent 在合成事件的
// `.nativeEvent` 上 —— isComposingEvent()/isInputEvent() 只查一层，于是 React 处理器路径上
// 合成期 isComposing 静默漏判（userinputmodal 当时只能在本地拆两层绕过）。
// 修法：适配时解包一层，让 nativeEvent 恒为真原生事件；原生路径 `?? event` 行为不变。
import { describe, expect, it } from "vitest";

import { adaptFromReactOrNativeKeyEvent, isComposingEvent, isInputEvent } from "./keyutil";

/** 造一个 jsdom 原生 KeyboardEvent（isComposing 走 init dict 的只读属性）。 */
function makeNativeKeyEvent(opts: { key?: string; isComposing?: boolean } = {}): KeyboardEvent {
    return new KeyboardEvent("keydown", {
        key: opts.key ?? "Enter",
        code: "Enter",
        bubbles: true,
        cancelable: true,
        isComposing: opts.isComposing ?? false,
    });
}

/** 仿 React 合成事件：自身不带 isComposing/keyCode，真原生事件挂在 .nativeEvent 上。 */
function makeReactSyntheticLike(native: KeyboardEvent): React.KeyboardEvent {
    return {
        type: "keydown",
        key: native.key,
        code: native.code,
        ctrlKey: false,
        shiftKey: false,
        metaKey: false,
        altKey: false,
        location: 0,
        repeat: false,
        nativeEvent: native,
    } as unknown as React.KeyboardEvent;
}

describe("adaptFromReactOrNativeKeyEvent 解包 React 合成事件", () => {
    it("React 路径：waveEvent.nativeEvent 是真原生事件，而非合成事件本身", () => {
        const native = makeNativeKeyEvent();
        const synthetic = makeReactSyntheticLike(native);
        const waveEvent = adaptFromReactOrNativeKeyEvent(synthetic);
        expect((waveEvent as any).nativeEvent).toBe(native);
    });

    it("React 路径：真原生 isComposing=true → waveEvent.isComposing / isComposingEvent / isInputEvent 全命中", () => {
        const native = makeNativeKeyEvent({ isComposing: true });
        const synthetic = makeReactSyntheticLike(native);
        const waveEvent = adaptFromReactOrNativeKeyEvent(synthetic);
        expect((waveEvent as any).isComposing).toBe(true);
        expect(isComposingEvent(waveEvent)).toBe(true);
        expect(isInputEvent(waveEvent)).toBe(true);
    });

    it("React 路径：真原生 keyCode 229 同样命中合成口径", () => {
        const native = makeNativeKeyEvent();
        Object.defineProperty(native, "keyCode", { value: 229, configurable: true });
        const synthetic = makeReactSyntheticLike(native);
        const waveEvent = adaptFromReactOrNativeKeyEvent(synthetic);
        expect(isComposingEvent(waveEvent)).toBe(true);
        expect(isInputEvent(waveEvent)).toBe(true);
    });

    it("React 路径：非合成事件不被误判", () => {
        const native = makeNativeKeyEvent({ isComposing: false });
        const synthetic = makeReactSyntheticLike(native);
        const waveEvent = adaptFromReactOrNativeKeyEvent(synthetic);
        expect((waveEvent as any).isComposing).toBe(false);
        expect(isComposingEvent(waveEvent)).toBe(false);
        expect((waveEvent as any).nativeEvent).toBe(native);
    });

    it("原生路径：nativeEvent 仍是原生事件本身，isComposing 口径不变", () => {
        const composing = makeNativeKeyEvent({ isComposing: true });
        const composingWave = adaptFromReactOrNativeKeyEvent(composing);
        expect((composingWave as any).nativeEvent).toBe(composing);
        expect(isComposingEvent(composingWave)).toBe(true);

        const plain = makeNativeKeyEvent({ isComposing: false });
        const plainWave = adaptFromReactOrNativeKeyEvent(plain);
        expect((plainWave as any).nativeEvent).toBe(plain);
        expect(isComposingEvent(plainWave)).toBe(false);
    });

    it("字段口径回归：key/code/mods/repeat/type 不受解包影响", () => {
        const native = makeNativeKeyEvent({ key: "Escape" });
        const waveEvent = adaptFromReactOrNativeKeyEvent(makeReactSyntheticLike(native));
        expect(waveEvent.key).toBe("Escape");
        expect(waveEvent.code).toBe("Enter");
        expect(waveEvent.type).toBe("keydown");
        expect(waveEvent.repeat).toBe(false);
        expect(waveEvent.control).toBe(false);
        expect(waveEvent.shift).toBe(false);
    });
});
