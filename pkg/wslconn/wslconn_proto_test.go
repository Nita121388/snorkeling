// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wslconn

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/remote/conncontroller"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// TestWslConnServerTemplatePosixStrictness locks the WSL start template: it must
// stay strictly POSIX (printf instead of `echo -n`, a { ...; exit 0; } group
// instead of a subshell) and probe `wsh version --proto` with the
// `wsh-proto none` sentinel so an old wsh no longer forces a silent timeout.
func TestWslConnServerTemplatePosixStrictness(t *testing.T) {
	if strings.Contains(ConnServerCmdTemplate, "echo -n") {
		t.Fatalf("wsl connserver template must not use the non-POSIX `echo -n`: %q", ConnServerCmdTemplate)
	}
	for _, want := range []string{
		`printf 'not-installed '`,
		`{ printf 'not-installed '`,
		`exit 0; }`,
		`version --proto`,
		`wsh-proto none`,
	} {
		if !strings.Contains(ConnServerCmdTemplate, want) {
			t.Errorf("wsl connserver template is missing %q: %q", want, ConnServerCmdTemplate)
		}
	}

	// 5 format verbs: version probe wsh, --proto probe wsh, exec wsh, conn name, dev flag.
	cmd := fmt.Sprintf(ConnServerCmdTemplate, "/home/nita/.snorkeling/bin/wsh", "/home/nita/.snorkeling/bin/wsh", "/home/nita/.snorkeling/bin/wsh", "wsl://Ubuntu", "--dev")
	for _, want := range []string{
		`version 2> /dev/null || { printf 'not-installed '`,
		`version --proto 2> /dev/null || printf 'wsh-proto none\n'`,
		`exec /home/nita/.snorkeling/bin/wsh connserver --router --conn wsl://Ubuntu --dev`,
	} {
		if !strings.Contains(cmd, want) {
			t.Errorf("rendered wsl connserver command is missing %q:\n%s", want, cmd)
		}
	}
}

// TestWslConnProtoCompatibility: the WSL connect path uses the same protocol
// decoupling as the SSH path — a compatible proto line keeps an older remote
// wsh without reinstalling, while the `wsh-proto none` sentinel / missing line
// falls back to the semver upgrade decision.
func TestWslConnProtoCompatibility(t *testing.T) {
	prevVersion := wavebase.WaveVersion
	defer func() { wavebase.WaveVersion = prevVersion }()
	wavebase.WaveVersion = "9.9.9"
	cases := []struct {
		name         string
		versionLine  string
		protoLine    string
		wantUpToDate bool
	}{
		{"proto at min compat no reinstall", "wsh v0.14.5", "wsh-proto 1", true},
		{"wsh-proto none keeps semver upgrade", "wsh v0.14.5", "wsh-proto none", false},
		{"missing proto keeps semver upgrade", "wsh v0.14.5", "", false},
		{"not-installed always needs install", "not-installed linux x86_64", "wsh-proto 1", false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			upToDate, _, _, err := conncontroller.IsWshVersionUpToDateWithProto(context.Background(), c.versionLine, c.protoLine)
			if err != nil {
				t.Fatalf("IsWshVersionUpToDateWithProto returned error: %v", err)
			}
			if upToDate != c.wantUpToDate {
				t.Fatalf("upToDate=%v, want %v (versionLine=%q protoLine=%q)", upToDate, c.wantUpToDate, c.versionLine, c.protoLine)
			}
		})
	}
}
