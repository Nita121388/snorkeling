// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// 会话内 AskUser 交互卡片（任务包 B4-C）。
//
// ChatEvent{ask_user} 的 askUserId + askUserBody 在 live turn 内渲染为结构化
// 权限 / 确认 / 选择卡片：
//   - 标题（title → message → 默认文案）+ 描述（message 与标题不同时展示）
//   - body.options 存在 → 选项按钮；否则「允许 / 拒绝」双按钮
// 决策经 onRespond 回调上行（session-detail 的 respondAskUser 走
// HubActCommand 写回）；提交中禁用按钮防重复点击；已处理态（approved /
// denied / selected）收起为单行徽章；onRespond 抛错时展示错误并允许重试。
//
// 配色只用语义 token（bg-panel / bg-block / border-border / text-primary /
// text-secondary / bg-success / bg-error / text-error / bg-accent），禁止 zinc/gray/white。

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n/config";
import { cn } from "@/util/util";

export type AskUserOption = { id: string; label: string };

/** 用户对一次 ask_user 请求的决策：允许 / 拒绝 / 选定某个选项。 */
export type AskUserResponse = { kind: "allow" } | { kind: "deny" } | { kind: "select"; option: string };

/** 卡片已处理终态。 */
export type AskUserResolved = { status: "approved" } | { status: "denied" } | { status: "selected"; option: string };

function bodyString(body: Record<string, unknown>, keys: string[]): string | undefined {
    for (const key of keys) {
        const v = body[key];
        if (typeof v === "string" && v.trim() !== "") return v.trim();
    }
    return undefined;
}

/**
 * options 归一化：pi 的裸字符串数组、ACP 的 {id, name} / {optionId, name}
 * 都收（字段名与 pkg/service/aisessionsservice/chatsse.go askUserOptionLabels 对齐）。
 */
export function normalizeAskUserOptions(raw: unknown): AskUserOption[] {
    if (!Array.isArray(raw)) return [];
    const out: AskUserOption[] = [];
    for (const item of raw) {
        if (typeof item === "string") {
            const s = item.trim();
            if (s !== "") out.push({ id: s, label: s });
            continue;
        }
        if (item == null || typeof item !== "object") continue;
        const obj = item as Record<string, unknown>;
        const id = [obj.id, obj.optionId, obj.value].find(
            (v): v is string => typeof v === "string" && v.trim() !== ""
        );
        const name = [obj.name, obj.label].find((v): v is string => typeof v === "string" && v.trim() !== "");
        if (id == null && name == null) continue;
        const normalizedId = id?.trim() ?? name!.trim();
        out.push({ id: normalizedId, label: name?.trim() || normalizedId });
    }
    return out;
}

export interface AskUserCardProps {
    askUserId: string;
    body: Record<string, unknown>;
    /** 决策回调；返回的 Promise reject 时卡片进入错误态（保留按钮可重试）。 */
    onRespond?: (askUserId: string, response: AskUserResponse) => void | Promise<void>;
    /** 外部已处理的终态（例如审批牌桌先答了）；传入时直接收起为徽章。 */
    resolved?: AskUserResolved;
}

