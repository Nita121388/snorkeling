// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wconfig

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/util/fileutil"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig/defaultconfig"
)

const SettingsFile = "settings.json"
const ConnectionsFile = "connections.json"
const ProfilesFile = "profiles.json"

var configWriteLock sync.Mutex

const AnySchema = `
{
  "type": "object",
  "additionalProperties": true
}
`

// old AI Widget presets (deprecated)
type AiSettingsType struct {
	AiClear         bool    `json:"ai:*,omitempty"`
	AiPreset        string  `json:"ai:preset,omitempty"`
	AiApiType       string  `json:"ai:apitype,omitempty"`
	AiBaseURL       string  `json:"ai:baseurl,omitempty"`
	AiApiToken      string  `json:"ai:apitoken,omitempty"`
	AiName          string  `json:"ai:name,omitempty"`
	AiModel         string  `json:"ai:model,omitempty"`
	AiOrgID         string  `json:"ai:orgid,omitempty"`
	AIApiVersion    string  `json:"ai:apiversion,omitempty"`
	AiMaxTokens     float64 `json:"ai:maxtokens,omitempty"`
	AiTimeoutMs     float64 `json:"ai:timeoutms,omitempty"`
	AiProxyUrl      string  `json:"ai:proxyurl,omitempty"`
	AiFontSize      float64 `json:"ai:fontsize,omitempty"`
	AiFixedFontSize float64 `json:"ai:fixedfontsize,omitempty"`
	DisplayName     string  `json:"display:name,omitempty"`
	DisplayOrder    float64 `json:"display:order,omitempty"`
}

// AgentModelConfigType is one selectable model for an agent profile. It is part of the
// agent catalog contract (see .trellis/spec/snorkeling-docs/backend/agent-catalog-contract.md).
type AgentModelConfigType struct {
	Id       string `json:"id"`
	Label    string `json:"label,omitempty"`
	Provider string `json:"provider,omitempty"`
	Default  bool   `json:"default,omitempty"`
}

// AgentGateDetectorConfigType is the startup-gate recognition policy
// (design/plans/agent-tui-startup-gate-and-control-2026-12-07.md §4.6/§4.8).
// Scripts are OFF unless EnableScripts is set (D3); AutoSkipKinds is the
// explicit opt-in for controlled key automation (D2: default ask_user).
type AgentGateDetectorConfigType struct {
	EnableScripts   bool     `json:"enablescripts,omitempty"`
	Scripts         []string `json:"scripts,omitempty"`
	AutoSkipKinds   []string `json:"autoskipkinds,omitempty"`
	ScriptTimeoutMs int      `json:"scripttimeoutms,omitempty"`
}

type AgentProfileConfigType struct {
	Label     string                 `json:"label,omitempty"`
	Cmd       string                 `json:"cmd,omitempty"`
	Args      []string               `json:"args,omitempty"`
	Model     string                 `json:"model,omitempty"`
	Models    []AgentModelConfigType `json:"models,omitempty"`
	ModelFlag string                 `json:"modelflag,omitempty"`
	CmdEnv    map[string]string      `json:"env,omitempty"`
	// Disabled hides this agent from launch/creation/probe/hook-prompt surfaces
	// while keeping AI Sessions scanning, listing, and filtering unaffected.
	Disabled bool `json:"disabled,omitempty"`
}

// AgentSessionProviderColumnsType maps SessionSummary fields onto the source
// table's column names for a declarative session provider. Every column except
// "id" may be missing/empty: an unknown or renamed column then only loses that
// one field instead of breaking the whole scan.
type AgentSessionProviderColumnsType struct {
	ID       string `json:"id,omitempty"`
	Title    string `json:"title,omitempty"`
	Updated  string `json:"updated,omitempty"`
	Created  string `json:"created,omitempty"`
	Project  string `json:"project,omitempty"`
	ParentID string `json:"parentid,omitempty"`
	// Status maps the run-state column (a value containing "RUNNING" marks the
	// session as running; see normalizeRunState in pkg/aisessions).
	Status string `json:"status,omitempty"`
}

// AgentSessionProviderConfigType declares one external agent session store so
// the AI Sessions scanner can list its conversations without a code change or a
// release. It is an additive channel: the four compile-time providers
// (codex/claude/opencode/pi) are unaffected.
//
// Only type "sqlite" exists today, and it deliberately accepts a fixed
// table + column mapping instead of arbitrary SQL: a schema change upstream is
// a user-editable config fix, and there is no query surface to sanitize.
type AgentSessionProviderConfigType struct {
	// Label is the user-facing source name (filter panel / source badge).
	// Empty falls back to the config key.
	Label string `json:"label,omitempty"`
	// Type is the reader backend; an unknown value makes the entry a no-op
	// rather than an error.
	Type string `json:"type,omitempty" jsonschema:"enum=sqlite"`
	// DB is the sqlite file holding the conversation list. A leading "~" is
	// expanded.
	DB string `json:"db,omitempty"`
	// Table is the table (or view) the list rows come from.
	Table string `json:"table,omitempty"`
	// Disabled removes this entry (including the built-in default of the same
	// key) from the scan.
	Disabled bool `json:"disabled,omitempty"`
	// Columns maps summary fields to column names; only "id" is required.
	Columns AgentSessionProviderColumnsType `json:"columns,omitempty"`
	// ListLimit caps one List() query (default 2000).
	ListLimit int `json:"listlimit,omitempty"`
}

// AgentPropertyDefType is one entry in the global Notion-style property schema
// (settings.json -> "agent:propertyschema"). It defines a reusable property:
// its key, label, type, selectable options and display order. Session values
// live separately in SessionSummary.Props.
type AgentPropertyDefType struct {
	Key           string   `json:"key,omitempty"`
	Name          string   `json:"name,omitempty"`
	Type          string   `json:"type,omitempty" jsonschema:"enum=text,enum=number,enum=select,enum=multi_select,enum=date,enum=person,enum=checkbox,enum=url,enum=formula,enum=relation,enum=created_time,enum=updated_time"`
	Options       []string `json:"options,omitempty"`
	Order         int      `json:"order,omitempty"`
	AIManaged     bool     `json:"aiManaged,omitempty"`
	AIInstruction string   `json:"aiInstruction,omitempty"`
	// Scope limits which sessions see this definition: "" = all sessions
	// (global template, the legacy default), "agent:<source>" = only sessions
	// from that agent (e.g. "agent:pi"). Session values live per-session
	// regardless; scope only controls definition visibility.
	Scope string `json:"scope,omitempty"`
}

// WorkflowHookRuleType is one declarative workflow-automation rule
// (settings.json -> "agent:workflowhooks"). It fires a software-level action
// (notify / hub / hero) when an agent session event matches the filter set.
// Validation lives in pkg/agenthook/workflow.go — wconfig only stores the
// shape so the field stays a typed part of the settings schema.
// The matching config key const is wconfig.ConfigKey_AgentWorkflowHooks
// (generated into metaconsts.go from the json tag below).
type WorkflowHookRuleType struct {
	Id string `json:"id,omitempty"`
	// Name is the user-facing rule title shown on the workflow-hook cards.
	Name string `json:"name,omitempty"`
	// Enabled gates matching AND execution; a disabled rule is inert.
	Enabled bool `json:"enabled,omitempty"`
	// TriggerEvent: onSessionDone | onSessionError | onRateLimited | onAskUser.
	TriggerEvent string `json:"triggerevent,omitempty"`
	// ProviderFilter matches the event provider when non-empty ("" = all).
	ProviderFilter string `json:"providerfilter,omitempty"`
	// ProjectGlob optionally restricts by project path glob.
	ProjectGlob string `json:"projectglob,omitempty"`
	// MinDurationSec suppresses short sessions (anti-noise floor). 0 = no floor.
	MinDurationSec int `json:"mindurationsec,omitempty"`
	// Action: system-notify | hub-enqueue | hero-dispatch | shell-hook.
	Action string `json:"action,omitempty"`
	// ActionTarget is the action's argument (e.g. hero id, shell command).
	ActionTarget string `json:"actiontarget,omitempty"`
	// CooldownSec overrides the anti-ping-pong cooldown window for this rule.
	CooldownSec int `json:"cooldownsec,omitempty"`
}

// CommonTextCreatedByType records who authored an item.
// Kind is human or agent; Name is the OS user name for humans and the agent name
// (pi / claude / codex) for agents. Pointer-typed on the item so that legacy JSON
// without these keys parses to nil instead of a non-nil empty struct.
type CommonTextCreatedByType struct {
	Kind string `json:"kind,omitempty" jsonschema:"enum=human,enum=agent"`
	Name string `json:"name,omitempty"`
}

// CommonTextOriginType is the snapshot of the machine that created the item.
// DeviceId is stable and never changes (renaming a device does not rewrite history),
// DeviceName is the display name at creation time.
type CommonTextOriginType struct {
	DeviceId   string `json:"deviceid,omitempty"`
	DeviceName string `json:"devicename,omitempty"`
	Platform   string `json:"platform,omitempty" jsonschema:"enum=win32,enum=darwin,enum=linux"`
}

