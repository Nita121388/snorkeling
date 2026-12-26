//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

var (
	hubJSON        bool
	hubSource      string
	hubProject     string
	hubType        string
	hubStatus      string
	hubHero        string
	hubPendingOnly bool
	hubQuery       string

	hubEditText string
	hubHash     string
	hubRev      int64
	hubActor    string
	hubYes      bool
	hubDryRun   bool

	hubMountID      string
	hubMountName    string
	hubMountKind    string
	hubMountProject string
	hubMountPath    string
	hubMountReason  string

	hubProposeViewID    string
	hubProposeViewTitle string
	hubViewIcon         string
	hubViewLayout       string
	hubViewProject      string
	hubViewFilter       []string
	hubViewOrder        int
	hubViewPinned       bool
	hubViewReason       string

	hubSedimentID            string
	hubSedimentVerdict       string
	hubSedimentSpecFile      string
	hubSedimentSpecPatchFile string
	hubSedimentRepoRoot      string
	hubSedimentCTTitle       string
	hubSedimentCTBody        string
	hubSedimentCTTag         []string
	hubSedimentReason        string

	hubViewID       string
	hubViewTitle    string
	hubViewSummary  string
	hubViewCols     string
	hubViewRows     string
	hubViewRowsFile string
	hubViewAgent    string
)

var hubCmd = &cobra.Command{
	Use:   "hub",
	Short: "Query and act on federated Hub records (CommonText, Hero Memory, project INBOX.md)",
	Long: `Federated data-driven Hub: project CommonText, Hero MEMORY/inbox, and
external project Markdown files into unified records without moving or taking
over the source files.

Mutating actions (` + "`wsh hub act`" + `) default to dry-run preview; pass --yes to commit
the in-place writeback.`,
}

var hubSourcesCmd = &cobra.Command{
	Use:     "sources",
	Short:   "List mounted federated Hub sources",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    hubSourcesRun,
}

var hubListCmd = &cobra.Command{
	Use:     "list",
	Short:   "Query Hub records across mounted sources",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    hubListRun,
}

var hubActCmd = &cobra.Command{
	Use:     "act <recordId> <actionKey>",
	Short:   "Preview or apply a writeback action on a Hub record (dry-run unless --yes)",
	Args:    cobra.ExactArgs(2),
	PreRunE: preRunSetupRpcClient,
	RunE:    hubActRun,
}

var hubProposeMountCmd = &cobra.Command{
	Use:     "propose-mount",
	Short:   "Propose mounting an external project Markdown source (queued for human approval)",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    hubProposeMountRun,
}

var hubViewsCmd = &cobra.Command{
	Use:     "views",
	Short:   "List configured declarative Hub views (settings hub:views)",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    hubViewsRun,
}

var hubProposeViewCmd = &cobra.Command{
	Use:     "propose-view",
	Short:   "Propose mounting a declarative Hub view (queued for human approval)",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    hubProposeViewRun,
}

var hubProposeSedimentCmd = &cobra.Command{
	Use:   "propose-sediment",
	Short: "Propose a G8 dual-proposal sedimentation (spec patch + CommonText draft, queued for human approval)",
	Long: `Queue a G8 dual-proposal sedimentation for human approval.

The proposal carries a spec patch (the machine lesson) and a CommonText card
draft (the human-readable twin). NOTHING is written to the repo's
.trellis/spec until a human approves the pending record (wsh hub act with
--yes); the approval appends the patch atomically.

--spec-file must be a repo-relative path inside .trellis/spec/ (no '..').
--spec-patch-file is read from disk so the exact bytes are pinned at
propose time.`,
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    hubProposeSedimentRun,
}

// Pack P6b hub:views: agent-built data views. `submit` is the agent creation
// path (views land pending and stay invisible until a human approves them on
// the hub board); `list` reads the store. Review is GUI-only by design: there
// is deliberately no `wsh hub view approve`.
var hubViewCmd = &cobra.Command{
	Use:   "view",
	Short: "Agent-built data views (hub:views, approve-before-mount)",
}

var hubViewSubmitCmd = &cobra.Command{
	Use:     "submit",
	Short:   "Submit a data view definition (always lands pending human approval)",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    hubViewSubmitRun,
}

