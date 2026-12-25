// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// ADE engineering helpers (Pack A4): pure predicates and aggregations over
// HubRecord[] for the Engineering Cockpit and Capability Map views.
// Zero React/DOM dependencies so every rule is unit-testable in isolation.
// State model mirrors pkg/hub EngineeringMeta: the orthogonal GateState
// (g1..g7 -> pass|human|drift|auto|na) is never flattened into RunState.

export type PulseKind = "all" | "human" | "g7" | "running" | "blocker" | "inbox";

export type GateChainState = "pass" | "human" | "drift" | "auto" | "na";

export type GateChainEntry = {
    key: string;
    label: string;
    state: GateChainState;
};

export type SubsystemHealth = "error" | "warning" | "accent";

export type SubsystemSummary = {
    id: string;
    name: string;
    health: SubsystemHealth;
    total: number;
    active: number;
    done: number;
    needHuman: number;
    blockers: number;
    specs: number;
};

export type SubsystemGroupResult = {
    subsystems: SubsystemSummary[];
    autoMappedPct: number;
    totalEngineering: number;
};

export type EngineeringPulseCounts = {
    human: number;
    g7: number;
    running: number;
    blocker: number;
    inbox: number;
};

export type EngineeringStatusFilter = "actionable" | "all" | "done";

export type EngineeringFilterOptions = {
    subsystem?: string;
    pulse?: PulseKind;
    statusFilter?: EngineeringStatusFilter;
    query?: string;
};

export type EvolutionTimelineEntry = {
    record: HubRecord;
    subsystem: string;
    atMs: number;
};

// Gates that always require a human signature: never auto-signed by agents.
export const HUMAN_GATES: readonly string[] = ["g1", "g3", "g4", "g6"];

export const GATE_KEYS: readonly string[] = ["g1", "g2", "g3", "g4", "g5", "g6", "g7"];

// Records collapsed into this pseudo-subsystem are "orphans": no touch-path
// mapping resolved (legacy map.html pushed 78.7% of items here).
export const ORPHAN_SUBSYSTEM = "_orphan";

// Terminal states per the loop run-state contract: an item in one of these
// no longer blocks a release.
const TERMINAL_STATES: readonly string[] = ["done", "accepted", "released"];

export function isEngineeringRecord(r: HubRecord): boolean {
    return r.engineering != null || r.type === "work_item";
}

// Cockpit scope: engineering records plus the gate/approval/inbox cards that
// surface through the approval desk but still need cockpit-grade inspection.
export function isCockpitRecord(r: HubRecord): boolean {
    return (
        isEngineeringRecord(r) ||
        needsHumanDecision(r) ||
        needsG7Accept(r) ||
        r.type === "inbox"
    );
}

export function needsHumanDecision(r: HubRecord): boolean {
    if (r.type === "gate" && r.status === "pending") {
        return true;
    }
    const e = r.engineering;
    if (e == null) {
        return false;
    }
    if (e.parkReason === "human-wall") {
        return true;
    }
    if (e.prdDrift === true) {
        return true;
    }
    const gates = e.gates;
    if (gates == null) {
        return false;
    }
    return HUMAN_GATES.some((k) => gates[k] === "human" || gates[k] === "drift");
}

export function needsG7Accept(r: HubRecord): boolean {
    if (r.type === "approval" && r.status === "pending") {
        return true;
    }
    return r.engineering?.runState === "green";
}

export function isEngineeringDone(r: HubRecord): boolean {
    if (TERMINAL_STATES.indexOf(r.status) >= 0) {
        return true;
    }
    const runState = r.engineering?.runState;
    return runState != null && TERMINAL_STATES.indexOf(runState) >= 0;
}

export function isReleaseBlocker(r: HubRecord): boolean {
    const sev = r.engineering?.severity;
    if (sev !== "S0" && sev !== "S1") {
        return false;
    }
    return !isEngineeringDone(r);
}

export function isRunningOrQueued(r: HubRecord): boolean {
    const rs = r.engineering?.runState;
    return rs === "running" || rs === "queued" || rs === "committed";
}

export function classifyEngineeringPulses(records: HubRecord[]): EngineeringPulseCounts {
    const counts: EngineeringPulseCounts = { human: 0, g7: 0, running: 0, blocker: 0, inbox: 0 };
    for (const r of records) {
        if (needsHumanDecision(r)) counts.human++;
        if (needsG7Accept(r)) counts.g7++;
        if (isRunningOrQueued(r)) counts.running++;
        if (isReleaseBlocker(r)) counts.blocker++;
        if (r.type === "inbox") counts.inbox++;
    }
    return counts;
}

// Resolve the auto-mapped subsystem for a record; anything without a usable
// mapping lands in ORPHAN_SUBSYSTEM so it stays visible instead of silently
// disappearing (the legacy map.html failure mode).
export function subsystemOf(r: HubRecord): string {
    const raw = (r.engineering?.subsystem ?? "").trim();
    if (raw === "" || raw === "_orphan" || raw === "_unassigned") {
        return ORPHAN_SUBSYSTEM;
    }
    if (r.engineering?.mappedBy === "unassigned") {
        return ORPHAN_SUBSYSTEM;
    }
    return raw;
}

