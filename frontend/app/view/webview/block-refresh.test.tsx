// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// web 块 block refresh 契约（INBOX #19）：`wsh block refresh <webblock>` 写 block meta 标记
// （preview:idxrefresh，与 cmd/wsh/cmd/wshcmd-block-refresh.go 的 BlockRefreshDefaultKey 同键）
// → 前端对 webview 块调 reload() 重读同一 URL：
//   - 触发 webview.reload()，不是 setmeta url ?v=<ts> 破缓存（meta.url 不变）
//   - 不换 blockId（data-blockid 不变）
//   - 加载完成事件（did-stop-loading）后 isLoading 复位
//   - 挂载时已有标记不触发多余 reload；重复 refresh（标记值变化）各触发一次；删标记不触发
// preview 块回归：同键仍喂 folder-index 的 revision（refreshRevisionFromMeta 不动）。

// @vitest-environment jsdom
import { globalStore } from "@/app/store/jotaiStore";
import { WaveEnvContext } from "@/app/waveenv/waveenv";
import { initI18n } from "@/i18n/config";
import { makeMockWaveEnv } from "@/preview/mock/mockwaveenv";
import { atom, Provider } from "jotai";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { IDX_REFRESH_META_KEY, refreshRevisionFromMeta } from "../preview/folder-index/folder-index-meta";
import { WebView, WebViewModel } from "./webview";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BlockId = "web-block-refresh";
const InitialUrl = "https://example.test/page";

type WebviewElMock = HTMLElement & {
    reload: ReturnType<typeof vi.fn>;
    loadURL: ReturnType<typeof vi.fn>;
    getURL: () => string;
    executeJavaScript: ReturnType<typeof vi.fn>;
};

async function makeFixture() {
    const env = makeMockWaveEnv({
        mockWaveObjs: {
            [`block:${BlockId}`]: {
                otype: "block",
                oid: BlockId,
                version: 1,
                meta: { view: "web", url: InitialUrl },
            } as Block,
        },
    });
    const model = new WebViewModel({
        blockId: BlockId,
        nodeModel: { isFocused: atom(true), focusNode: () => {} } as any,
        tabModel: {} as any,
        waveEnv: env,
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
        root.render(
            <Provider store={globalStore}>
                <WaveEnvContext.Provider value={env}>
                    <WebView blockId={BlockId} model={model} blockRef={{ current: null }} contentRef={{ current: null }} />
                </WaveEnvContext.Provider>
            </Provider>
        );
    });
    const webviewEl = container.querySelector("webview") as WebviewElMock;
    expect(webviewEl).toBeTruthy();
    // jsdom 里 <webview> 是普通元素：把 Electron WebviewTag 方法挂成 mock。
    // reload 模拟真实时序：did-start-loading → did-stop-loading（加载完成事件）。
    webviewEl.reload = vi.fn(() => {
        webviewEl.dispatchEvent(new Event("did-start-loading"));
        webviewEl.dispatchEvent(new Event("did-stop-loading"));
    });
    webviewEl.loadURL = vi.fn();
    webviewEl.getURL = () => InitialUrl;
    webviewEl.executeJavaScript = vi.fn().mockResolvedValue(false);
    const setMetaSpy = vi.spyOn(env.rpc, "SetMetaCommand");
    const setMeta = async (meta: Record<string, any>) => {
        await act(async () => {
            await env.rpc.SetMetaCommand(null as any, { oref: `block:${BlockId}` as any, meta } as any);
        });
    };
    const cleanup = () => {
        act(() => {
            root.unmount();
        });
        container.remove();
    };
    return { env, model, webviewEl, setMeta, setMetaSpy, cleanup };
}

beforeAll(async () => {
    await initI18n("en");
});

describe("web 块 block refresh（preview:idxrefresh → webview.reload）", () => {
    it("挂载时不触发多余 reload（含 block 已带旧标记的情况）", async () => {
        const fx = await makeFixture();
        expect(fx.webviewEl.reload).not.toHaveBeenCalled();
        fx.cleanup();
    });

    it("refresh 标记变化 → reload 同一 URL：blockId / meta.url 均不变", async () => {
        const fx = await makeFixture();
        await fx.setMeta({ [IDX_REFRESH_META_KEY]: "1732500000123" });
        expect(fx.webviewEl.reload).toHaveBeenCalledTimes(1);
        // 不是换 URL 破缓存：loadURL 不被调，setmeta 无 url 写入
        expect(fx.webviewEl.loadURL).not.toHaveBeenCalled();
        const urlWrites = fx.setMetaSpy.mock.calls.filter((call: any[]) => call[1]?.meta?.url !== undefined);
        expect(urlWrites).toHaveLength(0);
        // blockId 不变（元素 data-blockid），meta.url 不变
        expect(fx.webviewEl.getAttribute("data-blockid")).toBe(BlockId);
        const block = globalStore.get(fx.env.wos.getWaveObjectAtom<Block>(`block:${BlockId}`));
        expect(block.oid).toBe(BlockId);
        expect(block.meta?.url).toBe(InitialUrl);
        // 加载完成事件（did-stop-loading）后 isLoading 复位、图标回到可刷新态
        expect(globalStore.get(fx.model.isLoading)).toBe(false);
        expect(globalStore.get(fx.model.refreshIcon)).toBe("rotate-right");
        fx.cleanup();
    });

    it("重复 refresh（值不同）各触发一次 reload；删标记不触发", async () => {
        const fx = await makeFixture();
        await fx.setMeta({ [IDX_REFRESH_META_KEY]: "1732500000123" });
        expect(fx.webviewEl.reload).toHaveBeenCalledTimes(1);
        await fx.setMeta({ [IDX_REFRESH_META_KEY]: "1732500000456" });
        expect(fx.webviewEl.reload).toHaveBeenCalledTimes(2);
        await fx.setMeta({ [IDX_REFRESH_META_KEY]: null });
        expect(fx.webviewEl.reload).toHaveBeenCalledTimes(2);
        fx.cleanup();
    });

    it("preview 块回归：同一标记键仍喂 folder-index revision（原路径不动）", () => {
        expect(refreshRevisionFromMeta({ [IDX_REFRESH_META_KEY]: "1732500000123" })).toBe(1732500000123);
        expect(refreshRevisionFromMeta({})).toBe(0);
    });
});
