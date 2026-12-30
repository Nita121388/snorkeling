// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { type WebSocket, newWebSocket } from "@/util/wsutil";
import debug from "debug";
import { sprintf } from "sprintf-js";

const AuthKeyHeader = "X-AuthKey";

const dlog = debug("wave:ws");

const WarnWebSocketSendSize = 1024 * 1024; // 1MB
const MaxWebSocketSendSize = 5 * 1024 * 1024; // 5MB
const reconnectHandlers: (() => void)[] = [];
const StableConnTime = 2000;

function addWSReconnectHandler(handler: () => void) {
    reconnectHandlers.push(handler);
}

function removeWSReconnectHandler(handler: () => void) {
    const index = reconnectHandlers.indexOf(handler);
    if (index > -1) {
        reconnectHandlers.splice(index, 1);
    }
}

type WSEventCallback = (arg0: WSEventType) => void;

type ElectronOverrideOpts = {
    authKey: string;
};

class WSControl {
    wsConn: WebSocket;
    open: boolean;
    opening: boolean = false;
    reconnectTimes: number = 0;
    msgQueue: any[] = [];
    stableId: string;
    messageCallback: WSEventCallback;
    watchSessionId: string = null;
    watchScreenId: string = null;
    wsLog: string[] = [];
    baseHostPort: string;
    lastReconnectTime: number = 0;
    eoOpts: ElectronOverrideOpts;
    noReconnect: boolean = false;
    onOpenTimeoutId: NodeJS.Timeout = null;
    reconnectTimeoutId: NodeJS.Timeout = null;
    pingIntervalId: NodeJS.Timeout = null;

    constructor(
        baseHostPort: string,
        stableId: string,
        messageCallback: WSEventCallback,
        electronOverrideOpts?: ElectronOverrideOpts
    ) {
        this.baseHostPort = baseHostPort;
        this.messageCallback = messageCallback;
        this.stableId = stableId;
        this.open = false;
        this.eoOpts = electronOverrideOpts;
        this.pingIntervalId = setInterval(this.sendPing.bind(this), 5000);
    }

    shutdown() {
        this.noReconnect = true;
        if (this.reconnectTimeoutId) {
            clearTimeout(this.reconnectTimeoutId);
            this.reconnectTimeoutId = null;
        }
        if (this.pingIntervalId) {
            clearInterval(this.pingIntervalId);
            this.pingIntervalId = null;
        }
        if (this.onOpenTimeoutId) {
            clearTimeout(this.onOpenTimeoutId);
            this.onOpenTimeoutId = null;
        }
        // respawn race: the socket may already be gone (never connected, or
        // terminated by retargetAndReconnect before shutdown ran).
        if (this.wsConn != null) {
            const conn = this.wsConn;
            this.wsConn = null;
            try {
                conn.close();
            } catch (e) {
                dlog("shutdown close error:", e);
            }
        }
    }

    connectNow(desc: string) {
        if (this.open || this.noReconnect) {
            return;
        }
        this.lastReconnectTime = Date.now();
        dlog("try reconnect:", desc);
        this.opening = true;
        this.wsConn = newWebSocket(
            this.baseHostPort + "/ws?stableid=" + encodeURIComponent(this.stableId),
            this.eoOpts
                ? {
                      [AuthKeyHeader]: this.eoOpts.authKey,
                  }
                : null
        );
        this.wsConn.onopen = (e: Event) => {
            this.onopen(e);
        };
        this.wsConn.onmessage = (e: MessageEvent) => {
            this.onmessage(e);
        };
        this.wsConn.onclose = (e: CloseEvent) => {
            this.onclose(e);
        };
        // Node `ws` inherits EventEmitter: an unhandled 'error' event (e.g.
        // ECONNREFUSED while wavesrv is restarting) throws synchronously as an
        // uncaughtException and kills the Electron main process. The browser
        // WebSocket only needs onclose (onerror always precedes it), but the
        // Node socket must always have an 'error' listener.
        const nodeConn = this.wsConn as any;
        if (typeof nodeConn.on === "function" && typeof nodeConn.onerror !== "function") {
            nodeConn.on("error", (err: Error) => {
                this.onerror(err);
            });
        } else if (typeof this.wsConn.onerror !== "function") {
            this.wsConn.onerror = (e: Event) => {
                this.onerror(e);
            };
        }
    }

    onerror(err: unknown) {
        // Never rethrow and never drive reconnect here: `onclose` always
        // follows and owns the backoff state machine.
        try {
            dlog("connection error:", err instanceof Error ? err.message : String(err));
        } catch (e) {
            // dlog must never throw during a transport failure.
        }
    }

    reconnect(forceClose?: boolean) {
        if (this.noReconnect) {
            return;
        }
        if (this.open) {
            if (forceClose) {
                this.wsConn?.close(); // this will force a reconnect
            }
            return;
        }
        this.reconnectTimes++;
        if (this.reconnectTimes > 20) {
            dlog("cannot connect, giving up");
            return;
        }
        const timeoutArr = [0, 0, 2, 5, 10, 10, 30, 60];
        let timeout = 60;
        if (this.reconnectTimes < timeoutArr.length) {
            timeout = timeoutArr[this.reconnectTimes];
        }
        if (Date.now() - this.lastReconnectTime < 500) {
            timeout = 1;
        }
        if (timeout > 0) {
            dlog(sprintf("sleeping %ds", timeout));
        }
        if (this.reconnectTimeoutId) {
            clearTimeout(this.reconnectTimeoutId);
        }
        this.reconnectTimeoutId = setTimeout(() => {
            this.reconnectTimeoutId = null;
            // The give-up verdict may have landed between scheduling and firing
            // (e.g. many failed attempts while wavesrv was down); re-check so a
            // stale retry cannot resurrect the dead endpoint.
            if (this.reconnectTimes > 20) {
                dlog("reconnect timer fired after giving up; skipping");
                return;
            }
            this.connectNow(String(this.reconnectTimes));
        }, timeout * 1000);
    }

