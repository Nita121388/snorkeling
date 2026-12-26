// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Friendly safety card for binary / unsupported file formats (L50).
// Replaces the bare `Preview (<mimeType>)` dead error with plain language +
// three clear actions: open in OS default app, reveal in folder, or force-open
// as plain text (with explicit garbled-text warning).

import { Button } from "@/app/element/button";
import { getApi } from "@/app/store/global";
import { fireAndForget, isLocalConnName } from "@/util/util";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { describeUnsupportedFile, PreviewForceTextMetaKey } from "./file-open-policy";
import type { PreviewModel } from "./preview-model";
import { formatPreviewByteSize } from "./preview-text-modes";

function iconForKind(kind: ReturnType<typeof describeUnsupportedFile>): string {
    switch (kind) {
        case "word":
            return "fa-solid fa-file-word";
        case "excel":
            return "fa-solid fa-file-excel";
        case "ppt":
            return "fa-solid fa-file-powerpoint";
        case "archive":
            return "fa-solid fa-file-zipper";
        case "wasm":
            return "fa-solid fa-microchip";
        case "binary":
            return "fa-solid fa-file-shield";
        default:
            return "fa-solid fa-file-circle-question";
    }
}

export function BinaryFallbackPreview({ model }: { model: PreviewModel }) {
    const { t } = useTranslation("preview");
    const fileInfo = useAtomValue(model.statFile);
    const mimeType = useAtomValue(model.fileMimeType) ?? "";
    const filePath = useAtomValue(model.statFilePath) ?? fileInfo?.path ?? "";
    const connection = useAtomValue(model.connectionImmediate);
    const isLocal = isLocalConnName(connection);

    const kind = describeUnsupportedFile(filePath, mimeType);
    const titleKey = `preview:binaryFallback.title_${kind}` as const;
    const sizeText = formatPreviewByteSize(fileInfo?.size);
    const parentDir = fileInfo?.dir ?? "";

    const handleOpenNative = () => {
        if (!isLocal || !filePath) return;
        getApi().openNativePath(filePath);
    };

    const handleRevealFolder = () => {
        if (!isLocal || !parentDir) return;
        getApi().openNativePath(parentDir);
    };

    const handleForceText = () => {
        fireAndForget(() =>
            model.env.services.object.UpdateObjectMeta(`block:${model.blockId}`, {
                [PreviewForceTextMetaKey]: true,
            } as MetaType)
        );
    };

    return (
        <div
            data-testid="preview-binary-fallback"
            data-binary-kind={kind}
            className="flex flex-col items-center justify-center h-full w-full gap-[14px] p-[30px] text-secondary overflow-hidden"
        >
            <i className={`${iconForKind(kind)} text-4xl text-secondary`} />
            <div className="text-base font-semibold text-white">{t(titleKey)}</div>
            <div className="max-w-[520px] text-center text-xs leading-5 text-secondary">
                {t(isLocal ? "preview:binaryFallback.descLocal" : "preview:binaryFallback.descRemote")}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono text-muted">
                <span>{sizeText}</span>
                {mimeType !== "" && (
                    <>
                        <span>·</span>
                        <span className="break-all">{mimeType}</span>
                    </>
                )}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-[8px] pt-1">
                <Button
                    className="solid green text-[12px] py-[4px] px-[12px]"
                    data-testid="binary-open-system"
                    disabled={!isLocal || !filePath}
                    title={!isLocal ? t("preview:binaryFallback.remoteDisabled") : undefined}
                    onClick={handleOpenNative}
                >
                    <i className="fa-solid fa-arrow-up-right-from-square" />
                    {t("preview:binaryFallback.openSystem")}
                </Button>
                {isLocal && parentDir !== "" && (
                    <Button
                        className="outlined grey text-[12px] py-[4px] px-[10px]"
                        data-testid="binary-reveal-folder"
                        onClick={handleRevealFolder}
                    >
                        <i className="fa-solid fa-folder-open" />
                        {t("preview:binaryFallback.revealFolder")}
                    </Button>
                )}
            </div>
            <button
                type="button"
                data-testid="binary-force-text"
                className="mt-1 text-[11px] text-muted underline underline-offset-2 hover:text-secondary cursor-pointer bg-transparent border-0"
                onClick={handleForceText}
            >
                {t("preview:binaryFallback.forceText")}
            </button>
        </div>
    );
}
