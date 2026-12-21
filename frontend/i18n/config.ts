// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import i18n from "i18next";
import { initReactI18next } from "react-i18next";
export { i18n };

import enAiaudit from "./locales/en/aiaudit.json";
import enAifilediff from "./locales/en/aifilediff.json";
import enAipanel from "./locales/en/aipanel.json";
import enAisessions from "./locales/en/aisessions.json";
import enBlockEditor from "./locales/en/block-editor.json";
import enBlock from "./locales/en/block.json";
import enCommon from "./locales/en/common.json";
import enCommontext from "./locales/en/commontext.json";
import enElement from "./locales/en/element.json";
import enHero from "./locales/en/hero.json";
import enLauncher from "./locales/en/launcher.json";
import enModals from "./locales/en/modals.json";
import enOnboarding from "./locales/en/onboarding.json";
import enPreview from "./locales/en/preview.json";
import enProcessviewer from "./locales/en/processviewer.json";
import enScheduledtasks from "./locales/en/scheduledtasks.json";
import enSessionOverview from "./locales/en/session-overview.json";
import enTab from "./locales/en/tab.json";
import enTerm from "./locales/en/term.json";
import enTsunami from "./locales/en/tsunami.json";
import enVcs from "./locales/en/vcs.json";
import enWaveai from "./locales/en/waveai.json";
import enWaveconfig from "./locales/en/waveconfig.json";
import enWebview from "./locales/en/webview.json";
import enWorkspace from "./locales/en/workspace.json";
import zhAiaudit from "./locales/zh/aiaudit.json";
import zhAifilediff from "./locales/zh/aifilediff.json";
import zhAipanel from "./locales/zh/aipanel.json";
import zhAisessions from "./locales/zh/aisessions.json";
import zhBlockEditor from "./locales/zh/block-editor.json";
import zhBlock from "./locales/zh/block.json";
import zhCommon from "./locales/zh/common.json";
import zhCommontext from "./locales/zh/commontext.json";
import zhElement from "./locales/zh/element.json";
import zhHero from "./locales/zh/hero.json";
import zhLauncher from "./locales/zh/launcher.json";
import zhModals from "./locales/zh/modals.json";
import zhOnboarding from "./locales/zh/onboarding.json";
import zhPreview from "./locales/zh/preview.json";
import zhProcessviewer from "./locales/zh/processviewer.json";
import zhScheduledtasks from "./locales/zh/scheduledtasks.json";
import zhSessionOverview from "./locales/zh/session-overview.json";
import zhTab from "./locales/zh/tab.json";
import zhTerm from "./locales/zh/term.json";
import zhTsunami from "./locales/zh/tsunami.json";
import zhVcs from "./locales/zh/vcs.json";
import zhWaveai from "./locales/zh/waveai.json";
import zhWaveconfig from "./locales/zh/waveconfig.json";
import zhWebview from "./locales/zh/webview.json";
import zhWorkspace from "./locales/zh/workspace.json";

