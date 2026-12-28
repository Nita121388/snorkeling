// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

type Manager struct {
	Providers  []Provider
	IndexPath  string
	MetaPath   string
	SQLitePath string
	// OnScanProgress, when set, receives progress ticks from full summary
	// scans. The service layer uses it to publish a UI event; pkg/aisessions
	// itself stays free of wps dependencies.
	OnScanProgress func(ScanProgress)
	// OnTitleUpdated, when set, is called after the background auto-title worker
	// writes an AI title. The service layer uses it to publish a UI event so the
	// list/tab can refresh without polling.
	OnTitleUpdated func(SessionSummary)
	// OnGenerationStatus, when set, receives background generation state changes
	// (queued / running / done / failed) so the GUI can render progress without
	// polling the worker.
	OnGenerationStatus func(GenerationStatusEvent)
	// titleQueue drives background AI title generation; nil until started.
	titleQueue *autoTitleQueue
}

type ManagerOptions struct {
	Providers          []Provider
	IndexPath          string
	MetaPath           string
	SQLitePath         string
	OnScanProgress     func(ScanProgress)
	OnTitleUpdated     func(SessionSummary)
	OnGenerationStatus func(GenerationStatusEvent)
}

const (
	defaultMaxMessageIndexBytesForLoad int64 = 64 * 1024 * 1024
	backgroundSummaryRefreshTimeout          = 2 * time.Minute
)

var maxMessageIndexBytesForLoad = defaultMaxMessageIndexBytesForLoad
var summaryRefreshes summaryRefreshTracker

type summaryRefreshTracker struct {
	lock     sync.Mutex
	inflight map[string]bool
}

func debugEnabled() bool {
	value := strings.TrimSpace(os.Getenv("WAVETERM_AI_SESSIONS_DEBUG"))
	return value != "" && value != "0" && strings.ToLower(value) != "false"
}

func debugf(format string, args ...any) {
	if !debugEnabled() {
		return
	}
	log.Printf("[aisessions-debug] "+format, args...)
}

func NewManager(indexPath string, providers []Provider) *Manager {
	return NewManagerWithOptions(ManagerOptions{
		Providers: providers,
		IndexPath: indexPath,
	})
}

func NewManagerWithOptions(opts ManagerOptions) *Manager {
	providers := opts.Providers
	if len(opts.Providers) == 0 {
		providers = DefaultProviders()
	}
	indexPath := opts.IndexPath
	if opts.IndexPath == "" {
		indexPath = DefaultIndexPath()
	}
	metaPath := opts.MetaPath
	if opts.MetaPath == "" {
		metaPath = DefaultMetaPath()
	}
	sqlitePath := opts.SQLitePath
	if sqlitePath == "" {
		if opts.IndexPath != "" {
			sqlitePath = filepath.Join(filepath.Dir(indexPath), filepath.Base(DefaultSQLiteIndexPath()))
		} else {
			sqlitePath = DefaultSQLiteIndexPath()
		}
	}
	return &Manager{
		Providers:          providers,
		IndexPath:          indexPath,
		MetaPath:           metaPath,
		SQLitePath:         sqlitePath,
		OnScanProgress:     opts.OnScanProgress,
		OnTitleUpdated:     opts.OnTitleUpdated,
		OnGenerationStatus: opts.OnGenerationStatus,
	}
}

func (m *Manager) openIndex() (*Index, error) {
	return OpenIndex(m.IndexPath)
}

func sqliteIndexEnabled() bool {
	value := strings.TrimSpace(os.Getenv("WAVETERM_AI_SESSIONS_SQLITE"))
	return value == "" || (value != "0" && strings.ToLower(value) != "false")
}

func metaDualWriteEnabled() bool {
	value := strings.TrimSpace(os.Getenv("WAVETERM_AI_SESSIONS_META_DUAL_WRITE"))
	return value == "" || (value != "0" && strings.ToLower(value) != "false")
}

func (m *Manager) openSQLiteIndex() (*SQLiteIndex, error) {
	if !sqliteIndexEnabled() {
		return nil, fmt.Errorf("sqlite AI session index disabled")
	}
	return OpenSQLiteIndex(m.SQLitePath, m.MetaPath)
}

func (m *Manager) List(ctx context.Context, opts ListOptions) ([]SessionSummary, error) {
	return m.ScanList(ctx, opts, "")
}

func (m *Manager) ListCached(ctx context.Context, opts ListOptions) ([]SessionSummary, error) {
	return m.List(ctx, opts)
}

func (m *Manager) Search(ctx context.Context, opts SearchOptions) ([]SessionSummary, error) {
	if !opts.Refresh {
		sqliteIdx, sqliteErr := m.openSQLiteIndex()
		if sqliteErr == nil && sqliteIdx != nil {
			defer sqliteIdx.Close()
			hasScan, scanErr := sqliteIdx.HasSummaryScan(ctx)
			summaries, err := sqliteIdx.Search(ctx, opts)
			if err == nil && scanErr == nil && hasScan {
				return summaries, nil
			}
			if err == nil && scanErr == nil {
				debugf("Manager.Search sqlite has no complete summary scan path=%q; falling back to scan", m.SQLitePath)
			} else if err == nil {
				debugf("Manager.Search sqlite scan marker error path=%q err=%v; falling back to scan", m.SQLitePath, scanErr)
			} else {
				debugf("Manager.Search sqlite error path=%q err=%v", m.SQLitePath, err)
			}
		} else if sqliteErr != nil {
			debugf("Manager.Search sqlite open skipped path=%q err=%v", m.SQLitePath, sqliteErr)
		}
	}
	return m.ScanList(ctx, ListOptions{
		Source:          opts.Source,
		Project:         opts.Project,
		Projects:        opts.Projects,
		ExcludeProjects: opts.ExcludeProjects,
		Limit:           opts.Limit,
		Refresh:         opts.Refresh,
		Marked:          "",
		TagFilters:      opts.TagFilters,
		ExcludeTags:     opts.ExcludeTags,
		TagPresence:     opts.TagPresence,
		AttachMode:      opts.AttachMode,
		AttachMaxRows:   opts.AttachMaxRows,
		SortField:       opts.SortField,
		SortDesc:        opts.SortDesc,
	}, opts.Query)
}

func (m *Manager) SearchCached(ctx context.Context, opts SearchOptions) ([]SessionSummary, error) {
	return m.Search(ctx, opts)
}

func (m *Manager) ScanList(ctx context.Context, opts ListOptions, query string) ([]SessionSummary, error) {
	sessions, _, err := m.ScanListWithDistribution(ctx, opts, query)
	return sessions, err
}

// ScanListWithDistribution is ScanList plus the full projectPath distribution
// (distinct projectPath counts over sessions passing the non-project filters),
// which the path-filter UI uses to navigate the directory tree with true counts.
func (m *Manager) ScanListWithDistribution(ctx context.Context, opts ListOptions, query string) ([]SessionSummary, []ProjectPathSummary, error) {
	result, err := m.ScanListResult(ctx, opts, query)
	return result.Sessions, result.ProjectPaths, err
}

// ScanListResult is ScanListWithDistribution plus the scan state the UI needs to
// render a progressive list.
//
// Cache hit: answer immediately, no scan. Cache miss: run one budgeted,
// single-flighted scan (newest files first). If the budget expires mid-scan the
// partial result comes back with Scanning=true and a background pass finishes
// the index, so the UI paints rows first and fills skeleton gaps later.
func (m *Manager) ScanListResult(ctx context.Context, opts ListOptions, query string) (ScanListResult, error) {
	if !opts.Refresh {
		if summaries, dist, ok, truncated, err := m.cachedScanListWithDistribution(ctx, opts, query); ok || err != nil {
			m.enqueueAutoTitles(summaries)
			return ScanListResult{Sessions: summaries, ProjectPaths: dist, AttachTruncated: truncated}, err
		}
	}
	listCtx, cancel := m.listBudgetContext(ctx)
	defer cancel()
	summaries, dist, partial, truncated, err := m.scanListNow(listCtx, opts, query)
	if err != nil {
		return ScanListResult{}, err
	}
	m.enqueueAutoTitles(summaries)
	result := ScanListResult{Sessions: summaries, ProjectPaths: dist, AttachTruncated: truncated}
	if partial {
		m.startBackgroundScan()
		scanned, total, scanning := scanProgressSnapshot(m.scanKey())
		result.Scanned = scanned
		result.Total = total
		result.Scanning = scanning || total == 0
	}
	return result, nil
}

// listBudgetContext caps a whole List RPC. Without it, a slow disk plus a large
// message-count pass can exceed the HTTP service timeout, at which point the web
// server drops the connection and the browser only sees
// `net::ERR_EMPTY_RESPONSE` — no backend error, no stack, just a dead request.
func (m *Manager) listBudgetContext(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(ctx, listBudgetDuration())
}

