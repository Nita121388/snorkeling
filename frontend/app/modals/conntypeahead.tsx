// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { computeConnColorNum } from "@/app/block/blockutil";
import { ConnUsageMap, loadConnUsage, recordConnUse, sortConnItemsByUsage } from "@/app/modals/conn-usage";
import { TypeAheadModal } from "@/app/modals/typeaheadmodal";
import { ConnectionsModel } from "@/app/store/connections-model";
import { ConnectionOperationTimeoutMs } from "@/app/store/connection-timeout";
import {
    atoms,
    createBlock,
    getConnStatusAtom,
    getLocalHostDisplayNameAtom,
    globalStore,
    WOS,
} from "@/app/store/global";
import { globalRefocusWithTimeout } from "@/app/store/keymodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { i18n } from "@/i18n/config";
import { NodeModel } from "@/layout/index";
import * as keyutil from "@/util/keyutil";
import * as util from "@/util/util";
import * as jotai from "jotai";
import * as React from "react";
import { useTranslation } from "react-i18next";

// newConnList -> connList => filteredList -> remoteItems -> sortedRemoteItems => remoteSuggestion
// filteredList -> createNew

function filterConnections(
    connList: Array<string>,
    connSelected: string,
    fullConfig: FullConfigType,
    filterOutNowsh: boolean
): Array<string> {
    const connectionsConfig = fullConfig.connections;
    return connList.filter((conn) => {
        const hidden = connectionsConfig?.[conn]?.["display:hidden"] ?? false;
        const wshEnabled = connectionsConfig?.[conn]?.["conn:wshenabled"] ?? true;
        return conn.includes(connSelected) && !hidden && (wshEnabled || !filterOutNowsh);
    });
}

function sortConnSuggestionItems(
    connSuggestions: Array<SuggestionConnectionItem>,
    fullConfig: FullConfigType,
    connUsage: ConnUsageMap = {}
): Array<SuggestionConnectionItem> {
    const connectionsConfig = fullConfig.connections;
    // 次数优先（常用机器上浮），display:order 退化为「同频次的显式优先级」。
    // 没有计数数据时等价于旧行为：只按 display:order 排。
    return sortConnItemsByUsage(connSuggestions, connUsage, (connName) =>
        Number(connectionsConfig?.[connName]?.["display:order"] ?? 0)
    );
}

function createRemoteSuggestionItems(
    filteredList: Array<string>,
    connection: string,
    connStatusMap: Map<string, ConnStatus>,
    sourcesMap: Map<string, string[]>
): Array<SuggestionConnectionItem> {
    return filteredList.map((connName) => {
        const connStatus = connStatusMap.get(connName);
        const connColorNum = computeConnColorNum(connStatus);
        const item: SuggestionConnectionItem = {
            status: "connected",
            icon: "arrow-right-arrow-left",
            iconColor:
                connStatus?.status == "connected" ? `var(--conn-icon-color-${connColorNum})` : "var(--grey-text-color)",
            value: connName,
            label: connName,
            // 一键复制的内容 = 可直接粘回连接框的连接名。
            copyText: connName,
            current: connName == connection,
            // 来源由后端 connlistdetail 提供；缺数据时不显示徽标（不造假信息）。
            sources: sourcesMap.get(connName),
        };
        return item;
    });
}

function createWslSuggestionItems(
    filteredList: Array<string>,
    connection: string,
    connStatusMap: Map<string, ConnStatus>
): Array<SuggestionConnectionItem> {
    return filteredList.map((connName) => {
        const connStatus = connStatusMap.get(`wsl://${connName}`);
        const connColorNum = computeConnColorNum(connStatus);
        const item: SuggestionConnectionItem = {
            status: "connected",
            icon: "arrow-right-arrow-left",
            iconColor:
                connStatus?.status == "connected" ? `var(--conn-icon-color-${connColorNum})` : "var(--grey-text-color)",
            value: "wsl://" + connName,
            label: "wsl://" + connName,
            copyText: "wsl://" + connName,
            current: "wsl://" + connName == connection,
        };
        return item;
    });
}

function createFilteredLocalSuggestionItem(
    localName: string,
    connection: string,
    connSelected: string
): Array<SuggestionConnectionItem> {
    if (localName.includes(connSelected)) {
        const localSuggestion: SuggestionConnectionItem = {
            status: "connected",
            icon: "laptop",
            iconColor: "var(--grey-text-color)",
            value: "",
            label: localName,
            current: util.isBlank(connection),
        };
        return [localSuggestion];
    }
    return [];
}

