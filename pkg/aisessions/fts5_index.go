// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

// FTS5 trigram prefilter for SQLiteIndex.Search (P6c, plan §5 engineering
// wrap-up: design/plans/agent-plugins-hooks-multichat-2026-12-21.md, pack
// "AI Sessions FTS5 trigram 预筛选 + 设置页一键 VACUUM"; background r48 in
// docs/project/work-relay-log.md: a no-hit query still full-scans the whole
// message table).
//
// Search's final word is always the Go oracle —
// strings.Contains(strings.ToLower(text), query) over the stored text
// (sessionTextMatches). The FTS5 index is only a candidate generator: every
// session the Go pass would match MUST appear in the candidate set (zero
// false negatives), while false positives are fine (the Go pass filters).
//
// Why this design is false-negative-free:
//   - The index stores Go-lowered text (strings.ToLower at write time) and
//     the needle is lowered by the same strings.ToLower call Search already
//     runs, so both sides share one normalization function.
//   - The trigram tokenizer runs with remove_diacritics 0, so it never drops
//     characters; its per-rune case fold is a string homomorphism, and a
//     homomorphic map preserves substring containment. (With the default
//     remove_diacritics 1 a needle like "a"+U+0301+"b" can fold below the
//     3-codepoint trigram floor and silently match nothing.)
//   - Needles shorter than 3 runes cannot form a trigram (tokenizer floor),
//     so Search falls back to the legacy full scan for them.
// Empirical guards: TestP6c* in p6c_fts5_test.go pins the 14-form parity
// battery plus a randomized rune-level fuzz of exactly this property.
//
// Driver availability: mattn/go-sqlite3 only compiles the fts5 module when
// the binary is built with -tags sqlite_fts5. The production build does not
// set that tag, so ensureFTS5 probes at runtime, stamps
// fts5_status=unavailable into ai_schema_meta, and Search keeps the legacy
// scan path (zero functional regression; the performance win needs a build
// tag decision — see the P6c worker report).

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jmoiron/sqlx"
)

const (
	ftsMessagesTable = "ai_session_messages_fts"

	// ai_schema_meta keys for the FTS5 prefilter state machine. fts5_status
	// records the driver probe result; fts5_backfill records whether the
	// initial backfill finished; fts5_backfill_rowid is the resume watermark.
	ftsStatusMetaKey    = "fts5_status"
	ftsBackfillMetaKey  = "fts5_backfill"
	ftsWatermarkMetaKey = "fts5_backfill_rowid"

	fts5StatusAvailable   = "available"
	fts5StatusUnavailable = "unavailable"
	fts5BackfillComplete  = "complete"

	// Backfill budget: batch rows per transaction, and the per-open row/time
	// budget. The budget exists so a first open on a 1.3M-row library adds a
	// bounded amount of latency instead of minutes of front-loaded work;
	// every later open resumes from the watermark.
	ftsBackfillBatchRows  = 500
	ftsBackfillBudgetRows = 20000
	ftsBackfillBudgetTime = 2 * time.Second

	// ftsMinNeedleRunes is the trigram tokenizer floor: a needle with fewer
	// runes cannot produce a trigram, so Search must not use the prefilter.
	ftsMinNeedleRunes = 3
)

type fts5State uint8

const (
	// fts5StateOff is the zero value: no fts5 module (driver build without
	// -tags sqlite_fts5), no table, or a probe error. Search then uses the
	// legacy per-session full scan.
	fts5StateOff fts5State = iota
	// fts5StatePending: the table exists but the backfill has not completed;
	// the prefilter must not be trusted yet (missing rows → false negatives).
	fts5StatePending
	// fts5StateReady: table exists and the backfill reported complete.
	fts5StateReady
)

// ftsCreateTableSQL is the prefilter's virtual table. contentless keeps the
// text out of a second content store (only the trigram postings are paid
// for); contentless_delete=1 (SQLite ≥ 3.43; the driver bundles 3.51) allows
// plain DELETE statements. tokenize='trigram remove_diacritics 0' — see the
// package comment for why diacritic removal must stay off.
func ftsCreateTableSQL() string {
	return fmt.Sprintf(`CREATE VIRTUAL TABLE IF NOT EXISTS %s USING fts5(text, content='', contentless_delete=1, tokenize='trigram remove_diacritics 0')`, ftsMessagesTable)
}

