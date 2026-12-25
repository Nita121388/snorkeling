#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// echo-acp: a minimal ACP (Agent Client Protocol subset) sidecar agent.
//
// Snorkeling spawns this script (`chat.entry`) and speaks newline-delimited
// JSON-RPC 2.0 over stdin/stdout:
//   host -> plugin : initialize / session/new / session/prompt / session/cancel
//                    / permission/respond
//   plugin -> host : session/update (text_delta, tool_*, thinking_delta),
//                    session/request_permission, turn/done, turn/error
//
// Behavior: every prompt is echoed back in streamed text_delta chunks. When
// the message contains the word "permission", the agent first asks the human
// for permission (session/request_permission) and waits for
// permission/respond before finishing the turn: "allow" completes the echo,
// "deny" ends the turn without the echo.
//
// ~100 lines on purpose: this is the reference for "add a new agent to
// Snorkeling without recompiling it".

import readline from "node:readline";

const rl = readline.createInterface({ input: process.stdin, terminal: false });

let sessionCounter = 0;
let sessionId = null;
/** @type {Map<string, (outcome: string, args: any) => void>} */
const pendingPermissions = new Map();

function send(obj) {
    process.stdout.write(JSON.stringify(obj) + "\n");
}

function reply(id, result) {
    send({ jsonrpc: "2.0", id, result });
}

function fail(id, message) {
    send({ jsonrpc: "2.0", id, error: { code: -32000, message } });
}

function notify(method, params) {
    send({ jsonrpc: "2.0", method, params });
}

function streamText(text) {
    // Echo in ~24-char chunks to exercise the streaming path.
    for (let i = 0; i < text.length; i += 24) {
        notify("session/update", {
            sessionId,
            update: { type: "text_delta", delta: text.slice(i, i + 24) },
        });
    }
}

function finishTurn(usage) {
    notify("turn/done", { sessionId, usage: usage ?? { input: 1, output: 1 } });
}

async function handlePrompt(id, params) {
    const message = String(params?.message ?? "");
    const wantsPermission = message.toLowerCase().includes("permission");
    if (!wantsPermission) {
        reply(id, { sessionId });
        streamText(`echo: ${message}`);
        finishTurn({ input: message.length, output: message.length });
        return;
    }
    // Ask the human once, then wait for permission/respond.
    const requestId = `perm-${++sessionCounter}`;
    reply(id, { sessionId, pending: requestId });
    notify("session/update", {
        sessionId,
        update: { type: "thinking_delta", delta: "guard: permission requested" },
    });
    notify("session/request_permission", {
        sessionId,
        requestId,
        kind: "command",
        title: "Allow echo-acp to complete this guarded echo?",
        options: [{ id: "allow", name: "Allow" }, { id: "deny", name: "Deny" }],
    });
    pendingPermissions.set(requestId, (outcome) => {
        if (outcome === "allow") {
            streamText(`echo (allowed): ${message}`);
            finishTurn({ input: message.length, output: message.length });
        } else {
            notify("turn/error", { sessionId, message: "permission denied by user" });
        }
    });
}

rl.on("line", (line) => {
    line = line.trim();
    if (!line) return;
    let frame;
    try {
        frame = JSON.parse(line);
    } catch {
        return; // tolerate noise
    }
    const { id, method, params } = frame;
    switch (method) {
        case "initialize":
            reply(id, {
                protocolVersion: params?.protocolVersion ?? "acp-v1",
                agentInfo: { name: "echo-acp", version: "0.1.0" },
            });
            break;
        case "session/new":
            sessionId = `echo-${++sessionCounter}`;
            reply(id, { sessionId });
            break;
        case "session/prompt":
            handlePrompt(id, params);
            break;
        case "session/cancel":
            notify("session/update", {
                sessionId,
                update: { type: "text_delta", delta: "[cancelled]" },
            });
            finishTurn();
            reply(id, {});
            break;
        case "permission/respond": {
            const requestId = params?.requestId;
            const resolver = pendingPermissions.get(requestId);
            pendingPermissions.delete(requestId);
            if (resolver) resolver(String(params?.outcome ?? "deny"));
            reply(id, {});
            break;
        }
        default:
            if (id !== undefined) fail(id, `unknown method ${method}`);
    }
});

rl.on("close", () => {
    // stdin closed: the host is shutting us down.
    process.exit(0);
});

process.stderr.write("echo-acp sidecar ready\n");
