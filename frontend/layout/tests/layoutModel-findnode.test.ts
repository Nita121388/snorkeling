// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Unit tests for the tree-based block-node lookup (findNodeByBlockIdInTree) and the
// mount-time self-heal paths of LayoutModel that the Overview "close block" flow relies on.
//
// The full LayoutModel constructor drags in the WOS object cache and issues backend
// GetObject calls, which do not exist in the test environment. The behaviors under test
// only depend on treeState / leafs / a jotai store / the persist hook, so we build the
// instance through the prototype and wire exactly those fields (the model is a permissive
// plain object at runtime — no constructor side effects this way).

import { assert, test, vi } from "vitest";
import { atom, createStore } from "jotai";
import { planBlockRemoval } from "@/app/session-overview/block-removal";
import { getLayoutDataBlockIds } from "../lib/inlineTabs";
import { newLayoutNode } from "../lib/layoutNode";
import { LayoutModel } from "../lib/layoutModel";
import { FlexDirection, LayoutTreeState } from "../lib/types";

function newTreeState(rootNode: LayoutTreeState["rootNode"]): LayoutTreeState {
    return {
        rootNode,
        focusedNodeId: undefined,
        magnifiedNodeId: undefined,
        leafOrder: undefined,
        pendingBackendActions: undefined,
    };
}

type ModelOverrides = {
    tabBlockIds?: string[];
    leafs?: LayoutNodeFromTypes[];
    onNodeDelete?: (data: TabLayoutData) => Promise<void>;
    waveObject?: any;
};

type LayoutNodeFromTypes = ReturnType<typeof newLayoutNode>;

/**
 * Build an "unmounted" LayoutModel: displayContainerRef is null, so updateTree never
 * populates `leafs` — exactly the state a non-active tab's model is in.
 */
function makeUnmountedModel(overrides: ModelOverrides = {}) {
    const store = createStore();
    const tab = {
        otype: "tab",
        oid: "tab-1",
        version: 1,
        name: "tab-1",
        layoutstate: "layout-1",
        blockids: overrides.tabBlockIds ?? [],
        meta: {},
    } as Tab;
    const tabAtom = atom<Tab>(tab);
    const model = Object.create(LayoutModel.prototype) as LayoutModel;
    (model as any).treeState = newTreeState(undefined);
    (model as any).getter = store.get.bind(store);
    (model as any).setter = store.set.bind(store);
    (model as any).tabAtom = tabAtom;
    (model as any).leafs = atom<LayoutNodeFromTypes[]>(overrides.leafs ?? []);
    // The persisted layout object is the atom backing the model. Persist is mocked below but
    // still updates rootnode, matching the real persistToBackend/atom write path.
    const waveObject = overrides.waveObject ?? null;
    (model as any).waveObjectAtom = atom(waveObject);
    (model as any).localTreeStateAtom = atom(null);
    (model as any).persistDebounceTimer = null;
    (model as any).displayContainerRef = { current: null };
    model.onNodeDelete = overrides.onNodeDelete;
    const persistSpy = vi.spyOn(model as any, "persistToBackend").mockImplementation(() => {
        if (waveObject != null) {
            waveObject.rootnode = model.treeState.rootNode;
        }
    });
    return { model, persistSpy };
}

test("findNodeByBlockIdInTree finds a single-block leaf even when leafs are empty (unmounted tab)", () => {
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    const { model } = makeUnmountedModel();
    model.treeState = newTreeState(newLayoutNode(FlexDirection.Row, undefined, [leaf]));

    // Documents the defect of the leafs-based lookup for non-mounted tabs.
    assert(model.getNodeByBlockId("b1") == null, "leafs-based lookup should miss on an unmounted tab");
    const found = model.findNodeByBlockIdInTree("b1");
    assert(found === leaf, "tree-based lookup should find the leaf node");
});

