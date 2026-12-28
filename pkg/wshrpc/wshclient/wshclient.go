// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Generated Code. DO NOT EDIT.

package wshclient

import (
	"github.com/wavetermdev/waveterm/pkg/aiusechat/uctypes"
	"github.com/wavetermdev/waveterm/pkg/agentcatalog"
	"github.com/wavetermdev/waveterm/pkg/agentdispatch"
	"github.com/wavetermdev/waveterm/pkg/agenthook"
	"github.com/wavetermdev/waveterm/pkg/agentstatus"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/ccswitch"
	"github.com/wavetermdev/waveterm/pkg/telemetry/telemetrydata"
	"github.com/wavetermdev/waveterm/pkg/vdom"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// command "activity", wshserver.ActivityCommand
func ActivityCommand(w *wshutil.WshRpc, data wshrpc.ActivityUpdate, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "activity", data, opts)
	return err
}

// command "agentauthgrant", wshserver.AgentAuthGrantCommand
func AgentAuthGrantCommand(w *wshutil.WshRpc, data wshrpc.AgentAuthGrantRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentAuthGrantResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentAuthGrantResult](w, "agentauthgrant", data, opts)
	return resp, err
}

// command "agentauthlist", wshserver.AgentAuthListCommand
func AgentAuthListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.AgentAuthListResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentAuthListResult](w, "agentauthlist", nil, opts)
	return resp, err
}

// command "agentauthrevoke", wshserver.AgentAuthRevokeCommand
func AgentAuthRevokeCommand(w *wshutil.WshRpc, data wshrpc.AgentAuthRevokeRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentAuthRevokeResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentAuthRevokeResult](w, "agentauthrevoke", data, opts)
	return resp, err
}

// command "agentcardbatchset", wshserver.AgentCardBatchSetCommand
func AgentCardBatchSetCommand(w *wshutil.WshRpc, data wshrpc.AgentCardBatchSetRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentCardBatchSetResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentCardBatchSetResult](w, "agentcardbatchset", data, opts)
	return resp, err
}

// command "agentcardget", wshserver.AgentCardGetCommand
func AgentCardGetCommand(w *wshutil.WshRpc, data wshrpc.AgentCardGetRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentCardResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentCardResult](w, "agentcardget", data, opts)
	return resp, err
}

// command "agentcardset", wshserver.AgentCardSetCommand
func AgentCardSetCommand(w *wshutil.WshRpc, data wshrpc.AgentCardSetRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentCardSetResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentCardSetResult](w, "agentcardset", data, opts)
	return resp, err
}

// command "agentdispatchdiagnostic", wshserver.AgentDispatchDiagnosticCommand
func AgentDispatchDiagnosticCommand(w *wshutil.WshRpc, data wshrpc.AgentDispatchDiagnosticRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentDispatchDiagnosticResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentDispatchDiagnosticResult](w, "agentdispatchdiagnostic", data, opts)
	return resp, err
}

// command "agentdispatchget", wshserver.AgentDispatchGetCommand
func AgentDispatchGetCommand(w *wshutil.WshRpc, data wshrpc.AgentDispatchGetRequest, opts *wshrpc.RpcOpts) (*agentdispatch.Record, error) {
	resp, err := sendRpcRequestCallHelper[*agentdispatch.Record](w, "agentdispatchget", data, opts)
	return resp, err
}

// command "agentdispatchlist", wshserver.AgentDispatchListCommand
func AgentDispatchListCommand(w *wshutil.WshRpc, data wshrpc.AgentDispatchListRequest, opts *wshrpc.RpcOpts) ([]agentdispatch.Record, error) {
	resp, err := sendRpcRequestCallHelper[[]agentdispatch.Record](w, "agentdispatchlist", data, opts)
	return resp, err
}

// command "agentdispatchretry", wshserver.AgentDispatchRetryCommand
func AgentDispatchRetryCommand(w *wshutil.WshRpc, data wshrpc.AgentDispatchRetryRequest, opts *wshrpc.RpcOpts) (*agentdispatch.Record, error) {
	resp, err := sendRpcRequestCallHelper[*agentdispatch.Record](w, "agentdispatchretry", data, opts)
	return resp, err
}

// command "agentlaunch", wshserver.AgentLaunchCommand
func AgentLaunchCommand(w *wshutil.WshRpc, data wshrpc.AgentLaunchRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentLaunchResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentLaunchResult](w, "agentlaunch", data, opts)
	return resp, err
}

// command "agentlaunchheadless", wshserver.AgentLaunchHeadlessCommand
func AgentLaunchHeadlessCommand(w *wshutil.WshRpc, data wshrpc.AgentLaunchRequest, opts *wshrpc.RpcOpts) (*wshrpc.ScheduledTaskRunResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ScheduledTaskRunResult](w, "agentlaunchheadless", data, opts)
	return resp, err
}

// command "agentmcpconfig", wshserver.AgentMCPConfigCommand
func AgentMCPConfigCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (*wshrpc.AgentMCPConfigResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentMCPConfigResult](w, "agentmcpconfig", data, opts)
	return resp, err
}

// command "agentpluginlist", wshserver.AgentPluginListCommand
func AgentPluginListCommand(w *wshutil.WshRpc, data wshrpc.AgentPluginListRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentPluginListResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentPluginListResult](w, "agentpluginlist", data, opts)
	return resp, err
}

// command "agentplugintoggle", wshserver.AgentPluginToggleCommand
func AgentPluginToggleCommand(w *wshutil.WshRpc, data wshrpc.AgentPluginToggleRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentPluginToggleResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentPluginToggleResult](w, "agentplugintoggle", data, opts)
	return resp, err
}

// command "agentplugintrust", wshserver.AgentPluginTrustCommand
func AgentPluginTrustCommand(w *wshutil.WshRpc, data wshrpc.AgentPluginTrustRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentPluginTrustResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentPluginTrustResult](w, "agentplugintrust", data, opts)
	return resp, err
}

// command "agentprofilelist", wshserver.AgentProfileListCommand
func AgentProfileListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]agentcatalog.ProfileInfo, error) {
	resp, err := sendRpcRequestCallHelper[[]agentcatalog.ProfileInfo](w, "agentprofilelist", nil, opts)
	return resp, err
}

// command "agentresume", wshserver.AgentResumeCommand
func AgentResumeCommand(w *wshutil.WshRpc, data wshrpc.AgentResumeRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentResumeResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentResumeResult](w, "agentresume", data, opts)
	return resp, err
}

// command "agentrunabort", wshserver.AgentRunAbortCommand
func AgentRunAbortCommand(w *wshutil.WshRpc, data wshrpc.AgentRunAbortRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentRunSnapshot, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentRunSnapshot](w, "agentrunabort", data, opts)
	return resp, err
}

// command "agentrunclose", wshserver.AgentRunCloseCommand
func AgentRunCloseCommand(w *wshutil.WshRpc, data wshrpc.AgentRunCloseRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentRunSnapshot, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentRunSnapshot](w, "agentrunclose", data, opts)
	return resp, err
}

// command "agentrunget", wshserver.AgentRunGetCommand
func AgentRunGetCommand(w *wshutil.WshRpc, data wshrpc.AgentRunGetRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentRunSnapshot, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentRunSnapshot](w, "agentrunget", data, opts)
	return resp, err
}

// command "agentrunlist", wshserver.AgentRunListCommand
func AgentRunListCommand(w *wshutil.WshRpc, data wshrpc.AgentRunListRequest, opts *wshrpc.RpcOpts) ([]wshrpc.AgentRunSnapshot, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.AgentRunSnapshot](w, "agentrunlist", data, opts)
	return resp, err
}

// command "agentrunlogs", wshserver.AgentRunLogsCommand
func AgentRunLogsCommand(w *wshutil.WshRpc, data wshrpc.AgentRunLogsRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentRunLogsResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentRunLogsResult](w, "agentrunlogs", data, opts)
	return resp, err
}

// command "agentrunsend", wshserver.AgentRunSendCommand
func AgentRunSendCommand(w *wshutil.WshRpc, data wshrpc.AgentRunSendRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentRunSnapshot, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentRunSnapshot](w, "agentrunsend", data, opts)
	return resp, err
}

// command "agentrunstart", wshserver.AgentRunStartCommand
func AgentRunStartCommand(w *wshutil.WshRpc, data wshrpc.AgentRunStartRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentRunSnapshot, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentRunSnapshot](w, "agentrunstart", data, opts)
	return resp, err
}

// command "agentrunwait", wshserver.AgentRunWaitCommand
func AgentRunWaitCommand(w *wshutil.WshRpc, data wshrpc.AgentRunWaitRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentRunSnapshot, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentRunSnapshot](w, "agentrunwait", data, opts)
	return resp, err
}

// command "agentsend", wshserver.AgentSendCommand
func AgentSendCommand(w *wshutil.WshRpc, data wshrpc.AgentSendRequest, opts *wshrpc.RpcOpts) (*wshrpc.AgentSendResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentSendResult](w, "agentsend", data, opts)
	return resp, err
}

// command "agentskillinstall", wshserver.AgentSkillInstallCommand
func AgentSkillInstallCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.AgentSkillInstallResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentSkillInstallResult](w, "agentskillinstall", nil, opts)
	return resp, err
}

// command "agentstatus", wshserver.AgentStatusCommand
func AgentStatusCommand(w *wshutil.WshRpc, data agentstatus.AgentStatusReport, opts *wshrpc.RpcOpts) (*agentstatus.AgentStatus, error) {
	resp, err := sendRpcRequestCallHelper[*agentstatus.AgentStatus](w, "agentstatus", data, opts)
	return resp, err
}

// command "agentstatushistory", wshserver.AgentStatusHistoryCommand
func AgentStatusHistoryCommand(w *wshutil.WshRpc, data []string, opts *wshrpc.RpcOpts) (*wshrpc.AgentStatusHistoryData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentStatusHistoryData](w, "agentstatushistory", data, opts)
	return resp, err
}

// command "aisendmessage", wshserver.AiSendMessageCommand
func AiSendMessageCommand(w *wshutil.WshRpc, data wshrpc.AiMessageData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "aisendmessage", data, opts)
	return err
}

// command "authenticate", wshserver.AuthenticateCommand
func AuthenticateCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (wshrpc.CommandAuthenticateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandAuthenticateRtnData](w, "authenticate", data, opts)
	return resp, err
}

// command "authenticatejobmanager", wshserver.AuthenticateJobManagerCommand
func AuthenticateJobManagerCommand(w *wshutil.WshRpc, data wshrpc.CommandAuthenticateJobManagerData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "authenticatejobmanager", data, opts)
	return err
}

// command "authenticatejobmanagerverify", wshserver.AuthenticateJobManagerVerifyCommand
func AuthenticateJobManagerVerifyCommand(w *wshutil.WshRpc, data wshrpc.CommandAuthenticateJobManagerData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "authenticatejobmanagerverify", data, opts)
	return err
}

