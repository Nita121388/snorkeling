// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import {
    computeWrappedTerminalLinks,
    createWrappedTerminalLinkProvider,
    type TermBufferCellLike,
    type TermBufferLike,
    type TermBufferLineLike,
} from "./term-wrapped-link-provider";

type FakeLineSpec = string | { text: string; isWrapped?: boolean };

function charDisplayWidth(ch: string): number {
    // CJK 统一表意文字与常见全角标点在终端占 2 列。
    return /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 2 : 1;
}

function makeFakeBuffer(lineSpecs: FakeLineSpec[], cols = 80): TermBufferLike {
    const lines: TermBufferLineLike[] = lineSpecs.map((spec) => {
        const text = typeof spec === "string" ? spec : spec.text;
        const isWrapped = typeof spec === "string" ? false : Boolean(spec.isWrapped);
        const cells: { chars: string; width: number }[] = [];
        for (const ch of Array.from(text)) {
            const width = charDisplayWidth(ch);
            cells.push({ chars: ch, width });
            if (width === 2) {
                cells.push({ chars: "", width: 0 });
            }
        }
        while (cells.length < cols) {
            cells.push({ chars: "", width: 1 });
        }

        return {
            isWrapped,
            length: cells.length,
            getCell(x: number, cell?: TermBufferCellLike): TermBufferCellLike | undefined {
                const entry = cells[x];
                if (!entry) {
                    return undefined;
                }
                if (cell && "_assign" in (cell as Record<string, unknown>)) {
                    (cell as unknown as { _assign: (c: string, w: number) => void })._assign(entry.chars, entry.width);
                    return cell;
                }
                return {
                    getChars: () => entry.chars,
                    getWidth: () => entry.width,
                };
            },
            translateToString(trimRight = false): string {
                return trimRight ? text.trimEnd() : text;
            },
        };
    });

    return {
        length: lines.length,
        getLine: (y: number) => lines[y],
        getNullCell: () => {
            let chars = "";
            let width = 1;
            return {
                getChars: () => chars,
                getWidth: () => width,
                _assign(c: string, w: number) {
                    chars = c;
                    width = w;
                },
            } as TermBufferCellLike;
        },
    };
}

