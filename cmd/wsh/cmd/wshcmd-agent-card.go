// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"sort"
	"strings"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

var (
	agentCardJSON         bool
	agentCardBlockId      string
	agentCardNote         string
	agentCardNoteFile     string
	agentCardTitle        string
	agentCardTagsSet      []string
	agentCardTagsAdd      []string
	agentCardTagsRemove   []string
	agentCardProps        []string
	agentCardPropAddOpts  []string
	agentCardPropScope    string
	agentCardForce        bool
	agentCardExpectedHash string
	agentCardDryRun       bool
	agentCardYes          bool
	agentCardTimeoutMs    int64
	// agentCardSetJSONFile backs the set subcommand's own --json flag. It
	// shadows the card-level "output as JSON" bool: a bare --json keeps that
	// meaning (via NoOptDefVal "true"), while --json <file|-> enters batch mode.
	agentCardSetJSONFile string
)

var agentCardCmd = &cobra.Command{
	Use:   "card",
	Short: "Read or write the Snorkeling session card (note/tags/title/props)",
	Long: `Read or write the Snorkeling session card for one AI session.

Reads are free. Writes always go through the agentdata patch pipeline, which
provides dry-run previews, SQLite backups, an audit log and expectedHash
preconditions. Writes are dry-run unless --yes is passed, and a real write
requires --expected-hash (or --expected-updated-at) from a fresh 'card get'.

The session card never overwrites user-authored content: a title whose
titleSource is "user" is refused unless --force is given, and a custom property
whose source is "user" is skipped unless --force is given.`,
}

var agentCardGetCmd = &cobra.Command{
	Use:     "get <sessionKey|sessionId|this>",
	Short:   "Show the session card (title, note, tags, props, hash)",
	Args:    cobra.ExactArgs(1),
	RunE:    agentCardGetRun,
	PreRunE: preRunSetupRpcClient,
}

var agentCardSetCmd = &cobra.Command{
	Use:   "set <sessionKey|sessionId|this>",
	Short: "Write the session card (dry-run unless --yes)",
	Long: `Write the session card.

Examples:
  wsh agent card set this --note "整理完成" --tags-add 已整理 --dry-run
  wsh agent card get this --json            # read .hash
  wsh agent card set this --note "整理完成" --yes --expected-hash <hash>
  wsh agent card set this --title "ACS 设计" --yes --expected-hash <hash>
  wsh agent card set this --title "ACS 设计" --force --yes --expected-hash <hash>
  wsh agent card set this --prop 优先级=select:P1 --yes --expected-hash <hash>
  wsh agent card set this --prop 优先级=select:P1 --prop-scope agent --dry-run
  wsh agent card set this --prop status=status:闲置 --prop-add-option status=闲置 --prop-scope agent --yes --expected-hash <hash>

Batch mode: --json <file|-> submits N sessions' writes in ONE call (single
transaction, single backup, all-or-nothing). Every operation carries its own
precondition; the per-op fields mirror the flags above.

  wsh agent card set --json ops.json --dry-run
  wsh agent card set --json ops.json --yes
  wsh agent card set --json - --yes        # read the operations from stdin

ops.json format (one operation per session):
  {"operations": [
    {"identifier": "codex:abc:/...jsonl", "expectedhash": "<hash>",
     "note": "已巡检", "tags": {"add": ["patrolled"]},
     "props": {"status": {"type": "select", "value": "闲置", "scope": "agent"}}}
  ]}

In batch mode --dry-run/--yes apply to the whole batch, and the per-card
flags (--note/--title/--tags-*/--prop*/--force/--expected-hash/--block) are
rejected: each operation carries its own values. The result is printed as
JSON (one entry per operation).`,
	Args:    cobra.MaximumNArgs(1),
	RunE:    agentCardSetRun,
	PreRunE: preRunSetupRpcClient,
}