// command "authenticatetojobmanager", wshserver.AuthenticateToJobManagerCommand
func AuthenticateToJobManagerCommand(w *wshutil.WshRpc, data wshrpc.CommandAuthenticateToJobData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "authenticatetojobmanager", data, opts)
	return err
}

// command "authenticatetoken", wshserver.AuthenticateTokenCommand
func AuthenticateTokenCommand(w *wshutil.WshRpc, data wshrpc.CommandAuthenticateTokenData, opts *wshrpc.RpcOpts) (wshrpc.CommandAuthenticateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandAuthenticateRtnData](w, "authenticatetoken", data, opts)
	return resp, err
}

// command "authenticatetokenverify", wshserver.AuthenticateTokenVerifyCommand
func AuthenticateTokenVerifyCommand(w *wshutil.WshRpc, data wshrpc.CommandAuthenticateTokenData, opts *wshrpc.RpcOpts) (wshrpc.CommandAuthenticateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandAuthenticateRtnData](w, "authenticatetokenverify", data, opts)
	return resp, err
}

// command "badgewatchpid", wshserver.BadgeWatchPidCommand
func BadgeWatchPidCommand(w *wshutil.WshRpc, data wshrpc.CommandBadgeWatchPidData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "badgewatchpid", data, opts)
	return err
}

// command "blockclose", wshserver.BlockCloseCommand
func BlockCloseCommand(w *wshutil.WshRpc, data wshrpc.BlockCloseRequest, opts *wshrpc.RpcOpts) (*wshrpc.BlockCloseResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BlockCloseResult](w, "blockclose", data, opts)
	return resp, err
}

// command "blockinfo", wshserver.BlockInfoCommand
func BlockInfoCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (*wshrpc.BlockInfoData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BlockInfoData](w, "blockinfo", data, opts)
	return resp, err
}

// command "blockjobstatus", wshserver.BlockJobStatusCommand
func BlockJobStatusCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (*wshrpc.BlockJobStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BlockJobStatusData](w, "blockjobstatus", data, opts)
	return resp, err
}

// command "blockmove", wshserver.BlockMoveCommand
func BlockMoveCommand(w *wshutil.WshRpc, data wshrpc.BlockMoveRequest, opts *wshrpc.RpcOpts) (*wshrpc.BlockMoveResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BlockMoveResult](w, "blockmove", data, opts)
	return resp, err
}

// command "blockopen", wshserver.BlockOpenCommand
func BlockOpenCommand(w *wshutil.WshRpc, data wshrpc.BlockOpenRequest, opts *wshrpc.RpcOpts) (*wshrpc.BlockOpenResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BlockOpenResult](w, "blockopen", data, opts)
	return resp, err
}

// command "blockread", wshserver.BlockReadCommand
func BlockReadCommand(w *wshutil.WshRpc, data wshrpc.BlockReadRequest, opts *wshrpc.RpcOpts) (*wshrpc.BlockReadResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BlockReadResult](w, "blockread", data, opts)
	return resp, err
}

// command "blocksendkeys", wshserver.BlockSendKeysCommand
func BlockSendKeysCommand(w *wshutil.WshRpc, data wshrpc.BlockSendKeysRequest, opts *wshrpc.RpcOpts) (*wshrpc.BlockSendKeysResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BlockSendKeysResult](w, "blocksendkeys", data, opts)
	return resp, err
}

// command "blockshot", wshserver.BlockShotCommand
func BlockShotCommand(w *wshutil.WshRpc, data wshrpc.BlockShotRequest, opts *wshrpc.RpcOpts) (*wshrpc.BlockShotResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BlockShotResult](w, "blockshot", data, opts)
	return resp, err
}

// command "blockslist", wshserver.BlocksListCommand
func BlocksListCommand(w *wshutil.WshRpc, data wshrpc.BlocksListRequest, opts *wshrpc.RpcOpts) ([]wshrpc.BlocksListEntry, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.BlocksListEntry](w, "blockslist", data, opts)
	return resp, err
}

// command "captureblockscreenshot", wshserver.CaptureBlockScreenshotCommand
func CaptureBlockScreenshotCommand(w *wshutil.WshRpc, data wshrpc.CommandCaptureBlockScreenshotData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "captureblockscreenshot", data, opts)
	return resp, err
}

// command "capturetabscreenshot", wshserver.CaptureTabScreenshotCommand
func CaptureTabScreenshotCommand(w *wshutil.WshRpc, data wshrpc.CommandCaptureTabScreenshotData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "capturetabscreenshot", data, opts)
	return resp, err
}

// command "ccswitchlistclaudevendors", wshserver.CcSwitchListClaudeVendorsCommand
func CcSwitchListClaudeVendorsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*ccswitch.VendorList, error) {
	resp, err := sendRpcRequestCallHelper[*ccswitch.VendorList](w, "ccswitchlistclaudevendors", nil, opts)
	return resp, err
}

// command "ccswitchlistcodexvendors", wshserver.CcSwitchListCodexVendorsCommand
func CcSwitchListCodexVendorsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*ccswitch.VendorList, error) {
	resp, err := sendRpcRequestCallHelper[*ccswitch.VendorList](w, "ccswitchlistcodexvendors", nil, opts)
	return resp, err
}

// command "ccswitchlistopencodevendors", wshserver.CcSwitchListOpenCodeVendorsCommand
func CcSwitchListOpenCodeVendorsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*ccswitch.VendorList, error) {
	resp, err := sendRpcRequestCallHelper[*ccswitch.VendorList](w, "ccswitchlistopencodevendors", nil, opts)
	return resp, err
}

// command "ccswitchlistpivendors", wshserver.CcSwitchListPiVendorsCommand
func CcSwitchListPiVendorsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*ccswitch.VendorList, error) {
	resp, err := sendRpcRequestCallHelper[*ccswitch.VendorList](w, "ccswitchlistpivendors", nil, opts)
	return resp, err
}

// command "ccswitchlistwaveaivendors", wshserver.CcSwitchListWaveAIVendorsCommand
func CcSwitchListWaveAIVendorsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*ccswitch.WaveAIVendorList, error) {
	resp, err := sendRpcRequestCallHelper[*ccswitch.WaveAIVendorList](w, "ccswitchlistwaveaivendors", nil, opts)
	return resp, err
}

// command "checkgoversion", wshserver.CheckGoVersionCommand
func CheckGoVersionCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandCheckGoVersionRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandCheckGoVersionRtnData](w, "checkgoversion", nil, opts)
	return resp, err
}

// command "commontextsyncmarksynced", wshserver.CommonTextSyncMarkSyncedCommand
func CommonTextSyncMarkSyncedCommand(w *wshutil.WshRpc, data wshrpc.CommonTextSyncMarkSyncedData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "commontextsyncmarksynced", data, opts)
	return err
}

// command "commontextsyncpending", wshserver.CommonTextSyncPendingCommand
func CommonTextSyncPendingCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommonTextSyncPendingResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommonTextSyncPendingResult](w, "commontextsyncpending", nil, opts)
	return resp, err
}

// command "connconnect", wshserver.ConnConnectCommand
func ConnConnectCommand(w *wshutil.WshRpc, data wshrpc.ConnRequest, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "connconnect", data, opts)
	return err
}

// command "conndisconnect", wshserver.ConnDisconnectCommand
func ConnDisconnectCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "conndisconnect", data, opts)
	return err
}

// command "connensure", wshserver.ConnEnsureCommand
func ConnEnsureCommand(w *wshutil.WshRpc, data wshrpc.ConnExtData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "connensure", data, opts)
	return err
}

// command "connlist", wshserver.ConnListCommand
func ConnListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]string, error) {
	resp, err := sendRpcRequestCallHelper[[]string](w, "connlist", nil, opts)
	return resp, err
}

// command "connlistdetail", wshserver.ConnListDetailCommand
func ConnListDetailCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]wshrpc.ConnectionDetailItem, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.ConnectionDetailItem](w, "connlistdetail", nil, opts)
	return resp, err
}

// command "connpreparemanualwshinstall", wshserver.ConnPrepareManualWshInstallCommand
func ConnPrepareManualWshInstallCommand(w *wshutil.WshRpc, data wshrpc.ConnExtData, opts *wshrpc.RpcOpts) (wshrpc.CommandManualWshInstallData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandManualWshInstallData](w, "connpreparemanualwshinstall", data, opts)
	return resp, err
}

// command "connreinstallwsh", wshserver.ConnReinstallWshCommand
func ConnReinstallWshCommand(w *wshutil.WshRpc, data wshrpc.ConnExtData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "connreinstallwsh", data, opts)
	return err
}

// command "connserverinit", wshserver.ConnServerInitCommand
func ConnServerInitCommand(w *wshutil.WshRpc, data wshrpc.CommandConnServerInitData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "connserverinit", data, opts)
	return err
}

// command "connstatus", wshserver.ConnStatusCommand
func ConnStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]wshrpc.ConnStatus, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.ConnStatus](w, "connstatus", nil, opts)
	return resp, err
}

// command "connupdatewsh", wshserver.ConnUpdateWshCommand
func ConnUpdateWshCommand(w *wshutil.WshRpc, data wshrpc.RemoteInfo, opts *wshrpc.RpcOpts) (bool, error) {
	resp, err := sendRpcRequestCallHelper[bool](w, "connupdatewsh", data, opts)
	return resp, err
}

// command "controlgetrouteid", wshserver.ControlGetRouteIdCommand
func ControlGetRouteIdCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "controlgetrouteid", nil, opts)
	return resp, err
}

// command "controllerappendoutput", wshserver.ControllerAppendOutputCommand
func ControllerAppendOutputCommand(w *wshutil.WshRpc, data wshrpc.CommandControllerAppendOutputData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "controllerappendoutput", data, opts)
	return err
}

// command "controllerdestroy", wshserver.ControllerDestroyCommand
func ControllerDestroyCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "controllerdestroy", data, opts)
	return err
}

// command "controllerinput", wshserver.ControllerInputCommand
func ControllerInputCommand(w *wshutil.WshRpc, data wshrpc.CommandBlockInputData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "controllerinput", data, opts)
	return err
}

// command "controllerredraw", wshserver.ControllerRedrawCommand
func ControllerRedrawCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "controllerredraw", data, opts)
	return err
}

// command "controllerresync", wshserver.ControllerResyncCommand
func ControllerResyncCommand(w *wshutil.WshRpc, data wshrpc.CommandControllerResyncData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "controllerresync", data, opts)
	return err
}

// command "createblock", wshserver.CreateBlockCommand
func CreateBlockCommand(w *wshutil.WshRpc, data wshrpc.CommandCreateBlockData, opts *wshrpc.RpcOpts) (waveobj.ORef, error) {
	resp, err := sendRpcRequestCallHelper[waveobj.ORef](w, "createblock", data, opts)
	return resp, err
}