type CommonTextItemType struct {
	Id         string   `json:"id,omitempty"`
	Title      string   `json:"title,omitempty"`
	Text       string   `json:"text,omitempty"`
	Shortcut   string   `json:"shortcut,omitempty"`
	Tags       []string `json:"tags,omitempty"`
	Pinned     bool     `json:"pinned,omitempty"`
	CreatedAt  float64  `json:"createdat,omitempty"`
	UpdatedAt  float64  `json:"updatedat,omitempty"`
	LastUsedAt float64  `json:"lastusedat,omitempty"`
	UsageCount float64  `json:"usagecount,omitempty"`
	// Emoji is the Notion-style page icon for this item. Empty means no icon.
	Emoji string `json:"emoji,omitempty"`

	// Sync metadata. All optional: items written before sync existed have none of
	// these, and the read path fills defaults without rewriting the row.
	CreatedBy *CommonTextCreatedByType `json:"createdby,omitempty"`
	Origin    *CommonTextOriginType    `json:"origin,omitempty"`
	// Rev is the per-item version used for conflict detection.
	Rev float64 `json:"rev,omitempty"`
	// DeletedAt is a tombstone: non-zero means deleted. Deletions must sync or the
	// other machine would resurrect the item.
	DeletedAt float64 `json:"deletedat,omitempty"`

	// PendingReview marks a card created by an external agent via `wsh data create`
	// that a human has not approved yet. It is the human-approval gate (INBOX #18):
	// the agent patch schema (common_text.update) cannot touch this field, so only
	// the UI (the user's own renderer session) can approve a card by clearing it.
	PendingReview bool `json:"pendingreview,omitempty"`

	// Sync watermark projection. Read-only: filled by the store from db_common_text_sync on
	// every read and dropped on every write (normalizeCommonTextItem rebuilds the struct field
	// by field), because a renderer's stale copy must never be able to write a watermark.
	// SyncedRev is the remote revision this device confirmed for the item.
	SyncedRev float64 `json:"syncedrev,omitempty"`
	// SyncedAt is the local wall clock of that confirmation (display / debugging only).
	SyncedAt float64 `json:"syncedat,omitempty"`
	// SyncState is "pending" or "synced", derived from SyncedUpdatedat vs UpdatedAt.
	SyncState string `json:"syncstate,omitempty"`
}

type PinnedDirectoryType struct {
	Path    string `json:"path"`
	Label   string `json:"label,omitempty"`
	AddedAt int64  `json:"addedAt,omitempty"`
}

type PathUsageEntryType struct {
	Path       string `json:"path"`
	Connection string `json:"connection,omitempty"` // "" = local
	Kind       string `json:"kind"`                 // "dir" | "file"
	Count      int    `json:"count"`
	LastAt     int64  `json:"lastAt"` // unix ms
}

// ScheduledTask schedule definition
type ScheduledTaskScheduleType struct {
	Type       string  `json:"type"` // cron / interval / once / daily / weekly
	CronExpr   string  `json:"cronExpr,omitempty"`
	IntervalMs *int64  `json:"intervalMs,omitempty"`
	TimeOfDay  string  `json:"timeOfDay,omitempty"` // HH:MM
	DayOfWeek  *int    `json:"dayOfWeek,omitempty"` // 0=Sun
	RunAt      *string `json:"runAt,omitempty"`     // ISO timestamp (once)
	Timezone   string  `json:"timezone,omitempty"`
}

// ScheduledTaskType is a single scheduled task entry persisted under scheduledtasks:items
type ScheduledTaskType struct {
	Id               string                    `json:"id"`
	Name             string                    `json:"name"`
	Enabled          bool                      `json:"enabled"`
	AgentProfile     string                    `json:"agentProfile,omitempty"`
	AgentCmd         *string                   `json:"agentCmd,omitempty"`
	AgentArgs        []string                  `json:"agentArgs,omitempty"`
	Provider         string                    `json:"provider,omitempty"`
	Model            string                    `json:"model,omitempty"`
	Thinking         string                    `json:"thinking,omitempty"`
	Prompt           string                    `json:"prompt"`
	SystemPrompt     *string                   `json:"systemPrompt,omitempty"`
	Workdir          string                    `json:"workdir,omitempty"`
	Connection       string                    `json:"connection,omitempty"`
	Schedule         ScheduledTaskScheduleType `json:"schedule"`
	NotifyOnComplete *bool                     `json:"notifyOnComplete,omitempty"`
	NotifyOnError    *bool                     `json:"notifyOnError,omitempty"`
	NotificationMode string                    `json:"notificationMode,omitempty"`
	CreatedAt        string                    `json:"createdAt,omitempty"`
	UpdatedAt        string                    `json:"updatedAt,omitempty"`
	LastRunAt        *string                   `json:"lastRunAt,omitempty"`
	LastRunStatus    *string                   `json:"lastRunStatus,omitempty"`
	RunCount         int                       `json:"runCount,omitempty"`
	Tags             []string                  `json:"tags,omitempty"`
	CreatedBy        string                    `json:"createdBy,omitempty"`
	// Mode decides how a fired task executes: "" or "headless" runs the agent
	// CLI once into a log file under ~/.snorkeling/scheduledtask-runs/; "block"
	// creates an agent block in Tab and delivers Prompt through its TUI.
	Mode string `json:"mode,omitempty"`
	// Hero binds the task to a hero (hero id). At fire time an empty workdir
	// defaults to the hero home (<hero root>/<id>) and unset provider/model
	// fall back to the hero.json declarations (pkg/scheduler hero resolver).
	// Empty = current behavior, byte-level (omitempty keeps it out of JSON).
	Hero string `json:"hero,omitempty"`
	// Tab selects where a block-mode task lands: "current" (the active tab),
	// "new" (a brand-new tab), or an explicit tab id. Only meaningful when Mode
	// is "block"; empty/"current" resolve to the active tab.
	Tab string `json:"tab,omitempty"`
	// Block is the target block id for Mode="send" tasks (highest priority in
	// target resolution). Send mode delivers Prompt into this existing agent
	// block and never creates one, so block mode's every-fire-creates-a-block
	// problem does not apply to high-frequency (5m) polling tasks.
	Block string `json:"block,omitempty"`
	// FallbackLaunch is a reserved switch for Mode="send" (default false): the
	// target block is required to be found; a miss reports E_NOT_FOUND instead
	// of silently creating a new block. Not implemented in v1 — kept as an
	// explicit field so a future "self-heal by relaunching" behavior (prefer a
	// session resume over a bare launch) is an opt-in rather than a surprise.
	FallbackLaunch bool `json:"fallbackLaunch,omitempty"`
}

// ScheduledTaskRunRecord is an execution history entry persisted to
// <SnorkelingHome>/scheduledtask-runs/history.jsonl (and cached in memory).
type ScheduledTaskRunRecord struct {
	TaskId     string `json:"taskId"`
	RunAt      string `json:"runAt"`
	Status     string `json:"status"` // success / error / timeout / cancelled / skipped / missed-run
	DurationMs int64  `json:"durationMs,omitempty"`
	Error      string `json:"error,omitempty"`
	Output     string `json:"output,omitempty"`
	Mode       string `json:"mode,omitempty"`       // headless / block / send
	Trigger    string `json:"trigger,omitempty"`    // schedule / manual / catchup
	ExitCode   *int   `json:"exitCode,omitempty"`   // process exit code when known
	OutputPath string `json:"outputPath,omitempty"` // .log or .jsonl file path on disk
	RunId      string `json:"runId,omitempty"`      // pkg/agentrun runId when executed via agentrun
	BlockId    string `json:"blockId,omitempty"`    // target or created block id for block/send modes
}

// AiSessionExternalOriginType 描述一个外部会话扫描根（其它机器 dump 过来的会
// 话目录）。ReadOnly 缺省为 true，指针类型以便区分“未设置”与“显式 false”。
type AiSessionExternalOriginType struct {
	Label    string `json:"label"`
	Path     string `json:"path"`
	Source   string `json:"source,omitempty"` // 缺省 pi
	ReadOnly *bool  `json:"readonly,omitempty"`
}

