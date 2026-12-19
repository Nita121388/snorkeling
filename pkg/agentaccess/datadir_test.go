// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentaccess

import (
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

func TestDataDirPrecedence(t *testing.T) {
	old := wavebase.DataHome_VarCache
	t.Cleanup(func() { wavebase.DataHome_VarCache = old })

	// 1. DataHome_VarCache wins over everything
	wavebase.DataHome_VarCache = filepath.Join("/cached", "data")
	t.Setenv(wavebase.WaveDataHomeEnvVar, "/env/data")
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, "/snorkeling/home")
	if got, want := dataDir(), filepath.Join("/cached", "data", "agent-data", "agent-access"); got != want {
		t.Fatalf("dataDir() = %q, want %q", got, want)
	}

	// 2. WAVETERM_DATA_HOME env beats the home fallback
	wavebase.DataHome_VarCache = ""
	t.Setenv(wavebase.WaveDataHomeEnvVar, "/env/data")
	if got, want := dataDir(), filepath.Join("/env/data", "agent-data", "agent-access"); got != want {
		t.Fatalf("dataDir() = %q, want %q", got, want)
	}

	// 3. home fallback derives from WAVETERM_SNORKELING_HOME
	t.Setenv(wavebase.WaveDataHomeEnvVar, "")
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, "/snorkeling/home")
	if got, want := dataDir(), filepath.Join("/snorkeling/home", "agent-data", "agent-access"); got != want {
		t.Fatalf("dataDir() = %q, want %q", got, want)
	}
}
