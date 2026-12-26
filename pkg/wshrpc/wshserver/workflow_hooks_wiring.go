// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// workflow_hooks_wiring.go connects the P4 workflow-hook rule engine
// (pkg/agenthook) to real runtime event sources:
//
//   - agentrun state transitions (via a chained OnStateChange observer) emit
//     onSessionDone (StateIdle coming out of sending/streaming) and
//     onSessionError (StateError) into the rule engine,
//   - the rule engine's action executors are bound to production sinks:
//     system notifications are published on the wps broker ("workflow:notify"),
//     hub-enqueue appends a durable JSONL item under the wave data dir,
//     hero-dispatch goes through agenthook.WorkflowRuntime.DispatchHero with
//     a wakeFn that drives HeroChatSendCommand headlessly.
//
// Chaining contract: the agentrun state observer installed by
// ensureAgentRunEventBridge (Event_AgentRun publisher + hero snapshot sync)
// is NEVER replaced — WireAgentRunWorkflowHooks installs the bridge first and
// then wraps it through Manager.ChainOnStateChange, so both observers run.
//
// Import direction stays one-way: this package may import pkg/agenthook;
// pkg/agenthook never imports pkg/wshrpc/wshserver.

package wshserver

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// WorkflowEventNotify is the wps broker event carrying one workflow
// system-notify action payload ({title, body, event, ruleId}).
const WorkflowEventNotify = "workflow:notify"

// serverHeroWakeFn is the production TriggerWakeFn: it sends the prompt to
// the target Hero headlessly through HeroChatSendCommand (Bot mode) and
// returns the resulting run id.
func serverHeroWakeFn(ctx context.Context, heroID, prompt string, _ *hub.ApplyResult) (string, error) {
	ws := &WshServer{}
	state, err := ws.HeroChatSendCommand(ctx, wshrpc.HeroChatSendRequest{
		HeroId:  heroID,
		Message: prompt,
	})
	if err != nil {
		return "", err
	}
	if state != nil && state.ActiveRun != nil {
		return state.ActiveRun.RunId, nil
	}
	return "", nil
}

// notifyWorkflowAction publishes one system-notify action on the wps broker
// (the frontend/Electron layer subscribes to WorkflowEventNotify).
func notifyWorkflowAction(ctx context.Context, title, body string) error {
	_ = ctx
	wps.Broker.Publish(wps.WaveEvent{
		Event: WorkflowEventNotify,
		Data: map[string]any{
			"title": title,
			"body":  body,
		},
	})
	return nil
}

// workflowHubEnqueuePath is the durable queue file written by the hub-enqueue
// action (<WaveDataDir>/workflow-hub-enqueue.jsonl).
func workflowHubEnqueuePath() (string, error) {
	dataDir := strings.TrimSpace(wavebase.GetWaveDataDir())
	if dataDir == "" {
		return "", fmt.Errorf("wave data dir is not configured; cannot enqueue workflow hub item")
	}
	return filepath.Join(dataDir, "workflow-hub-enqueue.jsonl"), nil
}

// workflowHubEnqueueItem is one JSONL line in workflow-hub-enqueue.jsonl.
type workflowHubEnqueueItem struct {
	EventID    string                        `json:"eventId"`
	RuleID     string                        `json:"ruleId"`
	RuleName   string                        `json:"ruleName,omitempty"`
	Action     string                        `json:"action"`
	Target     string                        `json:"actionTarget,omitempty"`
	Sample     agenthook.WorkflowSampleEvent `json:"sample"`
	EnqueuedAt int64                         `json:"enqueuedAt"`
}

// enqueueWorkflowHubItem appends one durable hub-enqueue item (0600 file,
// 0700 dir).
func enqueueWorkflowHubItem(_ context.Context, eventID string, rule wconfig.WorkflowHookRuleType, sample agenthook.WorkflowSampleEvent) error {
	path, err := workflowHubEnqueuePath()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return fmt.Errorf("create hub enqueue dir: %w", err)
	}
	line, err := json.Marshal(workflowHubEnqueueItem{
		EventID:    eventID,
		RuleID:     rule.Id,
		RuleName:   rule.Name,
		Action:     rule.Action,
		Target:     rule.ActionTarget,
		Sample:     sample,
		EnqueuedAt: time.Now().UnixMilli(),
	})
	if err != nil {
		return err
	}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_APPEND, 0600)
	if err != nil {
		return fmt.Errorf("open hub enqueue file: %w", err)
	}
	if _, err := f.Write(append(line, '\n')); err != nil {
		f.Close()
		return fmt.Errorf("append hub enqueue item: %w", err)
	}
	return f.Close()
}

// serverWorkflowExecutors binds the rule-engine executors to production
// sinks.
func serverWorkflowExecutors() agenthook.WorkflowExecutors {
	return agenthook.WorkflowExecutors{
		Notify:      notifyWorkflowAction,
		EnqueueHub:  enqueueWorkflowHubItem,
		HeroRuntime: agenthook.NewWorkflowRuntime(0, nil, serverHeroWakeFn),
		RulesLoader: agenthook.ListRules,
	}
}

