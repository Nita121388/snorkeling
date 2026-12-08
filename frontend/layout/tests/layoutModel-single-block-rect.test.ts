// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Unit tests for the additional-props of a collapsed (single-block) tab tree.
//
// balanceNode collapses `root -> [leaf]` into the root leaf itself, so a tab with
// exactly one block has the ROOT as its only leaf. updateTreeHelper's leaf branch
// only handled `additionalPropsMap[node.id]` that a parent had already seeded, so
// that node never received a `rect` — the self-documented fallback in
// tabrpcclient.captureBlockScreenshot runs for every single-block tab.
//
// The instance is built through the prototype (the constructor issues backend
// GetObject calls that do not exist here); only the atoms updateTree touches are wired.

import { assert, test } from "vitest";
import { atom, createStore } from "jotai";
import { newLayoutNode } from "../lib/layoutNode";
import { LayoutModel } from "../lib/layoutModel";
import { FlexDirection } from "../lib/types";

const CONTAINER = { x: 10, y: 20, width: 800, height: 600 };

function makeModel(tabBlockIds: string[]) {
    const store = createStore();
    const tab = {
        otype: "tab",
        oid: "tab-1",
        version: 1,
        name: "tab-1",
        layoutstate: "layout-1",
        blockids: tabBlockIds,
        meta: {},
    } as Tab;
    const model = Object.create(LayoutModel.prototype) as LayoutModel;
    (model as any).getter = store.get.bind(store);
    (model as any).setter = store.set.bind(store);
    (model as any).tabAtom = atom(tab);
    (model as any).leafs = atom([]);
    (model as any).waveObjectAtom = atom(null);
    (model as any).localTreeStateAtom = atom(null);
    (model as any).persistDebounceTimer = null;
    (model as any).gapSizePx = atom(5);
    (model as any).resizeHandleSizePx = atom(10);
    (model as any).magnifiedNodeSizeAtom = atom(1);
    (model as any).pendingTreeAction = { currentValueAtom: atom(null) };
    (model as any).ephemeralNode = atom(null);
    (model as any).hiddenBlockIds = atom([]);
    (model as any).leafOrder = atom([]);
    (model as any).additionalProps = atom({});
    (model as any).nodeModels = new Map();
    (model as any).lastLeafNodeIdsByBlockId = new Map();
    (model as any).focusedNodeIdStack = [];
    (model as any).displayContainerRef = {
        current: {
            getBoundingClientRect: () => ({ ...CONTAINER, top: CONTAINER.y, left: CONTAINER.x }),
        },
    };
    // getBoundingRect is a class-field arrow, so Object.create(prototype) does not pick it up.
    (model as any).getBoundingRect = () => ({ top: 0, left: 0, width: CONTAINER.width, height: CONTAINER.height });
    model.treeState = {
        rootNode: undefined,
        focusedNodeId: undefined,
        magnifiedNodeId: undefined,
        leafOrder: undefined,
        pendingBackendActions: undefined,
    };
    return model;
}

test("single-block tab: the collapsed root leaf gets a rect covering the tab", () => {
    const model = makeModel(["b1"]);
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    model.treeState.rootNode = leaf;

    model.updateTree();

    // balanceNode collapsed the tree: the root node IS the block leaf.
    assert(model.treeState.rootNode === leaf, "root should stay the single leaf");
    const props = model.getNodeAdditionalProperties(leaf);
    assert(props?.rect != null, "collapsed root leaf must receive a rect (no rect => block shot falls back to the container)");
    assert(props.rect.width === CONTAINER.width && props.rect.height === CONTAINER.height, "rect should span the tab");
    assert(props.rect.left === 0 && props.rect.top === 0, "rect should be relative to the tab container");
});

test("multi-block tab: each child leaf still gets its own rect (regression guard)", () => {
    const model = makeModel(["b1", "b2"]);
    const b1 = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    const b2 = newLayoutNode(undefined, undefined, undefined, { blockId: "b2" });
    model.treeState.rootNode = newLayoutNode(FlexDirection.Row, undefined, [b1, b2]);

    model.updateTree();

    const p1 = model.getNodeAdditionalProperties(b1);
    const p2 = model.getNodeAdditionalProperties(b2);
    assert(p1?.rect != null && p2?.rect != null, "both child leaves must have rects");
    assert(p1.rect.width + p2.rect.width === CONTAINER.width, "children should fill the row width");
    assert(p1.rect.height === CONTAINER.height && p2.rect.height === CONTAINER.height, "children should fill the row height");
});

test("single-block tab: no transform is invented for the collapsed root (rendering path unchanged)", () => {
    const model = makeModel(["b1"]);
    const leaf = newLayoutNode(undefined, undefined, undefined, { blockId: "b1" });
    model.treeState.rootNode = leaf;

    model.updateTree();

    const props = model.getNodeAdditionalProperties(leaf);
    // The root leaf is laid out by the container itself; a transform here would be
    // applied twice by TileLayoutNode. Only `rect` (a measurement) is added.
    assert(props?.transform == null, "collapsed root should not gain a transform");
});
