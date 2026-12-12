// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conncontroller

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/remote"
	"github.com/wavetermdev/waveterm/pkg/util/shellutil"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

func TestIsStreamlocalForwardDenied(t *testing.T) {
	err := errors.New("unable to request connection domain socket: ssh: streamlocal-forward@openssh.com request denied by peer")
	if !isStreamlocalForwardDenied(err) {
		t.Fatalf("expected streamlocal-forward denied error to be detected")
	}
}

func TestIsStreamlocalForwardDeniedRejectsOtherErrors(t *testing.T) {
	err := errors.New("unable to request connection domain socket: random failure")
	if isStreamlocalForwardDenied(err) {
		t.Fatalf("expected unrelated domain socket error to be rejected")
	}
}

func TestCancelConnectRequestsCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	conn := &SSHConn{
		lock:          &sync.Mutex{},
		lifecycleLock: &sync.Mutex{},
		Status:        Status_Connecting,
		connectCancel: cancel,
	}

	conn.cancelConnect()

	select {
	case <-ctx.Done():
	case <-time.After(time.Second):
		t.Fatal("expected connect context to be canceled")
	}
	conn.lock.Lock()
	cancelRequested := conn.connectCancelRequested
	conn.lock.Unlock()
	if !cancelRequested {
		t.Fatal("expected connect cancellation to be marked as user requested")
	}
}

func TestWindowsManualInstallRequiredClassification(t *testing.T) {
	err := fmt.Errorf("install failed: %w", remote.ErrWindowsAutoWshInstallRequiresManual)
	if got := wshInstallErrorCode(err); got != NoWshCode_ManualInstallRequired {
		t.Fatalf("expected manual install error code, got %q", got)
	}
	if got := diagnoseWshInstallError(err); !strings.Contains(got, "Manual install wsh") || !strings.Contains(got, "unavailable") {
		t.Fatalf("expected manual install guidance, got %q", got)
	}
}