// NewServerWorkflowRunner builds the production WorkflowRunner and ensures
// the agentrun state-change hook is chained (idempotent).
func NewServerWorkflowRunner() *agenthook.WorkflowRunner {
	runner := agenthook.NewWorkflowRunner(serverWorkflowExecutors())
	WireAgentRunWorkflowHooks(runner)
	return runner
}

var (
	serverWorkflowRunnerOnce sync.Once
	serverWorkflowRunnerInst *agenthook.WorkflowRunner
)

// defaultServerWorkflowRunner lazily builds the shared runner.
func defaultServerWorkflowRunner() *agenthook.WorkflowRunner {
	serverWorkflowRunnerOnce.Do(func() {
		serverWorkflowRunnerInst = NewServerWorkflowRunner()
	})
	return serverWorkflowRunnerInst
}

// EmitWorkflowEventAsync evaluates the rule engine for one event off the
// caller's goroutine. Errors are logged; the caller never blocks on action
// executors.
func EmitWorkflowEventAsync(eventID string, sample agenthook.WorkflowSampleEvent) {
	go runWorkflowEvent(defaultServerWorkflowRunner(), eventID, sample)
}

// runWorkflowEvent runs one event through the runner and logs action errors.
func runWorkflowEvent(runner *agenthook.WorkflowRunner, eventID string, sample agenthook.WorkflowSampleEvent) {
	if runner == nil {
		return
	}
	for _, res := range runner.HandleEvent(context.Background(), eventID, sample) {
		if res.Error != "" {
			log.Printf("[workflow-hook] rule=%s action=%s event=%s failed: %s", res.RuleID, res.Action, res.EventID, res.Error)
		}
	}
}

var workflowAgentRunWiringOnce sync.Once

// WireAgentRunWorkflowHooks chains workflow-event emission onto the agentrun
// state-change observer without overwriting the existing Event_AgentRun
// bridge. Idempotent: only the first call installs the chain, later calls are
// no-ops (including calls with a different runner).
func WireAgentRunWorkflowHooks(runner *agenthook.WorkflowRunner) {
	workflowAgentRunWiringOnce.Do(func() {
		// Install the existing bridge first so ChainOnStateChange wraps it
		// instead of the bridge's SetOnStateChange later replacing us.
		ensureAgentRunEventBridge()
		agentrun.DefaultManager().ChainOnStateChange(func(snap agentrun.RunSnapshot) {
			r := runner
			if r == nil {
				// Resolved lazily so a nil-runner wiring call can never
				// re-enter this once during runner construction.
				r = defaultServerWorkflowRunner()
			}
			emitAgentRunWorkflowEvent(r, snap)
		})
	})
}

// agentRunWorkflowEvent maps one headless run snapshot to a workflow trigger
// event (onSessionDone / onSessionError). ok=false means "no workflow event
// for this transition".
func agentRunWorkflowEvent(snap agentrun.RunSnapshot) (eventID string, sample agenthook.WorkflowSampleEvent, ok bool) {
	var event string
	switch {
	case snap.State == agentrun.StateIdle &&
		(snap.PrevState == agentrun.StateStreaming || snap.PrevState == agentrun.StateSending):
		event = agenthook.WorkflowEventSessionDone
	case snap.State == agentrun.StateError:
		event = agenthook.WorkflowEventSessionError
	default:
		return "", agenthook.WorkflowSampleEvent{}, false
	}
	if strings.TrimSpace(snap.RunID) == "" {
		return "", agenthook.WorkflowSampleEvent{}, false
	}
	durationSec := 0
	startMS := snap.StartedAt
	if startMS <= 0 {
		startMS = snap.CreatedAt
	}
	endMS := snap.EndedAt
	if endMS <= 0 {
		endMS = snap.UpdatedAt
	}
	if startMS > 0 && endMS > startMS {
		durationSec = int((endMS - startMS) / 1000)
	}
	sample = agenthook.WorkflowSampleEvent{
		Provider:    snap.Source,
		ProjectPath: snap.ProjectPath,
		Event:       event,
		DurationSec: durationSec,
		SessionId:   snap.SessionID,
	}
	// One idempotency key per (run, transition, turn): duplicate deliveries of
	// the same transition dedup, while a later turn in the same run gets a
	// fresh key.
	eventID = fmt.Sprintf("agentrun:%s:%s:%d", snap.RunID, event, snap.TurnCount)
	return eventID, sample, true
}

// emitAgentRunWorkflowEvent translates a snapshot and fires the runner
// asynchronously when the transition maps to a workflow event.
func emitAgentRunWorkflowEvent(runner *agenthook.WorkflowRunner, snap agentrun.RunSnapshot) {
	eventID, sample, ok := agentRunWorkflowEvent(snap)
	if !ok || runner == nil {
		return
	}
	go runWorkflowEvent(runner, eventID, sample)
}
