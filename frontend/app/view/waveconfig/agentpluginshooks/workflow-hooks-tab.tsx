// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * Sub view 4: 工作流钩子. Declarative software-level automation rules stored
 * in settings.json["agent:workflowhooks"] — clearly layered above the
 * integration hooks of sub view 2 (those only report status).
 *
 * Contract details that matter here:
 *  - Save always posts the WHOLE rule list (WorkflowHookSaveCommand replaces
 *    atomically after server-side validation); an invalid draft never reaches
 *    the RPC — the known event/action option sets are pinned below.
 *  - shell-hook rules may only be saved enabled: the toggle doubles as the
 *    explicit risk opt-in, so a disabled shell-hook draft blocks saving.
 *  - 「模拟触发」 is a pure dry-run (WorkflowHookPreviewCommand →
 *    pkg/agenthook.PreviewMatchReason); it never writes settings and never
 *    executes the action.
 *  - hero-dispatch execution (and its anti-ping-pong guardrails) is server
 *    side: the (SourceEventID, RuleID) idempotency key plus the
 *    pkg/hub.TriggerDispatcher cooldown live in pkg/agenthook/workflow.go.
 */

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { i18n } from "@/i18n/config";
import { cn, fireAndForget } from "@/util/util";
import { memo, useCallback, useEffect, useState } from "react";
import { BuiltinHookProviders } from "./providers";

const TriggerEvents = ["onSessionDone", "onSessionError", "onRateLimited", "onAskUser"] as const;
const Actions = ["system-notify", "hub-enqueue", "hero-dispatch", "shell-hook"] as const;
type WorkflowEventId = (typeof TriggerEvents)[number];
type WorkflowActionId = (typeof Actions)[number];

type WorkflowRule = {
    id: string;
    name: string;
    enabled: boolean;
    triggerevent: string;
    providerfilter: string;
    projectglob: string;
    mindurationsec: number;
    action: string;
    actiontarget: string;
    cooldownsec: number;
};

function makeDraftRule(index: number): WorkflowRule {
    return {
        id: `wf-${Date.now()}-${index}`,
        name: "",
        enabled: true,
        triggerevent: "onSessionDone",
        providerfilter: "",
        projectglob: "",
        mindurationsec: 0,
        action: "system-notify",
        actiontarget: "",
        cooldownsec: 15,
    };
}

type SimulateState = { matched: boolean; reason: string } | null;

const ReasonKeys = {
    "rule-disabled": "waveconfig:agentPluginsHooks.workflow.reasonDisabled",
    "event-mismatch": "waveconfig:agentPluginsHooks.workflow.reasonEvent",
    "provider-mismatch": "waveconfig:agentPluginsHooks.workflow.reasonProvider",
    "project-mismatch": "waveconfig:agentPluginsHooks.workflow.reasonProject",
    "duration-below-min": "waveconfig:agentPluginsHooks.workflow.reasonDuration",
} as const satisfies Record<string, string>;

