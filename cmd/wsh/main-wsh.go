// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package main

import (
	"github.com/wavetermdev/waveterm/cmd/wsh/cmd"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// set by main-server.go
var WaveVersion = "0.0.0"
var BuildTime = "0"

func main() {
	wavebase.WaveVersion = WaveVersion
	wavebase.BuildTime = BuildTime
	// Resolve the config dir before any command runs: standalone wsh (a plain
	// shell, or an app terminal block) inherits no WAVETERM_CONFIG_HOME, so the
	// config cache would stay empty and every settings.json read/write — including
	// `wsh hero` root resolution — would fail with "os: DirFS with empty root".
	// A no-op when the app did set the var.
	wavebase.EnsureConfigHomeSet()
	cmd.Execute()
}