// scanListNow runs one budgeted synchronous full scan and applies the list
// filters. The two trailing bools report whether the scan was cut short and
// whether hierarchy context rows were truncated.
func (m *Manager) scanListNow(ctx context.Context, opts ListOptions, query string) ([]SessionSummary, []ProjectPathSummary, bool, bool, error) {
	summaries, errs, partial := m.refreshAllSummaries(ctx, ScanOptions{})
	if len(errs) > 0 && len(summaries) == 0 {
		return nil, nil, partial, false, errs[0]
	}
	if partial {
		debugf("Manager.scanListNow partial scan path=%q summaries=%d", m.SQLitePath, len(summaries))
	}
	meta, _ := m.openMeta()
	if meta != nil {
		defer meta.Close()
	}
	// Note/tags/marked live in SQLite first (meta.json is the legacy dual-write),
	// so pull them from the index when it is available.
	metaIdx, metaErr := m.openSQLiteIndex()
	if metaErr != nil {
		debugf("Manager.scanListNow meta sqlite open skipped path=%q err=%v", m.SQLitePath, metaErr)
	}
	if metaIdx != nil {
		defer metaIdx.Close()
	}
	query = strings.ToLower(strings.TrimSpace(query))
	baseOpts := opts
	baseOpts.Project = ""
	baseOpts.Projects = nil
	projects := effectiveProjects(opts)
	excludes := normalizeProjectFilters(opts.ExcludeProjects)
	var filtered []SessionSummary
	dist := make(map[string]int, 16)
	for _, summary := range summaries {
		if ctx.Err() != nil {
			return filtered, summarizeProjectPathsFromMap(dist), partial, false, ctx.Err()
		}
		if metaIdx != nil {
			if err := metaIdx.ApplyMeta(ctx, &summary); err != nil {
				debugf("Manager.scanListNow sqlite meta apply error key=%q err=%v", summary.Key, err)
			}
		} else if meta != nil {
			meta.Apply(&summary)
		}
		// non-project filters decide the distribution (path selection must not
		// narrow the tree the UI can navigate to), then the project filter and
		// query narrow the session list itself.
		if !summaryMatchesList(summary, baseOpts) {
			continue
		}
		dist[summary.ProjectPath]++
		if !projectPathMatchesAny(summary.ProjectPath, projects) {
			continue
		}
		if projectPathExcluded(summary.ProjectPath, excludes) {
			continue
		}
		if query != "" && !summaryMatchesQuery(summary, query) {
			continue
		}
		filtered = append(filtered, summary)
	}
	sortSummariesBy(filtered, opts.SortField, opts.SortDesc)
	limited := limitSummaries(filtered, opts.Limit)
	// 全量扫描路径的 summaries 还没有应用 meta（循环里是值拷贝），而排除标签
	// 判定需要 tags，所以补带时给被带出的行单独补一次。
	applyMeta := func(summary *SessionSummary) error {
		if metaIdx != nil {
			return metaIdx.ApplyMeta(ctx, summary)
		}
		if meta != nil {
			meta.Apply(summary)
		}
		return nil
	}
	limited, truncated := attachContextExcluding(ctx, limited, summaries, opts, applyMeta)
	m.populateMessageCounts(ctx, limited, opts.Refresh)
	return limited, summarizeProjectPathsFromMap(dist), partial, truncated, nil
}

// refreshAllSummaries runs a shared full scan and persists the result. A partial
// scan never records the "complete scan" marker, so the next call resumes.
func (m *Manager) refreshAllSummaries(ctx context.Context, opts ScanOptions) ([]SessionSummary, []error, bool) {
	if opts.Progress == nil {
		opts.Progress = m.OnScanProgress
	}
	summaries, errs, partial := m.ScanAllSummaries(ctx, opts)
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr != nil {
		debugf("Manager.refreshAllSummaries sqlite open skipped path=%q err=%v", m.SQLitePath, sqliteErr)
		return summaries, errs, partial
	}
	if sqliteIdx == nil {
		return summaries, errs, partial
	}
	defer sqliteIdx.Close()
	complete := len(errs) == 0 && !partial
	if _, saveErrs := sqliteIdx.SaveScannedSummaries(ctx, summaries, complete); len(saveErrs) > 0 {
		debugf("Manager.refreshAllSummaries sqlite save path=%q errors=%d firstErr=%v", m.SQLitePath, len(saveErrs), saveErrs[0])
	}
	return summaries, errs, partial
}

// startBackgroundScan kicks off a full scan without blocking the caller. At most
// one scan runs per index path; concurrent calls collapse into it.
func (m *Manager) startBackgroundScan() {
	key := m.scanKey()
	if !backgroundScans.start(key) {
		debugf("Manager.startBackgroundScan already running path=%q", m.SQLitePath)
		return
	}
	providers := append([]Provider(nil), m.Providers...)
	indexPath := m.IndexPath
	metaPath := m.MetaPath
	sqlitePath := m.SQLitePath
	onProgress := m.OnScanProgress
	go func() {
		defer backgroundScans.done(key)
		manager := NewManagerWithOptions(ManagerOptions{
			Providers:      providers,
			IndexPath:      indexPath,
			MetaPath:       metaPath,
			SQLitePath:     sqlitePath,
			OnScanProgress: onProgress,
		})
		_, errs, partial := manager.refreshAllSummaries(context.Background(), ScanOptions{Budget: backgroundScanBudget})
		if len(errs) > 0 {
			debugf("Manager.startBackgroundScan errors=%d firstErr=%v", len(errs), errs[0])
		}
		if partial {
			debugf("Manager.startBackgroundScan partial path=%q", sqlitePath)
		}
	}()
}

// listFromIndexDebug builds a list response purely from the SQLite index
// without scanning. Kept for diagnostics and future progressive first paint.
func (m *Manager) listFromIndexDebug(ctx context.Context, opts ListOptions, query string) ([]SessionSummary, []ProjectPathSummary, error) {
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr != nil {
		debugf("Manager.listFromIndex sqlite open skipped path=%q err=%v", m.SQLitePath, sqliteErr)
		return nil, nil, nil
	}
	defer sqliteIdx.Close()
	listOpts := opts
	if strings.TrimSpace(query) != "" {
		listOpts.Limit = 0
	}
	summaries, dist, err := sqliteIdx.ListWithDistribution(ctx, listOpts)
	if err != nil {
		debugf("Manager.listFromIndex sqlite list error path=%q err=%v", m.SQLitePath, err)
		return nil, nil, nil
	}
	query = strings.ToLower(strings.TrimSpace(query))
	if query != "" {
		filtered := summaries[:0]
		for _, summary := range summaries {
			if ctx.Err() != nil {
				return nil, dist, ctx.Err()
			}
			if summaryMatchesQuery(summary, query) {
				filtered = append(filtered, summary)
			}
		}
		summaries = limitSummaries(filtered, opts.Limit)
	}
	m.populateMessageCounts(ctx, summaries, false)
	return summaries, dist, nil
}

func (m *Manager) cachedScanList(ctx context.Context, opts ListOptions, query string) ([]SessionSummary, bool, error) {
	summaries, _, ok, _, err := m.cachedScanListWithDistribution(ctx, opts, query)
	return summaries, ok, err
}

func (m *Manager) cachedScanListWithDistribution(ctx context.Context, opts ListOptions, query string) ([]SessionSummary, []ProjectPathSummary, bool, bool, error) {
	if !m.summaryFileRefreshSupported() {
		return nil, nil, false, false, nil
	}
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr != nil {
		debugf("Manager.cachedScanList sqlite open skipped path=%q err=%v", m.SQLitePath, sqliteErr)
		return nil, nil, false, false, nil
	}
	defer sqliteIdx.Close()
	hasScan, scanErr := sqliteIdx.HasSummaryScan(ctx)
	if scanErr != nil {
		debugf("Manager.cachedScanList sqlite scan marker error path=%q err=%v", m.SQLitePath, scanErr)
		return nil, nil, false, false, nil
	}
	if !hasScan {
		debugf("Manager.cachedScanList sqlite has no complete summary scan path=%q", m.SQLitePath)
		return nil, nil, false, false, nil
	}
	if errs := m.refreshChangedSummaries(ctx, sqliteIdx); len(errs) > 0 {
		debugf("Manager.cachedScanList changed summary refresh errors=%d firstErr=%v", len(errs), errs[0])
	}
	// 查询过滤、排序、limit、上下文补带已经在 index 里一次做完（query 必须和
	// 过滤同处一个函数，attachContext 才能看到完整的候选行）。
	summaries, dist, truncated, err := sqliteIdx.ListWithDistributionAndQuery(ctx, opts, query)
	if err != nil {
		debugf("Manager.cachedScanList sqlite list error path=%q err=%v", m.SQLitePath, err)
		return nil, nil, false, false, nil
	}
	m.populateMessageCounts(ctx, summaries, false)
	return summaries, dist, true, truncated, nil
}

func (m *Manager) summaryFileRefreshSupported() bool {
	for _, provider := range m.Providers {
		if _, ok := provider.(SummaryFileProvider); !ok {
			return false
		}
	}
	return len(m.Providers) > 0
}

// DetectChangedSessionFiles reports how many session files are new or changed
// since the index last saw them. It is stat-only: it lists files and compares
// mtime/size against the sqlite index; it never parses a session body and never
// writes. Deletions are not detected (the normal list refresh path marks
// missing files); it is meant as a cheap "something changed, refetch" probe for
// the local session watcher.
func (m *Manager) DetectChangedSessionFiles(ctx context.Context) (int, error) {
	if !m.summaryFileRefreshSupported() {
		return 0, nil
	}
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr != nil {
		debugf("Manager.DetectChangedSessionFiles sqlite open skipped path=%q err=%v", m.SQLitePath, sqliteErr)
		return 0, sqliteErr
	}
	defer sqliteIdx.Close()
	total := 0
	for _, provider := range m.Providers {
		fileProvider, ok := provider.(SummaryFileProvider)
		if !ok {
			continue
		}
		files, err := fileProvider.ListFiles(ctx)
		if err != nil {
			return total, err
		}
		changed, err := sqliteIdx.ChangedFiles(ctx, files)
		if err != nil {
			return total, err
		}
		total += len(changed)
	}
	return total, nil
}

