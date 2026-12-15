// @vitest-environment jsdom
// Files 块刷新静默吞错修复（INBOX 2026-12-15 #1）— 判据测试：
// 强制刷新失败且旧子列表被保留时，必须回调 onRefreshError（调用方据此显性报错），
// 且已加载的子节点不被清空（keepCurrentChildrenOnError 语义不回退）。

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TreeView, type TreeNodeData } from "@/app/treeview/treeview";

class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
}

beforeAll(() => {
    if (typeof globalThis.ResizeObserver === "undefined") {
        (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
    }
    // jsdom 无布局：给虚拟列表一个非零滚动容器尺寸，否则 getVirtualItems() 恒为空。
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement
    ) {
        return { width: 320, height: 400, top: 0, left: 0, bottom: 400, right: 320, x: 0, y: 0, toJSON: () => ({}) };
    });
    for (const prop of ["clientHeight", "offsetHeight"] as const) {
        Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => 400 });
    }
    for (const prop of ["clientWidth", "offsetWidth"] as const) {
        Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => 320 });
    }
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

afterEach(() => {
    if (root != null) {
        act(() => root!.unmount());
        root = null;
    }
    container?.remove();
    container = null;
});

const baseNodes: Record<string, TreeNodeData> = {
    root: {
        id: "root",
        label: "root",
        isDirectory: true,
        childrenStatus: "loaded",
        childrenIds: ["a"],
    },
    a: { id: "a", parentId: "root", label: "a.txt", isDirectory: false },
};

function mountTree(props: {
    refreshKey: number;
    fetchDir: (id: string, limit: number) => Promise<never>;
    onRefreshError?: (dirId: string, error: Error) => void;
}) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
        root!.render(
            <TreeView
                rootIds={["root"]}
                initialNodes={baseNodes}
                defaultExpandedIds={["root"]}
                refreshKey={props.refreshKey}
                fetchDir={props.fetchDir as never}
                onRefreshError={props.onRefreshError}
                width="100%"
                height="100%"
            />
        );
    });
    return container;
}

describe("TreeView 刷新失败显性上报", () => {
    it("强制刷新失败且旧列表保留 → onRefreshError(dirId, error) 被调用且子节点保留", async () => {
        const error = new Error("websocket disconnected");
        const onRefreshError = vi.fn();
        const fetchDir = vi.fn(() => Promise.reject(error));
        const el = mountTree({ refreshKey: 1, fetchDir, onRefreshError });
        // 首次挂载：展开态 roots 会触发一次强制刷新（status=loaded + force 来自 refreshKey effect）
        await act(async () => {
            await Promise.resolve();
        });
        // 未通过 refreshKey 变化触发时，onRefreshError 可能尚未调用；显式推一次 refreshKey
        if (onRefreshError.mock.calls.length === 0) {
            act(() => {
                root!.render(
                    <TreeView
                        rootIds={["root"]}
                        initialNodes={baseNodes}
                        defaultExpandedIds={["root"]}
                        refreshKey={2}
                        fetchDir={fetchDir as never}
                        onRefreshError={onRefreshError}
                        width="100%"
                        height="100%"
                    />
                );
            });
            await act(async () => {
                await Promise.resolve();
            });
        }
        expect(onRefreshError).toHaveBeenCalled();
        const [dirId, err] = onRefreshError.mock.calls[0];
        expect(dirId).toBe("root");
        expect(err).toBeInstanceOf(Error);
        // 旧列表保留：子节点 a.txt 仍在 DOM 中
        expect(el.textContent ?? "").toContain("a.txt");
    });
});
