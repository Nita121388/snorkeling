// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

const (
	SourceCodex  = "codex"
	SourceClaude = "claude"
)

const (
	RoleUser      = "user"
	RoleAssistant = "assistant"
	RoleTool      = "tool"
	RoleSystem    = "system"
	RoleUnknown   = "unknown"
)

// Title source: who authored a session title. The precedence is
// user > ai > first_user_message > source_title > project > id, and "user" is
// never overwritten by an automatic or agent channel
// (.trellis/spec/snorkeling-docs/backend/aisessions-title-contract.md).
const (
	TitleSourceUser = "user"
	TitleSourceAI   = "ai"
)

// Property source: who wrote the value. The UI renders AI-sourced values with a
// distinct marker and the AI worker must not overwrite a user value unless forced.
const (
	PropertySourceUser   = "user"
	PropertySourceAI     = "ai"
	PropertySourceSystem = "system"
)

// PropertyCell is one value of one custom property on a session. Built-in
// properties (note / tags / starred / title_source / dates) are NOT stored here:
// they stay in their dedicated columns and are virtually mapped by the frontend.
//
// Type is carried alongside the value so a property added by the user or the AI
// is self-describing without a separate per-session schema table.
type PropertyCell struct {
	Value     any    `json:"value,omitempty"`
	Type      string `json:"type,omitempty"`
	Source    string `json:"source,omitempty"`
	UpdatedAt int64  `json:"updatedAt,omitempty"`
	// Name is the user-visible label (rename). Empty falls back to the key.
	Name string `json:"name,omitempty"`
	// Order controls custom-property display order (ascending). 0 means unset.
	Order int `json:"order,omitempty"`
}

type SessionSummary struct {
	Key    string `json:"key"`
	ID     string `json:"id"`
	Source string `json:"source"`
	// Origin tags which scan root surfaced this row in a merged ("All machines")
	// view. Empty for rows loaded from a single origin, so the frontend can fall
	// back to its selected origin for routing detail/stat calls.
	Origin      string `json:"origin,omitempty"`
	Title       string `json:"title,omitempty"`
	TitleSource string `json:"titleSource,omitempty"`
	// 后台 AI 标题自动生成的幂等标记（不暴露给前端）。
	// AITitleAttemptedAt > 0 表示已经尝试过（无论成功失败），不再自动重试。
	AITitleAttemptedAt         int64    `json:"-"`
	AITitleAttemptMessageCount int      `json:"-"`
	ProjectPath                string   `json:"projectPath,omitempty"`
	CreatedAt                  int64    `json:"createdAt,omitempty"`
	UpdatedAt                  int64    `json:"updatedAt,omitempty"`
	MessageCount               int      `json:"messageCount,omitempty"`
	FilePath                   string   `json:"filePath,omitempty"`
	VendorID                   string   `json:"vendorid,omitempty"`
	ConfigDir                  string   `json:"configdir,omitempty"`
	Snippet                    string   `json:"snippet,omitempty"`
	Marked                     bool     `json:"marked,omitempty"`
	Note                       string   `json:"note,omitempty"`
	Tags                       []string `json:"tags,omitempty"`
	Missing                    bool     `json:"missing,omitempty"`
	Live                       bool     `json:"live,omitempty"`
	// ParentKey is the session key of the conversation that spawned this one (pi
	// subagent runs and forks). Empty means the row is a top-level session.
	ParentKey string `json:"parentKey,omitempty"`
	// Kind is SessionKindSession / SessionKindSubagent / SessionKindFork. Empty
	// is treated as a top-level session (rows indexed by older binaries).
	Kind string `json:"kind,omitempty"`
	// RunState is the external (declarative provider) run state observed in the
	// source db's status column, normalized by the provider: "running" or empty.
	// It is a derived display field that follows the summary lifecycle; block-
	// scoped agent status (AgentStatusStore) is a separate channel and stays
	// authoritative for in-block sessions.
	RunState string `json:"runState,omitempty"`
	// Attached is empty when the row itself matched the list filter. "parent"
	// means it was pulled in because a matching child needs its parent to hang
	// under; "child" means it was pulled in because a matching parent needs its
	// subagent runs shown. Request-scoped derived field: never persisted.
	Attached string `json:"attached,omitempty"`
	MTime    int64  `json:"-"`
	Size     int64  `json:"size,omitempty"`
	// Props holds user/AI-defined custom properties for this session. It is an
	// additive layer: legacy fields above remain authoritative for the built-in
	// properties, so old clients and old data keep working without migration.
	Props map[string]PropertyCell `json:"props,omitempty"`
}

