// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"text/tabwriter"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

var (
	blockJSON     bool
	blockTail     int
	blockMaxBytes int
	blockLastCmd  bool
	blockCompact  bool
	blockTimeout  int64
	blockView     string
	blockTab      string
	blockWsId     string
	blockSplit    string
	blockReplace  string
	blockJoin     string
	blockMagnify  bool
	blockNoFocus  bool
	blockWait     bool
	blockWaitMs   int
	blockDedupe   bool
	blockUrl      string
	blockFile     string
	blockCwd      string
	blockConn     string
	blockMetaSets []string
	blockMetaFlag string

	blockShotOut      string
	blockShotMaxBytes int
	blockCloseForce   bool
	blockCloseWait    bool
	blockCloseWaitMs  int

	blockKeysStepDelay int
	blockKeysWaitAfter int
	blockKeysReadTail  int

	blockMoveTab     string
	blockMoveGroup   string
	blockMoveIndex   int
	blockMoveNoFocus bool
)

var blockCmd = &cobra.Command{
	Use:   "block",
	Short: "Read or open blocks (observe + navigate)",
}

var blockReadCmd = &cobra.Command{
	Use:     "read <block|this>",
	Short:   "Read bounded content of a block, dispatched by view",
	Args:    cobra.ExactArgs(1),
	RunE:    blockReadRun,
	PreRunE: preRunSetupRpcClient,
}

var blockOpenCmd = &cobra.Command{
	Use:     "open",
	Short:   "Open a new block (term/web/preview/edit/agent)",
	Args:    cobra.NoArgs,
	RunE:    blockOpenRun,
	PreRunE: preRunSetupRpcClient,
}

var blockMoveCmd = &cobra.Command{
	Use:     "move <block|this>",
	Short:   "Move a top-level block to a tab and optionally join an inline tab group at an index",
	Args:    cobra.ExactArgs(1),
	RunE:    blockMoveRun,
	PreRunE: preRunSetupRpcClient,
}

