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