type Message struct {
	Seq int `json:"seq"`
	// EntryID is the provider entry id this message came from (pi JSONL entry id).
	// Stable across re-reads of the same file, so it survives a detail refresh.
	EntryID string `json:"entryId,omitempty"`
	// ItemKey identifies one display message of one entry ("<entryId>:m0" for the
	// entry's own text, "<entryId>:t0" for its first tool anchor). One pi entry can
	// split into several messages, so positional Seq is not a safe identity:
	// deltas and UI anchors must use ItemKey.
	ItemKey   string `json:"itemKey,omitempty"`
	Role      string `json:"role"`
	Text      string `json:"text"`
	Model     string `json:"model,omitempty"`
	Timestamp int64  `json:"timestamp,omitempty"`
	ToolName  string `json:"toolName,omitempty"`
	Thinking  string `json:"thinking,omitempty"`
	CharCount int    `json:"charCount"`
}

type ToolCall struct {
	Seq int `json:"seq"`
	// EntryID / ItemKey mirror the anchoring Message: the tool call that pairs with
	// message ItemKey "<entryId>:t0" carries ItemKey "<entryId>:t0" itself.
	EntryID  string `json:"entryId,omitempty"`
	ItemKey  string `json:"itemKey,omitempty"`
	Name     string `json:"name"`
	Summary  string `json:"summary,omitempty"`
	Output   string `json:"output,omitempty"`
	ExitCode int    `json:"exitCode,omitempty"`
}

type SessionDetail struct {
	Summary   SessionSummary       `json:"summary"`
	Messages  []Message            `json:"messages"`
	ToolCalls []ToolCall           `json:"toolCalls,omitempty"`
	Cursor    SessionMessageCursor `json:"cursor,omitempty"`
	// HasMore is set by a LoadAll detail frame when the session has messages past
	// NextMessageOffset; callers continue with DetailDelta + MessageOffset until it
	// is false. Left unset (false) by the legacy Detail path.
	HasMore bool `json:"hasMore,omitempty"`
	// NextMessageOffset is the message index to resume a LoadAll stream from.
	NextMessageOffset int `json:"nextMessageOffset,omitempty"`
	// TranscriptSource reports where the message list was served from when it
	// matters to the UI: "local-mirror" means the body came from the
	// snorkeling-owned chat transcript mirror (agents with opaque stores, e.g.
	// antigravity), not the agent's own database.
	TranscriptSource string `json:"transcriptSource,omitempty"`
}

type SessionTagSummary struct {
	Tag   string `json:"tag"`
	Count int    `json:"count"`
}

// ScanListResult is one page of sessions plus the state of the background
// summary scan that fills the index. Scanning=true means the list may still
// gain rows; Scanned/Total drive the progress indicator.
type ScanListResult struct {
	Sessions     []SessionSummary
	ProjectPaths []ProjectPathSummary
	Scanning     bool
	Scanned      int
	Total        int
	// AttachTruncated reports that hierarchy context rows were capped, so the
	// UI can say "some sub-sessions were not shown".
	AttachTruncated bool
}

// ScanStatusEvent is published as a wps event so the GUI can move its progress
// indicator and refetch the list when a background scan finishes.
type ScanStatusEvent struct {
	Connection string `json:"connection,omitempty"`
	Scanned    int    `json:"scanned"`
	Total      int    `json:"total"`
	Running    bool   `json:"running"`
	Done       bool   `json:"done"`
	Partial    bool   `json:"partial,omitempty"`
}

// TitleUpdatedEvent is published as a wps event when the background auto-title
// worker finishes writing an AI title for a session. The GUI uses it to refresh
// the affected row / tab title without polling. Metadata generations reuse the
// same event: the summary carries note/tags, which the GUI merges when defined.
type TitleUpdatedEvent struct {
	Connection string         `json:"connection,omitempty"`
	Summary    SessionSummary `json:"summary"`
}

