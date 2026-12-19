// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// web 块 favicon + 页面标题契约（loop N67-1219，查因报告 docs/project/webview-block-icon-title-report.md 方向 A）：
// webview 的 Electron 原生 DOM 事件 `page-title-updated` / `page-favicon-updated`（渲染层
// addEventListener，无主进程 IPC）→ 写块 meta `web:pagetitle` / `web:favicon`：
//   - explicitSet=false 的合成标题（file URL 等）不写，不覆盖用户手改 frame:title
//   - 同值去重不重写（meta 已有同值 / 本会话已写过）
//   - viewIcon 派生：有 favicon 时返回 IconButtonDecl（icon = <img src>），块头渲染零改动；
//     无 favicon 回退 "globe"；冷恢复（Tab 化后重挂载）直接读 meta 持久值，无需事件
// jsdom 里 <webview> 是普通元素，Electron WebviewTag 事件属性直接挂在 Event 对象上 dispatch。

// @vitest-environment jsdom
import { globalStore } from "@/app/store/jotaiStore";
import { WaveEnvContext } from "@/app/waveenv/waveenv";
import { initI18n } from "@/i18n/config";
import { makeMockWaveEnv } from "@/preview/mock/mockwaveenv";
import { atom, Provider } from "jotai";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { WebView, WebViewModel } from "./webview";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BlockId = "web-icon-title-block";
const InitialUrl = "https://example.test/page";
const FaviconUrl = "data:image/png;base64,iVBORw0KGgoAAAANS";

type WebviewElMock = HTMLElement & {
    reload: ReturnType<typeof vi.fn>;
    loadURL: ReturnType<typeof vi.fn>;
    getURL: () => string;
    executeJavaScript: ReturnType<typeof vi.fn>;
};

async function makeFixture(initialMeta?: Record<string, unknown>) {
    const env = makeMockWaveEnv({
        mockWaveObjs: {
            [`block:${BlockId}`]: {
                otype: "block",
                oid: BlockId,
                version: 1,
                meta: { view: "web", url: InitialUrl, ...(initialMeta ?? {}) },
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
    webviewEl.reload = vi.fn();
    webviewEl.loadURL = vi.fn();
    webviewEl.getURL = () => InitialUrl;
    webviewEl.executeJavaScript = vi.fn().mockResolvedValue(false);
    const setMetaSpy = vi.spyOn(env.rpc, "SetMetaCommand");
    // Electron WebviewTag 事件把属性挂在事件对象本身（PageTitleUpdatedEvent.title 等）
    const dispatchWebviewEvent = (type: string, props: Record<string, unknown>) => {
        const ev = new Event(type) as any;
        Object.assign(ev, props);
        act(() => {
            webviewEl.dispatchEvent(ev);
        });
    };
    const metaWrites = (key: string) =>
        setMetaSpy.mock.calls.filter((call: any[]) => call[1]?.meta?.[key] !== undefined) as any[][];
    const cleanup = () => {
        act(() => {
            root.unmount();
        });
        container.remove();
    };
    return { env, model, webviewEl, setMetaSpy, dispatchWebviewEvent, metaWrites, cleanup };
}

function viewIconImgSrc(viewIcon: unknown): string | null {
    if (viewIcon == null || typeof viewIcon === "string") return null;
    const decl = viewIcon as IconButtonDecl;
    if (decl.elemtype !== "iconbutton") return null;
    const markup = renderToStaticMarkup(decl.icon as React.ReactElement);
    const match = markup.match(/src="([^"]*)"/);
    return match ? match[1] : markup;
}

beforeAll(async () => {
    await initI18n("en");
});

describe("web 块 favicon + 页面标题（page-title-updated / page-favicon-updated → meta web:pagetitle / web:favicon）", () => {
    it("无 favicon 事件时 viewIcon 恒为 globe（字符串回退）", async () => {
        const fx = await makeFixture();
        expect(globalStore.get(fx.model.viewIcon)).toBe("globe");
        fx.cleanup();
    });

    it("page-title-updated（explicitSet）→ 写 meta web:pagetitle；同值去重；explicitSet=false 不写", async () => {
        const fx = await makeFixture();
        fx.dispatchWebviewEvent("page-title-updated", { title: "测试页 - X", explicitSet: true });
        const writes = fx.metaWrites("web:pagetitle");
        expect(writes).toHaveLength(1);
        expect(writes[0][1].meta["web:pagetitle"]).toBe("测试页 - X");
        expect(writes[0][1].meta["web:pagetitle"]).not.toBe(undefined);
        // 同值再发不重写
        fx.dispatchWebviewEvent("page-title-updated", { title: "测试页 - X", explicitSet: true });
        expect(fx.metaWrites("web:pagetitle")).toHaveLength(1);
        // 非 explicit（file URL 合成标题）不收：不覆盖用户手改 frame:title 的链路
        fx.dispatchWebviewEvent("page-title-updated", { title: "https://example.test/page", explicitSet: false });
        expect(fx.metaWrites("web:pagetitle")).toHaveLength(1);
        // 不写 frame:title（用户手改名最高优先，不被网页标题覆盖）
        expect(fx.metaWrites("frame:title")).toHaveLength(0);
        fx.cleanup();
    });

    it("page-favicon-updated → 写 meta web:favicon（取 favicons 末位）且 viewIcon 派生 <img>（非 globe）", async () => {
        const fx = await makeFixture();
        fx.dispatchWebviewEvent("page-favicon-updated", {
            favicons: ["https://example.test/favicon-32.png", FaviconUrl],
        });
        const writes = fx.metaWrites("web:favicon");
        expect(writes).toHaveLength(1);
        expect(writes[0][1].meta["web:favicon"]).toBe(FaviconUrl);
        // viewIcon 派生：IconButtonDecl + <img src=...>，不再是 globe 字符串
        const viewIcon = globalStore.get(fx.model.viewIcon);
        expect(typeof viewIcon).not.toBe("string");
        expect(viewIconImgSrc(viewIcon)).toBe(FaviconUrl);
        // 同值再发不重写
        fx.dispatchWebviewEvent("page-favicon-updated", { favicons: [FaviconUrl] });
        expect(fx.metaWrites("web:favicon")).toHaveLength(1);
        fx.cleanup();
    });

    it("冷恢复：meta 已持久化 web:favicon / web:pagetitle 时无需事件即可派生（Tab 化后重挂载）", async () => {
        const fx = await makeFixture({ "web:favicon": FaviconUrl, "web:pagetitle": "持久化标题" });
        expect(viewIconImgSrc(globalStore.get(fx.model.viewIcon))).toBe(FaviconUrl);
        // 持久值在（dedup 基准）：同值事件不再写 meta
        fx.dispatchWebviewEvent("page-favicon-updated", { favicons: [FaviconUrl] });
        expect(fx.metaWrites("web:favicon")).toHaveLength(0);
        fx.cleanup();
    });

    it("超长 favicon 不入 meta（防 pump：恶意页超大 data URI 不撑爆块 meta）", async () => {
        const fx = await makeFixture();
        const hugeFavicon = "data:image/png;base64," + "A".repeat(300 * 1024);
        fx.dispatchWebviewEvent("page-favicon-updated", { favicons: [hugeFavicon] });
        expect(fx.metaWrites("web:favicon")).toHaveLength(0);
        expect(globalStore.get(fx.model.viewIcon)).toBe("globe");
        fx.cleanup();
    });
});
