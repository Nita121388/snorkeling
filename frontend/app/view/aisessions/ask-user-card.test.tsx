// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom

// 会话内 AskUser 交互卡片（任务包 B4-C）：
// 允许 / 拒绝 / 选项点击回调、提交中禁用、已处理态收起、报错可重试。

import { initI18n } from "@/i18n/config";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AskUserCard, type AskUserResponse } from "./ask-user-card";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeAll(async () => {
    await initI18n("en");
});

async function flush() {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
    await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 6; i++) {
        await Promise.resolve();
    }
}

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function buttonByTestId(id: string): HTMLButtonElement | undefined {
    return container.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null ?? undefined;
}

describe("AskUserCard", () => {
    it("renders title/description with allow + deny buttons and calls onRespond(allow)", async () => {
        const onRespond = vi.fn(async (_id: string, _resp: AskUserResponse) => {});
        await act(async () => {
            root.render(
                <AskUserCard
                    askUserId="perm-1"
                    body={{ kind: "confirm", title: "Run bash?", message: "rm -rf /tmp/x" }}
                    onRespond={onRespond}
                />
            );
            await flush();
        });
        expect(container.textContent).toContain("Run bash?");
        expect(container.textContent).toContain("rm -rf /tmp/x");
        const allow = buttonByTestId("ask-user-allow");
        const deny = buttonByTestId("ask-user-deny");
        expect(allow).toBeDefined();
        expect(deny).toBeDefined();

        await act(async () => {
            allow.click();
            await flush();
        });
        expect(onRespond).toHaveBeenCalledWith("perm-1", { kind: "allow" });
        // 已处理态：卡片收起为徽章，按钮消失（不可再点）
        expect(container.querySelector('[data-testid="ask-user-card"]')).toBeNull();
        expect(container.querySelector('[data-testid="ask-user-resolved"]')).not.toBeNull();
        expect(container.textContent).toContain("Allowed");
    });

    it("calls onRespond(deny) and collapses to the denied badge", async () => {
        const onRespond = vi.fn(async (_id: string, _resp: AskUserResponse) => {});
        await act(async () => {
            root.render(
                <AskUserCard askUserId="perm-2" body={{ title: "Delete file?" }} onRespond={onRespond} />
            );
            await flush();
        });
        const deny = buttonByTestId("ask-user-deny");
        expect(deny).toBeDefined();
        await act(async () => {
            deny.click();
            await flush();
        });
        expect(onRespond).toHaveBeenCalledWith("perm-2", { kind: "deny" });
        expect(container.querySelector('[data-testid="ask-user-resolved"]')).not.toBeNull();
        expect(container.textContent).toContain("Denied");
    });

    it("renders option buttons when body.options exists and reports the selected option", async () => {
        const onRespond = vi.fn(async (_id: string, _resp: AskUserResponse) => {});
        await act(async () => {
            root.render(
                <AskUserCard
                    askUserId="perm-3"
                    body={{ kind: "select", title: "Pick one", options: ["A", { id: "b", name: "Option B" }] }}
                    onRespond={onRespond}
                />
            );
            await flush();
        });
        // 有 options 时不再渲染允许/拒绝双按钮
        expect(buttonByTestId("ask-user-allow")).toBeUndefined();
        const options = Array.from(container.querySelectorAll('[data-testid="ask-user-option"]')) as HTMLButtonElement[];
        expect(options).toHaveLength(2);
        expect(options[0].textContent).toBe("A");
        expect(options[1].textContent).toBe("Option B");

        await act(async () => {
            options[1].click();
            await flush();
        });
        expect(onRespond).toHaveBeenCalledWith("perm-3", { kind: "select", option: "b" });
        expect(container.querySelector('[data-testid="ask-user-resolved"]')).not.toBeNull();
        expect(container.textContent).toContain("Selected: b");
    });

    it("collapses immediately when a resolved state is supplied", async () => {
        await act(async () => {
            root.render(
                <AskUserCard
                    askUserId="perm-4"
                    body={{ title: "Run bash?" }}
                    onRespond={vi.fn()}
                    resolved={{ status: "selected", option: "Allow once" }}
                />
            );
            await flush();
        });
        expect(container.querySelector('[data-testid="ask-user-card"]')).toBeNull();
        expect(container.querySelector('[data-testid="ask-user-resolved"]')).not.toBeNull();
        expect(container.textContent).toContain("Selected: Allow once");
    });

    it("disables buttons while submitting to prevent double clicks", async () => {
        let resolveResponse: (() => void) | null = null;
        const onRespond = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    resolveResponse = resolve;
                })
        );
        await act(async () => {
            root.render(<AskUserCard askUserId="perm-5" body={{ title: "Proceed?" }} onRespond={onRespond} />);
            await flush();
        });
        const allow = buttonByTestId("ask-user-allow");
        const deny = buttonByTestId("ask-user-deny");
        await act(async () => {
            allow.click();
            await flush();
        });
        expect(allow.disabled).toBe(true);
        expect(deny.disabled).toBe(true);
        // 第二次点击被防重复逻辑吞掉
        allow.click();
        deny.click();
        expect(onRespond).toHaveBeenCalledTimes(1);
        expect(container.querySelector('[data-testid="ask-user-submitting"]')).not.toBeNull();

        await act(async () => {
            resolveResponse?.();
            await flush();
        });
        expect(container.querySelector('[data-testid="ask-user-resolved"]')).not.toBeNull();
    });

    it("shows the error and allows retry after onRespond rejects", async () => {
        const onRespond = vi
            .fn()
            .mockRejectedValueOnce(new Error("E_NOTFOUND: ask_user not on board"))
            .mockResolvedValueOnce(undefined);
        await act(async () => {
            root.render(<AskUserCard askUserId="perm-6" body={{ title: "Allow?" }} onRespond={onRespond} />);
            await flush();
        });
        await act(async () => {
            buttonByTestId("ask-user-allow")!.click();
            await flush();
        });
        expect(container.querySelector('[data-testid="ask-user-error"]')).not.toBeNull();
        expect(container.textContent).toContain("E_NOTFOUND: ask_user not on board");
        // 卡片未收起，按钮仍可再次点击
        expect(container.querySelector('[data-testid="ask-user-card"]')).not.toBeNull();
        const allow = buttonByTestId("ask-user-allow")!;
        expect(allow.disabled).toBe(false);

        await act(async () => {
            buttonByTestId("ask-user-retry")!.click();
            await flush();
        });
        expect(onRespond).toHaveBeenCalledTimes(2);
        expect(container.querySelector('[data-testid="ask-user-error"]')).toBeNull();
        expect(container.querySelector('[data-testid="ask-user-resolved"]')).not.toBeNull();
    });
});