describe("computeWrappedTerminalLinks", () => {
    it("stitches native xterm isWrapped file:// URLs into a single continuous range", () => {
        const buffer = makeFakeBuffer([
            "file:///Users/nita/Primary/projects/snorkeling/docs/ans",
            { text: "wers/report.html", isWrapped: true },
        ]);

        const fromLine1 = computeWrappedTerminalLinks(buffer, 1);
        const fromLine2 = computeWrappedTerminalLinks(buffer, 2);

        expect(fromLine1).toHaveLength(1);
        expect(fromLine1[0].text).toBe("file:///Users/nita/Primary/projects/snorkeling/docs/answers/report.html");
        expect(fromLine1[0].range).toEqual({
            start: { x: 1, y: 1 },
            end: { x: 16, y: 2 },
        });
        expect(fromLine2).toEqual(fromLine1);
    });

    it("stitches TUI soft-wrapped indented file:// URLs when isWrapped is false", () => {
        const buffer = makeFakeBuffer([
            "  • 报告路径：file:///Users/nita/Primary/projects/snorkeling/docs/ans",
            "    wers/folder-index-icon-badges-20261123.html",
        ]);

        const line1 = computeWrappedTerminalLinks(buffer, 1);
        const line2 = computeWrappedTerminalLinks(buffer, 2);
        const expected =
            "file:///Users/nita/Primary/projects/snorkeling/docs/answers/folder-index-icon-badges-20261123.html";

        expect(line1).toHaveLength(1);
        expect(line1[0].text).toBe(expected);
        expect(line1[0].range.start.y).toBe(1);
        expect(line1[0].range.end.y).toBe(1);

        expect(line2).toHaveLength(1);
        expect(line2[0].text).toBe(expected);
        expect(line2[0].range).toEqual({
            start: { x: 5, y: 2 },
            end: { x: 47, y: 2 },
        });
    });

    it("stitches TUI box-bordered wrapped paths without underlining the box border", () => {
        const buffer = makeFakeBuffer([
            "│ 请查看 file:///Users/nita/Primary/projects/snorkeling/docs/ans │",
            "│ wers/report.html                                               │",
        ]);

        const line1 = computeWrappedTerminalLinks(buffer, 1);
        const line2 = computeWrappedTerminalLinks(buffer, 2);
        const expected = "file:///Users/nita/Primary/projects/snorkeling/docs/answers/report.html";

        expect(line1).toHaveLength(1);
        expect(line1[0].text).toBe(expected);
        // 第 1 行：`│ `(2) + `请查看`(6) + ` `(1) = 9 列，因此 file:/// 从第 10 列开始，止于右框线之前
        expect(line1[0].range.start).toEqual({ x: 10, y: 1 });
        expect(line1[0].range.end).toEqual({ x: 64, y: 1 });

        expect(line2).toHaveLength(1);
        expect(line2[0].text).toBe(expected);
        // 第 2 行：`│ `(2) 之后，`wers/report.html` 位于第 3..18 列，绝不碰到框线
        expect(line2[0].range).toEqual({
            start: { x: 3, y: 2 },
            end: { x: 18, y: 2 },
        });
    });

    it("stitches multi-line (3-4 line) wrapped absolute bare paths", () => {
        const buffer = makeFakeBuffer([
            "  /Users/nita/Primary/projects/ad-model-",
            "    training-archive/stages/",
            "    S27_full64_tpot_targeted_ceiling_trace/",
            "    README.md:388",
        ]);

        const expected =
            "/Users/nita/Primary/projects/ad-model-training-archive/stages/S27_full64_tpot_targeted_ceiling_trace/README.md:388";

        for (const row of [1, 2, 3, 4]) {
            const links = computeWrappedTerminalLinks(buffer, row);
            expect(links).toHaveLength(1);
            expect(links[0].text).toBe(expected);
            expect(links[0].range.start.y).toBe(row);
            expect(links[0].range.end.y).toBe(row);
        }
    });

    it("stitches relative paths split mid-word, mid-extension, or inside backticks", () => {
        const buffer = makeFakeBuffer([
            "  已修改 `frontend/app/view/term/term-wrapped-",
            "  link-provider.t",
            "  s:120`，请查看。",
        ]);

        const expected = "frontend/app/view/term/term-wrapped-link-provider.ts:120";
        expect(computeWrappedTerminalLinks(buffer, 1)[0]?.text).toBe(expected);
        expect(computeWrappedTerminalLinks(buffer, 2)[0]?.text).toBe(expected);
        expect(computeWrappedTerminalLinks(buffer, 3)[0]?.text).toBe(expected);
    });

    it("stitches paths split right at the extension dot or inside the extension", () => {
        const buf1 = makeFakeBuffer(["  /Users/nita/docs/report.", "  html"]);
        expect(computeWrappedTerminalLinks(buf1, 1)[0]?.text).toBe("/Users/nita/docs/report.html");
        expect(computeWrappedTerminalLinks(buf1, 2)[0]?.text).toBe("/Users/nita/docs/report.html");

        const buf2 = makeFakeBuffer(["  E:\\primary\\projects\\snorkeling\\docs\\report.ht", "  ml"]);
        expect(computeWrappedTerminalLinks(buf2, 1)[0]?.text).toBe("E:\\primary\\projects\\snorkeling\\docs\\report.html");
        expect(computeWrappedTerminalLinks(buf2, 2)[0]?.text).toBe("E:\\primary\\projects\\snorkeling\\docs\\report.html");
    });

    it("stitches wrapped https URLs and dirty file/// or vscode://file/ links", () => {
        const buffer = makeFakeBuffer([
            "  参考 https://github.com/commandline/waveterm/blob/main/frontend/app/",
            "    view/term/termwrap.ts#L197",
            "  以及 file///E:/primary/projects/snor",
            "    keling/docs/a.html",
            "  和 vscode://file/E:/code/term-",
            "    link.ts:42",
        ]);

        expect(computeWrappedTerminalLinks(buffer, 1)[0]?.text).toBe(
            "https://github.com/commandline/waveterm/blob/main/frontend/app/view/term/termwrap.ts#L197"
        );
        expect(computeWrappedTerminalLinks(buffer, 2)[0]?.text).toBe(
            "https://github.com/commandline/waveterm/blob/main/frontend/app/view/term/termwrap.ts#L197"
        );
        expect(computeWrappedTerminalLinks(buffer, 3)[0]?.text).toBe("file///E:/primary/projects/snorkeling/docs/a.html");
        expect(computeWrappedTerminalLinks(buffer, 4)[0]?.text).toBe("file///E:/primary/projects/snorkeling/docs/a.html");
        expect(computeWrappedTerminalLinks(buffer, 5)[0]?.text).toBe("vscode://file/E:/code/term-link.ts:42");
        expect(computeWrappedTerminalLinks(buffer, 6)[0]?.text).toBe("vscode://file/E:/code/term-link.ts:42");
    });

    it("handles CJK prose adjacent to paths without spaces and computes exact wide-char columns", () => {
        const buffer = makeFakeBuffer([
            "已修改frontend/app/view/term/termwrap.ts:197中的逻辑",
            "路径：/Users/nita/桌面/方案说明.md，请确认",
        ]);

        const links1 = computeWrappedTerminalLinks(buffer, 1);
        expect(links1).toHaveLength(1);
        expect(links1[0].text).toBe("frontend/app/view/term/termwrap.ts:197");
        // `已修改` 占 6 列，路径从第 7 列开始，长 38，止于第 44 列
        expect(links1[0].range).toEqual({ start: { x: 7, y: 1 }, end: { x: 44, y: 1 } });

        const links2 = computeWrappedTerminalLinks(buffer, 2);
        expect(links2).toHaveLength(1);
        expect(links2[0].text).toBe("/Users/nita/桌面/方案说明.md");
        // `路径：` 占 6 列，路径从第 7 列开始；`/Users/nita/`(12) + `桌面`(4) + `/`(1) + `方案说明`(8) + `.md`(3) = 28 列 → 7..34
        expect(links2[0].range).toEqual({ start: { x: 7, y: 2 }, end: { x: 34, y: 2 } });
    });

    it("does NOT merge consecutive separate file paths, bullet lists, or trailing prose", () => {
        const buffer = makeFakeBuffer([
            "  frontend/app/view/term/termwrap.ts",
            "  frontend/app/view/term/term-model.ts",
            "  - frontend/app/view/",
            "  - frontend/app/element/",
            "  /Users/nita/Primary/projects/snorkeling",
            "  然后执行 npm test 即可",
            "  Workspace is /Users/nita/Primary/projects/snorkeling",
            "  please check the build logs",
        ]);

        expect(computeWrappedTerminalLinks(buffer, 1).map((l) => l.text)).toEqual([
            "frontend/app/view/term/termwrap.ts",
        ]);
        expect(computeWrappedTerminalLinks(buffer, 2).map((l) => l.text)).toEqual([
            "frontend/app/view/term/term-model.ts",
        ]);
        expect(computeWrappedTerminalLinks(buffer, 3)).toEqual([]);
        expect(computeWrappedTerminalLinks(buffer, 4)).toEqual([]);
        expect(computeWrappedTerminalLinks(buffer, 5).map((l) => l.text)).toEqual([
            "/Users/nita/Primary/projects/snorkeling",
        ]);
        expect(computeWrappedTerminalLinks(buffer, 6)).toEqual([]);
        expect(computeWrappedTerminalLinks(buffer, 7).map((l) => l.text)).toEqual([
            "/Users/nita/Primary/projects/snorkeling",
        ]);
        expect(computeWrappedTerminalLinks(buffer, 8)).toEqual([]);
    });

    it("rejects non-path tokens like ratios, versions, MIME types, and unsupported schemes", () => {
        const buffer = makeFakeBuffer([
            "ratio 1.5/2 and/or HTTP/1.1 date 2026/11/28",
            "Content-Type: application/json text/html console.log v0.14.6",
            "see profile://example.com/x and javascript:alert(1)",
        ]);

        expect(computeWrappedTerminalLinks(buffer, 1)).toEqual([]);
        expect(computeWrappedTerminalLinks(buffer, 2)).toEqual([]);
        expect(computeWrappedTerminalLinks(buffer, 3)).toEqual([]);
    });

    it("wires activate/hover/leave callbacks through createWrappedTerminalLinkProvider", () => {
        const buffer = makeFakeBuffer([
            "  /Users/nita/Primary/projects/snorkeling/docs/",
            "  HANDOFF.md",
        ]);
        const activate = vi.fn();
        const hover = vi.fn();
        const leave = vi.fn();
        const provider = createWrappedTerminalLinkProvider(
            { buffer: { active: buffer } as unknown as never },
            { activate, hover, leave }
        );

        const received: unknown[] = [];
        provider.provideLinks(2, (links) => {
            if (links) {
                received.push(...links);
                const fakeEvent = {} as MouseEvent;
                links[0].hover?.(fakeEvent, links[0].text);
                links[0].activate(fakeEvent, links[0].text);
                links[0].leave?.(fakeEvent, links[0].text);
            }
        });

        expect(received).toHaveLength(1);
        expect(hover).toHaveBeenCalledWith(expect.anything(), "/Users/nita/Primary/projects/snorkeling/docs/HANDOFF.md");
        expect(activate).toHaveBeenCalledWith(
            expect.anything(),
            "/Users/nita/Primary/projects/snorkeling/docs/HANDOFF.md"
        );
        expect(leave).toHaveBeenCalledTimes(1);
    });
});
