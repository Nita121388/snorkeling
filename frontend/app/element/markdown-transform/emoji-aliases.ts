// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * User-defined emoji meanings ("aliases").
 *
 * Right-clicking an emoji inside the shared `EmojiPicker` lets the user attach
 * their own words to it (e.g. ✅ → 已解决 / done). Those aliases feed the picker
 * search and are ranked above every built-in match (shortcode / keywords /
 * pinyin), which is the whole point: you remember the meaning, not the glyph.
 *
 * Scope is deliberately GLOBAL — one personal emoji dictionary, not per session
 * or per provider. A per-scope split would make "which alias am I editing?"
 * unanswerable from a right-click inside a shared picker.
 *
 * Source of truth (N-1201-emoji-alias-surface): the BACKEND table
 * `ai_emoji_alias` (wsh `emoji alias *` + the snorkeling_emoji_alias_* MCP
 * tools). localStorage is kept for exactly two jobs:
 *   1. migration source — the first boot replays entries the backend does not
 *      know yet, then clears the key;
 *   2. offline fallback + cross-window mirror — every write still mirrors into
 *      localStorage, so the existing `storage` event keeps other windows fresh
 *      even when the backend is unreachable.
 * The exported API is unchanged: callers never learn where the data lives.
 *
 * Plain external store (mirror pattern shared with `.agent-persona/session-persona-store.ts`):
 * memory snapshot + monotonic version + listeners + one cross-window `storage` hook.
 */

export interface EmojiAliasEntry {
    /** User words for this emoji. Normalized (see `normalizeAliases`). */
    aliases: string[];
    /** Optional one-line explanation, shown in the picker tooltip. */
    note: string;
    /** Write timestamp (ms). Written but not read by the UI yet. */
    updatedAt: number;
}

/** key = emoji char exactly as it appears in `EmojiEntry.char`. */
export type EmojiAliasMap = Record<string, EmojiAliasEntry>;

export const EMOJI_ALIAS_STORAGE_KEY = "snorkeling:emoji-aliases";
export const EMOJI_ALIAS_MAX_COUNT = 12;
export const EMOJI_ALIAS_MAX_LENGTH = 24;
export const EMOJI_ALIAS_MAX_NOTE_LENGTH = 80;

const STORAGE_VERSION = 1;

interface StoredShape {
    version: number;
    byChar: EmojiAliasMap;
}

// --- normalization ------------------------------------------------------------------

/**
 * Canonical alias list: trim, drop empties, de-duplicate case-insensitively while
 * keeping the first spelling the user typed, cap the count, cap each length.
 */
export function normalizeAliases(raw: readonly string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw) {
        if (typeof item !== "string") {
            continue;
        }
        const trimmed = item.trim().replace(/\s+/g, " ").slice(0, EMOJI_ALIAS_MAX_LENGTH);
        if (trimmed === "") {
            continue;
        }
        const key = trimmed.toLowerCase();
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        out.push(trimmed);
        if (out.length >= EMOJI_ALIAS_MAX_COUNT) {
            break;
        }
    }
    return out;
}

/** Split a free-text input ("已解决, done  验收通过") into alias candidates. */
export function splitAliasInput(raw: string): string[] {
    return raw
        .split(/[,，;；\n\t]+/)
        .map((part) => part.trim())
        .filter((part) => part !== "");
}

function normalizeNote(note: unknown): string {
    if (typeof note !== "string") {
        return "";
    }
    return note.trim().replace(/\s+/g, " ").slice(0, EMOJI_ALIAS_MAX_NOTE_LENGTH);
}

/**
 * Exported view of the note rule, for the shared golden vectors
 * (`emoji-alias-golden.test.ts` reads the same JSON file the Go side tests).
 * Additive export — no existing caller changes.
 */
export function normalizeAliasNote(note: string): string {
    return normalizeNote(note);
}

// --- emoji char normalization (skin-tone / variation-selector fallback) --------------

const SKIN_TONE_RE = /[\u{1F3FB}-\u{1F3FF}]/gu;
const VARIATION_SELECTOR_RE = /\u{FE0F}/gu;

