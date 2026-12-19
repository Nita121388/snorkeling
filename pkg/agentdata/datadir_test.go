// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentdata

import (
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

func TestDefaultAgentDataDirPrecedence(t *testing.T) {
	old := wavebase.DataHome_VarCache
	t.Cleanup(func() { wavebase.DataHome_VarCache = old })

	// 1. DataHome_VarCache wins over everything
	wavebase.DataHome_VarCache = filepath.Join("/cached", "data")
	t.Setenv(wavebase.WaveDataHomeEnvVar, "/env/data")
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, "/snorkeling/home")
	if got, want := defaultAgentDataDir(), filepath.Join("/cached", "data", "agent-data"); got != want {
		t.Fatalf("defaultAgentDataDir() = %q, want %q", got, want)
	}

	// 2. WAVETERM_DATA_HOME env beats the home fallback
	wavebase.DataHome_VarCache = ""
	t.Setenv(wavebase.WaveDataHomeEnvVar, "/env/data")
	if got, want := defaultAgentDataDir(), filepath.Join("/env/data", "agent-data"); got != want {
		t.Fatalf("defaultAgentDataDir() = %q, want %q", got, want)
	}

	// 3. home fallback derives from WAVETERM_SNORKELING_HOME
	t.Setenv(wavebase.WaveDataHomeEnvVar, "")
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, "/snorkeling/home")
	if got, want := defaultAgentDataDir(), filepath.Join("/snorkeling/home", "agent-data"); got != want {
		t.Fatalf("defaultAgentDataDir() = %q, want %q", got, want)
	}
}
