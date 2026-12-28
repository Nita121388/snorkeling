import { atoms, getApi, getFocusedBlockId, globalStore } from "@/app/store/global";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { PreviewExplorerRootMetaKey, PreviewPathIsDirMetaKey } from "@/app/view/preview/preview-navigation";
import type { CcSwitchVendor } from "@/app/workspace/ccswitch-vendors";
import { isBlank } from "@/util/util";

const DefaultAgentCommand = "codex";
const DefaultAgentProfile = "codex";
const DefaultModelFlag = "--model";
const AgentAutoResumeMetaKey = "agent:autoresume";
const AgentProviderMetaKey = "agent:provider";
// Per-block cc-switch vendor binding. When present, this Claude Code block was launched against a specific
// cc-switch provider's env, not the global ~/.claude/settings.json env — supports per-block vendor isolation.
const AgentClaudeVendorIdMetaKey = "agent:claudevendorid";
const AgentClaudeVendorNameMetaKey = "agent:claudevendorname";
const AgentCodexVendorIdMetaKey = "agent:codexvendorid";
const AgentCodexVendorNameMetaKey = "agent:codexvendorname";
const AgentOpenCodeVendorIdMetaKey = "agent:opencodevendorid";
const AgentOpenCodeVendorNameMetaKey = "agent:opencodevendorname";
const AgentPiVendorIdMetaKey = "agent:pivendorid";
const AgentPiVendorNameMetaKey = "agent:pivendorname";
const AgentIsolationModeMetaKey = "agent:isolationmode";
const AgentRequestedModelMetaKey = "agent:requestedmodel";
const DefaultHomeLaunchTargetBlockId = "launch-target:home";
const DefaultHomeLaunchTargetCwd = "~";

export const DefaultAgentWidgetId = "defwidget@agent";
export const DefaultTerminalWidgetId = "defwidget@terminal";
export const DefaultFilesWidgetId = "defwidget@files";
// Right WidgetsBar entry for the hero stage popup (A3, see hero-launch.ts).
export const HeroWidgetId = "defwidget@hero";
export const AgentDefaultLaunchTargetMetaKey = "agent:defaultlaunchtarget";
export const TerminalDefaultLaunchTargetMetaKey = "term:defaultlaunchtarget";

export type AgentLaunchContext = {
    connection?: string | null;
    cwd?: string | null;
    inheritWorkspaceContext?: boolean;
};

type AgentContextMeta = Pick<MetaType, "connection" | "cmd:cwd">;

type AgentProfileConfig = {
    label?: string;
    cmd?: string;
    args?: string[];
    model?: string;
    modelflag?: string;
    env?: Record<string, string>;
    disabled?: boolean;
};

export type AgentProfileOption = {
    name: string;
    label: string;
    cmd: string;
    isDefault: boolean;
};

export type AgentProfileManagementOption = AgentProfileOption & {
    disabled: boolean;
};

export type AgentCommandResolver = (command: string, connection: string, cwd: string) => Promise<string>;

const BuiltinAgentProfiles: Record<string, AgentProfileConfig> = {
    antigravity: {
        cmd: "agy",
        modelflag: "--model",
    },
    codex: {
        cmd: "codex",
        modelflag: "--model",
    },
    claude: {
        cmd: "claude",
        modelflag: "--model",
    },
    gemini: {
        cmd: "gemini",
        modelflag: "--model",
    },
    opencode: {
        cmd: "opencode",
        modelflag: "--model",
    },
    pi: {
        cmd: "pi",
        modelflag: "--model",
    },
};

const BuiltinAgentProfileLabels: Record<string, string> = {
    antigravity: "Antigravity",
    codex: "Codex",
    claude: "Claude Code",
    gemini: "Gemini",
    opencode: "OpenCode",
    pi: "Pi",
};

// ── Agent plugin catalog（Pack P5，design §4.1/§4.3）──────────────────────
//
// AgentPluginListCommand 是插件身份/启动元数据/resume 模板的单一真理源（内置六家
// + 外部插件 + 信任状态）。启动器与 aisessions 的恢复命令优先读它；RPC 失败或
// 不可用时**静默回落**下面的编译期静态表（零回归红线），所以目录只是一个挂在
// 模块级的 best-effort 覆盖层：快照为空时一切行为与 P5 之前完全一致。

let agentPluginCatalogSnapshot: readonly AgentPluginInfo[] = [];
let agentPluginCatalogPromise: Promise<readonly AgentPluginInfo[]> | null = null;

function normalizeAgentPluginCatalog(
    plugins: readonly AgentPluginInfo[] | null | undefined
): AgentPluginInfo[] {
    const out: AgentPluginInfo[] = [];
    for (const plugin of plugins ?? []) {
        if (plugin == null || typeof plugin !== "object") continue;
        if (typeof plugin.id !== "string" || plugin.id.trim() === "") continue;
        out.push(plugin);
    }
    return out;
}

/** 当前目录快照（RPC 成功前为空数组）。 */
export function getAgentPluginCatalogSnapshot(): readonly AgentPluginInfo[] {
    return agentPluginCatalogSnapshot;
}

/** 直接替换快照：插件中心（settings 页）拿到新目录后同步启动器；测试里用来注入/复位。 */
export function setAgentPluginCatalogSnapshot(plugins: readonly AgentPluginInfo[] | null | undefined): void {
    agentPluginCatalogSnapshot = normalizeAgentPluginCatalog(plugins);
}

/** 复位目录缓存（单测专用；生产代码不要调）。 */
export function resetAgentPluginCatalogForTest(): void {
    agentPluginCatalogSnapshot = [];
    agentPluginCatalogPromise = null;
}

/**
 * 全新拉取合并插件目录并刷新快照。RPC 不可用时 reject（调用方决定：设置页呈错、
 * 启动器侧走 ensureAgentPluginCatalogLoaded 静默兜底）。
 */
export async function fetchAgentPluginCatalog(): Promise<readonly AgentPluginInfo[]> {
    const result = await RpcApi.AgentPluginListCommand(TabRpcClient, {});
    const plugins = normalizeAgentPluginCatalog(result?.plugins);
    agentPluginCatalogSnapshot = plugins;
    return plugins;
}

/**
 * 单飞尽力加载：绝不 reject——RPC 失败时保留原快照，静态表继续兜底。
 */
export function ensureAgentPluginCatalogLoaded(): Promise<readonly AgentPluginInfo[]> {
    if (agentPluginCatalogPromise == null) {
        agentPluginCatalogPromise = fetchAgentPluginCatalog().catch(() => agentPluginCatalogSnapshot);
    }
    return agentPluginCatalogPromise;
}

function findAgentPluginInCatalog(
    id: string,
    catalog: readonly AgentPluginInfo[]
): AgentPluginInfo | null {
    const key = (id ?? "").trim();
    if (key === "") return null;
    for (const plugin of catalog) {
        if (plugin.id.trim() === key) return plugin;
    }
    return null;
}

/** 从模块级快照按 id 查插件行（找不到返回 null）。 */
export function findAgentPluginById(id: string): AgentPluginInfo | null {
    return findAgentPluginInCatalog(id, agentPluginCatalogSnapshot);
}

/** 外部可信插件的启动规格。 */
export type AgentPluginLaunchSpec = {
    /** 主命令：identity.cliBinary；chat-only 插件为入口解释器（如 node）。 */
    cmd: string;
    /** launch.defaultArgs；chat-only 插件为钉死的绝对入口文件路径。 */
    args: string[];
    /** 预选模型 flag（launch.modelFlag），未声明为 undefined。 */
    modelFlag?: string;
};

