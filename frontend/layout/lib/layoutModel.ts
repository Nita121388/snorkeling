// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { FocusManager } from "@/app/store/focusManager";
import { getSettingsKeyAtom } from "@/app/store/global";
import * as WOS from "@/app/store/wos";
import { atomWithThrottle, boundNumber, fireAndForget } from "@/util/util";
import { Atom, atom, Getter, PrimitiveAtom, Setter } from "jotai";
import { splitAtom } from "jotai/utils";
import { createRef, CSSProperties } from "react";
import { debounce } from "throttle-debounce";
import { getHiddenBlockIdsFromTab, setHiddenBlockIds } from "./hiddenBlocks";
import {
    findInlineTabMergeTarget,
    getLayoutDataActiveBlockId,
    getLayoutDataBlockIds,
    InlineTabDragItem,
    insertBlockIdIntoInlineTabNode,
    layoutDataContainsBlockId,
    mergeSourceNodeIntoTargetNode,
    moveBlockBetweenInlineTabNodes,
    PendingInlineTabDrop,
    removeBlockIdFromInlineTabNode,
    reorderInlineTabNodeBlockIds,
    setInlineTabNodeBlockIds,
} from "./inlineTabs";
import { getLayoutStateAtomFromTab } from "./layoutAtom";
import { balanceNode, findNode, newLayoutNode, walkNodes } from "./layoutNode";
import {
    clearTree,
    computeMoveNode,
    deleteNode,
    focusNode,
    insertNode,
    insertNodeAtIndex,
    magnifyNodeToggle,
    moveNode,
    replaceNode,
    resizeNode,
    splitHorizontal,
    splitVertical,
    swapNode,
} from "./layoutTree";
import { getMinimizedBlockIdsFromTab } from "./minimizedBlocks";
import {
    ContentRenderer,
    DropDirection,
    FlexDirection,
    LayoutNode,
    LayoutNodeAdditionalProps,
    LayoutTreeAction,
    LayoutTreeActionType,
    LayoutTreeClearTreeAction,
    LayoutTreeComputeMoveNodeAction,
    LayoutTreeDeleteNodeAction,
    LayoutTreeFocusNodeAction,
    LayoutTreeInsertNodeAction,
    LayoutTreeInsertNodeAtIndexAction,
    LayoutTreeMagnifyNodeToggleAction,
    LayoutTreeMergeInlineTabAction,
    LayoutTreeMoveNodeAction,
    LayoutTreeRemoveNodeFromLayoutAction,
    LayoutTreeReplaceNodeAction,
    LayoutTreeResizeNodeAction,
    LayoutTreeSetPendingAction,
    LayoutTreeSplitHorizontalAction,
    LayoutTreeSplitVerticalAction,
    LayoutTreeState,
    LayoutTreeSwapNodeAction,
    NavigateDirection,
    NavigationResult,
    NodeModel,
    PreviewRenderer,
    ResizeHandleProps,
    TileLayoutContents,
} from "./types";
import { getCenter, navigateDirectionToOffset, setTransform } from "./utils";

interface ResizeContext {
    handleId: string;
    pixelToSizeRatio: number;
    displayContainerRect?: Dimensions;
    resizeHandleStartPx: number;
    beforeNodeId: string;
    beforeNodeStartSize: number;
    afterNodeId: string;
    afterNodeStartSize: number;
}

const DefaultGapSizePx = 3;
const MinNodeSizePx = 40;
const DefaultAnimationTimeS = 0.15;

export class LayoutModel {
    /**
     * Local atom holding the current tree state (source of truth during runtime)
     */
    private localTreeStateAtom: PrimitiveAtom<LayoutTreeState>;
    /**
     * The tree state (local cache)
     */
    treeState: LayoutTreeState;
    /**
     * Reference to the tab atom for accessing WaveObject
     */
    private tabAtom: Atom<Tab>;
    /**
     * WaveObject atom for persistence
     */
    private waveObjectAtom: Atom<LayoutState>;
    /**
     * Debounce timer for persistence
     */
    private persistDebounceTimer: NodeJS.Timeout | null;
    /**
     * Single-flight guard so TabContent mount self-heal and TileLayout register self-heal
     * do not race on the same dangling nodes.
     */
    private selfHealPromise: Promise<void> | null;
    /**
     * Set of action IDs that have been processed (prevents duplicate processing)
     */
    private processedActionIds: Set<string>;
    /**
     * The jotai getter that is used to read atom values.
     */
    getter: Getter;
    /**
     * The jotai setter that is used to update atom values.
     */
    setter: Setter;
    /**
     * Callback that is invoked to render the block associated with a leaf node.
     */
    renderContent?: ContentRenderer;
    /**
     * Callback that is invoked to render the drag preview for a leaf node.
     */
    renderPreview?: PreviewRenderer;
    /**
     * Callback that is invoked when a node is closed.
     */
    onNodeDelete?: (data: TabLayoutData) => Promise<void>;
    /**
     * The size of the gap between nodes in CSS pixels.
     */
    gapSizePx: PrimitiveAtom<number>;

    /**
     * The time a transition animation takes, in seconds.
     */
    animationTimeS: PrimitiveAtom<number>;

    /**
     * List of nodes that are leafs and should be rendered as a DisplayNode.
     */
    leafs: PrimitiveAtom<LayoutNode[]>;
    /**
     * An ordered list of node ids starting from the top left corner to the bottom right corner.
     */
    leafOrder: PrimitiveAtom<LeafOrderEntry[]>;
    hiddenBlockIds: PrimitiveAtom<string[]>;
    /**
     * Atom representing the number of leaf nodes in a layout.
     */
    numLeafs: Atom<number>;
    /**
     * A map of node models for currently-active leafs.
     */
    private nodeModels: Map<string, NodeModel>;
    /**
     * Debug-only cache for detecting whether a still-present block gets a different layout node id.
     */
    private lastLeafNodeIdsByBlockId: Map<string, string>;

    /**
     * Split atom containing the properties of all of the resize handles that should be placed in the layout.
     */
    resizeHandles: SplitAtom<ResizeHandleProps>;
    /**
     * Layout node derived properties that are not persisted to the backend.
     * @see updateTreeHelper for the logic to update these properties.
     */
    additionalProps: PrimitiveAtom<Record<string, LayoutNodeAdditionalProps>>;
    /**
     * Set if there is currently an uncommitted action pending on the layout tree.
     * @see LayoutTreeActionType for the different types of actions.
     */
    pendingTreeAction: AtomWithThrottle<LayoutTreeAction>;
    pendingInlineTabDrop: PrimitiveAtom<PendingInlineTabDrop>;
    /**
     * Whether a node is currently being dragged.
     */
    activeDrag: PrimitiveAtom<boolean>;
    /**
     * Whether the overlay container should be shown.
     * @see overlayTransform contains the actual CSS transform that moves the overlay into view.
     */
    showOverlay: PrimitiveAtom<boolean>;
    /**
     * Whether the nodes within the layout should be displaying content.
     */
    ready: PrimitiveAtom<boolean>;

    /**
     * RefObject for the display container, that holds the display nodes. This is used to get the size of the whole layout.
     */
    displayContainerRef: React.RefObject<HTMLDivElement>;
    /**
     * CSS properties for the placeholder element.
     */
    placeholderTransform: Atom<CSSProperties>;
    /**
     * CSS properties for the overlay container.
     */
    overlayTransform: Atom<CSSProperties>;

    /**
     * The currently focused node.
     */
    private focusedNodeIdStack: string[];
    /**
     * Atom pointing to the currently focused node.
     */
    focusedNode: Atom<LayoutNode>;

    // TODO: Nodes that need to be placed at higher z-indices should probably be handled by an ordered list, rather than individual properties.
    /**
     * The currently magnified node.
     */
    magnifiedNodeId: string;
    /**
     * Atom for the magnified node ID (derived from local tree state)
     */
    magnifiedNodeIdAtom: Atom<string>;
    /**
     * The last node to be magnified, other than the current magnified node, if set. This node should sit at a higher z-index than the others so that it floats above the other nodes as it returns to its original position.
     */
    lastMagnifiedNodeId: string;
    /**
     * Atom holding an ephemeral node that is not part of the layout tree. This node displays above all other nodes.
     */
    ephemeralNode: PrimitiveAtom<LayoutNode>;
    ephemeralNodeDeleteOnClose: PrimitiveAtom<boolean>;
    /**
     * The last node to be an ephemeral node. This node should sit at a higher z-index than the others so that it floats above the other nodes as it returns to its original position.
     */
    lastEphemeralNodeId: string;
    magnifiedNodeSizeAtom: Atom<number>;

    /**
     * The size of the resize handles, in CSS pixels.
     * The resize handle size is double the gap size, or double the default gap size, whichever is greater.
     * @see gapSizePx @see DefaultGapSizePx
     */
    private resizeHandleSizePx: Atom<number>;
    /**
     * A context used by the resize handles to keep track of precomputed values for the current resize operation.
     */
    private resizeContext?: ResizeContext;
    /**
     * True if a resize handle is currently being dragged or the whole TileLayout container is being resized.
     */
    isResizing: Atom<boolean>;
    /**
     * True if the whole TileLayout container is being resized.
     */
    private isContainerResizing: PrimitiveAtom<boolean>;

    constructor(
        tabAtom: Atom<Tab>,
        getter: Getter,
        setter: Setter,
        renderContent?: ContentRenderer,
        renderPreview?: PreviewRenderer,
        onNodeDelete?: (data: TabLayoutData) => Promise<void>,
        gapSizePx?: number,
        animationTimeS?: number
    ) {
        this.tabAtom = tabAtom;
        this.getter = getter;
        this.setter = setter;
        this.renderContent = renderContent;
        this.renderPreview = renderPreview;
        this.onNodeDelete = onNodeDelete;
        this.gapSizePx = atom(gapSizePx ?? DefaultGapSizePx);
        this.resizeHandleSizePx = atom((get) => {
            const gapSizePx = get(this.gapSizePx);
            return 2 * (gapSizePx > 5 ? gapSizePx : DefaultGapSizePx);
        });
        this.animationTimeS = atom(animationTimeS ?? DefaultAnimationTimeS);
        this.persistDebounceTimer = null;
        this.selfHealPromise = null;
        this.processedActionIds = new Set();

        this.waveObjectAtom = getLayoutStateAtomFromTab(tabAtom, getter);

        this.localTreeStateAtom = atom<LayoutTreeState>({
            rootNode: undefined,
            focusedNodeId: undefined,
            magnifiedNodeId: undefined,
            leafOrder: undefined,
            pendingBackendActions: undefined,
        });

        this.treeState = {
            rootNode: undefined,
            focusedNodeId: undefined,
            magnifiedNodeId: undefined,
            leafOrder: undefined,
            pendingBackendActions: undefined,
        };

        this.leafs = atom([]);
        this.leafOrder = atom([]);
        this.hiddenBlockIds = atom([]);
        this.numLeafs = atom((get) => get(this.leafOrder).length);

        this.nodeModels = new Map();
        this.lastLeafNodeIdsByBlockId = new Map();
        this.additionalProps = atom({});

        const resizeHandleListAtom = atom((get) => {
            const addlProps = get(this.additionalProps);
            return Object.values(addlProps)
                .flatMap((props) => props.resizeHandles)
                .filter((v) => v);
        });
        this.resizeHandles = splitAtom(resizeHandleListAtom);
        this.isContainerResizing = atom(false);
        this.isResizing = atom((get) => {
            const pendingAction = get(this.pendingTreeAction.throttledValueAtom);
            const isWindowResizing = get(this.isContainerResizing);
            return isWindowResizing || pendingAction?.type === LayoutTreeActionType.ResizeNode;
        });

        this.displayContainerRef = createRef();
        this.activeDrag = atom(false);
        this.showOverlay = atom(false);
        this.ready = atom(false);
        this.overlayTransform = atom<CSSProperties>((get) => {
            const activeDrag = get(this.activeDrag);
            const showOverlay = get(this.showOverlay);
            if (this.displayContainerRef.current) {
                const displayBoundingRect = this.displayContainerRef.current.getBoundingClientRect();
                const newOverlayOffset = displayBoundingRect.top + 2 * displayBoundingRect.height;
                const newTransform = setTransform(
                    {
                        top: activeDrag || showOverlay ? 0 : newOverlayOffset,
                        left: 0,
                        width: displayBoundingRect.width,
                        height: displayBoundingRect.height,
                    },
                    false
                );
                return newTransform;
            }
        });

        this.ephemeralNode = atom();
        this.ephemeralNodeDeleteOnClose = atom(true);
        this.magnifiedNodeSizeAtom = getSettingsKeyAtom("window:magnifiedblocksize");

        this.magnifiedNodeIdAtom = atom((get) => {
            const treeState = get(this.localTreeStateAtom);
            return treeState.magnifiedNodeId;
        });

        this.focusedNode = atom((get) => {
            const ephemeralNode = get(this.ephemeralNode);
            const treeState = get(this.localTreeStateAtom);
            if (ephemeralNode) {
                return ephemeralNode;
            }
            if (treeState.focusedNodeId == null) {
                return null;
            }
            return findNode(treeState.rootNode, treeState.focusedNodeId);
        });
        this.focusedNodeIdStack = [];

        this.pendingTreeAction = atomWithThrottle<LayoutTreeAction>(null, 10);
        this.pendingInlineTabDrop = atom();
        this.placeholderTransform = atom<CSSProperties>((get: Getter) => {
            const pendingAction = get(this.pendingTreeAction.throttledValueAtom);
            return this.getPlaceholderTransform(pendingAction);
        });

        this.initializeFromWaveObject();
    }

