// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * 新 Tab / 冷 Tab 首屏启动的可测接缝（不依赖 React / Electron / 真实 DOM）。
 *
 * 背景（design/plans/new-tab-black-screen-fix-2026-12-07.md §2 根因 2/3/5）：
 *   ① `initBare()` 必须等 9.47MB 字体 + `document.fonts.ready` 才发 `"ready"`；
 *   ② `initWaveWrap()` 的 catch 既不 root.render 也不发 `wave-ready`，主进程
 *      `waveReadyPromise` 永远等不到 → 空 `#main` 黑屏 + 整窗 Tab 切换死锁；
 *   ③ 发 `wave-ready` 时 body 的 `visibility: hidden / opacity: 0` 还没清，切屏瞬间
 *      仍会露 1~2 帧黑底。
 *
 * 这里只放**纯编排**：谁先谁后 + 兜底保证。真实副作用（document / getApi）由
 * `frontend/wave.ts` 注入，方便单测锁死顺序契约。
 */

/** body 上标记「首屏还没画好」的 class */
export const InitTransparentClass = "is-transparent";

/** 等一帧的兜底时间：极端离屏/隐藏窗口下 rAF 可能不触发，不能把首屏挂死 */
export const PaintFallbackTimeoutMs = 100;

export interface RevealTarget {
    style: { visibility: unknown; opacity: unknown };
    classList: { add(className: string): void; remove(className: string): void };
}

/** 首屏未就绪：先藏起来，避免用户看到半成品/纯黑底（沿用旧行为） */
export function hideBodyForInit(target: RevealTarget): void {
    target.style.visibility = "hidden";
    target.style.opacity = "0";
    target.classList.add(InitTransparentClass);
}

/** 首屏就绪：恢复可见性（必须在发 wave-ready 之前调用） */
export function revealBody(target: RevealTarget): void {
    target.style.visibility = null;
    target.style.opacity = null;
    target.classList.remove(InitTransparentClass);
}

export interface PaintWaitDeps {
    /** 默认 window.requestAnimationFrame；离屏环境可注入 setTimeout */
    raf?: (cb: () => void) => void;
    timeoutMs?: number;
}

/** 等浏览器真正画一帧；rAF 不回调时用 timeout 兜底 resolve（永不 reject） */
export function waitForPaint(deps: PaintWaitDeps = {}): Promise<void> {
    const timeoutMs = deps.timeoutMs ?? PaintFallbackTimeoutMs;
    const raf =
        deps.raf ??
        ((cb: () => void) => {
            if (typeof requestAnimationFrame === "function") {
                requestAnimationFrame(cb);
            } else {
                setTimeout(cb, 0);
            }
        });
    return new Promise<void>((resolve) => {
        let done = false;
        let timer: ReturnType<typeof setTimeout> = null;
        const finish = () => {
            if (done) {
                return;
            }
            done = true;
            if (timer != null) {
                clearTimeout(timer);
            }
            resolve();
        };
        timer = setTimeout(finish, timeoutMs);
        raf(finish);
    });
}

export interface ShellPaintWaitDeps extends PaintWaitDeps {
    /** 同步强制样式刷新，确保 revealBody 在离开渲染进程前已写入 layout */
    flushStyle?: () => void;
    /** 注入不受 Chromium 1Hz 后台定时器节流钳制的宏任务调度器（默认 MessageChannel） */
    scheduleMacrotask?: (cb: () => void) => void;
}

function defaultScheduleUnthrottledMacrotask(cb: () => void): void {
    if (typeof MessageChannel === "function") {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
            channel.port1.onmessage = null;
            channel.port1.close();
            channel.port2.close();
            cb();
        };
        channel.port2.postMessage(null);
        return;
    }
    setTimeout(cb, 0);
}

/**
 * 离屏轻壳提交等待（cold-tab-switch-perf）：
 *
 * 根因：WebContentsView 在离屏 (-15000,-15000) 且 backgroundThrottling:true 时，
 * Chromium 会暂停 rAF 并把 setTimeout(100) 对齐到 1Hz（实测 paintMs = 424~1351ms），
 * 导致主进程迟迟拿不到 wave-ready、用户点完冷 Tab 干等 1~2 秒不跳转。
 *
 * 解决：先同步 flushStyle 把 revealBody 落进布局，再让 rAF 与「两拍 MessageChannel 宏任务」
 * 竞速（MessageChannel 不受 Chromium 1Hz 后台定时器钳制；两拍足以排空 React 副作用/布局提交）：
 * - 视图已在前台时 rAF 在 ≤16ms 内胜出；
 * - 视图在离屏被节流时，两拍 MessageChannel 在 ~2~4ms 胜出，立刻发 wave-ready 让主进程
 *   把视图拉到 (0,0) 退出后台节流，随后在前台全速首绘与水合。
 */
