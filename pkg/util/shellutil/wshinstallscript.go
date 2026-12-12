// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package shellutil

import (
	"crypto/sha256"
	"fmt"
	"io"
	"os"
	"strings"
)

const powerShellStdinTerminator = "__SNORKELING_POWERSHELL_STDIN_EOF_9A37C4D2__"

var PowerShellStdinCommand = MakePowerShellEncodedCommand(strings.Join([]string{
	`$ErrorActionPreference = "Stop"`,
	`$End = ` + HardQuotePowerShell(powerShellStdinTerminator),
	`$Text = New-Object System.Text.StringBuilder`,
	`while ($true) {`,
	`    $Line = [Console]::In.ReadLine()`,
	`    if ($null -eq $Line) { throw "missing PowerShell stdin terminator" }`,
	`    if ($Line -ceq $End) { break }`,
	`    [void]$Text.AppendLine($Line)`,
	`}`,
	`& ([ScriptBlock]::Create($Text.ToString()))`,
}, "\n"))

// WshFileMetadata returns the size and hex SHA-256 hash of the local wsh binary at path.
// It is a regular-file-only check: a reparse point (symlink/junction) or non-regular
// file is rejected so a malicious swap cannot piggyback on the install. The hash is
// read in a single streaming pass and verified against Stat() up front, so a file
// that changes while hashing is detected.
//
// Shared by the manual and automatic wsh install paths so both verify the binary
// the same way before copying it to the remote.
func WshFileMetadata(path string) (size int64, sha256Hex string, err error) {
	file, err := os.Open(path)
	if err != nil {
		return 0, "", fmt.Errorf("cannot open local wsh binary %s: %w", path, err)
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return 0, "", fmt.Errorf("cannot stat local wsh binary %s: %w", path, err)
	}
	if !info.Mode().IsRegular() {
		return 0, "", fmt.Errorf("local wsh binary is not a regular file: %s", path)
	}
	hash := sha256.New()
	bytesRead, err := io.Copy(hash, file)
	if err != nil {
		return 0, "", fmt.Errorf("cannot hash local wsh binary %s: %w", path, err)
	}
	if bytesRead != info.Size() {
		return 0, "", fmt.Errorf("local wsh binary changed while hashing: %s", path)
	}
	return info.Size(), fmt.Sprintf("%x", hash.Sum(nil)), nil
}

// windowsWshPrepareBody is the shared safety skeleton (safe-dir asserts +
// directory creation) embedded at the head of every install script.
func windowsWshPrepareBody() string {
	return strings.Join([]string{
		`$SnorkelingRoot = Join-Path $HOME ".snorkeling"`,
		`$TempRoot = Join-Path $SnorkelingRoot "tmp"`,
		`$AutoRoot = Join-Path $TempRoot "wsh-auto"`,
		`$BinRoot = Join-Path $SnorkelingRoot "bin"`,
		`function Assert-SafeInstallDirectory {`,
		`    param([string]$Path)`,
		`    if (!(Test-Path -LiteralPath $Path)) { return }`,
		`    $Item = Get-Item -LiteralPath $Path -ErrorAction Stop`,
		`    if (!$Item.PSIsContainer -or (($Item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "unsafe wsh install directory: $Path" }`,
		`}`,
		`Assert-SafeInstallDirectory $SnorkelingRoot`,
		`Assert-SafeInstallDirectory $TempRoot`,
		`Assert-SafeInstallDirectory $AutoRoot`,
		`Assert-SafeInstallDirectory $BinRoot`,
		// $AutoRoot must exist before makeWindowsStreamToTempCommand opens $TempPath under
		// ~/.snorkeling/tmp/wsh-auto/. [System.IO.File]::Open with FileMode.Create creates the
		// file but NOT its parent directory, so without this the Open throws DirectoryNotFoundException.
		`[System.IO.Directory]::CreateDirectory($AutoRoot) | Out-Null`,
		`[System.IO.Directory]::CreateDirectory($TempRoot) | Out-Null`,
		`[System.IO.Directory]::CreateDirectory($BinRoot) | Out-Null`,
		`Assert-SafeInstallDirectory $SnorkelingRoot`,
		`Assert-SafeInstallDirectory $TempRoot`,
		`Assert-SafeInstallDirectory $AutoRoot`,
		`Assert-SafeInstallDirectory $BinRoot`,
	}, "\n")
}

