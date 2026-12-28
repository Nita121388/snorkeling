// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// types and methods for wsh rpc calls
package wshrpc

import (
	"bytes"
	"context"
	"encoding/json"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/agentcatalog"
	"github.com/wavetermdev/waveterm/pkg/agentdispatch"
	"github.com/wavetermdev/waveterm/pkg/agenthook"
	"github.com/wavetermdev/waveterm/pkg/agentstatus"
	"github.com/wavetermdev/waveterm/pkg/aiusechat/uctypes"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/ccswitch"
	"github.com/wavetermdev/waveterm/pkg/syncproto"
	"github.com/wavetermdev/waveterm/pkg/telemetry/telemetrydata"
	"github.com/wavetermdev/waveterm/pkg/vdom"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
)

type RespOrErrorUnion[T any] struct {
	Response T
	Error    error
}

type MultiArg struct {
	Args []any `json:"args"`
}

// Instructions for adding a new RPC call
// * methods must end with Command
// * methods must take context as their first parameter
// * methods may take additional typed parameters, and may return either just an error, or one return value plus an error
// * after modifying WshRpcInterface, run `task generate` to regnerate bindings

type WshRpcInterface interface {
	AuthenticateCommand(ctx context.Context, data string) (CommandAuthenticateRtnData, error)
	AuthenticateTokenCommand(ctx context.Context, data CommandAuthenticateTokenData) (CommandAuthenticateRtnData, error)
	AuthenticateTokenVerifyCommand(ctx context.Context, data CommandAuthenticateTokenData) (CommandAuthenticateRtnData, error) // (special) validates token without binding, root router only
	AuthenticateJobManagerCommand(ctx context.Context, data CommandAuthenticateJobManagerData) error
	AuthenticateJobManagerVerifyCommand(ctx context.Context, data CommandAuthenticateJobManagerData) error // (special) validates job auth token without binding, root router only
	DisposeCommand(ctx context.Context, data CommandDisposeData) error
	RouteAnnounceCommand(ctx context.Context) error               // (special) announces a new route to the main router
	RouteUnannounceCommand(ctx context.Context) error             // (special) unannounces a route to the main router
	ControlGetRouteIdCommand(ctx context.Context) (string, error) // (special) gets the route for the link that we're on
	SetPeerInfoCommand(ctx context.Context, peerInfo string) error
	GetJwtPublicKeyCommand(ctx context.Context) (string, error) // (special) gets the public JWT signing key

	MessageCommand(ctx context.Context, data CommandMessageData) error
	GetMetaCommand(ctx context.Context, data CommandGetMetaData) (waveobj.MetaMapType, error)
	SetMetaCommand(ctx context.Context, data CommandSetMetaData) error
	ControllerInputCommand(ctx context.Context, data CommandBlockInputData) error
	ControllerDestroyCommand(ctx context.Context, blockId string) error
	ControllerResyncCommand(ctx context.Context, data CommandControllerResyncData) error
	ControllerRedrawCommand(ctx context.Context, blockId string) error
	ControllerAppendOutputCommand(ctx context.Context, data CommandControllerAppendOutputData) error
	ResolveIdsCommand(ctx context.Context, data CommandResolveIdsData) (CommandResolveIdsRtnData, error)
	CreateBlockCommand(ctx context.Context, data CommandCreateBlockData) (waveobj.ORef, error)
	CreateSubBlockCommand(ctx context.Context, data CommandCreateSubBlockData) (waveobj.ORef, error)
	DeleteBlockCommand(ctx context.Context, data CommandDeleteBlockData) error
	DeleteSubBlockCommand(ctx context.Context, data CommandDeleteBlockData) error
	WaitForRouteCommand(ctx context.Context, data CommandWaitForRouteData) (bool, error)

	EventPublishCommand(ctx context.Context, data wps.WaveEvent) error
	EventSubCommand(ctx context.Context, data wps.SubscriptionRequest) error
	EventUnsubCommand(ctx context.Context, data string) error
	EventUnsubAllCommand(ctx context.Context) error
	EventReadHistoryCommand(ctx context.Context, data CommandEventReadHistoryData) ([]*wps.WaveEvent, error)
	AgentStatusCommand(ctx context.Context, data agentstatus.AgentStatusReport) (*agentstatus.AgentStatus, error)
	// AgentStatusHistoryCommand 返回若干块的状态环形历史（Overview 甘特分段用）。
	// 只读、无广播：历史不进 agentstatus 事件载荷（那是高频推送面）。
	AgentStatusHistoryCommand(ctx context.Context, data []string) (*AgentStatusHistoryData, error)

	FileRestoreBackupCommand(ctx context.Context, data CommandFileRestoreBackupData) error
	GetTempDirCommand(ctx context.Context, data CommandGetTempDirData) (string, error)
	WriteTempFileCommand(ctx context.Context, data CommandWriteTempFileData) (string, error)
	// WriteClipboardFilesCommand copies real local files onto the Windows
	// system clipboard (CF_HDROP, "Preferred DropEffect" = copy). Desktop-only:
	// it refuses scoped agent tokens (requireInApp) and is deliberately absent
	// from the agentscope surface, so external agent tokens cannot touch the
	// user's system clipboard.
	WriteClipboardFilesCommand(ctx context.Context, data CommandWriteClipboardFilesData) (bool, error)
	StreamTestCommand(ctx context.Context) chan RespOrErrorUnion[int]
	StreamCpuDataCommand(ctx context.Context, request CpuDataRequest) chan RespOrErrorUnion[TimeSeriesData]
	TestCommand(ctx context.Context, data string) error
	TestMultiArgCommand(ctx context.Context, arg1 string, arg2 int, arg3 bool) (string, error)
	SetConfigCommand(ctx context.Context, data MetaSettingsType) error
	// Common Text sync watermark. Exposed over RPC so the `wsh commontext-sync` CLI path records
	// the same watermarks the in-app engine does; writing them straight to the DB would need the
	// CLI to open the app's database file.
	CommonTextSyncPendingCommand(ctx context.Context) (*CommonTextSyncPendingResult, error)
	CommonTextSyncMarkSyncedCommand(ctx context.Context, data CommonTextSyncMarkSyncedData) error
	SetConnectionsConfigCommand(ctx context.Context, data ConnConfigRequest) error
	GetFullConfigCommand(ctx context.Context) (wconfig.FullConfigType, error)
	GetWaveAIModeConfigCommand(ctx context.Context) (wconfig.AIModeConfigUpdate, error)
	BlockInfoCommand(ctx context.Context, blockId string) (*BlockInfoData, error)
	DebugTermCommand(ctx context.Context, data CommandDebugTermData) (*CommandDebugTermRtnData, error)
	BlocksListCommand(ctx context.Context, data BlocksListRequest) ([]BlocksListEntry, error)

	// agent control surface (read-only, used by wsh session *)
	SessionLiveCommand(ctx context.Context, data SessionLiveRequest) (*SessionLiveResult, error)
	SessionGetCommand(ctx context.Context, data SessionGetRequest) (*SessionLiveRecord, error)
	SessionListCommand(ctx context.Context, data SessionListRequest) (*SessionListResult, error)
	// agent control surface (progressive session reading, used by wsh session info/users/turns/turn)
	SessionInfoCommand(ctx context.Context, data SessionInfoRequest) (*SessionInfoResult, error)
	SessionUsersCommand(ctx context.Context, data SessionUsersRequest) (*SessionUsersResult, error)
	SessionTurnsCommand(ctx context.Context, data SessionTurnsRequest) (*SessionTurnsResult, error)
	SessionTurnCommand(ctx context.Context, data SessionTurnRequest) (*SessionTurnResult, error)
	// SessionTailCommand reads the trailing messages directly from disk in O(maxBytes)
	// without rebuilding the SQLite index (INBOX L32: fast read on active large sessions).
	SessionTailCommand(ctx context.Context, data SessionTailRequest) (*SessionTailResult, error)
	// SessionWaitCommand polls one session until it reaches a state (F-1121).
	SessionWaitCommand(ctx context.Context, data SessionWaitRequest) (*SessionWaitResult, error)
	// SessionWatchCommand registers (or idempotently re-finds) a process-level
	// session event subscription (N-1210 P0). Wake-ups ride the existing
	// agent-send async dispatch; the registry is not persisted across restarts.
	SessionWatchCommand(ctx context.Context, data SessionWatchRequest) (*SessionWatchResult, error)
	// SessionWatchListCommand lists active watches with delivery stats.
	SessionWatchListCommand(ctx context.Context, data SessionWatchListRequest) (*SessionWatchListResult, error)
	// SessionWatchCancelCommand cancels one watch or all watches of an owner
	// (idempotent: repeating a cancel is ok, not an error).
	SessionWatchCancelCommand(ctx context.Context, data SessionWatchCancelRequest) (*SessionWatchCancelResult, error)
	// SessionWatchRenewCommand explicitly extends one watch lease.
	SessionWatchRenewCommand(ctx context.Context, data SessionWatchRenewRequest) (*SessionWatchRenewResult, error)
	// agent control surface (session card read/write, used by wsh agent card *)
	AgentCardGetCommand(ctx context.Context, data AgentCardGetRequest) (*AgentCardResult, error)
	AgentCardSetCommand(ctx context.Context, data AgentCardSetRequest) (*AgentCardSetResult, error)
	// batch variant: N session card writes in one agentdata patch (wsh agent
	// card set --json). Same write semantics, one transaction.
	AgentCardBatchSetCommand(ctx context.Context, data AgentCardBatchSetRequest) (*AgentCardBatchSetResult, error)
	// agent control surface (session timeline annotation write, used by wsh session annotate)
	SessionAnnotateCommand(ctx context.Context, data SessionAnnotateRequest) (*SessionAnnotateResult, error)
	// agent control surface (session emoji read/write + recommendation injection)
	SessionEmojiGetCommand(ctx context.Context, data SessionEmojiGetRequest) (*SessionEmojiGetResult, error)
	// agent control surface (startup bootstrap: every backend emoji prop, read-only)
	SessionEmojiPropsListCommand(ctx context.Context, data SessionEmojiPropsListRequest) (*SessionEmojiPropsListResult, error)
	// agent control surface (UI hand-pick record: props source=user + preference counters)
	SessionEmojiRecordPickCommand(ctx context.Context, data SessionEmojiRecordPickRequest) (*SessionEmojiRecordPickResult, error)
	// agent control surface (one-off localStorage migration: source=user, if-absent, idempotent)
	SessionEmojiMigrateCommand(ctx context.Context, data SessionEmojiMigrateRequest) (*SessionEmojiMigrateResult, error)
	SessionEmojiSetCommand(ctx context.Context, data SessionEmojiSetRequest) (*SessionEmojiSetResult, error)
	SessionEmojiInjectCommand(ctx context.Context, data SessionEmojiInjectRequest) (*SessionEmojiInjectResult, error)
	SessionEmojiRecommendationsCommand(ctx context.Context, data SessionEmojiRecommendationsRequest) (*SessionEmojiRecommendationsResult, error)
	SessionEmojiPrefsCommand(ctx context.Context, data SessionEmojiPrefsRequest) (*SessionEmojiPrefsResult, error)
	// emoji alias dictionary (global personal word list; wsh emoji alias + MCP)
	EmojiAliasGetCommand(ctx context.Context, data EmojiAliasGetRequest) (*EmojiAliasGetResult, error)
	EmojiAliasSetCommand(ctx context.Context, data EmojiAliasSetRequest) (*EmojiAliasSetResult, error)
	EmojiAliasRemoveCommand(ctx context.Context, data EmojiAliasRemoveRequest) (*EmojiAliasRemoveResult, error)
	EmojiAliasListCommand(ctx context.Context, data EmojiAliasListRequest) (*EmojiAliasListResult, error)
	// agent control surface (UI observe + navigate, used by wsh ui/block/tab *)
	UIActiveCommand(ctx context.Context, data UIActiveRequest) (*UIActiveSnapshot, error)
	UIStateCommand(ctx context.Context, data UIStateRequest) (*UIStateSnapshot, error)
	BlockReadCommand(ctx context.Context, data BlockReadRequest) (*BlockReadResult, error)
	BlockOpenCommand(ctx context.Context, data BlockOpenRequest) (*BlockOpenResult, error)
	BlockMoveCommand(ctx context.Context, data BlockMoveRequest) (*BlockMoveResult, error)
	BlockShotCommand(ctx context.Context, data BlockShotRequest) (*BlockShotResult, error)
	BlockSendKeysCommand(ctx context.Context, data BlockSendKeysRequest) (*BlockSendKeysResult, error)
	TabShotCommand(ctx context.Context, data TabShotRequest) (*TabShotResult, error)
	BlockCloseCommand(ctx context.Context, data BlockCloseRequest) (*BlockCloseResult, error)
	TabListCommand(ctx context.Context, data TabListRequest) (*TabListResult, error)
	TabCreateCommand(ctx context.Context, data TabCreateRequest) (*TabCreateResult, error)
	TabActivateCommand(ctx context.Context, data TabActivateRequest) (*TabActivateResult, error)
	// managed-hook engine surface (wsh hook *): footprint/diff/events/ping
	// are observe; install/uninstall are admin (destructive scope + Confirm).
	HookFootprintCommand(ctx context.Context, data HookFootprintRequest) (*agenthook.HookFootprintResult, error)
	HookDiffCommand(ctx context.Context, data HookDiffRequest) ([]agenthook.HookDiffResult, error)
	HookInstallCommand(ctx context.Context, data HookInstallRequest) ([]agenthook.HookInstallResult, error)
	HookUninstallCommand(ctx context.Context, data HookUninstallRequest) ([]agenthook.HookUninstallResult, error)
	HookEventsCommand(ctx context.Context, data HookEventsRequest) (*agenthook.HookEventsResult, error)
	HookPingCommand(ctx context.Context, data HookPingRequest) (*agenthook.HookPingResult, error)
	// workflow-hook rule surface (design §3.3.2): list/preview are observe,
	// save is a data-scope settings write (validated by pkg/agenthook).
	WorkflowHookListCommand(ctx context.Context, data WorkflowHookListRequest) (*WorkflowHookListResult, error)
	WorkflowHookSaveCommand(ctx context.Context, data WorkflowHookSaveRequest) (*WorkflowHookSaveResult, error)
	WorkflowHookPreviewCommand(ctx context.Context, data WorkflowHookPreviewRequest) (*WorkflowHookPreviewResult, error)
	// Agent-plugin center surface (Pack P5, design §3.3.2): list is observe;
	// trust is admin (agentscope destructive + Confirm in the handler);
	// toggle is a settings write (data scope).
	AgentPluginListCommand(ctx context.Context, data AgentPluginListRequest) (*AgentPluginListResult, error)
	AgentPluginTrustCommand(ctx context.Context, data AgentPluginTrustRequest) (*AgentPluginTrustResult, error)
	AgentPluginToggleCommand(ctx context.Context, data AgentPluginToggleRequest) (*AgentPluginToggleResult, error)
	// agent block launch + text injection (programmatic agent-block creation)
	AgentLaunchCommand(ctx context.Context, data AgentLaunchRequest) (*AgentLaunchResult, error)
	// AgentLaunchHeadlessCommand runs the profile's CLI once WITHOUT creating a
	// block (`agent launch --headless`). Tab must be empty (E_USAGE otherwise),
	// Send carries the one-shot prompt, non-zero exit -> E_AGENT_FAILED.
	AgentLaunchHeadlessCommand(ctx context.Context, data AgentLaunchRequest) (*ScheduledTaskRunResult, error)
	AgentSendCommand(ctx context.Context, data AgentSendRequest) (*AgentSendResult, error)
	// AgentResumeCommand recreates an agent block for an existing session
	// (F-1121-agent-resume): resolve -> restore context -> meta -> block (+send).
	AgentResumeCommand(ctx context.Context, data AgentResumeRequest) (*AgentResumeResult, error)
	// headless agentrun orchestration (F-1213 Pack 3): background runs with a
	// unified state machine, JSONL logs and Event_AgentRun state pushes.
	AgentRunStartCommand(ctx context.Context, data AgentRunStartRequest) (*AgentRunSnapshot, error)
	AgentRunListCommand(ctx context.Context, data AgentRunListRequest) ([]AgentRunSnapshot, error)
	AgentRunGetCommand(ctx context.Context, data AgentRunGetRequest) (*AgentRunSnapshot, error)
	AgentRunLogsCommand(ctx context.Context, data AgentRunLogsRequest) (*AgentRunLogsResult, error)
	AgentRunSendCommand(ctx context.Context, data AgentRunSendRequest) (*AgentRunSnapshot, error)
	AgentRunAbortCommand(ctx context.Context, data AgentRunAbortRequest) (*AgentRunSnapshot, error)
	AgentRunCloseCommand(ctx context.Context, data AgentRunCloseRequest) (*AgentRunSnapshot, error)
	AgentRunWaitCommand(ctx context.Context, data AgentRunWaitRequest) (*AgentRunSnapshot, error)
	// Federated data-driven Hub (CommonText + Hero Memory + Project Markdown).
	HubSourcesCommand(ctx context.Context) ([]HubSourceSpec, error)
	HubListCommand(ctx context.Context, data HubListRequest) ([]HubRecord, error)
	HubActCommand(ctx context.Context, data HubApplyRequest) (*HubApplyResult, error)
	HubProposeMountCommand(ctx context.Context, data HubProposeMountRequest) (*HubRecord, error)
	// Declarative Hub layout views (settings hub:views): reading is observe; a
	// view mount only enters the pending approval queue, never writes settings.
	HubViewsCommand(ctx context.Context) ([]HubLayoutViewSpec, error)
	HubProposeViewCommand(ctx context.Context, data HubProposeViewRequest) (*HubRecord, error)
	// HubProposeSedimentCommand queues a G8 dual-proposal (spec patch +
	// CommonText draft) for human approval; zero bytes are written to the
	// repo's .trellis/spec until the pending record is approved.
	HubProposeSedimentCommand(ctx context.Context, data HubProposeSedimentRequest) (*HubRecord, error)
	// Pack P6b hub:views: agent-submitted data views land pending; list is
	// observe; review is the human-only approval path (refuses agent tokens,
	// and the command is deliberately absent from the agentscope surface).
	HubViewSubmitCommand(ctx context.Context, data HubViewSubmitRequest) (*HubViewSpec, error)
	HubViewListCommand(ctx context.Context, data HubViewListRequest) ([]HubViewSpec, error)
	HubViewReviewCommand(ctx context.Context, data HubViewReviewRequest) (*HubViewSpec, error)
	// Pack P6b 档2: activate the built-in 06:50 cross-repo pulse morning-brief
	// hero template (scaffold + daily scheduled task). Human-initiated only;
	// deliberately absent from the agentscope surface.
	MorningBriefInstallCommand(ctx context.Context, data MorningBriefInstallRequest) (*MorningBriefInstallResult, error)
	// Session DAG (ADE control plane A6 part 2): persistent session-outcome
	// rules. Create/Cancel are writes over the <WaveDataDir>/session-dags.json
	// store; List is read-only.
	SessionDAGCreateCommand(ctx context.Context, data SessionDAGCreateRequest) (*SessionDAGRuleDTO, error)
	SessionDAGListCommand(ctx context.Context, data SessionDAGListRequest) (*SessionDAGListResult, error)
	SessionDAGCancelCommand(ctx context.Context, data SessionDAGCancelRequest) (*SessionDAGRuleDTO, error)
	// FileWatch (INBOX L69): external file-watch -> Hero wake rules with
	// trailing debounce, SHA-256 anti-loop guard, and TriggerDispatcher.
	FileWatchAddCommand(ctx context.Context, data FileWatchAddRequest) (*FileWatchInfoDTO, error)
	FileWatchListCommand(ctx context.Context, data FileWatchListRequest) (*FileWatchListResult, error)
	FileWatchCancelCommand(ctx context.Context, data FileWatchCancelRequest) (*FileWatchCancelResult, error)
	// Hero Bot headless conversation thread (Phase 2 dual-mode: Bot + TUI).
	HeroChatGetCommand(ctx context.Context, data HeroChatGetRequest) (*HeroChatState, error)
	HeroChatSendCommand(ctx context.Context, data HeroChatSendRequest) (*HeroChatState, error)
	HeroChatResetCommand(ctx context.Context, data HeroChatGetRequest) (*HeroChatState, error)
	// HeroSendCommand dispatches a message to a Hero through TriggerDispatcher
	// (with AL-2b reverse-wake loop protection) or writes to MEMORY/inbox.md
	// when AsInbox is true (Pack HC-1 / L67).
	HeroSendCommand(ctx context.Context, data HeroSendRequest) (*HeroSendResult, error)
	// WalkthroughCommand drives the app-wide draggable AI Walkthrough Card
	// (L65 Option 2 Step 1): show/update a guided step, jump to a step, or clear.
	WalkthroughCommand(ctx context.Context, data WalkthroughEvent) error
	// SessionMarkCommand stars/unstars a session (view state, design D5).
	SessionMarkCommand(ctx context.Context, data SessionMarkRequest) (*SessionMarkResult, error)
	// SessionIndexStatsCommand reads the AI Sessions index maintenance view
	// (file size + freelist estimate). Read-only.
	SessionIndexStatsCommand(ctx context.Context, data SessionIndexStatsRequest) (*SessionIndexStatsResult, error)
	// SessionIndexVacuumCommand rewrites the AI Sessions index file to return
	// freelist pages to the OS. Admin/destructive semantics: the handler
	// demands Confirm and reports E_BUSY instead of hard-waiting on WAL
	// contention.
	SessionIndexVacuumCommand(ctx context.Context, data SessionIndexVacuumRequest) (*SessionIndexVacuumResult, error)
	// agent dispatch queue (server-held delivery state; consumed by desktop UI,
	// CLI, MCP and future mobile clients)
	AgentDispatchListCommand(ctx context.Context, data AgentDispatchListRequest) ([]agentdispatch.Record, error)
	AgentDispatchGetCommand(ctx context.Context, data AgentDispatchGetRequest) (*agentdispatch.Record, error)
	AgentDispatchRetryCommand(ctx context.Context, data AgentDispatchRetryRequest) (*agentdispatch.Record, error)
	AgentDispatchDiagnosticCommand(ctx context.Context, data AgentDispatchDiagnosticRequest) (*AgentDispatchDiagnosticResult, error)
	// external agent access: mint a scoped token (in-app only)
	AgentAuthGrantCommand(ctx context.Context, data AgentAuthGrantRequest) (*AgentAuthGrantResult, error)
	AgentAuthListCommand(ctx context.Context) (*AgentAuthListResult, error)
	AgentAuthRevokeCommand(ctx context.Context, data AgentAuthRevokeRequest) (*AgentAuthRevokeResult, error)
	AgentSkillInstallCommand(ctx context.Context) (*AgentSkillInstallResult, error)
	AgentMCPConfigCommand(ctx context.Context, host string) (*AgentMCPConfigResult, error)
	WaveInfoCommand(ctx context.Context) (*WaveInfoData, error)
	MacOSVersionCommand(ctx context.Context) (string, error)
	WshActivityCommand(ct context.Context, data map[string]int) error
	ActivityCommand(ctx context.Context, data ActivityUpdate) error
	RecordTEventCommand(ctx context.Context, data telemetrydata.TEvent) error
	GetVarCommand(ctx context.Context, data CommandVarData) (*CommandVarResponseData, error)
	GetAllVarsCommand(ctx context.Context, data CommandVarData) ([]CommandVarResponseData, error)
	SetVarCommand(ctx context.Context, data CommandVarData) error
	GetBlockEnvCommand(ctx context.Context, data CommandGetBlockEnvData) (*CommandGetBlockEnvRtnData, error)
	GetDefaultEnvCommand(ctx context.Context, data CommandGetDefaultEnvData) (*CommandGetBlockEnvRtnData, error)
	PathCommand(ctx context.Context, data PathCommandData) (string, error)
	SendTelemetryCommand(ctx context.Context) error
	FetchSuggestionsCommand(ctx context.Context, data FetchSuggestionsData) (*FetchSuggestionsResponse, error)
	DisposeSuggestionsCommand(ctx context.Context, widgetId string) error
	GetTabCommand(ctx context.Context, tabId string) (*waveobj.Tab, error)
	UpdateTabNameCommand(ctx context.Context, tabId string, newName string) error
	UpdateWorkspaceTabIdsCommand(ctx context.Context, workspaceId string, tabIds []string) error
	GetAllBadgesCommand(ctx context.Context) ([]baseds.BadgeEvent, error)

	// connection functions
	ConnStatusCommand(ctx context.Context) ([]ConnStatus, error)
	WslStatusCommand(ctx context.Context) ([]ConnStatus, error)
	ConnEnsureCommand(ctx context.Context, data ConnExtData) error
	ConnReinstallWshCommand(ctx context.Context, data ConnExtData) error
	ConnPrepareManualWshInstallCommand(ctx context.Context, data ConnExtData) (CommandManualWshInstallData, error)
	ConnConnectCommand(ctx context.Context, connRequest ConnRequest) error
	ConnDisconnectCommand(ctx context.Context, connName string) error
	ConnListCommand(ctx context.Context) ([]string, error)
	// ConnListDetailCommand is ConnListCommand plus provenance. The flat []string shape is kept
	// because it has several callers; both read the same sources so they cannot disagree about
	// which connections exist.
	ConnListDetailCommand(ctx context.Context) ([]ConnectionDetailItem, error)
	WslListCommand(ctx context.Context) ([]string, error)
	WslDefaultDistroCommand(ctx context.Context) (string, error)
	DismissWshFailCommand(ctx context.Context, connName string) error
	ConnUpdateWshCommand(ctx context.Context, remoteInfo RemoteInfo) (bool, error)
	FindGitBashCommand(ctx context.Context, rescan bool) (string, error)
	ConnServerInitCommand(ctx context.Context, data CommandConnServerInitData) error
	NotifySystemResumeCommand(ctx context.Context) error

	// eventrecv is special, it's handled internally by WshRpc with EventListener
	EventRecvCommand(ctx context.Context, data wps.WaveEvent) error

	// remotes
	WshRpcRemoteFileInterface
	RemoteStreamCpuDataCommand(ctx context.Context) chan RespOrErrorUnion[TimeSeriesData]
	RemoteGetInfoCommand(ctx context.Context) (RemoteInfo, error)
	RemoteInstallRcFilesCommand(ctx context.Context) error
	RemoteStartJobCommand(ctx context.Context, data CommandRemoteStartJobData) (*CommandStartJobRtnData, error)
	RemoteReconnectToJobManagerCommand(ctx context.Context, data CommandRemoteReconnectToJobManagerData) (*CommandRemoteReconnectToJobManagerRtnData, error)
	RemoteDisconnectFromJobManagerCommand(ctx context.Context, data CommandRemoteDisconnectFromJobManagerData) error
	RemoteTerminateJobManagerCommand(ctx context.Context, data CommandRemoteTerminateJobManagerData) error
	BadgeWatchPidCommand(ctx context.Context, data CommandBadgeWatchPidData) error
	RemoteProcessListCommand(ctx context.Context, data CommandRemoteProcessListData) (*ProcessListResponse, error)
	RemoteProcessSignalCommand(ctx context.Context, data CommandRemoteProcessSignalData) error
	RemoteFileSearchStreamCommand(ctx context.Context, data CommandRemoteFileSearchData) chan RespOrErrorUnion[CommandRemoteFileSearchRtnData]
	RemoteFileNameSearchStreamCommand(ctx context.Context, data CommandRemoteFileNameSearchData) chan RespOrErrorUnion[CommandRemoteFileNameSearchRtnData]
	RemoteVcsResolvePathCommand(ctx context.Context, data CommandRemoteVcsResolvePathData) (*RemoteVcsResolvePathRtnData, error)
	RemoteVcsRepositoriesCommand(ctx context.Context, data CommandRemoteVcsRepositoriesData) (*RemoteVcsRepositoriesRtnData, error)
	RemoteVcsCommitsCommand(ctx context.Context, data CommandRemoteVcsCommitsData) (*RemoteVcsCommitsRtnData, error)
	RemoteVcsCommitFilesCommand(ctx context.Context, data CommandRemoteVcsCommitFilesData) (*RemoteVcsCommitFilesRtnData, error)
	RemoteVcsCommitCommand(ctx context.Context, data CommandRemoteVcsCommitData) (*RemoteVcsCommitRtnData, error)
	RemoteVcsSyncCommand(ctx context.Context, data CommandRemoteVcsSyncData) (*RemoteVcsSyncRtnData, error)
	RemoteVcsFileHistoryCommand(ctx context.Context, data CommandRemoteVcsFileHistoryData) (*RemoteVcsFileHistoryRtnData, error)
	RemoteVcsFileDiffCommand(ctx context.Context, data CommandRemoteVcsFileDiffData) (*RemoteVcsFileDiffRtnData, error)
	RemoteVcsStatCommand(ctx context.Context, data CommandRemoteVcsStatData) (*RemoteVcsStatRtnData, error)
	RemoteVcsBranchListCommand(ctx context.Context, data CommandRemoteVcsBranchListData) (*RemoteVcsBranchListRtnData, error)
	RemoteVcsSwitchBranchCommand(ctx context.Context, data CommandRemoteVcsSwitchBranchData) (*RemoteVcsSwitchBranchRtnData, error)
	RemoteVcsCreateBranchCommand(ctx context.Context, data CommandRemoteVcsCreateBranchData) (*RemoteVcsCreateBranchRtnData, error)
	RemoteVcsDeleteBranchCommand(ctx context.Context, data CommandRemoteVcsDeleteBranchData) (*RemoteVcsDeleteBranchRtnData, error)
	RemoteVcsPipelineListCommand(ctx context.Context, data CommandRemoteVcsPipelineListData) (*RemoteVcsPipelineListRtnData, error)

	// emain
	WebSelectorCommand(ctx context.Context, data CommandWebSelectorData) ([]string, error)
	NotifyCommand(ctx context.Context, notificationOptions WaveNotificationOptions) error
	FocusWindowCommand(ctx context.Context, windowId string) error
	ElectronEncryptCommand(ctx context.Context, data CommandElectronEncryptData) (*CommandElectronEncryptRtnData, error)
	ElectronDecryptCommand(ctx context.Context, data CommandElectronDecryptData) (*CommandElectronDecryptRtnData, error)
	NetworkOnlineCommand(ctx context.Context) (bool, error)
	ElectronSystemBellCommand(ctx context.Context) error

	// secrets
	GetSecretsCommand(ctx context.Context, names []string) (map[string]string, error)
	GetSecretsNamesCommand(ctx context.Context) ([]string, error)
	SetSecretsCommand(ctx context.Context, secrets map[string]*string) error
	GetSecretsLinuxStorageBackendCommand(ctx context.Context) (string, error)

	// cc-switch integration: read-only list of cc-switch's Claude providers (vendors), for per-block vendor isolation
	CcSwitchListClaudeVendorsCommand(ctx context.Context) (*ccswitch.VendorList, error)
	// cc-switch integration: read-only list of cc-switch's Codex providers (vendors), for per-block vendor isolation
	CcSwitchListCodexVendorsCommand(ctx context.Context) (*ccswitch.VendorList, error)
	// cc-switch integration: read-only list of cc-switch's OpenCode providers (vendors), for per-block vendor isolation
	CcSwitchListOpenCodeVendorsCommand(ctx context.Context) (*ccswitch.VendorList, error)
	// cc-switch integration: read-only list of cc-switch's Pi providers (vendors), for per-block vendor isolation
	CcSwitchListPiVendorsCommand(ctx context.Context) (*ccswitch.VendorList, error)
	CcSwitchListWaveAIVendorsCommand(ctx context.Context) (*ccswitch.WaveAIVendorList, error)

	WorkspaceListCommand(ctx context.Context) ([]WorkspaceInfoData, error)
	GetUpdateChannelCommand(ctx context.Context) (string, error)

	// terminal
	VDomCreateContextCommand(ctx context.Context, data vdom.VDomCreateContext) (*waveobj.ORef, error)
	VDomAsyncInitiationCommand(ctx context.Context, data vdom.VDomAsyncInitiationRequest) error

	// ai
	AiSendMessageCommand(ctx context.Context, data AiMessageData) error
	WaveAIEnableTelemetryCommand(ctx context.Context) error
	GetWaveAIChatCommand(ctx context.Context, data CommandGetWaveAIChatData) (*uctypes.UIChat, error)
	GetWaveAIRateLimitCommand(ctx context.Context) (*uctypes.RateLimitInfo, error)
	WaveAIToolApproveCommand(ctx context.Context, data CommandWaveAIToolApproveData) error
	WaveAIAddContextCommand(ctx context.Context, data CommandWaveAIAddContextData) error
	WaveAIGetToolDiffCommand(ctx context.Context, data CommandWaveAIGetToolDiffData) (*CommandWaveAIGetToolDiffRtnData, error)

	// screenshot
	CaptureBlockScreenshotCommand(ctx context.Context, data CommandCaptureBlockScreenshotData) (string, error)
	CaptureTabScreenshotCommand(ctx context.Context, data CommandCaptureTabScreenshotData) (string, error)

	// agent catalog (single source of truth for agent profiles + models)
	AgentProfileListCommand(ctx context.Context) ([]agentcatalog.ProfileInfo, error)

	// scheduled tasks
	ScheduledTaskListCommand(ctx context.Context) ([]wconfig.ScheduledTaskType, error)
	ScheduledTaskGetCommand(ctx context.Context, taskId string) (*wconfig.ScheduledTaskType, error)
	ScheduledTaskCreateCommand(ctx context.Context, data wconfig.ScheduledTaskType) (wconfig.ScheduledTaskType, error)
	ScheduledTaskUpdateCommand(ctx context.Context, data wconfig.ScheduledTaskType) error
	ScheduledTaskDeleteCommand(ctx context.Context, taskId string) error
	ScheduledTaskRunNowCommand(ctx context.Context, taskId string) error
	ScheduledTaskHistoryCommand(ctx context.Context, taskId string) ([]wconfig.ScheduledTaskRunRecord, error)
	// ScheduledTaskRunLogCommand reads the persisted .log or .jsonl log file for
	// a scheduled task run (restricted to <SnorkelingHome>/{scheduledtask-runs,agent-runs}).
	ScheduledTaskRunLogCommand(ctx context.Context, req ScheduledTaskRunLogRequest) (*ScheduledTaskRunLogResult, error)
	// ScheduledTaskRunCommand runs a task now and blocks until it finishes,
	// returning the run outcome (status, exit code, duration, log path). It is
	// the synchronous twin of RunNow (fire-and-forget); used by
	// `wsh scheduledtask run` and the MCP run tool. Unknown id -> E_NOT_FOUND.
	ScheduledTaskRunCommand(ctx context.Context, taskId string) (*ScheduledTaskRunResult, error)

	// block focus
	SetBlockFocusCommand(ctx context.Context, blockId string) error
	GetFocusedBlockDataCommand(ctx context.Context) (*FocusedBlockData, error)

	// rtinfo
	GetRTInfoCommand(ctx context.Context, data CommandGetRTInfoData) (*waveobj.ObjRTInfo, error)
	SetRTInfoCommand(ctx context.Context, data CommandSetRTInfoData) error

	// terminal
	TermGetScrollbackLinesCommand(ctx context.Context, data CommandTermGetScrollbackLinesData) (*CommandTermGetScrollbackLinesRtnData, error)

	// file
	WshRpcFileInterface
	WaveFileReadStreamCommand(ctx context.Context, data CommandWaveFileReadStreamData) (*WaveFileInfo, error)

	// builder
	WshRpcBuilderInterface

	// proc
	VDomRenderCommand(ctx context.Context, data vdom.VDomFrontendUpdate) chan RespOrErrorUnion[*vdom.VDomBackendUpdate]
	VDomUrlRequestCommand(ctx context.Context, data VDomUrlRequestData) chan RespOrErrorUnion[VDomUrlRequestResponse]

	// streams
	StreamDataCommand(ctx context.Context, data CommandStreamData) error
	StreamDataAckCommand(ctx context.Context, data CommandStreamAckData) error

	// jobs
	AuthenticateToJobManagerCommand(ctx context.Context, data CommandAuthenticateToJobData) error
	StartJobCommand(ctx context.Context, data CommandStartJobData) (*CommandStartJobRtnData, error)
	JobPrepareConnectCommand(ctx context.Context, data CommandJobPrepareConnectData) (*CommandJobConnectRtnData, error)
	JobStartStreamCommand(ctx context.Context, data CommandJobStartStreamData) error
	JobInputCommand(ctx context.Context, data CommandJobInputData) error
	JobCmdExitedCommand(ctx context.Context, data CommandJobCmdExitedData) error // this is sent FROM the job manager => main server

	// job controller
	JobControllerDeleteJobCommand(ctx context.Context, jobId string) error
	JobControllerListCommand(ctx context.Context) ([]*waveobj.Job, error)
	JobControllerStartJobCommand(ctx context.Context, data CommandJobControllerStartJobData) (string, error)
	JobControllerExitJobCommand(ctx context.Context, jobId string) error
	JobControllerDisconnectJobCommand(ctx context.Context, jobId string) error
	JobControllerReconnectJobCommand(ctx context.Context, jobId string) error
	JobControllerReconnectJobsForConnCommand(ctx context.Context, connName string) error
	JobControllerConnectedJobsCommand(ctx context.Context) ([]string, error)
	JobControllerAttachJobCommand(ctx context.Context, data CommandJobControllerAttachJobData) error
	JobControllerDetachJobCommand(ctx context.Context, jobId string) error
	JobControllerGetAllJobManagerStatusCommand(ctx context.Context) ([]*JobManagerStatusUpdate, error)
	BlockJobStatusCommand(ctx context.Context, blockId string) (*BlockJobStatusData, error)
}