    private initializeFromWaveObject() {
        const waveObjState = this.getter(this.waveObjectAtom);

        const initialState: LayoutTreeState = {
            rootNode: waveObjState?.rootnode,
            focusedNodeId: waveObjState?.focusednodeid,
            magnifiedNodeId: waveObjState?.magnifiednodeid,
            leafOrder: undefined,
            pendingBackendActions: waveObjState?.pendingbackendactions,
        };

        this.treeState = initialState;
        this.magnifiedNodeId = initialState.magnifiedNodeId;
        this.setter(this.localTreeStateAtom, { ...initialState });

        if (initialState.pendingBackendActions?.length) {
            fireAndForget(() => this.processPendingBackendActions());
        } else {
            this.updateTree();
        }
    }

    /**
     * Rehydrate treeState from the backed layout object.
     *
     * Cross-tab blind spot (2026-11-28 real-app retest): a LayoutModel for a non-current
     * tab is usually constructed on demand by the Overview close flow. At that moment the
     * layout object has never been primed into the WOS cache — wave.ts only loads the active
     * tab's layout, and useOverviewBlocks primes tabs + blocks but not layouts. The first
     * `getWaveObjectAtom(layoutOref)` read starts an async GetObject and yields null, so the
     * constructor's initializeFromWaveObject() hydrates an EMPTY treeState. Any subsequent
     * `findNodeByBlockIdInTree()` then misses and the close falls through to delete-block,
     * leaving the dangling layout node behind. Callers that need to inspect another tab's
     * tree must await WOS.loadAndPinWaveObject(layoutOref) and then call this method.
     *
     * Never persists: the atom is already the backend snapshot. Persisting here would write
     * the same value back and can race with a real local edit.
     */
    syncTreeFromWaveObject(): void {
        const waveObjState = this.getter(this.waveObjectAtom);
        if (waveObjState?.rootnode == null) {
            return;
        }
        // A pending local commit means treeState is deliberately ahead of the atom; do not
        // overwrite it with an older backend snapshot (persistToBackend writes after 100ms).
        const hasUnpersistedEdit = this.persistDebounceTimer != null;
        if (!hasUnpersistedEdit) {
            const current = this.treeState;
            const isSameTree =
                current?.rootNode === waveObjState.rootnode &&
                current?.focusedNodeId === waveObjState.focusednodeid &&
                current?.magnifiedNodeId === waveObjState.magnifiednodeid &&
                current?.pendingBackendActions === waveObjState.pendingbackendactions;
            if (!isSameTree || current?.rootNode == null) {
                this.treeState = {
                    rootNode: waveObjState.rootnode,
                    focusedNodeId: waveObjState.focusednodeid,
                    magnifiedNodeId: waveObjState.magnifiednodeid,
                    leafOrder: undefined,
                    pendingBackendActions: waveObjState.pendingbackendactions,
                };
                this.magnifiedNodeId = waveObjState.magnifiednodeid;
                this.updateTree();
                this.setter(this.localTreeStateAtom, { ...this.treeState });
            }
        }
    }

    /**
     * Mount-time self-heal for every tab, including empty tabs.
     *
     * TabContent renders the empty-tab placeholder instead of <TileLayout> when
     * tab.blockids is empty, so `useTileLayout -> registerTileLayout` never runs for those
     * tabs (the real-app T3/T4 dangling nodes stayed forever). This entry point lives one
     * level up and is safe without onNodeDelete: the layout-only branch still drops
     * dangling nodes, while the orphan-block branch stays silent.
     */
    selfHeal(): Promise<void> {
        if (this.selfHealPromise) {
            return this.selfHealPromise;
        }
        this.selfHealPromise = (async () => {
            this.syncTreeFromWaveObject();
            // Backend actions queued while the tab was unmounted can still be pending; drain
            // them before judging which nodes are dangling (same order as TileLayout mount).
            const waveObj = this.getter(this.waveObjectAtom);
            if (waveObj?.pendingbackendactions?.length) {
                await this.processPendingBackendActions();
            }
            await this.cleanupOrphanedBlocks();
        })().finally(() => {
            this.selfHealPromise = null;
        });
        return this.selfHealPromise;
    }

    onBackendUpdate() {
        const waveObj = this.getter(this.waveObjectAtom);
        const pendingActions = waveObj?.pendingbackendactions;
        if (pendingActions?.length) {
            fireAndForget(() => this.processPendingBackendActions());
        }
    }

    private async processPendingBackendActions() {
        const waveObj = this.getter(this.waveObjectAtom);
        const actions = waveObj?.pendingbackendactions;
        if (!actions?.length) return;

        this.treeState.pendingBackendActions = undefined;

        for (const action of actions) {
            if (!action.actionid) {
                console.warn("Dropping layout action without actionid:", action);
                continue;
            }
            if (this.processedActionIds.has(action.actionid)) {
                continue;
            }
            this.processedActionIds.add(action.actionid);
            await this.handleBackendAction(action);
        }

        this.updateTree();
        this.setter(this.localTreeStateAtom, { ...this.treeState });
        this.persistToBackend();
    }

    private async cleanupOrphanedBlocks() {
        const tab = this.getter(this.tabAtom);
        const tabBlockIds = new Set(tab.blockids || []);
        const minimizedBlockIds = new Set(getMinimizedBlockIdsFromTab(tab));
        const layoutBlockIds = new Set<string>();
        const layoutOnlyNodeIds: string[] = [];

        if (this.treeState.rootNode == null) {
            return;
        }

        walkNodes(this.treeState.rootNode, (node) => {
            const nodeBlockIds = getLayoutDataBlockIds(node.data);
            if (nodeBlockIds.length > 0) {
                for (const blockId of nodeBlockIds) {
                    layoutBlockIds.add(blockId);
                }
                if (nodeBlockIds.some((blockId) => !tabBlockIds.has(blockId))) {
                    layoutOnlyNodeIds.push(node.id);
                }
            }
        });

        for (const nodeId of layoutOnlyNodeIds) {
            console.log("Cleaning up layout-only block node:", nodeId);
            this.treeReducer(
                {
                    type: LayoutTreeActionType.RemoveNodeFromLayout,
                    nodeId,
                } as LayoutTreeRemoveNodeFromLayoutAction,
                false
            );
        }

        // treeReducer(..., false) intentionally skips the commit so a batch of removals only
        // costs one persist. Commit here: without it the dangling nodes would stay in the
        // persisted rootnode and reappear on the next mount (self-heal would not stick).
        if (layoutOnlyNodeIds.length > 0) {
            this.updateTree();
            this.setter(this.localTreeStateAtom, { ...this.treeState });
            this.persistToBackend();
        }

        for (const blockId of tab.blockids || []) {
            if (!layoutBlockIds.has(blockId) && !minimizedBlockIds.has(blockId)) {
                console.log("Cleaning up orphaned block:", blockId);
                if (this.onNodeDelete) {
                    await this.onNodeDelete({ blockId });
                }
            }
        }
    }

