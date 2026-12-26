// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { assert, test } from "vitest";
import {
    findInlineTabMergeTarget,
    getLayoutDataActiveBlockId,
    getLayoutDataBlockIds,
    insertBlockIdIntoInlineTabNode,
    mergeSourceNodeIntoTargetNode,
    moveBlockBetweenInlineTabNodes,
    moveBlockBetweenInlineTabNodesAt,
    removeBlockIdFromInlineTabNode,
    reorderInlineTabNodeBlockIds,
    setInlineTabNodeBlockIds,
} from "../lib/inlineTabs";
import { newLayoutNode } from "../lib/layoutNode";
import { FlexDirection, LayoutNodeAdditionalProps } from "../lib/types";
import { newLayoutTreeState } from "./model";

function props(rect: Dimensions): LayoutNodeAdditionalProps {
    return { treeKey: "0", rect };
}

test("inline tab target prefers previous block in the same row", () => {
    const left = newLayoutNode(undefined, undefined, undefined, { blockId: "left" });
    const source = newLayoutNode(undefined, undefined, undefined, { blockId: "source" });
    const above = newLayoutNode(undefined, undefined, undefined, { blockId: "above" });
    const treeState = newLayoutTreeState(newLayoutNode(FlexDirection.Row, undefined, [above, left, source]));
    const leafOrder: LeafOrderEntry[] = [
        { nodeid: above.id, blockid: "above" },
        { nodeid: left.id, blockid: "left" },
        { nodeid: source.id, blockid: "source" },
    ];
    const target = findInlineTabMergeTarget(
        "source",
        leafOrder,
        {
            [above.id]: props({ top: 0, left: 0, width: 100, height: 100 }),
            [left.id]: props({ top: 120, left: 0, width: 100, height: 100 }),
            [source.id]: props({ top: 120, left: 120, width: 100, height: 100 }),
        },
        treeState
    );

    assert(target?.targetNode.id === left.id, "source should merge into previous same-row block");
});

test("inline tab target falls back to nearest block in the same column", () => {
    const source = newLayoutNode(undefined, undefined, undefined, { blockId: "source" });
    const above = newLayoutNode(undefined, undefined, undefined, { blockId: "above" });
    const below = newLayoutNode(undefined, undefined, undefined, { blockId: "below" });
    const treeState = newLayoutTreeState(newLayoutNode(FlexDirection.Column, undefined, [above, source, below]));
    const leafOrder: LeafOrderEntry[] = [
        { nodeid: above.id, blockid: "above" },
        { nodeid: source.id, blockid: "source" },
        { nodeid: below.id, blockid: "below" },
    ];
    const target = findInlineTabMergeTarget(
        "source",
        leafOrder,
        {
            [above.id]: props({ top: 0, left: 0, width: 100, height: 100 }),
            [source.id]: props({ top: 120, left: 0, width: 100, height: 100 }),
            [below.id]: props({ top: 260, left: 0, width: 100, height: 100 }),
        },
        treeState
    );

    assert(target?.targetNode.id === above.id, "source should merge into nearest same-column block");
});

test("inline tab target falls back to previous block when layout rects are not ready", () => {
    const first = newLayoutNode(undefined, undefined, undefined, { blockId: "first" });
    const source = newLayoutNode(undefined, undefined, undefined, { blockId: "source" });
    const treeState = newLayoutTreeState(newLayoutNode(FlexDirection.Row, undefined, [first, source]));
    const leafOrder: LeafOrderEntry[] = [
        { nodeid: first.id, blockid: "first" },
        { nodeid: source.id, blockid: "source" },
    ];
    const target = findInlineTabMergeTarget("source", leafOrder, {}, treeState);

    assert(target?.targetNode.id === first.id, "source should merge into previous block without layout rects");
});

test("merge source block into target tab data", () => {
    const source = newLayoutNode(undefined, undefined, undefined, { blockId: "source" });
    const target = newLayoutNode(undefined, undefined, undefined, { blockId: "target" });

    mergeSourceNodeIntoTargetNode(source, target, "source");

    assert.deepEqual(getLayoutDataBlockIds(target.data), ["target", "source"]);
    assert(getLayoutDataActiveBlockId(target.data) === "source", "merged source should become active");
});

test("merge source block appends to existing inline tab group", () => {
    const source = newLayoutNode(undefined, undefined, undefined, { blockId: "source" });
    const target = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["target", "existing"],
        activeBlockId: "existing",
    });

    mergeSourceNodeIntoTargetNode(source, target, "source");

    assert.deepEqual(getLayoutDataBlockIds(target.data), ["target", "existing", "source"]);
    assert(getLayoutDataActiveBlockId(target.data) === "source", "dragged source should become active");
});

test("remove block from inline tab node degrades to single block", () => {
    const node = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["target", "source"],
        activeBlockId: "source",
        blockTabTitles: { source: "Custom" },
    });

    removeBlockIdFromInlineTabNode(node, "source");

    assert.deepEqual(node.data, { blockId: "target" });
});

