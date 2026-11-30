// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// D-C (wavesrv OOM 修复) 回归锁。
//
// 缺陷 1：主进程 Node `ws` 继承 EventEmitter，没有 `error` 监听时 emit('error')
// 会直接抛出未捕获异常 —— wavesrv OOM 死掉后 reconnect 打旧端口收到
// ECONNREFUSED → emain 的 uncaughtException → setUserConfirmedQuit(true) →
// 整个 Electron 被 quit，respawn 链路被架空。
// 缺陷 2：wavesrv respawn 后绑定新随机端口，端点缓存/重连状态机必须能切换端点。
//
// 这里的 fake socket 刻意模仿 npm `ws`：`on()` 走 EventEmitter 语义（无 error
// listener 时 `emit("error")` 直接 throw），`onopen/onclose/onmessage` 是属性赋值。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
    sockets: [] as any[],
}));

vi.mock("@/util/wsutil", () => {
    return {
        newWebSocket: (url: string) => {
            const sock = new FakeNodeSocket(url);
            hoisted.sockets.push(sock);
            return sock;
        },
    };
});

class FakeNodeSocket {
    url: string;
    readyState = 0; // CONNECTING
    onopen: ((e: any) => void) | null = null;
    onmessage: ((e: any) => void) | null = null;
    onclose: ((e: any) => void) | null = null;
    onerror: ((e: any) => void) | null = null;
    sent: string[] = [];
    closed = false;
    terminated = false;
    private listeners = new Map<string, ((...args: any[]) => void)[]>();

    constructor(url: string) {
        this.url = url;
    }

    on(event: string, cb: (...args: any[]) => void) {
        const list = this.listeners.get(event) ?? [];
        list.push(cb);
        this.listeners.set(event, list);
        return this;
    }

    listenerCount(event: string): number {
        return (this.listeners.get(event) ?? []).length;
    }

    emit(event: string, ...args: any[]) {
        const list = this.listeners.get(event) ?? [];
        // npm `ws` (EventEmitter) 的语义：没有 error listener 时直接把错误抛给调用方。
        if (event === "error" && list.length === 0) {
            throw args[0];
        }
        for (const cb of list) {
            cb(...args);
        }
        return list.length;
    }

    fireOpen() {
        this.readyState = 1;
        this.onopen?.({ type: "open" });
    }

    fireClose(wasClean: boolean) {
        this.readyState = 3;
        this.onclose?.({ wasClean });
    }

    fireMessage(data: string) {
        this.onmessage?.({ data } as any);
    }

    close() {
        this.closed = true;
        this.readyState = 3;
    }

    terminate() {
        this.terminated = true;
        this.readyState = 3;
    }

    send(msg: string) {
        // 真 socket 断开后 send 会抛 "WebSocket is not open"。
        if (this.readyState !== 1) {
            throw new Error("WebSocket is not open");
        }
        this.sent.push(msg);
    }
}

async function loadWS() {
    return await import("./ws");
}

function makeControl(wsmod: Awaited<ReturnType<typeof loadWS>>, url = "ws://127.0.0.1:50676") {
    const cb = vi.fn();
    const control = new wsmod.WSControl(url, "test-stable-id", cb);
    return { control, cb };
}

describe("WSControl Node ws error handling (缺陷 1)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        hoisted.sockets.length = 0;
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("registers an error listener on the Node socket so ECONNREFUSED is not thrown as uncaughtException", async () => {
        const wsmod = await loadWS();
        const { control } = makeControl(wsmod);
        control.connectNow("test");
        const sock = hoisted.sockets[0];
        expect(sock).toBeTruthy();
        expect(sock.listenerCount("error")).toBeGreaterThan(0);
        // 修复前：Node EventEmitter 无 error 监听 → 这里直接 throw
        expect(() => sock.emit("error", new Error("connect ECONNREFUSED 127.0.0.1:50676"))).not.toThrow();
        control.shutdown();
    });

    it("still drives reconnect from the close event that follows an error", async () => {
        const wsmod = await loadWS();
        const { control } = makeControl(wsmod);
        control.connectNow("test");
        const sock = hoisted.sockets[0];
        sock.fireOpen();
        expect(control.open).toBe(true);
        sock.emit("error", new Error("socket hang up"));
        sock.fireClose(false);
        expect(control.open).toBe(false);
        // reconnect() 用 setTimeout 调度：推进定时器后必须发起新连接
        vi.advanceTimersByTime(5000);
        expect(hoisted.sockets.length).toBe(2);
        control.shutdown();
    });

    it("sendPing does not throw when the socket died between open and the ping tick", async () => {
        const wsmod = await loadWS();
        const { control } = makeControl(wsmod);
        control.connectNow("test");
        const sock = hoisted.sockets[0];
        sock.fireOpen();
        sock.readyState = 3; // 后端刚死：open 标记还没被 onclose 清掉
        expect(() => control.sendPing()).not.toThrow();
        control.shutdown();
    });

    it("shutdown is safe when no socket exists (respawn race)", async () => {
        const wsmod = await loadWS();
        const { control } = makeControl(wsmod);
        // 从未 connectNow：wsConn == null
        expect(() => control.shutdown()).not.toThrow();
    });
});

