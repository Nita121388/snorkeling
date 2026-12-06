// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conncontroller

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/util/shellutil"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// TestWshProtoCompatibilityTable locks the two-way compatibility matrix of the
// remote-protocol decoupling:
//   - new client + new remote: proto >= min => up to date even if the app build
//     number moved on (no more re-uploading wsh on every release);
//   - new client + old remote: no/invalid proto line => safe fallback to the
//     original semver.Compare behavior (install/upgrade);
//   - not-installed line: always needs install, proto must not matter.
func TestWshProtoCompatibilityTable(t *testing.T) {
	prevVersion := wavebase.WaveVersion
	defer func() { wavebase.WaveVersion = prevVersion }()
	wavebase.WaveVersion = "9.9.9"

	cases := []struct {
		name            string
		versionLine     string
		protoLine       string
		wantUpToDate    bool
		wantVersion     string
		wantOsArch      string
	}{
		{"old remote no proto falls back to semver upgrade", "wsh v0.14.5", "", false, "v0.14.5", ""},
		{"proto at min compat no reinstall", "wsh v0.14.5", "wsh-proto 1", true, "v0.14.5", ""},
		{"proto newer than min", "wsh v0.14.5", "wsh-proto 2", true, "v0.14.5", ""},
		{"proto older than min falls back to upgrade", "wsh v0.14.5", "wsh-proto 0", false, "v0.14.5", ""},
		{"malformed proto ignored", "wsh v0.14.5", "wsh-proto nope", false, "v0.14.5", ""},
		{"wrong prefix proto ignored", "wsh v0.14.5", "wsh proto 1", false, "v0.14.5", ""},
		{"semver up to date remote", "wsh v9.9.9", "", true, "v9.9.9", ""},
		{"not-installed ignores proto", "not-installed gzip linux x86_64", "wsh-proto 1", false, "not-installed", "gzip linux x86_64"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			upToDate, clientVersion, osArchStr, err := IsWshVersionUpToDateWithProto(context.Background(), c.versionLine, c.protoLine)
			if err != nil {
				t.Fatalf("IsWshVersionUpToDateWithProto returned error: %v", err)
			}
			if upToDate != c.wantUpToDate {
				t.Fatalf("upToDate=%v, want %v (versionLine=%q protoLine=%q)", upToDate, c.wantUpToDate, c.versionLine, c.protoLine)
			}
			if clientVersion != c.wantVersion {
				t.Fatalf("clientVersion=%q, want %q", clientVersion, c.wantVersion)
			}
			if osArchStr != c.wantOsArch {
				t.Fatalf("osArchStr=%q, want %q", osArchStr, c.wantOsArch)
			}
		})
	}
}

// TestWshProtoDelegationKeepsOldSignature: the original function must keep its
// signature and behave exactly like the proto-aware variant with no proto line
// (wslconn and the wshserver manual-update command still call it).
func TestWshProtoDelegationKeepsOldSignature(t *testing.T) {
	prevVersion := wavebase.WaveVersion
	defer func() { wavebase.WaveVersion = prevVersion }()
	wavebase.WaveVersion = "9.9.9"

	upToDate, clientVersion, _, err := IsWshVersionUpToDate(context.Background(), "wsh v0.14.5")
	if err != nil {
		t.Fatalf("IsWshVersionUpToDate returned error: %v", err)
	}
	if upToDate {
		t.Fatal("expected semver fallback to require an upgrade for an older remote")
	}
	if clientVersion != "v0.14.5" {
		t.Fatalf("clientVersion=%q, want v0.14.5", clientVersion)
	}
	delegatedUpToDate, delegatedVersion, _, delegatedErr := IsWshVersionUpToDateWithProto(context.Background(), "wsh v0.14.5", "")
	if delegatedErr != nil || delegatedUpToDate != upToDate || delegatedVersion != clientVersion {
		t.Fatalf("old signature must delegate with an empty proto line (got %v/%q vs %v/%q)", delegatedUpToDate, delegatedVersion, upToDate, clientVersion)
	}
}

// TestWshProtoLineMatcher locks the line matcher used while streaming the
// connserver start output: "wsh-proto <n>" must be recognized, everything else
// (including the plain version line) must not.
func TestWshProtoLineMatcher(t *testing.T) {
	yes := []string{"wsh-proto 1", "  wsh-proto 2  ", "wsh-proto 1.0"}
	no := []string{"", "wsh v0.14.5", "not-installed gzip linux x86_64", "protoplasm", "wsh prot 1"}
	for _, line := range yes {
		if !isWshProtoVersionLine(line) {
			t.Fatalf("expected %q to be recognized as a proto line", line)
		}
	}
	for _, line := range no {
		if isWshProtoVersionLine(line) {
			t.Fatalf("expected %q NOT to be recognized as a proto line", line)
		}
	}
}

// TestWshProtoParseHelper locks the strict parser (anything malformed must not
// be able to claim protocol compatibility).
func TestWshProtoParseHelper(t *testing.T) {
	if v, ok := parseWshProtoVersionLine("wsh-proto 1"); !ok || v != "v1" {
		t.Fatalf(`expected ("v1", true), got (%q, %v)`, v, ok)
	}
	for _, bad := range []string{"", "wsh-proto", "wsh-proto nope", "wsh-proto 1 extra", "wsh proto 1", "wsh-proto 1.2.3.4"} {
		if v, ok := parseWshProtoVersionLine(bad); ok {
			t.Fatalf("expected malformed proto line %q to be rejected, got %q", bad, v)
		}
	}
}

// TestWshProtoTemplateProbes: both connserver start templates must probe
// `wsh version --proto` AFTER the version check so old remotes keep producing
// exactly the same version line and simply print nothing extra.
func TestWshProtoTemplateProbes(t *testing.T) {
	posixCmd := fmt.Sprintf(
		ConnServerCmdTemplate,
		shellutil.SoftQuote("~/.snorkeling/bin/wsh"),
		shellutil.SoftQuote("~/.snorkeling/bin/wsh.exe"),
		shellutil.SoftQuote("~/.snorkeling/bin/wsh.exe"),
		shellutil.SoftQuote("~/.snorkeling/bin/wsh.exe"),
		shellutil.SoftQuote("~/.snorkeling/bin/wsh.exe"),
		shellutil.HardQuote("break@100.65.122.71"),
		"",
		"--router",
	)
	if !strings.Contains(posixCmd, "version --proto 2> /dev/null || true") {
		t.Fatalf("posix template must probe `wsh version --proto` with stderr suppressed: %q", posixCmd)
	}
	if !strings.Contains(WindowsConnServerPowerShellTemplate, "version --proto 2>$null") {
		t.Fatal("windows template must probe `wsh version --proto` with stderr suppressed")
	}
	if strings.Contains(WindowsConnServerPowerShellTemplate, "version --proto 2>$null\r\n") {
		t.Fatal("unexpected CRLF in windows template probe line")
	}
}