/**
 * 解析一个插件的启动规格。
 *
 * 只对**已信任的外部插件**生效（design §4.1 先审后挂：untrusted / trust_stale /
 * disabled / 隔离(parseError) 的外部插件绝不进启动器，只在设置页可见）；内置插件
 * 返回 null——内置六家的启动命令仍由 BuiltinAgentProfiles 静态表 + settings
 * 覆盖链负责（manifest 只是它的镜像，静态路径带用户 profile 覆盖语义）。
 * 外部插件两条进启动器的路（design §4.3）：identity.cliBinary（launch 切片）或
 * chat entry + 钉死的 entryPath（chat-only sidecar，如 echo-acp）。
 */
export function agentPluginLaunchSpec(
    plugin: AgentPluginInfo | null | undefined
): AgentPluginLaunchSpec | null {
    if (plugin == null) return null;
    if (plugin.parseError != null && plugin.parseError !== "") return null;
    if (plugin.disabled === true) return null;
    if (plugin.origin === "builtin") return null;
    if (plugin.trustState !== "trusted") return null;
    const binary = (plugin.cliBinary ?? "").trim();
    const defaultArgs = Array.isArray(plugin.defaultArgs)
        ? plugin.defaultArgs.filter((arg): arg is string => typeof arg === "string" && arg.trim() !== "")
        : [];
    if (binary !== "") {
        const modelFlag = (plugin.modelFlag ?? "").trim();
        return modelFlag === "" ? { cmd: binary, args: defaultArgs } : { cmd: binary, args: defaultArgs, modelFlag };
    }
    // chat-only sidecar 插件：解释器（entry[0]，如 node）+ 钉死的绝对 entryPath。
    const entry = Array.isArray(plugin.chat?.entry) ? plugin.chat!.entry! : [];
    const interpreter = typeof entry[0] === "string" ? entry[0].trim() : "";
    const entryPath = (plugin.entryPath ?? "").trim();
    if (interpreter !== "" && entryPath !== "") {
        return { cmd: interpreter, args: [entryPath] };
    }
    return null;
}

function agentPluginLaunchSpecFor(profileName: string): AgentPluginLaunchSpec | null {
    return agentPluginLaunchSpec(findAgentPluginById(profileName));
}

type AgentLaunchSource = "terminal" | "files" | "agent" | "home";

export type AgentLaunchTarget = {
    blockId: string;
    connection: string | null;
    cwd: string | null;
    filePath?: string | null;
    source: AgentLaunchSource;
    isLocal: boolean;
    label: string;
    detail: string;
};

type CollectLaunchTargetsOptions = {
    localHomeDir?: string | null;
};

function sanitizeArgs(args: unknown): string[] {
    if (!Array.isArray(args)) {
        return [];
    }
    return args.filter((arg): arg is string => typeof arg === "string" && !isBlank(arg));
}

function sanitizeEnv(env: unknown): Record<string, string> {
    if (env == null || typeof env !== "object") {
        return {};
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(env)) {
        if (!isBlank(key) && typeof value === "string") {
            result[key] = value;
        }
    }
    return result;
}

function extractCommandBaseName(cmd: string): string {
    const trimmed = cmd.trim();
    if (trimmed.length === 0) {
        return "";
    }
    const slashNormalized = trimmed.replace(/\\/g, "/");
    const parts = slashNormalized.split("/");
    const lastPart = parts[parts.length - 1] ?? "";
    return lastPart.toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, "");
}

function isRemoteExecutionConnection(connection: unknown): boolean {
    const normalizedConnection = normalizeConnection(connection);
    return (
        normalizedConnection != null && normalizedConnection !== "local" && !normalizedConnection.startsWith("local:")
    );
}

function isWindowsShimCommand(cmd: string): boolean {
    const trimmed = cmd.trim();
    if (/^[a-z]:[\\/]/i.test(trimmed) || trimmed.startsWith("\\\\")) {
        return true;
    }
    return /\.(cmd|bat|ps1|exe)$/i.test(trimmed);
}

function resolveAgentCommandForContext(cmd: string, provider: string, contextMeta: AgentContextMeta): string {
    if (!isRemoteExecutionConnection(contextMeta.connection)) {
        return cmd;
    }
    if (!isWindowsShimCommand(cmd)) {
        return cmd;
    }
    return extractCommandBaseName(cmd) === provider ? provider : cmd;
}

function normalizeProfile(rawProfile: unknown): AgentProfileConfig | null {
    if (rawProfile == null || typeof rawProfile !== "object") {
        return null;
    }
    const profile = rawProfile as Record<string, unknown>;
    const normalized: AgentProfileConfig = {};

    if (typeof profile.label === "string" && !isBlank(profile.label)) {
        normalized.label = profile.label.trim();
    }
    if (typeof profile.cmd === "string" && !isBlank(profile.cmd)) {
        normalized.cmd = profile.cmd.trim();
    }
    const args = sanitizeArgs(profile.args);
    if (args.length > 0) {
        normalized.args = args;
    }
    if (typeof profile.model === "string" && !isBlank(profile.model)) {
        normalized.model = profile.model.trim();
    }
    if (typeof profile.modelflag === "string" && !isBlank(profile.modelflag)) {
        normalized.modelflag = profile.modelflag.trim();
    }
    const env = sanitizeEnv(profile.env);
    if (Object.keys(env).length > 0) {
        normalized.env = env;
    }
    if (profile.disabled === true) {
        normalized.disabled = true;
    }
    return normalized;
}

export function isAgentProfileDisabled(
    settings: SettingsType | null | undefined,
    profileName: string
): boolean {
    const normalizedName = profileName.trim().toLowerCase();
    if (!normalizedName) {
        return false;
    }
    const profiles = settings?.["agent:profiles"];
    if (profiles == null) {
        return false;
    }
    const direct = profiles[normalizedName] ?? profiles[profileName.trim()];
    if (direct != null) {
        return direct.disabled === true;
    }
    for (const [key, value] of Object.entries(profiles)) {
        if (key.trim().toLowerCase() === normalizedName) {
            return value?.disabled === true;
        }
    }
    return false;
}

export function buildAgentProfilesWithDisabled(
    existingProfiles: Record<string, AgentProfileConfigType> | null | undefined,
    profileName: string,
    disabled: boolean
): Record<string, AgentProfileConfigType> {
    const key = profileName.trim().toLowerCase();
    const next: Record<string, AgentProfileConfigType> = { ...(existingProfiles ?? {}) };
    if (!key) {
        return next;
    }
    const current = next[key];
    if (disabled) {
        next[key] = { ...(current ?? {}), disabled: true };
        return next;
    }
    if (current == null) {
        return next;
    }
    const { disabled: _removed, ...rest } = current;
    if (Object.keys(rest).length === 0) {
        delete next[key];
    } else {
        next[key] = rest;
    }
    return next;
}

function getConfiguredDefaultProfileName(settings?: SettingsType): string {
    if (isBlank(settings?.["agent:defaultprofile"])) {
        return DefaultAgentProfile;
    }
    return settings["agent:defaultprofile"]!.trim().toLowerCase();
}