// for frontend
// CommonTextSyncPendingResult carries the items the remote has not confirmed yet.
type CommonTextSyncPendingResult struct {
	// Pending is the derived state per item; kept parallel to Ids so a caller can show a title
	// without a second query.
	Pending []wconfig.CommonTextItemType `json:"pending"`
}

// CommonTextSyncMarkSyncedData is the per-item push outcome, so the receiver can record
// syncedrev / syncedupdatedat exactly like the in-app engine does.
type CommonTextSyncMarkSyncedData struct {
	Results []syncproto.PushItemResult `json:"results"`
}

type WshServerCommandMeta struct {
	CommandType string `json:"commandtype"`
}

type RpcOpts struct {
	Timeout    int64  `json:"timeout,omitempty"`
	NoResponse bool   `json:"noresponse,omitempty"`
	Route      string `json:"route,omitempty"`

	StreamCancelFn func(context.Context) error `json:"-"` // this is an *output* parameter, set by the handler
}

type RpcContext struct {
	SockName  string `json:"sockname,omitempty"`  // the domain socket name
	RouteId   string `json:"routeid"`             // the routeid from the jwt
	ProcRoute bool   `json:"procroute,omitempty"` // use a random procid for route
	BlockId   string `json:"blockid,omitempty"`   // blockid for this rpc
	Conn      string `json:"conn,omitempty"`      // the conn name
	IsRouter  bool   `json:"isrouter,omitempty"`  // if this is for a sub-router
	// External agent access (design §10.5.3). Empty Scope = in-app token.
	AgentName string   `json:"agentname,omitempty"`
	Scope     []string `json:"scope,omitempty"`
}

func (rc RpcContext) GenerateRouteId() string {
	if rc.RouteId != "" {
		return rc.RouteId
	}
	return "proc:" + uuid.New().String()
}

// AgentStatusHistoryData 是 agentstatushistory 的返回体。
// 为什么是命名结构而不是裸 map[string][]Segment：tsgen 的 GenerateTSType 对「map 的值是
// slice」不会继续展开（先剥 map 就停在 slice 上），裸 map 返回值会让 AgentStatusSegment
// 永远进不了 frontend/types/gotypes.d.ts，而生成的 wshclientapi.ts 已经引用了这个名字。
type AgentStatusHistoryData struct {
	History map[string][]agentstatus.AgentStatusSegment `json:"history"`
}

type CommandAuthenticateRtnData struct {
	RouteId string `json:"routeid"`
	// external agent scopes proved by the token (empty = app-level)
	Scopes    []string `json:"scopes,omitempty"`
	AgentName string   `json:"agentname,omitempty"`
	TokenId   string   `json:"tokenid,omitempty"` // jti, for audit + revocation

	// these fields are only set when doing a token swap
	Env            map[string]string `json:"env,omitempty"`
	InitScriptText string            `json:"initscripttext,omitempty"`
	RpcContext     *RpcContext       `json:"rpccontext,omitempty"`
}

type CommandAuthenticateTokenData struct {
	Token string `json:"token"`
}

type CommandDisposeData struct {
	RouteId string `json:"routeid"`
	// auth token travels in the packet directly
}

type CommandMessageData struct {
	Message string `json:"message"`
}

type CommandGetMetaData struct {
	ORef waveobj.ORef `json:"oref"`
}

type CommandSetMetaData struct {
	ORef waveobj.ORef        `json:"oref"`
	Meta waveobj.MetaMapType `json:"meta"`
}

type CommandResolveIdsData struct {
	BlockId string   `json:"blockid"`
	Ids     []string `json:"ids"`
}

type CommandResolveIdsRtnData struct {
	ResolvedIds map[string]waveobj.ORef `json:"resolvedids"`
}

type CommandCreateBlockData struct {
	TabId         string               `json:"tabid"`
	BlockDef      *waveobj.BlockDef    `json:"blockdef"`
	RtOpts        *waveobj.RuntimeOpts `json:"rtopts,omitempty"`
	Magnified     bool                 `json:"magnified,omitempty"`
	Ephemeral     bool                 `json:"ephemeral,omitempty"`
	Focused       bool                 `json:"focused,omitempty"`
	TargetBlockId string               `json:"targetblockid,omitempty"`
	TargetAction  string               `json:"targetaction,omitempty"` // "replace", "splitright", "splitdown", "splitleft", "splitup", "join"
}

type CommandCreateSubBlockData struct {
	ParentBlockId string            `json:"parentblockid"`
	BlockDef      *waveobj.BlockDef `json:"blockdef"`
}

type CommandControllerResyncData struct {
	ForceRestart bool                 `json:"forcerestart,omitempty"`
	TabId        string               `json:"tabid"`
	BlockId      string               `json:"blockid"`
	RtOpts       *waveobj.RuntimeOpts `json:"rtopts,omitempty"`
}

type CommandControllerAppendOutputData struct {
	BlockId string `json:"blockid"`
	Data64  string `json:"data64"`
}

type CommandBlockInputData struct {
	BlockId     string            `json:"blockid"`
	InputData64 string            `json:"inputdata64,omitempty"`
	SigName     string            `json:"signame,omitempty"`
	TermSize    *waveobj.TermSize `json:"termsize,omitempty"`
}

type CommandJobInputData struct {
	JobId          string            `json:"jobid"`
	InputSessionId string            `json:"inputsessionid,omitempty"`
	SeqNum         int               `json:"seqnum,omitempty"`
	InputData64    string            `json:"inputdata64,omitempty"`
	SigName        string            `json:"signame,omitempty"`
	TermSize       *waveobj.TermSize `json:"termsize,omitempty"`
}

type CommandWaitForRouteData struct {
	RouteId string `json:"routeid"`
	WaitMs  int    `json:"waitms"`
}

type CommandDeleteBlockData struct {
	BlockId string `json:"blockid"`
}

type CommandEventReadHistoryData struct {
	Event    string `json:"event"`
	Scope    string `json:"scope"`
	MaxItems int    `json:"maxitems"`
}

type CpuDataRequest struct {
	Id    string `json:"id"`
	Count int    `json:"count"`
}

type CpuDataType struct {
	Time  int64   `json:"time"`
	Value float64 `json:"value"`
}

type CommandFileRestoreBackupData struct {
	BackupFilePath    string `json:"backupfilepath"`
	RestoreToFileName string `json:"restoretofilename"`
}

type CommandGetTempDirData struct {
	FileName string `json:"filename,omitempty"`
}

type CommandWriteTempFileData struct {
	FileName string `json:"filename"`
	Data64   string `json:"data64"`
}

// CommandWriteClipboardFilesData is the in-app request to put real files (not
// path text) on the Windows system clipboard. Paths must be existing local
// files/directories; remote URIs and shell expansion are rejected by the
// fileclipboard package.
type CommandWriteClipboardFilesData struct {
	Paths []string `json:"paths"`
}

type ConnRequest struct {
	Host       string               `json:"host"`
	Keywords   wconfig.ConnKeywords `json:"keywords,omitempty"`
	LogBlockId string               `json:"logblockid,omitempty"`
}

type RemoteInfo struct {
	ClientArch    string `json:"clientarch"`
	ClientOs      string `json:"clientos"`
	ClientVersion string `json:"clientversion"`
	Shell         string `json:"shell"`
	HomeDir       string `json:"homedir"`
}