func (m *Manager) refreshChangedSummaries(ctx context.Context, sqliteIdx *SQLiteIndex) []error {
	var summaries []SessionSummary
	var errs []error
	for _, provider := range m.Providers {
		fileProvider, ok := provider.(SummaryFileProvider)
		if !ok {
			errs = append(errs, fmt.Errorf("provider %q does not support summary file refresh", provider.Source()))
			continue
		}
		files, err := fileProvider.ListFiles(ctx)
		if err != nil {
			errs = append(errs, err)
			continue
		}
		if err := sqliteIdx.MarkMissingSourceFiles(ctx, provider.Source(), files); err != nil {
			errs = append(errs, err)
			continue
		}
		changedFiles, err := sqliteIdx.ChangedFiles(ctx, files)
		if err != nil {
			errs = append(errs, err)
			continue
		}
		for _, file := range changedFiles {
			if ctx.Err() != nil {
				errs = append(errs, ctx.Err())
				break
			}
			summary, ok := fileProvider.ParseSummary(ctx, file)
			if ok {
				summaries = append(summaries, summary)
			}
		}
	}
	if len(summaries) == 0 {
		return errs
	}
	_, saveErrs := sqliteIdx.SaveScannedSummaries(ctx, summaries, false)
	return append(errs, saveErrs...)
}

func (m *Manager) ListTags(ctx context.Context, opts ListOptions) ([]SessionTagSummary, error) {
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
		hasScan, scanErr := sqliteIdx.HasSummaryScan(ctx)
		tags, err := sqliteIdx.ListTags(ctx, opts)
		if err == nil && scanErr == nil && hasScan {
			return tags, nil
		}
		if err != nil {
			debugf("Manager.ListTags sqlite error path=%q err=%v", m.SQLitePath, err)
		}
	} else if sqliteErr != nil {
		debugf("Manager.ListTags sqlite open skipped path=%q err=%v", m.SQLitePath, sqliteErr)
	}
	sessions, err := m.ScanList(ctx, ListOptions{
		Source:      opts.Source,
		Project:     opts.Project,
		Since:       opts.Since,
		Before:      opts.Before,
		Marked:      opts.Marked,
		TagFilters:  opts.TagFilters,
		TagPresence: opts.TagPresence,
		Refresh:     opts.Refresh,
		Limit:       0,
	}, "")
	if err != nil {
		return nil, err
	}
	counts := make(map[string]int)
	for _, session := range sessions {
		for _, tag := range NormalizeSessionTags(session.Tags) {
			counts[tag]++
		}
	}
	tags := make([]SessionTagSummary, 0, len(counts))
	for tag, count := range counts {
		tags = append(tags, SessionTagSummary{Tag: tag, Count: count})
	}
	sortSessionTagSummaries(tags)
	return tags, nil
}

func (m *Manager) populateMessageCounts(ctx context.Context, summaries []SessionSummary, refresh bool) {
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr != nil {
		debugf("Manager.populateMessageCounts sqlite open skipped path=%q err=%v", m.SQLitePath, sqliteErr)
	}
	if sqliteIdx != nil {
		defer sqliteIdx.Close()
	}
	var idxStore *Index
	if sqliteIdx == nil && m.shouldUseMessageIndexCache() {
		idxStore, _ = m.openIndex()
	} else {
		debugf("Manager.populateMessageCounts index skipped path=%q maxBytes=%d", m.IndexPath, maxMessageIndexBytesForLoad)
	}
	if idxStore != nil {
		defer idxStore.Close()
	}
	cacheDirty := false
	// Budget guard: parsing message bodies for every summary in one list call is
	// what used to blow up memory on large histories — and it is also what blew
	// past the 21s HTTP service timeout (an oversized List RPC surfaces to the
	// GUI as `net::ERR_EMPTY_RESPONSE`). Both a byte budget and a wall-clock
	// budget apply; sessions past them keep the MessageCount already stored in
	// the index instead.
	budget := messageCountBudgetBytes()
	deadline := time.Now().Add(messageCountBudgetDuration())
	usedBytes := int64(0)
	for idx := range summaries {
		if ctx.Err() != nil {
			break
		}
		// A stored count is authoritative: SaveMessages writes it back, so once a
		// session has been counted once we never re-parse it just to render a list.
		if !refresh && summaries[idx].MessageCount > 0 {
			continue
		}
		if usedBytes >= budget || time.Now().After(deadline) {
			debugf("Manager.populateMessageCounts budget exhausted key=%q used=%d budget=%d", summaries[idx].Key, usedBytes, budget)
			break
		}
		var messages []Message
		if !refresh && sqliteIdx != nil {
			cachedMessages, ok, err := sqliteIdx.GetMessages(ctx, summaries[idx])
			if err == nil && ok {
				messages = cachedMessages
			} else if err != nil {
				debugf("Manager.populateMessageCounts sqlite messages error key=%q err=%v", summaries[idx].Key, err)
			}
		}
		if messages == nil && !refresh && idxStore != nil {
			cachedMessages, ok, err := idxStore.GetMessages(ctx, summaries[idx])
			if err == nil && ok {
				messages = cachedMessages
			}
		}
		if messages == nil {
			provider := providerBySource(m.Providers, summaries[idx].Source)
			if provider == nil {
				continue
			}
			loadedMessages, err := provider.LoadMessages(ctx, summaries[idx].FilePath)
			if err != nil {
				continue
			}
			messages = loadedMessages
			if sqliteIdx != nil {
				if err := sqliteIdx.SaveMessages(ctx, summaries[idx], messages); err != nil {
					debugf("Manager.populateMessageCounts sqlite save messages error key=%q err=%v", summaries[idx].Key, err)
				}
			} else if idxStore != nil {
				idxStore.saveMessages(summaries[idx], messages)
				cacheDirty = true
			}
		}
		usedBytes += messageSliceBytes(messages)
		summaries[idx].MessageCount = readableMessageCount(messages)
	}
	if cacheDirty && idxStore != nil {
		_ = idxStore.save()
	}
}

func (m *Manager) Index(ctx context.Context) (IndexStats, []error) {
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
		return sqliteIdx.IndexAll(ctx, m.Providers)
	}
	debugf("Manager.Index sqlite open skipped path=%q err=%v", m.SQLitePath, sqliteErr)
	idx, err := m.openIndex()
	if err != nil {
		return IndexStats{}, []error{err}
	}
	defer idx.Close()
	return idx.IndexAll(ctx, m.Providers)
}

func (m *Manager) Refresh(ctx context.Context) (IndexStats, []error) {
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
		return sqliteIdx.RefreshSummaries(ctx, m.Providers)
	}
	debugf("Manager.Refresh sqlite open skipped path=%q err=%v", m.SQLitePath, sqliteErr)
	idx, err := m.openIndex()
	if err != nil {
		return IndexStats{}, []error{err}
	}
	defer idx.Close()
	return idx.RefreshSummaries(ctx, m.Providers)
}

func (m *Manager) Load(ctx context.Context, identifier string, opts LoadOptions) (SessionDetail, error) {
	start := time.Now()
	debugf("Manager.Load start id=%q refresh=%v includeTools=%v loadAll=%v", identifier, opts.Refresh, opts.IncludeTools, opts.LoadAll)
	summary, err := m.resolveSession(ctx, identifier, opts.Refresh, false)
	if err != nil {
		debugf("Manager.Load resolve error id=%q duration=%s err=%v", identifier, time.Since(start), err)
		return SessionDetail{}, err
	}
	resolveDone := time.Now()
	debugf("Manager.Load resolved id=%q key=%q source=%q file=%q duration=%s", identifier, summary.Key, summary.Source, summary.FilePath, resolveDone.Sub(start))
	messages, transcriptSource, err := m.loadMessages(ctx, summary, opts.Refresh)
	if err != nil {
		debugf("Manager.Load messages error id=%q key=%q duration=%s err=%v", identifier, summary.Key, time.Since(resolveDone), err)
		return SessionDetail{}, err
	}
	summary.MessageCount = readableMessageCount(messages)
	var toolCalls []ToolCall
	if opts.IncludeTools {
		provider := providerBySource(m.Providers, summary.Source)
		if provider == nil {
			return SessionDetail{}, fmt.Errorf("no provider for source %q", summary.Source)
		}
		toolProvider, ok := provider.(ToolCallProvider)
		if ok {
			// Pending live sessions may not have a file yet; skip tool parsing
			// instead of failing the whole detail request.
			if _, statErr := os.Stat(summary.FilePath); statErr == nil {
				loadedToolCalls, toolErr := toolProvider.LoadToolCalls(ctx, summary.FilePath)
				if toolErr != nil {
					debugf("Manager.Load tool calls error id=%q key=%q duration=%s err=%v", identifier, summary.Key, time.Since(start), toolErr)
					return SessionDetail{}, toolErr
				}
				toolCalls = loadedToolCalls
			}
		}
	}
	detail := SessionDetail{
		Summary:   summary,
		Messages:  messages,
		ToolCalls: toolCalls,
		Cursor: SessionMessageCursor{
			ByteOffset: summary.Size,
			FileSize:   summary.Size,
			MTime:      summary.MTime,
			LastSeq:    lastMessageSeq(messages),
		},
		TranscriptSource: transcriptSource,
	}
	if opts.LoadAll {
		// Full load streams frames: first frame = earliest content. Callers resume
		// with LoadDelta(MessageOffset = len(messages)) until HasMore is false.
		detail.HasMore = len(messages) > 0
		detail.NextMessageOffset = len(messages)
		// A full load must not emit the whole canonical list at once, so the first
		// frame is cut to the same budget the delta frames use.
		frame, next := frameLoadAllMessages(messages, 0, messageDeltaMaxBytes)
		detail.Messages = frame
		detail.NextMessageOffset = next
		detail.HasMore = next < len(messages)
		detail.ToolCalls = frameLoadAllToolCalls(toolCalls, messages, 0, next)
	}
	debugf("Manager.Load success id=%q key=%q messages=%d readable=%d toolCalls=%d loadAll=%v nextOffset=%d hasMore=%v duration=%s",
		identifier, summary.Key, len(messages), summary.MessageCount, len(detail.ToolCalls), opts.LoadAll, detail.NextMessageOffset, detail.HasMore, time.Since(start))
	return detail, nil
}