function getBuiltinProfileConfig(profileName: string): AgentProfileConfig {
    const staticProfile = BuiltinAgentProfiles[profileName];
    if (staticProfile != null) {
        return staticProfile;
    }
    // P5 插件目录：非内置 profile（外部已信任插件）的启动命令来自插件声明；
    // 没有插件数据时保持原回退（DefaultAgentProfile）——RPC 不可用即静态兜底。
    const launchSpec = agentPluginLaunchSpecFor(profileName);
    if (launchSpec != null) {
        return { cmd: launchSpec.cmd, args: launchSpec.args, modelflag: launchSpec.modelFlag };
    }
    return BuiltinAgentProfiles[DefaultAgentProfile];
}

function getProfileConfig(settings?: SettingsType, profileName?: string): AgentProfileConfig {
    const selectedProfileName = isBlank(profileName) ? getConfiguredDefaultProfileName(settings) : profileName.trim();
    const builtInProfile = getBuiltinProfileConfig(selectedProfileName);
    const rawProfiles = settings?.["agent:profiles"];
    const rawSelected = rawProfiles?.[selectedProfileName];
    const selectedProfile = normalizeProfile(rawSelected);

    return {
        ...builtInProfile,
        ...selectedProfile,
        args: selectedProfile?.args ?? builtInProfile.args,
        env: selectedProfile?.env ?? builtInProfile.env,
    };
}

function getAgentProfileNames(settings?: SettingsType): string[] {
    const names = new Set(Object.keys(BuiltinAgentProfiles));
    const configuredProfiles = settings?.["agent:profiles"] ?? {};
    for (const name of Object.keys(configuredProfiles).sort()) {
        if (!isBlank(name)) {
            names.add(name.trim().toLowerCase());
        }
    }
    return Array.from(names);
}

function getAgentProfileCandidateConfig(
    settings: SettingsType | undefined,
    profileName: string
): AgentProfileConfig | null {
    const builtInProfile = BuiltinAgentProfiles[profileName];
    const rawProfile = settings?.["agent:profiles"]?.[profileName];
    const selectedProfile = normalizeProfile(rawProfile);
    if (builtInProfile == null && selectedProfile?.cmd == null) {
        return null;
    }
    return {
        ...builtInProfile,
        ...selectedProfile,
        args: selectedProfile?.args ?? builtInProfile?.args,
        env: selectedProfile?.env ?? builtInProfile?.env,
    };
}

export function getAgentProfileDetectionCommands(
    settings?: SettingsType,
    opts?: { includeDisabled?: boolean }
): Record<string, string> {
    const includeDisabled = opts?.includeDisabled === true;
    const commands: Record<string, string> = {};
    for (const profileName of getAgentProfileNames(settings)) {
        if (!includeDisabled && isAgentProfileDisabled(settings, profileName)) {
            continue;
        }
        const profile = getAgentProfileCandidateConfig(settings, profileName);
        if (!isBlank(profile?.cmd)) {
            commands[profileName] = profile!.cmd!.trim();
        }
    }
    return commands;
}

function makeDetectedAgentCommandSet(
    availableCommands?: Record<string, string | null | undefined>
): Set<string> | null {
    if (availableCommands == null) {
        return null;
    }
    const detectedCommands = new Set<string>();
    for (const [name, path] of Object.entries(availableCommands)) {
        if (isBlank(path)) {
            continue;
        }
        const normalizedName = name.trim().toLowerCase();
        const normalizedPath = path!.trim().toLowerCase();
        detectedCommands.add(normalizedName);
        detectedCommands.add(extractCommandBaseName(normalizedName));
        detectedCommands.add(normalizedPath);
        detectedCommands.add(extractCommandBaseName(normalizedPath));
    }
    return detectedCommands;
}

function isDetectedAgentProfile(profileName: string, cmd: string, detectedCommands: Set<string> | null): boolean {
    if (detectedCommands == null) {
        return true;
    }
    const normalizedName = profileName.trim().toLowerCase();
    const normalizedCmd = cmd.trim().toLowerCase();
    return (
        detectedCommands.has(normalizedName) ||
        detectedCommands.has(extractCommandBaseName(normalizedName)) ||
        detectedCommands.has(normalizedCmd) ||
        detectedCommands.has(extractCommandBaseName(normalizedCmd))
    );
}

export function getAgentProfileOptions(
    settings?: SettingsType,
    availableCommands?: Record<string, string | null | undefined>,
    pluginCatalog?: readonly AgentPluginInfo[]
): AgentProfileOption[] {
    // P5：目录优先用显式入参，其次模块级快照；并尽力触发一次单飞加载——RPC 失败
    // 静默回落静态表（零回归：快照为空时本函数输出与 P5 之前逐字一致）。
    const catalog = pluginCatalog ?? agentPluginCatalogSnapshot;
    void ensureAgentPluginCatalogLoaded();
    const catalogById = new Map(catalog.map((plugin) => [plugin.id.trim(), plugin] as const));
    const knownProfileNames = new Set(getAgentProfileNames(settings));
    const defaultProfileName = getConfiguredDefaultProfileName(settings);
    const detectedCommands = makeDetectedAgentCommandSet(availableCommands);
    const options: AgentProfileOption[] = [];
    for (const profileName of getAgentProfileNames(settings)) {
        if (isAgentProfileDisabled(settings, profileName)) {
            continue;
        }
        const profile = getAgentProfileCandidateConfig(settings, profileName);
        if (profile == null || isBlank(profile.cmd)) {
            continue;
        }
        if (!isDetectedAgentProfile(profileName, profile.cmd!, detectedCommands)) {
            continue;
        }
        // P5：内置插件元数据（label）优先于编译期静态 label；目录里没有时保持静态 label。
        const plugin = catalogById.get(profileName);
        const pluginLabel = (plugin?.label ?? "").trim();
        options.push({
            name: profileName,
            label: pluginLabel !== "" ? pluginLabel : (profile.label ?? BuiltinAgentProfileLabels[profileName] ?? profileName),
            cmd: profile.cmd!.trim(),
            isDefault: profileName === defaultProfileName,
        });
    }
    // P5：外部已信任插件追加进启动器（untrusted / trust_stale / 禁用 / 隔离的只在设置页出现）。
    // 外部条目不经过 FindCommand 探测过滤：信任门禁 + manifest 声明即准入（design §4.3）。
    for (const plugin of catalog) {
        const launchSpec = agentPluginLaunchSpec(plugin);
        if (launchSpec == null) continue;
        if (knownProfileNames.has(plugin.id.trim())) continue;
        const pluginLabel = (plugin.label ?? "").trim();
        options.push({
            name: plugin.id.trim(),
            label: pluginLabel !== "" ? pluginLabel : plugin.id.trim(),
            cmd: launchSpec.cmd,
            isDefault: false,
        });
    }
    return options;
}

export function getAllAgentProfileOptions(settings?: SettingsType): AgentProfileManagementOption[] {
    const defaultProfileName = getConfiguredDefaultProfileName(settings);
    const options: AgentProfileManagementOption[] = [];
    for (const profileName of getAgentProfileNames(settings)) {
        const profile = getAgentProfileCandidateConfig(settings, profileName);
        if (profile == null || isBlank(profile.cmd)) {
            continue;
        }
        options.push({
            name: profileName,
            label: profile.label ?? BuiltinAgentProfileLabels[profileName] ?? profileName,
            cmd: profile.cmd!.trim(),
            isDefault: profileName === defaultProfileName,
            disabled: isAgentProfileDisabled(settings, profileName),
        });
    }
    return options;
}