const (
	TimeSeries_Cpu = "cpu"
)

type TimeSeriesData struct {
	Ts     int64              `json:"ts"`
	Values map[string]float64 `json:"values"`
}

type MetaSettingsType struct {
	waveobj.MetaMapType
}

func (m *MetaSettingsType) UnmarshalJSON(data []byte) error {
	var metaMap waveobj.MetaMapType
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	if err := decoder.Decode(&metaMap); err != nil {
		return err
	}
	*m = MetaSettingsType{MetaMapType: metaMap}
	return nil
}

func (m MetaSettingsType) MarshalJSON() ([]byte, error) {
	return json.Marshal(m.MetaMapType)
}

type ConnConfigRequest struct {
	Host        string              `json:"host"`
	MetaMapType waveobj.MetaMapType `json:"metamaptype"`
}

// ConnectionSource records where a connection name came from. The Connect-to list merges several
// sources and used to flatten them into []string, which threw the provenance away — a user could
// not tell an entry they typed into settings.json from one their ~/.ssh/config owns (deleting the
// former works, deleting the latter just brings it back).
type ConnectionSource string

const (
	// ConnSourceSshConfig: the name appears in ~/.ssh/config or /etc/ssh/config.
	ConnSourceSshConfig ConnectionSource = "sshconfig"
	// ConnSourceSettings: the name is configured in settings.json (connections.<name>).
	ConnSourceSettings ConnectionSource = "settings"
	// ConnSourceHistory: no current config, but this machine connected to it before.
	ConnSourceHistory ConnectionSource = "history"
)

// ConnectionDetailItem is one row of the Connect-to list with its provenance.
type ConnectionDetailItem struct {
	Name string `json:"name"`
	// Sources is ordered by precedence (settings > sshconfig > history) so a consumer can show the
	// first entry when it only has room for one badge.
	Sources []ConnectionSource `json:"sources"`
	// Connected / HasConnected mirror ConnStatus so the caller does not need a second RPC.
	Connected    bool `json:"connected"`
	HasConnected bool `json:"hasconnected"`
}

type ConnStatus struct {
	Status                        string `json:"status"`
	ConnHealthStatus              string `json:"connhealthstatus,omitempty"`
	WshEnabled                    bool   `json:"wshenabled"`
	Connection                    string `json:"connection"`
	Connected                     bool   `json:"connected"`
	HasConnected                  bool   `json:"hasconnected"` // true if it has *ever* connected successfully
	ActiveConnNum                 int    `json:"activeconnnum"`
	Error                         string `json:"error,omitempty"`
	WshError                      string `json:"wsherror,omitempty"`
	NoWshReason                   string `json:"nowshreason,omitempty"`
	WshErrorCode                  string `json:"wsherrorcode,omitempty"`
	WshInstallStatus              string `json:"wshinstallstatus,omitempty"`
	WshInstallMsg                 string `json:"wshinstallmsg,omitempty"`
	WshVersion                    string `json:"wshversion,omitempty"`
	LastActivityBeforeStalledTime int64  `json:"lastactivitybeforestalledtime,omitempty"`
	KeepAliveSentTime             int64  `json:"keepalivesenttime,omitempty"`
}

type WebSelectorOpts struct {
	All   bool `json:"all,omitempty"`
	Inner bool `json:"inner,omitempty"`
}

type CommandWebSelectorData struct {
	WorkspaceId string           `json:"workspaceid"`
	BlockId     string           `json:"blockid"`
	TabId       string           `json:"tabid"`
	Selector    string           `json:"selector"`
	Opts        *WebSelectorOpts `json:"opts,omitempty"`
}

type BlockInfoData struct {
	BlockId     string          `json:"blockid"`
	TabId       string          `json:"tabid"`
	WorkspaceId string          `json:"workspaceid"`
	Block       *waveobj.Block  `json:"block"`
	Files       []*WaveFileInfo `json:"files"`
}

type WaveNotificationOptions struct {
	Title  string `json:"title,omitempty"`
	Body   string `json:"body,omitempty"`
	Silent bool   `json:"silent,omitempty"`

	// Agent toast — when AgentKind is set, the main process routes the call through the
	// agent-status OS-notify module (settings-driven suppression, focused-window check, click
	// → focus the originating block). Omit for plain notifications (updater / wsh notify).
	AgentKind     string `json:"agentkind,omitempty"`     // "done" | "blocked"
	AgentBlockId  string `json:"agentblockid,omitempty"`  // emit block; click focuses its tab
	AgentProvider string `json:"agentprovider,omitempty"` // claude/codex/... for the body label
}

type VDomUrlRequestData struct {
	Method  string            `json:"method"`
	URL     string            `json:"url"`
	Headers map[string]string `json:"headers"`
	Body    []byte            `json:"body,omitempty"`
}

type VDomUrlRequestResponse struct {
	StatusCode int               `json:"statuscode,omitempty"`
	Headers    map[string]string `json:"headers,omitempty"`
	Body       []byte            `json:"body,omitempty"`
}

type WaveInfoData struct {
	Version   string `json:"version"`
	ClientId  string `json:"clientid"`
	BuildTime string `json:"buildtime"`
	ConfigDir string `json:"configdir"`
	DataDir   string `json:"datadir"`
}

type WorkspaceInfoData struct {
	WindowId      string             `json:"windowid"`
	WorkspaceData *waveobj.Workspace `json:"workspacedata"`
}

type BlocksListRequest struct {
	WindowId    string `json:"windowid,omitempty"`
	WorkspaceId string `json:"workspaceid,omitempty"`
}

type BlocksListEntry struct {
	WindowId    string              `json:"windowid"`
	WorkspaceId string              `json:"workspaceid"`
	TabId       string              `json:"tabid"`
	BlockId     string              `json:"blockid"`
	Meta        waveobj.MetaMapType `json:"meta"`
}

// ---- Agent Control Surface: live session DTOs ----

const AgentControlVersion = 1

type SessionLiveRequest struct {
	IncludeIdle bool     `json:"includeidle,omitempty"`
	MaxRows     int      `json:"maxrows,omitempty"`
	BlockIds    []string `json:"blockids,omitempty"`
}

type SessionLiveIssue struct {
	State       string `json:"state"`
	PrevState   string `json:"prevstate,omitempty"`
	Phase       string `json:"phase,omitempty"`
	ToolName    string `json:"toolname,omitempty"`
	Message     string `json:"message,omitempty"`
	Reason      string `json:"reason,omitempty"`
	Source      string `json:"source,omitempty"`
	Confidence  string `json:"confidence,omitempty"`
	ActiveSince int64  `json:"activesince,omitempty"`
	UpdatedAt   int64  `json:"updatedat,omitempty"`
	ExpiresAt   int64  `json:"expiresat,omitempty"`
	Seq         int64  `json:"seq,omitempty"`
	Freshness   string `json:"freshness"`
}

type SessionLiveChat struct {
	State           string   `json:"state"`
	Provisional     bool     `json:"provisional,omitempty"`
	IsStreaming     bool     `json:"isstreaming,omitempty"`
	ModelProvider   string   `json:"modelprovider,omitempty"`
	ModelId         string   `json:"modelid,omitempty"`
	ThinkingLevel   string   `json:"thinkinglevel,omitempty"`
	ContextUsagePct *float64 `json:"contextusagepct,omitempty"`
	MessageCount    int      `json:"messagecount,omitempty"`
	LastUsedAt      int64    `json:"lastusedat,omitempty"`
}

// AgentPropValue is the wire form of aisessions.PropertyCell. It is duplicated
// here (instead of importing pkg/aisessions) because pkg/aisessions already
// imports wshrpc; importing it back would create a cycle.
type AgentPropValue struct {
	Type      string `json:"type,omitempty"`
	Value     any    `json:"value,omitempty"`
	Source    string `json:"source,omitempty"`
	UpdatedAt int64  `json:"updatedat,omitempty"`
}

type SessionLiveCard struct {
	Note  string                    `json:"note,omitempty"`
	Tags  []string                  `json:"tags,omitempty"`
	Props map[string]AgentPropValue `json:"props,omitempty"`
	Hash  string                    `json:"hash,omitempty"`
}

type SessionLiveRecord struct {
	BlockId     string            `json:"blockid"`
	TabId       string            `json:"tabid,omitempty"`
	WindowId    string            `json:"windowid,omitempty"`
	View        string            `json:"view"`
	Conn        string            `json:"conn,omitempty"`
	Provider    string            `json:"provider,omitempty"`
	SessionId   string            `json:"sessionid,omitempty"`
	SessionKey  string            `json:"sessionkey,omitempty"`
	Title       string            `json:"title,omitempty"`
	TitleSource string            `json:"titlesource,omitempty"`
	ProjectPath string            `json:"projectpath,omitempty"`
	Issue       *SessionLiveIssue `json:"issue"`
	Chat        *SessionLiveChat  `json:"chat"`
	Card        *SessionLiveCard  `json:"card"`
	Warnings    []string          `json:"warnings,omitempty"`
	// RunId is set when this session is owned by a headless agentrun run
	// (Pack 3); empty for plain GUI chats.
	RunId string `json:"runid,omitempty"`
	// CreatedAt/UpdatedAt are the index row's ai_sessions.created_at/
	// updated_at instants (epoch milliseconds) rendered as ISO 8601 with
	// timezone (N56-1218, INBOX #17+#20): `session list/get --json` consumers
	// get a sortable, human-readable timestamp without a sqlite join. The
	// epoch-millisecond values stay authoritative in the index DB, and the
	// existing epoch fields (issue.updatedat, chat.lastusedat, ...) are
	// unchanged. Empty when the underlying instant is unknown.
	CreatedAt string `json:"createdAt,omitempty"`
	UpdatedAt string `json:"updatedAt,omitempty"`
}

type SessionLiveResult struct {
	Version     int                 `json:"version"`
	GeneratedAt int64               `json:"generatedat"`
	Partial     bool                `json:"partial,omitempty"`
	Records     []SessionLiveRecord `json:"records"`
	Warnings    []string            `json:"warnings,omitempty"`
}

type SessionGetRequest struct {
	Identifier  string `json:"identifier"`
	BlockId     string `json:"blockid,omitempty"`
	IncludeIdle bool   `json:"includeidle,omitempty"`
}

type SessionListRequest struct {
	Source  string `json:"source,omitempty"`
	Query   string `json:"query,omitempty"`
	Tag     string `json:"tag,omitempty"`
	Project string `json:"project,omitempty"`
	Marked  string `json:"marked,omitempty"`
	Limit   int    `json:"limit,omitempty"`
}

type SessionListResult struct {
	Version     int                 `json:"version"`
	GeneratedAt int64               `json:"generatedat"`
	Partial     bool                `json:"partial,omitempty"`
	Records     []SessionLiveRecord `json:"records"`
	Warnings    []string            `json:"warnings,omitempty"`
}

// ---- Agent Control Surface: progressive session reading DTOs ----
// Four layers over one session (design: .trellis/tasks/11-18-aisessions-turn-reading):
// info (size probe) -> users (paged prompts) -> turns (paged turn summaries) ->
// turn (one turn's original messages). All single-session point reads on the
// message index; nothing here loads a whole session.

// SessionInfoRequest probes one session's size before reading it.
type SessionInfoRequest struct {
	Identifier string `json:"identifier"`
	// Refresh re-parses this one session's messages when the message index is
	// stale (single-file, no directory scan) before probing.
	Refresh bool `json:"refresh,omitempty"`
}

// SessionUsersRequest reads one page of user prompts.
type SessionUsersRequest struct {
	Identifier string `json:"identifier"`
	// Limit defaults to 20, max 100.
	Limit int `json:"limit,omitempty"`
	// BeforeSeq pages older prompts (seq < BeforeSeq); 0 starts from the newest.
	BeforeSeq int  `json:"beforeSeq,omitempty"`
	Refresh   bool `json:"refresh,omitempty"`
}

// SessionTurnsRequest reads one page of turn summaries. Limit must be passed
// explicitly and be within 1-10: the stateless gate that guarantees a page can
// never pull the whole session.
type SessionTurnsRequest struct {
	Identifier string `json:"identifier"`
	Limit      int    `json:"limit"`
	// BeforeTurn pages older turns (turn < BeforeTurn); 0 starts from the newest.
	BeforeTurn int  `json:"beforeTurn,omitempty"`
	Refresh    bool `json:"refresh,omitempty"`
}

// SessionTurnRequest reads one turn's original messages under a chars budget.
// Chars must be passed explicitly and be within 1-8000.
type SessionTurnRequest struct {
	Identifier string `json:"identifier"`
	Turn       int    `json:"turn"`
	Chars      int    `json:"chars"`
	Refresh    bool   `json:"refresh,omitempty"`
}

// SessionInfoResult is the size probe: counts/bytes/verdict/stale, no content.
type SessionInfoResult struct {
	SessionKey       string `json:"sessionKey"`
	MessageCount     int    `json:"messageCount"`
	UserMessageCount int    `json:"userMessageCount"`
	Bytes            int64  `json:"bytes"`
	LastMessageAt    int64  `json:"lastMessageAt,omitempty"`
	Verdict          string `json:"verdict"`
	Stale            bool   `json:"stale,omitempty"`
}

// SessionUserEntry is one user prompt on a SessionUsersResult page.
type SessionUserEntry struct {
	Seq       int    `json:"seq"`
	At        int64  `json:"at,omitempty"`
	Text      string `json:"text"`
	Truncated bool   `json:"truncated,omitempty"`
}

// SessionUsersResult is one page of user prompts (oldest -> newest inside the
// page; pages walk backwards via NextBeforeSeq).
type SessionUsersResult struct {
	Rows          []SessionUserEntry `json:"rows"`
	NextBeforeSeq int                `json:"nextBeforeSeq,omitempty"`
	HasMore       bool               `json:"hasMore"`
	Stale         bool               `json:"stale,omitempty"`
}

// SessionTurnEntry is one turn summary on a SessionTurnsResult page.
type SessionTurnEntry struct {
	Turn      int    `json:"turn"`
	Seq       int    `json:"seq"`
	At        int64  `json:"at,omitempty"`
	Text      string `json:"text"`
	Truncated bool   `json:"truncated,omitempty"`
	ToolCount int    `json:"toolCount"`
	Chars     int    `json:"chars"`
	Ms        int64  `json:"ms"`
}

// SessionTurnsResult is one page of turn summaries. Turn numbers start at 1 and
// never include the preface (rows before the first user message).
type SessionTurnsResult struct {
	Rows           []SessionTurnEntry `json:"rows"`
	NextBeforeTurn int                `json:"nextBeforeTurn,omitempty"`
	HasMore        bool               `json:"hasMore"`
	Stale          bool               `json:"stale,omitempty"`
}

// SessionTurnMessageEntry is one original message of a SessionTurnResult.
type SessionTurnMessageEntry struct {
	Seq       int    `json:"seq"`
	Role      string `json:"role"`
	At        int64  `json:"at,omitempty"`
	Text      string `json:"text"`
	Truncated bool   `json:"truncated,omitempty"`
}

// SessionTurnResult is one turn's original messages under the chars budget.
type SessionTurnResult struct {
	Turn       int                       `json:"turn"`
	Rows       []SessionTurnMessageEntry `json:"rows"`
	Truncated  bool                      `json:"truncated"`
	TotalChars int                       `json:"totalChars"`
	Stale      bool                      `json:"stale,omitempty"`
}

// SessionWaitRequest blocks until one session reaches a state
// (`wsh session wait`, MCP snorkeling_session_wait). It is the generic
// "wait for a state" primitive of the control surface (the roundtrip package
// uses the same collector internally for send --wait-reply).
type SessionWaitRequest struct {
	Identifier string `json:"identifier"` // session key / session id / block id / "this"
	BlockId    string `json:"blockid,omitempty"`
	// Until is Required: idle | done | blocked | working. "done" is the same
	// agentstate as idle (agentstatus normalizes done -> idle).
	Until string `json:"until"`
	// TimeoutMs bounds the wait (default 60000, cap 1800000). A timeout is not
	// an error: matched=false comes back and the CLI exits 3.
	TimeoutMs int `json:"timeoutms,omitempty"`
	// PollMs is the poll interval (default 250, clamped to [100,2000]).
	PollMs int `json:"pollms,omitempty"`
}

// SessionWaitResult reports the state that was hit (matched=true) or the last
// observed state on timeout (matched=false).
type SessionWaitResult struct {
	Version    int      `json:"version"`
	Matched    bool     `json:"matched"`
	State      string   `json:"state"` // state observed when matched / at timeout
	Until      string   `json:"until"`
	Outcome    string   `json:"outcome,omitempty"` // done | matched | timed-out | cancelled
	Reason     string   `json:"reason,omitempty"`
	SessionKey string   `json:"sessionkey,omitempty"`
	SessionId  string   `json:"sessionid,omitempty"`
	BlockId    string   `json:"blockid,omitempty"`
	WaitedMs   int      `json:"waitedms"`
	Polls      int      `json:"polls"`
	Warnings   []string `json:"warnings,omitempty"`
}

type SessionTailRequest struct {
	Identifier string `json:"identifier"`
	Limit      int    `json:"limit,omitempty"`
	MaxBytes   int64  `json:"maxBytes,omitempty"`
}

type SessionTailRow struct {
	Role      string `json:"role"`
	Text      string `json:"text"`
	At        string `json:"at,omitempty"`
	Truncated bool   `json:"truncated,omitempty"`
}

type SessionTailResult struct {
	SessionKey   string           `json:"sessionKey"`
	FilePath     string           `json:"filePath"`
	FileBytes    int64            `json:"fileBytes"`
	ScannedBytes int64            `json:"scannedBytes"`
	Truncated    bool             `json:"truncated,omitempty"`
	Rows         []SessionTailRow `json:"rows"`
}

// ---- Session watch P0: process-level event subscription registry (N-1210) ----

// SessionWatchEvent is one subscription event. EventId is globally monotonic
// within the app lifetime (consumer-side dedupe key); at-least-once delivery
// means consumers must tolerate repeats, never gaps without a gap event.
type SessionWatchEvent struct {
	EventId int64  `json:"eventid"`
	Kind    string `json:"kind"` // state | block-closed | session-created | gap
	// SessionKey / SessionId / BlockId identify the observed session. Any of
	// the three may match a watch's --session selector.
	SessionKey string `json:"sessionkey,omitempty"`
	SessionId  string `json:"sessionid,omitempty"`
	BlockId    string `json:"blockid,omitempty"`
	Provider   string `json:"provider,omitempty"`
	Title      string `json:"title,omitempty"`
	// From / To are the state transition edges (state events only).
	From string `json:"from,omitempty"`
	To   string `json:"to,omitempty"`
	// OccurredAtMs is when the underlying report landed (unix ms).
	OccurredAtMs int64 `json:"occurredatms"`
}

// SessionWatchRequest registers a subscription (wsh session watch). The
// registry is process-level and NOT persisted: a restart drops every watch
// and callers rebuild with an idempotent subscribe (patrol pattern).
type SessionWatchRequest struct {
	// Events defaults to ["state"]; kinds: state | block-closed | session-created.
	Events []string `json:"events,omitempty"`
	// SessionIds selects sessions by key / id / block id; empty = all.
	SessionIds []string `json:"sessionids,omitempty"`
	// OwnerBlockId anchors the subscription lifetime: closing that block
	// recycles the watch. "this" resolves at the RPC layer.
	OwnerBlockId string `json:"ownerblockid,omitempty"`
	// NotifyBlockId is where wake-ups go (defaults to the owner).
	NotifyBlockId string `json:"notifyblockid,omitempty"`
	// IncludeSelf delivers events produced by the notify block itself. Default
	// false: a patrol agent that subscribes to "all state" must not be woken by
	// its own working->idle edge (self-sustaining wake loop, N-1211).
	IncludeSelf bool `json:"includeself,omitempty"`
	// LeaseMs bounds the idle lifetime (default 30m, clamped to [1m, 7d]); a
	// successful delivery implicitly renews one default cycle.
	LeaseMs int `json:"leasems,omitempty"`
}

// SessionWatchResult reports the (idempotent) subscription outcome.
type SessionWatchResult struct {
	WatchId         string `json:"watchid"`
	Created         bool   `json:"created"` // false = idempotent re-subscribe
	LeaseDeadlineMs int64  `json:"leasedeadlinems"`
	LastSeq         int64  `json:"lastseq"`
}

// SessionWatchStats is the observable delivery bookkeeping (wsh session
// watch --list). Throttled counts queue pressure, not loss.
type SessionWatchStats struct {
	Delivered       int64 `json:"delivered"`
	Coalesced       int64 `json:"coalesced"`
	Dropped         int64 `json:"dropped"`
	NotifyFailures  int64 `json:"notifyfailures"`
	Throttled       bool  `json:"throttled,omitempty"`
	LastDeliveredAt int64 `json:"lastdeliveredat,omitempty"`
	// LastEid is the highest event id delivered so far (0 = nothing delivered yet).
	// Lets a watchdog reconcile which wake-up actually landed (INBOX 2026-12-11 #17).
	LastEid   int64  `json:"lasteid,omitempty"`
	LastError string `json:"lasterror,omitempty"`
}

// SessionWatchInfo is one --list row.
type SessionWatchInfo struct {
	WatchId         string            `json:"watchid"`
	OwnerBlockId    string            `json:"ownerblockid"`
	NotifyBlockId   string            `json:"notifyblockid"`
	Events          []string          `json:"events"`
	State           string            `json:"state"`
	LeaseDeadlineMs int64             `json:"leasedeadlinems"`
	LeaseRemainMs   int64             `json:"leaseremainms"`
	Stats           SessionWatchStats `json:"stats"`
}

// SessionWatchListRequest lists watches (all when OwnerBlockId is empty).
type SessionWatchListRequest struct {
	OwnerBlockId string `json:"ownerblockid,omitempty"`
}

type SessionWatchListResult struct {
	Watches []SessionWatchInfo `json:"watches"`
}

// SessionWatchCancelRequest cancels one watch or every watch of an owner.
// Cancel is idempotent: an unknown or already-terminal id returns
// already-cancelled, never an error.
type SessionWatchCancelRequest struct {
	WatchId      string `json:"watchid,omitempty"`
	All          bool   `json:"all,omitempty"`
	OwnerBlockId string `json:"ownerblockid,omitempty"`
}