    private async handleBackendAction(action: LayoutActionData) {
        switch (action.actiontype) {
            case LayoutTreeActionType.InsertNode: {
                if (action.ephemeral) {
                    this.newEphemeralNode(action.blockid);
                    break;
                }
                const insertNodeAction: LayoutTreeInsertNodeAction = {
                    type: LayoutTreeActionType.InsertNode,
                    node: newLayoutNode(undefined, undefined, undefined, {
                        blockId: action.blockid,
                    }),
                    magnified: action.magnified,
                    focused: action.focused,
                };
                this.treeReducer(insertNodeAction, false);
                break;
            }
            case LayoutTreeActionType.DeleteNode: {
                const leaf = this?.getNodeByBlockId(action.blockid);
                if (leaf) {
                    await this.closeNode(leaf.id);
                } else {
                    console.error(
                        "Cannot apply eventbus layout action DeleteNode, could not find leaf node with blockId",
                        action.blockid
                    );
                }
                break;
            }
            case LayoutTreeActionType.RemoveNodeFromLayout: {
                const leaf = this?.getNodeByBlockId(action.blockid);
                if (leaf) {
                    // The source node may be an inline tab group holding several blocks.
                    // Moving a single block out must only remove that block from the
                    // group, not tear down the whole node (which would delete every
                    // sibling block from the source tab). Mutate the tree state here
                    // and let the batch commit (updateTree + persist) pick it up.
                    if (getLayoutDataBlockIds(leaf.data).length > 1) {
                        removeBlockIdFromInlineTabNode(leaf, action.blockid);
                        break;
                    }
                    this.treeReducer(
                        {
                            type: LayoutTreeActionType.RemoveNodeFromLayout,
                            nodeId: leaf.id,
                        } as LayoutTreeRemoveNodeFromLayoutAction,
                        false
                    );
                } else {
                    console.error(
                        "Cannot apply eventbus layout action RemoveNodeFromLayout, could not find leaf node with blockId",
                        action.blockid
                    );
                }
                break;
            }
            case LayoutTreeActionType.InsertNodeAtIndex: {
                if (!action.indexarr) {
                    console.error("Cannot apply eventbus layout action InsertNodeAtIndex, indexarr field is missing.");
                    break;
                }
                const insertAction: LayoutTreeInsertNodeAtIndexAction = {
                    type: LayoutTreeActionType.InsertNodeAtIndex,
                    node: newLayoutNode(undefined, action.nodesize, undefined, {
                        blockId: action.blockid,
                    }),
                    indexArr: action.indexarr,
                    magnified: action.magnified,
                    focused: action.focused,
                };
                this.treeReducer(insertAction, false);
                break;
            }
            case LayoutTreeActionType.ClearTree: {
                this.treeReducer(
                    {
                        type: LayoutTreeActionType.ClearTree,
                    } as LayoutTreeClearTreeAction,
                    false
                );
                break;
            }
            case LayoutTreeActionType.ReplaceNode: {
                const targetNode = this?.getNodeByBlockId(action.targetblockid);
                if (!targetNode) {
                    console.error(
                        "Cannot apply eventbus layout action ReplaceNode, could not find target node with blockId",
                        action.targetblockid
                    );
                    break;
                }
                const replaceAction: LayoutTreeReplaceNodeAction = {
                    type: LayoutTreeActionType.ReplaceNode,
                    targetNodeId: targetNode.id,
                    newNode: newLayoutNode(undefined, action.nodesize, undefined, {
                        blockId: action.blockid,
                    }),
                };
                this.treeReducer(replaceAction, false);
                break;
            }
            case LayoutTreeActionType.SplitHorizontal: {
                const targetNode = this?.getNodeByBlockId(action.targetblockid);
                if (!targetNode) {
                    console.error(
                        "Cannot apply eventbus layout action SplitHorizontal, could not find target node with blockId",
                        action.targetblockid
                    );
                    break;
                }
                if (action.position != "before" && action.position != "after") {
                    console.error(
                        "Cannot apply eventbus layout action SplitHorizontal, invalid position",
                        action.position
                    );
                    break;
                }
                const newNode = newLayoutNode(undefined, action.nodesize, undefined, {
                    blockId: action.blockid,
                });
                const splitAction: LayoutTreeSplitHorizontalAction = {
                    type: LayoutTreeActionType.SplitHorizontal,
                    targetNodeId: targetNode.id,
                    newNode: newNode,
                    position: action.position,
                };
                this.treeReducer(splitAction, false);
                break;
            }
            case LayoutTreeActionType.SplitVertical: {
                const targetNode = this?.getNodeByBlockId(action.targetblockid);
                if (!targetNode) {
                    console.error(
                        "Cannot apply eventbus layout action SplitVertical, could not find target node with blockId",
                        action.targetblockid
                    );
                    break;
                }
                if (action.position != "before" && action.position != "after") {
                    console.error(
                        "Cannot apply eventbus layout action SplitVertical, invalid position",
                        action.position
                    );
                    break;
                }
                const newNode = newLayoutNode(undefined, action.nodesize, undefined, {
                    blockId: action.blockid,
                });
                const splitAction: LayoutTreeSplitVerticalAction = {
                    type: LayoutTreeActionType.SplitVertical,
                    targetNodeId: targetNode.id,
                    newNode: newNode,
                    position: action.position,
                };
                this.treeReducer(splitAction, false);
                break;
            }
            case LayoutTreeActionType.MergeInlineTab: {
                // Backend `--join` path (agent launch / block open): the new block
                // has no layout node yet (it was just written by the backend), so we
                // cannot go through mergeInlineTabAction (which needs an existing
                // single-block source node). Instead append the blockId to the target
                // leaf — the same node.data change the drag path applies — and activate
                // it. A target outside this tab's tree is reported and skipped, never
                // silently applied to a wrong node.
                const targetNode =
                    this.getNodeByBlockId(action.targetblockid) ?? this.findNodeByBlockIdInTree(action.targetblockid);
                if (!targetNode) {
                    console.error(
                        "Cannot apply eventbus layout action MergeInlineTab, could not find target node with blockId",
                        action.targetblockid
                    );
                    break;
                }
                const existingBlockIds = getLayoutDataBlockIds(targetNode.data);
                if (existingBlockIds.includes(action.blockid)) {
                    break;
                }
                const targetIndex =
                    Array.isArray(action.indexarr) && typeof action.indexarr[0] === "number"
                        ? action.indexarr[0]
                        : -1;
                insertBlockIdIntoInlineTabNode(targetNode, action.blockid, targetIndex);
                this.commitInlineTabMutation(action.focused ? targetNode.id : undefined);
                break;
            }
            case "cleanuporphaned": {
                await this.cleanupOrphanedBlocks();
                break;
            }
            default:
                console.warn("unsupported layout action", action);
                break;
        }
    }

    private persistToBackend() {
        if (this.persistDebounceTimer) {
            clearTimeout(this.persistDebounceTimer);
        }

        this.persistDebounceTimer = setTimeout(() => {
            const waveObj = this.getter(this.waveObjectAtom);
            if (!waveObj) return;

            waveObj.rootnode = this.treeState.rootNode;
            waveObj.focusednodeid = this.treeState.focusedNodeId;
            waveObj.magnifiednodeid = this.treeState.magnifiedNodeId;
            waveObj.leaforder = this.treeState.leafOrder;
            waveObj.pendingbackendactions = this.treeState.pendingBackendActions;

            WOS.setObjectValue(waveObj, this.setter, true);
            this.persistDebounceTimer = null;
        }, 100);
    }

    /**
     * Register TileLayout callbacks that should be called on various state changes.
     * @param contents Contains callbacks provided by the TileLayout component.
     */
    registerTileLayout(contents: TileLayoutContents) {
        this.renderContent = contents.renderContent;
        this.renderPreview = contents.renderPreview;
        this.onNodeDelete = contents.onNodeDelete;
        this.syncHiddenBlockIdsFromTab();
        if (contents.gapSizePx !== undefined) {
            this.setter(this.gapSizePx, contents.gapSizePx);
        }
        // Mount-time self-heal (layout-only nodes left behind by the old close path).
        //
        // Previously this queued BlockService.CleanupOrphanedBlocks, which only appends a
        // "cleanuporphaned" pending backend action to the layout object. That action is
        // drained by the layout-state subscription, which is only registered when the model is
        // created for the static tab (layoutModelHooks) — for any other tab nothing ever
        // processes it, so the cleanup never ran. Run the same cleanup locally instead:
        // `onNodeDelete` was just registered above, so both directions work (drop dangling
        // layout nodes, delete orphaned block objects).
        //
        // Go through selfHeal() (single-flight) because TabContent already runs it for every
        // tab including empty ones; without the guard both mount paths would delete the same
        // dangling node twice. Empty tabs skip this block entirely (no TileLayout mount).
        this.updateTree();
        fireAndForget(() => this.selfHeal());
    }

    /**
     * Perform an action against the layout tree state.
     * @param action The action to perform.
     */
    treeReducer(action: LayoutTreeAction, setState = true) {
        switch (action.type) {
            case LayoutTreeActionType.ComputeMove:
                this.setter(
                    this.pendingTreeAction.throttledValueAtom,
                    computeMoveNode(this.treeState, action as LayoutTreeComputeMoveNodeAction)
                );
                break;
            case LayoutTreeActionType.Move:
                moveNode(this.treeState, action as LayoutTreeMoveNodeAction);
                break;
            case LayoutTreeActionType.InsertNode:
                insertNode(this.treeState, action as LayoutTreeInsertNodeAction);
                if ((action as LayoutTreeInsertNodeAction).focused) {
                    FocusManager.getInstance().requestNodeFocus();
                }
                break;
            case LayoutTreeActionType.InsertNodeAtIndex:
                insertNodeAtIndex(this.treeState, action as LayoutTreeInsertNodeAtIndexAction);
                if ((action as LayoutTreeInsertNodeAtIndexAction).focused) {
                    FocusManager.getInstance().requestNodeFocus();
                }
                break;
            case LayoutTreeActionType.DeleteNode:
                deleteNode(this.treeState, action as LayoutTreeDeleteNodeAction);
                break;
            case LayoutTreeActionType.RemoveNodeFromLayout:
                deleteNode(this.treeState, action as LayoutTreeRemoveNodeFromLayoutAction);
                break;
            case LayoutTreeActionType.Swap:
                swapNode(this.treeState, action as LayoutTreeSwapNodeAction);
                break;
            case LayoutTreeActionType.MergeInlineTab:
                this.mergeInlineTabAction(action as LayoutTreeMergeInlineTabAction);
                break;
            case LayoutTreeActionType.ResizeNode:
                resizeNode(this.treeState, action as LayoutTreeResizeNodeAction);
                break;
            case LayoutTreeActionType.SetPendingAction: {
                const pendingAction = (action as LayoutTreeSetPendingAction).action;
                if (pendingAction) {
                    this.setter(this.pendingTreeAction.throttledValueAtom, pendingAction);
                } else {
                    console.warn("No new pending action provided");
                }
                break;
            }
            case LayoutTreeActionType.ClearPendingAction:
                this.setter(this.pendingTreeAction.throttledValueAtom, undefined);
                break;
            case LayoutTreeActionType.CommitPendingAction: {
                const pendingAction = this.getter(this.pendingTreeAction.currentValueAtom);
                if (!pendingAction) {
                    console.error("unable to commit pending action, does not exist");
                    break;
                }
                this.treeReducer(pendingAction);
                this.setter(this.pendingTreeAction.throttledValueAtom, undefined);
                break;
            }
            case LayoutTreeActionType.FocusNode:
                focusNode(this.treeState, action as LayoutTreeFocusNodeAction);
                FocusManager.getInstance().requestNodeFocus();
                break;
            case LayoutTreeActionType.MagnifyNodeToggle:
                magnifyNodeToggle(this.treeState, action as LayoutTreeMagnifyNodeToggleAction);
                FocusManager.getInstance().requestNodeFocus();
                break;
            case LayoutTreeActionType.ClearTree:
                clearTree(this.treeState);
                break;
            case LayoutTreeActionType.ReplaceNode:
                replaceNode(this.treeState, action as LayoutTreeReplaceNodeAction);
                break;
            case LayoutTreeActionType.SplitHorizontal:
                splitHorizontal(this.treeState, action as LayoutTreeSplitHorizontalAction);
                break;
            case LayoutTreeActionType.SplitVertical:
                splitVertical(this.treeState, action as LayoutTreeSplitVerticalAction);
                break;
            default:
                console.error("Invalid reducer action", this.treeState, action);
        }
        if (this.magnifiedNodeId !== this.treeState.magnifiedNodeId) {
            this.lastMagnifiedNodeId = this.magnifiedNodeId;
            this.lastEphemeralNodeId = undefined;
            this.magnifiedNodeId = this.treeState.magnifiedNodeId;
        }
        if (setState) {
            this.updateTree();
            this.setter(this.localTreeStateAtom, { ...this.treeState });
            this.persistToBackend();
        }
    }

    /**
     * Callback that is invoked when the upstream tree state has been updated. This ensures the model is updated if the atom is not fully loaded when the model is first instantiated.
     * @param force Whether to force the local tree state to update, regardless of whether the state is already up to date.
     */
    async onTreeStateAtomUpdated(force = false) {
        if (force) {
            this.updateTree();
            this.setter(this.localTreeStateAtom, { ...this.treeState });
        }
    }

    /**
     * Set the upstream tree state atom to the value of the local tree state.
     * @param bumpGeneration Whether to bump the generation of the tree state before setting the atom.
     */

