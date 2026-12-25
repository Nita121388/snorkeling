// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    ORPHAN_SUBSYSTEM,
    buildEvolutionTimeline,
    classifyEngineeringPulses,
    filterEngineeringRecords,
    formatGateChain,
    groupBySubsystem,
    isEngineeringDone,
    isEngineeringRecord,
    isReleaseBlocker,
    isRunningOrQueued,
    needsG7Accept,
    needsHumanDecision,
    subsystemOf,
} from "./hub-engineering-utils";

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

const humanWall = rec({
    id: "wi-human",
    title: "Decide rollback path",
    type: "work_item",
    engineering: {
        itemId: "N-2001",
        itemType: "bug",
        priority: "P0",
        severity: "S1",
        subsystem: "pkg/hub",
        mappedBy: "touch:path-heuristic",
        gateState: "clear",
        runState: "parked",
        parkReason: "human-wall",
        gates: { g1: "pass", g2: "pass", g3: "human", g4: "na", g5: "na", g6: "na", g7: "na" },
        ask: "Roll back or patch forward?",
        options: ["Roll back", "Patch forward"],
        touch: ["pkg/hub/types.go"],
        trellisTask: ".trellis/tasks/N-2001",
        matchedSpecs: [".trellis/spec/backend/hub-contract.md"],
    },
    updatedAt: "2026-12-20T10:00:00Z",
});

const driftGate = rec({
    id: "wi-drift",
    title: "Re-sign G1 after PRD edit",
    type: "work_item",
    status: "pending",
    engineering: {
        itemId: "N-2002",
        itemType: "feature",
        priority: "P1",
        subsystem: "pkg/hub",
        mappedBy: "touch:trellis-spec",
        gateState: "blocked:g1",
        runState: "idle",
        prdDrift: true,
        gates: { g1: "drift", g2: "auto", g3: "na" },
        touch: ["pkg/hub/adapter_loop.go"],
        matchedSpecs: [".trellis/spec/guides/day-night-loop-contract.md"],
    },
    updatedAt: "2026-12-21T08:00:00Z",
});

const runningItem = rec({
    id: "wi-running",
    title: "Wire cockpit view",
    engineering: {
        itemId: "N-2003",
        itemType: "feature",
        priority: "P2",
        subsystem: "frontend/hub",
        mappedBy: "touch:path-heuristic",
        runState: "running",
        gates: { g1: "pass", g2: "pass", g3: "pass", g4: "pass", g5: "na", g6: "na", g7: "na" },
        touch: ["frontend/app/commontext/hub/hub-cockpit.tsx"],
    },
    updatedAt: "2026-12-22T12:00:00Z",
});

const greenApproval = rec({
    id: "wi-green",
    title: "Accept telemetry release",
    type: "approval",
    status: "pending",
    engineering: {
        itemId: "N-2004",
        itemType: "fix-small",
        severity: "S2",
        subsystem: "pkg/telemetry",
        mappedBy: "touch:subsystems.json",
        runState: "green",
        gates: { g1: "pass", g2: "pass", g3: "pass", g4: "pass", g5: "pass", g6: "pass", g7: "human" },
    },
    updatedAt: "2026-12-23T09:00:00Z",
});

const orphanItem = rec({
    id: "wi-orphan",
    title: "Mystery cleanup",
    engineering: {
        itemId: "N-2005",
        mappedBy: "unassigned",
        runState: "queued",
    },
    updatedAt: "2026-11-01T00:00:00Z",
});

const doneItem = rec({
    id: "wi-done",
    title: "Ship docs",
    type: "work_item",
    status: "done",
    engineering: {
        itemId: "N-2006",
        severity: "S0",
        subsystem: "docs",
        mappedBy: "touch:path-heuristic",
        runState: "released",
        gates: { g1: "pass", g2: "pass", g3: "pass", g4: "pass", g5: "pass", g6: "pass", g7: "pass" },
    },
    updatedAt: "2026-09-01T00:00:00Z",
});

const inboxRecord = rec({
    id: "inbox-L39",
    title: "Mount the loop repo",
    type: "inbox",
    status: "unread",
    sourceId: "proj-snorkeling",
});

const all = [humanWall, driftGate, runningItem, greenApproval, orphanItem, doneItem, inboxRecord];