type SessionWatchCancelResult struct {
	Cancelled bool   `json:"cancelled"`
	Reason    string `json:"reason,omitempty"` // not-found | already-cancelled
	Count     int    `json:"count,omitempty"`  // --cancel-all count
	State     string `json:"state,omitempty"`
}

// SessionWatchRenewRequest explicitly extends a lease (keep-alive without
// waiting for events).
type SessionWatchRenewRequest struct {
	WatchId string `json:"watchid"`
	LeaseMs int    `json:"leasems,omitempty"`
}

type SessionWatchRenewResult struct {
	Renewed         bool   `json:"renewed"`
	LeaseDeadlineMs int64  `json:"leasedeadlinems,omitempty"`
	Reason          string `json:"reason,omitempty"`
}

// ---- Agent Control Surface: session card DTOs ----

// AgentCardGetRequest identifies the session whose card should be read. `this`
// resolves from BlockId (WAVETERM_BLOCKID in a block).
type AgentCardGetRequest struct {
	Identifier string `json:"identifier"`
	BlockId    string `json:"blockid,omitempty"`
}

// AgentCardResult is the read side of a session card. Hash is the value the
// caller must echo back as ExpectedHash to prove it saw the current state.
type AgentCardResult struct {
	Version     int              `json:"version"`
	SessionKey  string           `json:"sessionkey"`
	SessionId   string           `json:"sessionid"`
	Provider    string           `json:"provider"`
	Summary     *SessionLiveCard `json:"summary"`
	Title       string           `json:"title"`
	TitleSource string           `json:"titlesource"`
	// Persona is intentionally always nil in v1: avatar/persona live only in
	// frontend localStorage (design §15 D3), so the backend cannot read or write them.
	Persona   *any   `json:"persona"`
	Hash      string `json:"hash"`
	UpdatedAt int64  `json:"updatedat"`
	// Schema lists the property definitions visible to this session, already
	// filtered by scope ("" = global, "agent:<source>" = this agent). External
	// callers use it to learn which properties exist and where they apply.
	Schema []wconfig.AgentPropertyDefType `json:"schema,omitempty"`
}

// AgentCardTagPatch mirrors agentdata.TagPatch without importing it: agentdata
// transitively imports wshrpc, so referencing its types here would be a cycle.
type AgentCardTagPatch struct {
	Set    []string `json:"set,omitempty"`
	Add    []string `json:"add,omitempty"`
	Remove []string `json:"remove,omitempty"`
	// HasSet distinguishes "set to empty" (clear) from "not provided".
	HasSet bool `json:"hasset,omitempty"`
}

// AgentCardPropPatch mirrors agentdata.PropPatch.
type AgentCardPropPatch struct {
	Type  string `json:"type"`
	Value any    `json:"value"`
	Name  string `json:"name,omitempty"`
	// Scope is "session" (default/empty), "agent" or "all". agent/all also
	// upsert the property definition into agent:propertyschema.
	Scope string `json:"scope,omitempty"`
	// AddOptions appends option values to the property definition
	// (select/multi_select/status only). Requires scope agent or all, because
	// the appended options live in agent:propertyschema.
	AddOptions []string `json:"addoptions,omitempty"`
}

// AgentCardChangeReport mirrors agentdata.ChangeReport.
type AgentCardChangeReport struct {
	Field  string `json:"field"`
	Before any    `json:"before"`
	After  any    `json:"after"`
}

// AgentCardSetResult is the flattened agentdata.Report the CLI renders.
type AgentCardSetResult struct {
	DryRun    bool                    `json:"dryrun"`
	Changed   bool                    `json:"changed"`
	Target    string                  `json:"target,omitempty"`
	Changes   []AgentCardChangeReport `json:"changes,omitempty"`
	Messages  []string                `json:"messages,omitempty"`
	Skipped   []string                `json:"skipped,omitempty"`
	BackupIds []string                `json:"backupids,omitempty"`
}

// AgentCardSetRequest is the write side. Exactly one patch operation is built
// from these fields, so note/tags/title/props applied together are atomic.
type AgentCardSetRequest struct {
	Identifier        string                        `json:"identifier"`
	BlockId           string                        `json:"blockid,omitempty"`
	Note              *string                       `json:"note,omitempty"`
	Tags              *AgentCardTagPatch            `json:"tags,omitempty"`
	Title             *string                       `json:"title,omitempty"`
	Props             map[string]AgentCardPropPatch `json:"props,omitempty"`
	Force             bool                          `json:"force,omitempty"`
	ExpectedHash      string                        `json:"expectedhash,omitempty"`
	ExpectedUpdatedAt int64                         `json:"expectedupdatedat,omitempty"`
	DryRun            bool                          `json:"dryrun,omitempty"`
	Yes               bool                          `json:"yes,omitempty"`
}

// AgentCardBatchOperation is one session's card write inside a batch. It
// mirrors the per-flag fields of a single 'agent card set' call and carries its
// own expectedhash precondition, because the batch is all-or-nothing: a real
// apply requires a precondition on every operation, and any failure rejects
// the whole batch.
type AgentCardBatchOperation struct {
	Identifier        string                        `json:"identifier"`
	BlockId           string                        `json:"blockid,omitempty"`
	Note              *string                       `json:"note,omitempty"`
	Tags              *AgentCardTagPatch            `json:"tags,omitempty"`
	Title             *string                       `json:"title,omitempty"`
	Props             map[string]AgentCardPropPatch `json:"props,omitempty"`
	Force             bool                          `json:"force,omitempty"`
	ExpectedHash      string                        `json:"expectedhash,omitempty"`
	ExpectedUpdatedAt int64                         `json:"expectedupdatedat,omitempty"`
}

// AgentCardBatchSetRequest submits N session card writes as one agentdata
// patch: a single transaction with one backup and one audit entry, so a
// patrol loop replaces N serial RPCs (and their SQLite lock contention) with
// one call.
type AgentCardBatchSetRequest struct {
	Operations []AgentCardBatchOperation `json:"operations"`
	DryRun     bool                      `json:"dryrun,omitempty"`
	Yes        bool                      `json:"yes,omitempty"`
}

// AgentCardBatchOperationResult is the per-operation view of a batch report:
// Target is the resolved canonical session key.
type AgentCardBatchOperationResult struct {
	Index      int                     `json:"index"`
	Identifier string                  `json:"identifier,omitempty"`
	Target     string                  `json:"target,omitempty"`
	Changed    bool                    `json:"changed"`
	Changes    []AgentCardChangeReport `json:"changes,omitempty"`
	Messages   []string                `json:"messages,omitempty"`
	Skipped    []string                `json:"skipped,omitempty"`
}

// AgentCardBatchSetResult aggregates the per-operation results plus the
// batch-level backup ids (one patch = one backup per touched store).
type AgentCardBatchSetResult struct {
	DryRun     bool                            `json:"dryrun"`
	Changed    bool                            `json:"changed"`
	Operations []AgentCardBatchOperationResult `json:"operations"`
	BackupIds  []string                        `json:"backupids,omitempty"`
}

// ---- Agent Control Surface: session annotate DTOs ----

// SessionAnnotateRequest writes one machine annotation draft onto a session
// timeline node. Anchors are "tail" (the last anchorable message) or an exact
// message itemKey; a hallucinated key is refused with E_NOT_FOUND.
type SessionAnnotateRequest struct {
	Identifier string   `json:"identifier"`
	BlockId    string   `json:"blockid,omitempty"`
	Anchor     string   `json:"anchor"`
	Kind       string   `json:"kind,omitempty"`
	Title      string   `json:"title,omitempty"`
	Body       string   `json:"body,omitempty"`
	Tags       []string `json:"tags,omitempty"`
	// Status defaults to draft. accepted requires Force (a machine never claims
	// acceptance on its own).
	Status string `json:"status,omitempty"`
	Force  bool   `json:"force,omitempty"`
	// ExpectedHash is the card hash from a fresh `session get` / `agent card get`;
	// a real write (Yes) requires it and a mismatch is E_CONFLICT.
	ExpectedHash string `json:"expectedhash,omitempty"`
	// DryRun previews without writing; the effective mode is DryRun || !Yes.
	DryRun  bool   `json:"dryrun,omitempty"`
	Yes     bool   `json:"yes,omitempty"`
	AIModel string `json:"aimodel,omitempty"`
}

// SessionAnnotateRow is the wire form of the written (or would-be) annotation.
// It duplicates aisessions.AnnotationRow because aisessions imports wshrpc.
type SessionAnnotateRow struct {
	ID         int64    `json:"id"`
	AnchorKey  string   `json:"anchorKey"`
	Seq        int      `json:"seq"`
	Kind       string   `json:"kind"`
	Title      string   `json:"title"`
	Body       string   `json:"body"`
	Tags       []string `json:"tags"`
	Status     string   `json:"status"`
	Source     string   `json:"source"`
	AIModel    string   `json:"aiModel,omitempty"`
	AnchorHash string   `json:"anchorHash,omitempty"`
	UpdatedAt  int64    `json:"updatedAt"`
}

// SessionAnnotatePreview describes the resolved anchor and what a repeat
// write would replace (ReplacedID is 0 on a fresh create).
type SessionAnnotatePreview struct {
	AnchorKey         string `json:"anchorKey"`
	AnchorPreview     string `json:"anchorPreview,omitempty"`
	AnchorRole        string `json:"anchorRole,omitempty"`
	Seq               int    `json:"seq"`
	ReplacedID        int64  `json:"replacedId,omitempty"`
	ReplacedUpdatedAt int64  `json:"replacedUpdatedAt,omitempty"`
}

// SessionAnnotateResult reports the dry-run preview or the written row.
type SessionAnnotateResult struct {
	DryRun  bool                   `json:"dryRun"`
	Written bool                   `json:"written"`
	Created bool                   `json:"created"`
	Row     SessionAnnotateRow     `json:"row"`
	Preview SessionAnnotatePreview `json:"preview"`
}

// ---- Agent Control Surface: session emoji DTOs ----

// SessionEmojiMigrationEntry is one legacy localStorage value to migrate
// (design.md §2.4): written as source=user, only when the slot is empty, with
// the three preference counters recorded on first success (idempotent by
// construction — a repeat run sees the slot occupied and skips).
type SessionEmojiMigrationEntry struct {
	Identifier string `json:"identifier"`
	Emoji      string `json:"emoji"`
}

type SessionEmojiMigrateRequest struct {
	Entries []SessionEmojiMigrationEntry `json:"entries"`
}

type SessionEmojiMigrationResult struct {
	Identifier string `json:"identifier"`
	SessionKey string `json:"sessionKey"`
	Emoji      string `json:"emoji"`
}

type SessionEmojiMigrationSkip struct {
	Identifier string `json:"identifier"`
	Reason     string `json:"reason"`
}

type SessionEmojiMigrateResult struct {
	Migrated []SessionEmojiMigrationResult `json:"migrated,omitempty"`
	Skipped  []SessionEmojiMigrationSkip   `json:"skipped,omitempty"`
}

// SessionEmojiPropsListRequest is the no-arg read of every backend emoji
// prop (startup bootstrap of the frontend backend-emoji layer). The empty
// struct is kept explicit for future filters.
type SessionEmojiPropsListRequest struct{}

// SessionEmojiPropEntry is one emoji prop joined to its session. ID is empty
// when the ai_sessions row is gone; SessionKey always identifies the slot.
type SessionEmojiPropEntry struct {
	SessionKey string `json:"sessionKey"`
	ID         string `json:"id"`
	Emoji      string `json:"emoji"`
	Source     string `json:"source"`
	UpdatedAt  int64  `json:"updatedAt"`
}

type SessionEmojiPropsListResult struct {
	Entries []SessionEmojiPropEntry `json:"entries"`
}

// SessionEmojiGetRequest reads the backend emoji prop (ai_session_props
// prop_key='emoji') of one session.
type SessionEmojiGetRequest struct {
	Identifier string `json:"identifier"`
	BlockId    string `json:"blockid,omitempty"`
}

// SessionEmojiGetResult is the current emoji value (empty = never set) plus its
// source (user | ai) and last-write time.
type SessionEmojiGetResult struct {
	SessionKey string `json:"sessionKey"`
	ID         string `json:"id"`
	Emoji      string `json:"emoji"`
	Source     string `json:"source"`
	UpdatedAt  int64  `json:"updatedAt"`
}

// SessionEmojiRecordPickRequest records one UI hand-pick (source=user): the
// emoji prop plus the three preference counters, in one transaction. An empty
// Emoji is the "clear" action (prop deleted, counters decremented with floor 0).
// This is the UI channel; agent writes must use sessionemojiset instead.
type SessionEmojiRecordPickRequest struct {
	Identifier string `json:"identifier"`
	BlockId    string `json:"blockid,omitempty"`
	// Emoji is the picked single emoji grapheme; empty string = clear.
	Emoji string `json:"emoji"`
}

type SessionEmojiRecordPickResult struct {
	SessionKey string `json:"sessionKey"`
	ID         string `json:"id"`
	Emoji      string `json:"emoji"`
	Cleared    bool   `json:"cleared"`
}

// SessionEmojiSetRequest writes the emoji with agent-channel semantics: the
// stored source is always "ai", a user-authored value is skipped (force
// overrides), and ifAbsent makes an existing slot an idempotent no-op. A real
// write requires --yes plus a concurrency precondition (expected-hash or
// expected-updated-at); ifAbsent alone is the idempotence guard, not a
// precondition substitute (拍板 #2: --if-absent 免 --expected-hash).
type SessionEmojiSetRequest struct {
	Identifier        string `json:"identifier"`
	BlockId           string `json:"blockid,omitempty"`
	Emoji             string `json:"emoji"`
	IfAbsent          bool   `json:"ifabsent,omitempty"`
	Force             bool   `json:"force,omitempty"`
	ExpectedHash      string `json:"expectedhash,omitempty"`
	ExpectedUpdatedAt int64  `json:"expectedupdatedat,omitempty"`
	DryRun            bool   `json:"dryrun,omitempty"`
	Yes               bool   `json:"yes,omitempty"`
}

// SessionEmojiSetResult mirrors the agentdata report shape: Changed reports
// whether the value moved, Skipped carries the per-slot skip reasons (e.g.
// "emoji: exists (--if-absent)", "emoji: user-authored value").
type SessionEmojiSetResult struct {
	DryRun   bool     `json:"dryRun"`
	Changed  bool     `json:"changed"`
	Target   string   `json:"target,omitempty"`
	Skipped  []string `json:"skipped,omitempty"`
	Messages []string `json:"messages,omitempty"`
}

// SessionEmojiRecommendation is one externally injected candidate (design.md
// §8.2: 所有推荐来源都是外部 agent，内部只展示).
type SessionEmojiRecommendation struct {
	Emoji  string `json:"emoji"`
	Reason string `json:"reason,omitempty"`
}

// SessionEmojiInjectRequest writes an external agent's live recommendations
// for one session, replacing any previous injection wholesale.
type SessionEmojiInjectRequest struct {
	Identifier string                       `json:"identifier"`
	BlockId    string                       `json:"blockid,omitempty"`
	InjectedBy string                       `json:"injectedBy,omitempty"`
	Candidates []SessionEmojiRecommendation `json:"candidates"`
	// TTLSeconds expires the injection; <= 0 keeps it until replaced or cleared
	// (an empty candidates list clears it immediately).
	TTLSeconds int64 `json:"ttlSeconds,omitempty"`
}

type SessionEmojiInjectResult struct {
	SessionKey string `json:"sessionKey"`
	Candidates int    `json:"candidates"`
}

// SessionEmojiRecommendationsRequest reads the current injected recommendation
// payload: Found=false when absent or expired, and the picker then hides the
// recommendation section entirely (有就显示，没有就不显示).
type SessionEmojiRecommendationsRequest struct {
	Identifier string `json:"identifier"`
	BlockId    string `json:"blockid,omitempty"`
}

type SessionEmojiRecommendationsResult struct {
	SessionKey string                       `json:"sessionKey"`
	Found      bool                         `json:"found"`
	InjectedBy string                       `json:"injectedBy,omitempty"`
	InjectedAt int64                        `json:"injectedAt,omitempty"`
	ExpiresAt  int64                        `json:"expiresAt,omitempty"`
	Candidates []SessionEmojiRecommendation `json:"candidates,omitempty"`
}

// SessionEmojiPrefsRequest reads the preference counters an external recommender
// can consult (project / persona / global dims) before injecting.
type SessionEmojiPrefsRequest struct {
	Identifier string `json:"identifier"`
	BlockId    string `json:"blockid,omitempty"`
}

type SessionEmojiPrefsResult struct {
	SessionKey  string         `json:"sessionKey"`
	Project     map[string]int `json:"project,omitempty"`
	Persona     map[string]int `json:"persona,omitempty"`
	Global      map[string]int `json:"global,omitempty"`
	PrefVersion int64          `json:"prefVersion"`
}

// ---- Emoji alias dictionary (global personal word list) DTOs ----
// N-1201-emoji-alias-surface: the right-click "what does this emoji mean to
// me" word list is a GLOBAL personal dictionary — one table for every window,
// CLI and MCP call; it is NOT session-scoped. The backend (ai_emoji_alias) is
// the single source of truth; the frontend store keeps its localStorage copy
// only as a migration source and offline fallback.

// EmojiAliasGetRequest reads one emoji's alias record.
type EmojiAliasGetRequest struct {
	Char string `json:"char"`
}

// EmojiAliasGetResult: Found=false means the emoji has no aliases yet (not an
// error — an empty record must render identically to "never set").
type EmojiAliasGetResult struct {
	Found     bool     `json:"found"`
	Char      string   `json:"char"`
	Aliases   []string `json:"aliases,omitempty"`
	Note      string   `json:"note,omitempty"`
	UpdatedAt int64    `json:"updatedAt,omitempty"`
}

// EmojiAliasSetRequest overwrites one emoji's alias record. An empty alias
// list with an empty note removes the record (the same rule the UI applies).
// DryRun=true validates and reports without writing.
type EmojiAliasSetRequest struct {
	Char    string   `json:"char"`
	Aliases []string `json:"aliases"`
	Note    string   `json:"note,omitempty"`
	DryRun  bool     `json:"dryrun,omitempty"`
}

// EmojiAliasSetResult mirrors the stored row; Truncated marks a note that was
// clipped to the 80-char budget (aliases over the caps are rejected, never
// silently clipped — external writers must hear about it).
type EmojiAliasSetResult struct {
	Char      string   `json:"char"`
	Aliases   []string `json:"aliases,omitempty"`
	Note      string   `json:"note,omitempty"`
	UpdatedAt int64    `json:"updatedAt,omitempty"`
	Removed   bool     `json:"removed"`
	DryRun    bool     `json:"dryRun"`
	Truncated bool     `json:"truncated"`
}

// EmojiAliasRemoveRequest deletes one emoji's alias record.
type EmojiAliasRemoveRequest struct {
	Char   string `json:"char"`
	DryRun bool   `json:"dryrun,omitempty"`
}

type EmojiAliasRemoveResult struct {
	Char    string `json:"char"`
	Removed bool   `json:"removed"`
	DryRun  bool   `json:"dryRun"`
}

// EmojiAliasListRequest reads the whole dictionary.
type EmojiAliasListRequest struct{}

// EmojiAliasItem is one dictionary row.
type EmojiAliasItem struct {
	Char      string   `json:"char"`
	Aliases   []string `json:"aliases"`
	Note      string   `json:"note,omitempty"`
	UpdatedAt int64    `json:"updatedAt,omitempty"`
}

type EmojiAliasListResult struct {
	Aliases []EmojiAliasItem `json:"aliases"`
	Count   int              `json:"count"`
}

// ---- Agent Control Surface: UI observe + navigate DTOs ----

// UIActiveRequest is the input for `wsh ui active`. BlockId/TabId carry the
// caller's own location when env (WAVETERM_BLOCKID/TABID) is unavailable.
type UIActiveRequest struct {
	BlockId string `json:"blockid,omitempty"`
	TabId   string `json:"tabid,omitempty"`
}

// UIActiveSelf is where the caller (the agent) is standing.
type UIActiveSelf struct {
	TabId    string `json:"tabid,omitempty"`
	BlockId  string `json:"blockid,omitempty"`
	BlockNum int    `json:"blocknum,omitempty"`
}

// UIActiveTarget is where the user is actually looking.
type UIActiveTarget struct {
	WindowId    string `json:"windowid,omitempty"`
	WorkspaceId string `json:"workspaceid,omitempty"`
	TabId       string `json:"tabid,omitempty"`
	TabName     string `json:"tabname,omitempty"`
	BlockId     string `json:"blockid,omitempty"`
	View        string `json:"view,omitempty"`
	Title       string `json:"title,omitempty"`
}

// UIActiveSnapshot answers "where am I" vs "where is the user". Self and
// Active are separate objects on purpose: the whole point is that they differ.
type UIActiveSnapshot struct {
	Version     int             `json:"version"`
	GeneratedAt int64           `json:"generatedat"`
	Self        UIActiveSelf    `json:"self"`
	Active      *UIActiveTarget `json:"active"`
	Warnings    []string        `json:"warnings,omitempty"`
}

type UIStateRequest struct {
	WindowId    string `json:"windowid,omitempty"`
	WorkspaceId string `json:"workspaceid,omitempty"`
	IncludeIdle bool   `json:"includeidle,omitempty"`
}

type UIBlockState struct {
	BlockId     string              `json:"blockid"`
	TabId       string              `json:"tabid,omitempty"`
	WorkspaceId string              `json:"workspaceid,omitempty"`
	View        string              `json:"view,omitempty"`
	Title       string              `json:"title,omitempty"`
	Controller  string              `json:"controller,omitempty"`
	Runtime     *UIBlockRuntime     `json:"runtime,omitempty"`
	Agent       *SessionLiveIssue   `json:"agent,omitempty"`
	Meta        waveobj.MetaMapType `json:"meta,omitempty"`
}

type UIBlockRuntime struct {
	ShellProcStatus string `json:"shellprocstatus,omitempty"`
	TsunamiPort     int    `json:"tsunamiport,omitempty"`
}

type UIStateTab struct {
	TabId       string `json:"tabid"`
	Name        string `json:"name,omitempty"`
	Active      bool   `json:"active,omitempty"`
	WorkspaceId string `json:"workspaceid,omitempty"`
}

type UIStateSnapshot struct {
	Version     int               `json:"version"`
	GeneratedAt int64             `json:"generatedat"`
	Windows     []string          `json:"windows,omitempty"`
	Tabs        []UIStateTab      `json:"tabs,omitempty"`
	Blocks      []UIBlockState    `json:"blocks,omitempty"`
	Sources     map[string]string `json:"sources,omitempty"`
	Warnings    []string          `json:"warnings,omitempty"`
}