type SettingsType struct {
	AppClear                      bool   `json:"app:*,omitempty"`
	AppGlobalHotkey               string `json:"app:globalhotkey,omitempty"`
	AppDismissArchitectureWarning bool   `json:"app:dismissarchitecturewarning,omitempty"`
	AppDefaultNewBlock            string `json:"app:defaultnewblock,omitempty"`
	AppShowOverlayBlockNums       *bool  `json:"app:showoverlayblocknums,omitempty"`
	AppCtrlVPaste                 *bool  `json:"app:ctrlvpaste,omitempty"`
	AppConfirmQuit                *bool  `json:"app:confirmquit,omitempty"`
	AppHideAiButton               bool   `json:"app:hideaibutton,omitempty"`
	AppDisableCtrlShiftArrows     bool   `json:"app:disablectrlshiftarrows,omitempty"`
	AppDisableCtrlShiftDisplay    bool   `json:"app:disablectrlshiftdisplay,omitempty"`
	AppFocusFollowsCursor         string `json:"app:focusfollowscursor,omitempty" jsonschema:"enum=off,enum=on,enum=term"`
	AppTabBar                     string `json:"app:tabbar,omitempty" jsonschema:"enum=top,enum=left"`
	// AppDataDir relocates the app's data directories (AI sessions index,
	// agent runs, scheduled task runs, heroes, wavesrv data, Electron
	// userData). Empty = default locations, byte-identical legacy behavior.
	// Takes effect on restart; the Electron main process injects the derived
	// env vars before wavesrv launches.
	AppDataDir         string `json:"app:datadir,omitempty"`
	TabAgentStatusMode string `json:"tab:agent-status-mode,omitempty" jsonschema:"enum=avatars,enum=rail,enum=hybrid"`
	TabWidth           string `json:"tab:width,omitempty" jsonschema:"enum=narrow,enum=standard,enum=wide"`
	UiLocale           string `json:"ui:locale,omitempty" jsonschema:"enum=auto,enum=en,enum=zh"`
	AppTheme           string `json:"app:theme,omitempty" jsonschema:"enum=system,enum=dark,enum=light,enum=monochrome"`

	FeatureWaveAppBuilder bool `json:"feature:waveappbuilder,omitempty"`

	CommonTextItems []CommonTextItemType `json:"commontext:items,omitempty"`

	// Common Text cloud sync. One active transport at a time: the enum is closed (compile-time
	// registry, not a plugin loader), and an unknown value falls back to "none" on read.
	CommonTextSyncTransport      string `json:"commontext:sync:transport,omitempty" jsonschema:"enum=none,enum=folder,enum=git,enum=server"`
	CommonTextSyncConflictPolicy string `json:"commontext:sync:conflictpolicy,omitempty" jsonschema:"enum=row-merge,enum=newest,enum=manual"`
	CommonTextSyncDeviceName     string `json:"commontext:sync:devicename,omitempty"`
	CommonTextSyncDeviceId       string `json:"commontext:sync:deviceid,omitempty"`
	CommonTextSyncFolderPath     string `json:"commontext:sync:folder:path,omitempty"`
	CommonTextSyncFolderWatch    *bool  `json:"commontext:sync:folder:watch,omitempty"`
	CommonTextSyncGitRemote      string `json:"commontext:sync:git:remote,omitempty"`
	CommonTextSyncGitInterval    string `json:"commontext:sync:git:interval,omitempty"`
	CommonTextSyncGitHasToken    *bool  `json:"commontext:sync:git:hastoken,omitempty"`
	CommonTextSyncServerUrl      string `json:"commontext:sync:server:url,omitempty"`
	CommonTextSyncServerPushMode string `json:"commontext:sync:server:pushmode,omitempty"`
	CommonTextSyncServerHasToken *bool  `json:"commontext:sync:server:hastoken,omitempty"`
	CommonTextSyncServerInsecure *bool  `json:"commontext:sync:server:allowinsecure,omitempty"`
	CommonTextSyncTombstones     *bool  `json:"commontext:sync:synctombstones,omitempty"`

	// Hero system (design/plans/hero-system.md §3.5). RootDir moves the
	// whole hero home to another disk; the governance keys are the storage
	// guard rails (journal rotation / dormant hint / soft size limit).
	HeroRootDir         string `json:"hero:rootdir,omitempty"`
	HeroJournalRotate   *bool  `json:"hero:journalrotate,omitempty"`
	HeroDormantDays     int    `json:"hero:dormantdays,omitempty"`
	HeroSoftLimitMb     int    `json:"hero:softlimitmb,omitempty"`
	HeroSoftLimitAction string `json:"hero:softlimitaction,omitempty" jsonschema:"enum=warn,enum=warn-distill,enum=readonly"`

	// Federated Hub external Markdown sources (design/plans/hero-bot-federated-hub-2026-12-20.md).
	HubClear   bool                  `json:"hub:*,omitempty"`
	HubSources []HubSourceConfigType `json:"hub:sources,omitempty"`
	HubViews   []HubViewConfigType   `json:"hub:views,omitempty"`

	AgentClear          bool                              `json:"agent:*,omitempty"`
	AgentDefaultProfile string                            `json:"agent:defaultprofile,omitempty"`
	AgentProfiles       map[string]AgentProfileConfigType `json:"agent:profiles,omitempty"`
	// AgentGateDetector holds startup-gate recognition policy for background
	// agent TUI launches (scripts default off, auto-skip kinds default empty).
	AgentGateDetector AgentGateDetectorConfigType `json:"agent:gatedetector,omitempty"`
	// AgentSessionProviders declares external agent session stores for the AI
	// Sessions scanner. Built-in entries (currently "antigravity") are merged
	// with this map: same key = user override, "disabled": true = removed.
	// Merge rules live in pkg/aisessions (mergeSessionProviderConfigs).
	AgentSessionProviders map[string]AgentSessionProviderConfigType `json:"agent:sessionproviders,omitempty"`
	// AgentPropertySchema holds the user-managed Notion-style property
	// definitions (name, type, options, order, scope). It is the global template;
	// session props are additive values stored per-session. Empty/legacy configs
	// simply have no custom definitions.
	AgentPropertySchema []AgentPropertyDefType `json:"agent:propertyschema,omitempty"`
	// AgentWorkflowHooks holds the declarative workflow-automation rules
	// (design/plans/agent-plugins-hooks-multichat-2026-12-21.md §3.2 subview 4).
	// Empty (the default) means no workflow automation is configured.
	AgentWorkflowHooks []WorkflowHookRuleType `json:"agent:workflowhooks,omitempty"`

	// agentstatus:osnotify — system (OS-level) notifications for agent state transitions.
	// POC scope: done (non-idle → idle completion) and blocked. All flags default true except
	// blockedminintervalms (0 = no per-block rate limit). Pointer types so "false" is observable
	// distinct from "unset" once defaults are applied by the resolver.
	//
	// osnotifyidleminms and osnotifycooldownms are the denoise knobs: the first suppresses
	// notifications while the user is still working on the machine, the second limits how often
	// one kind of notification may reach the screen and merges the swallowed events into a
	// summary. Their defaults live in the electron main process (emain/os-notify.ts), so an unset
	// value keeps the "unset != 0" semantics of the *int64 fields.
	AgentStatusClear                bool   `json:"agentstatus:*,omitempty"`
	AgentStatusOsNotify             *bool  `json:"agentstatus:osnotify,omitempty"`
	AgentStatusOsNotifyDone         *bool  `json:"agentstatus:osnotifydone,omitempty"`
	AgentStatusOsNotifyBlocked      *bool  `json:"agentstatus:osnotifyblocked,omitempty"`
	AgentStatusOsNotifyWhenFocused  *bool  `json:"agentstatus:osnotifywhenfocused,omitempty"`
	AgentStatusOsNotifyBlockedMinMs *int64 `json:"agentstatus:osnotifyblockedminms,omitempty"`
	AgentStatusOsNotifyIdleMinMs    *int64 `json:"agentstatus:osnotifyidleminms,omitempty"`
	AgentStatusOsNotifyCooldownMs   *int64 `json:"agentstatus:osnotifycooldownms,omitempty"`

	AiClear         bool    `json:"ai:*,omitempty"`
	AiPreset        string  `json:"ai:preset,omitempty"`
	AiApiType       string  `json:"ai:apitype,omitempty"`
	AiBaseURL       string  `json:"ai:baseurl,omitempty"`
	AiApiToken      string  `json:"ai:apitoken,omitempty"`
	AiName          string  `json:"ai:name,omitempty"`
	AiModel         string  `json:"ai:model,omitempty"`
	AiOrgID         string  `json:"ai:orgid,omitempty"`
	AIApiVersion    string  `json:"ai:apiversion,omitempty"`
	AiMaxTokens     float64 `json:"ai:maxtokens,omitempty"`
	AiTimeoutMs     float64 `json:"ai:timeoutms,omitempty"`
	AiProxyUrl      string  `json:"ai:proxyurl,omitempty"`
	AiFontSize      float64 `json:"ai:fontsize,omitempty"`
	AiFixedFontSize float64 `json:"ai:fixedfontsize,omitempty"`

	// ai:sessionautotitle — 后台静默为还没有标题的会话生成一次 AI 标题。
	// 默认关闭（nil 视为 false），避免在用户不知情时消耗模型额度。
	// intervalms = 两次生成之间的最小间隔（串行限流）；batchsize = 单批上限。
	AiSessionAutoTitle            *bool  `json:"ai:sessionautotitle,omitempty"`
	AiSessionAutoTitleIntervalMs  *int64 `json:"ai:sessionautotitleintervalms,omitempty"`
	AiSessionAutoTitleBatchSize   *int64 `json:"ai:sessionautotitlebatchsize,omitempty"`
	AiSessionAutoTitleConcurrency *int64 `json:"ai:sessionautotitleconcurrency,omitempty"`

	// ai:sessions:externalorigins — 额外的只读会话扫描根（其它机器 dump 的会话目录）。
	// 每一项描述一个 origin；缺失/非法项由 aisessions 层跳过，不影响本机 origin。
	AiSessionExternalOrigins []AiSessionExternalOriginType `json:"ai:sessions:externalorigins,omitempty"`

	WaveAiShowCloudModes bool   `json:"waveai:showcloudmodes,omitempty"`
	WaveAiDefaultMode    string `json:"waveai:defaultmode,omitempty"`

	TermClear                  bool     `json:"term:*,omitempty"`
	TermFontSize               float64  `json:"term:fontsize,omitempty"`
	TermFontFamily             string   `json:"term:fontfamily,omitempty"`
	TermTheme                  string   `json:"term:theme,omitempty"`
	TermDisableWebGl           bool     `json:"term:disablewebgl,omitempty"`
	TermLocalShellPath         string   `json:"term:localshellpath,omitempty"`
	TermLocalShellOpts         []string `json:"term:localshellopts,omitempty"`
	TermGitBashPath            string   `json:"term:gitbashpath,omitempty"`
	TermScrollback             *int64   `json:"term:scrollback,omitempty"`
	TermCopyOnSelect           *bool    `json:"term:copyonselect,omitempty"`
	TermTransparency           *float64 `json:"term:transparency,omitempty"`
	TermAllowBracketedPaste    *bool    `json:"term:allowbracketedpaste,omitempty"`
	TermShiftEnterNewline      *bool    `json:"term:shiftenternewline,omitempty"`
	TermMacOptionIsMeta        *bool    `json:"term:macoptionismeta,omitempty"`
	TermCursor                 string   `json:"term:cursor,omitempty"`
	TermCursorBlink            *bool    `json:"term:cursorblink,omitempty"`
	TermBellSound              *bool    `json:"term:bellsound,omitempty"`
	TermBellIndicator          *bool    `json:"term:bellindicator,omitempty"`
	TermOsc52                  string   `json:"term:osc52,omitempty" jsonschema:"enum=focus,enum=always"`
	TermDurable                *bool    `json:"term:durable,omitempty"`
	TermShowSplitButtons       bool     `json:"term:showsplitbuttons,omitempty"`
	TermTrimTrailingWhitespace *bool    `json:"term:trimtrailingwhitespace,omitempty"`

	EditorMinimapEnabled      bool    `json:"editor:minimapenabled,omitempty"`
	EditorStickyScrollEnabled bool    `json:"editor:stickyscrollenabled,omitempty"`
	EditorWordWrap            bool    `json:"editor:wordwrap,omitempty"`
	EditorFontSize            float64 `json:"editor:fontsize,omitempty"`
	EditorInlineDiff          bool    `json:"editor:inlinediff,omitempty"`

	WebClear               bool   `json:"web:*,omitempty"`
	WebOpenLinksInternally bool   `json:"web:openlinksinternally,omitempty"`
	WebDefaultUrl          string `json:"web:defaulturl,omitempty"`
	WebDefaultSearch       string `json:"web:defaultsearch,omitempty"`
	// web:servicetimeoutms — non-streaming /wave/ RPC 的超时上限（毫秒）。默认 21000，
	// 允许放宽到 60000，以容纳大 JSONL 会话详情解析。仅用于兜底挂死的请求。
	WebServiceTimeoutMs *int64 `json:"web:servicetimeoutms,omitempty"`

	AutoUpdateClear         bool    `json:"autoupdate:*,omitempty"`
	AutoUpdateEnabled       bool    `json:"autoupdate:enabled,omitempty"`
	AutoUpdateIntervalMs    float64 `json:"autoupdate:intervalms,omitempty"`
	AutoUpdateInstallOnQuit bool    `json:"autoupdate:installonquit,omitempty"`
	AutoUpdateChannel       string  `json:"autoupdate:channel,omitempty"`

	MarkdownFontSize      float64 `json:"markdown:fontsize,omitempty"`
	MarkdownFixedFontSize float64 `json:"markdown:fixedfontsize,omitempty"`

	NoteDir string `json:"note:dir,omitempty"`
	// NoteAutoSave: when true (or unset), inline edits in a Markdown preview flush to disk
	// automatically ~1.5s after the last commit. Set false to keep manual ⌘S semantics.
	NoteAutoSave *bool `json:"note:autosave,omitempty"`

	PreviewShowHiddenFiles         *bool                 `json:"preview:showhiddenfiles,omitempty"`
	PreviewDefaultSort             string                `json:"preview:defaultsort,omitempty" jsonschema:"enum=name,enum=modtime"`
	PreviewDefaultDirectoryDisplay string                `json:"preview:defaultdirectorydisplay,omitempty" jsonschema:"enum=tree,enum=list"`
	PreviewDefaultOpenTarget       string                `json:"preview:defaultopentarget,omitempty" jsonschema:"enum=off,enum=left,enum=right,enum=up,enum=down"`
	PreviewPinnedDirectories       []PinnedDirectoryType `json:"preview:pinned-directories,omitempty"`
	PreviewPathUsage               []PathUsageEntryType  `json:"preview:path-usage,omitempty"`

	TabPreset       string `json:"tab:preset,omitempty"`
	TabConfirmClose bool   `json:"tab:confirmclose,omitempty"`
	TabBackground   string `json:"tab:background,omitempty"`

	// 当前打开的 inline-tab block 标签最大宽度占 block 容器宽度的百分比
	BlockInlineTabActiveMaxWidthPct *float64 `json:"block:inlinetabactivemaxwidthpct,omitempty"`

	// Block header 悬停分区（锁存式）：悬停左半只揭示左侧 icon 组，悬停右半只揭示
	// 右侧组并让左侧 chevron+路径收起让位。方向只在 pointerenter 判定一次，
	// pointermove 不参与 —— 这是消除「右组越中线导致翻区、点不到、来回闪」的结构性手段。
	BlockHeaderSplitReveal *bool `json:"block:headersplitreveal,omitempty"`
	// 右锁时左侧（chevron + 路径）是否收起让位，把宽度让给右组。
	BlockHeaderYieldLeft *bool `json:"block:headeryieldleft,omitempty"`
	// 窄块 tier 降级（按宽度把装不下的 icon 收进 … 菜单）。关闭 = 退回硬切（仅用于对照）。
	BlockHeaderNarrowTier *bool `json:"block:headernarrowtier,omitempty"`
	// 锁存开关。关闭 = 退回「中线实时切分」（可复现自激缺陷，仅用于对照）。
	BlockHeaderHoverLatch *bool `json:"block:headerhoverlatch,omitempty"`
	// 离开 header 后方向保持的宽限毫秒数（0~1200，0 = 离开立刻恢复）。
	BlockHeaderHoverGrace *float64 `json:"block:headerhovergrace,omitempty"`

	WidgetClear    bool  `json:"widget:*,omitempty"`
	WidgetShowHelp *bool `json:"widget:showhelp,omitempty"`

	WindowClear                         bool     `json:"window:*,omitempty"`
	WindowFullscreenOnLaunch            bool     `json:"window:fullscreenonlaunch,omitempty"`
	WindowTransparent                   bool     `json:"window:transparent,omitempty"`
	WindowBlur                          bool     `json:"window:blur,omitempty"`
	WindowOpacity                       *float64 `json:"window:opacity,omitempty"`
	WindowBgColor                       string   `json:"window:bgcolor,omitempty"`
	WindowReducedMotion                 bool     `json:"window:reducedmotion,omitempty"`
	WindowTileGapSize                   *int64   `json:"window:tilegapsize,omitempty"`
	WindowShowMenuBar                   bool     `json:"window:showmenubar,omitempty"`
	WindowNativeTitleBar                bool     `json:"window:nativetitlebar,omitempty"`
	WindowDisableHardwareAcceleration   bool     `json:"window:disablehardwareacceleration,omitempty"`
	WindowMaxTabCacheSize               int      `json:"window:maxtabcachesize,omitempty"`
	WindowMagnifiedBlockOpacity         *float64 `json:"window:magnifiedblockopacity,omitempty"`
	WindowMagnifiedBlockSize            *float64 `json:"window:magnifiedblocksize,omitempty"`
	WindowMagnifiedBlockBlurPrimaryPx   *int64   `json:"window:magnifiedblockblurprimarypx,omitempty"`
	WindowMagnifiedBlockBlurSecondaryPx *int64   `json:"window:magnifiedblockblursecondarypx,omitempty"`
	WindowConfirmClose                  bool     `json:"window:confirmclose,omitempty"`
	WindowSaveLastWindow                bool     `json:"window:savelastwindow,omitempty"`
	WindowDimensions                    string   `json:"window:dimensions,omitempty"`
	WindowZoom                          *float64 `json:"window:zoom,omitempty"`

	TelemetryClear   bool `json:"telemetry:*,omitempty"`
	TelemetryEnabled bool `json:"telemetry:enabled,omitempty"`

	ConnClear                bool    `json:"conn:*,omitempty"`
	ConnAskBeforeWshInstall  *bool   `json:"conn:askbeforewshinstall,omitempty"`
	ConnWshEnabled           bool    `json:"conn:wshenabled,omitempty"`
	ConnLocalHostnameDisplay *string `json:"conn:localhostdisplayname,omitempty"`

	DebugClear               bool `json:"debug:*,omitempty"`
	DebugPprofPort           *int `json:"debug:pprofport,omitempty"`
	DebugPprofMemProfileRate *int `json:"debug:pprofmemprofilerate,omitempty"`
	DebugWebGlStatus         bool `json:"debug:webglstatus,omitempty"`
	DebugPslog               bool `json:"debug:pslog,omitempty"`

	TsunamiClear          bool   `json:"tsunami:*,omitempty"`
	TsunamiScaffoldPath   string `json:"tsunami:scaffoldpath,omitempty"`
	TsunamiSdkReplacePath string `json:"tsunami:sdkreplacepath,omitempty"`
	TsunamiSdkVersion     string `json:"tsunami:sdkversion,omitempty"`
	TsunamiGoPath         string `json:"tsunami:gopath,omitempty"`

	ScheduledTasksClear bool                `json:"scheduledtasks:*,omitempty"`
	ScheduledTasksItems []ScheduledTaskType `json:"scheduledtasks:items,omitempty"`
}