function resolveAgentProvider(settings?: SettingsType, cmd?: string, profileName?: string): string {
    // P5：外部已信任插件的 provider 就是插件 id——它的 cmd 可能是通用解释器
    // （chat-only 侧车的 node），不能拿命令基名当 provider。
    if (!isBlank(profileName)) {
        const plugin = findAgentPluginById(profileName!);
        if (plugin != null && agentPluginLaunchSpec(plugin) != null) {
            return plugin.id;
        }
    }
    if (!isBlank(cmd)) {
        const base = extractCommandBaseName(cmd!);
        return base === "agy" ? "antigravity" : base;
    }
    const defaultProfileName = isBlank(settings?.["agent:defaultprofile"])
        ? DefaultAgentProfile
        : settings?.["agent:defaultprofile"]?.trim().toLowerCase();
    if (!isBlank(defaultProfileName)) {
        return defaultProfileName! === "agy" ? "antigravity" : defaultProfileName!;
    }
    return DefaultAgentProfile;
}

export type ResolveWorkspaceAgentContextParams = {
    focusedBlock?: Block | null;
    tab?: Tab | null;
    getBlockById?: (blockId: string) => Block | null | undefined;
};

function normalizeConnection(rawConnection: unknown): string | null {
    if (typeof rawConnection !== "string" || isBlank(rawConnection)) {
        return null;
    }
    return rawConnection.trim();
}

/**
 * 块级「本地」判定：connection 为空 / "local"（含 `local:` 前缀）都是本机。
 * 只看 `connection == null` 是错的：块创建时会把本机写成规范值 "local"
 * （db 实测：preview/vcs 块带 connection="local"），旧判定把这些本地块当远端，
 * 顺着 isLocal 字段把 Overview「新建 Agent」弹窗的本地路径误标成远端（2026-11-21 真机事故）。
 */
function isLocalTargetConnection(connection: string | null): boolean {
    return connection == null || connection === "local" || connection.startsWith("local:");
}

function normalizePath(rawPath: unknown): string | null {
    if (typeof rawPath !== "string" || isBlank(rawPath)) {
        return null;
    }
    const trimmed = rawPath.trim();
    if (trimmed === "/") {
        return trimmed;
    }
    return trimmed.replace(/\/+$/, "");
}

function normalizeDedupPathSeparators(path: string): string {
    return path.replace(/\\/g, "/");
}

function normalizeLocalHomeDir(rawHomeDir: string | null | undefined): string | null {
    const normalizedHomeDir = normalizePath(rawHomeDir);
    if (normalizedHomeDir == null) {
        return null;
    }
    const dedupHomeDir = normalizeDedupPathSeparators(normalizedHomeDir);
    if (getTildePathSuffix(dedupHomeDir) != null) {
        return null;
    }
    return dedupHomeDir;
}

function getTildePathSuffix(path: string): string | null {
    if (path === "~") {
        return "";
    }
    if (path.startsWith("~/")) {
        return path.slice(2);
    }
    return null;
}

function inferLocalHomeDirsFromLaunchTargets(
    targets: AgentLaunchTarget[],
    explicitLocalHomeDir?: string | null
): string[] {
    const homeDirs = new Set<string>();
    const absolutePaths: string[] = [];
    const tildeSuffixes: string[] = [];
    const normalizedExplicitHomeDir = normalizeLocalHomeDir(explicitLocalHomeDir);
    if (normalizedExplicitHomeDir != null) {
        homeDirs.add(normalizedExplicitHomeDir);
    }

    for (const target of targets) {
        if (!target.isLocal) {
            continue;
        }
        for (const path of getLaunchTargetPathCandidates(target)) {
            const normalizedPath = normalizePath(path);
            if (normalizedPath == null) {
                continue;
            }
            const dedupPath = normalizeDedupPathSeparators(normalizedPath);
            const tildeSuffix = getTildePathSuffix(dedupPath);
            if (tildeSuffix != null) {
                tildeSuffixes.push(tildeSuffix);
                continue;
            }
            if (!dedupPath.startsWith("/") && !/^[A-Za-z]:\//.test(dedupPath)) {
                continue;
            }
            absolutePaths.push(dedupPath);
        }
    }

    for (const suffix of tildeSuffixes) {
        if (suffix === "") {
            continue;
        }
        const absoluteSuffix = `/${suffix}`;
        for (const absolutePath of absolutePaths) {
            if (!absolutePath.endsWith(absoluteSuffix)) {
                continue;
            }
            const homeDir = absolutePath.slice(0, absolutePath.length - absoluteSuffix.length);
            if (!isBlank(homeDir)) {
                homeDirs.add(homeDir);
            }
        }
    }

    return Array.from(homeDirs).sort((a, b) => b.length - a.length);
}

function normalizeLaunchPathForDedup(path: string | null | undefined, homeDirs: string[]): string {
    const normalizedPath = normalizePath(path);
    if (normalizedPath == null) {
        return "";
    }
    const dedupPath = normalizeDedupPathSeparators(normalizedPath);
    if (getTildePathSuffix(dedupPath) != null) {
        return dedupPath;
    }
    for (const homeDir of homeDirs) {
        if (dedupPath === homeDir) {
            return "~";
        }
        if (dedupPath.startsWith(`${homeDir}/`)) {
            return `~/${dedupPath.slice(homeDir.length + 1)}`;
        }
    }
    return dedupPath;
}

function getParentPath(path: string): string | null {
    const normalizedPath = normalizePath(path);
    if (normalizedPath == null || normalizedPath === "/") {
        return normalizedPath;
    }
    const lastSlashIdx = normalizedPath.lastIndexOf("/");
    if (lastSlashIdx <= 0) {
        return "/";
    }
    return normalizedPath.slice(0, lastSlashIdx);
}

function isLikelyFilePath(path: string, editMode: boolean): boolean {
    if (editMode) {
        return true;
    }
    const normalizedPath = normalizePath(path);
    if (normalizedPath == null || normalizedPath === "/") {
        return false;
    }
    const baseName = normalizedPath.slice(normalizedPath.lastIndexOf("/") + 1);
    return baseName.includes(".");
}

function resolvePreviewLaunchPath(filePath: string, editMode: boolean, pathIsDir?: boolean | null): string | null {
    const normalizedPath = normalizePath(filePath);
    if (normalizedPath == null) {
        return null;
    }
    if (pathIsDir === true) {
        return normalizedPath;
    }
    if (pathIsDir === false) {
        return getParentPath(normalizedPath);
    }
    if (isLikelyFilePath(normalizedPath, editMode)) {
        return getParentPath(normalizedPath);
    }
    return normalizedPath;
}

export function extractTerminalContextMeta(block: Block | null | undefined): AgentContextMeta | null {
    if (block?.meta?.view !== "term") {
        return null;
    }
    const meta: AgentContextMeta = {};
    const connection = block.meta?.connection;
    const cwd = block.meta?.["cmd:cwd"];

    if (typeof connection === "string" && !isBlank(connection)) {
        meta.connection = connection;
    }
    if (typeof cwd === "string" && !isBlank(cwd)) {
        meta["cmd:cwd"] = cwd;
    }
    if (meta.connection == null && meta["cmd:cwd"] == null) {
        return null;
    }
    return meta;
}

function makeTerminalLaunchTarget(blockId: string, block: Block): AgentLaunchTarget | null {
    if (block.meta?.view !== "term") {
        return null;
    }
    const connection = normalizeConnection(block.meta?.connection);
    const cwd = normalizePath(block.meta?.["cmd:cwd"]);
    const source = block.meta?.[AgentAutoResumeMetaKey] === true ? "agent" : "terminal";
    const isLocal = isLocalTargetConnection(connection);
    const label = isLocal ? "local" : connection!;
    const detail = cwd ?? "";
    return {
        blockId,
        connection,
        cwd,
        filePath: null,
        source,
        isLocal,
        label,
        detail,
    };
}

