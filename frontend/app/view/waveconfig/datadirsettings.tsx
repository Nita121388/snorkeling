// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * Data-location settings panel (task 12-19-datadir-migration, batch 3).
 *
 * Answers "where does my data live?" and "how do I move it?":
 * three location rows (AI Sessions / app data / Electron userData), a "change data
 * location" action that persists `app:datadir` (restart required), and the one-click
 * migration wizard whose progress is driven entirely by `datadir:progress` events
 * from the main process (the backend is stopped during a migration, so the panel
 * never talks to the RPC surface mid-flight).
 *
 * Layout follows the settings-density rhythm: `SettingGroup`/`SettingCard`/`SettingRow`
 * primitives, no dividers, theme tokens only.
 *
 * DOM hooks are load-bearing: `data-datadir-*` selectors are asserted by
 * `datadirsettings.test.tsx`; renaming any of them is a breaking change to that
 * contract, not a refactor.
 */

import { SettingButton, SettingGroup, SettingRow, SettingValue } from "@/app/element/setting-card";
import { getApi } from "@/app/store/global";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { WaveConfigViewModel } from "@/app/view/waveconfig/waveconfig-model";
import { formatBytes } from "@/app/view/waveconfig/herosettings";
import { i18n } from "@/i18n/config";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

// P6c: the vacuum wizard's states. The AI Sessions index file only shrinks in
// a VACUUM (DROP INDEX/DELETE park pages on the freelist), so the maintenance
// row exposes the reclaim estimate and the one-click rewrite.
type VacuumState = "idle" | "confirming" | "running" | "done" | "failed";

type WizardState = "idle" | "confirming" | "migrating" | "done" | "failed";

type MigrationProgress = {
    bytesDone?: number;
    bytesTotal?: number;
    phase?: DataDirProgressEvent["phase"];
    result?: DataDirMigrationResultSummary;
};