/**
 * Candidate storage keys for one char, most specific first:
 *   `👍🏻` → [`👍🏻`, `👍`]   skin-tone fallback
 *   `❤️` → [`❤️`, `❤`]     variation-selector strip
 *   `✅`  → [`✅`, `✅️`]     variation-selector ADD
 *
 * The ADD direction is not cosmetic: the catalog spells many symbols WITH VS16
 * (`white_check_mark` is `✅️`), so a caller holding the bare char would otherwise
 * never find the record. Both directions are needed.
 */
export function emojiBaseCandidates(char: string): string[] {
    if (typeof char !== "string" || char === "") {
        return [];
    }
    const out: string[] = [char];
    const noSkin = char.replace(SKIN_TONE_RE, "");
    if (noSkin !== char && !out.includes(noSkin)) {
        out.push(noSkin);
    }
    for (const candidate of [...out]) {
        const noVs = candidate.replace(VARIATION_SELECTOR_RE, "");
        if (noVs !== candidate && !out.includes(noVs)) {
            out.push(noVs);
        }
    }
    for (const candidate of [...out]) {
        // Adding the emoji presentation selector is harmless for chars that ignore it;
        // nothing ever stores that spelling, so it cannot create false hits.
        if (!candidate.includes("\uFE0F")) {
            const withVs = candidate + "\uFE0F";
            if (!out.includes(withVs)) {
                out.push(withVs);
            }
        }
    }
    return out.length > 0 ? out : [char];
}

// --- persistence --------------------------------------------------------------------

function safeStorage(): Storage | null {
    try {
        return typeof window !== "undefined" ? window.localStorage : null;
    } catch {
        return null;
    }
}

function sanitizeEntry(raw: unknown): EmojiAliasEntry | null {
    if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
        return null;
    }
    const record = raw as Record<string, unknown>;
    const aliases = Array.isArray(record.aliases)
        ? normalizeAliases(record.aliases.filter((x): x is string => typeof x === "string"))
        : [];
    const note = normalizeNote(record.note);
    if (aliases.length === 0 && note === "") {
        return null;
    }
    const updatedAt = typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt) ? record.updatedAt : 0;
    return { aliases, note, updatedAt };
}

function parseAliasEnvelope(raw: string | null): { map: EmojiAliasMap; version: number | null } {
    if (raw == null) {
        return { map: {}, version: null };
    }
    try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
            return { map: {}, version: null };
        }
        const envelope = parsed as Partial<StoredShape>;
        const version = typeof envelope.version === "number" ? envelope.version : null;
        // Unknown / future version: ignore the data but DO NOT overwrite it.
        if (version !== STORAGE_VERSION) {
            return { map: {}, version };
        }
        const byCharRaw = envelope.byChar;
        if (byCharRaw == null || typeof byCharRaw !== "object" || Array.isArray(byCharRaw)) {
            return { map: {}, version };
        }
        const result: EmojiAliasMap = {};
        for (const [char, value] of Object.entries(byCharRaw as Record<string, unknown>)) {
            if (char === "") {
                continue;
            }
            const entry = sanitizeEntry(value);
            if (entry != null) {
                result[char] = entry;
            }
        }
        return { map: result, version };
    } catch {
        return { map: {}, version: null };
    }
}

function readAliasMap(): { map: EmojiAliasMap; version: number | null } {
    const store = safeStorage();
    if (store == null) {
        return { map: {}, version: null };
    }
    try {
        return parseAliasEnvelope(store.getItem(EMOJI_ALIAS_STORAGE_KEY));
    } catch {
        return { map: {}, version: null };
    }
}

function writeEnvelope(store: Storage, map: EmojiAliasMap): void {
    if (Object.keys(map).length === 0) {
        store.removeItem(EMOJI_ALIAS_STORAGE_KEY);
        return;
    }
    const envelope: StoredShape = { version: STORAGE_VERSION, byChar: map };
    store.setItem(EMOJI_ALIAS_STORAGE_KEY, JSON.stringify(envelope));
}

// --- backend bridge -----------------------------------------------------------------

