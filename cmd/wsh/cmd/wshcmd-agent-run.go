// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/base64"
	"fmt"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// agentRunTimeoutFloorMs is the minimum RPC budget for a --wait call: waiting
// for a turn to finish has no upper bound (default turn timeout is 30m), so
// the floor keeps long waits from dying on the client side.
const agentRunWaitFloorMs = 60 * 60 * 1000 // 1h
const defaultAgentRunSettle = 4 * time.Second

var (
	agentRunProfile    string
	agentRunModel      string
	agentRunCwd        string
	agentRunSession    string
	agentRunPrompt     string
	agentRunTitle      string
	agentRunStdin      bool
	agentRunPromptFile string
	agentRunTimeout    time.Duration
	agentRunSettle     time.Duration
	agentRunWait       bool
	agentRunJSON       bool
	agentRunSource     string
	agentRunState      string
	agentRunAll        bool
	agentRunLimit      int
	agentRunSinceSeq   uint64
	agentRunText       string
	agentRunTextFile   string
	agentRunSteer      bool
	agentRunFollowUp   bool
)

var agentRunCmd = &cobra.Command{
	Use:   "run",
	Short: "Headless background agent runs (start/list/get/logs/send/abort/close)",
	Long: `Headless background agent runs.

A run is one agent subprocess working in the background: no TUI block, no
view, no GUI connection. It has a unified state machine (queued -> sending ->
streaming -> idle/aborted/error -> closed), a per-run JSONL event log
(~/.snorkeling/agent-runs/<runId>.jsonl), and it appears in 'session live'
and AI Sessions while alive.

  wsh agent run start --profile pi --prompt "fix the failing test" --json
  wsh agent run list --json
  wsh agent run logs <runId> --since-seq 10
  wsh agent run send <runId> --text "also run the linter" --steer
  wsh agent run abort <runId>
  wsh agent run close <runId>`,
}

var agentRunStartCmd = &cobra.Command{
	Use:   "start",
	Short: "Start one headless agent run",
	Long: `Start one headless agent run and return immediately with its run id.

--profile is required (agent catalog name); --model validates against the
profile's model list. --prompt or --stdin carries the first message; for
non-ASCII text (CJK, emoji) on Windows pass a UTF-8 file with --prompt-file
instead — argv can arrive re-encoded and corrupted. --wait blocks until the
first turn ends (idle/aborted/error/closed).`,
	Args:    cobra.NoArgs,
	RunE:    agentRunStartRun,
	PreRunE: preRunSetupRpcClient,
}

var agentRunListCmd = &cobra.Command{
	Use:     "list",
	Short:   "List headless runs (newest first)",
	Args:    cobra.NoArgs,
	RunE:    agentRunListRun,
	PreRunE: preRunSetupRpcClient,
}

var agentRunGetCmd = &cobra.Command{
	Use:     "get <runId>",
	Short:   "Get one headless run snapshot",
	Args:    cobra.ExactArgs(1),
	RunE:    agentRunGetRun,
	PreRunE: preRunSetupRpcClient,
}

var agentRunLogsCmd = &cobra.Command{
	Use:     "logs <runId>",
	Short:   "Read a headless run's event log (live ring, JSONL fallback)",
	Args:    cobra.ExactArgs(1),
	RunE:    agentRunLogsRun,
	PreRunE: preRunSetupRpcClient,
}

var agentRunSendCmd = &cobra.Command{
	Use:   "send <runId>",
	Short: "Send another message into a headless run",
	Long: `Send another user message into a run.

While a turn is running, pass --steer or --follow-up (queueing); without a
behavior the send is rejected with E_BUSY. From idle/aborted/error the
message starts a fresh turn.`,
	Args:    cobra.ExactArgs(1),
	RunE:    agentRunSendRun,
	PreRunE: preRunSetupRpcClient,
}

var agentRunAbortCmd = &cobra.Command{
	Use:     "abort <runId>",
	Short:   "Abort the current turn of a headless run",
	Args:    cobra.ExactArgs(1),
	RunE:    agentRunAbortRun,
	PreRunE: preRunSetupRpcClient,
}

var agentRunCloseCmd = &cobra.Command{
	Use:     "close <runId>",
	Short:   "Close a headless run and its agent subprocess",
	Args:    cobra.ExactArgs(1),
	RunE:    agentRunCloseRun,
	PreRunE: preRunSetupRpcClient,
}

var agentRunWaitCmd = &cobra.Command{
	Use:     "wait <runId>",
	Short:   "Block until a headless run finishes its current turn",
	Args:    cobra.ExactArgs(1),
	RunE:    agentRunWaitRun,
	PreRunE: preRunSetupRpcClient,
}