func init() {
	agentCardCmd.PersistentFlags().BoolVar(&agentCardJSON, "json", false, "output as JSON")
	agentCardCmd.PersistentFlags().Int64Var(&agentCardTimeoutMs, "timeout", 15000, "RPC timeout in milliseconds")
	agentCardCmd.AddCommand(agentCardGetCmd, agentCardSetCmd)

	agentCardGetCmd.Flags().StringVar(&agentCardBlockId, "block", "", "block id for 'this' resolution (defaults to WAVETERM_BLOCKID)")

	agentCardSetCmd.Flags().StringVar(&agentCardBlockId, "block", "", "block id for 'this' resolution (defaults to WAVETERM_BLOCKID)")
	agentCardSetCmd.Flags().StringVar(&agentCardSetJSONFile, "json", "", "batch mode: read N sessions' operations from this JSON file, or '-' for stdin (a bare --json keeps the usual JSON-output meaning)")
	agentCardSetCmd.Flags().Lookup("json").NoOptDefVal = "true"
	agentCardSetCmd.Flags().StringVar(&agentCardNote, "note", "", "set the session note (use --note \"\" to clear)")
	agentCardSetCmd.Flags().StringVar(&agentCardNoteFile, "note-file", "", "read the note from a UTF-8 file, or '-' for stdin (recommended on Windows, where argv can corrupt non-ASCII text)")
	agentCardSetCmd.Flags().StringVar(&agentCardTitle, "title", "", "set the session title (marks titleSource=ai)")
	agentCardSetCmd.Flags().StringSliceVar(&agentCardTagsSet, "tags-set", nil, "replace all tags")
	agentCardSetCmd.Flags().StringSliceVar(&agentCardTagsAdd, "tags-add", nil, "add tags (idempotent)")
	agentCardSetCmd.Flags().StringSliceVar(&agentCardTagsRemove, "tags-remove", nil, "remove tags")
	agentCardSetCmd.Flags().StringArrayVar(&agentCardProps, "prop", nil, "set a custom property as key=type:value (repeatable)")
	agentCardSetCmd.Flags().StringArrayVar(&agentCardPropAddOpts, "prop-add-option", nil, "append option values to a select/multi_select/status property definition as key=v1,v2 (repeatable, idempotent; requires --prop-scope agent|all)")
	agentCardSetCmd.Flags().StringVar(&agentCardPropScope, "prop-scope", "session", "visibility of this call's --prop definitions: session | agent | all")
	agentCardSetCmd.Flags().BoolVar(&agentCardForce, "force", false, "overwrite user-authored title / property values")
	agentCardSetCmd.Flags().StringVar(&agentCardExpectedHash, "expected-hash", "", "precondition hash from 'agent card get' (required for --yes)")
	agentCardSetCmd.Flags().BoolVar(&agentCardDryRun, "dry-run", false, "preview the field-level diff without writing")
	agentCardSetCmd.Flags().BoolVar(&agentCardYes, "yes", false, "confirm the real write")

	agentCmd.AddCommand(agentCardCmd)
}

func agentCardRpcOpts() *wshrpc.RpcOpts {
	return &wshrpc.RpcOpts{Timeout: agentCardTimeoutMs}
}

// resolveAgentCardNote reads --note-file (a UTF-8 file, or '-' for stdin)
// into agentCardNote so the set path treats it as the --note value. Windows
// note: see wshcmd-textinput.go — CJK in argv can arrive re-encoded, the file
// path keeps the bytes intact. Only the single-card path calls it; batch mode
// rejects --note-file in agentCardBatchConflictingFlags first.
func resolveAgentCardNote() error {
	if agentCardNoteFile == "" {
		return nil
	}
	if agentCardNote != "" {
		return fmt.Errorf("E_USAGE: --note and --note-file are mutually exclusive")
	}
	text, err := readTextPayloadFile(agentCardNoteFile)
	if err != nil {
		return err
	}
	agentCardNote = text
	return nil
}

func agentCardGetRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("agent card get", rtnErr == nil) }()
	res, err := wshclient.AgentCardGetCommand(RpcClient, wshrpc.AgentCardGetRequest{
		Identifier: args[0],
		BlockId:    agentCardBlockArg(),
	}, agentCardRpcOpts())
	if err != nil {
		return err
	}
	if agentCardJSON {
		return agentCardWriteJSON(res)
	}
	WriteStdout("session:     %s\n", orDash(res.SessionKey))
	WriteStdout("title:       %s (%s)\n", orDash(res.Title), orDash(res.TitleSource))
	note, tags := "", []string(nil)
	if res.Summary != nil {
		note = res.Summary.Note
		tags = res.Summary.Tags
	}
	WriteStdout("note:        %s\n", orDash(note))
	WriteStdout("tags:        %s\n", orDash(strings.Join(tags, ", ")))
	if res.Summary != nil && len(res.Summary.Props) > 0 {
		WriteStdout("props:\n")
		for key, prop := range res.Summary.Props {
			WriteStdout("  %s = %v (%s, %s)\n", key, prop.Value, orDash(prop.Type), orDash(prop.Source))
		}
	}
	if len(res.Schema) > 0 {
		WriteStdout("schema:\n")
		for _, def := range res.Schema {
			WriteStdout("  %s (%s, scope=%s)\n", orDash(def.Key), orDash(def.Type), orDash(schemaScopeLabel(def.Scope)))
		}
	}
	WriteStdout("hash:        %s\n", res.Hash)
	return nil
}

