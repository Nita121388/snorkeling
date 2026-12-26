// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Hero stage entry (A3) — pure launch logic, no React.
//
// Design: design/plans/hero-system.md §5. A stage entry is an ordinary
// agent-launch with exactly three differences:
//   1. cmd:cwd  = the hero home base (<root>/<id>)
//   2. block meta `hero` = the hero id (A4 roster / hover card / aggregate read it)
//   3. an OPTIONAL first-prompt injection carrying "本次主工作目录" so the agent knows
//      where the real work is while its home stays the hero base.
//
// Everything else (provider/model/vendor/status chip/subagents/annotations) is
// inherited from the existing agent-launch pipeline; this module must never
// duplicate that logic.

import { AgentEmojiMetaKey } from "@/app/view/term/agent-logo";
import {
    createAgentBlockDefForProfile,
    createDefaultAgentBlockDef,
    type AgentProfileOption,
} from "@/app/workspace/agent-launch";
import { isBlank } from "@/util/util";

/** Right WidgetsBar entry for the hero stage popup. */
export const HeroWidgetId = "defwidget@hero";

/**
 * Block meta key holding the owning hero id. Value = id (design §5.5 writes
 * this as `hero:<id>`); the key itself is `hero` because a hero is an
 * identity of the block, not an attribute of the agent vendor namespace.
 */
export const AgentHeroIdMetaKey = "hero";

/**
 * Block meta key holding the hero's display label (emoji + name, falling back
 * to the id). The home-base directory name is a disk invariant (`hero-<hash8>`
 * for CJK-named heroes — pkg/hero ValidateID: dir name == id), so header-ish
 * surfaces (Agent Block header title, Tab, Overview card) read this instead of
 * `basename(cmd:cwd)`.
 */
export const AgentHeroNameMetaKey = "hero:name";

/** Block meta key recording the injected main work directory (diagnostics / future providers). */
export const AgentHeroInjectWorkdirMetaKey = "hero:injectworkdir";

/**
 * Providers whose CLI treats a trailing positional argument as the first user
 * prompt. For these the injection can ride on `cmd:args`; for any other
 * provider we keep the meta (so a later adapter can use it) but never risk
 * turning a flag into a positional argument.
 */
const PositionalPromptProviders = new Set(["pi", "codex", "claude", "gemini"]);

export type HeroRosterEntry = {
    id: string;
    name: string;
    emoji?: string;
    role?: string;
    provider?: string;
    model?: string;
};

export type HeroRoster = {
    root: string;
    heroes: HeroRosterEntry[];
};

/** `<root>/<id>` with exactly one separator and no trailing slash. */
export function makeHeroHomeBase(root: string, id: string): string {
    const trimmedRoot = (root ?? "").trim().replace(/[\\/]+$/, "");
    const trimmedId = (id ?? "")
        .trim()
        .replace(/^[\\/]+/, "")
        .replace(/[\\/]+$/, "");
    if (trimmedRoot === "" || trimmedId === "") {
        return "";
    }
    return `${trimmedRoot}/${trimmedId}`;
}

/** Display label for a roster row: emoji + name, falling back to the id. */
export function heroRosterLabel(hero: HeroRosterEntry | null | undefined): string {
    if (hero == null) {
        return "";
    }
    const name = isBlank(hero.name) ? hero.id : hero.name;
    return isBlank(hero.emoji) ? name : `${hero.emoji} ${name}`;
}

/**
 * The first-prompt prefix injected when "注入本次主工作目录" is checked. It is
 * deliberately short: the home base root AGENTS.md already carries the hero
 * identity (emoji + name + role) and the read-CHARTER hard rule, so the shift
 * context only has to say where today's work lives.
 */
export function heroInjectionPrompt(hero: HeroRosterEntry, mainWorkdir: string, homeBase: string): string {
    const name = isBlank(hero?.name) ? (hero?.id ?? "") : hero.name;
    return (
        `[Hero context] Main working directory: ${mainWorkdir.trim()}. ` +
        `You are ${isBlank(hero?.emoji) ? "" : hero.emoji + " "}${name} (${hero?.id ?? ""}); ` +
        `your home base is ${homeBase}; read your memory under .hero/.`
    );
}