export function groupBySubsystem(records: HubRecord[]): SubsystemGroupResult {
    const engineering = records.filter(isEngineeringRecord);
    const groups = new Map<string, HubRecord[]>();
    for (const r of engineering) {
        const key = subsystemOf(r);
        const list = groups.get(key);
        if (list != null) {
            list.push(r);
        } else {
            groups.set(key, [r]);
        }
    }

    const healthRank: Record<SubsystemHealth, number> = { error: 0, warning: 1, accent: 2 };
    const subsystems: SubsystemSummary[] = [];
    for (const [id, recs] of groups) {
        let active = 0;
        let done = 0;
        let needHuman = 0;
        let blockers = 0;
        const specs = new Set<string>();
        for (const r of recs) {
            if (isEngineeringDone(r)) {
                done++;
            } else {
                active++;
            }
            if (needsHumanDecision(r)) needHuman++;
            if (isReleaseBlocker(r)) blockers++;
            for (const s of r.engineering?.matchedSpecs ?? []) {
                specs.add(s);
            }
        }
        const health: SubsystemHealth = blockers > 0 ? "error" : needHuman > 0 ? "warning" : "accent";
        subsystems.push({
            id,
            name: id,
            health,
            total: recs.length,
            active,
            done,
            needHuman,
            blockers,
            specs: specs.size,
        });
    }
    subsystems.sort(
        (a, b) =>
            healthRank[a.health] - healthRank[b.health] ||
            b.active - a.active ||
            a.id.localeCompare(b.id)
    );

    const totalEngineering = engineering.length;
    const orphanCount = groups.get(ORPHAN_SUBSYSTEM)?.length ?? 0;
    const autoMapped = totalEngineering - orphanCount;
    const autoMappedPct =
        totalEngineering === 0 ? 0 : Math.round((autoMapped / totalEngineering) * 100);
    return { subsystems, autoMappedPct, totalEngineering };
}

const GATE_STATE_ALIASES: Record<string, GateChainState> = {
    pass: "pass",
    ok: "pass",
    done: "pass",
    signed: "pass",
    clear: "pass",
    human: "human",
    pending: "human",
    wait: "human",
    drift: "drift",
    auto: "auto",
    na: "na",
};

// Fixed 7-entry chain [g1..g7]; missing/unknown values render as "na" so the
// matrix never collapses back into a single red/green dot.
export function formatGateChain(gates?: Record<string, string>): GateChainEntry[] {
    return GATE_KEYS.map((key, idx) => {
        const raw = gates?.[key];
        let state: GateChainState = "na";
        if (raw != null && raw !== "") {
            state = GATE_STATE_ALIASES[raw.toLowerCase()] ?? "na";
        }
        return { key, label: `G${idx + 1}`, state };
    });
}

export function filterEngineeringRecords(
    records: HubRecord[],
    opts: EngineeringFilterOptions
): HubRecord[] {
    const subsystem = opts.subsystem?.trim() ?? "";
    const pulse = opts.pulse ?? "all";
    const statusFilter = opts.statusFilter ?? "all";
    const q = (opts.query ?? "").trim().toLowerCase();

    return records.filter((r) => {
        if (subsystem !== "" && subsystem !== "all" && subsystemOf(r) !== subsystem) {
            return false;
        }
        switch (pulse) {
            case "human":
                if (!needsHumanDecision(r)) return false;
                break;
            case "g7":
                if (!needsG7Accept(r)) return false;
                break;
            case "running":
                if (!isRunningOrQueued(r)) return false;
                break;
            case "blocker":
                if (!isReleaseBlocker(r)) return false;
                break;
            case "inbox":
                if (r.type !== "inbox") return false;
                break;
            case "all":
            default:
                break;
        }
        switch (statusFilter) {
            case "actionable":
                if (isEngineeringDone(r)) return false;
                break;
            case "done":
                if (!isEngineeringDone(r)) return false;
                break;
            case "all":
            default:
                break;
        }
        if (q !== "") {
            const e = r.engineering;
            const hay = [
                r.id,
                r.title,
                r.summary ?? "",
                subsystemOf(r),
                e?.itemId ?? "",
                e?.subsystem ?? "",
                ...(e?.touch ?? []),
                ...(e?.matchedSpecs ?? []),
            ]
                .join(" ")
                .toLowerCase();
            if (hay.indexOf(q) < 0) {
                return false;
            }
        }
        return true;
    });
}

// Active Evolution Timeline: active items plus anything touched inside the
// trailing window (default 30 days), newest first. Historical zombie rows
// (long-done items) are filtered out of the Capability Map timeline.
export function buildEvolutionTimeline(
    records: HubRecord[],
    opts?: { now?: number; days?: number }
): EvolutionTimelineEntry[] {
    const now = opts?.now ?? Date.now();
    const days = opts?.days ?? 30;
    const windowMs = days * 24 * 60 * 60 * 1000;
    return records
        .filter(isEngineeringRecord)
        .map((r) => ({
            record: r,
            subsystem: subsystemOf(r),
            atMs: Date.parse(r.updatedAt ?? "") || 0,
        }))
        .filter((entry) => !isEngineeringDone(entry.record) || (entry.atMs > 0 && now - entry.atMs <= windowMs))
        .sort((a, b) => b.atMs - a.atMs);
}