function makePreviewLaunchTarget(blockId: string, block: Block): AgentLaunchTarget | null {
    if (block.meta?.view !== "preview") {
        return null;
    }
    const connection = normalizeConnection(block.meta?.connection);
    const metaFilePath = normalizePath(block.meta?.file);
    const explorerRootPath = normalizePath((block.meta as Record<string, unknown>)?.[PreviewExplorerRootMetaKey]);
    const filePath = explorerRootPath ?? metaFilePath;
    const launchPath = filePath;
    const pathIsDir = (block.meta as Record<string, unknown>)?.[PreviewPathIsDirMetaKey];
    const launchPathIsDir = explorerRootPath != null ? true : typeof pathIsDir === "boolean" ? pathIsDir : null;
    const cwd =
        launchPath == null ? null : resolvePreviewLaunchPath(launchPath, block.meta?.edit === true, launchPathIsDir);
    if (connection == null && cwd == null && filePath == null) {
        return null;
    }
    const isLocal = isLocalTargetConnection(connection);
    const label = isLocal ? "local" : connection!;
    const locationDetail =
        filePath != null && cwd != null && filePath !== cwd ? `${filePath} -> ${cwd}` : (cwd ?? filePath);
    const detail = locationDetail ?? "";
    return {
        blockId,
        connection,
        cwd,
        filePath,
        source: "files",
        isLocal,
        label,
        detail,
    };
}

function makeDefaultHomeLaunchTarget(): AgentLaunchTarget {
    return {
        blockId: DefaultHomeLaunchTargetBlockId,
        connection: null,
        cwd: DefaultHomeLaunchTargetCwd,
        filePath: null,
        source: "home",
        isLocal: true,
        label: "local",
        detail: DefaultHomeLaunchTargetCwd,
    };
}

function getLaunchTargetPathCandidates(target: AgentLaunchTarget): string[] {
    const uniquePaths = new Set<string>();
    const addPath = (path: string | null | undefined) => {
        const normalizedPath = normalizePath(path);
        if (normalizedPath != null) {
            uniquePaths.add(normalizedPath);
        }
    };

    addPath(target.cwd);
    if (target.source === "files") {
        addPath(target.filePath);
        const parentPath = getParentPath(target.filePath ?? "");
        addPath(parentPath);
    }

    return Array.from(uniquePaths);
}

function hasFilesLaunchPath(target: AgentLaunchTarget | null): boolean {
    if (target == null || target.source !== "files") {
        return false;
    }
    return getLaunchTargetPathCandidates(target).length > 0;
}

export function canSetLaunchTargetDefault(target: AgentLaunchTarget | null | undefined): boolean {
    // "Home" is a creatable fallback (always launchable) but cannot be pinned as the default
    // launch target — the default must point at a real terminal/files/agent target.
    if (target == null) {
        return false;
    }
    if (target.source === "home") {
        return false;
    }
    return true;
}

export function getSelectableLaunchTargets(targets: AgentLaunchTarget[]): AgentLaunchTarget[] {
    return targets.filter(canSetLaunchTargetDefault);
}

export function getLaunchCreatableTargets(targets: AgentLaunchTarget[]): AgentLaunchTarget[] {
    return targets;
}

export function moveDefaultProfileFirst(
    options: AgentProfileOption[],
    defaultProfileName: string | undefined
): AgentProfileOption[] {
    if (isBlank(defaultProfileName)) {
        return options;
    }
    const idx = options.findIndex((o) => o.name === defaultProfileName);
    if (idx <= 0) {
        return options;
    }
    return [options[idx], ...options.slice(0, idx), ...options.slice(idx + 1)];
}

export function moveDefaultTargetFirst(
    targets: AgentLaunchTarget[],
    defaultTargetKey: string | undefined
): AgentLaunchTarget[] {
    if (isBlank(defaultTargetKey)) {
        return targets;
    }
    const idx = targets.findIndex((t) => getLaunchTargetDefaultKey(t) === defaultTargetKey);
    if (idx <= 0) {
        return targets;
    }
    return [targets[idx], ...targets.slice(0, idx), ...targets.slice(idx + 1)];
}

export function getLaunchTargetDefaultKey(target: AgentLaunchTarget | null | undefined): string {
    if (target == null) {
        return "";
    }
    const connection = normalizeConnection(target.connection) ?? "local";
    const path = normalizeDedupPathSeparators(normalizePath(target.cwd ?? target.filePath) ?? "");
    return `${target.source}|${connection}|${path}`;
}

export function resolveDefaultLaunchTarget(
    targets: AgentLaunchTarget[],
    defaultTargetKey?: string | null
): AgentLaunchTarget | null {
    const selectableTargets = getSelectableLaunchTargets(targets);
    if (!isBlank(defaultTargetKey)) {
        const defaultTarget = selectableTargets.find(
            (target) => getLaunchTargetDefaultKey(target) === defaultTargetKey
        );
        if (defaultTarget != null) {
            return defaultTarget;
        }
    }
    return selectableTargets[0] ?? targets[0] ?? null;
}

function makeLaunchTargetDedupKey(target: AgentLaunchTarget, homeDirs: string[]): string {
    const connection = normalizeConnection(target.connection) ?? "local";
    const pathCandidates = getLaunchTargetPathCandidates(target);
    const primaryPath = target.isLocal
        ? normalizeLaunchPathForDedup(pathCandidates[0], homeDirs)
        : (normalizePath(pathCandidates[0]) ?? "");
    return `${connection}|${primaryPath}`;
}

function dedupeLaunchTargets(targets: AgentLaunchTarget[], options?: CollectLaunchTargetsOptions): AgentLaunchTarget[] {
    const dedupedTargets = new Map<string, AgentLaunchTarget>();
    const localHomeDirs = inferLocalHomeDirsFromLaunchTargets(targets, options?.localHomeDir);
    for (const target of targets) {
        const dedupeKey = makeLaunchTargetDedupKey(target, localHomeDirs);
        if (dedupedTargets.has(dedupeKey)) {
            continue;
        }
        dedupedTargets.set(dedupeKey, target);
    }
    return Array.from(dedupedTargets.values());
}

function appendDefaultHomeLaunchTarget(
    targets: AgentLaunchTarget[],
    options?: CollectLaunchTargetsOptions
): AgentLaunchTarget[] {
    return dedupeLaunchTargets([...targets, makeDefaultHomeLaunchTarget()], options);
}

function resolvePreferredFilesLaunchTargets(
    tab: Tab,
    getBlockById: (blockId: string) => Block | null | undefined,
    focusedBlockId?: string | null,
    options?: CollectLaunchTargetsOptions
): AgentLaunchTarget[] {
    const blockIds = tab.blockids ?? [];
    const targetCandidates: AgentLaunchTarget[] = [];
    const addTarget = (target: AgentLaunchTarget | null) => {
        if (!hasFilesLaunchPath(target)) {
            return;
        }
        targetCandidates.push(target);
    };

    const normalizedFocusedBlockId = isBlank(focusedBlockId) ? null : focusedBlockId;
    const focusedIsInTab = normalizedFocusedBlockId != null && blockIds.includes(normalizedFocusedBlockId);
    if (focusedIsInTab) {
        const focusedBlock = getBlockById(normalizedFocusedBlockId!);
        addTarget(makePreviewLaunchTarget(normalizedFocusedBlockId!, focusedBlock));
    }

    for (let idx = blockIds.length - 1; idx >= 0; idx--) {
        const blockId = blockIds[idx];
        if (isBlank(blockId)) {
            continue;
        }
        const block = getBlockById(blockId);
        addTarget(makePreviewLaunchTarget(blockId, block));
    }

    return dedupeLaunchTargets(targetCandidates, options);
}