// 以下工厂函数 export 给单测直接调用（零行为改动，先例 MarkdownLinkEditor / SuggestionControlInner）。
export function getReconnectItem(
    connStatus: ConnStatus,
    connSelected: string,
    blockId: string,
    changeConnModalAtom: jotai.PrimitiveAtom<boolean>
): SuggestionConnectionItem | null {
    if (connSelected != "" || (connStatus.status != "disconnected" && connStatus.status != "error")) {
        return null;
    }
    const reconnectSuggestionItem: SuggestionConnectionItem = {
        status: "connected",
        icon: "arrow-right-arrow-left",
        iconColor: "var(--grey-text-color)",
        label: i18n.t("modals:connTypeahead.reconnect", { conn: connStatus.connection }),
        value: "",
        onSelect: async (_: string) => {
            globalStore.set(changeConnModalAtom, false);
            const prtn = RpcApi.ConnConnectCommand(
                TabRpcClient,
                { host: connStatus.connection, logblockid: blockId },
                { timeout: ConnectionOperationTimeoutMs }
            );
            prtn.catch((e) => console.log("error reconnecting", connStatus.connection, e));
        },
    };
    return reconnectSuggestionItem;
}

export function getLocalSuggestions(
    localName: string,
    connList: Array<string>,
    connection: string,
    connSelected: string,
    connStatusMap: Map<string, ConnStatus>,
    fullConfig: FullConfigType,
    filterOutNowsh: boolean,
    hasGitBash: boolean,
    connUsage: ConnUsageMap = {}
): SuggestionConnectionScope | null {
    const wslFiltered = filterConnections(connList, connSelected, fullConfig, filterOutNowsh);
    const wslSuggestionItems = createWslSuggestionItems(wslFiltered, connection, connStatusMap);
    const localSuggestionItem = createFilteredLocalSuggestionItem(localName, connection, connSelected);

    const gitBashItems: Array<SuggestionConnectionItem> = [];
    if (hasGitBash && "Git Bash".toLowerCase().includes(connSelected.toLowerCase())) {
        gitBashItems.push({
            status: "connected",
            icon: "laptop",
            iconColor: "var(--grey-text-color)",
            value: "local:gitbash",
            label: "Git Bash",
            copyText: "local:gitbash",
            current: connection === "local:gitbash",
        });
    }

    const combinedSuggestionItems = [...localSuggestionItem, ...gitBashItems, ...wslSuggestionItems];
    const sortedSuggestionItems = sortConnSuggestionItems(combinedSuggestionItems, fullConfig, connUsage);
    if (sortedSuggestionItems.length == 0) {
        return null;
    }
    const localSuggestions: SuggestionConnectionScope = {
        headerText: i18n.t("modals:connTypeahead.localHeader"),
        items: sortedSuggestionItems,
    };
    return localSuggestions;
}

export function getRemoteSuggestions(
    connList: Array<string>,
    connection: string,
    connSelected: string,
    connStatusMap: Map<string, ConnStatus>,
    fullConfig: FullConfigType,
    filterOutNowsh: boolean,
    sourcesMap: Map<string, string[]>,
    connUsage: ConnUsageMap = {}
): SuggestionConnectionScope | null {
    const filtered = filterConnections(connList, connSelected, fullConfig, filterOutNowsh);
    const suggestionItems = createRemoteSuggestionItems(filtered, connection, connStatusMap, sourcesMap);
    const sortedSuggestionItems = sortConnSuggestionItems(suggestionItems, fullConfig, connUsage);
    if (sortedSuggestionItems.length == 0) {
        return null;
    }
    const remoteSuggestions: SuggestionConnectionScope = {
        headerText: i18n.t("modals:connTypeahead.remoteHeader"),
        items: sortedSuggestionItems,
    };
    return remoteSuggestions;
}

export function getDisconnectItem(
    connection: string,
    connStatusMap: Map<string, ConnStatus>,
    changeConnModalAtom: jotai.PrimitiveAtom<boolean>
): SuggestionConnectionItem | null {
    if (util.isLocalConnName(connection)) {
        return null;
    }
    const connStatus = connStatusMap.get(connection);
    if (!connStatus || connStatus.status != "connected") {
        return null;
    }
    const disconnectSuggestionItem: SuggestionConnectionItem = {
        status: "connected",
        icon: "xmark",
        iconColor: "var(--grey-text-color)",
        label: i18n.t("modals:connTypeahead.disconnect", { conn: connStatus.connection }),
        value: "",
        onSelect: async (_: string) => {
            globalStore.set(changeConnModalAtom, false);
            const prtn = RpcApi.ConnDisconnectCommand(TabRpcClient, connection, { timeout: 60000 });
            prtn.catch((e) => console.log("error disconnecting", connStatus.connection, e));
        },
    };
    return disconnectSuggestionItem;
}

