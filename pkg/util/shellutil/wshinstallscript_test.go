// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package shellutil

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unicode/utf16"
)

// decodePowerShellEncodedCommand extracts the raw script carried by a
// `powershell -NoProfile -NonInteractive -EncodedCommand <base64-utf16le>` invocation.
// PowerShell expects the encoded payload to be UTF-16LE base64, so we decode base64 and
// then re-interpret the bytes as little-endian UTF-16 code units before joining them
// into a Go string. Returns the input unchanged if it does not look like an encoded
// command.
func decodePowerShellEncodedCommand(t *testing.T, cmd string) string {
	t.Helper()
	idx := strings.Index(cmd, "-EncodedCommand ")
	if idx < 0 {
		return cmd
	}
	encoded := strings.TrimSpace(cmd[idx+len("-EncodedCommand "):])
	// The encoded payload may inherit a trailing quote added by MakePowerShellEncodedCommand.
	encoded = strings.Trim(encoded, "\"'")
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		t.Fatalf("cannot base64-decode -EncodedCommand payload: %v\nraw: %q", err, cmd)
	}
	if len(raw)%2 != 0 {
		t.Fatalf("encoded payload is not a UTF-16LE byte stream (odd length %d): %q", len(raw), cmd)
	}
	units := make([]uint16, len(raw)/2)
	for i := 0; i < len(raw); i += 2 {
		units[i/2] = uint16(raw[i]) | uint16(raw[i+1])<<8
	}
	return string(utf16.Decode(units))
}

func TestPowerShellStdinCommandUsesFramedLoader(t *testing.T) {
	if len(PowerShellStdinCommand) >= 8191 {
		t.Fatalf("PowerShell stdin launcher exceeds the cmd.exe command-line limit: %d", len(PowerShellStdinCommand))
	}
	if strings.Contains(PowerShellStdinCommand, "-Command -") {
		t.Errorf("PowerShell stdin launcher must not use the multiline-incompatible -Command - mode")
	}
	loader := decodePowerShellEncodedCommand(t, PowerShellStdinCommand)
	for _, marker := range []string{"[Console]::In.ReadLine()", "[ScriptBlock]::Create", powerShellStdinTerminator, "missing PowerShell stdin terminator"} {
		if !strings.Contains(loader, marker) {
			t.Errorf("PowerShell stdin loader is missing %q: %s", marker, loader)
		}
	}
}

func TestPowerShellStdinCommandExecutesMultilineScript(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("Windows PowerShell 5.1 regression test")
	}
	commandParts := strings.Fields(PowerShellStdinCommand)
	if len(commandParts) < 2 {
		t.Fatalf("invalid PowerShell stdin launcher: %q", PowerShellStdinCommand)
	}
	cmd := exec.Command(commandParts[0], commandParts[1:]...)
	cmd.Stdin = strings.NewReader(strings.Join([]string{
		`$ErrorActionPreference = "Stop"`,
		`try {`,
		`    Write-Output "stdin-multiline-ran"`,
		`} catch {`,
		`    exit 1`,
		`}`,
		powerShellStdinTerminator,
		``,
	}, "\n"))
	var stdout strings.Builder
	var stderr strings.Builder
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("PowerShell stdin launcher failed: %v\nstderr: %s", err, stderr.String())
	}
	if strings.TrimSpace(stdout.String()) != "stdin-multiline-ran" {
		t.Fatalf("PowerShell stdin launcher did not execute the multiline script; stdout=%q stderr=%q", stdout.String(), stderr.String())
	}
}

