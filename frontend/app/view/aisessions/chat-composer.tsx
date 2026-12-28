// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat composer — Paseo-style card: borderless auto-growing textarea inside a
// rounded floating card, bottom tool row (attach / model·thinking picker /
// round send), keybinding hints. Real pi slash commands (get_commands registry
// + GUI-mapped built-ins), image attachments, steering while streaming. Pure
// slash logic lives in chat-slash.ts (unit-tested).

import { i18n } from "@/i18n/config";
import { getApi } from "@/store/global";
import { RpcApi } from "@/store/wshclientapi";
import { TabRpcClient } from "@/store/wshrpcutil";
import { getWebServerEndpoint } from "@/util/endpoints";
import { cn, makeConnRoute } from "@/util/util";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
    MAX_ATTACHED_FILES,
    MAX_INLINE_FILE_BYTES,
    classifyFiles,
    formatFileSize,
    formatMessageWithAttachments,
    isLikelyTextFile,
    type PendingFileRef,
} from "./chat-attachments";
import {
    builtinCommandsFor,
    canChatWith,
    capabilitiesFor,
    isCommandAllowed,
    modelChipInteractive,
    showImageControl,
    showThinkingControl,
    startupModelOptions,
    useChatProviderCapabilities,
} from "./chat-capabilities";
import {
    clearDraft,
    isCursorOnFirstLine,
    loadDraft,
    loadPromptHistory,
    migrateDraftOnPromote,
    pushPromptHistory,
    recallHistoryNext,
    recallHistoryPrev,
    saveDraft,
    type HistoryRecallState,
} from "./chat-draft-store";
import { applyMentionReplacement, parseMentionQuery, rankMentionMatches } from "./chat-mention";
import {
    filterSlashItems,
    mergeLocalSkills,
    mergeSlashItems,
    parseSlashQuery,
    slashSourceLabel,
    type SlashItem,
} from "./chat-slash";
import { GitStatusBar } from "./git-status-bar";
import { MessageQueuePill } from "./message-queue-pill";
import type { QueuedMessage } from "./message-queue-store";
import { chatSourcesForAvailability, getChatSource, type AvailableChatSourceDef } from "./sources";
import { runChatCommand, type ChatRequestBody, type ChatStreamStatus } from "./use-chat-stream";

type PendingImage = {
    id: string;
    name: string;
    dataUrl: string;
    base64: string;
    mimeType: string;
};

let pendingImageSeq = 0;

// 输入框高度范围：MIN ≈ 原始单行高度（可拖回初始大小），MAX = 窗口高度的 70%
const COMPOSER_MIN_H = 36;
const composerMaxH = () => Math.max(COMPOSER_MIN_H, Math.round(window.innerHeight * 0.7));

function fileToPendingImage(file: File): Promise<PendingImage> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = typeof reader.result === "string" ? reader.result : "";
            const commaIdx = dataUrl.indexOf(",");
            if (!dataUrl.startsWith("data:") || commaIdx < 0) {
                reject(new Error("unexpected file data"));
                return;
            }
            pendingImageSeq += 1;
            resolve({
                id: `img-${Date.now()}-${pendingImageSeq}`,
                name: file.name,
                dataUrl,
                base64: dataUrl.slice(commaIdx + 1),
                mimeType: file.type || "image/png",
            });
        };
        reader.onerror = () => reject(reader.error ?? new Error("read failed"));
        reader.readAsDataURL(file);
    });
}

// File -> 真实绝对路径（Electron preload webUtils.getPathForFile）。
// 单测 / 非 Electron 环境（无 window.api）安全返回 ""；已废弃的 file.path 一律不用。
function resolveLocalPath(file: File): string {
    try {
        const api = getApi() as ElectronApi | undefined;
        const path = api?.getPathForFile?.(file);
        return typeof path === "string" ? path : "";
    } catch {
        return "";
    }
}

type AgentStateInfo = {
    sessionId?: string;
    thinkingLevel?: string;
    contextUsagePercent?: number;
    model?: { provider?: string; id?: string; name?: string } | null;
};

type PanelMode = null | "commands" | "mentions" | "agents" | "models" | "levels";

type ModelOption = { provider?: string; id?: string; name?: string };

// 模型列表 localStorage 兜底（stale-while-revalidate）：应用刚重启、后端缓存未热时，
// 面板先显示旧列表，后台请求回来后覆盖。key 按 source（agent）隔离。
const modelCacheLSKey = (source: string) => `aisessions.modelOptions.${source}`;

