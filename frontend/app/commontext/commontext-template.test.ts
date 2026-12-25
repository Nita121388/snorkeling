// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    AdeTemplateVariableKeys,
    buildAdeTemplateContext,
    engineeringStageTags,
    recommendTemplatesForRecord,
    renderAdeTemplate,
} from "./commontext-template";

function rec(partial: Partial<HubRecord> & { id: string }): HubRecord {
    return {
        title: partial.id,
        type: "work_item",
        sourceId: "proj-loop",
        status: "doing",
        sourceUri: "loop/items/" + partial.id + ".md",
        rev: 1,
        ...partial,
    } as HubRecord;
}

const fullRec = rec({
    id: "wi-101",
    title: "修复部署冻结判定",
    project: "snorkeling",
    heroId: "nita",
    engineering: {
        itemId: "N-2001",
        itemType: "bug",
        priority: "P0",
        severity: "S1",
        subsystem: "pkg/hub",
        gateState: "clear",
        runState: "blocked:g2",
        touch: ["pkg/hub/types.go", "pkg/hub/adapter_loop.go"],
        trellisTask: ".trellis/tasks/N-2001",
        matchedSpecs: [".trellis/spec/backend/hub-contract.md", ".trellis/spec/backend/loop-contract.md"],
        proveEvidence: "vitest: 62 pass / tsc: 62 baseline",
    },
});

const fullCtx = buildAdeTemplateContext(fullRec);

describe("buildAdeTemplateContext", () => {
    it("extracts all 13 standard variables from a fully populated record", () => {
        expect(fullCtx).toEqual({
            item: {
                id: "wi-101",
                title: "修复部署冻结判定",
                type: "bug",
                priority: "P0",
                severity: "S1",
                subsystem: "pkg/hub",
                touch: "pkg/hub/types.go, pkg/hub/adapter_loop.go",
                gateState: "clear",
                runState: "blocked:g2",
                proveEvidence: "vitest: 62 pass / tsc: 62 baseline",
            },
            trellis: {
                task: ".trellis/tasks/N-2001",
                specs: ".trellis/spec/backend/hub-contract.md\n.trellis/spec/backend/loop-contract.md",
            },
            project: "snorkeling",
        });
    });

    it("collapses missing engineering metadata to empty strings", () => {
        const ctx = buildAdeTemplateContext(rec({ id: "wi-empty" }));
        expect(ctx.item.subsystem).toBe("");
        expect(ctx.item.touch).toBe("");
        expect(ctx.item.proveEvidence).toBe("");
        expect(ctx.trellis.task).toBe("");
        expect(ctx.trellis.specs).toBe("");
        expect(ctx.project).toBe("");
        // record-level fields still flow through
        expect(ctx.item.id).toBe("wi-empty");
        expect(ctx.item.type).toBe("work_item");
    });

    it("prefers engineering itemType over the generic record type", () => {
        expect(fullCtx.item.type).toBe("bug");
        expect(buildAdeTemplateContext(rec({ id: "x" })).item.type).toBe("work_item");
    });
});

describe("renderAdeTemplate", () => {
    it("replaces every one of the 13 standard variables", () => {
        const body = [
            "- id: {{item.id}}",
            "- title: {{item.title}}",
            "- type: {{item.type}}",
            "- priority: {{item.priority}}",
            "- severity: {{item.severity}}",
            "- subsystem: {{item.subsystem}}",
            "- touch: {{item.touch}}",
            "- gateState: {{item.gateState}}",
            "- runState: {{item.runState}}",
            "- prove: {{item.proveEvidence}}",
            "- task: {{trellis.task}}",
            "- specs: {{trellis.specs}}",
            "- project: {{project}}",
        ].join("\n");
        const result = renderAdeTemplate(body, fullCtx);
        expect(result.missingVars).toEqual([]);
        expect(result.replacedVars).toEqual(AdeTemplateVariableKeys);
        expect(result.text).toContain("id: wi-101");
        expect(result.text).toContain("title: 修复部署冻结判定");
        expect(result.text).toContain("type: bug");
        expect(result.text).toContain("priority: P0");
        expect(result.text).toContain("severity: S1");
        expect(result.text).toContain("subsystem: pkg/hub");
        expect(result.text).toContain("touch: pkg/hub/types.go, pkg/hub/adapter_loop.go");
        expect(result.text).toContain("gateState: clear");
        expect(result.text).toContain("runState: blocked:g2");
        expect(result.text).toContain("prove: vitest: 62 pass / tsc: 62 baseline");
        expect(result.text).toContain("task: .trellis/tasks/N-2001");
        expect(result.text).toContain("specs: .trellis/spec/backend/hub-contract.md\n.trellis/spec/backend/loop-contract.md");
        expect(result.text).toContain("project: snorkeling");
    });

    it("leaves unknown variables verbatim and reports them in missingVars", () => {
        const result = renderAdeTemplate("hi {{custom}} and {{item.nope}} and {{user.name}}", fullCtx);
        expect(result.text).toBe("hi {{custom}} and {{item.nope}} and {{user.name}}");
        expect(result.replacedVars).toEqual([]);
        expect(result.missingVars).toEqual(["custom", "item.nope", "user.name"]);
    });

    it("leaves empty-valued variables verbatim (empty = missing)", () => {
        const ctx = buildAdeTemplateContext(rec({ id: "wi-empty", project: "snorkeling" }));
        const result = renderAdeTemplate("[{{item.severity}}] {{project}} {{trellis.specs}}", ctx);
        expect(result.text).toBe("[{{item.severity}}] snorkeling {{trellis.specs}}");
        expect(result.replacedVars).toEqual(["project"]);
        expect(result.missingVars).toEqual(["item.severity", "trellis.specs"]);
    });

    it("supports whitespace inside the braces and dedupes repeated variables", () => {
        const result = renderAdeTemplate("{{ item.title }} / {{item.title}}", fullCtx);
        expect(result.text).toBe("修复部署冻结判定 / 修复部署冻结判定");
        expect(result.replacedVars).toEqual(["item.title"]);
    });

    it("ignores non-variable brace constructs without touching them", () => {
        const body = "json {\"a\":1} and {single} and {{ spaced key! }} stay";
        const result = renderAdeTemplate(body, fullCtx);
        expect(result.text).toBe(body);
        expect(result.missingVars).toEqual([]);
    });

    it("preserves CJK, newlines, markdown code fences and special chars byte-for-byte", () => {
        const body = [
            "# 任务：{{item.title}} 🚀",
            "",
            "```go",
            "func main() {",
            "\tfmt.Println(\"{{item.subsystem}}\") // <>&\"'",
            "}",
            "```",
            "",
            "— 中文：标点《》「」，换行 \\n 转义与 $variable 保持原样 —",
        ].join("\n");
        const result = renderAdeTemplate(body, fullCtx);
        expect(result.text).toBe(
            [
                "# 任务：修复部署冻结判定 🚀",
                "",
                "```go",
                "func main() {",
                '\tfmt.Println("pkg/hub") // <>&"\'',
                "}",
                "```",
                "",
                "— 中文：标点《》「」，换行 \\n 转义与 $variable 保持原样 —",
            ].join("\n")
        );
        expect(result.missingVars).toEqual([]);
        expect(result.replacedVars).toEqual(["item.title", "item.subsystem"]);
    });

    it("returns an unchanged string and empty arrays for a body without placeholders", () => {
        const result = renderAdeTemplate("plain body — no vars 中文", fullCtx);
        expect(result).toEqual({ text: "plain body — no vars 中文", replacedVars: [], missingVars: [] });
    });
});

