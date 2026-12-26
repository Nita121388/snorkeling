// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wps

import (
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
)

// IMPORTANT: When adding a new event constant, you MUST also:
//  1. Add a "// type: <TypeName>" comment (use "none" if no data is sent)
//  2. Add the constant to AllEvents below
//  3. Add an entry to WaveEventDataTypes in pkg/tsgen/tsgenevent.go
//     - Use reflect.TypeOf(YourType{}) for value types
//     - Use reflect.TypeOf((*YourType)(nil)) for pointer types
//     - Use nil if no data is sent for the event
const (
	Event_BlockClose                 = "blockclose"                  // type: string
	Event_ConnChange                 = "connchange"                  // type: wshrpc.ConnStatus
	Event_SysInfo                    = "sysinfo"                     // type: wshrpc.TimeSeriesData
	Event_ControllerStatus           = "controllerstatus"            // type: *blockcontroller.BlockControllerRuntimeStatus
	Event_AgentStatus                = "agentstatus"                 // type: *agentstatus.AgentStatus
	Event_BuilderStatus              = "builderstatus"               // type: wshrpc.BuilderStatusData
	Event_BuilderOutput              = "builderoutput"               // type: map[string]any
	Event_WaveObjUpdate              = "waveobj:update"              // type: waveobj.WaveObjUpdate
	Event_BlockFile                  = "blockfile"                   // type: *WSFileEventData
	Event_Config                     = "config"                      // type: wconfig.WatcherUpdate
	Event_UserInput                  = "userinput"                   // type: *userinput.UserInputRequest
	Event_RouteDown                  = "route:down"                  // type: none
	Event_RouteUp                    = "route:up"                    // type: none
	Event_WorkspaceUpdate            = "workspace:update"            // type: none
	Event_WaveAIRateLimit            = "waveai:ratelimit"            // type: *uctypes.RateLimitInfo
	Event_WaveAppAppGoUpdated        = "waveapp:appgoupdated"        // type: none
	Event_TsunamiUpdateMeta          = "tsunami:updatemeta"          // type: wshrpc.AppMeta
	Event_AIModeConfig               = "waveai:modeconfig"           // type: wconfig.AIModeConfigUpdate
	Event_BlockJobStatus             = "block:jobstatus"             // type: wshrpc.BlockJobStatusData
	Event_Badge                      = "badge"                       // type: baseds.BadgeEvent
	Event_AISessionsScanStatus       = "aisessions:scanstatus"       // type: aisessions.ScanStatusEvent
	Event_AISessionsTitleUpdated     = "aisessions:titleupdated"     // type: aisessions.TitleUpdatedEvent
	Event_AISessionsGenerationStatus = "aisessions:generationstatus" // type: aisessions.GenerationStatusEvent
	Event_AISessionsSessionsChanged  = "aisessions:sessionschanged"  // type: aisessions.SessionsChangedEvent
	Event_AISessionsAnnotationAssist = "aisessions:annotationassist" // type: aisessions.AnnotationAssistEvent
	Event_AgentRun                   = "agentrun"                    // type: agentrun.RunSnapshot
	Event_Walkthrough                = "walkthrough"                 // type: wshrpc.WalkthroughEvent
)

// Event_SysInfoSubscribers is a backend-internal control event (W3-1b): the
// main server publishes it whenever the event-level subscriber state of
// Event_SysInfo changes (Data is a bool), so remote connservers can stop
// collecting CPU/Mem when nobody is listening instead of relying on the
// fail-open assumption.
//
// Deliberately NOT part of AllEvents (and therefore not in the tsgen event
// map): it has no frontend consumer, only the remote connserver's Go
// EventListener subscribes to it, and listing it would churn
// frontend/types/waveevent.d.ts for zero functional gain.
const Event_SysInfoSubscribers = "sysinfo:subscribers"

var AllEvents []string = []string{
	Event_BlockClose,
	Event_ConnChange,
	Event_SysInfo,
	Event_ControllerStatus,
	Event_AgentStatus,
	Event_BuilderStatus,
	Event_BuilderOutput,
	Event_WaveObjUpdate,
	Event_BlockFile,
	Event_Config,
	Event_UserInput,
	Event_RouteDown,
	Event_RouteUp,
	Event_WorkspaceUpdate,
	Event_WaveAIRateLimit,
	Event_WaveAppAppGoUpdated,
	Event_TsunamiUpdateMeta,
	Event_AIModeConfig,
	Event_BlockJobStatus,
	Event_Badge,
	Event_AISessionsScanStatus,
	Event_AISessionsTitleUpdated,
	Event_AISessionsGenerationStatus,
	Event_AISessionsSessionsChanged,
	Event_AISessionsAnnotationAssist,
	Event_AgentRun,
	Event_Walkthrough,
}

type WaveEvent struct {
	Event   string   `json:"event"`
	Scopes  []string `json:"scopes,omitempty"`
	Sender  string   `json:"sender,omitempty"`
	Persist int      `json:"persist,omitempty"`
	Data    any      `json:"data,omitempty"`
}

func (e WaveEvent) HasScope(scope string) bool {
	return utilfn.ContainsStr(e.Scopes, scope)
}

type SubscriptionRequest struct {
	Event     string   `json:"event"`
	Scopes    []string `json:"scopes,omitempty"`
	AllScopes bool     `json:"allscopes,omitempty"`
}

const (
	FileOp_Create     = "create"
	FileOp_Delete     = "delete"
	FileOp_Append     = "append"
	FileOp_Truncate   = "truncate"
	FileOp_Invalidate = "invalidate"
)

type WSFileEventData struct {
	ZoneId   string `json:"zoneid"`
	FileName string `json:"filename"`
	FileOp   string `json:"fileop"`
	Data64   string `json:"data64"`
}
