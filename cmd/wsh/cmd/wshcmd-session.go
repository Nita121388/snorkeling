// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

var (
	sessionJSON        bool
	sessionIncludeIdle bool
	sessionMaxRows     int
	sessionBlockId     string
	sessionSource      string
	sessionQuery       string
	sessionTag         string
	sessionProject     string
	sessionMarked      string
	sessionLimit       int
	sessionTimeoutMs   int64

	sessionUsersLimit  int
	sessionBeforeSeq   int
	sessionTurnsLimit  int
	sessionBeforeTurn  int
	sessionTurnNumber  int
	sessionTurnChars   int
	sessionReadRefresh bool
	sessionTailLimit   int
	sessionTailBytes   int64

	sessionWaitUntil     string
	sessionWaitTimeoutMs int

	sessionWatchEvents      string
	sessionWatchSessions    []string
	sessionWatchLease       string
	sessionWatchNotify      string
	sessionWatchOwner       string
	sessionWatchIncludeSelf bool
	sessionWatchList        bool
	sessionWatchCancel      string
	sessionWatchCancelAll   bool
	sessionWatchRenew       string

	sessionAnnotateAnchor       string
	sessionAnnotateKind         string
	sessionAnnotateTitle        string
	sessionAnnotateBody         string
	sessionAnnotateBodyFile     string
	sessionAnnotateTags         []string
	sessionAnnotateStatus       string
	sessionAnnotateForce        bool
	sessionAnnotateExpectedHash string
	sessionAnnotateDryRun       bool
	sessionAnnotateYes          bool
	sessionAnnotateAIModel      string

	sessionMarkBlock  string
	sessionMarkUnmark bool

	sessionDAGWaitSession   string
	sessionDAGWaitOutcome   string
	sessionDAGThenAction    string
	sessionDAGTargetHero    string
	sessionDAGPrompt        string
	sessionDAGOnFailure     string
	sessionDAGCancelID      string
	sessionDAGFilterSession string
)

var sessionCmd = &cobra.Command{
	Use:   "session",
	Short: "Inspect AI agent sessions (live and indexed)",
}