type BlockReadRequest struct {
	BlockId     string `json:"blockid"`
	Tail        int    `json:"tail,omitempty"`
	MaxBytes    int    `json:"maxbytes,omitempty"`
	LastCommand bool   `json:"lastcommand,omitempty"`
}

type BlockReadResult struct {
	Version   int            `json:"version"`
	BlockId   string         `json:"blockid"`
	View      string         `json:"view"`
	Kind      string         `json:"kind"`
	Truncated bool           `json:"truncated"`
	Bytes     int            `json:"bytes"`
	Payload   map[string]any `json:"payload"`
	Warnings  []string       `json:"warnings,omitempty"`
}

type BlockOpenRequest struct {
	View        string              `json:"view"`
	Tab         string              `json:"tab,omitempty"` // active | new | <tabid>
	WorkspaceId string              `json:"workspaceid,omitempty"`
	Split       string              `json:"split,omitempty"`   // right|down|left|up
	Replace     string              `json:"replace,omitempty"` // block id to replace
	Join        string              `json:"join,omitempty"`    // block id whose inline tab group the new block joins
	Magnified   bool                `json:"magnified,omitempty"`
	NoFocus     bool                `json:"nofocus,omitempty"`
	Wait        bool                `json:"wait,omitempty"`
	WaitMs      int                 `json:"waitms,omitempty"`
	Dedupe      bool                `json:"dedupe,omitempty"`
	Meta        waveobj.MetaMapType `json:"meta,omitempty"`
}

type BlockOpenResult struct {
	Version   int      `json:"version"`
	Ok        bool     `json:"ok"`
	TabId     string   `json:"tabid,omitempty"`
	BlockId   string   `json:"blockid,omitempty"`
	BlockNum  int      `json:"blocknum,omitempty"`
	View      string   `json:"view,omitempty"`
	Deduped   bool     `json:"deduped,omitempty"`
	SyncState string   `json:"syncstate,omitempty"` // db-only | layout-applied
	WaitedMs  int      `json:"waitedms,omitempty"`
	Warnings  []string `json:"warnings,omitempty"`
}

// BlockMoveRequest moves an existing top-level block to a target tab and
// optionally into an inline tab group at `Index` (-1 = append). (Pack TB-3 / L51)
type BlockMoveRequest struct {
	BlockId string `json:"blockId"`
	Tab     string `json:"tab,omitempty"`   // active | new | <tabid> | <tab name>
	Join    string `json:"join,omitempty"`  // target block id whose inline tab group to join
	Index   *int   `json:"index,omitempty"` // nil or -1 = append; >= 0 = insert index
	NoFocus bool   `json:"noFocus,omitempty"`
}

type BlockMoveResult struct {
	Version       int    `json:"version"`
	Ok            bool   `json:"ok"`
	BlockId       string `json:"blockId"`
	SourceTabId   string `json:"sourceTabId"`
	TargetTabId   string `json:"targetTabId"`
	JoinedBlockId string `json:"joinedBlockId,omitempty"`
	Index         int    `json:"index"`
}

// BlockShotRequest captures the pixels of one block via the existing
// captureblockscreenshot tab-route RPC (frontend TabClient -> emain
// capture-screenshot -> webContents.capturePage). Read-only.
type BlockShotRequest struct {
	BlockId  string `json:"blockid"`
	OutFile  string `json:"outfile,omitempty"`  // write the PNG here instead of returning a data url
	MaxBytes int    `json:"maxbytes,omitempty"` // data-url cap (default 8 MiB); file writes are not capped
}

type BlockShotResult struct {
	Version  int      `json:"version"`
	Ok       bool     `json:"ok"`
	BlockId  string   `json:"blockid"`
	TabId    string   `json:"tabid,omitempty"`
	Format   string   `json:"format"` // "png"
	Width    int      `json:"width,omitempty"`
	Height   int      `json:"height,omitempty"`
	Bytes    int      `json:"bytes,omitempty"`
	DataUrl  string   `json:"dataurl,omitempty"` // data:image/png;base64,... (unless outfile was set)
	Path     string   `json:"path,omitempty"`    // set when outfile was written
	Warnings []string `json:"warnings,omitempty"`
}

// BlockSendKeysRequest presses named TUI keys (up/down/enter/esc/tab/y/2/...)
// in one term block. Keys are a whitelist: raw escape sequences are rejected
// (agentgate.EncodeKeys is the single source of truth), and the write is
// separate from AgentSendCommand's text injection on purpose — this primitive
// is how an agent navigates a TUI menu, not a way to smuggle control
// sequences into a prompt.
type BlockSendKeysRequest struct {
	BlockId     string   `json:"blockid"`
	Keys        []string `json:"keys"`                  // 1..8 named keys or single visible ASCII chars
	StepDelayMs int      `json:"stepdelayms,omitempty"` // delay between keys, default 80, [20,1000]
	WaitAfterMs int      `json:"waitafterms,omitempty"` // settle wait before reading the screen, default 400, [0,3000]
	ReadTail    int      `json:"readtail,omitempty"`    // screen lines returned, default 40, [1,80]
}

type BlockSendKeysResult struct {
	Version     int      `json:"version"`
	Ok          bool     `json:"ok"`
	BlockId     string   `json:"blockid"`
	SentKeys    []string `json:"sentkeys"`
	ScreenLines []string `json:"screenlines,omitempty"` // redacted post-write screen snapshot
	InAltScreen bool     `json:"inaltscreen,omitempty"`
	ContentHash string   `json:"contenthash,omitempty"`
	Warnings    []string `json:"warnings,omitempty"`
}

// TabShotRequest captures the pixels of a whole tab (the display container
// rect) through the same capture-screenshot tab route block shot uses. An
// empty TabId (or "active") means the workspace's active tab. Read-only.
type TabShotRequest struct {
	TabId    string `json:"tabid,omitempty"`    // empty or "active" = the active tab
	OutFile  string `json:"outfile,omitempty"`  // write the PNG here instead of returning a data url
	MaxBytes int    `json:"maxbytes,omitempty"` // data-url cap (default 8 MiB); file writes are not capped
}

type TabShotResult struct {
	Version  int      `json:"version"`
	Ok       bool     `json:"ok"`
	TabId    string   `json:"tabid"`
	Format   string   `json:"format"` // "png"
	Width    int      `json:"width,omitempty"`
	Height   int      `json:"height,omitempty"`
	Bytes    int      `json:"bytes,omitempty"`
	DataUrl  string   `json:"dataurl,omitempty"` // data:image/png;base64,... (unless outfile was set)
	Path     string   `json:"path,omitempty"`    // set when outfile was written
	Warnings []string `json:"warnings,omitempty"`
}

// BlockCloseRequest closes one block through the same backend path the
// shellcontroller uses (wcore.DeleteBlock + queued layout remove action).
// Guards: views that may hold unsaved state (preview/edit/aifilediff) and the
// last block of a tab are refused without Force.
type BlockCloseRequest struct {
	BlockId string `json:"blockid"`
	Force   bool   `json:"force,omitempty"`
	Wait    bool   `json:"wait,omitempty"`
	WaitMs  int    `json:"waitms,omitempty"`
}

type BlockCloseResult struct {
	Version    int      `json:"version"`
	Ok         bool     `json:"ok"`
	BlockId    string   `json:"blockid"`
	TabId      string   `json:"tabid,omitempty"`
	View       string   `json:"view,omitempty"`
	SyncState  string   `json:"syncstate"` // db-only | layout-queued | layout-applied
	WaitedMs   int      `json:"waitedms,omitempty"`
	BlockCount int      `json:"blockcount"` // remaining blocks in the tab
	Warnings   []string `json:"warnings,omitempty"`
}

// HookFootprintRequest lists the files Snorkeling manages for one provider
// (or every provider when Provider is empty/"all"), with versions, managed
// entries and the newest backup snapshot per file. Read-only.
type HookFootprintRequest struct {
	Provider string `json:"provider,omitempty"`
}

// HookDiffRequest computes the in-memory before/after unified diff of the
// host config files for one provider. Action "install" shows what an install
// would change, "uninstall" what a precise strip would remove. Nothing is
// written to disk. Read-only.
type HookDiffRequest struct {
	Provider string `json:"provider"`
	Action   string `json:"action,omitempty"` // install (default) | uninstall
}

// HookInstallCommand is the admin install path (wsh hook install --yes): it
// snapshots every host config file it is about to touch into
// <WaveDataDir>/hook-backups/<provider>/ BEFORE writing, then installs.
// Confirm must be set (the CLI maps it from --yes).
type HookInstallRequest struct {
	Provider string `json:"provider"`
	Confirm  bool   `json:"confirm"`
}

// HookUninstallRequest removes a provider's managed integration. Default
// mode strips exactly the Snorkeling entries/scripts; RestoreBackup also
// puts every backed-up host config file back byte for byte. Confirm must be
// set (the CLI maps it from --yes).
type HookUninstallRequest struct {
	Provider      string `json:"provider"`
	RestoreBackup bool   `json:"restoreBackup,omitempty"`
	Confirm       bool   `json:"confirm"`
}

// HookEventsRequest reads the bounded telemetry ring (last 200 hook reports
// and probe/install records). Read-only.
type HookEventsRequest struct {
	Provider   string `json:"provider,omitempty"`
	ErrorsOnly bool   `json:"errorsOnly,omitempty"`
	Limit      int    `json:"limit,omitempty"`
}

// HookPingRequest runs one real-subprocess probe of the provider's installed
// hook script (SNORKELING_HOOK_PROBE=1, no block identity in the child env,
// 5s timeout), returning exit code, stdout/stderr and round-trip ms.
// Read-only in scope: it never writes user data.
type HookPingRequest struct {
	Provider string `json:"provider"`
}

// WorkflowHookListRequest reads the declarative workflow-automation rules
// stored in settings.json["agent:workflowhooks"]. Read-only.
type WorkflowHookListRequest struct{}

// WorkflowHookListResult always carries a non-nil (possibly empty) array.
type WorkflowHookListResult struct {
	Rules []wconfig.WorkflowHookRuleType `json:"rules"`
}

// WorkflowHookSaveCommand atomically replaces the whole workflow-hook rule
// set. Validation (known trigger events / actions, shell-hook explicit-enable,
// unique ids) runs in pkg/agenthook.ValidateRules before anything is written.
type WorkflowHookSaveRequest struct {
	Rules []wconfig.WorkflowHookRuleType `json:"rules"`
}

type WorkflowHookSaveResult struct {
	Rules []wconfig.WorkflowHookRuleType `json:"rules"`
}

// WorkflowHookPreviewRequest is the dry-run matcher input: one candidate
// rule (typically the one being edited, unsaved) plus a sample event.
type WorkflowHookPreviewRequest struct {
	Rule   wconfig.WorkflowHookRuleType  `json:"rule"`
	Sample agenthook.WorkflowSampleEvent `json:"sample"`
}

// WorkflowHookPreviewResult reports whether the rule would fire, plus a
// stable reason code ("" when matched) the UI can translate.
type WorkflowHookPreviewResult struct {
	Matched bool   `json:"matched"`
	Reason  string `json:"reason,omitempty"`
}

// AgentPluginListRequest returns the merged agent-plugin catalog: six
// compiled-in plugins (antigravity/codex/claude/opencode/pi/gemini) plus every
// external plugin under <WaveConfigDir>/plugins/agents with its trust state
// (untrusted / trusted / trust_stale) and per-facet availability. Read-only.
type AgentPluginListRequest struct{}

// AgentPluginModelInfo mirrors the manifest's static model entry (agents
// without a dynamic model registry).
type AgentPluginModelInfo struct {
	ID   string `json:"id"`
	Name string `json:"name,omitempty"`
}

// AgentPluginChatInfo is the chat facet summary the launcher and chat UI
// consume (tier, capabilities, static models).
type AgentPluginChatInfo struct {
	Tier                  string                 `json:"tier"`
	Protocol              string                 `json:"protocol,omitempty"`
	Entry                 []string               `json:"entry,omitempty"`
	Dialect               string                 `json:"dialect,omitempty"`
	SupportsStreaming      bool                   `json:"supportsStreaming"`
	SupportsAbort          bool                   `json:"supportsAbort"`
	SupportsStartupModel   bool                   `json:"supportsStartupModel"`
	SupportsAskUser        bool                   `json:"supportsAskUser"`
	PersistedTranscriptMode string                 `json:"persistedTranscriptMode,omitempty"`
	ProtocolStability      string                 `json:"protocolStability,omitempty"`
	StaticModels           []AgentPluginModelInfo `json:"staticModels,omitempty"`
	CLIBinary              string                 `json:"cliBinary,omitempty"`
	CLIAvailable           bool                   `json:"cliAvailable"`
}

// AgentPluginInfo is one merged plugin record (builtin or external).
type AgentPluginInfo struct {
	ID              string               `json:"id"`
	Version         string               `json:"version"`
	Origin          string               `json:"origin"` // builtin | external
	Label           string               `json:"label"`
	Emoji           string               `json:"emoji,omitempty"`
	AccentColor     string               `json:"accentColor,omitempty"`
	CLIBinary       string               `json:"cliBinary,omitempty"`
	InstallHint     string               `json:"installHint,omitempty"`
	TrustState      string               `json:"trustState"` // builtin | untrusted | trusted | trust_stale
	Disabled        bool                 `json:"disabled,omitempty"`
	Dir             string               `json:"dir,omitempty"`
	ManifestSha256   string              `json:"manifestSha256,omitempty"`
	EntrySha256      string              `json:"entrySha256,omitempty"`
	EntryPath       string               `json:"entryPath,omitempty"`
	ParseError      string               `json:"parseError,omitempty"`
	HasLaunch       bool                 `json:"hasLaunch"`
	HasHooks        bool                 `json:"hasHooks"`
	HasSessions     bool                 `json:"hasSessions"`
	HasChat        bool                 `json:"hasChat"`
	Chat           *AgentPluginChatInfo `json:"chat,omitempty"`
	ResumeTemplate  []string             `json:"resumeTemplate,omitempty"`
	ModelFlag       string               `json:"modelFlag,omitempty"`
	DefaultArgs     []string             `json:"defaultArgs,omitempty"`
}

// AgentPluginListResult always carries a non-nil (possibly empty) array.
// Warnings surface quarantined/invalid external manifests and priority-merge
// notes ("external codex is untrusted; builtin remains active").
type AgentPluginListResult struct {
	Plugins  []AgentPluginInfo `json:"plugins"`
	Warnings []string          `json:"warnings,omitempty"`
}

// AgentPluginTrustRequest approves (or revokes) the trust pin of an external
// plugin. Approval pins the current manifest + entry SHA-256 bytes; the
// optional Digest must match the on-disk manifest hash (E_USAGE otherwise) so
// a CLI caller can prove they reviewed the exact bytes. Confirm is required
// for both approve and revoke (CLI --yes): trust changes gate subprocess
// execution.
type AgentPluginTrustRequest struct {
	PluginID   string `json:"pluginId"`
	Digest     string `json:"digest,omitempty"`
	Revoke     bool   `json:"revoke,omitempty"`
	ApprovedBy string `json:"approvedBy,omitempty"` // "user-ui" | "cli"
	Confirm    bool   `json:"confirm,omitempty"`
}

// AgentPluginTrustResult reports the post-action trust state.
type AgentPluginTrustResult struct {
	PluginID       string `json:"pluginId"`
	TrustState     string `json:"trustState"`
	ManifestSha256 string `json:"manifestSha256,omitempty"`
	EntrySha256    string `json:"entrySha256,omitempty"`
}

// AgentPluginToggleRequest enables/disables one plugin via the settings
// `agent:profiles.<id>.disabled` flag (same semantics as agentcatalog: hidden
// from launch/creation surfaces, listing and browsing unaffected).
type AgentPluginToggleRequest struct {
	PluginID string `json:"pluginId"`
	Enable   bool   `json:"enable"`
}

type AgentPluginToggleResult struct {
	PluginID string `json:"pluginId"`
	Disabled bool   `json:"disabled"`
}

// AgentLaunchRequest is the programmatic agent-block creation surface. It
// mirrors what the GUI's "New Agent" flow produces (frontend agent-launch.ts
// createAgentBlockDef), constrained to the agent catalog: the caller picks a
// profile and optionally a model, never a raw command.
type AgentLaunchRequest struct {
	Profile     string `json:"profile"`               // required, must exist in the catalog
	Model       string `json:"model,omitempty"`       // "id" or "provider/id"; empty = profile default
	Tab         string `json:"tab,omitempty"`         // active (default) | new | <tabid>
	WorkspaceId string `json:"workspaceid,omitempty"` // only for --tab new
	Split       string `json:"split,omitempty"`       // right|down|left|up
	Join        string `json:"join,omitempty"`        // block id whose inline tab group the new block joins (mutually exclusive with --split)
	Cwd         string `json:"cwd,omitempty"`         // block cwd (meta cmd:cwd)
	Connection  string `json:"connection,omitempty"`  // empty = local; non-local is rejected for now
	Magnified   bool   `json:"magnified,omitempty"`
	NoFocus     bool   `json:"nofocus,omitempty"`
	Wait        bool   `json:"wait,omitempty"` // wait for the frontend to apply the layout
	WaitMs      int    `json:"waitms,omitempty"`
	// Send, when non-nil, makes launch a one-shot "create + deliver": after the
	// block is created the text is injected into the agent TUI (bracketed paste
	// + enter submit). See AgentSendRequest.
	Send *AgentSendRequest `json:"send,omitempty"`
	// Emoji, when non-empty, becomes the block header icon (block meta
	// `agent:emoji`, the same key the frontend block title and persona editor
	// read). Must be a single pictographic color emoji grapheme; it is validated
	// BEFORE any tab or block is created, so an invalid value writes nothing.
	Emoji string `json:"emoji,omitempty"`
}

// AgentLaunchResult reports the created block with the meta the caller can
// assert on (view=term, controller=cmd, agent:* keys). SyncState semantics are
// identical to BlockOpenResult.
type AgentLaunchResult struct {
	Version   int            `json:"version"`
	Ok        bool           `json:"ok"`
	TabId     string         `json:"tabid,omitempty"`
	BlockId   string         `json:"blockid,omitempty"`
	Profile   string         `json:"profile"`
	Model     string         `json:"model,omitempty"` // the model actually used (provider/id form kept)
	Cmd       string         `json:"cmd"`
	Args      []string       `json:"args,omitempty"`
	Emoji     string         `json:"emoji,omitempty"` // normalized agent:emoji written to the block
	Isolation string         `json:"isolationmode"`   // always "system" in v1
	SyncState string         `json:"syncstate,omitempty"`
	WaitedMs  int            `json:"waitedms,omitempty"`
	Meta      map[string]any `json:"meta,omitempty"` // the agent-relevant meta written to the block
	Warnings  []string       `json:"warnings,omitempty"`
	// Send carries the text-delivery outcome when AgentLaunchRequest.Send was set.
	Send *AgentSendResult `json:"send,omitempty"`
}

// AgentSendRequest injects text into an existing term/agent block's PTY via the
// single write path (blockcontroller.SendInput). This is the backend twin of
// the frontend CommonText pending-input chain; it never touches the frontend
// pending-input store, so the two paths cannot double-inject.
type AgentSendRequest struct {
	BlockId string `json:"blockid,omitempty"` // block id or "this"
	// Text is plain text; Text64 is base64. Exactly one must be set (Text64 wins).
	Text   string `json:"text,omitempty"`
	Text64 string `json:"text64,omitempty"`
	// Submit sends a real Enter after the paste (default true). Paste without
	// submit means the agent never receives the text (measured, see
	// commontext-insert.ts SubmitAfterPasteDelayMs). Pointer so an explicit
	// false is distinguishable from "unset".
	Submit *bool `json:"submit,omitempty"`
	// Wait waits for the TUI to be quiet before injecting (default true).
	Wait    *bool `json:"wait,omitempty"`
	WaitMs  int   `json:"waitms,omitempty"`  // readiness deadline, default 30000, max 120000
	QuietMs int   `json:"quietms,omitempty"` // output-quiet threshold, default 400, range [100,5000]
	// SubmitDelayMs is the paste→enter delay, default 150, range [0,2000].
	SubmitDelayMs int `json:"submitdelayms,omitempty"`
	// SubmitVerifyMs bounds each "did the TUI take the submit?" poll window,
	// default 700, range [200,5000]. While the poll sees no new output the CR
	// is re-sent (the pasted text is still in the input buffer).
	SubmitVerifyMs int `json:"submitverifyms,omitempty"`
	// SubmitWaitMs bounds the whole submit-confirmation window (re-sending CR
	// while the TUI stays silent, e.g. pi's 40s+ startup update checks),
	// default 60000, cap 300000. Independent of the quiet-wait WaitMs.
	SubmitWaitMs int `json:"submitwaitms,omitempty"`
	// Async turns the call into a dispatch: the server records it and returns
	// {queued:true, dispatchid} immediately, then delivers in the background
	// (readiness gate + submit confirmation, minutes-scale windows are fine).
	// Any surface that must not block (desktop UI, future mobile client) uses this.
	Async bool `json:"async,omitempty"`
	// Requester names the submitting surface (desktop / cli / mcp / mobile) so
	// dispatch records stay attributable across clients. Empty defaults to desktop.
	Requester string `json:"requester,omitempty"`
	// WaitReply turns send into a roundtrip (F-1121-agent-roundtrip): after the
	// text is injected and submitted, the call blocks until the target agent's
	// turn completes and returns the reply summary. Completion needs all three
	// signals (agentstatus seq, session file growth, turn count growth) because
	// any single one alone lies (see prd "数据不全"). A timeout is NOT an error:
	// the result carries replied=false plus warnings=["reply-timeout"].
	// Mutually exclusive with Async and NoWait (E_USAGE).
	WaitReply *bool `json:"waitreply,omitempty"`
	// ReplyWaitMs bounds the reply wait window (default 60000, cap 300000).
	ReplyWaitMs int `json:"replywaitms,omitempty"`
	// ReplyChars is the reply text budget (default 2000, clamped to [1,8000]);
	// a longer reply comes back truncated with totalchars intact.
	ReplyChars int `json:"replychars,omitempty"`
	// ReplyPollMs is the reply poll interval (default 250, clamped to [100,2000]).
	ReplyPollMs int `json:"replypollms,omitempty"`
	// NoWait is the escape hatch: return immediately with the reply cursor
	// (the turn count at injection time) instead of waiting. The caller then
	// reads the reply itself with `session turns --before-turn=<cursor+1>`.
	NoWait bool `json:"nowait,omitempty"`
}

