// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Button } from "@/app/element/button";
import { fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import type { SpecializedViewProps } from "./preview";

// N-1215：图片/视频/音频/PDF 等二进制文件缺失时的专用视图。
// 旧行为把 notfound 一律丢进 codeedit，用户只看到空白深色 Monaco，且不知道
// 文件其实已不存在（典型场景：素材被重导为 .png，编辑器仍打开旧 .jpg 路径）。
export function FileNotFoundPreview({ model }: SpecializedViewProps) {
    const { t } = useTranslation("preview");
    const fileInfo = useAtomValue(model.statFile);
    const metaFilePath = useAtomValue(model.metaFilePath);
    const displayPath = fileInfo?.path ?? metaFilePath ?? "";
    const buttonClassName = "outlined grey text-[11px] py-[3px] px-[7px]";

    return (
        <div className="flex flex-col items-center justify-center h-full w-full gap-[14px] p-[30px] text-secondary overflow-hidden">
            <i className="fa-solid fa-triangle-exclamation text-warning text-4xl" />
            <div className="text-base font-semibold text-white">{t("preview:notFound.title")}</div>
            <div className="max-w-[560px] text-center text-sm leading-5 text-secondary">
                {t("preview:notFound.description")}
            </div>
            <div className="max-w-full overflow-hidden font-mono text-xs leading-5 text-secondary text-wrap break-all select-text">
                {displayPath}
            </div>
            <div className="flex flex-row gap-[8px]">
                <Button
                    className={buttonClassName}
                    onClick={() => fireAndForget(() => model.goParentDirectory({}))}
                    title={t("preview:notFound.openParentDir")}
                >
                    <i className="fa-solid fa-folder-open" />
                    {t("preview:notFound.openParentDir")}
                </Button>
                <Button
                    className={buttonClassName}
                    onClick={() => model.refresh()}
                    title={t("preview:notFound.refresh")}
                >
                    <i className="fa-solid fa-arrows-rotate" />
                    {t("preview:notFound.refresh")}
                </Button>
            </div>
        </div>
    );
}