var sessionLiveCmd = &cobra.Command{
	Use:     "live",
	Short:   "List live agent sessions across blocks and GUI chats",
	Args:    cobra.NoArgs,
	RunE:    sessionLiveRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionGetCmd = &cobra.Command{
	Use:     "get <sessionKey|sessionId|this>",
	Short:   "Show one session record (live state + card summary)",
	Args:    cobra.ExactArgs(1),
	RunE:    sessionGetRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionListCmd = &cobra.Command{
	Use:   "list",
	Short: "List indexed AI sessions with filters",
	Long: `List indexed AI sessions with filters.

Field/timestamp mapping (N56-1218):
  - --json records carry "createdAt"/"updatedAt" as ISO 8601 with timezone,
    rendered from the sqlite index's ai_sessions.created_at/updated_at
    columns (epoch milliseconds, the authoritative store).
  - The JSON "sessionkey" field is the same value as the sqlite ai_sessions.key
    column (StableKey = source:id:filePath); the DB column is named "key" for
    historical reasons, the JSON field keeps "sessionkey" for compatibility.
  - --query accepts timestamps in both forms in addition to free text: an ISO
    8601 prefix ("2026-12-10", "2026-12-10T14") opens an epoch-millisecond
    window in the local timezone (trailing Z = UTC); a pure-digit prefix
    (4-13 digits) matches the epoch-millisecond values themselves ("1766"
    hits sessions whose created/updated epoch ms starts with those digits).`,
	Args:    cobra.NoArgs,
	RunE:    sessionListRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionForBlockCmd = &cobra.Command{
	Use:     "for-block [blockid|this]",
	Short:   "Resolve the agent session bound to a block",
	Args:    cobra.MaximumNArgs(1),
	RunE:    sessionForBlockRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionInfoCmd = &cobra.Command{
	Use:     "info <sessionKey|sessionId>",
	Short:   "Probe one session's size (counts/bytes/verdict) before reading it",
	Args:    cobra.ExactArgs(1),
	RunE:    sessionInfoRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionUsersCmd = &cobra.Command{
	Use:     "users <sessionKey|sessionId>",
	Short:   "Read one page of user prompts (120 chars each)",
	Args:    cobra.ExactArgs(1),
	RunE:    sessionUsersRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionTurnsCmd = &cobra.Command{
	Use:     "turns <sessionKey|sessionId> --limit N",
	Short:   "Read one page of turn summaries (limit is required, 1-10)",
	Args:    cobra.ExactArgs(1),
	RunE:    sessionTurnsRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionTurnCmd = &cobra.Command{
	Use:     "turn <sessionKey|sessionId> --turn N --chars N",
	Short:   "Read one turn's original messages (chars is required, 1-8000)",
	Args:    cobra.ExactArgs(1),
	RunE:    sessionTurnRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionAnnotateCmd = &cobra.Command{
	Use:   "annotate <sessionKey|sessionId|this>",
	Short: "Write one machine annotation draft onto a session timeline node",
	Long: `Write one machine annotation draft (source=ai).

Examples:
  wsh session annotate this --anchor tail --kind milestone --title "阶段推进" --body "..."
  wsh session get this --json                 # read .card.hash
  wsh session annotate this --anchor tail --kind milestone --title "阶段推进" --body "..." \
      --yes --expected-hash <hash>

Writes are dry-run unless --yes, and a real write requires --expected-hash.
--body-file <path|-> reads the body from a UTF-8 file ('-' = stdin) so
non-ASCII text never rides argv (recommended on Windows, where argv can
corrupt it).
Status defaults to draft; --status accepted additionally requires --force.
A repeat write at the same (session, kind, anchor) replaces the previous
machine annotation instead of adding another one. A human-authored or
human-edited annotation is never overwritten.`,
	Args:    cobra.ExactArgs(1),
	RunE:    sessionAnnotateRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionWaitCmd = &cobra.Command{
	Use:   "wait <sessionKey|sessionId|blockId|this>",
	Short: "Block until one live session reaches a state",
	Long: `Block until one live session reaches a state (idle|blocked|done|working).

This is the control surface's generic "wait for a state" primitive: it polls
the same live-record merge 'session live' uses, so the CLI and the GUI can
never disagree about what "idle" means. 'done' is the same state as 'idle'
(the agents' own 'done' report normalizes to idle).

A timeout is NOT an error: matched=false comes back as JSON and the command
exits with code 3, so a caller can tell "still working" from "broken". Exit
code 1 means the command itself failed: an unknown session (E_NOT_FOUND), a
--timeout-ms over the 1800000 max (E_USAGE), or a transport failure such as
EC-TIME when the app is busy — those never come back as matched=false.

  wsh session wait <blockId> --until idle --timeout-ms 120000
  wsh session wait this --until blocked --json`,
	Args:    cobra.ExactArgs(1),
	RunE:    sessionWaitRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionWatchCmd = &cobra.Command{
	Use:   "watch",
	Short: "Subscribe to session events (wake me when something happens)",
	Long: `Register a process-level session event subscription (N-1210 P0).

The subscription wakes the notify block through the same async dispatch
'wsh agent send' uses, so a busy agent queues the wake-up instead of losing
it. Events are at-least-once: dedupe by the eid in each line.

The registry is NOT persisted: an app restart drops every watch -- re-run
'session watch' with the same arguments and you get the same watch back
(idempotent subscribe; the patrol pattern).

Events (comma separated, default 'state'):
  state            canonical agent status transitions (working→idle, →blocked, ...)
  block-closed     a watched block was closed
  session-created  first report of an unseen session

Lifecycle: the watch is anchored to the owner block (default 'this') -- closing
that block recycles it. A lease (default 30m, range 1m..7d) recycles abandoned
watches; every successful delivery implicitly renews it.

Examples:
  wsh session watch --events state,block-closed --json
  wsh session watch --session this --notify this
  wsh session watch --session '!block-abcd1234'    # every session except that block
  wsh session watch --list --json
  wsh session watch --cancel sw_ab12cd34
  wsh session watch --cancel-all --owner this
  wsh session watch --renew sw_ab12cd34 --lease 2h`,
	Args:    cobra.NoArgs,
	RunE:    sessionWatchRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionMarkCmd = &cobra.Command{
	Use:   "mark <sessionKey|sessionId|this>",
	Short: "Star (mark) or unstar one session",
	Long: `Star (mark) or unstar one session.

Marked is a boolean view state (the GUI star), not session content: this is the
same Manager.Mark the GUI toggle calls, with no dry-run or hash precondition.
Toggling is idempotent (last write wins).

  wsh session mark <key>                    # star
  wsh session mark <key> --unmark           # unstar
  wsh session list --marked true            # verify`,
	Args:    cobra.ExactArgs(1),
	RunE:    sessionMarkRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionDAGCmd = &cobra.Command{
	Use:   "dag",
	Short: "Manage persistent session DAG rules (choreograph downstream work)",
	Long: `Manage persistent session DAG rules (ADE control plane A6).

A rule waits for one session's TERMINAL outcome and then acts:
  wait-outcome done    fire when the upstream session ends done;
                      if it instead ends failed/error/timed-out/aborted, the
                      Hero is NEVER woken -- a high-risk escalation is
                      queued for a human instead (failed_escalated).
  wait-outcome failed  fire when the upstream ends in the failure family.
  wait-outcome any     fire on whichever terminal outcome arrives first.

then-action:
  hero-dispatch  wake --target-hero through the guarded trigger dispatcher
                (idempotency + 15s per-Hero cooldown, no ping-pong).
  hub-enqueue   queue a pending record for human action.

Rules are persisted in session-dags.json: a fired rule survives restarts and
never fires twice.

Examples:
  wsh session dag create --id handoff-1 --wait-session sess-abc --wait-outcome done --then-action hero-dispatch --target-hero steward
  wsh session dag list --json
  wsh session dag list --wait-session sess-abc
  wsh session dag cancel --id handoff-1`,
}

var sessionDAGCreateCmd = &cobra.Command{
	Use:     "create",
	Short:   "Create one armed session DAG rule",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    sessionDAGCreateRun,
}

var sessionDAGListCmd = &cobra.Command{
	Use:     "list",
	Short:   "List persisted session DAG rules (all statuses)",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    sessionDAGListRun,
}

var sessionDAGCancelCmd = &cobra.Command{
	Use:     "cancel",
	Short:   "Disarm one armed session DAG rule by id",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    sessionDAGCancelRun,
}

var sessionTailCmd = &cobra.Command{
	Use:   "tail <sessionKey|sessionId>",
	Short: "Read trailing messages directly from an active session file (fast O(tail bytes))",
	Long: `Read the last N user/assistant messages directly from the tail of a session's
JSONL file without rebuilding the SQLite message index.

Use this on large or actively streaming sessions where 'session info/turns'
would otherwise spend time re-indexing.`,
	Args:    cobra.ExactArgs(1),
	RunE:    sessionTailRun,
	PreRunE: preRunSetupRpcClient,
}

func init() {
	sessionCmd.PersistentFlags().BoolVar(&sessionJSON, "json", false, "output as JSON")
	sessionCmd.PersistentFlags().Int64Var(&sessionTimeoutMs, "timeout", 8000, "RPC timeout in milliseconds")
	sessionCmd.AddCommand(sessionLiveCmd, sessionGetCmd, sessionListCmd, sessionForBlockCmd,
		sessionInfoCmd, sessionUsersCmd, sessionTurnsCmd, sessionTurnCmd, sessionTailCmd, sessionWaitCmd,
		sessionAnnotateCmd, sessionMarkCmd, sessionEmojiCmd, sessionWatchCmd, sessionDAGCmd)
	sessionDAGCmd.AddCommand(sessionDAGCreateCmd, sessionDAGListCmd, sessionDAGCancelCmd)

	sessionLiveCmd.Flags().BoolVar(&sessionIncludeIdle, "include-idle", false, "include idle sessions")
	sessionLiveCmd.Flags().IntVar(&sessionMaxRows, "max-rows", 200, "maximum rows to return")

	sessionGetCmd.Flags().StringVar(&sessionBlockId, "block", "", "block id for 'this' resolution (defaults to WAVETERM_BLOCKID)")

	sessionListCmd.Flags().StringVar(&sessionSource, "source", "", "filter by agent source (pi/codex/claude/opencode/gemini)")
	sessionListCmd.Flags().StringVar(&sessionQuery, "query", "", "free-text query")
	sessionListCmd.Flags().StringVar(&sessionTag, "tag", "", "filter by tag")
	sessionListCmd.Flags().StringVar(&sessionProject, "project", "", "filter by project path prefix")
	sessionListCmd.Flags().StringVar(&sessionMarked, "marked", "", "filter by marked state (true/false)")
	sessionListCmd.Flags().IntVar(&sessionLimit, "limit", 20, "maximum rows")

	sessionForBlockCmd.Flags().StringVar(&sessionBlockId, "block", "", "block id (defaults to WAVETERM_BLOCKID)")

	sessionInfoCmd.Flags().BoolVar(&sessionReadRefresh, "refresh", false, "re-parse this session's messages before probing (single file, no full scan)")

	sessionUsersCmd.Flags().IntVar(&sessionUsersLimit, "limit", 20, "rows per page (max 100)")
	sessionUsersCmd.Flags().IntVar(&sessionBeforeSeq, "before-seq", 0, "cursor: return rows with seq < this (from 'nextBeforeSeq')")
	sessionUsersCmd.Flags().BoolVar(&sessionReadRefresh, "refresh", false, "re-parse this session's messages before reading (single file, no full scan)")

	sessionTurnsCmd.Flags().IntVar(&sessionTurnsLimit, "limit", 0, "rows per page: REQUIRED, 1-10 (run 'session info' first)")
	sessionTurnsCmd.Flags().IntVar(&sessionBeforeTurn, "before-turn", 0, "cursor: return turns with number < this (from 'nextBeforeTurn')")
	sessionTurnsCmd.Flags().BoolVar(&sessionReadRefresh, "refresh", false, "re-parse this session's messages before reading (single file, no full scan)")

	sessionTurnCmd.Flags().IntVar(&sessionTurnNumber, "turn", 0, "turn number (1-based, from 'session turns')")
	sessionTurnCmd.Flags().IntVar(&sessionTurnChars, "chars", 0, "chars budget: REQUIRED, 1-8000")

	sessionTailCmd.Flags().IntVar(&sessionTailLimit, "limit", 8, "trailing messages to return (max 50)")
	sessionTailCmd.Flags().Int64Var(&sessionTailBytes, "bytes", 262144, "tail byte window to scan from end of file (max 2 MiB)")
	sessionTurnCmd.Flags().BoolVar(&sessionReadRefresh, "refresh", false, "re-parse this session's messages before reading (single file, no full scan)")

	sessionAnnotateCmd.Flags().StringVar(&sessionBlockId, "block", "", "block id for 'this' resolution (defaults to WAVETERM_BLOCKID)")
	sessionAnnotateCmd.Flags().StringVar(&sessionAnnotateAnchor, "anchor", "", "anchor: 'tail' or a message itemKey (REQUIRED)")
	sessionAnnotateCmd.Flags().StringVar(&sessionAnnotateKind, "kind", "note", "annotation kind: note | milestone | decision | question")
	sessionAnnotateCmd.Flags().StringVar(&sessionAnnotateTitle, "title", "", "short title")
	sessionAnnotateCmd.Flags().StringVar(&sessionAnnotateBody, "body", "", "body text (truncated at the storage limit)")
	sessionAnnotateCmd.Flags().StringVar(&sessionAnnotateBodyFile, "body-file", "", "read the body from a UTF-8 file, or '-' for stdin (recommended on Windows, where argv can corrupt non-ASCII text)")
	sessionAnnotateCmd.Flags().StringSliceVar(&sessionAnnotateTags, "tags", nil, "comma-separated tags")
	sessionAnnotateCmd.Flags().StringVar(&sessionAnnotateStatus, "status", "draft", "status: draft (default) | accepted (needs --force)")
	sessionAnnotateCmd.Flags().BoolVar(&sessionAnnotateForce, "force", false, "allow --status accepted (a machine never accepts on its own otherwise)")
	sessionAnnotateCmd.Flags().StringVar(&sessionAnnotateExpectedHash, "expected-hash", "", "card hash from 'session get' (required for --yes)")
	sessionAnnotateCmd.Flags().BoolVar(&sessionAnnotateDryRun, "dry-run", false, "preview the resolved anchor and write without writing")
	sessionAnnotateCmd.Flags().BoolVar(&sessionAnnotateYes, "yes", false, "confirm the real write")
	sessionAnnotateCmd.Flags().StringVar(&sessionAnnotateAIModel, "ai-model", "", "model that produced this annotation (stored in ai_model)")

	sessionMarkCmd.Flags().StringVar(&sessionMarkBlock, "block", "", "block id for 'this' resolution (defaults to WAVETERM_BLOCKID)")
	sessionMarkCmd.Flags().BoolVar(&sessionMarkUnmark, "unmark", false, "clear the star instead of setting it")

	sessionWaitCmd.Flags().StringVar(&sessionWaitUntil, "until", "", "target state: idle | blocked | done | working (required; done = idle)")
	sessionWaitCmd.Flags().IntVar(&sessionWaitTimeoutMs, "timeout-ms", 0, "wait budget in ms (default 60000, max 1800000)")

	sessionWatchCmd.Flags().StringVar(&sessionWatchEvents, "events", "state", "comma-separated event kinds: state | block-closed | session-created")
	sessionWatchCmd.Flags().StringSliceVar(&sessionWatchSessions, "session", nil, "session key / id / block id selector (repeatable; '!' prefix excludes that id, e.g. '!block-id'; empty = all sessions)")
	sessionWatchCmd.Flags().StringVar(&sessionWatchLease, "lease", "30m", "lease duration (range 1m..7d); successful deliveries renew it")
	sessionWatchCmd.Flags().StringVar(&sessionWatchNotify, "notify", "", "block to wake (defaults to the owner; 'this' = the calling block)")
	sessionWatchCmd.Flags().BoolVar(&sessionWatchIncludeSelf, "include-self", false, "also deliver events produced by the notify block itself (default: skipped, prevents a patrol agent from waking itself)")
	sessionWatchCmd.Flags().StringVar(&sessionWatchOwner, "owner", "", "owner block for --cancel-all (defaults to 'this')")
	sessionWatchCmd.Flags().BoolVar(&sessionWatchList, "list", false, "list active watches with delivery stats")
	sessionWatchCmd.Flags().StringVar(&sessionWatchCancel, "cancel", "", "cancel one watch (idempotent)")
	sessionWatchCmd.Flags().BoolVar(&sessionWatchCancelAll, "cancel-all", false, "cancel every watch of --owner")
	sessionWatchCmd.Flags().StringVar(&sessionWatchRenew, "renew", "", "explicitly extend one watch lease")

	sessionDAGCreateCmd.Flags().StringVar(&sessionDAGWaitSession, "wait-session", "", "upstream session id to wait on (required)")
	sessionDAGCreateCmd.Flags().StringVar(&sessionDAGWaitOutcome, "wait-outcome", "done", "terminal outcome to wait for: done | failed | any")
	sessionDAGCreateCmd.Flags().StringVar(&sessionDAGThenAction, "then-action", "hero-dispatch", "action when the wait is satisfied: hero-dispatch | hub-enqueue")
	sessionDAGCreateCmd.Flags().StringVar(&sessionDAGTargetHero, "target-hero", "", "target hero id (required for hero-dispatch)")
	sessionDAGCreateCmd.Flags().StringVar(&sessionDAGPrompt, "prompt", "", "prompt context delivered with the trigger")
	sessionDAGCreateCmd.Flags().StringVar(&sessionDAGOnFailure, "on-failure", "hub-enqueue", "escalation action when a done-wait fails: hub-enqueue (only)")
	sessionDAGCreateCmd.Flags().StringVar(&sessionDAGCancelID, "id", "", "unique rule id (required)")

	sessionDAGListCmd.Flags().StringVar(&sessionDAGFilterSession, "wait-session", "", "only rules waiting on this session id")

	sessionDAGCancelCmd.Flags().StringVar(&sessionDAGCancelID, "id", "", "rule id to disarm (required)")

	rootCmd.AddCommand(sessionCmd)
}

func sessionRpcOpts() *wshrpc.RpcOpts {
	return &wshrpc.RpcOpts{Timeout: sessionTimeoutMs}
}

func sessionBlockArg(flagValue string) string {
	v := strings.TrimSpace(flagValue)
	// An explicit "this" resolves client-side first: wsh usually connects
	// through the agent-rpc-sock discovery token (N66-1219), whose RPC
	// context carries no block identity, so the server-side 'this' lookup
	// would fail even inside a block. WAVETERM_BLOCKID is exported into
	// every block shell, so use it as the local fallback; without it the
	// literal "this" still reaches the server-side resolution path
	// (real block-scoped connections).
	if v == "this" {
		if env := strings.TrimSpace(os.Getenv("WAVETERM_BLOCKID")); env != "" {
			return env
		}
	}
	if v != "" {
		return v
	}
	return strings.TrimSpace(os.Getenv("WAVETERM_BLOCKID"))
}

func sessionLiveRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session live", rtnErr == nil) }()
	// session live fans out one optional round-trip per live chat session;
	// its server-side enrichment is budgeted (pkg/agentcontrol/live.go), but
	// the 8s global default leaves no margin for a busy app on a 40+ block
	// instance, so unless --timeout was passed explicitly this command gets
	// a larger RPC window (INBOX L88: repeated EC-TIME on the default).
	rpcOpts := sessionRpcOpts()
	if !cmd.Flags().Changed("timeout") {
		rpcOpts = &wshrpc.RpcOpts{Timeout: sessionLiveDefaultTimeoutMs}
	}
	res, err := wshclient.SessionLiveCommand(RpcClient, wshrpc.SessionLiveRequest{
		IncludeIdle: sessionIncludeIdle,
		MaxRows:     sessionMaxRows,
	}, rpcOpts)
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	if len(res.Records) == 0 {
		WriteStdout("no live sessions\n")
		return nil
	}
	w := tabwriter.NewWriter(WrappedStdout, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintf(w, "BLOCK\tPROVIDER\tSTATE\tPHASE\tTITLE\tAGE\n")
	for _, rec := range res.Records {
		state, phase := "-", "-"
		if rec.Issue != nil {
			state = rec.Issue.State
			if rec.Issue.Phase != "" {
				phase = rec.Issue.Phase
			}
			if rec.Issue.Freshness == "stale" {
				state += "(stale)"
			}
		}
		if rec.Chat != nil {
			state = rec.Chat.State
		}
		blockId := rec.BlockId
		if blockId == "" {
			blockId = "<chat>"
		}
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%s\t%s\n",
			shortId(blockId), orDash(rec.Provider), state, phase, orDash(rec.Title), sessionAge(rec))
	}
	if res.Partial {
		fmt.Fprintf(w, "\n(partial: row limit reached)\n")
	}
	return nil
}

const sessionLiveDefaultTimeoutMs = 15000

func sessionGetRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session get", rtnErr == nil) }()
	rec, err := wshclient.SessionGetCommand(RpcClient, wshrpc.SessionGetRequest{
		Identifier: args[0],
		BlockId:    sessionBlockArg(sessionBlockId),
	}, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(rec)
	}
	fmt.Fprintf(WrappedStdout, "id:      %s\n", orDash(rec.SessionId))
	fmt.Fprintf(WrappedStdout, "key:     %s\n", orDash(rec.SessionKey))
	fmt.Fprintf(WrappedStdout, "provider:%s\n", orDash(rec.Provider))
	if rec.CreatedAt != "" {
		fmt.Fprintf(WrappedStdout, "created: %s\n", rec.CreatedAt)
	}
	if rec.UpdatedAt != "" {
		fmt.Fprintf(WrappedStdout, "updated: %s\n", rec.UpdatedAt)
	}
	fmt.Fprintf(WrappedStdout, "title:   %s\n", orDash(rec.Title))
	if rec.Issue != nil {
		fmt.Fprintf(WrappedStdout, "state:   %s (%s, %s)\n", rec.Issue.State, rec.Issue.Freshness, orDash(rec.Issue.Phase))
		if rec.Issue.Message != "" {
			fmt.Fprintf(WrappedStdout, "message: %s\n", rec.Issue.Message)
		}
	}
	if rec.Chat != nil {
		fmt.Fprintf(WrappedStdout, "chat:    %s\n", rec.Chat.State)
	}
	if rec.Card != nil {
		fmt.Fprintf(WrappedStdout, "note:    %s\n", orDash(rec.Card.Note))
		fmt.Fprintf(WrappedStdout, "tags:    %s\n", orDash(strings.Join(rec.Card.Tags, ",")))
	}
	for _, warning := range rec.Warnings {
		fmt.Fprintf(WrappedStdout, "warning: %s\n", warning)
	}
	return nil
}

func sessionListRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session list", rtnErr == nil) }()
	res, err := wshclient.SessionListCommand(RpcClient, wshrpc.SessionListRequest{
		Source:  sessionSource,
		Query:   sessionQuery,
		Tag:     sessionTag,
		Project: sessionProject,
		Marked:  sessionMarked,
		Limit:   sessionLimit,
	}, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	if len(res.Records) == 0 {
		WriteStdout("no sessions found\n")
		return nil
	}
	w := tabwriter.NewWriter(WrappedStdout, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintf(w, "SOURCE\tID\tTITLE\tNOTE\tAGE\n")
	for _, rec := range res.Records {
		note := ""
		if rec.Card != nil {
			note = rec.Card.Note
		}
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%s\n",
			orDash(rec.Provider), shortId(rec.SessionId), orDash(rec.Title), orDash(note), sessionAge(rec))
	}
	return nil
}

func sessionForBlockRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session for-block", rtnErr == nil) }()
	blockId := sessionBlockArg(sessionBlockId)
	if len(args) > 0 && args[0] != "this" {
		blockId = args[0]
	}
	rec, err := wshclient.SessionGetCommand(RpcClient, wshrpc.SessionGetRequest{
		Identifier: "this",
		BlockId:    blockId,
	}, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(rec)
	}
	fmt.Fprintf(WrappedStdout, "block:   %s\n", orDash(rec.BlockId))
	fmt.Fprintf(WrappedStdout, "session: %s\n", orDash(rec.SessionId))
	fmt.Fprintf(WrappedStdout, "key:     %s\n", orDash(rec.SessionKey))
	fmt.Fprintf(WrappedStdout, "title:   %s\n", orDash(rec.Title))
	return nil
}

func writeJSON(value any) error {
	barr, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return fmt.Errorf("encoding json: %w", err)
	}
	WriteStdout("%s\n", string(barr))
	return nil
}

func shortId(id string) string {
	if len(id) > 8 {
		return id[:8]
	}
	return id
}

func sessionAge(rec wshrpc.SessionLiveRecord) string {
	var ts int64
	if rec.Issue != nil {
		ts = rec.Issue.UpdatedAt
	}
	if rec.Chat != nil && rec.Chat.LastUsedAt > ts {
		ts = rec.Chat.LastUsedAt
	}
	if ts == 0 {
		return "-"
	}
	delta := time.Since(time.UnixMilli(ts))
	if delta < 0 {
		delta = 0
	}
	if delta < time.Minute {
		return fmt.Sprintf("%ds", int(delta.Seconds()))
	}
	if delta < time.Hour {
		return fmt.Sprintf("%dm", int(delta.Minutes()))
	}
	return fmt.Sprintf("%dh", int(delta.Hours()))
}

// sessionAgeAt renders a millisecond timestamp as a compact age.
func sessionAgeAt(ts int64) string {
	if ts <= 0 {
		return "-"
	}
	delta := time.Since(time.UnixMilli(ts))
	if delta < 0 {
		delta = 0
	}
	if delta < time.Minute {
		return fmt.Sprintf("%ds", int(delta.Seconds()))
	}
	if delta < time.Hour {
		return fmt.Sprintf("%dm", int(delta.Minutes()))
	}
	if delta < 24*time.Hour {
		return fmt.Sprintf("%dh", int(delta.Hours()))
	}
	return time.UnixMilli(ts).Format("2006-01-02 15:04")
}

func sessionInfoRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session info", rtnErr == nil) }()
	res, err := wshclient.SessionInfoCommand(RpcClient, wshrpc.SessionInfoRequest{
		Identifier: args[0],
		Refresh:    sessionReadRefresh,
	}, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	fmt.Fprintf(WrappedStdout, "key:      %s\n", orDash(res.SessionKey))
	fmt.Fprintf(WrappedStdout, "verdict:  %s\n", res.Verdict)
	fmt.Fprintf(WrappedStdout, "messages: %d (%d user)\n", res.MessageCount, res.UserMessageCount)
	fmt.Fprintf(WrappedStdout, "bytes:    %s\n", sessionSizeLabel(res.Bytes))
	if res.LastMessageAt > 0 {
		fmt.Fprintf(WrappedStdout, "last:     %s\n", sessionAgeAt(res.LastMessageAt))
	}
	if res.Stale {
		fmt.Fprintf(WrappedStdout, "warning:  message index is stale; re-run with --refresh to re-index this session\n")
	}
	return nil
}

func sessionSizeLabel(size int64) string {
	switch {
	case size >= 1024*1024:
		return fmt.Sprintf("%d (%.1fMB)", size, float64(size)/(1024*1024))
	case size >= 1024:
		return fmt.Sprintf("%d (%.1fKB)", size, float64(size)/1024)
	default:
		return fmt.Sprintf("%d", size)
	}
}

func sessionUsersRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session users", rtnErr == nil) }()
	res, err := wshclient.SessionUsersCommand(RpcClient, wshrpc.SessionUsersRequest{
		Identifier: args[0],
		Limit:      sessionUsersLimit,
		BeforeSeq:  sessionBeforeSeq,
		Refresh:    sessionReadRefresh,
	}, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	if res.Stale {
		fmt.Fprintf(WrappedStdout, "warning: message index is stale; re-run with --refresh to re-index this session\n")
	}
	if len(res.Rows) == 0 {
		if !res.Stale {
			WriteStdout("no user messages\n")
		}
		return nil
	}
	w := tabwriter.NewWriter(WrappedStdout, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintf(w, "SEQ\tAGE\tTEXT\n")
	for _, row := range res.Rows {
		text := row.Text
		if row.Truncated {
			text += "…"
		}
		fmt.Fprintf(w, "%d\t%s\t%s\n", row.Seq, sessionAgeAt(row.At), text)
	}
	if res.HasMore {
		fmt.Fprintf(w, "\n(more: pass --before-seq %d)\n", res.NextBeforeSeq)
	}
	return nil
}

func sessionTurnsRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session turns", rtnErr == nil) }()
	if !cmd.Flags().Changed("limit") {
		return fmt.Errorf("E_USAGE: --limit is required (1-10); run 'wsh session info %s' first to size the session", args[0])
	}
	res, err := wshclient.SessionTurnsCommand(RpcClient, wshrpc.SessionTurnsRequest{
		Identifier: args[0],
		Limit:      sessionTurnsLimit,
		BeforeTurn: sessionBeforeTurn,
		Refresh:    sessionReadRefresh,
	}, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	if res.Stale {
		fmt.Fprintf(WrappedStdout, "warning: message index is stale; re-run with --refresh to re-index this session\n")
	}
	if len(res.Rows) == 0 {
		if !res.Stale {
			WriteStdout("no turns\n")
		}
		return nil
	}
	w := tabwriter.NewWriter(WrappedStdout, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintf(w, "TURN\tSEQ\tAGE\tTOOLS\tCHARS\tMS\tTEXT\n")
	for _, row := range res.Rows {
		text := row.Text
		if row.Truncated {
			text += "…"
		}
		fmt.Fprintf(w, "%d\t%d\t%s\t%d\t%d\t%s\t%s\n", row.Turn, row.Seq, sessionAgeAt(row.At), row.ToolCount, row.Chars, sessionMsLabel(row.Ms), text)
	}
	if res.HasMore {
		fmt.Fprintf(w, "\n(more: pass --before-turn %d)\n", res.NextBeforeTurn)
	}
	return nil
}

func sessionMsLabel(ms int64) string {
	if ms < 0 {
		return "-"
	}
	if ms < 1000 {
		return fmt.Sprintf("%dms", ms)
	}
	seconds := ms / 1000
	if seconds < 60 {
		return fmt.Sprintf("%ds", seconds)
	}
	minutes := seconds / 60
	if minutes < 60 {
		return fmt.Sprintf("%dm", minutes)
	}
	return fmt.Sprintf("%dh", minutes/60)
}

func sessionTurnRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session turn", rtnErr == nil) }()
	if !cmd.Flags().Changed("chars") {
		return fmt.Errorf("E_USAGE: --chars is required (1-8000); run 'wsh session info %s' first to size the session", args[0])
	}
	res, err := wshclient.SessionTurnCommand(RpcClient, wshrpc.SessionTurnRequest{
		Identifier: args[0],
		Turn:       sessionTurnNumber,
		Chars:      sessionTurnChars,
		Refresh:    sessionReadRefresh,
	}, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	if res.Stale {
		fmt.Fprintf(WrappedStdout, "warning: message index is stale; re-run with --refresh to re-index this session\n")
	}
	w := tabwriter.NewWriter(WrappedStdout, 0, 0, 2, ' ', 0)
	defer w.Flush()
	fmt.Fprintf(w, "SEQ\tROLE\tAGE\tTEXT\n")
	for _, row := range res.Rows {
		text := row.Text
		if row.Truncated {
			text += "…"
		}
		fmt.Fprintf(w, "%d\t%s\t%s\t%s\n", row.Seq, orDash(row.Role), sessionAgeAt(row.At), text)
	}
	fmt.Fprintf(WrappedStdout, "\nturn %d: %d chars total%s\n", res.Turn, res.TotalChars, boolMark(res.Truncated, ", truncated to fit --chars"))
	return nil
}

func boolMark(flag bool, label string) string {
	if flag {
		return label
	}
	return ""
}

func sessionWaitRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session wait", rtnErr == nil) }()
	if strings.TrimSpace(sessionWaitUntil) == "" {
		return fmt.Errorf("E_USAGE: --until is required (idle|blocked|done|working)")
	}
	timeoutMs := sessionWaitTimeoutMs
	if timeoutMs <= 0 {
		timeoutMs = sessionWaitDefaultTimeoutMs
	}
	if timeoutMs > sessionWaitMaxTimeoutMs {
		return fmt.Errorf("E_USAGE: --timeout-ms %d over the %d ms cap", timeoutMs, sessionWaitMaxTimeoutMs)
	}
	// The RPC socket deadline must outlive the wait window, otherwise a slow
	// wait comes back as a transport error (exit 1) instead of matched=false
	// (exit 3) — the same pitfall as agent send --wait-reply.
	rpcTimeout := int64(timeoutMs) + sessionWaitRpcSlackMs
	if rpcTimeout < sessionTimeoutMs {
		rpcTimeout = sessionTimeoutMs
	}
	if maxRpc := int64(sessionWaitMaxTimeoutMs + sessionWaitRpcSlackMs); rpcTimeout > maxRpc {
		rpcTimeout = maxRpc
	}
	res, err := wshclient.SessionWaitCommand(RpcClient, wshrpc.SessionWaitRequest{
		Identifier: args[0],
		BlockId:    sessionBlockArg(sessionBlockId),
		Until:      sessionWaitUntil,
		TimeoutMs:  timeoutMs,
	}, &wshrpc.RpcOpts{Timeout: rpcTimeout})
	if err != nil {
		return err
	}
	if sessionJSON {
		if err := writeJSON(res); err != nil {
			return err
		}
	} else {
		fmt.Fprintf(WrappedStdout, "matched\t%v\n", res.Matched)
		fmt.Fprintf(WrappedStdout, "state\t%s\n", res.State)
		fmt.Fprintf(WrappedStdout, "waitedms\t%d\n", res.WaitedMs)
		for _, warn := range res.Warnings {
			fmt.Fprintf(WrappedStdout, "warning\t%s\n", warn)
		}
	}
	if !res.Matched {
		// Exit 3 is the "timed out, nothing broken" code: distinguishable from
		// exit 1 (error) without parsing stderr.
		WshExitCode = 3
	}
	return nil
}

const (
	sessionWaitDefaultTimeoutMs = 60000
	// N57-1218 (INBOX #29 ③): 300000 was too short for long agent turns;
	// 1800000 (30m) matches wshserver.sessionWaitMaxTimeoutMs — mirror of
	// wshcmd-agent-launch.go's agentMaxReplyWaitMs convention (cmd must not
	// import the server package; when one changes, change both).
	sessionWaitMaxTimeoutMs = 1800000
	// slack added on top of the wait budget for the RPC socket deadline.
	sessionWaitRpcSlackMs = 15000
)

// parseWatchLeaseMs parses a Go duration and clamps it into the registry's
// lease range, in ms.
func parseWatchLeaseMs(raw string) (int, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		trimmed = "30m"
	}
	d, err := time.ParseDuration(trimmed)
	if err != nil {
		return 0, fmt.Errorf("E_USAGE: invalid --lease %q: %v", raw, err)
	}
	ms := int(d.Milliseconds())
	if ms < 60000 {
		ms = 60000
	}
	if ms > 7*24*3600_000 {
		ms = 7 * 24 * 3600_000
	}
	return ms, nil
}

func sessionWatchRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session watch", rtnErr == nil) }()
	rpcOpts := sessionRpcOpts()

	switch {
	case sessionWatchList:
		res, err := wshclient.SessionWatchListCommand(RpcClient, wshrpc.SessionWatchListRequest{
			OwnerBlockId: sessionBlockArg(sessionWatchOwner),
		}, rpcOpts)
		if err != nil {
			return err
		}
		if sessionJSON {
			return writeJSON(res)
		}
		if len(res.Watches) == 0 {
			fmt.Fprintln(WrappedStdout, "no active watches")
			return nil
		}
		for _, w := range res.Watches {
			fmt.Fprintf(WrappedStdout, "%s\towner=%s\tevents=%s\tlease=%s\tdelivered=%d\tcoalesced=%d\tdropped=%d\tfailures=%d", w.WatchId, w.OwnerBlockId, strings.Join(w.Events, ","), (time.Duration(w.LeaseRemainMs) * time.Millisecond).Round(time.Second), w.Stats.Delivered, w.Stats.Coalesced, w.Stats.Dropped, w.Stats.NotifyFailures)
			if w.Stats.Throttled {
				fmt.Fprint(WrappedStdout, "\tthrottled")
			}
			if w.Stats.LastEid > 0 {
				fmt.Fprintf(WrappedStdout, "\tlasteid=%d", w.Stats.LastEid)
			}
			if w.Stats.LastDeliveredAt > 0 {
				fmt.Fprintf(WrappedStdout, "\tlastdeliveredat=%s", time.UnixMilli(w.Stats.LastDeliveredAt).UTC().Format(time.RFC3339))
			}
			if w.Stats.LastError != "" {
				fmt.Fprintf(WrappedStdout, "\tlasterror=%s", w.Stats.LastError)
			}
			fmt.Fprintln(WrappedStdout)
		}
		return nil

	case sessionWatchCancelAll:
		owner := sessionBlockArg(sessionWatchOwner)
		if owner == "" {
			owner = "this"
		}
		res, err := wshclient.SessionWatchCancelCommand(RpcClient, wshrpc.SessionWatchCancelRequest{
			All:          true,
			OwnerBlockId: owner,
		}, rpcOpts)
		if err != nil {
			return err
		}
		if sessionJSON {
			return writeJSON(res)
		}
		if res.Cancelled {
			fmt.Fprintf(WrappedStdout, "cancelled %d watch(es)\n", res.Count)
		} else {
			fmt.Fprintln(WrappedStdout, "nothing to cancel")
		}
		return nil

	case sessionWatchCancel != "":
		res, err := wshclient.SessionWatchCancelCommand(RpcClient, wshrpc.SessionWatchCancelRequest{
			WatchId: sessionWatchCancel,
		}, rpcOpts)
		if err != nil {
			return err
		}
		if sessionJSON {
			return writeJSON(res)
		}
		if res.Cancelled {
			fmt.Fprintf(WrappedStdout, "cancelled %s\n", sessionWatchCancel)
		} else {
			fmt.Fprintf(WrappedStdout, "%s already cancelled\n", sessionWatchCancel)
		}
		return nil

	case sessionWatchRenew != "":
		leaseMs, err := parseWatchLeaseMs(sessionWatchLease)
		if err != nil {
			return err
		}
		res, err := wshclient.SessionWatchRenewCommand(RpcClient, wshrpc.SessionWatchRenewRequest{
			WatchId: sessionWatchRenew,
			LeaseMs: leaseMs,
		}, rpcOpts)
		if err != nil {
			return err
		}
		if sessionJSON {
			return writeJSON(res)
		}
		if res.Renewed {
			fmt.Fprintf(WrappedStdout, "renewed %s\n", sessionWatchRenew)
		} else {
			fmt.Fprintf(WrappedStdout, "%s not active (%s)\n", sessionWatchRenew, res.Reason)
		}
		return nil
	}

	// Default: subscribe.
	leaseMs, err := parseWatchLeaseMs(sessionWatchLease)
	if err != nil {
		return err
	}
	var events []string
	for _, raw := range strings.Split(sessionWatchEvents, ",") {
		kind := strings.TrimSpace(raw)
		if kind != "" {
			events = append(events, kind)
		}
	}
	owner := sessionBlockArg(sessionWatchOwner)
	if owner == "" {
		owner = "this"
	}
	res, err := wshclient.SessionWatchCommand(RpcClient, wshrpc.SessionWatchRequest{
		Events:        events,
		SessionIds:    sessionWatchSessions,
		OwnerBlockId:  owner,
		NotifyBlockId: sessionBlockArg(sessionWatchNotify),
		IncludeSelf:   sessionWatchIncludeSelf,
		LeaseMs:       leaseMs,
	}, rpcOpts)
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	fmt.Fprintf(WrappedStdout, "watchid\t%s\n", res.WatchId)
	fmt.Fprintf(WrappedStdout, "created\t%v\n", res.Created)
	fmt.Fprintf(WrappedStdout, "events\t%s\n", strings.Join(events, ","))
	fmt.Fprintf(WrappedStdout, "lease\t%s\n", sessionWatchLease)
	return nil
}

// resolveSessionAnnotateBody reads --body-file (a UTF-8 file, or '-' for
// stdin) into sessionAnnotateBody so the request builder treats it as the
// --body value. Windows note: see wshcmd-textinput.go — CJK in argv can arrive
// re-encoded, the file path keeps the bytes intact.
func resolveSessionAnnotateBody() error {
	if sessionAnnotateBodyFile == "" {
		return nil
	}
	if sessionAnnotateBody != "" {
		return fmt.Errorf("E_USAGE: --body and --body-file are mutually exclusive")
	}
	text, err := readTextPayloadFile(sessionAnnotateBodyFile)
	if err != nil {
		return err
	}
	sessionAnnotateBody = text
	return nil
}

func sessionAnnotateRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session annotate", rtnErr == nil) }()
	if !cmd.Flags().Changed("anchor") {
		return fmt.Errorf("E_USAGE: --anchor is required ('tail' or a message itemKey from 'wsh session turn')")
	}
	if err := resolveSessionAnnotateBody(); err != nil {
		return err
	}
	req := wshrpc.SessionAnnotateRequest{
		Identifier:   args[0],
		BlockId:      sessionBlockArg(sessionBlockId),
		Anchor:       sessionAnnotateAnchor,
		Kind:         sessionAnnotateKind,
		Title:        sessionAnnotateTitle,
		Body:         sessionAnnotateBody,
		Tags:         sessionAnnotateTags,
		Status:       sessionAnnotateStatus,
		Force:        sessionAnnotateForce,
		ExpectedHash: strings.TrimSpace(sessionAnnotateExpectedHash),
		DryRun:       sessionAnnotateDryRun,
		Yes:          sessionAnnotateYes && !sessionAnnotateDryRun,
		AIModel:      strings.TrimSpace(sessionAnnotateAIModel),
	}
	res, err := wshclient.SessionAnnotateCommand(RpcClient, req, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	action := "wrote"
	if res.DryRun {
		action = "would write"
	}
	fmt.Fprintf(WrappedStdout, "%s · %s [%s] · anchor %s (seq %d)\n", action, res.Row.Kind, res.Row.Status, res.Preview.AnchorKey, res.Preview.Seq)
	if res.Preview.AnchorPreview != "" {
		fmt.Fprintf(WrappedStdout, "anchor text: %s\n", res.Preview.AnchorPreview)
	}
	if res.DryRun {
		fmt.Fprintf(WrappedStdout, "dry-run: nothing was written; re-run with --yes --expected-hash <hash from 'session get'>\n")
	} else {
		if res.Created {
			fmt.Fprintf(WrappedStdout, "written: id=%d\n", res.Row.ID)
		} else {
			fmt.Fprintf(WrappedStdout, "written: id=%d (replaced id=%d)\n", res.Row.ID, res.Preview.ReplacedID)
		}
	}
	return nil
}

func sessionMarkRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() { sendActivity("session mark", rtnErr == nil) }()
	res, err := wshclient.SessionMarkCommand(RpcClient, wshrpc.SessionMarkRequest{
		Identifier: args[0],
		BlockId:    sessionBlockArg(sessionMarkBlock),
		Marked:     !sessionMarkUnmark,
	}, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	state := "unmarked"
	if res.Marked {
		state = "marked"
	}
	WriteStdout("%s\t%s\n", res.SessionKey, state)
	if res.Title != "" {
		WriteStdout("title\t%s\n", res.Title)
	}
	return nil
}

var (
	sessionEmojiValue        string
	sessionEmojiIfAbsent     bool
	sessionEmojiForce        bool
	sessionEmojiExpectedHash string
	sessionEmojiYes          bool
	sessionEmojiInjectedBy   string
	sessionEmojiCandidates   []string
	sessionEmojiTTLSeconds   int64
)

var sessionEmojiCmd = &cobra.Command{
	Use:   "emoji",
	Short: "Session emoji: read/write the backend emoji prop and manage external recommendations",
	Long: `Read and write the backend session emoji (ai_session_props prop_key='emoji')
and manage externally injected recommendations (design §8.2: 所有推荐来源都是
外部 agent，内部只展示).

  wsh session emoji get             <key|id|this>           # {emoji, source, updatedAt}
  wsh session emoji set             <key|id|this> --emoji X [--if-absent] [--force] [--expected-hash H] [--yes]
  wsh session emoji inject          <key|id|this> --injected-by hero:watchdog --candidate "🛡:reason" [--ttl-seconds 600]
  wsh session emoji recommendations <key|id|this>          # read injected payload
  wsh session emoji prefs           <key|id|this>           # preference buckets

Rules: a user-authored emoji is never overwritten by this channel (--force
overrides, humans only); --if-absent makes an existing slot an idempotent
no-op; empty candidates in inject clears the recommendation section.`,
}

var sessionEmojiGetCmd = &cobra.Command{
	Use:     "get <sessionKey|sessionId|this>",
	Short:   "Read the backend emoji prop of one session",
	Example: "wsh session emoji get this --json",
	Args:    cobra.ExactArgs(1),
	RunE:    sessionEmojiGetRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionEmojiSetCmd = &cobra.Command{
	Use:   "set <sessionKey|sessionId|this> --emoji <e>",
	Short: "Write the session emoji (agent channel, source=ai)",
	Long: `Write the session emoji through the agent channel (source=ai always).

  wsh session emoji set this --emoji 🐛 --if-absent --yes

A user-authored value is skipped (skipped: "emoji: user-authored value")
unless --force. --if-absent makes an existing slot an idempotent no-op
(skipped: "emoji: exists (--if-absent)") and doubles as the concurrency
precondition for a real write. Without --if-absent a real write requires
--expected-hash. Writes are dry-run unless --yes.`,
	Example: "wsh session emoji set this --emoji 🐛 --if-absent --yes",
	Args:    cobra.ExactArgs(1),
	RunE:    sessionEmojiSetRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionEmojiInjectCmd = &cobra.Command{
	Use:   "inject <sessionKey|sessionId|this>",
	Short: "Push live emoji recommendations from an external agent",
	Long: `Push an external agent's live recommendations for one session, replacing any
previous injection wholesale (design §8.2). Candidates are "emoji[:reason]"
strings; each is validated (one invalid rejects the whole injection) and the
list is capped at 8. Empty candidates clears the section (the picker then
hides it). --ttl-seconds expires the injection; omit for no expiry.`,
	Example: "wsh session emoji inject this --injected-by hero:watchdog --candidate '🛡:在修 wavesrv OOM' --candidate 🐛 --ttl-seconds 600",
	Args:    cobra.ExactArgs(1),
	RunE:    sessionEmojiInjectRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionEmojiRecommendationsCmd = &cobra.Command{
	Use:     "recommendations <sessionKey|sessionId|this>",
	Short:   "Read the injected recommendation payload of one session",
	Example: "wsh session emoji recommendations this --json",
	Args:    cobra.ExactArgs(1),
	RunE:    sessionEmojiRecommendationsRun,
	PreRunE: preRunSetupRpcClient,
}

var sessionEmojiPrefsCmd = &cobra.Command{
	Use:     "prefs <sessionKey|sessionId|this>",
	Short:   "Read the emoji preference buckets an external recommender can consult",
	Example: "wsh session emoji prefs this --json",
	Args:    cobra.ExactArgs(1),
	RunE:    sessionEmojiPrefsRun,
	PreRunE: preRunSetupRpcClient,
}

func init() {
	sessionEmojiCmd.AddCommand(sessionEmojiGetCmd, sessionEmojiSetCmd, sessionEmojiInjectCmd,
		sessionEmojiRecommendationsCmd, sessionEmojiPrefsCmd)

	sessionEmojiGetCmd.Flags().StringVar(&sessionBlockId, "block", "", "block id for 'this' resolution (defaults to WAVETERM_BLOCKID)")

	sessionEmojiSetCmd.Flags().StringVar(&sessionBlockId, "block", "", "block id for 'this' resolution (defaults to WAVETERM_BLOCKID)")
	sessionEmojiSetCmd.Flags().StringVar(&sessionEmojiValue, "emoji", "", "the single emoji grapheme to write (REQUIRED)")
	sessionEmojiSetCmd.Flags().BoolVar(&sessionEmojiIfAbsent, "if-absent", false, "skip when the slot already holds a value (idempotent; doubles as the precondition for --yes)")
	sessionEmojiSetCmd.Flags().BoolVar(&sessionEmojiForce, "force", false, "overwrite even a user-authored emoji (humans only)")
	sessionEmojiSetCmd.Flags().StringVar(&sessionEmojiExpectedHash, "expected-hash", "", "card hash from 'session emoji get'/'session get' (required for --yes without --if-absent)")
	sessionEmojiSetCmd.Flags().BoolVar(&sessionEmojiYes, "yes", false, "confirm the real write (otherwise dry-run)")

	sessionEmojiInjectCmd.Flags().StringVar(&sessionBlockId, "block", "", "block id for 'this' resolution (defaults to WAVETERM_BLOCKID)")
	sessionEmojiInjectCmd.Flags().StringVar(&sessionEmojiInjectedBy, "injected-by", "", "identify the recommending agent (REQUIRED, e.g. hero:watchdog)")
	sessionEmojiInjectCmd.Flags().StringSliceVar(&sessionEmojiCandidates, "candidate", nil, "emoji[:reason] to recommend; repeatable")
	sessionEmojiInjectCmd.Flags().Int64Var(&sessionEmojiTTLSeconds, "ttl-seconds", 0, "expire the injection after N seconds (0 = no expiry)")

	sessionEmojiRecommendationsCmd.Flags().StringVar(&sessionBlockId, "block", "", "block id for 'this' resolution (defaults to WAVETERM_BLOCKID)")
	sessionEmojiPrefsCmd.Flags().StringVar(&sessionBlockId, "block", "", "block id for 'this' resolution (defaults to WAVETERM_BLOCKID)")
}

// sessionEmojiRenderError surfaces the stable control-surface codes. In --json
// mode the error is also printed as a structured object on stdout; the process
// still exits non-zero (the returned error) so agents can branch on either.
func sessionEmojiRenderError(err error) error {
	if err == nil {
		return nil
	}
	if sessionJSON {
		code, message := splitEmojiError(err.Error())
		_ = writeJSON(map[string]any{"error": map[string]any{"code": code, "message": message}})
	}
	return err
}

func splitEmojiError(message string) (string, string) {
	message = strings.TrimSpace(message)
	if strings.HasPrefix(message, "E_") {
		if idx := strings.Index(message, ": "); idx > 0 {
			return message[:idx], strings.TrimSpace(message[idx+2:])
		}
	}
	return "", message
}

func sessionEmojiGetRun(cmd *cobra.Command, args []string) error {
	result, err := wshclient.SessionEmojiGetCommand(RpcClient, wshrpc.SessionEmojiGetRequest{
		Identifier: args[0],
		BlockId:    sessionBlockArg(sessionBlockId),
	}, sessionRpcOpts())
	if err != nil {
		return sessionEmojiRenderError(err)
	}
	if sessionJSON {
		return writeJSON(result)
	}
	emoji := result.Emoji
	if emoji == "" {
		emoji = "-"
	}
	fmt.Fprintf(WrappedStdout, "id:      %s\n", orDash(result.ID))
	fmt.Fprintf(WrappedStdout, "key:     %s\n", orDash(result.SessionKey))
	fmt.Fprintf(WrappedStdout, "emoji:   %s\n", emoji)
	fmt.Fprintf(WrappedStdout, "source:  %s\n", orDash(result.Source))
	if result.UpdatedAt > 0 {
		fmt.Fprintf(WrappedStdout, "updated: %s\n", time.UnixMilli(result.UpdatedAt).Format(time.RFC3339))
	}
	return nil
}

func sessionEmojiSetRun(cmd *cobra.Command, args []string) error {
	if strings.TrimSpace(sessionEmojiValue) == "" {
		return fmt.Errorf("--emoji is required")
	}
	result, err := wshclient.SessionEmojiSetCommand(RpcClient, wshrpc.SessionEmojiSetRequest{
		Identifier:   args[0],
		BlockId:      sessionBlockArg(sessionBlockId),
		Emoji:        sessionEmojiValue,
		IfAbsent:     sessionEmojiIfAbsent,
		Force:        sessionEmojiForce,
		ExpectedHash: sessionEmojiExpectedHash,
		DryRun:       !sessionEmojiYes,
		Yes:          sessionEmojiYes,
	}, sessionRpcOpts())
	if err != nil {
		return sessionEmojiRenderError(err)
	}
	if sessionJSON {
		return writeJSON(result)
	}
	if result.DryRun {
		fmt.Fprintf(WrappedStdout, "dry-run: changed=%v", result.Changed)
		if len(result.Skipped) > 0 {
			fmt.Fprintf(WrappedStdout, " skipped=[%s]", strings.Join(result.Skipped, ", "))
		}
		fmt.Fprintf(WrappedStdout, "\n(re-run with --yes to write)\n")
		return nil
	}
	if result.Changed {
		fmt.Fprintf(WrappedStdout, "written: emoji = %s (source=ai)\n", sessionEmojiValue)
	} else {
		fmt.Fprintf(WrappedStdout, "skipped: %s\n", strings.Join(result.Skipped, ", "))
	}
	return nil
}

func sessionEmojiInjectRun(cmd *cobra.Command, args []string) error {
	if strings.TrimSpace(sessionEmojiInjectedBy) == "" {
		return fmt.Errorf("--injected-by is required")
	}
	candidates := make([]wshrpc.SessionEmojiRecommendation, 0, len(sessionEmojiCandidates))
	for _, raw := range sessionEmojiCandidates {
		emojiPart := raw
		reasonPart := ""
		if idx := strings.Index(raw, ":"); idx > 0 {
			emojiPart, reasonPart = raw[:idx], raw[idx+1:]
		}
		candidates = append(candidates, wshrpc.SessionEmojiRecommendation{Emoji: emojiPart, Reason: reasonPart})
	}
	result, err := wshclient.SessionEmojiInjectCommand(RpcClient, wshrpc.SessionEmojiInjectRequest{
		Identifier: args[0],
		BlockId:    sessionBlockArg(sessionBlockId),
		InjectedBy: sessionEmojiInjectedBy,
		Candidates: candidates,
		TTLSeconds: sessionEmojiTTLSeconds,
	}, sessionRpcOpts())
	if err != nil {
		return sessionEmojiRenderError(err)
	}
	if sessionJSON {
		return writeJSON(result)
	}
	if len(candidates) == 0 {
		fmt.Fprintf(WrappedStdout, "cleared: recommendations for %s\n", orDash(result.SessionKey))
	} else {
		fmt.Fprintf(WrappedStdout, "injected: %d candidate(s) for %s (by %s)\n", result.Candidates, orDash(result.SessionKey), sessionEmojiInjectedBy)
		if len(candidates) > result.Candidates {
			fmt.Fprintf(WrappedStdout, "note: %d candidate(s) dropped (invalid or over the cap)\n", len(candidates)-result.Candidates)
		}
	}
	return nil
}

func sessionEmojiRecommendationsRun(cmd *cobra.Command, args []string) error {
	result, err := wshclient.SessionEmojiRecommendationsCommand(RpcClient, wshrpc.SessionEmojiRecommendationsRequest{
		Identifier: args[0],
		BlockId:    sessionBlockArg(sessionBlockId),
	}, sessionRpcOpts())
	if err != nil {
		return sessionEmojiRenderError(err)
	}
	if sessionJSON {
		return writeJSON(result)
	}
	if !result.Found || len(result.Candidates) == 0 {
		fmt.Fprintln(WrappedStdout, "no recommendations (inject first, or the payload expired)")
		return nil
	}
	fmt.Fprintf(WrappedStdout, "session:  %s\n", orDash(result.SessionKey))
	fmt.Fprintf(WrappedStdout, "injected: %s (%s)\n", orDash(result.InjectedBy), time.UnixMilli(result.InjectedAt).Format(time.RFC3339))
	if result.ExpiresAt > 0 {
		fmt.Fprintf(WrappedStdout, "expires:  %s\n", time.UnixMilli(result.ExpiresAt).Format(time.RFC3339))
	}
	for idx, candidate := range result.Candidates {
		if candidate.Reason != "" {
			fmt.Fprintf(WrappedStdout, "%d. %-2s %s\n", idx+1, candidate.Emoji, candidate.Reason)
		} else {
			fmt.Fprintf(WrappedStdout, "%d. %s\n", idx+1, candidate.Emoji)
		}
	}
	return nil
}

func sessionEmojiPrefsRun(cmd *cobra.Command, args []string) error {
	result, err := wshclient.SessionEmojiPrefsCommand(RpcClient, wshrpc.SessionEmojiPrefsRequest{
		Identifier: args[0],
		BlockId:    sessionBlockArg(sessionBlockId),
	}, sessionRpcOpts())
	if err != nil {
		return sessionEmojiRenderError(err)
	}
	if sessionJSON {
		return writeJSON(result)
	}
	fmt.Fprintf(WrappedStdout, "session:    %s\n", orDash(result.SessionKey))
	fmt.Fprintf(WrappedStdout, "prefVersion:%d\n", result.PrefVersion)
	dumpPrefs := func(label string, values map[string]int) {
		if len(values) == 0 {
			fmt.Fprintf(WrappedStdout, "%s: (none)\n", label)
			return
		}
		parts := make([]string, 0, len(values))
		for emoji, count := range values {
			parts = append(parts, fmt.Sprintf("%s=%d", emoji, count))
		}
		fmt.Fprintf(WrappedStdout, "%s: %s\n", label, strings.Join(parts, ", "))
	}
	dumpPrefs("project", result.Project)
	dumpPrefs("persona", result.Persona)
	dumpPrefs("global", result.Global)
	return nil
}

func sessionTailRun(cmd *cobra.Command, args []string) error {
	res, err := wshclient.SessionTailCommand(RpcClient, wshrpc.SessionTailRequest{
		Identifier: strings.TrimSpace(args[0]),
		Limit:      sessionTailLimit,
		MaxBytes:   sessionTailBytes,
	}, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	fmt.Fprintf(WrappedStdout, "session: %s (%d bytes, scanned %d bytes)\n", orDash(res.SessionKey), res.FileBytes, res.ScannedBytes)
	for _, r := range res.Rows {
		if r.At != "" {
			fmt.Fprintf(WrappedStdout, "[%s] %s: %s\n", r.At, r.Role, r.Text)
		} else {
			fmt.Fprintf(WrappedStdout, "%s: %s\n", r.Role, r.Text)
		}
	}
	return nil
}

// buildSessionDAGCreateRequest validates the create flags (defaults:
// wait-outcome=done, then-action=hero-dispatch, on-failure=hub-enqueue).
func buildSessionDAGCreateRequest() (wshrpc.SessionDAGCreateRequest, error) {
	id := strings.TrimSpace(sessionDAGCancelID)
	waitSession := strings.TrimSpace(sessionDAGWaitSession)
	if id == "" || waitSession == "" {
		return wshrpc.SessionDAGCreateRequest{}, fmt.Errorf("--id and --wait-session are required")
	}
	req := wshrpc.SessionDAGCreateRequest{
		Id:              id,
		WaitSessionId:   waitSession,
		WaitOutcome:     strings.TrimSpace(sessionDAGWaitOutcome),
		ThenAction:      strings.TrimSpace(sessionDAGThenAction),
		TargetHeroId:    strings.TrimSpace(sessionDAGTargetHero),
		PromptText:      sessionDAGPrompt,
		OnFailureAction: strings.TrimSpace(sessionDAGOnFailure),
	}
	if req.WaitOutcome == "" {
		req.WaitOutcome = "done"
	}
	if req.ThenAction == "" {
		req.ThenAction = "hero-dispatch"
	}
	if req.ThenAction == "hero-dispatch" && req.TargetHeroId == "" {
		return wshrpc.SessionDAGCreateRequest{}, fmt.Errorf("--target-hero is required when --then-action is hero-dispatch")
	}
	return req, nil
}

func sessionDAGCreateRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("session dag create", rtnErr == nil)
	}()
	req, err := buildSessionDAGCreateRequest()
	if err != nil {
		return err
	}
	res, err := wshclient.SessionDAGCreateCommand(RpcClient, req, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	fmt.Fprintf(WrappedStdout, "rule\t%s\n", res.Id)
	fmt.Fprintf(WrappedStdout, "wait\t%s\t%s\n", res.WaitSessionId, res.WaitOutcome)
	fmt.Fprintf(WrappedStdout, "then\t%s\t%s\n", res.ThenAction, res.TargetHeroId)
	fmt.Fprintf(WrappedStdout, "status\t%s\n", res.Status)
	return nil
}

func sessionDAGListRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("session dag list", rtnErr == nil)
	}()
	res, err := wshclient.SessionDAGListCommand(RpcClient, wshrpc.SessionDAGListRequest{
		WaitSessionId: strings.TrimSpace(sessionDAGFilterSession),
	}, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	if len(res.Rules) == 0 {
		fmt.Fprintln(WrappedStdout, "no dag rules")
		return nil
	}
	w := tabwriter.NewWriter(WrappedStdout, 0, 2, 2, ' ', 0)
	for _, r := range res.Rules {
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%s\t%s\n", r.Id, r.WaitSessionId, r.WaitOutcome, r.ThenAction, r.TargetHeroId, r.Status)
	}
	return w.Flush()
}

func sessionDAGCancelRun(cmd *cobra.Command, args []string) (rtnErr error) {
	defer func() {
		sendActivity("session dag cancel", rtnErr == nil)
	}()
	id := strings.TrimSpace(sessionDAGCancelID)
	if id == "" {
		return fmt.Errorf("--id is required")
	}
	res, err := wshclient.SessionDAGCancelCommand(RpcClient, wshrpc.SessionDAGCancelRequest{Id: id}, sessionRpcOpts())
	if err != nil {
		return err
	}
	if sessionJSON {
		return writeJSON(res)
	}
	fmt.Fprintf(WrappedStdout, "cancelled\t%s\t%s\n", res.Id, res.Status)
	return nil
}