/**
 * Resolve which agent profile a stage entry should boot. An explicit popup pick
 * wins; otherwise the hero's declared provider, but only when it is an
 * actually detected profile — an unknown provider must fall back to the global
 * default profile instead of launching a command that does not exist.
 */
export function resolveHeroProfileName(
    hero: HeroRosterEntry | null | undefined,
    profileOptions: AgentProfileOption[] | null | undefined
): string | undefined {
    const declared = hero?.provider?.trim().toLowerCase();
    if (isBlank(declared) || !Array.isArray(profileOptions)) {
        return undefined;
    }
    const match = profileOptions.find((option) => option.name.trim().toLowerCase() === declared);
    return match?.name;
}

export type BuildHeroLaunchBlockDefParams = {
    settings?: SettingsType;
    hero: HeroRosterEntry;
    /** Hero root dir (from the roster RPC); the home base is root + id. */
    root: string;
    /** Explicit popup override. */
    profileName?: string;
    /** Explicit popup override; when blank the profile's own model (hero.json) applies. */
    model?: string;
    injectMainWorkdir?: boolean;
    /** Current main work directory to inject; required when injectMainWorkdir is true. */
    mainWorkdir?: string | null;
};

export type BuildHeroLaunchBlockDefResult = {
    blockDef: BlockDef;
    homeBase: string;
    /** True when the injection text actually reached cmd:args for this provider. */
    injectionApplied: boolean;
};

/**
 * Build the agent block def for one stage entry (§5 semantics). Pure: no store
 * access, no side effects, so the meta contract is unit-testable.
 */
export function buildHeroLaunchBlockDef(params: BuildHeroLaunchBlockDefParams): BuildHeroLaunchBlockDefResult {
    const { settings, hero, root } = params;
    const homeBase = makeHeroHomeBase(root, hero?.id ?? "");
    const profileName = isBlank(params.profileName) ? hero?.provider?.trim() : params.profileName.trim();
    const modelOverride = isBlank(params.model) ? hero?.model?.trim() : params.model.trim();
    const context = {
        connection: null,
        cwd: homeBase === "" ? null : homeBase,
        inheritWorkspaceContext: false,
    };

    const blockDef = isBlank(profileName)
        ? createDefaultAgentBlockDef(settings, context, undefined, undefined, undefined, modelOverride)
        : createAgentBlockDefForProfile(profileName, settings, context, undefined, undefined, undefined, modelOverride);

    const meta = (blockDef.meta ?? {}) as MetaType & Record<string, unknown>;
    meta[AgentHeroIdMetaKey] = hero.id;
    // The launched block inherits the hero's own emoji: getAgentIcon() already
    // honors the block-level `agent:emoji` meta, so the header/card shows the
    // hero identity instead of the provider brand logo.
    const heroEmoji = typeof hero.emoji === "string" ? hero.emoji.trim() : "";
    if (heroEmoji !== "") {
        meta[AgentEmojiMetaKey] = heroEmoji;
    }
    // Hero identity for display: emoji stays in `agent:emoji` (header icon).
    // `hero:name` feeds the Agent Block header / Tab title, `display:name`
    // feeds generic title fallbacks. Both carry the plain name only — the
    // header must not show the same emoji twice. `frame:title` still wins
    // wherever the user renames the block manually.
    const displayName = isBlank(hero.name) ? hero.id : hero.name;
    const heroLabel = isBlank(displayName) ? "" : displayName.trim();
    if (!isBlank(heroLabel)) {
        meta[AgentHeroNameMetaKey] = heroLabel;
        meta["display:name"] = heroLabel;
    }

    let injectionApplied = false;
    const mainWorkdir = typeof params.mainWorkdir === "string" ? params.mainWorkdir.trim() : "";
    if (params.injectMainWorkdir === true && mainWorkdir !== "") {
        meta[AgentHeroInjectWorkdirMetaKey] = mainWorkdir;
        const provider = typeof meta["agent:provider"] === "string" ? String(meta["agent:provider"]).toLowerCase() : "";
        if (PositionalPromptProviders.has(provider)) {
            const existingArgs = Array.isArray(meta["cmd:args"]) ? (meta["cmd:args"] as string[]) : [];
            meta["cmd:args"] = [...existingArgs, heroInjectionPrompt(hero, mainWorkdir, homeBase)];
            injectionApplied = true;
        }
    }

    return { blockDef: { ...blockDef, meta }, homeBase, injectionApplied };
}