// isFTS5UnavailableErr reports whether err means "the fts5 surface is not
// usable on this driver build / database" — the one case where every FTS
// touchpoint silently degrades instead of failing the operation.
func isFTS5UnavailableErr(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	return strings.Contains(msg, "no such module") || strings.Contains(msg, "no such table: "+ftsMessagesTable)
}

// migrateFTS5Index (schema v5 → v6, P6c) wires the FTS5 prefilter table into
// an existing library. The actual object creation, probing and backfill are
// driven by the fts5_status / fts5_backfill schema-meta keys (ensureFTS5),
// not by the version number: the driver only has the fts5 module when built
// with -tags sqlite_fts5, and a later binary that gains the module must be
// able to add the table to an already-version-6 database.
//
// The version number's job here is the mixed-version guard, following the
// migrateMessageIndexes precedent: a pre-P6c binary stamps schema_version 5
// on every open, so any window in which such a binary wrote messages (which
// would leave the FTS table stale in ways a row backfill cannot reliably
// detect) lands the next P6c open on version < 6 — and the table is rebuilt
// from scratch (drop + fresh backfill), the same "drop the cache, reindex"
// strategy migrateThinkingMessageCache uses for schema v3.
func (idx *SQLiteIndex) migrateFTS5Index(ctx context.Context, existingSchemaVersion string) error {
	version, err := strconv.Atoi(strings.TrimSpace(existingSchemaVersion))
	if err != nil {
		version = 0
	}
	if version < 6 {
		if _, err := idx.db.ExecContext(ctx, `DROP TABLE IF EXISTS `+ftsMessagesTable); err != nil && !isFTS5UnavailableErr(err) {
			return err
		}
		for _, key := range []string{ftsBackfillMetaKey, ftsWatermarkMetaKey} {
			if _, err := idx.db.ExecContext(ctx, `DELETE FROM ai_schema_meta WHERE key = ?`, key); err != nil {
				return err
			}
		}
	}
	idx.ensureFTS5(ctx)
	return nil
}

// fts5ModulePresent creates the virtual table (if the module is compiled in)
// and verifies the module actually works. The second probe matters because
// CREATE VIRTUAL TABLE IF NOT EXISTS succeeds even on a module-less driver
// when the table already exists (the statement never needs the module), so a
// database written by a -tags sqlite_fts5 build must not fool a default
// build into thinking FTS5 is usable.
func (idx *SQLiteIndex) fts5ModulePresent(ctx context.Context) bool {
	if _, err := idx.db.ExecContext(ctx, ftsCreateTableSQL()); err != nil {
		if isFTS5UnavailableErr(err) {
			return false
		}
		debugf("SQLiteIndex fts5 create failed, prefilter off: %v", err)
		return false
	}
	var probeRowID int64
	if err := idx.db.QueryRowxContext(ctx, `SELECT rowid FROM `+ftsMessagesTable+` LIMIT 1`).Scan(&probeRowID); err != nil && !errors.Is(err, sql.ErrNoRows) {
		if isFTS5UnavailableErr(err) {
			return false
		}
		debugf("SQLiteIndex fts5 probe failed, prefilter off: %v", err)
		return false
	}
	return true
}