func (s *SettingsType) GetAiSettings() *AiSettingsType {
	return &AiSettingsType{
		AiClear:         s.AiClear,
		AiPreset:        s.AiPreset,
		AiApiType:       s.AiApiType,
		AiBaseURL:       s.AiBaseURL,
		AiApiToken:      s.AiApiToken,
		AiName:          s.AiName,
		AiModel:         s.AiModel,
		AiOrgID:         s.AiOrgID,
		AIApiVersion:    s.AIApiVersion,
		AiMaxTokens:     s.AiMaxTokens,
		AiTimeoutMs:     s.AiTimeoutMs,
		AiProxyUrl:      s.AiProxyUrl,
		AiFontSize:      s.AiFontSize,
		AiFixedFontSize: s.AiFixedFontSize,
	}
}

func MergeAiSettings(settings ...*AiSettingsType) *AiSettingsType {
	result := &AiSettingsType{}

	for _, s := range settings {
		if s == nil {
			continue
		}

		// If this setting has AiClear=true, replace result with this entire setting
		if s.AiClear {
			result = s
			result.AiClear = false
			continue
		}

		// Merge non-empty values
		if s.AiPreset != "" {
			result.AiPreset = s.AiPreset
		}
		if s.AiApiType != "" {
			result.AiApiType = s.AiApiType
		}
		if s.AiBaseURL != "" {
			result.AiBaseURL = s.AiBaseURL
		}
		if s.AiApiToken != "" {
			result.AiApiToken = s.AiApiToken
		}
		if s.AiName != "" {
			result.AiName = s.AiName
		}
		if s.AiModel != "" {
			result.AiModel = s.AiModel
		}
		if s.AiOrgID != "" {
			result.AiOrgID = s.AiOrgID
		}
		if s.AIApiVersion != "" {
			result.AIApiVersion = s.AIApiVersion
		}
		if s.AiProxyUrl != "" {
			result.AiProxyUrl = s.AiProxyUrl
		}
		if s.AiMaxTokens != 0 {
			result.AiMaxTokens = s.AiMaxTokens
		}
		if s.AiTimeoutMs != 0 {
			result.AiTimeoutMs = s.AiTimeoutMs
		}
		if s.AiFontSize != 0 {
			result.AiFontSize = s.AiFontSize
		}
		if s.AiFixedFontSize != 0 {
			result.AiFixedFontSize = s.AiFixedFontSize
		}
		if s.DisplayName != "" {
			result.DisplayName = s.DisplayName
		}
		if s.DisplayOrder != 0 {
			result.DisplayOrder = s.DisplayOrder
		}
	}

	return result
}