// AgentSendResult reports what actually happened to the text.
type AgentSendResult struct {
	Version       int    `json:"version"`
	Ok            bool   `json:"ok"`
	BlockId       string `json:"blockid"`
	View          string `json:"view"`
	Injected      bool   `json:"injected"`
	Submitted     bool   `json:"submitted"`
	WaitedMs      int    `json:"waitedms,omitempty"`
	QuietMs       int    `json:"quietms"`
	SubmitDelayMs int    `json:"submitdelayms"`
	// SubmitRetries counts re-sent CRs while the TUI stayed silent after the first
	// submit (agent TUIs swallow Enter during startup, e.g. pi "Startup is still in
	// progress"). SubmitConfirmed reports whether the term output finally moved,
	// i.e. the TUI actually took the submit.
	SubmitRetries   int      `json:"submitretries,omitempty"`
	SubmitConfirmed bool     `json:"submitconfirmed,omitempty"`
	Warnings        []string `json:"warnings,omitempty"`
	// Queued/DispatchId are set when the request carried async:true: the
	// delivery runs in the background; read AgentDispatch* for the receipt.
	Queued     bool   `json:"queued,omitempty"`
	DispatchId string `json:"dispatchid,omitempty"`
	// Roundtrip fields (waitreply / nowait). All optional and zero-valued for
	// a plain fire-and-forget send, so existing callers are unaffected.
	// Replied reports that the turn completed and the reply was read back.
	Replied    bool   `json:"replied,omitempty"`
	Turn       int    `json:"turn,omitempty"`
	ReplyText  string `json:"replytext,omitempty"`
	Truncated  bool   `json:"truncated,omitempty"`
	TotalChars int    `json:"totalchars,omitempty"`
	// ReplyCursor is the turn count at injection time (also set for nowait).
	ReplyCursor int `json:"replycursor,omitempty"`
	// ReplyWaitedMs is the time spent in the reply wait window alone;
	// WaitedMs is the total server-side wait (quiet wait + submit + reply).
	ReplyWaitedMs int `json:"replywaitedms,omitempty"`
	// Startup-gate fields (F-1207): WaitingUser means the delivery hit a
	// startup interaction gate (login / trust / unknown prompt) and NOTHING was
	// written to the PTY. The message stays in the dispatch record (async) or is
	// reported back here (sync) so the caller can surface the gate. Async
	// dispatches also expose these on the AgentDispatch record.
	WaitingUser   bool     `json:"waitinguser,omitempty"`
	GateKind      string   `json:"gatekind,omitempty"`
	GateSummary   string   `json:"gatesummary,omitempty"`
	ScreenExcerpt []string `json:"screenexcerpt,omitempty"`
}

// AgentResumeRequest recreates an agent block for one existing session
// (`wsh agent resume`, MCP snorkeling_agent_resume). It is the programmatic
// twin of the GUI restore flow: the meta it builds (agentcontrol.
// BuildResumeBlockMeta) is field-for-field the frontend restoreMetaForSession
// contract, and the shellcontroller turns that meta into real resume args.
//
// The optional Send group mirrors AgentSendRequest semantics exactly (same
// defaults, same ranges, same normalizeSendParams); it is flattened here so a
// single RPC both recreates the block and delivers one message.
type AgentResumeRequest struct {
	Identifier  string `json:"identifier,omitempty"`  // session key / session id / "this"
	BlockId     string `json:"blockid,omitempty"`     // "this" resolution
	Connection  string `json:"connection,omitempty"`  // non-local is rejected (same as launch)
	Tab         string `json:"tab,omitempty"`         // active (default) | new | <tabid>
	WorkspaceId string `json:"workspaceid,omitempty"` // required with --tab new
	Cwd         string `json:"cwd,omitempty"`         // overrides the session project path
	NoFocus     bool   `json:"nofocus,omitempty"`
	Wait        bool   `json:"wait,omitempty"`   // wait for the frontend to apply the layout
	WaitMs      int    `json:"waitms,omitempty"` // layout wait budget, default 5000
	// Send, SendText64: the text to deliver after the block exists (Send is
	// plain text, SendText64 is base64 and wins). Delivery reuses
	// AgentSendCommand, so injected/submitted and its warnings come back in
	// Result.Send.
	Send          *string `json:"send,omitempty"`
	SendText64    string  `json:"sendtext64,omitempty"`
	Submit        *bool   `json:"submit,omitempty"`        // default true
	SendWait      *bool   `json:"sendwait,omitempty"`      // readiness wait, default true
	SendWaitMs    int     `json:"sendwaitms,omitempty"`    // readiness deadline, default 30000
	QuietMs       int     `json:"quietms,omitempty"`       // TUI quiet window, default 400
	SubmitDelayMs int     `json:"submitdelayms,omitempty"` // paste -> enter delay, default 150
}

// AgentResumeResult reports the recreated block. A delivery failure never
// rolls the block back (same atomicity as agent launch): the partial result
// carries BlockId together with the error.
type AgentResumeResult struct {
	Version     int              `json:"version"`
	Ok          bool             `json:"ok"`
	BlockId     string           `json:"blockid"`
	SessionId   string           `json:"sessionid"`
	Source      string           `json:"source"`
	ProjectPath string           `json:"projectpath,omitempty"`
	SyncState   string           `json:"syncstate,omitempty"`
	Warnings    []string         `json:"warnings,omitempty"`
	Send        *AgentSendResult `json:"send,omitempty"`
}

// SessionMarkRequest stars (`marked=true`) or unstars one session. BlockId is
// only used to resolve the `this` identifier.
type SessionMarkRequest struct {
	Identifier string `json:"identifier,omitempty"` // session key / session id / "this"
	BlockId    string `json:"blockid,omitempty"`
	Marked     bool   `json:"marked"`
}

// SessionIndexStatsRequest has no parameters: it always reports the app's
// default AI Sessions SQLite index.
type SessionIndexStatsRequest struct{}

// SessionIndexStatsResult is the maintenance snapshot of the AI Sessions
// index database. FreelistBytes is the estimate a VACUUM can reclaim.
type SessionIndexStatsResult struct {
	Version       int    `json:"version"`
	Path          string `json:"path"`
	FileBytes     int64  `json:"filebytes"`
	WalBytes     int64  `json:"walbytes"`
	PageBytes     int64  `json:"pagebytes"`
	PageCount     int64  `json:"pagecount"`
	FreelistPages int64  `json:"freelistpages"`
	FreelistBytes int64  `json:"freelistbytes"`
}

// SessionIndexVacuumRequest runs the maintenance VACUUM. Admin/destructive:
// the handler refuses without Confirm=true (the settings UI asks twice, the
// CLI surfaces --yes).
type SessionIndexVacuumRequest struct {
	Confirm bool `json:"confirm"`
}

// SessionIndexVacuumResult reports the file state before and after a
// completed vacuum. ReclaimedBytes is the actual file shrink.
type SessionIndexVacuumResult struct {
	Version            int    `json:"version"`
	Path               string `json:"path"`
	BeforeFileBytes    int64  `json:"beforefilebytes"`
	AfterFileBytes     int64  `json:"afterfilebytes"`
	BeforeFreelistBytes int64 `json:"beforefreelistbytes"`
	AfterFreelistBytes int64  `json:"afterfreelistbytes"`
	ReclaimedBytes     int64  `json:"reclaimedbytes"`
	ElapsedMs          int64  `json:"elapsedms"`
}

// SessionMarkResult is the updated session summary fields a caller can assert
// on after a mark toggle (a subset of the card/record surface).
type SessionMarkResult struct {
	Version     int    `json:"version"`
	SessionKey  string `json:"sessionkey"`
	SessionId   string `json:"sessionid"`
	Source      string `json:"source"`
	Title       string `json:"title,omitempty"`
	TitleSource string `json:"titlesource,omitempty"`
	ProjectPath string `json:"projectpath,omitempty"`
	Marked      bool   `json:"marked"`
	UpdatedAt   int64  `json:"updatedat,omitempty"`
}

// ---------------------------------------------------------------------------
// headless agentrun surface (F-1213 Pack 3)
//
// The RPC layer carries flat DTOs instead of pkg/agentrun types: the generated
// wshclient.go keeps a fixed import set, so command signatures may only use
// types declared here. The wire shapes mirror agentrun.RunSnapshot /
// chat.ChatEvent field for field.
// ---------------------------------------------------------------------------

// AgentRunUsage mirrors chat.ChatUsage (same JSON keys as the SSE stream).
type AgentRunUsage struct {
	InputTokens       int     `json:"it,omitempty"`
	OutputTokens      int     `json:"ot,omitempty"`
	CacheReadTokens   int     `json:"cr,omitempty"`
	CacheWriteTokens  int     `json:"cw,omitempty"`
	TotalCostUsd      float64 `json:"cost,omitempty"`
	ContextWindowMax  int     `json:"cwmax,omitempty"`
	ContextWindowUsed int     `json:"cwused,omitempty"`
}

// AgentRunLogEvent mirrors chat.ChatEvent (same JSON keys as the SSE stream).
type AgentRunLogEvent struct {
	Seq        uint64         `json:"seq,omitempty"`
	Type       string         `json:"type"`
	TurnId     string         `json:"turnId,omitempty"`
	Text       string         `json:"text,omitempty"`
	Role       string         `json:"role,omitempty"`
	Usage      *AgentRunUsage `json:"usage,omitempty"`
	ToolName   string         `json:"toolName,omitempty"`
	ToolCallId string         `json:"toolCallId,omitempty"`
	ToolStatus string         `json:"toolStatus,omitempty"`
	Detail     string         `json:"detail,omitempty"`
	Error      string         `json:"error,omitempty"`
	Notice     string         `json:"notice,omitempty"`
	Persisted  bool           `json:"persisted,omitempty"`
	AskUserId  string         `json:"askUserId,omitempty"`
}

// AgentRunSnapshot is the wire view of one headless run (agentrun.RunSnapshot).
type AgentRunSnapshot struct {
	RunId             string         `json:"runId"`
	Source            string         `json:"source"`
	SessionId         string         `json:"sessionId,omitempty"`
	SessionFile       string         `json:"sessionFile,omitempty"`
	ProjectPath       string         `json:"projectPath,omitempty"`
	Provider          string         `json:"provider,omitempty"`
	Model             string         `json:"model,omitempty"`
	HeroId            string         `json:"heroId,omitempty"`
	Requester         string         `json:"requester,omitempty"`
	Title             string         `json:"title,omitempty"`
	State             string         `json:"state"`
	PrevState         string         `json:"prevState,omitempty"`
	Phase             string         `json:"phase,omitempty"`
	AgentActive       bool           `json:"agentActive"`
	ToolName          string         `json:"toolName,omitempty"`
	TurnCount         int            `json:"turnCount"`
	LastSeq           uint64         `json:"lastSeq,omitempty"`
	LastAssistantText string         `json:"lastAssistantText,omitempty"`
	Error             string         `json:"error,omitempty"`
	StderrTail        string         `json:"stderrTail,omitempty"`
	LogPath           string         `json:"logPath,omitempty"`
	Usage             *AgentRunUsage `json:"usage,omitempty"`
	TimedOut          bool           `json:"timedOut,omitempty"`
	CreatedAt         int64          `json:"createdAt"`
	UpdatedAt         int64          `json:"updatedAt"`
	StartedAt         int64          `json:"startedAt,omitempty"`
	EndedAt           int64          `json:"endedAt,omitempty"`
}

// AgentRunStartRequest starts one headless run. Profile is required and must
// exist in the agent catalog (E_USAGE otherwise); Prompt64 is base64 and wins
// over Prompt.
type AgentRunStartRequest struct {
	Profile      string `json:"profile,omitempty"`
	Model        string `json:"model,omitempty"`
	Cwd          string `json:"cwd,omitempty"`
	SessionId    string `json:"sessionId,omitempty"`
	Prompt       string `json:"prompt,omitempty"`
	Prompt64     string `json:"prompt64,omitempty"`
	Title        string `json:"title,omitempty"`
	HeroId       string `json:"heroId,omitempty"`
	Requester    string `json:"requester,omitempty"`
	SessionDir   string `json:"sessionDir,omitempty"`
	TimeoutMs    int64  `json:"timeoutMs,omitempty"`
	NoExtensions bool   `json:"noExtensions,omitempty"`
	// Wait blocks until the run leaves its active states (idle/aborted/
	// error/closed) and returns that final snapshot.
	Wait bool `json:"wait,omitempty"`
}

// AgentRunListRequest filters the run list (newest first).
type AgentRunListRequest struct {
	Source string `json:"source,omitempty"`
	State  string `json:"state,omitempty"`
	// All includes StateClosed runs (default filters them out).
	All   bool `json:"all,omitempty"`
	Limit int  `json:"limit,omitempty"`
}

type AgentRunGetRequest struct {
	RunId string `json:"runId"`
}

type AgentRunLogsRequest struct {
	RunId    string `json:"runId"`
	SinceSeq uint64 `json:"sinceSeq,omitempty"`
	Limit    int    `json:"limit,omitempty"`
}

type AgentRunLogsResult struct {
	Version int                `json:"version"`
	RunId   string             `json:"runId"`
	Events  []AgentRunLogEvent `json:"events"`
	// Dropped reports that earlier events were evicted (ring overflow or a
	// pruned log file); the event list is then the best available tail.
	Dropped bool `json:"dropped,omitempty"`
}

type AgentRunSendRequest struct {
	RunId             string `json:"runId"`
	Text              string `json:"text,omitempty"`
	Text64            string `json:"text64,omitempty"`
	StreamingBehavior string `json:"streamingBehavior,omitempty"` // "" | "steer" | "followUp"
	TimeoutMs         int64  `json:"timeoutMs,omitempty"`
	Wait              bool   `json:"wait,omitempty"`
}

type AgentRunAbortRequest struct {
	RunId string `json:"runId"`
}

type AgentRunCloseRequest struct {
	RunId string `json:"runId"`
}

type AgentRunWaitRequest struct {
	RunId     string `json:"runId"`
	TimeoutMs int64  `json:"timeoutMs,omitempty"`
	SettleMs  int64  `json:"settleMs,omitempty"`
}

// AgentDispatchListRequest lists dispatch records (newest first).
type AgentDispatchListRequest struct {
	// BlockId filters to one block; empty lists all.
	BlockId string `json:"blockid,omitempty"`
	// Limit caps the result, default 50.
	Limit int `json:"limit,omitempty"`
}

// AgentDispatchGetRequest fetches one dispatch record by id.
type AgentDispatchGetRequest struct {
	DispatchId string `json:"dispatchid"`
}

// AgentDispatchRetryRequest re-queues a failed dispatch. Same id, no new record.
// For a waiting_user dispatch it means "the user handled the prompt, send now":
// the owning worker is signalled instead of starting a second delivery.
type AgentDispatchRetryRequest struct {
	DispatchId string `json:"dispatchid"`
}

// AgentDispatchDiagnosticRequest asks for the paste-ready diagnostic pack of a
// dispatch (redacted screen + local rule/plugin paths + rule/script templates).
type AgentDispatchDiagnosticRequest struct {
	DispatchId string `json:"dispatchid"`
}

// AgentDispatchDiagnosticResult carries the Markdown diagnostic pack.
type AgentDispatchDiagnosticResult struct {
	Version        int    `json:"version"`
	DispatchId     string `json:"dispatchid"`
	DiagnosticText string `json:"diagnostictext"`
}

// ScheduledTaskRunResult is the synchronous outcome of `wsh scheduledtask run`
// and the MCP run tool (also reused by `agent launch --headless`). Output is
// bounded for the wire; the full combined output lives in the file behind
// OutputPath (headless runs only).
type ScheduledTaskRunResult struct {
	TaskId     string `json:"taskid,omitempty"`
	Status     string `json:"status"` // success / error / timeout / cancelled / missed-run / skipped
	Error      string `json:"error,omitempty"`
	DurationMs int64  `json:"durationms,omitempty"`
	ExitCode   int    `json:"exitcode"`
	Mode       string `json:"mode,omitempty"`
	Trigger    string `json:"trigger,omitempty"`
	OutputPath string `json:"outputpath,omitempty"`
	RunId      string `json:"runid,omitempty"`
	BlockId    string `json:"blockid,omitempty"`
	Output     string `json:"output,omitempty"` // bounded combined output
}

type ScheduledTaskRunLogRequest struct {
	OutputPath string `json:"outputPath"`
	Limit      int    `json:"limit,omitempty"`    // max events for .jsonl logs (default 200)
	MaxBytes   int    `json:"maxBytes,omitempty"` // max tail bytes for .log files (default 128KB)
}

type ScheduledTaskRunLogResult struct {
	Kind       string             `json:"kind"` // "jsonl" | "text"
	OutputPath string             `json:"outputPath"`
	Content    string             `json:"content,omitempty"`
	Events     []AgentRunLogEvent `json:"events,omitempty"`
	Truncated  bool               `json:"truncated,omitempty"`
}

type TabListRequest struct {
	WorkspaceId string `json:"workspaceid,omitempty"`
}
type TabListResult struct {
	Version     int          `json:"version"`
	GeneratedAt int64        `json:"generatedat"`
	WorkspaceId string       `json:"workspaceid,omitempty"`
	ActiveTabId string       `json:"activetabid,omitempty"`
	Tabs        []UIStateTab `json:"tabs,omitempty"`
	Warnings    []string     `json:"warnings,omitempty"`
}

type TabCreateRequest struct {
	WorkspaceId string `json:"workspaceid,omitempty"`
	Name        string `json:"name,omitempty"`
	Activate    bool   `json:"activate,omitempty"`
	Wait        bool   `json:"wait,omitempty"`
	WaitMs      int    `json:"waitms,omitempty"`
}

type TabCreateResult struct {
	Version  int      `json:"version"`
	Ok       bool     `json:"ok"`
	TabId    string   `json:"tabid,omitempty"`
	TabName  string   `json:"tabname,omitempty"`
	WaitedMs int      `json:"waitedms,omitempty"`
	Warnings []string `json:"warnings,omitempty"`
}

type TabActivateRequest struct {
	TabId  string `json:"tabid"`
	Wait   bool   `json:"wait,omitempty"`
	WaitMs int    `json:"waitms,omitempty"`
}

type TabActivateResult struct {
	Version  int      `json:"version"`
	Ok       bool     `json:"ok"`
	TabId    string   `json:"tabid,omitempty"`
	WaitedMs int      `json:"waitedms,omitempty"`
	Warnings []string `json:"warnings,omitempty"`
}

// ---- External agent access (design §10.5.3) ----

// AgentAuthGrantRequest asks the app to mint a short-lived, revocable token for
// a process outside the app. Only callable from inside a block, because the
// socket name comes from the caller's own authenticated context.
type AgentAuthGrantRequest struct {
	Name       string   `json:"name"`
	Scope      []string `json:"scope"`
	TTLSeconds int      `json:"ttlseconds,omitempty"`
	// Out is where the app writes the token file (0600). Empty means the caller
	// stores the token itself. Letting the app write it keeps one implementation
	// of the file-permission rule for both the CLI and the settings panel.
	Out string `json:"out,omitempty"`
}

// AgentAuthTokenInfo is one row of the Agent Access panel. It never carries the
// token: the registry does not store tokens, so there is nothing to leak here.
type AgentAuthTokenInfo struct {
	Name      string   `json:"name"`
	JtiPrefix string   `json:"jtiprefix"`
	Scopes    []string `json:"scopes"`
	CreatedAt int64    `json:"createdat"`
	ExpiresAt int64    `json:"expiresat"`
	Expired   bool     `json:"expired"`
	Revoked   bool     `json:"revoked"`
}

// AgentAuthListResult lists every granted token (including revoked/expired, so
// the panel can show history; the UI filters).
type AgentAuthListResult struct {
	Version int                  `json:"version"`
	Tokens  []AgentAuthTokenInfo `json:"tokens"`
	Path    string               `json:"path"`
}

// AgentAuthRevokeRequest revokes by name, by jti, or everything.
type AgentAuthRevokeRequest struct {
	Name string `json:"name,omitempty"`
	Jti  string `json:"jti,omitempty"`
	All  bool   `json:"all,omitempty"`
}

// AgentAuthRevokeResult reports how many live tokens were revoked.
type AgentAuthRevokeResult struct {
	Revoked int `json:"revoked"`
}

// AgentSkillInstallResult reports where the bundled skill was written.
type AgentSkillInstallResult struct {
	Skill     string   `json:"skill"`
	Installed []string `json:"installed"`
	Skipped   []string `json:"skipped"`
}

// AgentMCPConfigResult carries the host config snippet for `wsh mcp serve`.
type AgentMCPConfigResult struct {
	Config string `json:"config"`
}

// AgentAuthGrantResult carries the signed token. The caller writes it to a file
// with 0600; it is never logged.
type AgentAuthGrantResult struct {
	Version   int      `json:"version"`
	Name      string   `json:"name"`
	Token     string   `json:"token"`
	Socket    string   `json:"socket"`
	RouteId   string   `json:"routeid"`
	Scopes    []string `json:"scopes"`
	ExpiresAt int64    `json:"expiresat"`
	CreatedAt int64    `json:"createdat"`
	// OutPath is the absolute path written when the request set Out.
	OutPath string `json:"outpath,omitempty"`
}

type AiMessageData struct {
	Message string `json:"message,omitempty"`
}

type CommandGetWaveAIChatData struct {
	ChatId string `json:"chatid"`
}

type CommandWaveAIToolApproveData struct {
	ToolCallId string `json:"toolcallid"`
	Approval   string `json:"approval,omitempty"`
}

type AIAttachedFile struct {
	Name   string `json:"name"`
	Type   string `json:"type"`
	Size   int    `json:"size"`
	Data64 string `json:"data64"`
}

type CommandWaveAIAddContextData struct {
	Files   []AIAttachedFile `json:"files,omitempty"`
	Text    string           `json:"text,omitempty"`
	Submit  bool             `json:"submit,omitempty"`
	NewChat bool             `json:"newchat,omitempty"`
}

type CommandWaveAIGetToolDiffData struct {
	ChatId     string `json:"chatid"`
	ToolCallId string `json:"toolcallid"`
}

type CommandWaveAIGetToolDiffRtnData struct {
	OriginalContents64 string `json:"originalcontents64"`
	ModifiedContents64 string `json:"modifiedcontents64"`
}