// TestBuildWindowsWshInstallScriptsHardeningMarkers asserts that the generated install
// command carries the full set of hardening features the manual install flow was
// written to provide. These markers are what makes the install safe, not just functional;
// their presence is the contract between the manual and automatic install paths sharing
// this code. If a marker is missing the install has lost a safety property and the test
// must fail loudly.
func TestBuildWindowsWshInstallScriptsHardeningMarkers(t *testing.T) {
	const tempPath = "~/.snorkeling/tmp/wsh.exe.050101.000000.0000.tmp"
	const expectedPowerShellTempPath = `.snorkeling\tmp\wsh.exe.050101.000000.0000.tmp`
	const wshPath = "$HOME/.snorkeling/bin/wsh.exe"
	const expectedSize = int64(12345)
	const expectedSHA256 = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
	const expectedVersion = "wsh v0.14.5-beta.4.snorkeling.0.0.47"

	prepareCmd, installCmd, cleanupCmd := BuildWindowsWshInstallScripts(tempPath, wshPath, expectedSize, expectedSHA256, expectedVersion)

	// SSH must receive only the fixed short PowerShell launcher as its command;
	// these generated values are sent through stdin and therefore must be raw scripts.
	for _, script := range []struct{ name, value string }{
		{"prepare", prepareCmd},
		{"install", installCmd},
		{"cleanup", cleanupCmd},
	} {
		if strings.TrimSpace(script.value) == "" {
			t.Errorf("%s script must not be empty", script.name)
		}
		if strings.Contains(script.value, "-EncodedCommand") || strings.Contains(script.value, "powershell -NoProfile") {
			t.Errorf("%s must be raw PowerShell sent through stdin, got command wrapper: %q", script.name, script.value)
		}
		if !strings.HasSuffix(strings.TrimSpace(script.value), powerShellStdinTerminator) {
			t.Errorf("%s script must end with the PowerShell stdin terminator", script.name)
		}
	}

	// The install command embeds the prepare script at its head, so all the prepare
	// markers must appear in the decoded install command too.
	installScript := decodePowerShellEncodedCommand(t, installCmd)

	// Markers that prove each safety property is present in the install script.
	type marker struct {
		name     string
		fragment string
	}
	markers := []marker{
		{"stop-on-error", `$ErrorActionPreference = "Stop"`},
		{"safe-dir-guard", `function Assert-SafeInstallDirectory`},
		{"temp-size-check", `if ($TempFile.Length -ne $ExpectedSize)`},
		{"sha256-check", `Get-FileHash -LiteralPath $TempPath -Algorithm SHA256`},
		{"sha256-orderless-compare", `[System.StringComparison]::OrdinalIgnoreCase`},
		{"install-lock-file", `.wsh-manual-install.lock`},
		{"install-lock-exclusive-open", `[System.IO.FileShare]::None`},
		{"existing-file-regular-check", `existing wsh path is not a regular file`},
		{"atomic-replace", `[System.IO.File]::Replace($TempPath, $WshPath, $BackupPath, $true)`},
		{"backup-path-guid", `$BackupPath = $WshPath + ".backup-" + [Guid]::NewGuid()`},
		{"version-verify", `& $WshPath version`},
		{"version-exact-match", `$_ -ceq $ExpectedVersion`},
		{"rollback-replace", `[System.IO.File]::Replace($BackupPath, $WshPath, $null, $true)`},
		{"rollback-remove", `Remove-Item -LiteralPath $WshPath -ErrorAction Stop`},
		{"install-failure-throw", `throw ("wsh install failed:`},
		{"stage-version", `$InstallStage = "version"`},
		{"plain-stderr", `[Console]::Error.WriteLine(("wsh-install-error stage={0}: {1}"`},
		{"temp-finally-cleanup", `finally {`},
		{"reparse-point-trap-reject", `refusing to clean non-regular wsh temp path`},
	}
	var missing []string
	for _, m := range markers {
		if !strings.Contains(installScript, m.fragment) {
			missing = append(missing, m.name)
		}
	}
	if len(missing) > 0 {
		t.Fatalf("install script is missing hardening markers: %v\nfull decoded install script:\n%s", missing, installScript)
	}

	// The expected size, hash, and version must all appear verbatim in the install script,
	// so a wrong upload (size/hash mismatch) or wrong binary (version mismatch) is caught.
	if !strings.Contains(installScript, "12345") {
		t.Errorf("install script must reference expected size 12345")
	}
	if !strings.Contains(installScript, expectedSHA256) {
		t.Errorf("install script must reference expected SHA-256 hash")
	}
	if !strings.Contains(installScript, expectedVersion) {
		t.Errorf("install script must reference expected version line %q", expectedVersion)
	}

	// SFTP 和 PowerShell 都使用相对于 home 的临时路径，确认脚本不会把 shell 的 ~ 标记当作普通目录名。
	if strings.Contains(installScript, tempPath) {
		t.Errorf("install script must not contain the un-escaped forward-slash temp path: %q", tempPath)
	}
	if strings.Contains(installScript, `~\.snorkeling`) {
		t.Errorf("install script must not join $HOME with a literal tilde path")
	}
	if !strings.Contains(installScript, expectedPowerShellTempPath) {
		t.Errorf("install script must contain the normalized home-relative temp path")
	}

	// The cleanup script must remove the half-written temp file when an upload/install
	// aborted, so a later install is not blocked by it. Decode and check it references
	// the temp path and a Remove-Item with -LiteralPath (no wildcards).
	cleanupScript := decodePowerShellEncodedCommand(t, cleanupCmd)
	if strings.Contains(cleanupScript, `~\.snorkeling`) {
		t.Errorf("cleanup script must not join $HOME with a literal tilde path")
	}
	if !strings.Contains(cleanupScript, expectedPowerShellTempPath) {
		t.Errorf("cleanup script must reference the normalized home-relative temp path:\n%s", cleanupScript)
	}
	if !strings.Contains(cleanupScript, "Remove-Item -LiteralPath $TempPath") {
		t.Errorf("cleanup script must Remove-Item -LiteralPath $TempPath:\n%s", cleanupScript)
	}
	if strings.Contains(cleanupScript, "*") {
		t.Errorf("cleanup script must not use wildcards:\n%s", cleanupScript)
	}
}