    /**
     * Recursively walks the tree to find leaf nodes, update the resize handles, and compute additional properties for each node.
     * @param balanceTree Whether the tree should also be balanced as it is walked. This should be done if the tree state has just been updated. Defaults to true.
     */
    updateTree(balanceTree = true) {
        if (this.displayContainerRef.current) {
            const newLeafs: LayoutNode[] = [];
            const newVisibleLeafs: LayoutNode[] = [];
            const newAdditionalProps = {};
            const hiddenBlockIdSet = this.getHiddenBlockIdSet();

            const pendingAction = this.getter(this.pendingTreeAction.currentValueAtom);
            const resizeAction =
                pendingAction?.type === LayoutTreeActionType.ResizeNode
                    ? (pendingAction as LayoutTreeResizeNodeAction)
                    : null;
            const resizeHandleSizePx = this.getter(this.resizeHandleSizePx);

            const boundingRect = this.getBoundingRect();

            const magnifiedNodeSize = this.getter(this.magnifiedNodeSizeAtom);

            const callback = (node: LayoutNode) =>
                this.updateTreeHelper(
                    node,
                    newAdditionalProps,
                    newLeafs,
                    newVisibleLeafs,
                    resizeHandleSizePx,
                    magnifiedNodeSize,
                    boundingRect,
                    hiddenBlockIdSet,
                    resizeAction
                );
            if (balanceTree) this.treeState.rootNode = balanceNode(this.treeState.rootNode, callback);
            else walkNodes(this.treeState.rootNode, callback);

            // Process ephemeral node, if present.
            const ephemeralNode = this.getter(this.ephemeralNode);
            if (ephemeralNode) {
                this.updateEphemeralNodeProps(
                    ephemeralNode,
                    newAdditionalProps,
                    newLeafs,
                    magnifiedNodeSize,
                    boundingRect
                );
            }

            this.treeState.leafOrder = getLeafOrder(newLeafs, newAdditionalProps);
            const visibleLeafOrder = getLeafOrder(newVisibleLeafs, newAdditionalProps);
            this.logLeafNodeIdChanges(this.treeState.leafOrder);
            this.validateFocusedNode(visibleLeafOrder);
            this.validateMagnifiedNode(visibleLeafOrder, newAdditionalProps);
            this.cleanupNodeModels(this.treeState.leafOrder);
            this.setter(
                this.leafs,
                newLeafs.sort((a, b) => a.id.localeCompare(b.id))
            );
            this.setter(this.leafOrder, visibleLeafOrder);
            this.setter(this.additionalProps, newAdditionalProps);
        }
    }

    /**
     * Per-node callback that is invoked recursively to find leaf nodes, update the resize handles, and compute additional properties associated with the given node.
     * @param node The node for which to update the resize handles and additional properties.
     * @param additionalPropsMap The new map that will contain the updated additional properties for all nodes in the tree.
     * @param leafs The new list that will contain all the leaf nodes in the tree.
     * @param resizeAction The pending resize action, if any. Used to set temporary size values on nodes that are being resized.
     */
    private updateTreeHelper(
        node: LayoutNode,
        additionalPropsMap: Record<string, LayoutNodeAdditionalProps>,
        leafs: LayoutNode[],
        visibleLeafs: LayoutNode[],
        resizeHandleSizePx: number,
        magnifiedNodeSizePct: number,
        boundingRect: Dimensions,
        hiddenBlockIdSet: Set<string>,
        resizeAction?: LayoutTreeResizeNodeAction
    ) {
        if (node.children?.length && this.isNodeSubtreeHidden(node, hiddenBlockIdSet)) {
            const addlProps = additionalPropsMap[node.id] ?? { treeKey: "0" };
            const hiddenTransform = setTransform({ top: 0, left: -100000, width: 1, height: 1 }, false, true);
            additionalPropsMap[node.id] = {
                ...addlProps,
                hidden: true,
                transform: hiddenTransform,
                rect: undefined,
                resizeHandles: [],
            };
            node.children.forEach((child, i) => {
                const childTreeKey = `${addlProps.treeKey}h${i}`;
                additionalPropsMap[child.id] = {
                    ...(additionalPropsMap[child.id] ?? { treeKey: childTreeKey }),
                    treeKey: childTreeKey,
                    hidden: true,
                    transform: hiddenTransform,
                    rect: undefined,
                    resizeHandles: [],
                };
            });
            return;
        }

        if (!node.children?.length) {
            const hidden = this.isNodeHidden(node, hiddenBlockIdSet);
            leafs.push(node);
            if (!hidden) {
                visibleLeafs.push(node);
            }
            const addlProps = additionalPropsMap[node.id];
            if (hidden) {
                additionalPropsMap[node.id] = {
                    ...(addlProps ?? { treeKey: "0" }),
                    hidden: true,
                    transform: setTransform({ top: 0, left: -100000, width: 1, height: 1 }, false, true),
                    rect: undefined,
                    resizeHandles: [],
                };
            } else if (addlProps) {
                if (this.magnifiedNodeId === node.id) {
                    const magnifiedNodeMarginPct = (1 - magnifiedNodeSizePct) / 2;
                    const transform = setTransform(
                        {
                            top: boundingRect.height * magnifiedNodeMarginPct,
                            left: boundingRect.width * magnifiedNodeMarginPct,
                            width: boundingRect.width * magnifiedNodeSizePct,
                            height: boundingRect.height * magnifiedNodeSizePct,
                        },
                        true,
                        true,
                        "var(--zindex-layout-magnified-node)"
                    );
                    addlProps.transform = transform;
                }
                if (this.lastMagnifiedNodeId === node.id) {
                    addlProps.transform.zIndex = "var(--zindex-layout-last-magnified-node)";
                } else if (this.lastEphemeralNodeId === node.id) {
                    addlProps.transform.zIndex = "var(--zindex-layout-last-ephemeral-node)";
                }
            } else {
                // Collapsed tree: a tab with exactly one block has the ROOT as its only
                // leaf (balanceNode folds `root -> [leaf]`), so no parent iteration ever
                // seeds this node. Without a rect here every consumer that measures a
                // node (block shot's capture rectangle, drop targets) sees `undefined`
                // and falls back to the whole display container — that fallback is
                // correct only by accident, because a single block fills the tab.
                //
                // rect only: the root leaf is laid out by the container itself, so
                // inventing a transform would be applied twice by TileLayoutNode.
                additionalPropsMap[node.id] = {
                    treeKey: "0",
                    rect: { top: 0, left: 0, width: boundingRect.width, height: boundingRect.height },
                };
            }
            return;
        }

        function getNodeSize(node: LayoutNode) {
            return resizeAction?.resizeOperations.find((op) => op.nodeId === node.id)?.size ?? node.size;
        }

        const additionalProps: LayoutNodeAdditionalProps =
            node.id in additionalPropsMap ? additionalPropsMap[node.id] : { treeKey: "0" };

        const nodeRect: Dimensions = node.id === this.treeState.rootNode.id ? boundingRect : additionalProps.rect;
        const nodeIsRow = node.flexDirection === FlexDirection.Row;
        const nodePixels = nodeIsRow ? nodeRect.width : nodeRect.height;
        const visibleChildren = node.children.filter((child) => !this.isNodeSubtreeHidden(child, hiddenBlockIdSet));
        const totalChildrenSize = visibleChildren.reduce((acc, child) => acc + getNodeSize(child), 0);
        const pixelToSizeRatio = totalChildrenSize / nodePixels;

        let lastChildRect: Dimensions;
        let lastVisibleChild: LayoutNode;
        const resizeHandles: ResizeHandleProps[] = [];
        let visibleChildIndex = 0;
        node.children.forEach((child, i) => {
            if (this.isNodeSubtreeHidden(child, hiddenBlockIdSet)) {
                additionalPropsMap[child.id] = {
                    rect: undefined,
                    transform: setTransform({ top: 0, left: -100000, width: 1, height: 1 }, false, true),
                    treeKey: `${additionalProps.treeKey}h${i}`,
                    resizeHandles: [],
                    hidden: true,
                };
                return;
            }
            const childSize = getNodeSize(child);
            const rect: Dimensions = {
                top: !nodeIsRow && lastChildRect ? lastChildRect.top + lastChildRect.height : nodeRect.top,
                left: nodeIsRow && lastChildRect ? lastChildRect.left + lastChildRect.width : nodeRect.left,
                width: nodeIsRow ? childSize / pixelToSizeRatio : nodeRect.width,
                height: nodeIsRow ? nodeRect.height : childSize / pixelToSizeRatio,
            };
            const transform = setTransform(rect);
            additionalPropsMap[child.id] = {
                rect,
                transform,
                treeKey: additionalProps.treeKey + visibleChildIndex,
            };
            visibleChildIndex++;

            // We only want the resize handles in between nodes, this ensures we have n-1 handles.
            if (lastChildRect) {
                const resizeHandleIndex = resizeHandles.length;
                const halfResizeHandleSizePx = resizeHandleSizePx / 2;
                const resizeHandleDimensions: Dimensions = {
                    top: nodeIsRow
                        ? lastChildRect.top
                        : lastChildRect.top + lastChildRect.height - halfResizeHandleSizePx,
                    left: nodeIsRow
                        ? lastChildRect.left + lastChildRect.width - halfResizeHandleSizePx
                        : lastChildRect.left,
                    width: nodeIsRow ? resizeHandleSizePx : lastChildRect.width,
                    height: nodeIsRow ? lastChildRect.height : resizeHandleSizePx,
                };
                resizeHandles.push({
                    id: `${node.id}-${resizeHandleIndex}`,
                    parentNodeId: node.id,
                    parentIndex: resizeHandleIndex,
                    beforeNodeId: lastVisibleChild?.id,
                    afterNodeId: child.id,
                    transform: setTransform(resizeHandleDimensions, true, false),
                    flexDirection: node.flexDirection,
                    centerPx:
                        (nodeIsRow ? resizeHandleDimensions.left : resizeHandleDimensions.top) + halfResizeHandleSizePx,
                });
            }
            lastChildRect = rect;
            lastVisibleChild = child;
        });

        additionalPropsMap[node.id] = {
            ...additionalProps,
            ...(getLayoutDataBlockIds(node.data).length > 0 ? { rect: nodeRect } : {}),
            pixelToSizeRatio,
            resizeHandles,
        };
    }

    private syncHiddenBlockIdsFromTab(): string[] {
        const hiddenBlockIds = getHiddenBlockIdsFromTab(this.getter(this.tabAtom));
        this.setter(this.hiddenBlockIds, hiddenBlockIds);
        return hiddenBlockIds;
    }

    private getHiddenBlockIds(): string[] {
        return this.syncHiddenBlockIdsFromTab();
    }

    private getHiddenBlockIdSet(): Set<string> {
        return new Set(this.getHiddenBlockIds());
    }

    private isNodeHidden(node: LayoutNode, hiddenBlockIdSet = this.getHiddenBlockIdSet()): boolean {
        const blockId = node.data?.blockId;
        return typeof blockId === "string" && hiddenBlockIdSet.has(blockId);
    }

    private isNodeSubtreeHidden(node: LayoutNode, hiddenBlockIdSet = this.getHiddenBlockIdSet()): boolean {
        if (!node.children?.length) {
            return this.isNodeHidden(node, hiddenBlockIdSet);
        }
        return node.children.every((child) => this.isNodeSubtreeHidden(child, hiddenBlockIdSet));
    }

    isBlockHidden(blockId: string): boolean {
        if (!blockId) return false;
        return this.getHiddenBlockIdSet().has(blockId);
    }

    setBlockHidden(blockId: string, hidden: boolean): boolean {
        if (!blockId) return false;
        const tab = this.getter(this.tabAtom);
        if (!tab || !(tab.blockids ?? []).includes(blockId)) {
            return false;
        }
        const node = this.getNodeByBlockId(blockId);
        if (node == null) {
            return false;
        }
        const current = this.getHiddenBlockIds();
        const next = hidden
            ? [...current.filter((id) => id !== blockId), blockId]
            : current.filter((id) => id !== blockId);
        if (next.length === current.length && next.every((id, idx) => id === current[idx])) {
            return false;
        }
        if (hidden && this.treeState.focusedNodeId === node.id) {
            this.treeState.focusedNodeId = undefined;
        }
        if (hidden && this.treeState.magnifiedNodeId === node.id) {
            this.treeState.magnifiedNodeId = undefined;
            this.magnifiedNodeId = undefined;
        }
        setHiddenBlockIds(tab.oid, next);
        this.setter(this.hiddenBlockIds, next);
        this.updateTree(false);
        this.setter(this.localTreeStateAtom, { ...this.treeState });
        this.persistToBackend();
        return true;
    }