type ConfigError struct {
	File string `json:"file"`
	Err  string `json:"err"`
}

type WebBookmark struct {
	Url          string  `json:"url"`
	Title        string  `json:"title,omitempty"`
	Icon         string  `json:"icon,omitempty"`
	IconColor    string  `json:"iconcolor,omitempty"`
	IconUrl      string  `json:"iconurl,omitempty"`
	DisplayOrder float64 `json:"display:order,omitempty"`
}

// Wave AI panel mode configuration (NEW)
type AIModeConfigType struct {
	DisplayName        string  `json:"display:name"`
	DisplayOrder       float64 `json:"display:order,omitempty"`
	DisplayIcon        string  `json:"display:icon,omitempty"`
	DisplayDescription string  `json:"display:description,omitempty"`
	Provider           string  `json:"ai:provider,omitempty" jsonschema:"enum=wave,enum=google,enum=groq,enum=openrouter,enum=nanogpt,enum=openai,enum=azure,enum=azure-legacy,enum=custom"`
	APIType            string  `json:"ai:apitype,omitempty" jsonschema:"enum=google-gemini,enum=openai-responses,enum=openai-chat"`
	Model              string  `json:"ai:model,omitempty"`
	ThinkingLevel      string  `json:"ai:thinkinglevel,omitempty" jsonschema:"enum=low,enum=medium,enum=high"`
	Verbosity          string  `json:"ai:verbosity,omitempty" jsonschema:"enum=low,enum=medium,enum=high,description=Text verbosity level (OpenAI Responses API only)"`
	Endpoint           string  `json:"ai:endpoint,omitempty"`
	ProxyURL           string  `json:"ai:proxyurl,omitempty"`
	AzureAPIVersion    string  `json:"ai:azureapiversion,omitempty"`
	APIToken           string  `json:"ai:apitoken,omitempty"`
	// APITokenSecretName is a pointer so three states stay distinct:
	// nil = never configured (provider default may fill it in),
	// ""  = the user deliberately cleared it (no secret, no default),
	// set = the user picked this secret.
	// A plain string with omitempty cannot express the middle state, which
	// made "clear the field" impossible: the provider default immediately
	// replaced the empty value on the next config broadcast.
	APITokenSecretName *string  `json:"ai:apitokensecretname,omitempty"`
	AzureResourceName  string   `json:"ai:azureresourcename,omitempty"`
	AzureDeployment    string   `json:"ai:azuredeployment,omitempty"`
	Capabilities       []string `json:"ai:capabilities,omitempty" jsonschema:"enum=pdfs,enum=images,enum=tools"`
	SwitchCompat       []string `json:"ai:switchcompat,omitempty"`
	WaveAICloud        bool     `json:"waveai:cloud,omitempty"`
	WaveAIPremium      bool     `json:"waveai:premium,omitempty"`
}

// APITokenSecretNameValue returns the configured secret name.
// An unset (nil) pointer and an explicitly cleared ("") pointer both read as "".
func (c AIModeConfigType) APITokenSecretNameValue() string {
	if c.APITokenSecretName == nil {
		return ""
	}
	return *c.APITokenSecretName
}

type AIModeConfigUpdate struct {
	Configs map[string]AIModeConfigType `json:"configs"`
}

// AIPromptConfigType is the per-feature prompt override stored in aiprompts.json.
// Empty fields fall back to the built-in defaults, so deleting the file (or a
// single key) restores the historical behavior without breaking generation.
type AIPromptConfigType struct {
	SystemPrompt      string `json:"systemPrompt,omitempty"`
	ExtraInstructions string `json:"extraInstructions,omitempty"`
	AIMode            string `json:"aiMode,omitempty"`
	MaxNoteChars      int    `json:"maxNoteChars,omitempty"`
	MaxTags           int    `json:"maxTags,omitempty"`
	MaxTitleChars     int    `json:"maxTitleChars,omitempty"`
	MaxAnnotations    int    `json:"maxAnnotations,omitempty"`
	MaxBodyChars      int    `json:"maxBodyChars,omitempty"`
	// MaxProperties bounds how many custom properties one AI pass may propose.
	MaxProperties int `json:"maxProperties,omitempty"`
	// Enabled is a pointer so "unset" means enabled; an explicit false disables
	// the feature's entry point without deleting the prompt.
	Enabled *bool `json:"enabled,omitempty"`
}

type WidgetConfigType struct {
	DisplayOrder  float64           `json:"display:order,omitempty"`
	DisplayHidden bool              `json:"display:hidden,omitempty"`
	Icon          string            `json:"icon,omitempty"`
	Color         string            `json:"color,omitempty"`
	Label         string            `json:"label,omitempty"`
	Description   string            `json:"description,omitempty"`
	Workspaces    []string          `json:"workspaces,omitempty"`
	Magnified     bool              `json:"magnified,omitempty"`
	Action        string            `json:"action,omitempty" jsonschema:"enum=commontext:search,enum=hero:roster,enum=note,enum=scheduledtasks:manager"`
	BlockDef      *waveobj.BlockDef `json:"blockdef,omitempty"`
}

type BackgroundConfigType struct {
	Bg                  string  `json:"bg,omitempty" jsonschema_description:"CSS background property value"`
	BgOpacity           float64 `json:"bg:opacity,omitempty" jsonschema_description:"Background opacity (0.0-1.0)"`
	BgBlendMode         string  `json:"bg:blendmode,omitempty" jsonschema_description:"CSS background-blend-mode property value"`
	BgBorderColor       string  `json:"bg:bordercolor,omitempty" jsonschema_description:"Block frame border color"`
	BgActiveBorderColor string  `json:"bg:activebordercolor,omitempty" jsonschema_description:"Block frame focused border color"`
	DisplayName         string  `json:"display:name" jsonschema_description:"The name shown in the context menu"`
	DisplayOrder        float64 `json:"display:order,omitempty" jsonschema_description:"Determines the order of the background in the context menu"`
}