// TestWshFileMetadataSumsRealFile verifies WshFileMetadata produces a stable hex SHA-256
// and size that match an independent io.Copy + sha256 computation. This locks the
// contract the install paths depend on: caller-supplied (size, sha256) must equal
// what BuildWindowsWshInstallScripts will verify inside the install command, even
// though they are computed by two independent code paths.
func TestWshFileMetadataSumsRealFile(t *testing.T) {
	tmp := t.TempDir() + string(os.PathSeparator) + "wsh-fake.bin"
	payload := []byte("the quick brown fox jumps over the lazy dog\n")
	repeats := 4096
	// Build a payload big enough to force a streaming hash, then write it out.
	big := make([]byte, 0, len(payload)*repeats)
	for i := 0; i < repeats; i++ {
		big = append(big, payload...)
	}
	if err := os.WriteFile(tmp, big, 0o644); err != nil {
		t.Fatalf("cannot write temp file: %v", err)
	}
	size, hash, err := WshFileMetadata(tmp)
	if err != nil {
		t.Fatalf("WshFileMetadata failed: %v", err)
	}
	if size != int64(len(big)) {
		t.Fatalf("size mismatch: expected %d, got %d", len(big), size)
	}
	wantSum := sha256.Sum256(big)
	wantHash := fmt.Sprintf("%x", wantSum[:])
	if hash != wantHash {
		t.Fatalf("hash mismatch: WshFileMetadata=%s independent=%s", hash, wantHash)
	}

	// WshFileMetadata must reject a non-regular file (e.g. a directory) so a swap
	// onto a directory path cannot piggyback through the install.
	dirPath := t.TempDir() + string(os.PathSeparator) + "adir"
	if err := os.Mkdir(dirPath, 0o755); err != nil {
		t.Fatalf("cannot make directory: %v", err)
	}
	if _, _, err := WshFileMetadata(dirPath); err == nil {
		t.Fatal("WshFileMetadata must reject a directory")
	}

	// WshFileMetadata must error on a missing path.
	if _, _, err := WshFileMetadata(tmp + ".missing"); err == nil {
		t.Fatal("WshFileMetadata must error on a missing path")
	}
}

// --- N-1205-wsh-sftp-pipeline: compressed Windows install scripts ---