func (m *Manager) LoadDelta(ctx context.Context, identifier string, opts LoadDeltaOptions) (MessageDelta, error) {
	summary := opts.Summary
	var err error
	if strings.TrimSpace(summary.FilePath) == "" || strings.TrimSpace(summary.Source) == "" {
		summary, err = m.resolveSession(ctx, identifier, false, false)
		if err != nil {
			return MessageDelta{}, err
		}
	}
	if opts.LoadAll {
		if (summary.MTime <= 0 || summary.Size <= 0) && strings.TrimSpace(summary.FilePath) != "" {
			if info, statErr := os.Stat(summary.FilePath); statErr == nil && !info.IsDir() {
				if summary.MTime <= 0 {
					summary.MTime = info.ModTime().UnixMilli()
				}
				if summary.Size <= 0 {
					summary.Size = info.Size()
				}
			}
		}
		return m.loadAllDelta(ctx, identifier, summary, opts)
	}
	provider := providerBySource(m.Providers, summary.Source)
	if provider == nil {
		return MessageDelta{}, fmt.Errorf("no provider for source %q", summary.Source)
	}
	// Pending live chat sessions: pi has not flushed the transcript yet, so a
	// delta read has nothing to return. Report an empty delta instead of an
	// error (which the GUI would surface as a red banner mid-first-turn).
	if strings.TrimSpace(summary.FilePath) != "" {
		if _, statErr := os.Stat(summary.FilePath); os.IsNotExist(statErr) {
			debugf("Manager.LoadDelta file missing (pending live session) id=%q file=%q", identifier, summary.FilePath)
			return MessageDelta{Cursor: opts.Cursor, Summary: summary}, nil
		}
	}
	deltaProvider, ok := provider.(MessageDeltaProvider)
	if !ok {
		return MessageDelta{}, fmt.Errorf("provider %q does not support message delta loading", summary.Source)
	}
	delta, err := deltaProvider.LoadMessageDelta(ctx, summary.FilePath, opts.Cursor, opts.MaxBytes)
	if err != nil {
		return MessageDelta{}, err
	}
	if delta.ResetRequired {
		return delta, nil
	}
	mergedSummary := summary
	mergedSummary.MTime = delta.Cursor.MTime
	mergedSummary.Size = delta.Cursor.FileSize
	baseCount := opts.BaseCount
	if baseCount <= 0 {
		baseCount = summary.MessageCount
	}
	mergedSummary.MessageCount = baseCount + readableMessageCount(delta.Messages)
	delta.Summary = mergedSummary
	return delta, nil
}

// loadAllDelta serves one frame of a LoadAll stream. Frames come from the
// canonical message list (not the file byte cursor), so ids stay stable while
// frames are appended: message.ItemKey is derived from the provider entry, not
// from a byte position. The byte cursor is kept reporting "already at EOF" so a
// caller that mixes both modes never rewinds.
func (m *Manager) loadAllDelta(ctx context.Context, identifier string, summary SessionSummary, opts LoadDeltaOptions) (MessageDelta, error) {
	start := time.Now()
	messages, transcriptSource, err := m.loadMessages(ctx, summary, false)
	if err != nil {
		debugf("Manager.loadAllDelta messages error id=%q key=%q duration=%s err=%v", identifier, summary.Key, time.Since(start), err)
		return MessageDelta{}, err
	}
	var toolCalls []ToolCall
	if opts.IncludeTools {
		provider := providerBySource(m.Providers, summary.Source)
		if provider == nil {
			return MessageDelta{}, fmt.Errorf("no provider for source %q", summary.Source)
		}
		if toolProvider, ok := provider.(ToolCallProvider); ok {
			if _, statErr := os.Stat(summary.FilePath); statErr == nil {
				loadedToolCalls, toolErr := toolProvider.LoadToolCalls(ctx, summary.FilePath)
				if toolErr != nil {
					debugf("Manager.loadAllDelta tool calls error id=%q key=%q duration=%s err=%v", identifier, summary.Key, time.Since(start), toolErr)
					return MessageDelta{}, toolErr
				}
				toolCalls = loadedToolCalls
			}
		}
	}
	summary.MessageCount = readableMessageCount(messages)
	frame, next := frameLoadAllMessages(messages, opts.MessageOffset, opts.MaxBytes)
	baseCount := opts.BaseCount
	if baseCount <= 0 {
		baseCount = summary.MessageCount
	}
	mergedSummary := summary
	mergedSummary.MessageCount = baseCount
	debugf("Manager.loadAllDelta success id=%q key=%q offset=%d frame=%d nextOffset=%d hasMore=%v duration=%s",
		identifier, summary.Key, opts.MessageOffset, len(frame), next, next < len(messages), time.Since(start))
	return MessageDelta{
		Summary:           mergedSummary,
		Messages:          frame,
		ToolCalls:         frameLoadAllToolCalls(toolCalls, messages, opts.MessageOffset, next),
		Cursor:            cursorAtEOF(summary),
		HasMore:           next < len(messages),
		NextMessageOffset: next,
		TranscriptSource:  transcriptSource,
	}, nil
}

// cursorAtEOF reports a byte cursor positioned at the end of the file, so a
// legacy byte-mode consumer of a LoadAll stream sees "nothing new" instead of
// re-reading the whole file from offset 0.
func cursorAtEOF(summary SessionSummary) SessionMessageCursor {
	return SessionMessageCursor{
		ByteOffset: summary.Size,
		FileSize:   summary.Size,
		MTime:      summary.MTime,
	}
}

func (m *Manager) Summary(ctx context.Context, identifier string, refresh bool) (SessionSummary, error) {
	identifier = strings.TrimSpace(identifier)
	if identifier == "" {
		return SessionSummary{}, fmt.Errorf("session id is required")
	}
	if refresh {
		if summary, ok, err := m.resolveSessionFromSQLite(ctx, identifier, false); err == nil && ok {
			m.refreshSummariesInBackground(identifier)
			return summary, nil
		} else if err != nil {
			debugf("Manager.Summary stale sqlite skipped id=%q err=%v", identifier, err)
		}
	}
	return m.resolveSession(ctx, identifier, false, true)
}

func (m *Manager) Mark(ctx context.Context, identifier string, marked bool) (SessionSummary, error) {
	summary, err := m.resolveSessionForMetaWrite(ctx, identifier)
	if err != nil {
		return SessionSummary{}, err
	}
	var writeErr error
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
		if err := sqliteIdx.SetMarked(ctx, summary.Key, marked); err != nil {
			debugf("Manager.Mark sqlite write error key=%q err=%v", summary.Key, err)
			writeErr = err
		}
	} else if sqliteErr != nil {
		debugf("Manager.Mark sqlite open skipped key=%q err=%v", summary.Key, sqliteErr)
	}
	if metaDualWriteEnabled() || writeErr != nil || sqliteIdx == nil {
		meta, err := m.openMeta()
		if meta == nil {
			if sqliteIdx != nil && writeErr == nil {
				debugf("Manager.Mark meta json dual-write open error key=%q err=%v", summary.Key, err)
				summary.Marked = marked
				return summary, nil
			}
			return SessionSummary{}, err
		}
		defer meta.Close()
		if err := meta.SetMarked(ctx, summary.Key, marked); err != nil {
			if writeErr != nil {
				return SessionSummary{}, fmt.Errorf("cannot write AI session mark to sqlite (%v) or meta json (%w)", writeErr, err)
			}
			if sqliteIdx == nil {
				return SessionSummary{}, err
			}
			debugf("Manager.Mark meta json dual-write error key=%q err=%v", summary.Key, err)
		}
	}
	summary.Marked = marked
	return summary, nil
}

func (m *Manager) Note(ctx context.Context, identifier string, note string) (SessionSummary, error) {
	summary, err := m.resolveSessionForMetaWrite(ctx, identifier)
	if err != nil {
		return SessionSummary{}, err
	}
	cleanNote, _ := ExtractSessionTagsFromNote(note)
	var writeErr error
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
		if err := sqliteIdx.SetNote(ctx, summary.Key, note); err != nil {
			debugf("Manager.Note sqlite write error key=%q err=%v", summary.Key, err)
			writeErr = err
		}
	} else if sqliteErr != nil {
		debugf("Manager.Note sqlite open skipped key=%q err=%v", summary.Key, sqliteErr)
	}
	if metaDualWriteEnabled() || writeErr != nil || sqliteIdx == nil {
		meta, err := m.openMeta()
		if meta == nil {
			if sqliteIdx != nil && writeErr == nil {
				debugf("Manager.Note meta json dual-write open error key=%q err=%v", summary.Key, err)
				if applyErr := sqliteIdx.ApplyMeta(ctx, &summary); applyErr != nil {
					summary.Note = cleanNote
				}
				return summary, nil
			}
			return SessionSummary{}, err
		}
		defer meta.Close()
		if err := meta.SetNote(ctx, summary.Key, cleanNote); err != nil {
			if writeErr != nil {
				return SessionSummary{}, fmt.Errorf("cannot write AI session note to sqlite (%v) or meta json (%w)", writeErr, err)
			}
			if sqliteIdx == nil {
				return SessionSummary{}, err
			}
			debugf("Manager.Note meta json dual-write error key=%q err=%v", summary.Key, err)
		}
	}
	summary.Note = cleanNote
	if sqliteIdx != nil {
		_ = sqliteIdx.ApplyMeta(ctx, &summary)
	}
	return summary, nil
}