/**
 * Narrow view of the RPC surface this store needs. Resolved lazily so unit tests
 * (node, no renderer) and the DOM picker tests can run untouched; tests that
 * want to exercise the backend path inject a fake via
 * `__setEmojiAliasBackendForTests`.
 */
export interface EmojiAliasBackend {
    list(): Promise<EmojiAliasListResult>;
    set(req: EmojiAliasSetRequest): Promise<EmojiAliasSetResult>;
    remove(req: EmojiAliasRemoveRequest): Promise<EmojiAliasRemoveResult>;
}

let backendOverride: EmojiAliasBackend | null | undefined;
let backendPromise: Promise<EmojiAliasBackend | null> | null = null;

/** Test-only: inject (or clear) the backend without the dynamic import. */
export function __setEmojiAliasBackendForTests(backend: EmojiAliasBackend | null): void {
    backendOverride = backend;
    backendPromise = null;
}

function appRuntime(): boolean {
    return (
        typeof window !== "undefined" &&
        typeof (window as unknown as { document?: unknown }).document !== "undefined" &&
        typeof (window as unknown as { addEventListener?: unknown }).addEventListener === "function"
    );
}

async function getBackend(): Promise<EmojiAliasBackend | null> {
    if (backendOverride !== undefined) {
        return backendOverride;
    }
    if (!appRuntime()) {
        return null;
    }
    if (backendPromise == null) {
        backendPromise = (async () => {
            try {
                const [rpcapi, rpcutil] = await Promise.all([
                    import("@/app/store/wshclientapi"),
                    import("@/app/store/wshrpcutil"),
                ]);
                return {
                    list: () => rpcapi.RpcApi.EmojiAliasListCommand(rpcutil.TabRpcClient, {}, undefined),
                    set: (req) => rpcapi.RpcApi.EmojiAliasSetCommand(rpcutil.TabRpcClient, req, undefined),
                    remove: (req) => rpcapi.RpcApi.EmojiAliasRemoveCommand(rpcutil.TabRpcClient, req, undefined),
                };
            } catch {
                return null;
            }
        })();
    }
    return backendPromise;
}

function mapFromItems(items: EmojiAliasItem[] | null | undefined): EmojiAliasMap {
    const map: EmojiAliasMap = {};
    for (const item of items ?? []) {
        const char = item?.char;
        if (typeof char !== "string" || char === "") {
            continue;
        }
        const entry: EmojiAliasEntry = {
            aliases: normalizeAliases(Array.isArray(item.aliases) ? item.aliases : []),
            note: normalizeNote(item.note),
            updatedAt: typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
        };
        // The backend never stores an empty record, but be defensive: an empty
        // row must not shadow a real alias from another window's mirror.
        if (entry.aliases.length === 0 && entry.note === "") {
            continue;
        }
        map[char] = entry;
    }
    return map;
}

// --- store core ---------------------------------------------------------------------

// Stable snapshot identity between writes (useSyncExternalStore requirement).
let snapshot: EmojiAliasMap = {};
let snapshotVersion = 0;
let storageVersion: number | null = null;
let loaded = false;
const listeners = new Set<() => void>();
let storageListenerAttached = false;
let focusListenerAttached = false;
let hydrationStarted = false;
/** Chars with an in-flight optimistic write: hydration must not clobber them. */
const pendingChars = new Set<string>();
let migrated = false;

function load(): void {
    if (loaded) {
        return;
    }
    const read = readAliasMap();
    snapshot = read.map;
    storageVersion = read.version;
    loaded = true;
    void hydrateFromBackend();
}

function emit(): void {
    for (const listener of [...listeners]) {
        listener();
    }
}

function applySnapshot(next: EmojiAliasMap, bumpVersion: boolean): void {
    snapshot = next;
    if (bumpVersion) {
        snapshotVersion++;
    }
    emit();
}

/**
 * Pull the backend dictionary into memory: migrate unmatched localStorage
 * entries first, then replace the snapshot with the backend's view (keeping any
 * char that has an in-flight optimistic write). Failures are silent: the
 * localStorage snapshot stays usable (offline fallback).
 */
