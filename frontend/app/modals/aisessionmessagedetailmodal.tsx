// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// AISessionMessageDetailModal — 单条会话消息的详情弹窗。
//
// 谁在用：Overview 看板 agent 卡 → AgentCardModal（整卡放大弹窗）里的会话方块条。
//
// 语义（2026-11-28 用户明确要求）：点方块看的是「你点中的那一条消息」，不是整个会话。
// 整场会话的入口仍然是 AgentCardModal footer 的「打开会话详情」——「看一条」和「看整场」
// 是两个意图，各自有各自的入口。本弹窗 footer 同时给「打开完整会话」作为深入路径：
// 点一条 → 想看上下文 → 一键升级成整场，不逼用户退回再重开。
//
// 数据纪律：调用方（AgentCardModal）从同一份会话缓存按 seq 取到消息本体后才 push，
// 这里只渲染零请求 —— 不再走一次 detail 拉取，也不持有缓存订阅。
//
// 栈纪律：压在 AgentCardModal 之上（modal 栈逐层退：消息 ✕ 先退，再退整卡）。
// 「打开完整会话」先退掉自己再压 AISessionDetailModal，避免出现三层叠栈。
// 「定位到块」由调用方给 onJump（调用方知道 tabId/blockId，也知道退几层）。

import { modalsModel } from "@/app/store/modalmodel";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "./modal";

type AISessionMessageDetailModalProps = {
    sessionId: string;
    connection?: string;
    /** 你点中的那条消息（AgentCardModal 已从会话缓存里取好）。 */
    message: Message;
    /** 会话显示标题（header 副标题用）；缺省退化为 sessionId。 */
    title?: string;
    /** 「定位到块」回调：调用方负责退掉自己那层栈再 jump。不传就不渲染该按钮。 */
    onJump?: () => void;
};

function AISessionMessageDetailModal({ sessionId, connection, message, title, onJump }: AISessionMessageDetailModalProps) {
    const { t } = useTranslation("modals");
    const closeModal = React.useCallback(() => {
        modalsModel.popModal();
    }, []);

    const openFullSession = React.useCallback(() => {
        if (sessionId === "") return;
        // 先退掉自己再压整场详情：栈顶始终只有「整卡 + 一层」，不出现三层叠栈。
        modalsModel.popModal();
        modalsModel.pushModal("AISessionDetailModal", {
            sessionId,
            connection: connection !== "" ? connection : undefined,
        });
    }, [connection, sessionId]);

    // 副标题与看板侧 MessageDialog 同一口径：会话标题 · #seq。
    const subtitle = `${title ?? sessionId} · #${message.seq}`;

    return (
        <Modal
            className="ai-session-message-dialog w-[min(680px,calc(100vw-32px))]"
            onClose={closeModal}
            closeOnBackdrop
            title={message.role === "assistant" ? "AI" : message.role}
            subtitle={subtitle}
            footer={
                <div className="flex w-full items-center gap-2">
                    {onJump != null ? (
                        <button
                            type="button"
                            className="cursor-pointer rounded px-2 py-1 text-[11px] text-secondary transition-colors hover:bg-hover hover:text-primary"
                            data-ai-session-message-jump
                            title={t("modals:agentCard.jumpToBlockTitle")}
                            aria-label={t("modals:agentCard.jumpToBlockTitle")}
                            onClick={(event) => {
                                event.stopPropagation();
                                modalsModel.popModal();
                                onJump();
                            }}
                        >
                            <i className="fa-sharp fa-solid fa-location-crosshairs mr-1" />
                            {t("modals:agentCard.jumpToBlock")}
                        </button>
                    ) : null}
                    <button
                        type="button"
                        className="cursor-pointer rounded px-2 py-1 text-[11px] text-secondary transition-colors hover:bg-hover hover:text-primary"
                        data-ai-session-message-full
                        disabled={sessionId === ""}
                        title={t("modals:agentCard.openSessionDetail")}
                        aria-label={t("modals:agentCard.openSessionDetail")}
                        onClick={(event) => {
                            event.stopPropagation();
                            openFullSession();
                        }}
                    >
                        <i className="fa-sharp fa-solid fa-arrow-up-right-from-square mr-1" />
                        {t("modals:agentCard.openSessionDetail")}
                    </button>
                    <span className="flex-1" />
                </div>
            }
        >
            {/* 正文与看板 MessageDialog 同一份视觉（session-overview-message-body：pre-wrap
                + anywhere 断行），不复制第二套样式。 */}
            <div className="session-overview-message-body" data-ai-session-message-body>
                {message.text}
            </div>
        </Modal>
    );
}

AISessionMessageDetailModal.displayName = "AISessionMessageDetailModal";

export { AISessionMessageDetailModal };
