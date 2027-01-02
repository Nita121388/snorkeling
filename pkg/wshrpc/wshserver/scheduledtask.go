// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/base64"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentcatalog"
	"github.com/wavetermdev/waveterm/pkg/agentrun"
	"github.com/wavetermdev/waveterm/pkg/aisessions/chat"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/scheduler"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func GetWatcherFullConfig() wconfig.FullConfigType {
	return wconfig.ReadFullConfig()
}

// maxAgentScheduledTasks is the per-creator quota for agent-created tasks
// (security gate: an external agent can schedule arbitrary prompts, so the
// count is capped and the message tells the caller where it stands).
const maxAgentScheduledTasks = 10

// ScheduledTask global instances set on startup via InitScheduledTasks.
var (
	schedScheduler scheduler.PlatformScheduler
	schedRunner    *scheduler.DefaultTaskRunner
	schedStore     *scheduler.RunStore
)

// schedTaskMu serializes every persisted-task mutation (load → validate/mutate
// → SetBaseConfigValue). The settings.json read-modify-write is otherwise a
// lost-update race between concurrent RPC handlers (one goroutine per
// request): a stale items slice silently overwrites concurrent creates,
// deletes and run-meta updates. Scheduler calls (AddTask/UpdateTask) happen
// AFTER the lock is released — the scheduler has its own mutex and never
// calls back into this one, so there is no lock-order cycle.
var schedTaskMu sync.Mutex

func InitScheduledTasks() {
	schedRunner = &scheduler.DefaultTaskRunner{}
	schedStore = scheduler.NewPersistentRunStore(scheduler.DefaultHistoryPath())
	schedRunner.Store = schedStore
	schedRunner.UpdateMeta = updateScheduledTaskMeta
	// Hero-bound tasks resolve their home base through pkg/hero; the root dir
	// comes from settings.json "hero:rootdir" (pkg/hero is stdlib-only, so the
	// app layer supplies it). An empty value keeps pkg/hero's own chain.
	scheduler.HeroRootSetting = heroSettingRoot
	// Mode=block tasks build the agent block through the exact path the GUI and
	// `agent launch` use (catalog validation happens before any block is
	// created; send failure leaves a usable, visible block).
	schedRunner.LaunchBlock = launchBlockForTask
	schedRunner.LaunchBlockWithID = launchBlockWithIDForTask
	// Mode=send tasks deliver the prompt into an EXISTING agent block through
	// the exact path the GUI and `agent send` use (AgentSendCommand); the
	// resolver never creates a block, so high-frequency (5m) polling tasks do
	// not mint a new block every fire.
	schedRunner.SendToBlock = sendToBlockForTask
	// Headless runs go through pkg/agentrun when the task's harness is a
	// registered chat provider (pi/claude/codex/antigravity): live state,
	// interruptible, JSONL log. Unsupported harnesses return nil and fall
	// back to the one-shot RunHeadlessOnce below.
	schedRunner.RunHeadlessAgent = runHeadlessAgentForTask
	// Keep the headless model mapping identical to the launch path: pi refuses
	// bare ids that resolve under several authenticated providers, and the one
	// provider/id expansion lives in canonicalizeModelArg (agentlaunch.go).
	scheduler.CanonicalizeModelArg = func(profile agentcatalog.ProfileInfo, model string) string {
		return canonicalizeModelArg(profile, model)
	}
	// Inject a short-lived least-privilege scoped wsh token (observe+data) into
	// one-shot headless runs so scheduled tasks can call `wsh hub`/`wsh data`.
	scheduler.HeadlessEnvProvider = buildHeadlessWshEnv
	ensureAgentRunEventBridge()
	schedScheduler = scheduler.NewInProcessScheduler(schedRunner)
	_ = schedScheduler.Start()
	// Load persisted tasks and add them to scheduler
	items := loadScheduledTaskItems()
	// Startup catch-up (decision #1, C 档): tasks that missed their scheduled
	// occurrence while the app was off are re-run once, serially, and marked
	// LastRunStatus=missed-run. Runs BEFORE the AddTask loop so every task is
	// re-scheduled from its (possibly advanced) LastRunAt.
	scheduler.CatchUpMissed(schedRunner, items, time.Now(), markScheduledTaskMissedRun)
	for i := range items {
		_ = schedScheduler.AddTask(&items[i])
	}
}