func (m *Manager) NoteAndTags(ctx context.Context, identifier string, note string, tags []string) (SessionSummary, error) {
	summary, err := m.resolveSessionForMetaWrite(ctx, identifier)
	if err != nil {
		return SessionSummary{}, err
	}
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr != nil || sqliteIdx == nil {
		return SessionSummary{}, fmt.Errorf("session tags require sqlite AI session index: %w", sqliteErr)
	}
	defer sqliteIdx.Close()
	if err := sqliteIdx.SetNoteAndTags(ctx, summary.Key, note, tags); err != nil {
		return SessionSummary{}, err
	}
	if err := sqliteIdx.ApplyMeta(ctx, &summary); err != nil {
		return SessionSummary{}, err
	}
	return summary, nil
}

// SetProps merges custom property cells into a session. Built-in properties
// (note / tags / starred / title) keep using their dedicated RPCs; this path is
// only for the additive property layer, so note/tags stay single-source.
func (m *Manager) SetProps(ctx context.Context, identifier string, props map[string]PropertyCell) (SessionSummary, error) {
	summary, err := m.resolveSessionForMetaWrite(ctx, identifier)
	if err != nil {
		return SessionSummary{}, err
	}
	if props == nil {
		props = map[string]PropertyCell{}
	}
	now := time.Now().UnixMilli()
	normalized := make(map[string]PropertyCell, len(props))
	for key, cell := range props {
		key = strings.TrimSpace(key)
		if key == "" {
			continue
		}
		if cell.Source == "" {
			cell.Source = PropertySourceUser
		}
		if cell.UpdatedAt == 0 {
			cell.UpdatedAt = now
		}
		// Write-boundary legacy normalization: the retired "status" type never
		// reaches storage, whichever surface (RPC service, retype UI, agent
		// patch pipeline via ApplyAIProperties) handed the cell in.
		cell.Type = NormalizePropertyType(cell.Type)
		normalized[key] = cell
	}
	// Custom properties are sqlite-only on purpose: the legacy JSON meta store
	// must never carry them, otherwise the JSON->sqlite migration can overwrite
	// a real note with the empty note of a props-only JSON entry (data loss).
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr != nil || sqliteIdx == nil {
		return SessionSummary{}, fmt.Errorf("session props require sqlite AI session index: %w", sqliteErr)
	}
	defer sqliteIdx.Close()
	if err := sqliteIdx.SetProps(ctx, summary.Key, normalized); err != nil {
		return SessionSummary{}, err
	}
	if err := sqliteIdx.ApplyMeta(ctx, &summary); err != nil {
		return SessionSummary{}, err
	}
	return summary, nil
}

// ApplyAIProperties writes AI-proposed custom properties.
//
// Safety contract:
//   - built-in keys (note / tags / starred / title_source / created / updated)
//     are always rejected, so an AI pass can never touch historical note/tags;
//   - an existing property with source=user is skipped unless force is set;
//   - values must pass the type whitelist and shape validation.
//
// The returned []string lists the keys that were skipped (reserved, user-owned,
// or invalid) so the UI can explain why a suggestion was not applied.
func (m *Manager) ApplyAIProperties(ctx context.Context, identifier string, suggestions []PropertySuggestion, force bool) (SessionSummary, []string, error) {
	summary, err := m.resolveSessionForMetaWrite(ctx, identifier)
	if err != nil {
		return SessionSummary{}, nil, err
	}
	existing := map[string]PropertyCell{}
	if sqliteIdx, sqliteErr := m.openSQLiteIndex(); sqliteErr == nil && sqliteIdx != nil {
		if props, perr := sqliteIdx.PropsForSession(ctx, summary.Key); perr == nil && props != nil {
			existing = props
		}
		_ = sqliteIdx.Close()
	}
	now := time.Now().UnixMilli()
	cells := map[string]PropertyCell{}
	var skipped []string
	for _, suggestion := range suggestions {
		key := NormalizePropertyKey(suggestion.Key)
		if key == "" {
			skipped = append(skipped, suggestion.Key)
			continue
		}
		if _, reserved := reservedPropertyKeys[key]; reserved {
			skipped = append(skipped, key)
			continue
		}
		if !force {
			if old, ok := existing[key]; ok && old.Source == PropertySourceUser {
				skipped = append(skipped, key)
				continue
			}
		}
		propType := NormalizePropertyType(suggestion.Type)
		if !ValidPropertyType(propType) {
			skipped = append(skipped, key)
			continue
		}
		value, ok := ValidatePropertyValue(propType, suggestion.Value)
		if !ok {
			skipped = append(skipped, key)
			continue
		}
		cells[key] = PropertyCell{Value: value, Type: propType, Source: PropertySourceAI, UpdatedAt: now}
	}
	if len(cells) == 0 {
		return summary, skipped, nil
	}
	updated, err := m.SetProps(ctx, summary.Key, cells)
	if err != nil {
		return SessionSummary{}, skipped, err
	}
	return updated, skipped, nil
}

// setAutoTitle persists an AI-generated title. Separate from SetTitle so the
// two write paths never collide on TitleSource, and so a user rename stays
// distinguishable (and outrankable) from a background generation.
func (m *Manager) setAutoTitle(ctx context.Context, key string, title string) (SessionSummary, error) {
	key = strings.TrimSpace(key)
	if key == "" {
		return SessionSummary{}, fmt.Errorf("session key is required")
	}
	cleanTitle := strings.TrimSpace(title)
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
		if err := sqliteIdx.SetAutoTitle(ctx, key, cleanTitle); err != nil {
			return SessionSummary{}, err
		}
	} else if sqliteErr != nil {
		debugf("Manager.setAutoTitle sqlite open skipped key=%q err=%v", key, sqliteErr)
	}
	if metaDualWriteEnabled() || sqliteIdx == nil || sqliteErr != nil {
		meta, err := m.openMeta()
		if meta == nil {
			if sqliteErr == nil && sqliteIdx != nil {
				return SessionSummary{Key: key, Title: cleanTitle, TitleSource: TitleSourceAI}, nil
			}
			return SessionSummary{}, err
		}
		defer meta.Close()
		if err := meta.SetAutoTitle(ctx, key, cleanTitle); err != nil {
			return SessionSummary{}, err
		}
	}
	return SessionSummary{Key: key, Title: cleanTitle, TitleSource: TitleSourceAI}, nil
}

// ErrTitleProtected is returned when an AI title write would overwrite a
// user-authored title. It maps to E_CONFLICT on the control surface.
var ErrTitleProtected = errors.New("title is user-authored")

// SetAITitle writes a title with titleSource="ai".
//
// Title contract (.trellis/spec/snorkeling-docs/backend/aisessions-title-contract.md):
// user > ai > first_user_message > source_title > project > id, and "user" is
// never overwritten by an automatic/agent channel. An existing user title is
// therefore refused with ErrTitleProtected unless force is set, in which case
// the caller has explicitly accepted the overwrite and the new source is "ai".
func (m *Manager) SetAITitle(ctx context.Context, identifier string, title string, force bool) (SessionSummary, error) {
	cleanTitle := strings.TrimSpace(title)
	if cleanTitle == "" {
		return SessionSummary{}, fmt.Errorf("title is required")
	}
	summary, err := m.resolveSessionForMetaWrite(ctx, identifier)
	if err != nil {
		return SessionSummary{}, err
	}
	if !force && summary.TitleSource == TitleSourceUser {
		return SessionSummary{}, fmt.Errorf("%w: %q", ErrTitleProtected, summary.Title)
	}
	// setAutoTitle takes the session key so the write cannot be re-resolved
	// against a different row than the one we just checked.
	return m.setAutoTitle(ctx, summary.Key, cleanTitle)
}

// markAITitleAttempt records the idempotency marker. It is best-effort: a failed
// marker write only risks one extra attempt later, never a lost title.
func (m *Manager) markAITitleAttempt(ctx context.Context, key string, messageCount int) error {
	key = strings.TrimSpace(key)
	if key == "" {
		return nil
	}
	var writeErr error
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
		if err := sqliteIdx.MarkAITitleAttempt(ctx, key, messageCount); err != nil {
			writeErr = err
		}
	}
	if metaDualWriteEnabled() || sqliteIdx == nil || sqliteErr != nil || writeErr != nil {
		meta, openErr := m.openMeta()
		if meta == nil {
			if writeErr != nil {
				return writeErr
			}
			return openErr
		}
		defer meta.Close()
		if err := meta.MarkAITitleAttempt(ctx, key, messageCount); err != nil && writeErr == nil {
			return err
		}
	}
	return writeErr
}

