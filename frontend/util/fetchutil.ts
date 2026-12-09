// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Utility to abstract the fetch function so the Electron net module can be used when available.

import { getWebServerEndpoint } from "./endpoints";

let net: Electron.Net;

if (typeof window === "undefined") {
    try {
        // 单测里 "electron" mock 可能不提供 net；缺省链上的 rejection 不能变成
        // Unhandled Rejection，否则任何主进程单测都会被污染。
        import("electron")
            .then(({ net: electronNet }) => (net = electronNet))
            .catch(() => {
                // do nothing (renderer / test environment without electron.net)
            });
    } catch (e) {
        // do nothing
    }
}

/**
 * N-1209-perf-tabswitch-main-fastpath:
 * 主进程请求本地 wavesrv 时绕过 electron.net.fetch（Chromium NetworkService），
 * 直连 Node 原生 globalThis.fetch。
 *
 * 为什么：主进程的本地回环请求走 electron.net.fetch 会被送进 NetworkService ——
 *  1. 系统代理/TUN/WPAD 抖动时 ProxyResolutionService 可能阻塞本地回环请求长达 30s
 *     （0.0.148 实测热切 backend 峰值 30.8s 假死，恰逢 Clash TUN 代理连接超时释放）；
 *  2. 每次请求都要跨回主进程触发 webRequest.onBeforeSendHeaders 才能注入 X-AuthKey；
 *  3. 与所有渲染进程共享 Chromium 单源 6 连接 HTTP/1.1 池，冷 Tab 的散装 GetObject
 *     能把主进程的 SetActiveTab 挤到队尾（实测排队 608~643ms）。
 *
 * 红线：只在「主进程 && 命中 getWebServerEndpoint() 的本地 wavesrv URL」时直连。
 * 外部 URL 与 <webview> 流量必须保持 electron.net.fetch（系统/Clash 代理行为不变）。
 * 严禁在本文件 import emain/*（本文件同时打进渲染进程 bundle）——AuthKey 由
 * emain/authkey.ts 通过 setMainProcessBackendAuthKey 注入。
 *
 * 每次调用动态读 getWebServerEndpoint()：主进程实现实时读
 * process.env.WAVE_SERVER_WEB_ENDPOINT，wavesrv OOM respawn 换端口后自动跟随。
 */
export const MAIN_DIRECT_LOOPBACK_FETCH_ENABLED = true;
let mainDirectLoopbackFetchEnabled = MAIN_DIRECT_LOOPBACK_FETCH_ENABLED;
let mainProcessBackendAuthKey: string = null;

export function setMainDirectLoopbackFetchEnabled(enabled: boolean): void {
    mainDirectLoopbackFetchEnabled = enabled;
}

/** 由 emain/authkey.ts 注入内存里的 AuthKey；null/空 = 未注入，退回 electron.net 通道。 */
export function setMainProcessBackendAuthKey(authKey: string): void {
    mainProcessBackendAuthKey = authKey;
}

/** 纯判定：url 是否指向本地 wavesrv（精确同源或以 endpoint + "/" 为前缀）。 */
export function isLocalWaveServerUrl(urlStr: string, webEndpoint: string): boolean {
    if (!urlStr || !webEndpoint) {
        return false;
    }
    return urlStr === webEndpoint || urlStr.startsWith(webEndpoint + "/");
}

export function fetch(input: string | GlobalRequest | URL, init?: RequestInit): Promise<Response> {
    const urlStr = input.toString();
    if (
        typeof window === "undefined" &&
        mainDirectLoopbackFetchEnabled &&
        mainProcessBackendAuthKey != null &&
        isLocalWaveServerUrl(urlStr, getWebServerEndpoint())
    ) {
        // Node 原生 fetch：不经 NetworkService（代理解析 / 连接池 / webRequest 注入），
        // AuthKey 从内存直接带上（与 onBeforeSendHeaders 注入同名的头，若调用方已自带则不覆盖）。
        const headers = new Headers(init?.headers);
        if (!headers.has("X-AuthKey")) {
            headers.set("X-AuthKey", mainProcessBackendAuthKey);
        }
        return globalThis.fetch(input, { ...init, headers });
    }
    if (net) {
        return net.fetch(urlStr, init);
    } else {
        return globalThis.fetch(input, init);
    }
}
