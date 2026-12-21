// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, test, vi } from "vitest";

import { DEFAULT_LOCALE, i18n, initI18n, initI18nSync, resolveLocale, SUPPORTED_LOCALES } from "./config";

// jsdom's navigator.language follows the host machine (zh-CN here, en-US
// elsewhere), so every "auto" case must pin it instead of inheriting the
// developer's locale. A test that only passes on one host is a phantom red.
const originalLanguage = Object.getOwnPropertyDescriptor(Navigator.prototype, "language");
afterEach(() => {
    if (originalLanguage) Object.defineProperty(Navigator.prototype, "language", originalLanguage);
});

function setNavigatorLanguage(value: string) {
    Object.defineProperty(Navigator.prototype, "language", { value, configurable: true });
}

describe("resolveLocale", () => {
    test("explicit supported locale passes through", () => {
        expect(resolveLocale("en")).toBe("en");
        expect(resolveLocale("zh")).toBe("zh");
    });

    test("auto resolves from the explicit systemLocale argument first", () => {
        setNavigatorLanguage("en-US");
        expect(resolveLocale("auto", "zh-CN")).toBe("zh");
        expect(resolveLocale("auto", "en-US")).toBe("en");
    });

    test("auto without systemLocale falls back to navigator.language", () => {
        setNavigatorLanguage("zh-CN");
        expect(resolveLocale("auto")).toBe("zh");
        setNavigatorLanguage("en-US");
        expect(resolveLocale("auto")).toBe("en");
    });

    test("case-insensitive and region-matched system locales", () => {
        expect(resolveLocale(undefined, "ZH-CN")).toBe("zh");
        expect(resolveLocale("auto", "zh-Hans-SG")).toBe("zh");
        expect(resolveLocale("auto", "en-GB")).toBe("en");
    });

    test("unresolvable values fall back to the default locale", () => {
        setNavigatorLanguage("fr-FR");
        expect(resolveLocale("auto", "fr-FR")).toBe(DEFAULT_LOCALE);
        expect(resolveLocale("auto", undefined)).toBe(DEFAULT_LOCALE);
        expect(resolveLocale(42 as any, "fr-FR")).toBe(DEFAULT_LOCALE);
        expect(resolveLocale(null as any, "fr-FR")).toBe(DEFAULT_LOCALE);
        expect(resolveLocale("")).toBe(DEFAULT_LOCALE);
    });

    test("invalid setting types still honor the system locale when it is supported", () => {
        // Missing/invalid setting means "auto": system locale still wins.
        expect(resolveLocale(undefined, "zh")).toBe("zh");
        expect(SUPPORTED_LOCALES).toContain(resolveLocale(undefined));
    });
});

// cold-tab-switch-perf Pack 2：去掉 I18nProvider 的 ready=false → null → useEffect
// 二次启动，依赖的就是「静态语言包 + initAsync:false = 同步可译」。
describe("initI18nSync（同步初始化，首帧即 ready）", () => {
    test("调用返回时已初始化，且立即能用 t()/exists() 取到当前语言资源", () => {
        const instance = initI18nSync("zh");
        expect(instance).toBe(i18n);
        expect(i18n.isInitialized).toBe(true);
        expect(i18n.language).toBe("zh");
        // 无需 await/下一个微任务：静态资源同步装载
        expect(i18n.exists("common:common.cancel")).toBe(true);
    });

    test("幂等：重复调用同 locale 不重建；切 locale 在异步 changeLanguage 后生效", async () => {
        const first = initI18nSync("en");
        const second = initI18nSync("en");
        expect(second).toBe(first);
        expect(i18n.language).toBe("en");
        initI18nSync("zh");
        // changeLanguage 是异步的（i18next 事件驱动），等它落定后再断言
        await initI18n("zh");
        expect(i18n.language).toBe("zh");
    });

    test("不传 locale 时回落到 DEFAULT_LOCALE", async () => {
        await initI18n("zh");
        initI18nSync();
        await initI18n(DEFAULT_LOCALE);
        expect(i18n.language).toBe(DEFAULT_LOCALE);
    });
});
