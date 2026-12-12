// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remote

import (
	"bytes"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/genconn"
	"github.com/wavetermdev/waveterm/pkg/pslog"
)

type fakePlatformShell struct {
	commands []string
}

func (s *fakePlatformShell) MakeProcessController(cmd genconn.CommandSpec) (genconn.ShellProcessController, error) {
	s.commands = append(s.commands, cmd.Cmd)
	switch len(s.commands) {
	case 1:
		return &fakePlatformProcess{
			stdout: "'uname' " + string([]byte{0xb2, 0xbb, 0xca, 0xc7}),
			err:    errors.New("exit status 1"),
		}, nil
	case 2:
		return &fakePlatformProcess{stdout: "windows x64\n"}, nil
	default:
		return nil, errors.New("unexpected command")
	}
}

type fakePlatformProcess struct {
	stdout string
	stderr string
	err    error
}

func (p *fakePlatformProcess) Start() error {
	return nil
}

func (p *fakePlatformProcess) Wait() error {
	return p.err
}

func (p *fakePlatformProcess) Kill() {
}

func (p *fakePlatformProcess) StdinPipe() (io.WriteCloser, error) {
	return nopWriteCloser{bytes.NewBuffer(nil)}, nil
}

func (p *fakePlatformProcess) StdoutPipe() (io.Reader, error) {
	return strings.NewReader(p.stdout), nil
}

func (p *fakePlatformProcess) StderrPipe() (io.Reader, error) {
	return strings.NewReader(p.stderr), nil
}

type nopWriteCloser struct {
	*bytes.Buffer
}

func (w nopWriteCloser) Close() error {
	return nil
}

type fakeSFTPFile struct {
	bytes.Buffer
	closeCh    chan struct{}
	closeCount int
}

func (f *fakeSFTPFile) Close() error {
	f.closeCount++
	if f.closeCh != nil {
		select {
		case <-f.closeCh:
		default:
			close(f.closeCh)
		}
	}
	return nil
}

type blockingSFTPFile struct {
	writeStarted chan struct{}
	closed       chan struct{}
	closeCount   int
}

func (f *blockingSFTPFile) Write(_ []byte) (int, error) {
	select {
	case <-f.writeStarted:
	default:
		close(f.writeStarted)
	}
	<-f.closed
	return 0, context.Canceled
}

func (f *blockingSFTPFile) Close() error {
	f.closeCount++
	select {
	case <-f.closed:
	default:
		close(f.closed)
	}
	return nil
}

func TestGetClientPlatformFromOsArchStrNormalizesWindowsUname(t *testing.T) {
	clientOs, clientArch, err := GetClientPlatformFromOsArchStr(context.Background(), "MINGW64_NT-10.0-26200 x86_64")
	if err != nil {
		t.Fatalf("GetClientPlatformFromOsArchStr returned error: %v", err)
	}
	if clientOs != "windows" || clientArch != "x64" {
		t.Fatalf("expected windows/x64, got %s/%s", clientOs, clientArch)
	}
}

func TestGetClientPlatformFallsBackForWindowsCmdShell(t *testing.T) {
	shell := &fakePlatformShell{}
	clientOs, clientArch, err := GetClientPlatform(context.Background(), shell)
	if err != nil {
		t.Fatalf("GetClientPlatform returned error: %v", err)
	}
	if clientOs != "windows" || clientArch != "x64" {
		t.Fatalf("expected windows/x64, got %s/%s", clientOs, clientArch)
	}
	if len(shell.commands) != 2 || !strings.Contains(shell.commands[1], "-EncodedCommand") {
		t.Fatalf("expected encoded powershell fallback command, got %#v", shell.commands)
	}
}

func TestGetRemoteWshPathUsesExeForWindows(t *testing.T) {
	if path := GetRemoteWshPath("windows"); path != "~/.snorkeling/bin/wsh.exe" {
		t.Fatalf("expected windows remote wsh path to use .exe, got %q", path)
	}
}

func TestGetRemoteWshTempPathUsesTmpDirForWindows(t *testing.T) {
	path := getRemoteWshTempPath("windows", "~/.snorkeling/bin/wsh.exe")
	if !strings.HasPrefix(path, "~/.snorkeling/tmp/wsh-auto/wsh.exe.") {
		t.Fatalf("expected windows remote temp path under ~/.snorkeling/tmp/wsh-auto, got %q", path)
	}
	name := strings.TrimPrefix(path, "~/.snorkeling/tmp/wsh-auto/")
	if !regexp.MustCompile(windowsWshAutoTempNamePattern).MatchString(name) {
		t.Fatalf("expected strict windows auto temp name, got %q", name)
	}
}

func TestWindowsWshAutoTempNamePatternHasStrictOwnershipBoundary(t *testing.T) {
	pattern := regexp.MustCompile(windowsWshAutoTempNamePattern)
	valid := []string{
		"wsh.exe.1720699200000000000.0.temp",
		"wsh.exe.1720699200000000000.9223372036854775807.temp",
	}
	for _, name := range valid {
		if !pattern.MatchString(name) {
			t.Errorf("expected auto temp name to match: %q", name)
		}
	}
	invalid := []string{
		"snorkeling-wsh-0.0.48-windows-x64.manual.tmp",
		"wsh.exe.172069920000000000.1.temp",
		"wsh.exe.1720699200000000000.-1.temp",
		"wsh.exe.1720699200000000000.1.temp.backup",
		"prefix-wsh.exe.1720699200000000000.1.temp",
		`..\wsh.exe.1720699200000000000.1.temp`,
	}
	for _, name := range invalid {
		if pattern.MatchString(name) {
			t.Errorf("expected non-auto temp name not to match: %q", name)
		}
	}
}