async function hydrateFromBackend(): Promise<void> {
    if (hydrationStarted) {
        return;
    }
    hydrationStarted = true;
    const backend = await getBackend();
    if (backend == null) {
        hydrationStarted = false;
        return;
    }
    try {
        const remote = mapFromItems((await backend.list())?.aliases);
        // A write is in flight: its optimistic value (or rollback) owns the
        // snapshot right now. Refresh later instead of racing it.
        if (pendingChars.size > 0) {
            hydrationStarted = false;
            return;
        }
        // Migration: replay localStorage entries the backend does not know yet,
        // then clear the key only after every replay succeeded (idempotent: a
        // later boot retries whatever failed).
        const local = readAliasMap();
        if (!migrated && local.version === STORAGE_VERSION) {
            const toReplay = Object.entries(local.map).filter(([char]) => remote[char] == null);
            let allOk = true;
            for (const [char, entry] of toReplay) {
                try {
                    const result = await backend.set({
                        char,
                        aliases: entry.aliases,
                        note: entry.note,
                    });
                    remote[char] = {
                        aliases: normalizeAliases(result?.aliases ?? entry.aliases),
                        note: normalizeNote(result?.note ?? entry.note),
                        updatedAt: typeof result?.updatedAt === "number" ? result.updatedAt : entry.updatedAt,
                    };
                } catch {
                    allOk = false;
                }
            }
            if (allOk) {
                const store = safeStorage();
                try {
                    store?.removeItem(EMOJI_ALIAS_STORAGE_KEY);
                } catch {
                    /* ignore: the key is only a cache now */
                }
                migrated = true;
            }
        }
        applySnapshot(remote, true);
    } catch {
        hydrationStarted = false; // allow a later focus refetch to retry
    }
}

function ensureStorageListener(): void {
    if (storageListenerAttached) {
        return;
    }
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
        return;
    }
    storageListenerAttached = true;
    window.addEventListener("storage", (event: StorageEvent) => {
        if (event.key !== EMOJI_ALIAS_STORAGE_KEY) {
            return;
        }
        if (event.storageArea != null && event.storageArea !== window.localStorage) {
            return;
        }
        const read = readAliasMap();
        snapshot = read.map;
        storageVersion = read.version;
        loaded = true;
        snapshotVersion++;
        emit();
    });
    // Cross-window safety net: refetch on focus (the backend may have been
    // written from a CLI/MCP call, which cannot touch localStorage).
    if (!focusListenerAttached) {
        focusListenerAttached = true;
        window.addEventListener("focus", () => {
            if (!loaded) {
                return;
            }
            hydrationStarted = false;
            void hydrateFromBackend();
        });
    }
}

/** Whole alias table (memory snapshot — never hits localStorage after first read). */
export function getEmojiAliasMap(): EmojiAliasMap {
    load();
    return snapshot;
}

/** Alias record for one emoji, with skin-tone / variation-selector fallback. */
export function getEmojiAlias(char: string): EmojiAliasEntry | null {
    load();
    for (const candidate of emojiBaseCandidates(char)) {
        const entry = snapshot[candidate];
        if (entry != null) {
            return entry;
        }
    }
    return null;
}

/** Monotonic counter — use as a `useMemo` dependency so writes invalidate derived lists. */
export function getEmojiAliasVersion(): number {
    return snapshotVersion;
}