// sendToBlockForTask is the injected send executor for Mode=send tasks:
// resolve the target live agent block (explicit id > tab+hero > tab
// single-agent) and deliver the prompt through AgentSendCommand. It never
// creates, modifies or closes any block; a missing target errors out with
// E_NOT_FOUND instead of silently relaunching.
func sendToBlockForTask(task *wconfig.ScheduledTaskType) (string, error) {
	ctx := context.Background()
	blocks, err := liveBlocksForSend(ctx)
	if err != nil {
		return "", fmt.Errorf("E_INTERNAL: listing live blocks: %v", err)
	}
	target, reason, err := scheduler.ResolveSendTarget(task, blocks)
	if err != nil {
		// The resolver error already carries the candidate listing; prepend the
		// task context so a run record names the task and what it expected.
		return "", fmt.Errorf("%v (task %q, expected block %q / tab %q)", err, task.Name, strings.TrimSpace(task.Block), strings.TrimSpace(task.Tab))
	}
	log.Printf("[scheduledtask] send target resolved: block=%s reason=%q task=%s", target.BlockId, reason, task.Id)
	// An explicitly pinned block may belong to another hero: allowed (the id
	// is an explicit choice), but the hero name goes to the log.
	if strings.TrimSpace(task.Block) != "" && target.HeroId != "" {
		log.Printf("[scheduledtask] target block %s belongs to hero %s (%s)", target.BlockId, target.HeroName, target.HeroId)
	}
	prompt := strings.TrimSpace(task.Prompt)
	if prompt == "" {
		return "", fmt.Errorf("E_USAGE: send mode requires a prompt")
	}
	submit := true
	wait := true
	req := wshrpc.AgentSendRequest{
		BlockId: target.BlockId,
		// Text64 keeps the prompt intact through the RPC layer, same as block mode.
		Text64: base64.StdEncoding.EncodeToString([]byte(prompt)),
		Submit: &submit,
		Wait:   &wait,
		WaitMs: 30000,
	}
	if _, err := WshServerImpl.AgentSendCommand(ctx, req); err != nil {
		return target.BlockId, err
	}
	return target.BlockId, nil
}

// liveBlocksForSend builds the resolver input from the block store: every
// live term-view block (agent or plain terminal) with its tab, title and
// hero identity. Closed blocks simply do not appear, which is how a deleted
// target surfaces as E_NOT_FOUND in the resolver.
func liveBlocksForSend(ctx context.Context) ([]scheduler.LiveBlockInfo, error) {
	blocks, err := wstore.DBGetAllObjsByType[*waveobj.Block](ctx, waveobj.OType_Block)
	if err != nil {
		return nil, err
	}
	var infos []scheduler.LiveBlockInfo
	for _, b := range blocks {
		if b == nil {
			continue
		}
		view := strings.TrimSpace(b.Meta.GetString(waveobj.MetaKey_View, ""))
		if view != "term" {
			continue
		}
		tabId, terr := wstore.DBFindTabForBlockId(ctx, b.OID)
		if terr != nil || tabId == "" {
			// Not in any tab layout: not a sendable live block.
			continue
		}
		provider := strings.TrimSpace(b.Meta.GetString(blockcontroller.MetaKey_AgentProvider, ""))
		sessionId := strings.TrimSpace(b.Meta.GetString(blockcontroller.MetaKey_AgentSessionId, ""))
		heroId := strings.TrimSpace(b.Meta.GetString(scheduler.HeroMetaKey, ""))
		heroName := strings.TrimSpace(b.Meta.GetString(scheduler.HeroNameMetaKey, ""))
		title := strings.TrimSpace(b.Meta.GetString(waveobj.MetaKey_DisplayName, ""))
		if title == "" {
			title = provider
		}
		infos = append(infos, scheduler.LiveBlockInfo{
			BlockId:  b.OID,
			TabId:    tabId,
			View:     view,
			Title:    title,
			HeroId:   heroId,
			HeroName: heroName,
			IsAgent:  provider != "" || sessionId != "" || heroId != "",
		})
	}
	return infos, nil
}

