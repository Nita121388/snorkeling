// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { MessageModal } from "@/app/modals/messagemodal";
import { SyncConflictModal } from "@/app/modals/syncconflictmodal";
import { NewInstallOnboardingModal } from "@/app/onboarding/onboarding";
import { UpgradeOnboardingModal } from "@/app/onboarding/onboarding-upgrade";
import { UpgradeOnboardingPatch } from "@/app/onboarding/onboarding-upgrade-patch";
import { HeroCreateWizard } from "@/app/view/hero/hero-create-wizard";
import { HeroRosterModal } from "./hero-roster-modal";
import { ExportOptionsModal } from "@/app/view/preview/plugins/export/export-options-modal";
import { EnvModalView } from "@/app/view/term/envmodal";
import { WidgetQuickLaunchModal } from "@/app/workspace/widget-quick-launch";
import { DeleteFileModal, PublishAppModal, RenameFileModal } from "@/builder/builder-apppanel";
import { SetSecretDialog } from "@/builder/tabs/builder-secrettab";
import { AboutModal } from "./about";
import { AgentCardModal } from "./agentcardmodal";
import { AgentHookSettingsModal } from "./agenthooksettingsmodal";
import { AISessionDetailModal } from "./aisessiondetailmodal";
import { AISessionMessageDetailModal } from "./aisessionmessagedetailmodal";
import { AISessionNoteModal } from "./aisessionnotemodal";
import { CloseTabModal } from "./closetabmodal";
import { ConfirmModal } from "./confirmmodal";
import { EditOriginsModal } from "./edit-origins-modal";
import { FileConflictModal } from "./file-conflict-modal";
import { NoteDirectoryModal } from "./notedirectorymodal";
import { RestartConfirmModal } from "./restartconfirmmodal";
import { ScheduledTaskManagerModal } from "./scheduledtask-manager-modal";
import { ScheduledTaskEditorModal } from "./scheduledtaskeditormodal";
import { UnsavedFileModal } from "./unsavedfilemodal";
import { UserInputModal } from "./userinputmodal";

const modalRegistry: { [key: string]: React.ComponentType<any> } = {
    [NewInstallOnboardingModal.displayName || "NewInstallOnboardingModal"]: NewInstallOnboardingModal,
    [UpgradeOnboardingModal.displayName || "UpgradeOnboardingModal"]: UpgradeOnboardingModal,
    [UpgradeOnboardingPatch.displayName || "UpgradeOnboardingPatch"]: UpgradeOnboardingPatch,
    [UserInputModal.displayName || "UserInputModal"]: UserInputModal,
    [AboutModal.displayName || "AboutModal"]: AboutModal,
    [AgentHookSettingsModal.displayName || "AgentHookSettingsModal"]: AgentHookSettingsModal,
    [EnvModalView.displayName || "EnvModalView"]: EnvModalView,
    [MessageModal.displayName || "MessageModal"]: MessageModal,
    [HeroCreateWizard.displayName || "HeroCreateWizard"]: HeroCreateWizard,
    [HeroRosterModal.displayName || "HeroRosterModal"]: HeroRosterModal,
    [WidgetQuickLaunchModal.displayName || "WidgetQuickLaunchModal"]: WidgetQuickLaunchModal,
    [AISessionDetailModal.displayName || "AISessionDetailModal"]: AISessionDetailModal,
    [AISessionMessageDetailModal.displayName || "AISessionMessageDetailModal"]: AISessionMessageDetailModal,
    [AISessionNoteModal.displayName || "AISessionNoteModal"]: AISessionNoteModal,
    [AgentCardModal.displayName || "AgentCardModal"]: AgentCardModal,
    [NoteDirectoryModal.displayName || "NoteDirectoryModal"]: NoteDirectoryModal,
    [FileConflictModal.displayName || "FileConflictModal"]: FileConflictModal,
    [UnsavedFileModal.displayName || "UnsavedFileModal"]: UnsavedFileModal,
    [CloseTabModal.displayName || "CloseTabModal"]: CloseTabModal,
    [PublishAppModal.displayName || "PublishAppModal"]: PublishAppModal,
    [RenameFileModal.displayName || "RenameFileModal"]: RenameFileModal,
    [DeleteFileModal.displayName || "DeleteFileModal"]: DeleteFileModal,
    [SetSecretDialog.displayName || "SetSecretDialog"]: SetSecretDialog,
    [ExportOptionsModal.displayName || "ExportOptionsModal"]: ExportOptionsModal,
    [RestartConfirmModal.displayName || "RestartConfirmModal"]: RestartConfirmModal,
    [SyncConflictModal.displayName || "SyncConflictModal"]: SyncConflictModal,
    [ConfirmModal.displayName || "ConfirmModal"]: ConfirmModal,
    [EditOriginsModal.displayName || "EditOriginsModal"]: EditOriginsModal,
    [ScheduledTaskEditorModal.displayName || "ScheduledTaskEditorModal"]: ScheduledTaskEditorModal,
    [ScheduledTaskManagerModal.displayName || "ScheduledTaskManagerModal"]: ScheduledTaskManagerModal,
};

export const getModalComponent = (key: string): React.ComponentType<any> | undefined => {
    return modalRegistry[key];
};