// BuildWindowsWshInstallScripts generates the prepare, install, and cleanup PowerShell
// scripts for installing the wsh binary on a Windows remote. Callers send the framed
// scripts through stdin while running PowerShellStdinCommand, which keeps the SSH
// command below the Windows cmd.exe command-line limit and executes the full script
// without relying on PowerShell 5.1's multiline-incompatible `-Command -` mode.
//
// The install command embeds a copy of the prepare script at its head, so running
// `install` alone is sufficient; the standalone `prepare` is provided so callers can
// pre-clean / pre-create directories before streaming the upload without paying for
// the full install script. `cleanup` removes a stale temp file if the upload or
// install aborted midway.
//
// Hardening guarantees (shared with the manual install path):
//   - Size + SHA-256 verification of the uploaded temp before it is moved into place.
//   - Reparse-point / non-regular-file checks on every path touched (defends against
//     symlink/junction traps on the remote filesystem).
//   - Atomic replacement of an existing wsh.exe via [System.IO.File]::Replace with a
//     backup path, so a crash mid-install cannot leave a half-written binary.
//   - Automatic rollback to the backup if size/hash/version verification fails after
//     the replace.
//   - An exclusive file lock (~/.snorkeling/bin/.wsh-manual-install.lock) so two
//     concurrent installs cannot race.
//   - Post-install `wsh version` verification that the installed binary reports the
//     exact expected version line before the lock is released.
//
// remoteTempPath 应为相对于 $HOME 的路径（例如 ".snorkeling/tmp/wsh.exe.<ts>.temp"），也可以带有 "~/" 前缀；生成脚本时会统一规范化并转义为反斜杠路径。remoteWshPath 为空或指向
// ~/.snorkeling/bin/wsh(.exe) 时安装到精确的 $HOME\.snorkeling\bin\wsh.exe（与 RemoteFullWshBinPath
// 及手动安装语义完全一致）；若是其他路径，则安装到该路径并在 replace 前确保其父目录存在且通过
// Assert-SafeInstallDirectory 校验。
func BuildWindowsWshInstallScripts(remoteTempPath string, remoteWshPath string, expectedSize int64, expectedSHA256 string, expectedVersion string) (prepareCmd string, installCmd string, cleanupCmd string) {
	remoteTempPath = strings.ReplaceAll(remoteTempPath, "/", `\`)
	remoteTempPath = strings.TrimPrefix(remoteTempPath, `~\`)
	remotePrepareBody := windowsWshPrepareBody()
	wshPathExpr, wshParentSetup := windowsWshPathSpec(remoteWshPath)
	remoteInstallBody := strings.Join([]string{
		remotePrepareBody,
		`$InstallStage = "verify-upload"`,
		`$TempPath = Join-Path $HOME ` + HardQuotePowerShell(remoteTempPath),
		`$WshPath = ` + wshPathExpr,
		wshParentSetup,
		fmt.Sprintf(`$ExpectedSize = [Int64]%d`, expectedSize),
		`$ExpectedHash = ` + HardQuotePowerShell(expectedSHA256),
		`$ExpectedVersion = ` + HardQuotePowerShell(expectedVersion),
		`$BackupPath = $null`,
		`$InstalledWithoutBackup = $false`,
		`$InstallLockPath = Join-Path $BinRoot ".wsh-manual-install.lock"`,
		`$InstallLockStream = $null`,
		`try {`,
		`    if (-not (Test-Path -LiteralPath $TempPath -PathType Leaf)) { throw "uploaded wsh temp file is missing" }`,
		`    $TempFile = Get-Item -LiteralPath $TempPath -Force`,
		`    if (($TempFile.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { throw "uploaded wsh temp path is a reparse point" }`,
		`    if ($TempFile.Length -ne $ExpectedSize) { throw ("uploaded wsh size mismatch: expected {0}, got {1}" -f $ExpectedSize, $TempFile.Length) }`,
		`    $ActualHash = (Get-FileHash -LiteralPath $TempPath -Algorithm SHA256).Hash`,
		`    if (-not [string]::Equals($ActualHash, $ExpectedHash, [System.StringComparison]::OrdinalIgnoreCase)) { throw ("uploaded wsh SHA-256 mismatch: expected {0}, got {1}" -f $ExpectedHash, $ActualHash) }`,
		`    $InstallStage = "lock"`,
		`    if (Test-Path -LiteralPath $InstallLockPath) {`,
		`        $InstallLockItem = Get-Item -LiteralPath $InstallLockPath -Force`,
		`        if ($InstallLockItem.PSIsContainer -or (($InstallLockItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "wsh install lock path is not a regular file" }`,
		`    }`,
		`    try {`,
		`        $InstallLockStream = [System.IO.File]::Open($InstallLockPath, [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)`,
		`    } catch { throw ("another manual wsh install is running or the install lock is unavailable: {0}" -f $_.Exception.Message) }`,
		`    $InstallStage = "replace"`,
		`    if (Test-Path -LiteralPath $WshPath) {`,
		`        $WshFile = Get-Item -LiteralPath $WshPath -Force`,
		`        if ($WshFile.PSIsContainer -or (($WshFile.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "existing wsh path is not a regular file" }`,
		`        $BackupPath = $WshPath + ".backup-" + [Guid]::NewGuid().ToString("N")`,
		`        [System.IO.File]::Replace($TempPath, $WshPath, $BackupPath, $true)`,
		`    } else {`,
		`        Move-Item -LiteralPath $TempPath -Destination $WshPath`,
		`        $InstalledWithoutBackup = $true`,
		`    }`,
		`    $InstallStage = "version"`,
		`    $VersionLines = @(& $WshPath version)`,
		`    $VersionExitCode = $LASTEXITCODE`,
		`    $VersionOutput = ($VersionLines | Out-String).Trim()`,
		`    if ($VersionExitCode -ne 0) { throw ("installed wsh version command failed with exit code {0}" -f $VersionExitCode) }`,
		`    $VersionMatches = @($VersionLines | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ -ceq $ExpectedVersion })`,
		`    if ($VersionMatches.Count -eq 0) { throw ("installed wsh version mismatch: expected exact line '{0}', got '{1}'" -f $ExpectedVersion, $VersionOutput) }`,
		`    $InstallStage = "backup-cleanup"`,
		`    if (($null -ne $BackupPath) -and (Test-Path -LiteralPath $BackupPath -PathType Leaf)) {`,
		`        try { Remove-Item -LiteralPath $BackupPath -ErrorAction Stop } catch { Write-Warning ("installed wsh is valid, but backup cleanup failed: {0}" -f $_.Exception.Message) }`,
		`    }`,
		`} catch {`,
		`    $InstallError = $_`,
		`    $RollbackError = $null`,
		`    if (($null -ne $BackupPath) -and (Test-Path -LiteralPath $BackupPath -PathType Leaf)) {`,
		`        try { [System.IO.File]::Replace($BackupPath, $WshPath, $null, $true) } catch { $RollbackError = $_ }`,
		`    } elseif ($InstalledWithoutBackup -and (Test-Path -LiteralPath $WshPath -PathType Leaf)) {`,
		`        try { Remove-Item -LiteralPath $WshPath -ErrorAction Stop } catch { $RollbackError = $_ }`,
		`    }`,
		`    if ($null -ne $RollbackError) {`,
		`        $BackupMessage = if ($null -ne $BackupPath) { "; backup preserved at " + $BackupPath } else { "" }`,
		`        throw ("wsh install failed: {0}; rollback failed{1}: {2}" -f $InstallError.Exception.Message, $BackupMessage, $RollbackError.Exception.Message)`,
		`    }`,
		`    throw $InstallError`,
		`} finally {`,
		`    try {`,
		`        if (Test-Path -LiteralPath $TempPath) {`,
		`            $TempItem = Get-Item -LiteralPath $TempPath -Force`,
		`            if ($TempItem.PSIsContainer -or (($TempItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "refusing to clean non-regular wsh temp path" }`,
		`            Remove-Item -LiteralPath $TempPath -ErrorAction Stop`,
		`        }`,
		`    } catch { Write-Warning ("exact temp cleanup failed: {0}" -f $_.Exception.Message) }`,
		`    if ($null -ne $InstallLockStream) {`,
		`        try { $InstallLockStream.Dispose() } catch { Write-Warning ("wsh install lock release failed: {0}" -f $_.Exception.Message) }`,
		`    }`,
		`}`,
	}, "\n")
	remoteCleanupBody := strings.Join([]string{
		`$SnorkelingRoot = Join-Path $HOME ".snorkeling"`,
		`$TempRoot = Join-Path $SnorkelingRoot "tmp"`,
		`function Assert-SafeCleanupDirectory {`,
		`    param([string]$Path)`,
		`    if (!(Test-Path -LiteralPath $Path)) { return }`,
		`    $Item = Get-Item -LiteralPath $Path -ErrorAction Stop`,
		`    if (!$Item.PSIsContainer -or (($Item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "unsafe wsh cleanup directory: $Path" }`,
		`}`,
		`Assert-SafeCleanupDirectory $SnorkelingRoot`,
		`Assert-SafeCleanupDirectory $TempRoot`,
		`$TempPath = Join-Path $HOME ` + HardQuotePowerShell(remoteTempPath),
		`if (Test-Path -LiteralPath $TempPath) {`,
		`    $TempItem = Get-Item -LiteralPath $TempPath -Force`,
		`    if ($TempItem.PSIsContainer -or (($TempItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "refusing to clean non-regular wsh temp path" }`,
		`    Remove-Item -LiteralPath $TempPath -ErrorAction Stop`,
		`}`,
	}, "\n")
	return wrapWindowsWshInstallScript("prepare", remotePrepareBody), wrapWindowsWshInstallScript("prepare", remoteInstallBody), wrapWindowsWshInstallScript("cleanup", remoteCleanupBody)
}

// BuildWindowsWshGzipInstallScripts is the compressed-upload variant of
// BuildWindowsWshInstallScripts. The manual install path keeps using the
// uncompressed builder (scp of the raw wsh.exe) and its signature/semantics are
// untouched; this entry point only changes how an SFTP-uploaded *gzip-compressed*
// temp (remoteTempPath) is staged into the decompressed file (remoteDecPath)
// before the identical atomic-replace/verify/rollback/lock sequence runs.
//
// The decompress stage is a single streaming pass: GZipStream -> SHA-256
// TransformBlock -> decompressed staging file, so the old Get-FileHash second
// full-file read is gone. The hardening guarantees match the uncompressed path
// (reparse-point checks, exclusive lock, atomic replace with backup, exact
// version verify, rollback, exact-path cleanup of BOTH temp files).
// windowsWshPathSpec converts the caller-supplied remoteWshPath into the
// PowerShell path expression for the install target plus (for non-canonical
// paths) the setup lines that create the parent directory and assert it is a
// safe install directory (not a reparse point). The empty string and the
// canonical ~/.snorkeling/bin/wsh(.exe) / $HOME/.snorkeling/bin/wsh(.exe) inputs
// all produce the exact historical `Join-Path $HOME ".snorkeling\bin\wsh.exe"`
// expression with no extra setup, so the manual install path (which always
// passes the canonical path) keeps byte-identical scripts.
func windowsWshPathSpec(remoteWshPath string) (wshPathExpr string, parentSetupLines string) {
	path := strings.TrimSpace(remoteWshPath)
	if path == "" {
		return canonicalWindowsWshPathExpr, ""
	}
	homeRelative := false
	switch {
	case strings.HasPrefix(path, "~/") || strings.HasPrefix(path, `~\`):
		path = path[2:]
		homeRelative = true
	case strings.HasPrefix(path, "$HOME/") || strings.HasPrefix(path, `$HOME\`):
		path = path[len("$HOME/"):]
		homeRelative = true
	}
	if homeRelative {
		path = strings.ReplaceAll(path, "/", `\`)
		path = strings.TrimPrefix(path, `\`)
	}
	if !strings.HasSuffix(strings.ToLower(path), ".exe") {
		path += ".exe"
	}
	if homeRelative {
		if path == `.snorkeling\bin\wsh.exe` {
			return canonicalWindowsWshPathExpr, ""
		}
		if dir := windowsParentDir(path); dir != "" {
			return "Join-Path $HOME " + HardQuotePowerShell(path), windowsWshParentSetupLines("Join-Path $HOME " + HardQuotePowerShell(dir))
		}
		return "Join-Path $HOME " + HardQuotePowerShell(path), windowsWshParentSetupLines(`$HOME`)
	}
	dir := windowsParentDir(path)
	if dir == "" {
		return HardQuotePowerShell(path), ""
	}
	return HardQuotePowerShell(path), windowsWshParentSetupLines(HardQuotePowerShell(dir))
}

// windowsParentDir returns everything before the last path separator of a
// backslash-normalized path (either separator is honored), or "" when the path
// has no directory component.
func windowsParentDir(path string) string {
	idx := strings.LastIndexAny(path, `\/`)
	if idx <= 0 {
		return ""
	}
	return path[:idx]
}

// windowsWshParentSetupLines emits the PowerShell lines that make sure the
// install target's parent directory exists and passes the same safety check as
// the canonical directories (Assert-SafeInstallDirectory is defined by the
// prepare body embedded at the head of every install script).
func windowsWshParentSetupLines(parentDirExpr string) string {
	return strings.Join([]string{
		`$WshParentDir = ` + parentDirExpr,
		`if (!(Test-Path -LiteralPath $WshParentDir)) { [System.IO.Directory]::CreateDirectory($WshParentDir) | Out-Null }`,
		`Assert-SafeInstallDirectory $WshParentDir`,
	}, "\n")
}

const canonicalWindowsWshPathExpr = `Join-Path $HOME ".snorkeling\bin\wsh.exe"`

// windowsWshGzipDecompressBody is the single-pass decompress+verify stage of
// the gzip install: GZipStream -> SHA256 TransformBlock -> decompressed staging
// file, then size+hash checks against the ORIGINAL (decompressed) expectations.
// tempPathExpr/decPathExpr are full PowerShell path expressions (e.g. `Join-Path
// $HOME '...'`); the test harness passes absolute single-quoted paths instead.
// The body is embedded inside the install script's own try/catch/finally, so it
// must NOT open a try block of its own — an unbalanced `try {` here is a
// PowerShell syntax error that Parser::ParseInput rejects (see
// TestBuildWindowsWshScriptsPowerShellSyntaxValid).
func windowsWshGzipDecompressBody(tempPathExpr string, decPathExpr string, expectedSize int64, expectedSHA256 string) string {
	return strings.Join([]string{
		`$InstallStage = "decompress"`,
		`$TempPath = ` + tempPathExpr,
		`$DecompressedPath = ` + decPathExpr,
		fmt.Sprintf(`$ExpectedSize = [Int64]%d`, expectedSize),
		`$ExpectedHash = ` + HardQuotePowerShell(expectedSHA256),
		`    if (-not (Test-Path -LiteralPath $TempPath -PathType Leaf)) { throw "uploaded wsh temp file is missing" }`,
		`    $TempFile = Get-Item -LiteralPath $TempPath -Force`,
		`    if (($TempFile.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { throw "uploaded wsh temp path is a reparse point" }`,
		`    if (Test-Path -LiteralPath $DecompressedPath) { throw "decompressed wsh staging path already exists" }`,
		`    $InStream = $null`,
		`    $OutStream = $null`,
		`    $GzipStream = $null`,
		`    $Sha = $null`,
		`    [Int64]$TotalBytes = 0`,
		`    $ActualHash = $null`,
		`    try {`,
		`        $InStream = [System.IO.File]::Open($TempPath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::Read)`,
		`        $OutStream = [System.IO.File]::Open($DecompressedPath, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)`,
		`        $GzipStream = [System.IO.Compression.GZipStream]::new($InStream, [System.IO.Compression.CompressionMode]::Decompress)`,
		`        $Sha = [System.Security.Cryptography.SHA256]::Create()`,
		`        $Buffer = New-Object byte[] 65536`,
		`        while (($Read = $GzipStream.Read($Buffer, 0, $Buffer.Length)) -gt 0) {`,
		`            [void]$Sha.TransformBlock($Buffer, 0, $Read, $Buffer, 0)`,
		`            $OutStream.Write($Buffer, 0, $Read)`,
		`            $TotalBytes += $Read`,
		`        }`,
		`        [void]$Sha.TransformFinalBlock([byte[]]@(), 0, 0)`,
		`        $ActualHash = ([System.BitConverter]::ToString($Sha.Hash) -replace "-", "").ToLowerInvariant()`,
		`    } finally {`,
		`        if ($null -ne $GzipStream) { $GzipStream.Dispose() }`,
		`        if ($null -ne $OutStream) { $OutStream.Dispose() }`,
		`        if ($null -ne $InStream) { $InStream.Dispose() }`,
		`        if ($null -ne $Sha) { $Sha.Dispose() }`,
		`    }`,
		`    if ($TotalBytes -ne $ExpectedSize) { throw ("uploaded wsh size mismatch after decompress: expected {0}, got {1}" -f $ExpectedSize, $TotalBytes) }`,
		`    if ($ActualHash -ne $ExpectedHash) { throw ("uploaded wsh SHA-256 mismatch after decompress: expected {0}, got {1}" -f $ExpectedHash, $ActualHash) }`,
		`    $DecFile = Get-Item -LiteralPath $DecompressedPath -Force`,
		`    if (($DecFile.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { throw "decompressed wsh temp path is a reparse point" }`,
	}, "\n")
}

func BuildWindowsWshGzipInstallScripts(remoteTempPath string, remoteDecPath string, remoteWshPath string, expectedSize int64, expectedSHA256 string, expectedVersion string) (prepareCmd string, installCmd string, cleanupCmd string) {
	remoteTempPath = strings.ReplaceAll(remoteTempPath, "/", `\`)
	remoteTempPath = strings.TrimPrefix(remoteTempPath, `~\`)
	remoteDecPath = strings.ReplaceAll(remoteDecPath, "/", `\`)
	remoteDecPath = strings.TrimPrefix(remoteDecPath, `~\`)
	remotePrepareBody := windowsWshPrepareBody()
	decompressBody := windowsWshGzipDecompressBody("Join-Path $HOME "+HardQuotePowerShell(remoteTempPath), "Join-Path $HOME "+HardQuotePowerShell(remoteDecPath), expectedSize, expectedSHA256)
	wshPathExpr, wshParentSetup := windowsWshPathSpec(remoteWshPath)
	remoteInstallBody := strings.Join([]string{
		remotePrepareBody,
		`$WshPath = ` + wshPathExpr,
		wshParentSetup,
		`$ExpectedVersion = ` + HardQuotePowerShell(expectedVersion),
		`$BackupPath = $null`,
		`$InstalledWithoutBackup = $false`,
		`$InstallLockPath = Join-Path $BinRoot ".wsh-manual-install.lock"`,
		`$InstallLockStream = $null`,
		`try {`,
		decompressBody,
		`    $InstallStage = "lock"`,
		`    if (Test-Path -LiteralPath $InstallLockPath) {`,
		`        $InstallLockItem = Get-Item -LiteralPath $InstallLockPath -Force`,
		`        if ($InstallLockItem.PSIsContainer -or (($InstallLockItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "wsh install lock path is not a regular file" }`,
		`    }`,
		`    try {`,
		`        $InstallLockStream = [System.IO.File]::Open($InstallLockPath, [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)`,
		`    } catch { throw ("another manual wsh install is running or the install lock is unavailable: {0}" -f $_.Exception.Message) }`,
		`    $InstallStage = "replace"`,
		`    if (Test-Path -LiteralPath $WshPath) {`,
		`        $WshFile = Get-Item -LiteralPath $WshPath -Force`,
		`        if ($WshFile.PSIsContainer -or (($WshFile.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "existing wsh path is not a regular file" }`,
		`        $BackupPath = $WshPath + ".backup-" + [Guid]::NewGuid().ToString("N")`,
		`        [System.IO.File]::Replace($DecompressedPath, $WshPath, $BackupPath, $true)`,
		`    } else {`,
		`        Move-Item -LiteralPath $DecompressedPath -Destination $WshPath`,
		`        $InstalledWithoutBackup = $true`,
		`    }`,
		`    $InstallStage = "version"`,
		`    $VersionLines = @(& $WshPath version)`,
		`    $VersionExitCode = $LASTEXITCODE`,
		`    $VersionOutput = ($VersionLines | Out-String).Trim()`,
		`    if ($VersionExitCode -ne 0) { throw ("installed wsh version command failed with exit code {0}" -f $VersionExitCode) }`,
		`    $VersionMatches = @($VersionLines | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ -ceq $ExpectedVersion })`,
		`    if ($VersionMatches.Count -eq 0) { throw ("installed wsh version mismatch: expected exact line '{0}', got '{1}'" -f $ExpectedVersion, $VersionOutput) }`,
		`    $InstallStage = "backup-cleanup"`,
		`    if (($null -ne $BackupPath) -and (Test-Path -LiteralPath $BackupPath -PathType Leaf)) {`,
		`        try { Remove-Item -LiteralPath $BackupPath -ErrorAction Stop } catch { Write-Warning ("installed wsh is valid, but backup cleanup failed: {0}" -f $_.Exception.Message) }`,
		`    }`,
		`} catch {`,
		`    $InstallError = $_`,
		`    $RollbackError = $null`,
		`    if (($null -ne $BackupPath) -and (Test-Path -LiteralPath $BackupPath -PathType Leaf)) {`,
		`        try { [System.IO.File]::Replace($BackupPath, $WshPath, $null, $true) } catch { $RollbackError = $_ }`,
		`    } elseif ($InstalledWithoutBackup -and (Test-Path -LiteralPath $WshPath -PathType Leaf)) {`,
		`        try { Remove-Item -LiteralPath $WshPath -ErrorAction Stop } catch { $RollbackError = $_ }`,
		`    }`,
		`    if ($null -ne $RollbackError) {`,
		`        $BackupMessage = if ($null -ne $BackupPath) { "; backup preserved at " + $BackupPath } else { "" }`,
		`        throw ("wsh install failed: {0}; rollback failed{1}: {2}" -f $InstallError.Exception.Message, $BackupMessage, $RollbackError.Exception.Message)`,
		`    }`,
		`    throw $InstallError`,
		`} finally {`,
		`    try {`,
		`        if (Test-Path -LiteralPath $TempPath) {`,
		`            $TempItem = Get-Item -LiteralPath $TempPath -Force`,
		`            if ($TempItem.PSIsContainer -or (($TempItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "refusing to clean non-regular wsh temp path" }`,
		`            Remove-Item -LiteralPath $TempPath -ErrorAction Stop`,
		`        }`,
		`        if (Test-Path -LiteralPath $DecompressedPath) {`,
		`            $DecItem = Get-Item -LiteralPath $DecompressedPath -Force`,
		`            if ($DecItem.PSIsContainer -or (($DecItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "refusing to clean non-regular wsh temp path" }`,
		`            Remove-Item -LiteralPath $DecompressedPath -ErrorAction Stop`,
		`        }`,
		`    } catch { Write-Warning ("exact temp cleanup failed: {0}" -f $_.Exception.Message) }`,
		`    if ($null -ne $InstallLockStream) {`,
		`        try { $InstallLockStream.Dispose() } catch { Write-Warning ("wsh install lock release failed: {0}" -f $_.Exception.Message) }`,
		`    }`,
		`}`,
	}, "\n")
	remoteCleanupBody := strings.Join([]string{
		`$SnorkelingRoot = Join-Path $HOME ".snorkeling"`,
		`$TempRoot = Join-Path $SnorkelingRoot "tmp"`,
		`function Assert-SafeCleanupDirectory {`,
		`    param([string]$Path)`,
		`    if (!(Test-Path -LiteralPath $Path)) { return }`,
		`    $Item = Get-Item -LiteralPath $Path -ErrorAction Stop`,
		`    if (!$Item.PSIsContainer -or (($Item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "unsafe wsh cleanup directory: $Path" }`,
		`}`,
		`Assert-SafeCleanupDirectory $SnorkelingRoot`,
		`Assert-SafeCleanupDirectory $TempRoot`,
		`$TempPath = Join-Path $HOME ` + HardQuotePowerShell(remoteTempPath),
		`$DecompressedPath = Join-Path $HOME ` + HardQuotePowerShell(remoteDecPath),
		`if (Test-Path -LiteralPath $TempPath) {`,
		`    $TempItem = Get-Item -LiteralPath $TempPath -Force`,
		`    if ($TempItem.PSIsContainer -or (($TempItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "refusing to clean non-regular wsh temp path" }`,
		`    Remove-Item -LiteralPath $TempPath -ErrorAction Stop`,
		`}`,
		`if (Test-Path -LiteralPath $DecompressedPath) {`,
		`    $DecItem = Get-Item -LiteralPath $DecompressedPath -Force`,
		`    if ($DecItem.PSIsContainer -or (($DecItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "refusing to clean non-regular wsh temp path" }`,
		`    Remove-Item -LiteralPath $DecompressedPath -ErrorAction Stop`,
		`}`,
	}, "\n")
	return wrapWindowsWshInstallScript("prepare", remotePrepareBody), wrapWindowsWshInstallScript("prepare", remoteInstallBody), wrapWindowsWshInstallScript("cleanup", remoteCleanupBody)
}

func wrapWindowsWshInstallScript(stage string, body string) string {
	return strings.Join([]string{
		`$ErrorActionPreference = "Stop"`,
		`$InstallStage = ` + HardQuotePowerShell(stage),
		`try {`,
		body,
		`} catch {`,
		`    [Console]::Error.WriteLine(("wsh-install-error stage={0}: {1}" -f $InstallStage, $_.Exception.Message))`,
		`    exit 1`,
		`}`,
		powerShellStdinTerminator,
	}, "\n")
}
