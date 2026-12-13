// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conncontroller

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/kevinburke/ssh_config"
	"github.com/skeema/knownhosts"
	"github.com/wavetermdev/waveterm/pkg/blocklogger"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/remote"
	"github.com/wavetermdev/waveterm/pkg/telemetry"
	"github.com/wavetermdev/waveterm/pkg/telemetry/telemetrydata"
	"github.com/wavetermdev/waveterm/pkg/userinput"
	"github.com/wavetermdev/waveterm/pkg/util/envutil"
	"github.com/wavetermdev/waveterm/pkg/util/shellutil"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
	"github.com/wavetermdev/waveterm/pkg/wstore"
	"golang.org/x/crypto/ssh"
	"golang.org/x/mod/semver"
)

const (
	Status_Init         = "init"
	Status_Connecting   = "connecting"
	Status_Connected    = "connected"
	Status_Disconnected = "disconnected"
	Status_Error        = "error"
)

const (
	NoWshCode_Disabled              = "disabled"
	NoWshCode_PermissionError       = "permission-error"
	NoWshCode_UserDeclined          = "user-declined"
	NoWshCode_DomainSocketError     = "domainsocket-error"
	NoWshCode_ConnServerStartError  = "connserver-start-error"
	NoWshCode_InstallError          = "install-error"
	NoWshCode_ManualInstallRequired = "wsh-manual-install-required"
	NoWshCode_PostInstallStartError = "postinstall-start-error"
	NoWshCode_InstallVerifyError    = "install-verify-error"
)

const (
	WshInstallStatus_Checking          = "checking"
	WshInstallStatus_DetectingPlatform = "detecting-platform"
	WshInstallStatus_FindingBinary     = "finding-binary"
	WshInstallStatus_Uploading         = "uploading"
	WshInstallStatus_Verifying         = "verifying"
	WshInstallStatus_RestartingServer  = "restarting-server"
	WshInstallStatus_Complete          = "complete"
	WshInstallStatus_Failed            = "failed"
)

const (
	ConnHealthStatus_Good     = "good"
	ConnHealthStatus_Degraded = "degraded"
	ConnHealthStatus_Stalled  = "stalled"
)

const (
	ConnServerMode_DomainSocketRouter = "router-domainsocket"
	ConnServerMode_StdioRouter        = "router-stdio"
)

const DefaultConnectionTimeout = 60 * time.Second

var globalLock = &sync.Mutex{}
var clientControllerMap = make(map[remote.SSHOpts]*SSHConn)
var activeConnCounter = &atomic.Int32{}

type SSHConn struct {
	lock          *sync.Mutex // this lock protects the fields in the struct from concurrent access
	lifecycleLock *sync.Mutex // this protects the lifecycle from concurrent calls

	Status                 string
	ConnHealthStatus       string
	WshEnabled             *atomic.Bool
	Opts                   *remote.SSHOpts
	Client                 *ssh.Client
	DomainSockName         string // if "", then no domain socket
	DomainSockListener     net.Listener
	ConnController         *ssh.Session
	Error                  string
	WshError               string
	NoWshReason            string
	WshErrorCode           string
	WshInstallStatus       string
	WshInstallMsg          string
	WshVersion             string
	LastConnectTime        int64
	ActiveConnNum          int
	Monitor                *ConnMonitor // will not be nil
	connectCancel          context.CancelFunc
	connectCancelRequested bool
}

type recentLinesBuffer struct {
	lock  sync.Mutex
	limit int
	lines []string
}

func makeRecentLinesBuffer(limit int) *recentLinesBuffer {
	return &recentLinesBuffer{limit: limit}
}

func (b *recentLinesBuffer) Add(line string) {
	if b == nil {
		return
	}
	b.lock.Lock()
	defer b.lock.Unlock()
	line = strings.TrimRight(line, "\r\n")
	if len(line) > 500 {
		line = line[:500] + "...<truncated>"
	}
	b.lines = append(b.lines, line)
	if len(b.lines) > b.limit {
		b.lines = b.lines[len(b.lines)-b.limit:]
	}
}

func (b *recentLinesBuffer) String() string {
	if b == nil {
		return ""
	}
	b.lock.Lock()
	defer b.lock.Unlock()
	if len(b.lines) == 0 {
		return "<none>"
	}
	return strings.Join(b.lines, "\n")
}

var ConnServerCmdTemplate = strings.TrimSpace(
	strings.Join([]string{
		"wshbin=%s;",
		"case \"$(uname -s 2> /dev/null)\" in MINGW*|MSYS*|CYGWIN*) if [ -x %s ]; then wshbin=%s; fi;; esac;",
		"if [ ! -x \"$wshbin\" ] && [ -x %s ]; then wshbin=%s; fi;",
		// The not-installed line carries the gzip capability marker with zero extra
		// RTT so the install path can stream a compressed upload (and never feeds a
		// gzip stream to `cat`). Old clients ignore unknown trailing tokens only via
		// the os/arch parser, which tolerates the marker. printf/braces keep the
		// template strictly POSIX: `echo -n` and a subshell `( ...; exit 0 )` are
		// not portable (a subshell exit never terminates the outer sh -c either).
		"\"$wshbin\" version 2> /dev/null || { printf 'not-installed '; if command -v gzip >/dev/null 2>&1; then printf 'gzip '; fi; uname -sm; exit 0; };",
		// Optional protocol probe: old wsh binaries reject the unknown flag (stderr
		// suppressed) and print nothing, so the sentinel `wsh-proto none` line lets
		// the client return immediately instead of burning the 3s read timeout.
		"(\"$wshbin\" version --proto 2> /dev/null || printf 'wsh-proto none\\n');",
		"exec \"$wshbin\" connserver --conn %s %s %s",
	}, "\n"))

var WindowsConnServerPowerShellTemplate = strings.TrimSpace(
	strings.Join([]string{
		`$ErrorActionPreference = "Stop"`,
		`$ProgressPreference = "SilentlyContinue"`,
		`function Write-Diag([string]$Message) { [Console]::Error.WriteLine("[snorkeling-wsh-start] " + $Message) }`,
		`Write-Diag "script started"`,
		`$Arch = if ($env:PROCESSOR_ARCHITECTURE -match "ARM64|AARCH64") { "arm64" } else { "x64" }`,
		`Write-Diag ("PROCESSOR_ARCHITECTURE=" + $env:PROCESSOR_ARCHITECTURE)`,
		`$WshPath = %s`,
		`Write-Diag ("WshPath=" + $WshPath)`,
		`$WshExists = Test-Path -LiteralPath $WshPath`,
		`Write-Diag ("WshExists=" + $WshExists)`,
		`if (!$WshExists) { Write-Diag "wsh missing"; Write-Output "not-installed windows $Arch"; exit 0 }`,
		`Write-Diag "running wsh version"`,
		// PS 5.1 quirk: under $ErrorActionPreference = "Stop" a native exe that
		// writes anything to stderr (e.g. an old wsh.exe rejecting an unknown
		// flag) raises a RemoteException even when stderr is redirected to $null,
		// aborting the whole start script. Relax to "Continue" around each native
		// probe and restore "Stop" right after capturing $LASTEXITCODE.
		`$ErrorActionPreference = "Continue"`,
		`& $WshPath version 2>$null`,
		`$VersionExitCode = $LASTEXITCODE`,
		`$ErrorActionPreference = "Stop"`,
		`Write-Diag ("wsh version exit=" + $VersionExitCode)`,
		`if ($VersionExitCode -ne 0) { Write-Diag "wsh version failed"; Write-Output "not-installed windows $Arch"; exit 0 }`,
		// Optional protocol probe; old binaries fail on the unknown flag and print
		// nothing (stderr suppressed). The sentinel `wsh-proto none` line lets the
		// client return immediately instead of waiting out the 3s read timeout.
		`Write-Diag "probing wsh protocol version"`,
		`$ErrorActionPreference = "Continue"`,
		`$ProtoOut = (& $WshPath version --proto 2>$null | Out-String)`,
		`$ProtoExitCode = $LASTEXITCODE`,
		`$ErrorActionPreference = "Stop"`,
		`Write-Diag ("wsh proto exit=" + $ProtoExitCode)`,
		`if ($ProtoExitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($ProtoOut)) { Write-Output $ProtoOut } else { Write-Output "wsh-proto none" }`,
		`Write-Diag "starting connserver"`,
		`& $WshPath connserver --conn %s %s %s`,
		`$ConnserverExitCode = $LASTEXITCODE`,
		`Write-Diag ("connserver exited=" + $ConnserverExitCode)`,
		`exit $ConnserverExitCode`,
	}, "\n"))

func IsLocalConnName(connName string) bool {
	return strings.HasPrefix(connName, "local:") || connName == "local" || connName == ""
}

func IsWslConnName(connName string) bool {
	return strings.HasPrefix(connName, "wsl://")
}

func GetAllConnStatus() []wshrpc.ConnStatus {
	globalLock.Lock()
	defer globalLock.Unlock()

	var connStatuses []wshrpc.ConnStatus
	for _, conn := range clientControllerMap {
		connStatuses = append(connStatuses, conn.DeriveConnStatus())
	}
	return connStatuses
}

func GetNumSSHHasConnected() int {
	globalLock.Lock()
	defer globalLock.Unlock()

	var numConnected int
	for _, conn := range clientControllerMap {
		if conn.LastConnectTime > 0 {
			numConnected++
		}
	}
	return numConnected
}

func (conn *SSHConn) DeriveConnStatus() wshrpc.ConnStatus {
	conn.lock.Lock()
	defer conn.lock.Unlock()
	var lastActivityBeforeStalledTime int64
	var keepAliveSentTime int64
	monitor := conn.Monitor
	if conn.ConnHealthStatus == ConnHealthStatus_Stalled && monitor != nil {
		lastActivityBeforeStalledTime = monitor.LastActivityTime.Load()
		keepAliveSentTime = monitor.KeepAliveSentTime.Load()
	}
	return wshrpc.ConnStatus{
		Status:                        conn.Status,
		Connected:                     conn.Status == Status_Connected,
		Connection:                    conn.Opts.String(),
		HasConnected:                  (conn.LastConnectTime > 0),
		ActiveConnNum:                 conn.ActiveConnNum,
		Error:                         conn.Error,
		WshEnabled:                    conn.WshEnabled.Load(),
		WshError:                      conn.WshError,
		NoWshReason:                   conn.NoWshReason,
		WshErrorCode:                  conn.WshErrorCode,
		WshInstallStatus:              conn.WshInstallStatus,
		WshInstallMsg:                 conn.WshInstallMsg,
		WshVersion:                    conn.WshVersion,
		ConnHealthStatus:              conn.ConnHealthStatus,
		LastActivityBeforeStalledTime: lastActivityBeforeStalledTime,
		KeepAliveSentTime:             keepAliveSentTime,
	}
}

func (conn *SSHConn) Infof(ctx context.Context, format string, args ...any) {
	log.Print(fmt.Sprintf("[conn:%s] ", conn.GetName()) + fmt.Sprintf(format, args...))
	blocklogger.Infof(ctx, "[conndebug] "+format, args...)
}

func (conn *SSHConn) Debugf(ctx context.Context, format string, args ...any) {
	blocklogger.Debugf(ctx, "[conndebug] "+format, args...)
}

