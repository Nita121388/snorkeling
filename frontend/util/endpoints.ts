// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { isPreviewWindow } from "@/app/store/windowtype";
import { getEnv } from "./getenv";

export const WebServerEndpointVarName = "WAVE_SERVER_WEB_ENDPOINT";
export const WSServerEndpointVarName = "WAVE_SERVER_WS_ENDPOINT";

// The renderer reads the endpoint via a synchronous IPC once and caches it for
// the lifetime of the page (a renderer reload re-initializes the module, which
// picks up the new port). The Electron main process, by contrast, must read
// `process.env` on every call: after a wavesrv respawn the backend binds a new
// random port and rewrites `process.env[WSServerEndpointVarName]`, so a cached
// value would keep pointing at the dead port (authkey/webRequest filters,
// wos.ts, emain-ipc.ts, emain-util.ts all read through these getters).
let cachedWebEndpoint: string | null | undefined = undefined;
let cachedWSEndpoint: string | null | undefined = undefined;

export function resetEndpointCache(): void {
    cachedWebEndpoint = undefined;
    cachedWSEndpoint = undefined;
}

export function getWebServerEndpoint(): string {
    if (isPreviewWindow()) return null;
    if (globalThis.window == null) {
        // Electron main process: process.env is updated by every wavesrv start.
        return `http://${getEnv(WebServerEndpointVarName)}`;
    }
    if (cachedWebEndpoint === undefined) {
        cachedWebEndpoint = `http://${getEnv(WebServerEndpointVarName)}`;
    }
    return cachedWebEndpoint;
}

export function getWSServerEndpoint(): string {
    if (isPreviewWindow()) return null;
    if (globalThis.window == null) {
        // Electron main process: process.env is updated by every wavesrv start.
        return `ws://${getEnv(WSServerEndpointVarName)}`;
    }
    if (cachedWSEndpoint === undefined) {
        cachedWSEndpoint = `ws://${getEnv(WSServerEndpointVarName)}`;
    }
    return cachedWSEndpoint;
}