// schemaScopeLabel renders the settings-side scope for humans.
func schemaScopeLabel(scope string) string {
	if strings.TrimSpace(scope) == "" {
		return "all sessions"
	}
	return scope
}

func agentCardSetRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("agent card set", rtnErr == nil) }()

	jsonSource := agentCardSetJSONFile
	if jsonSource == "true" {
		// Bare --json: keep the historical "output as JSON" meaning of the
		// card-level flag this set-level flag shadows.
		agentCardJSON = true
		jsonSource = ""
	}
	if jsonSource == "false" {
		// --json=false is the spelled-out bool form of not passing --json at
		// all; it must not be mistaken for a batch input file named "false".
		jsonSource = ""
	}
	if jsonSource != "" {
		return agentCardBatchSetRun(cmd, args, jsonSource)
	}
	if len(args) != 1 {
		return fmt.Errorf("expected exactly one session identifier (or --json <file|-> for a batch)")
	}
	if err := resolveAgentCardNote(); err != nil {
		return err
	}

	req := wshrpc.AgentCardSetRequest{
		Identifier:   args[0],
		BlockId:      agentCardBlockArg(),
		Force:        agentCardForce,
		ExpectedHash: strings.TrimSpace(agentCardExpectedHash),
		DryRun:       agentCardDryRun,
		Yes:          agentCardYes && !agentCardDryRun,
	}

	if cmd.Flags().Changed("note") || cmd.Flags().Changed("note-file") {
		note := agentCardNote
		req.Note = &note
	}
	if cmd.Flags().Changed("title") {
		title := agentCardTitle
		req.Title = &title
	}
	if cmd.Flags().Changed("tags-set") || cmd.Flags().Changed("tags-add") || cmd.Flags().Changed("tags-remove") {
		req.Tags = &wshrpc.AgentCardTagPatch{
			Set:    agentCardTagsSet,
			Add:    agentCardTagsAdd,
			Remove: agentCardTagsRemove,
		}
	}
	propScope, err := normalizePropScope(agentCardPropScope)
	if err != nil {
		return err
	}
	props, err := parseCardProps(agentCardProps)
	if err != nil {
		return err
	}
	props, err = mergeCardPropAddOptions(props, agentCardPropAddOpts, propScope)
	if err != nil {
		return err
	}
	for key, prop := range props {
		prop.Scope = propScope
		props[key] = prop
	}
	if len(props) > 0 {
		req.Props = props
	}

	res, err := wshclient.AgentCardSetCommand(RpcClient, req, agentCardRpcOpts())
	if err != nil {
		if res != nil && agentCardJSON {
			_ = agentCardWriteJSON(res)
		}
		return err
	}
	if agentCardJSON {
		return agentCardWriteJSON(res)
	}
	agentCardPrintSummary(res)
	return nil
}

// agentCardBatchSetRun is the --json <file|-> path of 'agent card set': N
// sessions' operations from one JSON document, submitted as a single RPC (one
// transaction, one backup, all-or-nothing). The result is always printed as
// JSON because the caller is itself a program.
func agentCardBatchSetRun(cmd *cobra.Command, args []string, source string) error {
	if len(args) != 0 {
		return fmt.Errorf("batch mode (--json %s) takes no session argument: every target session comes from the operations file", source)
	}
	if conflicts := agentCardBatchConflictingFlags(cmd); len(conflicts) > 0 {
		return fmt.Errorf("batch mode (--json %s) cannot be combined with %s: each operation in the file carries its own values, force flag and precondition", source, strings.Join(conflicts, ", "))
	}
	data, err := readAgentCardBatchInput(source)
	if err != nil {
		return err
	}
	req, err := parseAgentCardBatchInput(data)
	if err != nil {
		return err
	}
	req.DryRun = agentCardDryRun
	req.Yes = agentCardYes && !agentCardDryRun
	res, err := wshclient.AgentCardBatchSetCommand(RpcClient, *req, agentCardRpcOpts())
	if res != nil {
		// Print the per-operation report even on error: it says which
		// operation of the batch failed and what (if anything) rolled back.
		if writeErr := agentCardWriteJSON(res); writeErr != nil && err == nil {
			return writeErr
		}
	}
	return err
}

