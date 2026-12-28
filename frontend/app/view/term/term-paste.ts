// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * Pure helpers for safe multiline bracketed paste into Pi TUI blocks.
 *
 * When Windows ConPTY swallows/drops DECSET 2004 (`\x1b[?2004h`), xterm.js's
 * `terminal.paste(text)` leaves `modes.bracketedPasteMode === false` and emits
 * raw `\r` bytes — causing Pi TUI to auto-submit each line instead of showing
 * a collapsed `[Paste #1 +N lines]` chip. Wrapping multiline pastes explicitly
 * for Pi blocks guarantees atomic delivery.
 */

export const BracketedPasteStart = "\x1b[200~";
export const BracketedPasteEnd = "\x1b[201~";

export function detectIsPiAgentMeta(meta: Record<string, unknown> | null | undefined): boolean {
    if (meta == null) {
        return false;
    }
    const provider = typeof meta["agent:provider"] === "string" ? meta["agent:provider"].trim().toLowerCase() : "";
    if (provider === "pi") {
        return true;
    }
    const session = typeof meta["agent:session"] === "string" ? meta["agent:session"].trim().toLowerCase() : "";
    if (session.startsWith("pi:")) {
        return true;
    }
    const cmd = typeof meta["cmd"] === "string" ? meta["cmd"].trim().toLowerCase() : "";
    if (cmd !== "") {
        const base = cmd.replace(/\\/g, "/").split("/").pop() ?? cmd;
        if (base === "pi" || base === "pi.exe" || base === "pi.cmd" || base === "pi.bat") {
            return true;
        }
    }
    return false;
}

export function shouldForceBracketedPaste(params: {
    text: string;
    bpmActive: boolean;
    isPiBlock: boolean;
}): boolean {
    if (!params.isPiBlock || params.bpmActive) {
        return false;
    }
    return /[\r\n]/.test(params.text);
}

/**
 * Sanitize embedded bracketed-paste escape sequences and normalize line endings
 * to `\r` (matching xterm.js `prepareTextForTerminal`) before wrapping in
 * `\x1b[200~...\x1b[201~`.
 */
export function formatForcedBracketedPaste(text: string): string {
    // xterm bracketed paste 协议转义序列清洗，有意匹配 \x1b
    // eslint-disable-next-line no-control-regex
    const sanitized = text.replace(/\x1b\[20[01]~/g, "");
    const normalized = sanitized.replace(/\r?\n/g, "\r");
    return `${BracketedPasteStart}${normalized}${BracketedPasteEnd}`;
}