test("remove one block keeps sibling blocks in the inline tab group", () => {
    // Regression for Move-to-Tab tearing down the whole group node: removing a
    // single block must leave the remaining siblings in place as an inline tab group.
    const node = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["one", "two", "three"],
        activeBlockId: "one",
        blockTabTitles: { one: "First", two: "Second", three: "Third" },
    });

    removeBlockIdFromInlineTabNode(node, "two");

    assert.deepEqual(getLayoutDataBlockIds(node.data), ["one", "three"]);
    assert(getLayoutDataActiveBlockId(node.data) === "one", "unrelated active block must be preserved");
    assert.deepEqual(node.data.blockTabTitles, { one: "First", three: "Third" }, "titles of untouched blocks must survive");
});

test("reorder inline tab block ids preserves active block and titles", () => {
    const node = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["one", "two", "three"],
        activeBlockId: "two",
        blockTabTitles: { two: "Second" },
    });

    const reordered = reorderInlineTabNodeBlockIds(node, "three", 0);

    assert(reordered, "valid reorder should succeed");
    assert.deepEqual(getLayoutDataBlockIds(node.data), ["three", "one", "two"]);
    assert(getLayoutDataActiveBlockId(node.data) === "two", "reorder should preserve the active block");
    assert.deepEqual(node.data.blockTabTitles, { two: "Second" });
    assert(!reorderInlineTabNodeBlockIds(node, "missing", 1), "missing blocks should not mutate the group");
    assert.deepEqual(getLayoutDataBlockIds(node.data), ["three", "one", "two"]);
});

test("move block between inline tab nodes preserves the custom title", () => {
    const source = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["one", "two"],
        activeBlockId: "two",
        blockTabTitles: { two: "Second" },
    });
    const target = newLayoutNode(undefined, undefined, undefined, { blockId: "target" });

    const moved = moveBlockBetweenInlineTabNodes(source, target, "two");

    assert(moved, "valid transfer should succeed");
    assert.deepEqual(source.data, { blockId: "one" });
    assert.deepEqual(getLayoutDataBlockIds(target.data), ["target", "two"]);
    assert(getLayoutDataActiveBlockId(target.data) === "two", "moved block should become active");
    assert.deepEqual(target.data.blockTabTitles, { two: "Second" });
});

test("remove active inline tab block selects the next neighbor", () => {
    const node = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["one", "two", "three"],
        activeBlockId: "two",
    });

    removeBlockIdFromInlineTabNode(node, "two");

    assert.deepEqual(getLayoutDataBlockIds(node.data), ["one", "three"]);
    assert(getLayoutDataActiveBlockId(node.data) === "three", "active block should move to the next tab");
});

test("filter inline tab block ids switches active block and removes stale titles", () => {
    const node = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["one", "two", "three"],
        activeBlockId: "two",
        blockTabTitles: {
            one: "One",
            two: "Two",
            three: "Three",
        },
    });

    setInlineTabNodeBlockIds(node, ["one", "three"]);

    assert.deepEqual(getLayoutDataBlockIds(node.data), ["one", "three"]);
    assert(getLayoutDataActiveBlockId(node.data) === "one", "active block should switch to the first remaining tab");
    assert.deepEqual(node.data.blockTabTitles, { one: "One", three: "Three" });
});

test("filter inline tab block ids degrades to single block", () => {
    const node = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["one", "two"],
        activeBlockId: "two",
        blockTabTitles: { two: "Two" },
    });

    setInlineTabNodeBlockIds(node, ["one"]);

    assert.deepEqual(node.data, { blockId: "one" });
});

test("insert and move inline tab block at explicit index with clamping (TB-3 / L51)", () => {
    const source = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["s1", "s2"],
        activeBlockId: "s2",
        blockTabTitles: { s2: "Moved" },
    });
    const target = newLayoutNode(undefined, undefined, undefined, {
        blockIds: ["a", "b", "c"],
        activeBlockId: "a",
    });

    assert(moveBlockBetweenInlineTabNodesAt(source, target, "s2", 1), "move at index 1 should succeed");
    assert.deepEqual(source.data, { blockId: "s1" });
    assert.deepEqual(getLayoutDataBlockIds(target.data), ["a", "s2", "b", "c"]);
    assert(getLayoutDataActiveBlockId(target.data) === "s2");
    assert.deepEqual(target.data.blockTabTitles, { s2: "Moved" });

    // Negative index appends; out-of-range clamps to end; index 0 prepends.
    insertBlockIdIntoInlineTabNode(target, "z", -1);
    assert.deepEqual(getLayoutDataBlockIds(target.data), ["a", "s2", "b", "c", "z"]);
    insertBlockIdIntoInlineTabNode(target, "head", 0);
    assert.deepEqual(getLayoutDataBlockIds(target.data), ["head", "a", "s2", "b", "c", "z"]);
    insertBlockIdIntoInlineTabNode(target, "tail", 999);
    assert.deepEqual(getLayoutDataBlockIds(target.data), ["head", "a", "s2", "b", "c", "z", "tail"]);
});
