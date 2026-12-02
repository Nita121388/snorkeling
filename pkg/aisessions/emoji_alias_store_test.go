// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// ---- normalization ------------------------------------------------------------------

func TestNormalizeEmojiAliasListBasics(t *testing.T) {
	cases := []struct {
		name  string
		input []string
		want  []string
	}{
		{"trim", []string{"  done "}, []string{"done"}},
		{"drop empties", []string{"", "  ", "\t"}, nil},
		{"dedupe case-insensitively keeps first", []string{"Done", "done", "DONE"}, []string{"Done"}},
		{"collapse inner whitespace", []string{"code   review"}, []string{"code review"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := NormalizeEmojiAliasList(tc.input)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if len(got) != len(tc.want) {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
			for i := range got {
				if got[i] != tc.want[i] {
					t.Fatalf("got %v, want %v", got, tc.want)
				}
			}
		})
	}
}

// TestNormalizeEmojiAliasListRejectsOverLimit is the Go-only half of the
// contract: external writers are told their input was over budget instead of
// having it silently clipped (the TS UI twin truncates).
func TestNormalizeEmojiAliasListRejectsOverLimit(t *testing.T) {
	many := make([]string, 0, EmojiAliasMaxCount+1)
	for i := 0; i < EmojiAliasMaxCount+1; i++ {
		many = append(many, "a")
	}
	// Duplicates collapse, so the raw length alone must not trip the error.
	if _, err := NormalizeEmojiAliasList(many); err != nil {
		t.Fatalf("duplicates should collapse before the count check: %v", err)
	}
	distinct := make([]string, 0, EmojiAliasMaxCount+1)
	for i := 0; i < EmojiAliasMaxCount+1; i++ {
		distinct = append(distinct, "a"+strings.Repeat("x", i))
	}
	_, err := NormalizeEmojiAliasList(distinct)
	if !errors.Is(err, ErrEmojiAliasCount) {
		t.Fatalf("want ErrEmojiAliasCount, got %v", err)
	}

	long := strings.Repeat("x", EmojiAliasMaxLength+1)
	_, err = NormalizeEmojiAliasList([]string{long})
	if !errors.Is(err, ErrEmojiAliasLength) {
		t.Fatalf("want ErrEmojiAliasLength, got %v", err)
	}
	// Exactly at the length cap is accepted.
	if _, err := NormalizeEmojiAliasList([]string{strings.Repeat("x", EmojiAliasMaxLength)}); err != nil {
		t.Fatalf("at-cap alias should be accepted: %v", err)
	}
}

func TestNormalizeEmojiAliasNote(t *testing.T) {
	note, truncated := NormalizeEmojiAliasNote("  a   b  ")
	if note != "a b" || truncated {
		t.Fatalf("got %q truncated=%v", note, truncated)
	}
	long := strings.Repeat("x", EmojiAliasMaxNoteLength+5)
	note, truncated = NormalizeEmojiAliasNote(long)
	if !truncated || len([]rune(note)) != EmojiAliasMaxNoteLength {
		t.Fatalf("want truncated to %d, got %d truncated=%v", EmojiAliasMaxNoteLength, len([]rune(note)), truncated)
	}
}

// TestEmojiAliasGoldenVectors runs the same fixture file the TS twin reads.
func TestEmojiAliasGoldenVectors(t *testing.T) {
	raw, err := os.ReadFile("fixtures/emoji-alias-golden.json")
	if err != nil {
		t.Fatal(err)
	}
	var golden struct {
		Cases []struct {
			Name  string   `json:"name"`
			Input []string `json:"input"`
			Want  []string `json:"expect"`
		} `json:"cases"`
		NoteCases []struct {
			Name  string `json:"name"`
			Input string `json:"input"`
			Want  string `json:"expect"`
		} `json:"noteCases"`
	}
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatal(err)
	}
	for _, tc := range golden.Cases {
		got, err := NormalizeEmojiAliasList(tc.Input)
		if err != nil {
			t.Fatalf("%s: unexpected error: %v", tc.Name, err)
		}
		if len(got) != len(tc.Want) {
			t.Fatalf("%s: got %v, want %v", tc.Name, got, tc.Want)
		}
		for i := range got {
			if got[i] != tc.Want[i] {
				t.Fatalf("%s: got %v, want %v", tc.Name, got, tc.Want)
			}
		}
	}
	for _, tc := range golden.NoteCases {
		got, _ := NormalizeEmojiAliasNote(tc.Input)
		if got != tc.Want {
			t.Fatalf("%s: got %q, want %q", tc.Name, got, tc.Want)
		}
	}
}

