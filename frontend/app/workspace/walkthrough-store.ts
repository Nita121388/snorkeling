// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { createBlock } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { ObjectService } from "@/app/store/services";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { atoms } from "@/store/global";
import * as WOS from "@/store/wos";
import { atom, type PrimitiveAtom } from "jotai";
import {
    upsertWalkthroughSession,
    type WalkthroughEventPayload,
    type WalkthroughSession,
    type WalkthroughStep,
} from "./walkthrough-model";

export const walkthroughSessionAtom: PrimitiveAtom<WalkthroughSession | null> = atom<WalkthroughSession | null>(
    null
) as PrimitiveAtom<WalkthroughSession | null>;
export const walkthroughViewIndexAtom: PrimitiveAtom<number> = atom<number>(0);

let subscriptionInitialized = false;

function normalizePathForCompare(p: string): string {
    return p.trim().replace(/\\/g, "/").toLowerCase();
}

/**
 * Jump to the walkthrough step's `file:line` in a Preview block.
 * Reuses an open Preview block in the active tab showing the same file
 * (updating `preview:searchline`) instead of spawning duplicate blocks.
 */
export async function jumpToWalkthroughStep(step: WalkthroughStep): Promise<void> {
    if (!step.file) {
        return;
    }
    const targetNorm = normalizePathForCompare(step.file);
    try {
        const activeTabId = globalStore.get(atoms.staticTabId);
        if (activeTabId) {
            const tab = WOS.getObjectValue<Tab>(WOS.makeORef("tab", activeTabId));
            for (const blockId of tab?.blockids ?? []) {
                const block = WOS.getObjectValue<Block>(WOS.makeORef("block", blockId));
                if (block?.meta?.view !== "preview") continue;
                const blockFile = typeof block.meta.file === "string" ? block.meta.file : "";
                if (blockFile && normalizePathForCompare(blockFile) === targetNorm) {
                    await ObjectService.UpdateObjectMeta(`block:${blockId}`, {
                        "preview:searchline": step.line > 0 ? step.line : null,
                    } as MetaType);
                    return;
                }
            }
        }
        await createBlock({
            meta: {
                view: "preview",
                file: step.file,
                ...(step.line > 0 ? { "preview:searchline": step.line } : {}),
            },
        });
    } catch (err) {
        console.warn("[walkthrough] jump failed:", err);
    }
}

export function applyWalkthroughEvent(payload: WalkthroughEventPayload, autoJump = true): void {
    const prev = globalStore.get(walkthroughSessionAtom);
    const { session, viewIndex } = upsertWalkthroughSession(prev, payload);
    globalStore.set(walkthroughSessionAtom, session);
    globalStore.set(walkthroughViewIndexAtom, viewIndex);
    if (autoJump && payload.action !== "clear" && session != null) {
        const target = session.steps[viewIndex];
        if (target != null) {
            void jumpToWalkthroughStep(target);
        }
    }
}

export function clearWalkthrough(): void {
    globalStore.set(walkthroughSessionAtom, null);
    globalStore.set(walkthroughViewIndexAtom, 0);
}

export function setWalkthroughViewIndex(index: number): void {
    const session = globalStore.get(walkthroughSessionAtom);
    if (!session || session.steps.length === 0) return;
    const clamped = Math.max(0, Math.min(session.steps.length - 1, index));
    globalStore.set(walkthroughViewIndexAtom, clamped);
    const step = session.steps[clamped];
    if (step) {
        void jumpToWalkthroughStep(step);
    }
}

export function initWalkthroughSubscription(): void {
    if (subscriptionInitialized) {
        return;
    }
    subscriptionInitialized = true;
    waveEventSubscribeSingle({
        eventType: "walkthrough",
        handler: (event) => {
            const payload = event?.data as WalkthroughEventPayload | undefined;
            if (!payload || !payload.action) return;
            applyWalkthroughEvent(payload, true);
        },
    });
}