// heroSettingRoot returns settings.json's hero:rootdir through the live
// config watcher — the same source the AISessions service uses. pkg/hero stays
// stdlib-only, so the app is the layer that knows about settings.
func heroSettingRoot() string {
	return strings.TrimSpace(wconfig.GetWatcher().GetFullConfig().Settings.HeroRootDir)
}

// launchBlockForTask is the injected block launcher: equivalent to
// `wsh agent launch --profile <p> --model <m> --cwd <workdir> --tab <tab> --send <prompt>`.
// For a hero-bound task the cwd is the hero home and, once the block exists,
// the same hero meta the frontend writes (`hero`, `hero:name`) is applied so
// the A4 roster / hover card / AISessions aggregation can recognize it.
func launchBlockForTask(task *wconfig.ScheduledTaskType) error {
	_, err := launchBlockWithIDForTask(task)
	return err
}

func launchBlockWithIDForTask(task *wconfig.ScheduledTaskType) (string, error) {
	exec := scheduler.ResolveTaskExecution(task)
	launchReq := blockLaunchRequest(task, exec)
	rtn, err := WshServerImpl.AgentLaunchCommand(context.Background(), launchReq)
	blockId := ""
	if rtn != nil {
		blockId = rtn.BlockId
	}
	if patch := heroBlockMetaPatch(exec); patch != nil && blockId != "" {
		setMetaData := wshrpc.CommandSetMetaData{
			ORef: waveobj.MakeORef(waveobj.OType_Block, blockId),
			Meta: patch,
		}
		if merr := WshServerImpl.SetMetaCommand(context.Background(), setMetaData); merr != nil {
			log.Printf("[scheduledtask] warning: could not apply hero meta on block %s: %v", blockId, merr)
		}
	}
	return blockId, err
}

// blockLaunchRequest builds the AgentLaunchRequest for a scheduled task from
// its resolved execution shape (single derivation point, scheduler package).
func blockLaunchRequest(task *wconfig.ScheduledTaskType, exec scheduler.TaskExecution) wshrpc.AgentLaunchRequest {
	tab := strings.TrimSpace(task.Tab)
	if tab == "" || tab == "current" {
		tab = "active"
	}
	launchReq := wshrpc.AgentLaunchRequest{
		Profile: exec.AgentProfile,
		Model:   exec.Model,
		Tab:     tab,
		Cwd:     exec.Workdir,
	}
	if prompt := strings.TrimSpace(task.Prompt); prompt != "" {
		launchReq.Send = &wshrpc.AgentSendRequest{
			Text64: base64.StdEncoding.EncodeToString([]byte(prompt)),
		}
	}
	return launchReq
}

// heroBlockMetaPatch returns the hero meta applied to a freshly created block,
// or nil when the task has no usable hero. Key names are the frontend
// constants (AgentHeroIdMetaKey/AgentHeroNameMetaKey), and hero:name is always
// non-empty for a resolvable hero (name, falling back to the id).
func heroBlockMetaPatch(exec scheduler.TaskExecution) waveobj.MetaMapType {
	if exec.HeroID == "" || exec.HeroName == "" {
		return nil
	}
	return waveobj.MetaMapType{
		scheduler.HeroMetaKey:     exec.HeroID,
		scheduler.HeroNameMetaKey: exec.HeroName,
	}
}

// updateScheduledTaskMeta records lastRun fields on the persisted task and refreshes the
// in-process scheduler with the updated metadata (schedule is unchanged).
func updateScheduledTaskMeta(taskID string, status string, durationMs int64, errMsg string) {
	schedTaskMu.Lock()
	items := loadScheduledTaskItems()
	var updated *wconfig.ScheduledTaskType
	for i := range items {
		if items[i].Id == taskID {
			now := time.Now().UTC().Format(time.RFC3339)
			items[i].UpdatedAt = now
			items[i].LastRunAt = &now
			lastRunStatus := status
			items[i].LastRunStatus = &lastRunStatus
			items[i].RunCount++
			updated = &items[i]
			break
		}
	}
	if updated == nil {
		schedTaskMu.Unlock()
		return
	}
	if err := wconfig.SetBaseConfigValue(map[string]any{wconfig.ConfigKey_ScheduledTasksItems: items}); err != nil {
		log.Printf("[scheduledtask] failed to persist run meta for task %s: %v", taskID, err)
	}
	updatedCopy := *updated
	schedTaskMu.Unlock()
	if schedScheduler != nil {
		_ = schedScheduler.UpdateTask(&updatedCopy)
	}
}