function resolveLatestTerminalContextInTab(
    tab: Tab | null | undefined,
    getBlockById?: (blockId: string) => Block | null | undefined
): AgentContextMeta | null {
    if (tab == null || getBlockById == null) {
        return null;
    }
    const blockIds = tab.blockids ?? [];
    for (let idx = blockIds.length - 1; idx >= 0; idx--) {
        const blockId = blockIds[idx];
        if (isBlank(blockId)) {
            continue;
        }
        const block = getBlockById(blockId);
        const terminalMeta = extractTerminalContextMeta(block);
        if (terminalMeta != null) {
            return terminalMeta;
        }
    }
    return null;
}

export function resolveWorkspaceAgentContextMeta(params: ResolveWorkspaceAgentContextParams): AgentContextMeta {
    const focusedTerminalMeta = extractTerminalContextMeta(params.focusedBlock);
    if (focusedTerminalMeta != null) {
        return focusedTerminalMeta;
    }

    const latestTerminalMeta = resolveLatestTerminalContextInTab(params.tab, params.getBlockById);
    if (latestTerminalMeta != null) {
        return latestTerminalMeta;
    }

    const focusedConnection = params.focusedBlock?.meta?.connection;
    if (typeof focusedConnection === "string" && !isBlank(focusedConnection)) {
        return { connection: focusedConnection };
    }

    const tabConnection = params.tab?.meta?.connection;
    if (typeof tabConnection === "string" && !isBlank(tabConnection)) {
        return { connection: tabConnection };
    }

    return {};
}

export function collectAgentLaunchTargetsInTab(
    tab: Tab | null | undefined,
    getBlockById?: (blockId: string) => Block | null | undefined,
    focusedBlockId?: string | null,
    options?: CollectLaunchTargetsOptions
): AgentLaunchTarget[] {
    return collectLaunchTargetsInTab(tab, getBlockById, focusedBlockId, options);
}

export function collectTerminalLaunchTargetsInTab(
    tab: Tab | null | undefined,
    getBlockById?: (blockId: string) => Block | null | undefined,
    focusedBlockId?: string | null,
    options?: CollectLaunchTargetsOptions
): AgentLaunchTarget[] {
    return collectLaunchTargetsInTab(tab, getBlockById, focusedBlockId, options);
}

function collectLaunchTargetsInTab(
    tab: Tab | null | undefined,
    getBlockById?: (blockId: string) => Block | null | undefined,
    focusedBlockId?: string | null,
    options?: CollectLaunchTargetsOptions
): AgentLaunchTarget[] {
    if (tab == null || getBlockById == null) {
        return [];
    }
    const terminalTargets: AgentLaunchTarget[] = [];
    const blockIds = tab.blockids ?? [];

    for (const blockId of blockIds) {
        if (isBlank(blockId)) {
            continue;
        }
        const block = getBlockById(blockId);
        if (block == null) {
            continue;
        }
        const terminalTarget = makeTerminalLaunchTarget(blockId, block);
        if (terminalTarget != null) {
            terminalTargets.push(terminalTarget);
        }
    }

    const filesTargets = resolvePreferredFilesLaunchTargets(tab, getBlockById, focusedBlockId, options);
    let launchTargets: AgentLaunchTarget[];
    if (filesTargets.length === 0) {
        launchTargets = terminalTargets;
    } else if (terminalTargets.length === 0) {
        launchTargets = filesTargets;
    } else {
        launchTargets = dedupeLaunchTargets([...filesTargets, ...terminalTargets], options);
    }
    return appendDefaultHomeLaunchTarget(launchTargets, options);
}

function getLocalHomeDirForLaunchTargets(): string | null {
    try {
        return normalizeLocalHomeDir(getApi()?.getHomeDir?.());
    } catch {
        return null;
    }
}