// TestBuildWindowsWshGzipInstallScriptsHardeningMarkers locks the compressed
// install variant: it must carry the SAME hardening skeleton as the
// uncompressed path, replace the second full-file pass (Get-FileHash) with a
// single streaming GZipStream decompress that also computes the SHA-256, and
// verify the DEcompressed size against the original binary size.
func TestBuildWindowsWshGzipInstallScriptsHardeningMarkers(t *testing.T) {
	const tempPath = "~/.snorkeling/tmp/wsh-auto/wsh.exe.050101.000000.0000.temp"
	const decPath = "~/.snorkeling/tmp/wsh-auto/wsh.exe.050101.000000.001.temp"
	const wshPath = "$HOME/.snorkeling/bin/wsh.exe"
	const expectedSize = int64(18604216)
	const expectedSHA256 = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
	const expectedVersion = "wsh v0.14.6-beta.0.snorkeling.0.0.145"

	prepareCmd, installCmd, cleanupCmd := BuildWindowsWshGzipInstallScripts(tempPath, decPath, wshPath, expectedSize, expectedSHA256, expectedVersion)
	_ = prepareCmd

	installScript := decodePowerShellEncodedCommand(t, installCmd)

	type marker struct {
		name     string
		fragment string
	}
	markers := []marker{
		{"stop-on-error", `$ErrorActionPreference = "Stop"`},
		{"safe-dir-guard", `function Assert-SafeInstallDirectory`},
		{"gzip-stream-decompress", `[System.IO.Compression.GZipStream]`},
		{"streaming-sha256", `[System.Security.Cryptography.SHA256]::Create()`},
		{"streaming-hash-block", `TransformBlock`},
		{"decompressed-size-check", `$TotalBytes -ne $ExpectedSize`},
		{"decompressed-hash-check", `$ActualHash -ne $ExpectedHash`},
		{"install-lock-file", `.wsh-manual-install.lock`},
		{"install-lock-exclusive-open", `[System.IO.FileShare]::None`},
		{"existing-file-regular-check", `existing wsh path is not a regular file`},
		{"atomic-replace", `[System.IO.File]::Replace($DecompressedPath, $WshPath, $BackupPath, $true)`},
		{"backup-path-guid", `$BackupPath = $WshPath + ".backup-" + [Guid]::NewGuid()`},
		{"version-verify", `& $WshPath version`},
		{"version-exact-match", `$_ -ceq $ExpectedVersion`},
		{"rollback-replace", `[System.IO.File]::Replace($BackupPath, $WshPath, $null, $true)`},
		{"rollback-remove", `Remove-Item -LiteralPath $WshPath -ErrorAction Stop`},
		{"install-failure-throw", `throw ("wsh install failed:`},
		{"plain-stderr", `[Console]::Error.WriteLine(("wsh-install-error stage={0}: {1}"`},
		{"temp-finally-cleanup", `finally {`},
		{"reparse-point-trap-reject", `refusing to clean non-regular wsh temp path`},
	}
	var missing []string
	for _, m := range markers {
		if !strings.Contains(installScript, m.fragment) {
			missing = append(missing, m.name)
		}
	}
	if len(missing) > 0 {
		t.Fatalf("gzip install script is missing hardening markers: %v\nfull decoded install script:\n%s", missing, installScript)
	}

	// The whole point of the compressed variant: NO second full-file pass.
	if strings.Contains(installScript, "Get-FileHash") {
		t.Fatal("gzip install script must hash the decompressed stream in the same pass; Get-FileHash (a second full-file read) must not appear")
	}
	if !strings.Contains(installScript, "18604216") {
		t.Fatal("gzip install script must reference the original (decompressed) expected size")
	}
	if !strings.Contains(installScript, expectedSHA256) {
		t.Fatal("gzip install script must reference the original (decompressed) expected SHA-256")
	}
	if !strings.Contains(installScript, expectedVersion) {
		t.Fatal("gzip install script must reference the expected version line")
	}

	// Both temp paths (compressed upload + decompressed staging) must be
	// cleaned up by the install finally block and by the cleanup script.
	cleanupScript := decodePowerShellEncodedCommand(t, cleanupCmd)
	for _, want := range []string{"Remove-Item -LiteralPath $TempPath", "Remove-Item -LiteralPath $DecompressedPath"} {
		if !strings.Contains(cleanupScript, want) && !strings.Contains(installScript, want) {
			t.Fatalf("decompressed staging file must be cleaned up somewhere: %q", want)
		}
	}
	if strings.Contains(cleanupScript, "*") && strings.Contains(cleanupScript, "Remove-Item -Path") {
		t.Fatalf("cleanup script must not use wildcard Remove-Item:\n%s", cleanupScript)
	}
}