func init() {
	blockCmd.PersistentFlags().BoolVar(&blockJSON, "json", false, "output as JSON")
	blockCmd.PersistentFlags().Int64Var(&blockTimeout, "timeout", 8000, "RPC timeout in milliseconds")
	blockCmd.AddCommand(blockReadCmd, blockOpenCmd, blockMoveCmd, blockRefreshCmd, blockShotCmd, blockCloseCmd, blockKeyCmd)

	blockReadCmd.Flags().IntVar(&blockTail, "tail", 80, "lines to return for terminal blocks")
	blockReadCmd.Flags().IntVar(&blockMaxBytes, "max-bytes", 65536, "content byte cap")
	blockReadCmd.Flags().BoolVar(&blockLastCmd, "lastcommand", false, "only the last command (terminal blocks)")
	blockReadCmd.Flags().BoolVar(&blockCompact, "compact", false, "compact content: strip trailing whitespace and collapse consecutive blank lines (token saving)")

	blockOpenCmd.Flags().StringVar(&blockView, "view", "", "view to create (term/web/preview/edit/agent) [required]")
	blockOpenCmd.Flags().StringVar(&blockTab, "tab", "", "target tab: active | new | <tabid> (default active)")
	blockOpenCmd.Flags().StringVar(&blockWsId, "workspace", "", "workspace when --tab new")
	blockOpenCmd.Flags().StringVar(&blockSplit, "split", "", "split direction (right|down|left|up)")
	blockOpenCmd.Flags().StringVar(&blockReplace, "replace", "", "replace an existing block")
	blockOpenCmd.Flags().StringVar(&blockJoin, "join", "", "join an existing block's inline tab group (block id)")
	blockOpenCmd.Flags().BoolVar(&blockMagnify, "magnified", false, "open magnified")
	blockOpenCmd.Flags().BoolVar(&blockNoFocus, "no-focus", false, "do not focus the new block")
	blockOpenCmd.Flags().BoolVar(&blockWait, "wait", false, "wait until the block is reflected in the tab")
	blockOpenCmd.Flags().IntVar(&blockWaitMs, "wait-ms", 0, "wait budget (default 5000)")
	blockOpenCmd.Flags().BoolVar(&blockDedupe, "dedupe", false, "return an identical existing block if present")
	blockOpenCmd.Flags().StringVar(&blockUrl, "url", "", "meta.url for web blocks")
	blockOpenCmd.Flags().StringVar(&blockFile, "file", "", "meta.file for preview/edit blocks")
	blockOpenCmd.Flags().StringVar(&blockCwd, "cwd", "", "meta.cmd:cwd for term blocks")
	blockOpenCmd.Flags().StringVar(&blockConn, "conn", "", "meta.connection")
	blockOpenCmd.Flags().StringArrayVar(&blockMetaSets, "meta", nil, "extra meta key=value (repeatable)")

	blockMoveCmd.Flags().StringVar(&blockMoveTab, "tab", "", "target tab: active | new | <tabid> | <tab name>")
	blockMoveCmd.Flags().StringVar(&blockMoveGroup, "group", "", "target block id whose inline tab group to join")
	blockMoveCmd.Flags().IntVar(&blockMoveIndex, "index", -1, "insert index inside target group/tab (-1 = append)")
	blockMoveCmd.Flags().BoolVar(&blockMoveNoFocus, "no-focus", false, "do not focus the moved block")

	blockShotCmd.Flags().StringVar(&blockShotOut, "out", "", "bare file name; writes <data-dir>/agent-shots/<name> and returns the path instead of a data url")
	blockShotCmd.Flags().IntVar(&blockShotMaxBytes, "max-bytes", 0, "data-url cap in bytes (default 8 MiB; file writes are not capped)")
	blockCloseCmd.Flags().BoolVar(&blockCloseForce, "force", false, "override the unsaved-view and last-block guards")
	blockCloseCmd.Flags().BoolVar(&blockCloseWait, "wait", false, "wait until the block disappears from the layout")
	blockCloseCmd.Flags().IntVar(&blockCloseWaitMs, "wait-ms", 0, "wait budget in ms (default 5000)")
	blockKeyCmd.Flags().IntVar(&blockKeysStepDelay, "step-delay", 0, "delay between keys in ms (default 80, range 20-1000)")
	blockKeyCmd.Flags().IntVar(&blockKeysWaitAfter, "wait-after", 0, "settle wait before reading the screen in ms (default 400, range 0-3000)")
	blockKeyCmd.Flags().IntVar(&blockKeysReadTail, "read-tail", 0, "screen lines returned after the press (default 40, range 1-80)")

	rootCmd.AddCommand(blockCmd)
}

var blockShotCmd = &cobra.Command{
	Use:     "shot <block|this>",
	Short:   "Capture one block as a PNG (data url, or --out file)",
	Args:    cobra.ExactArgs(1),
	RunE:    blockShotRun,
	PreRunE: preRunSetupRpcClient,
}

var blockCloseCmd = &cobra.Command{
	Use:     "close <block|this>",
	Short:   "Close one block (guards: unsaved views and last block need --force)",
	Args:    cobra.ExactArgs(1),
	RunE:    blockCloseRun,
	PreRunE: preRunSetupRpcClient,
}

var blockKeyCmd = &cobra.Command{
	Use:   "key <block|this> <key1> [key2...]",
	Short: "Press named TUI keys in a term block (up/down/enter/esc/tab/y/2/...; raw escapes are rejected)",
	Long: "Press up to 8 named keys in a term block and return the post-write screen.\n" +
		"Named keys: up down left right enter esc tab shift+tab space backspace ctrl+c ctrl+d,\n" +
		"plus single visible ASCII letters/digits (menu numbers, y/n). Raw escape sequences\n" +
		"are rejected: this is the controlled primitive, not a byte passthrough. Use\n" +
		"`wsh block read` right before pressing if you need to see the menu first.",
	Args:    cobra.MinimumNArgs(2),
	RunE:    blockKeyRun,
	PreRunE: preRunSetupRpcClient,
}

