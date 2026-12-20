// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/commontextstore"
	"github.com/wavetermdev/waveterm/pkg/hero"
	"github.com/wavetermdev/waveterm/pkg/hub"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// hubManagerFn is the manager indirection. Production resolves mounted sources
// from wconfig (CommonText read-only + Hero Memory + configured external
// Markdown files); tests swap it to verify the RPC surface offline.
var hubManagerFn = buildDefaultHubManager

func hubManager() (*hub.Manager, error) {
	return hubManagerFn()
}

type commonTextStoreBridge struct{}

func (b *commonTextStoreBridge) ListCards(ctx context.Context) ([]hub.CommonTextCard, error) {
	items, err := commontextstore.List(ctx, commontextstore.ListOptions{IncludePending: true})
	if err != nil {
		return nil, err
	}
	out := make([]hub.CommonTextCard, 0, len(items))
	for _, item := range items {
		var kind, name string
		if item.CreatedBy != nil {
			kind = item.CreatedBy.Kind
			name = item.CreatedBy.Name
		}
		out = append(out, hub.CommonTextCard{
			ID:            item.Id,
			Title:         item.Title,
			Text:          item.Text,
			Tags:          append([]string(nil), item.Tags...),
			PendingReview: item.PendingReview,
			CreatedByKind: kind,
			CreatedByName: name,
			UpdatedAt:     int64(item.UpdatedAt),
			Rev:           item.Rev,
		})
	}
	return out, nil
}

// ApprovePending / RejectPending keep the PendingReview one-way invariant in
// pkg/commontextstore intact: RPC/backend paths never clear PendingReview.
func (b *commonTextStoreBridge) ApprovePending(_ context.Context, _ string) error {
	return fmt.Errorf("commontext pending cards must be approved from the desktop UI")
}

func (b *commonTextStoreBridge) RejectPending(_ context.Context, _ string) error {
	return fmt.Errorf("commontext pending cards must be dismissed from the desktop UI")
}

func expandHubSourcePath(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "~" || strings.HasPrefix(trimmed, "~/") || strings.HasPrefix(trimmed, "~\\") {
		if home, err := os.UserHomeDir(); err == nil && home != "" {
			if trimmed == "~" {
				return home
			}
			return filepath.Join(home, trimmed[2:])
		}
	}
	return trimmed
}

func resolveHubHeroRoot(settings wconfig.SettingsType) string {
	if envRoot := strings.TrimSpace(os.Getenv("HERO_ROOT")); envRoot != "" {
		return envRoot
	}
	if cfgRoot := strings.TrimSpace(settings.HeroRootDir); cfgRoot != "" {
		return expandHubSourcePath(cfgRoot)
	}
	if resolved, err := hero.ResolveRoot(""); err == nil {
		return resolved
	}
	return ""
}

func buildDefaultHubManager() (*hub.Manager, error) {
	cfg := wconfig.GetWatcher().GetFullConfig()
	adapters := []hub.SourceAdapter{
		hub.NewCommonTextBridge(&commonTextStoreBridge{}),
	}
	if heroRoot := resolveHubHeroRoot(cfg.Settings); heroRoot != "" {
		adapters = append(adapters, hub.NewHeroMemoryAdapter(heroRoot))
	}
	for _, src := range cfg.Settings.HubSources {
		if src.Disabled {
			continue
		}
		id := strings.TrimSpace(src.ID)
		path := expandHubSourcePath(src.Path)
		if id == "" || path == "" {
			continue
		}
		kind := strings.TrimSpace(src.Kind)
		if kind != "" && kind != "project-inbox" && kind != "project-md" {
			continue
		}
		adapters = append(adapters, hub.NewProjectMarkdownAdapter(hub.ProjectSourceConfig{
			ID:      id,
			Name:    src.Name,
			Project: src.Project,
			Path:    path,
		}))
	}
	return hub.NewManager(hub.DefaultAuditPath(), adapters...), nil
}

// ---------------------------------------------------------------------------
// conversions between pkg/hub types and flat RPC DTOs
// ---------------------------------------------------------------------------

func hubSourceSpecToRPC(s hub.SourceSpec) wshrpc.HubSourceSpec {
	return wshrpc.HubSourceSpec{
		Id:        s.ID,
		Name:      s.Name,
		Short:     s.Short,
		Kind:      s.Kind,
		Ownership: s.Ownership,
		Project:   s.Project,
		Path:      s.Path,
		Parser:    s.Parser,
		Writeback: s.Writeback,
		Count:     s.Count,
	}
}

