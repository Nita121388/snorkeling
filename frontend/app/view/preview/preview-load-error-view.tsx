// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Button } from "@/app/element/button";
import { CopyButton } from "@/app/element/copybutton";
import { useTranslation } from "react-i18next";

/**
 * N4-1216：Preview 专视图错误页（getSpecializedView 返回 errorStr 时）。
 * 旧行为是 <CenteredDiv>{errorStr}</CenteredDiv>：单行居中纯文本，外层 .centered-div
 * overflow: hidden 把长错误（连接错误会插值远端 RPC 错误原文）裁切，且没有 select-text，
 * 用户既看不全也复制不了。本卡片与 FileNotFoundPreview 同构：图标 + 标题 + 可选中
 * （whitespace-pre-wrap + break-words）限高滚动的错误正文 + 复制/重试按钮。
 */
export type PreviewLoadErrorViewProps = {
    errorStr: string;
    model: { refresh(): void };
};

export function PreviewLoadErrorView({ errorStr, model }: PreviewLoadErrorViewProps) {
    const { t } = useTranslation("preview");
    const buttonClassName = "outlined grey text-[11px] py-[3px] px-[7px]";

    return (
        <div className="flex flex-col items-center justify-center h-full w-full gap-[14px] p-[30px] text-secondary overflow-hidden">
            <i className="fa-solid fa-triangle-exclamation text-warning text-4xl" />
            <div className="text-base font-semibold text-white">{t("preview:loadError.title")}</div>
            <div
                data-testid="preview-load-error-text"
                className="max-w-[560px] max-h-[240px] overflow-y-auto w-full text-center text-xs leading-5 text-secondary select-text whitespace-pre-wrap break-words font-mono"
            >
                {errorStr}
            </div>
            <div className="flex flex-row gap-[8px]">
                <CopyButton
                    className={buttonClassName}
                    dataAttrs={{ "data-testid": "preview-load-error-copy" }}
                    onClick={() => navigator.clipboard.writeText(errorStr)}
                    title={t("preview:loadError.copyError")}
                    label={t("preview:loadError.copyError")}
                />
                <Button
                    className={buttonClassName}
                    data-testid="preview-load-error-retry"
                    onClick={() => model.refresh()}
                    title={t("preview:loadError.retry")}
                >
                    <i className="fa-solid fa-arrows-rotate" />
                    {t("preview:loadError.retry")}
                </Button>
            </div>
        </div>
    );
}