// command "createsubblock", wshserver.CreateSubBlockCommand
func CreateSubBlockCommand(w *wshutil.WshRpc, data wshrpc.CommandCreateSubBlockData, opts *wshrpc.RpcOpts) (waveobj.ORef, error) {
	resp, err := sendRpcRequestCallHelper[waveobj.ORef](w, "createsubblock", data, opts)
	return resp, err
}

// command "debugterm", wshserver.DebugTermCommand
func DebugTermCommand(w *wshutil.WshRpc, data wshrpc.CommandDebugTermData, opts *wshrpc.RpcOpts) (*wshrpc.CommandDebugTermRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandDebugTermRtnData](w, "debugterm", data, opts)
	return resp, err
}

// command "deleteappfile", wshserver.DeleteAppFileCommand
func DeleteAppFileCommand(w *wshutil.WshRpc, data wshrpc.CommandDeleteAppFileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "deleteappfile", data, opts)
	return err
}

// command "deleteblock", wshserver.DeleteBlockCommand
func DeleteBlockCommand(w *wshutil.WshRpc, data wshrpc.CommandDeleteBlockData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "deleteblock", data, opts)
	return err
}

// command "deletebuilder", wshserver.DeleteBuilderCommand
func DeleteBuilderCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "deletebuilder", data, opts)
	return err
}

// command "deletesubblock", wshserver.DeleteSubBlockCommand
func DeleteSubBlockCommand(w *wshutil.WshRpc, data wshrpc.CommandDeleteBlockData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "deletesubblock", data, opts)
	return err
}

// command "dismisswshfail", wshserver.DismissWshFailCommand
func DismissWshFailCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "dismisswshfail", data, opts)
	return err
}

// command "dispose", wshserver.DisposeCommand
func DisposeCommand(w *wshutil.WshRpc, data wshrpc.CommandDisposeData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "dispose", data, opts)
	return err
}

// command "disposesuggestions", wshserver.DisposeSuggestionsCommand
func DisposeSuggestionsCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "disposesuggestions", data, opts)
	return err
}

// command "electrondecrypt", wshserver.ElectronDecryptCommand
func ElectronDecryptCommand(w *wshutil.WshRpc, data wshrpc.CommandElectronDecryptData, opts *wshrpc.RpcOpts) (*wshrpc.CommandElectronDecryptRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandElectronDecryptRtnData](w, "electrondecrypt", data, opts)
	return resp, err
}

// command "electronencrypt", wshserver.ElectronEncryptCommand
func ElectronEncryptCommand(w *wshutil.WshRpc, data wshrpc.CommandElectronEncryptData, opts *wshrpc.RpcOpts) (*wshrpc.CommandElectronEncryptRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandElectronEncryptRtnData](w, "electronencrypt", data, opts)
	return resp, err
}

// command "electronsystembell", wshserver.ElectronSystemBellCommand
func ElectronSystemBellCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "electronsystembell", nil, opts)
	return err
}

// command "emojialiasget", wshserver.EmojiAliasGetCommand
func EmojiAliasGetCommand(w *wshutil.WshRpc, data wshrpc.EmojiAliasGetRequest, opts *wshrpc.RpcOpts) (*wshrpc.EmojiAliasGetResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.EmojiAliasGetResult](w, "emojialiasget", data, opts)
	return resp, err
}

// command "emojialiaslist", wshserver.EmojiAliasListCommand
func EmojiAliasListCommand(w *wshutil.WshRpc, data wshrpc.EmojiAliasListRequest, opts *wshrpc.RpcOpts) (*wshrpc.EmojiAliasListResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.EmojiAliasListResult](w, "emojialiaslist", data, opts)
	return resp, err
}

// command "emojialiasremove", wshserver.EmojiAliasRemoveCommand
func EmojiAliasRemoveCommand(w *wshutil.WshRpc, data wshrpc.EmojiAliasRemoveRequest, opts *wshrpc.RpcOpts) (*wshrpc.EmojiAliasRemoveResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.EmojiAliasRemoveResult](w, "emojialiasremove", data, opts)
	return resp, err
}

// command "emojialiasset", wshserver.EmojiAliasSetCommand
func EmojiAliasSetCommand(w *wshutil.WshRpc, data wshrpc.EmojiAliasSetRequest, opts *wshrpc.RpcOpts) (*wshrpc.EmojiAliasSetResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.EmojiAliasSetResult](w, "emojialiasset", data, opts)
	return resp, err
}

// command "eventpublish", wshserver.EventPublishCommand
func EventPublishCommand(w *wshutil.WshRpc, data wps.WaveEvent, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "eventpublish", data, opts)
	return err
}

// command "eventreadhistory", wshserver.EventReadHistoryCommand
func EventReadHistoryCommand(w *wshutil.WshRpc, data wshrpc.CommandEventReadHistoryData, opts *wshrpc.RpcOpts) ([]*wps.WaveEvent, error) {
	resp, err := sendRpcRequestCallHelper[[]*wps.WaveEvent](w, "eventreadhistory", data, opts)
	return resp, err
}

// command "eventrecv", wshserver.EventRecvCommand
func EventRecvCommand(w *wshutil.WshRpc, data wps.WaveEvent, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "eventrecv", data, opts)
	return err
}

// command "eventsub", wshserver.EventSubCommand
func EventSubCommand(w *wshutil.WshRpc, data wps.SubscriptionRequest, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "eventsub", data, opts)
	return err
}

// command "eventunsub", wshserver.EventUnsubCommand
func EventUnsubCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "eventunsub", data, opts)
	return err
}

// command "eventunsuball", wshserver.EventUnsubAllCommand
func EventUnsubAllCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "eventunsuball", nil, opts)
	return err
}

// command "fetchsuggestions", wshserver.FetchSuggestionsCommand
func FetchSuggestionsCommand(w *wshutil.WshRpc, data wshrpc.FetchSuggestionsData, opts *wshrpc.RpcOpts) (*wshrpc.FetchSuggestionsResponse, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FetchSuggestionsResponse](w, "fetchsuggestions", data, opts)
	return resp, err
}

// command "fileappend", wshserver.FileAppendCommand
func FileAppendCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "fileappend", data, opts)
	return err
}

// command "filecopy", wshserver.FileCopyCommand
func FileCopyCommand(w *wshutil.WshRpc, data wshrpc.CommandFileCopyData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filecopy", data, opts)
	return err
}

// command "filecreate", wshserver.FileCreateCommand
func FileCreateCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filecreate", data, opts)
	return err
}

// command "filedelete", wshserver.FileDeleteCommand
func FileDeleteCommand(w *wshutil.WshRpc, data wshrpc.CommandDeleteFileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filedelete", data, opts)
	return err
}

// command "fileinfo", wshserver.FileInfoCommand
func FileInfoCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) (*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileInfo](w, "fileinfo", data, opts)
	return resp, err
}

// command "filejoin", wshserver.FileJoinCommand
func FileJoinCommand(w *wshutil.WshRpc, data []string, opts *wshrpc.RpcOpts) (*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileInfo](w, "filejoin", data, opts)
	return resp, err
}

// command "filelist", wshserver.FileListCommand
func FileListCommand(w *wshutil.WshRpc, data wshrpc.FileListData, opts *wshrpc.RpcOpts) ([]*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[[]*wshrpc.FileInfo](w, "filelist", data, opts)
	return resp, err
}

// command "fileliststream", wshserver.FileListStreamCommand
func FileListStreamCommand(w *wshutil.WshRpc, data wshrpc.FileListData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData] {
	return sendRpcRequestResponseStreamHelper[wshrpc.CommandRemoteListEntriesRtnData](w, "fileliststream", data, opts)
}

// command "filemkdir", wshserver.FileMkdirCommand
func FileMkdirCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filemkdir", data, opts)
	return err
}

// command "filemove", wshserver.FileMoveCommand
func FileMoveCommand(w *wshutil.WshRpc, data wshrpc.CommandFileCopyData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filemove", data, opts)
	return err
}

// command "fileread", wshserver.FileReadCommand
func FileReadCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) (*wshrpc.FileData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileData](w, "fileread", data, opts)
	return resp, err
}

// command "filerestorebackup", wshserver.FileRestoreBackupCommand
func FileRestoreBackupCommand(w *wshutil.WshRpc, data wshrpc.CommandFileRestoreBackupData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filerestorebackup", data, opts)
	return err
}

// command "filestream", wshserver.FileStreamCommand
func FileStreamCommand(w *wshutil.WshRpc, data wshrpc.CommandFileStreamData, opts *wshrpc.RpcOpts) (*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileInfo](w, "filestream", data, opts)
	return resp, err
}

// command "filewatchadd", wshserver.FileWatchAddCommand
func FileWatchAddCommand(w *wshutil.WshRpc, data wshrpc.FileWatchAddRequest, opts *wshrpc.RpcOpts) (*wshrpc.FileWatchInfoDTO, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileWatchInfoDTO](w, "filewatchadd", data, opts)
	return resp, err
}

// command "filewatchcancel", wshserver.FileWatchCancelCommand
func FileWatchCancelCommand(w *wshutil.WshRpc, data wshrpc.FileWatchCancelRequest, opts *wshrpc.RpcOpts) (*wshrpc.FileWatchCancelResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileWatchCancelResult](w, "filewatchcancel", data, opts)
	return resp, err
}

// command "filewatchlist", wshserver.FileWatchListCommand
func FileWatchListCommand(w *wshutil.WshRpc, data wshrpc.FileWatchListRequest, opts *wshrpc.RpcOpts) (*wshrpc.FileWatchListResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileWatchListResult](w, "filewatchlist", data, opts)
	return resp, err
}

// command "filewrite", wshserver.FileWriteCommand
func FileWriteCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filewrite", data, opts)
	return err
}

// command "findgitbash", wshserver.FindGitBashCommand
func FindGitBashCommand(w *wshutil.WshRpc, data bool, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "findgitbash", data, opts)
	return resp, err
}

// command "focuswindow", wshserver.FocusWindowCommand
func FocusWindowCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "focuswindow", data, opts)
	return err
}

// command "getallbadges", wshserver.GetAllBadgesCommand
func GetAllBadgesCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]baseds.BadgeEvent, error) {
	resp, err := sendRpcRequestCallHelper[[]baseds.BadgeEvent](w, "getallbadges", nil, opts)
	return resp, err
}

// command "getallvars", wshserver.GetAllVarsCommand
func GetAllVarsCommand(w *wshutil.WshRpc, data wshrpc.CommandVarData, opts *wshrpc.RpcOpts) ([]wshrpc.CommandVarResponseData, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.CommandVarResponseData](w, "getallvars", data, opts)
	return resp, err
}