    showBlock(blockId: string): boolean {
        return this.setBlockHidden(blockId, false);
    }

    hideBlock(blockId: string): boolean {
        return this.setBlockHidden(blockId, true);
    }

    /**
     * Gets normalized dimensions for the TileLayout container.
     * @returns The normalized dimensions for the TileLayout container.
     */
    getBoundingRect: () => Dimensions = () => {
        const boundingRect = this.displayContainerRef.current.getBoundingClientRect();
        return { top: 0, left: 0, width: boundingRect.width, height: boundingRect.height };
    };

    /**
     * The id of the focused node in the layout.
     */
    get focusedNodeId(): string {
        return this.focusedNodeIdStack[0];
    }

    /**
     * Checks whether the focused node id has changed and, if so, whether to update the focused node stack. If the focused node was deleted, will pop the latest value from the stack.
     * @param leafOrder The new leaf order array to use when searching for stale nodes in the stack.
     */
    private validateFocusedNode(leafOrder: LeafOrderEntry[]) {
        if (this.treeState.focusedNodeId !== this.focusedNodeId) {
            // Remove duplicates and stale entries from focus stack.
            const newFocusedNodeIdStack: string[] = [];
            for (const id of this.focusedNodeIdStack) {
                if (leafOrder.find((leafEntry) => leafEntry?.nodeid === id) && !newFocusedNodeIdStack.includes(id))
                    newFocusedNodeIdStack.push(id);
            }
            this.focusedNodeIdStack = newFocusedNodeIdStack;

            // Update the focused node and stack based on the changes in the tree state.
            if (!this.treeState.focusedNodeId) {
                if (this.focusedNodeIdStack.length > 0) {
                    this.treeState.focusedNodeId = this.focusedNodeIdStack.shift();
                } else if (leafOrder.length > 0) {
                    // If no nodes are in the stack, use the top left node in the layout.
                    this.treeState.focusedNodeId = leafOrder[0].nodeid;
                }
            }
            if (this.treeState.focusedNodeId) {
                this.focusedNodeIdStack.unshift(this.treeState.focusedNodeId);
            }
        }
    }

    /**
     * When a layout is modified and only one leaf is remaining, we need to make sure it is no longer magnified.
     * @param leafOrder The new leaf order array to use when validating the number of leafs remaining.
     * @param addlProps The new additional properties object for all leafs in the layout.
     */
    private validateMagnifiedNode(leafOrder: LeafOrderEntry[], addlProps: Record<string, LayoutNodeAdditionalProps>) {
        if (leafOrder.length == 1) {
            const lastLeafId = leafOrder[0].nodeid;
            this.treeState.magnifiedNodeId = undefined;
            this.magnifiedNodeId = undefined;

            // Unset the transform for the sole leaf.
            if (lastLeafId in addlProps) addlProps[lastLeafId].transform = undefined;
        }
    }

    /**
     * Helper function for the placeholderTransform atom, which computes the new transform value when the pending action changes.
     * @param pendingAction The new pending action value.
     * @returns The computed placeholder transform.
     *
     * @see placeholderTransform the atom that invokes this function and persists the updated value.
     */
    private getPlaceholderTransform(pendingAction: LayoutTreeAction): CSSProperties {
        if (pendingAction) {
            switch (pendingAction.type) {
                case LayoutTreeActionType.Move: {
                    const action = pendingAction as LayoutTreeMoveNodeAction;
                    let parentId: string;
                    if (action.insertAtRoot) {
                        parentId = this.treeState.rootNode.id;
                    } else {
                        parentId = action.parentId;
                    }

                    const parentNode = findNode(this.treeState.rootNode, parentId);
                    if (action.index !== undefined && parentNode) {
                        const targetIndex = boundNumber(
                            action.index - 1,
                            0,
                            parentNode.children ? parentNode.children.length - 1 : 0
                        );
                        const targetNode = parentNode?.children?.at(targetIndex) ?? parentNode;
                        if (targetNode) {
                            const targetBoundingRect = this.getNodeRect(targetNode);
                            if (!targetBoundingRect) {
                                return;
                            }

                            // Placeholder should be either half the height or half the width of the targetNode, depending on the flex direction of the targetNode's parent.
                            // Default to placing the placeholder in the first half of the target node.
                            const placeholderDimensions: Dimensions = {
                                height:
                                    parentNode.flexDirection === FlexDirection.Column
                                        ? targetBoundingRect.height / 2
                                        : targetBoundingRect.height,
                                width:
                                    parentNode.flexDirection === FlexDirection.Row
                                        ? targetBoundingRect.width / 2
                                        : targetBoundingRect.width,
                                top: targetBoundingRect.top,
                                left: targetBoundingRect.left,
                            };

                            if (action.index > targetIndex) {
                                if (action.index >= (parentNode.children?.length ?? 1)) {
                                    // If there are no more nodes after the specified index, place the placeholder in the second half of the target node (either right or bottom).
                                    placeholderDimensions.top +=
                                        parentNode.flexDirection === FlexDirection.Column &&
                                        targetBoundingRect.height / 2;
                                    placeholderDimensions.left +=
                                        parentNode.flexDirection === FlexDirection.Row && targetBoundingRect.width / 2;
                                } else {
                                    // Otherwise, place the placeholder between the target node (the one after which it will be inserted) and the next node
                                    placeholderDimensions.top +=
                                        parentNode.flexDirection === FlexDirection.Column &&
                                        (3 * targetBoundingRect.height) / 4;
                                    placeholderDimensions.left +=
                                        parentNode.flexDirection === FlexDirection.Row &&
                                        (3 * targetBoundingRect.width) / 4;
                                }
                            }

                            return setTransform(placeholderDimensions);
                        }
                    }
                    break;
                }
                case LayoutTreeActionType.Swap: {
                    const action = pendingAction as LayoutTreeSwapNodeAction;
                    const targetNodeId = action.node1Id;
                    const targetBoundingRect = this.getNodeRectById(targetNodeId);
                    if (!targetBoundingRect) {
                        return;
                    }
                    const placeholderDimensions: Dimensions = {
                        top: targetBoundingRect.top,
                        left: targetBoundingRect.left,
                        height: targetBoundingRect.height,
                        width: targetBoundingRect.width,
                    };

                    return setTransform(placeholderDimensions);
                }
                case LayoutTreeActionType.MergeInlineTab: {
                    const action = pendingAction as LayoutTreeMergeInlineTabAction;
                    const targetBoundingRect = this.getNodeRectById(action.targetNodeId);
                    if (!targetBoundingRect) {
                        return;
                    }
                    return setTransform(targetBoundingRect);
                }
                default:
                    // No-op
                    break;
            }
        }
        return;
    }

    /**
     * Gets the node model for the given node.
     * @param node The node for which to retrieve the node model.
     * @returns The node model for the given node.
     */
    getNodeModel(node: LayoutNode): NodeModel {
        const nodeid = node.id;
        const blockId = getLayoutDataActiveBlockId(node.data);
        const addlPropsAtom = this.getNodeAdditionalPropertiesAtom(nodeid);
        if (!this.nodeModels.has(nodeid)) {
            this.nodeModels.set(nodeid, {
                additionalProps: addlPropsAtom,
                layoutData: atom((get) => {
                    const treeState = get(this.localTreeStateAtom);
                    const currentNode = findNode(treeState.rootNode, nodeid);
                    return currentNode?.data ?? null;
                }),
                innerRect: atom((get) => {
                    const addlProps = get(addlPropsAtom);
                    const numLeafs = get(this.numLeafs);
                    const gapSizePx = get(this.gapSizePx);
                    if (numLeafs > 1 && addlProps?.rect) {
                        return {
                            width: `${addlProps.transform.width} - ${gapSizePx}px`,
                            height: `${addlProps.transform.height} - ${gapSizePx}px`,
                        } as CSSProperties;
                    } else {
                        return null;
                    }
                }),
                nodeId: nodeid,
                blockId,
                blockNum: atom((get) => get(this.leafOrder).findIndex((leafEntry) => leafEntry.nodeid === nodeid) + 1),
                isFocused: atom((get) => {
                    const treeState = get(this.localTreeStateAtom);
                    const isFocused = treeState.focusedNodeId === nodeid;
                    const focusType = get(FocusManager.getInstance().focusType);
                    return isFocused && focusType === "node";
                }),
                numLeafs: this.numLeafs,
                isResizing: this.isResizing,
                isMagnified: atom((get) => {
                    const treeState = get(this.localTreeStateAtom);
                    return treeState.magnifiedNodeId === nodeid;
                }),
                anyMagnified: atom((get) => {
                    const treeState = get(this.localTreeStateAtom);
                    return treeState.magnifiedNodeId != null;
                }),
                isEphemeral: atom((get) => {
                    const ephemeralNode = get(this.ephemeralNode);
                    return ephemeralNode?.id === nodeid;
                }),
                isMinimizedPreview: atom((get) => {
                    const ephemeralNode = get(this.ephemeralNode);
                    return ephemeralNode?.id === nodeid && !get(this.ephemeralNodeDeleteOnClose);
                }),
                isHidden: atom((get) => get(this.hiddenBlockIds).includes(blockId)),
                addEphemeralNodeToLayout: () => this.addEphemeralNodeToLayout(),
                animationTimeS: this.animationTimeS,
                ready: this.ready,
                disablePointerEvents: this.activeDrag,
                onClose: () => fireAndForget(() => this.closeNode(nodeid)), // no longer used (instead we use keymodel uxCloseBlock)
                toggleMagnify: () => this.magnifyNodeToggle(nodeid),
                focusNode: () => this.focusNode(nodeid),
                dragHandleRef: createRef(),
                displayContainerRef: this.displayContainerRef,
            });
        }
        const nodeModel = this.nodeModels.get(nodeid);
        nodeModel.blockId = blockId;
        return nodeModel;
    }

    /**
     * Remove orphaned node models when their corresponding leaf is deleted.
     * @param leafOrder The new leaf order array to use when locating orphaned nodes.
     */
    private cleanupNodeModels(leafOrder: LeafOrderEntry[]) {
        const orphanedNodeModels = [...this.nodeModels.keys()].filter(
            (id) => !leafOrder.find((leafEntry) => leafEntry.nodeid == id)
        );
        for (const id of orphanedNodeModels) {
            this.nodeModels.delete(id);
        }
    }

    private logLeafNodeIdChanges(leafOrder: LeafOrderEntry[]) {
        const nextLeafNodeIdsByBlockId = new Map<string, string>();
        const changedBlocks: { blockId: string; prevNodeId: string; nextNodeId: string }[] = [];
        for (const leaf of leafOrder) {
            if (!leaf?.blockid || !leaf?.nodeid) {
                continue;
            }
            nextLeafNodeIdsByBlockId.set(leaf.blockid, leaf.nodeid);
            const prevNodeId = this.lastLeafNodeIdsByBlockId.get(leaf.blockid);
            if (prevNodeId != null && prevNodeId !== leaf.nodeid) {
                changedBlocks.push({
                    blockId: leaf.blockid,
                    prevNodeId,
                    nextNodeId: leaf.nodeid,
                });
            }
        }
        if (changedBlocks.length > 0) {
            console.log("[layout-remount-debug] block node id changed", {
                tabId: this.getter(this.tabAtom)?.oid,
                changedBlocks,
                leafOrder,
            });
        }
        this.lastLeafNodeIdsByBlockId = nextLeafNodeIdsByBlockId;
    }

