// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { __resetTabNameMeasureCacheForTests, measureTabNameWidth } from "./tab-name-measure";

describe("tab name measurement (jsdom: canvas fallback)", () => {
    it("returns a positive estimate without a canvas context", () => {
        __resetTabNameMeasureCacheForTests();
        expect(measureTabNameWidth("work")).toBeGreaterThan(0);
    });

    it("grows with text length and caches per text", () => {
        __resetTabNameMeasureCacheForTests();
        const short = measureTabNameWidth("a");
        const long = measureTabNameWidth("aaaaaaaaaaaaaa");
        expect(long).toBeGreaterThan(short);
        expect(measureTabNameWidth("aaaaaaaaaaaaaa")).toBe(long);
    });
});