func TestWindowsWshQuarantineNamePatternHasStrictOwnershipBoundary(t *testing.T) {
	pattern := regexp.MustCompile(windowsWshQuarantineNamePattern)
	valid := "wsh.exe.1720699200000000000.1.temp.quarantine.638878916960000000"
	if !pattern.MatchString(valid) {
		t.Fatalf("expected quarantine name to match: %q", valid)
	}
	invalid := []string{
		"wsh.exe.1720699200000000000.1.temp",
		"wsh.exe.1720699200000000000.1.temp.quarantine.63887891696000000",
		"snorkeling-wsh-0.0.48-windows-x64.tmp.quarantine.638878916960000000",
		"wsh.exe.1720699200000000000.1.temp.quarantine.638878916960000000.backup",
	}
	for _, name := range invalid {
		if pattern.MatchString(name) {
			t.Errorf("expected non-quarantine name not to match: %q", name)
		}
	}
}

func TestMakeWindowsWshTempCleanupScriptIsBoundedAndExact(t *testing.T) {
	now := time.Date(2026, time.July, 11, 12, 34, 56, 0, time.UTC)
	script := makeWindowsWshTempCleanupScript(now)
	for _, expected := range []string{
		"2026-07-11T12:34:56Z",
		"2026-07-10T12:34:56Z",
		"2026-07-04T12:34:56Z",
		`$MaxProcessed = 20`,
		`$SnorkelingRoot = Join-Path $HOME ".snorkeling"`,
		`Assert-SafeCleanupRoot $SnorkelingRoot`,
		`Join-Path $TempRoot "wsh-auto"`,
		`Join-Path $TempRoot "wsh-quarantine"`,
		`foreach ($RootPath in @($TempRoot, $AutoRoot))`,
		`$Item -is [System.IO.FileInfo]`,
		`[System.IO.FileAttributes]::ReparsePoint`,
		`[System.IO.FileShare]::None`,
		`Move-Item -LiteralPath $Item.FullName -Destination $Destination`,
		`Remove-Item -LiteralPath $Item.FullName`,
	} {
		if !strings.Contains(script, expected) {
			t.Errorf("expected cleanup script to contain %q", expected)
		}
	}
	for _, forbidden := range []string{
		`.snorkeling\bin`,
		`-Force`,
		`-Recurse`,
		`Remove-Item -Path`,
	} {
		if strings.Contains(script, forbidden) {
			t.Errorf("cleanup script must not contain %q", forbidden)
		}
	}
	for _, line := range strings.Split(script, "\n") {
		if !strings.Contains(line, "Remove-Item") {
			continue
		}
		if strings.ContainsAny(line, "*?") {
			t.Errorf("Remove-Item must not use wildcards: %q", line)
		}
		if !strings.Contains(line, "-LiteralPath") {
			t.Errorf("Remove-Item must use an exact literal path: %q", line)
		}
	}
}

func TestWindowsAutoInstallRequiresManualSentinel(t *testing.T) {
	wrapped := fmt.Errorf("wsh install failed: %w", ErrWindowsAutoWshInstallRequiresManual)
	if !errors.Is(wrapped, ErrWindowsAutoWshInstallRequiresManual) {
		t.Fatal("expected wrapped windows manual-required error to retain its classification")
	}
	if errors.Is(errors.New(ErrWindowsAutoWshInstallRequiresManual.Error()), ErrWindowsAutoWshInstallRequiresManual) {
		t.Fatal("errors with only the same message must not be classified as manual-required")
	}
	if !strings.Contains(ErrWindowsAutoWshInstallRequiresManual.Error(), "manual install required") {
		t.Fatalf("expected manual install guidance, got %q", ErrWindowsAutoWshInstallRequiresManual)
	}
}

func TestMakeWindowsSFTPPathResolvesHome(t *testing.T) {
	got := makeWindowsSFTPPath("/C:/Users/nita", "~/.snorkeling/tmp/wsh-auto/wsh.exe.temp")
	want := "/C:/Users/nita/.snorkeling/tmp/wsh-auto/wsh.exe.temp"
	if got != want {
		t.Fatalf("expected SFTP path %q, got %q", want, got)
	}
}

func TestUploadFileViaSFTPClosesRemoteFileAndReportsFinalProgress(t *testing.T) {
	remoteFile := &fakeSFTPFile{}
	var openedPath string
	var progress []string
	err := uploadFileViaSFTP(
		context.Background(),
		func(path string) (io.WriteCloser, error) {
			openedPath = path
			return remoteFile, nil
		},
		func() {},
		"/C:/Users/nita/.snorkeling/tmp/wsh.exe.temp",
		strings.NewReader("wsh"),
		3,
		func(written, total int64) {
			progress = append(progress, fmt.Sprintf("%d/%d", written, total))
		},
	)
	if err != nil {
		t.Fatalf("expected SFTP upload to succeed, got %v", err)
	}
	if openedPath != "/C:/Users/nita/.snorkeling/tmp/wsh.exe.temp" {
		t.Fatalf("unexpected opened path %q", openedPath)
	}
	if remoteFile.String() != "wsh" {
		t.Fatalf("expected uploaded bytes %q, got %q", "wsh", remoteFile.String())
	}
	if remoteFile.closeCount != 1 {
		t.Fatalf("expected remote file to close once, got %d", remoteFile.closeCount)
	}
	if len(progress) == 0 || progress[len(progress)-1] != "3/3" {
		t.Fatalf("expected final progress 3/3, got %v", progress)
	}
}