describe("engineeringStageTags", () => {
    it("derives stage tags from run state, gates, type and specs", () => {
        expect(engineeringStageTags(fullRec)).toEqual(
            expect.arrayContaining(["g2", "loop", "spec"])
        );
        const green = rec({
            id: "wi-green",
            engineering: { runState: "green", matchedSpecs: [".trellis/spec/x.md"] },
        });
        expect(engineeringStageTags(green)).toEqual(expect.arrayContaining(["g7", "loop", "spec"]));
        const parked = rec({ id: "wi-parked", engineering: { runState: "parked" } });
        expect(engineeringStageTags(parked)).toEqual(expect.arrayContaining(["g8", "loop"]));
        const reviewRec = rec({ id: "wi-review", type: "review", status: "review" });
        expect(engineeringStageTags(reviewRec)).toContain("review");
        const humanG3 = rec({
            id: "wi-g3",
            engineering: { gates: { g3: "human" } },
        });
        expect(engineeringStageTags(humanG3)).toContain("g3");
    });
});

describe("recommendTemplatesForRecord", () => {
    const templates = [
        { title: "G7 acceptance SOP", text: "请走 G7 验收流程", tags: ["#g7"] },
        { title: "G2 red-light SOP", text: "G2 红灯重跑判据", tags: ["#g2"], pendingReview: true },
        { title: "G2 idle SOP", text: "从 G2 开始取件", tags: ["#g2", "#loop"] },
        { title: "G8 parked SOP", text: "parked 包处理", tags: ["#g8"] },
        { title: "Generic kickoff", text: "通用开工提示", tags: [] },
    ];

    it("ranks stage-matching templates first, approved before pending", () => {
        const ranked = recommendTemplatesForRecord(fullRec, templates);
        // #g2 + #loop both match: "G2 idle SOP" (approved) beats the pending #g2 card;
        // the three 0-score templates keep their incoming (stable) order.
        expect(ranked.map((t) => t.title)).toEqual([
            "G2 idle SOP",
            "G2 red-light SOP",
            "G7 acceptance SOP",
            "G8 parked SOP",
            "Generic kickoff",
        ]);
    });

    it("prefers approved cards even inside the same stage bucket", () => {
        const pendingFirst = [
            { title: "pending g2", tags: ["#g2"], pendingReview: true },
            { title: "approved g2", tags: ["#g2"] },
        ];
        const ranked = recommendTemplatesForRecord(fullRec, pendingFirst);
        expect(ranked.map((t) => t.title)).toEqual(["approved g2", "pending g2"]);
    });

    it("re-ranks when the record moves to a different stage", () => {
        const greenRec = rec({ id: "wi-green", engineering: { runState: "green" } });
        const ranked = recommendTemplatesForRecord(greenRec, templates);
        expect(ranked[0].title).toBe("G7 acceptance SOP");
    });

    it("matches stage tags found in the template text, not just tags[]", () => {
        const textOnly = [{ title: "note", text: "先把 G8 双提案写出来", tags: [] }];
        const ranked = recommendTemplatesForRecord(rec({ id: "wi-p", engineering: { runState: "parked" } }), textOnly);
        expect(ranked[0].title).toBe("note");
    });

    it("keeps the incoming order for equal-rank templates (stable sort)", () => {
        const equal = [
            { title: "b", tags: [] },
            { title: "a", tags: [] },
        ];
        const ranked = recommendTemplatesForRecord(fullRec, equal);
        expect(ranked.map((t) => t.title)).toEqual(["b", "a"]);
    });

    it("returns an empty array for an empty template list", () => {
        expect(recommendTemplatesForRecord(fullRec, [])).toEqual([]);
    });
});
