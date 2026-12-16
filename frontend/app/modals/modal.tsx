// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Modal — 全仓唯一的弹窗壳（frontend/app/modals/modal.tsx）。
//
// 契约（docs/design-system.md §8「Modal, Popover, and Menu」）：
//   - Dialog layout is header, scrollable content, and footer.
//   - Footer actions do not move when content overflows.
//   - Do not place cards inside modal cards; use unframed sections.
//
// 形状：
//   .modal (flex column, max-height)
//     ├─ .modal-header      仅当 title/subtitle/headerExtra 任一存在时渲染；✕ 在流内
//     ├─ .content-wrapper   flex:1 min-h-0；滚动发生在这里
//     └─ .modal-footer      仅当 footer 或 onOk/onCancel 存在时渲染；shrink-0
//
// 兼容：不传 title/subtitle/headerExtra 的老弹窗保持原形状（含 ✕ 的绝对定位老位置），
// 以免一次性改动 20+ 个弹窗的版式。新弹窗必须走结构化 header。
//
// Modal 已并入本文件并删除（它的 .Content/.Footer 全仓 0 使用）。
// element/modal.tsx 是独立死代码，已删除。
//
// Esc：由本壳统一收口（`modal-open-registry` 的挂载栈，叠放序 = 首次渲染序），只关最顶层那一个。
// 以前 Esc 只走 keymodel 的 `modalsModel.cancelTopModal()`——那只认 modalsModel 栈，
// 40+ 个直接渲染的 `<Modal onClose>`（Overview 新建 Agent / 批注编辑器 / 备份恢复…）
// 按 Esc 什么都不做，而它们的 ✕ tooltip 一直写着「关闭 (ESC)」。

import { Button } from "@/app/element/button";
import { cn } from "@/util/util";
import { createContext, forwardRef, useContext, useEffect, useId, useRef } from "react";
import ReactDOM from "react-dom";
import { useTranslation } from "react-i18next";
import {
    allocateModalShellSeq,
    registerModalShell,
    topModalShell,
    unregisterModalShell,
    useModalOpenSource,
} from "./modal-open-registry";

import "./modal.scss";

/**
 * ModalsRenderer 用它标记「本 Modal 由 modalsModel 栈渲染」。
 * 这类弹窗的 Esc 由 keymodel 的 `modalsModel.cancelTopModal()` 收口（行为不变），
 * 外壳只负责直接渲染的 `<Modal>`，避免两条路径同一次 Esc 各关一层。
 */
const ModalStackManagedContext = createContext(false);

interface ModalProps {
    children?: React.ReactNode;
    okLabel?: string;
    cancelLabel?: string;
    className?: string;
    style?: React.CSSProperties;
    /** 点 backdrop 关闭。优先级高于 closeOnBackdrop。 */
    onClickBackdrop?: () => void;
    /** 点 backdrop 关闭（onClickBackdrop 未提供时回落调 onClose）。默认 false。 */
    closeOnBackdrop?: boolean;
    onOk?: () => void;
    onCancel?: () => void;
    /** 关闭回调。有值才渲染 ✕ —— 不会再出现「✕ 渲染出来但点了没反应」。 */
    onClose?: () => void;
    okDisabled?: boolean;
    cancelDisabled?: boolean;

    // ── 结构化 header / footer ──
    /** header 标题（同时作为 aria-labelledby 目标）。有值即启用结构化 header。 */
    title?: React.ReactNode;
    /** header 副标题。 */
    subtitle?: React.ReactNode;
    /** header 右侧、✕ 左侧的插槽（状态点 / 模型名 / 徽标）。 */
    headerExtra?: React.ReactNode;
    /** 自定义 footer 内容（替代 ok/cancel 按钮组）。 */
    footer?: React.ReactNode;

    /** 内容区内边距。默认 true（--modal-padding）；false → .modal--flush 由调用方自己管。 */
    padding?: boolean;
    /** 内容区滚动。默认 true。自带滚动容器或固定高度的调用方传 false。 */
    scrollBody?: boolean;
}

