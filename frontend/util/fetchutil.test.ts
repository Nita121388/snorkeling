// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 回归锁 (N-1209-perf-tabswitch-main-fastpath):
// 主进程请求本地 wavesrv 时不得走 electron.net.fetch —— 那条路径要经过 Chromium
// NetworkService 的代理解析 + 跨进程 webRequest 注入 + 与渲染进程共享的 6 连接
// HTTP/1.1 池，系统代理/TUN 抖动时能把 2s 的服务端超时放大成 30s 假死
// （0.0.148 实机日志：33% 热切 backend > 100ms，峰值 30.8s）。
//
// 本文件锁四条：
//  1. 主进程本地 wavesrv URL 走 Node 原生 globalThis.fetch，并自动带内存 X-AuthKey；
//  2. wavesrv respawn 换端口后动态跟随（每次读 getWebServerEndpoint()）；
//  3. 外部 URL / <webview> 流量仍走 electron.net.fetch（保留系统代理）；
//  4. 开关关闭时逐项回退旧路径。

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { electronNetFetch } = vi.hoisted(() => ({ electronNetFetch: vi.fn() }));

vi.mock("electron", () => ({
    net: { fetch: electronNetFetch },
}));

import {
    MAIN_DIRECT_LOOPBACK_FETCH_ENABLED,
    fetch,
    isLocalWaveServerUrl,
    setMainDirectLoopbackFetchEnabled,
    setMainProcessBackendAuthKey,
} from "./fetchutil";

const originalFetch = globalThis.fetch;
let nodeFetch: ReturnType<typeof vi.fn>;

function jsonResponse(): Response {
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
}

function setWebEndpoint(hostPort: string) {
    process.env.WAVE_SERVER_WEB_ENDPOINT = hostPort;
}

describe("isLocalWaveServerUrl", () => {
    it("只认同源（精确相等或以 / 开头的前缀）", () => {
        const endpoint = "http://127.0.0.1:16090";
        expect(isLocalWaveServerUrl(`${endpoint}/wave/service/workspace/SetActiveTab`, endpoint)).toBe(true);
        expect(isLocalWaveServerUrl(endpoint, endpoint)).toBe(true);
        expect(isLocalWaveServerUrl(`${endpoint}x/wave`, endpoint)).toBe(false);
        expect(isLocalWaveServerUrl("https://example.com/wave", endpoint)).toBe(false);
        expect(isLocalWaveServerUrl("", endpoint)).toBe(false);
        expect(isLocalWaveServerUrl(`${endpoint}/wave`, "")).toBe(false);
    });
});

describe("fetch() 主进程本地 wavesrv 直连", () => {
    beforeEach(async () => {
        setWebEndpoint("127.0.0.1:16090");
        setMainProcessBackendAuthKey("test-auth-key");
        setMainDirectLoopbackFetchEnabled(true);
        electronNetFetch.mockReset().mockResolvedValue(jsonResponse());
        nodeFetch = vi.fn().mockResolvedValue(jsonResponse());
        globalThis.fetch = nodeFetch as never;
        // 等 fetchutil 的 `import("electron").then(...)` 落地，net 才有值
        await new Promise<void>((resolve) => setTimeout(resolve, 20));
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        setMainDirectLoopbackFetchEnabled(MAIN_DIRECT_LOOPBACK_FETCH_ENABLED);
        setMainProcessBackendAuthKey(null);
        delete process.env.WAVE_SERVER_WEB_ENDPOINT;
        vi.restoreAllMocks();
    });

    it("本地 wavesrv URL 走 Node 原生 fetch，自动附带内存 X-AuthKey，不碰 electron.net", async () => {
        const url = "http://127.0.0.1:16090/wave/service/workspace/SetActiveTab";
        await fetch(url, { method: "POST", body: "[]" });

        expect(nodeFetch).toHaveBeenCalledTimes(1);
        expect(electronNetFetch).not.toHaveBeenCalled();
        expect(nodeFetch.mock.calls[0][0]).toBe(url);
        const headers = new Headers(nodeFetch.mock.calls[0][1]?.headers);
        expect(headers.get("X-AuthKey")).toBe("test-auth-key");
        // 其它 init 字段原样透传
        expect(nodeFetch.mock.calls[0][1]?.method).toBe("POST");
        expect(nodeFetch.mock.calls[0][1]?.body).toBe("[]");
    });

    it("调用方已自带 X-AuthKey 时不覆盖", async () => {
        await fetch("http://127.0.0.1:16090/wave/service/ping", {
            headers: { "X-AuthKey": "caller-key" },
        });
        const headers = new Headers(nodeFetch.mock.calls[0][1]?.headers);
        expect(headers.get("X-AuthKey")).toBe("caller-key");
    });

    it("wavesrv respawn 换端口后动态跟随新 WAVE_SERVER_WEB_ENDPOINT", async () => {
        // respawn：endpoint 已切到新端口。旧端口 URL 不再匹配本地 endpoint → 回退 electron.net（对端已死，行为与今天一致）
        setWebEndpoint("127.0.0.1:31117");
        await fetch("http://127.0.0.1:16090/wave/service/ping");
        expect(nodeFetch).not.toHaveBeenCalled();
        expect(electronNetFetch).toHaveBeenCalledTimes(1);

        await fetch("http://127.0.0.1:31117/wave/service/ping");
        expect(nodeFetch).toHaveBeenCalledTimes(1);
        expect(new Headers(nodeFetch.mock.calls[0][1]?.headers).get("X-AuthKey")).toBe("test-auth-key");
    });

    it("外部 URL 仍走 electron.net.fetch（系统 / Clash 代理行为不变）", async () => {
        await fetch("https://api.example.com/v1/models", { method: "GET" });
        expect(nodeFetch).not.toHaveBeenCalled();
        expect(electronNetFetch).toHaveBeenCalledTimes(1);
        expect(electronNetFetch.mock.calls[0][0]).toBe("https://api.example.com/v1/models");
    });

    it("开关关闭时本地 wavesrv 也回退 electron.net.fetch", async () => {
        setMainDirectLoopbackFetchEnabled(false);
        await fetch("http://127.0.0.1:16090/wave/service/ping");
        expect(nodeFetch).not.toHaveBeenCalled();
        expect(electronNetFetch).toHaveBeenCalledTimes(1);
    });

    it("没有注入 AuthKey 时不走直连（避免 401 静默失败，退回原注入通道）", async () => {
        setMainProcessBackendAuthKey(null);
        await fetch("http://127.0.0.1:16090/wave/service/ping");
        expect(nodeFetch).not.toHaveBeenCalled();
        expect(electronNetFetch).toHaveBeenCalledTimes(1);
    });
});