// TestBuildWindowsWshInstallScriptsUncompressedSemanticsUnchanged: the manual
// install path keeps the uncompressed contract; the gzip variant is a
// separate entry point (this is the guard demanded by the design doc: the
// manual flow shares BuildWindowsWshInstallScripts and scp-uploads raw wsh.exe).
func TestBuildWindowsWshInstallScriptsUncompressedSemanticsUnchanged(t *testing.T) {
	const tempPath = "~/.snorkeling/tmp/wsh.exe.050101.000000.0000.tmp"
	const wshPath = "$HOME/.snorkeling/bin/wsh.exe"
	prepareCmd, installCmd, cleanupCmd := BuildWindowsWshInstallScripts(tempPath, wshPath, 12345, strings.Repeat("a", 64), "wsh v0.14.5-beta.4.snorkeling.0.0.47")
	_ = prepareCmd
	_ = cleanupCmd
	installScript := decodePowerShellEncodedCommand(t, installCmd)
	if !strings.Contains(installScript, "Get-FileHash -LiteralPath $TempPath -Algorithm SHA256") {
		t.Fatal("uncompressed install script must keep its exact original verify stage (Get-FileHash on the raw temp file)")
	}
	if strings.Contains(installScript, "GZipStream") {
		t.Fatal("uncompressed install script must not grow gzip decompression logic")
	}
}

// --- N-1212-wsh-remote-install-fix ---

// stripPowerShellStdinTerminator removes the framing terminator so the raw
// script can be fed to the PowerShell parser on its own.
func stripPowerShellStdinTerminator(script string) string {
	return strings.TrimSuffix(strings.TrimSpace(script), powerShellStdinTerminator)
}

// assertAllPowerShellScriptsSyntaxValid parses every named script in a single
// PowerShell process via [System.Management.Automation.Language.Parser]::ParseInput,
// avoiding N serial PowerShell cold starts (~5s each on Windows) while still
// checking every variant and reporting per-script syntax errors.
func assertAllPowerShellScriptsSyntaxValid(t *testing.T, scripts map[string]string) {
	t.Helper()
	if runtime.GOOS != "windows" {
		t.Skip("Windows PowerShell 5.1 regression test")
	}
	dir := t.TempDir()
	for name, script := range scripts {
		scriptPath := filepath.Join(dir, name+".ps1")
		if err := os.WriteFile(scriptPath, []byte(script), 0o644); err != nil {
			t.Fatalf("cannot write %s script to temp file: %v", name, err)
		}
	}
	harness := strings.Join([]string{
		`$failed = $false`,
		`Get-ChildItem -LiteralPath ` + HardQuotePowerShell(dir) + ` -Filter '*.ps1' | Sort-Object Name | ForEach-Object {`,
		`  $src = Get-Content -Raw -LiteralPath $_.FullName`,
		`  $tokens = $null; $errors = $null`,
		`  [System.Management.Automation.Language.Parser]::ParseInput($src, [ref]$tokens, [ref]$errors) | Out-Null`,
		`  if ($errors.Count -gt 0) { $failed = $true; foreach ($e in $errors) { [Console]::Error.WriteLine($_.BaseName + ': ' + $e.Message) } }`,
		`}`,
		`if ($failed) { exit 1 }`,
		`Write-Output 'SYNTAX-OK'`,
	}, "; ")
	cmd := exec.Command("powershell", "-NoProfile", "-NonInteractive", "-Command", harness)
	var stdout strings.Builder
	var stderr strings.Builder
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("one or more PowerShell scripts have syntax errors: %v\nparser stderr:\n%s", err, stderr.String())
	}
	if !strings.Contains(stdout.String(), "SYNTAX-OK") {
		t.Fatalf("syntax validator did not reach SYNTAX-OK; stdout=%q stderr=%q", stdout.String(), stderr.String())
	}
}