    /**
     * Switch focus to the next node in the given direction in the layout.
     * @param direction The direction in which to switch focus.
     */
    switchNodeFocusInDirection(direction: NavigateDirection, inWaveAI: boolean): NavigationResult {
        const curNodeId = this.focusedNodeId;

        // If no node is focused, set focus to the first leaf.
        if (!curNodeId) {
            this.focusNode(this.getter(this.leafOrder)[0].nodeid);
            return { success: true };
        }

        const offset = navigateDirectionToOffset(direction);
        const nodePositions: Map<string, Dimensions> = new Map();
        const leafs = this.getter(this.leafs);
        const addlProps = this.getter(this.additionalProps);
        for (const leaf of leafs) {
            const pos = addlProps[leaf.id]?.rect;
            if (pos) {
                nodePositions.set(leaf.id, pos);
            }
        }
        let curNodePos: Dimensions;
        if (inWaveAI) {
            // For WaveAI, use a fake position to the left of all nodes
            curNodePos = { left: -10, top: 10, width: 0, height: 0 };

            // Only allow "right" navigation from WaveAI
            if (direction !== NavigateDirection.Right) {
                const result: NavigationResult = { success: false };
                if (direction === NavigateDirection.Up) {
                    result.atTop = true;
                } else if (direction === NavigateDirection.Down) {
                    result.atBottom = true;
                } else if (direction === NavigateDirection.Left) {
                    result.atLeft = true;
                }
                return result;
            }
        } else {
            curNodePos = nodePositions.get(curNodeId);
            if (!curNodePos) {
                return { success: false };
            }
            nodePositions.delete(curNodeId);
        }
        const boundingRect = this.displayContainerRef?.current.getBoundingClientRect();
        if (!boundingRect) {
            return { success: false };
        }
        const maxX = boundingRect.left + boundingRect.width;
        const maxY = boundingRect.top + boundingRect.height;
        const moveAmount = 10;
        const curPoint = getCenter(curNodePos);

        function findNodeAtPoint(m: Map<string, Dimensions>, p: Point): string {
            for (const [blockId, dimension] of m.entries()) {
                if (
                    p.x >= dimension.left &&
                    p.x <= dimension.left + dimension.width &&
                    p.y >= dimension.top &&
                    p.y <= dimension.top + dimension.height
                ) {
                    return blockId;
                }
            }
            return null;
        }

        while (true) {
            curPoint.x += offset.x * moveAmount;
            curPoint.y += offset.y * moveAmount;
            if (curPoint.x < 0 || curPoint.x > maxX || curPoint.y < 0 || curPoint.y > maxY) {
                // Determine which boundary was hit
                const result: NavigationResult = { success: false };
                if (curPoint.x < 0) {
                    result.atLeft = true;
                }
                if (curPoint.x > maxX) {
                    result.atRight = true;
                }
                if (curPoint.y < 0) {
                    result.atTop = true;
                }
                if (curPoint.y > maxY) {
                    result.atBottom = true;
                }
                return result;
            }
            const nodeId = findNodeAtPoint(nodePositions, curPoint);
            if (nodeId != null) {
                this.focusNode(nodeId);
                return { success: true };
            }
        }
    }

    private findLeafNodeIdsInDirection(fromLeafNodeId: string, direction: NavigateDirection): string[] {
        const offset = navigateDirectionToOffset(direction);
        const nodePositions: Map<string, Dimensions> = new Map();
        const leafs = this.getter(this.leafs);
        const addlProps = this.getter(this.additionalProps);
        for (const leaf of leafs) {
            const pos = addlProps[leaf.id]?.rect;
            if (pos) {
                nodePositions.set(leaf.id, pos);
            }
        }

        const fromNodePos = nodePositions.get(fromLeafNodeId);
        if (!fromNodePos) {
            return [];
        }
        nodePositions.delete(fromLeafNodeId);

        // Container DOM may not be mounted yet when a PreviewModel is constructed during
        // layout — bail out like the other defensive paths instead of crashing.
        const containerEl = this.displayContainerRef?.current;
        if (!containerEl) {
            return [];
        }
        const boundingRect = containerEl.getBoundingClientRect();

        const maxX = boundingRect.left + boundingRect.width;
        const maxY = boundingRect.top + boundingRect.height;
        const moveAmount = 10;
        const curPoint = getCenter(fromNodePos);
        const hitNodeIds: string[] = [];
        const seenNodeIds = new Set<string>();

        function findNodeAtPoint(m: Map<string, Dimensions>, p: Point): string {
            for (const [nodeId, dimension] of m.entries()) {
                if (
                    p.x >= dimension.left &&
                    p.x <= dimension.left + dimension.width &&
                    p.y >= dimension.top &&
                    p.y <= dimension.top + dimension.height
                ) {
                    return nodeId;
                }
            }
            return null;
        }

        while (true) {
            curPoint.x += offset.x * moveAmount;
            curPoint.y += offset.y * moveAmount;
            if (curPoint.x < 0 || curPoint.x > maxX || curPoint.y < 0 || curPoint.y > maxY) {
                return hitNodeIds;
            }
            const nodeId = findNodeAtPoint(nodePositions, curPoint);
            if (nodeId != null && !seenNodeIds.has(nodeId)) {
                seenNodeIds.add(nodeId);
                hitNodeIds.push(nodeId);
            }
        }
    }

    findBlockIdsInDirection(fromBlockId: string, direction: NavigateDirection): string[] {
        const fromNode = this.getNodeByBlockId(fromBlockId);
        if (!fromNode) {
            return [];
        }
        const targetLeafNodeIds = this.findLeafNodeIdsInDirection(fromNode.id, direction);
        if (targetLeafNodeIds.length === 0) {
            return [];
        }
        return targetLeafNodeIds
            .flatMap((leafNodeId) => getLayoutDataBlockIds(findNode(this.treeState?.rootNode, leafNodeId)?.data))
            .filter((blockId): blockId is string => blockId != null);
    }

    findBlockIdInDirection(fromBlockId: string, direction: NavigateDirection): string {
        const targetBlockIds = this.findBlockIdsInDirection(fromBlockId, direction);
        return targetBlockIds[0] ?? null;
    }

    /**
     * Switch focus to a node using the given BlockNum
     * @param newBlockNum The BlockNum of the node to which focus should switch.
     * @see leafOrder - the indices in this array determine BlockNum
     */
    switchNodeFocusByBlockNum(newBlockNum: number) {
        const leafOrder = this.getter(this.leafOrder);
        const newLeafIdx = newBlockNum - 1;
        if (newLeafIdx < 0 || newLeafIdx >= leafOrder.length) {
            return;
        }
        const leaf = leafOrder[newLeafIdx];
        this.focusNode(leaf.nodeid);
    }

    /**
     * Set the layout to focus on the given node.
     * @param nodeId The id of the node that is being focused.
     */
    focusNode(nodeId: string) {
        if (this.focusedNodeId === nodeId) return;
        let layoutNode = findNode(this.treeState?.rootNode, nodeId);
        if (!layoutNode) {
            const ephemeralNode = this.getter(this.ephemeralNode);
            if (ephemeralNode?.id === nodeId) {
                layoutNode = ephemeralNode;
            } else {
                console.error("unable to focus node, cannot find it in tree", nodeId);
                return;
            }
        }
        const action: LayoutTreeFocusNodeAction = {
            type: LayoutTreeActionType.FocusNode,
            nodeId: nodeId,
        };

        this.treeReducer(action);
    }

    focusFirstNode() {
        const leafOrder = this.getter(this.leafOrder);
        if (leafOrder.length > 0) {
            this.focusNode(leafOrder[0].nodeid);
        }
    }

    getFirstBlockId(): string | undefined {
        const leafOrder = this.getter(this.leafOrder);
        if (leafOrder.length > 0) {
            return leafOrder[0].blockid;
        }
        return undefined;
    }

    private commitInlineTabMutation(focusedNodeId?: string) {
        if (focusedNodeId) {
            this.treeState.focusedNodeId = focusedNodeId;
            FocusManager.getInstance().requestNodeFocus();
        }
        this.updateTree();
        this.setter(this.localTreeStateAtom, { ...this.treeState });
        this.persistToBackend();
    }

    canInlineMinimizeBlock(blockId: string): boolean {
        return (
            findInlineTabMergeTarget(
                blockId,
                this.getter(this.leafOrder),
                this.getter(this.additionalProps),
                this.treeState
            ) != null
        );
    }

    addBlockToInlineTab(nodeId: string, blockId: string): boolean {
        const node = findNode(this.treeState.rootNode, nodeId);
        if (!node) {
            return false;
        }
        const currentBlockIds = getLayoutDataBlockIds(node.data);
        if (currentBlockIds.includes(blockId)) {
            return false;
        }
        node.data = {
            blockIds: [...currentBlockIds, blockId],
            activeBlockId: blockId,
            blockTabTitles: node.data?.blockTabTitles,
        };
        this.commitInlineTabMutation(node.id);
        return true;
    }

    /**
     * Remove a single block from an inline tab group node without removing the
     * other sibling blocks from the layout. Returns true when the block existed
     * in the group node.
     */
    removeBlockFromInlineTab(nodeId: string, blockId: string): boolean {
        const node = findNode(this.treeState.rootNode, nodeId);
        if (!node) {
            return false;
        }
        const blockIds = getLayoutDataBlockIds(node.data);
        if (blockIds.length <= 1 || !blockIds.includes(blockId)) {
            return false;
        }
        removeBlockIdFromInlineTabNode(node, blockId);
        this.commitInlineTabMutation(node.id);
        return true;
    }

    inlineMinimizeBlock(blockId: string): boolean {
        const mergeTarget = findInlineTabMergeTarget(
            blockId,
            this.getter(this.leafOrder),
            this.getter(this.additionalProps),
            this.treeState
        );
        if (!mergeTarget || mergeTarget.sourceNode.id === mergeTarget.targetNode.id) {
            return false;
        }
        mergeSourceNodeIntoTargetNode(mergeTarget.sourceNode, mergeTarget.targetNode, blockId);
        this.treeReducer(
            {
                type: LayoutTreeActionType.RemoveNodeFromLayout,
                nodeId: mergeTarget.sourceNode.id,
            } as LayoutTreeRemoveNodeFromLayoutAction,
            false
        );
        this.commitInlineTabMutation(mergeTarget.targetNode.id);
        return true;
    }

    private mergeInlineTabAction(action: LayoutTreeMergeInlineTabAction): boolean {
        const targetNode = findNode(this.treeState.rootNode, action.targetNodeId);
        const sourceNode = findNode(this.treeState.rootNode, action.sourceNodeId);
        if (!targetNode || !sourceNode || targetNode.id === sourceNode.id) {
            return false;
        }
        const sourceBlockIds = getLayoutDataBlockIds(sourceNode.data);
        if (sourceBlockIds.length !== 1) {
            return false;
        }
        mergeSourceNodeIntoTargetNode(sourceNode, targetNode, sourceBlockIds[0]);
        this.treeReducer(
            {
                type: LayoutTreeActionType.RemoveNodeFromLayout,
                nodeId: sourceNode.id,
            } as LayoutTreeRemoveNodeFromLayoutAction,
            false
        );
        this.treeState.focusedNodeId = targetNode.id;
        FocusManager.getInstance().requestNodeFocus();
        return true;
    }

    setPendingInlineTabMerge(targetNodeId: string, sourceNodeId: string): boolean {
        if (!targetNodeId || !sourceNodeId || targetNodeId === sourceNodeId) {
            return false;
        }
        const targetNode = findNode(this.treeState.rootNode, targetNodeId);
        const sourceNode = findNode(this.treeState.rootNode, sourceNodeId);
        if (!targetNode || !sourceNode || getLayoutDataBlockIds(sourceNode.data).length !== 1) {
            this.treeReducer({ type: LayoutTreeActionType.ClearPendingAction });
            return false;
        }
        this.treeReducer({
            type: LayoutTreeActionType.SetPendingAction,
            action: {
                type: LayoutTreeActionType.MergeInlineTab,
                targetNodeId,
                sourceNodeId,
            } as LayoutTreeMergeInlineTabAction,
        } as LayoutTreeSetPendingAction);
        return true;
    }

