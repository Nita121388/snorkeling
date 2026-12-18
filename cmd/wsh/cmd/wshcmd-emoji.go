// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

// wsh emoji alias — the GLOBAL personal emoji dictionary (N-1201-emoji-alias-surface).
// This is the right-click "what does this emoji mean to me" word list: one
// dictionary for every window, CLI and MCP call. It is NOT session-scoped, so
// it deliberately does not live under `wsh session emoji`.

var (
	emojiAliasJSON     bool
	emojiAliasYes      bool
	emojiAliasNote     string
	emojiAliasNoteFile string
	emojiAliasAliases  []string
)

var emojiCmd = &cobra.Command{
	Use:   "emoji",
	Short: "Personal emoji dictionary: alias words attached to emojis, shared by every picker",
	Long: `The global personal emoji dictionary. Aliases are your own search words for
an emoji (✅ → 已解决 / done); they feed the emoji picker search and are ranked
above every built-in match, in every window.

  wsh emoji alias get    <emoji>                          # {aliases, note, updatedAt}
  wsh emoji alias set    <emoji> --alias 已解决 --alias done [--note N] [--yes]
  wsh emoji alias remove <emoji> [--yes]
  wsh emoji alias list   [--json]

The dictionary is GLOBAL (one personal table, not per session, not per
provider); writes are dry-run until --yes.`,
}

var emojiAliasCmd = &cobra.Command{
	Use:   "alias",
	Short: "Read/write your personal emoji search words",
}

var emojiAliasGetCmd = &cobra.Command{
	Use:     "get <emoji>",
	Short:   "Read one emoji's alias record",
	Example: "wsh emoji alias get ✅ --json",
	Args:    cobra.ExactArgs(1),
	RunE:    emojiAliasGetRun,
	PreRunE: preRunSetupRpcClient,
}

var emojiAliasSetCmd = &cobra.Command{
	Use:   "set <emoji> --alias <word> [--alias <word>...] [--note <note>] [--yes]",
	Short: "Write one emoji's alias record (whole-row overwrite)",
	Long: `Overwrite one emoji's alias record. An empty alias list with an empty note
removes the record. Limits: at most 12 aliases, each at most 24 chars, note at
most 80 chars (over-limit input is rejected, never silently clipped). Writes
are dry-run until --yes.`,
	Example: "wsh emoji alias set ✅ --alias 已解决 --alias done --note 回归通过 --yes --json",
	Args:    cobra.ExactArgs(1),
	RunE:    emojiAliasSetRun,
	PreRunE: preRunSetupRpcClient,
}

var emojiAliasRemoveCmd = &cobra.Command{
	Use:     "remove <emoji> [--yes]",
	Short:   "Delete one emoji's alias record",
	Example: "wsh emoji alias remove ✅ --yes",
	Args:    cobra.ExactArgs(1),
	RunE:    emojiAliasRemoveRun,
	PreRunE: preRunSetupRpcClient,
}

var emojiAliasListCmd = &cobra.Command{
	Use:     "list [--json]",
	Short:   "List the whole dictionary (for agents to check existing words)",
	Example: "wsh emoji alias list --json",
	Args:    cobra.NoArgs,
	RunE:    emojiAliasListRun,
	PreRunE: preRunSetupRpcClient,
}

func init() {
	rootCmd.AddCommand(emojiCmd)
	emojiCmd.AddCommand(emojiAliasCmd)
	emojiAliasCmd.AddCommand(emojiAliasGetCmd, emojiAliasSetCmd, emojiAliasRemoveCmd, emojiAliasListCmd)

	emojiAliasCmd.PersistentFlags().BoolVar(&emojiAliasJSON, "json", false, "output as JSON")

	emojiAliasSetCmd.Flags().StringSliceVar(&emojiAliasAliases, "alias", nil, "alias word; repeatable (max 12, each max 24 chars)")
	emojiAliasSetCmd.Flags().StringVar(&emojiAliasNote, "note", "", "optional one-line explanation (max 80 chars)")
	emojiAliasSetCmd.Flags().StringVar(&emojiAliasNoteFile, "note-file", "", "read the note from a UTF-8 file, or '-' for stdin (recommended on Windows, where argv can corrupt non-ASCII text)")
	emojiAliasSetCmd.Flags().BoolVar(&emojiAliasYes, "yes", false, "confirm the real write (otherwise dry-run)")

	emojiAliasRemoveCmd.Flags().BoolVar(&emojiAliasYes, "yes", false, "confirm the real removal (otherwise dry-run)")
}

func emojiAliasRenderError(err error) error {
	if err == nil {
		return nil
	}
	if emojiAliasJSON {
		_ = writeJSON(map[string]any{"error": map[string]any{"message": strings.TrimSpace(err.Error())}})
	}
	return err
}