// ensureFTS5 resolves idx.ftsState on the full-init path and advances a
// pending backfill with a bounded budget. It deliberately never returns an
// error: an FTS5 problem may only cost the prefilter, never the index open
// (zero-regression requirement).
func (idx *SQLiteIndex) ensureFTS5(ctx context.Context) {
	if !idx.fts5ModulePresent(ctx) {
		if err := idx.setSchemaMeta(ctx, ftsStatusMetaKey, fts5StatusUnavailable); err != nil {
			debugf("SQLiteIndex could not stamp fts5_status=unavailable: %v", err)
		}
		return
	}
	if status, ok, err := idx.schemaMeta(ctx, ftsStatusMetaKey); err != nil {
		debugf("SQLiteIndex fts5 status read failed, prefilter off: %v", err)
		return
	} else if ok && status == fts5StatusUnavailable {
		// A previously-stamped unavailability wins until the next full init
		// re-probes (a driver rebuild with the tag then flips it back).
		return
	} else if !ok || status != fts5StatusAvailable {
		if err := idx.setSchemaMeta(ctx, ftsStatusMetaKey, fts5StatusAvailable); err != nil {
			debugf("SQLiteIndex could not stamp fts5_status=available: %v", err)
			return
		}
	}
	if backfill, _, _ := idx.schemaMeta(ctx, ftsBackfillMetaKey); backfill == fts5BackfillComplete {
		idx.ftsState = fts5StateReady
		return
	}
	if idx.ftsBackfillContinue(ctx) {
		idx.ftsState = fts5StateReady
	} else {
		idx.ftsState = fts5StatePending
	}
}

// ensureFTS5FastPath is the init-cache-hit variant: two ai_schema_meta point
// reads, no DDL, no module probe. A module-less driver (dev build flipping
// the tag back) surfaces per query instead — Search degrades to the legacy
// scan on the first candidate error.
func (idx *SQLiteIndex) ensureFTS5FastPath(ctx context.Context) {
	status, ok, err := idx.schemaMeta(ctx, ftsStatusMetaKey)
	if err != nil || !ok || status != fts5StatusAvailable {
		if err != nil {
			debugf("SQLiteIndex fts5 fast-path status read failed: %v", err)
		}
		return
	}
	if backfill, _, _ := idx.schemaMeta(ctx, ftsBackfillMetaKey); backfill == fts5BackfillComplete {
		idx.ftsState = fts5StateReady
		return
	}
	if idx.ftsBackfillContinue(ctx) {
		idx.ftsState = fts5StateReady
	} else {
		idx.ftsState = fts5StatePending
	}
}

// ftsBackfillContinue advances a pending backfill with a bounded budget
// (ftsBackfillBudgetRows rows / ftsBackfillBudgetTime). Each batch is its
// own transaction with the watermark updated inside it, so an interrupted or
// crashed backfill leaves a consistent prefix and the next open resumes from
// the watermark. Duplicate rowids are tolerated by the contentless index
// (they only create extra candidates, which Search's Go pass filters), so a
// concurrent backfill or re-save can never corrupt the prefix.
func (idx *SQLiteIndex) ftsBackfillContinue(ctx context.Context) bool {
	watermark := idx.ftsBackfillWatermark(ctx)
	deadline := time.Now().Add(ftsBackfillBudgetTime)
	processed := 0
	for processed < ftsBackfillBudgetRows {
		if ctx.Err() != nil {
			return false
		}
		rows := []struct {
			RowID int64  `db:"rowid"`
			Text  string `db:"text"`
		}{}
		if err := idx.db.SelectContext(ctx, &rows, `SELECT rowid, text FROM ai_session_messages WHERE rowid > ? ORDER BY rowid LIMIT ?`, watermark, ftsBackfillBatchRows); err != nil {
			if isFTS5UnavailableErr(err) {
				idx.ftsState = fts5StateOff
			}
			debugf("SQLiteIndex fts5 backfill read failed: %v", err)
			return false
		}
		if len(rows) == 0 {
			if err := idx.setSchemaMeta(ctx, ftsBackfillMetaKey, fts5BackfillComplete); err != nil {
				debugf("SQLiteIndex fts5 backfill complete stamp failed: %v", err)
				return false
			}
			return true
		}
		tx, err := idx.db.BeginTxx(ctx, nil)
		if err != nil {
			debugf("SQLiteIndex fts5 backfill begin failed: %v", err)
			return false
		}
		for _, row := range rows {
			if _, err := tx.ExecContext(ctx, `INSERT INTO `+ftsMessagesTable+`(rowid, text) VALUES(?, ?)`, row.RowID, strings.ToLower(row.Text)); err != nil {
				_ = tx.Rollback()
				if isFTS5UnavailableErr(err) {
					idx.ftsState = fts5StateOff
				}
				debugf("SQLiteIndex fts5 backfill insert failed: %v", err)
				return false
			}
		}
		watermark = rows[len(rows)-1].RowID
		if _, err := tx.ExecContext(ctx, `INSERT INTO ai_schema_meta(key, value) VALUES(?, ?)
			ON CONFLICT(key) DO UPDATE SET value = excluded.value`, ftsWatermarkMetaKey, strconv.FormatInt(watermark, 10)); err != nil {
			_ = tx.Rollback()
			debugf("SQLiteIndex fts5 backfill watermark failed: %v", err)
			return false
		}
		if err := tx.Commit(); err != nil {
			debugf("SQLiteIndex fts5 backfill commit failed: %v", err)
			return false
		}
		processed += len(rows)
		if time.Now().After(deadline) {
			return false
		}
	}
	return false
}