// readAgentCardBatchInput loads the batch operations document. "-" reads
// stdin so a patrol loop can pipe its plan straight in without a temp file.
func readAgentCardBatchInput(source string) ([]byte, error) {
	if strings.TrimSpace(source) == "-" {
		data, err := io.ReadAll(os.Stdin)
		if err != nil {
			return nil, fmt.Errorf("reading batch operations from stdin: %w", err)
		}
		return data, nil
	}
	data, err := os.ReadFile(source)
	if err != nil {
		return nil, fmt.Errorf("reading batch operations file %q: %w", source, err)
	}
	return data, nil
}

// parseAgentCardBatchInput parses the batch document strictly: unknown fields,
// trailing content, an empty operation list or an operation without a target
// or without anything to write are all E_USAGE here, before any RPC, so a
// typo cannot silently drop half of a patrol's updates.
func parseAgentCardBatchInput(data []byte) (*wshrpc.AgentCardBatchSetRequest, error) {
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	var req wshrpc.AgentCardBatchSetRequest
	if err := decoder.Decode(&req); err != nil {
		return nil, fmt.Errorf("invalid batch JSON: %w", err)
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return nil, fmt.Errorf("invalid batch JSON: unexpected trailing content after the operations document")
	}
	if len(req.Operations) == 0 {
		return nil, fmt.Errorf("invalid batch JSON: \"operations\" must contain at least one operation")
	}
	for idx := range req.Operations {
		op := &req.Operations[idx]
		if strings.TrimSpace(op.Identifier) == "" {
			return nil, fmt.Errorf("invalid batch JSON: operation %d has no identifier", idx)
		}
		if op.Note == nil && op.Tags == nil && op.Title == nil && len(op.Props) == 0 {
			return nil, fmt.Errorf("invalid batch JSON: operation %d (%s) has nothing to set: pass note, tags, title or props", idx, strings.TrimSpace(op.Identifier))
		}
	}
	return &req, nil
}

// agentCardBatchConflictingFlags lists the per-card flags that must not be
// mixed with batch mode. They would be ambiguous: does --note apply to every
// operation, or none? Each operation in the file carries its own values.
func agentCardBatchConflictingFlags(cmd *cobra.Command) []string {
	names := []string{"note", "note-file", "title", "tags-set", "tags-add", "tags-remove", "prop", "prop-add-option", "prop-scope", "force", "expected-hash", "block"}
	var conflicts []string
	for _, name := range names {
		if cmd.Flags().Changed(name) {
			conflicts = append(conflicts, "--"+name)
		}
	}
	return conflicts
}

// normalizePropScope validates --prop-scope. Unknown values are an error:
// silently falling back to session would misrepresent the caller's intent.
func normalizePropScope(raw string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", "session":
		return "session", nil
	case "agent":
		return "agent", nil
	case "all":
		return "all", nil
	}
	return "", fmt.Errorf("invalid --prop-scope %q: expected session, agent or all", raw)
}

// mergeCardPropAddOptions folds repeated --prop-add-option key=v1,v2 flags into
// the parsed --prop map. It enforces the two CLI-level invariants: options only
// ride agent/all scoped definitions (a session-scoped call would have to drop
// them silently), and the property key must also be set with --prop in the same
// call, because one call writes one value plus its definition update.
func mergeCardPropAddOptions(props map[string]wshrpc.AgentCardPropPatch, raw []string, propScope string) (map[string]wshrpc.AgentCardPropPatch, error) {
	addOptions, err := parseCardPropAddOptions(raw)
	if err != nil {
		return nil, err
	}
	if len(addOptions) == 0 {
		return props, nil
	}
	if propScope != "agent" && propScope != "all" {
		return nil, fmt.Errorf("--prop-add-option requires --prop-scope agent or all (current scope %q): options live in agent:propertyschema, so a session-scoped call cannot store them", propScope)
	}
	keys := make([]string, 0, len(addOptions))
	for key := range addOptions {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		prop, ok := props[key]
		if !ok {
			return nil, fmt.Errorf("--prop-add-option %q has no matching --prop entry: pass --prop %s=type:value in the same call", key, key)
		}
		prop.AddOptions = addOptions[key]
		props[key] = prop
	}
	return props, nil
}

