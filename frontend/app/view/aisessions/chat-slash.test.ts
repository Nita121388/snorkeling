// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    BUILTIN_SLASH_COMMANDS,
    filterSlashItems,
    mergeLocalSkills,
    mergeSlashItems,
    parseSlashQuery,
    slashSourceLabel,
} from "./chat-slash";

describe("parseSlashQuery", () => {
    it("extracts query from leading slash input", () => {
        expect(parseSlashQuery("/ski")).toBe("ski");
        expect(parseSlashQuery("/")).toBe("");
    });

    it("returns null once the message leaves pure-command shape", () => {
        expect(parseSlashQuery("hello /world")).toBeNull();
        expect(parseSlashQuery("/model high")).toBeNull(); // space = args typed
        expect(parseSlashQuery("/multi\nline")).toBeNull();
        expect(parseSlashQuery("")).toBeNull();
    });
});

describe("filterSlashItems", () => {
    const items = [{ name: "skill:brave-search" }, { name: "Model" }, { name: "compact" }];

    it("is case-insensitive prefix match", () => {
        expect(filterSlashItems(items, "mod").map((i) => i.name)).toEqual(["Model"]);
        expect(filterSlashItems(items, "SKILL:b").map((i) => i.name)).toEqual(["skill:brave-search"]);
    });

    it("returns everything for empty query", () => {
        expect(filterSlashItems(items, "")).toHaveLength(3);
    });
});

describe("mergeSlashItems", () => {
    it("puts builtins first and sorts dynamic commands by name", () => {
        const merged = mergeSlashItems([{ name: "zeta" }, { name: "alpha" }]);
        expect(merged.slice(0, BUILTIN_SLASH_COMMANDS.length).map((i) => i.source)).toEqual(["gui", "gui", "gui"]);
        expect(merged.map((i) => i.name)).toEqual(["model", "think", "compact", "alpha", "zeta"]);
    });

    it("does not mutate the dynamic input array", () => {
        const dynamic = [{ name: "b" }, { name: "a" }];
        mergeSlashItems(dynamic);
        expect(dynamic.map((i) => i.name)).toEqual(["b", "a"]);
    });
});

describe("mergeLocalSkills", () => {
    it("keeps dynamic entries and appends locals after them", () => {
        const dynamic = [{ name: "zeta", source: "prompt" }];
        const locals = [{ name: "alpha" }];
        const merged = mergeLocalSkills(dynamic, locals);
        expect(merged.map((i) => i.name)).toEqual(["zeta", "alpha"]);
        expect(merged[0].source).toBe("prompt");
    });

    it("dynamic wins on case-insensitive name collisions", () => {
        const dynamic = [{ name: "Skill:Brave", source: "skill" }];
        const locals = [{ name: "skill:brave", description: "local copy" }];
        const merged = mergeLocalSkills(dynamic, locals);
        expect(merged).toHaveLength(1);
        expect(merged[0].name).toBe("Skill:Brave");
    });

    it("tags local entries missing a source as skill", () => {
        const merged = mergeLocalSkills([], [{ name: "research" }]);
        expect(merged).toEqual([{ name: "research", source: "skill" }]);
    });

    it("preserves an explicit local source and does not mutate inputs", () => {
        const dynamic = [{ name: "a" }];
        const locals = [{ name: "b", source: "extension" }];
        const merged = mergeLocalSkills(dynamic, locals);
        expect(merged[1].source).toBe("extension");
        expect(dynamic).toEqual([{ name: "a" }]);
        expect(locals).toEqual([{ name: "b", source: "extension" }]);
    });

    it("dedupes local entries against each other case-insensitively", () => {
        const merged = mergeLocalSkills([], [
            { name: "Search" },
            { name: "search", description: "dup" },
        ]);
        expect(merged).toEqual([{ name: "Search", source: "skill" }]);
    });

    it("returns empty for empty inputs", () => {
        expect(mergeLocalSkills([], [])).toEqual([]);
    });
});

describe("slashSourceLabel", () => {
    it("maps known sources to badges", () => {
        expect(slashSourceLabel("extension")).toBe("Extension");
        expect(slashSourceLabel("prompt")).toBe("Template");
        expect(slashSourceLabel("skill")).toBe("Skill");
        expect(slashSourceLabel("gui")).toBe("");
        expect(slashSourceLabel(undefined)).toBe("");
    });
});