export const SUPPORTED_LOCALES = ["en", "zh"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
/** What the `ui:locale` setting accepts. "auto" follows the system locale. */
export type LocaleSetting = Locale | "auto";
export const DEFAULT_LOCALE: Locale = "en";
export const FALLBACK_LOCALE: Locale = "en";
export const NS = [
    "common",
    "onboarding",
    "tab",
    "aipanel",
    "session-overview",
    "commontext",
    "block",
    "element",
    "block-editor",
    "waveconfig",
    "term",
    "preview",
    "aisessions",
    "vcs",
    "aiaudit",
    "hero",
    "scheduledtasks",
    "processviewer",
    "webview",
    "launcher",
    "modals",
    "workspace",
    "tsunami",
    "waveai",
    "aifilediff",
] as const;

/**
 * Normalize a `ui:locale` setting value ("auto" | "en" | "zh") into a concrete
 * locale. "auto" (and unknown values) resolve against the system locale
 * (`navigator.language` in the renderer unless `systemLocale` is provided).
 * Never throws: anything unresolvable falls back to DEFAULT_LOCALE ("en").
 */
export function resolveLocale(setting: unknown, systemLocale?: string | null): Locale {
    if (typeof setting === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(setting)) {
        return setting as Locale;
    }
    // "auto" (the default) or an unknown value: follow the system locale.
    const candidates = [systemLocale, typeof navigator !== "undefined" ? navigator.language : null];
    for (const candidate of candidates) {
        if (!candidate) continue;
        const lower = candidate.toLowerCase();
        for (const locale of SUPPORTED_LOCALES) {
            if (lower === locale || lower.startsWith(`${locale}-`)) return locale;
        }
    }
    return DEFAULT_LOCALE;
}

function buildI18nInitOptions(language: Locale) {
    return {
        lng: language,
        fallbackLng: FALLBACK_LOCALE,
        supportedLngs: [...SUPPORTED_LOCALES],
        ns: [...NS],
        defaultNS: "common",
        resources: {
            en: {
                common: enCommon,
                onboarding: enOnboarding,
                tab: enTab,
                aipanel: enAipanel,
                "session-overview": enSessionOverview,
                commontext: enCommontext,
                block: enBlock,
                element: enElement,
                "block-editor": enBlockEditor,
                waveconfig: enWaveconfig,
                term: enTerm,
                preview: enPreview,
                aisessions: enAisessions,
                vcs: enVcs,
                aiaudit: enAiaudit,
                hero: enHero,
                scheduledtasks: enScheduledtasks,
                processviewer: enProcessviewer,
                webview: enWebview,
                launcher: enLauncher,
                modals: enModals,
                workspace: enWorkspace,
                tsunami: enTsunami,
                waveai: enWaveai,
                aifilediff: enAifilediff,
            },
            zh: {
                common: zhCommon,
                onboarding: zhOnboarding,
                tab: zhTab,
                aipanel: zhAipanel,
                "session-overview": zhSessionOverview,
                commontext: zhCommontext,
                block: zhBlock,
                element: zhElement,
                "block-editor": zhBlockEditor,
                waveconfig: zhWaveconfig,
                term: zhTerm,
                preview: zhPreview,
                aisessions: zhAisessions,
                vcs: zhVcs,
                aiaudit: zhAiaudit,
                hero: zhHero,
                scheduledtasks: zhScheduledtasks,
                processviewer: zhProcessviewer,
                webview: zhWebview,
                launcher: zhLauncher,
                modals: zhModals,
                workspace: zhWorkspace,
                tsunami: zhTsunami,
                waveai: zhWaveai,
                aifilediff: zhAifilediff,
            },
        },
        interpolation: {
            escapeValue: false,
        },
        react: {
            useSuspense: false,
        },
    };
}

/**
 * Initialize the renderer i18next instance. All resources are statically
 * bundled (no HttpBackend, no language detector) — in Electron the locale
 * files ship with the app, so there is no async loading path at all.
 * Idempotent: a repeat call with a different locale switches language
 * instead of re-initializing (i18next rejects a second `init`).
 *
 * @param initialLocale - resolved locale (from Wave `ui:locale`, see
 *   `resolveLocale`); falls back to DEFAULT_LOCALE.
 */
export async function initI18n(initialLocale?: Locale): Promise<typeof i18n> {
    const language: Locale = initialLocale ?? DEFAULT_LOCALE;
    if (i18n.isInitialized) {
        if (i18n.language !== language) {
            await i18n.changeLanguage(language);
        }
        return i18n;
    }
    await i18n.use(initReactI18next).init(buildI18nInitOptions(language));
    return i18n;
}

/**
 * Pack 2（cold-tab-switch-perf）：同步初始化。
 *
 * 所有语言包静态打包，无任何异步 IO —— 用 `initAsync: false` 让
 * i18next `init()` 在调用栈内同步完成，返回时 `i18n.isInitialized === true`、
 * `t()` 可直接出译文。I18nProvider 用它消除旧实现「首轮 ready=false →
 * return null → useEffect setReady(true)」造成的整树二次启动（首屏白等一轮）。
 *
 * 幂等语义与 initI18n 一致：已初始化时只切语言（changeLanguage 异步，
 * 完成后 i18next 事件驱动订阅组件更新）。返回 i18n 实例本身。
 */
export function initI18nSync(initialLocale?: Locale): typeof i18n {
    const language: Locale = initialLocale ?? DEFAULT_LOCALE;
    if (i18n.isInitialized) {
        if (i18n.language !== language) {
            void i18n.changeLanguage(language).catch((err) => {
                console.error("[i18n] changeLanguage failed", err);
            });
        }
        return i18n;
    }
    void i18n
        .use(initReactI18next)
        .init({ ...buildI18nInitOptions(language), initAsync: false })
        .catch((err) => {
            console.error("[i18n] init failed", err);
        });
    return i18n;
}
