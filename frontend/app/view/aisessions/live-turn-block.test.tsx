// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LiveBashOutput, LiveTurnBlock, reduceLiveTurn, type LiveTurn } from "./use-live-turn";

// WaveStreamdown 依赖 app theme store，无法 SSR；测试只关心文本到达顺序，用纯文本替身。
vi.mock("@/app/element/streamdown", () => ({
    WaveStreamdown: ({ text }: { text: string }) => <span data-testid="md">{text}</span>,
}));

const initial: LiveTurn = { userText: "", userMessageSeqFloor: 0, items: [] };

describe("LiveTurnBlock", () => {
    it("shows a spinner while a tool is freshly started (status absent)", () => {
        const turn = reduceLiveTurn(initial, { type: "tool_call_start", toolName: "bash" });
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        expect(html).toContain("fa-spinner");
    });

    it("keeps the spinner after tool_call_update marks status=running", () => {
        // 回归：后端 tool_call_update 带 status="running"，旧代码只把
        // status==null 当运行中，update 一到就误判完成，spinner 从不出现。
        let turn = reduceLiveTurn(initial, { type: "tool_call_start", toolName: "bash" });
        turn = reduceLiveTurn(turn, {
            type: "tool_call_update",
            toolName: "bash",
            toolStatus: "running",
            detail: '{"content":[]}',
        });
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        expect(html).toContain("fa-spinner");
        // 行预览展示调用参数而不是结果
    });

    it("swaps the spinner for a status dot once the tool ends", () => {
        let turn = reduceLiveTurn(initial, { type: "tool_call_start", toolName: "bash" });
        turn = reduceLiveTurn(turn, {
            type: "tool_call_end",
            toolName: "bash",
            toolStatus: "completed",
            detail: '{"content":[{"text":"done"}]}',
        });
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        expect(html).not.toContain("fa-spinner");
    });

    it("renders tool args (not result) as the row preview", () => {
        let turn = reduceLiveTurn(initial, {
            type: "tool_call_start",
            toolName: "bash",
            detail: 'args {"command":"sleep 2 && echo hi"}',
        });
        turn = reduceLiveTurn(turn, {
            type: "tool_call_end",
            toolName: "bash",
            toolStatus: "completed",
            detail: '{"content":[{"text":"hi"}]}',
        });
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        expect(html).toContain("sleep 2 &amp;&amp; echo hi");
        // 默认折叠时结果不出现在任何位置（展开区未渲染）
        expect(html).not.toContain('"text":"hi"');
    });

    it("renders items in real arrival order (text, tool, text)", () => {
        let turn = reduceLiveTurn(initial, { type: "assistant_delta", text: "before" });
        turn = reduceLiveTurn(turn, { type: "tool_call_start", toolName: "bash", toolCallId: "b1" });
        turn = reduceLiveTurn(turn, {
            type: "tool_call_end",
            toolName: "bash",
            toolCallId: "b1",
            toolStatus: "completed",
        });
        turn = reduceLiveTurn(turn, { type: "assistant_delta", text: "after" });
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        const idxBefore = html.indexOf("before");
        const idxTool = html.indexOf(">bash<");
        const idxAfter = html.indexOf("after");
        expect(idxBefore).toBeGreaterThan(-1);
        expect(idxTool).toBeGreaterThan(idxBefore);
        expect(idxAfter).toBeGreaterThan(idxTool);
    });

    it("shows flow dots before first token and streaming cursor on active text", () => {
        const waitingHtml = renderToStaticMarkup(<LiveTurnBlock turn={initial} streaming />);
        expect(waitingHtml).toContain("ly-flow-dot");

        const idleWaitingHtml = renderToStaticMarkup(<LiveTurnBlock turn={initial} streaming={false} />);
        expect(idleWaitingHtml).not.toContain("ly-flow-dot");

        const textTurn = reduceLiveTurn(initial, { type: "assistant_delta", text: "streaming..." });
        const streamingHtml = renderToStaticMarkup(<LiveTurnBlock turn={textTurn} streaming />);
        expect(streamingHtml).toContain("ly-cursor");

        const doneHtml = renderToStaticMarkup(<LiveTurnBlock turn={textTurn} streaming={false} />);
        expect(doneHtml).not.toContain("ly-cursor");
    });

    it("renders preparing label for a tool call before arguments arrive", () => {
        const turn = reduceLiveTurn(initial, {
            type: "tool_call_start",
            toolCallId: "prep-1",
            toolName: "write",
            toolPhase: "preparing",
            toolStatus: "running",
        });
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        expect(html).toContain("fa-spinner");
        expect(html).toContain("preparing…");
    });

    it("renders sent image thumbnails in the user echo bubble until the message persists", () => {
        const turn: LiveTurn = {
            userText: "check this screenshot",
            userMessageSeqFloor: 0,
            items: [],
            userImages: [{ dataUrl: "data:image/png;base64,aVBtRw==", mimeType: "image/png", name: "shot.png" }],
        };
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        expect(html).toContain('src="data:image/png;base64,aVBtRw=="');

        // 用户消息已落盘：live 气泡不再重复渲染图片（避免与落盘回显叠两份）
        const persistedHtml = renderToStaticMarkup(<LiveTurnBlock turn={turn} userMessagePersisted />);
        expect(persistedHtml).not.toContain('src="data:image/png;base64,aVBtRw=="');
    });

    it("shows the echo bubble for image-only sends (empty userText)", () => {
        const turn: LiveTurn = {
            userText: "",
            userMessageSeqFloor: 0,
            items: [],
            userImages: [{ dataUrl: "data:image/jpeg;base64,QUJD", mimeType: "image/jpeg" }],
        };
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        expect(html).toContain('src="data:image/jpeg;base64,QUJD"');
    });

    // ── B4-C：ask_user 卡片 / 工具 diff / 改动文件条 ──

    it("renders an AskUserCard for ask_user events (idempotent upsert by askUserId)", () => {
        const body1 = { kind: "confirm", title: "Run bash?", message: "rm -rf /tmp/x" };
        const body2 = { ...body1, title: "Run bash again?" };
        let turn = reduceLiveTurn(initial, { type: "ask_user", askUserId: "perm-1", askUserBody: body1 });
        turn = reduceLiveTurn(turn, { type: "ask_user", askUserId: "perm-1", askUserBody: body2 });
        turn = reduceLiveTurn(turn, {
            type: "ask_user",
            askUserId: "perm-2",
            askUserBody: { kind: "select", title: "Pick one", options: ["A", "B"] },
        });
        expect(turn.askUsers).toEqual([
            { askUserId: "perm-1", body: body2 },
            { askUserId: "perm-2", body: { kind: "select", title: "Pick one", options: ["A", "B"] } },
        ]);

        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        expect(html).toContain('data-testid="ask-user-card"');
        expect(html).toContain('data-ask-user-id="perm-1"');
        expect(html).toContain('data-ask-user-id="perm-2"');
        // 同 id 只出一张卡，且用最新 body（upsert 而非 append）
        expect(html).toContain("Run bash again?");
        expect(html).not.toContain("Run bash?");
    });

    it("renders ToolDiffView for an edit tool call instead of the raw <pre>", () => {
        let turn = reduceLiveTurn(initial, {
            type: "tool_call_start",
            toolName: "edit",
            toolCallId: "e1",
            detail: 'args {"file_path":"src/demo.ts","old_string":"alpha\\nbeta","new_string":"alpha\\ngamma"}',
        });
        turn = reduceLiveTurn(turn, {
            type: "tool_call_end",
            toolCallId: "e1",
            toolName: "edit",
            toolStatus: "completed",
            detail: "ok",
        });
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        // 命中结构化 diff：文件名 + +N/-M 红绿统计 + 新增行
        expect(html).toContain('data-file-path="src/demo.ts"');
        expect(html).toContain("+1");
        expect(html).toContain("-1");
        expect(html).toContain("gamma");
        // 老的 <pre> 双段展示（输入：/输出：）不再出现
        expect(html).not.toContain('class="max-h-[360px]');
    });

    it("keeps the raw <pre> fallback when the tool diff cannot be parsed", () => {
        let turn = reduceLiveTurn(initial, {
            type: "tool_call_start",
            toolName: "bash",
            toolCallId: "b1",
            detail: 'args {"command":"echo hi"}',
        });
        turn = reduceLiveTurn(turn, {
            type: "tool_call_end",
            toolCallId: "b1",
            toolName: "bash",
            toolStatus: "completed",
            detail: "hi",
        });
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        expect(html).not.toContain('data-file-path');
        expect(html).toContain('class="max-h-[360px]');
    });

    it("renders ChangedFilesStrip with the turn's changed files", () => {
        let turn = reduceLiveTurn(initial, {
            type: "tool_call_start",
            toolName: "write",
            toolCallId: "w1",
            detail: 'args {"file_path":"src/new-file.ts","content":"line1\\nline2"}',
        });
        turn = reduceLiveTurn(turn, {
            type: "tool_call_end",
            toolCallId: "w1",
            toolName: "write",
            toolStatus: "completed",
            detail: "ok",
        });
        turn = reduceLiveTurn(turn, { type: "assistant_delta", text: "done" });
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} />);
        expect(html).toContain('data-testid="changed-files-strip"');
        expect(html).toContain("new-file.ts");
        expect(html).toContain("+2");
    });

    // ── B5-A：终端类工具实时尾部滚动输出（LiveBashOutput）──

    it("renders a running bash tool's streaming output via LiveBashOutput", () => {
        let turn = reduceLiveTurn(initial, {
            type: "tool_call_start",
            toolName: "bash",
            toolCallId: "b1",
            detail: 'args {"command":"for i in 1 2 3; do echo $i; done"}',
        });
        // 运行中：输出实时追加，渲染在 LiveBashOutput（自动尾部滚动组件）里
        turn = reduceLiveTurn(turn, {
            type: "tool_call_update",
            toolName: "bash",
            toolCallId: "b1",
            toolStatus: "running",
            detail: "1\n2\n",
        });
        turn = reduceLiveTurn(turn, {
            type: "tool_call_update",
            toolName: "bash",
            toolCallId: "b1",
            toolStatus: "running",
            detail: "1\n2\n3\n",
        });
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} initialOpenTools={{ 0: true }} />);
        // 运行中的 bash 在展开区走 LiveBashOutput（data-testid 锚点存在），
        // 且实时更新的最新输出正常渲染。
        expect(html).toContain('data-testid="live-bash-output"');
        expect(html).toContain("1\n2\n3");
    });

    it("uses the plain <pre> (not LiveBashOutput) once a bash tool finishes", () => {
        let turn = reduceLiveTurn(initial, {
            type: "tool_call_start",
            toolName: "bash",
            toolCallId: "b1",
            detail: 'args {"command":"echo hi"}',
        });
        turn = reduceLiveTurn(turn, {
            type: "tool_call_end",
            toolCallId: "b1",
            toolName: "bash",
            toolStatus: "completed",
            detail: "hi\n",
        });
        const html = renderToStaticMarkup(<LiveTurnBlock turn={turn} initialOpenTools={{ 0: true }} />);
        expect(html).not.toContain('data-testid="live-bash-output"');
        // 完成态回退普通 <pre>（保留原有折叠展开结构）
        expect(html).toContain('class="max-h-[360px]');
    });

    it("LiveBashOutput re-renders with new tail content (updates flow through)", () => {
        const first = renderToStaticMarkup(<LiveBashOutput content={"step 1\n"} />);
        expect(first).toContain('data-testid="live-bash-output"');
        expect(first).toContain("step 1");
        const second = renderToStaticMarkup(<LiveBashOutput content={"step 1\nstep 2\nstep 3"} />);
        expect(second).toContain("step 3");
    });
});
