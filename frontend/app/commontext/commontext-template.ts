// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// ADE CommonText SOP variable interpolation engine (Pack A5): a pure,
// zero-DOM / zero-RPC template renderer for dispatching prompts to Hero bots.
//
// Security invariant: rendering is a static regex allowlist replacement only.
// NEVER use `eval` / `new Function` here — the variable surface is fixed by
// AdeTemplateContext and cannot be extended at runtime by template authors.

export type AdeTemplateContext = {
    item: {
        id: string;
        title: string;
        type: string;
        priority: string;
        severity: string;
        subsystem: string;
        /** Comma-joined touch whitelist paths (design §5.1: 逗号拼接白名单路径). */
        touch: string;
        gateState: string;
        runState: string;
        proveEvidence: string;
    };
    trellis: {
        task: string;
        /** Newline-joined `.trellis/spec/**` paths matched for the record. */
        specs: string;
    };
    project: string;
};

/**
 * The full standard variable dictionary. `renderAdeTemplate` resolves keys
 * against exactly this surface — anything else stays verbatim.
 */
export const AdeTemplateVariableKeys: readonly string[] = [
    "item.id",
    "item.title",
    "item.type",
    "item.priority",
    "item.severity",
    "item.subsystem",
    "item.touch",
    "item.gateState",
    "item.runState",
    "item.proveEvidence",
    "trellis.task",
    "trellis.specs",
    "project",
];

const TEMPLATE_VAR_RE = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

/**
 * Extract the standard ADE template context from a HubRecord. Missing
 * engineering metadata collapses to "" — those variables then surface as
 * missing (kept verbatim) instead of inventing values.
 */
export function buildAdeTemplateContext(rec: HubRecord): AdeTemplateContext {
    const e = rec.engineering;
    return {
        item: {
            id: rec.id ?? "",
            title: rec.title ?? "",
            // Prefer the engineering item type ("bug" / "feature") over the
            // generic record type ("work_item"): prompts care about the work,
            // not the hub plumbing.
            type: e?.itemType || rec.type || "",
            priority: e?.priority ?? "",
            severity: e?.severity ?? "",
            subsystem: e?.subsystem ?? "",
            touch: (e?.touch ?? []).join(", "),
            gateState: e?.gateState ?? "",
            runState: e?.runState ?? "",
            proveEvidence: e?.proveEvidence ?? "",
        },
        trellis: {
            task: e?.trellisTask ?? "",
            specs: (e?.matchedSpecs ?? []).join("\n"),
        },
        project: rec.project ?? "",
    };
}

function flattenAdeTemplateContext(ctx: AdeTemplateContext): Record<string, string> {
    return {
        "item.id": ctx.item.id,
        "item.title": ctx.item.title,
        "item.type": ctx.item.type,
        "item.priority": ctx.item.priority,
        "item.severity": ctx.item.severity,
        "item.subsystem": ctx.item.subsystem,
        "item.touch": ctx.item.touch,
        "item.gateState": ctx.item.gateState,
        "item.runState": ctx.item.runState,
        "item.proveEvidence": ctx.item.proveEvidence,
        "trellis.task": ctx.trellis.task,
        "trellis.specs": ctx.trellis.specs,
        project: ctx.project,
    };
}

export type RenderedAdeTemplate = {
    text: string;
    /** Variables that were replaced, in first-appearance order (deduped). */
    replacedVars: string[];
    /**
     * Variables that stayed verbatim — either outside the allowlist or
     * resolving to an empty value. The `{{key}}` placeholder is preserved
     * byte-for-byte so the caller can hint without mutating the prompt.
     */
    missingVars: string[];
};

/**
 * Replace `{{key}}` placeholders against the allowlisted context map.
 * Unknown or empty variables are left verbatim and recorded in missingVars;
 * everything else (CJK, newlines, markdown fences, special chars) passes
 * through byte-for-byte because only the matched placeholder is touched.
 */
export function renderAdeTemplate(body: string, ctx: AdeTemplateContext): RenderedAdeTemplate {
    const map = flattenAdeTemplateContext(ctx);
    const replacedVars: string[] = [];
    const missingVars: string[] = [];
    const text = body.replace(TEMPLATE_VAR_RE, (match, key: string) => {
        const value = Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
        if (typeof value === "string" && value !== "") {
            if (!replacedVars.includes(key)) {
                replacedVars.push(key);
            }
            return value;
        }
        if (!missingVars.includes(key)) {
            missingVars.push(key);
        }
        return match;
    });
    return { text, replacedVars, missingVars };
}

export type TemplateLike = {
    title?: string;
    text?: string;
    tags?: string[];
    pendingReview?: boolean;
};

const GATE_KEYS_FOR_STAGES: readonly string[] = ["g1", "g2", "g3", "g4", "g5", "g6", "g7"];

/**
 * Engineering stage tags relevant for template recommendation
 * (design §5.1): `g2`, `g7`, `g8`, `review`, `loop`, `spec`.
 */
export function engineeringStageTags(rec: HubRecord): string[] {
    const tags = new Set<string>();
    const e = rec.engineering;
    const runState = e?.runState ?? "";
    // blocked:g2 / idle packs are waiting on the G2 instrument gate.
    if (runState === "idle" || runState === "blocked:g2" || runState === "blocked") {
        tags.add("g2");
    }
    if (runState === "green") {
        tags.add("g7");
    }
    if (runState === "parked") {
        tags.add("g8");
    }
    const gates = e?.gates;
    if (gates != null) {
        for (const key of GATE_KEYS_FOR_STAGES) {
            const state = gates[key];
            if (state === "human" || state === "drift") {
                tags.add(key);
            }
        }
    }
    if (rec.type === "review" || rec.status === "review") {
        tags.add("review");
    }
    if (rec.type === "work_item" || rec.sourceId.toLowerCase().includes("loop")) {
        tags.add("loop");
    }
    if ((e?.matchedSpecs ?? []).length > 0 || (e?.trellisTask ?? "") !== "") {
        tags.add("spec");
    }
    return Array.from(tags);
}

/**
 * Rank templates for a work item: stage-matching templates first (a `#g2`
 * template beats everything while the record is blocked on G2), then
 * approved (`!pendingReview`) cards before pending ones. Sort is stable, so
 * equal-rank templates keep their incoming order.
 */
export function recommendTemplatesForRecord<T extends TemplateLike>(rec: HubRecord, templates: T[]): T[] {
    const stageTags = engineeringStageTags(rec).map((tag) => tag.toLowerCase());
    const haystackOf = (tpl: T): string =>
        [tpl.title ?? "", tpl.text ?? "", ...(tpl.tags ?? [])].join("\n").toLowerCase();
    const scoreOf = (tpl: T): number => {
        const hay = haystackOf(tpl);
        let score = 0;
        for (const tag of stageTags) {
            if (hay.includes(`#${tag}`)) {
                score += 2;
            } else if (hay.includes(tag)) {
                score += 1;
            }
        }
        return score;
    };
    const pendingRank = (tpl: T): number => (tpl.pendingReview === true ? 1 : 0);
    return [...templates].sort((a, b) => scoreOf(b) - scoreOf(a) || pendingRank(a) - pendingRank(b));
}