// parseCardPropAddOptions parses repeated --prop-add-option key=v1,v2 flags.
// Values are comma-separated, trimmed and deduplicated (case-insensitive,
// first-seen order); repeated flags for the same key accumulate.
func parseCardPropAddOptions(raw []string) (map[string][]string, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	collected := make(map[string][]string, len(raw))
	for _, entry := range raw {
		key, rest, ok := strings.Cut(entry, "=")
		if !ok || strings.TrimSpace(key) == "" {
			return nil, fmt.Errorf("invalid --prop-add-option %q: expected key=v1,v2", entry)
		}
		key = strings.TrimSpace(key)
		for _, part := range strings.Split(rest, ",") {
			if option := strings.TrimSpace(part); option != "" {
				collected[key] = append(collected[key], option)
			}
		}
		if len(collected[key]) == 0 {
			return nil, fmt.Errorf("invalid --prop-add-option %q: expected key=v1,v2", entry)
		}
	}
	out := make(map[string][]string, len(collected))
	for key, options := range collected {
		seen := make(map[string]bool, len(options))
		unique := make([]string, 0, len(options))
		for _, option := range options {
			lower := strings.ToLower(option)
			if seen[lower] {
				continue
			}
			seen[lower] = true
			unique = append(unique, option)
		}
		out[key] = unique
	}
	return out, nil
}

// parseCardProps parses repeated --prop key=type:value flags. A bare key=value
// defaults to type "text"; type "number"/"checkbox" values are converted so the
// backend type validator accepts them.
func parseCardProps(raw []string) (map[string]wshrpc.AgentCardPropPatch, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	props := make(map[string]wshrpc.AgentCardPropPatch, len(raw))
	for _, entry := range raw {
		key, rest, ok := strings.Cut(entry, "=")
		if !ok || strings.TrimSpace(key) == "" {
			return nil, fmt.Errorf("invalid --prop %q: expected key=value or key=type:value", entry)
		}
		key = strings.TrimSpace(key)
		propType := "text"
		value := rest
		if typeName, typedValue, typed := strings.Cut(rest, ":"); typed {
			switch typeName {
			case "text", "number", "select", "multi_select", "status", "date", "checkbox", "url":
				propType = typeName
				value = typedValue
			}
		}
		props[key] = wshrpc.AgentCardPropPatch{Type: propType, Value: convertCardPropValue(propType, value)}
	}
	return props, nil
}

func convertCardPropValue(propType string, raw string) any {
	switch propType {
	case "checkbox":
		return raw == "true" || raw == "1"
	case "number":
		var number float64
		if _, err := fmt.Sscanf(raw, "%g", &number); err == nil {
			return number
		}
		return raw
	case "multi_select":
		if strings.TrimSpace(raw) == "" {
			return []string{}
		}
		parts := strings.Split(raw, ",")
		out := make([]string, 0, len(parts))
		for _, part := range parts {
			if trimmed := strings.TrimSpace(part); trimmed != "" {
				out = append(out, trimmed)
			}
		}
		return out
	default:
		return raw
	}
}

func agentCardPrintSummary(res *wshrpc.AgentCardSetResult) {
	mode := "dry-run"
	if !res.DryRun {
		mode = "applied"
	}
	status := "unchanged"
	if res.Changed {
		status = "changed"
	}
	WriteStdout("agent card set %s: %s\n", mode, status)
	if res.Target != "" {
		WriteStdout("target: %s\n", res.Target)
	}
	for _, change := range res.Changes {
		WriteStdout("  %s: %v -> %v\n", change.Field, formatChangeValue(change.Before), formatChangeValue(change.After))
	}
	for _, message := range res.Messages {
		WriteStdout("  note: %s\n", message)
	}
	for _, skipped := range res.Skipped {
		WriteStdout("  skipped: %s\n", skipped)
	}
	for _, id := range res.BackupIds {
		WriteStdout("  backup: %s\n", id)
	}
	if res.DryRun {
		WriteStdout("\nnothing was written. Re-run with --yes --expected-hash <hash> to apply.\n")
	}
}

func agentCardBlockArg() string {
	if strings.TrimSpace(agentCardBlockId) != "" {
		return strings.TrimSpace(agentCardBlockId)
	}
	return strings.TrimSpace(os.Getenv("WAVETERM_BLOCKID"))
}

func agentCardWriteJSON(value any) error {
	barr, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return fmt.Errorf("encoding json: %w", err)
	}
	WriteStdout("%s\n", string(barr))
	return nil
}