test("findNodeByBlockIdInTree finds an inline tab group node holding several blockIds", () => {
    const group = newLayoutNode(undefined, undefined, undefined, { blockIds: ["b1", "b2"], activeBlockId: "b1" });
    const { model } = makeUnmountedModel();
    model.treeState = newTreeState(newLayoutNode(FlexDirection.Row, undefined, [group]));

    assert(model.findNodeByBlockIdInTree("b2") === group, "should find the group node via its second blockId");
});

test("findNodeByBlockIdInTree returns null for unknown, empty, or tree-less lookups", () => {
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    const { model } = makeUnmountedModel();
    model.treeState = newTreeState(newLayoutNode(FlexDirection.Row, undefined, [leaf]));

    assert(model.findNodeByBlockIdInTree("nope") == null, "unknown blockId should return null");
    assert(model.findNodeByBlockIdInTree("") == null, "empty blockId should return null");

    model.treeState = newTreeState(undefined);
    assert(model.findNodeByBlockIdInTree("b1") == null, "missing rootNode should return null");
});

test("unmounted-tab lookup feeds planBlockRemoval as layout-close-block, not delete-block", () => {
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    const { model } = makeUnmountedModel();
    model.treeState = newTreeState(newLayoutNode(FlexDirection.Row, undefined, [leaf]));

    const node = model.findNodeByBlockIdInTree("b1");
    const plan = planBlockRemoval({
        tabId: "tab-1",
        blockId: "b1",
        staticTabId: "other-tab",
        hasNode: node != null,
        hasOnNodeDelete: model.onNodeDelete != null,
    });
    assert(plan.kind === "layout-close-block", "plan should be layout-close-block, got " + plan.kind);
});

test("closeBlock removes a single-block node from an unmounted tab's tree and persists", async () => {
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    const root = newLayoutNode(FlexDirection.Row, undefined, [leaf, newLayoutNode(undefined, undefined, undefined, { blockId: "b2" })]);
    const { model, persistSpy } = makeUnmountedModel({ tabBlockIds: ["b1", "b2"] });
    model.treeState = newTreeState(root);

    await model.closeBlock("b1");

    assert(model.findNodeByBlockIdInTree("b1") == null, "node for b1 should be removed from the tree");
    assert(model.findNodeByBlockIdInTree("b2") != null, "sibling node should stay");
    assert(persistSpy.mock.calls.length > 0, "layout change should be persisted");
});

test("closeBlock on an inline tab group node removes only the target blockId", async () => {
    const group = newLayoutNode(undefined, undefined, undefined, { blockIds: ["b1", "b2"], activeBlockId: "b1" });
    const { model, persistSpy } = makeUnmountedModel({ tabBlockIds: ["b1", "b2"] });
    model.treeState = newTreeState(newLayoutNode(FlexDirection.Row, undefined, [group]));

    await model.closeBlock("b2");

    assert(model.findNodeByBlockIdInTree("b1") === group, "group node should stay for the remaining block");
    assert(model.findNodeByBlockIdInTree("b2") == null, "closed blockId should be gone from the group");
    assert(getLayoutDataBlockIds(group.data).join(",") === "b1", "group data should only contain b1");
    assert(persistSpy.mock.calls.length > 0, "inline-tab mutation should be persisted");
});

test("cleanupOrphanedBlocks removes layout-only nodes and persists (mount self-heal)", async () => {
    const keep = newLayoutNode(undefined, undefined, undefined, { blockId: "keep" });
    const dangling = newLayoutNode(undefined, undefined, undefined, { blockId: "dangling" });
    const root = newLayoutNode(FlexDirection.Row, undefined, [keep, dangling]);
    const { model, persistSpy } = makeUnmountedModel({ tabBlockIds: ["keep"] });
    model.treeState = newTreeState(root);

    await (model as any).cleanupOrphanedBlocks();

    assert(model.findNodeByBlockIdInTree("dangling") == null, "layout-only node should be removed");
    assert(model.findNodeByBlockIdInTree("keep") != null, "block that is still in tab.blockids should stay");
    assert(persistSpy.mock.calls.length > 0, "self-heal should persist the cleaned tree");
});