func init() {
	agentRunStartCmd.Flags().StringVar(&agentRunProfile, "profile", "", "agent profile (required, from the agent catalog)")
	agentRunStartCmd.Flags().StringVar(&agentRunModel, "model", "", "model id (or provider/id); default = profile default")
	agentRunStartCmd.Flags().StringVar(&agentRunCwd, "cwd", "", "working directory for the run")
	agentRunStartCmd.Flags().StringVar(&agentRunSession, "session", "", "existing agent session id to resume")
	agentRunStartCmd.Flags().StringVar(&agentRunPrompt, "prompt", "", "first message text")
	agentRunStartCmd.Flags().StringVar(&agentRunTitle, "title", "", "explicit run title (default: first prompt line, bounded to 48 runes)")
	agentRunStartCmd.Flags().BoolVar(&agentRunStdin, "stdin", false, "read the first message from stdin")
	agentRunStartCmd.Flags().StringVar(&agentRunPromptFile, "prompt-file", "", "read the first message from a UTF-8 file, or '-' for stdin (recommended on Windows, where argv can corrupt non-ASCII text)")
	agentRunStartCmd.Flags().StringVar(&agentRunPromptFile, "text-file", "", "alias for --prompt-file")
	agentRunStartCmd.Flags().DurationVar(&agentRunTimeout, "timeout", 0, "per-turn timeout (e.g. 30m, 90s); 0 = default 30m")
	agentRunStartCmd.Flags().BoolVar(&agentRunWait, "wait", false, "wait until the first turn ends before returning")
	agentRunStartCmd.Flags().BoolVar(&agentRunJSON, "json", false, "output the run snapshot as JSON")

	agentRunListCmd.Flags().StringVar(&agentRunSource, "source", "", "filter by agent source (pi/claude/codex)")
	agentRunListCmd.Flags().StringVar(&agentRunState, "state", "", "filter by run state (sending/streaming/idle/...)")
	agentRunListCmd.Flags().BoolVar(&agentRunAll, "all", false, "include closed runs (default: active only)")
	agentRunListCmd.Flags().IntVar(&agentRunLimit, "limit", 0, "cap the number of rows")
	agentRunListCmd.Flags().BoolVar(&agentRunJSON, "json", false, "output the run list as JSON")

	agentRunGetCmd.Flags().BoolVar(&agentRunJSON, "json", false, "output the run snapshot as JSON")

	agentRunLogsCmd.Flags().Uint64Var(&agentRunSinceSeq, "since-seq", 0, "only events with seq > since-seq")
	agentRunLogsCmd.Flags().IntVar(&agentRunLimit, "limit", 0, "cap the number of events returned")
	agentRunLogsCmd.Flags().BoolVar(&agentRunJSON, "json", false, "output the events as JSON")

	agentRunSendCmd.Flags().StringVar(&agentRunText, "text", "", "message text")
	agentRunSendCmd.Flags().BoolVar(&agentRunStdin, "stdin", false, "read the message from stdin")
	agentRunSendCmd.Flags().StringVar(&agentRunTextFile, "text-file", "", "read the message from a UTF-8 file, or '-' for stdin (recommended on Windows, where argv can corrupt non-ASCII text)")
	agentRunSendCmd.Flags().StringVar(&agentRunTextFile, "prompt-file", "", "alias for --text-file")
	agentRunSendCmd.Flags().BoolVar(&agentRunSteer, "steer", false, "steer the running turn (queue as steering input)")
	agentRunSendCmd.Flags().BoolVar(&agentRunFollowUp, "follow-up", false, "queue as a follow-up message after the running turn")
	agentRunSendCmd.Flags().DurationVar(&agentRunTimeout, "timeout", 0, "per-turn timeout for the new turn (only without --steer/--follow-up)")
	agentRunSendCmd.Flags().BoolVar(&agentRunWait, "wait", false, "wait until the turn ends before returning")
	agentRunSendCmd.Flags().BoolVar(&agentRunJSON, "json", false, "output the run snapshot as JSON")

	agentRunAbortCmd.Flags().BoolVar(&agentRunJSON, "json", false, "output the run snapshot as JSON")
	agentRunCloseCmd.Flags().BoolVar(&agentRunJSON, "json", false, "output the run snapshot as JSON")
	agentRunWaitCmd.Flags().DurationVar(&agentRunTimeout, "timeout", 0, "max time to wait (e.g. 15m, 90s); 0 = server default")
	agentRunWaitCmd.Flags().DurationVar(&agentRunSettle, "settle", defaultAgentRunSettle, "quiet window after turn_idle before returning (avoids returning on transient Pi tool-call gaps; 0 = immediate)")
	agentRunWaitCmd.Flags().BoolVar(&agentRunJSON, "json", false, "output the final run snapshot as JSON")

	agentRunCmd.AddCommand(agentRunStartCmd)
	agentRunCmd.AddCommand(agentRunListCmd)
	agentRunCmd.AddCommand(agentRunGetCmd)
	agentRunCmd.AddCommand(agentRunLogsCmd)
	agentRunCmd.AddCommand(agentRunSendCmd)
	agentRunCmd.AddCommand(agentRunAbortCmd)
	agentRunCmd.AddCommand(agentRunCloseCmd)
	agentRunCmd.AddCommand(agentRunWaitCmd)
	agentCmd.AddCommand(agentRunCmd)
}