function getConnectionsEditItem(
    changeConnModalAtom: jotai.PrimitiveAtom<boolean>,
    connSelected: string
): SuggestionConnectionItem | null {
    if (connSelected != "") {
        return null;
    }
    const connectionsEditItem: SuggestionConnectionItem = {
        status: "disconnected",
        icon: "gear",
        iconColor: "var(--grey-text-color)",
        value: "Edit Connections",
        label: i18n.t("modals:connTypeahead.editConnections"),
        onSelect: () => {
            util.fireAndForget(async () => {
                globalStore.set(changeConnModalAtom, false);
                const blockDef: BlockDef = {
                    meta: {
                        view: "waveconfig",
                        file: "connections.json",
                    },
                };
                await createBlock(blockDef, false, true);
            });
        },
    };
    return connectionsEditItem;
}

export function getNewConnectionSuggestionItem(
    connSelected: string,
    localName: string,
    remoteConns: Array<string>,
    wslConns: Array<string>,
    changeConnection: (connName: string) => Promise<void>,
    changeConnModalAtom: jotai.PrimitiveAtom<boolean>
): SuggestionConnectionItem | null {
    const allCons = ["", localName, ...remoteConns, ...wslConns];
    if (allCons.includes(connSelected)) {
        // do not offer to create a new connection if one
        // with the exact name already exists
        return null;
    }
    const newConnectionSuggestion: SuggestionConnectionItem = {
        status: "connected",
        icon: "plus",
        iconColor: "var(--grey-text-color)",
        label: i18n.t("modals:connTypeahead.newConnection", { conn: connSelected }),
        value: "",
        onSelect: (_: string) => {
            changeConnection(connSelected);
            globalStore.set(changeConnModalAtom, false);
        },
    };
    return newConnectionSuggestion;
}

/**
 * 连接 typeahead 的键盘处理器上下文：抽出为纯工厂便于单测（行为与原内联闭包一致）。
 * 列表行 / 连接切换 / 弹窗关闭副作用全部经 ctx 注入。
 */
type TypeAheadKeyDownCtx = {
    selectionList: SuggestionConnectionItem[];
    rowIndex: number;
    setRowIndex: React.Dispatch<React.SetStateAction<number>>;
    changeConnModalAtom: jotai.PrimitiveAtom<boolean>;
    changeConnection: (connName: string) => Promise<void>;
    setConnSelected: (connSelected: string) => void;
};

function createTypeAheadKeyDownHandler(ctx: TypeAheadKeyDownCtx): (waveEvent: WaveKeyboardEvent) => boolean {
    const { selectionList, rowIndex, setRowIndex, changeConnModalAtom, changeConnection, setConnSelected } = ctx;
    return (waveEvent: WaveKeyboardEvent): boolean => {
        // IME 合成期守卫（同族第 15 个先例）：打拼音按 Enter 确认候选 / Esc 取消候选 /
        // ↑↓ 选词时不抢键——以前合成期 Enter 会把 block 直接切到高亮连接（SetMetaCommand
        // 落盘），合成期 Esc 关弹窗丢搜索词，↑↓ 吞掉输入法候选导航。第 25 轮 keyutil
        // 中心修复后 keydownWrapper 适配的 nativeEvent 已是真原生事件，React 路径判定生效。
        // 返回 false：keydownWrapper 不 preventDefault，候选确认不被吞。
        if (keyutil.isComposingEvent(waveEvent)) {
            return false;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Enter")) {
            const rowItem = selectionList[rowIndex];
            // 列表可能为空（搜不到任何项 / 骷髅阶段）：以前这里会 `"onSelect" in
            // undefined` 抛错，整个弹窗炸掉。
            if (rowItem == null) {
                return true;
            }
            if ("onSelect" in rowItem && rowItem.onSelect) {
                rowItem.onSelect(rowItem.value);
            } else {
                void changeConnection(rowItem.value);
                globalStore.set(changeConnModalAtom, false);
                globalRefocusWithTimeout(10);
            }
            setRowIndex(0);
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "Escape")) {
            globalStore.set(changeConnModalAtom, false);
            setConnSelected("");
            globalRefocusWithTimeout(10);
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "ArrowUp")) {
            setRowIndex((idx) => Math.max(idx - 1, 0));
            return true;
        }
        if (keyutil.checkKeyPressed(waveEvent, "ArrowDown")) {
            setRowIndex((idx) => Math.min(idx + 1, selectionList.length - 1));
            return true;
        }
        setRowIndex(0);
        return false;
    };
}

