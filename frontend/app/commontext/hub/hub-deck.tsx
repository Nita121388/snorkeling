// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Round-Table Approval Deck (Phase 3): interactive stacked-card approval ritual
// ported from design/prototypes/commontext/data-driven-hub. Supports drag-to-stamp,
// keyboard/button stamps, high-risk double confirmation, and dry-run diff preview.

import { i18n } from "@/i18n/config";
import clsx from "clsx";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { askUserSessionFromTags, hubTypeBadgeLabel, primaryApproveActionKey, rejectActionKey } from "./hub-model";

export type HubDeckProps = {
    cards: HubRecord[];
    heroes: HeroOverviewEntry[];
    selectedHeroId: string;
    onSelectHero: (heroId: string) => void;
    onAct: (rec: HubRecord, actionKey: string, confirm: boolean) => Promise<HubWritebackDiff | undefined>;
    onOpenHeroBot: (heroId: string) => void;
};

type StampEffect = "approve" | "reject" | null;

function heroForRecord(rec: HubRecord, heroes: HeroOverviewEntry[]): HeroOverviewEntry | undefined {
    if (!rec.heroId) {
        return undefined;
    }
    return heroes.find((h) => h.hero.id === rec.heroId);
}

export function HubDeck({
    cards,
    heroes,
    selectedHeroId,
    onSelectHero,
    onAct,
    onOpenHeroBot,
}: HubDeckProps): React.JSX.Element {
    useTranslation("commontext");
    const [dragX, setDragX] = React.useState(0);
    const [dragging, setDragging] = React.useState(false);
    const [flight, setFlight] = React.useState<StampEffect>(null);
    const [highRiskConfirmId, setHighRiskConfirmId] = React.useState<string>("");
    const [previewDiff, setPreviewDiff] = React.useState<HubWritebackDiff | null>(null);
    const [busy, setBusy] = React.useState(false);
    const startXRef = React.useRef(0);

    const topCard = cards[0] ?? null;
    const stackCards = cards.slice(0, 4);

    React.useEffect(() => {
        setDragX(0);
        setDragging(false);
        setFlight(null);
        setPreviewDiff(null);
        if (topCard?.id !== highRiskConfirmId) {
            setHighRiskConfirmId("");
        }
    }, [topCard?.id]);

    const triggerStamp = React.useCallback(
        async (kind: "approve" | "reject") => {
            if (topCard == null || busy) {
                return;
            }
            if (kind === "approve" && topCard.risk === "high" && highRiskConfirmId !== topCard.id) {
                setHighRiskConfirmId(topCard.id);
                setDragX(0);
                return;
            }
            const actionKey = kind === "approve" ? primaryApproveActionKey(topCard) : rejectActionKey(topCard);
            setBusy(true);
            setFlight(kind);
            try {
                await onAct(topCard, actionKey, true);
                setHighRiskConfirmId("");
            } finally {
                setBusy(false);
                setFlight(null);
                setDragX(0);
            }
        },
        [busy, highRiskConfirmId, onAct, topCard]
    );

    const handlePreviewDiff = React.useCallback(async () => {
        if (topCard == null || busy) {
            return;
        }
        const diff = await onAct(topCard, primaryApproveActionKey(topCard), false);
        if (diff != null) {
            setPreviewDiff(diff);
        }
    }, [busy, onAct, topCard]);

    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (busy || topCard == null) {
            return;
        }
        if ((e.target as HTMLElement).closest("button")) {
            return;
        }
        startXRef.current = e.clientX;
        setDragging(true);
        e.currentTarget.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!dragging) {
            return;
        }
        setDragX(e.clientX - startXRef.current);
    };

    const onPointerUp = () => {
        if (!dragging) {
            return;
        }
        setDragging(false);
        if (dragX > 90) {
            void triggerStamp("approve");
        } else if (dragX < -90) {
            void triggerStamp("reject");
        } else {
            setDragX(0);
        }
    };

    const swipeStamp: StampEffect =
        flight ?? (dragX > 36 ? "approve" : dragX < -36 ? "reject" : null);

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3" data-testid="hub-deck-view">
            {heroes.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 rounded-lg border border-border/60 bg-surface-soft px-3 py-2">
                    <button
                        type="button"
                        onClick={() => onSelectHero("")}
                        className={clsx(
                            "cursor-pointer rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                            selectedHeroId === ""
                                ? "border-accent bg-accentbg text-accent"
                                : "border-border/70 bg-surface text-secondary hover:text-primary"
                        )}
                    >
                        {i18n.t("commontext:hub.allSeats", { count: cards.length })}
                    </button>
                    {heroes.map((entry) => {
                        const h = entry.hero;
                        const activeOwner = topCard?.heroId === h.id;
                        const filtered = selectedHeroId === h.id;
                        return (
                            <button
                                key={h.id}
                                type="button"
                                onClick={() => onSelectHero(filtered ? "" : h.id)}
                                className={clsx(
                                    "flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-all",
                                    filtered
                                        ? "border-accent bg-accentbg text-accent"
                                        : activeOwner
                                          ? "border-warning/70 bg-warning/10 text-primary shadow-sm"
                                          : "border-border/70 bg-surface text-secondary hover:text-primary"
                                )}
                                title={h.role || h.id}
                            >
                                <span>{h.emoji || "🦸"}</span>
                                <span className="font-medium">{h.name}</span>
                                {activeOwner && (
                                    <span className="rounded bg-warning/20 px-1 text-[9px] text-warning">
                                        {i18n.t("commontext:hub.playing")}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            )}

            <div
                className="relative flex min-h-[340px] flex-1 flex-col items-center justify-center overflow-hidden rounded-2xl border border-amber-500/20 px-6 py-5"
                style={{
                    background:
                        "radial-gradient(ellipse at center, rgba(24, 58, 48, 0.42) 0%, rgba(18, 22, 30, 0.88) 78%)",
                }}
            >
                {topCard == null ? (
                    <div className="flex flex-col items-center gap-2 text-center" data-testid="hub-deck-empty">
                        <div className="text-3xl">🍵</div>
                        <div className="text-sm font-medium text-primary">{i18n.t("commontext:hub.deckEmptyTitle")}</div>
                        <div className="text-[11px] text-secondary">{i18n.t("commontext:hub.deckEmptySub")}</div>
                    </div>
                ) : (
                    <>
                        <div className="mb-3 flex items-center gap-2 text-[11px] text-secondary">
                            <span>{i18n.t("commontext:hub.swipeLeftHint")}</span>
                            <span className="rounded-full border border-border/60 bg-surface px-2 py-0.5 font-mono text-[10px] text-primary">
                                {i18n.t("commontext:hub.remainingCards", { count: cards.length })}
                            </span>
                            <span>{i18n.t("commontext:hub.swipeRightHint")}</span>
                        </div>

                        <div className="relative h-[228px] w-full max-w-[440px]">
                            {stackCards
                                .slice()
                                .reverse()
                                .map((card, revIdx) => {
                                    const depth = stackCards.length - 1 - revIdx;
                                    const isTop = depth === 0;
                                    const presetRot = depth === 0 ? 0 : depth === 1 ? 2.5 : depth === 2 ? -3 : 4;
                                    const dragRot = isTop ? dragX * 0.045 : 0;
                                    const flightX =
                                        isTop && flight === "approve"
                                            ? 280
                                            : isTop && flight === "reject"
                                              ? -280
                                              : 0;
                                    const tx = isTop ? dragX + flightX : depth * 3;
                                    const ty = depth * 6;
                                    const scale = 1 - depth * 0.03;
                                    const owner = heroForRecord(card, heroes);

                                    return (
                                        <div
                                            key={card.id}
                                            data-testid={isTop ? "hub-deck-top-card" : undefined}
                                            onPointerDown={isTop ? onPointerDown : undefined}
                                            onPointerMove={isTop ? onPointerMove : undefined}
                                            onPointerUp={isTop ? onPointerUp : undefined}
                                            onPointerCancel={isTop ? onPointerUp : undefined}
                                            style={{
                                                transform: `translate(${tx}px, ${ty}px) rotate(${presetRot + dragRot}deg) scale(${scale})`,
                                                transition: dragging ? "none" : "transform 220ms cubic-bezier(.22,.8,.36,1)",
                                                zIndex: 20 - depth,
                                            }}
                                            className={clsx(
                                                "absolute inset-0 flex flex-col justify-between rounded-xl border bg-block-solid p-4 shadow-xl select-none",
                                                isTop ? "cursor-grab active:cursor-grabbing border-border" : "pointer-events-none border-border/50 opacity-80",
                                                card.risk === "high" && isTop && "border-error/60"
                                            )}
                                        >
                                            {isTop && swipeStamp != null && (
                                                <div
                                                    className={clsx(
                                                        "pointer-events-none absolute top-4 rounded border-2 px-3 py-1 text-sm font-bold tracking-wider uppercase",
                                                        swipeStamp === "approve"
                                                            ? "left-4 -rotate-12 border-success text-success"
                                                            : "right-4 rotate-12 border-error text-error"
                                                    )}
                                                >
                                                    {swipeStamp === "approve"
                                                        ? i18n.t("commontext:hub.stampApprove")
                                                        : i18n.t("commontext:hub.stampReject")}
                                                </div>
                                            )}

                                            <div>
                                                <div className="flex items-center gap-1.5 text-[10px]">
                                                    <span className="rounded bg-surface-soft px-1.5 py-0.5 font-mono text-secondary">
                                                        {card.project || card.sourceId}
                                                    </span>
                                                    <span className="rounded bg-accentbg px-1.5 py-0.5 text-accent">
                                                        {hubTypeBadgeLabel(card.type)}
                                                    </span>
                                                    {card.risk === "high" && (
                                                        <span className="rounded bg-error/15 px-1.5 py-0.5 font-medium text-error">
                                                            {i18n.t("commontext:hub.badgeHighRisk")}
                                                        </span>
                                                    )}
                                                    {owner != null && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onOpenHeroBot(owner.hero.id)}
                                                            className="ml-auto cursor-pointer rounded border border-border/70 px-1.5 py-0.5 text-[10px] text-primary hover:border-accent hover:text-accent"
                                                        >
                                                            {owner.hero.emoji || "🦸"} {owner.hero.name} {i18n.t("commontext:hub.askBot")}
                                                        </button>
                                                    )}
                                                </div>
                                                <div className="mt-2.5 line-clamp-2 text-[14px] font-semibold text-primary">
                                                    {card.title}
                                                </div>
                                                {card.type === "ask_user" && (
                                                    <div
                                                        className="mt-1.5 flex flex-wrap items-center gap-1.5"
                                                        data-testid="hub-deck-askuser-meta"
                                                    >
                                                        <span className="rounded border border-border/70 bg-surface px-1.5 py-0.5 font-mono text-[10px] text-secondary">
                                                            🤖 {i18n.t("commontext:hub.askUserAgent", { agent: card.project || card.sourceId })}
                                                        </span>
                                                        {askUserSessionFromTags(card) !== "" && (
                                                            <span className="rounded border border-border/70 bg-surface px-1.5 py-0.5 font-mono text-[10px] text-secondary">
                                                                {i18n.t("commontext:hub.askUserSession", {
                                                                    session: askUserSessionFromTags(card),
                                                                })}
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                                {(card.summary || card.body) && (
                                                    <div className="mt-1.5 line-clamp-3 text-[11px] leading-relaxed text-secondary">
                                                        {card.body || card.summary}
                                                    </div>
                                                )}
                                            </div>

                                            <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2">
                                                <div className="truncate font-mono text-[10px] text-muted" title={card.sourceUri}>
                                                    📄 {card.sourceUri}
                                                </div>
                                                {highRiskConfirmId === card.id && (
                                                    <div className="flex items-center justify-between rounded border border-error/50 bg-error/10 px-2 py-1 text-[11px] text-error">
                                                        <span>{i18n.t("commontext:hub.highRiskPrompt")}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => void triggerStamp("approve")}
                                                            className="cursor-pointer rounded bg-error px-2 py-0.5 text-[10px] font-medium text-white"
                                                        >
                                                            {i18n.t("commontext:hub.highRiskConfirm")}
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                        </div>

                        <div className="mt-4 flex items-center gap-3">
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void triggerStamp("reject")}
                                className="cursor-pointer rounded-full border border-error/50 bg-error/10 px-4 py-1.5 text-xs font-medium text-error hover:bg-error/20 disabled:opacity-50"
                            >
                                {i18n.t("commontext:hub.stampReject")}
                            </button>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handlePreviewDiff()}
                                className="cursor-pointer rounded-full border border-border bg-surface px-3 py-1.5 text-xs text-secondary hover:text-primary disabled:opacity-50"
                            >
                                {i18n.t("commontext:hub.previewDiff")}
                            </button>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void triggerStamp("approve")}
                                className="cursor-pointer rounded-full border border-success/50 bg-success/15 px-4 py-1.5 text-xs font-medium text-success hover:bg-success/25 disabled:opacity-50"
                            >
                                {i18n.t("commontext:hub.stampApprove")}
                            </button>
                        </div>

                        {previewDiff != null && (
                            <div className="mt-3 w-full max-w-[440px] rounded border border-border bg-block-solid p-2 font-mono text-[10px]">
                                <div className="mb-1 text-secondary">{previewDiff.file}</div>
                                <div className="text-error">- {previewDiff.before}</div>
                                <div className="text-success">+ {previewDiff.after}</div>
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