// command "getblockenv", wshserver.GetBlockEnvCommand
func GetBlockEnvCommand(w *wshutil.WshRpc, data wshrpc.CommandGetBlockEnvData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetBlockEnvRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetBlockEnvRtnData](w, "getblockenv", data, opts)
	return resp, err
}

// command "getbuilderoutput", wshserver.GetBuilderOutputCommand
func GetBuilderOutputCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) ([]string, error) {
	resp, err := sendRpcRequestCallHelper[[]string](w, "getbuilderoutput", data, opts)
	return resp, err
}

// command "getbuilderstatus", wshserver.GetBuilderStatusCommand
func GetBuilderStatusCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (*wshrpc.BuilderStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BuilderStatusData](w, "getbuilderstatus", data, opts)
	return resp, err
}

// command "getdefaultenv", wshserver.GetDefaultEnvCommand
func GetDefaultEnvCommand(w *wshutil.WshRpc, data wshrpc.CommandGetDefaultEnvData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetBlockEnvRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetBlockEnvRtnData](w, "getdefaultenv", data, opts)
	return resp, err
}

// command "getfocusedblockdata", wshserver.GetFocusedBlockDataCommand
func GetFocusedBlockDataCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.FocusedBlockData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FocusedBlockData](w, "getfocusedblockdata", nil, opts)
	return resp, err
}

// command "getfullconfig", wshserver.GetFullConfigCommand
func GetFullConfigCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (wconfig.FullConfigType, error) {
	resp, err := sendRpcRequestCallHelper[wconfig.FullConfigType](w, "getfullconfig", nil, opts)
	return resp, err
}

// command "getjwtpublickey", wshserver.GetJwtPublicKeyCommand
func GetJwtPublicKeyCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "getjwtpublickey", nil, opts)
	return resp, err
}

// command "getmeta", wshserver.GetMetaCommand
func GetMetaCommand(w *wshutil.WshRpc, data wshrpc.CommandGetMetaData, opts *wshrpc.RpcOpts) (waveobj.MetaMapType, error) {
	resp, err := sendRpcRequestCallHelper[waveobj.MetaMapType](w, "getmeta", data, opts)
	return resp, err
}

// command "getrtinfo", wshserver.GetRTInfoCommand
func GetRTInfoCommand(w *wshutil.WshRpc, data wshrpc.CommandGetRTInfoData, opts *wshrpc.RpcOpts) (*waveobj.ObjRTInfo, error) {
	resp, err := sendRpcRequestCallHelper[*waveobj.ObjRTInfo](w, "getrtinfo", data, opts)
	return resp, err
}

// command "getsecrets", wshserver.GetSecretsCommand
func GetSecretsCommand(w *wshutil.WshRpc, data []string, opts *wshrpc.RpcOpts) (map[string]string, error) {
	resp, err := sendRpcRequestCallHelper[map[string]string](w, "getsecrets", data, opts)
	return resp, err
}

// command "getsecretslinuxstoragebackend", wshserver.GetSecretsLinuxStorageBackendCommand
func GetSecretsLinuxStorageBackendCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "getsecretslinuxstoragebackend", nil, opts)
	return resp, err
}

// command "getsecretsnames", wshserver.GetSecretsNamesCommand
func GetSecretsNamesCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]string, error) {
	resp, err := sendRpcRequestCallHelper[[]string](w, "getsecretsnames", nil, opts)
	return resp, err
}

// command "gettab", wshserver.GetTabCommand
func GetTabCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (*waveobj.Tab, error) {
	resp, err := sendRpcRequestCallHelper[*waveobj.Tab](w, "gettab", data, opts)
	return resp, err
}

// command "gettempdir", wshserver.GetTempDirCommand
func GetTempDirCommand(w *wshutil.WshRpc, data wshrpc.CommandGetTempDirData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "gettempdir", data, opts)
	return resp, err
}

// command "getupdatechannel", wshserver.GetUpdateChannelCommand
func GetUpdateChannelCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "getupdatechannel", nil, opts)
	return resp, err
}

// command "getvar", wshserver.GetVarCommand
func GetVarCommand(w *wshutil.WshRpc, data wshrpc.CommandVarData, opts *wshrpc.RpcOpts) (*wshrpc.CommandVarResponseData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandVarResponseData](w, "getvar", data, opts)
	return resp, err
}

// command "getwaveaichat", wshserver.GetWaveAIChatCommand
func GetWaveAIChatCommand(w *wshutil.WshRpc, data wshrpc.CommandGetWaveAIChatData, opts *wshrpc.RpcOpts) (*uctypes.UIChat, error) {
	resp, err := sendRpcRequestCallHelper[*uctypes.UIChat](w, "getwaveaichat", data, opts)
	return resp, err
}

// command "getwaveaimodeconfig", wshserver.GetWaveAIModeConfigCommand
func GetWaveAIModeConfigCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (wconfig.AIModeConfigUpdate, error) {
	resp, err := sendRpcRequestCallHelper[wconfig.AIModeConfigUpdate](w, "getwaveaimodeconfig", nil, opts)
	return resp, err
}

// command "getwaveairatelimit", wshserver.GetWaveAIRateLimitCommand
func GetWaveAIRateLimitCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*uctypes.RateLimitInfo, error) {
	resp, err := sendRpcRequestCallHelper[*uctypes.RateLimitInfo](w, "getwaveairatelimit", nil, opts)
	return resp, err
}

// command "herochatget", wshserver.HeroChatGetCommand
func HeroChatGetCommand(w *wshutil.WshRpc, data wshrpc.HeroChatGetRequest, opts *wshrpc.RpcOpts) (*wshrpc.HeroChatState, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.HeroChatState](w, "herochatget", data, opts)
	return resp, err
}

// command "herochatreset", wshserver.HeroChatResetCommand
func HeroChatResetCommand(w *wshutil.WshRpc, data wshrpc.HeroChatGetRequest, opts *wshrpc.RpcOpts) (*wshrpc.HeroChatState, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.HeroChatState](w, "herochatreset", data, opts)
	return resp, err
}

// command "herochatsend", wshserver.HeroChatSendCommand
func HeroChatSendCommand(w *wshutil.WshRpc, data wshrpc.HeroChatSendRequest, opts *wshrpc.RpcOpts) (*wshrpc.HeroChatState, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.HeroChatState](w, "herochatsend", data, opts)
	return resp, err
}

// command "herosend", wshserver.HeroSendCommand
func HeroSendCommand(w *wshutil.WshRpc, data wshrpc.HeroSendRequest, opts *wshrpc.RpcOpts) (*wshrpc.HeroSendResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.HeroSendResult](w, "herosend", data, opts)
	return resp, err
}

// command "hookdiff", wshserver.HookDiffCommand
func HookDiffCommand(w *wshutil.WshRpc, data wshrpc.HookDiffRequest, opts *wshrpc.RpcOpts) ([]agenthook.HookDiffResult, error) {
	resp, err := sendRpcRequestCallHelper[[]agenthook.HookDiffResult](w, "hookdiff", data, opts)
	return resp, err
}

// command "hookevents", wshserver.HookEventsCommand
func HookEventsCommand(w *wshutil.WshRpc, data wshrpc.HookEventsRequest, opts *wshrpc.RpcOpts) (*agenthook.HookEventsResult, error) {
	resp, err := sendRpcRequestCallHelper[*agenthook.HookEventsResult](w, "hookevents", data, opts)
	return resp, err
}

// command "hookfootprint", wshserver.HookFootprintCommand
func HookFootprintCommand(w *wshutil.WshRpc, data wshrpc.HookFootprintRequest, opts *wshrpc.RpcOpts) (*agenthook.HookFootprintResult, error) {
	resp, err := sendRpcRequestCallHelper[*agenthook.HookFootprintResult](w, "hookfootprint", data, opts)
	return resp, err
}

// command "hookinstall", wshserver.HookInstallCommand
func HookInstallCommand(w *wshutil.WshRpc, data wshrpc.HookInstallRequest, opts *wshrpc.RpcOpts) ([]agenthook.HookInstallResult, error) {
	resp, err := sendRpcRequestCallHelper[[]agenthook.HookInstallResult](w, "hookinstall", data, opts)
	return resp, err
}

// command "hookping", wshserver.HookPingCommand
func HookPingCommand(w *wshutil.WshRpc, data wshrpc.HookPingRequest, opts *wshrpc.RpcOpts) (*agenthook.HookPingResult, error) {
	resp, err := sendRpcRequestCallHelper[*agenthook.HookPingResult](w, "hookping", data, opts)
	return resp, err
}

// command "hookuninstall", wshserver.HookUninstallCommand
func HookUninstallCommand(w *wshutil.WshRpc, data wshrpc.HookUninstallRequest, opts *wshrpc.RpcOpts) ([]agenthook.HookUninstallResult, error) {
	resp, err := sendRpcRequestCallHelper[[]agenthook.HookUninstallResult](w, "hookuninstall", data, opts)
	return resp, err
}

// command "hubact", wshserver.HubActCommand
func HubActCommand(w *wshutil.WshRpc, data wshrpc.HubApplyRequest, opts *wshrpc.RpcOpts) (*wshrpc.HubApplyResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.HubApplyResult](w, "hubact", data, opts)
	return resp, err
}

// command "hublist", wshserver.HubListCommand
func HubListCommand(w *wshutil.WshRpc, data wshrpc.HubListRequest, opts *wshrpc.RpcOpts) ([]wshrpc.HubRecord, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.HubRecord](w, "hublist", data, opts)
	return resp, err
}

// command "hubproposemount", wshserver.HubProposeMountCommand
func HubProposeMountCommand(w *wshutil.WshRpc, data wshrpc.HubProposeMountRequest, opts *wshrpc.RpcOpts) (*wshrpc.HubRecord, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.HubRecord](w, "hubproposemount", data, opts)
	return resp, err
}

// command "hubproposesediment", wshserver.HubProposeSedimentCommand
func HubProposeSedimentCommand(w *wshutil.WshRpc, data wshrpc.HubProposeSedimentRequest, opts *wshrpc.RpcOpts) (*wshrpc.HubRecord, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.HubRecord](w, "hubproposesediment", data, opts)
	return resp, err
}

// command "hubproposeview", wshserver.HubProposeViewCommand
func HubProposeViewCommand(w *wshutil.WshRpc, data wshrpc.HubProposeViewRequest, opts *wshrpc.RpcOpts) (*wshrpc.HubRecord, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.HubRecord](w, "hubproposeview", data, opts)
	return resp, err
}

// command "hubsources", wshserver.HubSourcesCommand
func HubSourcesCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]wshrpc.HubSourceSpec, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.HubSourceSpec](w, "hubsources", nil, opts)
	return resp, err
}

// command "hubviewlist", wshserver.HubViewListCommand
func HubViewListCommand(w *wshutil.WshRpc, data wshrpc.HubViewListRequest, opts *wshrpc.RpcOpts) ([]wshrpc.HubViewSpec, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.HubViewSpec](w, "hubviewlist", data, opts)
	return resp, err
}