export function AskUserCard({ askUserId, body, onRespond, resolved: resolvedProp }: AskUserCardProps) {
    const { t } = useTranslation("aisessions");
    const [resolved, setResolved] = useState<AskUserResolved | null>(resolvedProp ?? null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [lastResponse, setLastResponse] = useState<AskUserResponse | null>(null);

    const title = bodyString(body, ["title", "message"]) ?? t("aisessions:askUser.defaultTitle");
    const message = bodyString(body, ["message", "description"]);
    const description = message != null && message !== title ? message : undefined;
    const options = normalizeAskUserOptions(body.options);

    const handleRespond = async (response: AskUserResponse) => {
        if (resolved != null || submitting) return;
        if (onRespond == null) return;
        setLastResponse(response);
        setSubmitting(true);
        setError(null);
        try {
            await onRespond(askUserId, response);
            setResolved(
                response.kind === "allow"
                    ? { status: "approved" }
                    : response.kind === "deny"
                      ? { status: "denied" }
                      : { status: "selected", option: response.option }
            );
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setSubmitting(false);
        }
    };

    if (resolved != null) {
        const label =
            resolved.status === "approved"
                ? t("aisessions:askUser.approved")
                : resolved.status === "denied"
                  ? t("aisessions:askUser.denied")
                  : i18n.t("aisessions:askUser.selected", { option: resolved.option });
        return (
            <div
                data-testid="ask-user-resolved"
                className="flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1 text-[11px] text-secondary"
            >
                <i
                    className={cn(
                        "fa-sharp fa-solid shrink-0 text-[10px]",
                        resolved.status === "denied" ? "fa-ban text-error" : "fa-circle-check text-success"
                    )}
                    aria-hidden="true"
                />
                <span className="min-w-0 truncate text-primary">{title}</span>
                <span className="shrink-0 text-secondary">· {label}</span>
            </div>
        );
    }

    return (
        <div
            data-testid="ask-user-card"
            data-ask-user-id={askUserId}
            className="flex flex-col gap-2 rounded-lg border border-accent/30 bg-panel px-3 py-2.5"
        >
            <div className="flex items-start gap-1.5">
                <i className="fa-sharp fa-solid fa-shield-halved mt-0.5 shrink-0 text-[11px] text-accent" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                    <div className="break-words text-[12px] font-medium text-primary">{title}</div>
                    {description != null ? (
                        <div className="mt-0.5 whitespace-pre-wrap break-words text-[11px] leading-4 text-secondary">
                            {description}
                        </div>
                    ) : null}
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
                {options.length > 0
                    ? options.map((opt) => (
                          <button
                              key={opt.id}
                              type="button"
                              data-testid="ask-user-option"
                              disabled={submitting || onRespond == null}
                              onClick={() => void handleRespond({ kind: "select", option: opt.id })}
                              className="rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] text-primary hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
                          >
                              {opt.label}
                          </button>
                      ))
                    : (
                          <>
                              <button
                                  type="button"
                                  data-testid="ask-user-allow"
                                  disabled={submitting || onRespond == null}
                                  onClick={() => void handleRespond({ kind: "allow" })}
                                  className="flex items-center gap-1 rounded-lg border border-success/40 bg-success/10 px-2.5 py-1 text-[11px] font-medium text-success hover:bg-success/20 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                  <i className="fa-sharp fa-solid fa-check text-[10px]" aria-hidden="true" />
                                  <span>{t("aisessions:askUser.allow")}</span>
                              </button>
                              <button
                                  type="button"
                                  data-testid="ask-user-deny"
                                  disabled={submitting || onRespond == null}
                                  onClick={() => void handleRespond({ kind: "deny" })}
                                  className="flex items-center gap-1 rounded-lg border border-error/40 bg-error/10 px-2.5 py-1 text-[11px] font-medium text-error hover:bg-error/20 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                  <i className="fa-sharp fa-solid fa-xmark text-[10px]" aria-hidden="true" />
                                  <span>{t("aisessions:askUser.deny")}</span>
                              </button>
                          </>
                      )}
                {submitting ? (
                    <span className="text-[11px] text-secondary" data-testid="ask-user-submitting">
                        {t("aisessions:askUser.submitting")}
                    </span>
                ) : null}
            </div>
            {error != null ? (
                <div
                    className="flex flex-wrap items-center gap-1.5 rounded border border-error/30 bg-error/10 px-2 py-1 text-[11px] text-error"
                    data-testid="ask-user-error"
                    role="alert"
                >
                    <span className="min-w-0 flex-1 break-words">
                        {i18n.t("aisessions:askUser.respondFailed", { error })}
                    </span>
                    {lastResponse != null ? (
                        <button
                            type="button"
                            data-testid="ask-user-retry"
                            disabled={submitting}
                            onClick={() => void handleRespond(lastResponse)}
                            className="shrink-0 rounded border border-error/40 px-1.5 py-0.5 text-[10px] text-error hover:bg-error/20 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {t("aisessions:liveTurn.retry")}
                        </button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}