func (m *Manager) SetTitle(ctx context.Context, identifier string, title string) (SessionSummary, error) {
	summary, err := m.resolveSessionForMetaWrite(ctx, identifier)
	if err != nil {
		return SessionSummary{}, err
	}
	cleanTitle := strings.TrimSpace(title)
	var writeErr error
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
		if err := sqliteIdx.SetTitle(ctx, summary.Key, cleanTitle); err != nil {
			debugf("Manager.SetTitle sqlite write error key=%q err=%v", summary.Key, err)
			writeErr = err
		}
	} else if sqliteErr != nil {
		debugf("Manager.SetTitle sqlite open skipped key=%q err=%v", summary.Key, sqliteErr)
	}
	if metaDualWriteEnabled() || writeErr != nil || sqliteIdx == nil {
		meta, err := m.openMeta()
		if meta == nil {
			if sqliteIdx != nil && writeErr == nil {
				debugf("Manager.SetTitle meta json dual-write open error key=%q err=%v", summary.Key, err)
				summary.Title = cleanTitle
				summary.TitleSource = TitleSourceUser
				return summary, nil
			}
			return SessionSummary{}, err
		}
		defer meta.Close()
		if err := meta.SetTitle(ctx, summary.Key, cleanTitle); err != nil {
			if writeErr != nil {
				return SessionSummary{}, fmt.Errorf("cannot write AI session title to sqlite (%v) or meta json (%w)", writeErr, err)
			}
			if sqliteIdx == nil {
				return SessionSummary{}, err
			}
			debugf("Manager.SetTitle meta json dual-write error key=%q err=%v", summary.Key, err)
		}
	}
	summary.Title = cleanTitle
	summary.TitleSource = TitleSourceUser
	return summary, nil
}

func (m *Manager) RenameTag(ctx context.Context, from string, to string) (int, error) {
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr != nil || sqliteIdx == nil {
		return 0, fmt.Errorf("session tag rename requires sqlite AI session index: %w", sqliteErr)
	}
	defer sqliteIdx.Close()
	return sqliteIdx.RenameTag(ctx, from, to)
}

func (m *Manager) Delete(ctx context.Context, identifier string) (SessionSummary, error) {
	summary, err := m.resolveSession(ctx, identifier, false, false)
	if err != nil {
		return SessionSummary{}, err
	}
	if strings.TrimSpace(summary.FilePath) == "" {
		return SessionSummary{}, fmt.Errorf("session file path is empty")
	}
	RemoveLiveSession(summary.ID)
	RemoveLiveSession(summary.Key)
	deleteChatTranscriptMirror(summary)
	deletedPath, err := moveSessionFileToDeleted(ctx, summary)
	if err != nil {
		return SessionSummary{}, err
	}
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
		if err := sqliteIdx.DeleteMeta(ctx, summary.Key); err != nil {
			debugf("Manager.Delete sqlite meta delete error key=%q err=%v", summary.Key, err)
		}
		if err := sqliteIdx.MarkSessionMissing(ctx, summary.Key); err != nil {
			debugf("Manager.Delete sqlite summary missing error key=%q err=%v", summary.Key, err)
		}
	}
	meta, _ := m.openMeta()
	if meta != nil {
		defer meta.Close()
		if err := meta.Delete(ctx, summary.Key); err != nil {
			return SessionSummary{}, err
		}
	}
	summary.FilePath = deletedPath
	return summary, nil
}

func (m *Manager) DeletePermanently(ctx context.Context, identifier string) (SessionSummary, error) {
	summary, err := m.resolveSession(ctx, identifier, false, false)
	if err != nil {
		return SessionSummary{}, err
	}
	if strings.TrimSpace(summary.FilePath) == "" {
		return SessionSummary{}, fmt.Errorf("session file path is empty")
	}
	RemoveLiveSession(summary.ID)
	RemoveLiveSession(summary.Key)
	deleteChatTranscriptMirror(summary)
	if err := os.Remove(summary.FilePath); err != nil && !os.IsNotExist(err) {
		return SessionSummary{}, fmt.Errorf("deleting session file: %w", err)
	}
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
		if err := sqliteIdx.DeleteSessionDataPermanently(ctx, summary); err != nil {
			debugf("Manager.DeletePermanently sqlite delete error key=%q err=%v", summary.Key, err)
		}
	}
	meta, _ := m.openMeta()
	if meta != nil {
		defer meta.Close()
		if err := meta.Delete(ctx, summary.Key); err != nil {
			return SessionSummary{}, err
		}
	}
	summary.FilePath = ""
	return summary, nil
}

func (m *Manager) Path(ctx context.Context, identifier string, refresh bool) (string, error) {
	summary, err := m.resolveSession(ctx, identifier, refresh, false)
	if err != nil {
		return "", err
	}
	return summary.FilePath, nil
}

// SubagentFold 汇总父会话里所有 subagent 派发及其可能的子会话匹配。
//
// 只读：不动父会话 JSONL，也不改 pi-subagents 扩展。匹配不唯一时返回
// ambiguous 候选，交由 UI 决定（PRD 明确要求不得猜测）。
//
// 匹配优先用 run id（派发回执与子会话名同源，唯一）；拿不到 run id 的历史数据
// 才回落「名称 + 时间窗」。详见 subagent_fold.go 顶部说明。
func (m *Manager) SubagentFold(ctx context.Context, identifier string) ([]SubagentMatch, error) {
	summary, err := m.resolveSession(ctx, identifier, false, false)
	if err != nil {
		return nil, err
	}
	calls, err := extractSubagentCallsForSource(ctx, summary.Source, summary.FilePath)
	if err != nil {
		return nil, err
	}
	if len(calls) == 0 {
		return nil, nil
	}
	// 只有当本次路径上确实存在 run id 时才值得去读子会话文件的尾部：读尾是每个
	// 候选一次 seek，成本低但不是零，无 run id 时读来也白读。
	needRunID := false
	for _, call := range calls {
		if call.RunID != "" {
			needRunID = true
			break
		}
	}
	candidates, err := m.subagentCandidates(ctx, summary, needRunID)
	if err != nil {
		return nil, err
	}
	return matchSubagentCalls(calls, candidates), nil
}

// subagentCandidates 找出同一 projectPath 下、可能属于该父会话的子会话作为候选。
//
// 候选池包含磁盘结构判定出的直接子会话（含 forks/ 下的 fork-context 子代理），
// 以及同项目里标题来自 session_info.name 的会话。非 source_title 的标题（派生自
// 首条用户消息）不作为候选，避免把普通会话误当子会话。
//
// when readTail is true，会为每个候选从文件尾部读出 session_info.name 并解出
// run id：标题扫描的上限是 1MB，而 session_info 在文件末尾，大文件的 Title 恒为空。
func (m *Manager) subagentCandidates(ctx context.Context, parent SessionSummary, readTail bool) ([]SubagentCandidate, error) {
	summaries, err := m.ListCached(ctx, ListOptions{})
	if err != nil {
		return nil, err
	}
	candidates := make([]SubagentCandidate, 0, 8)
	appendCandidate := func(s SessionSummary, name string) {
		cand := SubagentCandidate{
			SessionKey: s.Key,
			SessionID:  s.ID,
			Name:       name,
			CreatedAt:  s.CreatedAt,
			UpdatedAt:  s.UpdatedAt,
			ParentKey:  s.ParentKey,
			Kind:       s.Kind,
		}
		if readTail && s.FilePath != "" {
			if tailName := readSessionNameFromTail(s.FilePath); tailName != "" {
				cand.Name = tailName
				cand.RunID = parseSubagentNameRunID(tailName)
			}
		}
		candidates = append(candidates, cand)
	}
	for _, s := range summaries {
		if s.Key == parent.Key {
			continue
		}
		// 磁盘结构判定的直接子会话：必须靠 parentKey 才能参与匹配。fork 也进池
		// 是因为 pi-subagents 的 fork-context 子代理就落在 forks/ 下，但它们是
		// 否真的是派发目标由 run id 决定（见 subagentCandidateEligible）。
		if s.ParentKey == parent.Key {
			appendCandidate(s, s.Title)
			continue
		}
		if !subagentSameProjectPath(s.ProjectPath, parent.ProjectPath) {
			continue
		}
		if s.TitleSource != "source_title" || s.Title == "" {
			continue
		}
		appendCandidate(s, s.Title)
	}
	return candidates, nil
}

func (m *Manager) openMeta() (*MetaStore, error) {
	return OpenMeta(m.MetaPath)
}

func (m *Manager) shouldUseMessageIndexCache() bool {
	if maxMessageIndexBytesForLoad <= 0 {
		return true
	}
	info, err := os.Stat(m.IndexPath)
	if err != nil {
		if !os.IsNotExist(err) {
			debugf("Manager.messageIndex stat error path=%q err=%v", m.IndexPath, err)
		}
		return true
	}
	if info.Size() <= maxMessageIndexBytesForLoad {
		return true
	}
	debugf("Manager.messageIndex skipped path=%q size=%d maxBytes=%d", m.IndexPath, info.Size(), maxMessageIndexBytesForLoad)
	return false
}