// GenerationStatusEvent is published as a wps event on every background
// generation state transition (queued / running / done / failed). Manual jobs
// report attempt/maxAttempts so the GUI can show retry progress; automatic jobs
// always report maxAttempts=1.
type GenerationStatusEvent struct {
	Key         string `json:"key"`
	Kind        string `json:"kind"` // title | metadata | both
	Connection  string `json:"connection,omitempty"`
	State       string `json:"state"` // queued | running | done | failed
	Attempt     int    `json:"attempt"`
	MaxAttempts int    `json:"maxAttempts"`
	Error       string `json:"error,omitempty"`
	UpdatedAt   int64  `json:"updatedAt"`
}

// SessionsChangedEvent is published as a wps event when the local session-file
// watcher detects new or changed session files. It is a trigger signal only:
// the GUI answers it with its normal List RPC (filters / sort / attach context
// stay in one place on the backend), so the payload carries no rows.
type SessionsChangedEvent struct {
	Connection string `json:"connection,omitempty"`
	Changed    int    `json:"changed,omitempty"` // changed/new session files this tick
	At         int64  `json:"at,omitempty"`      // unix ms
}

type SessionFile struct {
	Source      string
	Path        string
	MTime       int64
	Size        int64
	ContentHash string
	// ParentPath is the session file this one belongs to (pi subagent/fork
	// layout). Empty means a top-level session file.
	ParentPath string
	// Kind mirrors SessionKind*; empty is treated as SessionKindSession.
	Kind string
}

type Provider interface {
	Source() string
	List(ctx context.Context) ([]SessionSummary, error)
	LoadMessages(ctx context.Context, filePath string) ([]Message, error)
}

// ModelState is the current model of a persisted AI session: the model that
// is in effect NOW on the active branch (e.g. after a /model switch that has
// not produced a new reply yet), plus the session-level model supplier
// ("who provides this model", e.g. a cc-switch vendor), NOT the session source
// ("pi"/"codex").
type ModelState struct {
	Provider string
	Model    string
}

// ModelStateProvider is the optional provider capability that answers a
// session's current model from a bounded tail read of the session file,
// without loading the full message list. Providers that do not implement it
// simply report ok=false and the caller falls back to the legacy last-message
// path.
type ModelStateProvider interface {
	CurrentModelState(ctx context.Context, filePath string) (ModelState, bool)
}

// CurrentModelState resolves the session by identifier and asks its provider
// (matched by summary.Source) for the current model state. ok=false when the
// session cannot be resolved, the provider has no model-state capability, or
// the bounded tail read cannot establish a model — the caller must then fall
// back to the legacy last-assistant-message path.
func (m *Manager) CurrentModelState(ctx context.Context, identifier string) (ModelState, bool) {
	summary, err := m.Summary(ctx, identifier, false)
	if err != nil {
		return ModelState{}, false
	}
	provider := providerBySource(m.Providers, summary.Source)
	if provider == nil {
		return ModelState{}, false
	}
	stateProvider, ok := provider.(ModelStateProvider)
	if !ok {
		return ModelState{}, false
	}
	return stateProvider.CurrentModelState(ctx, summary.FilePath)
}

// Bounded model-state tail-read budget (design.md §3.2 / §5):
// at most 1 MiB and 2000 complete lines; the window starts after the last
// newline boundary when it begins mid-line, so the first partial line is
// discarded instead of being parsed as garbage.
const (
	maxModelStateScanBytes int64 = 1 << 20
	maxModelStateScanLines       = 2000
)

// readModelStateTailLines returns the complete, non-empty lines from the last
// maxBytes of filePath (bounded to maxLines reads). A window that starts in the
// middle of a line skips the remainder of that partial line. ctx cancellation
// aborts the read; callers wrap it with their own deadline.
func readModelStateTailLines(ctx context.Context, filePath string, maxBytes int64, maxLines int) ([]string, error) {
	file, err := os.Open(filePath)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return nil, err
	}
	start := info.Size() - maxBytes
	if start < 0 {
		start = 0
	}
	if _, err := file.Seek(start, io.SeekStart); err != nil {
		return nil, err
	}
	reader := bufio.NewReaderSize(file, 64*1024)
	if start > 0 {
		// Discard the window's first partial line: it begins mid-entry and must
		// never be parsed. ReadBytes (not a token-limited Scanner) so an
		// oversized base64 image line cannot abort the scan with ErrTooLong.
		if _, err := reader.ReadBytes('\n'); err != nil && err != io.EOF {
			return nil, err
		}
	}
	lines := make([]string, 0, 64)
	for read := 0; read < maxLines; read++ {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		raw, err := reader.ReadBytes('\n')
		if len(raw) > 0 {
			if trimmed := strings.TrimSpace(string(raw)); trimmed != "" {
				lines = append(lines, trimmed)
			}
		}
		if err != nil {
			if err == io.EOF {
				break
			}
			return nil, err
		}
	}
	return lines, nil
}