// ---- store --------------------------------------------------------------------------

func openEmojiAliasTestIndex(t *testing.T) (*SQLiteIndex, string, string) {
	t.Helper()
	dir := t.TempDir()
	sqlitePath := filepath.Join(dir, "index.sqlite")
	metaPath := filepath.Join(dir, "meta.json")
	idx, err := OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatalf("open index: %v", err)
	}
	t.Cleanup(func() {
		_ = idx.Close()
	})
	return idx, sqlitePath, metaPath
}

func TestEmojiAliasTableCreatedForOldDatabase(t *testing.T) {
	idx, sqlitePath, metaPath := openEmojiAliasTestIndex(t)
	if _, err := idx.db.Exec(`DROP TABLE ai_emoji_alias;`); err != nil {
		t.Fatal(err)
	}
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}
	// Invalidate the in-process init fast path the same way a fresh process
	// would: the meta stamp changes, so full init (and the CREATE TABLE IF
	// NOT EXISTS chain) re-runs on reopen.
	if err := os.WriteFile(metaPath, []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	idx, err := OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatalf("open old database: %v", err)
	}
	t.Cleanup(func() {
		_ = idx.Close()
	})
	var count int
	if err := idx.db.Get(&count, `SELECT count(*) FROM sqlite_master WHERE type='table' AND name='ai_emoji_alias'`); err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatal("ai_emoji_alias missing after old-database startup")
	}
}