type CommandCaptureBlockScreenshotData struct {
	BlockId string `json:"blockid"`
}

// CommandCaptureTabScreenshotData carries no fields: the tab route already
// identifies the tab, so the frontend grabs the whole display container rect.
type CommandCaptureTabScreenshotData struct{}

type CommandVarData struct {
	Key      string `json:"key"`
	Val      string `json:"val,omitempty"`
	Remove   bool   `json:"remove,omitempty"`
	ZoneId   string `json:"zoneid"`
	FileName string `json:"filename"`
}

type CommandVarResponseData struct {
	Key    string `json:"key"`
	Val    string `json:"val"`
	Exists bool   `json:"exists"`
}

type CommandGetBlockEnvData struct {
	BlockId  string `json:"blockid"`
	ConnName string `json:"connname,omitempty"`
}

// 无 block 的默认环境（New Agent / New Terminal 弹窗在目标无既有 block 时参考用）：
// 本地连接 = OS 基线 + waveshell 默认 + connection cmd:env；远端 = 仅 connection cmd:env delta。
type CommandGetDefaultEnvData struct {
	ConnName string `json:"connname,omitempty"`
}

type CommandGetBlockEnvRtnData struct {
	Env map[string]string `json:"env"`
}

type CommandDebugTermData struct {
	BlockId string `json:"blockid"`
	Size    int64  `json:"size"`
}

type CommandDebugTermRtnData struct {
	Offset int64  `json:"offset"`
	Data64 string `json:"data64"`
}

type PathCommandData struct {
	PathType     string `json:"pathtype"`
	Open         bool   `json:"open"`
	OpenExternal bool   `json:"openexternal"`
	TabId        string `json:"tabid"`
}

type ActivityDisplayType struct {
	Width    int     `json:"width"`
	Height   int     `json:"height"`
	DPR      float64 `json:"dpr"`
	Internal bool    `json:"internal,omitempty"`
}

type ActivityUpdate struct {
	FgMinutes           int                   `json:"fgminutes,omitempty"`
	ActiveMinutes       int                   `json:"activeminutes,omitempty"`
	OpenMinutes         int                   `json:"openminutes,omitempty"`
	WaveAIFgMinutes     int                   `json:"waveaifgminutes,omitempty"`
	WaveAIActiveMinutes int                   `json:"waveaiactiveminutes,omitempty"`
	NumTabs             int                   `json:"numtabs,omitempty"`
	NewTab              int                   `json:"newtab,omitempty"`
	NumBlocks           int                   `json:"numblocks,omitempty"`
	NumWindows          int                   `json:"numwindows,omitempty"`
	NumWS               int                   `json:"numws,omitempty"`
	NumWSNamed          int                   `json:"numwsnamed,omitempty"`
	NumSSHConn          int                   `json:"numsshconn,omitempty"`
	NumWSLConn          int                   `json:"numwslconn,omitempty"`
	NumMagnify          int                   `json:"nummagnify,omitempty"`
	TermCommandsRun     int                   `json:"termcommandsrun,omitempty"`
	NumPanics           int                   `json:"numpanics,omitempty"`
	NumAIReqs           int                   `json:"numaireqs,omitempty"`
	Startup             int                   `json:"startup,omitempty"`
	Shutdown            int                   `json:"shutdown,omitempty"`
	SetTabTheme         int                   `json:"settabtheme,omitempty"`
	BuildTime           string                `json:"buildtime,omitempty"`
	Displays            []ActivityDisplayType `json:"displays,omitempty"`
	Renderers           map[string]int        `json:"renderers,omitempty"`
	Blocks              map[string]int        `json:"blocks,omitempty"`
	WshCmds             map[string]int        `json:"wshcmds,omitempty"`
	Conn                map[string]int        `json:"conn,omitempty"`
}

type ConnExtData struct {
	ConnName   string `json:"connname"`
	LogBlockId string `json:"logblockid,omitempty"`
}

type CommandManualWshInstallData struct {
	ConnName        string `json:"connname"`
	ClientOs        string `json:"clientos"`
	ClientArch      string `json:"clientarch"`
	LocalWshPath    string `json:"localwshpath"`
	RemoteTempPath  string `json:"remotetemppath"`
	RemoteWshPath   string `json:"remotewshpath"`
	RemoteSshTarget string `json:"remotesshtarget"`
	Cmd             string `json:"cmd"`
}

type CommandConnServerInitData struct {
	ClientId string `json:"clientid"`
}

type FetchSuggestionsData struct {
	SuggestionType string `json:"suggestiontype"`
	Query          string `json:"query"`
	WidgetId       string `json:"widgetid"`
	ReqNum         int    `json:"reqnum"`
	FileCwd        string `json:"file:cwd,omitempty"`
	FileDirOnly    bool   `json:"file:dironly,omitempty"`
	FileConnection string `json:"file:connection,omitempty"`
}

type FetchSuggestionsResponse struct {
	ReqNum      int              `json:"reqnum"`
	Suggestions []SuggestionType `json:"suggestions"`
}

type SuggestionType struct {
	Type         string `json:"type"`
	SuggestionId string `json:"suggestionid"`
	Display      string `json:"display"`
	SubText      string `json:"subtext,omitempty"`
	Icon         string `json:"icon,omitempty"`
	IconColor    string `json:"iconcolor,omitempty"`
	IconSrc      string `json:"iconsrc,omitempty"`
	MatchPos     []int  `json:"matchpos,omitempty"`
	SubMatchPos  []int  `json:"submatchpos,omitempty"`
	Score        int    `json:"score,omitempty"`
	FileMimeType string `json:"file:mimetype,omitempty"`
	FilePath     string `json:"file:path,omitempty"`
	FileName     string `json:"file:name,omitempty"`
	UrlUrl       string `json:"url:url,omitempty"`
}

type CommandGetRTInfoData struct {
	ORef waveobj.ORef `json:"oref"`
}

type CommandSetRTInfoData struct {
	ORef   waveobj.ORef   `json:"oref"`
	Data   map[string]any `json:"data" tstype:"ObjRTInfo"`
	Delete bool           `json:"delete,omitempty"`
}

type CommandTermGetScrollbackLinesData struct {
	LineStart   int  `json:"linestart"`
	LineEnd     int  `json:"lineend"`
	LastCommand bool `json:"lastcommand"`
}

type CommandTermGetScrollbackLinesRtnData struct {
	TotalLines  int      `json:"totallines"`
	LineStart   int      `json:"linestart"`
	Lines       []string `json:"lines"`
	LastUpdated int64    `json:"lastupdated"`
}

type CommandTermUpdateAttachedJobData struct {
	BlockId string `json:"blockid"`
	JobId   string `json:"jobid,omitempty"`
}

type CommandElectronEncryptData struct {
	PlainText string `json:"plaintext"`
}

type CommandElectronEncryptRtnData struct {
	CipherText     string `json:"ciphertext"`
	StorageBackend string `json:"storagebackend"` // only returned for linux
}

type CommandElectronDecryptData struct {
	CipherText string `json:"ciphertext"`
}

type CommandElectronDecryptRtnData struct {
	PlainText      string `json:"plaintext"`
	StorageBackend string `json:"storagebackend"` // only returned for linux
}

type CommandStreamData struct {
	Id     string `json:"id"`  // streamid
	Seq    int64  `json:"seq"` // start offset (bytes)
	Data64 string `json:"data64,omitempty"`
	Eof    bool   `json:"eof,omitempty"`   // can be set with data or without
	Error  string `json:"error,omitempty"` // stream terminated with error
}

type CommandStreamAckData struct {
	Id     string `json:"id"`               // streamid
	Seq    int64  `json:"seq"`              // next expected byte
	RWnd   int64  `json:"rwnd"`             // receive window size
	Fin    bool   `json:"fin,omitempty"`    // observed end-of-stream (eof or error)
	Delay  int64  `json:"delay,omitempty"`  // ack delay in microseconds (from when data was received to when we sent out ack -- monotonic clock)
	Cancel bool   `json:"cancel,omitempty"` // used to cancel the stream
	Error  string `json:"error,omitempty"`  // reason for cancel (may only be set if cancel is true)
}

type StreamMeta struct {
	Id            string `json:"id"`   // streamid
	RWnd          int64  `json:"rwnd"` // initial receive window size
	ReaderRouteId string `json:"readerrouteid"`
	WriterRouteId string `json:"writerrouteid"`
}

type CommandAuthenticateToJobData struct {
	JobAccessToken string `json:"jobaccesstoken"`
}

type CommandAuthenticateJobManagerData struct {
	JobId        string `json:"jobid"`
	JobAuthToken string `json:"jobauthtoken"`
}

type CommandStartJobData struct {
	Cmd        string            `json:"cmd"`
	Args       []string          `json:"args"`
	Env        map[string]string `json:"env"`
	TermSize   waveobj.TermSize  `json:"termsize"`
	StreamMeta *StreamMeta       `json:"streammeta,omitempty"`
}

type CommandRemoteStartJobData struct {
	Cmd                string            `json:"cmd"`
	Args               []string          `json:"args"`
	Env                map[string]string `json:"env"`
	TermSize           waveobj.TermSize  `json:"termsize"`
	StreamMeta         *StreamMeta       `json:"streammeta,omitempty"`
	JobAuthToken       string            `json:"jobauthtoken"`
	JobId              string            `json:"jobid"`
	MainServerJwtToken string            `json:"mainserverjwttoken"`
	ClientId           string            `json:"clientid"`
	PublicKeyBase64    string            `json:"publickeybase64"`
}

type CommandRemoteReconnectToJobManagerData struct {
	JobId              string `json:"jobid"`
	JobAuthToken       string `json:"jobauthtoken"`
	MainServerJwtToken string `json:"mainserverjwttoken"`
	JobManagerPid      int    `json:"jobmanagerpid"`
	JobManagerStartTs  int64  `json:"jobmanagerstartts"`
}

type CommandRemoteReconnectToJobManagerRtnData struct {
	Success        bool   `json:"success"`
	JobManagerGone bool   `json:"jobmanagergone"`
	Error          string `json:"error,omitempty"`
}

type CommandRemoteDisconnectFromJobManagerData struct {
	JobId string `json:"jobid"`
}

type CommandRemoteTerminateJobManagerData struct {
	JobId             string `json:"jobid"`
	JobManagerPid     int    `json:"jobmanagerpid"`
	JobManagerStartTs int64  `json:"jobmanagerstartts"`
}

type CommandStartJobRtnData struct {
	CmdPid            int   `json:"cmdpid"`
	CmdStartTs        int64 `json:"cmdstartts"`
	JobManagerPid     int   `json:"jobmanagerpid"`
	JobManagerStartTs int64 `json:"jobmanagerstartts"`
}

type CommandJobPrepareConnectData struct {
	StreamMeta StreamMeta       `json:"streammeta"`
	Seq        int64            `json:"seq"`
	TermSize   waveobj.TermSize `json:"termsize"`
}

type CommandJobStartStreamData struct {
}

type CommandJobConnectRtnData struct {
	Seq         int64  `json:"seq"`
	StreamDone  bool   `json:"streamdone,omitempty"`
	StreamError string `json:"streamerror,omitempty"`
	HasExited   bool   `json:"hasexited,omitempty"`
	ExitCode    *int   `json:"exitcode,omitempty"`
	ExitSignal  string `json:"exitsignal,omitempty"`
	ExitErr     string `json:"exiterr,omitempty"`
}

type CommandJobCmdExitedData struct {
	JobId      string `json:"jobid"`
	ExitCode   *int   `json:"exitcode,omitempty"`
	ExitSignal string `json:"exitsignal,omitempty"`
	ExitErr    string `json:"exiterr,omitempty"`
	ExitTs     int64  `json:"exitts,omitempty"`
}

type CommandJobControllerStartJobData struct {
	ConnName string            `json:"connname"`
	JobKind  string            `json:"jobkind"`
	Cmd      string            `json:"cmd"`
	Args     []string          `json:"args"`
	Env      map[string]string `json:"env"`
	TermSize *waveobj.TermSize `json:"termsize,omitempty"`
}

type CommandJobControllerAttachJobData struct {
	JobId   string `json:"jobid"`
	BlockId string `json:"blockid"`
}

type JobManagerStatusUpdate struct {
	JobId            string `json:"jobid"`
	JobManagerStatus string `json:"jobmanagerstatus"`
}

type CommandWaveFileReadStreamData struct {
	ZoneId     string     `json:"zoneid"`
	Name       string     `json:"name"`
	StreamMeta StreamMeta `json:"streammeta"`
}

// see blockstore.go (WaveFile)
type WaveFileInfo struct {
	ZoneId    string   `json:"zoneid"`
	Name      string   `json:"name"`
	Opts      FileOpts `json:"opts"`
	CreatedTs int64    `json:"createdts"`
	Size      int64    `json:"size"`
	ModTs     int64    `json:"modts"`
	Meta      FileMeta `json:"meta"`
}

type CommandBadgeWatchPidData struct {
	Pid     int          `json:"pid"`
	ORef    waveobj.ORef `json:"oref"`
	BadgeId string       `json:"badgeid"`
}

type BlockJobStatusData struct {
	BlockId       string `json:"blockid"`
	JobId         string `json:"jobid"`
	Status        string `json:"status,omitempty" tstype:"null | \"init\" | \"connected\" | \"disconnected\" | \"done\""`
	VersionTs     int64  `json:"versionts"`
	DoneReason    string `json:"donereason,omitempty"`
	StartupError  string `json:"startuperror,omitempty"`
	CmdExitTs     int64  `json:"cmdexitts,omitempty"`
	CmdExitCode   *int   `json:"cmdexitcode,omitempty"`
	CmdExitSignal string `json:"cmdexitsignal,omitempty"`
}

type FocusedBlockData struct {
	BlockId                    string              `json:"blockid"`
	ViewType                   string              `json:"viewtype"`
	Controller                 string              `json:"controller"`
	ConnName                   string              `json:"connname"`
	BlockMeta                  waveobj.MetaMapType `json:"blockmeta"`
	TermJobStatus              *BlockJobStatusData `json:"termjobstatus,omitempty"`
	ConnStatus                 *ConnStatus         `json:"connstatus,omitempty"`
	TermShellIntegrationStatus string              `json:"termshellintegrationstatus,omitempty"`
	TermLastCommand            string              `json:"termlastcommand,omitempty"`
}

// ProcessInfo holds per-process information for the process viewer.
// Mem, MemPct, Cpu, and NumThreads are set to -1 when the data is unavailable
// (e.g. permission denied reading another user's process on macOS).
type ProcessInfo struct {
	Pid        int32   `json:"pid"`
	Ppid       int32   `json:"ppid,omitempty"`
	Command    string  `json:"command,omitempty"`
	Status     string  `json:"status,omitempty"`
	User       string  `json:"user,omitempty"`
	Mem        int64   `json:"mem"`        // resident set size in bytes; -1 if unavailable
	MemPct     float64 `json:"mempct"`     // memory percent; -1 if unavailable
	Cpu        float64 `json:"cpu"`        // cpu percent; -1 if unavailable
	NumThreads int32   `json:"numthreads"` // -1 if unavailable
	Gone       bool    `json:"gone,omitempty"`
}

type ProcessSummary struct {
	Total    int     `json:"total"`
	Load1    float64 `json:"load1,omitempty"`
	Load5    float64 `json:"load5,omitempty"`
	Load15   float64 `json:"load15,omitempty"`
	MemTotal uint64  `json:"memtotal,omitempty"`
	MemUsed  uint64  `json:"memused,omitempty"`
	MemFree  uint64  `json:"memfree,omitempty"`
	NumCPU   int     `json:"numcpu,omitempty"`
	CpuSum   float64 `json:"cpusum,omitempty"`
}

type ProcessListResponse struct {
	Processes     []ProcessInfo  `json:"processes"`
	Summary       ProcessSummary `json:"summary"`
	Ts            int64          `json:"ts"`
	HasCPU        bool           `json:"hascpu,omitempty"`
	Platform      string         `json:"platform,omitempty"`
	TotalCount    int            `json:"totalcount,omitempty"`
	FilteredCount int            `json:"filteredcount,omitempty"`
}

type CommandRemoteProcessListData struct {
	WidgetId   string `json:"widgetid,omitempty"`
	SortBy     string `json:"sortby,omitempty"`
	SortDesc   bool   `json:"sortdesc,omitempty"`
	Start      int    `json:"start,omitempty"`
	Limit      int    `json:"limit,omitempty"`
	TextSearch string `json:"textsearch,omitempty"`
	// LastPidOrder, when set, ignores SortBy/SortDesc/TextSearch and returns processes in the order
	// they were returned in the previous request for this WidgetId (with Gone=true for dead pids).
	LastPidOrder bool `json:"lastpidorder,omitempty"`
	// KeepAlive, when set, overrides all other fields and simply keeps the backend cache alive (returns nil).
	KeepAlive bool `json:"keepalive,omitempty"`
}

type CommandRemoteProcessSignalData struct {
	Pid    int32  `json:"pid"`
	Signal string `json:"signal"`
}

type CommandRemoteFileSearchData struct {
	Path          string `json:"path"`
	Query         string `json:"query"`
	Limit         int    `json:"limit,omitempty"`
	MaxFileSize   int64  `json:"maxfilesize,omitempty"`
	IncludeHidden bool   `json:"includehidden,omitempty"`
}

type FileSearchMatch struct {
	Path       string `json:"path"`
	RelPath    string `json:"relpath,omitempty"`
	LineNumber int    `json:"linenumber"`
	LineText   string `json:"linetext"`
}

type CommandRemoteFileSearchRtnData struct {
	Matches   []FileSearchMatch `json:"matches,omitempty"`
	Truncated bool              `json:"truncated,omitempty"`
}

type CommandRemoteFileNameSearchData struct {
	Path          string `json:"path"`
	Query         string `json:"query"`
	Limit         int    `json:"limit,omitempty"`
	IncludeHidden bool   `json:"includehidden,omitempty"`
}

type FileNameSearchMatch struct {
	Path    string `json:"path"`
	RelPath string `json:"relpath,omitempty"`
	IsDir   bool   `json:"isdir,omitempty"`
}

type CommandRemoteFileNameSearchRtnData struct {
	Matches   []FileNameSearchMatch `json:"matches,omitempty"`
	Truncated bool                  `json:"truncated,omitempty"`
}

// wshrpc.VcsBranchInfo
type VcsBranchInfo struct {
	Name      string `json:"name"`
	Hash      string `json:"hash,omitempty"`
	IsCurrent bool   `json:"iscurrent,omitempty"`
	Ahead     int    `json:"ahead,omitempty"`
	Behind    int    `json:"behind,omitempty"`
	IsRemote  bool   `json:"isremote,omitempty"`
}

// wshrpc.CommandRemoteVcsBranchListData
type CommandRemoteVcsBranchListData struct {
	RepoType string `json:"repotype"`
	RepoPath string `json:"repopath"`
}

type CommandRemoteVcsSwitchBranchData struct {
	RepoType string `json:"repotype"`
	RepoPath string `json:"repopath"`
	Branch   string `json:"branch"`
}

type RemoteVcsSwitchBranchRtnData struct {
	RepoPath string `json:"repopath"`
	Branch   string `json:"branch,omitempty"`
	Error    string `json:"error,omitempty"`
}

// wshrpc.CommandRemoteVcsCreateBranchData
// CreateBranch creates a new branch at the current HEAD (or an optional start point),
// then checks it out. For git repositories only.
type CommandRemoteVcsCreateBranchData struct {
	RepoType   string `json:"repotype"`
	RepoPath   string `json:"repopath"`
	Branch     string `json:"branch"`
	StartPoint string `json:"startpoint,omitempty"`
}

type RemoteVcsCreateBranchRtnData struct {
	RepoPath string `json:"repopath"`
	Branch   string `json:"branch,omitempty"`
	Error    string `json:"error,omitempty"`
}

// wshrpc.CommandRemoteVcsDeleteBranchData
// DeleteBranch removes a local branch that is not currently checked out.
// For git repositories only.
type CommandRemoteVcsDeleteBranchData struct {
	RepoType string `json:"repotype"`
	RepoPath string `json:"repopath"`
	Branch   string `json:"branch"`
}

type RemoteVcsDeleteBranchRtnData struct {
	RepoPath string `json:"repopath"`
	Branch   string `json:"branch,omitempty"`
	Error    string `json:"error,omitempty"`
}

// wshrpc.RemoteVcsBranchListRtnData
type RemoteVcsBranchListRtnData struct {
	RepoPath string          `json:"repopath"`
	RepoType string          `json:"repotype"`
	Current  string          `json:"current,omitempty"`
	Local    []VcsBranchInfo `json:"local,omitempty"`
	Remote   []VcsBranchInfo `json:"remote,omitempty"`
	Error    string          `json:"error,omitempty"`
}

// wshrpc.VcsPipelineRunInfo
type VcsPipelineRunInfo struct {
	Id         int64  `json:"id"`
	Name       string `json:"name,omitempty"`
	Branch     string `json:"branch,omitempty"`
	Status     string `json:"status"`
	Conclusion string `json:"conclusion,omitempty"`
	Commit     string `json:"commit,omitempty"`
	Author     string `json:"author,omitempty"`
	StartedAt  string `json:"startedat,omitempty"`
	EndedAt    string `json:"endedat,omitempty"`
	Url        string `json:"url,omitempty"`
}

// wshrpc.CommandRemoteVcsPipelineListData
type CommandRemoteVcsPipelineListData struct {
	RepoType string `json:"repotype"`
	RepoPath string `json:"repopath"`
	Limit    int    `json:"limit,omitempty"`
}

// wshrpc.RemoteVcsPipelineListRtnData
type RemoteVcsPipelineListRtnData struct {
	RepoPath string               `json:"repopath"`
	RepoType string               `json:"repotype"`
	Runs     []VcsPipelineRunInfo `json:"runs,omitempty"`
	Error    string               `json:"error,omitempty"`
}

// wshrpc.CommandRemoteVcsRepositoriesData
type CommandRemoteVcsRepositoriesData struct {
	Path          string `json:"path"`
	StatusLimit   int    `json:"statuslimit,omitempty"`
	ScanDepth     int    `json:"scandepth,omitempty"`
	IncludeParent bool   `json:"includeparent,omitempty"`
}

type VcsFileStatus struct {
	Path      string `json:"path"`
	Code      string `json:"code"`
	Staged    bool   `json:"staged,omitempty"`
	Untracked bool   `json:"untracked,omitempty"`
}