// parseModelStateLine decodes one JSONL line into a map, or nil for blank or
// malformed lines.
func parseModelStateLine(line string) map[string]any {
	var value map[string]any
	if err := json.Unmarshal([]byte(line), &value); err != nil {
		return nil
	}
	return value
}


type SummaryFileProvider interface {
	ListFiles(ctx context.Context) ([]SessionFile, error)
	ParseSummary(ctx context.Context, file SessionFile) (SessionSummary, bool)
}

type ToolCallProvider interface {
	LoadToolCalls(ctx context.Context, filePath string) ([]ToolCall, error)
}

type MessageDeltaProvider interface {
	LoadMessageDelta(ctx context.Context, filePath string, cursor SessionMessageCursor, maxBytes int64) (MessageDelta, error)
}

type LoadOptions struct {
	Refresh      bool
	IncludeTools bool
	// LoadAll streams the whole session in frames: the first frame carries the
	// EARLIEST messages plus HasMore/NextMessageOffset, and the caller keeps
	// appending via LoadDeltaOptions.MessageOffset until HasMore is false.
	LoadAll bool
}

type LoadDeltaOptions struct {
	Summary   SessionSummary
	Cursor    SessionMessageCursor
	BaseCount int
	MaxBytes  int64
	// LoadAll switches DetailDelta from byte-cursor mode to LoadAll continuation
	// mode: the canonical message list is sliced from MessageOffset (inclusive)
	// instead of reading the file at Cursor.ByteOffset. Legacy callers leave it
	// false and keep the byte-cursor behavior untouched.
	LoadAll       bool
	MessageOffset int
	IncludeTools  bool
}

type SessionMessageCursor struct {
	ByteOffset int64 `json:"byteOffset,omitempty"`
	FileSize   int64 `json:"fileSize,omitempty"`
	MTime      int64 `json:"mtime,omitempty"`
	LastSeq    int   `json:"lastSeq,omitempty"`
}

type MessageDelta struct {
	Summary       SessionSummary       `json:"summary"`
	Messages      []Message            `json:"messages"`
	ToolCalls     []ToolCall           `json:"toolCalls,omitempty"`
	Cursor        SessionMessageCursor `json:"cursor"`
	HasMore       bool                 `json:"hasMore,omitempty"`
	ResetRequired bool                 `json:"resetRequired,omitempty"`
	// NextMessageOffset is the resume index for a LoadAll stream (see SessionDetail).
	NextMessageOffset int `json:"nextMessageOffset,omitempty"`
	// TranscriptSource mirrors SessionDetail.TranscriptSource for delta frames.
	TranscriptSource string `json:"transcriptSource,omitempty"`
}

type ListOptions struct {
	Source string
	// Project is the legacy single-prefix include filter. Projects supersedes it
	// when non-empty (see effectiveProjects).
	Project string
	// Projects is the include-side multi-select path filter: a union of
	// component-boundary prefixes. Empty means "no include constraint". The
	// Other bucket is expressed with the ProjectFilterOther sentinel.
	Projects        []string
	ExcludeProjects []string
	Since           int64
	Before          int64
	Limit           int
	Marked          string
	TagFilters      []string
	ExcludeTags     []string
	TagPresence     string
	Refresh         bool
	// AttachMode controls hierarchy context rows added after Limit is applied:
	// "" / "off" (default), "parent", "children", or "both".
	AttachMode string
	// AttachMaxRows caps how many context rows are added (0 = default 500).
	AttachMaxRows int
	// SortField selects the primary key used BEFORE Limit is applied. "" / "time"
	// (default) = updatedAt desc; "created" = createdAt with SortDesc deciding the
	// direction. Message/subagent counts are frontend-only sort keys: the backend
	// has no cheap source for them, so those fall back to the default ordering.
	SortField string
	// SortDesc is the direction for SortField (false = ascending).
	SortDesc bool
}