describe("hub-engineering-utils", () => {
    it("isEngineeringRecord: true with engineering meta or work_item type", () => {
        expect(isEngineeringRecord(humanWall)).toBe(true);
        expect(isEngineeringRecord(doneItem)).toBe(true);
        expect(isEngineeringRecord(inboxRecord)).toBe(false);
        expect(isEngineeringRecord(rec({ id: "plain", type: "note" }))).toBe(false);
    });

    it("needsHumanDecision covers human-wall, prdDrift, pending gate type and g1/g3/g4/g6", () => {
        expect(needsHumanDecision(humanWall)).toBe(true);
        expect(needsHumanDecision(driftGate)).toBe(true);
        expect(needsHumanDecision(runningItem)).toBe(false);
        expect(needsHumanDecision(greenApproval)).toBe(false);
        // pending gate records need a signature even without engineering meta
        expect(needsHumanDecision(rec({ id: "gate-1", type: "gate", status: "pending" }))).toBe(true);
        expect(needsHumanDecision(rec({ id: "gate-2", type: "gate", status: "done" }))).toBe(false);
        // only g1/g3/g4/g6 are human gates; a human g7 does not count
        const g7Human = rec({
            id: "g7-human",
            engineering: { gates: { g7: "human" }, runState: "idle" },
        });
        expect(needsHumanDecision(g7Human)).toBe(false);
        const g6Human = rec({ id: "g6-human", engineering: { gates: { g6: "human" } } });
        expect(needsHumanDecision(g6Human)).toBe(true);
        const g5Human = rec({ id: "g5-human", engineering: { gates: { g5: "human" } } });
        expect(needsHumanDecision(g5Human)).toBe(false);
    });

    it("needsG7Accept covers pending approvals and green run states", () => {
        expect(needsG7Accept(greenApproval)).toBe(true);
        expect(needsG7Accept(humanWall)).toBe(false);
        expect(needsG7Accept(rec({ id: "green-2", engineering: { runState: "green" } }))).toBe(true);
        expect(needsG7Accept(rec({ id: "pending-approval", type: "approval", status: "pending" }))).toBe(true);
        expect(needsG7Accept(rec({ id: "done-approval", type: "approval", status: "done" }))).toBe(false);
    });

    it("isReleaseBlocker: S0/S1 only while not done/accepted/released", () => {
        expect(isReleaseBlocker(humanWall)).toBe(true);
        expect(isReleaseBlocker(doneItem)).toBe(false);
        expect(isReleaseBlocker(driftGate)).toBe(false);
        expect(
            isReleaseBlocker(rec({ id: "s0-running", engineering: { severity: "S0", runState: "running" } }))
        ).toBe(true);
        expect(
            isReleaseBlocker(rec({ id: "s1-accepted", engineering: { severity: "S1", runState: "accepted" } }))
        ).toBe(false);
        expect(
            isReleaseBlocker(rec({ id: "s2-running", engineering: { severity: "S2", runState: "running" } }))
        ).toBe(false);
    });

    it("isRunningOrQueued and isEngineeringDone", () => {
        expect(isRunningOrQueued(runningItem)).toBe(true);
        expect(isRunningOrQueued(orphanItem)).toBe(true);
        expect(isRunningOrQueued(humanWall)).toBe(false);
        expect(isRunningOrQueued(rec({ id: "c", engineering: { runState: "committed" } }))).toBe(true);
        expect(isEngineeringDone(doneItem)).toBe(true);
        expect(isEngineeringDone(greenApproval)).toBe(false);
        expect(isEngineeringDone(rec({ id: "accepted", engineering: { runState: "accepted" } }))).toBe(true);
        expect(isEngineeringDone(rec({ id: "status-done", status: "done" }))).toBe(true);
    });

    it("classifyEngineeringPulses counts the five action pulses", () => {
        const pulses = classifyEngineeringPulses(all);
        expect(pulses).toEqual({ human: 2, g7: 1, running: 2, blocker: 1, inbox: 1 });
    });

    it("subsystemOf folds missing/unassigned mappings into the orphan bucket", () => {
        expect(subsystemOf(humanWall)).toBe("pkg/hub");
        expect(subsystemOf(orphanItem)).toBe(ORPHAN_SUBSYSTEM);
        expect(subsystemOf(rec({ id: "no-meta", type: "work_item" }))).toBe(ORPHAN_SUBSYSTEM);
        expect(subsystemOf(rec({ id: "u", engineering: { subsystem: "_unassigned" } }))).toBe(ORPHAN_SUBSYSTEM);
        expect(subsystemOf(rec({ id: "o", engineering: { subsystem: "_orphan" } }))).toBe(ORPHAN_SUBSYSTEM);
    });

    it("groupBySubsystem aggregates health, ratios, specs and auto-mapping coverage", () => {
        const { subsystems, autoMappedPct, totalEngineering } = groupBySubsystem(all);
        expect(totalEngineering).toBe(6);
        // 1 orphan out of 6 -> 5/6 auto-mapped -> 83%
        expect(autoMappedPct).toBe(83);

        const byId = new Map(subsystems.map((s) => [s.id, s]));
        expect(subsystems.length).toBe(5);
        expect(byId.get("pkg/hub")).toMatchObject({
            total: 2,
            active: 2,
            done: 0,
            needHuman: 2,
            blockers: 1,
            health: "error",
        });
        // two distinct specs matched inside pkg/hub
        expect(byId.get("pkg/hub").specs).toBe(2);
        expect(byId.get("frontend/hub")).toMatchObject({ total: 1, active: 1, needHuman: 0, health: "accent" });
        expect(byId.get("pkg/telemetry")).toMatchObject({ total: 1, active: 1, needHuman: 0, health: "accent" });
        expect(byId.get("docs")).toMatchObject({ total: 1, active: 0, done: 1, blockers: 0 });
        expect(byId.get(ORPHAN_SUBSYSTEM)).toMatchObject({ total: 1, active: 1 });

        // blockers (error) sort first; healthy groups follow by active count then id
        expect(subsystems[0].id).toBe("pkg/hub");
        expect(subsystems.map((s) => s.id)).toEqual([
            "pkg/hub",
            ORPHAN_SUBSYSTEM,
            "frontend/hub",
            "pkg/telemetry",
            "docs",
        ]);
    });

    it("groupBySubsystem handles an empty engineering set", () => {
        expect(groupBySubsystem([inboxRecord])).toEqual({
            subsystems: [],
            autoMappedPct: 0,
            totalEngineering: 0,
        });
    });

    it("formatGateChain always returns the fixed 7-entry chain", () => {
        const chain = formatGateChain(humanWall.engineering.gates);
        expect(chain.length).toBe(7);
        expect(chain.map((g) => g.label)).toEqual(["G1", "G2", "G3", "G4", "G5", "G6", "G7"]);
        expect(chain.map((g) => g.key)).toEqual(["g1", "g2", "g3", "g4", "g5", "g6", "g7"]);
        expect(chain.map((g) => g.state)).toEqual(["pass", "pass", "human", "na", "na", "na", "na"]);

        expect(formatGateChain(undefined).map((g) => g.state)).toEqual([
            "na",
            "na",
            "na",
            "na",
            "na",
            "na",
            "na",
        ]);
        expect(
            formatGateChain({ g1: "drift", g2: "auto", g3: "signed", g4: "pending", g5: "weird" }).map(
                (g) => g.state
            )
        ).toEqual(["drift", "auto", "pass", "human", "na", "na", "na"]);
    });

    it("filterEngineeringRecords honours subsystem, pulse, status and query combinations", () => {
        const ids = (rows: HubRecord[]) => rows.map((r) => r.id);

        expect(ids(filterEngineeringRecords(all, { subsystem: "pkg/hub" }))).toEqual([
            "wi-human",
            "wi-drift",
        ]);
        expect(ids(filterEngineeringRecords(all, { subsystem: "all" })).length).toBe(all.length);

        expect(ids(filterEngineeringRecords(all, { pulse: "human" }))).toEqual(["wi-human", "wi-drift"]);
        expect(ids(filterEngineeringRecords(all, { pulse: "g7" }))).toEqual(["wi-green"]);
        expect(ids(filterEngineeringRecords(all, { pulse: "running" }))).toEqual(["wi-running", "wi-orphan"]);
        expect(ids(filterEngineeringRecords(all, { pulse: "blocker" }))).toEqual(["wi-human"]);
        expect(ids(filterEngineeringRecords(all, { pulse: "inbox" }))).toEqual(["inbox-L39"]);

        expect(ids(filterEngineeringRecords(all, { statusFilter: "done" }))).toEqual(["wi-done"]);
        expect(ids(filterEngineeringRecords(all, { statusFilter: "actionable" }))).not.toContain("wi-done");
        expect(ids(filterEngineeringRecords(all, { statusFilter: "all" })).length).toBe(all.length);

        // combined: human pulse inside pkg/hub, actionable only
        expect(
            ids(filterEngineeringRecords(all, { subsystem: "pkg/hub", pulse: "human", statusFilter: "actionable" }))
        ).toEqual(["wi-human", "wi-drift"]);

        // query matches id, title, subsystem, touch path, matchedSpecs and summary
        expect(ids(filterEngineeringRecords(all, { query: "N-2003" }))).toEqual(["wi-running"]);
        expect(ids(filterEngineeringRecords(all, { query: "rollback" }))).toEqual(["wi-human"]);
        expect(ids(filterEngineeringRecords(all, { query: "frontend/hub" }))).toEqual(["wi-running"]);
        expect(ids(filterEngineeringRecords(all, { query: "hub-contract" }))).toEqual(["wi-human"]);
        expect(ids(filterEngineeringRecords(all, { query: "adapter_loop.go" }))).toEqual(["wi-drift"]);
        expect(ids(filterEngineeringRecords(all, { query: "  NO-MATCH  " }))).toEqual([]);
    });

    it("buildEvolutionTimeline keeps active items plus recent changes, newest first", () => {
        const now = Date.parse("2026-12-25T00:00:00Z");
        const timeline = buildEvolutionTimeline(all, { now, days: 30 });
        const ids = timeline.map((t) => t.record.id);
        // done/released in September is older than the 30-day window -> dropped
        expect(ids).not.toContain("wi-done");
        // every active item survives, newest first
        expect(ids[0]).toBe("wi-green");
        expect(ids).toEqual(["wi-green", "wi-running", "wi-drift", "wi-human", "wi-orphan"]);
        expect(timeline[0].subsystem).toBe("pkg/telemetry");

        // widening the window pulls the historical row back in
        const wide = buildEvolutionTimeline(all, { now, days: 400 });
        expect(wide.map((t) => t.record.id)).toContain("wi-done");
        expect(wide[wide.length - 1].record.id).toBe("wi-done");
    });
});
