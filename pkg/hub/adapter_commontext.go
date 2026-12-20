// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"context"
	"fmt"
	"strings"
	"time"
)

// CommonTextCard is the minimal projection of a db_common_text row needed by the Hub.
type CommonTextCard struct {
	ID            string
	Title         string
	Text          string
	Tags          []string
	PendingReview bool
	CreatedByKind string
	CreatedByName string
	UpdatedAt     int64
	Rev           float64
}

// CommonTextStore decouples pkg/hub from wstore/commontextstore so unit tests
// can exercise the bridge without touching a live SQLite database.
type CommonTextStore interface {
	ListCards(ctx context.Context) ([]CommonTextCard, error)
	ApprovePending(ctx context.Context, id string) error
	RejectPending(ctx context.Context, id string) error
}

// CommonTextBridge exposes CommonText formal cards and PendingReview agent
// cards as unified Hub records.
type CommonTextBridge struct {
	store CommonTextStore
}

// NewCommonTextBridge wraps a CommonTextStore as a managed native Hub source.
func NewCommonTextBridge(store CommonTextStore) *CommonTextBridge {
	return &CommonTextBridge{store: store}
}

func (b *CommonTextBridge) Spec() SourceSpec {
	return SourceSpec{
		ID:        "src-commontext",
		Name:      "CommonText 内置库",
		Short:     "CommonText",
		Kind:      SourceKindNative,
		Ownership: OwnershipManaged,
		Project:   "全局",
		Path:      "db_common_text (SQLite)",
		Parser:    "sqlite-records",
		Writeback: "via commontextstore (PendingReview human gate)",
	}
}

func (b *CommonTextBridge) List(ctx context.Context) ([]Record, error) {
	if b.store == nil {
		return nil, nil
	}
	cards, err := b.store.ListCards(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]Record, 0, len(cards))
	for _, c := range cards {
		status := StatusDone
		risk := ""
		var diff *WritebackDiff
		if c.PendingReview {
			status = StatusPending
			risk = RiskLow
			diff = &WritebackDiff{
				File:   "db_common_text (SQLite)",
				Before: "pending_review = true (hidden from normal list & sync)",
				After:  "pending_review = false (formal card + sync enabled)",
			}
		}
		updated := ""
		if c.UpdatedAt > 0 {
			updated = time.UnixMilli(c.UpdatedAt).UTC().Format(time.RFC3339)
		}
		rec := Record{
			ID:            "ct:" + c.ID,
			Title:         nonEmpty(c.Title, firstLine(c.Text)),
			Type:          TypeText,
			SourceID:      "src-commontext",
			Project:       "全局",
			HeroID:        c.CreatedByName,
			Status:        status,
			Risk:          risk,
			PendingReview: c.PendingReview,
			SourceURI:     "db_common_text#" + c.ID,
			Rev:           int64(c.Rev),
			Summary:       firstLine(c.Text),
			Body:          c.Text,
			Diff:          diff,
			Tags:          append([]string(nil), c.Tags...),
			UpdatedAt:     updated,
		}
		rec.Actions = ActionsFor(rec)
		out = append(out, rec)
	}
	return out, nil
}

func (b *CommonTextBridge) Apply(ctx context.Context, rec Record, req ApplyRequest) (*ApplyResult, error) {
	if b.store == nil {
		return nil, fmt.Errorf("%w: commontext store not wired", ErrNotFound)
	}
	cardID, ok := strings.CutPrefix(rec.ID, "ct:")
	if !ok {
		return nil, fmt.Errorf("%w: invalid commontext record id %q", ErrNotFound, rec.ID)
	}
	nextStatus := StatusDone
	if req.ActionKey == "reject" {
		nextStatus = StatusRejected
	}
	res := &ApplyResult{
		RecordID:  rec.ID,
		SourceID:  "src-commontext",
		ActionKey: req.ActionKey,
		DryRun:    !req.Confirm,
		Changed:   rec.PendingReview && rec.Status == StatusPending,
		Status:    nextStatus,
		SourceURI: rec.SourceURI,
		Diff:      rec.Diff,
	}
	if !req.Confirm {
		return res, nil
	}
	switch req.ActionKey {
	case "approve_text":
		if err := b.store.ApprovePending(ctx, cardID); err != nil {
			return nil, err
		}
		return res, nil
	case "reject":
		if err := b.store.RejectPending(ctx, cardID); err != nil {
			return nil, err
		}
		return res, nil
	default:
		return nil, fmt.Errorf("%w: %s", ErrInvalidAction, req.ActionKey)
	}
}

func firstLine(s string) string {
	for _, line := range strings.Split(strings.ReplaceAll(s, "\r\n", "\n"), "\n") {
		if t := strings.TrimSpace(line); t != "" {
			return t
		}
	}
	return ""
}