    // retargetAndReconnect is called by the Electron main process right after a
    // respawned wavesrv reports its new random port. It swaps the endpoint,
    // clears the backoff/give-up state, detaches the dead socket and connects to
    // the new backend immediately. `onopen` then re-runs every registered
    // reconnect handler (RPC route re-announce + WPS resubscribe).
    retargetAndReconnect(newBaseHostPort: string) {
        if (newBaseHostPort != null) {
            this.baseHostPort = newBaseHostPort;
        }
        this.noReconnect = false;
        this.reconnectTimes = 0;
        this.open = false;
        this.opening = false;
        if (this.reconnectTimeoutId) {
            clearTimeout(this.reconnectTimeoutId);
            this.reconnectTimeoutId = null;
        }
        if (this.onOpenTimeoutId) {
            clearTimeout(this.onOpenTimeoutId);
            this.onOpenTimeoutId = null;
        }
        const oldConn = this.wsConn;
        if (oldConn != null) {
            // Detach handlers so a late close/error from the dead socket cannot
            // drive the state machine; keep the Node error listener in place so
            // a late ECONNREFUSED never becomes an uncaughtException.
            oldConn.onopen = null;
            oldConn.onmessage = null;
            oldConn.onclose = null;
            const anyConn = oldConn as any;
            try {
                if (typeof anyConn.terminate === "function") {
                    anyConn.terminate();
                } else {
                    oldConn.close();
                }
            } catch (e) {
                dlog("retarget: old socket close error:", e);
            }
        }
        this.wsConn = null;
        dlog("retargeting connection to", this.baseHostPort);
        this.connectNow("wavesrv-respawn");
    }

    onclose(event: CloseEvent) {
        // console.log("close", event);
        if (this.onOpenTimeoutId) {
            clearTimeout(this.onOpenTimeoutId);
        }
        if (event.wasClean) {
            dlog("connection closed");
        } else {
            dlog("connection error/disconnected");
        }
        if (this.open || this.opening) {
            this.open = false;
            this.opening = false;
            this.reconnect();
        }
    }

    onopen(e: Event) {
        dlog("connection open");
        this.open = true;
        this.opening = false;
        this.onOpenTimeoutId = setTimeout(() => {
            this.reconnectTimes = 0;
            dlog("clear reconnect times");
        }, StableConnTime);
        for (const handler of reconnectHandlers) {
            handler();
        }
        this.runMsgQueue();
    }

    runMsgQueue() {
        if (!this.open) {
            return;
        }
        if (this.msgQueue.length == 0) {
            return;
        }
        const msg = this.msgQueue.shift();
        this.sendMessage(msg);
        setTimeout(() => {
            this.runMsgQueue();
        }, 100);
    }

    onmessage(event: MessageEvent) {
        let eventData = null;
        if (event.data != null) {
            eventData = JSON.parse(event.data);
        }
        if (eventData == null) {
            return;
        }
        if (eventData.type == "ping") {
            this.wsConn.send(JSON.stringify({ type: "pong", stime: Date.now() }));
            return;
        }
        if (eventData.type == "pong") {
            // nothing
            return;
        }
        if (this.messageCallback) {
            try {
                this.messageCallback(eventData);
            } catch (e) {
                console.log("[error] messageCallback", e);
            }
        }
    }

    sendPing() {
        if (!this.open) {
            return;
        }
        const conn = this.wsConn as any;
        // The backend can die between the open flag being set and the ping
        // tick; a raw send would throw "WebSocket is not open".
        if (conn == null || (typeof conn.readyState === "number" && conn.readyState !== 1)) {
            return;
        }
        try {
            conn.send(JSON.stringify({ type: "ping", stime: Date.now() }));
        } catch (e) {
            dlog("ping failed:", e);
        }
    }

    sendMessage(data: WSCommandType) {
        if (!this.open) {
            return;
        }
        const msg = JSON.stringify(data);
        const byteSize = new Blob([msg]).size;
        if (byteSize > MaxWebSocketSendSize) {
            console.log("ws message too large", byteSize, data.wscommand, msg.substring(0, 100));
            return;
        }
        if (byteSize > WarnWebSocketSendSize) {
            console.log("ws message large", byteSize, data.wscommand, msg.substring(0, 100));
        }
        this.wsConn.send(msg);
    }

    pushMessage(data: WSCommandType) {
        if (!this.open) {
            if (data.wscommand === "rpc" && data.message) {
                const cmd = data.message.command;
                if (cmd === "routeannounce" || cmd === "routeunannounce") {
                    return;
                }
            }
            this.msgQueue.push(data);
            return;
        }
        this.sendMessage(data);
    }
}

let globalWS: WSControl;
function initGlobalWS(
    baseHostPort: string,
    stableId: string,
    messageCallback: WSEventCallback,
    electronOverrideOpts?: ElectronOverrideOpts
) {
    globalWS = new WSControl(baseHostPort, stableId, messageCallback, electronOverrideOpts);
}

function sendRawRpcMessage(msg: RpcMessage) {
    const wsMsg: WSRpcCommand = { wscommand: "rpc", message: msg };
    sendWSCommand(wsMsg);
}

function sendWSCommand(cmd: WSCommandType) {
    globalWS?.pushMessage(cmd);
}

export {
    WSControl,
    addWSReconnectHandler,
    globalWS,
    initGlobalWS,
    removeWSReconnectHandler,
    sendRawRpcMessage,
    sendWSCommand,
    type ElectronOverrideOpts,
};