func blockResolveTarget(arg string) (string, error) {
	blockId := strings.TrimSpace(arg)
	if blockId == "" {
		return "", fmt.Errorf("block id is required")
	}
	if blockId == "this" {
		blockId = strings.TrimSpace(os.Getenv("WAVETERM_BLOCKID"))
		if blockId == "" {
			return "", fmt.Errorf("no WAVETERM_BLOCKID and argument is 'this'")
		}
	}
	if oref, err := resolveSimpleId(blockId); err == nil && oref.OType == waveobj.OType_Block {
		return oref.OID, nil
	}
	return blockId, nil
}

func blockShotRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("block shot", rtnErr == nil) }()
	blockId, err := blockResolveTarget(args[0])
	if err != nil {
		return err
	}
	res, err := wshclient.BlockShotCommand(RpcClient, wshrpc.BlockShotRequest{
		BlockId:  blockId,
		OutFile:  strings.TrimSpace(blockShotOut),
		MaxBytes: blockShotMaxBytes,
	}, &wshrpc.RpcOpts{Timeout: rpcWaitTimeout(0)})
	if err != nil {
		return err
	}
	if blockJSON {
		return blockWriteJSON(res)
	}
	w := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintf(w, "block\t%s\n", res.BlockId)
	fmt.Fprintf(w, "tab\t%s\n", res.TabId)
	fmt.Fprintf(w, "format\t%s %dx%d %d bytes\n", res.Format, res.Width, res.Height, res.Bytes)
	if res.Path != "" {
		fmt.Fprintf(w, "path\t%s\n", res.Path)
	} else {
		fmt.Fprintf(w, "dataurl\t%d bytes\n", len(res.DataUrl))
	}
	for _, warn := range res.Warnings {
		fmt.Fprintf(w, "warning\t%s\n", warn)
	}
	return nil
}

func blockKeyRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("block key", rtnErr == nil) }()
	blockId, err := blockResolveTarget(args[0])
	if err != nil {
		return err
	}
	res, err := wshclient.BlockSendKeysCommand(RpcClient, wshrpc.BlockSendKeysRequest{
		BlockId:     blockId,
		Keys:        args[1:],
		StepDelayMs: blockKeysStepDelay,
		WaitAfterMs: blockKeysWaitAfter,
		ReadTail:    blockKeysReadTail,
	}, &wshrpc.RpcOpts{Timeout: rpcWaitTimeout(0)})
	if err != nil {
		return err
	}
	if blockJSON {
		return blockWriteJSON(res)
	}
	w := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintf(w, "block\t%s\n", res.BlockId)
	fmt.Fprintf(w, "keys\t%s\n", strings.Join(res.SentKeys, " "))
	if res.ContentHash != "" {
		fmt.Fprintf(w, "screen\t%d lines (hash %s, altscreen=%v)\n", len(res.ScreenLines), res.ContentHash, res.InAltScreen)
	}
	for _, warn := range res.Warnings {
		fmt.Fprintf(w, "warning\t%s\n", warn)
	}
	if len(res.ScreenLines) > 0 {
		fmt.Fprintln(w, "--- screen ---")
		for _, line := range res.ScreenLines {
			fmt.Fprintln(w, line)
		}
	}
	return nil
}

func blockCloseRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("block close", rtnErr == nil) }()
	blockId, err := blockResolveTarget(args[0])
	if err != nil {
		return err
	}
	waitMs := 0
	if blockCloseWait {
		waitMs = blockCloseWaitMs
	}
	res, err := wshclient.BlockCloseCommand(RpcClient, wshrpc.BlockCloseRequest{
		BlockId: blockId,
		Force:   blockCloseForce,
		Wait:    blockCloseWait,
		WaitMs:  blockCloseWaitMs,
	}, &wshrpc.RpcOpts{Timeout: rpcWaitTimeout(waitMs)})
	if err != nil {
		return err
	}
	if blockJSON {
		return blockWriteJSON(res)
	}
	w := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintf(w, "block\t%s closed\n", res.BlockId)
	fmt.Fprintf(w, "tab\t%s (%d blocks left)\n", res.TabId, res.BlockCount)
	fmt.Fprintf(w, "syncstate\t%s\n", res.SyncState)
	if hint := blockCloseSyncHint(res.SyncState); hint != "" {
		fmt.Fprintf(w, "hint\t%s\n", hint)
	}
	for _, warn := range res.Warnings {
		fmt.Fprintf(w, "warning\t%s\n", warn)
	}
	return nil
}

