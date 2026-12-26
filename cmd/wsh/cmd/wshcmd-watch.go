//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

var (
	watchJSON       bool
	watchHeroID     string
	watchPrompt     string
	watchPromptFile string
	watchDebounce   string
	watchID         string
)

var watchCmd = &cobra.Command{
	Use:   "watch",
	Short: "Watch external files and wake a Hero on debounced content changes",
}

var watchFileCmd = &cobra.Command{
	Use:   "file <path>",
	Short: "Register a file-watch rule that wakes a Hero when file contents change",
	Long: `Watch an external file (parent-directory watch handles atomic renames).
Rapid bursts of writes coalesce over --debounce (default 2s). Unchanged content
hashes are ignored to prevent wake loops, and every wake rides the shared Hub
TriggerDispatcher (idempotency + per-Hero cooldown).

Examples:
  wsh watch file E:/data/tabshelf.json --hero tabshelf-curator --prompt-file curate.md
  wsh watch file ./inbox.md --hero steward --prompt "Review new items" --debounce 3s --json`,
	Args:    cobra.ExactArgs(1),
	RunE:    watchFileRun,
	PreRunE: preRunSetupRpcClient,
}

var watchListCmd = &cobra.Command{
	Use:     "list",
	Short:   "List active file-watch rules and delivery stats",
	RunE:    watchListRun,
	PreRunE: preRunSetupRpcClient,
}

var watchCancelCmd = &cobra.Command{
	Use:     "cancel <id>",
	Short:   "Cancel a file-watch rule by id (idempotent)",
	Args:    cobra.ExactArgs(1),
	RunE:    watchCancelRun,
	PreRunE: preRunSetupRpcClient,
}

func init() {
	rootCmd.AddCommand(watchCmd)
	watchCmd.AddCommand(watchFileCmd, watchListCmd, watchCancelCmd)
	watchCmd.PersistentFlags().BoolVar(&watchJSON, "json", false, "output as JSON")

	watchFileCmd.Flags().StringVar(&watchHeroID, "hero", "", "target Hero id to wake (required)")
	watchFileCmd.Flags().StringVar(&watchPrompt, "prompt", "", "wake prompt text (prefer --prompt-file for non-ASCII on Windows)")
	watchFileCmd.Flags().StringVar(&watchPromptFile, "prompt-file", "", "read wake prompt from a UTF-8 file, or '-' for stdin")
	watchFileCmd.Flags().StringVar(&watchDebounce, "debounce", "2s", "trailing debounce window (e.g. 500ms, 2s, 10s)")
	watchFileCmd.Flags().StringVar(&watchID, "id", "", "optional stable rule id (replaces existing rule with same id)")

	watchListCmd.Flags().StringVar(&watchHeroID, "hero", "", "filter rules by target Hero id")
}

func parseWatchDebounceMs(raw string) (int, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 2000, nil
	}
	d, err := time.ParseDuration(trimmed)
	if err != nil {
		return 0, fmt.Errorf("E_USAGE: invalid --debounce %q: %w", raw, err)
	}
	if d <= 0 {
		return 0, fmt.Errorf("E_USAGE: --debounce must be positive")
	}
	return int(d.Milliseconds()), nil
}

func watchFileRun(_ *cobra.Command, args []string) error {
	heroID := strings.TrimSpace(watchHeroID)
	if heroID == "" {
		return fmt.Errorf("E_USAGE: --hero is required")
	}
	var prompt string
	if watchPrompt != "" || watchPromptFile != "" {
		var err error
		prompt, err = resolveTextPayload(watchPrompt, false, watchPromptFile, "prompt", "", "prompt-file")
		if err != nil {
			return err
		}
	}
	debounceMs, err := parseWatchDebounceMs(watchDebounce)
	if err != nil {
		return err
	}
	res, err := wshclient.FileWatchAddCommand(RpcClient, wshrpc.FileWatchAddRequest{
		Id:         strings.TrimSpace(watchID),
		Path:       strings.TrimSpace(args[0]),
		HeroId:     heroID,
		Prompt:     prompt,
		DebounceMs: debounceMs,
	}, &wshrpc.RpcOpts{Timeout: 10000})
	if err != nil {
		return err
	}
	if watchJSON {
		data, err := json.MarshalIndent(res, "", "  ")
		if err != nil {
			return err
		}
		_, err = WrappedStdout.Write(append(data, '\n'))
		return err
	}
	WriteStdout("id\t%s\nhero\t%s\npath\t%s\ndebouncems\t%d\n", res.Id, res.HeroId, res.Path, res.DebounceMs)
	return nil
}

func watchListRun(_ *cobra.Command, _ []string) error {
	res, err := wshclient.FileWatchListCommand(RpcClient, wshrpc.FileWatchListRequest{
		HeroId: strings.TrimSpace(watchHeroID),
	}, &wshrpc.RpcOpts{Timeout: 10000})
	if err != nil {
		return err
	}
	if watchJSON {
		data, err := json.MarshalIndent(res, "", "  ")
		if err != nil {
			return err
		}
		_, err = WrappedStdout.Write(append(data, '\n'))
		return err
	}
	if len(res.Watches) == 0 {
		WriteStdout("no active file watches\n")
		return nil
	}
	for _, w := range res.Watches {
		WriteStdout("%s\t%s\t%s\tdebounce=%dms\tfired=%d\tcoalesced=%d\tunchanged=%d\tcooldown=%d\n",
			w.Id, w.HeroId, w.Path, w.DebounceMs,
			w.Stats.FiredCount, w.Stats.CoalescedCount, w.Stats.UnchangedCount, w.Stats.SkippedCooldown)
	}
	return nil
}

func watchCancelRun(_ *cobra.Command, args []string) error {
	res, err := wshclient.FileWatchCancelCommand(RpcClient, wshrpc.FileWatchCancelRequest{
		Id: strings.TrimSpace(args[0]),
	}, &wshrpc.RpcOpts{Timeout: 10000})
	if err != nil {
		return err
	}
	if watchJSON {
		data, err := json.MarshalIndent(res, "", "  ")
		if err != nil {
			return err
		}
		_, err = WrappedStdout.Write(append(data, '\n'))
		return err
	}
	WriteStdout("id\t%s\nremoved\t%v\n", res.Id, res.Removed)
	return nil
}