func (idx *SQLiteIndex) ftsBackfillWatermark(ctx context.Context) int64 {
	value, ok, err := idx.schemaMeta(ctx, ftsWatermarkMetaKey)
	if err != nil || !ok {
		return 0
	}
	watermark, err := strconv.ParseInt(strings.TrimSpace(value), 10, 64)
	if err != nil || watermark < 0 {
		return 0
	}
	return watermark
}

// ftsCandidateSessions returns the set of session keys whose indexed message
// text trigram-matches the needle. The needle must already be Go-lowered and
// at least ftsMinNeedleRunes runes long; callers treat any error as "fall
// back to the legacy full scan".
func (idx *SQLiteIndex) ftsCandidateSessions(ctx context.Context, needle string) (map[string]bool, error) {
	// A quoted phrase is the only MATCH form with plain substring semantics;
	// doubling is FTS5's in-phrase quote escape so needles containing quotes
	// or operators (AND, *, -) cannot switch query modes.
	quoted := `"` + strings.ReplaceAll(needle, `"`, `""`) + `"`
	rows, err := idx.db.QueryxContext(ctx,
		fmt.Sprintf(`SELECT DISTINCT session_key FROM ai_session_messages WHERE rowid IN (SELECT rowid FROM %s WHERE %s MATCH ?)`, ftsMessagesTable, ftsMessagesTable),
		quoted)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	candidates := make(map[string]bool)
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return nil, err
		}
		candidates[key] = true
	}
	return candidates, rows.Err()
}

// ftsPrefilterUsable reports whether the FTS5 prefilter may gate this query:
// the index must be ready and the needle long enough to form a trigram.
func (idx *SQLiteIndex) ftsPrefilterUsable(needle string) bool {
	return idx.ftsState == fts5StateReady && utf8.RuneCountInString(needle) >= ftsMinNeedleRunes
}

// ftsDeleteSessionTx removes a session's FTS rows inside the caller's
// transaction. It must run before the session's message rows are deleted (the
// rowid set is derived from ai_session_messages). A missing table/module is
// tolerated: without FTS5 there is nothing to keep in sync.
func (idx *SQLiteIndex) ftsDeleteSessionTx(ctx context.Context, tx *sqlx.Tx, sessionKey string) error {
	if idx.ftsState == fts5StateOff {
		return nil
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM `+ftsMessagesTable+` WHERE rowid IN (SELECT rowid FROM ai_session_messages WHERE session_key = ?)`, sessionKey); err != nil {
		if isFTS5UnavailableErr(err) {
			return nil
		}
		return err
	}
	return nil
}

// ftsInsertMessageTx indexes the just-inserted message row's Go-lowered text.
// last_insert_rowid() resolves on the same connection (the pool holds
// exactly one), so this must run immediately after the ai_session_messages
// insert of that row. A missing table/module is tolerated.
func (idx *SQLiteIndex) ftsInsertMessageTx(ctx context.Context, tx *sqlx.Tx, text string) error {
	if idx.ftsState == fts5StateOff {
		return nil
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO `+ftsMessagesTable+`(rowid, text) VALUES(last_insert_rowid(), ?)`, strings.ToLower(text)); err != nil {
		if isFTS5UnavailableErr(err) {
			return nil
		}
		return err
	}
	return nil
}