var hubViewListCmd = &cobra.Command{
	Use:     "list",
	Short:   "List stored data views (pending + approved + rejected)",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    hubViewListRun,
}

func init() {
	hubSourcesCmd.Flags().BoolVar(&hubJSON, "json", false, "output mounted sources as JSON")

	hubListCmd.Flags().StringVar(&hubSource, "source", "", "filter by source id")
	hubListCmd.Flags().StringVar(&hubProject, "project", "", "filter by project name")
	hubListCmd.Flags().StringVar(&hubType, "type", "", "filter by record type (approval|task|inbox|note|memory|...) ")
	hubListCmd.Flags().StringVar(&hubStatus, "status", "", "filter by status (pending|open|approved|rejected|done)")
	hubListCmd.Flags().StringVar(&hubHero, "hero", "", "filter by bound hero id")
	hubListCmd.Flags().BoolVar(&hubPendingOnly, "pending", false, "only return records pending human action/review")
	hubListCmd.Flags().StringVar(&hubQuery, "query", "", "case-insensitive substring match against title/summary/tags")
	hubListCmd.Flags().BoolVar(&hubJSON, "json", false, "output matching records as JSON")

	hubActCmd.Flags().StringVar(&hubHero, "hero", "", "target hero id (e.g. for assign-hero actions)")
	hubActCmd.Flags().StringVar(&hubEditText, "edit", "", "replacement text when action is edit")
	hubActCmd.Flags().StringVar(&hubHash, "hash", "", "expected lineHash for optimistic lock")
	hubActCmd.Flags().Int64Var(&hubRev, "rev", 0, "expected rev for optimistic lock")
	hubActCmd.Flags().StringVar(&hubActor, "actor", "", "actor label recorded in audit log / stamp")
	hubActCmd.Flags().BoolVar(&hubYes, "yes", false, "commit the writeback (default: dry-run preview)")
	hubActCmd.Flags().BoolVar(&hubDryRun, "dry-run", false, "force dry-run preview even if --yes is set")
	hubActCmd.Flags().BoolVar(&hubJSON, "json", false, "output apply result as JSON")

	hubProposeMountCmd.Flags().StringVar(&hubMountID, "id", "", "unique source id (required)")
	hubProposeMountCmd.Flags().StringVar(&hubMountPath, "path", "", "path to external project INBOX/Markdown file (required)")
	hubProposeMountCmd.Flags().StringVar(&hubMountName, "name", "", "display name")
	hubProposeMountCmd.Flags().StringVar(&hubMountKind, "kind", "project-inbox", "source kind (project-inbox|project-md|loop-repo|trellis-repo)")
	hubProposeMountCmd.Flags().StringVar(&hubMountProject, "project", "", "project name")
	hubProposeMountCmd.Flags().StringVar(&hubHero, "hero", "", "default owner hero id")
	hubProposeMountCmd.Flags().StringVar(&hubActor, "actor", "", "proposing actor (e.g. pi)")
	hubProposeMountCmd.Flags().StringVar(&hubMountReason, "reason", "", "why this source should be mounted")
	hubProposeMountCmd.Flags().BoolVar(&hubJSON, "json", false, "output proposal record as JSON")

	hubViewsCmd.Flags().BoolVar(&hubJSON, "json", false, "output configured views as JSON")

	hubProposeViewCmd.Flags().StringVar(&hubProposeViewID, "id", "", "unique view id (required)")
	hubProposeViewCmd.Flags().StringVar(&hubProposeViewTitle, "title", "", "view title (required)")
	hubProposeViewCmd.Flags().StringVar(&hubViewLayout, "layout", "", "view layout: cockpit|capmap|deck|approval|table|inbox (required)")
	hubProposeViewCmd.Flags().StringVar(&hubViewIcon, "icon", "", "view icon name")
	hubProposeViewCmd.Flags().StringVar(&hubViewProject, "project", "", "project name filter")
	hubProposeViewCmd.Flags().StringArrayVar(&hubViewFilter, "filter", nil, "view filter as key=value (repeatable, e.g. --filter type=gate)")
	hubProposeViewCmd.Flags().IntVar(&hubViewOrder, "order", 0, "tab sort order")
	hubProposeViewCmd.Flags().BoolVar(&hubViewPinned, "pinned", false, "pin the view tab")
	hubProposeViewCmd.Flags().StringVar(&hubViewReason, "reason", "", "why this view should be mounted")
	hubProposeViewCmd.Flags().StringVar(&hubHero, "hero", "", "owner hero id")
	hubProposeViewCmd.Flags().StringVar(&hubActor, "actor", "", "proposing actor (e.g. pi)")
	hubProposeViewCmd.Flags().BoolVar(&hubJSON, "json", false, "output proposal record as JSON")

	hubProposeSedimentCmd.Flags().StringVar(&hubSedimentID, "id", "", "unique sediment id (required)")
	hubProposeSedimentCmd.Flags().StringVar(&hubSedimentVerdict, "verdict", "", "short lesson verdict, e.g. windows-go-tests-need-child-env (required)")
	hubProposeSedimentCmd.Flags().StringVar(&hubSedimentSpecFile, "spec-file", "", "repo-relative spec file inside .trellis/spec/ (required)")
	hubProposeSedimentCmd.Flags().StringVar(&hubSedimentSpecPatchFile, "spec-patch-file", "", "UTF-8 file with the exact patch bytes to append on approval (required)")
	hubProposeSedimentCmd.Flags().StringVar(&hubSedimentRepoRoot, "repo-root", "", "absolute repo root resolving --spec-file at approve time")
	hubProposeSedimentCmd.Flags().StringVar(&hubSedimentCTTitle, "common-text-title", "", "CommonText card draft title")
	hubProposeSedimentCmd.Flags().StringVar(&hubSedimentCTBody, "common-text-body", "", "CommonText card draft body")
	hubProposeSedimentCmd.Flags().StringArrayVar(&hubSedimentCTTag, "common-text-tag", nil, "CommonText card draft tag (repeatable)")
	hubProposeSedimentCmd.Flags().StringVar(&hubSedimentReason, "reason", "", "why this lesson should be sedimented")
	hubProposeSedimentCmd.Flags().StringVar(&hubHero, "hero", "", "owner hero id")
	hubProposeSedimentCmd.Flags().StringVar(&hubActor, "actor", "", "proposing actor (e.g. pi)")
	hubProposeSedimentCmd.Flags().BoolVar(&hubJSON, "json", false, "output proposal record as JSON")

	hubViewSubmitCmd.Flags().StringVar(&hubViewID, "id", "", "unique view id (required)")
	hubViewSubmitCmd.Flags().StringVar(&hubViewTitle, "title", "", "view title (required)")
	hubViewSubmitCmd.Flags().StringVar(&hubViewSummary, "summary", "", "one-line summary")
	hubViewSubmitCmd.Flags().StringVar(&hubViewCols, "columns", "", "comma-separated column names (required)")
	hubViewSubmitCmd.Flags().StringVar(&hubViewRows, "rows", "", "rows as a JSON array of string arrays, e.g. '[[\"a\",\"b\"]]'")
	hubViewSubmitCmd.Flags().StringVar(&hubViewRowsFile, "rows-file", "", "read the rows JSON from a UTF-8 file, or '-' for stdin (recommended on Windows)")
	hubViewSubmitCmd.Flags().StringVar(&hubViewAgent, "agent", "", "source agent name recorded on the view")
	hubViewSubmitCmd.Flags().BoolVar(&hubJSON, "json", false, "output submitted view as JSON")

	hubViewListCmd.Flags().StringVar(&hubStatus, "status", "", "filter by status (pending|approved|rejected); empty = all")
	hubViewListCmd.Flags().BoolVar(&hubJSON, "json", false, "output views as JSON")

	hubCmd.AddCommand(hubSourcesCmd)
	hubCmd.AddCommand(hubListCmd)
	hubCmd.AddCommand(hubActCmd)
	hubCmd.AddCommand(hubProposeMountCmd)
	hubCmd.AddCommand(hubViewsCmd)
	hubCmd.AddCommand(hubProposeViewCmd)
	hubCmd.AddCommand(hubProposeSedimentCmd)
	hubViewCmd.AddCommand(hubViewSubmitCmd, hubViewListCmd)
	hubCmd.AddCommand(hubViewCmd)
	rootCmd.AddCommand(hubCmd)
}

