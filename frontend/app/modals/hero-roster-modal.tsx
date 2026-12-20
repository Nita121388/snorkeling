// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Hero 名册弹窗（任务 12-08-hero-widget-modal）。
//
// 为什么弹窗化：hero widget 以前点击是「先建一个 `view=hero` 的 Block 才能看名册」，
// 管理面被块边界裁切、还要多一步建块。现在点击直接复用全仓唯一弹窗壳 `<Modal>`
// （与 CommonText compose / 定时任务管理同款 chrome：结构化 header / ✕ / Esc /
// 点 backdrop 关），打开即用，不建块、不页面跳转。
//
// 契约：
//   · 名册数据与视图**零复制**：直接 `new HeroViewModel(...)` + 渲染 `HeroView`，
//     详情面板 / CHARTER / 容量 / 待审批 / 叫TA登场全部复用 Block 视图那份实现；
//   · env 只拼 `HeroEnv` 需要的最小子集（HeroOverview RPC、fullConfigAtom、createBlock），
//     不依赖 WaveEnvContext（弹窗栈渲染器不保证在 block 环境里）；
//   · 关闭时 `model.dispose()`：迟到的 HeroOverview 回包不再写已卸载的 atom；
//   · 尺寸可拖拽 + localStorage 记忆（`usePersistedModalSize`，与 CommonText compose 同款手感）；
//   · `atoms.modalOpen` 由 `<Modal>` 经 modal-open-registry 自动登记，这里不手工写；
//   · hero Block 视图与 hover 登场浮窗都保留，本弹窗只是 widget 点击的新主行为。

import { Modal } from "@/app/modals/modal";
import { usePersistedModalSize, type ModalSize } from "@/app/modals/modal-size";
import { modalsModel } from "@/app/store/modalmodel";
import { AISessionsService } from "@/app/store/services";
import { atoms, createBlock } from "@/app/store/global";
import { HeroView, HeroViewModel } from "@/app/view/hero/hero";
import type { WaveEnv } from "@/app/waveenv/waveenv";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

export const HeroRosterModalName = "HeroRosterModal";

export type HeroRosterModalProps = {
    /** 打开时预选的 Hero ID（供 Bot 对话快捷跳转）。 */
    initialHeroId?: string;
    /** 关闭回调。默认 pop 栈顶（经 modalsModel 打开时无需传）。 */
    onClose?: () => void;
};

/** 尺寸偏好：与 CommonText compose / 定时任务管理弹窗同值，用户拖过后沿用。 */
const HeroRosterModalSizeKey = "snorkeling:heroRosterModalSize";
const HeroRosterFallbackSize: ModalSize = { w: "min(85vw, 900px)", h: "min(78vh, 620px)" };
// 名册是「260px 行列表 + 详情」两栏：比这个更窄会把 CHARTER 挤成逐字换行。
const HeroRosterMinW = 520;
const HeroRosterMinH = 360;

const HeroRosterBlockId = "hero-roster-modal";

/**
 * 弹窗里构造 HeroViewModel：只排它实际会碰的三个成员
 *（HeroOverview RPC / fullConfigAtom / createBlock）。
 *
 * 两个必要断言（都因为 ViewModelInitType 是为 Block 环境设的）：
 *   · `waveEnv` 要整份 WaveEnv，弹窗只给 HeroEnv 子集；
 *   · `nodeModel` / `tabModel` 必填，但 HeroViewModel 全程不读它们（它只存 blockId 字符串），
 *     所以给 null。这是「弹窗不是 block」的直接后果，集中在这一个函数里，
 *     避免每处调用自己 cast。
 */
function buildHeroModel(initialHeroId?: string): HeroViewModel {
    const waveEnv = {
        services: { aisessions: AISessionsService },
        atoms: { fullConfigAtom: atoms.fullConfigAtom },
        createBlock,
    } as unknown as WaveEnv;
    const init = {
        blockId: HeroRosterBlockId,
        waveEnv,
        nodeModel: null,
        tabModel: null,
        initialHeroId,
    } as unknown as ViewModelInitType & { initialHeroId?: string };
    return new HeroViewModel(init);
}

export function HeroRosterModal({ initialHeroId, onClose }: HeroRosterModalProps): React.JSX.Element {
    // 订阅文案（标题 / 空态 / 详情）：locale 切换时整个弹窗跟着重渲染。
    const { t } = useTranslation("hero");
    const [{ model }] = useState(() => ({
        // blockId 只是 HeroViewModel 的必填字段，弹窗里不参与任何渲染判定。
        model: buildHeroModel(initialHeroId),
    }));
    const { size, modalRef, commitNow } = usePersistedModalSize(
        HeroRosterModalSizeKey,
        HeroRosterFallbackSize,
        { minW: HeroRosterMinW, minH: HeroRosterMinH }
    );

    // 关闭 = 卸载：dispose 后再也不会有迟到的 RPC 回包写进已丢弃的 atom。
    useEffect(() => {
        return () => model.dispose();
    }, [model]);

    const close = useCallback(() => {
        // 防抖窗口内关闭：最后一次拖拽尺寸仍要落盘。
        commitNow();
        if (onClose != null) {
            onClose();
            return;
        }
        modalsModel.popModal();
    }, [commitNow, onClose]);

    return (
        <Modal
            ref={modalRef}
            className="hero-roster-modal px-4"
            style={{
                width: size.w,
                height: size.h,
                minWidth: `${HeroRosterMinW}px`,
                minHeight: `${HeroRosterMinH}px`,
                maxWidth: "96vw",
                maxHeight: "92vh",
            }}
            title={<span className="text-base">{t("hero:viewName")}</span>}
            // 名册自带滚动容器与整块背景：不要在 content-wrapper 再叠一层内边距/滚动。
            padding={false}
            scrollBody={false}
            onClose={close}
            onClickBackdrop={close}
        >
            <HeroView blockId={HeroRosterBlockId} model={model} showTitle={false} />
        </Modal>
    );
}

HeroRosterModal.displayName = HeroRosterModalName;
