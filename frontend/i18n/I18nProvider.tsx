// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { getSettingsKeyAtom } from "@/app/store/global";
import { useEffect, useRef } from "react";
import { useAtomValue } from "jotai";

import { initI18nSync, resolveLocale, type Locale } from "./config";
import { I18nModel } from "./i18nmodel";

/**
 * App-level i18n provider.
 *
 * Resolves the locale from Wave config `ui:locale` ("auto" follows the
 * system locale). All locale resources are statically bundled, and
 * `initI18nSync` (initAsync:false) completes i18next initialization
 * synchronously — so the first render pass is already ready and children
 * mount immediately. The old `ready=false -> return null -> useEffect
 * setReady(true)` gate caused a full-tree empty render round on every
 * cold tab switch (removed in cold-tab-switch-perf Pack 2).
 *
 * Runtime `ui:locale` changes are pushed through
 * `I18nModel.setActiveLocale`, which also forwards them to the Electron
 * main process so native menus follow.
 */
export function I18nProvider({ children }: { children: React.ReactNode }) {
    const localeSetting = useAtomValue(getSettingsKeyAtom("ui:locale"));
    const resolvedLocale: Locale = resolveLocale(localeSetting);
    const appliedLocaleRef = useRef<Locale | null>(null);

    // First mount: apply the resolved locale synchronously (idempotent —
    // initI18nSync only switches language if it differs). Subsequent
    // changes are handled by the effect below.
    if (appliedLocaleRef.current === null) {
        appliedLocaleRef.current = resolvedLocale;
        initI18nSync(resolvedLocale);
    }

    // Runtime locale changes: mirror into the model (i18next + main process).
    // The first run (mount) is skipped — initI18nSync already applied it, and the
    // main process booted with the launch-settings locale anyway.
    useEffect(() => {
        if (appliedLocaleRef.current === resolvedLocale) return;
        appliedLocaleRef.current = resolvedLocale;
        I18nModel.getInstance().setActiveLocale(resolvedLocale);
    }, [resolvedLocale]);

    return <>{children}</>;
}