func buildHubListRequest() wshrpc.HubListRequest {
	return wshrpc.HubListRequest{
		SourceId:    strings.TrimSpace(hubSource),
		Project:     strings.TrimSpace(hubProject),
		Type:        strings.TrimSpace(hubType),
		Status:      strings.TrimSpace(hubStatus),
		HeroId:      strings.TrimSpace(hubHero),
		PendingOnly: hubPendingOnly,
		Query:       strings.TrimSpace(hubQuery),
	}
}

func buildHubApplyRequest(recordId, actionKey string) (wshrpc.HubApplyRequest, error) {
	rid := strings.TrimSpace(recordId)
	act := strings.TrimSpace(actionKey)
	if rid == "" || act == "" {
		return wshrpc.HubApplyRequest{}, fmt.Errorf("recordId and actionKey are required")
	}
	return wshrpc.HubApplyRequest{
		RecordId:     rid,
		ActionKey:    act,
		HeroId:       strings.TrimSpace(hubHero),
		EditText:     hubEditText,
		ExpectedHash: strings.TrimSpace(hubHash),
		ExpectedRev:  hubRev,
		Actor:        strings.TrimSpace(hubActor),
		Confirm:      hubYes && !hubDryRun,
	}, nil
}

func hubSourcesRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("hub sources", rtnErr == nil)
	}()
	res, err := wshclient.HubSourcesCommand(RpcClient, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	if hubJSON {
		return writeJSONResult(res)
	}
	for _, s := range res {
		WriteStdout("%s\t%s\t%s\t%s\t%d\t%s\n", s.Id, s.Kind, s.Ownership, s.Name, s.Count, s.Path)
	}
	return nil
}

func hubListRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("hub list", rtnErr == nil)
	}()
	req := buildHubListRequest()
	res, err := wshclient.HubListCommand(RpcClient, req, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	if hubJSON {
		return writeJSONResult(res)
	}
	for _, r := range res {
		WriteStdout("%s\t%s\t%s\t%s\t%s\n", r.Id, r.SourceId, r.Type, r.Status, r.Title)
	}
	return nil
}

func hubActRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("hub act", rtnErr == nil)
	}()
	req, err := buildHubApplyRequest(args[0], args[1])
	if err != nil {
		return err
	}
	res, err := wshclient.HubActCommand(RpcClient, req, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	if hubJSON {
		return writeJSONResult(res)
	}
	mode := "applied"
	if res.DryRun {
		mode = "dry-run"
	}
	WriteStdout("%s\t%s\t%s\t%s\tchanged=%v\n", mode, res.RecordId, res.ActionKey, res.Status, res.Changed)
	if res.Diff != nil {
		if res.Diff.Before != "" {
			WriteStdout("- %s\n", res.Diff.Before)
		}
		if res.Diff.After != "" {
			WriteStdout("+ %s\n", res.Diff.After)
		}
	}
	if res.TriggeredHeroId != "" {
		WriteStdout("triggered\t%s\t%s\n", res.TriggeredHeroId, res.TriggeredRunId)
	}
	return nil
}

func buildHubProposeMountRequest() (wshrpc.HubProposeMountRequest, error) {
	id := strings.TrimSpace(hubMountID)
	path := strings.TrimSpace(hubMountPath)
	if id == "" || path == "" {
		return wshrpc.HubProposeMountRequest{}, fmt.Errorf("--id and --path are required")
	}
	return wshrpc.HubProposeMountRequest{
		Id:      id,
		Name:    strings.TrimSpace(hubMountName),
		Kind:    strings.TrimSpace(hubMountKind),
		Project: strings.TrimSpace(hubMountProject),
		Path:    path,
		Reason:  strings.TrimSpace(hubMountReason),
		Actor:   strings.TrimSpace(hubActor),
		HeroId:  strings.TrimSpace(hubHero),
	}, nil
}

func hubProposeMountRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("hub propose-mount", rtnErr == nil)
	}()
	req, err := buildHubProposeMountRequest()
	if err != nil {
		return err
	}
	res, err := wshclient.HubProposeMountCommand(RpcClient, req, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	if hubJSON {
		return writeJSONResult(res)
	}
	WriteStdout("proposed\t%s\t%s\t%s\n", res.Id, res.Status, res.Title)
	return nil
}

func hubViewsRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("hub views", rtnErr == nil)
	}()
	res, err := wshclient.HubViewsCommand(RpcClient, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	if hubJSON {
		return writeJSONResult(res)
	}
	for _, v := range res {
		WriteStdout("%s\t%s\t%s\t%s\t%v\n", v.Id, v.Layout, v.Title, v.Project, v.Pinned)
	}
	return nil
}

// parseHubViewFilters turns repeated --filter k=v flags into the request map.
func parseHubViewFilters(raw []string) (map[string]string, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	out := make(map[string]string, len(raw))
	for _, kv := range raw {
		idx := strings.Index(kv, "=")
		if idx <= 0 {
			return nil, fmt.Errorf("--filter must be key=value, got %q", kv)
		}
		key := strings.TrimSpace(kv[:idx])
		if key == "" {
			return nil, fmt.Errorf("--filter key must not be empty: %q", kv)
		}
		out[key] = strings.TrimSpace(kv[idx+1:])
	}
	return out, nil
}

func buildHubProposeViewRequest() (wshrpc.HubProposeViewRequest, error) {
	id := strings.TrimSpace(hubProposeViewID)
	title := strings.TrimSpace(hubProposeViewTitle)
	layout := strings.TrimSpace(hubViewLayout)
	if id == "" || title == "" || layout == "" {
		return wshrpc.HubProposeViewRequest{}, fmt.Errorf("--id, --title and --layout are required")
	}
	filter, err := parseHubViewFilters(hubViewFilter)
	if err != nil {
		return wshrpc.HubProposeViewRequest{}, err
	}
	return wshrpc.HubProposeViewRequest{
		Id:      id,
		Title:   title,
		Icon:    strings.TrimSpace(hubViewIcon),
		Layout:  layout,
		Project: strings.TrimSpace(hubViewProject),
		Filter:  filter,
		Order:   hubViewOrder,
		Pinned:  hubViewPinned,
		Reason:  strings.TrimSpace(hubViewReason),
		Actor:   strings.TrimSpace(hubActor),
		HeroId:  strings.TrimSpace(hubHero),
	}, nil
}

func hubProposeViewRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("hub propose-view", rtnErr == nil)
	}()
	req, err := buildHubProposeViewRequest()
	if err != nil {
		return err
	}
	res, err := wshclient.HubProposeViewCommand(RpcClient, req, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	if hubJSON {
		return writeJSONResult(res)
	}
	WriteStdout("proposed\t%s\t%s\t%s\n", res.Id, res.Status, res.Title)
	return nil
}

// buildHubProposeSedimentRequest validates the flags and reads the patch file
// so the exact bytes proposed are pinned at request-build time.
func buildHubProposeSedimentRequest() (wshrpc.HubProposeSedimentRequest, error) {
	id := strings.TrimSpace(hubSedimentID)
	verdict := strings.TrimSpace(hubSedimentVerdict)
	specFile := strings.TrimSpace(hubSedimentSpecFile)
	patchFile := strings.TrimSpace(hubSedimentSpecPatchFile)
	if id == "" || verdict == "" || specFile == "" || patchFile == "" {
		return wshrpc.HubProposeSedimentRequest{}, fmt.Errorf("--id, --verdict, --spec-file and --spec-patch-file are required")
	}
	patch, err := os.ReadFile(patchFile)
	if err != nil {
		return wshrpc.HubProposeSedimentRequest{}, fmt.Errorf("reading --spec-patch-file: %w", err)
	}
	if len(patch) == 0 {
		return wshrpc.HubProposeSedimentRequest{}, fmt.Errorf("--spec-patch-file is empty (nothing to sediment)")
	}
	return wshrpc.HubProposeSedimentRequest{
		Id:              id,
		Verdict:         verdict,
		SpecFilePath:    specFile,
		SpecPatch:       string(patch),
		CommonTextTitle: strings.TrimSpace(hubSedimentCTTitle),
		CommonTextBody:  strings.TrimSpace(hubSedimentCTBody),
		CommonTextTags:  hubSedimentCTTag,
		RepoRoot:        strings.TrimSpace(hubSedimentRepoRoot),
		Reason:          strings.TrimSpace(hubSedimentReason),
		Actor:           strings.TrimSpace(hubActor),
		HeroId:          strings.TrimSpace(hubHero),
	}, nil
}

func hubProposeSedimentRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("hub propose-sediment", rtnErr == nil)
	}()
	req, err := buildHubProposeSedimentRequest()
	if err != nil {
		return err
	}
	res, err := wshclient.HubProposeSedimentCommand(RpcClient, req, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	if hubJSON {
		return writeJSONResult(res)
	}
	WriteStdout("proposed\t%s\t%s\t%s\n", res.Id, res.Status, res.Title)
	return nil
}

// buildHubViewSubmitRequest assembles the wire request. Rows come from either
// --rows (inline JSON) or --rows-file (file/stdin); columns are comma-split.
func buildHubViewSubmitRequest() (wshrpc.HubViewSubmitRequest, error) {
	id := strings.TrimSpace(hubViewID)
	title := strings.TrimSpace(hubViewTitle)
	cols := strings.TrimSpace(hubViewCols)
	if id == "" || title == "" || cols == "" {
		return wshrpc.HubViewSubmitRequest{}, fmt.Errorf("--id, --title and --columns are required")
	}
	rawRows := strings.TrimSpace(hubViewRows)
	rowsFile := strings.TrimSpace(hubViewRowsFile)
	if rawRows == "" && rowsFile == "" {
		return wshrpc.HubViewSubmitRequest{}, fmt.Errorf("--rows or --rows-file is required")
	}
	if rawRows != "" && rowsFile != "" {
		return wshrpc.HubViewSubmitRequest{}, fmt.Errorf("--rows and --rows-file are mutually exclusive")
	}
	if rowsFile != "" {
		var data []byte
		var err error
		if rowsFile == "-" {
			data, err = io.ReadAll(os.Stdin)
		} else {
			data, err = os.ReadFile(rowsFile)
		}
		if err != nil {
			return wshrpc.HubViewSubmitRequest{}, fmt.Errorf("reading rows: %w", err)
		}
		rawRows = strings.TrimSpace(string(data))
	}
	var rows [][]string
	if err := json.Unmarshal([]byte(rawRows), &rows); err != nil {
		return wshrpc.HubViewSubmitRequest{}, fmt.Errorf("--rows must be a JSON array of string arrays: %w", err)
	}
	columns := make([]string, 0, 4)
	for _, c := range strings.Split(cols, ",") {
		if c = strings.TrimSpace(c); c != "" {
			columns = append(columns, c)
		}
	}
	return wshrpc.HubViewSubmitRequest{
		Id:          id,
		Title:       title,
		Summary:     strings.TrimSpace(hubViewSummary),
		Columns:     columns,
		Rows:        rows,
		SourceAgent: strings.TrimSpace(hubViewAgent),
	}, nil
}

func hubViewSubmitRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("hub view submit", rtnErr == nil)
	}()
	req, err := buildHubViewSubmitRequest()
	if err != nil {
		return err
	}
	res, err := wshclient.HubViewSubmitCommand(RpcClient, req, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	if hubJSON {
		return writeJSONResult(res)
	}
	WriteStdout("submitted\t%s\t%s\t%d列x%d行\n", res.Id, res.Status, len(res.Columns), len(res.Rows))
	return nil
}

func hubViewListRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("hub view list", rtnErr == nil)
	}()
	res, err := wshclient.HubViewListCommand(RpcClient, wshrpc.HubViewListRequest{Status: strings.TrimSpace(hubStatus)}, &wshrpc.RpcOpts{Timeout: 30000})
	if err != nil {
		return err
	}
	if hubJSON {
		return writeJSONResult(res)
	}
	for _, v := range res {
		WriteStdout("%s\t%s\t%s\t%d列x%d行\n", v.Id, v.Status, v.Title, len(v.Columns), len(v.Rows))
	}
	return nil
}
