// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// probeOnboardingButton 的文案白名单契约。
//
// 为什么需要它：验证台的第一步是「点掉首次启动的引导向导」，白名单只认英文时，
// 中文机器（i18next 按 navigator.language 探测 → zh）上向导永远点不掉，弹窗覆盖层
// 留在工作区上，后面所有真机点击/可见性断言都不可信（2026-12-17 overview-refresh 台实测）。
// 这里直接从 locale 文件读真实按钮文案，锁住「中英两套都能点掉、后退型不能误点」。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { ONBOARDING_FORWARD_LABELS } from "./probes.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

function onboardingMessages(locale) {
    const file = path.join(repoRoot, "frontend", "i18n", "locales", locale, "onboarding.json");
    return JSON.parse(readFileSync(file, "utf8"));
}

/** 首次启动流程里所有"前进"型按钮的真实文案（从 locale 取，文案改了这里就红）。 */
function forwardLabels(locale) {
    const msg = onboardingMessages(locale);
    return [
        msg.init.continueButton,
        msg.features.footer.getStarted,
        msg.features.footer.next,
        msg.features.footer.skip,
        msg.noTelemetryStar.maybeLaterButton,
        msg.starAsk.maybeLater,
    ];
}

/** "倒退"型按钮：不许被当成前进按钮点掉。 */
function backwardLabels(locale) {
    const msg = onboardingMessages(locale);
    return [msg.features.footer.prev, locale === "zh" ? "取消" : "Cancel"];
}

test("引导向导前进按钮：中英两套文案都命中（否则中文机器上向导点不掉）", () => {
    for (const locale of ["en", "zh"]) {
        const labels = forwardLabels(locale);
        for (const label of labels) {
            assert.ok(
                ONBOARDING_FORWARD_LABELS.test(label.trim()),
                `${locale} 前进按钮「${label}」没进白名单 → 该语言的首次启动向导永远点不掉`
            );
        }
    }
});

test("引导向导后退按钮：不许命中（否则循环点按会退回到上一页）", () => {
    for (const locale of ["en", "zh"]) {
        for (const label of backwardLabels(locale)) {
            assert.equal(
                ONBOARDING_FORWARD_LABELS.test(label.trim()),
                false,
                `${locale} 的「${label}」是后退/取消，不能进前进白名单`
            );
        }
    }
});

test("文案带尾随指示符（跳过导览 >）也能命中", () => {
    assert.ok(ONBOARDING_FORWARD_LABELS.test("Skip Feature Tour >"));
    assert.ok(ONBOARDING_FORWARD_LABELS.test("跳过功能导览 >"));
    assert.ok(ONBOARDING_FORWARD_LABELS.test("跳过功能导览>"));
});

test("probeOnboardingButton 用同一份白名单（探针与契约不分叉）", async () => {
    const { probeOnboardingButton } = await import("./probes.mjs");
    const probe = probeOnboardingButton();
    assert.ok(probe.includes(ONBOARDING_FORWARD_LABELS.toString()), "探针里的正则已与导出的白名单分叉");
    assert.ok(probe.includes("__clean(el.textContent)"), "探针必须继续用 __clean 归一化（LRM/首尾空白）");
});