type MimeTypeConfigType struct {
	Icon  string `json:"icon"`
	Color string `json:"color"`
}

// HubSourceConfigType declares an external Markdown source mounted into the
// federated Hub engine without taking ownership of the file.
type HubSourceConfigType struct {
	ID          string `json:"id"`
	Name        string `json:"name,omitempty"`
	Kind        string `json:"kind,omitempty" jsonschema:"enum=project-inbox,enum=project-md,enum=hero-memory,enum=commontext,enum=loop-repo,enum=trellis-repo"`
	Project     string `json:"project,omitempty"`
	Path        string `json:"path,omitempty"`
	DefaultHero string `json:"defaultHero,omitempty"`
	LoopBin     string `json:"loopBin,omitempty"`
	Disabled    bool   `json:"disabled,omitempty"`
}

// HubViewConfigType declares a data-driven view tab rendered inside the Hub.
// Views are declared in settings under "hub:views" and mounted only after a
// human approves the corresponding view_mount proposal.
type HubViewConfigType struct {
	ID      string            `json:"id"`
	Title   string            `json:"title"`
	Icon    string            `json:"icon,omitempty"`
	Layout  string            `json:"layout" jsonschema:"enum=cockpit,enum=capmap,enum=deck,enum=approval,enum=table,enum=inbox"`
	Project string            `json:"project,omitempty"`
	Filter  map[string]string `json:"filter,omitempty"`
	Order   int               `json:"order,omitempty"`
	Pinned  bool              `json:"pinned,omitempty"`
}

type TermThemeType struct {
	DisplayName         string  `json:"display:name"`
	DisplayOrder        float64 `json:"display:order"`
	Black               string  `json:"black"`
	Red                 string  `json:"red"`
	Green               string  `json:"green"`
	Yellow              string  `json:"yellow"`
	Blue                string  `json:"blue"`
	Magenta             string  `json:"magenta"`
	Cyan                string  `json:"cyan"`
	White               string  `json:"white"`
	BrightBlack         string  `json:"brightBlack"`
	BrightRed           string  `json:"brightRed"`
	BrightGreen         string  `json:"brightGreen"`
	BrightYellow        string  `json:"brightYellow"`
	BrightBlue          string  `json:"brightBlue"`
	BrightMagenta       string  `json:"brightMagenta"`
	BrightCyan          string  `json:"brightCyan"`
	BrightWhite         string  `json:"brightWhite"`
	Gray                string  `json:"gray"`
	CmdText             string  `json:"cmdtext"`
	Foreground          string  `json:"foreground"`
	SelectionBackground string  `json:"selectionBackground"`
	Background          string  `json:"background"`
	Cursor              string  `json:"cursor"`
}

type FullConfigType struct {
	Settings       SettingsType                    `json:"settings" merge:"meta"`
	MimeTypes      map[string]MimeTypeConfigType   `json:"mimetypes"`
	DefaultWidgets map[string]WidgetConfigType     `json:"defaultwidgets"`
	Widgets        map[string]WidgetConfigType     `json:"widgets"`
	Presets        map[string]waveobj.MetaMapType  `json:"presets"`
	Backgrounds    map[string]BackgroundConfigType `json:"backgrounds"`
	TermThemes     map[string]TermThemeType        `json:"termthemes"`
	Connections    map[string]ConnKeywords         `json:"connections"`
	Bookmarks      map[string]WebBookmark          `json:"bookmarks"`
	WaveAIModes    map[string]AIModeConfigType     `json:"waveai"`
	AIPrompts      map[string]AIPromptConfigType   `json:"aiprompts"`
	ConfigErrors   []ConfigError                   `json:"configerrors" configfile:"-"`
	Version        string                          `json:"version" configfile:"-"`
	BuildTime      string                          `json:"buildtime" configfile:"-"`
}

type ConnKeywords struct {
	ConnWshEnabled          *bool  `json:"conn:wshenabled,omitempty"`
	ConnAskBeforeWshInstall *bool  `json:"conn:askbeforewshinstall,omitempty"`
	ConnWshPath             string `json:"conn:wshpath,omitempty"`
	ConnShellPath           string `json:"conn:shellpath,omitempty"`
	ConnIgnoreSshConfig     *bool  `json:"conn:ignoresshconfig,omitempty"`

	DisplayHidden *bool   `json:"display:hidden,omitempty"`
	DisplayOrder  float32 `json:"display:order,omitempty"`

	TermClear      bool    `json:"term:*,omitempty"`
	TermFontSize   float64 `json:"term:fontsize,omitempty"`
	TermFontFamily string  `json:"term:fontfamily,omitempty"`
	TermTheme      string  `json:"term:theme,omitempty"`
	TermDurable    *bool   `json:"term:durable,omitempty"`

	CmdEnv            map[string]string `json:"cmd:env,omitempty"`
	CmdInitScript     string            `json:"cmd:initscript,omitempty"`
	CmdInitScriptSh   string            `json:"cmd:initscript.sh,omitempty"`
	CmdInitScriptBash string            `json:"cmd:initscript.bash,omitempty"`
	CmdInitScriptZsh  string            `json:"cmd:initscript.zsh,omitempty"`
	CmdInitScriptPwsh string            `json:"cmd:initscript.pwsh,omitempty"`
	CmdInitScriptFish string            `json:"cmd:initscript.fish,omitempty"`

	SshUser                         *string  `json:"ssh:user,omitempty"`
	SshHostName                     *string  `json:"ssh:hostname,omitempty"`
	SshPort                         *string  `json:"ssh:port,omitempty"`
	SshIdentityFile                 []string `json:"ssh:identityfile,omitempty"`
	SshPasswordSecretName           *string  `json:"ssh:passwordsecretname,omitempty"`
	SshBatchMode                    *bool    `json:"ssh:batchmode,omitempty"`
	SshPubkeyAuthentication         *bool    `json:"ssh:pubkeyauthentication,omitempty"`
	SshPasswordAuthentication       *bool    `json:"ssh:passwordauthentication,omitempty"`
	SshKbdInteractiveAuthentication *bool    `json:"ssh:kbdinteractiveauthentication,omitempty"`
	SshPreferredAuthentications     []string `json:"ssh:preferredauthentications,omitempty"`
	SshAddKeysToAgent               *bool    `json:"ssh:addkeystoagent,omitempty"`
	SshIdentityAgent                *string  `json:"ssh:identityagent,omitempty"`
	SshIdentitiesOnly               *bool    `json:"ssh:identitiesonly,omitempty"`
	SshProxyJump                    []string `json:"ssh:proxyjump,omitempty"`
	SshUserKnownHostsFile           []string `json:"ssh:userknownhostsfile,omitempty"`
	SshGlobalKnownHostsFile         []string `json:"ssh:globalknownhostsfile,omitempty"`
}

func DefaultBoolPtr(arg *bool, def bool) bool {
	if arg == nil {
		return def
	}
	return *arg
}

func goBackWS(barr []byte, offset int) int {
	if offset >= len(barr) {
		offset = offset - 1
	}
	for i := offset - 1; i >= 0; i-- {
		if barr[i] == ' ' || barr[i] == '\t' || barr[i] == '\n' || barr[i] == '\r' {
			continue
		}
		return i
	}
	return 0
}

func isTrailingCommaError(barr []byte, offset int) bool {
	if offset >= len(barr) {
		offset = offset - 1
	}
	offset = goBackWS(barr, offset)
	if barr[offset] == '}' {
		offset = goBackWS(barr, offset)
		if barr[offset] == ',' {
			return true
		}
	}
	return false
}

func resolveEnvReplacements(m waveobj.MetaMapType) {
	if m == nil {
		return
	}

	for key, value := range m {
		switch v := value.(type) {
		case string:
			if resolved, ok := resolveEnvValue(v); ok {
				m[key] = resolved
			}
		case map[string]interface{}:
			resolveEnvReplacements(waveobj.MetaMapType(v))
		case []interface{}:
			resolveEnvArray(v)
		}
	}
}

func resolveEnvArray(arr []interface{}) {
	for i, value := range arr {
		switch v := value.(type) {
		case string:
			if resolved, ok := resolveEnvValue(v); ok {
				arr[i] = resolved
			}
		case map[string]interface{}:
			resolveEnvReplacements(waveobj.MetaMapType(v))
		case []interface{}:
			resolveEnvArray(v)
		}
	}
}

func resolveEnvValue(value string) (string, bool) {
	if !strings.HasPrefix(value, "$ENV:") {
		return "", false
	}

	envSpec := value[5:] // Remove "$ENV:" prefix
	parts := strings.SplitN(envSpec, ":", 2)
	envVar := parts[0]
	var fallback string
	if len(parts) > 1 {
		fallback = parts[1]
	}

	// Get the environment variable value
	if envValue, exists := os.LookupEnv(envVar); exists {
		return envValue, true
	}

	// Return fallback if provided, otherwise return empty string
	if fallback != "" {
		return fallback, true
	}
	return "", true
}