func emojiAliasGetRun(cmd *cobra.Command, args []string) error {
	result, err := wshclient.EmojiAliasGetCommand(RpcClient, wshrpc.EmojiAliasGetRequest{Char: args[0]}, nil)
	if err != nil {
		return emojiAliasRenderError(err)
	}
	if emojiAliasJSON {
		return writeJSON(result)
	}
	if !result.Found {
		fmt.Fprintf(WrappedStdout, "no aliases for %s (set first)\n", result.Char)
		return nil
	}
	fmt.Fprintf(WrappedStdout, "emoji:   %s\n", result.Char)
	fmt.Fprintf(WrappedStdout, "aliases: %s\n", strings.Join(result.Aliases, ", "))
	if result.Note != "" {
		fmt.Fprintf(WrappedStdout, "note:    %s\n", result.Note)
	}
	if result.UpdatedAt > 0 {
		fmt.Fprintf(WrappedStdout, "updated: %s\n", time.UnixMilli(result.UpdatedAt).Format(time.RFC3339))
	}
	return nil
}

// resolveEmojiAliasNote reads --note-file (a UTF-8 file, or '-' for stdin)
// into emojiAliasNote so the set path treats it as the --note value.
// Windows note: see wshcmd-textinput.go — CJK in argv can arrive re-encoded,
// the file path keeps the bytes intact.
func resolveEmojiAliasNote() error {
	if emojiAliasNoteFile == "" {
		return nil
	}
	if emojiAliasNote != "" {
		return fmt.Errorf("E_USAGE: --note and --note-file are mutually exclusive")
	}
	text, err := readTextPayloadFile(emojiAliasNoteFile)
	if err != nil {
		return err
	}
	emojiAliasNote = text
	return nil
}

func emojiAliasSetRun(cmd *cobra.Command, args []string) error {
	if err := resolveEmojiAliasNote(); err != nil {
		return err
	}
	result, err := wshclient.EmojiAliasSetCommand(RpcClient, wshrpc.EmojiAliasSetRequest{
		Char:    args[0],
		Aliases: emojiAliasAliases,
		Note:    emojiAliasNote,
		DryRun:  !emojiAliasYes,
	}, nil)
	if err != nil {
		return emojiAliasRenderError(err)
	}
	if emojiAliasJSON {
		return writeJSON(result)
	}
	if result.DryRun {
		fmt.Fprintf(WrappedStdout, "dry-run: would set %s aliases=[%s]", result.Char, strings.Join(result.Aliases, ", "))
		if result.Note != "" {
			fmt.Fprintf(WrappedStdout, " note=%q", result.Note)
		}
		fmt.Fprintf(WrappedStdout, "\n(re-run with --yes to write)\n")
		return nil
	}
	if result.Removed {
		fmt.Fprintf(WrappedStdout, "removed: %s (empty aliases + empty note)\n", result.Char)
		return nil
	}
	fmt.Fprintf(WrappedStdout, "written: %s aliases=[%s]\n", result.Char, strings.Join(result.Aliases, ", "))
	if result.Truncated {
		fmt.Fprintf(WrappedStdout, "warning: note truncated to 80 chars\n")
	}
	return nil
}

func emojiAliasRemoveRun(cmd *cobra.Command, args []string) error {
	result, err := wshclient.EmojiAliasRemoveCommand(RpcClient, wshrpc.EmojiAliasRemoveRequest{
		Char:   args[0],
		DryRun: !emojiAliasYes,
	}, nil)
	if err != nil {
		return emojiAliasRenderError(err)
	}
	if emojiAliasJSON {
		return writeJSON(result)
	}
	if result.DryRun {
		if result.Removed {
			fmt.Fprintf(WrappedStdout, "dry-run: would remove %s\n(re-run with --yes)\n", result.Char)
		} else {
			fmt.Fprintf(WrappedStdout, "dry-run: nothing to remove for %s\n", result.Char)
		}
		return nil
	}
	if result.Removed {
		fmt.Fprintf(WrappedStdout, "removed: %s\n", result.Char)
	} else {
		fmt.Fprintf(WrappedStdout, "no aliases for %s (nothing removed)\n", result.Char)
	}
	return nil
}

func emojiAliasListRun(cmd *cobra.Command, args []string) error {
	result, err := wshclient.EmojiAliasListCommand(RpcClient, wshrpc.EmojiAliasListRequest{}, nil)
	if err != nil {
		return emojiAliasRenderError(err)
	}
	if emojiAliasJSON {
		return writeJSON(result)
	}
	if result.Count == 0 {
		fmt.Fprintln(WrappedStdout, "(empty dictionary; set an alias first)")
		return nil
	}
	for _, item := range result.Aliases {
		line := fmt.Sprintf("%s  %s", item.Char, strings.Join(item.Aliases, ", "))
		if item.Note != "" {
			line += fmt.Sprintf("  (%s)", item.Note)
		}
		fmt.Fprintln(WrappedStdout, line)
	}
	fmt.Fprintf(WrappedStdout, "%d entr%s\n", result.Count, pluralY(result.Count))
	return nil
}

func pluralY(n int) string {
	if n == 1 {
		return "y"
	}
	return "ies"
}