test("cleanupOrphanedBlocks deletes tab-only block ids through onNodeDelete (ghost card fix)", async () => {
    const keep = newLayoutNode(undefined, undefined, undefined, { blockId: "keep" });
    const root = newLayoutNode(FlexDirection.Row, undefined, [keep]);
    const deleted: TabLayoutData[] = [];
    const { model } = makeUnmountedModel({
        tabBlockIds: ["keep", "ghost"],
        onNodeDelete: async (data) => {
            deleted.push(data);
        },
    });
    model.treeState = newTreeState(root);

    await (model as any).cleanupOrphanedBlocks();

    assert(model.findNodeByBlockIdInTree("keep") != null, "in-layout block should stay");
    assert(deleted.length === 1 && deleted[0].blockId === "ghost", "ghost block should be deleted via onNodeDelete");
});

test("syncTreeFromWaveObject hydrates an unwatered cross-tab model and does not persist", () => {
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    const root = newLayoutNode(FlexDirection.Row, undefined, [leaf]);
    const { model, persistSpy } = makeUnmountedModel({
        waveObject: { otype: "layout", oid: "layout-1", rootnode: root, version: 1 },
    });
    // Constructor-equivalent state for a tab whose layout object was never primed.
    assert(model.treeState.rootNode == null, "treeState should start empty");

    model.syncTreeFromWaveObject();

    assert(model.findNodeByBlockIdInTree("b1") === leaf, "sync should hydrate rootnode from the atom");
    assert(persistSpy.mock.calls.length === 0, "sync must not persist the backend snapshot");
});

test("syncTreeFromWaveObject leaves an unpersisted local edit alone", () => {
    const localLeaf = newLayoutNode(undefined, undefined, undefined, { blockId: "local" });
    const backendLeaf = newLayoutNode(undefined, undefined, undefined, { blockId: "backend" });
    const { model } = makeUnmountedModel({
        waveObject: {
            otype: "layout",
            oid: "layout-1",
            rootnode: newLayoutNode(FlexDirection.Row, undefined, [backendLeaf]),
            version: 1,
        },
    });
    model.treeState = newTreeState(newLayoutNode(FlexDirection.Row, undefined, [localLeaf]));
    (model as any).persistDebounceTimer = {} as NodeJS.Timeout;

    model.syncTreeFromWaveObject();

    assert(model.findNodeByBlockIdInTree("local") != null, "local edit should survive");
    assert(model.findNodeByBlockIdInTree("backend") == null, "stale atom must not overwrite it");
});

test("selfHeal removes dangling nodes from an empty tab and is idempotent", async () => {
    const dangling = newLayoutNode(undefined, undefined, undefined, { blockId: "dangling" });
    const root = newLayoutNode(FlexDirection.Row, undefined, [dangling]);
    const { model, persistSpy } = makeUnmountedModel({
        tabBlockIds: [],
        waveObject: { otype: "layout", oid: "layout-1", rootnode: root, version: 1 },
    });

    await model.selfHeal();

    assert(model.findNodeByBlockIdInTree("dangling") == null, "empty tab's dangling node should be dropped");
    assert(persistSpy.mock.calls.length === 1, "cleanup should persist once");

    await model.selfHeal();

    assert(persistSpy.mock.calls.length === 1, "second selfHeal should not persist again");
    assert(model.findNodeByBlockIdInTree("dangling") == null, "selfHeal must stay clean");
});

test("cleanupOrphanedBlocks does nothing without onNodeDelete when there is no layout-only node", async () => {
    const keep = newLayoutNode(undefined, undefined, undefined, { blockId: "keep" });
    const root = newLayoutNode(FlexDirection.Row, undefined, [keep]);
    const { model } = makeUnmountedModel({ tabBlockIds: ["keep", "ghost"] });
    model.treeState = newTreeState(root);

    // Safety valve: without onNodeDelete the tab-only branch must stay silent (no throw).
    await (model as any).cleanupOrphanedBlocks();
    assert(model.findNodeByBlockIdInTree("keep") != null, "tree should be untouched");
});
