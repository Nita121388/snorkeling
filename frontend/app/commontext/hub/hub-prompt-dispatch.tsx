// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Inspector drawer "prompt" tab (ADE Pack A5): recommend CommonText SOP
// templates for the selected work item, live-interpolate the standard ADE
// variables, and dispatch the rendered prompt to a Hero bot in one click.
//
// Security invariants:
// - Rendering is the pure static allowlist engine in commontext-template.ts
//   (never eval / new Function).
// - `pendingReview` agent cards stay selectable for preview but always carry
//   the explicit pending badge; nothing here approves or unlocks them.

import { i18n } from "@/i18n/config";
import { copyText } from "@/util/clipboard";
import { fireAndForget } from "@/util/util";
import clsx from "clsx";
import * as React from "react";
import { useTranslation } from "react-i18next";
import {
    buildAdeTemplateContext,
    recommendTemplatesForRecord,
    renderAdeTemplate,
} from "../commontext-template";
import { isCommonTextSource } from "./hub-model";

export type HubPromptDispatchProps = {
    /** The work item currently inspected in the cockpit. */
    rec: HubRecord;
    /** Full hub record list; CommonText templates are filtered from here. */
    records: HubRecord[];
    heroes: HeroOverviewEntry[];
    /** Wired in HubWorkspace to RpcApi.HeroChatSendCommand. */
    onDispatchToHero: (heroId: string, renderedText: string, rec: HubRecord) => Promise<void> | void;
};

type CommonTextTemplateCard = {
    rec: HubRecord;
    title: string;
    text: string;
    tags: string[];
    pendingReview: boolean;
};

type PromptStatus = { kind: "ok" | "err"; text: string };

function toTemplateCard(r: HubRecord): CommonTextTemplateCard {
    return {
        rec: r,
        title: r.title,
        text: r.body ?? "",
        tags: r.tags ?? [],
        pendingReview: r.pendingReview === true,
    };
}