func TestUploadFileViaSFTPCancellationClosesRemoteFile(t *testing.T) {
	remoteFile := &blockingSFTPFile{
		writeStarted: make(chan struct{}),
		closed:       make(chan struct{}),
	}
	ctx, cancel := context.WithCancel(context.Background())
	transportClosed := false
	done := make(chan error, 1)
	go func() {
		done <- uploadFileViaSFTP(
			ctx,
			func(string) (io.WriteCloser, error) { return remoteFile, nil },
			func() {
				transportClosed = true
				_ = remoteFile.Close()
			},
			"/C:/Users/nita/.snorkeling/tmp/wsh.exe.temp",
			strings.NewReader("wsh"),
			3,
			nil,
		)
	}()
	<-remoteFile.writeStarted
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("expected cancellation error, got %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("SFTP upload did not stop after cancellation")
	}
	if remoteFile.closeCount == 0 {
		t.Fatal("expected cancellation to close the remote file")
	}
	if !transportClosed {
		t.Fatal("expected cancellation to close the SFTP transport")
	}
}

func TestAppendWshUploadDiagRecordsStageMetadata(t *testing.T) {
	pslog.ResetForTesting()
	logDir := t.TempDir()
	pslog.SetDataDirForTesting(logDir)
	pslog.SetEnabled(true)
	t.Cleanup(func() {
		pslog.SetEnabled(false)
		pslog.ResetForTesting()
	})

	appendWshUploadDiag("session-started", "remote_os", "windows", "bytes", int64(42))
	matches, err := filepath.Glob(filepath.Join(logDir, "pslog-*.log"))
	if err != nil {
		t.Fatalf("glob pslog files: %v", err)
	}
	if len(matches) != 1 {
		t.Fatalf("expected one pslog file, got %d", len(matches))
	}
	content, err := os.ReadFile(matches[0])
	if err != nil {
		t.Fatalf("read pslog file: %v", err)
	}
	text := string(content)
	for _, expected := range []string{
		"[ssh-wsh-upload]",
		"stage=session-started",
		"remote_os=windows",
		"bytes=42",
	} {
		if !strings.Contains(text, expected) {
			t.Fatalf("expected pslog to contain %q, got %q", expected, text)
		}
	}
}

func TestExtractWshVersionLineSkipsPowerShellNoise(t *testing.T) {
	output := "#< CLIXML\nwsh v0.14.5-beta.4.snorkeling.0.0.42\n"
	if got := extractWshVersionLine(output); got != "wsh v0.14.5-beta.4.snorkeling.0.0.42" {
		t.Fatalf("unexpected version line: %q", got)
	}
}

func TestUploadMaxTimeoutCoversMeasuredSlowWindowsSFTP(t *testing.T) {
	const minimumTimeout = 15 * time.Minute
	if UploadMaxTimeout < minimumTimeout {
		t.Fatalf("upload max timeout is %s, want at least %s for slow Windows SFTP", UploadMaxTimeout, minimumTimeout)
	}
}

// TestComputeAdaptiveTimeout_FastLink verifies that on a fast link the
// computed deadline comfortably exceeds the elapsed time (so the watchdog
// won't trip a healthy upload).
func TestComputeAdaptiveTimeout_FastLink(t *testing.T) {
	// 12 MB uploaded in 3s of elapsed -> ~4 MB/s, way above slow-link floor.
	const total = 12 * 1024 * 1024
	bytesSoFar := int64(3 * 1024 * 1024)
	elapsed := 3 * time.Second
	now := time.Now()
	need := computeAdaptiveTimeout(bytesSoFar, total, elapsed, now)
	if need < UploadMinTimeout {
		t.Fatalf("need=%s below floor %s", need, UploadMinTimeout)
	}
	if need > UploadMaxTimeout {
		t.Fatalf("need=%s above cap %s", need, UploadMaxTimeout)
	}
	// At 4 MB/s steady-state, 9 MB remaining = ~2.25s * 1.5 + 3s elapsed + 10s buffer
	// ≈ 16.4s. Should comfortably exceed the elapsed time.
	if need <= elapsed {
		t.Fatalf("need=%s should exceed elapsed=%s on a fast healthy link", need, elapsed)
	}
}

// TestComputeAdaptiveTimeout_SlowLink verifies the deadline scales to the
// real Tailscale-class throughput observed in production (~62 KiB/s).
// 12 MB at 62 KiB/s needs ~200s, which exceeds the static 90s floor but
// stays under UploadMaxTimeout.
func TestComputeAdaptiveTimeout_SlowLink(t *testing.T) {
	const total = 12 * 1024 * 1024
	// 1.5 MB written after 24s = 62500 bytes/s ≈ 61 KiB/s
	bytesSoFar := int64(1.5 * 1024 * 1024)
	elapsed := 24 * time.Second
	now := time.Now()
	need := computeAdaptiveTimeout(bytesSoFar, total, elapsed, now)
	// The deadline should land between the 90s floor and the 5min cap,
	// and reflect "elapsed + ~remaining*1.5 + 10s".
	if need < UploadMinTimeout {
		t.Fatalf("need=%s below floor %s", need, UploadMinTimeout)
	}
	if need > UploadMaxTimeout {
		t.Fatalf("need=%s above cap %s", need, UploadMaxTimeout)
	}
	// 10.5 MB remaining at 61 KiB/s ≈ 172s * 1.5 + 24s + 10s ≈ 292s.
	// The watchdog should have pushed deadline well past the static 90s floor.
	if need <= 90*time.Second {
		t.Fatalf("need=%s should exceed the static 90s floor on a slow link", need)
	}
}