export function waitForShellPaint(deps: ShellPaintWaitDeps = {}): Promise<void> {
    try {
        deps.flushStyle?.();
    } catch {
        // 样式刷新异常不许阻断首屏
    }
    const timeoutMs = deps.timeoutMs ?? PaintFallbackTimeoutMs;
    const raf =
        deps.raf ??
        ((cb: () => void) => {
            if (typeof requestAnimationFrame === "function") {
                requestAnimationFrame(cb);
            } else {
                setTimeout(cb, 0);
            }
        });
    const scheduleMacrotask = deps.scheduleMacrotask ?? defaultScheduleUnthrottledMacrotask;
    return new Promise<void>((resolve) => {
        let done = false;
        let timer: ReturnType<typeof setTimeout> = null;
        const finish = () => {
            if (done) {
                return;
            }
            done = true;
            if (timer != null) {
                clearTimeout(timer);
            }
            resolve();
        };
        timer = setTimeout(finish, timeoutMs);
        raf(finish);
        // 两拍宏任务：第 1 拍让 React 自身 MessageChannel 队列排空，第 2 拍确认 DOM 提交落定
        scheduleMacrotask(() => {
            if (done) {
                return;
            }
            scheduleMacrotask(finish);
        });
    });
}

/**
 * 发 "ready"（主进程 initPromise）不等字体就绪。
 *
 * 字体（尤其 4×2.4MB 的 hacknerdmono TTF）只影响终端字形，不该决定窗口能不能
 * 进入下一阶段；`document.fonts.ready` 到了再跑后置动作（日志/重测）。
 */
export function notifyFontsReadyNonBlocking(
    fonts: { ready?: Promise<unknown> } | null,
    onReady: () => void,
    onFontsReady?: () => void
): void {
    try {
        onReady();
    } catch (e) {
        // ready 是主进程的闸门，这里的回调异常不能反而把闸门关死
    }
    try {
        fonts?.ready?.then(
            () => {
                try {
                    onFontsReady?.();
                } catch (e) {
                    // 后置动作失败只影响日志
                }
            },
            () => {
                // 字体加载失败：忽略，ready 早已发出
            }
        );
    } catch (e) {
        // 非标准环境（无 FontFaceSet）忽略
    }
}

export interface WaveBootHooks {
    /** 清 body 的 visibility/opacity/is-transparent */
    reveal: () => void;
    /** 等一帧（内部自带超时兜底） */
    waitForPaint: () => Promise<void>;
    /** getApi().setWindowInitStatus("wave-ready") */
    sendWaveReady: () => void;
    /** initWave 抛错时渲染可重试的错误态（Reload 按钮） */
    renderFallbackError: (err: unknown) => void;
    logError?: (message: string, err?: unknown) => void;
}

/**
 * 启动收尾的固定顺序：reveal → 等一帧 → wave-ready。
 *
 * 每一步都单独兜底：任何一步抛错都不能吞掉 `wave-ready`（否则主进程永久等待，
 * 整窗 Tab 切换全部失效）。
 */
export async function finishWaveBoot(hooks: WaveBootHooks): Promise<void> {
    try {
        hooks.reveal();
    } catch (e) {
        hooks.logError?.("reveal body failed", e);
    }
    try {
        await hooks.waitForPaint();
    } catch (e) {
        hooks.logError?.("wait for first paint failed", e);
    }
    try {
        hooks.sendWaveReady();
    } catch (e) {
        hooks.logError?.("send wave-ready failed", e);
    }
}

/**
 * 首屏初始化生命周期：initWave 成功或失败，最后都必须走到 finishWaveBoot。
 */
export async function runInitWaveLifecycle(initWave: () => Promise<void>, hooks: WaveBootHooks): Promise<void> {
    try {
        await initWave();
    } catch (e) {
        try {
            hooks.logError?.("Error in initWave", e);
        } catch (logErr) {
            // 日志本身不许影响兜底
        }
        try {
            hooks.renderFallbackError(e);
        } catch (renderErr) {
            try {
                hooks.logError?.("render init error fallback failed", renderErr);
            } catch (logErr) {
                // 同上
            }
        }
    } finally {
        await finishWaveBoot(hooks);
    }
}

