// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wavebase

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
)

// set by main-server.go
var WaveVersion = "0.0.0"
var BuildTime = "0"

const (
	WaveConfigHomeEnvVar           = "WAVETERM_CONFIG_HOME"
	WaveDataHomeEnvVar             = "WAVETERM_DATA_HOME"
	WaveSnorkelingHomeEnvVar       = "WAVETERM_SNORKELING_HOME"
	WaveAppPathVarName             = "WAVETERM_APP_PATH"
	WaveAppResourcesPathVarName    = "WAVETERM_RESOURCES_PATH"
	WaveAppElectronExecPathVarName = "WAVETERM_ELECTRONEXECPATH"
	WaveDevVarName                 = "WAVETERM_DEV"
	WaveDevViteVarName             = "WAVETERM_DEV_VITE"
	WaveWshForceUpdateVarName      = "WAVETERM_WSHFORCEUPDATE"
	WaveNoConfirmQuitVarName       = "WAVETERM_NOCONFIRMQUIT"
	WavePsLogVarName               = "WAVETERM_PSLOG" // pslog pubsub-chain trace switch; "1"/"true" to enable; default off

	WaveJwtTokenVarName  = "WAVETERM_JWT"
	WaveSwapTokenVarName = "WAVETERM_SWAPTOKEN"
)

const (
	BlockFile_Term  = "term"            // used for main pty output
	BlockFile_Cache = "cache:term:full" // for cached block
	BlockFile_VDom  = "vdom"            // used for alt html layout
	BlockFile_Env   = "env"
)

const NeedJwtConst = "NEED-JWT"

// WshRemoteProtocolVersion is the protocol version of the remote wsh surface
// (connserver / wshremote / wshfs RPC contract and remote behavior). It is
// INDEPENDENT of the app build version: bump it ONLY on a breaking remote
// protocol change. Without it, every app release bumps wavebase.WaveVersion and
// forces a full wsh re-upload to every configured remote even when the remote
// protocol did not change at all.
const WshRemoteProtocolVersion = "1"

// MinCompatibleWshRemoteProtocolVersion is the oldest remote wsh protocol this
// client accepts without reinstalling the remote wsh. A remote reporting
// `wsh version --proto` >= this is considered up to date regardless of its
// build number. Setting WAVETERM_WSHFORCEUPDATE still forces a reinstall.
const MinCompatibleWshRemoteProtocolVersion = "1"

var ConfigHome_VarCache string          // caches WAVETERM_CONFIG_HOME
var DataHome_VarCache string            // caches WAVETERM_DATA_HOME
var AppPath_VarCache string             // caches WAVETERM_APP_PATH
var AppResourcesPath_VarCache string    // caches WAVETERM_RESOURCES_PATH
var AppElectronExecPath_VarCache string // caches WAVETERM_ELECTRONEXECPATH
var Dev_VarCache string                 // caches WAVETERM_DEV

const WaveLockFile = "wave.lock"
const DomainSocketBaseName = "wave.sock"
const RemoteDomainSocketBaseName = "wave-remote.sock"
const WaveDBDir = "db"
const ConfigDir = "config"
const RemoteWaveHomeDirName = ".snorkeling"
const RemoteWshBinDirName = "bin"
const RemoteFullWshBinPath = "~/.snorkeling/bin/wsh"
const RemoteFullDomainSocketPath = "~/.snorkeling/snorkeling-remote.sock"

const AppPathBinDir = "bin"

var baseLock = &sync.Mutex{}
var ensureDirCache = map[string]bool{}

var waveCachesDirOnce = &sync.Once{}
var waveCachesDir string

var SupportedWshBinaries = map[string]bool{
	"darwin-x64":    true,
	"darwin-arm64":  true,
	"linux-x64":     true,
	"linux-arm64":   true,
	"windows-x64":   true,
	"windows-arm64": true,
}

