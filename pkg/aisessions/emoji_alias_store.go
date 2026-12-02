// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
	"unicode"
)

// Emoji alias dictionary (全局个人词表). One row per emoji char: the user's own
// search words for that emoji plus an optional note. Scope is deliberately
// GLOBAL — the same personal dictionary every window, every CLI/MCP call and
// every emoji picker shares. Not per session, not per provider (mirrors the TS
// store's scope decision in frontend/app/element/markdown-transform/emoji-aliases.ts).
//
// Constraints mirror the TS `normalizeAliases` / `normalizeNote` rules so both
// runtimes accept exactly the same inputs; the shared vectors live in
// fixtures/emoji-alias-golden.json and both sides test against them. Where the
// two sides intentionally differ (TS silently truncates over-limit lists, the
// Go side rejects them — external writers must know a write was partial), the
// case is covered by each side's own unit tests instead of the shared vectors.
const (
	// EmojiAliasMaxCount is the maximum number of aliases per emoji.
	EmojiAliasMaxCount = 12
	// EmojiAliasMaxLength is the maximum length of one alias, in runes.
	EmojiAliasMaxLength = 24
	// EmojiAliasMaxNoteLength is the maximum length of the note, in runes.
	EmojiAliasMaxNoteLength = 80
)

// ErrEmojiAliasCount is returned when a write carries more than
// EmojiAliasMaxCount effective (non-empty, de-duplicated) aliases.
var ErrEmojiAliasCount = errors.New("emoji aliases: too many")

// ErrEmojiAliasLength is returned when a single alias exceeds
// EmojiAliasMaxLength runes.
var ErrEmojiAliasLength = errors.New("emoji alias: too long")

// EmojiAliasEntry is one emoji's alias record (storage shape).
type EmojiAliasEntry struct {
	Char      string
	Aliases   []string
	Note      string
	UpdatedAt int64
}

// collapseEmojiAliasSpace mirrors the TS `.replace(/\s+/g, " ")`: every
// whitespace run becomes a single plain space.
func collapseEmojiAliasSpace(s string) string {
	var b strings.Builder
	space := false
	for _, r := range s {
		if unicode.IsSpace(r) {
			space = true
			continue
		}
		if space && b.Len() > 0 {
			b.WriteByte(' ')
		}
		space = false
		b.WriteRune(r)
	}
	return b.String()
}

// NormalizeEmojiAliasList normalizes alias candidates: trim, collapse inner
// whitespace, drop empties, de-duplicate case-insensitively while keeping the
// first spelling, and enforce the count/length caps. Unlike the TS twin (which
// silently truncates — a UI convenience), this errors on over-limit input:
// external writers (CLI/MCP) must hear that their write was over the budget,
// not have it silently half-dropped.
func NormalizeEmojiAliasList(raw []string) ([]string, error) {
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, len(raw))
	for _, item := range raw {
		trimmed := collapseEmojiAliasSpace(strings.TrimSpace(item))
		if trimmed == "" {
			continue
		}
		if len([]rune(trimmed)) > EmojiAliasMaxLength {
			return nil, fmt.Errorf("%w: %q exceeds %d chars", ErrEmojiAliasLength, trimmed, EmojiAliasMaxLength)
		}
		key := strings.ToLower(trimmed)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, trimmed)
	}
	if len(out) > EmojiAliasMaxCount {
		return nil, fmt.Errorf("%w: %d effective aliases, max %d", ErrEmojiAliasCount, len(out), EmojiAliasMaxCount)
	}
	return out, nil
}

// NormalizeEmojiAliasNote trims and collapses the note, truncating at
// EmojiAliasMaxNoteLength runes (silent, same as the TS twin — the note is a
// display-only field, partial is acceptable). Returns the note and whether it
// was truncated.
func NormalizeEmojiAliasNote(note string) (string, bool) {
	trimmed := collapseEmojiAliasSpace(strings.TrimSpace(note))
	runes := []rune(trimmed)
	if len(runes) <= EmojiAliasMaxNoteLength {
		return trimmed, false
	}
	return string(runes[:EmojiAliasMaxNoteLength]), true
}

// GetEmojiAlias reads one emoji's alias record. found=false means the emoji has
// no aliases yet (not an error).
func (idx *SQLiteIndex) GetEmojiAlias(ctx context.Context, char string) (EmojiAliasEntry, bool, error) {
	normalized, err := NormalizeEmoji(char)
	if err != nil {
		return EmojiAliasEntry{}, false, err
	}
	var aliasesJSON string
	var note string
	var updatedAt int64
	err = idx.db.QueryRowxContext(ctx, `SELECT aliases_json, note, updated_at FROM ai_emoji_alias WHERE char = ?`, normalized).
		Scan(&aliasesJSON, &note, &updatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return EmojiAliasEntry{Char: normalized}, false, nil
		}
		return EmojiAliasEntry{}, false, err
	}
	var aliases []string
	if err := json.Unmarshal([]byte(aliasesJSON), &aliases); err != nil {
		return EmojiAliasEntry{}, false, fmt.Errorf("decode emoji alias %q: %w", normalized, err)
	}
	return EmojiAliasEntry{Char: normalized, Aliases: aliases, Note: note, UpdatedAt: updatedAt}, true, nil
}