export function subscribeEmojiAliases(listener: () => void): () => void {
    ensureStorageListener();
    load();
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/**
 * Local mirror write (cross-window `storage` event source + offline fallback).
 * The envelope is no longer the source of truth, but it stays byte-compatible
 * so an older build (or a rollback) still reads it.
 */
function persistMirror(next: EmojiAliasMap): void {
    const store = safeStorage();
    if (store == null) {
        return;
    }
    try {
        writeEnvelope(store, next);
        storageVersion = STORAGE_VERSION;
    } catch {
        /* storage full / private mode — keep the in-memory snapshot usable */
    }
}

async function pushSet(char: string, entry: EmojiAliasEntry, previous: EmojiAliasEntry | null): Promise<void> {
    const backend = await getBackend();
    if (backend == null) {
        pendingChars.delete(char);
        return;
    }
    try {
        const result = await backend.set({ char, aliases: entry.aliases, note: entry.note });
        if (result?.removed) {
            // The backend applied the "empty aliases + empty note = remove" rule
            // (should not happen here, but keep the snapshot honest).
            if (snapshot[char] != null) {
                const next = { ...snapshot };
                delete next[char];
                applySnapshot(next, true);
            }
            return;
        }
        if (result != null) {
            const adopted: EmojiAliasEntry = {
                aliases: normalizeAliases(result.aliases ?? entry.aliases),
                note: normalizeNote(result.note ?? entry.note),
                updatedAt: typeof result.updatedAt === "number" ? result.updatedAt : entry.updatedAt,
            };
            const current = snapshot[char];
            if (
                current == null ||
                current.updatedAt !== adopted.updatedAt ||
                current.note !== adopted.note ||
                current.aliases.join("\u0000") !== adopted.aliases.join("\u0000")
            ) {
                applySnapshot({ ...snapshot, [char]: adopted }, true);
            }
        }
    } catch {
        // Optimistic write failed: restore the pre-write value.
        const next = { ...snapshot };
        if (previous == null) {
            delete next[char];
        } else {
            next[char] = previous;
        }
        persistMirror(next);
        applySnapshot(next, true);
    } finally {
        pendingChars.delete(char);
    }
}

async function pushRemove(char: string, previous: EmojiAliasEntry | null): Promise<void> {
    const backend = await getBackend();
    if (backend == null) {
        pendingChars.delete(char);
        return;
    }
    try {
        await backend.remove({ char });
    } catch {
        if (previous != null) {
            persistMirror({ ...snapshot, [char]: previous });
            applySnapshot({ ...snapshot, [char]: previous }, true);
        }
    } finally {
        pendingChars.delete(char);
    }
}

/** Create/overwrite the alias record. Empty aliases + empty note removes it. */
export function setEmojiAliases(char: string, next: { aliases: readonly string[]; note?: string }): void {
    if (typeof char !== "string" || char === "") {
        return;
    }
    load();
    const aliases = normalizeAliases(next.aliases ?? []);
    const note = normalizeNote(next.note);
    const previous = snapshot[char] ?? null;
    const map: EmojiAliasMap = { ...snapshot };
    if (aliases.length === 0 && note === "") {
        delete map[char];
        pendingChars.add(char);
        persistMirror(map);
        applySnapshot(map, true);
        void pushSet(char, { aliases: [], note: "", updatedAt: 0 }, previous);
        return;
    }
    const entry: EmojiAliasEntry = { aliases, note, updatedAt: Date.now() };
    map[char] = entry;
    pendingChars.add(char);
    persistMirror(map);
    applySnapshot(map, true);
    void pushSet(char, entry, previous);
}

export function removeEmojiAliases(char: string): void {
    if (typeof char !== "string" || char === "") {
        return;
    }
    load();
    if (snapshot[char] == null) {
        return;
    }
    const previous = snapshot[char] ?? null;
    const map: EmojiAliasMap = { ...snapshot };
    delete map[char];
    pendingChars.add(char);
    persistMirror(map);
    applySnapshot(map, true);
    void pushRemove(char, previous);
}

/** True when the stored envelope version is not the one this build understands. */
export function isEmojiAliasStorageForeign(): boolean {
    load();
    return storageVersion != null && storageVersion !== STORAGE_VERSION;
}

// Test-only reset.
export function __resetEmojiAliasesForTests(): void {
    listeners.clear();
    storageListenerAttached = false;
    focusListenerAttached = false;
    hydrationStarted = false;
    pendingChars.clear();
    migrated = false;
    snapshot = {};
    snapshotVersion = 0;
    storageVersion = null;
    loaded = false;
    backendOverride = undefined;
    backendPromise = null;
    const store = safeStorage();
    try {
        store?.removeItem(EMOJI_ALIAS_STORAGE_KEY);
    } catch {
        /* ignore */
    }
}
