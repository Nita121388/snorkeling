// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { ipcMain } from "electron";
import { getWebServerEndpoint, getWSServerEndpoint } from "../frontend/util/endpoints";
import { setMainProcessBackendAuthKey } from "../frontend/util/fetchutil";

const AuthKeyHeader = "X-AuthKey";
export const WaveAuthKeyEnv = "WAVETERM_AUTH_KEY";
export const AuthKey = crypto.randomUUID();

// N-1209-perf-tabswitch-main-fastpath: 把内存里的 AuthKey 注入 fetchutil，
// 让主进程直连本地 wavesrv 时跳过 webRequest 跨进程注入（渲染进程仍走
// onBeforeSendHeaders，两个通道注入同一个值，互不影响）。
setMainProcessBackendAuthKey(AuthKey);

ipcMain.on("get-auth-key", (event) => {
    event.returnValue = AuthKey;
});

export function configureAuthKeyRequestInjection(session: Electron.Session) {
    const filter: Electron.WebRequestFilter = {
        urls: [`${getWebServerEndpoint()}/*`, `${getWSServerEndpoint()}/*`],
    };
    session.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
        details.requestHeaders[AuthKeyHeader] = AuthKey;
        callback({ requestHeaders: details.requestHeaders });
    });
}

// refreshAuthKeyRequestInjection re-registers the X-AuthKey injection for every
// active session after a wavesrv respawn: the filter was captured with the old
// (now dead) random port, and without a refresh every reloaded tab would get
// 401-rejected by the new backend. Calling onBeforeSendHeaders again on the
// same session replaces the previous listener, so no explicit removal exists.
export function refreshAuthKeyRequestInjection(sessions: Iterable<Electron.Session>): void {
    const seen = new Set<Electron.Session>();
    for (const session of sessions) {
        if (session == null || seen.has(session)) {
            continue;
        }
        seen.add(session);
        configureAuthKeyRequestInjection(session);
    }
}