// SetEmojiAlias writes one emoji's alias record (whole-row overwrite, no merge
// semantics — the dictionary is a low-frequency personal list; last write wins,
// matching the TS store's persist()). An empty alias list with an empty note
// removes the row (same rule the TS store applies on write). Returns the
// resulting entry, whether the note was truncated, and an error for invalid
// input (char must be a single emoji grapheme; alias list over the caps).
func (idx *SQLiteIndex) SetEmojiAlias(ctx context.Context, char string, aliases []string, note string) (EmojiAliasEntry, bool, error) {
	normalized, err := NormalizeEmoji(char)
	if err != nil {
		return EmojiAliasEntry{}, false, err
	}
	normalizedAliases, err := NormalizeEmojiAliasList(aliases)
	if err != nil {
		return EmojiAliasEntry{}, false, err
	}
	normalizedNote, truncated := NormalizeEmojiAliasNote(note)
	if len(normalizedAliases) == 0 && normalizedNote == "" {
		// Empty aliases + empty note is the "remove" write (TS parity).
		_, err := idx.RemoveEmojiAlias(ctx, normalized)
		return EmojiAliasEntry{Char: normalized}, truncated, err
	}
	aliasesJSON, err := json.Marshal(normalizedAliases)
	if err != nil {
		return EmojiAliasEntry{}, false, err
	}
	now := time.Now().UnixMilli()
	if _, err := idx.db.ExecContext(ctx, `INSERT INTO ai_emoji_alias(char, aliases_json, note, updated_at)
		VALUES(?, ?, ?, ?)
		ON CONFLICT(char) DO UPDATE SET
			aliases_json = excluded.aliases_json,
			note = excluded.note,
			updated_at = excluded.updated_at`,
		normalized, string(aliasesJSON), normalizedNote, now); err != nil {
		return EmojiAliasEntry{}, false, err
	}
	return EmojiAliasEntry{Char: normalized, Aliases: normalizedAliases, Note: normalizedNote, UpdatedAt: now}, truncated, nil
}

// RemoveEmojiAlias deletes one emoji's alias record. removed=false is a no-op.
func (idx *SQLiteIndex) RemoveEmojiAlias(ctx context.Context, char string) (bool, error) {
	normalized, err := NormalizeEmoji(char)
	if err != nil {
		return false, err
	}
	result, err := idx.db.ExecContext(ctx, `DELETE FROM ai_emoji_alias WHERE char = ?`, normalized)
	if err != nil {
		return false, err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

// AllEmojiAliases returns the whole dictionary sorted by char (deterministic
// order for the CLI/MCP list surfaces).
func (idx *SQLiteIndex) AllEmojiAliases(ctx context.Context) ([]EmojiAliasEntry, error) {
	rows, err := idx.db.QueryxContext(ctx, `SELECT char, aliases_json, note, updated_at FROM ai_emoji_alias ORDER BY char`)
	if err != nil {
		return nil, err
	}
	defer func() {
		_ = rows.Close()
	}()
	out := make([]EmojiAliasEntry, 0)
	for rows.Next() {
		var entry EmojiAliasEntry
		var aliasesJSON string
		if err := rows.Scan(&entry.Char, &aliasesJSON, &entry.Note, &entry.UpdatedAt); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(aliasesJSON), &entry.Aliases); err != nil {
			return nil, fmt.Errorf("decode emoji alias %q: %w", entry.Char, err)
		}
		out = append(out, entry)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Char < out[j].Char })
	return out, nil
}

// ---- Manager-level wrappers (open the shared index per call, like EmojiPrefs) ----

// EmojiAliasGet reads one emoji's alias record via the shared index.
func (m *Manager) EmojiAliasGet(ctx context.Context, char string) (EmojiAliasEntry, bool, error) {
	idx, err := m.openSQLiteIndex()
	if err != nil {
		return EmojiAliasEntry{}, false, fmt.Errorf("read emoji alias: %w", err)
	}
	defer func() {
		_ = idx.Close()
	}()
	return idx.GetEmojiAlias(ctx, char)
}

// EmojiAliasSet writes one emoji's alias record via the shared index.
func (m *Manager) EmojiAliasSet(ctx context.Context, char string, aliases []string, note string) (EmojiAliasEntry, bool, error) {
	idx, err := m.openSQLiteIndex()
	if err != nil {
		return EmojiAliasEntry{}, false, fmt.Errorf("write emoji alias: %w", err)
	}
	defer func() {
		_ = idx.Close()
	}()
	return idx.SetEmojiAlias(ctx, char, aliases, note)
}

// EmojiAliasRemove deletes one emoji's alias record via the shared index.
func (m *Manager) EmojiAliasRemove(ctx context.Context, char string) (bool, error) {
	idx, err := m.openSQLiteIndex()
	if err != nil {
		return false, fmt.Errorf("remove emoji alias: %w", err)
	}
	defer func() {
		_ = idx.Close()
	}()
	return idx.RemoveEmojiAlias(ctx, char)
}

// EmojiAliasAll returns the whole alias dictionary via the shared index.
func (m *Manager) EmojiAliasAll(ctx context.Context) ([]EmojiAliasEntry, error) {
	idx, err := m.openSQLiteIndex()
	if err != nil {
		return nil, fmt.Errorf("read emoji aliases: %w", err)
	}
	defer func() {
		_ = idx.Close()
	}()
	return idx.AllEmojiAliases(ctx)
}
