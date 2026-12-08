// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Tests for the backend "mergeinlinetab" layout action (N-1208-agentjoin-inline-tab).
//
// The backend queues {actiontype:"mergeinlinetab", blockid:<new>, targetblockid:<group block>}
// after `agent create --join` / `block open --join`. Unlike the drag path, the new block has
// no layout node yet, so the handler must append the blockId into the target leaf instead of
// going through mergeInlineTabAction (which requires an existing single-block source node).

import { assert, test, vi } from "vitest";
import { atom, createStore } from "jotai";
import { getLayoutDataBlockIds } from "../lib/inlineTabs";
import { newLayoutNode } from "../lib/layoutNode";
import { LayoutModel } from "../lib/layoutModel";
import { FlexDirection, LayoutTreeActionType, LayoutTreeState } from "../lib/types";

function newTreeState(rootNode: LayoutTreeState["rootNode"]): LayoutTreeState {
    return {
        rootNode,
        focusedNodeId: undefined,
        magnifiedNodeId: undefined,
        leafOrder: undefined,
        pendingBackendActions: undefined,
    };
}

function makeModel(rootNode: LayoutTreeState["rootNode"]) {
    const store = createStore();
    const tab = { otype: "tab", oid: "tab-1", version: 1, blockids: [], meta: {} } as Tab;
    const model = Object.create(LayoutModel.prototype) as LayoutModel;
    (model as any).treeState = newTreeState(rootNode);
    (model as any).getter = store.get.bind(store);
    (model as any).setter = store.set.bind(store);
    (model as any).tabAtom = atom<Tab>(tab);
    (model as any).leafs = atom<any[]>([]);
    (model as any).waveObjectAtom = atom(null);
    (model as any).localTreeStateAtom = atom(null);
    (model as any).persistDebounceTimer = null;
    (model as any).displayContainerRef = { current: null };
    (model as any).processedActionIds = new Set<string>();
    vi.spyOn(model as any, "persistToBackend").mockImplementation(() => {});
    return model;
}

function mergeAction(blockId: string, targetBlockId: string, focused = false) {
    return {
        actiontype: "mergeinlinetab",
        actionid: "a1",
        blockid: blockId,
        targetblockid: targetBlockId,
        focused,
        magnified: false,
        ephemeral: false,
    } as any;
}

test("mergeinlinetab appends the new block into a single-block leaf", async () => {
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    const model = makeModel(newLayoutNode(FlexDirection.Row, undefined, [leaf]));

    await (model as any).handleBackendAction(mergeAction("b2", "b1"));

    const ids = getLayoutDataBlockIds(leaf.data);
    assert(ids.length === 2 && ids[0] === "b1" && ids[1] === "b2", "expected [b1 b2], got " + JSON.stringify(ids));
    assert(leaf.data.activeBlockId === "b2", "new block should become the active inline tab");
});

test("mergeinlinetab appends at the tail of an existing inline group", async () => {
    const group = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["b1", "b2"],
        activeBlockId: "b1",
    });
    const model = makeModel(newLayoutNode(FlexDirection.Row, undefined, [group]));

    await (model as any).handleBackendAction(mergeAction("b3", "b2"));

    const ids = getLayoutDataBlockIds(group.data);
    assert(JSON.stringify(ids) === JSON.stringify(["b1", "b2", "b3"]), "expected [b1 b2 b3], got " + JSON.stringify(ids));
    assert(group.data.activeBlockId === "b3", "appended block should be active");
});

test("mergeinlinetab does not add a new leaf to the tree", async () => {
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    const root = newLayoutNode(FlexDirection.Row, undefined, [leaf]);
    const model = makeModel(root);
    const before = root.children.length;

    await (model as any).handleBackendAction(mergeAction("b2", "b1"));

    assert(root.children.length === before, "tree shape must not change: " + root.children.length);
});

test("mergeinlinetab focuses the target leaf when focused is set", async () => {
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    const model = makeModel(newLayoutNode(FlexDirection.Row, undefined, [leaf]));

    await (model as any).handleBackendAction(mergeAction("b2", "b1", true));

    assert(model.treeState.focusedNodeId === leaf.id, "target leaf should take focus");
});

test("mergeinlinetab keeps the target leaf focus when focused is false", async () => {
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    const model = makeModel(newLayoutNode(FlexDirection.Row, undefined, [leaf]));

    await (model as any).handleBackendAction(mergeAction("b2", "b1", false));

    assert(model.treeState.focusedNodeId == null, "unfocused merge must not steal focus");
});

test("mergeinlinetab on an unknown target leaves the tree untouched", async () => {
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    const root = newLayoutNode(FlexDirection.Row, undefined, [leaf]);
    const model = makeModel(root);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await (model as any).handleBackendAction(mergeAction("b2", "missing"));

    assert(getLayoutDataBlockIds(leaf.data).length === 1, "target leaf must not change");
    assert(root.children.length === 1, "no node may be created");
    assert(errorSpy.mock.calls.length > 0, "a missing target must be reported");
    errorSpy.mockRestore();
});

test("mergeinlinetab is idempotent for an already-joined block", async () => {
    const group = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["b1", "b2"],
        activeBlockId: "b1",
    });
    const model = makeModel(newLayoutNode(FlexDirection.Row, undefined, [group]));

    await (model as any).handleBackendAction(mergeAction("b2", "b1"));

    const ids = getLayoutDataBlockIds(group.data);
    assert(JSON.stringify(ids) === JSON.stringify(["b1", "b2"]), "duplicate must be ignored, got " + JSON.stringify(ids));
});

test("mergeinlinetab preserves per-block inline tab titles", async () => {
    const group = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["b1"],
        activeBlockId: "b1",
        blockTabTitles: { b1: "shell" },
    });
    const model = makeModel(newLayoutNode(FlexDirection.Row, undefined, [group]));

    await (model as any).handleBackendAction(mergeAction("b2", "b1"));

    assert(group.data.blockTabTitles?.b1 === "shell", "existing title must survive");
});

test("mergeinlinetab action string matches the backend constant", () => {
    // Backend: pkg/wcore/layout.go LayoutActionDataType_MergeInlineTab.
    // The FE enum already carries the same string for the drag path.
    assert(LayoutTreeActionType.MergeInlineTab === "mergeinlinetab", "FE/BE action string contract");
});