// command "hubviewreview", wshserver.HubViewReviewCommand
func HubViewReviewCommand(w *wshutil.WshRpc, data wshrpc.HubViewReviewRequest, opts *wshrpc.RpcOpts) (*wshrpc.HubViewSpec, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.HubViewSpec](w, "hubviewreview", data, opts)
	return resp, err
}

// command "hubviews", wshserver.HubViewsCommand
func HubViewsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]wshrpc.HubLayoutViewSpec, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.HubLayoutViewSpec](w, "hubviews", nil, opts)
	return resp, err
}

// command "hubviewsubmit", wshserver.HubViewSubmitCommand
func HubViewSubmitCommand(w *wshutil.WshRpc, data wshrpc.HubViewSubmitRequest, opts *wshrpc.RpcOpts) (*wshrpc.HubViewSpec, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.HubViewSpec](w, "hubviewsubmit", data, opts)
	return resp, err
}

// command "jobcmdexited", wshserver.JobCmdExitedCommand
func JobCmdExitedCommand(w *wshutil.WshRpc, data wshrpc.CommandJobCmdExitedData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobcmdexited", data, opts)
	return err
}

// command "jobcontrollerattachjob", wshserver.JobControllerAttachJobCommand
func JobControllerAttachJobCommand(w *wshutil.WshRpc, data wshrpc.CommandJobControllerAttachJobData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobcontrollerattachjob", data, opts)
	return err
}

// command "jobcontrollerconnectedjobs", wshserver.JobControllerConnectedJobsCommand
func JobControllerConnectedJobsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]string, error) {
	resp, err := sendRpcRequestCallHelper[[]string](w, "jobcontrollerconnectedjobs", nil, opts)
	return resp, err
}

// command "jobcontrollerdeletejob", wshserver.JobControllerDeleteJobCommand
func JobControllerDeleteJobCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobcontrollerdeletejob", data, opts)
	return err
}

// command "jobcontrollerdetachjob", wshserver.JobControllerDetachJobCommand
func JobControllerDetachJobCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobcontrollerdetachjob", data, opts)
	return err
}

// command "jobcontrollerdisconnectjob", wshserver.JobControllerDisconnectJobCommand
func JobControllerDisconnectJobCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobcontrollerdisconnectjob", data, opts)
	return err
}

// command "jobcontrollerexitjob", wshserver.JobControllerExitJobCommand
func JobControllerExitJobCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobcontrollerexitjob", data, opts)
	return err
}

// command "jobcontrollergetalljobmanagerstatus", wshserver.JobControllerGetAllJobManagerStatusCommand
func JobControllerGetAllJobManagerStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]*wshrpc.JobManagerStatusUpdate, error) {
	resp, err := sendRpcRequestCallHelper[[]*wshrpc.JobManagerStatusUpdate](w, "jobcontrollergetalljobmanagerstatus", nil, opts)
	return resp, err
}

// command "jobcontrollerlist", wshserver.JobControllerListCommand
func JobControllerListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]*waveobj.Job, error) {
	resp, err := sendRpcRequestCallHelper[[]*waveobj.Job](w, "jobcontrollerlist", nil, opts)
	return resp, err
}

// command "jobcontrollerreconnectjob", wshserver.JobControllerReconnectJobCommand
func JobControllerReconnectJobCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobcontrollerreconnectjob", data, opts)
	return err
}

// command "jobcontrollerreconnectjobsforconn", wshserver.JobControllerReconnectJobsForConnCommand
func JobControllerReconnectJobsForConnCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobcontrollerreconnectjobsforconn", data, opts)
	return err
}

// command "jobcontrollerstartjob", wshserver.JobControllerStartJobCommand
func JobControllerStartJobCommand(w *wshutil.WshRpc, data wshrpc.CommandJobControllerStartJobData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "jobcontrollerstartjob", data, opts)
	return resp, err
}

// command "jobinput", wshserver.JobInputCommand
func JobInputCommand(w *wshutil.WshRpc, data wshrpc.CommandJobInputData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobinput", data, opts)
	return err
}

// command "jobprepareconnect", wshserver.JobPrepareConnectCommand
func JobPrepareConnectCommand(w *wshutil.WshRpc, data wshrpc.CommandJobPrepareConnectData, opts *wshrpc.RpcOpts) (*wshrpc.CommandJobConnectRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandJobConnectRtnData](w, "jobprepareconnect", data, opts)
	return resp, err
}

// command "jobstartstream", wshserver.JobStartStreamCommand
func JobStartStreamCommand(w *wshutil.WshRpc, data wshrpc.CommandJobStartStreamData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobstartstream", data, opts)
	return err
}

// command "listallappfiles", wshserver.ListAllAppFilesCommand
func ListAllAppFilesCommand(w *wshutil.WshRpc, data wshrpc.CommandListAllAppFilesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandListAllAppFilesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandListAllAppFilesRtnData](w, "listallappfiles", data, opts)
	return resp, err
}

// command "listallapps", wshserver.ListAllAppsCommand
func ListAllAppsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]wshrpc.AppInfo, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.AppInfo](w, "listallapps", nil, opts)
	return resp, err
}

// command "listalleditableapps", wshserver.ListAllEditableAppsCommand
func ListAllEditableAppsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]wshrpc.AppInfo, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.AppInfo](w, "listalleditableapps", nil, opts)
	return resp, err
}

// command "macosversion", wshserver.MacOSVersionCommand
func MacOSVersionCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "macosversion", nil, opts)
	return resp, err
}

// command "makedraftfromlocal", wshserver.MakeDraftFromLocalCommand
func MakeDraftFromLocalCommand(w *wshutil.WshRpc, data wshrpc.CommandMakeDraftFromLocalData, opts *wshrpc.RpcOpts) (*wshrpc.CommandMakeDraftFromLocalRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandMakeDraftFromLocalRtnData](w, "makedraftfromlocal", data, opts)
	return resp, err
}

// command "message", wshserver.MessageCommand
func MessageCommand(w *wshutil.WshRpc, data wshrpc.CommandMessageData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "message", data, opts)
	return err
}

// command "morningbriefinstall", wshserver.MorningBriefInstallCommand
func MorningBriefInstallCommand(w *wshutil.WshRpc, data wshrpc.MorningBriefInstallRequest, opts *wshrpc.RpcOpts) (*wshrpc.MorningBriefInstallResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.MorningBriefInstallResult](w, "morningbriefinstall", data, opts)
	return resp, err
}

// command "networkonline", wshserver.NetworkOnlineCommand
func NetworkOnlineCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (bool, error) {
	resp, err := sendRpcRequestCallHelper[bool](w, "networkonline", nil, opts)
	return resp, err
}

// command "notify", wshserver.NotifyCommand
func NotifyCommand(w *wshutil.WshRpc, data wshrpc.WaveNotificationOptions, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "notify", data, opts)
	return err
}

// command "notifysystemresume", wshserver.NotifySystemResumeCommand
func NotifySystemResumeCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "notifysystemresume", nil, opts)
	return err
}

// command "path", wshserver.PathCommand
func PathCommand(w *wshutil.WshRpc, data wshrpc.PathCommandData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "path", data, opts)
	return resp, err
}

// command "publishapp", wshserver.PublishAppCommand
func PublishAppCommand(w *wshutil.WshRpc, data wshrpc.CommandPublishAppData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPublishAppRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPublishAppRtnData](w, "publishapp", data, opts)
	return resp, err
}

// command "readappfile", wshserver.ReadAppFileCommand
func ReadAppFileCommand(w *wshutil.WshRpc, data wshrpc.CommandReadAppFileData, opts *wshrpc.RpcOpts) (*wshrpc.CommandReadAppFileRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandReadAppFileRtnData](w, "readappfile", data, opts)
	return resp, err
}

// command "recordtevent", wshserver.RecordTEventCommand
func RecordTEventCommand(w *wshutil.WshRpc, data telemetrydata.TEvent, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "recordtevent", data, opts)
	return err
}

// command "remotedisconnectfromjobmanager", wshserver.RemoteDisconnectFromJobManagerCommand
func RemoteDisconnectFromJobManagerCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteDisconnectFromJobManagerData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remotedisconnectfromjobmanager", data, opts)
	return err
}

// command "remotefilecopy", wshserver.RemoteFileCopyCommand
func RemoteFileCopyCommand(w *wshutil.WshRpc, data wshrpc.CommandFileCopyData, opts *wshrpc.RpcOpts) (bool, error) {
	resp, err := sendRpcRequestCallHelper[bool](w, "remotefilecopy", data, opts)
	return resp, err
}

// command "remotefiledelete", wshserver.RemoteFileDeleteCommand
func RemoteFileDeleteCommand(w *wshutil.WshRpc, data wshrpc.CommandDeleteFileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remotefiledelete", data, opts)
	return err
}

// command "remotefileinfo", wshserver.RemoteFileInfoCommand
func RemoteFileInfoCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileInfo](w, "remotefileinfo", data, opts)
	return resp, err
}

// command "remotefilejoin", wshserver.RemoteFileJoinCommand
func RemoteFileJoinCommand(w *wshutil.WshRpc, data []string, opts *wshrpc.RpcOpts) (*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileInfo](w, "remotefilejoin", data, opts)
	return resp, err
}

// command "remotefilemove", wshserver.RemoteFileMoveCommand
func RemoteFileMoveCommand(w *wshutil.WshRpc, data wshrpc.CommandFileCopyData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remotefilemove", data, opts)
	return err
}

// command "remotefilemultiinfo", wshserver.RemoteFileMultiInfoCommand
func RemoteFileMultiInfoCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteFileMultiInfoData, opts *wshrpc.RpcOpts) (map[string]wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[map[string]wshrpc.FileInfo](w, "remotefilemultiinfo", data, opts)
	return resp, err
}

// command "remotefilenamesearchstream", wshserver.RemoteFileNameSearchStreamCommand
func RemoteFileNameSearchStreamCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteFileNameSearchData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteFileNameSearchRtnData] {
	return sendRpcRequestResponseStreamHelper[wshrpc.CommandRemoteFileNameSearchRtnData](w, "remotefilenamesearchstream", data, opts)
}

// command "remotefilesearchstream", wshserver.RemoteFileSearchStreamCommand
func RemoteFileSearchStreamCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteFileSearchData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteFileSearchRtnData] {
	return sendRpcRequestResponseStreamHelper[wshrpc.CommandRemoteFileSearchRtnData](w, "remotefilesearchstream", data, opts)
}

// command "remotefilestream", wshserver.RemoteFileStreamCommand
func RemoteFileStreamCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteFileStreamData, opts *wshrpc.RpcOpts) (*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileInfo](w, "remotefilestream", data, opts)
	return resp, err
}