// TestBuildWindowsWshScriptsPowerShellSyntaxValid runs EVERY generated script
// (prepare/install/cleanup, plain and gzip variants, canonical and custom install
// paths) through the real PowerShell parser. The gzip install script used to
// carry an unbalanced `try {` inside windowsWshGzipDecompressBody that made
// Parser::ParseInput report "Missing closing '}'" — this test is the regression
// guard for exactly that class of failure.
func TestBuildWindowsWshScriptsPowerShellSyntaxValid(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("Windows PowerShell 5.1 regression test")
	}
	const tempPath = "~/.snorkeling/tmp/wsh-auto/wsh.exe.050101.000000.0000.temp"
	const decPath = "~/.snorkeling/tmp/wsh-auto/wsh.exe.050101.000000.001.temp"
	const expectedSHA256 = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
	const expectedVersion = "wsh v0.14.6-beta.0.snorkeling.0.0.150"
	const expectedSize = int64(18604216)

	scripts := map[string]string{}
	plainPrepare, plainInstall, plainCleanup := BuildWindowsWshInstallScripts(tempPath, "", expectedSize, expectedSHA256, expectedVersion)
	scripts["plain-prepare"] = stripPowerShellStdinTerminator(plainPrepare)
	scripts["plain-install"] = stripPowerShellStdinTerminator(plainInstall)
	scripts["plain-cleanup"] = stripPowerShellStdinTerminator(plainCleanup)
	gzPrepare, gzInstall, gzCleanup := BuildWindowsWshGzipInstallScripts(tempPath, decPath, "", expectedSize, expectedSHA256, expectedVersion)
	scripts["gzip-prepare"] = stripPowerShellStdinTerminator(gzPrepare)
	scripts["gzip-install"] = stripPowerShellStdinTerminator(gzInstall)
	scripts["gzip-cleanup"] = stripPowerShellStdinTerminator(gzCleanup)
	// Custom remoteWshPath exercises the parent-directory setup lines too.
	_, gzCustomInstall, _ := BuildWindowsWshGzipInstallScripts(tempPath, decPath, "~/custom/dir/wsh.exe", expectedSize, expectedSHA256, expectedVersion)
	scripts["gzip-install-custompath"] = stripPowerShellStdinTerminator(gzCustomInstall)
	_, plainCustomInstall, _ := BuildWindowsWshInstallScripts(tempPath, "~/custom/dir/wsh.exe", expectedSize, expectedSHA256, expectedVersion)
	scripts["plain-install-custompath"] = stripPowerShellStdinTerminator(plainCustomInstall)

	assertAllPowerShellScriptsSyntaxValid(t, scripts)
}

