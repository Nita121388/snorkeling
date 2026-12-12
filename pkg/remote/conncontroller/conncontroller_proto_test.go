// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conncontroller

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/util/shellutil"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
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
		name         string
		versionLine  string
		protoLine    string
		wantUpToDate bool
		wantVersion  string
		wantOsArch   string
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
// be able to claim protocol compatibility) and the `wsh-proto none` sentinel
// contract: it must parse to ("", false) so the caller keeps the semver upgrade
// decision.
func TestWshProtoParseHelper(t *testing.T) {
	if v, ok := parseWshProtoVersionLine("wsh-proto 1"); !ok || v != "v1" {
		t.Fatalf(`expected ("v1", true), got (%q, %v)`, v, ok)
	}
	if v, ok := parseWshProtoVersionLine("wsh-proto none"); ok || v != "" {
		t.Fatalf(`expected ("", false) for the wsh-proto none sentinel, got (%q, %v)`, v, ok)
	}
	for _, bad := range []string{"", "wsh-proto", "wsh-proto nope", "wsh-proto 1 extra", "wsh proto 1", "wsh-proto 1.2.3.4"} {
		if v, ok := parseWshProtoVersionLine(bad); ok {
			t.Fatalf("expected malformed proto line %q to be rejected, got %q", bad, v)
		}
	}
}

// TestReadWshProtoVersionLineReturnsImmediatelyOnNone: the `wsh-proto none`
// sentinel printed by old remotes must return immediately — the old code sat on
// the full 3s timeout (and could swallow the NEED-JWT line) whenever the remote
// printed nothing at all.
func TestReadWshProtoVersionLineReturnsImmediatelyOnNone(t *testing.T) {
	ch := make(chan utilfn.LineOutput, 1)
	ch <- utilfn.LineOutput{Line: "wsh-proto none"}
	ctx, cancelFn := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancelFn()
	start := time.Now()
	line, err := readWshProtoVersionLine(ctx, ch, makeRecentLinesBuffer(5), makeRecentLinesBuffer(5))
	elapsed := time.Since(start)
	if err != nil {
		t.Fatalf("readWshProtoVersionLine returned error: %v", err)
	}
	if strings.TrimSpace(line) != "wsh-proto none" {
		t.Fatalf("unexpected proto line: %q", line)
	}
	if elapsed > 200*time.Millisecond {
		t.Fatalf("wsh-proto none must return immediately, took %s", elapsed)
	}
	prevVersion := wavebase.WaveVersion
	defer func() { wavebase.WaveVersion = prevVersion }()
	wavebase.WaveVersion = "9.9.9"
	upToDate, clientVersion, _, err := IsWshVersionUpToDateWithProto(ctx, "wsh v0.14.5", "wsh-proto none")
	if err != nil {
		t.Fatalf("IsWshVersionUpToDateWithProto returned error: %v", err)
	}
	if upToDate {
		t.Fatalf("the wsh-proto none sentinel must keep the semver upgrade decision (clientVersion=%q)", clientVersion)
	}
}

// TestWshProtoTemplateProbes: both connserver start templates must probe
// `wsh version --proto` AFTER the version check. Old remotes (no --proto flag)
// now print the `wsh-proto none` sentinel so the client returns without waiting
// out a timeout.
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
	if !strings.Contains(posixCmd, `version --proto 2> /dev/null || printf 'wsh-proto none`) {
		t.Fatalf("posix template must probe `wsh version --proto` and print the wsh-proto none sentinel: %q", posixCmd)
	}
	if strings.Contains(posixCmd, "|| true") {
		t.Fatalf("posix template must not silently discard the proto probe result: %q", posixCmd)
	}
	if !strings.Contains(WindowsConnServerPowerShellTemplate, "version --proto 2>$null") {
		t.Fatal("windows template must probe `wsh version --proto` with stderr suppressed")
	}
	if !strings.Contains(WindowsConnServerPowerShellTemplate, `Write-Output "wsh-proto none"`) {
		t.Fatal("windows template must print the wsh-proto none sentinel when the probe yields nothing")
	}
	if strings.Contains(WindowsConnServerPowerShellTemplate, "version --proto 2>$null\r\n") {
		t.Fatal("unexpected CRLF in windows template probe line")
	}
}