// command "remotefiletouch", wshserver.RemoteFileTouchCommand
func RemoteFileTouchCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remotefiletouch", data, opts)
	return err
}

// command "remotegetinfo", wshserver.RemoteGetInfoCommand
func RemoteGetInfoCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (wshrpc.RemoteInfo, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.RemoteInfo](w, "remotegetinfo", nil, opts)
	return resp, err
}

// command "remoteinstallrcfiles", wshserver.RemoteInstallRcFilesCommand
func RemoteInstallRcFilesCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remoteinstallrcfiles", nil, opts)
	return err
}

// command "remotelistentries", wshserver.RemoteListEntriesCommand
func RemoteListEntriesCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteListEntriesData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData] {
	return sendRpcRequestResponseStreamHelper[wshrpc.CommandRemoteListEntriesRtnData](w, "remotelistentries", data, opts)
}

// command "remotemkdir", wshserver.RemoteMkdirCommand
func RemoteMkdirCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remotemkdir", data, opts)
	return err
}

// command "remoteprocesslist", wshserver.RemoteProcessListCommand
func RemoteProcessListCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteProcessListData, opts *wshrpc.RpcOpts) (*wshrpc.ProcessListResponse, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ProcessListResponse](w, "remoteprocesslist", data, opts)
	return resp, err
}

// command "remoteprocesssignal", wshserver.RemoteProcessSignalCommand
func RemoteProcessSignalCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteProcessSignalData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remoteprocesssignal", data, opts)
	return err
}

// command "remotereconnecttojobmanager", wshserver.RemoteReconnectToJobManagerCommand
func RemoteReconnectToJobManagerCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteReconnectToJobManagerData, opts *wshrpc.RpcOpts) (*wshrpc.CommandRemoteReconnectToJobManagerRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandRemoteReconnectToJobManagerRtnData](w, "remotereconnecttojobmanager", data, opts)
	return resp, err
}

// command "remotestartjob", wshserver.RemoteStartJobCommand
func RemoteStartJobCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteStartJobData, opts *wshrpc.RpcOpts) (*wshrpc.CommandStartJobRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandStartJobRtnData](w, "remotestartjob", data, opts)
	return resp, err
}

// command "remotestreamcpudata", wshserver.RemoteStreamCpuDataCommand
func RemoteStreamCpuDataCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.TimeSeriesData] {
	return sendRpcRequestResponseStreamHelper[wshrpc.TimeSeriesData](w, "remotestreamcpudata", nil, opts)
}

// command "remoteterminatejobmanager", wshserver.RemoteTerminateJobManagerCommand
func RemoteTerminateJobManagerCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteTerminateJobManagerData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remoteterminatejobmanager", data, opts)
	return err
}

// command "remotevcsbranchlist", wshserver.RemoteVcsBranchListCommand
func RemoteVcsBranchListCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsBranchListData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsBranchListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsBranchListRtnData](w, "remotevcsbranchlist", data, opts)
	return resp, err
}

// command "remotevcscommit", wshserver.RemoteVcsCommitCommand
func RemoteVcsCommitCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsCommitData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsCommitRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsCommitRtnData](w, "remotevcscommit", data, opts)
	return resp, err
}

// command "remotevcscommitfiles", wshserver.RemoteVcsCommitFilesCommand
func RemoteVcsCommitFilesCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsCommitFilesData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsCommitFilesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsCommitFilesRtnData](w, "remotevcscommitfiles", data, opts)
	return resp, err
}

// command "remotevcscommits", wshserver.RemoteVcsCommitsCommand
func RemoteVcsCommitsCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsCommitsData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsCommitsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsCommitsRtnData](w, "remotevcscommits", data, opts)
	return resp, err
}

// command "remotevcscreatebranch", wshserver.RemoteVcsCreateBranchCommand
func RemoteVcsCreateBranchCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsCreateBranchData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsCreateBranchRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsCreateBranchRtnData](w, "remotevcscreatebranch", data, opts)
	return resp, err
}

// command "remotevcsdeletebranch", wshserver.RemoteVcsDeleteBranchCommand
func RemoteVcsDeleteBranchCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsDeleteBranchData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsDeleteBranchRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsDeleteBranchRtnData](w, "remotevcsdeletebranch", data, opts)
	return resp, err
}

// command "remotevcsfilediff", wshserver.RemoteVcsFileDiffCommand
func RemoteVcsFileDiffCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsFileDiffData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsFileDiffRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsFileDiffRtnData](w, "remotevcsfilediff", data, opts)
	return resp, err
}

// command "remotevcsfilehistory", wshserver.RemoteVcsFileHistoryCommand
func RemoteVcsFileHistoryCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsFileHistoryData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsFileHistoryRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsFileHistoryRtnData](w, "remotevcsfilehistory", data, opts)
	return resp, err
}

// command "remotevcspipelinelist", wshserver.RemoteVcsPipelineListCommand
func RemoteVcsPipelineListCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsPipelineListData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsPipelineListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsPipelineListRtnData](w, "remotevcspipelinelist", data, opts)
	return resp, err
}

// command "remotevcsrepositories", wshserver.RemoteVcsRepositoriesCommand
func RemoteVcsRepositoriesCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsRepositoriesData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsRepositoriesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsRepositoriesRtnData](w, "remotevcsrepositories", data, opts)
	return resp, err
}

// command "remotevcsresolvepath", wshserver.RemoteVcsResolvePathCommand
func RemoteVcsResolvePathCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsResolvePathData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsResolvePathRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsResolvePathRtnData](w, "remotevcsresolvepath", data, opts)
	return resp, err
}

// command "remotevcsstat", wshserver.RemoteVcsStatCommand
func RemoteVcsStatCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsStatData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsStatRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsStatRtnData](w, "remotevcsstat", data, opts)
	return resp, err
}

// command "remotevcsswitchbranch", wshserver.RemoteVcsSwitchBranchCommand
func RemoteVcsSwitchBranchCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsSwitchBranchData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsSwitchBranchRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsSwitchBranchRtnData](w, "remotevcsswitchbranch", data, opts)
	return resp, err
}

// command "remotevcssync", wshserver.RemoteVcsSyncCommand
func RemoteVcsSyncCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteVcsSyncData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteVcsSyncRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteVcsSyncRtnData](w, "remotevcssync", data, opts)
	return resp, err
}

// command "remotewritefile", wshserver.RemoteWriteFileCommand
func RemoteWriteFileCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remotewritefile", data, opts)
	return err
}

// command "renameappfile", wshserver.RenameAppFileCommand
func RenameAppFileCommand(w *wshutil.WshRpc, data wshrpc.CommandRenameAppFileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "renameappfile", data, opts)
	return err
}

// command "resolveids", wshserver.ResolveIdsCommand
func ResolveIdsCommand(w *wshutil.WshRpc, data wshrpc.CommandResolveIdsData, opts *wshrpc.RpcOpts) (wshrpc.CommandResolveIdsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandResolveIdsRtnData](w, "resolveids", data, opts)
	return resp, err
}

// command "restartbuilderandwait", wshserver.RestartBuilderAndWaitCommand
func RestartBuilderAndWaitCommand(w *wshutil.WshRpc, data wshrpc.CommandRestartBuilderAndWaitData, opts *wshrpc.RpcOpts) (*wshrpc.RestartBuilderAndWaitResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RestartBuilderAndWaitResult](w, "restartbuilderandwait", data, opts)
	return resp, err
}

// command "routeannounce", wshserver.RouteAnnounceCommand
func RouteAnnounceCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "routeannounce", nil, opts)
	return err
}

// command "routeunannounce", wshserver.RouteUnannounceCommand
func RouteUnannounceCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "routeunannounce", nil, opts)
	return err
}

// command "scheduledtaskcreate", wshserver.ScheduledTaskCreateCommand
func ScheduledTaskCreateCommand(w *wshutil.WshRpc, data wconfig.ScheduledTaskType, opts *wshrpc.RpcOpts) (wconfig.ScheduledTaskType, error) {
	resp, err := sendRpcRequestCallHelper[wconfig.ScheduledTaskType](w, "scheduledtaskcreate", data, opts)
	return resp, err
}

// command "scheduledtaskdelete", wshserver.ScheduledTaskDeleteCommand
func ScheduledTaskDeleteCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "scheduledtaskdelete", data, opts)
	return err
}

// command "scheduledtaskget", wshserver.ScheduledTaskGetCommand
func ScheduledTaskGetCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (*wconfig.ScheduledTaskType, error) {
	resp, err := sendRpcRequestCallHelper[*wconfig.ScheduledTaskType](w, "scheduledtaskget", data, opts)
	return resp, err
}

// command "scheduledtaskhistory", wshserver.ScheduledTaskHistoryCommand
func ScheduledTaskHistoryCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) ([]wconfig.ScheduledTaskRunRecord, error) {
	resp, err := sendRpcRequestCallHelper[[]wconfig.ScheduledTaskRunRecord](w, "scheduledtaskhistory", data, opts)
	return resp, err
}

// command "scheduledtasklist", wshserver.ScheduledTaskListCommand
func ScheduledTaskListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]wconfig.ScheduledTaskType, error) {
	resp, err := sendRpcRequestCallHelper[[]wconfig.ScheduledTaskType](w, "scheduledtasklist", nil, opts)
	return resp, err
}

// command "scheduledtaskrun", wshserver.ScheduledTaskRunCommand
func ScheduledTaskRunCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (*wshrpc.ScheduledTaskRunResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ScheduledTaskRunResult](w, "scheduledtaskrun", data, opts)
	return resp, err
}

// command "scheduledtaskrunlog", wshserver.ScheduledTaskRunLogCommand
func ScheduledTaskRunLogCommand(w *wshutil.WshRpc, data wshrpc.ScheduledTaskRunLogRequest, opts *wshrpc.RpcOpts) (*wshrpc.ScheduledTaskRunLogResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ScheduledTaskRunLogResult](w, "scheduledtaskrunlog", data, opts)
	return resp, err
}

// command "scheduledtaskrunnow", wshserver.ScheduledTaskRunNowCommand
func ScheduledTaskRunNowCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "scheduledtaskrunnow", data, opts)
	return err
}

// command "scheduledtaskupdate", wshserver.ScheduledTaskUpdateCommand
func ScheduledTaskUpdateCommand(w *wshutil.WshRpc, data wconfig.ScheduledTaskType, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "scheduledtaskupdate", data, opts)
	return err
}

// command "sendtelemetry", wshserver.SendTelemetryCommand
func SendTelemetryCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "sendtelemetry", nil, opts)
	return err
}

// command "sessionannotate", wshserver.SessionAnnotateCommand
func SessionAnnotateCommand(w *wshutil.WshRpc, data wshrpc.SessionAnnotateRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionAnnotateResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionAnnotateResult](w, "sessionannotate", data, opts)
	return resp, err
}