func hubDiffToRPC(d *hub.WritebackDiff) *wshrpc.HubWritebackDiff {
	if d == nil {
		return nil
	}
	return &wshrpc.HubWritebackDiff{
		File:   d.File,
		Before: d.Before,
		After:  d.After,
	}
}

func hubActionsToRPC(actions []hub.ActionDef) []wshrpc.HubActionDef {
	if len(actions) == 0 {
		return nil
	}
	out := make([]wshrpc.HubActionDef, 0, len(actions))
	for _, a := range actions {
		out = append(out, wshrpc.HubActionDef{
			Key:          a.Key,
			Label:        a.Label,
			Primary:      a.Primary,
			Danger:       a.Danger,
			NextStatus:   a.NextStatus,
			TriggersHero: a.TriggersHero,
		})
	}
	return out
}

func hubRecordToRPC(r hub.Record) wshrpc.HubRecord {
	return wshrpc.HubRecord{
		Id:            r.ID,
		Title:         r.Title,
		Type:          r.Type,
		SourceId:      r.SourceID,
		Project:       r.Project,
		HeroId:        r.HeroID,
		Status:        r.Status,
		Risk:          r.Risk,
		PendingReview: r.PendingReview,
		SourceUri:     r.SourceURI,
		LineHash:      r.LineHash,
		Rev:           r.Rev,
		Summary:       r.Summary,
		Body:          r.Body,
		Diff:          hubDiffToRPC(r.Diff),
		Tags:          append([]string(nil), r.Tags...),
		UpdatedAt:     r.UpdatedAt,
		Actions:       hubActionsToRPC(r.Actions),
	}
}

// ---------------------------------------------------------------------------
// WshServer RPC handlers
// ---------------------------------------------------------------------------

func (ws *WshServer) HubSourcesCommand(ctx context.Context) ([]wshrpc.HubSourceSpec, error) {
	mgr, err := hubManager()
	if err != nil {
		return nil, err
	}
	specs, err := mgr.Sources(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]wshrpc.HubSourceSpec, 0, len(specs))
	for _, s := range specs {
		out = append(out, hubSourceSpecToRPC(s))
	}
	return out, nil
}

func (ws *WshServer) HubListCommand(ctx context.Context, data wshrpc.HubListRequest) ([]wshrpc.HubRecord, error) {
	mgr, err := hubManager()
	if err != nil {
		return nil, err
	}
	recs, err := mgr.List(ctx, hub.ListFilter{
		SourceID:    strings.TrimSpace(data.SourceId),
		Project:     strings.TrimSpace(data.Project),
		Type:        strings.TrimSpace(data.Type),
		Status:      strings.TrimSpace(data.Status),
		HeroID:      strings.TrimSpace(data.HeroId),
		PendingOnly: data.PendingOnly,
		Query:       strings.TrimSpace(data.Query),
	})
	if err != nil {
		return nil, err
	}
	out := make([]wshrpc.HubRecord, 0, len(recs))
	for _, r := range recs {
		out = append(out, hubRecordToRPC(r))
	}
	return out, nil
}

func (ws *WshServer) HubActCommand(ctx context.Context, data wshrpc.HubApplyRequest) (*wshrpc.HubApplyResult, error) {
	if strings.TrimSpace(data.RecordId) == "" {
		return nil, fmt.Errorf("E_USAGE: recordId is required")
	}
	if strings.TrimSpace(data.ActionKey) == "" {
		return nil, fmt.Errorf("E_USAGE: actionKey is required")
	}
	mgr, err := hubManager()
	if err != nil {
		return nil, err
	}
	res, err := mgr.Apply(ctx, hub.ApplyRequest{
		RecordID:     strings.TrimSpace(data.RecordId),
		ActionKey:    strings.TrimSpace(data.ActionKey),
		HeroID:       strings.TrimSpace(data.HeroId),
		EditText:     data.EditText,
		ExpectedHash: strings.TrimSpace(data.ExpectedHash),
		ExpectedRev:  data.ExpectedRev,
		Actor:        strings.TrimSpace(data.Actor),
		Confirm:      data.Confirm,
	})
	if err != nil {
		return nil, err
	}
	return &wshrpc.HubApplyResult{
		RecordId:  res.RecordID,
		SourceId:  res.SourceID,
		ActionKey: res.ActionKey,
		DryRun:    res.DryRun,
		Changed:   res.Changed,
		Status:    res.Status,
		SourceUri: res.SourceURI,
		Diff:      hubDiffToRPC(res.Diff),
	}, nil
}