func readConfigHelper(fileName string, barr []byte, readErr error) (waveobj.MetaMapType, []ConfigError) {
	var cerrs []ConfigError
	if readErr != nil && !os.IsNotExist(readErr) {
		cerrs = append(cerrs, ConfigError{File: fileName, Err: readErr.Error()})
	}
	if len(barr) == 0 {
		return nil, cerrs
	}
	var rtn waveobj.MetaMapType
	err := json.Unmarshal(barr, &rtn)
	if err != nil {
		if syntaxErr, ok := err.(*json.SyntaxError); ok {
			offset := syntaxErr.Offset
			if offset > 0 {
				offset = offset - 1
			}
			lineNum, colNum := utilfn.GetLineColFromOffset(barr, int(offset))
			isTrailingComma := isTrailingCommaError(barr, int(offset))
			if isTrailingComma {
				err = fmt.Errorf("json syntax error at line %d, col %d: probably an extra trailing comma: %v", lineNum, colNum, syntaxErr)
			} else {
				err = fmt.Errorf("json syntax error at line %d, col %d: %v", lineNum, colNum, syntaxErr)
			}
		}
		cerrs = append(cerrs, ConfigError{File: fileName, Err: err.Error()})
	}

	// Resolve environment variable replacements
	if rtn != nil {
		resolveEnvReplacements(rtn)
	}

	return rtn, cerrs
}

func readConfigFileFS(fsys fs.FS, logPrefix string, fileName string) (waveobj.MetaMapType, []ConfigError) {
	barr, readErr := fs.ReadFile(fsys, fileName)
	if readErr != nil {
		// If we get an error, we may be using the wrong path separator for the given FS interface. Try switching the separator.
		barr, readErr = fs.ReadFile(fsys, filepath.ToSlash(fileName))
	}
	return readConfigHelper(logPrefix+fileName, barr, readErr)
}

func ReadDefaultsConfigFile(fileName string) (waveobj.MetaMapType, []ConfigError) {
	return readConfigFileFS(defaultconfig.ConfigFS, "defaults:", fileName)
}

func ReadWaveHomeConfigFile(fileName string) (waveobj.MetaMapType, []ConfigError) {
	configDirAbsPath := wavebase.GetWaveConfigDir()
	configDirFsys := os.DirFS(configDirAbsPath)
	return readConfigFileFS(configDirFsys, "", fileName)
}

func WriteWaveHomeConfigFile(fileName string, m waveobj.MetaMapType) error {
	configWriteLock.Lock()
	defer configWriteLock.Unlock()

	configDirAbsPath := wavebase.GetWaveConfigDir()
	fullFileName := filepath.Join(configDirAbsPath, fileName)
	barr, err := jsonMarshalConfigInOrder(m)
	if err != nil {
		return err
	}
	return fileutil.AtomicWriteFile(fullFileName, barr, 0644)
}

// simple merge that overwrites
func mergeMetaMapSimple(m waveobj.MetaMapType, toMerge waveobj.MetaMapType) waveobj.MetaMapType {
	if m == nil {
		return toMerge
	}
	if toMerge == nil {
		return m
	}
	for k, v := range toMerge {
		if v == nil {
			delete(m, k)
			continue
		}
		m[k] = v
	}
	if len(m) == 0 {
		return nil
	}
	return m
}

func mergeMetaMap(m waveobj.MetaMapType, toMerge waveobj.MetaMapType, simpleMerge bool) waveobj.MetaMapType {
	if simpleMerge {
		return mergeMetaMapSimple(m, toMerge)
	} else {
		return waveobj.MergeMeta(m, toMerge, true)
	}
}

func selectDirEntsBySuffix(dirEnts []fs.DirEntry, fileNameSuffix string) []fs.DirEntry {
	var rtn []fs.DirEntry
	for _, ent := range dirEnts {
		if ent.IsDir() {
			continue
		}
		if !strings.HasSuffix(ent.Name(), fileNameSuffix) {
			continue
		}
		rtn = append(rtn, ent)
	}
	return rtn
}

func SortFileNameDescend(files []fs.DirEntry) {
	sort.Slice(files, func(i, j int) bool {
		return files[i].Name() > files[j].Name()
	})
}

// Read and merge all files in the specified directory matching the supplied suffix
func readConfigFilesForDir(fsys fs.FS, logPrefix string, dirName string, fileName string, simpleMerge bool) (waveobj.MetaMapType, []ConfigError) {
	dirEnts, _ := fs.ReadDir(fsys, dirName)
	suffixEnts := selectDirEntsBySuffix(dirEnts, fileName+".json")
	SortFileNameDescend(suffixEnts)
	var rtn waveobj.MetaMapType
	var errs []ConfigError
	for _, ent := range suffixEnts {
		fileVal, cerrs := readConfigFileFS(fsys, logPrefix, filepath.Join(dirName, ent.Name()))
		rtn = mergeMetaMap(rtn, fileVal, simpleMerge)
		errs = append(errs, cerrs...)
	}
	return rtn, errs
}

// Read and merge all files in the specified config filesystem matching the patterns `<partName>.json` and `<partName>/*.json`
func readConfigPartForFS(fsys fs.FS, logPrefix string, partName string, simpleMerge bool) (waveobj.MetaMapType, []ConfigError) {
	config, errs := readConfigFilesForDir(fsys, logPrefix, partName, "", simpleMerge)
	allErrs := errs
	rtn := config
	config, errs = readConfigFileFS(fsys, logPrefix, partName+".json")
	allErrs = append(allErrs, errs...)
	return mergeMetaMap(rtn, config, simpleMerge), allErrs
}

// Combine files from the defaults and home directory for the specified config part name
func readConfigPart(partName string, simpleMerge bool) (waveobj.MetaMapType, []ConfigError) {
	configDirAbsPath := wavebase.GetWaveConfigDir()
	configDirFsys := os.DirFS(configDirAbsPath)
	defaultConfigs, cerrs := readConfigPartForFS(defaultconfig.ConfigFS, "defaults:", partName, simpleMerge)
	homeConfigs, cerrs1 := readConfigPartForFS(configDirFsys, "", partName, simpleMerge)

	rtn := defaultConfigs
	allErrs := append(cerrs, cerrs1...)
	return mergeMetaMap(rtn, homeConfigs, simpleMerge), allErrs
}

// this function should only be called by the wconfig code.
// in golang code, the best way to get the current config is via the watcher -- wconfig.GetWatcher().GetFullConfig()
func ReadFullConfig() FullConfigType {
	var fullConfig FullConfigType
	configRType := reflect.TypeOf(fullConfig)
	configRVal := reflect.ValueOf(&fullConfig).Elem()
	for fieldIdx := 0; fieldIdx < configRType.NumField(); fieldIdx++ {
		field := configRType.Field(fieldIdx)
		if field.PkgPath != "" {
			continue
		}
		configFile := field.Tag.Get("configfile")
		if configFile == "-" {
			continue
		}
		jsonTag := utilfn.GetJsonTag(field)
		simpleMerge := field.Tag.Get("merge") == ""
		var configPart waveobj.MetaMapType
		var errs []ConfigError
		if jsonTag == "-" || jsonTag == "" {
			continue
		} else {
			configPart, errs = readConfigPart(jsonTag, simpleMerge)
		}
		fullConfig.ConfigErrors = append(fullConfig.ConfigErrors, errs...)
		if configPart != nil {
			fieldPtr := configRVal.Field(fieldIdx).Addr().Interface()
			utilfn.ReUnmarshal(fieldPtr, configPart)
		}
	}
	applyFullConfigHydrators(&fullConfig)
	fullConfig.Version = wavebase.WaveVersion
	fullConfig.BuildTime = wavebase.BuildTime
	return fullConfig
}

func GetConfigSubdirs() []string {
	var fullConfig FullConfigType
	configRType := reflect.TypeOf(fullConfig)
	var retVal []string
	configDirAbsPath := wavebase.GetWaveConfigDir()
	for fieldIdx := 0; fieldIdx < configRType.NumField(); fieldIdx++ {
		field := configRType.Field(fieldIdx)
		if field.PkgPath != "" {
			continue
		}
		configFile := field.Tag.Get("configfile")
		if configFile == "-" {
			continue
		}
		jsonTag := utilfn.GetJsonTag(field)
		if jsonTag != "-" && jsonTag != "" && jsonTag != "settings" {
			retVal = append(retVal, filepath.Join(configDirAbsPath, jsonTag))
		}
	}
	log.Printf("subdirs: %v\n", retVal)
	return retVal
}

func getConfigKeyType(configKey string) reflect.Type {
	ctype := reflect.TypeOf(SettingsType{})
	for i := 0; i < ctype.NumField(); i++ {
		field := ctype.Field(i)
		jsonTag := utilfn.GetJsonTag(field)
		if jsonTag == configKey {
			return field.Type
		}
	}
	return nil
}

func getConfigKeyNamespace(key string) string {
	colonIdx := strings.Index(key, ":")
	if colonIdx == -1 {
		return ""
	}
	return key[:colonIdx]
}

func orderConfigKeys(m waveobj.MetaMapType) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		k1 := keys[i]
		k2 := keys[j]
		k1ns := getConfigKeyNamespace(k1)
		k2ns := getConfigKeyNamespace(k2)
		if k1ns != k2ns {
			return k1ns < k2ns
		}
		return k1 < k2
	})
	return keys
}