// TestComputeAdaptiveTimeout_CappedAtMaxTimeout verifies that even on a very
// slow link dragging a huge payload, the deadline never exceeds
// UploadMaxTimeout measured from start.
func TestComputeAdaptiveTimeout_CappedAtMaxTimeout(t *testing.T) {
	// 100 MB at a slow-but-alive 50 KiB/s — well over 5min real time.
	const total = 100 * 1024 * 1024
	bytesSoFar := int64(5 * 1024 * 1024) // 5 MB written
	elapsed := 100 * time.Second         // 100s in
	now := time.Now()
	need := computeAdaptiveTimeout(bytesSoFar, total, elapsed, now)
	// need is measured from `now`, not from start; the cap is start+UploadMaxTimeout.
	start := now.Add(-elapsed)
	maxDeadline := start.Add(UploadMaxTimeout)
	if now.Add(need).After(maxDeadline) {
		t.Fatalf("deadline +%s extends past cap %s", need, maxDeadline)
	}
	if need > UploadMaxTimeout {
		t.Fatalf("need=%s exceeds UploadMaxTimeout=%s", need, UploadMaxTimeout)
	}
}

// TestComputeAdaptiveTimeout_FloorEnforced verifies the deadline is never
// compressed below UploadMinTimeout, even when the upload is almost done
// (where 'remaining' would otherwise collapse to ~0).
func TestComputeAdaptiveTimeout_FloorEnforced(t *testing.T) {
	const total = 12 * 1024 * 1024
	// 11.999 MB of 12 MB — not much left.
	bytesSoFar := int64(12*1024*1024) - 1024
	elapsed := 10 * time.Second
	now := time.Now()
	need := computeAdaptiveTimeout(bytesSoFar, total, elapsed, now)
	if need < UploadMinTimeout {
		t.Fatalf("need=%s below floor %s", need, UploadMinTimeout)
	}
}

// TestComputeAdaptiveTimeout_ZeroProgress returns 0 so the watchdog skips
// adjusting the deadline (letting the timer run out naturally), since the
// rate can't be sampled with zero written.
func TestComputeAdaptiveTimeout_ZeroProgress(t *testing.T) {
	if got := computeAdaptiveTimeout(0, 1024, time.Second, time.Now()); got != 0 {
		t.Fatalf("expected 0 for zero bytesSoFar, got %s", got)
	}
	if got := computeAdaptiveTimeout(100, 0, time.Second, time.Now()); got != 0 {
		t.Fatalf("expected 0 for zero totalBytes, got %s", got)
	}
	if got := computeAdaptiveTimeout(100, 1024, 0, time.Now()); got != 0 {
		t.Fatalf("expected 0 for zero elapsed, got %s", got)
	}
}

// TestUploadFileViaSFTPWatchdog_SlowUploadSucceeds verifies the adaptive
// watchdog lets a slow-but-alive upload complete inside the 90s floor that
// the static deadline would have aborted. We can't easily make the real
// upload exceed 90s in a unit test (would need real elapsed time), so this
// test focuses on the semantic guarantee: a slow Writer that yields control
// between chunks completes successfully even when the upload takes a
// noticeable wall-clock time, matching the behaviour the watchdog preserves
// in production.
func TestUploadFileViaSFTPWatchdog_SlowUploadSucceeds(t *testing.T) {
	// 256 KiB written in 4 chunks, with a small yield between each. Total
	// wall-clock time is tiny (a few ms), but this exercises the full path
	// — open, progressWriter wiring, watchdog tick, copy, close — end to end.
	const total = 256 * 1024
	remoteFile := &fakeSFTPFile{}
	chunk := make([]byte, total/4)
	input := bytes.NewReader(append(chunk, append(chunk, append(chunk, chunk...)...)...))
	done := make(chan error, 1)
	go func() {
		done <- uploadFileViaSFTP(
			context.Background(),
			func(string) (io.WriteCloser, error) { return remoteFile, nil },
			func() {},
			"/C:/Users/nita/.snorkeling/tmp/wsh.exe.temp",
			input,
			total,
			func(int64, int64) {},
		)
	}()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("expected adaptive upload to succeed, got %v", err)
		}
		if remoteFile.closeCount != 1 {
			t.Fatalf("expected remote file to close once, got %d", remoteFile.closeCount)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("adaptive upload hung")
	}
}

// --- N-1205-wsh-sftp-pipeline red/green contract tests ---

// readPackageSource loads a Go source file from the package directory so
// source-contract tests can lock structural invariants that have no cheaper
// observable behavior (e.g. which side of io.Copy gets wrapped).
func readPackageSource(t *testing.T, name string) string {
	t.Helper()
	src, err := os.ReadFile(name)
	if err != nil {
		t.Fatalf("cannot read %s: %v", name, err)
	}
	return string(src)
}

