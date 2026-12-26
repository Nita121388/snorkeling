// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 「打开新 Tab / 冷 Tab 容易黑屏」P1 前端初始化契约（根因 2/3/5）。
//
// 真机实锤（design/plans/new-tab-black-screen-fix-2026-12-07.md §1 E4）：
//   `Error in initWave` 之后 `initWaveWrap` 的 catch 既不 root.render 也不发 wave-ready，
//   主进程 `waveReadyPromise` 永远等不到 → 空 #main 黑屏 + 整窗 Tab 切换死锁。
//
// 这组用例锁死三件事，全部与具体框架解耦（注入的钩子只记录调用顺序）：
//   ① 可见性恢复必须早于 wave-ready（否则切屏瞬间还会露 1~2 帧黑底）；
//   ② 任何异常路径都要发 wave-ready（主进程绝不无限等）；
//   ③ initBare 的 "ready" 不被 document.fonts.ready 阻塞（9.47MB 字体）。

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    enableHeavyHydration,
    finishWaveBoot,
    isHeavyHydrationEnabled,
    notifyFontsReadyNonBlocking,
    resetHeavyHydrationForTest,
    revealBody,
    RevealTarget,
    runInitWaveLifecycle,
    runTwoPhaseInitWaveLifecycle,
    subscribeHeavyHydration,
    waitForPaint,
    waitForShellPaint,
    WaveBootHooks,
} from "./init-boot";

type TestTarget = RevealTarget & {
    style: Record<string, unknown>;
    classList: RevealTarget["classList"] & { classes: Set<string>; contains: (c: string) => boolean };
};

function makeTarget(style: Record<string, unknown> = {}): TestTarget {
    const classes = new Set<string>(["is-transparent", "some-other"]);
    return {
        style: { visibility: "hidden", opacity: "0", ...style },
        classList: {
            classes,
            add: (c: string) => {
                classes.add(c);
            },
            remove: (c: string) => {
                classes.delete(c);
            },
            contains: (c: string) => classes.has(c),
        },
    } as TestTarget;
}

function makeHooks(order: string[], impl: Partial<WaveBootHooks> = {}): WaveBootHooks {
    return {
        reveal: () => order.push("reveal"),
        waitForPaint: async () => {
            order.push("paint");
        },
        sendWaveReady: () => order.push("wave-ready"),
        renderFallbackError: () => order.push("fallback"),
        logError: () => {},
        ...impl,
    };
}

describe("revealBody", () => {
    it("清除 visibility / opacity / is-transparent 三件套", () => {
        const target = makeTarget();
        revealBody(target);
        expect(target.style.visibility).toBeNull();
        expect(target.style.opacity).toBeNull();
        expect(target.classList.contains("is-transparent")).toBe(false);
        // 其它 class 不受影响
        expect(target.classList.contains("some-other")).toBe(true);
    });
});