func reindentJson(barr []byte, indentStr string) []byte {
	if len(barr) < 2 {
		return barr
	}
	if barr[0] != '{' && barr[0] != '[' {
		return barr
	}
	if !bytes.Contains(barr, []byte("\n")) {
		return barr
	}
	outputLines := bytes.Split(barr, []byte("\n"))
	for i, line := range outputLines {
		if i == 0 {
			continue
		}
		outputLines[i] = append([]byte(indentStr), line...)
	}
	return bytes.Join(outputLines, []byte("\n"))
}

func jsonMarshalConfigInOrder(m waveobj.MetaMapType) ([]byte, error) {
	if len(m) == 0 {
		return []byte("{}"), nil
	}
	var buf bytes.Buffer
	orderedKeys := orderConfigKeys(m)
	buf.WriteString("{\n")
	for idx, key := range orderedKeys {
		val := m[key]
		keyBarr, err := json.Marshal(key)
		if err != nil {
			return nil, err
		}
		valBarr, err := json.MarshalIndent(val, "", "  ")
		if err != nil {
			return nil, err
		}
		valBarr = reindentJson(valBarr, "  ")
		buf.WriteString("  ")
		buf.Write(keyBarr)
		buf.WriteString(": ")
		buf.Write(valBarr)
		if idx < len(orderedKeys)-1 {
			buf.WriteString(",")
		}
		buf.WriteString("\n")
	}
	buf.WriteString("}")
	return buf.Bytes(), nil
}

var dummyNumber json.Number

func convertJsonNumber(num json.Number, ctype reflect.Type) (interface{}, error) {
	// ctype might be int64, float64, string, *int64, *float64, *string
	// switch on ctype first
	if ctype.Kind() == reflect.Pointer {
		ctype = ctype.Elem()
	}
	if reflect.Int64 == ctype.Kind() {
		if ival, err := num.Int64(); err == nil {
			return ival, nil
		}
		return nil, fmt.Errorf("invalid number for int64: %s", num)
	}
	if reflect.Float64 == ctype.Kind() {
		if fval, err := num.Float64(); err == nil {
			return fval, nil
		}
		return nil, fmt.Errorf("invalid number for float64: %s", num)
	}
	if reflect.String == ctype.Kind() {
		return num.String(), nil
	}
	return nil, fmt.Errorf("cannot convert number to %s", ctype)
}

func convertConfigValue(val interface{}, ctype reflect.Type) (interface{}, error) {
	rtype := reflect.TypeOf(val)
	if rtype == ctype {
		return val, nil
	}
	if ctype.Kind() == reflect.Pointer {
		convertedVal, err := convertConfigValue(val, ctype.Elem())
		if err != nil {
			return nil, err
		}
		ptrVal := reflect.New(ctype.Elem())
		ptrVal.Elem().Set(reflect.ValueOf(convertedVal))
		return ptrVal.Interface(), nil
	}
	if rtype == reflect.TypeOf(dummyNumber) {
		return convertJsonNumber(val.(json.Number), ctype)
	}
	if ctype.Kind() == reflect.Slice || ctype.Kind() == reflect.Map || ctype.Kind() == reflect.Struct {
		valBytes, err := json.Marshal(val)
		if err != nil {
			return nil, err
		}
		target := reflect.New(ctype)
		if err := json.Unmarshal(valBytes, target.Interface()); err != nil {
			return nil, err
		}
		return target.Elem().Interface(), nil
	}
	return nil, fmt.Errorf("invalid value type: %T", val)
}

func SetBaseConfigValue(toMerge waveobj.MetaMapType) error {
	m, cerrs := ReadWaveHomeConfigFile(SettingsFile)
	if len(cerrs) > 0 {
		return fmt.Errorf("error reading config file: %v", cerrs[0])
	}
	if m == nil {
		m = make(waveobj.MetaMapType)
	}
	for configKey, val := range toMerge {
		ctype := getConfigKeyType(configKey)
		if ctype == nil {
			return fmt.Errorf("invalid config key: %s", configKey)
		}
		if val == nil {
			delete(m, configKey)
		} else {
			convertedVal, err := convertConfigValue(val, ctype)
			if err != nil {
				return fmt.Errorf("cannot convert %s: %v", configKey, err)
			}
			m[configKey] = convertedVal
		}
	}
	return WriteWaveHomeConfigFile(SettingsFile, m)
}

func SetConnectionsConfigValue(connName string, toMerge waveobj.MetaMapType) error {
	m, cerrs := ReadWaveHomeConfigFile(ConnectionsFile)
	if len(cerrs) > 0 {
		return fmt.Errorf("error reading config file: %v", cerrs[0])
	}
	if m == nil {
		m = make(waveobj.MetaMapType)
	}
	connData := m.GetMap(connName)
	if connData == nil {
		connData = make(waveobj.MetaMapType)
	}
	for configKey, val := range toMerge {
		connData[configKey] = val
	}
	m[connName] = connData
	return WriteWaveHomeConfigFile(ConnectionsFile, m)
}

// MigrateAgentPropertySchemaStatus rewrites the retired "status" property
// type to "select" in settings.json agent:propertyschema (identical value
// shape, nothing else changes). One-shot at server start: no status
// definitions -> returns without writing, so settings stay byte-identical.
// Failure only logs — a config migration must never block startup.
func MigrateAgentPropertySchemaStatus() {
	defs := ReadFullConfig().Settings.AgentPropertySchema
	changed := 0
	for i := range defs {
		if strings.EqualFold(strings.TrimSpace(defs[i].Type), "status") {
			defs[i].Type = "select"
			changed++
		}
	}
	if changed == 0 {
		return
	}
	err := SetBaseConfigValue(waveobj.MetaMapType{
		ConfigKey_AgentPropertySchema: defs,
	})
	if err != nil {
		log.Printf("error migrating agent:propertyschema status types: %v\n", err)
		return
	}
	BroadcastConfigUpdate()
	log.Printf("migrated %d agent:propertyschema definition(s) from status to select\n", changed)
}

func MigratePresetsBackgrounds() {
	configDirAbsPath := wavebase.GetWaveConfigDir()
	backgroundsFile := filepath.Join(configDirAbsPath, "backgrounds.json")
	if _, err := os.Stat(backgroundsFile); err == nil {
		return
	} else if !os.IsNotExist(err) {
		log.Printf("error checking backgrounds.json during migration: %v\n", err)
		return
	}
	bgFile := filepath.Join(configDirAbsPath, "presets", "bg.json")
	bgData, err := os.ReadFile(bgFile)
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("error reading presets/bg.json for migration: %v\n", err)
		}
		return
	}
	var rawMap map[string]json.RawMessage
	if err := json.Unmarshal(bgData, &rawMap); err != nil {
		log.Printf("error parsing presets/bg.json for migration: %v\n", err)
		return
	}
	filtered := make(map[string]json.RawMessage)
	for k, v := range rawMap {
		if strings.HasPrefix(k, "bg@") {
			filtered[k] = v
		}
	}
	if len(filtered) == 0 {
		return
	}
	outBarr, err := json.MarshalIndent(filtered, "", "  ")
	if err != nil {
		log.Printf("error marshaling backgrounds.json during migration: %v\n", err)
		return
	}
	if err := fileutil.AtomicWriteFile(backgroundsFile, outBarr, 0644); err != nil {
		log.Printf("error writing backgrounds.json during migration: %v\n", err)
		return
	}
	log.Printf("migrated %d background presets from presets/bg.json to backgrounds.json\n", len(filtered))
}

// CountCustomWidgets returns the number of custom widgets the user has defined.
// Custom widgets are identified as widgets whose ID doesn't start with "defwidget@".
func (fc *FullConfigType) CountCustomWidgets() int {
	count := 0
	for widgetID := range fc.Widgets {
		if !strings.HasPrefix(widgetID, "defwidget@") {
			count++
		}
	}
	return count
}

// CountCustomAIPresets returns the number of custom AI presets the user has defined.
// Custom AI presets are identified as presets that start with "ai@" but aren't "ai@global" or "ai@wave".
func (fc *FullConfigType) CountCustomAIPresets() int {
	count := 0
	for presetID := range fc.Presets {
		if strings.HasPrefix(presetID, "ai@") && presetID != "ai@global" && presetID != "ai@wave" {
			count++
		}
	}
	return count
}

// CountCustomAIModes returns the number of custom AI modes the user has defined.
// Custom AI modes are identified as modes that don't start with "waveai@".
func (fc *FullConfigType) CountCustomAIModes() int {
	count := 0
	for modeID := range fc.WaveAIModes {
		if !strings.HasPrefix(modeID, "waveai@") {
			count++
		}
	}
	return count
}

// CountCustomSettings returns the number of settings in the user's settings file.
// This excludes telemetry:enabled and autoupdate:channel which don't count as customizations.
func CountCustomSettings() int {
	// Load user settings
	userSettings, _ := ReadWaveHomeConfigFile("settings.json")
	if userSettings == nil {
		return 0
	}

	// Count all keys except telemetry:enabled and autoupdate:channel
	count := 0
	for key := range userSettings {
		if key == "telemetry:enabled" || key == "autoupdate:channel" {
			continue
		}
		count++
	}

	return count
}
