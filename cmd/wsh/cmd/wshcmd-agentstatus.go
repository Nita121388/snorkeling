// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/agentstatus"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

var agentStatusCmd = &cobra.Command{
	Use:     "agentstatus {working|idle|blocked|release|unknown}",
	Short:   "report an agent status for the current block",
	Args:    cobra.ExactArgs(1),
	RunE:    agentStatusRun,
	PreRunE: preRunSetupRpcClient,
}

var agentStatusInstallHooksCmd = &cobra.Command{
	Use:   "install-hooks [codex|claude|opencode|pi|antigravity|all]",
	Short: "install agent status hooks that report agent status",
	Args:  cobra.MaximumNArgs(1),
	RunE:  agentStatusInstallHooksRun,
}

var (
	agentStatusProvider    string
	agentStatusSessionId   string
	agentStatusSource      string
	agentStatusPhase       string
	agentStatusMessage     string
	agentStatusMessageFile string
	agentStatusReason      string
	agentStatusToolName    string
	agentStatusSeq         int64
	agentStatusTtlMs       int64
	agentStatusJSON        bool
)

func agentStatusDebugLog(format string, args ...any) {
	baseDir := os.Getenv("LOCALAPPDATA")
	if baseDir == "" {
		baseDir = os.TempDir()
	}
	file, err := os.OpenFile(filepath.Join(baseDir, "snorkeling-agentstatus-hook.log"), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return
	}
	defer file.Close()
	values := append([]any{time.Now().Format(time.RFC3339Nano)}, args...)
	_, _ = fmt.Fprintf(file, "%s wsh "+format+"\n", values...)
}

func init() {
	rootCmd.AddCommand(agentStatusCmd)
	agentStatusCmd.AddCommand(agentStatusInstallHooksCmd)
	agentStatusCmd.Flags().StringVar(&agentStatusProvider, "provider", "", "agent provider")
	agentStatusCmd.Flags().StringVar(&agentStatusSessionId, "session-id", "", "agent session id")
	agentStatusCmd.Flags().StringVar(&agentStatusSource, "source", agentstatus.SourceHook, "status source")
	agentStatusCmd.Flags().StringVar(&agentStatusPhase, "phase", "", "agent phase")
	agentStatusCmd.Flags().StringVar(&agentStatusMessage, "message", "", "status message")
	agentStatusCmd.Flags().StringVar(&agentStatusMessageFile, "message-file", "", "read the message from a UTF-8 file, or '-' for stdin (recommended on Windows, where argv can corrupt non-ASCII text)")
	agentStatusCmd.Flags().StringVar(&agentStatusReason, "reason", "", "status reason (classification text, e.g. model-http-429)")
	agentStatusCmd.Flags().StringVar(&agentStatusToolName, "tool", "", "tool name")
	agentStatusCmd.Flags().Int64Var(&agentStatusSeq, "seq", 0, "monotonic sequence number")
	agentStatusCmd.Flags().Int64Var(&agentStatusTtlMs, "ttl-ms", 0, "status time-to-live in milliseconds")
	agentStatusCmd.Flags().BoolVar(&agentStatusJSON, "json", false, "print reported status as JSON")
}

func agentStatusInstallHooksRun(cmd *cobra.Command, args []string) error {
	target := agentstatus.HookTargetAll
	if len(args) > 0 {
		target = args[0]
	}
	results, err := agentstatus.InstallHooks(target)
	if err != nil {
		return err
	}
	for _, result := range results {
		WriteStdout("installed %s agent status hook: %s\n", result.Provider, result.HookPath)
		if result.HooksPath != "" {
			WriteStdout("updated hooks: %s\n", result.HooksPath)
		}
		if result.SettingsPath != "" {
			WriteStdout("updated settings: %s\n", result.SettingsPath)
		}
		if result.ConfigPath != "" {
			WriteStdout("updated config: %s\n", result.ConfigPath)
		}
	}
	return nil
}

// resolveAgentStatusMessage reads --message-file (a UTF-8 file, or '-' for
// stdin) into agentStatusMessage so the report treats it as the --message
// value. Windows note: see wshcmd-textinput.go — CJK in argv can arrive
// re-encoded, the file path keeps the bytes intact.
func resolveAgentStatusMessage() error {
	if agentStatusMessageFile == "" {
		return nil
	}
	if agentStatusMessage != "" {
		return fmt.Errorf("E_USAGE: --message and --message-file are mutually exclusive")
	}
	text, err := readTextPayloadFile(agentStatusMessageFile)
	if err != nil {
		return err
	}
	agentStatusMessage = text
	return nil
}

func agentStatusRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("agentstatus", rtnErr == nil)
	}()
	if err := resolveAgentStatusMessage(); err != nil {
		return err
	}

	report := agentstatus.AgentStatusReport{
		BlockId:    os.Getenv("WAVETERM_BLOCKID"),
		Provider:   agentStatusProvider,
		SessionId:  agentStatusSessionId,
		Source:     agentStatusSource,
		State:      args[0],
		Phase:      agentStatusPhase,
		Reason:     agentStatusReason,
		Message:    agentStatusMessage,
		ToolName:   agentStatusToolName,
		Seq:        agentStatusSeq,
		TtlMs:      agentStatusTtlMs,
		ReportedAt: time.Now().UnixMilli(),
	}
	if report.Provider == "" {
		report.Provider = os.Getenv("WAVETERM_AGENT_PROVIDER")
	}
	if report.SessionId == "" {
		report.SessionId = os.Getenv("WAVETERM_AGENT_SESSIONID")
	}
	if report.Seq == 0 {
		report.Seq = time.Now().UnixNano()
	}
	if strings.EqualFold(report.State, agentstatus.StateRelease) {
		report.Phase = agentstatus.PhaseNone
	}
	agentStatusDebugLog("start block=%q provider=%q state=%q phase=%q source=%q session=%q", report.BlockId, report.Provider, report.State, report.Phase, report.Source, report.SessionId)
	normalized, err := agentstatus.SanitizeReport(report, os.Getenv("WAVETERM_BLOCKID"))
	if err != nil {
		agentStatusDebugLog("sanitize-error block=%q provider=%q state=%q phase=%q err=%v", report.BlockId, report.Provider, report.State, report.Phase, err)
		return err
	}

	agentStatusDebugLog("rpc-call block=%q provider=%q state=%q phase=%q source=%q seq=%d", normalized.BlockId, normalized.Provider, normalized.State, normalized.Phase, normalized.Source, normalized.Seq)
	status, err := wshclient.AgentStatusCommand(RpcClient, normalized, &wshrpc.RpcOpts{Timeout: 2000})
	if err != nil {
		agentStatusDebugLog("rpc-error block=%q provider=%q err=%v", normalized.BlockId, normalized.Provider, err)
		return fmt.Errorf("reporting agent status: %w", err)
	}
	agentStatusDebugLog("rpc-ok block=%q provider=%q status-nil=%t", normalized.BlockId, normalized.Provider, status == nil)
	if agentStatusJSON {
		barr, err := json.Marshal(status)
		if err != nil {
			return fmt.Errorf("encoding status json: %w", err)
		}
		WriteStdout("%s\n", string(barr))
	} else if status == nil {
		WriteStdout("agent status released\n")
	} else {
		WriteStdout("agent status %s\n", status.State)
	}
	return nil
}