// command "sessiondagcancel", wshserver.SessionDAGCancelCommand
func SessionDAGCancelCommand(w *wshutil.WshRpc, data wshrpc.SessionDAGCancelRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionDAGRuleDTO, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionDAGRuleDTO](w, "sessiondagcancel", data, opts)
	return resp, err
}

// command "sessiondagcreate", wshserver.SessionDAGCreateCommand
func SessionDAGCreateCommand(w *wshutil.WshRpc, data wshrpc.SessionDAGCreateRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionDAGRuleDTO, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionDAGRuleDTO](w, "sessiondagcreate", data, opts)
	return resp, err
}

// command "sessiondaglist", wshserver.SessionDAGListCommand
func SessionDAGListCommand(w *wshutil.WshRpc, data wshrpc.SessionDAGListRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionDAGListResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionDAGListResult](w, "sessiondaglist", data, opts)
	return resp, err
}

// command "sessionemojiget", wshserver.SessionEmojiGetCommand
func SessionEmojiGetCommand(w *wshutil.WshRpc, data wshrpc.SessionEmojiGetRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionEmojiGetResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionEmojiGetResult](w, "sessionemojiget", data, opts)
	return resp, err
}

// command "sessionemojiinject", wshserver.SessionEmojiInjectCommand
func SessionEmojiInjectCommand(w *wshutil.WshRpc, data wshrpc.SessionEmojiInjectRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionEmojiInjectResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionEmojiInjectResult](w, "sessionemojiinject", data, opts)
	return resp, err
}

// command "sessionemojimigrate", wshserver.SessionEmojiMigrateCommand
func SessionEmojiMigrateCommand(w *wshutil.WshRpc, data wshrpc.SessionEmojiMigrateRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionEmojiMigrateResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionEmojiMigrateResult](w, "sessionemojimigrate", data, opts)
	return resp, err
}

// command "sessionemojiprefs", wshserver.SessionEmojiPrefsCommand
func SessionEmojiPrefsCommand(w *wshutil.WshRpc, data wshrpc.SessionEmojiPrefsRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionEmojiPrefsResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionEmojiPrefsResult](w, "sessionemojiprefs", data, opts)
	return resp, err
}

// command "sessionemojipropslist", wshserver.SessionEmojiPropsListCommand
func SessionEmojiPropsListCommand(w *wshutil.WshRpc, data wshrpc.SessionEmojiPropsListRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionEmojiPropsListResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionEmojiPropsListResult](w, "sessionemojipropslist", data, opts)
	return resp, err
}

// command "sessionemojirecommendations", wshserver.SessionEmojiRecommendationsCommand
func SessionEmojiRecommendationsCommand(w *wshutil.WshRpc, data wshrpc.SessionEmojiRecommendationsRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionEmojiRecommendationsResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionEmojiRecommendationsResult](w, "sessionemojirecommendations", data, opts)
	return resp, err
}

// command "sessionemojirecordpick", wshserver.SessionEmojiRecordPickCommand
func SessionEmojiRecordPickCommand(w *wshutil.WshRpc, data wshrpc.SessionEmojiRecordPickRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionEmojiRecordPickResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionEmojiRecordPickResult](w, "sessionemojirecordpick", data, opts)
	return resp, err
}

// command "sessionemojiset", wshserver.SessionEmojiSetCommand
func SessionEmojiSetCommand(w *wshutil.WshRpc, data wshrpc.SessionEmojiSetRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionEmojiSetResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionEmojiSetResult](w, "sessionemojiset", data, opts)
	return resp, err
}

// command "sessionget", wshserver.SessionGetCommand
func SessionGetCommand(w *wshutil.WshRpc, data wshrpc.SessionGetRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionLiveRecord, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionLiveRecord](w, "sessionget", data, opts)
	return resp, err
}

// command "sessionindexstats", wshserver.SessionIndexStatsCommand
func SessionIndexStatsCommand(w *wshutil.WshRpc, data wshrpc.SessionIndexStatsRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionIndexStatsResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionIndexStatsResult](w, "sessionindexstats", data, opts)
	return resp, err
}

// command "sessionindexvacuum", wshserver.SessionIndexVacuumCommand
func SessionIndexVacuumCommand(w *wshutil.WshRpc, data wshrpc.SessionIndexVacuumRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionIndexVacuumResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionIndexVacuumResult](w, "sessionindexvacuum", data, opts)
	return resp, err
}

// command "sessioninfo", wshserver.SessionInfoCommand
func SessionInfoCommand(w *wshutil.WshRpc, data wshrpc.SessionInfoRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionInfoResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionInfoResult](w, "sessioninfo", data, opts)
	return resp, err
}

// command "sessionlist", wshserver.SessionListCommand
func SessionListCommand(w *wshutil.WshRpc, data wshrpc.SessionListRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionListResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionListResult](w, "sessionlist", data, opts)
	return resp, err
}

// command "sessionlive", wshserver.SessionLiveCommand
func SessionLiveCommand(w *wshutil.WshRpc, data wshrpc.SessionLiveRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionLiveResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionLiveResult](w, "sessionlive", data, opts)
	return resp, err
}

// command "sessionmark", wshserver.SessionMarkCommand
func SessionMarkCommand(w *wshutil.WshRpc, data wshrpc.SessionMarkRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionMarkResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionMarkResult](w, "sessionmark", data, opts)
	return resp, err
}

// command "sessiontail", wshserver.SessionTailCommand
func SessionTailCommand(w *wshutil.WshRpc, data wshrpc.SessionTailRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionTailResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionTailResult](w, "sessiontail", data, opts)
	return resp, err
}

// command "sessionturn", wshserver.SessionTurnCommand
func SessionTurnCommand(w *wshutil.WshRpc, data wshrpc.SessionTurnRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionTurnResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionTurnResult](w, "sessionturn", data, opts)
	return resp, err
}

// command "sessionturns", wshserver.SessionTurnsCommand
func SessionTurnsCommand(w *wshutil.WshRpc, data wshrpc.SessionTurnsRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionTurnsResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionTurnsResult](w, "sessionturns", data, opts)
	return resp, err
}

// command "sessionusers", wshserver.SessionUsersCommand
func SessionUsersCommand(w *wshutil.WshRpc, data wshrpc.SessionUsersRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionUsersResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionUsersResult](w, "sessionusers", data, opts)
	return resp, err
}

// command "sessionwait", wshserver.SessionWaitCommand
func SessionWaitCommand(w *wshutil.WshRpc, data wshrpc.SessionWaitRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionWaitResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionWaitResult](w, "sessionwait", data, opts)
	return resp, err
}

// command "sessionwatch", wshserver.SessionWatchCommand
func SessionWatchCommand(w *wshutil.WshRpc, data wshrpc.SessionWatchRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionWatchResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionWatchResult](w, "sessionwatch", data, opts)
	return resp, err
}

// command "sessionwatchcancel", wshserver.SessionWatchCancelCommand
func SessionWatchCancelCommand(w *wshutil.WshRpc, data wshrpc.SessionWatchCancelRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionWatchCancelResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionWatchCancelResult](w, "sessionwatchcancel", data, opts)
	return resp, err
}

// command "sessionwatchlist", wshserver.SessionWatchListCommand
func SessionWatchListCommand(w *wshutil.WshRpc, data wshrpc.SessionWatchListRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionWatchListResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionWatchListResult](w, "sessionwatchlist", data, opts)
	return resp, err
}

// command "sessionwatchrenew", wshserver.SessionWatchRenewCommand
func SessionWatchRenewCommand(w *wshutil.WshRpc, data wshrpc.SessionWatchRenewRequest, opts *wshrpc.RpcOpts) (*wshrpc.SessionWatchRenewResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionWatchRenewResult](w, "sessionwatchrenew", data, opts)
	return resp, err
}

// command "setblockfocus", wshserver.SetBlockFocusCommand
func SetBlockFocusCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setblockfocus", data, opts)
	return err
}

// command "setconfig", wshserver.SetConfigCommand
func SetConfigCommand(w *wshutil.WshRpc, data wshrpc.MetaSettingsType, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setconfig", data, opts)
	return err
}

// command "setconnectionsconfig", wshserver.SetConnectionsConfigCommand
func SetConnectionsConfigCommand(w *wshutil.WshRpc, data wshrpc.ConnConfigRequest, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setconnectionsconfig", data, opts)
	return err
}

// command "setmeta", wshserver.SetMetaCommand
func SetMetaCommand(w *wshutil.WshRpc, data wshrpc.CommandSetMetaData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setmeta", data, opts)
	return err
}

// command "setpeerinfo", wshserver.SetPeerInfoCommand
func SetPeerInfoCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setpeerinfo", data, opts)
	return err
}

// command "setrtinfo", wshserver.SetRTInfoCommand
func SetRTInfoCommand(w *wshutil.WshRpc, data wshrpc.CommandSetRTInfoData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setrtinfo", data, opts)
	return err
}

// command "setsecrets", wshserver.SetSecretsCommand
func SetSecretsCommand(w *wshutil.WshRpc, data map[string]*string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setsecrets", data, opts)
	return err
}

// command "setvar", wshserver.SetVarCommand
func SetVarCommand(w *wshutil.WshRpc, data wshrpc.CommandVarData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setvar", data, opts)
	return err
}

// command "startbuilder", wshserver.StartBuilderCommand
func StartBuilderCommand(w *wshutil.WshRpc, data wshrpc.CommandStartBuilderData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "startbuilder", data, opts)
	return err
}

// command "startjob", wshserver.StartJobCommand
func StartJobCommand(w *wshutil.WshRpc, data wshrpc.CommandStartJobData, opts *wshrpc.RpcOpts) (*wshrpc.CommandStartJobRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandStartJobRtnData](w, "startjob", data, opts)
	return resp, err
}

// command "stopbuilder", wshserver.StopBuilderCommand
func StopBuilderCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "stopbuilder", data, opts)
	return err
}

// command "streamcpudata", wshserver.StreamCpuDataCommand
func StreamCpuDataCommand(w *wshutil.WshRpc, data wshrpc.CpuDataRequest, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.TimeSeriesData] {
	return sendRpcRequestResponseStreamHelper[wshrpc.TimeSeriesData](w, "streamcpudata", data, opts)
}

// command "streamdata", wshserver.StreamDataCommand
func StreamDataCommand(w *wshutil.WshRpc, data wshrpc.CommandStreamData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "streamdata", data, opts)
	return err
}

// command "streamdataack", wshserver.StreamDataAckCommand
func StreamDataAckCommand(w *wshutil.WshRpc, data wshrpc.CommandStreamAckData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "streamdataack", data, opts)
	return err
}