const ChangeConnectionBlockModal = React.memo(
    ({
        blockId,
        viewModel,
        blockRef,
        connBtnRef,
        changeConnModalAtom,
        nodeModel,
    }: {
        blockId: string;
        viewModel: ViewModel;
        blockRef: React.RefObject<HTMLDivElement>;
        connBtnRef: React.RefObject<HTMLDivElement>;
        changeConnModalAtom: jotai.PrimitiveAtom<boolean>;
        nodeModel: NodeModel;
    }) => {
        const { t } = useTranslation("modals");
        const [connSelected, setConnSelected] = React.useState("");
        const changeConnModalOpen = jotai.useAtomValue(changeConnModalAtom);
        const [blockData] = WOS.useWaveObjectValue<Block>(WOS.makeORef("block", blockId));
        const isNodeFocused = jotai.useAtomValue(nodeModel.isFocused);
        const connection = blockData?.meta?.connection;
        const connStatusAtom = getConnStatusAtom(connection);
        const connStatus = jotai.useAtomValue(connStatusAtom);
        const [connList, setConnList] = React.useState<Array<string>>([]);
        const [wslList, setWslList] = React.useState<Array<string>>([]);
        // connName -> sources, filled from connlistdetail. Kept as separate state (not folded into
        // connList) so a failure to load provenance degrades to "no badges" instead of an empty list.
        const [connSources, setConnSources] = React.useState<Map<string, string[]>>(() => new Map());
        const allConnStatus = jotai.useAtomValue(atoms.allConnStatus);
        const [rowIndex, setRowIndex] = React.useState(0);
        const connStatusMap = new Map<string, ConnStatus>();
        const fullConfig = jotai.useAtomValue(atoms.fullConfigAtom);
        const filterOutNowsh = util.useAtomValueSafe(viewModel.filterOutNowsh) ?? true;
        const hasGitBash = jotai.useAtomValue(ConnectionsModel.getInstance().hasGitBashAtom);
        const localName = jotai.useAtomValue(getLocalHostDisplayNameAtom());
        // 使用计数是纯前端偏好：开弹窗时重读一次（其他窗口/上次会话的计数要算进来）。
        const [connUsage, setConnUsage] = React.useState<ConnUsageMap>({});
        const [loading, setLoading] = React.useState(false);

        let maxActiveConnNum = 1;
        for (const conn of allConnStatus) {
            if (conn.activeconnnum > maxActiveConnNum) {
                maxActiveConnNum = conn.activeconnnum;
            }
            connStatusMap.set(conn.connection, conn);
        }
        React.useEffect(() => {
            if (!changeConnModalOpen) {
                setConnList([]);
                setLoading(false);
                return;
            }
            // 首帧 connList 是空的：先上骨架，避免面板「接成输入框」后再被数据撞开。
            setConnUsage(loadConnUsage());
            setLoading(true);
            const prtn = RpcApi.ConnListCommand(TabRpcClient, { timeout: 2000 });
            prtn.then((newConnList) => {
                setConnList(newConnList ?? []);
            }).catch((e) => console.log("unable to load conn list from backend. using blank list: ", e));
            // Provenance is best-effort: the list still works without it, it just loses badges.
            const pdetail = RpcApi.ConnListDetailCommand(TabRpcClient, { timeout: 2000 });
            pdetail
                .then((details) => {
                    const next = new Map<string, string[]>();
                    for (const detail of details ?? []) {
                        if (detail?.name != null && Array.isArray(detail.sources)) {
                            next.set(detail.name, detail.sources);
                        }
                    }
                    setConnSources(next);
                })
                .catch((e) => console.log("unable to load connection sources; badges will be omitted: ", e));
            const p2rtn = RpcApi.WslListCommand(TabRpcClient, { timeout: 2000 });
            p2rtn
                .then((newWslList) => {
                    console.log(newWslList);
                    setWslList(newWslList ?? []);
                })
                .catch((e) => {
                    // removing this log and failing silentyly since it will happen
                    // if a system isn't using the wsl. and would happen every time the
                    // typeahead was opened. good candidate for verbose log level.
                    //console.log("unable to load wsl list from backend. using blank list: ", e)
                });
            // 三个请求都 settle 才关骨架（失败也要关，否则骨架永驻）；
            // 用 allSettled 而不是 all，是因为来源递交失败只应该丢徒标，不应该卡住列表。
            Promise.allSettled([prtn, pdetail, p2rtn]).then(() => setLoading(false));
        }, [changeConnModalOpen]);

        const changeConnection = React.useCallback(
            async (connName: string) => {
                if (connName == "") {
                    connName = null;
                }
                if (connName == blockData?.meta?.connection) {
                    return;
                }
                const oldFile = blockData?.meta?.file ?? "";
                const newFile = oldFile == "" ? "" : "~";
                await RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("block", blockId),
                    meta: { connection: connName, file: newFile, "cmd:cwd": null },
                });

                try {
                    await RpcApi.ConnEnsureCommand(
                        TabRpcClient,
                        { connname: connName, logblockid: blockId },
                        { timeout: ConnectionOperationTimeoutMs }
                    );
                    // 只在真正连上之后计数：失败的重试不应该把连接顶上去排序。
                    if (connName != null) {
                        setConnUsage(recordConnUse(connName));
                    }
                } catch (e) {
                    console.log("error connecting", blockId, connName, e);
                }
            },
            [blockId, blockData]
        );

        const reconnectSuggestionItem = getReconnectItem(connStatus, connSelected, blockId, changeConnModalAtom);
        const localSuggestions = getLocalSuggestions(
            localName,
            wslList,
            connection,
            connSelected,
            connStatusMap,
            fullConfig,
            filterOutNowsh,
            hasGitBash,
            connUsage
        );
        const remoteSuggestions = getRemoteSuggestions(
            connList,
            connection,
            connSelected,
            connStatusMap,
            fullConfig,
            filterOutNowsh,
            connSources,
            connUsage
        );
        const connectionsEditItem = getConnectionsEditItem(changeConnModalAtom, connSelected);
        const disconnectItem = getDisconnectItem(connection, connStatusMap, changeConnModalAtom);
        const newConnectionSuggestionItem = getNewConnectionSuggestionItem(
            connSelected,
            localName,
            connList,
            wslList,
            changeConnection,
            changeConnModalAtom
        );

        const suggestions: Array<SuggestionsType> = [
            ...(reconnectSuggestionItem ? [reconnectSuggestionItem] : []),
            ...(localSuggestions ? [localSuggestions] : []),
            ...(remoteSuggestions ? [remoteSuggestions] : []),
            ...(disconnectItem ? [disconnectItem] : []),
            ...(connectionsEditItem ? [connectionsEditItem] : []),
            ...(newConnectionSuggestionItem ? [newConnectionSuggestionItem] : []),
        ];

        let selectionList: Array<SuggestionConnectionItem> = suggestions.flatMap((item) => {
            if ("items" in item) {
                return item.items;
            }
            return item;
        });

        // quick way to change icon color when highlighted
        selectionList = selectionList.map((item, index) => {
            if (index == rowIndex && item.iconColor == "var(--grey-text-color)") {
                item.iconColor = "var(--main-text-color)";
            }
            return item;
        });

        const handleTypeAheadKeyDown = createTypeAheadKeyDownHandler({
            selectionList,
            rowIndex,
            setRowIndex,
            changeConnModalAtom,
            changeConnection,
            setConnSelected,
        });
        React.useEffect(() => {
            // this is specifically for the case when the list shrinks due
            // to a search filter
            setRowIndex((idx) => Math.min(idx, selectionList.flat().length - 1));
        }, [selectionList, setRowIndex]);
        // this check was also moved to BlockFrame to prevent all the above code from running unnecessarily
        if (!changeConnModalOpen) {
            return null;
        }
        return (
            <TypeAheadModal
                blockRef={blockRef}
                anchorRef={connBtnRef}
                suggestions={suggestions}
                onSelect={(selected: string) => {
                    changeConnection(selected);
                    globalStore.set(changeConnModalAtom, false);
                    globalRefocusWithTimeout(10);
                }}
                selectIndex={rowIndex}
                autoFocus={isNodeFocused}
                onKeyDown={(e) => keyutil.keydownWrapper(handleTypeAheadKeyDown)(e)}
                onChange={(current: string) => setConnSelected(current)}
                value={connSelected}
                label={t("modals:connTypeahead.connectPlaceholder")}
                loading={loading}
                onClickBackdrop={() => globalStore.set(changeConnModalAtom, false)}
            />
        );
    }
);

// 纯函数导出给单测（行数据 / 排序是契约，不依赖 React 与 RPC）。
export {
    ChangeConnectionBlockModal,
    createFilteredLocalSuggestionItem,
    createRemoteSuggestionItems,
    createTypeAheadKeyDownHandler,
    createWslSuggestionItems,
    getConnectionsEditItem,
    sortConnSuggestionItems,
};