export function getCurrentTabAgentLaunchTargets(): AgentLaunchTarget[] {
    const staticTabId = globalStore.get(atoms.staticTabId);
    if (isBlank(staticTabId)) {
        return [];
    }
    const tabData = globalStore.get(WOS.getWaveObjectAtom<Tab>(WOS.makeORef("tab", staticTabId)));
    const focusedBlockId = getFocusedBlockId();
    return collectAgentLaunchTargetsInTab(
        tabData,
        (blockId: string) => globalStore.get(WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", blockId))),
        focusedBlockId,
        { localHomeDir: getLocalHomeDirForLaunchTargets() }
    );
}

export function getCurrentTabTerminalLaunchTargets(): AgentLaunchTarget[] {
    const staticTabId = globalStore.get(atoms.staticTabId);
    if (isBlank(staticTabId)) {
        return [];
    }
    const tabData = globalStore.get(WOS.getWaveObjectAtom<Tab>(WOS.makeORef("tab", staticTabId)));
    const focusedBlockId = getFocusedBlockId();
    return collectTerminalLaunchTargetsInTab(
        tabData,
        (blockId: string) => globalStore.get(WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", blockId))),
        focusedBlockId,
        { localHomeDir: getLocalHomeDirForLaunchTargets() }
    );
}

export function getCurrentWorkspaceContextMeta(): AgentContextMeta {
    const focusedBlockId = getFocusedBlockId();
    const focusedBlock = isBlank(focusedBlockId)
        ? null
        : globalStore.get(WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", focusedBlockId)));
    const staticTabId = globalStore.get(atoms.staticTabId);
    const tabData = isBlank(staticTabId)
        ? null
        : globalStore.get(WOS.getWaveObjectAtom<Tab>(WOS.makeORef("tab", staticTabId)));

    return resolveWorkspaceAgentContextMeta({
        focusedBlock,
        tab: tabData,
        getBlockById: (blockId: string) =>
            globalStore.get(WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", blockId))),
    });
}

function resolveContextMeta(context?: AgentLaunchContext): AgentContextMeta {
    const shouldInheritWorkspaceContext = context?.inheritWorkspaceContext ?? true;
    const meta = shouldInheritWorkspaceContext ? getCurrentWorkspaceContextMeta() : {};

    if (context?.connection !== undefined) {
        if (typeof context.connection === "string" && !isBlank(context.connection)) {
            meta.connection = context.connection;
        } else {
            delete meta.connection;
        }
    }
    if (context?.cwd !== undefined) {
        if (typeof context.cwd === "string" && !isBlank(context.cwd)) {
            meta["cmd:cwd"] = context.cwd;
        } else {
            delete meta["cmd:cwd"];
        }
    }

    return meta;
}

function mergeContextMeta(baseMeta: MetaType, context?: AgentLaunchContext): MetaType {
    const meta: MetaType = {
        ...baseMeta,
        ...resolveContextMeta(context),
    };

    if (context?.connection !== undefined && (typeof context.connection !== "string" || isBlank(context.connection))) {
        delete meta.connection;
    }
    if (context?.cwd !== undefined && (typeof context.cwd !== "string" || isBlank(context.cwd))) {
        delete meta["cmd:cwd"];
    }

    return meta;
}

export function createTerminalBlockDef(context?: AgentLaunchContext, baseBlockDef?: BlockDef): BlockDef {
    const baseMeta = baseBlockDef?.meta ?? {};
    const blockMeta: MetaType = {
        view: "term",
        controller: "shell",
        ...mergeContextMeta(baseMeta, context),
    };

    return {
        ...baseBlockDef,
        meta: blockMeta,
    };
}

export function createDefaultAgentBlockDef(
    settings?: SettingsType,
    context?: AgentLaunchContext,
    vendorOptions?: CcSwitchVendor[],
    vendorId?: string,
    vendorModel?: string,
    modelOverride?: string
): BlockDef {
    return createAgentBlockDef(settings, context, undefined, vendorOptions, vendorId, vendorModel, modelOverride);
}

export function createAgentBlockDefForProfile(
    profileName: string,
    settings?: SettingsType,
    context?: AgentLaunchContext,
    vendorOptions?: CcSwitchVendor[],
    vendorId?: string,
    vendorModel?: string,
    modelOverride?: string
): BlockDef {
    return createAgentBlockDef(settings, context, profileName, vendorOptions, vendorId, vendorModel, modelOverride);
}

function createAgentBlockDef(
    settings?: SettingsType,
    context?: AgentLaunchContext,
    profileName?: string,
    vendorOptions?: CcSwitchVendor[],
    vendorId?: string,
    vendorModel?: string,
    modelOverride?: string
): BlockDef {
    const contextMeta = resolveContextMeta(context);
    const profile = getProfileConfig(settings, profileName);
    const cmd = !isBlank(profile.cmd) ? profile.cmd : DefaultAgentCommand;
    const provider = resolveAgentProvider(settings, cmd, profileName);
    const resolvedCmd = resolveAgentCommandForContext(cmd, provider, contextMeta);
    const cmdArgs = sanitizeArgs(profile.args);
    const profileModel = !isBlank(profile.model) ? profile.model!.trim() : null;
    const modelFlag = !isBlank(profile.modelflag) ? profile.modelflag : DefaultModelFlag;
    let requestedModel = profileModel;
    if (!isBlank(vendorId) && !isBlank(vendorModel)) {
        requestedModel = vendorModel!.trim();
    }
    // A per-launch model override (hero stage entry, A3) beats the profile
    // default but — like the vendor pick — is a temporary shift value: it is
    // never written back to the profile or hero.json.
    if (!isBlank(modelOverride)) {
        requestedModel = modelOverride!.trim();
    }
    if (requestedModel != null) {
        if (!isBlank(modelFlag)) {
            cmdArgs.push(modelFlag, requestedModel);
        } else {
            cmdArgs.push(requestedModel);
        }
    }
    const cmdEnv = sanitizeEnv(profile.env);

    // Resolve the cc-switch vendor (only meaningful for Claude Code blocks). Vendor env is layered ON TOP
    // of profile.env: profile.env is the user's settings.json default, vendor is the user's explicit per-block
    // pick at launch time → vendor wins. If vendorId is blank or not found in options, the layer is a no-op
    // and the block lands exactly as it would have before (zero-invasive).
    //
    // IMPORTANT well-spent gotcha: Claude Code applies ~/.claude/settings.json's "env" block on top of the
    // process env it inherits from us (per https://code.claude.com/docs/en/env-vars — "When the same
    // variable is set in both your shell and a settings file env block, the settings file value applies").
    // So the ANTHROPIC_BASE_URL we put in cmd:env gets *overwritten* by whatever the user's global
    // settings.json says, silently reverting every block back to the user's default vendor.
    //
    // To make the per-block pick actually stick, we also inject CLAUDE_CONFIG_DIR -> the vendor's
    // materialized settings dir (see reader.go materializeClaudeConfigDir). Claude then reads
    // *that* settings.json (containing only this vendor's env) instead of ~/.claude/settings.json,
    // so our vendor.env wins by construction. We still inject the env values themselves into cmd:env
    // for the case where claude_config_dir is empty (reader skipped materialization, e.g. write failed)
    // — that path keeps the old OS-env-injection behavior as a fallback.
    //
    // Codex mirrors this: vendor.env holds OPENAI_API_KEY (whitelisted in reader.go) and we inject
    // CODEX_HOME -> the materialized per-vendor codex home (auth.json + config.toml + hooks.json +
    // cc-switch-model-catalog.json). We deliberately do NOT set OPENAI_BASE_URL here — base_url is a
    // config.toml resource (in [model_providers.<name>]) and an env OPENAI_BASE_URL would silently
    // clobber it. When the picked codex vendor has no codex_config_dir (codex-official / blank rows),
    // we skip CODEX_HOME injection entirely so the spawned codex falls back to the user's global ~/.codex/
    // (official OAuth login path).
    let selectedVendor: CcSwitchVendor | undefined = undefined;
    const isClaudeProvider = provider === "claude" || provider === "anthropic";
    const isCodexProvider = provider === "codex";
    const isOpenCodeProvider = provider === "opencode";
    const isPiProvider = provider === "pi";
    const isVendorAwareProvider = isClaudeProvider || isCodexProvider || isOpenCodeProvider || isPiProvider;
    if (isVendorAwareProvider && !isBlank(vendorId) && Array.isArray(vendorOptions)) {
        selectedVendor = vendorOptions.find((v) => v != null && v.id === vendorId);
    }
    if (selectedVendor != null && selectedVendor.env != null) {
        for (const [k, v] of Object.entries(selectedVendor.env)) {
            cmdEnv[k] = v;
        }
    }
    if (isClaudeProvider && selectedVendor != null && !isBlank(selectedVendor.claude_config_dir)) {
        cmdEnv["CLAUDE_CONFIG_DIR"] = selectedVendor.claude_config_dir;
    } else if (isCodexProvider && selectedVendor != null && !isBlank(selectedVendor.codex_config_dir)) {
        cmdEnv["CODEX_HOME"] = selectedVendor.codex_config_dir;
    } else if (isOpenCodeProvider && selectedVendor != null && !isBlank(selectedVendor.opencode_config_dir)) {
        // OpenCode reads its per-vendor config from OPENCODE_CONFIG_DIR (NOT OPENCODE_HOME,
        // which OpenCode does not honor). The materialized dir holds opencode.json with the
        // vendor env, so injecting this makes the per-block opencode vendor pick actually win.
        cmdEnv["OPENCODE_CONFIG_DIR"] = selectedVendor.opencode_config_dir;
    } else if (isPiProvider && selectedVendor != null && !isBlank(selectedVendor.pi_config_dir)) {
        cmdEnv["PI_CODING_AGENT_SESSION_DIR"] = selectedVendor.pi_config_dir;
    }

    const blockMeta: MetaType = {
        view: "term",
        controller: "cmd",
        cmd: resolvedCmd,
        "cmd:shell": false,
        "cmd:runonstart": true,
        "cmd:jwt": true,
        ...contextMeta,
    };
    if (cmdArgs.length > 0) {
        blockMeta["cmd:args"] = cmdArgs;
    }
    if (Object.keys(cmdEnv).length > 0) {
        blockMeta["cmd:env"] = cmdEnv;
    }
    const blockMetaRecord = blockMeta as Record<string, unknown>;
    blockMetaRecord[AgentAutoResumeMetaKey] = true;
    blockMetaRecord[AgentProviderMetaKey] = provider;
    blockMetaRecord[AgentIsolationModeMetaKey] = selectedVendor == null ? "system" : "vendor";
    if (requestedModel != null) {
        blockMetaRecord[AgentRequestedModelMetaKey] = requestedModel;
    }
    if (selectedVendor != null) {
        // Persist the per-block vendor binding so the block's vendor survives Wave restart
        // and other UI can show "this <profile> block is using <vendorName>". The two sets of
        // meta keys are kept separate (rather than a single "agent:vendorid") because a vendor
        // identity in cc-switch is scoped by app_type — the same id could in principle exist for
        // both claude and codex providers, and the profile disambiguates which set to read.
        if (isClaudeProvider) {
            blockMetaRecord[AgentClaudeVendorIdMetaKey] = selectedVendor.id;
            blockMetaRecord[AgentClaudeVendorNameMetaKey] = selectedVendor.name;
        } else if (isCodexProvider) {
            blockMetaRecord[AgentCodexVendorIdMetaKey] = selectedVendor.id;
            blockMetaRecord[AgentCodexVendorNameMetaKey] = selectedVendor.name;
        } else if (isOpenCodeProvider) {
            blockMetaRecord[AgentOpenCodeVendorIdMetaKey] = selectedVendor.id;
            blockMetaRecord[AgentOpenCodeVendorNameMetaKey] = selectedVendor.name;
        } else if (isPiProvider) {
            blockMetaRecord[AgentPiVendorIdMetaKey] = selectedVendor.id;
            blockMetaRecord[AgentPiVendorNameMetaKey] = selectedVendor.name;
        }
    }

    return {
        meta: blockMeta,
    };
}

export function createAgentBlockDefForTarget(
    settings: SettingsType | undefined,
    target: AgentLaunchTarget,
    profileName?: string,
    vendorOptions?: CcSwitchVendor[],
    vendorId?: string,
    vendorModel?: string
): BlockDef {
    const context = {
        connection: target.connection,
        cwd: target.cwd,
        inheritWorkspaceContext: false,
    };
    if (isBlank(profileName)) {
        return createDefaultAgentBlockDef(settings, context, vendorOptions, vendorId, vendorModel);
    }
    return createAgentBlockDefForProfile(profileName!, settings, context, vendorOptions, vendorId, vendorModel);
}

// 本机启动也要解析成绝对路径：GUI 启动的 app 进程 PATH 是 launchd 裸 PATH（不含 ~/.zshrc 追加的
// ~/.opencode/bin 等目录），而 cmd 块由 `shell -c <cmd>` 执行且继承该裸 PATH —— 裸命令名会直接
// `zsh:1: command not found`。弹窗侧一直靠 FindCommand 的回退扫描探测，启动侧不解析就是两条链路
// 不对称（2026-11-24 实踩：New Agent 里能选 OpenCode，建块即报 command not found）。
//
// 但替换绝对路径有代价（直接进 meta.cmd、由 shell 执行），以下情况保持裸命令，交给 shell 自己按 PATH 找：
//  - 解析为空：探测与启动之间的罕见竞态（刚卸载）；不新增阻断点，退回旧行为
//  - 含空格：blockcontroller 对 cmd:shell=false 的 cmd 明确禁止空格
//  - Windows shim（.cmd/.bat/.ps1）：脚本不能被 shell -c 直接 exec，Windows GUI PATH 通常本就可查
function shouldUseLocalResolvedCmd(resolvedCmd: string): boolean {
    if (isBlank(resolvedCmd)) {
        return false;
    }
    if (resolvedCmd.includes(" ")) {
        return false;
    }
    return !/\.(cmd|bat|ps1)$/i.test(resolvedCmd);
}

export async function resolveAgentBlockCommandForLaunch(
    blockDef: BlockDef,
    resolveCommand: AgentCommandResolver
): Promise<BlockDef> {
    const meta = blockDef.meta ?? {};
    const cmd = typeof meta.cmd === "string" ? meta.cmd.trim() : "";
    if (isBlank(cmd)) {
        return blockDef;
    }
    const connection = normalizeConnection(meta.connection);
    const cwd = normalizePath(meta["cmd:cwd"]) ?? "";
    // 本机连接传 "local"：服务端 FindCommandForConnection 按 IsLocalConnName 直接走本机 FindCommand
    // （含 candidateDirSpecs 回退扫描 + login-shell PATH 兜底），与弹窗探测同源。
    const resolvedCmd = (await resolveCommand(cmd, connection ?? "local", cwd)).trim();
    if (!isRemoteExecutionConnection(connection)) {
        if (!shouldUseLocalResolvedCmd(resolvedCmd) || resolvedCmd === cmd) {
            return blockDef;
        }
        return {
            ...blockDef,
            meta: {
                ...meta,
                cmd: resolvedCmd,
            },
        };
    }
    if (isBlank(resolvedCmd)) {
        throw new Error(
            `Agent command "${cmd}" was not found on ${connection}. Install it on that machine or add it to that machine's PATH.`
        );
    }
    if (resolvedCmd === cmd) {
        return blockDef;
    }
    return {
        ...blockDef,
        meta: {
            ...meta,
            cmd: resolvedCmd,
        },
    };
}

// GUI-style chat block meta from a launch target, with a workspace-context fallback.
// The dialog's selected target is authoritative: a selected cwd/connection must never be
// replaced by the currently focused workspace context (which is what makes the created agent
// show a different directory than the one the user picked). The workspace context only acts
// as a fallback for targets that carry no explicit cwd/connection.
export function buildGuiChatBlockMeta(
    target: AgentLaunchTarget,
    workspaceMeta?: Partial<MetaType> | null,
    provider?: string | null
): Partial<MetaType> {
    const contextMeta = workspaceMeta ?? {};
    const targetCwd = target.cwd?.trim() ?? "";
    const contextCwd = typeof contextMeta["cmd:cwd"] === "string" ? (contextMeta["cmd:cwd"] as string).trim() : "";
    const targetConnection = target.connection?.trim() ?? "";
    const contextConnection =
        typeof contextMeta.connection === "string" ? (contextMeta.connection as string).trim() : "";
    const normalizedProvider = provider?.trim().toLowerCase() ?? "";

    const meta: Partial<MetaType> = {};
    if (targetCwd !== "") {
        meta["cmd:cwd"] = targetCwd;
    } else if (contextCwd !== "") {
        meta["cmd:cwd"] = contextCwd;
    }
    if (targetConnection !== "") {
        meta.connection = targetConnection;
    } else if (contextConnection !== "") {
        meta.connection = contextConnection;
    }
    if (normalizedProvider !== "") {
        (meta as Record<string, unknown>)[AgentProviderMetaKey] = normalizedProvider;
    }
    return meta;
}

export function createTerminalBlockDefForTarget(target: AgentLaunchTarget, baseBlockDef?: BlockDef): BlockDef {
    return createTerminalBlockDef(
        {
            connection: target.connection,
            cwd: target.cwd,
            inheritWorkspaceContext: false,
        },
        baseBlockDef
    );
}

// 本次启动自定义变量 → 合并进新 block 的 cmd:env。
// 用户显式设置的 launch env 优先级最高：覆盖 profile/vendor 注入的 env，其余 meta 键不受影响。
// 空 launchEnv 时原样返回 blockDef（零侵入）。
export function withLaunchEnv(blockDef: BlockDef, launchEnv: Record<string, string>): BlockDef {
    if (Object.keys(launchEnv).length === 0) {
        return blockDef;
    }
    const existing = (blockDef.meta?.["cmd:env"] as Record<string, string> | undefined) ?? {};
    return { ...blockDef, meta: { ...blockDef.meta, "cmd:env": { ...existing, ...launchEnv } } };
}
