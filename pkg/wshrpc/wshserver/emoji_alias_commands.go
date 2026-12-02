// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/aisessions"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Emoji alias dictionary handlers (N-1201-emoji-alias-surface). The dictionary
// is the GLOBAL personal emoji word list ("what does this emoji mean to me"),
// shared by every window, the `wsh emoji alias` CLI and the
// snorkeling_emoji_alias_* MCP tools. It is NOT session-scoped — do not graft
// these onto the SessionEmoji* family.

// EmojiAliasGetCommand reads one emoji's alias record (Found=false when unset).
func (ws *WshServer) EmojiAliasGetCommand(ctx context.Context, data wshrpc.EmojiAliasGetRequest) (*wshrpc.EmojiAliasGetResult, error) {
	char, err := emojiAliasRequiredChar(data.Char)
	if err != nil {
		return nil, err
	}
	entry, found, err := emojiAliasManager().EmojiAliasGet(ctx, char)
	if err != nil {
		return nil, err
	}
	return &wshrpc.EmojiAliasGetResult{
		Found:     found,
		Char:      entry.Char,
		Aliases:   entry.Aliases,
		Note:      entry.Note,
		UpdatedAt: entry.UpdatedAt,
	}, nil
}

// EmojiAliasSetCommand overwrites one emoji's alias record. Whole-row
// overwrite (no merge semantics — the dictionary is a low-frequency personal
// list; last write wins). Validation runs before DryRun so a dry-run report is
// exactly what a real write would store (except the timestamp).
func (ws *WshServer) EmojiAliasSetCommand(ctx context.Context, data wshrpc.EmojiAliasSetRequest) (*wshrpc.EmojiAliasSetResult, error) {
	char, err := emojiAliasRequiredChar(data.Char)
	if err != nil {
		return nil, err
	}
	aliases, err := aisessions.NormalizeEmojiAliasList(data.Aliases)
	if err != nil {
		return nil, err
	}
	note, truncated := aisessions.NormalizeEmojiAliasNote(data.Note)
	result := &wshrpc.EmojiAliasSetResult{
		Char:      char,
		Aliases:   aliases,
		Note:      note,
		DryRun:    data.DryRun,
		Truncated: truncated,
	}
	// Empty aliases + empty note is the "remove" write (UI parity).
	if len(aliases) == 0 && note == "" {
		if data.DryRun {
			_, found, err := emojiAliasManager().EmojiAliasGet(ctx, char)
			if err != nil {
				return nil, err
			}
			result.Removed = found
			return result, nil
		}
		removed, err := emojiAliasManager().EmojiAliasRemove(ctx, char)
		if err != nil {
			return nil, err
		}
		result.Removed = removed
		return result, nil
	}
	if data.DryRun {
		return result, nil
	}
	entry, _, err := emojiAliasManager().EmojiAliasSet(ctx, char, aliases, note)
	if err != nil {
		return nil, err
	}
	result.Aliases = entry.Aliases
	result.Note = entry.Note
	result.UpdatedAt = entry.UpdatedAt
	return result, nil
}

// EmojiAliasRemoveCommand deletes one emoji's alias record (Removed=false when
// nothing was there — an idempotent no-op).
func (ws *WshServer) EmojiAliasRemoveCommand(ctx context.Context, data wshrpc.EmojiAliasRemoveRequest) (*wshrpc.EmojiAliasRemoveResult, error) {
	char, err := emojiAliasRequiredChar(data.Char)
	if err != nil {
		return nil, err
	}
	if data.DryRun {
		_, found, err := emojiAliasManager().EmojiAliasGet(ctx, char)
		if err != nil {
			return nil, err
		}
		return &wshrpc.EmojiAliasRemoveResult{Char: char, Removed: found, DryRun: true}, nil
	}
	removed, err := emojiAliasManager().EmojiAliasRemove(ctx, char)
	if err != nil {
		return nil, err
	}
	return &wshrpc.EmojiAliasRemoveResult{Char: char, Removed: removed}, nil
}

// EmojiAliasListCommand returns the whole dictionary, sorted by char.
func (ws *WshServer) EmojiAliasListCommand(ctx context.Context, _ wshrpc.EmojiAliasListRequest) (*wshrpc.EmojiAliasListResult, error) {
	entries, err := emojiAliasManager().EmojiAliasAll(ctx)
	if err != nil {
		return nil, err
	}
	items := make([]wshrpc.EmojiAliasItem, len(entries))
	for i, entry := range entries {
		items[i] = wshrpc.EmojiAliasItem{
			Char:      entry.Char,
			Aliases:   entry.Aliases,
			Note:      entry.Note,
			UpdatedAt: entry.UpdatedAt,
		}
	}
	return &wshrpc.EmojiAliasListResult{Aliases: items, Count: len(items)}, nil
}

func emojiAliasManager() *aisessions.Manager {
	return aisessions.NewManager("", nil)
}

func emojiAliasRequiredChar(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", fmt.Errorf("emoji is required")
	}
	normalized, err := aisessions.NormalizeEmoji(trimmed)
	if err != nil {
		return "", err
	}
	return normalized, nil
}
