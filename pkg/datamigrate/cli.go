// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package datamigrate

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"os/signal"
	"syscall"
)

// IsMigrateCLI reports whether the wavesrv argv selects the one-shot
// data-directory migration mode (--migratedatadir <target>).
func IsMigrateCLI(args []string) bool {
	_, _, ok := parseMigrateArgs(args)
	return ok
}

// parseMigrateArgs extracts --migratedatadir <target> and the optional
// --electron-userdata <path> flag values. ok is false when the migrate flag
// is absent or its value is missing.
func parseMigrateArgs(args []string) (target, electron string, ok bool) {
	for i := 1; i < len(args); i++ {
		switch args[i] {
		case "--migratedatadir":
			if i+1 < len(args) && !isFlagArg(args[i+1]) {
				target = args[i+1]
				i++
			}
		case "--electron-userdata":
			if i+1 < len(args) && !isFlagArg(args[i+1]) {
				electron = args[i+1]
				i++
			}
		}
	}
	return target, electron, target != ""
}

func isFlagArg(arg string) bool {
	return len(arg) > 1 && arg[0] == '-' && arg[1] == '-'
}

type doneEnvelope struct {
	Phase  string `json:"phase"`
	Result Result `json:"result"`
}

// RunMigrateCLI runs the one-shot migration and streams JSON lines (one Event
// per line, final line: {"phase":"done","result":...} on success or
// {"phase":"error","err":...} on failure). Returns the process exit code:
// 0 success, 1 failure. SIGINT/SIGTERM cancel the run through ctx, which
// cleans the staging dir and exits 1.
func RunMigrateCLI(args []string, stdout io.Writer) int {
	enc := json.NewEncoder(stdout)
	target, electron, ok := parseMigrateArgs(args)
	if !ok {
		_ = enc.Encode(Event{Phase: "error", Err: "usage: wavesrv --migratedatadir <target> [--electron-userdata <path>]"})
		return 1
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	res, err := Run(ctx, Options{
		TargetDir:        target,
		ElectronUserData: electron,
		ProgressFn:       func(ev Event) error { return enc.Encode(ev) },
	})
	if err != nil {
		_ = enc.Encode(Event{Phase: "error", Err: err.Error()})
		return 1
	}
	_ = enc.Encode(doneEnvelope{Phase: "done", Result: res})
	return 0
}