export const WorkflowHooksTab = memo(function WorkflowHooksTab() {
    const [rules, setRules] = useState<WorkflowRule[]>([]);
    const [loading, setLoading] = useState(true);
    const [dirty, setDirty] = useState(false);
    const [status, setStatus] = useState("");
    const [error, setError] = useState("");
    const [simulations, setSimulations] = useState<Record<string, SimulateState>>({});
    const [sample, setSample] = useState({
        provider: "codex",
        projectPath: "",
        event: "onSessionDone",
        durationSec: 120,
    });

    const loadRules = useCallback(() => {
        setLoading(true);
        setError("");
        fireAndForget(async () => {
            try {
                const result = await RpcApi.WorkflowHookListCommand(TabRpcClient, {});
                setRules((result?.rules ?? []) as WorkflowRule[]);
                setDirty(false);
            } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
            } finally {
                setLoading(false);
            }
        });
    }, []);

    useEffect(() => {
        loadRules();
    }, [loadRules]);

    const patchRule = useCallback((id: string, patch: Partial<WorkflowRule>) => {
        setRules((current) => current.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
        setDirty(true);
        setStatus("");
    }, []);

    const addRule = useCallback(() => {
        setRules((current) => [...current, makeDraftRule(current.length)]);
        setDirty(true);
        setStatus("");
    }, []);

    const deleteRule = useCallback((id: string) => {
        setRules((current) => current.filter((rule) => rule.id !== id));
        setSimulations((current) => {
            const next = { ...current };
            delete next[id];
            return next;
        });
        setDirty(true);
        setStatus("");
    }, []);

    const validateDraft = useCallback((): string | null => {
        const seen = new Set<string>();
        for (const rule of rules) {
            if (!rule.id || seen.has(rule.id)) return i18n.t("waveconfig:agentPluginsHooks.workflow.errorDuplicateId");
            seen.add(rule.id);
            if (!(TriggerEvents as readonly string[]).includes(rule.triggerevent)) {
                return i18n.t("waveconfig:agentPluginsHooks.workflow.errorEvent");
            }
            if (!(Actions as readonly string[]).includes(rule.action)) {
                return i18n.t("waveconfig:agentPluginsHooks.workflow.errorAction");
            }
            if (rule.action === "shell-hook" && !rule.enabled) {
                return i18n.t("waveconfig:agentPluginsHooks.workflow.errorShellHookDisabled");
            }
            if (rule.action === "hero-dispatch" && rule.actiontarget.trim() === "") {
                return i18n.t("waveconfig:agentPluginsHooks.workflow.errorHeroTarget");
            }
        }
        return null;
    }, [rules]);

    const saveRules = useCallback(() => {
        const draftError = validateDraft();
        if (draftError != null) {
            setError(draftError);
            return;
        }
        setError("");
        setStatus("");
        fireAndForget(async () => {
            try {
                await RpcApi.WorkflowHookSaveCommand(TabRpcClient, { rules });
                setDirty(false);
                setStatus(i18n.t("waveconfig:agentPluginsHooks.workflow.saved"));
            } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
            }
        });
    }, [rules, validateDraft]);

    const simulateRule = useCallback(
        (rule: WorkflowRule) => {
            fireAndForget(async () => {
                try {
                    const result = await RpcApi.WorkflowHookPreviewCommand(TabRpcClient, {
                        rule: rule as any,
                        sample: {
                            provider: sample.provider,
                            projectPath: sample.projectPath,
                            event: sample.event,
                            durationSec: sample.durationSec,
                        },
                    });
                    setSimulations((current) => ({
                        ...current,
                        [rule.id]: { matched: result?.matched ?? false, reason: result?.reason ?? "" },
                    }));
                } catch (err) {
                    setSimulations((current) => ({
                        ...current,
                        [rule.id]: {
                            matched: false,
                            reason: `error: ${err instanceof Error ? err.message : String(err)}`,
                        },
                    }));
                }
            });
        },
        [sample]
    );

    const eventLabel = useCallback(
        (event: WorkflowEventId): `waveconfig:agentPluginsHooks.workflow.event_${WorkflowEventId}` =>
            `waveconfig:agentPluginsHooks.workflow.event_${event}`,
        []
    );
    const actionLabel = useCallback(
        (
            action: WorkflowActionId
        ): `waveconfig:agentPluginsHooks.workflow.action_${"systemnotify" | "hubenqueue" | "herodispatch" | "shellhook"}` =>
            `waveconfig:agentPluginsHooks.workflow.action_${action.replace("-", "")}` as `waveconfig:agentPluginsHooks.workflow.action_${"systemnotify" | "hubenqueue" | "herodispatch" | "shellhook"}`,
        []
    );

    return (
        <div className="flex flex-col gap-4">
            <div className="text-[12px] leading-5 text-[var(--secondary-text-color)]">
                {i18n.t("waveconfig:agentPluginsHooks.workflow.intro")}
            </div>
            {error !== "" && (
                <div
                    className="border border-[var(--error-color)] px-3 py-2 text-[12px] text-[var(--error-text-color)]"
                    data-testid="aph-workflow-error"
                >
                    {error}
                </div>
            )}
            {status !== "" && (
                <div className="text-[12px] text-[var(--success-text-color)]" data-testid="aph-workflow-saved">
                    {status}
                </div>
            )}

            {loading && rules.length === 0 ? (
                <div className="aph-empty-state">{i18n.t("waveconfig:agentPluginsHooks.workflow.loading")}</div>
            ) : rules.length === 0 ? (
                <div className="aph-empty-state border border-dashed border-[var(--border-color)]">
                    {i18n.t("waveconfig:agentPluginsHooks.workflow.emptyRules")}
                </div>
            ) : (
                <div className="flex flex-col gap-3">
                    {rules.map((rule) => {
                        const sim = simulations[rule.id] ?? null;
                        return (
                            <div
                                key={rule.id}
                                className="flex flex-col gap-2 rounded-lg border border-[var(--border-color)] p-4"
                                data-testid="aph-rule-card"
                            >
                                <div className="flex items-center justify-between gap-3">
                                    <input
                                        className="h-7 flex-1 rounded border border-[var(--border-color)] bg-transparent px-2 text-[13px]"
                                        value={rule.name}
                                        placeholder={i18n.t("waveconfig:agentPluginsHooks.workflow.fieldName")}
                                        onChange={(event) => patchRule(rule.id, { name: event.target.value })}
                                        data-rule-field="name"
                                    />
                                    <label className="flex cursor-pointer items-center gap-2 text-[11px]">
                                        <input
                                            type="checkbox"
                                            checked={rule.enabled}
                                            onChange={(event) => patchRule(rule.id, { enabled: event.target.checked })}
                                            data-rule-field="enabled"
                                        />
                                        {i18n.t("waveconfig:agentPluginsHooks.workflow.fieldEnabled")}
                                    </label>
                                    <button
                                        type="button"
                                        className="cursor-pointer rounded border border-[var(--border-color)] px-2 py-1 text-[11px] hover:bg-[var(--hover-bg-color)]"
                                        onClick={() => deleteRule(rule.id)}
                                        data-rule-delete={rule.id}
                                    >
                                        {i18n.t("waveconfig:agentPluginsHooks.workflow.delete")}
                                    </button>
                                </div>

                                <div className="aph-rule-flow">
                                    <select
                                        className="h-7 rounded border border-[var(--border-color)] bg-transparent px-1 text-[11px]"
                                        value={rule.triggerevent}
                                        onChange={(event) => patchRule(rule.id, { triggerevent: event.target.value })}
                                        data-rule-field="triggerevent"
                                    >
                                        {TriggerEvents.map((event) => (
                                            <option key={event} value={event}>
                                                {i18n.t(eventLabel(event))}
                                            </option>
                                        ))}
                                    </select>
                                    <span aria-hidden>→</span>
                                    <select
                                        className="h-7 rounded border border-[var(--border-color)] bg-transparent px-1 text-[11px]"
                                        value={rule.action}
                                        onChange={(event) => patchRule(rule.id, { action: event.target.value })}
                                        data-rule-field="action"
                                    >
                                        {Actions.map((action) => (
                                            <option key={action} value={action}>
                                                {i18n.t(actionLabel(action))}
                                            </option>
                                        ))}
                                    </select>
                                    <input
                                        className="h-7 w-40 rounded border border-[var(--border-color)] bg-transparent px-2 text-[11px]"
                                        value={rule.actiontarget}
                                        placeholder={i18n.t("waveconfig:agentPluginsHooks.workflow.fieldTarget")}
                                        onChange={(event) => patchRule(rule.id, { actiontarget: event.target.value })}
                                        data-rule-field="actiontarget"
                                    />
                                </div>

                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                    <select
                                        className="h-7 rounded border border-[var(--border-color)] bg-transparent px-1 text-[11px]"
                                        value={rule.providerfilter}
                                        onChange={(event) => patchRule(rule.id, { providerfilter: event.target.value })}
                                        data-rule-field="providerfilter"
                                    >
                                        <option value="">
                                            {i18n.t("waveconfig:agentPluginsHooks.workflow.providerAll")}
                                        </option>
                                        {BuiltinHookProviders.map((provider) => (
                                            <option key={provider.id} value={provider.id}>
                                                {i18n.t(provider.labelKey)}
                                            </option>
                                        ))}
                                    </select>
                                    <input
                                        className="h-7 rounded border border-[var(--border-color)] bg-transparent px-2 text-[11px]"
                                        value={rule.projectglob}
                                        placeholder={i18n.t("waveconfig:agentPluginsHooks.workflow.fieldProjectGlob")}
                                        onChange={(event) => patchRule(rule.id, { projectglob: event.target.value })}
                                        data-rule-field="projectglob"
                                    />
                                    <input
                                        className="h-7 rounded border border-[var(--border-color)] bg-transparent px-2 text-[11px]"
                                        type="number"
                                        min={0}
                                        value={rule.mindurationsec}
                                        onChange={(event) =>
                                            patchRule(rule.id, { mindurationsec: Number(event.target.value) || 0 })
                                        }
                                        data-rule-field="mindurationsec"
                                        aria-label={i18n.t("waveconfig:agentPluginsHooks.workflow.fieldMinDuration")}
                                    />
                                </div>

                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-[11px] text-[var(--secondary-text-color)]">
                                        {sim == null
                                            ? i18n.t("waveconfig:agentPluginsHooks.workflow.simulateHint")
                                            : sim.matched
                                              ? i18n.t("waveconfig:agentPluginsHooks.workflow.simulateMatched")
                                              : i18n.t(
                                                    ReasonKeys[sim.reason as keyof typeof ReasonKeys] ??
                                                        "waveconfig:agentPluginsHooks.workflow.simulateMissed"
                                                )}
                                    </span>
                                    <button
                                        type="button"
                                        className="cursor-pointer rounded border border-[var(--border-color)] px-2 py-1 text-[11px] hover:bg-[var(--hover-bg-color)]"
                                        onClick={() => simulateRule(rule)}
                                        data-rule-simulate={rule.id}
                                    >
                                        {i18n.t("waveconfig:agentPluginsHooks.workflow.simulate")}
                                    </button>
                                </div>
                                {sim != null && (
                                    <span
                                        className={cn(
                                            "text-[11px] font-medium",
                                            sim.matched
                                                ? "text-[var(--success-text-color)]"
                                                : "text-[var(--secondary-text-color)]"
                                        )}
                                        data-testid="aph-simulate-result"
                                        data-matched={sim.matched ? "true" : "false"}
                                    >
                                        {sim.matched
                                            ? i18n.t("waveconfig:agentPluginsHooks.workflow.simulateMatchedBadge")
                                            : i18n.t("waveconfig:agentPluginsHooks.workflow.simulateMissedBadge")}
                                    </span>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-color)] p-3">
                <span className="text-[11px] text-[var(--secondary-text-color)]">
                    {i18n.t("waveconfig:agentPluginsHooks.workflow.sampleLabel")}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                    <select
                        className="h-7 rounded border border-[var(--border-color)] bg-transparent px-1 text-[11px]"
                        value={sample.provider}
                        onChange={(event) => setSample((cur) => ({ ...cur, provider: event.target.value }))}
                        data-sample-field="provider"
                    >
                        {BuiltinHookProviders.map((provider) => (
                            <option key={provider.id} value={provider.id}>
                                {i18n.t(provider.labelKey)}
                            </option>
                        ))}
                    </select>
                    <select
                        className="h-7 rounded border border-[var(--border-color)] bg-transparent px-1 text-[11px]"
                        value={sample.event}
                        onChange={(event) => setSample((cur) => ({ ...cur, event: event.target.value }))}
                        data-sample-field="event"
                    >
                        {TriggerEvents.map((event) => (
                            <option key={event} value={event}>
                                {i18n.t(eventLabel(event))}
                            </option>
                        ))}
                    </select>
                    <input
                        className="h-7 w-48 rounded border border-[var(--border-color)] bg-transparent px-2 text-[11px]"
                        value={sample.projectPath}
                        placeholder={i18n.t("waveconfig:agentPluginsHooks.workflow.fieldProjectGlob")}
                        onChange={(event) => setSample((cur) => ({ ...cur, projectPath: event.target.value }))}
                        data-sample-field="projectPath"
                    />
                    <input
                        className="h-7 w-24 rounded border border-[var(--border-color)] bg-transparent px-2 text-[11px]"
                        type="number"
                        min={0}
                        value={sample.durationSec}
                        onChange={(event) =>
                            setSample((cur) => ({ ...cur, durationSec: Number(event.target.value) || 0 }))
                        }
                        data-sample-field="durationSec"
                        aria-label={i18n.t("waveconfig:agentPluginsHooks.workflow.fieldMinDuration")}
                    />
                </div>
            </div>

            <div className="flex items-center justify-end gap-2">
                <button
                    type="button"
                    className="cursor-pointer rounded border border-[var(--border-color)] px-3 py-1.5 text-[12px] hover:bg-[var(--hover-bg-color)]"
                    onClick={addRule}
                    data-testid="aph-add-rule"
                >
                    {i18n.t("waveconfig:agentPluginsHooks.workflow.addRule")}
                </button>
                <button
                    type="button"
                    className={cn(
                        "rounded px-3 py-1.5 text-[12px]",
                        dirty
                            ? "cursor-pointer bg-[var(--action-bg-color)] text-[var(--action-text-color)]"
                            : "cursor-default opacity-50"
                    )}
                    onClick={saveRules}
                    disabled={!dirty}
                    data-testid="aph-save-rules"
                >
                    {i18n.t("waveconfig:agentPluginsHooks.workflow.save")}
                </button>
            </div>
        </div>
    );
});
