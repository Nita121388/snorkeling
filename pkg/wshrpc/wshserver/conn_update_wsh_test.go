// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/remote/conncontroller"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// TestNormalizeRemoteWshVersionLine locks the version-string normalization that
// ConnUpdateWshCommand applies before IsWshVersionUpToDate: wshutil.GetInfo()
// reports the bare build version (no "wsh v" prefix), which the strict 2-token
// parser rejects with "unexpected version format".
func TestConnUpdateWshNormalizeBareVersionLine(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  string
	}{
		{"bare version", "0.14.6-beta.0.snorkeling.0.0.150", "wsh v0.14.6-beta.0.snorkeling.0.0.150"},
		{"bare version with whitespace", "  0.14.6-beta.0.snorkeling.0.0.150\n", "wsh v0.14.6-beta.0.snorkeling.0.0.150"},
		{"v-prefixed version", "v0.14.6-beta.0.snorkeling.0.0.150", "wsh v0.14.6-beta.0.snorkeling.0.0.150"},
		{"already a wsh version line", "wsh v0.14.6-beta.0.snorkeling.0.0.150", "wsh v0.14.6-beta.0.snorkeling.0.0.150"},
		{"not-installed marker", "not-installed gzip linux x86_64", "not-installed gzip linux x86_64"},
		{"empty", "", ""},
		{"whitespace only", "   ", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := normalizeRemoteWshVersionLine(c.input); got != c.want {
				t.Fatalf("normalizeRemoteWshVersionLine(%q) = %q, want %q", c.input, got, c.want)
			}
		})
	}
}

// TestNormalizeRemoteWshVersionLineParsesWithVersionCheck: every normalized
// non-installed value must satisfy IsWshVersionUpToDate's 2-token contract (no
// "unexpected version format" error), and a bare current-version report must
// come back up to date.
func TestConnUpdateWshNormalizedVersionParsesWithVersionCheck(t *testing.T) {
	prevVersion := wavebase.WaveVersion
	defer func() { wavebase.WaveVersion = prevVersion }()
	wavebase.WaveVersion = "9.9.9"

	for _, bare := range []string{"0.14.6-beta.0.snorkeling.0.0.150", "v0.14.6-beta.0.snorkeling.0.0.150"} {
		line := normalizeRemoteWshVersionLine(bare)
		_, _, _, err := conncontroller.IsWshVersionUpToDate(context.Background(), line)
		if err != nil {
			t.Fatalf("normalized version %q must satisfy the 2-token contract, got error: %v", line, err)
		}
	}
	upToDate, clientVersion, _, err := conncontroller.IsWshVersionUpToDate(context.Background(), normalizeRemoteWshVersionLine("9.9.9"))
	if err != nil {
		t.Fatalf("current bare version must parse: %v", err)
	}
	if !upToDate || clientVersion != "v9.9.9" {
		t.Fatalf("current bare version must be up to date (got upToDate=%v clientVersion=%q)", upToDate, clientVersion)
	}
	if !strings.Contains(normalizeRemoteWshVersionLine("0.14.5"), "wsh v") {
		t.Fatal("bare versions must gain the wsh v prefix")
	}
}