type SearchOptions struct {
	Query           string
	Source          string
	Project         string
	Projects        []string
	ExcludeProjects []string
	Limit           int
	TagFilters      []string
	ExcludeTags     []string
	TagPresence     string
	Refresh         bool
	AttachMode      string
	AttachMaxRows   int
	SortField       string
	SortDesc        bool
}

func StableKey(source string, id string, filePath string) string {
	return source + ":" + id + ":" + filePath
}

func (s SessionSummary) DisplayTitle() string {
	if strings.TrimSpace(s.Title) != "" {
		return s.Title
	}
	if strings.TrimSpace(s.ProjectPath) != "" {
		return filepath.Base(strings.TrimRight(s.ProjectPath, `/\`))
	}
	if len(s.ID) > 8 {
		return s.ID[:8]
	}
	return s.ID
}

func (s SessionSummary) Validate() error {
	if s.Source == "" {
		return fmt.Errorf("session source is required")
	}
	if s.ID == "" {
		return fmt.Errorf("session id is required")
	}
	if s.FilePath == "" {
		return fmt.Errorf("session file path is required")
	}
	return nil
}

// ── Session annotations (schema v4) ──
//
// Annotations are node-level notes anchored to a Message.ItemKey. They live only
// in Snorkeling's SQLite index; provider session files are never modified.

// Annotation kind values.
const (
	AnnotationKindNote      = "note"
	AnnotationKindMilestone = "milestone"
	AnnotationKindDecision  = "decision"
	AnnotationKindQuestion  = "question"
)

// Annotation status values.
const (
	AnnotationStatusDraft    = "draft"
	AnnotationStatusAccepted = "accepted"
)

// Annotation source values.
const (
	AnnotationSourceUser = "user"
	AnnotationSourceAI   = "ai"
)

// AnnotationView is the front-end shape of one annotation.
type AnnotationView struct {
	ID            int64    `json:"id"`
	SessionKey    string   `json:"sessionKey"`
	AnchorKey     string   `json:"anchorKey"`
	Seq           int      `json:"seq"`
	Kind          string   `json:"kind"`
	Title         string   `json:"title"`
	Body          string   `json:"body"`
	Tags          []string `json:"tags"`
	Status        string   `json:"status"`
	Source        string   `json:"source"`
	UserEdited    bool     `json:"userEdited"`
	AIModel       string   `json:"aiModel,omitempty"`
	AnchorPreview string   `json:"anchorPreview,omitempty"`
	// NodeText 是用户手改的「节点原文」副本；空串表示没覆盖，前端回落到活节点文本。
	NodeText  string `json:"nodeText,omitempty"`
	Orphaned  bool   `json:"orphaned,omitempty"`
	CreatedAt int64  `json:"createdAt"`
	UpdatedAt int64  `json:"updatedAt"`
}

// AnnotatedSession is one row of the cross-session annotation list.
type AnnotatedSession struct {
	Key              string `json:"key"`
	Title            string `json:"title"`
	Source           string `json:"source"`
	ProjectPath      string `json:"projectPath"`
	UpdatedAt        int64  `json:"updatedAt"`
	AnnotationCount  int    `json:"annotationCount"`
	LastAnnotationAt int64  `json:"lastAnnotationAt"`
}

// AnnotationAnchor identifies one message/tool node a session exposes to the
// annotation layer. Hash is the FNV-1a of the node text and is used to detect
// drift when ItemKey no longer matches.
type AnnotationAnchor struct {
	AnchorKey string `json:"anchorKey"`
	Seq       int    `json:"seq"`
	Role      string `json:"role"`
	Hash      string `json:"hash"`
}

// AnnotationCursor is the composite pagination cursor for annotation
// listing. Annotations sort by (seq ASC, id ASC); a cursor returns the
// entries strictly earlier than (BeforeSeq, BeforeID) in that order. A
// nil/zero-value cursor means "latest page" (from the newest end).
type AnnotationCursor struct {
	BeforeSeq int   `json:"beforeSeq"`
	BeforeID  int64 `json:"beforeId"`
}

// Annotation page-size limits (design doc aisessions-annotation-timeline-v2 §3.3).
const (
	AnnotationPageDefaultLimit = 100
	AnnotationPageMinLimit     = 20
	AnnotationPageMaxLimit     = 500
)