// blockCloseSyncHint surfaces the db-only trap in human output (INBOX L83):
// without --wait the backend only updates the DB and queues the layout
// action — the visible terminal still shows the block until the frontend
// consumes it, so a caller that needs the close confirmed must pass --wait.
func blockCloseSyncHint(syncState string) string {
	if syncState == "db-only" {
		return "no --wait: DB updated only; the on-screen block disappears when the frontend syncs (pass --wait to confirm the layout was applied)"
	}
	return ""
}

func blockRpcOpts() *wshrpc.RpcOpts {
	return &wshrpc.RpcOpts{Timeout: blockTimeout}
}

func blockReadRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("block read", rtnErr == nil) }()
	blockId := args[0]
	if blockId == "this" {
		blockId = strings.TrimSpace(os.Getenv("WAVETERM_BLOCKID"))
		if blockId == "" {
			return fmt.Errorf("no WAVETERM_BLOCKID and argument is 'this'")
		}
	}
	res, err := wshclient.BlockReadCommand(RpcClient, wshrpc.BlockReadRequest{
		BlockId:     blockId,
		Tail:        blockTail,
		MaxBytes:    blockMaxBytes,
		LastCommand: blockLastCmd,
	}, blockRpcOpts())
	if err != nil {
		return err
	}
	if blockCompact {
		compactBlockReadPayload(res.Payload)
	}
	if blockJSON {
		return blockWriteJSON(res)
	}
	w := tabwriter.NewWriter(os.Stdout, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintf(w, "block\t%s view=%s\n", res.BlockId, res.View)
	if res.Payload["error"] != nil {
		fmt.Fprintf(w, "error\t%s\n", res.Payload["error"])
	}
	if lines, ok := res.Payload["lines"].(string); ok {
		fmt.Fprintln(w, "--- content (tail) ---")
		fmt.Fprintln(w, lines)
		if tot, ok := res.Payload["totallines"].(int); ok {
			fmt.Fprintf(w, "--- %d total lines ---\n", tot)
		}
	} else if content, ok := res.Payload["content"].(string); ok {
		fmt.Fprintln(w, "--- content ---")
		fmt.Fprintln(w, content)
	} else if url, ok := res.Payload["url"].(string); ok {
		fmt.Fprintf(w, "url\t%s\n", url)
	}
	if res.Truncated {
		fmt.Fprintln(w, "(truncated)")
	}
	for _, warn := range res.Warnings {
		fmt.Fprintf(w, "warning: %s\n", warn)
	}
	return nil
}

func blockOpenRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("block open", rtnErr == nil) }()
	if strings.TrimSpace(blockView) == "" {
		return fmt.Errorf("--view is required")
	}
	meta := waveobj.MetaMapType{}
	if blockUrl != "" {
		meta[waveobj.MetaKey_Url] = blockUrl
	}
	if blockFile != "" {
		meta[waveobj.MetaKey_File] = blockFile
	}
	if blockCwd != "" {
		meta[waveobj.MetaKey_CmdCwd] = blockCwd
	}
	if blockConn != "" {
		meta[waveobj.MetaKey_Connection] = blockConn
	}
	parsed, err := parseMetaSets(blockMetaSets)
	if err != nil {
		return err
	}
	for k, v := range parsed {
		meta[k] = v
	}

	res, err := wshclient.BlockOpenCommand(RpcClient, wshrpc.BlockOpenRequest{
		View:        blockView,
		Tab:         blockTab,
		WorkspaceId: blockWsId,
		Split:       blockSplit,
		Replace:     blockReplace,
		Join:        blockJoin,
		Magnified:   blockMagnify,
		NoFocus:     blockNoFocus,
		Wait:        blockWait,
		WaitMs:      blockWaitMs,
		Dedupe:      blockDedupe,
		Meta:        meta,
	}, blockRpcOpts())
	if err != nil {
		return err
	}
	if blockJSON {
		return blockWriteJSON(res)
	}
	fmt.Fprintf(os.Stdout, "block\t%s\n", res.BlockId)
	if res.Deduped {
		fmt.Fprintln(os.Stdout, "deduped\ttrue")
	}
	if res.TabId != "" {
		fmt.Fprintf(os.Stdout, "tab\t%s\n", res.TabId)
	}
	if res.SyncState != "" {
		fmt.Fprintf(os.Stdout, "syncstate\t%s\n", res.SyncState)
	}
	for _, warn := range res.Warnings {
		fmt.Fprintf(os.Stdout, "warning\t%s\n", warn)
	}
	return nil
}