func TestConnServerCmdTemplatePrefersExeOnWindowsShells(t *testing.T) {
	cmd := fmt.Sprintf(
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
	if !strings.Contains(cmd, `MINGW*|MSYS*|CYGWIN*`) {
		t.Fatalf("expected windows shell case in connserver command")
	}
	if !strings.Contains(cmd, `wshbin=~/.snorkeling/bin/wsh.exe`) {
		t.Fatalf("expected connserver command to assign wsh.exe")
	}
}

func TestMakeWindowsWshPathExprUsesHomeJoin(t *testing.T) {
	got := makeWindowsWshPathExpr(wavebase.RemoteFullWshBinPath)
	if got != `Join-Path $HOME ".snorkeling\bin\wsh.exe"` {
		t.Fatalf("unexpected windows wsh path expression: %q", got)
	}
}

func TestIsWindowsCmdUnknownCommandDetectsChineseCmdOutput(t *testing.T) {
	output := "'uname' " + string([]byte{0xb2, 0xbb, 0xca, 0xc7})
	if !isWindowsCmdUnknownCommand(output, "uname") {
		t.Fatalf("expected windows cmd unknown-command output to be detected")
	}
}

func TestMakeWindowsConnServerCmdUsesEncodedPowerShell(t *testing.T) {
	cmd := makeWindowsConnServerCmd(wavebase.RemoteFullWshBinPath, "break@100.65.122.71", "", "--router")
	if !strings.Contains(cmd, "powershell -NoProfile -NonInteractive") {
		t.Fatalf("expected remote command to use powershell")
	}
	if !strings.Contains(cmd, "-EncodedCommand") {
		t.Fatalf("expected remote powershell command to be encoded")
	}
	if strings.Contains(cmd, "Join-Path") || strings.Contains(cmd, "connserver") {
		t.Fatalf("expected raw powershell script to be encoded")
	}
}

func TestMakeWindowsConnServerProbeCmdUsesEncodedPowerShell(t *testing.T) {
	cmd := makeWindowsConnServerProbeCmd(wavebase.RemoteFullWshBinPath)
	if !strings.Contains(cmd, "powershell -NoProfile -NonInteractive") {
		t.Fatalf("expected probe command to use powershell")
	}
	if !strings.Contains(cmd, "-EncodedCommand") {
		t.Fatalf("expected probe command to be encoded")
	}
	if strings.Contains(cmd, "probe-ok") || strings.Contains(cmd, "WshPath") {
		t.Fatalf("expected raw probe script to be encoded")
	}
}

func TestProbeOutputMissingIsAllowed(t *testing.T) {
	stdout := "probe-missing"
	stderr := "[snorkeling-wsh-probe] WshExists=False"
	if !isWindowsProbeSuccess(stdout, stderr) {
		t.Fatalf("expected missing wsh probe to allow not-installed flow")
	}
}

func TestReadWshVersionLineSkipsPowerShellNoise(t *testing.T) {
	ch := make(chan utilfn.LineOutput, 2)
	ch <- utilfn.LineOutput{Line: "#< CLIXML"}
	ch <- utilfn.LineOutput{Line: "wsh v0.14.5-beta.4.snorkeling.0.0.42"}
	ctx, cancelFn := context.WithTimeout(context.Background(), time.Second)
	defer cancelFn()
	line, err := readWshVersionLine(ctx, ch, makeRecentLinesBuffer(5), makeRecentLinesBuffer(5))
	if err != nil {
		t.Fatalf("readWshVersionLine returned error: %v", err)
	}
	if line != "wsh v0.14.5-beta.4.snorkeling.0.0.42" {
		t.Fatalf("unexpected version line: %q", line)
	}
}

func TestReadWshVersionLineTimeoutIncludesRecentOutput(t *testing.T) {
	ch := make(chan utilfn.LineOutput, 1)
	ch <- utilfn.LineOutput{Line: "noise"}
	stdout := makeRecentLinesBuffer(5)
	stderr := makeRecentLinesBuffer(5)
	stderr.Add("[snorkeling-wsh-start] script started")
	ctx, cancelFn := context.WithTimeout(context.Background(), 10*time.Millisecond)
	defer cancelFn()
	_, err := readWshVersionLine(ctx, ch, stdout, stderr)
	if err == nil {
		t.Fatalf("expected timeout error")
	}
	errStr := err.Error()
	if !strings.Contains(errStr, "recent stdout") || !strings.Contains(errStr, "noise") || !strings.Contains(errStr, "script started") {
		t.Fatalf("expected timeout error to include recent output, got %q", errStr)
	}
}

func TestWrapConnServerStartErrorIncludesDiag(t *testing.T) {
	diag := makeConnServerStartDiag(ConnServerMode_DomainSocketRouter, ConnServerMode_StdioRouter, false, `cmdver err=timeout`, "~/.snorkeling/bin/wsh", "--router", "posix-sh")
	err := wrapConnServerStartError(errors.New("boom"), diag)
	errStr := err.Error()
	for _, want := range []string{"boom", "requestedMode=router-domainsocket", "startMode=router-stdio", "windows=false", "commandKind=posix-sh"} {
		if !strings.Contains(errStr, want) {
			t.Fatalf("expected wrapped error to contain %q, got %q", want, errStr)
		}
	}
}

// --- N-1205-wsh-sftp-pipeline red/green contract tests ---

// readConnControllerSource loads the package source for source-contract
// tests that lock session-count invariants (probe/detect dedup) which have
// no cheaper observable behavior without a live SSH server.
func readConnControllerSource(t *testing.T) string {
	t.Helper()
	src, err := os.ReadFile("conncontroller.go")
	if err != nil {
		t.Fatalf("cannot read conncontroller.go: %v", err)
	}
	return string(src)
}

func extractConnControllerFunc(t *testing.T, src string, marker string) string {
	t.Helper()
	idx := strings.Index(src, marker)
	if idx < 0 {
		t.Fatalf("source marker %q not found", marker)
	}
	rest := src[idx:]
	if end := strings.Index(rest[len(marker):], "\nfunc "); end >= 0 {
		return rest[:len(marker)+end]
	}
	return rest
}

// TestConnServerCmdTemplateReportsGzipCapability: the not-installed branch
// must carry the gzip capability back to the client with zero extra RTT so
// the install path can stream gzip instead of raw bytes.
func TestConnServerCmdTemplateReportsGzipCapability(t *testing.T) {
	if !strings.Contains(ConnServerCmdTemplate, "command -v gzip") {
		t.Fatal("ConnServerCmdTemplate must probe gzip availability in the not-installed branch")
	}
	cmd := fmt.Sprintf(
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
	if !strings.Contains(cmd, "not-installed ") {
		t.Fatalf("template must keep the not-installed marker for old clients")
	}
	if !strings.Contains(cmd, "gzip ") {
		t.Fatalf("template must emit the gzip capability marker: %q", cmd)
	}
}

// TestWshInstallSpeedupTryEnableWshPassesPlatform: tryEnableWsh already pays
// for one windows-remote detection (router mode choice); StartConnServer must
// receive that result instead of detecting again (3 serial SSH sessions -> 1).
func TestWshInstallSpeedupTryEnableWshPassesPlatform(t *testing.T) {
	src := readConnControllerSource(t)
	body := extractConnControllerFunc(t, src, "func (conn *SSHConn) tryEnableWsh(")
	if !strings.Contains(body, "startConnServerWithPlatform(") {
		t.Fatal("tryEnableWsh must pass the detected platform into startConnServerWithPlatform instead of re-detecting inside StartConnServer")
	}
	if strings.Contains(body, "conn.StartConnServer(") {
		t.Fatal("tryEnableWsh must not call the re-detecting StartConnServer wrapper")
	}
}

// TestWshInstallSpeedupNoWindowsProbeSession: the standalone connserver-start
// probe session duplicated every check the start template already performs
// (one extra PowerShell cold start before and after install).
func TestWshInstallSpeedupNoWindowsProbeSession(t *testing.T) {
	src := readConnControllerSource(t)
	body := extractConnControllerFunc(t, src, "func (conn *SSHConn) startConnServerWithPlatform(")
	if strings.Contains(body, "probeWindowsConnServerStart(") {
		t.Fatal("startConnServerWithPlatform must not run the standalone windows connserver probe; the start template's Write-Diag covers the same checks")
	}
}

// TestWshInstallSpeedupAsyncTempCleanup: the stale .temp sweep must not sit
// on the pre-upload hot path; it becomes a background task scheduled after
// the connserver comes up.
func TestWshInstallSpeedupAsyncTempCleanup(t *testing.T) {
	src := readConnControllerSource(t)
	body := extractConnControllerFunc(t, src, "func (conn *SSHConn) tryEnableWsh(")
	if !strings.Contains(body, "cleanupRemoteWshTempAsync(") {
		t.Fatal("tryEnableWsh must schedule the stale-temp cleanup as a background task after the connserver is up")
	}
}

// --- N-1212-wsh-remote-install-fix ---

// TestConnServerCmdTemplatePosixStrictness locks the POSIX strictness fixes in
// the connserver start template: printf instead of the non-portable `echo -n`, a
// { ...; exit 0; } group instead of a subshell (whose exit never terminates the
// outer sh -c), and the `wsh-proto none` sentinel instead of `|| true`.
func TestConnServerCmdTemplatePosixStrictness(t *testing.T) {
	cmd := fmt.Sprintf(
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
	if strings.Contains(cmd, "echo -n") {
		t.Fatalf("connserver template must not use the non-POSIX `echo -n`: %q", cmd)
	}
	for _, want := range []string{
		`printf 'not-installed '`,
		`{ printf 'not-installed '`,
		`exit 0; }`,
		`printf 'gzip '`,
		`printf 'wsh-proto none`,
	} {
		if !strings.Contains(cmd, want) {
			t.Errorf("connserver template is missing %q:\n%s", want, cmd)
		}
	}
	if strings.Contains(cmd, "(echo -n") || strings.Contains(cmd, `exit 0);`) {
		t.Fatalf("connserver template still contains the non-POSIX subshell not-installed branch: %q", cmd)
	}
}

// TestClassifyUnameSMOutput locks the uname -sm classifier: explicit POSIX
// identities return immediately (no more doomed `ver` / `cmd /c ver` sessions),
// MINGW/MSYS/CYGWIN normalize to windows, and anything else falls through.
func TestClassifyUnameSMOutput(t *testing.T) {
	cases := []struct {
		input      string
		known      bool
		isWindows  bool
		clientOs   string
		clientArch string
	}{
		{"Linux x86_64", true, false, "linux", "x64"},
		{"Linux aarch64\n", true, false, "linux", "arm64"},
		{"Darwin arm64", true, false, "darwin", "arm64"},
		{"FreeBSD amd64", true, false, "freebsd", "x64"},
		{"MINGW64_NT-10.0-26200 x86_64", true, true, "windows", "x64"},
		{"CYGWIN_NT-10.0 x86_64", true, true, "windows", "x64"},
		{"", false, false, "", ""},
		{"garbage", false, false, "", ""},
		{"three token output", false, false, "", ""},
		{"plan9 x86_64", false, false, "", ""},
	}
	for _, c := range cases {
		known, isWindows, clientOs, clientArch := classifyUnameSMOutput(c.input)
		if known != c.known || isWindows != c.isWindows || clientOs != c.clientOs || clientArch != c.clientArch {
			t.Errorf("classifyUnameSMOutput(%q) = (%v, %v, %q, %q), want (%v, %v, %q, %q)",
				c.input, known, isWindows, clientOs, clientArch, c.known, c.isWindows, c.clientOs, c.clientArch)
		}
	}
}

// TestDetectRemotePlatformQuickDelegation: the legacy detector must delegate to
// the quick probe (so the Linux/macOS early return also applies to StartConnServer).
func TestDetectRemotePlatformQuickDelegation(t *testing.T) {
	src := readConnControllerSource(t)
	body := extractConnControllerFunc(t, src, "func detectWindowsRemoteWithDiagnostics(")
	if !strings.Contains(body, "detectRemotePlatformQuick(") {
		t.Fatal("detectWindowsRemoteWithDiagnostics must delegate to detectRemotePlatformQuick")
	}
	quickBody := extractConnControllerFunc(t, src, "func detectRemotePlatformQuick(")
	if !strings.Contains(quickBody, `"uname -sm"`) {
		t.Fatal("detectRemotePlatformQuick must probe `uname -sm` first")
	}
	if !strings.Contains(quickBody, "classifyUnameSMOutput(") {
		t.Fatal("detectRemotePlatformQuick must classify the uname output via classifyUnameSMOutput")
	}
	// A known POSIX answer must return before the ver fallbacks are reached.
	classifyIdx := strings.Index(quickBody, "classifyUnameSMOutput(")
	verIdx := strings.Index(quickBody, `"ver"`)
	if classifyIdx < 0 || verIdx < 0 || classifyIdx > verIdx {
		t.Fatalf("classifyUnameSMOutput must be consulted before the `ver` fallback")
	}
}

// TestWshInstallSpeedupTryEnableWshPassesPlatformToInstall: the platform
// detected once in tryEnableWsh must flow into the install call so the POSIX
// upgrade no longer re-runs DetectRemotePlatform's probe sessions.
func TestWshInstallSpeedupTryEnableWshPassesPlatformToInstall(t *testing.T) {
	src := readConnControllerSource(t)
	body := extractConnControllerFunc(t, src, "func (conn *SSHConn) tryEnableWsh(")
	if !strings.Contains(body, "detectRemotePlatformQuick(") {
		t.Fatal("tryEnableWsh must use the quick platform probe")
	}
	if !strings.Contains(body, "installWshWithPlatform(ctx, osArchStr, detectedOs, detectedArch)") {
		t.Fatal("tryEnableWsh must pass the detected platform into installWshWithPlatform instead of re-detecting")
	}
	if strings.Contains(body, "conn.InstallWsh(") {
		t.Fatal("tryEnableWsh must not call the re-detecting InstallWsh wrapper")
	}
}

// TestInstallWshDelegationKeepsSignature: the public InstallWsh signature must
// stay unchanged and delegate with no platform passthrough.
func TestInstallWshDelegationKeepsSignature(t *testing.T) {
	src := readConnControllerSource(t)
	body := extractConnControllerFunc(t, src, "func (conn *SSHConn) InstallWsh(")
	if !strings.Contains(body, `installWshWithPlatform(ctx, osArchStr, "", "")`) {
		t.Fatalf("InstallWsh must delegate to installWshWithPlatform with empty platform passthrough:\n%s", body)
	}
}

// TestInstallWshWithPlatformProbesGzipForUpgrade: the POSIX upgrade / retry path
// has no gzip capability marker in its version line, so it must probe once to
// still upload the compressed stream. It must also reuse an already-detected
// platform and pass the conn:wshpath destination through.
func TestInstallWshWithPlatformProbesGzipForUpgrade(t *testing.T) {
	src := readConnControllerSource(t)
	body := extractConnControllerFunc(t, src, "func (conn *SSHConn) installWshWithPlatform(")
	for _, want := range []string{
		"remote.ProbeGzipSupport(ctx, client)",
		`clientOs != "windows" && !gzipSupported`,
		"detectedOs",
		"detectedArch",
		"RemoteWshPath: conn.getWshPath()",
	} {
		if !strings.Contains(body, want) {
			t.Errorf("installWshWithPlatform is missing %q:\n%s", want, body)
		}
	}
	if !strings.Contains(body, "remote.DetectRemotePlatform(ctx, client)") {
		t.Fatal("installWshWithPlatform must keep DetectRemotePlatform as the last-resort fallback")
	}
}

// TestUpdateWshPassesConfiguredWshPath: the manual update path must install to
// the conn:wshpath destination when the user configured one.
func TestUpdateWshPassesConfiguredWshPath(t *testing.T) {
	src := readConnControllerSource(t)
	body := extractConnControllerFunc(t, src, "func (conn *SSHConn) UpdateWsh(")
	if !strings.Contains(body, "RemoteWshPath: conn.getWshPath()") {
		t.Fatalf("UpdateWsh must pass conn.getWshPath() as the upload destination:\n%s", body)
	}
}
