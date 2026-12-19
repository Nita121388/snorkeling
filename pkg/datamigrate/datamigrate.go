// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package datamigrate implements the one-shot data-directory migration engine
// for the "app:datadir" setting (task 12-19-datadir-migration).
//
// The engine copies the three logical source roots (snorkeling home root,
// wavesrv data root, optional Electron userData root) into a target directory
// using a temporary staging directory (<target>/.migrating-tmp), snapshots
// sqlite databases with VACUUM INTO, verifies integrity + row counts + byte
// parity, then commits by atomically renaming staged entries into place and
// renaming the source roots to <root>.old.
//
// Any failure before commit removes the staging directory and leaves every
// source root untouched (zero data loss, idempotent re-run). The engine never
// uses junctions or symlinks.
package datamigrate

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
)

const stagingDirName = ".migrating-tmp"

// Event is one progress line emitted during Run. It is JSON-friendly so the
// one-shot CLI can stream it to the Electron main process as JSON lines.
type Event struct {
	Phase      string `json:"phase"`
	File       string `json:"file,omitempty"`
	BytesDone  int64  `json:"bytesDone,omitempty"`
	BytesTotal int64  `json:"bytesTotal,omitempty"`
	Err        string `json:"err,omitempty"`
}

// Options configures a migration run.
type Options struct {
	// TargetDir is the new data directory root. It must not exist, or exist as
	// an empty directory (only a stale staging dir is tolerated).
	TargetDir string
	// ElectronUserData is the current Electron userData root to migrate into
	// <target>/electron. Supplied by the Electron main process via flag; the
	// Go side does not replicate Electron's path logic. Optional.
	ElectronUserData string
	// ProgressFn receives one Event per phase step / migrated file. Returning
	// a non-nil error aborts the run (same cleanup path as a failure).
	ProgressFn func(Event) error
}

// Result summarizes a successful migration.
type Result struct {
	SessionCount int      `json:"sessionCount"`
	FileCount    int      `json:"fileCount"`
	TotalBytes   int64    `json:"totalBytes"`
	RenamedOld   []string `json:"renamedOld"`
	Warnings     []string `json:"warnings,omitempty"`
}

// statDiskFree returns the free bytes available on the volume holding path.
// It is a package var so tests can inject a fake free-space reading (never
// fill a real disk to test the precheck).
var statDiskFree = platformDiskFree

// Run executes the full migration pipeline:
//
//	precheck -> migrate (into <target>/.migrating-tmp) -> verify -> commit
//
// Any error before commit cleans up the staging directory; source roots are
// only touched during commit.
func Run(ctx context.Context, opts Options) (res Result, err error) {
	emit := func(ev Event) error {
		if opts.ProgressFn == nil {
			return nil
		}
		return opts.ProgressFn(ev)
	}

	if err := emit(Event{Phase: "precheck"}); err != nil {
		return Result{}, err
	}

	roots := resolveSourceRoots(opts)
	p, err := precheck(ctx, opts, roots)
	if err != nil {
		return Result{}, err
	}
	p.stagingDir = filepath.Join(p.targetDir, stagingDirName)

	committed := false
	defer func() {
		if !committed {
			_ = os.RemoveAll(p.stagingDir)
		}
	}()

	if err := emit(Event{Phase: "migrate"}); err != nil {
		return Result{}, err
	}
	if err := migrate(ctx, p, emit); err != nil {
		return Result{}, err
	}

	if err := emit(Event{Phase: "verify"}); err != nil {
		return Result{}, err
	}
	sessionCount, totalBytes, fileCount, err := verify(ctx, p)
	if err != nil {
		return Result{}, err
	}

	res = Result{
		SessionCount: sessionCount,
		FileCount:    fileCount,
		TotalBytes:   totalBytes,
	}

	if err := emit(Event{Phase: "commit"}); err != nil {
		return Result{}, err
	}
	renamed, warnings, err := commit(ctx, p)
	if err != nil {
		return Result{}, err
	}
	res.RenamedOld = renamed
	res.Warnings = warnings
	committed = true

	if err := emit(Event{Phase: "done"}); err != nil {
		return Result{}, fmt.Errorf("migration committed but progress callback failed: %w", err)
	}
	return res, nil
}