func blockMoveRun(_ *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("block move", rtnErr == nil) }()
	target := strings.TrimSpace(args[0])
	var blockId string
	if target == "this" {
		blockId = strings.TrimSpace(os.Getenv("WAVETERM_BLOCKID"))
		if blockId == "" {
			return fmt.Errorf("no WAVETERM_BLOCKID and argument is 'this'")
		}
	} else {
		resolved, err := resolveSimpleId(target)
		if err != nil {
			return fmt.Errorf("resolving block: %w", err)
		}
		blockId = resolved.OID
	}
	req, err := buildBlockMoveRequest(blockId, blockMoveTab, blockMoveGroup, blockMoveIndex, blockMoveNoFocus)
	if err != nil {
		return err
	}
	res, err := wshclient.BlockMoveCommand(RpcClient, req, &wshrpc.RpcOpts{Timeout: blockTimeout})
	if err != nil {
		return err
	}
	if blockJSON {
		return blockWriteJSON(res)
	}
	fmt.Fprintf(os.Stdout, "block\t%s\n", res.BlockId)
	fmt.Fprintf(os.Stdout, "sourcetab\t%s\n", res.SourceTabId)
	fmt.Fprintf(os.Stdout, "targettab\t%s\n", res.TargetTabId)
	if res.JoinedBlockId != "" {
		fmt.Fprintf(os.Stdout, "group\t%s\n", res.JoinedBlockId)
	}
	if res.Index >= 0 {
		fmt.Fprintf(os.Stdout, "index\t%d\n", res.Index)
	}
	return nil
}

func buildBlockMoveRequest(blockId, tab, group string, index int, noFocus bool) (wshrpc.BlockMoveRequest, error) {
	trimmedId := strings.TrimSpace(blockId)
	if trimmedId == "" {
		return wshrpc.BlockMoveRequest{}, fmt.Errorf("E_USAGE: block id is required")
	}
	if index < -1 {
		return wshrpc.BlockMoveRequest{}, fmt.Errorf("E_USAGE: --index must be >= 0 (got %d)", index)
	}
	req := wshrpc.BlockMoveRequest{
		BlockId: trimmedId,
		Tab:     strings.TrimSpace(tab),
		Join:    strings.TrimSpace(group),
		NoFocus: noFocus,
	}
	if index >= 0 {
		idx := index
		req.Index = &idx
	}
	return req, nil
}

func blockWriteJSON(v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	fmt.Println(string(data))
	return nil
}

// compactBlockReadPayload applies the --compact transformation to a block
// read payload's text fields ("lines"/"content"): per-line trailing
// whitespace stripped (TUIs pad lines to the terminal width) and runs of two
// or more blank lines collapsed to one. Opt-in, so the default output stays
// byte-faithful.
func compactBlockReadPayload(payload map[string]any) {
	for _, key := range []string{"lines", "content"} {
		if text, ok := payload[key].(string); ok {
			payload[key] = compactBlockContent(text)
		}
	}
}

// compactBlockContent trims trailing whitespace per line and collapses runs
// of blank lines into a single blank line, preserving everything else.
func compactBlockContent(s string) string {
	lines := strings.Split(s, "\n")
	out := make([]string, 0, len(lines))
	pendingBlank := false
	for _, line := range lines {
		trimmed := strings.TrimRight(line, " \t\r")
		if trimmed == "" {
			pendingBlank = true
			continue
		}
		if pendingBlank && len(out) > 0 {
			out = append(out, "")
		}
		pendingBlank = false
		out = append(out, trimmed)
	}
	return strings.Join(out, "\n")
}