// buildAgentRunStartRequest maps the bound flags to the RPC DTO. Split out so
// the flag -> DTO mapping is testable without an RPC client.
func buildAgentRunStartRequest() (wshrpc.AgentRunStartRequest, error) {
	req := wshrpc.AgentRunStartRequest{
		Profile:   strings.TrimSpace(agentRunProfile),
		Model:     strings.TrimSpace(agentRunModel),
		Cwd:       strings.TrimSpace(agentRunCwd),
		SessionId: strings.TrimSpace(agentRunSession),
		Title:     strings.TrimSpace(agentRunStartTitle()),
		Wait:      agentRunWait,
	}
	if agentRunTimeout > 0 {
		req.TimeoutMs = int64(agentRunTimeout / time.Millisecond)
	}
	prompt, err := resolveTextPayload(agentRunPrompt, agentRunStdin, agentRunPromptFile, "prompt", "stdin", "prompt-file")
	if err != nil {
		return req, err
	}
	// Prompt64 keeps newlines and very long prompts intact through the RPC
	// layer (same convention as agent resume --send).
	req.Prompt64 = base64.StdEncoding.EncodeToString([]byte(prompt))
	return req, nil
}

// agentRunStartTitle resolves the run title: an explicit --title wins; when
// empty, the server derives it from the first prompt line.
func agentRunStartTitle() string {
	if t := strings.TrimSpace(agentRunTitle); t != "" {
		return t
	}
	return agentRunPromptTitle()
}

// agentRunPromptTitle derives the run title from the prompt's first line
// (rune-safe, bounded to 48 runes) unless an explicit --title was given.
func agentRunPromptTitle() string {
	for _, line := range strings.Split(agentRunPrompt, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed != "" {
			runes := []rune(trimmed)
			if len(runes) > 48 {
				trimmed = string(runes[:48]) + "…"
			}
			return trimmed
		}
	}
	return ""
}

// buildAgentRunSendRequest maps the send flags to the RPC DTO.
func buildAgentRunSendRequest(runId string) (wshrpc.AgentRunSendRequest, error) {
	req := wshrpc.AgentRunSendRequest{
		RunId: strings.TrimSpace(runId),
		Wait:  agentRunWait,
	}
	if agentRunSteer && agentRunFollowUp {
		return req, fmt.Errorf("E_USAGE: --steer and --follow-up are mutually exclusive")
	}
	switch {
	case agentRunSteer:
		req.StreamingBehavior = "steer"
	case agentRunFollowUp:
		req.StreamingBehavior = "followUp"
	}
	if agentRunTimeout > 0 {
		req.TimeoutMs = int64(agentRunTimeout / time.Millisecond)
	}
	text, err := resolveTextPayload(agentRunText, agentRunStdin, agentRunTextFile, "text", "stdin", "text-file")
	if err != nil {
		return req, err
	}
	req.Text64 = base64.StdEncoding.EncodeToString([]byte(text))
	return req, nil
}

// agentRunRpcTimeoutMs picks the RPC budget: non-wait calls return quickly;
// --wait calls get at least the turn timeout plus slack, floored at 1h.
func agentRunRpcTimeoutMs(wait bool, turnTimeoutMs int64) int64 {
	if !wait {
		return 30000
	}
	budget := turnTimeoutMs + 5*60*1000
	if budget < agentRunWaitFloorMs {
		budget = agentRunWaitFloorMs
	}
	return budget
}

func writeAgentRunSnapshot(snap *wshrpc.AgentRunSnapshot) error {
	if agentRunJSON {
		return writeJSONResult(snap)
	}
	WriteStdout("runid\t%s\n", snap.RunId)
	WriteStdout("state\t%s\n", snap.State)
	if snap.SessionId != "" {
		WriteStdout("sessionid\t%s\n", snap.SessionId)
	}
	if snap.Source != "" {
		WriteStdout("source\t%s\n", snap.Source)
	}
	if snap.Model != "" {
		WriteStdout("model\t%s\n", snap.Model)
	}
	if snap.Title != "" {
		WriteStdout("title\t%s\n", snap.Title)
	}
	if snap.Phase != "" && snap.Phase != "none" {
		WriteStdout("phase\t%s\n", snap.Phase)
	}
	if snap.ToolName != "" {
		WriteStdout("tool\t%s\n", snap.ToolName)
	}
	if snap.Error != "" {
		WriteStdout("error\t%s\n", snap.Error)
	}
	if snap.LogPath != "" {
		WriteStdout("logpath\t%s\n", snap.LogPath)
	}
	if snap.TimedOut {
		WriteStdout("timedout\ttrue\n")
	}
	return nil
}

func agentRunStartRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("agent run start", rtnErr == nil)
	}()
	req, err := buildAgentRunStartRequest()
	if err != nil {
		return err
	}
	res, err := wshclient.AgentRunStartCommand(RpcClient, req, &wshrpc.RpcOpts{
		Timeout: agentRunRpcTimeoutMs(req.Wait, req.TimeoutMs),
	})
	if err != nil {
		return err
	}
	return writeAgentRunSnapshot(res)
}

func agentRunListRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("agent run list", rtnErr == nil)
	}()
	res, err := wshclient.AgentRunListCommand(RpcClient, wshrpc.AgentRunListRequest{
		Source: strings.TrimSpace(agentRunSource),
		State:  strings.TrimSpace(agentRunState),
		All:    agentRunAll,
		Limit:  agentRunLimit,
	}, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	if agentRunJSON {
		return writeJSONResult(res)
	}
	if len(res) == 0 {
		WriteStdout("no runs\n")
		return nil
	}
	for _, snap := range res {
		WriteStdout("%s\t%s\t%s\t%s\n", snap.RunId, snap.State, snap.Source, snap.SessionId)
	}
	return nil
}

func agentRunGetRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("agent run get", rtnErr == nil)
	}()
	res, err := wshclient.AgentRunGetCommand(RpcClient, wshrpc.AgentRunGetRequest{
		RunId: strings.TrimSpace(args[0]),
	}, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	return writeAgentRunSnapshot(res)
}

func agentRunLogsRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("agent run logs", rtnErr == nil)
	}()
	res, err := wshclient.AgentRunLogsCommand(RpcClient, wshrpc.AgentRunLogsRequest{
		RunId:    strings.TrimSpace(args[0]),
		SinceSeq: agentRunSinceSeq,
		Limit:    agentRunLimit,
	}, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	if agentRunJSON {
		return writeJSONResult(res)
	}
	if res.Dropped {
		WriteStdout("warning\tearlier events truncated\n")
	}
	for _, evt := range res.Events {
		detail := evt.Text
		if evt.ToolName != "" {
			detail = evt.ToolName
		}
		if evt.Error != "" {
			detail = evt.Error
		}
		if detail != "" {
			WriteStdout("%d\t%s\t%s\n", evt.Seq, evt.Type, detail)
		} else {
			WriteStdout("%d\t%s\n", evt.Seq, evt.Type)
		}
	}
	return nil
}

func agentRunSendRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("agent run send", rtnErr == nil)
	}()
	req, err := buildAgentRunSendRequest(args[0])
	if err != nil {
		return err
	}
	res, err := wshclient.AgentRunSendCommand(RpcClient, req, &wshrpc.RpcOpts{
		Timeout: agentRunRpcTimeoutMs(req.Wait, req.TimeoutMs),
	})
	if err != nil {
		return err
	}
	return writeAgentRunSnapshot(res)
}

func agentRunAbortRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("agent run abort", rtnErr == nil)
	}()
	res, err := wshclient.AgentRunAbortCommand(RpcClient, wshrpc.AgentRunAbortRequest{
		RunId: strings.TrimSpace(args[0]),
	}, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	return writeAgentRunSnapshot(res)
}

func agentRunCloseRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("agent run close", rtnErr == nil)
	}()
	res, err := wshclient.AgentRunCloseCommand(RpcClient, wshrpc.AgentRunCloseRequest{
		RunId: strings.TrimSpace(args[0]),
	}, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	return writeAgentRunSnapshot(res)
}

func agentRunWaitRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("agent run wait", rtnErr == nil)
	}()
	timeoutMs := agentRunTimeout.Milliseconds()
	settleMs := agentRunSettle.Milliseconds()
	if settleMs < 0 {
		settleMs = 0
	}
	res, err := wshclient.AgentRunWaitCommand(RpcClient, wshrpc.AgentRunWaitRequest{
		RunId:     strings.TrimSpace(args[0]),
		TimeoutMs: timeoutMs,
		SettleMs:  settleMs,
	}, &wshrpc.RpcOpts{
		Timeout: agentRunRpcTimeoutMs(true, timeoutMs),
	})
	if err != nil {
		return err
	}
	if err := writeAgentRunSnapshot(res); err != nil {
		return err
	}
	if res.TimedOut {
		WshExitCode = 3
	}
	return nil
}
