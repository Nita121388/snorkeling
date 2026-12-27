// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package descriptors

import (
	"fmt"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agenthook"
)

func TestPiExtensionSourceAdvancesSeqWithWallClock(t *testing.T) {
	src := PiExtensionSource()
	if !strings.Contains(src, "reportSeq = Math.max(reportSeq + 1, Date.now() * 1000);") {
		t.Fatalf("expected Pi nextSeq() to advance with wall-clock microseconds to avoid subagent release poisoning")
	}
	wantMarker := fmt.Sprintf("%s%d", agenthook.VersionMarker, agenthook.HookInstallVersion)
	if !strings.Contains(src, wantMarker) {
		t.Fatalf("expected version marker %q in Pi extension source", wantMarker)
	}
}