// markScheduledTaskMissedRun overwrites LastRunStatus with missed-run after a
// startup catch-up run (LastRunAt/RunCount were already written by the run
// itself). The rewrite intentionally keeps the run's own LastRunAt so the next
// startup cannot re-fire the same miss.
func markScheduledTaskMissedRun(taskID string) {
	schedTaskMu.Lock()
	defer schedTaskMu.Unlock()
	items := loadScheduledTaskItems()
	for i := range items {
		if items[i].Id == taskID {
			status := scheduler.RunStatusMissedRun
			items[i].LastRunStatus = &status
			if err := wconfig.SetBaseConfigValue(map[string]any{wconfig.ConfigKey_ScheduledTasksItems: items}); err != nil {
				log.Printf("[scheduledtask] failed to persist missed-run status for task %s: %v", taskID, err)
			}
			return
		}
	}
}

func loadScheduledTaskItems() []wconfig.ScheduledTaskType {
	fc := GetWatcherFullConfig()
	return fc.Settings.ScheduledTasksItems
}

func (ws *WshServer) ScheduledTaskListCommand(ctx context.Context) ([]wconfig.ScheduledTaskType, error) {
	return loadScheduledTaskItems(), nil
}

func (ws *WshServer) ScheduledTaskGetCommand(ctx context.Context, taskId string) (*wconfig.ScheduledTaskType, error) {
	items := loadScheduledTaskItems()
	for i := range items {
		if items[i].Id == taskId {
			return &items[i], nil
		}
	}
	return nil, nil
}

func (ws *WshServer) ScheduledTaskCreateCommand(ctx context.Context, data wconfig.ScheduledTaskType) (wconfig.ScheduledTaskType, error) {
	if data.Id == "" {
		return data, fmt.Errorf("E_USAGE: task id is required")
	}
	// CreatedBy is a server-side fact, never a caller-declared field: external
	// agent calls (scoped token on the link) land as "agent", everything else
	// as "user". A client cannot paint itself as a user to dodge the quota.
	createdBy := "user"
	if callerIsAgent(ctx) {
		createdBy = "agent"
	}
	data.CreatedBy = createdBy
	schedTaskMu.Lock()
	items := loadScheduledTaskItems()
	for i := range items {
		if items[i].Id == data.Id {
			schedTaskMu.Unlock()
			return data, fmt.Errorf("E_CONFLICT: task with id %q already exists", data.Id)
		}
	}
	if createdBy == "agent" {
		agentCount := 0
		for i := range items {
			if items[i].CreatedBy == "agent" {
				agentCount++
			}
		}
		if agentCount >= maxAgentScheduledTasks {
			schedTaskMu.Unlock()
			return data, fmt.Errorf(
				"E_QUOTA: agent task quota reached (%d/%d); delete an existing task (wsh scheduledtask delete <id>) before creating another",
				agentCount, maxAgentScheduledTasks)
		}
	}
	items = append(items, data)
	err := wconfig.SetBaseConfigValue(map[string]any{wconfig.ConfigKey_ScheduledTasksItems: items})
	schedTaskMu.Unlock()
	if err != nil {
		return data, err
	}
	if schedScheduler != nil {
		_ = schedScheduler.AddTask(&data)
	}
	return data, nil
}

func (ws *WshServer) ScheduledTaskUpdateCommand(ctx context.Context, data wconfig.ScheduledTaskType) error {
	if data.Id == "" {
		return fmt.Errorf("E_USAGE: task id is required")
	}
	schedTaskMu.Lock()
	items := loadScheduledTaskItems()
	found := false
	for i := range items {
		if items[i].Id == data.Id {
			// Ownership and creation time are immutable: an agent must not be
			// able to relabel an agent task as user-created to dodge the quota,
			// and update is not an upsert (that would also bypass the quota gate).
			data.CreatedBy = items[i].CreatedBy
			if items[i].CreatedAt != "" {
				data.CreatedAt = items[i].CreatedAt
			}
			items[i] = data
			found = true
			break
		}
	}
	if !found {
		schedTaskMu.Unlock()
		return fmt.Errorf("E_NOT_FOUND: task %q not found", data.Id)
	}
	err := wconfig.SetBaseConfigValue(map[string]any{wconfig.ConfigKey_ScheduledTasksItems: items})
	schedTaskMu.Unlock()
	if err != nil {
		return err
	}
	if schedScheduler != nil {
		_ = schedScheduler.UpdateTask(&data)
	}
	return nil
}