func (conn *SSHConn) FireConnChangeEvent() {
	status := conn.DeriveConnStatus()
	event := wps.WaveEvent{
		Event: wps.Event_ConnChange,
		Scopes: []string{
			fmt.Sprintf("connection:%s", conn.GetName()),
		},
		Data: status,
	}
	log.Printf("sending event: %+#v", event)
	wps.Broker.Publish(event)
}

func (conn *SSHConn) updateWshInstallState(status string, msg string, errorCode string, fireEvent bool) {
	conn.WithLock(func() {
		conn.WshInstallStatus = status
		conn.WshInstallMsg = msg
		conn.WshErrorCode = errorCode
	})
	if fireEvent {
		conn.FireConnChangeEvent()
	}
}

func (conn *SSHConn) clearWshInstallState() {
	conn.updateWshInstallState("", "", "", false)
}

func (conn *SSHConn) Close() error {
	conn.cancelConnect()
	conn.lifecycleLock.Lock()
	defer conn.lifecycleLock.Unlock()

	defer conn.FireConnChangeEvent()
	conn.WithLock(func() {
		if conn.Status == Status_Connected || conn.Status == Status_Connecting {
			// if status is init, disconnected, or error don't change it
			if conn.Status == Status_Connecting {
				conn.WshInstallStatus = ""
				conn.WshInstallMsg = ""
			}
			conn.Status = Status_Disconnected
		}
	})
	conn.closeInternal_withlifecyclelock()
	return nil
}

func (conn *SSHConn) cancelConnect() {
	conn.WithLock(func() {
		if conn.Status != Status_Connecting || conn.connectCancel == nil {
			return
		}
		conn.connectCancel()
		conn.connectCancelRequested = true
	})
}

func (conn *SSHConn) closeInternal_withlifecyclelock() {
	// does not set status (that should happen at another level)
	conn.WithLock(func() {
		if conn.Monitor != nil {
			conn.Monitor.Close()
			conn.Monitor = nil
		}
		conn.Monitor = nil
	})
	client := conn.GetClient()
	if client != nil {
		// this MUST go first to force close the connection.
		// the DomainSockListener.Close() sends SSH protocol packets which can block on a dead network conn
		startTime := time.Now()
		client.Close()
		duration := time.Since(startTime).Milliseconds()
		if duration > 100 {
			log.Printf("[conncontroller] conn:%s Client.Close() took %d ms", conn.GetName(), duration)
		}
		conn.WithLock(func() {
			conn.Client = nil
		})
	}
	listener := WithLockRtn(conn, func() net.Listener {
		return conn.DomainSockListener
	})
	if listener != nil {
		startTime := time.Now()
		listener.Close()
		duration := time.Since(startTime).Milliseconds()
		if duration > 100 {
			log.Printf("[conncontroller] conn:%s DomainSockListener.Close() took %d ms", conn.GetName(), duration)
		}
		conn.WithLock(func() {
			conn.DomainSockListener = nil
			conn.DomainSockName = ""
		})
	}
	controller := WithLockRtn(conn, func() *ssh.Session {
		return conn.ConnController
	})
	if controller != nil {
		startTime := time.Now()
		controller.Close()
		duration := time.Since(startTime).Milliseconds()
		if duration > 100 {
			log.Printf("[conncontroller] conn:%s ConnController.Close() took %d ms", conn.GetName(), duration)
		}
		conn.WithLock(func() {
			conn.ConnController = nil
		})
	}
}

func (conn *SSHConn) GetDomainSocketName() string {
	conn.lock.Lock()
	defer conn.lock.Unlock()
	return conn.DomainSockName
}

func (conn *SSHConn) GetStatus() string {
	conn.lock.Lock()
	defer conn.lock.Unlock()
	return conn.Status
}

func (conn *SSHConn) GetName() string {
	// no lock required because opts is immutable
	return conn.Opts.String()
}

func (conn *SSHConn) OpenDomainSocketListener(ctx context.Context) error {
	conn.Infof(ctx, "running OpenDomainSocketListener...\n")
	allowed := WithLockRtn(conn, func() bool {
		return conn.Status == Status_Connecting
	})
	if !allowed {
		return fmt.Errorf("cannot open domain socket for %q when status is %q", conn.GetName(), conn.GetStatus())
	}
	client := conn.GetClient()
	randStr, err := utilfn.RandomHexString(16) // 64-bits of randomness
	if err != nil {
		return fmt.Errorf("error generating random string: %w", err)
	}
	sockName := fmt.Sprintf("/tmp/snorkeling-%s.sock", randStr)
	conn.Infof(ctx, "generated domain socket name %s\n", sockName)
	listener, err := client.ListenUnix(sockName)
	if err != nil {
		return fmt.Errorf("unable to request connection domain socket: %v", err)
	}
	conn.WithLock(func() {
		conn.DomainSockName = sockName
		conn.DomainSockListener = listener
	})
	conn.Infof(ctx, "successfully connected domain socket\n")
	go func() {
		defer func() {
			panichandler.PanicHandler("conncontroller:OpenDomainSocketListener", recover())
		}()
		defer conn.WithLock(func() {
			conn.DomainSockListener = nil
			conn.DomainSockName = ""
		})
		monitor := conn.GetMonitor()
		var updateCallback func()
		if monitor != nil {
			updateCallback = monitor.UpdateLastActivityTime
		}
		wshutil.RunWshRpcOverListener(listener, updateCallback)
	}()
	return nil
}

// expects the output of `wsh version` which looks like `wsh v0.10.4` or "not-installed [gzip] [os] [arch]"
// returns (up-to-date, semver, osArchStr, error)
// if not up to date, or error, version might be ""
func IsWshVersionUpToDate(logCtx context.Context, wshVersionLine string) (bool, string, string, error) {
	return IsWshVersionUpToDateWithProto(logCtx, wshVersionLine, "")
}

// IsWshVersionUpToDateWithProto is the protocol-aware variant. A remote that
// reports `wsh version --proto` >= MinCompatibleWshRemoteProtocolVersion is
// considered up to date even when its build number is behind the app build
// (the remote protocol did not change, so re-uploading wsh on every app release
// is pure waste). An old remote prints no (or a malformed) proto line and
// safely falls back to the original semver comparison, which triggers the
// normal install/upgrade path. The bare `wsh version` output and its 2-token
// parse are untouched.
func IsWshVersionUpToDateWithProto(logCtx context.Context, wshVersionLine string, wshProtoLine string) (bool, string, string, error) {
	wshVersionLine = strings.TrimSpace(wshVersionLine)
	if strings.HasPrefix(wshVersionLine, "not-installed") {
		return false, "not-installed", strings.TrimSpace(strings.TrimPrefix(wshVersionLine, "not-installed")), nil
	}
	parts := strings.Fields(wshVersionLine)
	if len(parts) != 2 {
		return false, "", "", fmt.Errorf("unexpected version format: %s", wshVersionLine)
	}
	clientVersion := parts[1]
	expectedVersion := fmt.Sprintf("v%s", wavebase.WaveVersion)
	if semver.Compare(clientVersion, expectedVersion) >= 0 {
		return true, clientVersion, "", nil
	}
	// The remote build is behind, but a compatible remote protocol makes the
	// reinstall unnecessary. Old remotes (no --proto support) fail to parse here
	// and keep the semver-based upgrade result below.
	if protoVersion, ok := parseWshProtoVersionLine(wshProtoLine); ok {
		minRemote := "v" + wavebase.MinCompatibleWshRemoteProtocolVersion
		if semver.Compare(protoVersion, minRemote) >= 0 {
			return true, clientVersion, "", nil
		}
	}
	return false, clientVersion, "", nil
}

// isWshProtoVersionLine matches the single output line of `wsh version --proto`:
// "wsh-proto <n>". The plain version line ("wsh v…") must NOT match.
func isWshProtoVersionLine(line string) bool {
	line = strings.TrimSpace(line)
	return strings.HasPrefix(line, "wsh-proto ")
}

// parseWshProtoVersionLine strictly parses "wsh-proto <n>" into a comparable
// "v<n>" semver string. Anything malformed is rejected so it can never claim
// protocol compatibility by accident.
func parseWshProtoVersionLine(wshProtoLine string) (string, bool) {
	if !isWshProtoVersionLine(wshProtoLine) {
		return "", false
	}
	parts := strings.Fields(strings.TrimSpace(wshProtoLine))
	if len(parts) != 2 {
		return "", false
	}
	v := "v" + parts[1]
	if !semver.IsValid(v) {
		return "", false
	}
	return v, true
}

// for testing only -- trying to determine the env difference when attaching or not attaching a pty to an ssh session
func (conn *SSHConn) GetEnvironmentMaps(ctx context.Context) (map[string]string, map[string]string, error) {
	client := conn.GetClient()
	if client == nil {
		return nil, nil, fmt.Errorf("ssh client is not connected")
	}

	noPtyEnv, err := conn.getEnvironmentNoPty(ctx, client)
	if err != nil {
		return nil, nil, fmt.Errorf("error getting environment without PTY: %w", err)
	}

	ptyEnv, err := conn.getEnvironmentWithPty(ctx, client)
	if err != nil {
		return nil, nil, fmt.Errorf("error getting environment with PTY: %w", err)
	}

	return noPtyEnv, ptyEnv, nil
}

func runSessionWithContext(ctx context.Context, session *ssh.Session, cmd string) error {
	errCh := make(chan error, 1)

	go func() {
		errCh <- session.Run(cmd)
	}()

	select {
	case <-ctx.Done():
		session.Close()
		return ctx.Err()
	case err := <-errCh:
		return err
	}
}

func (conn *SSHConn) getEnvironmentNoPty(ctx context.Context, client *ssh.Client) (map[string]string, error) {
	session, err := client.NewSession()
	if err != nil {
		return nil, fmt.Errorf("unable to create ssh session: %w", err)
	}
	defer session.Close()

	outputBuf := &strings.Builder{}
	session.Stdout = outputBuf
	session.Stderr = outputBuf

	err = runSessionWithContext(ctx, session, "env -0")
	if err != nil {
		return nil, fmt.Errorf("error running env command: %w", err)
	}

	return envutil.EnvToMap(outputBuf.String()), nil
}

func (conn *SSHConn) getEnvironmentWithPty(ctx context.Context, client *ssh.Client) (map[string]string, error) {
	session, err := client.NewSession()
	if err != nil {
		return nil, fmt.Errorf("unable to create ssh session: %w", err)
	}
	defer session.Close()

	termSize := waveobj.TermSize{Rows: 24, Cols: 80}
	err = session.RequestPty("xterm-256color", termSize.Rows, termSize.Cols, nil)
	if err != nil {
		return nil, fmt.Errorf("unable to request PTY: %w", err)
	}

	outputBuf := &strings.Builder{}
	session.Stdout = outputBuf
	session.Stderr = outputBuf

	err = runSessionWithContext(ctx, session, "env -0")
	if err != nil {
		return nil, fmt.Errorf("error running env command: %w", err)
	}

	return envutil.EnvToMap(outputBuf.String()), nil
}

func (conn *SSHConn) getWshPath() string {
	config, ok := conn.getConnectionConfig()
	if ok && config.ConnWshPath != "" {
		return config.ConnWshPath
	}
	return wavebase.RemoteFullWshBinPath
}

func (conn *SSHConn) GetConfigShellPath() string {
	config, ok := conn.getConnectionConfig()
	if !ok {
		return ""
	}
	return config.ConnShellPath
}