describe("WSControl.retargetAndReconnect (缺陷 2：respawn 换端口)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        hoisted.sockets.length = 0;
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("connects to the new endpoint immediately, resets backoff state, and detaches the old socket", async () => {
        const wsmod = await loadWS();
        const { control } = makeControl(wsmod, "ws://127.0.0.1:50676");
        control.connectNow("boot");
        const oldSock = hoisted.sockets[0];
        oldSock.fireOpen();
        // 旧端口连不上：累加退避计数（>20 时现有实现永久放弃重连）
        control.reconnectTimes = 12;

        control.retargetAndReconnect("ws://127.0.0.1:60000");

        expect(control.baseHostPort).toBe("ws://127.0.0.1:60000");
        expect(control.reconnectTimes).toBe(0);
        const newSock = hoisted.sockets[hoisted.sockets.length - 1];
        expect(newSock.url).toContain("127.0.0.1:60000");
        expect(oldSock.terminated || oldSock.closed).toBe(true);
        // 旧 socket 迟到的 error/close 不允许打断新连接
        expect(() => oldSock.emit("error", new Error("late ECONNREFUSED"))).not.toThrow();
        expect(() => oldSock.fireClose(false)).not.toThrow();
        expect(control.open).toBe(false);
        newSock.fireOpen();
        expect(control.open).toBe(true);
        control.shutdown();
    });

    it("fires the registered reconnect handlers on the new connection (RPC routes + WPS resubscribe)", async () => {
        const wsmod = await loadWS();
        const handler = vi.fn();
        wsmod.addWSReconnectHandler(handler);
        try {
            const { control } = makeControl(wsmod);
            control.connectNow("boot");
            hoisted.sockets[0].fireOpen();
            handler.mockClear();

            control.retargetAndReconnect("ws://127.0.0.1:60001");
            hoisted.sockets[hoisted.sockets.length - 1].fireOpen();
            expect(handler).toHaveBeenCalledTimes(1);
            control.shutdown();
        } finally {
            wsmod.removeWSReconnectHandler(handler);
        }
    });

    it("recovers from the permanent give-up state (reconnectTimes > 20)", async () => {
        const wsmod = await loadWS();
        const { control } = makeControl(wsmod);
        control.connectNow("boot");
        hoisted.sockets[0].fireOpen();
        hoisted.sockets[0].fireClose(false);
        control.reconnectTimes = 25;
        const before = hoisted.sockets.length;
        control.reconnect();
        vi.advanceTimersByTime(30000);
        expect(hoisted.sockets.length).toBe(before); // 已放弃，不再连

        control.retargetAndReconnect("ws://127.0.0.1:60002");
        expect(hoisted.sockets.length).toBe(before + 1);
        expect(hoisted.sockets[hoisted.sockets.length - 1].url).toContain("127.0.0.1:60002");
        control.shutdown();
    });
});

describe("endpoints main-process cache invalidation (缺陷 2)", () => {
    afterEach(() => {
        delete (globalThis as any).window;
        delete process.env["WAVE_SERVER_WS_ENDPOINT"];
        delete process.env["WAVE_SERVER_WEB_ENDPOINT"];
    });

    it("reads process.env on every call in the Electron main process (respawned port is visible)", async () => {
        delete (globalThis as any).window; // Node/Electron main
        const ep = await import("@/util/endpoints");
        ep.resetEndpointCache();
        process.env[ep.WSServerEndpointVarName] = "127.0.0.1:1111";
        expect(ep.getWSServerEndpoint()).toBe("ws://127.0.0.1:1111");
        process.env[ep.WSServerEndpointVarName] = "127.0.0.1:2222";
        expect(ep.getWSServerEndpoint()).toBe("ws://127.0.0.1:2222");
        process.env[ep.WebServerEndpointVarName] = "127.0.0.1:3333";
        expect(ep.getWebServerEndpoint()).toBe("http://127.0.0.1:3333");
        process.env[ep.WebServerEndpointVarName] = "127.0.0.1:4444";
        expect(ep.getWebServerEndpoint()).toBe("http://127.0.0.1:4444");
    });

    it("keeps the renderer single-read cache, and resetEndpointCache forces a re-read", async () => {
        const getEnv = vi.fn((name: string) =>
            name === "WAVE_SERVER_WS_ENDPOINT" ? "127.0.0.1:5555" : "127.0.0.1:6666"
        );
        (globalThis as any).window = { api: { getEnv } };
        const ep = await import("@/util/endpoints");
        ep.resetEndpointCache();
        expect(ep.getWSServerEndpoint()).toBe("ws://127.0.0.1:5555");
        expect(ep.getWSServerEndpoint()).toBe("ws://127.0.0.1:5555");
        const wsCalls = getEnv.mock.calls.filter((c) => c[0] === "WAVE_SERVER_WS_ENDPOINT").length;
        expect(wsCalls).toBe(1); // 渲染进程只查一次同步 IPC
        ep.resetEndpointCache();
        ep.getWSServerEndpoint();
        expect(getEnv.mock.calls.filter((c) => c[0] === "WAVE_SERVER_WS_ENDPOINT").length).toBe(2);
    });
});