func (ws *WshServer) ScheduledTaskDeleteCommand(ctx context.Context, taskId string) error {
	schedTaskMu.Lock()
	items := loadScheduledTaskItems()
	filtered := make([]wconfig.ScheduledTaskType, 0, len(items))
	for _, t := range items {
		if t.Id != taskId {
			filtered = append(filtered, t)
		}
	}
	err := wconfig.SetBaseConfigValue(map[string]any{wconfig.ConfigKey_ScheduledTasksItems: filtered})
	schedTaskMu.Unlock()
	if err != nil {
		return err
	}
	if schedScheduler != nil {
		_ = schedScheduler.RemoveTask(taskId)
	}
	return nil
}

func (ws *WshServer) ScheduledTaskRunNowCommand(ctx context.Context, taskId string) error {
	if schedScheduler == nil {
		return fmt.Errorf("E_INTERNAL: scheduler not initialized")
	}
	return schedScheduler.RunNow(taskId)
}

// ScheduledTaskRunCommand runs a task now and waits for it to finish. It is
// deliberately synchronous (unlike RunNow) so `wsh scheduledtask run` and the
// MCP run tool observe the real outcome: exit code, duration and log path.
func (ws *WshServer) ScheduledTaskRunCommand(ctx context.Context, taskId string) (*wshrpc.ScheduledTaskRunResult, error) {
	if schedRunner == nil {
		return nil, fmt.Errorf("E_INTERNAL: scheduler not initialized")
	}
	items := loadScheduledTaskItems()
	for i := range items {
		if items[i].Id == taskId {
			res := schedRunner.RunTaskWithTrigger(&items[i], scheduler.TriggerManual)
			return scheduledRunResultToWsh(res), nil
		}
	}
	return nil, fmt.Errorf("E_NOT_FOUND: task %q not found", taskId)
}

// scheduledRunResultToWsh converts the runner's result into the wire shape,
// bounding Output so a huge agent log cannot balloon the RPC payload.
func scheduledRunResultToWsh(res *scheduler.RunResult) *wshrpc.ScheduledTaskRunResult {
	if res == nil {
		return &wshrpc.ScheduledTaskRunResult{Status: scheduler.RunStatusError, Error: "nil run result"}
	}
	const maxOutputBytes = 64 * 1024
	out := res.Output
	if len(out) > maxOutputBytes {
		out = out[:maxOutputBytes] + "...(truncated)"
	}
	return &wshrpc.ScheduledTaskRunResult{
		TaskId:     res.TaskId,
		Status:     res.Status,
		Error:      res.Error,
		DurationMs: res.DurationMs,
		ExitCode:   res.ExitCode,
		Mode:       res.Mode,
		Trigger:    res.Trigger,
		OutputPath: res.OutputPath,
		RunId:      res.RunId,
		BlockId:    res.BlockId,
		Output:     out,
	}
}

func (ws *WshServer) ScheduledTaskHistoryCommand(ctx context.Context, taskId string) ([]wconfig.ScheduledTaskRunRecord, error) {
	if schedStore == nil {
		return []wconfig.ScheduledTaskRunRecord{}, nil
	}
	return schedStore.GetRuns(taskId, 50), nil
}