func TestEmojiAliasStoreRoundTrip(t *testing.T) {
	idx, sqlitePath, metaPath := openEmojiAliasTestIndex(t)
	ctx := context.Background()

	entry, truncated, err := idx.SetEmojiAlias(ctx, "✅", []string{"已解决", "done"}, "回归通过")
	if err != nil || truncated {
		t.Fatalf("set: %v truncated=%v", err, truncated)
	}
	if entry.Char != "✅" || len(entry.Aliases) != 2 || entry.Note != "回归通过" || entry.UpdatedAt <= 0 {
		t.Fatalf("unexpected stored entry: %+v", entry)
	}

	got, found, err := idx.GetEmojiAlias(ctx, "✅")
	if err != nil || !found {
		t.Fatalf("get: found=%v err=%v", found, err)
	}
	if len(got.Aliases) != 2 || got.Aliases[0] != "已解决" || got.Aliases[1] != "done" || got.Note != "回归通过" {
		t.Fatalf("unexpected read entry: %+v", got)
	}

	// Whole-row overwrite, not merge.
	if _, _, err := idx.SetEmojiAlias(ctx, "✅", []string{"仅此一条"}, ""); err != nil {
		t.Fatal(err)
	}
	got, _, _ = idx.GetEmojiAlias(ctx, "✅")
	if len(got.Aliases) != 1 || got.Aliases[0] != "仅此一条" || got.Note != "" {
		t.Fatalf("overwrite should replace the whole row: %+v", got)
	}

	// Persistence across reopen (proves real storage, not memory).
	if err := idx.Close(); err != nil {
		t.Fatal(err)
	}
	// Invalidate the in-process init fast path the same way a fresh process
	// would: the meta stamp changes, so full init (and the CREATE TABLE IF
	// NOT EXISTS chain) re-runs on reopen.
	if err := os.WriteFile(metaPath, []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	idx, err = OpenSQLiteIndex(sqlitePath, metaPath)
	if err != nil {
		t.Fatal(err)
	}
	defer idx.Close()
	got, found, err = idx.GetEmojiAlias(ctx, "✅")
	if err != nil || !found || len(got.Aliases) != 1 {
		t.Fatalf("reopen lost the row: found=%v err=%v entry=%+v", found, err, got)
	}
}

func TestEmojiAliasStoreListAndRemove(t *testing.T) {
	idx, _, _ := openEmojiAliasTestIndex(t)
	ctx := context.Background()
	if _, _, err := idx.SetEmojiAlias(ctx, "✅", []string{"done"}, ""); err != nil {
		t.Fatal(err)
	}
	if _, _, err := idx.SetEmojiAlias(ctx, "🐛", []string{"bug"}, "修 bug"); err != nil {
		t.Fatal(err)
	}
	all, err := idx.AllEmojiAliases(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 2 {
		t.Fatalf("want 2 entries, got %d", len(all))
	}
	// Deterministic order by char.
	if all[0].Char == "" || all[0].Char == all[1].Char {
		t.Fatalf("list not sorted/deduped: %+v", all)
	}

	removed, err := idx.RemoveEmojiAlias(ctx, "✅")
	if err != nil || !removed {
		t.Fatalf("remove: removed=%v err=%v", removed, err)
	}
	removed, err = idx.RemoveEmojiAlias(ctx, "✅")
	if err != nil || removed {
		t.Fatalf("second remove should be a no-op: removed=%v err=%v", removed, err)
	}
	if _, found, _ := idx.GetEmojiAlias(ctx, "✅"); found {
		t.Fatal("removed entry still readable")
	}
}

func TestEmojiAliasStoreEmptyWriteRemoves(t *testing.T) {
	idx, _, _ := openEmojiAliasTestIndex(t)
	ctx := context.Background()
	if _, _, err := idx.SetEmojiAlias(ctx, "✅", []string{"done"}, ""); err != nil {
		t.Fatal(err)
	}
	// Empty aliases + empty note is the "remove" write (UI parity).
	if _, _, err := idx.SetEmojiAlias(ctx, "✅", nil, "  "); err != nil {
		t.Fatal(err)
	}
	if _, found, _ := idx.GetEmojiAlias(ctx, "✅"); found {
		t.Fatal("empty write should remove the row")
	}
	// Note-only record is legal (and must survive).
	entry, _, err := idx.SetEmojiAlias(ctx, "🚧", nil, "施工中")
	if err != nil {
		t.Fatal(err)
	}
	if len(entry.Aliases) != 0 || entry.Note != "施工中" {
		t.Fatalf("note-only record: %+v", entry)
	}
}

func TestEmojiAliasStoreRejectsInvalidChar(t *testing.T) {
	idx, _, _ := openEmojiAliasTestIndex(t)
	ctx := context.Background()
	for _, char := range []string{"", "ab", "🦊🦊"} {
		if _, _, err := idx.SetEmojiAlias(ctx, char, []string{"x"}, ""); !errors.Is(err, ErrInvalidEmoji) {
			t.Fatalf("char %q: want ErrInvalidEmoji, got %v", char, err)
		}
	}
}

func TestEmojiAliasStoreNoteTruncationFlag(t *testing.T) {
	idx, _, _ := openEmojiAliasTestIndex(t)
	ctx := context.Background()
	long := strings.Repeat("x", EmojiAliasMaxNoteLength+3)
	entry, truncated, err := idx.SetEmojiAlias(ctx, "📝", []string{"note"}, long)
	if err != nil {
		t.Fatal(err)
	}
	if !truncated || len([]rune(entry.Note)) != EmojiAliasMaxNoteLength {
		t.Fatalf("want truncated note, got %q truncated=%v", entry.Note, truncated)
	}
}