type VcsRemoteState struct {
	Upstream string          `json:"upstream,omitempty"`
	Ahead    int             `json:"ahead,omitempty"`
	Behind   int             `json:"behind,omitempty"`
	Incoming []VcsCommitInfo `json:"incoming,omitempty"`
	Outgoing []VcsCommitInfo `json:"outgoing,omitempty"`
	Files    []VcsFileStatus `json:"files,omitempty"`
	Error    string          `json:"error,omitempty"`
}

type VcsRepositoryInfo struct {
	RepoId    string          `json:"repoid"`
	RepoType  string          `json:"repotype"`
	RootPath  string          `json:"rootpath"`
	Name      string          `json:"name"`
	Branch    string          `json:"branch,omitempty"`
	RemoteUrl string          `json:"remoteurl,omitempty"`
	BrowseUrl string          `json:"browseurl,omitempty"`
	Remote    *VcsRemoteState `json:"remote,omitempty"`
	Status    []VcsFileStatus `json:"status,omitempty"`
	StatusErr string          `json:"statuserr,omitempty"`
}

type RemoteVcsRepositoriesRtnData struct {
	BasePath     string              `json:"basepath"`
	Repositories []VcsRepositoryInfo `json:"repositories"`
	Error        string              `json:"error,omitempty"`
}

type CommandRemoteVcsResolvePathData struct {
	Path string `json:"path"`
}

type RemoteVcsResolvePathRtnData struct {
	Path         string              `json:"path"`
	BasePath     string              `json:"basepath,omitempty"`
	Matched      bool                `json:"matched,omitempty"`
	Repositories []VcsRepositoryInfo `json:"repositories,omitempty"`
	RepoId       string              `json:"repoid,omitempty"`
	RepoType     string              `json:"repotype,omitempty"`
	RepoPath     string              `json:"repopath,omitempty"`
	RepoName     string              `json:"reponame,omitempty"`
	Error        string              `json:"error,omitempty"`
}

type CommandRemoteVcsCommitsData struct {
	RepoType string `json:"repotype"`
	RepoPath string `json:"repopath"`
	Limit    int    `json:"limit,omitempty"`
	Offset   int    `json:"offset,omitempty"`
	Since    string `json:"since,omitempty"`
	Until    string `json:"until,omitempty"`
	Keyword  string `json:"keyword,omitempty"`
}

type VcsCommitInfo struct {
	Hash        string   `json:"hash,omitempty"`
	Author      string   `json:"author,omitempty"`
	AuthorEmail string   `json:"authoremail,omitempty"`
	Date        string   `json:"date,omitempty"`
	Subject     string   `json:"subject,omitempty"`
	Parents     []string `json:"parents,omitempty"`
	Refs        []string `json:"refs,omitempty"`
}

type RemoteVcsCommitsRtnData struct {
	RepoPath string          `json:"repopath"`
	RepoType string          `json:"repotype"`
	Commits  []VcsCommitInfo `json:"commits"`
	Offset   int             `json:"offset,omitempty"`
	Limit    int             `json:"limit,omitempty"`
	HasMore  bool            `json:"hasmore,omitempty"`
	Error    string          `json:"error,omitempty"`
}

type CommandRemoteVcsCommitFilesData struct {
	RepoType string `json:"repotype"`
	RepoPath string `json:"repopath"`
	Revision string `json:"revision"`
	FilePath string `json:"filepath,omitempty"`
}

type VcsCommitFileInfo struct {
	Path    string `json:"path"`
	Code    string `json:"code,omitempty"`
	Added   int    `json:"added,omitempty"`
	Deleted int    `json:"deleted,omitempty"`
}

type RemoteVcsCommitFilesRtnData struct {
	RepoPath string              `json:"repopath"`
	RepoType string              `json:"repotype"`
	Revision string              `json:"revision"`
	Files    []VcsCommitFileInfo `json:"files"`
	Error    string              `json:"error,omitempty"`
}

type CommandRemoteVcsCommitData struct {
	RepoType string   `json:"repotype"`
	RepoPath string   `json:"repopath"`
	Message  string   `json:"message"`
	Files    []string `json:"files"`
}

type RemoteVcsCommitRtnData struct {
	Success bool   `json:"success"`
	Output  string `json:"output,omitempty"`
	Error   string `json:"error,omitempty"`
}

type CommandRemoteVcsSyncData struct {
	RepoType string `json:"repotype"`
	RepoPath string `json:"repopath"`
	Action   string `json:"action,omitempty"`
}

type RemoteVcsSyncRtnData struct {
	Success bool   `json:"success"`
	Output  string `json:"output,omitempty"`
	Error   string `json:"error,omitempty"`
}

type CommandRemoteVcsFileHistoryData struct {
	RepoType string `json:"repotype"`
	RepoPath string `json:"repopath"`
	FilePath string `json:"filepath"`
	Limit    int    `json:"limit,omitempty"`
}

type RemoteVcsFileHistoryRtnData struct {
	RepoPath string          `json:"repopath"`
	RepoType string          `json:"repotype"`
	FilePath string          `json:"filepath"`
	Commits  []VcsCommitInfo `json:"commits"`
	Error    string          `json:"error,omitempty"`
}

type CommandRemoteVcsFileDiffData struct {
	RepoType string `json:"repotype"`
	RepoPath string `json:"repopath"`
	FilePath string `json:"filepath"`
	Revision string `json:"revision,omitempty"`
}

type RemoteVcsFileDiffRtnData struct {
	RepoPath string  `json:"repopath"`
	RepoType string  `json:"repotype"`
	FilePath string  `json:"filepath"`
	Diff     string  `json:"diff"`
	Original *string `json:"original,omitempty"`
	Modified *string `json:"modified,omitempty"`
	Error    string  `json:"error,omitempty"`
}

// lightweight stat for the composer bar: branch + added/removed/files
type CommandRemoteVcsStatData struct {
	Path string `json:"path"`
}

type RemoteVcsStatRtnData struct {
	Branch  string `json:"branch,omitempty"`
	Added   int    `json:"added"`
	Removed int    `json:"removed"`
	Files   int    `json:"files"`
	Error   string `json:"error,omitempty"`
}

// ---------------------------------------------------------------------------
// Federated Hub (CommonText + Hero Memory + Project Markdown)
// ---------------------------------------------------------------------------

type HubSourceSpec struct {
	Id        string `json:"id"`
	Name      string `json:"name"`
	Short     string `json:"short"`
	Kind      string `json:"kind"`      // native | project-file | hero-file
	Ownership string `json:"ownership"` // managed | external
	Project   string `json:"project,omitempty"`
	Path      string `json:"path"`
	Parser    string `json:"parser"`
	Writeback string `json:"writeback"`
	Count     int    `json:"count,omitempty"`
}

type HubWritebackDiff struct {
	File   string `json:"file"`
	Before string `json:"before"`
	After  string `json:"after"`
}

type HubActionDef struct {
	Key          string `json:"key"`
	Label        string `json:"label"`
	Primary      bool   `json:"primary,omitempty"`
	Danger       bool   `json:"danger,omitempty"`
	NextStatus   string `json:"nextStatus,omitempty"`
	TriggersHero bool   `json:"triggersHero,omitempty"`
}

type HubEngineeringMeta struct {
	ItemId        string            `json:"itemId,omitempty"`
	ItemType      string            `json:"itemType,omitempty"`
	Priority      string            `json:"priority,omitempty"`
	Severity      string            `json:"severity,omitempty"`
	Subsystem     string            `json:"subsystem,omitempty"`
	MappedBy      string            `json:"mappedBy,omitempty"`
	GateState     string            `json:"gateState,omitempty"`
	RunState      string            `json:"runState,omitempty"`
	ParkReason    string            `json:"parkReason,omitempty"`
	Gates         map[string]string `json:"gates,omitempty"`
	Ask           string            `json:"ask,omitempty"`
	Options       []string          `json:"options,omitempty"`
	Touch         []string          `json:"touch,omitempty"`
	TrellisTask   string            `json:"trellisTask,omitempty"`
	MatchedSpecs  []string          `json:"matchedSpecs,omitempty"`
	ProveEvidence string            `json:"proveEvidence,omitempty"`
	PrdDrift      bool              `json:"prdDrift,omitempty"`
	ActiveBlockId string            `json:"activeBlockId,omitempty"`
}

type HubRecord struct {
	Id            string              `json:"id"`
	Title         string              `json:"title"`
	Type          string              `json:"type"`
	SourceId      string              `json:"sourceId"`
	Project       string              `json:"project,omitempty"`
	HeroId        string              `json:"heroId,omitempty"`
	Status        string              `json:"status"`
	Risk          string              `json:"risk,omitempty"`
	PendingReview bool                `json:"pendingReview,omitempty"`
	SourceUri     string              `json:"sourceUri"`
	LineHash      string              `json:"lineHash,omitempty"`
	Rev           int64               `json:"rev"`
	Summary       string              `json:"summary,omitempty"`
	Body          string              `json:"body,omitempty"`
	Diff          *HubWritebackDiff   `json:"diff,omitempty"`
	Tags          []string            `json:"tags,omitempty"`
	UpdatedAt     string              `json:"updatedAt,omitempty"`
	Actions       []HubActionDef      `json:"actions,omitempty"`
	Engineering   *HubEngineeringMeta `json:"engineering,omitempty"`
}

type HubListRequest struct {
	SourceId    string `json:"sourceId,omitempty"`
	Project     string `json:"project,omitempty"`
	Type        string `json:"type,omitempty"`
	Status      string `json:"status,omitempty"`
	HeroId      string `json:"heroId,omitempty"`
	PendingOnly bool   `json:"pendingOnly,omitempty"`
	Query       string `json:"query,omitempty"`
}

type HubApplyRequest struct {
	RecordId     string `json:"recordId"`
	ActionKey    string `json:"actionKey"`
	HeroId       string `json:"heroId,omitempty"`
	EditText     string `json:"editText,omitempty"`
	ExpectedHash string `json:"expectedHash,omitempty"`
	ExpectedRev  int64  `json:"expectedRev,omitempty"`
	Actor        string `json:"actor,omitempty"`
	Confirm      bool   `json:"confirm,omitempty"`
}

type HubApplyResult struct {
	RecordId        string            `json:"recordId"`
	SourceId        string            `json:"sourceId"`
	ActionKey       string            `json:"actionKey"`
	DryRun          bool              `json:"dryRun"`
	Changed         bool              `json:"changed"`
	Status          string            `json:"status"`
	SourceUri       string            `json:"sourceUri"`
	Diff            *HubWritebackDiff `json:"diff,omitempty"`
	TriggeredHeroId string            `json:"triggeredHeroId,omitempty"`
	TriggeredRunId  string            `json:"triggeredRunId,omitempty"`
	TriggerSkipped  string            `json:"triggerSkipped,omitempty"`
}

type HubProposeMountRequest struct {
	Id      string `json:"id"`
	Name    string `json:"name,omitempty"`
	Kind    string `json:"kind,omitempty"`
	Project string `json:"project,omitempty"`
	Path    string `json:"path"`
	Reason  string `json:"reason,omitempty"`
	Actor   string `json:"actor,omitempty"`
	HeroId  string `json:"heroId,omitempty"`
}

// HubLayoutViewSpec is the flat RPC DTO for a configured declarative Hub layout
// view (mirrors wconfig.HubViewConfigType in settings hub:views, Pack A3).
type HubLayoutViewSpec struct {
	Id      string            `json:"id"`
	Title   string            `json:"title"`
	Icon    string            `json:"icon,omitempty"`
	Layout  string            `json:"layout"` // cockpit | capmap | deck | approval | table | inbox
	Project string            `json:"project,omitempty"`
	Filter  map[string]string `json:"filter,omitempty"`
	Order   int               `json:"order,omitempty"`
	Pinned  bool              `json:"pinned,omitempty"`
}

// HubProposeViewRequest queues a view_mount proposal for human approval; it
// never writes settings hub:views directly.
type HubProposeViewRequest struct {
	Id      string            `json:"id"`
	Title   string            `json:"title"`
	Icon    string            `json:"icon,omitempty"`
	Layout  string            `json:"layout"`
	Project string            `json:"project,omitempty"`
	Filter  map[string]string `json:"filter,omitempty"`
	Order   int               `json:"order,omitempty"`
	Pinned  bool              `json:"pinned,omitempty"`
	Reason  string            `json:"reason,omitempty"`
	Actor   string            `json:"actor,omitempty"`
	HeroId  string            `json:"heroId,omitempty"`
}

// HubProposeSedimentRequest queues a G8 dual-proposal sedimentation (spec
// patch + CommonText draft) for human approval. SpecFilePath must be relative
// and strictly inside .trellis/spec/; SpecPatch is the exact bytes appended
// on approval (nothing is written before then).
type HubProposeSedimentRequest struct {
	Id              string   `json:"id"`
	Verdict         string   `json:"verdict"`
	SpecFilePath    string   `json:"specFilePath"`
	SpecPatch       string   `json:"specPatch"`
	CommonTextTitle string   `json:"commonTextTitle,omitempty"`
	CommonTextBody  string   `json:"commonTextBody,omitempty"`
	CommonTextTags  []string `json:"commonTextTags,omitempty"`
	RepoRoot        string   `json:"repoRoot,omitempty"`
	Reason          string   `json:"reason,omitempty"`
	Actor           string   `json:"actor,omitempty"`
	HeroId          string   `json:"heroId,omitempty"`
}

// HubViewSpec is the wire shape of one agent-built data view (Pack P6b hub:views).
type HubViewSpec struct {
	Id          string     `json:"id"`
	Title       string     `json:"title"`
	Summary     string     `json:"summary,omitempty"`
	Columns     []string   `json:"columns"`
	Rows        [][]string `json:"rows"`
	SourceAgent string     `json:"sourceAgent,omitempty"`
	Tags        []string   `json:"tags,omitempty"`
	Status      string     `json:"status"` // pending | approved | rejected
	Rev         int64      `json:"rev"`
	CreatedAt   string     `json:"createdAt"`
	UpdatedAt   string     `json:"updatedAt"`
}

// HubViewSubmitRequest is the agent-side creation path. It deliberately has
// no status field: a submitted view is always born pending (the one-way
// human-approval gate mirrors the CommonText pendingreview precedent).
type HubViewSubmitRequest struct {
	Id          string     `json:"id"`
	Title       string     `json:"title"`
	Summary     string     `json:"summary,omitempty"`
	Columns     []string   `json:"columns"`
	Rows        [][]string `json:"rows"`
	SourceAgent string     `json:"sourceAgent,omitempty"`
	Tags        []string   `json:"tags,omitempty"`
}

type HubViewListRequest struct {
	Status string `json:"status,omitempty"` // empty = all views
}

type HubViewReviewRequest struct {
	ViewId  string `json:"viewId"`
	Approve bool   `json:"approve"`
}

type MorningBriefInstallRequest struct {
	// Empty for now: the hero root follows the production resolution chain.
}

type MorningBriefInstallResult struct {
	HeroId          string `json:"heroId"`
	HeroDir         string `json:"heroDir"`
	TaskId          string `json:"taskId"`
	ScheduleTime    string `json:"scheduleTime"`
	PreviewMarkdown string `json:"previewMarkdown"`
}

// ---------------------------------------------------------------------------
// Session DAG (ADE control plane A6 part 2)
// ---------------------------------------------------------------------------

// SessionDAGRuleDTO is the flat RPC projection of a persisted
// sessionwatch.SessionDAGRule.
type SessionDAGRuleDTO struct {
	Id              string `json:"id"`
	WaitSessionId   string `json:"waitSessionId"`
	WaitOutcome     string `json:"waitOutcome"`               // done | failed | any
	ThenAction      string `json:"thenAction"`                // hero-dispatch | hub-enqueue
	TargetHeroId    string `json:"targetHeroId,omitempty"`
	PromptText      string `json:"promptText,omitempty"`
	OnFailureAction string `json:"onFailureAction,omitempty"` // default hub-enqueue
	Status          string `json:"status"`                    // armed | fired | failed_escalated | cancelled
	CreatedAt       string `json:"createdAt,omitempty"`
	FiredAt         string `json:"firedAt,omitempty"`
}

// SessionDAGCreateRequest creates (validates and persists) one armed DAG
// rule. An armed rule with the same id is rejected.
type SessionDAGCreateRequest struct {
	Id              string `json:"id"`
	WaitSessionId   string `json:"waitSessionId"`
	WaitOutcome     string `json:"waitOutcome"`               // done | failed | any (default done)
	ThenAction      string `json:"thenAction"`                // hero-dispatch | hub-enqueue (default hero-dispatch)
	TargetHeroId    string `json:"targetHeroId,omitempty"`
	PromptText      string `json:"promptText,omitempty"`
	OnFailureAction string `json:"onFailureAction,omitempty"` // default hub-enqueue
}

// SessionDAGListRequest lists persisted rules (all statuses); an optional
// waitSessionId filter narrows to one upstream session.
type SessionDAGListRequest struct {
	WaitSessionId string `json:"waitSessionId,omitempty"`
}

// SessionDAGListResult is the list response.
type SessionDAGListResult struct {
	Rules []SessionDAGRuleDTO `json:"rules"`
}

// SessionDAGCancelRequest disarms one armed rule by id.
type SessionDAGCancelRequest struct {
	Id string `json:"id"`
}

// ---------------------------------------------------------------------------
// Hero Bot dual-mode conversation thread (Phase 2)
// ---------------------------------------------------------------------------

type HeroChatTurn struct {
	Role      string `json:"role"`
	Text      string `json:"text"`
	Timestamp int64  `json:"timestamp"`
	SessionId string `json:"sessionId,omitempty"`
	RunId     string `json:"runId,omitempty"`
	TurnCount int    `json:"turnCount,omitempty"`
}

type HeroChatGetRequest struct {
	HeroId string `json:"heroId"`
}

type HeroChatSendRequest struct {
	HeroId       string `json:"heroId"`
	Message      string `json:"message"`
	Source       string `json:"source,omitempty"`
	Provider     string `json:"provider,omitempty"`
	Model        string `json:"model,omitempty"`
	ProjectPath  string `json:"projectPath,omitempty"`
	ResetSession bool   `json:"resetSession,omitempty"`
}

type HeroChatState struct {
	HeroId        string            `json:"heroId"`
	ActiveRun     *AgentRunSnapshot `json:"activeRun,omitempty"`
	LastSessionId string            `json:"lastSessionId,omitempty"`
	Source        string            `json:"source,omitempty"`
	Provider      string            `json:"provider,omitempty"`
	Model         string            `json:"model,omitempty"`
	Continued     string            `json:"continued,omitempty"` // warm-run | resumed-session | fresh-with-digest | fresh | reset
	Turns         []HeroChatTurn    `json:"turns,omitempty"`
	StreamingText string            `json:"streamingText,omitempty"`
	UpdatedAt     int64             `json:"updatedAt,omitempty"`
}

// ---------------------------------------------------------------------------
// FileWatch (INBOX L69): external file-watch -> Hero wake rules.
// ---------------------------------------------------------------------------

type FileWatchAddRequest struct {
	Id         string `json:"id,omitempty"`
	Path       string `json:"path"`
	HeroId     string `json:"heroId"`
	Prompt     string `json:"prompt,omitempty"`
	DebounceMs int    `json:"debounceMs,omitempty"`
}

type FileWatchStatsDTO struct {
	FiredCount      int    `json:"firedCount"`
	CoalescedCount  int    `json:"coalescedCount"`
	UnchangedCount  int    `json:"unchangedCount"`
	SkippedCooldown int    `json:"skippedCooldown"`
	LastFiredAt     string `json:"lastFiredAt,omitempty"`
	LastHash        string `json:"lastHash,omitempty"`
	LastRunId       string `json:"lastRunId,omitempty"`
	LastError       string `json:"lastError,omitempty"`
}

type FileWatchInfoDTO struct {
	Id         string            `json:"id"`
	Path       string            `json:"path"`
	HeroId     string            `json:"heroId"`
	Prompt     string            `json:"prompt,omitempty"`
	DebounceMs int               `json:"debounceMs"`
	CreatedAt  string            `json:"createdAt"`
	Stats      FileWatchStatsDTO `json:"stats"`
}

type FileWatchListRequest struct {
	HeroId string `json:"heroId,omitempty"`
}

type FileWatchListResult struct {
	Watches []FileWatchInfoDTO `json:"watches"`
}

type FileWatchCancelRequest struct {
	Id string `json:"id"`
}

type FileWatchCancelResult struct {
	Id      string `json:"id"`
	Removed bool   `json:"removed"`
}

// ---------------------------------------------------------------------------
// HeroSend (Pack HC-1 / L67): directed Hero messaging guarded by TriggerDispatcher.
// ---------------------------------------------------------------------------

type HeroSendRequest struct {
	HeroId     string `json:"heroId"`
	FromHeroId string `json:"fromHeroId,omitempty"`
	Message    string `json:"message"`
	AsInbox    bool   `json:"asInbox,omitempty"`
}

type HeroSendResult struct {
	HeroId    string `json:"heroId"`
	RunId     string `json:"runId,omitempty"`
	Mode      string `json:"mode"` // "wake" | "inbox"
	SkippedBy string `json:"skippedBy,omitempty"`
}

// ---------------------------------------------------------------------------
// Walkthrough (L65 Option 2 Step 1): app-wide guided code walkthrough overlay.
// ---------------------------------------------------------------------------

type WalkthroughVar struct {
	Name    string `json:"name"`
	Value   string `json:"value"`
	Prev    string `json:"prev,omitempty"`
	Changed bool   `json:"changed,omitempty"`
}

type WalkthroughStep struct {
	Id          string           `json:"id"`
	Title       string           `json:"title,omitempty"`
	File        string           `json:"file"`
	Line        int              `json:"line"`
	EndLine     int              `json:"endLine,omitempty"`
	Note        string           `json:"note,omitempty"`
	Explanation string           `json:"explanation"`
	Vars        []WalkthroughVar `json:"vars,omitempty"`
	Timestamp   string           `json:"timestamp,omitempty"`
}

type WalkthroughEvent struct {
	Action    string            `json:"action"` // "show" | "goto" | "clear"
	SessionId string            `json:"sessionId,omitempty"`
	Title     string            `json:"title,omitempty"`
	Step      *WalkthroughStep  `json:"step,omitempty"`
	Index     *int              `json:"index,omitempty"`
	Total     *int              `json:"total,omitempty"`
	Steps     []WalkthroughStep `json:"steps,omitempty"`
}