// assertPowerShellTemplateSyntaxValid parses a Windows connserver start script
// with the real PowerShell parser (Windows only). It is the guard against the
// PS 5.1 stderr/terminator regressions this task fixes.
func assertPowerShellTemplateSyntaxValid(t *testing.T, name string, script string) {
	t.Helper()
	if runtime.GOOS != "windows" {
		t.Skip("Windows PowerShell 5.1 regression test")
	}
	scriptPath := filepath.Join(t.TempDir(), name+".ps1")
	if err := os.WriteFile(scriptPath, []byte(script), 0o644); err != nil {
		t.Fatalf("cannot write %s script to temp file: %v", name, err)
	}
	harness := strings.Join([]string{
		`$src = Get-Content -Raw -LiteralPath ` + shellutil.HardQuotePowerShell(scriptPath),
		`$tokens = $null`,
		`$errors = $null`,
		`[System.Management.Automation.Language.Parser]::ParseInput($src, [ref]$tokens, [ref]$errors) | Out-Null`,
		`if ($errors.Count -gt 0) { $errors | ForEach-Object { [Console]::Error.WriteLine($_.Message) }; exit 1 }`,
		`Write-Output 'SYNTAX-OK'`,
	}, "; ")
	cmd := exec.Command("powershell", "-NoProfile", "-NonInteractive", "-Command", harness)
	var stdout strings.Builder
	var stderr strings.Builder
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("%s has PowerShell syntax errors: %v\nparser stderr:\n%s\nscript:\n%s", name, err, stderr.String(), script)
	}
	if !strings.Contains(stdout.String(), "SYNTAX-OK") {
		t.Fatalf("%s did not reach the syntax-ok marker; stdout=%q stderr=%q", name, stdout.String(), stderr.String())
	}
}

// TestWindowsConnServerPowerShellTemplateSyntaxValid parses the rendered
// Windows connserver template and locks the stderr / proto-sentinel shape:
// $ErrorActionPreference must be relaxed to "Continue" around BOTH native
// probes (PS 5.1 treats native stderr as a terminating error under "Stop") and
// restored to "Stop" right after capturing $LASTEXITCODE.
func TestWindowsConnServerPowerShellTemplateSyntaxValid(t *testing.T) {
	script := fmt.Sprintf(
		WindowsConnServerPowerShellTemplate,
		`Join-Path $HOME ".snorkeling\bin\wsh.exe"`,
		shellutil.HardQuotePowerShell("break@100.65.122.71"),
		"",
		"--router",
	)
	assertPowerShellTemplateSyntaxValid(t, "windows-connserver-template", script)

	continueIdx := strings.Index(script, `$ErrorActionPreference = "Continue"`)
	if continueIdx < 0 {
		t.Fatal("windows template must relax $ErrorActionPreference to Continue around native probes")
	}
	versionProbeIdx := strings.Index(script, "& $WshPath version 2>$null")
	if versionProbeIdx < 0 || versionProbeIdx < continueIdx {
		t.Fatalf("version probe must run after relaxing $ErrorActionPreference; continueIdx=%d probeIdx=%d", continueIdx, versionProbeIdx)
	}
	protoIdx := strings.Index(script, "version --proto 2>$null")
	if protoIdx < 0 {
		t.Fatal("windows template must probe `wsh version --proto`")
	}
	secondContinueIdx := strings.Index(script[versionProbeIdx:], `$ErrorActionPreference = "Continue"`)
	if secondContinueIdx < 0 {
		t.Fatal("windows template must relax $ErrorActionPreference again before the --proto probe")
	}
	stopAfterProtoIdx := strings.Index(script[versionProbeIdx:], `$ErrorActionPreference = "Stop"`)
	if stopAfterProtoIdx < 0 || protoIdx < versionProbeIdx+secondContinueIdx {
		t.Fatalf("windows template must restore $ErrorActionPreference = Stop after capturing $LASTEXITCODE (protoIdx=%d)", protoIdx)
	}
	for _, want := range []string{
		`$VersionExitCode = $LASTEXITCODE`,
		`$ProtoOut = (& $WshPath version --proto 2>$null | Out-String)`,
		`$ProtoExitCode = $LASTEXITCODE`,
		`Write-Output "wsh-proto none"`,
	} {
		if !strings.Contains(script, want) {
			t.Errorf("windows template is missing %q:\n%s", want, script)
		}
	}
}