// TestWindowsWshGzipDecompressBodyExecutesEndToEnd runs the decompress body
// against a real gzip file produced by Go's gzip.NewWriter, inside a real
// powershell -NoProfile -NonInteractive process, and verifies the decompressed
// bytes, length and SHA-256 all match the original payload.
func TestWindowsWshGzipDecompressBodyExecutesEndToEnd(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("Windows PowerShell 5.1 regression test")
	}
	// ~100KB of pseudo-random but deterministic payload so the streaming loop
	// crosses multiple 64KiB buffer boundaries.
	payload := make([]byte, 100*1024+37)
	for i := range payload {
		payload[i] = byte(i*31 + i/251)
	}
	var gzBuf bytes.Buffer
	gzw := gzip.NewWriter(&gzBuf)
	if _, err := gzw.Write(payload); err != nil {
		t.Fatalf("cannot gzip payload: %v", err)
	}
	if err := gzw.Close(); err != nil {
		t.Fatalf("cannot close gzip writer: %v", err)
	}
	dir := t.TempDir()
	gzPath := filepath.Join(dir, "wsh.exe.050101.000000.0000.temp")
	decPath := filepath.Join(dir, "wsh.exe.050101.000000.0001.temp")
	if err := os.WriteFile(gzPath, gzBuf.Bytes(), 0o644); err != nil {
		t.Fatalf("cannot write gzip temp file: %v", err)
	}
	sum := sha256.Sum256(payload)
	expectedSHA256 := fmt.Sprintf("%x", sum[:])
	body := windowsWshGzipDecompressBody(HardQuotePowerShell(gzPath), HardQuotePowerShell(decPath), int64(len(payload)), expectedSHA256)
	script := strings.Join([]string{
		`$ErrorActionPreference = "Stop"`,
		body,
		`Write-Output "DECOMPRESS-OK"`,
	}, "\n")
	commandParts := strings.Fields(PowerShellStdinCommand)
	if len(commandParts) < 2 {
		t.Fatalf("invalid PowerShell stdin launcher: %q", PowerShellStdinCommand)
	}
	cmd := exec.Command(commandParts[0], commandParts[1:]...)
	cmd.Stdin = strings.NewReader(script + "\n" + powerShellStdinTerminator + "\n")
	var stdout strings.Builder
	var stderr strings.Builder
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("decompress body failed to execute: %v\nstderr:\n%s\nscript:\n%s", err, stderr.String(), script)
	}
	if !strings.Contains(stdout.String(), "DECOMPRESS-OK") {
		t.Fatalf("decompress body did not reach DECOMPRESS-OK; stdout=%q stderr=%q", stdout.String(), stderr.String())
	}
	got, err := os.ReadFile(decPath)
	if err != nil {
		t.Fatalf("cannot read decompressed file: %v", err)
	}
	if len(got) != len(payload) {
		t.Fatalf("decompressed length mismatch: expected %d, got %d", len(payload), len(got))
	}
	if !bytes.Equal(got, payload) {
		t.Fatal("decompressed bytes do not match the original payload")
	}
	gotSum := sha256.Sum256(got)
	if fmt.Sprintf("%x", gotSum[:]) != expectedSHA256 {
		t.Fatal("decompressed SHA-256 does not match the original payload")
	}
}

// TestWindowsWshPathSpec locks the remoteWshPath normalization: the empty and
// canonical inputs must keep producing the exact historical Join-Path
// expression (manual-install semantics are byte-identical), custom paths get
// their own expression plus parent-directory setup lines.
func TestWindowsWshPathSpec(t *testing.T) {
	canonical := `Join-Path $HOME ".snorkeling\bin\wsh.exe"`
	canonCases := []string{
		"",
		"~/.snorkeling/bin/wsh",
		"~/.snorkeling/bin/wsh.exe",
		"$HOME/.snorkeling/bin/wsh",
		"$HOME/.snorkeling/bin/wsh.exe",
		`$HOME\.snorkeling\bin\wsh.exe`,
	}
	for _, in := range canonCases {
		wshPathExpr, setup := windowsWshPathSpec(in)
		if wshPathExpr != canonical {
			t.Errorf("windowsWshPathSpec(%q) = %q, want the canonical expression %q", in, wshPathExpr, canonical)
		}
		if setup != "" {
			t.Errorf("windowsWshPathSpec(%q) must not emit parent setup for the canonical path, got %q", in, setup)
		}
	}
	wshPathExpr, setup := windowsWshPathSpec("~/custom/dir/wsh.exe")
	if wshPathExpr != `Join-Path $HOME "custom\dir\wsh.exe"` {
		t.Errorf("unexpected home-relative custom path expression: %q", wshPathExpr)
	}
	for _, want := range []string{`$WshParentDir = Join-Path $HOME "custom\dir"`, "CreateDirectory($WshParentDir)", "Assert-SafeInstallDirectory $WshParentDir"} {
		if !strings.Contains(setup, want) {
			t.Errorf("custom path setup is missing %q; setup:\n%s", want, setup)
		}
	}
	wshPathExpr, setup = windowsWshPathSpec(`C:\Tools\wsh.exe`)
	if wshPathExpr != `"C:\Tools\wsh.exe"` {
		t.Errorf("unexpected absolute path expression: %q", wshPathExpr)
	}
	if !strings.Contains(setup, `$WshParentDir = "C:\Tools"`) {
		t.Errorf("absolute path setup must create the parent directory; setup:\n%s", setup)
	}
}