describe("waitForPaint", () => {
    it("优先等一帧 requestAnimationFrame", async () => {
        const raf = vi.fn((cb: () => void) => cb());
        await waitForPaint({ raf, timeoutMs: 100 });
        expect(raf).toHaveBeenCalledTimes(1);
    });

    it("rAF 永不回调时 100ms 兜底 resolve（离屏/极端场景不许卡住首屏）", async () => {
        vi.useFakeTimers();
        try {
            const raf = vi.fn(() => {});
            let settled = false;
            const pending = waitForPaint({ raf, timeoutMs: 100 }).then(() => {
                settled = true;
            });
            await vi.advanceTimersByTimeAsync(99);
            expect(settled).toBe(false);
            await vi.advanceTimersByTimeAsync(2);
            await pending;
            expect(settled).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("notifyFontsReadyNonBlocking", () => {
    it("fonts.ready 永不 resolve 也立刻回调（不再阻塞 ready）", () => {
        const onReady = vi.fn();
        const onFontsReady = vi.fn();
        notifyFontsReadyNonBlocking({ ready: new Promise(() => {}) }, onReady, onFontsReady);
        expect(onReady).toHaveBeenCalledTimes(1);
        expect(onFontsReady).not.toHaveBeenCalled();
    });

    it("字体就绪后只回调一次后置动作，不重复发 ready", async () => {
        const onReady = vi.fn();
        const onFontsReady = vi.fn();
        notifyFontsReadyNonBlocking({ ready: Promise.resolve() }, onReady, onFontsReady);
        await Promise.resolve();
        await Promise.resolve();
        expect(onReady).toHaveBeenCalledTimes(1);
        expect(onFontsReady).toHaveBeenCalledTimes(1);
    });

    it("无障碍环境（document.fonts 缺失）也要发 ready", () => {
        const onReady = vi.fn();
        notifyFontsReadyNonBlocking(null, onReady);
        expect(onReady).toHaveBeenCalledTimes(1);
    });
});

describe("finishWaveBoot 顺序契约", () => {
    it("先恢复可见性、再等一帧、最后才发 wave-ready", async () => {
        const order: string[] = [];
        await finishWaveBoot(makeHooks(order));
        expect(order).toEqual(["reveal", "paint", "wave-ready"]);
    });
});

describe("runInitWaveLifecycle 异常兜底", () => {
    it("正常路径：initWave 成功后按 reveal → paint → wave-ready 收尾", async () => {
        const order: string[] = [];
        await runInitWaveLifecycle(async () => {
            order.push("init");
        }, makeHooks(order));
        expect(order).toEqual(["init", "reveal", "paint", "wave-ready"]);
    });

    it("initWave 抛错：渲染可重试错误态，且仍然 reveal → paint → wave-ready（绝不锁死主进程）", async () => {
        const order: string[] = [];
        const logError = vi.fn();
        await runInitWaveLifecycle(
            async () => {
                throw new Error("error getting object: context deadline exceeded");
            },
            makeHooks(order, { logError })
        );
        expect(order).toEqual(["fallback", "reveal", "paint", "wave-ready"]);
        expect(logError).toHaveBeenCalledTimes(1);
    });

    it("错误态渲染自身抛错时也不许拦住 wave-ready", async () => {
        const order: string[] = [];
        await runInitWaveLifecycle(
            async () => {
                throw new Error("boom");
            },
            makeHooks(order, {
                renderFallbackError: () => {
                    order.push("fallback");
                    throw new Error("render failed");
                },
            })
        );
        expect(order).toContain("wave-ready");
    });

    it("reveal/paint 抛错时 wave-ready 仍必须发出", async () => {
        const order: string[] = [];
        await runInitWaveLifecycle(
            async () => {},
            makeHooks(order, {
                reveal: () => {
                    throw new Error("reveal failed");
                },
            })
        );
        expect(order).toContain("wave-ready");
    });
});

// ── Pack 3（cold-tab-switch-perf）：重块水合闸门 + 两阶段首屏 ──────────────────
//
// 锁死三件事：
//   ① 闸门一次性不可逆 + 订阅通知（useSyncExternalStore 契约）；
//   ② 轻壳成功时 wave-ready 先于重块水合（否则主进程 finalizePositioning 永远等不到
//      旧语义的“全量首帧”，视图继续被按在 (-15000,-15000) 节流态里）；
//   ③ 轻壳失败/水合失败时都不许拦截 wave-ready 或向外抛错。
describe("重块水合闸门（heavy hydration gate）", () => {
    beforeEach(() => {
        resetHeavyHydrationForTest();
    });

    afterEach(() => {
        resetHeavyHydrationForTest();
    });

    it("默认关闭；enableHeavyHydration 打开后永久生效（幂等，不重复通知）", () => {
        const listener = vi.fn();
        const unsub = subscribeHeavyHydration(listener);
        expect(isHeavyHydrationEnabled()).toBe(false);
        enableHeavyHydration();
        expect(isHeavyHydrationEnabled()).toBe(true);
        expect(listener).toHaveBeenCalledTimes(1);
        enableHeavyHydration();
        expect(listener).toHaveBeenCalledTimes(1);
        unsub();
    });

    it("订阅者取消订阅后不再收到通知；单个订阅者抛错不拦住其他订阅者", () => {
        const calls: string[] = [];
        const unsubBad = subscribeHeavyHydration(() => {
            calls.push("bad");
            throw new Error("listener boom");
        });
        const unsubGood = subscribeHeavyHydration(() => calls.push("good"));
        enableHeavyHydration();
        expect(calls).toEqual(["bad", "good"]);
        unsubBad();
        unsubGood();
        expect(subscribeHeavyHydration(() => {})()).toBeUndefined();
    });
});

describe("runTwoPhaseInitWaveLifecycle 两阶段契约", () => {
    it("正常路径：轻壳 → reveal → paint → wave-ready → 重块水合（顺序锁死）", async () => {
        const order: string[] = [];
        await runTwoPhaseInitWaveLifecycle(
            async () => {
                order.push("shell");
            },
            makeHooks(order),
            {
                hydrateHeavy: async () => {
                    order.push("heavy");
                },
            }
        );
        expect(order).toEqual(["shell", "reveal", "paint", "wave-ready", "heavy"]);
    });

    it("轻壳抛错：渲染可重试错误态，仍 reveal → paint → wave-ready，且绝不进入水合阶段", async () => {
        const order: string[] = [];
        const logError = vi.fn();
        const heavy = vi.fn(async () => {
            order.push("heavy");
        });
        await runTwoPhaseInitWaveLifecycle(
            async () => {
                throw new Error("shell boom");
            },
            makeHooks(order, { logError }),
            { hydrateHeavy: heavy }
        );
        expect(order).toEqual(["fallback", "reveal", "paint", "wave-ready"]);
        expect(heavy).not.toHaveBeenCalled();
        expect(logError).toHaveBeenCalledTimes(1);
    });

    it("水合阶段抛错：wave-ready 已发出，不向外抛错，只记日志", async () => {
        const order: string[] = [];
        const logError = vi.fn();
        await runTwoPhaseInitWaveLifecycle(
            async () => {
                order.push("shell");
            },
            makeHooks(order, { logError }),
            {
                hydrateHeavy: async () => {
                    throw new Error("heavy boom");
                },
            }
        );
        expect(order).toEqual(["shell", "reveal", "paint", "wave-ready"]);
        expect(logError).toHaveBeenCalledTimes(1);
        expect(logError.mock.calls[0][0]).toContain("heavy hydration");
    });

    it("reveal 抛错（轻壳已成功）：wave-ready 仍发出，水合照常执行", async () => {
        const order: string[] = [];
        await runTwoPhaseInitWaveLifecycle(
            async () => {
                order.push("shell");
            },
            makeHooks(order, {
                reveal: () => {
                    order.push("reveal");
                    throw new Error("reveal failed");
                },
            }),
            {
                hydrateHeavy: async () => {
                    order.push("heavy");
                },
            }
        );
        expect(order).toContain("wave-ready");
        expect(order).toContain("heavy");
    });
});

describe("waitForShellPaint（冷切离屏去 1Hz 节流空等）", () => {
    it("rAF 不触发（离屏节流）时，先 flushStyle 再靠两拍宏任务快速 resolve，不等 timeout", async () => {
        const events: string[] = [];
        const queue: Array<() => void> = [];
        const promise = waitForShellPaint({
            flushStyle: () => events.push("flush"),
            raf: () => {
                // 模拟离屏 WebContentsView：rAF 永不回调
            },
            scheduleMacrotask: (cb) => {
                events.push("macrotask");
                queue.push(cb);
            },
            timeoutMs: 1000,
        });
        expect(events).toEqual(["flush", "macrotask"]);
        expect(queue).toHaveLength(1);
        // 第 1 拍触发第 2 拍
        queue.shift()();
        expect(events).toEqual(["flush", "macrotask", "macrotask"]);
        expect(queue).toHaveLength(1);
        // 第 2 拍 resolve
        queue.shift()();
        await promise;
    });

    it("前台场景 rAF 先触发时立刻 resolve，不再触发第 2 拍", async () => {
        let macroCount = 0;
        let rafCb: (() => void) | null = null;
        const promise = waitForShellPaint({
            raf: (cb) => {
                rafCb = cb;
            },
            scheduleMacrotask: () => {
                macroCount += 1;
            },
            timeoutMs: 1000,
        });
        expect(macroCount).toBe(1);
        rafCb?.();
        await promise;
        expect(macroCount).toBe(1);
    });
});