// ── Pack 3（cold-tab-switch-perf）：重块水合闸门 ─────────────────────────────
//
// 冷切根因 1：视图停在离屏 (-15000,-15000) 且 backgroundThrottling: true 时，
// Chromium 会把 rAF/定时器降频 —— 重型 TileLayout/Block/TermWrap/WebglAddon 的挂载
// 被卡在慢车道里憋 4~7s 才能发 wave-ready。两阶段首屏把它拆开：
//   阶段 1（轻壳）：只渲染主题底色 + Tab 框架占位，立即 reveal → paint → wave-ready，
//     主进程随即 finalizePositioning 把视图切到 (0,0) —— 退出后台节流；
//   阶段 2（水合）：enableHeavyHydration() 打开闸门，下一帧全速挂载重型树。
//
// 闸门是纯模块状态 + 订阅通知（useSyncExternalStore 的 getSnapshot/subscribe 契约），
// 不依赖 React/Electron/DOM，方便单测锁死语义。一次性、不可逆（打开后所有后续
// TabContent 挂载直接走全量路径，preload/保活 Tab 不受影响）。
let heavyHydrationEnabled = false;
const heavyHydrationListeners = new Set<() => void>();

/** 闸门是否已打开（重块允许挂载） */
export function isHeavyHydrationEnabled(): boolean {
    return heavyHydrationEnabled;
}

/** 订阅闸门变化（useSyncExternalStore 契约：通知后同步重读 isHeavyHydrationEnabled） */
export function subscribeHeavyHydration(listener: () => void): () => void {
    heavyHydrationListeners.add(listener);
    return () => {
        heavyHydrationListeners.delete(listener);
    };
}

/** 打开闸门并通知所有订阅者；幂等（重复调用不重复通知）。 */
export function enableHeavyHydration(): void {
    if (heavyHydrationEnabled) {
        return;
    }
    heavyHydrationEnabled = true;
    for (const listener of [...heavyHydrationListeners]) {
        try {
            listener();
        } catch (e) {
            // 单个订阅者异常不许拦住闸门通知
        }
    }
}

/** 仅供测试：复位闸门与订阅者（生产代码禁止调用）。 */
export function resetHeavyHydrationForTest(): void {
    heavyHydrationEnabled = false;
    heavyHydrationListeners.clear();
}

export interface HeavyHydrationHooks {
    /**
     * 重块水合（wave-ready 之后、视图已在 (0,0) 全速跑）。此阶段的任何异常都
     * 不许再动 wave-ready —— 它已经发过了；只允许记日志并继续降级运行。
     */
    hydrateHeavy: () => Promise<void>;
}

/**
 * 两阶段首屏生命周期（Pack 3，cold-tab-switch-perf）：
 *
 *   shellPhase 成功 → reveal → paint → wave-ready → hydrateHeavy（异常只记日志）
 *   shellPhase 失败 → 渲染可重试错误态 → reveal → paint → wave-ready（绝不锁死主进程）
 *
 * 与 runInitWaveLifecycle 的关键差异：finishWaveBoot 不再等重型树提交 —— 轻壳
 * 提交即可上屏脱离节流；hydrateHeavy 里挂载 TileLayout/Block/TermWrap/WebglAddon。
 */
export async function runTwoPhaseInitWaveLifecycle(
    shellPhase: () => Promise<void>,
    hooks: WaveBootHooks,
    heavy: HeavyHydrationHooks
): Promise<void> {
    let shellOk = false;
    try {
        await shellPhase();
        shellOk = true;
    } catch (e) {
        try {
            hooks.logError?.("Error in initWave", e);
        } catch (logErr) {
            // 日志本身不许影响兜底
        }
        try {
            hooks.renderFallbackError(e);
        } catch (renderErr) {
            try {
                hooks.logError?.("render init error fallback failed", renderErr);
            } catch (logErr) {
                // 同上
            }
        }
    }
    // 成功/失败任何路径都必须 reveal → paint → wave-ready（init-boot 兜底契约）
    await finishWaveBoot(hooks);
    if (!shellOk) {
        return;
    }
    try {
        await heavy.hydrateHeavy();
    } catch (e) {
        try {
            hooks.logError?.("Error in heavy hydration (after wave-ready)", e);
        } catch (logErr) {
            // wave-ready 早已发出，水合失败只降级不回滚
        }
    }
}
