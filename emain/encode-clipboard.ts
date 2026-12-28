// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// macOS bplist00 encoder for clipboard file lists.
// Uses system `plutil` to convert XML plist → binary plist reliably.
// NSFilenamesPboardType and public.file-url both require bplist00 format.
//
// The pure helpers below (filePathToUrl / encodeUriList /
// encodeGnomeCopiedFiles) are platform-independent and plutil-free, so Linux
// file-list formats and their unit tests run on every platform.

import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export function encodeFilePathsBplist(filePaths: string[]): Buffer {
    const xml = encodeXmlPlist(filePaths);
    const result = spawnSync("/usr/bin/plutil", ["-convert", "binary1", "-o", "-", "-"], {
        input: xml,
    });
    if (result.status !== 0) {
        throw new Error(`plutil failed: ${result.stderr?.toString() ?? "unknown error"}`);
    }
    return result.stdout as Buffer;
}

// filePathToUrl converts a native local file path to its file:// URL form,
// percent-encoding spaces, CJK characters, `#`, `?` and `%` the way the target
// apps (Finder, Nautilus, Dolphin, chat clients) require. Backslashes and
// duplicated slashes are normalized first: pathToFileURL never understands
// backslashes, and stray empty segments would produce an invalid URL.
export function filePathToUrl(filePath: string): string {
    const posixPath = filePath.replace(/\\/g, "/").replace(/\/+/g, "/");
    return pathToFileURL(posixPath).toString();
}

// encodeUriList builds the `text/uri-list` payload (RFC 2483): one file:// URL
// per line, CRLF separated, with a trailing CRLF.
export function encodeUriList(filePaths: string[]): Buffer {
    const urls = filePaths.map((filePath) => filePathToUrl(filePath));
    return Buffer.from(urls.join("\r\n") + "\r\n", "utf8");
}

// encodeGnomeCopiedFiles builds the `x-special/gnome-copied-files` payload:
// a `copy`/`cut` header line followed by one file:// URL per line.
export function encodeGnomeCopiedFiles(filePaths: string[], action: "copy" | "cut" = "copy"): Buffer {
    const urls = filePaths.map((filePath) => filePathToUrl(filePath));
    return Buffer.from(`${action}\n${urls.join("\n")}`, "utf8");
}

export function encodeFileUrlsBplist(filePaths: string[]): Buffer {
    const urls = filePaths.map((p) => filePathToUrl(p));
    return encodeFilePathsBplist(urls);
}

// Generate a standard XML plist containing an NSArray of strings (or empty array).
function encodeXmlPlist(filePaths: string[]): string {
    const escaped = filePaths.map((p) =>
        p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    );
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
        '<plist version="1.0">',
        "<array>",
        ...escaped.map((s) => `  <string>${s}</string>`),
        "</array>",
        "</plist>",
    ].join("\n");
}