// command "streamtest", wshserver.StreamTestCommand
func StreamTestCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[int] {
	return sendRpcRequestResponseStreamHelper[int](w, "streamtest", nil, opts)
}

// command "tabactivate", wshserver.TabActivateCommand
func TabActivateCommand(w *wshutil.WshRpc, data wshrpc.TabActivateRequest, opts *wshrpc.RpcOpts) (*wshrpc.TabActivateResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.TabActivateResult](w, "tabactivate", data, opts)
	return resp, err
}

// command "tabcreate", wshserver.TabCreateCommand
func TabCreateCommand(w *wshutil.WshRpc, data wshrpc.TabCreateRequest, opts *wshrpc.RpcOpts) (*wshrpc.TabCreateResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.TabCreateResult](w, "tabcreate", data, opts)
	return resp, err
}

// command "tablist", wshserver.TabListCommand
func TabListCommand(w *wshutil.WshRpc, data wshrpc.TabListRequest, opts *wshrpc.RpcOpts) (*wshrpc.TabListResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.TabListResult](w, "tablist", data, opts)
	return resp, err
}

// command "tabshot", wshserver.TabShotCommand
func TabShotCommand(w *wshutil.WshRpc, data wshrpc.TabShotRequest, opts *wshrpc.RpcOpts) (*wshrpc.TabShotResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.TabShotResult](w, "tabshot", data, opts)
	return resp, err
}

// command "termgetscrollbacklines", wshserver.TermGetScrollbackLinesCommand
func TermGetScrollbackLinesCommand(w *wshutil.WshRpc, data wshrpc.CommandTermGetScrollbackLinesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandTermGetScrollbackLinesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandTermGetScrollbackLinesRtnData](w, "termgetscrollbacklines", data, opts)
	return resp, err
}

// command "test", wshserver.TestCommand
func TestCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "test", data, opts)
	return err
}

// command "testmultiarg", wshserver.TestMultiArgCommand
func TestMultiArgCommand(w *wshutil.WshRpc, arg1 string, arg2 int, arg3 bool, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "testmultiarg", wshrpc.MultiArg{Args: []any{arg1, arg2, arg3}}, opts)
	return resp, err
}

// command "uiactive", wshserver.UIActiveCommand
func UIActiveCommand(w *wshutil.WshRpc, data wshrpc.UIActiveRequest, opts *wshrpc.RpcOpts) (*wshrpc.UIActiveSnapshot, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.UIActiveSnapshot](w, "uiactive", data, opts)
	return resp, err
}

// command "uistate", wshserver.UIStateCommand
func UIStateCommand(w *wshutil.WshRpc, data wshrpc.UIStateRequest, opts *wshrpc.RpcOpts) (*wshrpc.UIStateSnapshot, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.UIStateSnapshot](w, "uistate", data, opts)
	return resp, err
}

// command "updatetabname", wshserver.UpdateTabNameCommand
func UpdateTabNameCommand(w *wshutil.WshRpc, arg1 string, arg2 string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "updatetabname", wshrpc.MultiArg{Args: []any{arg1, arg2}}, opts)
	return err
}

// command "updateworkspacetabids", wshserver.UpdateWorkspaceTabIdsCommand
func UpdateWorkspaceTabIdsCommand(w *wshutil.WshRpc, arg1 string, arg2 []string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "updateworkspacetabids", wshrpc.MultiArg{Args: []any{arg1, arg2}}, opts)
	return err
}

// command "vdomasyncinitiation", wshserver.VDomAsyncInitiationCommand
func VDomAsyncInitiationCommand(w *wshutil.WshRpc, data vdom.VDomAsyncInitiationRequest, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "vdomasyncinitiation", data, opts)
	return err
}

// command "vdomcreatecontext", wshserver.VDomCreateContextCommand
func VDomCreateContextCommand(w *wshutil.WshRpc, data vdom.VDomCreateContext, opts *wshrpc.RpcOpts) (*waveobj.ORef, error) {
	resp, err := sendRpcRequestCallHelper[*waveobj.ORef](w, "vdomcreatecontext", data, opts)
	return resp, err
}

// command "vdomrender", wshserver.VDomRenderCommand
func VDomRenderCommand(w *wshutil.WshRpc, data vdom.VDomFrontendUpdate, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[*vdom.VDomBackendUpdate] {
	return sendRpcRequestResponseStreamHelper[*vdom.VDomBackendUpdate](w, "vdomrender", data, opts)
}

// command "vdomurlrequest", wshserver.VDomUrlRequestCommand
func VDomUrlRequestCommand(w *wshutil.WshRpc, data wshrpc.VDomUrlRequestData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.VDomUrlRequestResponse] {
	return sendRpcRequestResponseStreamHelper[wshrpc.VDomUrlRequestResponse](w, "vdomurlrequest", data, opts)
}

// command "waitforroute", wshserver.WaitForRouteCommand
func WaitForRouteCommand(w *wshutil.WshRpc, data wshrpc.CommandWaitForRouteData, opts *wshrpc.RpcOpts) (bool, error) {
	resp, err := sendRpcRequestCallHelper[bool](w, "waitforroute", data, opts)
	return resp, err
}

// command "walkthrough", wshserver.WalkthroughCommand
func WalkthroughCommand(w *wshutil.WshRpc, data wshrpc.WalkthroughEvent, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "walkthrough", data, opts)
	return err
}

// command "waveaiaddcontext", wshserver.WaveAIAddContextCommand
func WaveAIAddContextCommand(w *wshutil.WshRpc, data wshrpc.CommandWaveAIAddContextData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "waveaiaddcontext", data, opts)
	return err
}

// command "waveaienabletelemetry", wshserver.WaveAIEnableTelemetryCommand
func WaveAIEnableTelemetryCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "waveaienabletelemetry", nil, opts)
	return err
}

// command "waveaigettooldiff", wshserver.WaveAIGetToolDiffCommand
func WaveAIGetToolDiffCommand(w *wshutil.WshRpc, data wshrpc.CommandWaveAIGetToolDiffData, opts *wshrpc.RpcOpts) (*wshrpc.CommandWaveAIGetToolDiffRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandWaveAIGetToolDiffRtnData](w, "waveaigettooldiff", data, opts)
	return resp, err
}

// command "waveaitoolapprove", wshserver.WaveAIToolApproveCommand
func WaveAIToolApproveCommand(w *wshutil.WshRpc, data wshrpc.CommandWaveAIToolApproveData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "waveaitoolapprove", data, opts)
	return err
}

// command "wavefilereadstream", wshserver.WaveFileReadStreamCommand
func WaveFileReadStreamCommand(w *wshutil.WshRpc, data wshrpc.CommandWaveFileReadStreamData, opts *wshrpc.RpcOpts) (*wshrpc.WaveFileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.WaveFileInfo](w, "wavefilereadstream", data, opts)
	return resp, err
}

// command "waveinfo", wshserver.WaveInfoCommand
func WaveInfoCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.WaveInfoData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.WaveInfoData](w, "waveinfo", nil, opts)
	return resp, err
}

// command "webselector", wshserver.WebSelectorCommand
func WebSelectorCommand(w *wshutil.WshRpc, data wshrpc.CommandWebSelectorData, opts *wshrpc.RpcOpts) ([]string, error) {
	resp, err := sendRpcRequestCallHelper[[]string](w, "webselector", data, opts)
	return resp, err
}

// command "workflowhooklist", wshserver.WorkflowHookListCommand
func WorkflowHookListCommand(w *wshutil.WshRpc, data wshrpc.WorkflowHookListRequest, opts *wshrpc.RpcOpts) (*wshrpc.WorkflowHookListResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.WorkflowHookListResult](w, "workflowhooklist", data, opts)
	return resp, err
}

// command "workflowhookpreview", wshserver.WorkflowHookPreviewCommand
func WorkflowHookPreviewCommand(w *wshutil.WshRpc, data wshrpc.WorkflowHookPreviewRequest, opts *wshrpc.RpcOpts) (*wshrpc.WorkflowHookPreviewResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.WorkflowHookPreviewResult](w, "workflowhookpreview", data, opts)
	return resp, err
}

// command "workflowhooksave", wshserver.WorkflowHookSaveCommand
func WorkflowHookSaveCommand(w *wshutil.WshRpc, data wshrpc.WorkflowHookSaveRequest, opts *wshrpc.RpcOpts) (*wshrpc.WorkflowHookSaveResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.WorkflowHookSaveResult](w, "workflowhooksave", data, opts)
	return resp, err
}

// command "workspacelist", wshserver.WorkspaceListCommand
func WorkspaceListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]wshrpc.WorkspaceInfoData, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.WorkspaceInfoData](w, "workspacelist", nil, opts)
	return resp, err
}

// command "writeappfile", wshserver.WriteAppFileCommand
func WriteAppFileCommand(w *wshutil.WshRpc, data wshrpc.CommandWriteAppFileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "writeappfile", data, opts)
	return err
}

// command "writeappgofile", wshserver.WriteAppGoFileCommand
func WriteAppGoFileCommand(w *wshutil.WshRpc, data wshrpc.CommandWriteAppGoFileData, opts *wshrpc.RpcOpts) (*wshrpc.CommandWriteAppGoFileRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandWriteAppGoFileRtnData](w, "writeappgofile", data, opts)
	return resp, err
}

// command "writeappsecretbindings", wshserver.WriteAppSecretBindingsCommand
func WriteAppSecretBindingsCommand(w *wshutil.WshRpc, data wshrpc.CommandWriteAppSecretBindingsData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "writeappsecretbindings", data, opts)
	return err
}

// command "writeclipboardfiles", wshserver.WriteClipboardFilesCommand
func WriteClipboardFilesCommand(w *wshutil.WshRpc, data wshrpc.CommandWriteClipboardFilesData, opts *wshrpc.RpcOpts) (bool, error) {
	resp, err := sendRpcRequestCallHelper[bool](w, "writeclipboardfiles", data, opts)
	return resp, err
}

// command "writetempfile", wshserver.WriteTempFileCommand
func WriteTempFileCommand(w *wshutil.WshRpc, data wshrpc.CommandWriteTempFileData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "writetempfile", data, opts)
	return resp, err
}

// command "wshactivity", wshserver.WshActivityCommand
func WshActivityCommand(w *wshutil.WshRpc, data map[string]int, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "wshactivity", data, opts)
	return err
}

// command "wsldefaultdistro", wshserver.WslDefaultDistroCommand
func WslDefaultDistroCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "wsldefaultdistro", nil, opts)
	return resp, err
}

// command "wsllist", wshserver.WslListCommand
func WslListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]string, error) {
	resp, err := sendRpcRequestCallHelper[[]string](w, "wsllist", nil, opts)
	return resp, err
}

// command "wslstatus", wshserver.WslStatusCommand
func WslStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]wshrpc.ConnStatus, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.ConnStatus](w, "wslstatus", nil, opts)
	return resp, err
}


