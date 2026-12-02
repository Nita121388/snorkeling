// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { normalizeAliasNote, normalizeAliases } from "./emoji-aliases";

// Golden-vector twin test: this file reads the SAME JSON fixture the Go twin
// reads (pkg/aisessions/emoji_alias_golden_test.go reads
// fixtures/emoji-alias-golden.json), so the two normalization implementations
// cannot drift apart silently. Only cases where both sides agree on behavior
// belong in the fixture (the TS side silently truncates over-limit input while
// the Go side rejects it — those cases live in each side's own unit tests).

interface AliasCase {
    name: string;
    input: string[];
    expect: string[];
}

interface NoteCase {
    name: string;
    input: string;
    expect: string;
}

interface GoldenFixture {
    cases: AliasCase[];
    noteCases: NoteCase[];
}

const fixturePath = fileURLToPath(new URL("../../../../pkg/aisessions/fixtures/emoji-alias-golden.json", import.meta.url));
const golden: GoldenFixture = JSON.parse(readFileSync(fixturePath, "utf8"));

describe("emoji alias golden vectors (shared with Go)", () => {
    it("fixture loads with at least one vector of each kind", () => {
        expect(golden.cases.length).toBeGreaterThan(0);
        expect(golden.noteCases.length).toBeGreaterThan(0);
    });

    for (const vector of golden.cases) {
        it(`aliases: ${vector.name}`, () => {
            expect(normalizeAliases(vector.input)).toEqual(vector.expect);
        });
    }

    for (const vector of golden.noteCases) {
        it(`note: ${vector.name}`, () => {
            expect(normalizeAliasNote(vector.input)).toBe(vector.expect);
        });
    }
});