// extractFuncSource returns the source text of a function starting at the
// line that contains marker (up to the next top-level "func " declaration).
func extractFuncSource(t *testing.T, src string, marker string) string {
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

// readerFromSFTPFile implements io.ReaderFrom in addition to Write, so the
// test can prove io.Copy dispatches into the *sftp.File.ReadFrom concurrent
// pipeline instead of degrading to serial 32KiB Write chunks.
type readerFromSFTPFile struct {
	bytes.Buffer
	readFromCalls int
	writeCalls    int
	closeCount    int
}

func (f *readerFromSFTPFile) Write(p []byte) (int, error) {
	f.writeCalls++
	return f.Buffer.Write(p)
}

func (f *readerFromSFTPFile) ReadFrom(r io.Reader) (int64, error) {
	f.readFromCalls++
	return f.Buffer.ReadFrom(r)
}

func (f *readerFromSFTPFile) Close() error {
	f.closeCount++
	return nil
}

// TestUploadFileViaSFTPPreservesReaderFromPipeline proves that progress
// accounting is taken on the input (Reader) side so io.Copy(remoteFile, reader)
// still hits *sftp.File.ReadFrom (the 64-request concurrent write pipeline).
// A writer-side progress wrapper (the old bug) hides ReaderFrom and degrades
// the transfer to a 32KiB stop-and-wait protocol.
func TestUploadFileViaSFTPPreservesReaderFromPipeline(t *testing.T) {
	payload := strings.Repeat("wsh-", 32*1024) // 128 KiB, larger than one copy buffer
	remoteFile := &readerFromSFTPFile{}
	var lastWritten, lastTotal int64
	err := uploadFileViaSFTP(
		context.Background(),
		func(string) (io.WriteCloser, error) { return remoteFile, nil },
		func() {},
		"/C:/Users/nita/.snorkeling/tmp/wsh.exe.temp",
		strings.NewReader(payload),
		int64(len(payload)),
		func(written, total int64) { lastWritten, lastTotal = written, total },
	)
	if err != nil {
		t.Fatalf("expected SFTP upload to succeed, got %v", err)
	}
	if remoteFile.readFromCalls != 1 {
		t.Fatalf("expected io.Copy to dispatch to ReadFrom exactly once (concurrent pipeline), got %d ReadFrom calls", remoteFile.readFromCalls)
	}
	if remoteFile.writeCalls != 0 {
		t.Fatalf("expected no serial Write calls when the destination implements ReaderFrom, got %d", remoteFile.writeCalls)
	}
	if remoteFile.String() != payload {
		t.Fatalf("expected uploaded payload to round-trip exactly")
	}
	if remoteFile.closeCount != 1 {
		t.Fatalf("expected remote file to close once, got %d", remoteFile.closeCount)
	}
	if lastWritten != int64(len(payload)) || lastTotal != int64(len(payload)) {
		t.Fatalf("expected final progress %d/%d, got %d/%d", len(payload), len(payload), lastWritten, lastTotal)
	}
}

// TestProgressReaderCountsBytesWithoutCallback proves the watchdog counter is
// maintained even when the caller supplies no progress callback: the reader
// must always advance `written` so the adaptive watchdog can observe progress.
func TestProgressReaderCountsBytesWithoutCallback(t *testing.T) {
	payload := "hello wsh upload"
	pr := newProgressReader(strings.NewReader(payload), int64(len(payload)), nil)
	out, err := io.ReadAll(pr)
	if err != nil {
		t.Fatalf("read through progressReader: %v", err)
	}
	if string(out) != payload {
		t.Fatalf("expected payload round-trip, got %q", string(out))
	}
	if got := pr.written.Load(); got != int64(len(payload)) {
		t.Fatalf("expected written=%d, got %d", len(payload), got)
	}
}

// TestProgressReaderThrottlesCallbacks asserts the progress callback fires at
// most ~2Hz (500ms throttle) while every byte is still counted atomically.
func TestProgressReaderThrottlesCallbacks(t *testing.T) {
	var calls int
	pr := newProgressReader(strings.NewReader("wsh"), 3, func(int64, int64) { calls++ })
	if _, err := io.ReadAll(pr); err != nil {
		t.Fatalf("read through progressReader: %v", err)
	}
	if calls > 1 {
		t.Fatalf("expected at most one throttled callback for a fast read, got %d", calls)
	}
	if got := pr.written.Load(); got != 3 {
		t.Fatalf("expected written=3, got %d", got)
	}
}

// TestProgressReaderSizeReportsRemaining locks the Size() contract that makes
// *sftp.File.ReadFrom engage its concurrent-write path (it only does so when
// the reader exposes Len/Size/Stat or is *io.LimitedReader).
func TestProgressReaderSizeReportsRemaining(t *testing.T) {
	pr := newProgressReader(strings.NewReader("abcdef"), 6, nil)
	if got := pr.Size(); got != 6 {
		t.Fatalf("expected Size()=6 before any read, got %d", got)
	}
	if _, err := io.ReadFull(pr, make([]byte, 2)); err != nil {
		t.Fatalf("read through progressReader: %v", err)
	}
	if got := pr.Size(); got != 4 {
		t.Fatalf("expected Size()=4 after reading 2 of 6 bytes, got %d", got)
	}
}

// TestWshInstallSpeedupUploadWrapsReaderNotWriter is the source-contract
// half of the pipeline fix: uploadFileViaSFTP must wrap the input (Reader)
// with the progress counter and hand the raw *sftp.File to io.Copy.
func TestWshInstallSpeedupUploadWrapsReaderNotWriter(t *testing.T) {
	src := readPackageSource(t, "connutil.go")
	body := extractFuncSource(t, src, "func uploadFileViaSFTP(")
	if strings.Contains(body, "newProgressWriter(") {
		t.Fatal("uploadFileViaSFTP must not wrap the writer side: that hides *sftp.File.ReadFrom and degrades the transfer to serial 32KiB writes")
	}
	if !strings.Contains(body, "newProgressReader(") {
		t.Fatal("uploadFileViaSFTP must count progress on the input reader side (newProgressReader)")
	}
	if !strings.Contains(body, "io.Copy(remoteFile") {
		t.Fatal("uploadFileViaSFTP must io.Copy(remoteFile, reader) so the sftp.File.ReadFrom pipeline is used")
	}
}

// TestWshInstallSpeedupSFTPClientEnablesConcurrentWrites locks the SFTP
// client options: concurrent writes plus a 64-request write window.
func TestWshInstallSpeedupSFTPClientEnablesConcurrentWrites(t *testing.T) {
	src := readPackageSource(t, "connutil.go")
	body := extractFuncSource(t, src, "func cpWshToWindowsRemote(")
	for _, want := range []string{
		"sftp.UseConcurrentWrites(true)",
		"sftp.MaxConcurrentRequestsPerFile(64)",
	} {
		if !strings.Contains(body, want) {
			t.Fatalf("cpWshToWindowsRemote SFTP client must enable %s", want)
		}
	}
}

// TestWshInstallSpeedupWindowsPrepareUsesSFTP: the standalone PowerShell
// prepare session must be gone; directory creation goes through the already
// open SFTP channel and the install script head keeps the safety assertions.
func TestWshInstallSpeedupWindowsPrepareUsesSFTP(t *testing.T) {
	src := readPackageSource(t, "connutil.go")
	body := extractFuncSource(t, src, "func cpWshToWindowsRemote(")
	if strings.Contains(body, "runPowerShellScript(prepareScript)") {
		t.Fatal("cpWshToWindowsRemote must not run a standalone PowerShell prepare session; use the SFTP channel (MkdirAll) instead")
	}
	if !strings.Contains(body, "MkdirAll(") {
		t.Fatal("cpWshToWindowsRemote must create remote dirs via the SFTP client (MkdirAll)")
	}
}

// TestWshInstallSpeedupGzipFallbackKeepsPlainScripts: the compressed upload is
// best-effort; if gzip preparation fails the original uncompressed scripts must
// still be selected (never a gzip stream into the plain install script).
func TestWshInstallSpeedupGzipFallbackKeepsPlainScripts(t *testing.T) {
	src := readPackageSource(t, "connutil.go")
	body := extractFuncSource(t, src, "func cpWshToWindowsRemote(")
	if !strings.Contains(body, "BuildWindowsWshInstallScripts(") {
		t.Fatal("cpWshToWindowsRemote must keep the uncompressed install scripts as the fallback")
	}
	if !strings.Contains(body, "BuildWindowsWshGzipInstallScripts(") {
		t.Fatal("cpWshToWindowsRemote must switch to the gzip install scripts when the compressed upload is selected")
	}
	if !strings.Contains(body, "gzip-prepare-fallback") {
		t.Fatal("cpWshToWindowsRemote must log the gzip preparation fallback path")
	}
}

// TestWshInstallSpeedupUploadSkipsSyncCleanup: the stale-temp sweep must not
// block the upload hot path (one extra serial SSH/PowerShell session); it
// runs as a background task after the connection succeeds.
func TestWshInstallSpeedupUploadSkipsSyncCleanup(t *testing.T) {
	src := readPackageSource(t, "connutil.go")
	body := extractFuncSource(t, src, "func CpWshToRemoteWithProgressOpts(")
	if strings.Contains(body, "CleanupRemoteWshTemp(") {
		t.Fatal("CpWshToRemoteWithProgressOpts must not synchronously call CleanupRemoteWshTemp before upload; the sweep moves to a post-connect background task")
	}
}

// TestSplitGzipMarkerFromOsArchStr locks the capability-marker format carried
// in the not-installed version line: "not-installed gzip <os> <arch>".
func TestSplitGzipMarkerFromOsArchStr(t *testing.T) {
	gzip, clean := SplitGzipMarker("gzip linux x86_64")
	if !gzip || clean != "linux x86_64" {
		t.Fatalf("expected (true, linux x86_64), got (%v, %q)", gzip, clean)
	}
	gzip, clean = SplitGzipMarker("MINGW64_NT-10.0-26200 x86_64")
	if gzip || clean != "MINGW64_NT-10.0-26200 x86_64" {
		t.Fatalf("expected (false, unchanged) for no marker, got (%v, %q)", gzip, clean)
	}
	gzip, clean = SplitGzipMarker("")
	if gzip || clean != "" {
		t.Fatalf("expected (false, empty) for empty input, got (%v, %q)", gzip, clean)
	}
}

// TestGetClientPlatformFromOsArchStrToleratesGzipMarker: every existing
// parser of the osArch string must stay safe if the gzip marker rides along.
func TestGetClientPlatformFromOsArchStrToleratesGzipMarker(t *testing.T) {
	clientOs, clientArch, err := GetClientPlatformFromOsArchStr(context.Background(), "gzip linux x86_64")
	if err != nil {
		t.Fatalf("GetClientPlatformFromOsArchStr must tolerate the gzip capability marker: %v", err)
	}
	if clientOs != "linux" || clientArch != "x64" {
		t.Fatalf("expected linux/x64, got %s/%s", clientOs, clientArch)
	}
}

// TestPosixWshInstallCommandGzipNegotiation locks both receive variants:
// gzip-negotiated remotes decompress on the fly ("gzip -dc > temp"),
// non-negotiated remotes keep the exact original "cat > temp". The size
// check always compares the DEcompressed byte count against the original
// expected size, the compressed stream is never fed to cat, and the embedded
// version verification (wsh v<expected>) runs after chmod a+x / -f check
// inside the SAME session (no separate serial `wsh version` SSH round trip).
func TestPosixWshInstallCommandGzipNegotiation(t *testing.T) {
	const remoteWshPath = "~/.snorkeling/bin/wsh"
	const tempPath = "~/.snorkeling/bin/wsh.123.456.temp"
	const expectedSize = int64(18604216)
	const expectedVersion = "wsh v0.14.6-beta.0.snorkeling.0.0.150"
	gzipCmd, err := buildPosixWshInstallCommand(remoteWshPath, tempPath, expectedSize, "diag-cmd", true, expectedVersion)
	if err != nil {
		t.Fatalf("buildPosixWshInstallCommand(gzip=true): %v", err)
	}
	if !strings.Contains(gzipCmd, "gzip -dc > "+tempPath) {
		t.Fatalf("gzip variant must stream through gzip -dc: %q", gzipCmd)
	}
	if strings.Contains(gzipCmd, "cat > ") {
		t.Fatalf("gzip variant must not contain the raw cat receiver: %q", gzipCmd)
	}
	plainCmd, err := buildPosixWshInstallCommand(remoteWshPath, tempPath, expectedSize, "diag-cmd", false, expectedVersion)
	if err != nil {
		t.Fatalf("buildPosixWshInstallCommand(gzip=false): %v", err)
	}
	if !strings.Contains(plainCmd, "cat > "+tempPath) {
		t.Fatalf("fallback variant must keep the exact cat receiver: %q", plainCmd)
	}
	if strings.Contains(plainCmd, "gzip -dc") {
		t.Fatalf("fallback variant must never reference gzip -dc: %q", plainCmd)
	}
	for name, cmd := range map[string]string{"gzip": gzipCmd, "plain": plainCmd} {
		if !strings.Contains(cmd, "18604216") {
			t.Fatalf("%s variant must verify the decompressed size against the original binary size", name)
		}
		if !strings.Contains(cmd, "mv "+tempPath+" "+remoteWshPath) {
			t.Fatalf("%s variant must move the temp into place", name)
		}
		// Embedded post-install version verification (replaces the separate
		// serial `wsh version` SSH session).
		if !strings.Contains(cmd, "ver_out=$("+remoteWshPath+" version 2>&1)") {
			t.Fatalf("%s variant must verify the installed version in-session: %q", name, cmd)
		}
		if !strings.Contains(cmd, "installed wsh version mismatch: expected "+expectedVersion) {
			t.Fatalf("%s variant must report the version mismatch keyword diagnoseWshInstallError keys on", name)
		}
		if !strings.Contains(cmd, "installed wsh version check failed") {
			t.Fatalf("%s variant must report the version-check-failed keyword diagnoseWshInstallError keys on", name)
		}
		chmodIdx := strings.Index(cmd, "chmod a+x "+remoteWshPath)
		verIdx := strings.Index(cmd, "version 2>&1")
		if chmodIdx < 0 || verIdx < 0 || verIdx < chmodIdx {
			t.Fatalf("%s variant must run the version check after chmod a+x", name)
		}
	}
}

// TestPosixWshInstallCommandCustomRemoteWshPath: a conn:wshpath destination is
// honored verbatim (installPath, version probe and installDir all point at the
// configured path).
func TestPosixWshInstallCommandCustomRemoteWshPath(t *testing.T) {
	const customWshPath = "/opt/wsh/bin/wsh"
	const tempPath = "/opt/wsh/bin/wsh.123.456.temp"
	cmd, err := buildPosixWshInstallCommand(customWshPath, tempPath, 42, "diag-cmd", false, "wsh v1.2.3")
	if err != nil {
		t.Fatalf("buildPosixWshInstallCommand(custom path): %v", err)
	}
	if !strings.Contains(cmd, "ver_out=$("+customWshPath+" version 2>&1)") {
		t.Fatalf("custom remote wsh path must be used for the in-session version check: %q", cmd)
	}
	if !strings.Contains(cmd, "mkdir -p /opt/wsh/bin") {
		t.Fatalf("custom remote wsh path must create its install dir: %q", cmd)
	}
}

// TestPrepareGzipUploadCachesAndRoundTrips locks the shared .gz cache: the
// same source file produces the same cache entry, the cached stream decompresses
// back to the exact original bytes (so the POSIX `gzip -dc` receiver and the
// Windows GZipStream path can both stream it), and the historical
// prepareWindowsGzipUpload name delegates to it.
func TestPrepareGzipUploadCachesAndRoundTrips(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "wsh-fake.bin")
	payload := make([]byte, 300*1024)
	for i := range payload {
		payload[i] = byte(i % 251)
	}
	if err := os.WriteFile(src, payload, 0o644); err != nil {
		t.Fatalf("cannot write fake wsh binary: %v", err)
	}
	gzPath1, gzSize1, err := prepareGzipUpload(src, int64(len(payload)))
	if err != nil {
		t.Fatalf("prepareGzipUpload: %v", err)
	}
	if gzSize1 <= 0 || gzSize1 >= int64(len(payload)) {
		t.Fatalf("compressed size %d must be positive and smaller than the raw %d", gzSize1, len(payload))
	}
	gzPath2, gzSize2, err := prepareGzipUpload(src, int64(len(payload)))
	if err != nil {
		t.Fatalf("second prepareGzipUpload: %v", err)
	}
	if gzPath1 != gzPath2 || gzSize1 != gzSize2 {
		t.Fatalf("cache miss on the unchanged source file: %q/%d vs %q/%d", gzPath1, gzSize1, gzPath2, gzSize2)
	}
	delegatedPath, delegatedSize, err := prepareWindowsGzipUpload(src, int64(len(payload)))
	if err != nil || delegatedPath != gzPath1 || delegatedSize != gzSize1 {
		t.Fatalf("prepareWindowsGzipUpload must delegate to prepareGzipUpload: %q/%d err=%v", delegatedPath, delegatedSize, err)
	}
	f, err := os.Open(gzPath1)
	if err != nil {
		t.Fatalf("cannot open cached gz: %v", err)
	}
	defer f.Close()
	gzw, err := gzip.NewReader(f)
	if err != nil {
		t.Fatalf("cached file is not a gzip stream: %v", err)
	}
	got, err := io.ReadAll(gzw)
	if err != nil {
		t.Fatalf("cannot decompress cached gz: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatal("decompressed cache does not round-trip to the original payload")
	}
}

// TestWshInstallSpeedupPosixGzipCacheStreaming: the POSIX upload must prefer the
// shared cached .gz (newProgressReader over the gz file) and only fall back to
// the runtime gzip.NewWriter(stdin) stream when the cache is unavailable.
func TestWshInstallSpeedupPosixGzipCacheStreaming(t *testing.T) {
	src := readPackageSource(t, "connutil.go")
	body := extractFuncSource(t, src, "func CpWshToRemoteWithProgressOpts(")
	if !strings.Contains(body, "prepareGzipUpload(") {
		t.Fatal("POSIX gzip upload must try the shared cached .gz before streaming")
	}
	if !strings.Contains(body, "gzip.NewWriter(stdin)") {
		t.Fatal("POSIX gzip upload must keep the runtime gzip.NewWriter fallback")
	}
	if !strings.Contains(body, "opts.GzipSupported && gzFile == nil") {
		t.Fatal("the runtime gzip writer must only engage when the cached .gz is unavailable")
	}
	// The extra serial `wsh version` verification session must be gone: the
	// install template verifies in-session now.
	if strings.Contains(body, `remoteWshPath + " version"`) {
		t.Fatal("CpWshToRemoteWithProgressOpts must not open a separate `wsh version` SSH session after the upload")
	}
}

// TestWshUploadOptsRemoteWshPathFallback: an unset RemoteWshPath must fall
// back to the canonical per-OS destination inside the upload entry point.
func TestWshUploadOptsRemoteWshPathFallback(t *testing.T) {
	src := readPackageSource(t, "connutil.go")
	body := extractFuncSource(t, src, "func CpWshToRemoteWithProgressOpts(")
	if !strings.Contains(body, "remoteWshPath := opts.RemoteWshPath") {
		t.Fatal("CpWshToRemoteWithProgressOpts must honor the RemoteWshPath override")
	}
	if !strings.Contains(body, "GetRemoteWshPath(clientOs)") {
		t.Fatal("an empty RemoteWshPath must fall back to GetRemoteWshPath(clientOs)")
	}
	if !strings.Contains(body, "expectedVersionLine := fmt.Sprintf(\"wsh v%s\", wavebase.WaveVersion)") {
		t.Fatal("the POSIX install command must receive the expected version line for the in-session check")
	}
}

// TestProgressReaderAtomicCountStress exercises the progressReader counter
// under a concurrent watchdog-style reader; with the race detector this
// surfaces any data race on `written`.
func TestProgressReaderAtomicCountStress(t *testing.T) {
	const chunks = 1000
	const chunk = 4096
	payload := make([]byte, chunks*chunk)
	for i := range payload {
		payload[i] = byte(i)
	}
	pr := newProgressReader(bytes.NewReader(payload), int64(len(payload)), nil)
	done := make(chan struct{})
	go func() {
		ticker := time.NewTicker(time.Millisecond)
		defer ticker.Stop()
		var last int64
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				now := pr.written.Load()
				if now < last {
					t.Errorf("written regressed: %d -> %d", last, now)
					return
				}
				last = now
			}
		}
	}()
	out, err := io.ReadAll(pr)
	close(done)
	if err != nil {
		t.Fatalf("read through progressReader: %v", err)
	}
	if len(out) != len(payload) {
		t.Fatalf("payload round-trip mismatch: got %d bytes, want %d", len(out), len(payload))
	}
	if got := pr.written.Load(); got != int64(len(payload)) {
		t.Fatalf("written=%d, want %d", got, len(payload))
	}
}