function pct(done: number, total: number): number {
    if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

export const DataDirSettingsContent = memo(({ model: _model }: { model: WaveConfigViewModel }) => {
    const { t } = useTranslation("waveconfig");
    const [status, setStatus] = useState<DataDirStatus | null>(null);
    const [wizard, setWizard] = useState<WizardState>("idle");
    const [target, setTarget] = useState<string | null>(null);
    const [progress, setProgress] = useState<MigrationProgress>({});
    const [failReason, setFailReason] = useState<string | null>(null);
    const [changeNotice, setChangeNotice] = useState(false);
    const [indexStats, setIndexStats] = useState<any | null>(null);
    const [vacuum, setVacuum] = useState<VacuumState>("idle");
    const [vacuumResult, setVacuumResult] = useState<any | null>(null);
    const [vacuumError, setVacuumError] = useState<string | null>(null);
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        let cancelled = false;
        getApi()
            .getDataDirStatus()
            .then((s) => {
                if (!cancelled && s != null) setStatus(s);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
            mountedRef.current = false;
        };
    }, []);

    // Progress events arrive from the main process at any time — including a
    // `migration-failed`/`migrated` from a run started before the panel opened —
    // so this subscription drives the wizard state machine unconditionally.
    useEffect(() => {
        const unsubscribe = getApi().onDataDirProgress((evt) => {
            if (!mountedRef.current) return;
            switch (evt.phase) {
                case "stopping":
                case "restarting":
                case "selfcheck":
                    setWizard((w) => (w === "migrating" ? w : "migrating"));
                    setProgress({ phase: evt.phase });
                    break;
                case "migrating":
                    setWizard("migrating");
                    setProgress({
                        phase: "migrating",
                        bytesDone: evt.bytesDone,
                        bytesTotal: evt.bytesTotal,
                    });
                    break;
                case "migrated":
                    setWizard("done");
                    setProgress({ phase: "migrated", result: evt.result });
                    break;
                case "migration-failed":
                    setWizard("failed");
                    setFailReason(evt.err);
                    break;
            }
        });
        return unsubscribe;
    }, []);

    // P6c: the AI Sessions index maintenance snapshot (file size + freelist
    // estimate). A failed probe just leaves the row in its "unknown" state.
    useEffect(() => {
        let cancelled = false;
        RpcApi.SessionIndexStatsCommand(TabRpcClient, {})
            .then((stats) => {
                if (!cancelled && stats != null) setIndexStats(stats);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, []);

    const handleVacuumReset = useCallback(() => {
        setVacuum("idle");
        setVacuumResult(null);
        setVacuumError(null);
    }, []);

    const handleVacuumConfirm = useCallback(async () => {
        setVacuum("running");
        setVacuumError(null);
        try {
            const rtn = await RpcApi.SessionIndexVacuumCommand(TabRpcClient, { confirm: true });
            setVacuumResult(rtn);
            setVacuum("done");
            // Refresh the displayed size with the post-vacuum snapshot.
            if (rtn?.afterfilebytes != null) {
                setIndexStats((s: any) =>
                    s == null
                        ? s
                        : {
                              ...s,
                              filebytes: rtn.afterfilebytes,
                              freelistbytes: rtn.afterfreelistbytes ?? 0,
                              freelistpages: 0,
                          }
                );
            }
        } catch (e) {
            setVacuum("failed");
            setVacuumError(String(e));
        }
    }, []);

    const handleChangeLocation = useCallback(async () => {
        try {
            const picked = await getApi().pickDataDir();
            if (!picked) return;
            await RpcApi.SetConfigCommand(TabRpcClient, { "app:datadir": picked } as SettingsType);
            setStatus((s) =>
                s == null
                    ? s
                    : {
                          ...s,
                          datadirSet: true,
                          configuredDataDir: picked,
                          defaults: [false, false, false],
                      }
            );
            setChangeNotice(true);
        } catch (e) {
            console.error("datadir: change location failed", e);
        }
    }, []);

    const handleStartMigration = useCallback(async () => {
        try {
            const picked = await getApi().pickDataDir();
            if (!picked) return;
            setTarget(picked);
            setWizard("confirming");
        } catch (e) {
            console.error("datadir: pick migration target failed", e);
        }
    }, []);

    const handleConfirmMigration = useCallback(async () => {
        if (target == null) return;
        setWizard("migrating");
        setProgress({ phase: "migrating" });
        setFailReason(null);
        try {
            const rtn = await getApi().beginDataDirMigration(target);
            if (rtn && rtn.started === false) {
                setWizard("failed");
                setFailReason(rtn.error ?? t("waveconfig:datadir.error.beginRefused"));
            }
        } catch (e) {
            setWizard("failed");
            setFailReason(String(e));
        }
    }, [target, t]);

    const handleCancelMigration = useCallback(() => {
        getApi()
            .cancelDataDirMigration()
            .catch(() => {});
    }, []);

    const handleRetry = useCallback(() => {
        setWizard("idle");
        setFailReason(null);
        setProgress({});
    }, []);

    const handleRestartApp = useCallback(() => {
        getApi()
            .restartAppAfterMigration()
            .catch(() => {});
    }, []);

    const rows: { key: "aiSessions" | "data" | "userData"; label: string; path: string | undefined; size: number | undefined }[] = [
        { key: "aiSessions", label: t("waveconfig:datadir.row.aiSessions"), path: status?.paths?.aiSessions, size: status?.sizes?.aiSessions },
        { key: "data", label: t("waveconfig:datadir.row.data"), path: status?.paths?.data, size: status?.sizes?.data },
        { key: "userData", label: t("waveconfig:datadir.row.userData"), path: status?.paths?.userData, size: status?.sizes?.userData },
    ];
    const defaults = status?.paths?.defaults ?? [true, true, true];

    return (
        <div data-datadir-wizard={wizard} className="flex flex-col gap-8 p-1">
            <SettingGroup title={t("waveconfig:datadir.group.locations")}>
                {rows.map((row, i) => (
                    <SettingRow key={row.key} title={row.label} attrs={{ "data-datadir-row": row.key }}>
                        <div className="flex flex-col items-end gap-0.5">
                            <div className="flex items-center gap-2">
                                {defaults[i] && (
                                    <span
                                        data-datadir-default-chip
                                        className="rounded-[4px] border border-border px-1.5 py-px text-[10px] leading-4 text-secondary"
                                    >
                                        {t("waveconfig:datadir.chip.default")}
                                    </span>
                                )}
                                <SettingValue mono>{row.path ?? "—"}</SettingValue>
                            </div>
                            <span className="text-[11px] text-secondary">
                                {row.size != null ? formatBytes(row.size) : t("waveconfig:datadir.row.sizeUnknown")}
                            </span>
                        </div>
                    </SettingRow>
                ))}
                <SettingRow title={t("waveconfig:datadir.row.changeLocation")}>
                    <div className="flex flex-col items-end gap-1">
                        <SettingButton onClick={handleChangeLocation} attrs={{ "data-datadir-change-btn": "true" }}>
                            {t("waveconfig:datadir.action.change")}
                        </SettingButton>
                        {changeNotice && (
                            <span data-datadir-change-notice className="text-[11px] text-warning">
                                {t("waveconfig:datadir.notice.restartRequired")}
                            </span>
                        )}
                    </div>
                </SettingRow>
            </SettingGroup>

            <SettingGroup title={t("waveconfig:datadir.group.migration")}>
                <SettingRow title={t("waveconfig:datadir.migration.label")} description={t("waveconfig:datadir.migration.description")}>
                    <SettingButton onClick={handleStartMigration} attrs={{ "data-datadir-migrate-btn": "true" }}>
                        {t("waveconfig:datadir.action.migrate")}
                    </SettingButton>
                </SettingRow>
            </SettingGroup>

            <SettingGroup title={t("waveconfig:datadir.group.maintenance")}>
                <SettingRow
                    title={t("waveconfig:datadir.maintenance.label")}
                    description={t("waveconfig:datadir.maintenance.description")}
                    attrs={{ "data-datadir-maintenance-row": "true" }}
                >
                    <div className="flex flex-col items-end gap-1">
                        <span data-datadir-index-size className="text-[11px] text-secondary">
                            {indexStats != null
                                ? i18n.t("waveconfig:datadir.maintenance.sizeLine", {
                                      size: formatBytes(indexStats.filebytes ?? 0),
                                      reclaimable: formatBytes(indexStats.freelistbytes ?? 0),
                                  })
                                : t("waveconfig:datadir.maintenance.sizeUnknown")}
                        </span>
                        <SettingButton
                            onClick={() => setVacuum("confirming")}
                            disabled={vacuum === "running"}
                            attrs={{ "data-datadir-vacuum-btn": "true" }}
                        >
                            {t("waveconfig:datadir.action.vacuum")}
                        </SettingButton>
                    </div>
                </SettingRow>
            </SettingGroup>

            {(vacuum === "confirming" || vacuum === "running" || vacuum === "done" || vacuum === "failed") && (
                <div
                    data-datadir-vacuum-state={vacuum}
                    className="fixed inset-0 z-[80] flex items-center justify-center bg-[var(--overlay-bg-color)]"
                >
                    {vacuum === "confirming" && (
                        <div data-datadir-vacuum-confirm className="m-8 w-full max-w-[480px] rounded-[10px] border border-border bg-surface p-5">
                            <div className="text-[14px] font-medium">{t("waveconfig:datadir.vacuum.confirmTitle")}</div>
                            <div className="mt-2 text-[12.5px] leading-relaxed text-secondary">{t("waveconfig:datadir.vacuum.confirmBody")}</div>
                            <div className="mt-4 flex justify-end gap-2">
                                <SettingButton onClick={handleVacuumReset}>{t("waveconfig:datadir.vacuum.cancel")}</SettingButton>
                                <SettingButton onClick={handleVacuumConfirm} attrs={{ "data-datadir-vacuum-confirm-btn": "true" }}>
                                    {t("waveconfig:datadir.vacuum.confirm")}
                                </SettingButton>
                            </div>
                        </div>
                    )}
                    {vacuum === "running" && (
                        <div className="m-8 w-full max-w-[480px] rounded-[10px] border border-border bg-surface p-5">
                            <div className="text-[14px] font-medium">{t("waveconfig:datadir.vacuum.runningTitle")}</div>
                            <div className="mt-2 text-[12.5px] leading-relaxed text-warning">{t("waveconfig:datadir.vacuum.runningBody")}</div>
                        </div>
                    )}
                    {vacuum === "done" && (
                        <div data-datadir-vacuum-done className="m-8 w-full max-w-[480px] rounded-[10px] border border-border bg-surface p-5">
                            <div className="text-[14px] font-medium text-success">{t("waveconfig:datadir.vacuum.doneTitle")}</div>
                            <div className="mt-2 text-[12.5px] leading-relaxed text-secondary">
                                {i18n.t("waveconfig:datadir.vacuum.doneBody", {
                                    before: formatBytes(vacuumResult?.beforefilebytes ?? 0),
                                    after: formatBytes(vacuumResult?.afterfilebytes ?? 0),
                                    reclaimed: formatBytes(vacuumResult?.reclaimedbytes ?? 0),
                                })}
                            </div>
                            <div className="mt-4 flex justify-end">
                                <SettingButton onClick={handleVacuumReset} attrs={{ "data-datadir-vacuum-done-btn": "true" }}>
                                    {t("waveconfig:datadir.vacuum.done")}
                                </SettingButton>
                            </div>
                        </div>
                    )}
                    {vacuum === "failed" && (
                        <div className="m-8 w-full max-w-[480px] rounded-[10px] border border-border bg-surface p-5">
                            <div className="text-[14px] font-medium text-error">{t("waveconfig:datadir.vacuum.failedTitle")}</div>
                            <div
                                data-datadir-vacuum-fail-reason
                                className="mt-2 max-h-[240px] overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-all rounded-[6px] bg-block-solid p-2 font-mono text-[11.5px] text-secondary"
                            >
                                {vacuumError ?? t("waveconfig:datadir.wizard.unknownError")}
                            </div>
                            <div className="mt-4 flex justify-end">
                                <SettingButton onClick={handleVacuumReset} attrs={{ "data-datadir-vacuum-retry-btn": "true" }}>
                                    {t("waveconfig:datadir.wizard.retry")}
                                </SettingButton>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {(wizard === "confirming" || wizard === "migrating" || wizard === "done" || wizard === "failed") && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[var(--overlay-bg-color)]">
                    {wizard === "confirming" && (
                        <div data-datadir-confirm className="m-8 w-full max-w-[480px] rounded-[10px] border border-border bg-surface p-5">
                            <div className="text-[14px] font-medium">{t("waveconfig:datadir.wizard.confirmTitle")}</div>
                            <div className="mt-2 text-[12.5px] leading-relaxed text-secondary">{t("waveconfig:datadir.wizard.confirmBody")}</div>
                            <div className="mt-3 break-all font-mono text-[12px]">{target}</div>
                            <div className="mt-4 flex justify-end gap-2">
                                <SettingButton onClick={handleRetry}>{t("waveconfig:datadir.wizard.cancel")}</SettingButton>
                                <SettingButton onClick={handleConfirmMigration} attrs={{ "data-datadir-confirm-btn": "true" }}>
                                    {t("waveconfig:datadir.wizard.confirm")}
                                </SettingButton>
                            </div>
                        </div>
                    )}
                    {wizard === "migrating" && (
                        <div className="m-8 w-full max-w-[480px] rounded-[10px] border border-border bg-surface p-5">
                            <div className="text-[14px] font-medium">{t("waveconfig:datadir.wizard.migratingTitle")}</div>
                            <div className="mt-2 text-[12.5px] leading-relaxed text-warning">{t("waveconfig:datadir.wizard.unavailable")}</div>
                            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-border">
                                <div
                                    data-datadir-progress-bar-fill
                                    data-datadir-progress={`${progress.bytesDone ?? 0}/${progress.bytesTotal ?? 0}`}
                                    className="h-full rounded-full bg-accent transition-[width] duration-300"
                                    style={{ width: `${pct(progress.bytesDone ?? 0, progress.bytesTotal ?? 0)}%` }}
                                />
                            </div>
                            <div className="mt-3 flex items-center justify-between">
                                <span className="text-[11px] text-secondary">
                                    {formatBytes(progress.bytesDone ?? 0)} / {progress.bytesTotal != null ? formatBytes(progress.bytesTotal) : "—"}
                                </span>
                                <SettingButton onClick={handleCancelMigration} attrs={{ "data-datadir-cancel-btn": "true" }}>
                                    {t("waveconfig:datadir.wizard.cancelMigration")}
                                </SettingButton>
                            </div>
                        </div>
                    )}
                    {wizard === "done" && (
                        <div data-datadir-done className="m-8 w-full max-w-[480px] rounded-[10px] border border-border bg-surface p-5">
                            <div className="text-[14px] font-medium text-success">{t("waveconfig:datadir.wizard.doneTitle")}</div>
                            <div className="mt-2 text-[12.5px] leading-relaxed text-secondary">
                                {i18n.t("waveconfig:datadir.wizard.doneBody", {
                                    sessions: progress.result?.sessionCount ?? 0,
                                    files: progress.result?.fileCount ?? 0,
                                    size: formatBytes(progress.result?.totalBytes ?? 0),
                                })}
                            </div>
                            <div className="mt-4 flex justify-end">
                                <SettingButton onClick={handleRestartApp} attrs={{ "data-datadir-restart-btn": "true" }}>
                                    {t("waveconfig:datadir.wizard.restartApp")}
                                </SettingButton>
                            </div>
                        </div>
                    )}
                    {wizard === "failed" && (
                        <div className="m-8 w-full max-w-[480px] rounded-[10px] border border-border bg-surface p-5">
                            <div className="text-[14px] font-medium text-error">{t("waveconfig:datadir.wizard.failedTitle")}</div>
                            <div
                                data-datadir-fail-reason
                                className="mt-2 max-h-[240px] overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-all rounded-[6px] bg-block-solid p-2 font-mono text-[11.5px] text-secondary"
                            >
                                {failReason ?? t("waveconfig:datadir.wizard.unknownError")}
                            </div>
                            <div className="mt-4 flex justify-end">
                                <SettingButton onClick={handleRetry} attrs={{ "data-datadir-retry-btn": "true" }}>
                                    {t("waveconfig:datadir.wizard.retry")}
                                </SettingButton>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
});

DataDirSettingsContent.displayName = "DataDirSettingsContent";