// loadMessages resolves the canonical message list for one session. The
// local transcript mirror is checked FIRST (before any cache/provider read):
// for sources with opaque stores (antigravity) the native provider always
// returns an empty list and an empty list would also be what the sqlite
// message cache holds, so only a mirror-first check can beat the stale-empty
// cache. Sources without a mirror (the common case) pay one failed stat.
// The string result is the transcriptSource metadata for the response DTO
// ("" for the native provider path, "local-mirror" for the mirror path).
func (m *Manager) loadMessages(ctx context.Context, summary SessionSummary, refresh bool) ([]Message, string, error) {
	start := time.Now()
	if mirrorMsgs, ok := mirrorMessagesFor(summary); ok {
		debugf("Manager.loadMessages mirror hit key=%q source=%q id=%q messages=%d duration=%s", summary.Key, summary.Source, summary.ID, len(mirrorMsgs), time.Since(start))
		return mirrorMsgs, TranscriptSourceLocalMirror, nil
	}
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr != nil {
		debugf("Manager.loadMessages sqlite open skipped key=%q path=%q err=%v", summary.Key, m.SQLitePath, sqliteErr)
	}
	if sqliteIdx != nil {
		defer sqliteIdx.Close()
	}
	if !refresh && sqliteIdx != nil {
		messages, ok, err := sqliteIdx.GetMessages(ctx, summary)
		if err != nil {
			debugf("Manager.loadMessages sqlite error key=%q file=%q duration=%s err=%v", summary.Key, summary.FilePath, time.Since(start), err)
		} else if ok {
			debugf("Manager.loadMessages sqlite hit key=%q file=%q messages=%d duration=%s", summary.Key, summary.FilePath, len(messages), time.Since(start))
			return messages, "", nil
		} else {
			debugf("Manager.loadMessages sqlite miss key=%q file=%q duration=%s", summary.Key, summary.FilePath, time.Since(start))
		}
	}
	useMessageIndexCache := m.shouldUseMessageIndexCache()
	if sqliteIdx == nil && !refresh && useMessageIndexCache {
		idx, err := m.openIndex()
		if err == nil {
			defer idx.Close()
			messages, ok, err := idx.GetMessages(ctx, summary)
			if err != nil {
				debugf("Manager.loadMessages index error key=%q file=%q duration=%s err=%v", summary.Key, summary.FilePath, time.Since(start), err)
				return nil, "", err
			}
			if ok {
				debugf("Manager.loadMessages index hit key=%q file=%q messages=%d duration=%s", summary.Key, summary.FilePath, len(messages), time.Since(start))
				return messages, "", nil
			}
			debugf("Manager.loadMessages index miss key=%q file=%q duration=%s", summary.Key, summary.FilePath, time.Since(start))
		} else {
			debugf("Manager.loadMessages index open skipped key=%q file=%q err=%v", summary.Key, summary.FilePath, err)
		}
	} else if !useMessageIndexCache {
		debugf("Manager.loadMessages index read skipped key=%q file=%q", summary.Key, summary.FilePath)
	}
	provider := providerBySource(m.Providers, summary.Source)
	if provider == nil {
		debugf("Manager.loadMessages provider missing key=%q source=%q file=%q", summary.Key, summary.Source, summary.FilePath)
		return nil, "", fmt.Errorf("no provider for source %q", summary.Source)
	}
	providerStart := time.Now()
	debugf("Manager.loadMessages provider start key=%q source=%q file=%q refresh=%v", summary.Key, summary.Source, summary.FilePath, refresh)
	messages, err := provider.LoadMessages(ctx, summary.FilePath)
	if err != nil {
		if os.IsNotExist(err) {
			// Live chat session whose file pi has not flushed yet (pi defers
			// file creation until the first assistant message). Return an empty
			// message list instead of failing the GUI detail request.
			debugf("Manager.loadMessages file missing (pending live session) key=%q file=%q", summary.Key, summary.FilePath)
			return nil, "", nil
		}
		debugf("Manager.loadMessages provider error key=%q source=%q file=%q duration=%s err=%v", summary.Key, summary.Source, summary.FilePath, time.Since(providerStart), err)
		return nil, "", err
	}
	debugf("Manager.loadMessages provider success key=%q source=%q file=%q messages=%d duration=%s", summary.Key, summary.Source, summary.FilePath, len(messages), time.Since(providerStart))
	if sqliteIdx != nil {
		if err := sqliteIdx.SaveMessages(ctx, summary, messages); err != nil {
			debugf("Manager.loadMessages sqlite save skipped key=%q err=%v", summary.Key, err)
		} else {
			debugf("Manager.loadMessages sqlite saved key=%q messages=%d totalDuration=%s", summary.Key, len(messages), time.Since(start))
		}
		return messages, "", nil
	}
	if !useMessageIndexCache {
		debugf("Manager.loadMessages index save skipped key=%q oversizedIndex=true", summary.Key)
		return messages, "", nil
	}
	idx, err := m.openIndex()
	if err == nil {
		defer idx.Close()
		idx.saveMessages(summary, messages)
		_ = idx.save()
		debugf("Manager.loadMessages index saved key=%q messages=%d totalDuration=%s", summary.Key, len(messages), time.Since(start))
	} else {
		debugf("Manager.loadMessages index save skipped key=%q err=%v", summary.Key, err)
	}
	return messages, "", nil
}

func (m *Manager) refreshSummariesInBackground(identifier string) {
	key := m.SQLitePath + "\x00" + m.MetaPath + "\x00" + m.IndexPath
	if !summaryRefreshes.start(key) {
		debugf("Manager.Summary background refresh already running id=%q path=%q", identifier, m.SQLitePath)
		return
	}
	providers := append([]Provider(nil), m.Providers...)
	indexPath := m.IndexPath
	sqlitePath := m.SQLitePath
	metaPath := m.MetaPath
	go func() {
		defer summaryRefreshes.done(key)
		ctx, cancel := context.WithTimeout(context.Background(), backgroundSummaryRefreshTimeout)
		defer cancel()
		manager := NewManagerWithOptions(ManagerOptions{
			Providers:  providers,
			IndexPath:  indexPath,
			SQLitePath: sqlitePath,
			MetaPath:   metaPath,
		})
		summaries, errs, partial := manager.refreshAllSummaries(ctx, ScanOptions{Budget: backgroundSummaryRefreshTimeout})
		if len(errs) > 0 {
			debugf("Manager.Summary background refresh error id=%q path=%q summaries=%d errors=%d firstErr=%v", identifier, sqlitePath, len(summaries), len(errs), errs[0])
			return
		}
		debugf("Manager.Summary background refresh success id=%q path=%q summaries=%d partial=%v", identifier, sqlitePath, len(summaries), partial)
	}()
}

func (r *summaryRefreshTracker) start(key string) bool {
	r.lock.Lock()
	defer r.lock.Unlock()
	if r.inflight == nil {
		r.inflight = make(map[string]bool)
	}
	if r.inflight[key] {
		return false
	}
	r.inflight[key] = true
	return true
}

func (r *summaryRefreshTracker) done(key string) {
	r.lock.Lock()
	defer r.lock.Unlock()
	delete(r.inflight, key)
}

const summaryMissWaitBudget = 1500 * time.Millisecond

func (m *Manager) hasActiveScanFlight() bool {
	key := m.scanKey()
	scanFlights.mu.Lock()
	_, ok := scanFlights.m[key]
	scanFlights.mu.Unlock()
	return ok
}

func (m *Manager) resolveSession(ctx context.Context, identifier string, refresh bool, allowStale bool) (SessionSummary, error) {
	start := time.Now()
	identifier = strings.TrimSpace(identifier)
	if identifier == "" {
		return SessionSummary{}, fmt.Errorf("session id is required")
	}
	// Live GUI chat sessions are resolved from the in-process registry first:
	// a brand-new session has an id (from get_state) long before pi flushes the
	// JSONL (pi defers file creation until the first assistant message), so a
	// scan-based lookup would fail with "session not found" mid-first-turn.
	if !m.remoteOnly() {
		if summary, ok := m.resolveLiveSession(ctx, identifier); ok {
			debugf("Manager.resolveSession live id=%q key=%q source=%q file=%q duration=%s", identifier, summary.Key, summary.Source, summary.FilePath, time.Since(start))
			return summary, nil
		}
	}
	if !refresh {
		// Detail reads (allowStale=false) must see the file's current state so the
		// message cache invalidates; polling reads (Summary, allowStale=true) may
		// answer from a stale row instead of paying for a full scan.
		requireCurrent := !allowStale
		if summary, ok, err := m.resolveSessionFromSQLite(ctx, identifier, requireCurrent); err == nil && ok {
			debugf("Manager.resolveSession sqlite success id=%q key=%q source=%q file=%q duration=%s", identifier, summary.Key, summary.Source, summary.FilePath, time.Since(start))
			return summary, nil
		} else if err != nil {
			debugf("Manager.resolveSession sqlite skipped id=%q duration=%s err=%v", identifier, time.Since(start), err)
		}
	}

	scanWaitCtx := ctx
	var scanCancel context.CancelFunc
	if allowStale && m.hasActiveScanFlight() {
		scanWaitCtx, scanCancel = context.WithTimeout(ctx, summaryMissWaitBudget)
		defer scanCancel()
	}
	summaries, errs, partial := m.refreshAllSummaries(scanWaitCtx, ScanOptions{})
	if len(errs) > 0 && len(summaries) == 0 {
		debugf("Manager.resolveSession scan error id=%q duration=%s err=%v", identifier, time.Since(start), errs[0])
		return SessionSummary{}, errs[0]
	}
	if partial {
		debugf("Manager.resolveSession partial scan id=%q scanned=%d duration=%s", identifier, len(summaries), time.Since(start))
	}
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
	}
	var matches []SessionSummary
	for _, summary := range summaries {
		if ctx.Err() != nil {
			return SessionSummary{}, ctx.Err()
		}
		if summary.Key == identifier || summary.ID == identifier {
			matches = append(matches, summary)
		}
	}
	if len(matches) == 0 {
		debugf("Manager.resolveSession not found id=%q scanned=%d duration=%s", identifier, len(summaries), time.Since(start))
		return SessionSummary{}, fmt.Errorf("session not found: %s", identifier)
	}
	sort.SliceStable(matches, func(i, j int) bool {
		if matches[i].Key == identifier {
			return true
		}
		if matches[j].Key == identifier {
			return false
		}
		if matches[i].ID == identifier {
			return true
		}
		if matches[j].ID == identifier {
			return false
		}
		return summarySortTime(matches[i]) > summarySortTime(matches[j])
	})
	if len(matches) > 1 && matches[0].ID != identifier && matches[0].Key != identifier {
		debugf("Manager.resolveSession ambiguous id=%q matches=%d duration=%s", identifier, len(matches), time.Since(start))
		return SessionSummary{}, fmt.Errorf("session not found: %s", identifier)
	}

	if sqliteErr == nil && sqliteIdx != nil {
		if err := sqliteIdx.ApplyMeta(ctx, &matches[0]); err != nil {
			debugf("Manager.resolveSession sqlite meta apply error key=%q err=%v", matches[0].Key, err)
		}
	}
	meta, _ := m.openMeta()
	if meta != nil {
		defer meta.Close()
		if sqliteIdx == nil {
			meta.Apply(&matches[0])
		}
	}
	debugf("Manager.resolveSession success id=%q key=%q source=%q file=%q scanned=%d matches=%d duration=%s", identifier, matches[0].Key, matches[0].Source, matches[0].FilePath, len(summaries), len(matches), time.Since(start))
	return matches[0], nil
}