func isWindowsUname(uname string) bool {
	uname = strings.ToLower(strings.TrimSpace(uname))
	return strings.HasPrefix(uname, "mingw") || strings.HasPrefix(uname, "msys") || strings.HasPrefix(uname, "cygwin")
}

func isWindowsCmdUnknownCommand(output string, command string) bool {
	return remote.IsWindowsCmdUnknownCommandOutput(output, command)
}

func runRemoteCommandOutput(ctx context.Context, client *ssh.Client, cmd string) (string, error) {
	session, err := client.NewSession()
	if err != nil {
		return "", err
	}
	defer session.Close()

	outputBuf := &strings.Builder{}
	session.Stdout = outputBuf
	session.Stderr = outputBuf
	err = runSessionWithContext(ctx, session, cmd)
	return outputBuf.String(), err
}

// classifyUnameSMOutput parses the output of `uname -sm`. It returns known=false
// for anything that is not a definitive 2-token POSIX/MSYS identity, so the
// caller falls through to the cmd.exe probes. MINGW*/MSYS*/CYGWIN* normalize to
// windows; an explicit POSIX os (linux/darwin/freebsd/openbsd/netbsd) lets the
// caller stop immediately instead of paying for two more doomed SSH sessions
// (`ver` and `cmd /c ver`) on every Linux/macOS connect.
func classifyUnameSMOutput(stdout string) (known bool, isWindows bool, clientOs string, clientArch string) {
	parts := strings.Fields(strings.ToLower(strings.TrimSpace(stdout)))
	if len(parts) != 2 {
		return false, false, "", ""
	}
	osName := parts[0]
	arch := normalizeUnameArch(parts[1])
	switch {
	case strings.HasPrefix(osName, "mingw"), strings.HasPrefix(osName, "msys"), strings.HasPrefix(osName, "cygwin"):
		return true, true, "windows", arch
	case osName == "linux" || osName == "darwin" || osName == "freebsd" || osName == "openbsd" || osName == "netbsd":
		return true, false, osName, arch
	default:
		return false, false, "", ""
	}
}

// normalizeUnameArch mirrors remote.normalizeArch for the arch tokens `uname -sm`
// reports (remote's helper is package-private).
func normalizeUnameArch(arch string) string {
	switch strings.ToLower(strings.TrimSpace(arch)) {
	case "x86_64", "amd64":
		return "x64"
	case "aarch64":
		return "arm64"
	default:
		return strings.ToLower(strings.TrimSpace(arch))
	}
}

// detectRemotePlatformQuick performs the single cheap platform probe shared by
// the router-mode choice, the connserver start and the install path. It runs
// `uname -sm` first and returns the detected (os, arch) as soon as the output is
// definitive — a Linux/macOS remote no longer pays for the two guaranteed-to-fail
// `ver` / `cmd /c ver` sessions that used to follow. Only an inconclusive uname
// falls through to the historical cmd.exe probes (whose os/arch come back
// empty; the caller re-detects with DetectRemotePlatform if it needs them).
func detectRemotePlatformQuick(ctx context.Context, client *ssh.Client) (isWindows bool, clientOs string, clientArch string, diag string) {
	detectCtx, cancelFn := context.WithTimeout(ctx, 5*time.Second)
	defer cancelFn()
	stdout, err := runRemoteCommandOutput(detectCtx, client, "uname -sm")
	if err == nil {
		if known, unameWindows, unameOs, unameArch := classifyUnameSMOutput(stdout); known {
			if unameWindows {
				return true, "windows", unameArch, fmt.Sprintf("uname=%q", strings.TrimSpace(stdout))
			}
			return false, unameOs, unameArch, fmt.Sprintf("uname=%q posix os=%s arch=%s", strings.TrimSpace(stdout), unameOs, unameArch)
		}
	}
	unameDiag := fmt.Sprintf("uname stdout=%q err=%v", strings.TrimSpace(stdout), err)
	if err != nil && isWindowsCmdUnknownCommand(stdout, "uname") {
		return true, "", "", unameDiag + "; detected windows cmd unknown-command response"
	}
	stdout, err = runRemoteCommandOutput(detectCtx, client, "ver")
	if err == nil && strings.Contains(strings.ToLower(stdout), "windows") {
		return true, "", "", fmt.Sprintf("%s; ver stdout=%q", unameDiag, strings.TrimSpace(stdout))
	}
	verDiag := fmt.Sprintf("%s; ver stdout=%q err=%v", unameDiag, strings.TrimSpace(stdout), err)
	stdout, err = runRemoteCommandOutput(detectCtx, client, "cmd /c ver")
	if err != nil {
		return false, "", "", fmt.Sprintf("%s; cmdver err=%v", verDiag, err)
	}
	isWindows = strings.Contains(strings.ToLower(stdout), "windows")
	return isWindows, "", "", fmt.Sprintf("%s; cmdver stdout=%q", verDiag, strings.TrimSpace(stdout))
}

func detectWindowsRemoteWithDiagnostics(ctx context.Context, client *ssh.Client) (bool, string) {
	isWindows, _, _, diag := detectRemotePlatformQuick(ctx, client)
	return isWindows, diag
}

func detectWindowsRemote(ctx context.Context, client *ssh.Client) bool {
	isWindows, _ := detectWindowsRemoteWithDiagnostics(ctx, client)
	return isWindows
}