export function HubPromptDispatch({
    rec,
    records,
    heroes,
    onDispatchToHero,
}: HubPromptDispatchProps): React.JSX.Element {
    useTranslation("commontext");
    const [selectedTemplateId, setSelectedTemplateId] = React.useState("");
    const [heroId, setHeroId] = React.useState(rec.heroId ?? "");
    const [status, setStatus] = React.useState<PromptStatus | null>(null);

    const templates = React.useMemo(
        () => recommendTemplatesForRecord(rec, records.filter(isCommonTextSource).map(toTemplateCard)),
        [rec, records]
    );
    const selectedTemplate =
        templates.find((tpl) => tpl.rec.id === selectedTemplateId) ?? templates[0] ?? null;

    const ctx = React.useMemo(() => buildAdeTemplateContext(rec), [rec]);
    const rendered = React.useMemo(
        () => (selectedTemplate != null ? renderAdeTemplate(selectedTemplate.text, ctx) : null),
        [selectedTemplate, ctx]
    );

    // Reset local selections when the inspector moves to another work item.
    React.useEffect(() => {
        setSelectedTemplateId("");
        setHeroId(rec.heroId ?? "");
        setStatus(null);
    }, [rec.id, rec.heroId]);

    const activeHeroId = heroId !== "" ? heroId : rec.heroId || heroes[0]?.hero.id || "";
    const canDispatch = rendered != null && rendered.text.trim() !== "" && activeHeroId !== "";

    const dispatch = () => {
        if (rendered == null || activeHeroId === "") return;
        const payload = rendered.text;
        setStatus(null);
        fireAndForget(async () => {
            try {
                await onDispatchToHero(activeHeroId, payload, rec);
                setStatus({
                    kind: "ok",
                    text: i18n.t("commontext:hub.prompt.dispatched", { hero: activeHeroId }),
                });
            } catch (e) {
                setStatus({
                    kind: "err",
                    text: i18n.t("commontext:hub.prompt.dispatchFailed", {
                        error: e instanceof Error ? e.message : String(e),
                    }),
                });
            }
        });
    };

    const copy = () => {
        if (rendered == null) return;
        fireAndForget(async () => {
            try {
                await copyText(rendered.text);
                setStatus({ kind: "ok", text: i18n.t("commontext:hub.prompt.copied") });
            } catch (e) {
                setStatus({
                    kind: "err",
                    text: i18n.t("commontext:hub.prompt.dispatchFailed", {
                        error: e instanceof Error ? e.message : String(e),
                    }),
                });
            }
        });
    };

    return (
        <div className="flex flex-col gap-3" data-testid="hub-prompt-dispatch">
            <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-muted">
                    {i18n.t("commontext:hub.prompt.templatesTitle")}
                </div>
                {templates.length === 0 ? (
                    <div className="mt-1.5 text-[11px] text-secondary">
                        {i18n.t("commontext:hub.prompt.noTemplates")}
                    </div>
                ) : (
                    <div className="mt-1.5 flex flex-col gap-1">
                        {templates.map((tpl) => {
                            const isSelected = selectedTemplate?.rec.id === tpl.rec.id;
                            return (
                                <button
                                    key={tpl.rec.id}
                                    type="button"
                                    data-testid="prompt-template"
                                    data-template-id={tpl.rec.id}
                                    data-pending={tpl.pendingReview ? "true" : "false"}
                                    onClick={() => {
                                        setSelectedTemplateId(tpl.rec.id);
                                        setStatus(null);
                                    }}
                                    className={clsx(
                                        "flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 text-left text-[11px] transition-colors",
                                        isSelected
                                            ? "border-accent/50 bg-accentbg text-accent font-medium"
                                            : "border-border/70 bg-surface text-secondary hover:text-primary"
                                    )}
                                >
                                    <span className="truncate">{tpl.title}</span>
                                    {tpl.pendingReview && (
                                        <span
                                            data-testid="prompt-pending-badge"
                                            title={i18n.t("commontext:hub.prompt.pendingReviewTitle")}
                                            className="ml-auto shrink-0 rounded bg-warning/15 px-1.5 py-0.5 text-[9px] text-warning"
                                        >
                                            {i18n.t("commontext:hub.prompt.pendingReviewBadge")}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
            {rendered != null && (
                <>
                    <div>
                        <div className="text-[10px] font-medium uppercase tracking-wide text-muted">
                            {i18n.t("commontext:hub.prompt.previewTitle")}
                        </div>
                        <pre
                            data-testid="prompt-preview"
                            className="mt-1.5 whitespace-pre-wrap break-words rounded border border-border bg-surface p-2 font-mono text-[10px] leading-relaxed text-primary"
                        >
                            {rendered.text}
                        </pre>
                        {rendered.missingVars.length > 0 && (
                            <div
                                data-testid="prompt-missing"
                                className="mt-1 text-[10px] text-warning"
                                title={rendered.missingVars.join(", ")}
                            >
                                {i18n.t("commontext:hub.prompt.missingVars", {
                                    vars: rendered.missingVars.join(", "),
                                })}
                            </div>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <select
                            data-testid="prompt-hero-select"
                            aria-label={i18n.t("commontext:hub.prompt.heroTargetLabel")}
                            title={i18n.t("commontext:hub.prompt.heroTargetLabel")}
                            value={activeHeroId}
                            onChange={(e) => setHeroId(e.target.value)}
                            className="min-w-[110px] flex-1 rounded border border-border bg-surface px-1.5 py-1 text-[11px] text-primary outline-none focus:border-accent"
                        >
                            {heroes.length === 0 && <option value="">—</option>}
                            {heroes.map(({ hero }) => (
                                <option key={hero.id} value={hero.id}>
                                    {hero.emoji || "🦸"} {hero.name}
                                </option>
                            ))}
                        </select>
                        <button
                            type="button"
                            data-testid="prompt-dispatch"
                            disabled={!canDispatch}
                            onClick={dispatch}
                            className="cursor-pointer rounded border border-accent/40 bg-accentbg px-2.5 py-1 text-[11px] font-medium text-accent hover:bg-hoverbg disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            {i18n.t("commontext:hub.prompt.dispatch")}
                        </button>
                        <button
                            type="button"
                            data-testid="prompt-copy"
                            onClick={copy}
                            className="cursor-pointer rounded border border-border bg-surface px-2.5 py-1 text-[11px] text-secondary hover:text-primary"
                        >
                            {i18n.t("commontext:hub.prompt.copy")}
                        </button>
                    </div>
                    {status != null && (
                        <div
                            data-testid="prompt-status"
                            className={clsx(
                                "rounded border px-2 py-1 text-[10px]",
                                status.kind === "err"
                                    ? "border-error/40 bg-error/10 text-error"
                                    : "border-success/40 bg-success/10 text-success"
                            )}
                        >
                            {status.text}
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