// remoteOnly reports whether this manager only serves a remote connection
// (live GUI chat sessions are local to the app host, so the registry does not
// apply to remote-session managers).
func (m *Manager) remoteOnly() bool {
	if len(m.Providers) != 1 {
		return false
	}
	return m.Providers[0].Source() == "remote"
}

// resolveLiveSession upgrades a registered live chat session to disk data as
// soon as the provider has flushed a parseable file; before that it returns
// the provisional summary (Live=true, empty message list). Because the
// upgrade parses only this one file, post-turn GUI refreshes no longer pay
// for a full provider-directory scan.
func (m *Manager) resolveLiveSession(ctx context.Context, identifier string) (SessionSummary, bool) {
	registered, ok := lookupLiveSession(identifier)
	if !ok {
		return SessionSummary{}, false
	}
	if !liveSummaryReady(registered) {
		// Still pending: pi has not created/flushed the file yet.
		m.applySessionMeta(ctx, &registered)
		return registered, true
	}
	provider := providerBySource(m.Providers, registered.Source)
	if provider == nil {
		m.applySessionMeta(ctx, &registered)
		return registered, true
	}
	fileProvider, ok := provider.(SummaryFileProvider)
	if !ok {
		m.applySessionMeta(ctx, &registered)
		return registered, true
	}
	info, err := os.Stat(registered.FilePath)
	if err != nil {
		m.applySessionMeta(ctx, &registered)
		return registered, true
	}
	parsed, parseOK := fileProvider.ParseSummary(ctx, SessionFile{
		Source: registered.Source,
		Path:   registered.FilePath,
		MTime:  info.ModTime().UnixMilli(),
		Size:   info.Size(),
	})
	if !parseOK {
		// File exists but header is not usable yet (partial flush) — stay on
		// the provisional summary rather than failing the GUI request.
		m.applySessionMeta(ctx, &registered)
		return registered, true
	}
	m.applySessionMeta(ctx, &parsed)
	updateLiveSession(parsed)
	// Persist the upgraded summary so later non-live lookups hit the index.
	if sqliteIdx, sqliteErr := m.openSQLiteIndex(); sqliteErr == nil && sqliteIdx != nil {
		if _, saveErrs := sqliteIdx.SaveScannedSummaries(ctx, []SessionSummary{parsed}, false); len(saveErrs) > 0 {
			debugf("Manager.resolveLiveSession sqlite save error key=%q firstErr=%v", parsed.Key, saveErrs[0])
		}
		sqliteIdx.Close()
	}
	return parsed, true
}

// applySessionMeta overlays user metadata (title/note/tags/marked) onto a
// summary, preferring SQLite and falling back to the JSON meta store.
func (m *Manager) applySessionMeta(ctx context.Context, summary *SessionSummary) {
	sqliteIdx, sqliteErr := m.openSQLiteIndex()
	if sqliteErr == nil && sqliteIdx != nil {
		defer sqliteIdx.Close()
		m.applySessionMetaWithIndex(ctx, sqliteIdx, summary)
		return
	}
	meta, _ := m.openMeta()
	if meta != nil {
		defer meta.Close()
		meta.Apply(summary)
	}
}

// applySessionMetaWithIndex applies the meta layer (marked/note/title/tags/
// props) to summary through an already-open index handle, so a batch resolving
// N live-registry summaries does not open+close the SQLite index N times
// (INBOX L88: 40+ opens per `session live` call). The caller owns the handle.
func (m *Manager) applySessionMetaWithIndex(ctx context.Context, sqliteIdx *SQLiteIndex, summary *SessionSummary) {
	if sqliteIdx == nil {
		return
	}
	if err := sqliteIdx.ApplyMeta(ctx, summary); err != nil {
		debugf("Manager.applySessionMeta sqlite apply error key=%q err=%v", summary.Key, err)
	}
}

// resolveSessionForMetaWrite 解析会话用于「写元数据」（note / title / mark / tags）场景。
//
// 与 resolveSession 的区别：元数据写入不依赖会话内容是否最新，因此优先直接按
// key 从 SQLite 命中，跳过 cachedSummaryFileIsCurrent 的文件 mtime/size 校验。
// 这一步很关键：会话文件正被 agent 写入时 mtime 会漂移，旧逻辑校验失败后退化
// 成全量 ScanSummaries，正是 Note/Tag 保存超时的根因。
func (m *Manager) resolveSessionForMetaWrite(ctx context.Context, identifier string) (SessionSummary, error) {
	identifier = strings.TrimSpace(identifier)
	if identifier == "" {
		return SessionSummary{}, fmt.Errorf("session id is required")
	}
	sqliteIdx, err := m.openSQLiteIndex()
	if err == nil && sqliteIdx != nil {
		summary, getErr := sqliteIdx.GetSession(ctx, identifier)
		_ = sqliteIdx.Close()
		if getErr == nil && strings.TrimSpace(summary.Key) != "" {
			return summary, nil
		}
	}
	return m.resolveSession(ctx, identifier, false, false)
}

func (m *Manager) resolveSessionFromSQLite(ctx context.Context, identifier string, requireCurrent bool) (SessionSummary, bool, error) {
	sqliteIdx, err := m.openSQLiteIndex()
	if err != nil {
		return SessionSummary{}, false, err
	}
	defer sqliteIdx.Close()
	if requireCurrent {
		hasScan, err := sqliteIdx.HasSummaryScan(ctx)
		if err != nil {
			return SessionSummary{}, false, err
		}
		if !hasScan {
			return SessionSummary{}, false, nil
		}
	}
	summary, err := sqliteIdx.GetSession(ctx, identifier)
	if err != nil {
		return SessionSummary{}, false, nil
	}
	if requireCurrent && !cachedSummaryFileIsCurrent(summary) {
		return SessionSummary{}, false, nil
	}
	return summary, true, nil
}

func cachedSummaryFileIsCurrent(summary SessionSummary) bool {
	filePath := strings.TrimSpace(summary.FilePath)
	if filePath == "" || strings.HasPrefix(filePath, "remote:") {
		return true
	}
	info, err := os.Stat(filePath)
	if err != nil {
		return false
	}
	return info.ModTime().UnixMilli() == summary.MTime && info.Size() == summary.Size
}

func moveSessionFileToDeleted(ctx context.Context, summary SessionSummary) (string, error) {
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	srcPath := filepath.Clean(summary.FilePath)
	if _, err := os.Stat(srcPath); err != nil {
		return "", err
	}
	destDir := filepath.Join(DefaultDeletedDir(), sanitizePathPart(summary.Source), time.Now().Format("2006-01-02"))
	if err := os.MkdirAll(destDir, 0700); err != nil {
		return "", err
	}
	base := filepath.Base(srcPath)
	if strings.TrimSpace(base) == "" || base == "." || base == string(filepath.Separator) {
		base = sanitizePathPart(summary.ID) + ".jsonl"
	}
	destPath := uniqueDeletedPath(filepath.Join(destDir, base))
	if err := os.Rename(srcPath, destPath); err == nil {
		return destPath, nil
	}
	if err := copyFile(srcPath, destPath); err != nil {
		return "", err
	}
	if err := os.Remove(srcPath); err != nil {
		return "", err
	}
	return destPath, nil
}

func uniqueDeletedPath(path string) string {
	if _, err := os.Stat(path); os.IsNotExist(err) {
		return path
	}
	ext := filepath.Ext(path)
	stem := strings.TrimSuffix(path, ext)
	for i := 1; ; i++ {
		candidate := fmt.Sprintf("%s-%d%s", stem, i, ext)
		if _, err := os.Stat(candidate); os.IsNotExist(err) {
			return candidate
		}
	}
}

func copyFile(srcPath string, destPath string) error {
	src, err := os.Open(srcPath)
	if err != nil {
		return err
	}
	defer src.Close()
	dest, err := os.OpenFile(destPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	if _, err := io.Copy(dest, src); err != nil {
		_ = dest.Close()
		return err
	}
	return dest.Close()
}

func sanitizePathPart(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return "unknown"
	}
	var b strings.Builder
	for _, r := range value {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '_' || r == '.' {
			b.WriteRune(r)
		} else {
			b.WriteByte('_')
		}
	}
	if b.Len() == 0 {
		return "unknown"
	}
	return b.String()
}