    setActiveInlineTabBlock(nodeId: string, blockId: string): boolean {
        const node = findNode(this.treeState.rootNode, nodeId);
        if (!node || !layoutDataContainsBlockId(node.data, blockId)) {
            return false;
        }
        node.data = {
            ...node.data,
            blockIds: getLayoutDataBlockIds(node.data),
            activeBlockId: blockId,
        };
        this.commitInlineTabMutation(node.id);
        return true;
    }

    setInlineTabTitle(nodeId: string, blockId: string, title: string): boolean {
        const node = findNode(this.treeState.rootNode, nodeId);
        if (!node || !layoutDataContainsBlockId(node.data, blockId)) {
            return false;
        }
        const nextTitles = { ...(node.data?.blockTabTitles ?? {}) };
        const trimmedTitle = title.trim();
        if (trimmedTitle) {
            nextTitles[blockId] = trimmedTitle;
        } else {
            delete nextTitles[blockId];
        }
        node.data = {
            ...node.data,
            blockIds: getLayoutDataBlockIds(node.data),
            activeBlockId: getLayoutDataActiveBlockId(node.data) ?? blockId,
            blockTabTitles: Object.keys(nextTitles).length > 0 ? nextTitles : undefined,
        };
        this.commitInlineTabMutation(node.id);
        return true;
    }

    reorderInlineTabBlock(nodeId: string, blockId: string, targetIndex: number): boolean {
        const node = findNode(this.treeState.rootNode, nodeId);
        if (!node || !reorderInlineTabNodeBlockIds(node, blockId, targetIndex)) {
            return false;
        }
        this.commitInlineTabMutation(node.id);
        return true;
    }

    setPendingInlineTabDrop(dragItem: InlineTabDragItem, targetNodeId: string, direction: DropDirection): boolean {
        const sourceNode = findNode(this.treeState.rootNode, dragItem.sourceNodeId);
        const targetNode = findNode(this.treeState.rootNode, targetNodeId);
        if (
            !sourceNode ||
            !targetNode ||
            getLayoutDataBlockIds(sourceNode.data).length <= 1 ||
            !layoutDataContainsBlockId(sourceNode.data, dragItem.blockId) ||
            (direction === DropDirection.Center && sourceNode.id === targetNode.id)
        ) {
            this.clearPendingInlineTabDrop();
            return false;
        }
        const previewNode = newLayoutNode(undefined, undefined, undefined, { blockId: dragItem.blockId });
        const previewAction = computeMoveNode(
            this.treeState,
            {
                type: LayoutTreeActionType.ComputeMove,
                nodeId: targetNodeId,
                nodeToMoveId: previewNode.id,
                direction,
            } as LayoutTreeComputeMoveNodeAction,
            previewNode
        );
        if (!previewAction) {
            this.clearPendingInlineTabDrop();
            return false;
        }
        this.setter(this.pendingInlineTabDrop, { ...dragItem, targetNodeId, direction });
        this.setter(this.pendingTreeAction.throttledValueAtom, previewAction);
        return true;
    }

    clearPendingInlineTabDrop() {
        this.setter(this.pendingInlineTabDrop, undefined);
        this.setter(this.pendingTreeAction.throttledValueAtom, undefined);
    }

    commitPendingInlineTabDrop(): boolean {
        const pendingDrop = this.getter(this.pendingInlineTabDrop);
        const previewAction = this.getter(this.pendingTreeAction.currentValueAtom);
        this.clearPendingInlineTabDrop();
        if (!pendingDrop || !previewAction) {
            return false;
        }
        const sourceNode = findNode(this.treeState.rootNode, pendingDrop.sourceNodeId);
        const targetNode = findNode(this.treeState.rootNode, pendingDrop.targetNodeId);
        if (
            !sourceNode ||
            !targetNode ||
            getLayoutDataBlockIds(sourceNode.data).length <= 1 ||
            !layoutDataContainsBlockId(sourceNode.data, pendingDrop.blockId)
        ) {
            return false;
        }
        if (pendingDrop.direction === DropDirection.Center) {
            if (!moveBlockBetweenInlineTabNodes(sourceNode, targetNode, pendingDrop.blockId)) {
                return false;
            }
            this.commitInlineTabMutation(targetNode.id);
            return true;
        }
        if (previewAction.type !== LayoutTreeActionType.Move) {
            return false;
        }
        removeBlockIdFromInlineTabNode(sourceNode, pendingDrop.blockId);
        this.treeReducer(previewAction as LayoutTreeMoveNodeAction, false);
        this.commitInlineTabMutation((previewAction as LayoutTreeMoveNodeAction).node.id);
        return true;
    }

    restoreInlineTabBlock(blockId: string): boolean {
        const node = this.getNodeByBlockId(blockId);
        if (!node || getLayoutDataBlockIds(node.data).length <= 1) {
            return false;
        }
        removeBlockIdFromInlineTabNode(node, blockId);
        // 拆出的块继承原组节点一半尺寸：DefaultNodeSize=10 会把新块挤成一条缝，
        // 无法点击/聚焦（焦点落到同组其他块）。对半分配是 tiling 布局的标准拆分语义。
        const splitSize = Math.max(1, Math.floor(node.size / 2));
        node.size = splitSize;
        const newNode = newLayoutNode(undefined, splitSize, undefined, { blockId });
        this.treeReducer(
            {
                type: LayoutTreeActionType.SplitHorizontal,
                targetNodeId: node.id,
                newNode,
                position: "after",
                focused: true,
            } as LayoutTreeSplitHorizontalAction,
            false
        );
        this.commitInlineTabMutation(newNode.id);
        return true;
    }

    cleanupInlineTabBlockIds(nodeId: string, validBlockIds: string[]): boolean {
        const node = findNode(this.treeState.rootNode, nodeId);
        if (!node) {
            return false;
        }
        const currentBlockIds = getLayoutDataBlockIds(node.data);
        if (currentBlockIds.length <= 1) {
            return false;
        }
        const validBlockIdSet = new Set(validBlockIds);
        const nextBlockIds = currentBlockIds.filter((blockId) => validBlockIdSet.has(blockId));
        if (nextBlockIds.length === currentBlockIds.length) {
            return false;
        }
        if (nextBlockIds.length === 0) {
            this.treeReducer(
                {
                    type: LayoutTreeActionType.RemoveNodeFromLayout,
                    nodeId: node.id,
                } as LayoutTreeRemoveNodeFromLayoutAction,
                false
            );
            this.commitInlineTabMutation();
            return true;
        }
        setInlineTabNodeBlockIds(node, nextBlockIds);
        this.commitInlineTabMutation(node.id);
        return true;
    }

    /**
     * Toggle magnification of a given node.
     * @param nodeId The id of the node that is being magnified.
     */
    magnifyNodeToggle(nodeId: string, setState = true) {
        const action: LayoutTreeMagnifyNodeToggleAction = {
            type: LayoutTreeActionType.MagnifyNodeToggle,
            nodeId: nodeId,
        };

        // Unset the last ephemeral node id to ensure the magnify animation sits on top of the layout.
        this.lastEphemeralNodeId = undefined;

        this.treeReducer(action, setState);
    }

    /**
     * Close a given node and update the tree state.
     * @param nodeId The id of the node that is being closed.
     */
    async closeBlock(blockId: string) {
        // Leafs lookup with tree fallback: getNodeByBlockId only sees `leafs`, which stay empty
        // until the tab's TileLayout mounts. For a non-mounted tab the lookup would miss and
        // closeBlock would silently no-op (node stays in rootnode → "closed block leaves an
        // empty pane"). Keeping leafs first preserves mounted-tab behavior, including ephemeral
        // nodes (they only ever exist in leafs, never in treeState.rootNode).
        const node = this.getNodeByBlockId(blockId) ?? this.findNodeByBlockIdInTree(blockId);
        if (!node) {
            return;
        }
        if (getLayoutDataBlockIds(node.data).length > 1) {
            removeBlockIdFromInlineTabNode(node, blockId);
            this.commitInlineTabMutation(node.id);
            await this.onNodeDelete?.({ blockId });
            return;
        }
        await this.closeNode(node.id);
    }

    // 复用 closeBlock 的副作用路径(controller/status 清理 + preview confirmClose), 不手动 splice
    async closeOtherInlineTabBlocks(nodeId: string, keepBlockId: string, skipBlockIds: Set<string> = new Set()): Promise<void> {
        const node = findNode(this.treeState.rootNode, nodeId);
        if (!node) return;
        const others = getLayoutDataBlockIds(node.data).filter((id) => id !== keepBlockId && !skipBlockIds.has(id));
        for (const id of others) {
            await this.closeBlock(id);
        }
    }

    // 关闭全部但保留锁定标签: 锁定的逐个跳过, 剩余锁定标签继续留在组内。
    async closeAllInlineTabBlocksExceptLocked(nodeId: string, lockedBlockIds: Set<string>): Promise<void> {
        if (lockedBlockIds.size === 0) {
            await this.closeAllInlineTabBlocks(nodeId);
            return;
        }
        const node = findNode(this.treeState.rootNode, nodeId);
        if (!node) return;
        const toClose = getLayoutDataBlockIds(node.data).filter((id) => !lockedBlockIds.has(id));
        for (const id of toClose) {
            await this.closeBlock(id);
        }
    }

    async closeAllInlineTabBlocks(nodeId: string): Promise<void> {
        await this.closeNode(nodeId);
    }

    async closeNode(nodeId: string) {
        const nodeToDelete = findNode(this.treeState.rootNode, nodeId);
        if (!nodeToDelete) {
            // TODO: clean up the ephemeral node handling
            // The ephemeral node is not in the tree, so we need to handle it separately.
            const ephemeralNode = this.getter(this.ephemeralNode);
            if (ephemeralNode?.id === nodeId) {
                const deleteOnClose = this.getter(this.ephemeralNodeDeleteOnClose);
                this.setter(this.ephemeralNode, undefined);
                this.setter(this.ephemeralNodeDeleteOnClose, true);
                this.treeState.focusedNodeId = undefined;
                this.updateTree(false);
                this.setter(this.localTreeStateAtom, { ...this.treeState });
                this.persistToBackend();
                if (deleteOnClose) {
                    await this.onNodeDelete?.(ephemeralNode.data);
                }
                return;
            }
            console.error("unable to close node, cannot find it in tree", nodeId);
            return;
        }
        if (nodeId === this.magnifiedNodeId) {
            this.magnifyNodeToggle(nodeId);
        }
        const deleteAction: LayoutTreeDeleteNodeAction = {
            type: LayoutTreeActionType.DeleteNode,
            nodeId: nodeId,
        };
        this.treeReducer(deleteAction);
        await this.onNodeDelete?.(nodeToDelete.data);
    }

    /**
     * Shorthand function for closing the focused node in a layout.
     */
    async closeFocusedNode() {
        const focusedNode = findNode(this.treeState.rootNode, this.focusedNodeId);
        const activeBlockId = getLayoutDataActiveBlockId(focusedNode?.data);
        if (activeBlockId) {
            await this.closeBlock(activeBlockId);
            return;
        }
        await this.closeNode(this.focusedNodeId);
    }