// ---------------------------------------------------------------------------
// Hero GUI Phase 2 pure helpers (L56 / L57 / L58 / L60 / L62)
// ---------------------------------------------------------------------------

export const HeroUsageCountsStorageKey = "hero.picker.usageCounts.v1";
export const HeroSortByUsageStorageKey = "hero.picker.sortByUsage.v1";
export const HeroPanelSizeStorageKey = "hero.hover.panelSize.v1";

export const DefaultHeroPanelSize = { width: 420, height: 560 } as const;
export const MinHeroPanelWidth = 320;
export const MaxHeroPanelWidth = 680;
export const MinHeroPanelHeight = 360;
export const MaxHeroPanelHeight = 780;

export type HeroPanelSize = {
    width: number;
    height: number;
};

export type HeroUsageCounts = Record<string, number>;

export type HeroRunningSummary = {
    heroId: string;
    workingCount: number;
    idleCount: number;
    totalCount: number;
    liveSessions: SessionLiveRecord[];
    agentRuns: AgentRunSnapshot[];
};

function safeStorage(): Storage | null {
    try {
        return typeof window !== "undefined" ? window.localStorage : null;
    } catch {
        return null;
    }
}

export function loadHeroUsageCounts(storage: Storage | null = safeStorage()): HeroUsageCounts {
    if (storage == null) return {};
    try {
        const raw = storage.getItem(HeroUsageCountsStorageKey);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        const out: HeroUsageCounts = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof v === "number" && Number.isFinite(v) && v > 0) {
                out[k] = Math.floor(v);
            }
        }
        return out;
    } catch {
        return {};
    }
}

export function bumpHeroUsageCount(heroId: string, storage: Storage | null = safeStorage()): HeroUsageCounts {
    const id = (heroId ?? "").trim();
    const current = loadHeroUsageCounts(storage);
    if (id === "") return current;
    const next: HeroUsageCounts = { ...current, [id]: (current[id] ?? 0) + 1 };
    if (storage != null) {
        try {
            storage.setItem(HeroUsageCountsStorageKey, JSON.stringify(next));
        } catch {
            // Ignore quota / privacy mode errors.
        }
    }
    return next;
}

export function loadHeroSortByUsage(storage: Storage | null = safeStorage()): boolean {
    if (storage == null) return true;
    try {
        const raw = storage.getItem(HeroSortByUsageStorageKey);
        if (raw == null) return true;
        return raw === "1" || raw === "true";
    } catch {
        return true;
    }
}

export function saveHeroSortByUsage(enabled: boolean, storage: Storage | null = safeStorage()): void {
    if (storage == null) return;
    try {
        storage.setItem(HeroSortByUsageStorageKey, enabled ? "1" : "0");
    } catch {
        // Ignore quota / privacy mode errors.
    }
}

/**
 * Stable sort placing frequently used heroes first while preserving the
 * original roster order for ties.
 */
export function sortHeroesByUsage(heroes: HeroRosterEntry[], counts: HeroUsageCounts): HeroRosterEntry[] {
    return heroes
        .map((hero, index) => ({ hero, index, count: counts[hero.id] ?? 0 }))
        .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.index - b.index))
        .map((entry) => entry.hero);
}