func makeWindowsWshPathExpr(wshPath string) string {
	path := strings.TrimSpace(wshPath)
	if path == "" || path == wavebase.RemoteFullWshBinPath {
		return `Join-Path $HOME ".snorkeling\bin\wsh.exe"`
	}
	if path == wavebase.RemoteFullWshBinPath+".exe" {
		return `Join-Path $HOME ".snorkeling\bin\wsh.exe"`
	}
	if strings.HasPrefix(path, "~/") {
		path = strings.ReplaceAll(strings.TrimPrefix(path, "~/"), "/", `\`)
		if !strings.HasSuffix(strings.ToLower(path), ".exe") {
			path += ".exe"
		}
		return "Join-Path $HOME " + shellutil.HardQuotePowerShell(path)
	}
	if strings.HasPrefix(path, "$HOME/") {
		path = strings.ReplaceAll(strings.TrimPrefix(path, "$HOME/"), "/", `\`)
		if !strings.HasSuffix(strings.ToLower(path), ".exe") {
			path += ".exe"
		}
		return "Join-Path $HOME " + shellutil.HardQuotePowerShell(path)
	}
	if strings.HasPrefix(path, `$HOME\`) {
		path = strings.TrimPrefix(path, `$HOME\`)
		if !strings.HasSuffix(strings.ToLower(path), ".exe") {
			path += ".exe"
		}
		return "Join-Path $HOME " + shellutil.HardQuotePowerShell(path)
	}
	if !strings.HasSuffix(strings.ToLower(path), ".exe") {
		path += ".exe"
	}
	return shellutil.HardQuotePowerShell(path)
}

func makeWindowsConnServerCmd(wshPath string, connName string, devFlag string, routerFlag string) string {
	script := fmt.Sprintf(
		WindowsConnServerPowerShellTemplate,
		makeWindowsWshPathExpr(wshPath),
		shellutil.HardQuotePowerShell(connName),
		devFlag,
		routerFlag,
	)
	return shellutil.MakePowerShellEncodedCommand(script)
}

func makeWindowsConnServerProbeCmd(wshPath string) string {
	script := strings.Join([]string{
		`$ErrorActionPreference = "Stop"`,
		`$ProgressPreference = "SilentlyContinue"`,
		`function Write-Diag([string]$Message) { [Console]::Error.WriteLine("[snorkeling-wsh-probe] " + $Message) }`,
		`Write-Diag "probe started"`,
		`$WshPath = ` + makeWindowsWshPathExpr(wshPath),
		`Write-Diag ("WshPath=" + $WshPath)`,
		`$WshExists = Test-Path -LiteralPath $WshPath`,
		`Write-Diag ("WshExists=" + $WshExists)`,
		`if (!$WshExists) { Write-Output "probe-missing"; exit 0 }`,
		`Write-Diag "running wsh version"`,
		`& $WshPath version`,
		`Write-Diag ("wsh version exit=" + $LASTEXITCODE)`,
		`Write-Output "probe-ok"`,
	}, "\n")
	return shellutil.MakePowerShellEncodedCommand(script)
}

func runConnServerProbe(ctx context.Context, client *ssh.Client, cmd string) (string, string, error) {
	session, err := client.NewSession()
	if err != nil {
		return "", "", err
	}
	defer session.Close()
	stdoutBuf := &strings.Builder{}
	stderrBuf := &strings.Builder{}
	session.Stdout = stdoutBuf
	session.Stderr = stderrBuf
	err = runSessionWithContext(ctx, session, cmd)
	return stdoutBuf.String(), stderrBuf.String(), err
}

func isWindowsProbeSuccess(stdout string, stderr string) bool {
	return strings.Contains(stdout, "probe-ok") || strings.Contains(stdout, "probe-missing")
}

func probeWindowsConnServerStart(ctx context.Context, client *ssh.Client, wshPath string) (string, error) {
	probeCtx, cancelFn := context.WithTimeout(ctx, 10*time.Second)
	defer cancelFn()
	stdout, stderr, err := runConnServerProbe(probeCtx, client, makeWindowsConnServerProbeCmd(wshPath))
	stdout = strings.TrimSpace(stdout)
	stderr = strings.TrimSpace(stderr)
	if err != nil {
		return "", fmt.Errorf("windows connserver probe failed: %w (stdout: %s; stderr: %s)", err, stdout, stderr)
	}
	if !isWindowsProbeSuccess(stdout, stderr) {
		return "", fmt.Errorf("windows connserver probe did not finish (stdout: %s; stderr: %s)", stdout, stderr)
	}
	return fmt.Sprintf("stdout: %s; stderr: %s", stdout, stderr), nil
}

func makePosixConnServerCmd(wshPath string, connName string, devFlag string, routerFlag string) string {
	wshExePath := wshPath
	if !strings.HasSuffix(strings.ToLower(wshExePath), ".exe") {
		wshExePath += ".exe"
	}
	cmdStr := fmt.Sprintf(
		ConnServerCmdTemplate,
		shellutil.SoftQuote(wshPath),
		shellutil.SoftQuote(wshExePath),
		shellutil.SoftQuote(wshExePath),
		shellutil.SoftQuote(wshExePath),
		shellutil.SoftQuote(wshExePath),
		shellutil.HardQuote(connName),
		devFlag,
		routerFlag,
	)
	return fmt.Sprintf("sh -c %s", shellutil.HardQuote(cmdStr))
}

func isWshVersionStatusLine(line string) bool {
	line = strings.TrimSpace(line)
	return strings.HasPrefix(line, "wsh ") || strings.HasPrefix(line, "not-installed")
}

func readMatchingLineWithTimeout(ctx context.Context, linesChan chan utilfn.LineOutput, timeout time.Duration, matches func(string) bool, recentStdout *recentLinesBuffer, recentStderr *recentLinesBuffer) (string, error) {
	timeout = utilfn.TimeoutFromContext(ctx, timeout)
	if timeout <= 0 {
		return "", makeReadWshVersionTimeoutError(recentStdout, recentStderr)
	}
	deadline := time.Now().Add(timeout)
	for {
		remaining := time.Until(deadline)
		if remaining <= 0 {
			return "", makeReadWshVersionTimeoutError(recentStdout, recentStderr)
		}
		select {
		case output, ok := <-linesChan:
			if !ok {
				return "", io.EOF
			}
			if output.Error != nil {
				return "", output.Error
			}
			if recentStdout != nil {
				recentStdout.Add(output.Line)
			}
			if matches(output.Line) {
				return output.Line, nil
			}
		case <-time.After(remaining):
			return "", makeReadWshVersionTimeoutError(recentStdout, recentStderr)
		}
	}
}

func makeReadWshVersionTimeoutError(recentStdout *recentLinesBuffer, recentStderr *recentLinesBuffer) error {
	stdoutStr := "<none>"
	if recentStdout != nil {
		stdoutStr = recentStdout.String()
	}
	stderrStr := "<none>"
	if recentStderr != nil {
		stderrStr = recentStderr.String()
	}
	return fmt.Errorf("context deadline exceeded (recent stdout:\n%s\nrecent stderr:\n%s)", stdoutStr, stderrStr)
}

func readWshVersionLine(ctx context.Context, linesChan chan utilfn.LineOutput, recentStdout *recentLinesBuffer, recentStderr *recentLinesBuffer) (string, error) {
	return readMatchingLineWithTimeout(ctx, linesChan, 30*time.Second, isWshVersionStatusLine, recentStdout, recentStderr)
}

func readJwtStatusLine(ctx context.Context, linesChan chan utilfn.LineOutput, recentStdout *recentLinesBuffer, recentStderr *recentLinesBuffer) (string, error) {
	return readMatchingLineWithTimeout(ctx, linesChan, 3*time.Second, func(line string) bool {
		line = strings.TrimSpace(line)
		return line == wavebase.NeedJwtConst || line == "HAVE-JWT"
	}, recentStdout, recentStderr)
}

// readWshProtoVersionLine reads the optional `wsh version --proto` line printed
// by new remotes between the version line and the connserver start. The matcher
// accepts any `wsh-proto <anything>` line, including the `wsh-proto none`
// sentinel that the start templates print when the remote wsh has no --proto
// support: the sentinel returns immediately (0ms) instead of burning the 3s
// timeout, and never swallows the NEED-JWT line that follows.
func readWshProtoVersionLine(ctx context.Context, linesChan chan utilfn.LineOutput, recentStdout *recentLinesBuffer, recentStderr *recentLinesBuffer) (string, error) {
	return readMatchingLineWithTimeout(ctx, linesChan, 3*time.Second, isWshProtoVersionLine, recentStdout, recentStderr)
}

func makeConnServerStartDiag(connServerMode string, startConnServerMode string, isWindowsRemote bool, windowsDetectDiag string, wshPath string, routerFlag string, commandKind string) string {
	return fmt.Sprintf("requestedMode=%s startMode=%s windows=%v windowsDetect=%q wshPath=%s routerFlag=%s commandKind=%s",
		connServerMode, startConnServerMode, isWindowsRemote, windowsDetectDiag, wshPath, routerFlag, commandKind)
}

func wrapConnServerStartError(err error, diag string) error {
	if diag == "" {
		return err
	}
	return fmt.Errorf("%w (connserver start diag: %s)", err, diag)
}

// StartConnServer is the backwards-compatible entry point: it performs its own
// platform detection, then delegates to startConnServerWithPlatform. The connect
// hot path (tryEnableWsh) already paid for that detection and calls the internal
// method directly, so it no longer runs the same three serial SSH sessions.
func (conn *SSHConn) StartConnServer(ctx context.Context, afterUpdate bool, connServerMode string) (bool, string, string, error) {
	client := conn.GetClient()
	if client == nil {
		return false, "", "", fmt.Errorf("ssh client is not connected")
	}
	isWindowsRemote, windowsDetectDiag := detectWindowsRemoteWithDiagnostics(ctx, client)
	return conn.startConnServerWithPlatform(ctx, afterUpdate, connServerMode, isWindowsRemote, windowsDetectDiag)
}

// returns (needsInstall, clientVersion, osArchStr, error)
// if wsh is not installed, the clientVersion will be "not-installed", and it will also return an osArchStr
// if clientVersion is set, then no osArchStr will be returned
// if connServerMode is ConnServerMode_DomainSocketRouter, starts connserver with --router-domainsocket.
// if connServerMode is ConnServerMode_StdioRouter, starts connserver with --router.
// isWindowsRemote/windowsDetectDiag come from the caller's single platform probe;
// this method performs no platform detection of its own.
func (conn *SSHConn) startConnServerWithPlatform(ctx context.Context, afterUpdate bool, connServerMode string, isWindowsRemote bool, windowsDetectDiag string) (bool, string, string, error) {
	conn.Infof(ctx, "running StartConnServer (mode=%s)...\n", connServerMode)
	allowed := WithLockRtn(conn, func() bool {
		return conn.Status == Status_Connecting
	})
	if !allowed {
		return false, "", "", fmt.Errorf("cannot start conn server for %q when status is %q", conn.GetName(), conn.GetStatus())
	}
	client := conn.GetClient()
	if client == nil {
		return false, "", "", fmt.Errorf("ssh client is not connected")
	}
	wshPath := conn.getWshPath()
	sockName := conn.GetDomainSocketName()
	startConnServerMode := connServerMode
	conn.Infof(ctx, "windows remote detect: isWindows=%v diag=%s\n", isWindowsRemote, windowsDetectDiag)
	if isWindowsRemote && startConnServerMode == ConnServerMode_DomainSocketRouter {
		startConnServerMode = ConnServerMode_StdioRouter
	}
	var rpcCtx wshrpc.RpcContext
	var jwtToken string
	switch startConnServerMode {
	case ConnServerMode_DomainSocketRouter:
		rpcCtx = wshrpc.RpcContext{
			IsRouter: true,
			SockName: sockName,
			Conn:     conn.GetName(),
		}
		var err error
		jwtToken, err = wshutil.MakeClientJWTToken(rpcCtx)
		if err != nil {
			return false, "", "", fmt.Errorf("unable to create jwt token for conn controller: %w", err)
		}
	case ConnServerMode_StdioRouter:
		rpcCtx = wshrpc.RpcContext{
			RouteId: wshutil.MakeConnectionRouteId(conn.GetName()),
			Conn:    conn.GetName(),
		}
	default:
		return false, "", "", fmt.Errorf("unsupported connserver mode: %s", connServerMode)
	}
	conn.Infof(ctx, "SSH-NEWSESSION (StartConnServer)\n")
	sshSession, err := client.NewSession()
	if err != nil {
		return false, "", "", fmt.Errorf("unable to create ssh session for conn controller: %w", err)
	}
	stdoutRead, stdoutWrite := io.Pipe()
	stderrRead, stderrWrite := io.Pipe()
	sshSession.Stdout = stdoutWrite
	sshSession.Stderr = stderrWrite
	stdinPipe, err := sshSession.StdinPipe()
	if err != nil {
		return false, "", "", fmt.Errorf("unable to get stdin pipe: %w", err)
	}
	devFlag := ""
	if wavebase.IsDevMode() {
		devFlag = "--dev"
	}
	routerFlag := ""
	if startConnServerMode == ConnServerMode_DomainSocketRouter {
		routerFlag = "--router-domainsocket"
	} else if startConnServerMode == ConnServerMode_StdioRouter {
		routerFlag = "--router"
	}
	commandKind := "posix-sh"
	startCmd := makePosixConnServerCmd(wshPath, conn.GetName(), devFlag, routerFlag)
	if isWindowsRemote {
		commandKind = "windows-powershell"
		startCmd = makeWindowsConnServerCmd(wshPath, conn.GetName(), devFlag, routerFlag)
	}
	startDiag := makeConnServerStartDiag(connServerMode, startConnServerMode, isWindowsRemote, windowsDetectDiag, wshPath, routerFlag, commandKind)
	log.Printf("starting conn controller: %q\n", startCmd)
	blocklogger.Debugf(ctx, "[conndebug] wrapped command:\n%s\n", startCmd)
	conn.Infof(ctx, "connserver start diagnostics: %s\n", startDiag)
	err = sshSession.Start(startCmd)
	if err != nil {
		return false, "", "", wrapConnServerStartError(fmt.Errorf("unable to start conn controller command: %w", err), startDiag)
	}
	recentStdout := makeRecentLinesBuffer(20)
	recentStderr := makeRecentLinesBuffer(20)
	stderrLinesChan := utilfn.StreamToLinesChan(stderrRead)
	go func() {
		defer func() {
			panichandler.PanicHandler("conncontroller:sshSession-stderr", recover())
		}()
		for output := range stderrLinesChan {
			if output.Error != nil {
				log.Printf("[conncontroller:%s:stderr] error: %v\n", conn.GetName(), output.Error)
				continue
			}
			line := output.Line
			recentStderr.Add(line)
			if !strings.HasSuffix(line, "\n") {
				line += "\n"
			}
			log.Printf("[conncontroller:%s:stderr] %s", conn.GetName(), line)
		}
	}()
	linesChan := utilfn.StreamToLinesChan(stdoutRead)
	versionLine, err := readWshVersionLine(ctx, linesChan, recentStdout, recentStderr)
	if err != nil {
		sshSession.Close()
		return false, "", "", wrapConnServerStartError(fmt.Errorf("error reading wsh version: %w", err), startDiag)
	}
	conn.Infof(ctx, "actual connnserverversion: %q\n", versionLine)
	conn.Infof(ctx, "got connserver version: %s\n", strings.TrimSpace(versionLine))
	isUpToDate, clientVersion, osArchStr, err := IsWshVersionUpToDate(ctx, versionLine)
	if err != nil {
		sshSession.Close()
		return false, "", "", wrapConnServerStartError(fmt.Errorf("error checking wsh version: %w", err), startDiag)
	}
	// A remote whose build is behind may still speak a compatible remote protocol.
	// Read the optional `wsh version --proto` line (old remotes print nothing; the
	// short read then times out and the semver fallback above stands). The
	// up-to-date hot path never pays for this read.
	if !isUpToDate && clientVersion != "not-installed" {
		protoLine, protoErr := readWshProtoVersionLine(ctx, linesChan, recentStdout, recentStderr)
		if protoErr == nil && isWshProtoVersionLine(protoLine) {
			protoUpToDate, protoVersion, protoOsArchStr, protoCheckErr := IsWshVersionUpToDateWithProto(ctx, versionLine, protoLine)
			if protoCheckErr == nil {
				isUpToDate, clientVersion, osArchStr = protoUpToDate, protoVersion, protoOsArchStr
				conn.Infof(ctx, "remote proto line %q → up-to-date: %v\n", strings.TrimSpace(protoLine), isUpToDate)
			}
		}
	}
	if isUpToDate && !afterUpdate && os.Getenv(wavebase.WaveWshForceUpdateVarName) != "" {
		isUpToDate = false
		conn.Infof(ctx, "%s set, forcing wsh update\n", wavebase.WaveWshForceUpdateVarName)
	}
	conn.Infof(ctx, "connserver up-to-date: %v\n", isUpToDate)
	if !isUpToDate {
		sshSession.Close()
		return true, clientVersion, osArchStr, nil
	}
	if startConnServerMode == ConnServerMode_DomainSocketRouter {
		jwtLine, err := readJwtStatusLine(ctx, linesChan, recentStdout, recentStderr)
		if err != nil {
			sshSession.Close()
			return false, clientVersion, "", wrapConnServerStartError(fmt.Errorf("error reading jwt status line: %w", err), startDiag)
		}
		conn.Infof(ctx, "got jwt status line: %s\n", jwtLine)
		if strings.TrimSpace(jwtLine) == wavebase.NeedJwtConst {
			// write the jwt
			conn.Infof(ctx, "writing jwt token to connserver\n")
			_, err = fmt.Fprintf(stdinPipe, "%s\n", jwtToken)
			if err != nil {
				sshSession.Close()
				return false, clientVersion, "", wrapConnServerStartError(fmt.Errorf("failed to write JWT token: %w", err), startDiag)
			}
		}
	}
	conn.WithLock(func() {
		conn.ConnController = sshSession
	})
	// service the I/O
	go func() {
		defer func() {
			panichandler.PanicHandler("conncontroller:sshSession.Wait", recover())
		}()
		// wait for termination, clear the controller
		var waitErr error
		defer conn.WithLock(func() {
			if conn.ConnController != nil {
				conn.WshEnabled.Store(false)
				conn.NoWshReason = "connserver terminated"
				if waitErr != nil {
					conn.WshError = fmt.Sprintf("connserver terminated unexpectedly with error: %v", waitErr)
				}
			}
			conn.ConnController = nil
		})
		waitErr = sshSession.Wait()
		log.Printf("conn controller (%q) terminated: %v", conn.GetName(), waitErr)
	}()
	if startConnServerMode == ConnServerMode_StdioRouter {
		go func() {
			defer func() {
				panichandler.PanicHandler("conncontroller:StartConnServer:handleStdIOClient", recover())
			}()
			wshutil.HandleStdIOClient(fmt.Sprintf("sshconn:%s", conn.GetName()), linesChan, stdinPipe)
		}()
	} else {
		go func() {
			defer func() {
				panichandler.PanicHandler("conncontroller:sshSession-output", recover())
			}()
			for output := range linesChan {
				if output.Error != nil {
					log.Printf("[conncontroller:%s:output] error: %v\n", conn.GetName(), output.Error)
					continue
				}
				monitor := conn.GetMonitor()
				if monitor != nil {
					monitor.UpdateLastActivityTime()
				}
				line := output.Line
				if !strings.HasSuffix(line, "\n") {
					line += "\n"
				}
				log.Printf("[conncontroller:%s:output] %s", conn.GetName(), line)
			}
		}()
	}
	conn.Infof(ctx, "connserver started, waiting for route to be registered\n")
	regCtx, cancelFn := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancelFn()
	connRoute := wshutil.MakeConnectionRouteId(rpcCtx.Conn)
	err = wshutil.DefaultRouter.WaitForRegister(regCtx, connRoute)
	if err != nil {
		return false, clientVersion, "", wrapConnServerStartError(fmt.Errorf("timeout waiting for connserver to register"), startDiag)
	}
	time.Sleep(300 * time.Millisecond) // TODO remove this sleep (but we need to wait until connserver is "ready")
	err = wshclient.ConnServerInitCommand(
		wshclient.GetBareRpcClient(),
		wshrpc.CommandConnServerInitData{ClientId: wstore.GetClientId()},
		&wshrpc.RpcOpts{Route: connRoute},
	)
	if err != nil {
		return false, clientVersion, "", wrapConnServerStartError(fmt.Errorf("connserver init failed: %w", err), startDiag)
	}
	conn.Infof(ctx, "connserver is registered and ready\n")
	return false, clientVersion, "", nil
}

type WshInstallOpts struct {
	Force        bool
	NoUserPrompt bool
}

var queryTextTemplate = strings.TrimSpace(`
Wave requires Wave Shell Extensions to be
installed on %q
to ensure a seamless experience.

Would you like to install them?
`)

func (conn *SSHConn) UpdateWsh(ctx context.Context, clientDisplayName string, remoteInfo *wshrpc.RemoteInfo) error {
	conn.Infof(ctx, "attempting to update wsh for connection %s (os:%s arch:%s version:%s)\n",
		conn.GetName(), remoteInfo.ClientOs, remoteInfo.ClientArch, remoteInfo.ClientVersion)
	conn.updateWshInstallState(WshInstallStatus_Uploading, "Uploading wsh binary to remote", "", true)
	client := conn.GetClient()
	if client == nil {
		err := fmt.Errorf("cannot update wsh: ssh client is not connected")
		conn.updateWshInstallState(WshInstallStatus_Failed, diagnoseWshInstallError(err), NoWshCode_InstallError, true)
		return err
	}
	// Dedicated upload deadline. The watchdog inside uploadFileViaSFTP
	// (used by the Windows/SFTP path) reads real-time progress and
	// adaptively tightens or extends the effective upload deadline
	// within [UploadMinTimeout, UploadMaxTimeout] based on observed
	// throughput, so a slow-but-alive link no longer false-fails a
	// healthy upload. The outer ctx deadline below just needs to be wide
	// enough that the post-upload install/verify stages (which don't have
	// their own watchdog) still complete after the watchdog has had to
	// push the upload out toward UploadMaxTimeout. We use
	// UploadMaxTimeout + a 60s install budget for that, which is the cap
	// beyond which a real stuck upload has already been aborted by the
	// watchdog and we want the Manual-install fallback to surface.
	uploadTimeout := remote.UploadMaxTimeout + 60*time.Second
	uploadCtx, uploadCancel := context.WithTimeout(ctx, uploadTimeout)
	defer uploadCancel()
	// The manual-update path has no not-installed line to read the gzip capability
	// from, so it pays one short probe on POSIX remotes (rare, user-triggered). The
	// connect hot path (InstallWsh) gets the capability for free.
	gzipSupported := false
	if remoteInfo.ClientOs != "windows" {
		gzipSupported = remote.ProbeGzipSupport(ctx, client)
	}
	err := remote.CpWshToRemoteWithProgressOpts(uploadCtx, client, remoteInfo.ClientOs, remoteInfo.ClientArch, remote.WshUploadOpts{
		OnProgress: func(written, total int64) {
			conn.updateWshInstallState(WshInstallStatus_Uploading, fmt.Sprintf("Uploading wsh binary: %d/%d bytes", written, total), "", true)
		},
		GzipSupported: gzipSupported,
		RemoteWshPath: conn.getWshPath(),
	})
	if err != nil {
		conn.updateWshInstallState(WshInstallStatus_Failed, diagnoseWshInstallError(err), wshInstallErrorCode(err), true)
		return fmt.Errorf("error installing wsh to remote: %w", err)
	}
	conn.updateWshInstallState(WshInstallStatus_Complete, "wsh update complete", "", true)
	conn.Infof(ctx, "successfully updated wsh on %s\n", conn.GetName())
	return nil

}

// returns (allowed, error)
func (conn *SSHConn) getPermissionToInstallWsh(ctx context.Context, clientDisplayName string) (bool, error) {
	conn.Infof(ctx, "running getPermissionToInstallWsh...\n")
	queryText := fmt.Sprintf(queryTextTemplate, clientDisplayName)
	title := "Install Wave Shell Extensions"
	request := &userinput.UserInputRequest{
		ResponseType: "confirm",
		QueryText:    queryText,
		Title:        title,
		Markdown:     true,
		CheckBoxMsg:  "Automatically install for all connections",
		OkLabel:      "Install wsh",
		CancelLabel:  "No wsh",
	}
	conn.Infof(ctx, "requesting user confirmation...\n")
	response, err := userinput.GetUserInput(ctx, request)
	if err != nil {
		conn.Infof(ctx, "error getting user input: %v\n", err)
		return false, err
	}
	conn.Infof(ctx, "user response to allowing wsh: %v\n", response.Confirm)
	meta := make(map[string]any)
	meta["conn:wshenabled"] = response.Confirm
	conn.Infof(ctx, "writing conn:wshenabled=%v to connections.json\n", response.Confirm)
	err = wconfig.SetConnectionsConfigValue(conn.GetName(), meta)
	if err != nil {
		log.Printf("warning: error writing to connections file: %v", err)
	}
	if !response.Confirm {
		return false, nil
	}
	if response.CheckboxStat {
		conn.Infof(ctx, "writing conn:askbeforewshinstall=false to settings.json\n")
		meta := waveobj.MetaMapType{
			wconfig.ConfigKey_ConnAskBeforeWshInstall: false,
		}
		setConfigErr := wconfig.SetBaseConfigValue(meta)
		if setConfigErr != nil {
			// this is not a critical error, just log and continue
			log.Printf("warning: error writing to base config file: %v", err)
		}
	}
	return true, nil
}

func (conn *SSHConn) InstallWsh(ctx context.Context, osArchStr string) error {
	return conn.installWshWithPlatform(ctx, osArchStr, "", "")
}

// installWshWithPlatform is the platform-aware install. The connect hot path
// (tryEnableWsh) already knows the remote platform from its single quick probe
// and passes it through (detectedOs/detectedArch), so the install no longer
// re-runs DetectRemotePlatform's serial probe sessions. Public InstallWsh keeps
// the historical signature and delegates with no passthrough (empty strings make
// it detect on its own, exactly like before).
func (conn *SSHConn) installWshWithPlatform(ctx context.Context, osArchStr string, detectedOs string, detectedArch string) error {
	conn.Infof(ctx, "running installWsh...\n")
	client := conn.GetClient()
	if client == nil {
		conn.Infof(ctx, "ERROR ssh client is not connected, cannot install\n")
		return fmt.Errorf("ssh client is not connected, cannot install")
	}
	var clientOs, clientArch string
	var err error
	// The not-installed version line may carry the gzip capability marker
	// ("not-installed gzip linux x86_64") — split it off before parsing the
	// platform and use it to stream a compressed upload.
	gzipSupported, osArchStr := remote.SplitGzipMarker(osArchStr)
	if osArchStr != "" {
		conn.updateWshInstallState(WshInstallStatus_DetectingPlatform, fmt.Sprintf("Using detected remote platform: %s", osArchStr), "", true)
		clientOs, clientArch, err = remote.GetClientPlatformFromOsArchStr(ctx, osArchStr)
	} else if detectedOs != "" && detectedArch != "" {
		// Reuse the platform the connect flow already detected (tryEnableWsh's
		// single quick probe); no DetectRemotePlatform session is opened.
		conn.updateWshInstallState(WshInstallStatus_DetectingPlatform, fmt.Sprintf("Using previously detected remote platform: %s/%s", detectedOs, detectedArch), "", true)
		clientOs, clientArch = detectedOs, detectedArch
	} else {
		// Use DetectRemotePlatform instead of GetClientPlatform(MakeSSHShellClient),
		// because the latter routes every command through BuildShellCommand's
		// `sh -c` wrapper, which fails with "'sh' is not recognized" on Windows
		// OpenSSH remotes whose default shell is cmd.exe and that don't have
		// sh.exe on PATH. DetectRemotePlatform probes ver / uname / PowerShell
		// directly over ssh sessions, bypassing the wrapper.
		conn.updateWshInstallState(WshInstallStatus_DetectingPlatform, "Detecting remote platform", "", true)
		clientOs, clientArch, err = remote.DetectRemotePlatform(ctx, client)
	}
	if err != nil {
		conn.Infof(ctx, "ERROR detecting client platform: %v\n", err)
		conn.updateWshInstallState(WshInstallStatus_Failed, diagnoseWshInstallError(err), NoWshCode_InstallError, true)
		return fmt.Errorf("error detecting client platform: %w", err)
	}
	conn.Infof(ctx, "detected remote platform os:%s arch:%s\n", clientOs, clientArch)
	// POSIX upgrade / manual-retry path: osArchStr was empty so no gzip marker
	// rode along — probe the remote's gzip capability (one short SSH session) so
	// the upgrade also uploads the compressed stream.
	if clientOs != "windows" && !gzipSupported {
		gzipSupported = remote.ProbeGzipSupport(ctx, client)
		conn.Infof(ctx, "remote gzip support (probed): %v\n", gzipSupported)
	}
	conn.updateWshInstallState(WshInstallStatus_FindingBinary, fmt.Sprintf("Finding local wsh binary for %s/%s", clientOs, clientArch), "", true)
	if _, err := shellutil.GetRemoteWshBinaryPath(wavebase.WaveVersion, clientOs, clientArch); err != nil {
		conn.updateWshInstallState(WshInstallStatus_Failed, diagnoseWshInstallError(err), NoWshCode_InstallError, true)
		return err
	}
	conn.updateWshInstallState(WshInstallStatus_Uploading, "Uploading wsh binary to remote", "", true)
	// Dedicated upload deadline. See the first call site above for the
	// rationale; both paths share the same UploadMaxTimeout + 60s budget.
	uploadTimeout := remote.UploadMaxTimeout + 60*time.Second
	uploadCtx, uploadCancel := context.WithTimeout(ctx, uploadTimeout)
	defer uploadCancel()
	err = remote.CpWshToRemoteWithProgressOpts(uploadCtx, client, clientOs, clientArch, remote.WshUploadOpts{
		OnProgress: func(written, total int64) {
			conn.updateWshInstallState(WshInstallStatus_Uploading, fmt.Sprintf("Uploading wsh binary: %d/%d bytes", written, total), "", true)
		},
		GzipSupported: gzipSupported,
		RemoteWshPath: conn.getWshPath(),
	})
	if err != nil {
		conn.Infof(ctx, "ERROR copying wsh binary to remote: %v\n", err)
		conn.updateWshInstallState(WshInstallStatus_Failed, diagnoseWshInstallError(err), wshInstallErrorCode(err), true)
		return fmt.Errorf("error copying wsh binary to remote: %w", err)
	}
	conn.updateWshInstallState(WshInstallStatus_Verifying, "Verifying remote wsh version", "", true)
	conn.Infof(ctx, "successfully installed wsh\n")
	return nil
}

func (conn *SSHConn) GetClient() *ssh.Client {
	conn.lock.Lock()
	defer conn.lock.Unlock()
	return conn.Client
}

func (conn *SSHConn) GetMonitor() *ConnMonitor {
	conn.lock.Lock()
	defer conn.lock.Unlock()
	return conn.Monitor
}

func (conn *SSHConn) WaitForConnect(ctx context.Context) error {
	for {
		status := conn.DeriveConnStatus()
		if status.Status == Status_Connected {
			return nil
		}
		if status.Status == Status_Connecting {
			select {
			case <-ctx.Done():
				return fmt.Errorf("context timeout")
			case <-time.After(100 * time.Millisecond):
				continue
			}
		}
		if status.Status == Status_Init || status.Status == Status_Disconnected {
			return fmt.Errorf("disconnected")
		}
		if status.Status == Status_Error {
			return fmt.Errorf("error: %v", status.Error)
		}
		return fmt.Errorf("unknown status: %q", status.Status)
	}
}

// does not return an error since that error is stored inside of SSHConn
func (conn *SSHConn) Connect(ctx context.Context, connFlags *wconfig.ConnKeywords) error {
	conn.lifecycleLock.Lock()
	defer conn.lifecycleLock.Unlock()

	connectCtx, connectCancel := context.WithCancel(ctx)
	defer connectCancel()
	blocklogger.Infof(ctx, "\n")
	var connectAllowed bool
	conn.WithLock(func() {
		if conn.Status == Status_Connecting || conn.Status == Status_Connected {
			connectAllowed = false
		} else {
			conn.Status = Status_Connecting
			conn.Error = ""
			conn.WshError = ""
			conn.NoWshReason = ""
			conn.WshErrorCode = ""
			conn.WshInstallStatus = ""
			conn.WshInstallMsg = ""
			conn.connectCancel = connectCancel
			conn.connectCancelRequested = false
			connectAllowed = true
		}
	})
	if !connectAllowed {
		conn.Infof(ctx, "cannot connect to %q when status is %q\n", conn.GetName(), conn.GetStatus())
		return fmt.Errorf("cannot connect to %q when status is %q", conn.GetName(), conn.GetStatus())
	}
	conn.Infof(ctx, "trying to connect to %q...\n", conn.GetName())
	conn.FireConnChangeEvent()
	err := conn.connectInternal(connectCtx, connFlags)
	wasCanceled := false
	conn.WithLock(func() {
		wasCanceled = conn.connectCancelRequested
		conn.connectCancel = nil
		conn.connectCancelRequested = false
	})
	if wasCanceled {
		conn.Infof(ctx, "connection canceled by user\n")
		conn.WithLock(func() {
			conn.Status = Status_Disconnected
			conn.Error = ""
			conn.WshInstallStatus = ""
			conn.WshInstallMsg = ""
		})
		conn.closeInternal_withlifecyclelock()
		conn.FireConnChangeEvent()
		return context.Canceled
	}
	if err != nil {
		errorCode, subCode := remote.ClassifyConnError(err)
		isContextError := errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded)
		conn.Infof(ctx, "ERROR [%s] %v\n\n", errorCode, err)
		conn.WithLock(func() {
			conn.Status = Status_Error
			conn.Error = err.Error()
		})
		conn.closeInternal_withlifecyclelock()
		telemetry.GoUpdateActivityWrap(wshrpc.ActivityUpdate{
			Conn: map[string]int{"ssh:connecterror": 1},
		}, "ssh-connconnect")
		telemetry.GoRecordTEventWrap(&telemetrydata.TEvent{
			Event: "conn:connecterror",
			Props: telemetrydata.TEventProps{
				ConnType:         "ssh",
				ConnErrorCode:    errorCode,
				ConnSubErrorCode: subCode,
				ConnContextError: isContextError,
			},
		})
	} else {
		conn.Infof(ctx, "successfully connected (wsh:%v)\n\n", conn.WshEnabled.Load())
		conn.WithLock(func() {
			conn.Status = Status_Connected
			conn.LastConnectTime = time.Now().UnixMilli()
			conn.WshInstallStatus = ""
			conn.WshInstallMsg = ""
			if conn.ActiveConnNum == 0 {
				conn.ActiveConnNum = int(activeConnCounter.Add(1))
			}
		})
		telemetry.GoUpdateActivityWrap(wshrpc.ActivityUpdate{
			Conn: map[string]int{"ssh:connect": 1},
		}, "ssh-connconnect")
		telemetry.GoRecordTEventWrap(&telemetrydata.TEvent{
			Event: "conn:connect",
			Props: telemetrydata.TEventProps{
				ConnType: "ssh",
			},
		})
	}
	conn.FireConnChangeEvent()
	if err != nil {
		return err
	}

	// logic for saving connection and potential flags (we only save once a connection has been made successfully)
	// at the moment, identity files is the only saved flag
	var identityFiles []string
	existingConnection, ok := conn.getConnectionConfig()
	if ok {
		identityFiles = existingConnection.SshIdentityFile
	}
	if err != nil {
		// i do not consider this a critical failure
		log.Printf("config read error: unable to save connection %s: %v", conn.GetName(), err)
	}

	meta := make(map[string]any)
	if connFlags.SshIdentityFile != nil {
		for _, identityFile := range connFlags.SshIdentityFile {
			if utilfn.ContainsStr(identityFiles, identityFile) {
				continue
			}
			identityFiles = append(identityFiles, connFlags.SshIdentityFile...)
		}
		meta["ssh:identityfile"] = identityFiles
	}
	err = wconfig.SetConnectionsConfigValue(conn.GetName(), meta)
	if err != nil {
		// i do not consider this a critical failure
		log.Printf("config write error: unable to save connection %s: %v", conn.GetName(), err)
	}
	return nil
}

func (conn *SSHConn) WithLock(fn func()) {
	conn.lock.Lock()
	defer conn.lock.Unlock()
	fn()
}

func WithLockRtn[T any](conn *SSHConn, fn func() T) T {
	conn.lock.Lock()
	defer conn.lock.Unlock()
	return fn()
}

// returns (enable-wsh, ask-before-install)
func (conn *SSHConn) getConnWshSettings() (bool, bool) {
	config := wconfig.GetWatcher().GetFullConfig()
	enableWsh := config.Settings.ConnWshEnabled
	askBeforeInstall := wconfig.DefaultBoolPtr(config.Settings.ConnAskBeforeWshInstall, true)
	connSettings, ok := conn.getConnectionConfig()
	if ok {
		if connSettings.ConnWshEnabled != nil {
			enableWsh = *connSettings.ConnWshEnabled
		}
		// if the connection object exists, and conn:askbeforewshinstall is not set, the user must have allowed it
		// TODO: in v0.12+ this should be removed.  we'll explicitly write a "false" into the connection object on successful connection
		if connSettings.ConnAskBeforeWshInstall == nil {
			askBeforeInstall = false
		} else {
			askBeforeInstall = *connSettings.ConnAskBeforeWshInstall
		}
	}
	return enableWsh, askBeforeInstall
}

type WshCheckResult struct {
	WshEnabled    bool
	ClientVersion string
	NoWshReason   string
	NoWshCode     string
	WshError      error
}

func wshInstallErrorCode(err error) string {
	if errors.Is(err, remote.ErrWindowsAutoWshInstallRequiresManual) {
		return NoWshCode_ManualInstallRequired
	}
	return NoWshCode_InstallError
}

func diagnoseWshInstallError(err error) string {
	if err == nil {
		return ""
	}
	if errors.Is(err, remote.ErrWindowsAutoWshInstallRequiresManual) {
		return "Windows automatic wsh install is unavailable. Use Manual install wsh."
	}
	errStr := strings.ToLower(err.Error())
	if errors.Is(err, context.DeadlineExceeded) || strings.Contains(errStr, "deadline exceeded") || strings.Contains(errStr, "timeout") {
		return "Timed out while installing wsh. Use Manual install wsh if the network is slow."
	}
	if strings.Contains(errStr, "permission denied") {
		return "Permission denied while installing wsh. Check the remote user and ~/.snorkeling/bin permissions."
	}
	if strings.Contains(errStr, "cannot open local file") {
		return "Could not find the matching local wsh binary for this remote platform."
	}
	if strings.Contains(errStr, "final wsh binary missing") || strings.Contains(errStr, "installed wsh version check failed") {
		return "Remote wsh binary was not found after install. Check the install diagnostics for ~/.snorkeling/bin and ~/.snorkeling/tmp."
	}
	if strings.Contains(errStr, "no such file") || strings.Contains(errStr, "not found") {
		return "Remote temp file was missing or the upload was interrupted. Retry the install."
	}
	if strings.Contains(errStr, "size mismatch") {
		return "Uploaded wsh binary size did not match. Retry the install."
	}
	if strings.Contains(errStr, "unsupported") || strings.Contains(errStr, "bad cpu type") || strings.Contains(errStr, "exec format") {
		return "The remote platform or CPU architecture is not supported by the selected wsh binary."
	}
	return err.Error()
}

func isStreamlocalForwardDenied(err error) bool {
	if err == nil {
		return false
	}
	errStr := strings.ToLower(err.Error())
	return strings.Contains(errStr, "streamlocal-forward@openssh.com") && strings.Contains(errStr, "denied")
}

// returns (wsh-enabled, clientVersion, text-reason, wshError)
func (conn *SSHConn) tryEnableWsh(ctx context.Context, clientDisplayName string) WshCheckResult {
	conn.Infof(ctx, "running tryEnableWsh...\n")
	conn.updateWshInstallState(WshInstallStatus_Checking, "Checking remote wsh", "", true)
	enableWsh, askBeforeInstall := conn.getConnWshSettings()
	conn.Infof(ctx, "wsh settings enable:%v ask:%v\n", enableWsh, askBeforeInstall)
	if !enableWsh {
		conn.clearWshInstallState()
		return WshCheckResult{NoWshReason: "conn:wshenabled set to false", NoWshCode: NoWshCode_Disabled}
	}
	if askBeforeInstall {
		allowInstall, err := conn.getPermissionToInstallWsh(ctx, clientDisplayName)
		if err != nil {
			log.Printf("error getting permission to install wsh: %v\n", err)
			return WshCheckResult{NoWshReason: "error getting user permission to install", NoWshCode: NoWshCode_PermissionError, WshError: err}
		}
		if !allowInstall {
			return WshCheckResult{NoWshReason: "user selected not to install wsh extensions", NoWshCode: NoWshCode_UserDeclined}
		}
	}
	connServerMode := ConnServerMode_DomainSocketRouter
	var isWindowsRemote bool
	var windowsDetectDiag string
	var detectedOs, detectedArch string
	client := conn.GetClient()
	if client != nil {
		// One quick probe supplies the router-mode decision AND the platform
		// passthrough consumed by installWshWithPlatform below (a Linux/macOS
		// remote returns here without the two doomed `ver`/`cmd /c ver` sessions,
		// and the install path never re-detects).
		isWindowsRemote, detectedOs, detectedArch, windowsDetectDiag = detectRemotePlatformQuick(ctx, client)
		conn.Infof(ctx, "windows remote detect before router setup: isWindows=%v os=%s arch=%s diag=%s\n", isWindowsRemote, detectedOs, detectedArch, windowsDetectDiag)
		if isWindowsRemote {
			conn.Infof(ctx, "using stdio connserver router for windows remote\n")
			connServerMode = ConnServerMode_StdioRouter
		}
	}
	if connServerMode == ConnServerMode_DomainSocketRouter {
		err := conn.OpenDomainSocketListener(ctx)
		if err != nil {
			conn.Infof(ctx, "ERROR opening domain socket listener: %v\n", err)
			if !isStreamlocalForwardDenied(err) {
				err = fmt.Errorf("error opening domain socket listener: %w", err)
				conn.updateWshInstallState(WshInstallStatus_Failed, diagnoseWshInstallError(err), NoWshCode_DomainSocketError, true)
				return WshCheckResult{NoWshReason: "error opening domain socket", NoWshCode: NoWshCode_DomainSocketError, WshError: err}
			}
			conn.Infof(ctx, "falling back to stdio connserver router\n")
			connServerMode = ConnServerMode_StdioRouter
		}
	}
	// The platform probe above is the ONLY one in the connect flow; pass the result
	// through so startConnServerWithPlatform doesn't re-detect (3 serial SSH
	// sessions used to run for the same information).
	needsInstall, clientVersion, osArchStr, err := conn.startConnServerWithPlatform(ctx, false, connServerMode, isWindowsRemote, windowsDetectDiag)
	if err != nil {
		conn.Infof(ctx, "ERROR starting conn server: %v\n", err)
		err = fmt.Errorf("error starting conn server: %w", err)
		conn.updateWshInstallState(WshInstallStatus_Failed, diagnoseWshInstallError(err), NoWshCode_ConnServerStartError, true)
		return WshCheckResult{NoWshReason: "error starting connserver", NoWshCode: NoWshCode_ConnServerStartError, WshError: err}
	}
	if needsInstall {
		conn.Infof(ctx, "connserver needs to be (re)installed\n")
		err = conn.installWshWithPlatform(ctx, osArchStr, detectedOs, detectedArch)
		if err != nil {
			conn.Infof(ctx, "ERROR installing wsh: %v\n", err)
			err = fmt.Errorf("error installing wsh: %w", err)
			errorCode := wshInstallErrorCode(err)
			conn.updateWshInstallState(WshInstallStatus_Failed, diagnoseWshInstallError(err), errorCode, true)
			return WshCheckResult{NoWshReason: "error installing wsh/connserver", NoWshCode: errorCode, WshError: err}
		}
		conn.updateWshInstallState(WshInstallStatus_RestartingServer, "Restarting remote connserver", "", true)
		needsInstall, clientVersion, _, err = conn.startConnServerWithPlatform(ctx, true, connServerMode, isWindowsRemote, windowsDetectDiag)
		if err != nil {
			conn.Infof(ctx, "ERROR starting conn server (after install): %v\n", err)
			err = fmt.Errorf("error starting conn server (after install): %w", err)
			conn.updateWshInstallState(WshInstallStatus_Failed, diagnoseWshInstallError(err), NoWshCode_PostInstallStartError, true)
			return WshCheckResult{NoWshReason: "error starting connserver", NoWshCode: NoWshCode_PostInstallStartError, WshError: err}
		}
		if needsInstall {
			conn.Infof(ctx, "conn server not installed correctly (after install)\n")
			err = fmt.Errorf("conn server not installed correctly (after install)")
			conn.updateWshInstallState(WshInstallStatus_Failed, diagnoseWshInstallError(err), NoWshCode_InstallVerifyError, true)
			return WshCheckResult{NoWshReason: "connserver not installed properly", NoWshCode: NoWshCode_InstallVerifyError, WshError: err}
		}
		conn.updateWshInstallState(WshInstallStatus_Complete, "wsh installed and connserver started", "", true)
		conn.cleanupRemoteWshTempAsync(isWindowsRemote)
		return WshCheckResult{WshEnabled: true, ClientVersion: clientVersion}
	} else {
		conn.clearWshInstallState()
		conn.cleanupRemoteWshTempAsync(isWindowsRemote)
		return WshCheckResult{WshEnabled: true, ClientVersion: clientVersion}
	}
}

// cleanupRemoteWshTempAsync sweeps stale upload temp residue in the background
// once the connserver is up. It used to run synchronously on the pre-upload hot
// path (one extra serial SSH session — on Windows remotes a full PowerShell cold
// start — before every install). Best-effort: failures are logged and dropped.
func (conn *SSHConn) cleanupRemoteWshTempAsync(isWindowsRemote bool) {
	client := conn.GetClient()
	if client == nil {
		return
	}
	clientOs := "posix"
	if isWindowsRemote {
		clientOs = "windows"
	}
	go func() {
		defer func() {
			panichandler.PanicHandler("conncontroller:cleanupRemoteWshTemp", recover())
		}()
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		if err := remote.CleanupRemoteWshTemp(cleanupCtx, client, clientOs); err != nil {
			conn.Debugf(cleanupCtx, "[conndebug] background cleanupRemoteWshTemp failed: %v\n", err)
		}
	}()
}

func (conn *SSHConn) getConnectionConfig() (wconfig.ConnKeywords, bool) {
	config := wconfig.GetWatcher().GetFullConfig()
	connSettings, ok := config.Connections[conn.GetName()]
	if !ok {
		return wconfig.ConnKeywords{}, false
	}
	return connSettings, true
}

func (conn *SSHConn) persistWshInstalled(ctx context.Context, result WshCheckResult) {
	conn.WshEnabled.Store(result.WshEnabled)
	conn.SetWshError(result.WshError)
	conn.WithLock(func() {
		conn.NoWshReason = result.NoWshReason
		conn.WshErrorCode = result.NoWshCode
		conn.WshVersion = result.ClientVersion
		if result.WshEnabled && conn.WshInstallStatus != WshInstallStatus_Complete {
			conn.WshInstallStatus = ""
			conn.WshInstallMsg = ""
		}
	})
	connConfig, ok := conn.getConnectionConfig()
	if ok && connConfig.ConnWshEnabled != nil {
		return
	}
	meta := make(map[string]any)
	meta["conn:wshenabled"] = result.WshEnabled
	err := wconfig.SetConnectionsConfigValue(conn.GetName(), meta)
	if err != nil {
		conn.Infof(ctx, "WARN could not write conn:wshenabled=%v to connections.json: %v\n", result.WshEnabled, err)
		log.Printf("warning: error writing to connections file: %v", err)
	}
	// doesn't return an error since none of this is required for connection to work
}

// returns (connect-error)
func (conn *SSHConn) connectInternal(ctx context.Context, connFlags *wconfig.ConnKeywords) error {
	conn.Infof(ctx, "connectInternal %s\n", conn.GetName())
	client, _, err := remote.ConnectToClient(ctx, conn.Opts, nil, 0, connFlags)
	if err != nil {
		conn.Infof(ctx, "ERROR ConnectToClient: %s\n", remote.SimpleMessageFromPossibleConnectionError(err))
		log.Printf("error: failed to connect to client %s: %s\n", conn.GetName(), err)
		return err
	}
	conn.WithLock(func() {
		if conn.Monitor != nil {
			conn.Monitor.Close()
			conn.Monitor = nil
		}
		conn.Client = client
		conn.ConnHealthStatus = ConnHealthStatus_Good
		conn.Monitor = MakeConnMonitor(conn, client)
	})
	go func() {
		defer func() {
			panichandler.PanicHandler("conncontroller:waitForDisconnect", recover())
		}()
		conn.waitForDisconnect()
	}()
	fmtAddr := knownhosts.Normalize(fmt.Sprintf("%s@%s", client.User(), client.RemoteAddr().String()))
	conn.Infof(ctx, "normalized knownhosts address: %s\n", fmtAddr)
	clientDisplayName := fmt.Sprintf("%s (%s)", conn.GetName(), fmtAddr)
	wshResult := conn.tryEnableWsh(ctx, clientDisplayName)
	if !wshResult.WshEnabled {
		if wshResult.WshError != nil {
			conn.Infof(ctx, "ERROR enabling wsh: %v\n", wshResult.WshError)
			conn.Infof(ctx, "will connect with wsh disabled\n")
		} else {
			conn.Infof(ctx, "wsh not enabled: %s\n", wshResult.NoWshReason)
		}
		telemetry.GoRecordTEventWrap(&telemetrydata.TEvent{
			Event: "conn:nowsh",
			Props: telemetrydata.TEventProps{
				ConnType:         "ssh",
				ConnWshErrorCode: wshResult.NoWshCode,
			},
		})
	}
	conn.persistWshInstalled(ctx, wshResult)
	return nil
}

func (conn *SSHConn) waitForDisconnect() {
	defer conn.FireConnChangeEvent()
	client := conn.GetClient()
	if client == nil {
		return
	}
	err := client.Wait()
	if err != nil {
		log.Printf("[conn:%s] client.Wait() returned error: %v", conn.GetName(), err)
	} else {
		log.Printf("[conn:%s] client.Wait() completed (clean disconnect)", conn.GetName())
	}
	conn.lifecycleLock.Lock()
	defer conn.lifecycleLock.Unlock()
	conn.WithLock(func() {
		// disconnects happen for a variety of reasons (like network, etc. and are typically transient)
		// so we just set the status to "disconnected" here (not error)
		// don't overwrite any existing error (or error status)
		if err != nil && conn.Error == "" {
			conn.Error = err.Error()
		}
		if conn.Status != Status_Error {
			conn.Status = Status_Disconnected
		}
	})
	conn.closeInternal_withlifecyclelock()
}

func (conn *SSHConn) SetWshError(err error) {
	conn.WithLock(func() {
		if err == nil {
			conn.WshError = ""
		} else {
			conn.WshError = err.Error()
		}
	})
}

func (conn *SSHConn) ClearWshError() {
	conn.WithLock(func() {
		conn.WshError = ""
	})
}

func (conn *SSHConn) SetConnHealthStatus(client *ssh.Client, status string) {
	changed := false
	conn.WithLock(func() {
		if conn.Client != client {
			return
		}
		if conn.ConnHealthStatus != status {
			conn.ConnHealthStatus = status
			changed = true
		}
	})
	if changed {
		conn.FireConnChangeEvent()
	}
}

func (conn *SSHConn) GetConnHealthStatus() string {
	var status string
	conn.WithLock(func() {
		status = conn.ConnHealthStatus
	})
	return status
}

func getConnInternal(opts *remote.SSHOpts, createIfNotExists bool) *SSHConn {
	globalLock.Lock()
	defer globalLock.Unlock()
	rtn := clientControllerMap[*opts]
	if rtn == nil && createIfNotExists {
		rtn = &SSHConn{
			lock:             &sync.Mutex{},
			lifecycleLock:    &sync.Mutex{},
			Status:           Status_Init,
			ConnHealthStatus: ConnHealthStatus_Good,
			WshEnabled:       &atomic.Bool{},
			Opts:             opts,
		}
		clientControllerMap[*opts] = rtn
	}
	return rtn
}

// does NOT connect, does not return nil
func GetConn(opts *remote.SSHOpts) *SSHConn {
	conn := getConnInternal(opts, true)
	return conn
}

// does NOT connect, can return nil
func MaybeGetConn(opts *remote.SSHOpts) *SSHConn {
	conn := getConnInternal(opts, false)
	return conn
}

func IsConnected(connName string) (bool, error) {
	if IsLocalConnName(connName) {
		return true, nil
	}
	connOpts, err := remote.ParseOpts(connName)
	if err != nil {
		return false, fmt.Errorf("error parsing connection name: %w", err)
	}
	conn := getConnInternal(connOpts, false)
	if conn == nil {
		return false, nil
	}
	return conn.GetStatus() == Status_Connected, nil
}

// Convenience function for ensuring a connection is established
func EnsureConnection(ctx context.Context, connName string) error {
	if IsLocalConnName(connName) {
		return nil
	}
	connOpts, err := remote.ParseOpts(connName)
	if err != nil {
		return fmt.Errorf("error parsing connection name: %w", err)
	}
	conn := GetConn(connOpts)
	if conn == nil {
		return fmt.Errorf("connection not found: %s", connName)
	}
	connStatus := conn.DeriveConnStatus()
	switch connStatus.Status {
	case Status_Connected:
		return nil
	case Status_Connecting:
		return conn.WaitForConnect(ctx)
	case Status_Init, Status_Disconnected:
		return conn.Connect(ctx, &wconfig.ConnKeywords{})
	case Status_Error:
		return fmt.Errorf("connection error: %s", connStatus.Error)
	default:
		return fmt.Errorf("unknown connection status %q", connStatus.Status)
	}
}

func DisconnectClient(opts *remote.SSHOpts) error {
	conn := getConnInternal(opts, false)
	if conn == nil {
		return fmt.Errorf("client %q not found", opts.String())
	}
	err := conn.Close()
	return err
}

func resolveSshConfigPatterns(configFiles []string) ([]string, error) {
	// using two separate containers to track order and have O(1) lookups
	// since go does not have an ordered map primitive
	var discoveredPatterns []string
	alreadyUsed := make(map[string]bool)
	alreadyUsed[""] = true // this excludes the empty string from potential alias
	var openedFiles []fs.File

	defer func() {
		for _, openedFile := range openedFiles {
			openedFile.Close()
		}
	}()

	var errs []error
	for _, configFile := range configFiles {
		fd, openErr := os.Open(configFile)
		openedFiles = append(openedFiles, fd)
		if fd == nil {
			errs = append(errs, openErr)
			continue
		}

		cfg, _ := ssh_config.Decode(fd, true)
		for _, host := range cfg.Hosts {
			// for each host, find the first good alias
			for _, hostPattern := range host.Patterns {
				hostPatternStr := hostPattern.String()
				if hostPatternStr == "" || strings.Contains(hostPatternStr, "*") || strings.Contains(hostPatternStr, "?") || strings.Contains(hostPatternStr, "!") {
					continue
				}
				normalized := remote.NormalizeConfigPattern(hostPatternStr)
				if !alreadyUsed[normalized] {
					discoveredPatterns = append(discoveredPatterns, normalized)
					alreadyUsed[normalized] = true
					break
				}
			}
		}
	}
	if len(errs) == len(configFiles) {
		errs = append([]error{fmt.Errorf("no ssh config files could be opened: ")}, errs...)
		return nil, errors.Join(errs...)
	}
	if len(discoveredPatterns) == 0 {
		return nil, fmt.Errorf("no compatible hostnames found in ssh config files")
	}

	return discoveredPatterns, nil
}

func GetConnectionsList() ([]string, error) {
	existing := GetAllConnStatus()
	var currentlyRunning []string
	var hasConnected []string

	// populate all lists
	for _, stat := range existing {
		if stat.Connected {
			currentlyRunning = append(currentlyRunning, stat.Connection)
		}

		if stat.HasConnected {
			hasConnected = append(hasConnected, stat.Connection)
		}
	}

	fromInternal := GetConnectionsFromInternalConfig()

	fromConfig, err := GetConnectionsFromConfig()
	if err != nil {
		// this is not a fatal error. do not return
		log.Printf("warning: no connections from ssh config found: %v", err)
	}

	// sort into one final list and remove duplicates
	alreadyUsed := make(map[string]struct{})
	var connList []string

	for _, subList := range [][]string{currentlyRunning, hasConnected, fromInternal, fromConfig} {
		for _, pattern := range subList {
			if _, used := alreadyUsed[pattern]; !used {
				connList = append(connList, pattern)
				alreadyUsed[pattern] = struct{}{}
			}
		}
	}

	return connList, nil
}

func GetConnectionsFromInternalConfig() []string {
	var internalNames []string
	config := wconfig.GetWatcher().GetFullConfig()
	for internalName := range config.Connections {
		if strings.HasPrefix(internalName, "wsl://") {
			// don't add wsl conns to this list
			continue
		}
		internalNames = append(internalNames, internalName)
	}
	return internalNames
}

func GetConnectionsFromConfig() ([]string, error) {
	home := wavebase.GetHomeDir()
	localConfig := filepath.Join(home, ".ssh", "config")
	systemConfig := filepath.Join("/etc", "ssh", "config")
	sshConfigFiles := []string{localConfig, systemConfig}
	remote.WaveSshConfigUserSettings().ReloadConfigs()

	return resolveSshConfigPatterns(sshConfigFiles)
}

// GetConnectionsDetail returns the Connect-to list with provenance for each name.
//
// It deliberately does not replace GetConnectionsList: that one has several callers and changing
// its return shape would silently break them. Both read the same four sources, so they can only
// disagree if someone edits one and not the other — hence one helper builds the merge.
// mergeConnectionSources builds name -> sources, keeping every source a name belongs to.
//
// Precedence inside each slice is settings > sshconfig > history because that is the order the UI
// should highlight: an explicit settings entry beats an ssh-config entry (settings can override
// ssh-config parameters), and history is the weakest signal since it carries no configuration.
func mergeConnectionSources(settingsNames, sshConfigNames, historyNames []string) map[string][]wshrpc.ConnectionSource {
	sources := make(map[string][]wshrpc.ConnectionSource)
	add := func(names []string, source wshrpc.ConnectionSource) {
		for _, name := range names {
			if name == "" {
				continue
			}
			already := false
			for _, existing := range sources[name] {
				if existing == source {
					already = true
					break
				}
			}
			if !already {
				sources[name] = append(sources[name], source)
			}
		}
	}
	add(settingsNames, wshrpc.ConnSourceSettings)
	add(sshConfigNames, wshrpc.ConnSourceSshConfig)
	// History is added only for names no configured source claimed. A name that is both
	// configured and previously connected does not need the history badge: the settings/ssh-config
	// badge already tells the user it is configured, and "also connected once" is noise. History
	// carries information only when it is the ONLY reason the row exists — i.e. it is deletable
	// config-wise, which is exactly what the user needs to know before removing it.
	var historyOnly []string
	for _, name := range historyNames {
		if len(sources[name]) == 0 {
			historyOnly = append(historyOnly, name)
		}
	}
	add(historyOnly, wshrpc.ConnSourceHistory)
	return sources
}

// mergeConnectionOrder returns the display order: settings entries in their own order, then
// sshconfig-only names, then history-only names. Deterministic so the list does not jump around
// between refreshes.
func mergeConnectionOrder(settingsNames, sshConfigNames, historyNames []string) []string {
	seen := make(map[string]bool, len(settingsNames)+len(sshConfigNames)+len(historyNames))
	order := make([]string, 0, len(seen))
	for _, list := range [][]string{settingsNames, sshConfigNames, historyNames} {
		for _, name := range list {
			if name == "" || seen[name] {
				continue
			}
			seen[name] = true
			order = append(order, name)
		}
	}
	return order
}

func GetConnectionsDetail() ([]wshrpc.ConnectionDetailItem, error) {
	existing := GetAllConnStatus()
	connected := make(map[string]bool, len(existing))
	hasConnected := make(map[string]bool, len(existing))
	var historyNames []string
	for _, stat := range existing {
		if stat.Connected {
			connected[stat.Connection] = true
		}
		if stat.HasConnected {
			hasConnected[stat.Connection] = true
			historyNames = append(historyNames, stat.Connection)
		}
	}
	sort.Strings(historyNames)

	fromInternal := GetConnectionsFromInternalConfig()
	fromConfig, err := GetConnectionsFromConfig()
	if err != nil {
		// Matches GetConnectionsList: a missing ssh config is not fatal.
		log.Printf("warning: no connections from ssh config found: %v", err)
	}

	sources := mergeConnectionSources(fromInternal, fromConfig, historyNames)
	order := mergeConnectionOrder(fromInternal, fromConfig, historyNames)

	items := make([]wshrpc.ConnectionDetailItem, 0, len(order))
	for _, name := range order {
		items = append(items, wshrpc.ConnectionDetailItem{
			Name:         name,
			Sources:      sources[name],
			Connected:    connected[name],
			HasConnected: hasConnected[name],
		})
	}
	return items, nil
}