function loadCachedModels(source: string): ModelOption[] | null {
    try {
        const parsed = JSON.parse(window.localStorage.getItem(modelCacheLSKey(source)) ?? "null");
        return Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

function saveCachedModels(source: string, models: ModelOption[]) {
    try {
        window.localStorage.setItem(modelCacheLSKey(source), JSON.stringify(models));
    } catch {
        // localStorage 不可用（隐私模式等）时静默降级
    }
}

type ChatComposerProps = {
    source: string;
    sessionId: string;
    availableSources: ReadonlySet<string>;
    projectPath?: string;
    connection?: string;
    canChangeDirectory?: boolean;
    onChangeDirectory?: () => Promise<void>;
    provider?: string;
    model?: string;
    streamStatus: ChatStreamStatus;
    queuedCount?: number;
    queueHighCount?: number;
    queueActive?: QueuedMessage | null;
    queueItems?: QueuedMessage[];
    onSend: (body: ChatRequestBody) => void;
    onQueue: (body: ChatRequestBody) => void;
    onAbort: () => void;
    /** Steer now: inject this input into the running turn (pi-only, B3-C). */
    onSteer?: (body: ChatRequestBody) => void;
    onQueueCancel?: (id: string) => void;
    onQueuePromote?: (id: string) => void;
    onQueueReorder?: (id: string, targetIdx: number) => void;
    /** Edit a still-queued message's body (INBOX #29). */
    onQueueUpdate?: (id: string, body: ChatRequestBody) => void;
    onSourceChange?: (source: string) => void;
    contextUsagePercent?: number;
    usage?: { input?: number; output?: number; cost?: number; cr?: number; cw?: number };
    /**
     * B5-B 编辑并重发：把历史用户消息填回输入框（nonce 变化触发一次填充）。
     * 填充时退出历史浏览态并聚焦到末尾；不传时零行为。
     */
    prefill?: { text: string; nonce: number } | null;
};

function ChatComposerInner({
    source,
    sessionId,
    availableSources,
    projectPath,
    connection,
    canChangeDirectory,
    onChangeDirectory,
    provider,
    model,
    streamStatus,
    queuedCount = 0,
    queueHighCount = 0,
    queueActive = null,
    queueItems = [],
    onSend,
    onQueue,
    onAbort,
    onSteer,
    onQueueCancel,
    onQueuePromote,
    onQueueReorder,
    onQueueUpdate,
    onSourceChange,
    contextUsagePercent,
    usage,
    prefill,
}: ChatComposerProps) {
    const { t } = useTranslation("aisessions");
    const [input, setInput] = useState(() => loadDraft(window.localStorage, source, sessionId));
    const [images, setImages] = useState<PendingImage[]>([]);
    // W2：通用文件引用芯片（非图片附件，发送时拼进 <attached_files> 块）
    const [fileRefs, setFileRefs] = useState<PendingFileRef[]>([]);
    // W2：拖拽悬停高亮（dragDepthRef 防子元素 enter/leave 闪烁）
    const [dragOver, setDragOver] = useState(false);
    const dragDepthRef = useRef(0);
    // W2：@ 文件引用面板（跟随 textarea 光标）
    const [cursorPos, setCursorPos] = useState(0);
    const [mentionItems, setMentionItems] = useState<FileNameSearchMatch[]>([]);
    const [mentionSearching, setMentionSearching] = useState(false);
    const [dismissedMentionKey, setDismissedMentionKey] = useState<string | null>(null);
    const [dynamicCommands, setDynamicCommands] = useState<SlashItem[]>([]);
    // B3-C: 本地文件系统 Skills（project/global .agents/skills 扫描），与 agent
    // 能力位无关 —— 即使 !supportsSlashCommands 也能出现在 / 面板里。
    const [localSkills, setLocalSkills] = useState<SlashItem[]>([]);
    const [agentState, setAgentState] = useState<AgentStateInfo | null>(null);
    const [notice, setNotice] = useState("");
    const [panelMode, setPanelMode] = useState<PanelMode>(null);
    const [modelOptions, setModelOptions] = useState<ModelOption[]>([]);
    const [thinkingLevels, setThinkingLevels] = useState<string[]>([]);
    const [pickerQuery, setPickerQuery] = useState("");
    // P1 capability negotiation: the provider descriptor map gates every
    // control RPC (B3) — antigravity/codex/claude no longer receive pi-only
    // commands, and unsupported controls never render.
    const { providers: chatProviders, loaded: chatCapsLoaded } = useChatProviderCapabilities();
    const caps = capabilitiesFor(chatProviders, source);
    const cliMissing = !canChatWith(caps);
    // Pre-session model preset (agents with --model but no runtime switch).
    const [startupModel, setStartupModel] = useState<string | null>(null);
    // 联动：切换 agent（source）时，模型/思考深度缓存按 source 失效重拉
    useEffect(() => {
        setModelsLoadedFor(null);
        setLevelsLoadedFor(null);
    }, [source]);
    // 可拖拽调整的输入框最大高度，持久化到 localStorage
    const [maxH, setMaxH] = useState(() => {
        const saved = window.localStorage.getItem("aisessions.composerMaxH");
        const n = saved ? Number(saved) : NaN;
        return Number.isFinite(n) && n >= COMPOSER_MIN_H ? n : 190;
    });
    // 模型 / 思考级别的懒加载标记（避免每次开弹层都打 RPC）
    const [modelsLoadedFor, setModelsLoadedFor] = useState<string | null>(null);
    const [levelsLoadedFor, setLevelsLoadedFor] = useState<string | null>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const endpoint = `${getWebServerEndpoint()}/api/aisessions-chat`;
    const clientKeyRef = useRef(`gui-${crypto.randomUUID()}`);
    // W2：历史回溯（↑/↓）与草稿迁移的持久状态
    const historyStateRef = useRef<HistoryRecallState>({ index: -1, stashedDraft: "" });
    const historyListRef = useRef<string[]>([]);
    const pendingSelectionRef = useRef<number | null>(null);
    const prevSessionIdRef = useRef(sessionId);
    const draftFlushRef = useRef({ source, sessionId, input });
    draftFlushRef.current = { source, sessionId, input };

    // W2 草稿持久化：切会话恢复该会话草稿；新会话晋升（"" -> sessionId）时迁移
    // new.<source> 草稿而不覆盖用户正在输入的第 2 轮内容（composer 不卸载）。
    useEffect(() => {
        const prev = prevSessionIdRef.current;
        prevSessionIdRef.current = sessionId;
        if (prev === sessionId) return;
        if (prev === "" && sessionId !== "") {
            migrateDraftOnPromote(window.localStorage, source, sessionId);
            return; // 不回读：保留当前输入，防抖 saveDraft 会落到新键上
        }
        setInput(loadDraft(window.localStorage, source, sessionId));
        historyStateRef.current = { index: -1, stashedDraft: "" };
    }, [sessionId, source]);

    // 草稿防抖落盘（250ms）；卸载时补写一次，防丢最后一段输入
    useEffect(() => {
        const timer = window.setTimeout(() => {
            saveDraft(window.localStorage, source, sessionId, input);
        }, 250);
        return () => window.clearTimeout(timer);
    }, [input, source, sessionId]);
    useEffect(() => {
        return () => {
            const { source, sessionId, input } = draftFlushRef.current;
            saveDraft(window.localStorage, source, sessionId, input);
        };
    }, []);

    // B5-B prefill（编辑并重发）：nonce 变化时把文本填入输入框、退出历史浏览态并
    // 聚焦到末尾。同 nonce 的重渲染（对象引用变化）不重复填充，避免覆盖用户手动输入。
    const prefillNonceRef = useRef<number | null>(null);
    useEffect(() => {
        if (prefill == null) return;
        if (prefillNonceRef.current === prefill.nonce) return;
        prefillNonceRef.current = prefill.nonce;
        historyStateRef.current = { index: -1, stashedDraft: "" };
        setInput(prefill.text);
        setCursorPos(prefill.text.length);
        pendingSelectionRef.current = prefill.text.length;
        inputRef.current?.focus();
    }, [prefill]);

    const baseBody = useMemo(
        () => ({
            source,
            sessionId: sessionId || undefined, // empty => backend spawns a new session
            clientKey: sessionId ? undefined : clientKeyRef.current,
            projectPath: projectPath ?? undefined,
            provider: provider ?? undefined,
            // Startup model preset wins only while the session hasn't started
            // (passed through to the CLI --model flag by the backend).
            model: model ?? (sessionId ? undefined : (startupModel ?? undefined)),
        }),
        [source, sessionId, projectPath, provider, model, startupModel]
    );

    // Paseo-style auto-grow：内容超出当前高度才撑开（只增不缩），拖拽中跳过。
    // 拖高的空框保持高度，想变小就往下拖；避免空框被压回单行、打字时高框突然缩回。
    const draggingRef = useRef(false);
    useEffect(() => {
        const el = inputRef.current;
        if (!el || draggingRef.current) return;
        if (el.scrollHeight > el.clientHeight) {
            el.style.height = `${Math.min(el.scrollHeight, maxH)}px`;
        }
    }, [input, maxH]);

    // 卡片顶边整条可拖拽调高：向上拖变高、向下拖变矮（ponytail: 原生 mouse 事件，无依赖）
    const startResize = useCallback((down: React.MouseEvent) => {
        down.preventDefault();
        draggingRef.current = true;
        const startY = down.clientY;
        // 基准用真实渲染高度而非 maxH：空框单行 ~35px，若从 maxH 起算首帧会跳变
        const startHeight = Math.round(inputRef.current?.getBoundingClientRect().height ?? 35);
        const apply = (h: number) => {
            setMaxH(h);
            const el = inputRef.current;
            if (el) el.style.height = `${h}px`;
        };
        const onMove = (e: MouseEvent) => {
            const delta = startY - e.clientY; // up => taller
            apply(Math.min(Math.max(startHeight + delta, COMPOSER_MIN_H), composerMaxH()));
        };
        const onUp = () => {
            draggingRef.current = false;
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
            setMaxH((h) => {
                window.localStorage.setItem("aisessions.composerMaxH", String(h));
                return h;
            });
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
    }, []);

    const flashNotice = useCallback((text: string) => {
        setNotice(text);
        window.setTimeout(() => setNotice((current) => (current === text ? "" : current)), 2500);
    }, []);

    const runControl = useCallback(
        async (name: string, args?: Record<string, unknown>, okMsg?: string) => {
            const res = await runChatCommand(endpoint, { ...baseBody, command: { name, args } });
            if (!res.ok) {
                flashNotice(`✗ ${name}: ${res.error ?? "failed"}`);
                return false;
            }
            if (res.state) {
                setAgentState(res.state as AgentStateInfo);
            }
            if (okMsg) flashNotice(okMsg);
            return true;
        },
        [endpoint, baseBody, flashNotice]
    );

    // —— 真实斜杠命令：挂载后拉取 pi 的命令注册表（extension/prompt/skill）——
    // B3: capability-gated — get_commands / get_available_models are only
    // fetched for agents that advertise them, and never before the provider
    // descriptors have loaded (a pre-load fetch would hit antigravity with a
    // pi-only RPC).
    useEffect(() => {
        if (!chatCapsLoaded) return;
        let cancelled = false;
        if (isCommandAllowed(caps, "get_commands")) {
            void runChatCommand(endpoint, { ...baseBody, command: { name: "get_commands" } }).then((res) => {
                if (cancelled || !res.ok) return;
                // 命令请求同样会带上 session_state 快照：用它兜底填充默认模型/思考级别，
                // 让新会话在用户首次选择前就显示真实的默认值。
                if (res.state) {
                    setAgentState(res.state as AgentStateInfo);
                }
                if (!Array.isArray(res.data?.commands)) return;
                setDynamicCommands(
                    res.data.commands
                        .filter((c: any) => typeof c?.name === "string")
                        .map((c: any) => ({
                            name: c.name as string,
                            description: c.description as string | undefined,
                            source: c.source as string | undefined,
                        }))
                );
            });
        }
        if (isCommandAllowed(caps, "get_available_models")) {
            // 模型列表预取：配合后端进程缓存（热路径毫秒级、不 spawn pi），首次点击面板即秒开。
            void runChatCommand(endpoint, { ...baseBody, command: { name: "get_available_models" } }).then((res) => {
                if (cancelled || !res.ok || !Array.isArray(res.data?.models)) return;
                setModelOptions(res.data.models);
                setModelsLoadedFor(source);
                saveCachedModels(source, res.data.models);
            });
        }
        return () => {
            cancelled = true;
        };
    }, [endpoint, baseBody, source, chatCapsLoaded, caps]);

    // B3-C: 统一本地 / Skills —— get_local_skills 是纯本地文件扫描（后端在能力
    // 门控之前短路，无 subprocess、无会话依赖），因此对所有 source（包括
    // !supportsSlashCommands 的 antigravity）都在挂载/projectPath 变化时拉一次，
    // 与 get_commands 并发。按 source+projectPath 去重，避免 startupModel 等
    // baseBody 字段变化触发重复扫描；拉取失败静默降级（面板仅剩内置+动态命令）。
    const localSkillsKeyRef = useRef<string | null>(null);
    useEffect(() => {
        const key = `${source}|${projectPath ?? ""}`;
        if (localSkillsKeyRef.current === key) return;
        localSkillsKeyRef.current = key;
        void runChatCommand(endpoint, { ...baseBody, command: { name: "get_local_skills" } })
            .then((res) => {
                if (!res.ok || !Array.isArray(res.data?.commands)) return;
                setLocalSkills(
                    res.data.commands
                        .filter((c: any) => typeof c?.name === "string")
                        .map((c: any) => ({
                            name: c.name as string,
                            description: c.description as string | undefined,
                            source: c.source as string | undefined,
                        }))
                );
            })
            .catch(() => {
                // 本地 skills 拉取失败：/ 面板静默降级
            });
    }, [endpoint, baseBody, source, projectPath]);

    const chatSources = useMemo(() => chatSourcesForAvailability(availableSources), [availableSources]);
    const sourceAvailable = availableSources.has(source);
    const isRunning = streamStatus === "sending" || streamStatus === "streaming";
    // 停止后 SSE 直接断开，不会再来 turn_end；补发一个合成事件让主列表
    // 刷新正式数据并清掉实时流式块。
    const handleAbort = useCallback(() => {
        onAbort();
        inputRef.current?.focus();
    }, [onAbort]);
    const hasContent = input.trim().length > 0 || images.length > 0 || fileRefs.length > 0;
    // Streaming 状态下允许继续提交：走 steer 队列而不是杀掉在飞的 turn。
    const canSubmit =
        sourceAvailable &&
        !cliMissing &&
        hasContent &&
        (streamStatus === "idle" || streamStatus === "error" || isRunning);

    // 联动：切模型后按新模型刷新思考深度列表（不同模型支持的级别可能不同）
    const refreshThinkingLevels = useCallback(async () => {
        const res = await runChatCommand(endpoint, {
            ...baseBody,
            command: { name: "get_available_thinking_levels" },
        });
        if (res.ok) {
            setThinkingLevels(Array.isArray(res.data?.levels) ? res.data.levels.map(String) : []);
            setLevelsLoadedFor(source);
        }
    }, [endpoint, baseBody, source]);

    // 会话已开始：模型预选（--model）不可再用，只能展示。
    const sessionStarted = sessionId !== "" || agentState?.sessionId != null;
    const modelChipClickable = modelChipInteractive(caps, sessionStarted);

    const openPicker = useCallback(
        async (mode: "models" | "levels") => {
            if (mode === "levels" && !showThinkingControl(caps)) return;
            setPanelMode(mode);
            setPickerQuery("");
            // 静态模型预设（无动态注册表的 Agent）：直接展示，零 RPC。
            if (mode === "models" && caps.supportsSetModel !== true) {
                setModelOptions(
                    startupModelOptions(caps).map((m) => ({ provider: m.provider, id: m.id, name: m.name }))
                );
                setModelsLoadedFor(source);
                return;
            }
            // 懒加载：按 source（agent）缓存；切换 agent 后失效重拉
            if (mode === "models" && modelsLoadedFor === source) return;
            if (mode === "levels" && levelsLoadedFor === source) return;
            const cmd = mode === "models" ? "get_available_models" : "get_available_thinking_levels";
            if (mode === "models") {
                // 面板已开：先用 localStorage 旧列表占位（stale-while-revalidate），
                // 请求回来后覆盖；请求失败时旧列表仍在，不白屏。
                const cached = loadCachedModels(source);
                if (cached) setModelOptions(cached);
            }
            const res = await runChatCommand(endpoint, { ...baseBody, command: { name: cmd } });
            if (!res.ok) {
                flashNotice(`✗ ${cmd}: ${res.error ?? "failed"}`);
                setPanelMode(null);
                return;
            }
            if (mode === "models") {
                const models = Array.isArray(res.data?.models) ? res.data.models : [];
                setModelOptions(models);
                setModelsLoadedFor(source);
                saveCachedModels(source, models);
            } else {
                setThinkingLevels(Array.isArray(res.data?.levels) ? res.data.levels.map(String) : []);
                setLevelsLoadedFor(source);
            }
        },
        [endpoint, baseBody, source, modelsLoadedFor, levelsLoadedFor, flashNotice, caps]
    );

    // —— 面板数据：命令过滤 / 模型+思考深度合并选择器 ——
    const slashQuery = parseSlashQuery(input);
    // W2 @ 文件引用：仅行首/空白后的 @ 触发（邮箱不弹）；与 / 命令面板互斥，
    // 手动打开的 chip 面板（panelMode）优先级更高。
    const activeMention = useMemo(() => parseMentionQuery(input, cursorPos), [input, cursorPos]);
    const activeMentionKey = activeMention != null ? `${activeMention.start}:${activeMention.query}` : null;
    // Esc 只关一次：同一 @ token 期间保持关闭，token 变化（继续输入）后重新激活
    const mentionMode =
        panelMode == null && slashQuery == null && activeMention != null && activeMentionKey !== dismissedMentionKey;
    const mentionQueryText = activeMention?.query ?? "";
    const effectiveMode: PanelMode = panelMode ?? (slashQuery != null ? "commands" : mentionMode ? "mentions" : null);
    // @ 面板走远端文件名搜索：本机会话 conn:local，SSH 会话路由到对应连接
    const mentionRoute = useMemo(() => makeConnRoute(connection ?? ""), [connection]);
    // B3: built-ins render only what the agent supports (antigravity keeps
    // /model, loses /think and /compact). B3-C: 本地 Skills 在 dynamic 之后
    // 合入（dynamic 同名命令优先），再交给 builtin 头部拼接。
    const allCommands = useMemo(
        () => builtinCommandsFor(caps, mergeSlashItems(mergeLocalSkills(dynamicCommands, localSkills))),
        [dynamicCommands, localSkills, caps]
    );
    type PanelRow =
        | { kind: "command"; item: SlashItem }
        | { kind: "model"; item: ModelOption }
        | { kind: "level"; level: string }
        | { kind: "agent"; agent: AvailableChatSourceDef }
        | { kind: "mention"; item: FileNameSearchMatch };

    const panelRows: PanelRow[] = useMemo(() => {
        if (effectiveMode === "commands" && slashQuery != null) {
            return filterSlashItems(allCommands, slashQuery).map((item) => ({ kind: "command" as const, item }));
        }
        // @ 文件引用：按 query 排序（文件名命中优先）
        if (effectiveMode === "mentions") {
            return rankMentionMatches(mentionItems, mentionQueryText).map((item) => ({
                kind: "mention" as const,
                item,
            }));
        }
        // 模型搜索：按名称/id/provider 子串过滤；思考深度仅按级别名匹配
        const q = pickerQuery.trim().toLowerCase();
        if (effectiveMode === "models") {
            return (
                q
                    ? modelOptions.filter((m) =>
                          `${m.name || ""} ${m.id || ""} ${m.provider || ""}`.toLowerCase().includes(q)
                      )
                    : modelOptions
            ).map((item) => ({ kind: "model" as const, item }));
        }
        if (effectiveMode === "levels") {
            return (q ? thinkingLevels.filter((l) => l.toLowerCase().includes(q)) : thinkingLevels).map((level) => ({
                kind: "level" as const,
                level,
            }));
        }
        if (effectiveMode === "agents") {
            return chatSources
                .filter((a) => !q || a.label.toLowerCase().includes(q))
                .map((agent) => ({
                    kind: "agent" as const,
                    agent,
                }));
        }
        return [];
    }, [
        effectiveMode,
        slashQuery,
        allCommands,
        modelOptions,
        thinkingLevels,
        pickerQuery,
        chatSources,
        mentionItems,
        mentionQueryText,
    ]);

    const [cmdIndex, setCmdIndex] = useState(0);
    useEffect(() => {
        setCmdIndex(0);
    }, [panelMode, slashQuery, pickerQuery, modelOptions.length, thinkingLevels.length, mentionQueryText, mentionMode]);
    const moveIndex = useCallback(
        (delta: number) => {
            const count = panelRows.length;
            if (count === 0) return;
            setCmdIndex((current) => (current + delta + count) % count);
        },
        [panelRows.length]
    );

    // W2 @ 文件搜索：150ms 防抖 + 世代号（cancelled）防竞态；projectPath 为空
    // 时直接展示友好提示，不发无效 RPC。流式结果逐块追加。
    useEffect(() => {
        if (!mentionMode || !projectPath) {
            setMentionItems([]);
            setMentionSearching(false);
            return;
        }
        let cancelled = false;
        let stream: ReturnType<typeof RpcApi.RemoteFileNameSearchStreamCommand> | null = null;
        setMentionItems([]);
        setMentionSearching(true);
        const timer = window.setTimeout(() => {
            void (async () => {
                try {
                    stream = RpcApi.RemoteFileNameSearchStreamCommand(
                        TabRpcClient,
                        { path: projectPath, query: mentionQueryText, limit: 20 },
                        { route: mentionRoute, timeout: 30000 }
                    );
                    for await (const chunk of stream) {
                        if (cancelled) break;
                        if (chunk?.matches?.length) {
                            const matches = chunk.matches;
                            setMentionItems((prev) => [...prev, ...matches]);
                        }
                    }
                } catch {
                    if (!cancelled) setMentionItems([]);
                } finally {
                    if (!cancelled) setMentionSearching(false);
                }
            })();
        }, 150);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
            const pendingStream = stream;
            void (async () => {
                try {
                    await pendingStream?.return?.(undefined);
                } catch {
                    // 取消失败忽略
                }
            })();
        };
    }, [mentionMode, mentionQueryText, projectPath, mentionRoute]);

    const applyBuiltin = useCallback(
        (name: string) => {
            setInput("");
            if (name === "model" || name === "think") {
                void openPicker(name === "model" ? "models" : "levels");
            } else if (name === "compact") {
                void runControl("compact", undefined, t("aisessions:composer.compactRequested"));
            }
        },
        [openPicker, runControl, t]
    );

    // W2：选中 @ 候选：替换 @query 为 @relpath（反斜杠转正斜杠），
    // 补尾空格并把光标恢复到插入点之后（等 value 重渲染后落位）。
    const applyMentionSelection = useCallback(
        (item: FileNameSearchMatch) => {
            if (activeMention == null) return;
            const relPath = item.relpath ?? item.path;
            const { nextText, nextCursor } = applyMentionReplacement(input, activeMention, relPath);
            historyStateRef.current = { index: -1, stashedDraft: "" };
            setInput(nextText);
            setCursorPos(nextCursor);
            pendingSelectionRef.current = nextCursor;
            inputRef.current?.focus();
        },
        [activeMention, input]
    );

    const applyCommandRow = useCallback(
        (row: PanelRow | undefined) => {
            if (row == null) return;
            if (row.kind === "mention") {
                applyMentionSelection(row.item);
                return;
            }
            if (row.kind === "agent") {
                const { agent } = row;
                if (!agent.available) {
                    flashNotice(`✗ ${agent.label} not supported yet`);
                    setPanelMode(null);
                    inputRef.current?.focus();
                    return;
                }
                if (agent.id === source) {
                    flashNotice(`Current agent: ${agent.label}`);
                    setPanelMode(null);
                    inputRef.current?.focus();
                    return;
                }
                if (sessionId) {
                    // 会话创建时即绑定到某一 source，运行期切换 agent 不被后端支持。
                    // ponytail: 若日后支持跨 agent 迁移，这里改调 onSourceChange 并在
                    // session_state 刷新后重新拉取模型/思考级别即可。
                    flashNotice(
                        `This session is bound to ${getChatSource(source).label} — switching agents is not supported`
                    );
                    setPanelMode(null);
                    inputRef.current?.focus();
                    return;
                }
                onSourceChange?.(agent.id);
                flashNotice(`Selected ${agent.label} (new sessions will use this agent)`);
                setPanelMode(null);
                inputRef.current?.focus();
                return;
            }
            if (row.kind === "command") {
                const { item } = row;
                if (item.source === "gui") {
                    applyBuiltin(item.name);
                    return;
                }
                setInput(`/${item.name} `); // pi expands skills/templates/extension commands on send
                if (effectiveMode === "commands") {
                    setPanelMode(null);
                }
                inputRef.current?.focus();
                return;
            }
            if (row.kind === "model") {
                const { item } = row;
                if (caps.supportsSetModel === true && item.provider && item.id) {
                    void (async () => {
                        const changed = await runControl(
                            "set_model",
                            { provider: item.provider, modelId: item.id },
                            `Model switched: ${item.name || item.id}`
                        );
                        if (changed) await refreshThinkingLevels();
                    })();
                } else if (item.id != null) {
                    // Startup-model preset: carried to the CLI --model flag on
                    // the next send (no runtime switch RPC for this agent).
                    setStartupModel(item.id);
                    flashNotice(`${t("aisessions:composer.modelPreset")}: ${item.name || item.id}`);
                } else {
                    flashNotice("✗ Missing provider/id for this model");
                }
                setPanelMode(null);
                inputRef.current?.focus();
                return;
            }
            if (row.kind === "level") {
                void runControl("set_thinking_level", { level: row.level }, `Thinking level: ${row.level}`);
                setPanelMode(null);
                inputRef.current?.focus();
                return;
            }
        },
        [applyBuiltin, runControl, flashNotice, effectiveMode, applyMentionSelection]
    );
    // B3-C: 立即插话（Steer）：运行中的 turn 不排队，直接旁路注入。仅支持 steer
    // 的 agent（pi）且宿主提供了 onSteer 通道时可用；antigravity/codex/claude
    // 绝不渲染 Steer 按钮。
    const canSteer = isRunning && caps.supportsSteer === true && onSteer != null && hasContent;

    // B5-A: context usage >= 80% hint bar — only shown for agents supporting
    // slash commands (/compact), and never while a turn is running.
    const effectiveContextPct = contextUsagePercent ?? agentState?.contextUsagePercent ?? 0;
    const showCompactHint = effectiveContextPct >= 80 && caps.supportsSlashCommands === true && !isRunning;

    // 组装一次提交的请求体（发送 / 立即插话共用）
    const buildSubmitBody = useCallback((): ChatRequestBody => {
        const text = input.trim();
        return {
            ...baseBody,
            // W2：fileRefs 拼进 <attached_files> 块；无附件时原样返回文本（协议不变）
            message: formatMessageWithAttachments(text, fileRefs),
            images: images.length > 0 ? images.map((img) => ({ data: img.base64, mimeType: img.mimeType })) : undefined,
        };
    }, [baseBody, input, fileRefs, images]);

    const handleSubmit = useCallback(() => {
        if (!canSubmit) return;
        const text = input.trim();
        // 斜杠内置命令兜底拦截（面板打开时 Enter 已被 keydown 处理）
        if (slashQuery != null && text === `/${slashQuery}`) {
            const match = allCommands.find((cmd) => cmd.name.toLowerCase() === slashQuery.toLowerCase());
            if (match?.source === "gui") {
                applyBuiltin(match.name);
                return;
            }
        }
        const body = buildSubmitBody();
        setInput("");
        setImages([]);
        setFileRefs([]);
        clearDraft(window.localStorage, source, sessionId);
        if (text !== "") {
            pushPromptHistory(window.localStorage, sessionId, text);
        }
        historyStateRef.current = { index: -1, stashedDraft: "" };
        if (isRunning) {
            onQueue(body);
        } else {
            onSend(body);
        }
        inputRef.current?.focus();
    }, [
        canSubmit,
        input,
        slashQuery,
        allCommands,
        applyBuiltin,
        buildSubmitBody,
        isRunning,
        onSend,
        onQueue,
        source,
        sessionId,
    ]);

    // B3-C: 立即插话：请求体走 onSteer 旁路通道（不影响运行中的主 SSE 流），
    // 发出后与正常提交一样清空输入框/附件并记入历史。
    const handleSteer = useCallback(() => {
        if (!canSteer || onSteer == null) return;
        onSteer(buildSubmitBody());
        const text = input.trim();
        setInput("");
        setImages([]);
        setFileRefs([]);
        clearDraft(window.localStorage, source, sessionId);
        if (text !== "") {
            pushPromptHistory(window.localStorage, sessionId, text);
        }
        historyStateRef.current = { index: -1, stashedDraft: "" };
        inputRef.current?.focus();
    }, [canSteer, onSteer, buildSubmitBody, input, source, sessionId]);

    const handleKeyDown = useCallback(
        (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
            // IME 组合期间的 Enter 是确认拼音，不能触发选行/发送，否则会
            // 误选候选项或把半截拼音当消息发出去。
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            // Esc 只关 @ 浮层且保留已输入文本（不必等候选加载完）
            if (e.key === "Escape" && effectiveMode === "mentions") {
                e.preventDefault();
                setDismissedMentionKey(activeMentionKey);
                return;
            }
            // B5-A: 无弹层打开且正在生成时，Esc 中止当前 turn
            // （IME 组合已在函数入口统一拦下，不会误触）
            if (e.key === "Escape" && effectiveMode == null && isRunning) {
                e.preventDefault();
                handleAbort();
                return;
            }
            if (effectiveMode != null && panelRows.length > 0) {
                if (e.key === "ArrowDown") {
                    e.preventDefault();
                    moveIndex(1);
                    return;
                }
                if (e.key === "ArrowUp") {
                    e.preventDefault();
                    moveIndex(-1);
                    return;
                }
                if (e.key === "Tab" || e.key === "Enter") {
                    e.preventDefault();
                    applyCommandRow(panelRows[cmdIndex]);
                    return;
                }
                if (e.key === "Escape") {
                    e.preventDefault();
                    setPanelMode(null);
                    setInput("");
                    return;
                }
            }
            // W2 ↑/↓ 历史回溯：无弹层时，光标在首行且输入为空（或已在浏览态）才触发
            if (effectiveMode == null && e.key === "ArrowUp") {
                const el = e.currentTarget;
                const selStart = el.selectionStart ?? 0;
                const state = historyStateRef.current;
                const browsing = state.index >= 0;
                if (isCursorOnFirstLine(input, selStart) && (input === "" || browsing)) {
                    e.preventDefault();
                    const history = browsing
                        ? historyListRef.current
                        : loadPromptHistory(window.localStorage, sessionId);
                    historyListRef.current = history;
                    const result = recallHistoryPrev(history, state, input);
                    if (result != null) {
                        historyStateRef.current = result.state;
                        setInput(result.text);
                        setCursorPos(result.text.length);
                        pendingSelectionRef.current = result.text.length;
                    }
                }
                return;
            }
            if (effectiveMode == null && e.key === "ArrowDown" && historyStateRef.current.index >= 0) {
                e.preventDefault();
                const result = recallHistoryNext(historyListRef.current, historyStateRef.current);
                if (result != null) {
                    historyStateRef.current = result.state;
                    setInput(result.text);
                    setCursorPos(result.text.length);
                    pendingSelectionRef.current = result.text.length;
                }
                return;
            }
            // B3-C: Ctrl+Enter / Cmd+Enter = 立即插话（Steer）：无弹层且非 IME
            // 组合时，把当前输入旁路注入运行中的 turn（普通 Enter 仍是排队）。
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && canSteer && effectiveMode == null) {
                e.preventDefault();
                handleSteer();
                return;
            }
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
            }
        },
        [
            effectiveMode,
            panelRows,
            cmdIndex,
            moveIndex,
            applyCommandRow,
            handleSubmit,
            handleSteer,
            canSteer,
            handleAbort,
            activeMentionKey,
            input,
            sessionId,
        ]
    );

    // W2 通用附件：不再只收图片——所有 Agent 都可以选任意文件做引用芯片；
    // 图片仅在支持时进入预览（classifyFiles 按能力拒收并给出 warning）。
    const pickFiles = useCallback(
        async (fileList: FileList | File[] | null) => {
            if (fileList == null) return;
            const incoming = Array.from(fileList);
            if (incoming.length === 0) return;
            const isRemote = connection != null && connection !== "";
            let warnedRemote = false;
            // 真实路径必须走 getApi().getPathForFile（webUtils）；远程 SSH 会话读不到
            // 本机绝对路径，降级为无路径引用（小文本文件仍可内联）。
            const entries = incoming.map((file) => {
                let path = resolveLocalPath(file);
                if (isRemote && path !== "") {
                    path = "";
                    warnedRemote = true;
                }
                return { file, path };
            });
            const classifiable = entries.map(({ file, path }) => ({
                name: file.name,
                type: file.type,
                size: file.size,
                path,
            }));
            const classified = classifyFiles(classifiable, {
                supportsImages: showImageControl(caps),
                existingImageCount: images.length,
                existingFileCount: fileRefs.length,
            });
            const warnings = [...classified.warnings];
            if (warnedRemote) warnings.unshift(t("aisessions:composer.remotePathWarning"));
            if (warnings.length > 0) flashNotice(warnings.join(" · "));
            const newFileRefs: PendingFileRef[] = [];
            for (const ref of classified.fileRefs) {
                // 无真实路径且像文本的小文件：内联读入（二进制绝不调 text()）
                if ((ref.path == null || ref.path === "") && ref.size <= MAX_INLINE_FILE_BYTES) {
                    const src = entries.find((e) => e.file.name === ref.name && e.file.size === ref.size)?.file;
                    if (src != null && isLikelyTextFile(src)) {
                        try {
                            ref.inlineText = await src.text();
                        } catch {
                            // 读取失败：保留无路径引用，发送时只列文件名
                        }
                    }
                }
                newFileRefs.push(ref);
            }
            if (newFileRefs.length > 0) {
                setFileRefs((prev) => [...prev, ...newFileRefs].slice(0, MAX_ATTACHED_FILES));
            }
            if (classified.imageFiles.length > 0) {
                // classifyFiles 原样透传入参对象，用引用相等回溯到原始 File
                const imageSrcFiles = classified.imageFiles
                    .map((img) => entries[classifiable.findIndex((c) => c === img)]?.file)
                    .filter((f): f is File => f != null);
                try {
                    const pending = await Promise.all(imageSrcFiles.map(fileToPendingImage));
                    // ponytail: cap at 8 images per turn; raise if a use case appears
                    setImages((prev) => [...prev, ...pending].slice(0, 8));
                } catch {
                    flashNotice("✗ Failed to read image");
                }
            }
        },
        [flashNotice, caps, t, connection, images.length, fileRefs.length]
    );

    // 拖拽悬停高亮：dragDepthRef 计数防子元素 enter/leave 闪烁
    const hasDragFiles = (e: React.DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const handleDragEnter = useCallback((e: React.DragEvent) => {
        if (!hasDragFiles(e)) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setDragOver(true);
    }, []);
    const handleDragOver = useCallback((e: React.DragEvent) => {
        if (!hasDragFiles(e)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
        if (dragDepthRef.current === 0) dragDepthRef.current = 1;
        setDragOver(true);
    }, []);
    const handleDragLeave = useCallback((e: React.DragEvent) => {
        if (!hasDragFiles(e)) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragOver(false);
    }, []);
    const handleDrop = useCallback(
        (e: React.DragEvent) => {
            e.preventDefault();
            dragDepthRef.current = 0;
            setDragOver(false);
            const files = e.dataTransfer?.files;
            if (files == null || files.length === 0) return;
            void pickFiles(files);
        },
        [pickFiles]
    );

    // 粘贴附件：图片/文件统一走 classifyFiles 分流（不支持图片的 Agent 友好拒收）
    const handlePaste = useCallback(
        (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
            const files = Array.from(e.clipboardData?.files ?? []);
            if (files.length === 0) return;
            e.preventDefault();
            void pickFiles(files);
        },
        [pickFiles]
    );

    const removeImage = useCallback((id: string) => {
        setImages((prev) => prev.filter((img) => img.id !== id));
    }, []);

    const removeFileRef = useCallback((id: string) => {
        setFileRefs((prev) => prev.filter((ref) => ref.id !== id));
    }, []);

    // 手动编辑（含历史回溯外的任何输入）时退出历史浏览态
    const handleInputChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
        historyStateRef.current = { index: -1, stashedDraft: "" };
        setInput(e.target.value);
        setCursorPos(e.target.selectionStart ?? e.target.value.length);
    }, []);

    // 光标移动（无输入变化）也同步到 mention 解析
    const handleSelect = useCallback(() => {
        const el = inputRef.current;
        if (el) setCursorPos(el.selectionStart ?? 0);
    }, []);

    // @ 替换后光标落位（value 重渲染后设置选区）
    useEffect(() => {
        if (pendingSelectionRef.current == null) return;
        const el = inputRef.current;
        const pos = pendingSelectionRef.current;
        pendingSelectionRef.current = null;
        el?.setSelectionRange(pos, pos);
    }, [input]);

    const currentModelLabel =
        agentState?.model?.name ||
        agentState?.model?.id ||
        (startupModel ? (startupModelOptions(caps).find((m) => m.id === startupModel)?.name ?? startupModel) : "");
    // 拿到会话状态后就显示真实级别（包括 off，与校选择列表的 off 选项一致），
    // 未拿到状态时保持[思考]占位。
    const currentThinking = agentState?.thinkingLevel?.trim() ? agentState.thinkingLevel : "";
    // 面板打开与否只看面板模式：搜索无结果时保持弹窗（否则搜索框随弹窗卸载，
    // 焦点丢失、输入中断，看起来像“打字打到一半弹窗自己关了”）。空状态由
    // 面板内的 No match 提示承接。
    const panelOpen = effectiveMode != null;

    // 点击外部自动关闭面板（与 session-menu 同模式）：监听范围包住整张
    // composer 卡片（弹层 + 三个 chip 都在内），点到卡片外才收起。
    const panelRef = useRef<HTMLDivElement>(null);
    const cardRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!panelOpen) return;
        const handlePointer = (e: PointerEvent) => {
            if (panelRef.current != null && !panelRef.current.contains(e.target as Node)) {
                if (panelMode != null) {
                    setPanelMode(null);
                } else if (effectiveMode === "mentions") {
                    // 点击面板外：关掉 @ 浮层（保留已输入文本）
                    setDismissedMentionKey(activeMentionKey);
                }
            }
        };
        document.addEventListener("pointerdown", handlePointer, true);
        return () => document.removeEventListener("pointerdown", handlePointer, true);
    }, [panelOpen, panelMode, effectiveMode, activeMentionKey]);

    // 搜索框内键盘导航：与 textarea 面板导航同一套行选中逻辑。
    // isComposing 守卫：中文/日文 IME 组合期间按 Enter 是确认拼音，不是选行。
    const handlePickerSearchKeyDown = useCallback(
        (e: React.KeyboardEvent<HTMLInputElement>) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "ArrowDown") {
                e.preventDefault();
                moveIndex(1);
            } else if (e.key === "ArrowUp") {
                e.preventDefault();
                moveIndex(-1);
            } else if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                applyCommandRow(panelRows[cmdIndex]);
            } else if (e.key === "Escape") {
                e.preventDefault();
                setPanelMode(null);
                setPickerQuery("");
                inputRef.current?.focus();
            }
        },
        [moveIndex, applyCommandRow, panelRows, cmdIndex]
    );

    return (
        <div className="shrink-0 bg-block">
            <div className="w-full px-3 pb-2.5 pt-1">
                {notice ? (
                    <div className="pb-1 pt-0.5 text-[11px] text-secondary" role="status">
                        {notice}
                    </div>
                ) : null}
                {cliMissing ? (
                    <div
                        className="mb-1 flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] text-secondary"
                        role="alert"
                    >
                        <i className="fa-sharp fa-solid fa-triangle-exclamation text-[10px] text-warning" />
                        <span className="min-w-0 flex-1 truncate">
                            {t("aisessions:composer.cliUnavailable")}
                            {caps.unavailableHint ? ` · ${caps.unavailableHint}` : ""}
                        </span>
                    </div>
                ) : null}
                {queuedCount > 0 ? (
                    <MessageQueuePill
                        items={queueItems}
                        queuedCount={queuedCount}
                        highCount={queueHighCount}
                        active={queueActive}
                        onCancel={onQueueCancel ?? (() => {})}
                        onPromote={onQueuePromote ?? (() => {})}
                        onReorder={onQueueReorder ?? (() => {})}
                        onUpdate={onQueueUpdate}
                    />
                ) : null}
                <div
                    ref={cardRef}
                    className="relative"
                    data-testid="composer-card"
                    onDragEnter={handleDragEnter}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                >
                    {/* W2 拖拽悬停高亮：虚线遮罩 + 提示文案 */}
                    {dragOver ? (
                        <div
                            data-testid="drop-overlay"
                            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-[9px] border-2 border-dashed border-accent/70 bg-accent/10"
                        >
                            <span className="text-xs font-medium text-accent">
                                {t("aisessions:composer.dropFiles")}
                            </span>
                        </div>
                    ) : null}
                    {panelOpen ? (
                        <div
                            ref={panelRef}
                            className="absolute bottom-full left-0 z-40 mb-2 flex max-h-80 w-[22rem] flex-col overflow-hidden rounded-xl border border-border bg-modalbg py-1 shadow-2xl"
                        >
                            {effectiveMode === "commands" && slashQuery != null ? (
                                <div className="shrink-0 border-b border-border/50 px-3 py-1 text-[10px] uppercase tracking-wide text-secondary">
                                    {t("aisessions:composer.commandsHint")}
                                </div>
                            ) : null}
                            {effectiveMode === "mentions" ? (
                                <div className="shrink-0 border-b border-border/50 px-3 py-1 text-[10px] uppercase tracking-wide text-secondary">
                                    {t("aisessions:composer.mentionHint")}
                                </div>
                            ) : null}
                            {effectiveMode != null && effectiveMode !== "commands" && effectiveMode !== "mentions" ? (
                                <div className="shrink-0 border-b border-border/50 p-1.5">
                                    <input
                                        autoFocus
                                        type="text"
                                        value={pickerQuery}
                                        onChange={(e) => setPickerQuery(e.target.value)}
                                        onKeyDown={handlePickerSearchKeyDown}
                                        placeholder={
                                            effectiveMode === "models"
                                                ? t("aisessions:composer.searchModels")
                                                : effectiveMode === "levels"
                                                  ? t("aisessions:composer.searchLevels")
                                                  : t("aisessions:composer.searchAgents")
                                        }
                                        className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-primary outline-none placeholder:text-secondary/70 focus:border-secondary/50"
                                        aria-label={
                                            effectiveMode === "models"
                                                ? t("aisessions:composer.searchModelsAria")
                                                : effectiveMode === "levels"
                                                  ? t("aisessions:composer.searchLevelsAria")
                                                  : t("aisessions:composer.searchAgentsAria")
                                        }
                                    />
                                </div>
                            ) : null}
                            <div className="min-h-0 flex-1 overflow-y-auto">
                                {panelRows.map((row, idx) => {
                                    if (row.kind === "agent") {
                                        return (
                                            <button
                                                key={`agent-${row.agent.id}`}
                                                type="button"
                                                className={cn(
                                                    "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs",
                                                    row.agent.available
                                                        ? idx === cmdIndex
                                                            ? "bg-accent/10 text-primary"
                                                            : "text-secondary hover:bg-hover"
                                                        : "cursor-not-allowed text-secondary/40"
                                                )}
                                                onMouseEnter={() => setCmdIndex(idx)}
                                                onClick={() => applyCommandRow(row)}
                                            >
                                                <i className="fa-sharp fa-solid fa-robot shrink-0 text-[10px] text-accent" />
                                                <span className="flex-1">{row.agent.label}</span>
                                                {!row.agent.available ? (
                                                    <span className="shrink-0 text-[9px] opacity-60">
                                                        {t("aisessions:composer.notSupported")}
                                                    </span>
                                                ) : source === row.agent.id ? (
                                                    <span className="text-[9px] text-accent">
                                                        {t("aisessions:composer.current")}
                                                    </span>
                                                ) : null}
                                            </button>
                                        );
                                    }
                                    if (row.kind === "mention") {
                                        return (
                                            <button
                                                key={`mention-${row.item.path}`}
                                                type="button"
                                                className={cn(
                                                    "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs",
                                                    idx === cmdIndex
                                                        ? "bg-accent/10 text-primary"
                                                        : "text-secondary hover:bg-hover"
                                                )}
                                                onMouseEnter={() => setCmdIndex(idx)}
                                                onClick={() => applyCommandRow(row)}
                                            >
                                                <i
                                                    className={cn(
                                                        "fa-sharp fa-solid shrink-0 text-[10px] text-accent",
                                                        row.item.isdir ? "fa-folder" : "fa-file"
                                                    )}
                                                />
                                                <span className="min-w-0 flex-1 truncate font-mono">
                                                    {row.item.relpath ?? row.item.path}
                                                </span>
                                            </button>
                                        );
                                    }
                                    const prev = idx > 0 ? panelRows[idx - 1] : null;
                                    const showSection =
                                        effectiveMode != null &&
                                        effectiveMode !== "commands" &&
                                        row.kind !== "command" &&
                                        prev?.kind !== row.kind;
                                    if (row.kind === "command") {
                                        const badge = slashSourceLabel(row.item.source);
                                        return (
                                            <button
                                                key={`cmd-${row.item.name}`}
                                                type="button"
                                                className={cn(
                                                    "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs",
                                                    idx === cmdIndex
                                                        ? "bg-accent/10 text-primary"
                                                        : "text-secondary hover:bg-hover"
                                                )}
                                                onMouseEnter={() => setCmdIndex(idx)}
                                                onClick={() => applyCommandRow(row)}
                                            >
                                                <span className="shrink-0 font-mono font-medium text-accent">
                                                    /{row.item.name}
                                                </span>
                                                <span className="min-w-0 flex-1 truncate">{row.item.description}</span>
                                                {badge ? (
                                                    <span className="shrink-0 rounded border border-border px-1 text-[9px]">
                                                        {badge}
                                                    </span>
                                                ) : null}
                                            </button>
                                        );
                                    }
                                    if (row.kind === "model") {
                                        return (
                                            <div key={`model-${row.item.provider}-${row.item.id}`}>
                                                {showSection ? (
                                                    <div className="border-b border-border/50 px-3 pb-1 pt-1.5 text-[10px] uppercase tracking-wide text-secondary">
                                                        {t("aisessions:composer.model")}
                                                    </div>
                                                ) : null}
                                                <button
                                                    type="button"
                                                    className={cn(
                                                        "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs",
                                                        idx === cmdIndex
                                                            ? "bg-accent/10 text-primary"
                                                            : "text-secondary hover:bg-hover"
                                                    )}
                                                    onMouseEnter={() => setCmdIndex(idx)}
                                                    onClick={() => applyCommandRow(row)}
                                                >
                                                    <i className="fa-sharp fa-solid fa-microchip shrink-0 text-[10px] text-accent" />
                                                    <span className="min-w-0 flex-1 truncate">
                                                        {row.item.name || row.item.id}
                                                    </span>
                                                    <span className="shrink-0 text-[9px] opacity-70">
                                                        {row.item.provider}
                                                    </span>
                                                </button>
                                            </div>
                                        );
                                    }
                                    return (
                                        <div key={`level-${row.level}`}>
                                            {showSection ? (
                                                <div className="border-b border-border/50 px-3 pb-1 pt-1.5 text-[10px] uppercase tracking-wide text-secondary">
                                                    {t("aisessions:composer.thinkingDepth")}
                                                </div>
                                            ) : null}
                                            <button
                                                type="button"
                                                className={cn(
                                                    "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs",
                                                    idx === cmdIndex
                                                        ? "bg-accent/10 text-primary"
                                                        : "text-secondary hover:bg-hover"
                                                )}
                                                onMouseEnter={() => setCmdIndex(idx)}
                                                onClick={() => applyCommandRow(row)}
                                            >
                                                <i className="fa-sharp fa-solid fa-brain shrink-0 text-[10px] text-accent" />
                                                <span className="flex-1">{row.level}</span>
                                                {currentThinking === row.level ? (
                                                    <span className="text-[9px] text-accent">
                                                        {t("aisessions:composer.current")}
                                                    </span>
                                                ) : null}
                                            </button>
                                        </div>
                                    );
                                })}
                                {panelRows.length === 0 ? (
                                    <div className="px-3 py-3 text-center text-xs text-secondary">
                                        {effectiveMode === "mentions"
                                            ? !projectPath
                                                ? t("aisessions:composer.mentionNoProject")
                                                : mentionSearching
                                                  ? t("aisessions:composer.mentionSearching")
                                                  : t("aisessions:composer.mentionNoMatch")
                                            : effectiveMode === "models" && modelsLoadedFor !== source
                                              ? t("aisessions:composer.loadingModels")
                                              : effectiveMode === "levels" && levelsLoadedFor !== source
                                                ? t("aisessions:composer.loadingLevels")
                                                : effectiveMode != null &&
                                                    effectiveMode !== "commands" &&
                                                    pickerQuery.trim()
                                                  ? i18n.t("aisessions:composer.noMatch", { query: pickerQuery.trim() })
                                                  : t("aisessions:composer.noOptions")}
                                    </div>
                                ) : null}
                            </div>
                        </div>
                    ) : null}
                    {/* Paseo 卡片：圆角浮起容器，无边框输入区在卡内 */}
                    <div
                        className={cn(
                            "relative rounded-[9px] border bg-surface p-1.5 shadow-lg transition-colors",
                            panelOpen || input
                                ? "border-secondary/50"
                                : "border-border focus-within:border-secondary/50"
                        )}
                        onClick={(e) => {
                            // 点击卡片空白处聚焦输入框（按钮点击不触发）
                            if (e.target === e.currentTarget) inputRef.current?.focus();
                        }}
                    >
                        {/* 顶部隐形拖拽区：覆盖卡片上边缘整条宽度 */}
                        <div
                            role="separator"
                            aria-label={t("aisessions:composer.resizeInput")}
                            aria-orientation="horizontal"
                            className="absolute inset-x-0 -top-1.5 z-10 h-3 cursor-row-resize"
                            onMouseDown={startResize}
                        />
                        {/* B5-A: context usage >= 80% prompt bar (one-click compact) */}
                        {showCompactHint ? (
                            <div
                                data-testid="compact-hint"
                                role="status"
                                className="flex items-center gap-2 border-b border-warning/30 bg-warning/10 px-2 py-1 text-[11px] text-warning"
                            >
                                <i className="fa-sharp fa-solid fa-gauge-high shrink-0 text-[10px]" />
                                <span className="min-w-0 flex-1 truncate">
                                    {i18n.t("aisessions:composer.compactHint", {
                                        percent: Math.round(effectiveContextPct),
                                    })}
                                </span>
                                <button
                                    type="button"
                                    data-testid="compact-hint-button"
                                    className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-warning/40 px-1.5 py-0.5 text-[10px] font-medium text-warning transition-colors hover:bg-hover hover:text-primary"
                                    title={t("aisessions:composer.compactNow")}
                                    onClick={() => {
                                        void runControl(
                                            "compact",
                                            undefined,
                                            t("aisessions:composer.compactRequested")
                                        );
                                    }}
                                >
                                    <i className="fa-sharp fa-solid fa-compress text-[9px]" />
                                    {t("aisessions:composer.compactNow")}
                                </button>
                            </div>
                        ) : null}
                        {/* Attachment preview chips — 卡内顶部 */}
                        {images.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5 px-1.5 pb-1 pt-1">
                                {images.map((img) => (
                                    <div
                                        key={img.id}
                                        className="group relative h-14 w-14 overflow-hidden rounded-lg border border-border"
                                    >
                                        <img src={img.dataUrl} alt={img.name} className="h-full w-full object-cover" />
                                        <button
                                            type="button"
                                            aria-label={i18n.t("aisessions:composer.remove", { name: img.name })}
                                            onClick={() => removeImage(img.id)}
                                            className="absolute right-0 top-0 hidden h-4 w-4 items-center justify-center rounded-bl bg-error/80 text-[8px] text-white group-hover:flex"
                                        >
                                            ✕
                                        </button>
                                    </div>
                                ))}
                            </div>
                        ) : null}
                        {/* W2 待发文件引用芯片：图标 + 名称 + 大小 + 移除 */}
                        {fileRefs.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5 px-1.5 pb-1 pt-1">
                                {fileRefs.map((ref) => (
                                    <div
                                        key={ref.id}
                                        data-testid="file-ref-chip"
                                        className="flex max-w-64 items-center gap-1.5 rounded-lg border border-border bg-surface-strong px-2 py-1"
                                    >
                                        <i className="fa-sharp fa-solid fa-file-lines shrink-0 text-[10px] text-accent" />
                                        <span
                                            className="min-w-0 truncate text-xs text-primary"
                                            title={ref.path || ref.name}
                                        >
                                            {ref.name}
                                        </span>
                                        <span className="shrink-0 text-[10px] text-secondary">
                                            {formatFileSize(ref.size)}
                                        </span>
                                        <button
                                            type="button"
                                            aria-label={i18n.t("aisessions:composer.remove", { name: ref.name })}
                                            onClick={() => removeFileRef(ref.id)}
                                            className="shrink-0 cursor-pointer rounded px-0.5 text-[10px] text-secondary hover:text-error"
                                        >
                                            ✕
                                        </button>
                                    </div>
                                ))}
                            </div>
                        ) : null}
                        <GitStatusBar
                            projectPath={projectPath}
                            connection={connection}
                            canChangeDirectory={canChangeDirectory}
                            onChangeDirectory={onChangeDirectory}
                            isRunning={isRunning}
                            contextUsagePercent={contextUsagePercent ?? agentState?.contextUsagePercent}
                            usage={usage}
                        />
                        <textarea
                            ref={inputRef}
                            style={{ maxHeight: `${maxH}px` }}
                            className="block w-full resize-none border-none bg-transparent px-2.5 pb-1 pt-2 text-sm leading-relaxed text-primary outline-none placeholder:text-secondary/70 overflow-y-auto"
                            placeholder={
                                !sourceAvailable
                                    ? t("aisessions:composer.placeholderUnsupported")
                                    : cliMissing
                                      ? t("aisessions:composer.placeholderCliMissing")
                                      : isRunning
                                        ? t("aisessions:composer.placeholderQueue")
                                        : t("aisessions:composer.placeholderIdle")
                            }
                            value={input}
                            disabled={!sourceAvailable || cliMissing}
                            onChange={handleInputChange}
                            onSelect={handleSelect}
                            onKeyDown={handleKeyDown}
                            onPaste={handlePaste}
                            rows={1}
                        />
                        {/* 卡内底部工具行：➕ 附件 · 模型▾ · 发送 */}
                        <div className="flex items-center gap-1 px-0.5 pb-0.5 pt-1">
                            {/* W2：全 Agent 通用附件选择（不再限 image/*）；图片仅能力
                                支持时由 classifyFiles 接收，否则友好拒收 */}
                            <>
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    multiple
                                    className="hidden"
                                    onChange={(e) => {
                                        void pickFiles(e.target.files);
                                        e.target.value = ""; // allow re-picking the same file
                                    }}
                                />
                                <button
                                    type="button"
                                    className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-secondary hover:bg-hover hover:text-primary"
                                    title={t("aisessions:composer.attachFiles")}
                                    aria-label={t("aisessions:composer.attachFilesAria")}
                                    onClick={() => fileInputRef.current?.click()}
                                >
                                    <i className="fa-sharp fa-solid fa-plus text-[13px]" />
                                </button>
                            </>
                            <button
                                type="button"
                                className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs text-secondary hover:bg-hover hover:text-primary"
                                title={t("aisessions:composer.selectAgent")}
                                onClick={() => setPanelMode(panelMode === "agents" ? null : "agents")}
                            >
                                <i className="fa-sharp fa-solid fa-robot text-[11px]" />
                                <span className="max-w-24 truncate">{getChatSource(source).label}</span>
                                <i
                                    className={cn(
                                        "fa-sharp fa-solid fa-chevron-down text-[9px] transition-transform",
                                        panelMode === "agents" && "rotate-180"
                                    )}
                                />
                            </button>
                            <button
                                type="button"
                                className={cn(
                                    "flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs",
                                    modelChipClickable
                                        ? "cursor-pointer text-secondary hover:bg-hover hover:text-primary"
                                        : "cursor-default text-secondary/70"
                                )}
                                title={
                                    modelChipClickable
                                        ? t("aisessions:composer.switchModel")
                                        : t("aisessions:composer.modelLockedHint")
                                }
                                onClick={() => {
                                    if (!modelChipClickable) return;
                                    if (panelMode === "models") {
                                        setPanelMode(null);
                                    } else {
                                        void openPicker("models");
                                    }
                                }}
                            >
                                <i className="fa-sharp fa-solid fa-microchip text-[11px]" />
                                <span className="max-w-40 truncate">
                                    {currentModelLabel || t("aisessions:composer.selectModel")}
                                </span>
                                {modelChipClickable ? (
                                    <i
                                        className={cn(
                                            "fa-sharp fa-solid fa-chevron-down text-[9px] transition-transform",
                                            panelMode === "models" && "rotate-180"
                                        )}
                                    />
                                ) : null}
                            </button>
                            {showThinkingControl(caps) ? (
                                <button
                                    type="button"
                                    className={cn(
                                        "flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs hover:bg-hover",
                                        currentThinking && currentThinking !== "off"
                                            ? "text-accent"
                                            : "text-secondary hover:text-primary"
                                    )}
                                    title={t("aisessions:composer.thinkingLevel")}
                                    onClick={() => {
                                        if (panelMode === "levels") {
                                            setPanelMode(null);
                                        } else {
                                            void openPicker("levels");
                                        }
                                    }}
                                >
                                    <i className="fa-sharp fa-solid fa-brain text-[11px]" />
                                    <span>{currentThinking || t("aisessions:composer.thinking")}</span>
                                    <i
                                        className={cn(
                                            "fa-sharp fa-solid fa-chevron-down text-[9px] transition-transform",
                                            panelMode === "levels" && "rotate-180"
                                        )}
                                    />
                                </button>
                            ) : null}
                            {isRunning ? (
                                <>
                                    {/* B3-C: 立即插话（Steer）—— 运行中旁路注入当前输入，
                                        不打断在飞的 turn；仅支持 steer 的 agent 渲染 */}
                                    {canSteer ? (
                                        <button
                                            type="button"
                                            className="ml-auto flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border text-accent hover:bg-hover"
                                            title={t("aisessions:composer.steerHint")}
                                            aria-label={t("aisessions:composer.steer")}
                                            onClick={handleSteer}
                                        >
                                            <i className="fa-sharp fa-solid fa-bolt text-[12px]" />
                                        </button>
                                    ) : null}
                                    <button
                                        type="button"
                                        className={cn(
                                            "flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-action text-actiontext hover:bg-actionhover",
                                            !canSteer && "ml-auto"
                                        )}
                                        title={t("aisessions:composer.stop")}
                                        aria-label={t("aisessions:composer.stop")}
                                        onClick={handleAbort}
                                    >
                                        <i className="fa-sharp fa-solid fa-square text-[10px]" />
                                    </button>
                                </>
                            ) : (
                                <button
                                    type="button"
                                    className={cn(
                                        "ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all",
                                        canSubmit
                                            ? "cursor-pointer bg-action text-actiontext hover:bg-actionhover"
                                            : "cursor-default bg-surface-strong text-secondary"
                                    )}
                                    title={t("aisessions:composer.send")}
                                    aria-label={t("aisessions:composer.sendMessage")}
                                    disabled={!canSubmit}
                                    onClick={handleSubmit}
                                >
                                    <i className="fa-sharp fa-solid fa-arrow-up text-[13px]" />
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export const ChatComposer = memo(ChatComposerInner);