    newEphemeralNode(blockId: string, opts?: { deleteOnClose?: boolean }) {
        if (this.getter(this.ephemeralNode)) {
            this.closeNode(this.getter(this.ephemeralNode).id);
        }

        const ephemeralNode = newLayoutNode(undefined, undefined, undefined, { blockId });
        this.setter(this.ephemeralNode, ephemeralNode);
        this.setter(this.ephemeralNodeDeleteOnClose, opts?.deleteOnClose ?? true);

        const addlProps = this.getter(this.additionalProps);
        const leafs = this.getter(this.leafs);
        const boundingRect = this.getBoundingRect();
        const magnifiedNodeSizePct = this.getter(this.magnifiedNodeSizeAtom);
        this.updateEphemeralNodeProps(ephemeralNode, addlProps, leafs, magnifiedNodeSizePct, boundingRect);
        this.setter(this.additionalProps, addlProps);
        this.focusNode(ephemeralNode.id);
    }

    closeEphemeralNodeForBlock(blockId: string): boolean {
        const ephemeralNode = this.getter(this.ephemeralNode);
        if (ephemeralNode?.data?.blockId !== blockId) {
            return false;
        }
        this.setter(this.ephemeralNode, undefined);
        this.setter(this.ephemeralNodeDeleteOnClose, true);
        this.treeState.focusedNodeId = undefined;
        this.updateTree(false);
        this.setter(this.localTreeStateAtom, { ...this.treeState });
        return true;
    }

    addEphemeralNodeToLayout() {
        const ephemeralNode = this.getter(this.ephemeralNode);
        this.setter(this.ephemeralNode, undefined);
        this.setter(this.ephemeralNodeDeleteOnClose, true);
        if (this.magnifiedNodeId) {
            this.magnifyNodeToggle(this.magnifiedNodeId, false);
        }
        this.lastEphemeralNodeId = ephemeralNode.id;
        if (ephemeralNode) {
            const action: LayoutTreeInsertNodeAction = {
                type: LayoutTreeActionType.InsertNode,
                node: ephemeralNode,
                magnified: false,
                focused: false,
            };
            this.treeReducer(action);
        }
    }

    updateEphemeralNodeProps(
        node: LayoutNode,
        addlPropsMap: Record<string, LayoutNodeAdditionalProps>,
        leafs: LayoutNode[],
        magnifiedNodeSizePct: number,
        boundingRect: Dimensions
    ) {
        const ephemeralNodeSizePct = this.magnifiedNodeId
            ? magnifiedNodeSizePct * magnifiedNodeSizePct
            : magnifiedNodeSizePct;
        const ephemeralNodeMarginPct = (1 - ephemeralNodeSizePct) / 2;
        const transform = setTransform(
            {
                top: boundingRect.height * ephemeralNodeMarginPct,
                left: boundingRect.width * ephemeralNodeMarginPct,
                width: boundingRect.width * ephemeralNodeSizePct,
                height: boundingRect.height * ephemeralNodeSizePct,
            },
            true,
            true,
            "var(--zindex-layout-ephemeral-node)"
        );
        addlPropsMap[node.id] = { treeKey: "-1", transform };
        leafs.push(node);
    }

    /**
     * Callback that is invoked when a drag operation completes and the pending action should be committed.
     */
    onDrop() {
        if (this.getter(this.pendingTreeAction.currentValueAtom)) {
            this.treeReducer({
                type: LayoutTreeActionType.CommitPendingAction,
            });
        }
    }

    /**
     * Callback that is invoked when the TileLayout container is being resized.
     */
    onContainerResize = () => {
        this.updateTree();
        this.setter(this.isContainerResizing, true);
        this.stopContainerResizing();
    };

    /**
     * Deferred action to restore animations once the TileLayout container is no longer being resized.
     */
    stopContainerResizing = debounce(30, () => {
        this.setter(this.isContainerResizing, false);
    });

    /**
     * Callback to update pending node sizes when a resize handle is dragged.
     * @param resizeHandle The resize handle that is being dragged.
     * @param x The X coordinate of the pointer device, in CSS pixels.
     * @param y The Y coordinate of the pointer device, in CSS pixels.
     */
    onResizeMove(resizeHandle: ResizeHandleProps, x: number, y: number) {
        const parentIsRow = resizeHandle.flexDirection === FlexDirection.Row;

        // If the resize context is out of date, update it and save it for future events.
        if (this.resizeContext?.handleId !== resizeHandle.id) {
            const beforeNode = findNode(this.treeState.rootNode, resizeHandle.beforeNodeId);
            const afterNode = findNode(this.treeState.rootNode, resizeHandle.afterNodeId);

            const addlProps = this.getter(this.additionalProps);
            const pixelToSizeRatio = addlProps[resizeHandle.parentNodeId]?.pixelToSizeRatio;
            if (beforeNode && afterNode && pixelToSizeRatio) {
                this.resizeContext = {
                    handleId: resizeHandle.id,
                    displayContainerRect: this.displayContainerRef.current?.getBoundingClientRect(),
                    resizeHandleStartPx: resizeHandle.centerPx,
                    beforeNodeId: beforeNode.id,
                    afterNodeId: afterNode.id,
                    beforeNodeStartSize: beforeNode.size,
                    afterNodeStartSize: afterNode.size,
                    pixelToSizeRatio,
                };
            } else {
                console.error(
                    "Invalid resize handle, cannot get the additional properties for the nodes in the resize handle properties."
                );
                return;
            }
        }

        const clientPoint = parentIsRow
            ? x - this.resizeContext.displayContainerRect?.left
            : y - this.resizeContext.displayContainerRect?.top;
        const clientDiff = (this.resizeContext.resizeHandleStartPx - clientPoint) * this.resizeContext.pixelToSizeRatio;
        const minNodeSize = MinNodeSizePx * this.resizeContext.pixelToSizeRatio;
        const beforeNodeSize = this.resizeContext.beforeNodeStartSize - clientDiff;
        const afterNodeSize = this.resizeContext.afterNodeStartSize + clientDiff;

        // If either node will be too small after this resize, don't let it happen.
        if (beforeNodeSize < minNodeSize || afterNodeSize < minNodeSize) {
            return;
        }

        const resizeAction: LayoutTreeResizeNodeAction = {
            type: LayoutTreeActionType.ResizeNode,
            resizeOperations: [
                {
                    nodeId: this.resizeContext.beforeNodeId,
                    size: beforeNodeSize,
                },
                {
                    nodeId: this.resizeContext.afterNodeId,
                    size: afterNodeSize,
                },
            ],
        };
        const setPendingAction: LayoutTreeSetPendingAction = {
            type: LayoutTreeActionType.SetPendingAction,
            action: resizeAction,
        };

        this.treeReducer(setPendingAction);
        this.updateTree(false);
    }

    /**
     * Callback to end the current resize operation and commit its pending action.
     */
    onResizeEnd() {
        if (this.resizeContext) {
            this.resizeContext = undefined;
            this.treeReducer({ type: LayoutTreeActionType.CommitPendingAction });
        }
    }

    /**
     * Get the layout node matching the specified blockId.
     * @param blockId The blockId that the returned node should contain.
     * @returns The node containing the specified blockId, null if not found.
     */
    getNodeByBlockId(blockId: string): LayoutNode {
        for (const leaf of this.getter(this.leafs)) {
            if (layoutDataContainsBlockId(leaf.data, blockId)) {
                return leaf;
            }
        }
        return null;
    }

    /**
     * Find the leaf node containing the given blockId by walking treeState.rootNode directly.
     *
     * Why not `leafs` (getNodeByBlockId): `leafs` is only populated by updateTree(), which
     * early-returns unless the TileLayout display container is mounted (displayContainerRef.current).
     * For a non-mounted tab the leafs are always empty, so getNodeByBlockId returns null even
     * though the node exists in treeState.rootNode (hydrated from the persisted layout object when
     * the model was constructed). Layout node lookups for "is this block in some tab's layout"
     * must not depend on the tab being mounted — use this method for those.
     * @param blockId The blockId that the returned node should contain.
     * @returns The leaf node containing the specified blockId, null if not found.
     */
    findNodeByBlockIdInTree(blockId: string): LayoutNode {
        if (!blockId || this.treeState?.rootNode == null) return null;
        let found: LayoutNode = null;
        walkNodes(this.treeState.rootNode, (node) => {
            // Only leaf nodes can hold blocks; container nodes have children (inline tab
            // group nodes are leafs whose data carries multiple blockIds — covered by
            // layoutDataContainsBlockId).
            if (found != null || node.children?.length) return;
            if (layoutDataContainsBlockId(node.data, blockId)) found = node;
        });
        return found;
    }

    getBlockById(blockId: string): Block {
        if (!blockId) {
            return null;
        }
        return this.getter(WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", blockId)));
    }

    /**
     * Get a jotai atom containing the additional properties associated with a given node.
     * @param nodeId The ID of the node for which to retrieve the additional properties.
     * @returns An atom containing the additional properties associated with the given node.
     */
    getNodeAdditionalPropertiesAtom(nodeId: string): Atom<LayoutNodeAdditionalProps> {
        return atom((get) => {
            const addlProps = get(this.additionalProps);
            if (nodeId in addlProps) return addlProps[nodeId];
        });
    }

    /**
     * Get additional properties associated with a given node.
     * @param nodeId The ID of the node for which to retrieve the additional properties.
     * @returns The additional properties associated with the given node.
     */
    getNodeAdditionalPropertiesById(nodeId: string): LayoutNodeAdditionalProps {
        const addlProps = this.getter(this.additionalProps);
        if (nodeId in addlProps) return addlProps[nodeId];
    }

    /**
     * Get additional properties associated with a given node.
     * @param node The node for which to retrieve the additional properties.
     * @returns The additional properties associated with the given node.
     */
    getNodeAdditionalProperties(node: LayoutNode): LayoutNodeAdditionalProps {
        return this.getNodeAdditionalPropertiesById(node.id);
    }

    /**
     * Get the CSS transform associated with a given node.
     * @param nodeId The ID of the node for which to retrieve the CSS transform.
     * @returns The CSS transform associated with the given node.
     */
    getNodeTransformById(nodeId: string): CSSProperties {
        return this.getNodeAdditionalPropertiesById(nodeId)?.transform;
    }

    /**
     * Get the CSS transform associated with a given node.
     * @param node The node for which to retrieve the CSS transform.
     * @returns The CSS transform associated with the given node.
     */
    getNodeTransform(node: LayoutNode): CSSProperties {
        return this.getNodeTransformById(node.id);
    }

    /**
     * Get the computed dimensions in CSS pixels of a given node.
     * @param nodeId The ID of the node for which to retrieve the computed dimensions.
     * @returns The computed dimensions of the given node, in CSS pixels.
     */
    getNodeRectById(nodeId: string): Dimensions {
        return this.getNodeAdditionalPropertiesById(nodeId)?.rect;
    }

    /**
     * Get the computed dimensions in CSS pixels of a given node.
     * @param node The node for which to retrieve the computed dimensions.
     * @returns The computed dimensions of the given node, in CSS pixels.
     */
    getNodeRect(node: LayoutNode): Dimensions {
        return this.getNodeRectById(node.id);
    }
}

function getLeafOrder(
    leafs: LayoutNode[],
    additionalProps: Record<string, LayoutNodeAdditionalProps>
): LeafOrderEntry[] {
    return leafs
        .map((node) => ({ nodeid: node.id, blockid: getLayoutDataActiveBlockId(node.data) }) as LeafOrderEntry)
        .sort((a, b) => {
            const treeKeyA = additionalProps[a.nodeid]?.treeKey;
            const treeKeyB = additionalProps[b.nodeid]?.treeKey;
            if (!treeKeyA || !treeKeyB) return;
            return treeKeyA.localeCompare(treeKeyB);
        });
}