const Modal = forwardRef<HTMLDivElement, ModalProps>(
    (
        {
            children,
            className,
            style,
            cancelLabel,
            okLabel,
            onCancel,
            onOk,
            onClose,
            onClickBackdrop,
            closeOnBackdrop = false,
            okDisabled,
            cancelDisabled,
            title,
            subtitle,
            headerExtra,
            footer,
            padding = true,
            scrollBody = true,
        }: ModalProps,
        ref
    ) => {
        const { t } = useTranslation("modals");
        const reactId = useId();
        const titleId = `modal-title-${reactId}`;
        // 本弹窗挂载期间登记为「有弹窗打开」：键路由（keymodel.shouldDispatchToBlock）与
        // 块的 focus-follows-cursor 都靠 atoms.modalOpen 判断，直接渲染 <Modal> 的弹窗
        // （CommonText compose 等）以前不写这个 atom，焦点掉到 body 后按键会被派发给
        // 背后的终端块并被写进 shell（任务 11-23-commontext-modal-focus）。
        useModalOpenSource(true, "shell");
        const stackManaged = useContext(ModalStackManagedContext);
        // 叠放序号：首次渲染时分配一次，重渲染复用。用渲染序而不是 effect 序登记——
        // React 的 effect 是「子先于父」，嵌套弹窗的内层会先登记，若按登记顺序判顶层，
        // 外层反而成了栈顶（详情弹窗内嵌批注编辑器时 Esc 对批注编辑器无反应）。
        const shellSeqRef = useRef<number | null>(null);
        if (shellSeqRef.current == null) {
            shellSeqRef.current = allocateModalShellSeq();
        }
        // onClose 每次渲染都可能是新函数；用 ref 读最新值，挂载栈只登记一次（登记顺序 = 叠放顺序）。
        const onCloseRef = useRef(onClose);
        onCloseRef.current = onClose;
        // Esc 关弹窗：只处理「栈顶 + 不在 modalsModel 栈里 + 内层没抢走过」的那一次。
        // 内层控件（editable-title / tag-editor / CommonText compose 等）用 preventDefault/
        // stopPropagation 抢 Esc 时，这里看到的是默认已阻止 / 事件没到 document，不会重复关。
        useEffect(() => {
            const handle = registerModalShell(`modal:${reactId}`, stackManaged, shellSeqRef.current!);
            handle.close = () => onCloseRef.current?.();
            const onKeyDown = (event: KeyboardEvent) => {
                if (event.key !== "Escape" || event.defaultPrevented) {
                    return;
                }
                // IME 合成期绝不抢 Esc（三口径守卫，同 tag-editor / inline-rename-input / overview-new-tab-modal）：
                // 中文输入法取消候选的 Esc 会被当成「关弹窗」，且 preventDefault 会把候选取消吞掉。
                if (event.isComposing || event.keyCode === 229 || (event.key as string) === "Process") {
                    return;
                }
                if (handle.stackManaged || topModalShell() !== handle) {
                    return;
                }
                // 没有 onClose 的弹窗（onboarding 等）就什么都不做：不越过它去关底下的弹窗。
                if (onCloseRef.current == null) {
                    return;
                }
                event.preventDefault();
                handle.close();
            };
            document.addEventListener("keydown", onKeyDown);
            return () => {
                document.removeEventListener("keydown", onKeyDown);
                unregisterModalShell(handle.key);
            };
        }, [reactId, stackManaged]);
        const hasStructuredHeader = title != null || subtitle != null || headerExtra != null;

        const backdropClick = onClickBackdrop ?? (closeOnBackdrop && onClose != null ? onClose : undefined);
        const renderBackdrop = (onClick?: () => void) => <div className="modal-backdrop" onClick={onClick}></div>;

        const renderFooter = () => footer != null || onOk != null || onCancel != null;

        const closeButton = (extraClassName: string) => (
            <button
                type="button"
                className={cn("modal-close", extraClassName)}
                onClick={onClose}
                title={t("modals:modal.closeEsc")}
                aria-label={t("modals:modal.close")}
            >
                <i className="fa-sharp fa-solid fa-xmark" />
            </button>
        );

        const renderModal = () => (
            <div className="modal-wrapper">
                {renderBackdrop(backdropClick)}
                <div
                    ref={ref}
                    className={cn("modal", !padding && "modal--flush", !scrollBody && "modal--no-scroll", className)}
                    style={style}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={title != null ? titleId : undefined}
                    // 阻断冒泡回 block：Modal 通过 createPortal 挂到 #main，但在 React 组件树里
                    // 仍是 block 的后代。若不拦截，点击弹窗内任意处会冒泡到 block frame 的
                    // onClick → setBlockClickedTrue → setFocusTarget()，把焦点抢回 block 的
                    // dummy-focus 输入框，导致弹窗内 textarea 无法聚焦/输入。
                    onClick={(e) => e.stopPropagation()}
                >
                    {hasStructuredHeader ? (
                        <div className="modal-header">
                            <div className="modal-header__text">
                                {title != null ? (
                                    <div className="modal-header__title" id={titleId}>
                                        {title}
                                    </div>
                                ) : null}
                                {subtitle != null ? <div className="modal-header__subtitle">{subtitle}</div> : null}
                            </div>
                            {headerExtra != null ? <div className="modal-header__extra">{headerExtra}</div> : null}
                            {onClose != null ? closeButton("modal-close--inline") : null}
                        </div>
                    ) : onClose != null ? (
                        // 老形状：✕ 绝对定位在右上角。仅为 20+ 个既有弹窗保留原版式，
                        // 新弹窗请用 title/subtitle 走结构化 header。
                        <Button
                            className="grey ghost modal-close-btn"
                            onClick={onClose}
                            title={t("modals:modal.closeEsc")}
                        >
                            <i className="fa-sharp fa-solid fa-xmark"></i>
                        </Button>
                    ) : null}
                    <div className="content-wrapper">
                        {/*
                         * stackManaged 只标记「本壳由 ModalsRenderer 从 modalsModel 栈渲染」，不能沿树向下传——
                         * 栈弹窗的内容里再开直接渲染的弹窗（详情弹窗↔批注编辑器）时，内层必须按
                         * 直接渲染弹窗处理（stackManaged=false），否则外壳不接管它的 Esc。
                         */}
                        <div className="modal-content">
                            {stackManaged ? (
                                <ModalStackManagedContext.Provider value={false}>{children}</ModalStackManagedContext.Provider>
                            ) : (
                                children
                            )}
                        </div>
                    </div>
                    {renderFooter() ? (
                        <footer className="modal-footer">
                            {footer}
                            {onCancel != null && (
                                <Button className="grey ghost" onClick={onCancel} disabled={cancelDisabled}>
                                    {cancelLabel ?? t("modals:modal.cancel")}
                                </Button>
                            )}
                            {onOk != null && (
                                <Button onClick={onOk} disabled={okDisabled}>
                                    {okLabel ?? t("modals:modal.ok")}
                                </Button>
                            )}
                        </footer>
                    ) : null}
                </div>
            </div>
        );

        return ReactDOM.createPortal(renderModal(), document.getElementById("main"));
    }
);

Modal.displayName = "Modal";

export { Modal, ModalStackManagedContext };

export type { ModalProps };