func normalizeWindowsDrivePath(pathStr string) string {
	if runtime.GOOS != "windows" || len(pathStr) < 2 || pathStr[1] != ':' {
		return pathStr
	}
	if len(pathStr) == 2 {
		return pathStr + `\`
	}
	if pathStr[2] != '\\' && pathStr[2] != '/' {
		return pathStr[:2] + `\` + pathStr[2:]
	}
	return pathStr
}

type FDLock interface {
	Close() error
}

func CacheAndRemoveEnvVars() error {
	ConfigHome_VarCache = os.Getenv(WaveConfigHomeEnvVar)
	if ConfigHome_VarCache == "" {
		return fmt.Errorf(WaveConfigHomeEnvVar + " not set")
	}
	os.Unsetenv(WaveConfigHomeEnvVar)
	DataHome_VarCache = os.Getenv(WaveDataHomeEnvVar)
	if DataHome_VarCache == "" {
		return fmt.Errorf("%s not set", WaveDataHomeEnvVar)
	}
	os.Unsetenv(WaveDataHomeEnvVar)
	AppPath_VarCache = os.Getenv(WaveAppPathVarName)
	os.Unsetenv(WaveAppPathVarName)
	AppResourcesPath_VarCache = os.Getenv(WaveAppResourcesPathVarName)
	os.Unsetenv(WaveAppResourcesPathVarName)
	AppElectronExecPath_VarCache = os.Getenv(WaveAppElectronExecPathVarName)
	os.Unsetenv(WaveAppElectronExecPathVarName)
	Dev_VarCache = os.Getenv(WaveDevVarName)
	os.Unsetenv(WaveDevVarName)
	os.Unsetenv(WaveDevViteVarName)
	os.Unsetenv(WaveNoConfirmQuitVarName)
	return nil
}

func IsDevMode() bool {
	return Dev_VarCache != ""
}

func GetWaveAppPath() string {
	return AppPath_VarCache
}

func GetWaveAppResourcesPath() string {
	return AppResourcesPath_VarCache
}

func GetWaveDataDir() string {
	return DataHome_VarCache
}

func GetWaveConfigDir() string {
	return ConfigHome_VarCache
}

// EnsureConfigHomeSet fills ConfigHome_VarCache for processes the app did not
// spawn with WAVETERM_CONFIG_HOME: a plain-shell `wsh`, and `wsh` run from an
// app terminal block (terminal blocks inherit the Electron main-process env,
// which does NOT carry WAVETERM_CONFIG_HOME — only the wavesrv child gets it).
//
// Without it GetWaveConfigDir() returns "", every
// wconfig.ReadWaveHomeConfigFile / SetBaseConfigValue call fails with
// "os: DirFS with empty root", and callers silently fall back to hardcoded
// defaults (that is the hero-root bug: settings.json hero:rootdir was never
// readable from a standalone wsh).
//
// The chain mirrors the Electron side (emain/emain-platform.ts
// getWaveConfigDir): WAVETERM_CONFIG_HOME > legacy ~/.snorkeling/config (only
// when that home holds wave.lock) > XDG_CONFIG_HOME/snorkeling >
// ~/.config/snorkeling. Dev builds resolve to ~/.config/snorkeling-dev on the
// Electron side; a standalone wsh cannot tell prod from dev, so it uses the
// prod name — dev runs that need isolation already export
// WAVETERM_CONFIG_HOME (scripts/start-light.ps1 does).
//
// A no-op when the app already cached the dir, so server and in-app agent
// paths are unaffected.
func EnsureConfigHomeSet() string {
	if ConfigHome_VarCache != "" {
		return ConfigHome_VarCache
	}
	homeDir := GetHomeDir()
	legacyHome := false
	if _, err := os.Stat(filepath.Join(homeDir, RemoteWaveHomeDirName, WaveLockFile)); err == nil {
		legacyHome = true
	}
	ConfigHome_VarCache = resolveConfigDir(homeDir,
		os.Getenv(WaveConfigHomeEnvVar), os.Getenv("XDG_CONFIG_HOME"), legacyHome)
	return ConfigHome_VarCache
}

// resolveConfigDir is the pure core of EnsureConfigHomeSet (kept separate so
// the precedence chain is unit-testable without mutating the environment).
// legacyHome means <home>/.snorkeling exists and contains wave.lock, which is
// how the Electron side detects the pre-XDG layout.
func resolveConfigDir(homeDir, envConfigHome, xdgConfigHome string, legacyHome bool) string {
	if env := strings.TrimSpace(envConfigHome); env != "" {
		return env
	}
	if legacyHome {
		return filepath.Join(homeDir, RemoteWaveHomeDirName, "config")
	}
	if xdg := strings.TrimSpace(xdgConfigHome); xdg != "" {
		return filepath.Join(xdg, "snorkeling")
	}
	return filepath.Join(homeDir, ".config", "snorkeling")
}

func GetWaveAppBinPath() string {
	return filepath.Join(GetWaveAppPath(), AppPathBinDir)
}

func GetWaveAppElectronExecPath() string {
	return AppElectronExecPath_VarCache
}

func GetHomeDir() string {
	homeVar, err := os.UserHomeDir()
	if err != nil {
		return "/"
	}
	return homeVar
}

// SnorkelingHome returns the snorkeling home directory (default
// ~/.snorkeling), the root for agent-runs, scheduledtask-runs, heroes and the
// agent-data fallback branches. It is overridable via WAVETERM_SNORKELING_HOME
// so the data-directory migration feature (settings "app:datadir", injected by
// the Electron main process before wavesrv launches) can relocate all of
// them in one shot. Unlike the *_VarCache vars this is resolved per call so a
// standalone `wsh` (which inherits the app env through terminal blocks) sees
// the same root as wavesrv.
func SnorkelingHome() string {
	if envHome := strings.TrimSpace(os.Getenv(WaveSnorkelingHomeEnvVar)); envHome != "" {
		return filepath.Clean(envHome)
	}
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return filepath.Join(os.TempDir(), "snorkeling-home")
	}
	return filepath.Join(home, RemoteWaveHomeDirName)
}

func ExpandHomeDir(pathStr string) (string, error) {
	pathStr = normalizeWindowsDrivePath(pathStr)
	if pathStr != "~" && !strings.HasPrefix(pathStr, "~/") && (!strings.HasPrefix(pathStr, `~\`) || runtime.GOOS != "windows") {
		return filepath.Clean(pathStr), nil
	}
	homeDir := GetHomeDir()
	if pathStr == "~" {
		return homeDir, nil
	}
	expandedPath := filepath.Clean(filepath.Join(homeDir, pathStr[2:]))
	absPath, err := filepath.Abs(filepath.Join(homeDir, expandedPath))
	if err != nil || !strings.HasPrefix(absPath, homeDir) {
		return "", fmt.Errorf("potential path traversal detected for path %s", pathStr)
	}
	return expandedPath, nil
}

func ExpandHomeDirSafe(pathStr string) string {
	path, _ := ExpandHomeDir(pathStr)
	return path
}

func ReplaceHomeDir(pathStr string) string {
	homeDir := GetHomeDir()
	if pathStr == homeDir {
		return "~"
	}
	if strings.HasPrefix(pathStr, homeDir+"/") {
		return "~" + pathStr[len(homeDir):]
	}
	return pathStr
}

func GetDomainSocketName() string {
	return filepath.Join(GetWaveDataDir(), DomainSocketBaseName)
}

var mainRpcSocketName string

func SetMainRpcSocketName(sockName string) {
	baseLock.Lock()
	defer baseLock.Unlock()
	mainRpcSocketName = strings.TrimSpace(sockName)
}

func GetMainRpcSocketName() string {
	baseLock.Lock()
	defer baseLock.Unlock()
	if mainRpcSocketName != "" {
		return mainRpcSocketName
	}
	return GetDomainSocketName()
}

// returns a Unix-style path for the remote socket (using fmt.Sprintf instead of filepath.Join
// because this path is for a remote Unix system, not the local OS which might be Windows)
func GetPersistentRemoteSockName(clientId string) string {
	return fmt.Sprintf("~/.snorkeling/client/%s/snorkeling.sock", clientId)
}

func EnsureWaveDataDir() error {
	return CacheEnsureDir(GetWaveDataDir(), "wavehome", 0700, "wave home directory")
}

func EnsureWaveDBDir() error {
	return CacheEnsureDir(filepath.Join(GetWaveDataDir(), WaveDBDir), "wavedb", 0700, "wave db directory")
}

func EnsureWaveConfigDir() error {
	return CacheEnsureDir(GetWaveConfigDir(), "waveconfig", 0700, "wave config directory")
}

func EnsureWavePresetsDir() error {
	return CacheEnsureDir(filepath.Join(GetWaveConfigDir(), "presets"), "wavepresets", 0700, "wave presets directory")
}

func resolveWaveCachesDir() string {
	var cacheDir string
	appBundle := "snorkeling"
	if IsDevMode() {
		appBundle = "snorkeling-dev"
	}

	switch runtime.GOOS {
	case "darwin":
		homeDir := GetHomeDir()
		cacheDir = filepath.Join(homeDir, "Library", "Caches", appBundle)
	case "linux":
		xdgCache := os.Getenv("XDG_CACHE_HOME")
		if xdgCache != "" {
			cacheDir = filepath.Join(xdgCache, appBundle)
		} else {
			homeDir := GetHomeDir()
			cacheDir = filepath.Join(homeDir, ".cache", appBundle)
		}
	case "windows":
		localAppData := os.Getenv("LOCALAPPDATA")
		if localAppData != "" {
			cacheDir = filepath.Join(localAppData, appBundle, "Cache")
		}
	}

	if cacheDir == "" {
		tmpDir := os.TempDir()
		cacheDir = filepath.Join(tmpDir, appBundle)
	}

	return cacheDir
}

func GetWaveCachesDir() string {
	waveCachesDirOnce.Do(func() {
		waveCachesDir = resolveWaveCachesDir()
	})
	return waveCachesDir
}

func EnsureWaveCachesDir() error {
	return CacheEnsureDir(GetWaveCachesDir(), "wavecaches", 0700, "wave caches directory")
}

func CacheEnsureDir(dirName string, cacheKey string, perm os.FileMode, dirDesc string) error {
	baseLock.Lock()
	ok := ensureDirCache[cacheKey]
	baseLock.Unlock()
	if ok {
		return nil
	}
	err := TryMkdirs(dirName, perm, dirDesc)
	if err != nil {
		return err
	}
	baseLock.Lock()
	ensureDirCache[cacheKey] = true
	baseLock.Unlock()
	return nil
}

func TryMkdirs(dirName string, perm os.FileMode, dirDesc string) error {
	info, err := os.Stat(dirName)
	if errors.Is(err, fs.ErrNotExist) {
		err = os.MkdirAll(dirName, perm)
		if err != nil {
			return fmt.Errorf("cannot make %s %q: %w", dirDesc, dirName, err)
		}
		info, err = os.Stat(dirName)
	}
	if err != nil {
		return fmt.Errorf("error trying to stat %s: %w", dirDesc, err)
	}
	if !info.IsDir() {
		return fmt.Errorf("%s %q must be a directory", dirDesc, dirName)
	}
	return nil
}

func listValidLangs(ctx context.Context) []string {
	out, err := exec.CommandContext(ctx, "locale", "-a").CombinedOutput()
	if err != nil {
		log.Printf("error running 'locale -a': %s\n", err)
		return []string{}
	}
	// don't bother with CRLF line endings
	// this command doesn't work on windows
	return strings.Split(string(out), "\n")
}

var osLangOnce = &sync.Once{}
var osLang string

func determineLang() string {
	defaultLang := "en_US.UTF-8"
	ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelFn()
	if runtime.GOOS == "darwin" {
		out, err := exec.CommandContext(ctx, "defaults", "read", "-g", "AppleLocale").CombinedOutput()
		if err != nil {
			log.Printf("error executing 'defaults read -g AppleLocale', will use default 'en_US.UTF-8': %v\n", err)
			return defaultLang
		}
		strOut := string(out)
		truncOut := strings.Split(strOut, "@")[0]
		preferredLang := strings.TrimSpace(truncOut) + ".UTF-8"
		validLangs := listValidLangs(ctx)

		if !utilfn.ContainsStr(validLangs, preferredLang) {
			log.Printf("unable to use desired lang %s, will use default 'en_US.UTF-8'\n", preferredLang)
			return defaultLang
		}

		return preferredLang
	} else {
		// this is specifically to get the wavesrv LANG so waveshell
		// on a remote uses the same LANG
		return os.Getenv("LANG")
	}
}

func DetermineLang() string {
	osLangOnce.Do(func() {
		osLang = determineLang()
	})
	return osLang
}

func DetermineLocale() string {
	truncated := strings.Split(DetermineLang(), ".")[0]
	if truncated == "" {
		return "C"
	}
	return strings.Replace(truncated, "_", "-", -1)
}

func ClientArch() string {
	return fmt.Sprintf("%s/%s", runtime.GOOS, runtime.GOARCH)
}

func ClientPackageType() string {
	if os.Getenv("SNAP") != "" {
		return "snap"
	}
	if os.Getenv("APPIMAGE") != "" {
		return "appimage"
	}
	return ""
}

var macOSVersionOnce = &sync.Once{}
var cachedMacOSVersion string

var macOSVersionRegex = regexp.MustCompile(`^(\d+\.\d+(?:\.\d+)?)`)

func internalMacOSVersion() string {
	ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelFn()
	out, err := exec.CommandContext(ctx, "sw_vers", "-productVersion").Output()
	if err != nil {
		return ""
	}
	versionStr := strings.TrimSpace(string(out))
	m := macOSVersionRegex.FindStringSubmatch(versionStr)
	if len(m) < 2 {
		return ""
	}
	return m[1]
}

func ClientMacOSVersion() string {
	if runtime.GOOS != "darwin" {
		return ""
	}
	macOSVersionOnce.Do(func() {
		cachedMacOSVersion = internalMacOSVersion()
	})
	return cachedMacOSVersion
}

var releaseRegex = regexp.MustCompile(`^(\d+\.\d+\.\d+)`)
var osReleaseOnce = &sync.Once{}
var osRelease string

func unameKernelRelease() string {
	if runtime.GOOS == "windows" {
		return "-"
	}
	ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelFn()
	out, err := exec.CommandContext(ctx, "uname", "-r").CombinedOutput()
	if err != nil {
		log.Printf("error executing uname -r: %v\n", err)
		return "-"
	}
	releaseStr := strings.TrimSpace(string(out))
	m := releaseRegex.FindStringSubmatch(releaseStr)
	if len(m) < 2 {
		log.Printf("invalid uname -r output: [%s]\n", releaseStr)
		return "-"
	}
	return m[1]
}

func UnameKernelRelease() string {
	osReleaseOnce.Do(func() {
		osRelease = unameKernelRelease()
	})
	return osRelease
}

var systemSummaryOnce = &sync.Once{}
var systemSummary string

func GetSystemSummary() string {
	systemSummaryOnce.Do(func() {
		ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancelFn()
		systemSummary = getSystemSummary(ctx)
	})
	return systemSummary
}

func ValidateWshSupportedArch(os string, arch string) error {
	if SupportedWshBinaries[fmt.Sprintf("%s-%s", os, arch)] {
		return nil
	}
	return fmt.Errorf("unsupported wsh platform: %s-%s", os, arch)
}

func getSystemSummary(ctx context.Context) string {
	osName := runtime.GOOS

	switch osName {
	case "darwin":
		out, _ := exec.CommandContext(ctx, "sw_vers", "-productVersion").Output()
		return fmt.Sprintf("macOS %s (%s)", strings.TrimSpace(string(out)), runtime.GOARCH)
	case "linux":
		// Read /etc/os-release directly (standard location since 2012)
		data, err := os.ReadFile("/etc/os-release")
		var prettyName string
		if err == nil {
			for _, line := range strings.Split(string(data), "\n") {
				line = strings.TrimSpace(line)
				if strings.HasPrefix(line, "PRETTY_NAME=") {
					prettyName = strings.Trim(strings.TrimPrefix(line, "PRETTY_NAME="), "\"")
					break
				}
			}
		}
		if prettyName == "" {
			prettyName = "Linux"
		} else if !strings.Contains(strings.ToLower(prettyName), "linux") {
			prettyName = "Linux " + prettyName
		}
		return fmt.Sprintf("%s (%s)", prettyName, runtime.GOARCH)
	case "windows":
		var details string
		out, err := exec.CommandContext(ctx, "powershell", "-NoProfile", "-NonInteractive", "-Command", "(Get-CimInstance Win32_OperatingSystem).Caption").Output()
		if err == nil && len(out) > 0 {
			details = strings.TrimSpace(string(out))
		} else {
			details = "Windows"
		}
		return fmt.Sprintf("%s (%s)", details, runtime.GOARCH)
	default:
		return fmt.Sprintf("%s (%s)", runtime.GOOS, runtime.GOARCH)
	}
}

// job socket path on remote machine
func GetRemoteJobSocketPath(jobId string) string {
	socketDir := filepath.Join("/tmp", fmt.Sprintf("snorkeling-%d", os.Getuid()))
	return filepath.Join(socketDir, fmt.Sprintf("%s.sock", jobId))
}

// job file path on remote machine
func GetRemoteJobFilePath(jobId string, extension string) string {
	jobDir := GetRemoteJobLogDir()
	return filepath.Join(jobDir, fmt.Sprintf("%s.%s", jobId, extension))
}

// job file dir on remote machines
func GetRemoteJobLogDir() string {
	homeDir := GetHomeDir()
	jobDir := filepath.Join(homeDir, ".snorkeling", "jobs")
	return jobDir
}