// ScheduledTaskRunLogCommand reads a run's persisted log file (.jsonl from
// pkg/agentrun or .log from RunHeadlessOnce). Only paths inside
// <SnorkelingHome>/scheduledtask-runs or <SnorkelingHome>/agent-runs are allowed.
func (ws *WshServer) ScheduledTaskRunLogCommand(ctx context.Context, req wshrpc.ScheduledTaskRunLogRequest) (*wshrpc.ScheduledTaskRunLogResult, error) {
	safePath, err := scheduler.ValidateRunLogPath(req.OutputPath, scheduler.AllowedRunLogRoots())
	if err != nil {
		return nil, err
	}
	if strings.HasSuffix(strings.ToLower(safePath), ".jsonl") {
		limit := req.Limit
		if limit <= 0 {
			limit = 200
		}
		events, err := agentrun.ReadLogEvents(safePath, 0, limit)
		if err != nil {
			return nil, err
		}
		rpcEvents := make([]wshrpc.AgentRunLogEvent, 0, len(events))
		for _, evt := range events {
			rpcEvents = append(rpcEvents, chatEventToRPC(evt))
		}
		return &wshrpc.ScheduledTaskRunLogResult{
			Kind:       "jsonl",
			OutputPath: safePath,
			Events:     rpcEvents,
		}, nil
	}
	content, truncated, err := scheduler.ReadTextLogTail(safePath, req.MaxBytes)
	if err != nil {
		return nil, err
	}
	return &wshrpc.ScheduledTaskRunLogResult{
		Kind:       "text",
		OutputPath: safePath,
		Content:    content,
		Truncated:  truncated,
	}, nil
}

// scheduledHeadlessAgentTimeout bounds an agentrun-backed scheduled run (the
// same 30m budget RunHeadlessOnce applies to its one-shot exec).
const scheduledHeadlessAgentTimeout = 30 * time.Minute

// defaultAgentProfileName resolves the catalog's default profile (used when a
// task leaves AgentProfile empty).
func defaultAgentProfileName() string {
	for _, p := range agentcatalog.List() {
		if p.Default {
			return p.Name
		}
	}
	return "pi"
}

// runHeadlessAgentForTask executes a scheduled task's prompt through
// pkg/agentrun when its harness is a registered chat provider. It returns nil
// whenever the legacy one-shot path should run instead (custom AgentCmd, no
// prompt, or a harness with no chat adapter such as gemini), so behavior for
// everything else is exactly the pre-hook RunHeadlessOnce.
func runHeadlessAgentForTask(task *wconfig.ScheduledTaskType) *scheduler.RunResult {
	if task == nil {
		return nil
	}
	if task.AgentCmd != nil && strings.TrimSpace(*task.AgentCmd) != "" {
		return nil // custom command: the one-shot exec path owns it
	}
	if strings.TrimSpace(task.Prompt) == "" {
		return nil
	}
	profileName := strings.TrimSpace(task.AgentProfile)
	if profileName == "" {
		profileName = defaultAgentProfileName()
	}
	if _, err := chat.ProviderForSource(profileName); err != nil {
		return nil // no chat harness for this profile (gemini, custom...): fall back
	}

	ctx, cancel := context.WithTimeout(context.Background(), scheduledHeadlessAgentTimeout)
	defer cancel()
	mgr := agentrun.DefaultManager()
	title := strings.TrimSpace(task.Name)
	if title != "" {
		title = "[定时] " + title
	}
	snap, err := mgr.Start(ctx, agentrun.StartRequest{
		Source:      profileName,
		ProjectPath: strings.TrimSpace(task.Workdir),
		Model:       strings.TrimSpace(task.Model),
		HeroID:      strings.TrimSpace(task.Hero),
		Requester:   "scheduledtask",
		Title:       title,
		Prompt:      task.Prompt,
	})
	if err != nil {
		return &scheduler.RunResult{
			TaskId:   task.Id,
			Status:   scheduler.RunStatusError,
			Error:    err.Error(),
			ExitCode: -1,
		}
	}
	final, waitErr := mgr.Wait(ctx, snap.RunID)
	_, _ = mgr.Close(snap.RunID)

	res := &scheduler.RunResult{
		TaskId:     task.Id,
		RunId:      snap.RunID,
		Output:     final.LastAssistantText,
		OutputPath: final.LogPath,
	}
	if waitErr != nil {
		res.Status = scheduler.RunStatusTimeout
		res.Error = waitErr.Error()
		res.ExitCode = -1
		return res
	}
	if final.Error != "" || final.State == agentrun.StateError {
		res.Status = scheduler.RunStatusError
		res.Error = final.Error
		res.ExitCode = -1
		return res
	}
	res.Status = scheduler.RunStatusSuccess
	res.ExitCode = 0
	return res
}