export function clampHeroPanelSize(size: Partial<HeroPanelSize> | null | undefined): HeroPanelSize {
    const rawW = typeof size?.width === "number" && Number.isFinite(size.width) ? size.width : DefaultHeroPanelSize.width;
    const rawH =
        typeof size?.height === "number" && Number.isFinite(size.height) ? size.height : DefaultHeroPanelSize.height;
    return {
        width: Math.max(MinHeroPanelWidth, Math.min(MaxHeroPanelWidth, Math.round(rawW))),
        height: Math.max(MinHeroPanelHeight, Math.min(MaxHeroPanelHeight, Math.round(rawH))),
    };
}

export function loadHeroPanelSize(storage: Storage | null = safeStorage()): HeroPanelSize {
    if (storage == null) return { ...DefaultHeroPanelSize };
    try {
        const raw = storage.getItem(HeroPanelSizeStorageKey);
        if (!raw) return { ...DefaultHeroPanelSize };
        return clampHeroPanelSize(JSON.parse(raw) as Partial<HeroPanelSize>);
    } catch {
        return { ...DefaultHeroPanelSize };
    }
}

export function saveHeroPanelSize(size: HeroPanelSize, storage: Storage | null = safeStorage()): void {
    if (storage == null) return;
    try {
        storage.setItem(HeroPanelSizeStorageKey, JSON.stringify(clampHeroPanelSize(size)));
    } catch {
        // Ignore quota / privacy mode errors.
    }
}

function pathEndsWithHeroId(projectPath: string | undefined, heroId: string): boolean {
    if (!projectPath || !heroId) return false;
    const norm = projectPath.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    const target = heroId.trim().toLowerCase();
    return norm === target || norm.endsWith(`/${target}`);
}

export function matchLiveSessionToHero(rec: SessionLiveRecord | null | undefined, heroId: string): boolean {
    if (rec == null || !heroId) return false;
    const propVal = rec.card?.props?.[AgentHeroIdMetaKey]?.value;
    if (typeof propVal === "string" && propVal.trim().toLowerCase() === heroId.trim().toLowerCase()) {
        return true;
    }
    return pathEndsWithHeroId(rec.projectpath, heroId);
}

export function matchAgentRunToHero(run: AgentRunSnapshot | null | undefined, heroId: string): boolean {
    if (run == null || !heroId) return false;
    if (typeof run.heroId === "string" && run.heroId.trim().toLowerCase() === heroId.trim().toLowerCase()) {
        return true;
    }
    return pathEndsWithHeroId(run.projectPath, heroId);
}

export function isLiveSessionWorking(rec: SessionLiveRecord): boolean {
    const state = (rec.issue?.state ?? rec.chat?.state ?? "").toLowerCase();
    return state === "working" || state === "running" || state === "thinking" || rec.chat?.isstreaming === true;
}

export function isAgentRunActive(run: AgentRunSnapshot): boolean {
    const state = (run.state ?? "").toLowerCase();
    return run.agentActive === true || state === "running" || state === "starting" || state === "working";
}

export function buildHeroRunningIndex(
    heroes: HeroRosterEntry[],
    liveSessions: SessionLiveRecord[],
    agentRuns: AgentRunSnapshot[]
): Record<string, HeroRunningSummary> {
    const out: Record<string, HeroRunningSummary> = {};
    for (const hero of heroes) {
        const matchedLive = liveSessions.filter((rec) => matchLiveSessionToHero(rec, hero.id));
        const liveRunIds = new Set(matchedLive.map((rec) => rec.runid).filter((id): id is string => Boolean(id)));
        const matchedRuns = agentRuns.filter((run) => matchAgentRunToHero(run, hero.id) && !liveRunIds.has(run.runId));

        let workingCount = 0;
        let idleCount = 0;
        for (const rec of matchedLive) {
            if (isLiveSessionWorking(rec)) workingCount++;
            else idleCount++;
        }
        for (const run of matchedRuns) {
            if (isAgentRunActive(run)) workingCount++;
        }
        out[hero.id] = {
            heroId: hero.id,
            workingCount,
            idleCount,
            totalCount: workingCount + idleCount,
            liveSessions: matchedLive,
            agentRuns: matchedRuns,
        };
    }
    return out;
}
