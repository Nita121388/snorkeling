// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshremote

import (
	"bytes"
	"context"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/util/shellutil"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	DefaultVcsScanDepth      = 3
	DefaultVcsStatusLimit    = 200
	DefaultVcsCommitLimit    = 50
	DefaultVcsCommandTimeout = 2 * time.Minute
	MaxVcsCommitScanLimit    = 2000
	MaxVcsRepos              = 64

	// vcsRepoScanConcurrency bounds how many repositories are inspected at the
	// same time. Every probe is a process spawn (git/svn), so the scan stays a
	// bounded pool instead of one serial chain per repo or an unbounded fan-out.
	vcsRepoScanConcurrency = 4
)

var vcsScanSkipDirNames = map[string]struct{}{
	".cache":       {},
	".next":        {},
	".turbo":       {},
	".venv":        {},
	"build":        {},
	"dist":         {},
	"node_modules": {},
	"out":          {},
	"target":       {},
	"vendor":       {},
}

var errVcsNonTextContent = errors.New("content is binary or not utf-8")

func summarizeVcsOutput(output string) string {
	const maxLen = 800
	output = strings.TrimSpace(output)
	if len(output) <= maxLen {
		return output
	}
	return output[:maxLen] + "...(truncated)"
}

func redactVcsCommandArgs(args []string) []string {
	redacted := make([]string, len(args))
	copy(redacted, args)
	for idx, arg := range redacted {
		switch arg {
		case "-m", "--message", "-F", "--file":
			if idx+1 < len(redacted) {
				redacted[idx+1] = "<redacted>"
			}
		}
	}
	return redacted
}

func formatCopyableVcsCommand(command string, args []string) string {
	parts := make([]string, 0, len(args)+6)
	parts = append(
		parts,
		"env",
		shellutil.HardQuote("GIT_TERMINAL_PROMPT=0"),
		shellutil.HardQuote("GCM_INTERACTIVE=never"),
		shellutil.HardQuote("SSH_ASKPASS_REQUIRE=never"),
		shellutil.HardQuote("GIT_SSH_COMMAND="+nonInteractiveGitSSHCommand(os.Getenv("GIT_SSH_COMMAND"))),
		shellutil.HardQuote(command),
	)
	for _, arg := range redactVcsCommandArgs(args) {
		parts = append(parts, shellutil.HardQuote(arg))
	}
	return strings.Join(parts, " ")
}

func logVcsCommandFailure(dir string, command string, args []string, stdout string, stderr string, elapsed time.Duration, err error, ctxErr error) {
	log.Printf(
		"[vcscommand] failed dir=%q command=%q elapsed=%s ctxerr=%v err=%v stderr=%q stdout=%q",
		dir,
		formatCopyableVcsCommand(command, args),
		elapsed.Round(time.Millisecond),
		ctxErr,
		err,
		summarizeVcsOutput(stderr),
		summarizeVcsOutput(stdout),
	)
}

func upsertEnvVar(env []string, key string, value string) []string {
	prefix := key + "="
	for idx, entry := range env {
		if strings.HasPrefix(entry, prefix) {
			env[idx] = prefix + value
			return env
		}
	}
	return append(env, prefix+value)
}

func nonInteractiveGitSSHCommand(existing string) string {
	cmd := strings.TrimSpace(existing)
	if cmd == "" {
		cmd = "ssh"
	}
	lowerCmd := strings.ToLower(cmd)
	if !strings.Contains(lowerCmd, "batchmode") {
		cmd += " -o BatchMode=yes"
	}
	if !strings.Contains(lowerCmd, "connecttimeout") {
		cmd += " -o ConnectTimeout=15"
	}
	if !strings.Contains(lowerCmd, "connectionattempts") {
		cmd += " -o ConnectionAttempts=1"
	}
	return cmd
}

func vcsCommandEnv() []string {
	env := os.Environ()
	env = upsertEnvVar(env, "GIT_TERMINAL_PROMPT", "0")
	env = upsertEnvVar(env, "GCM_INTERACTIVE", "never")
	env = upsertEnvVar(env, "SSH_ASKPASS_REQUIRE", "never")
	env = upsertEnvVar(env, "GIT_SSH_COMMAND", nonInteractiveGitSSHCommand(os.Getenv("GIT_SSH_COMMAND")))
	return env
}

func newVcsCommand(ctx context.Context, dir string, command string, args ...string) (*exec.Cmd, context.Context, context.CancelFunc) {
	cmdCtx, cancelFn := context.WithTimeout(ctx, DefaultVcsCommandTimeout)
	if command == "git" {
		// Disable git's C-style path quoting so non-ASCII (e.g. Chinese) paths
		// are emitted as raw UTF-8, and keep fsmonitor off: with a system-wide
		// core.fsmonitor=true every repo-scanning git command spawns one resident
		// fsmonitor--daemon per repository that never exits (2026-11-19 commit-
		// memory OOM root cause). "-c" is a git global option and must be
		// placed before the subcommand, so it has to happen here: this is the
		// single entry point for every git/svn invocation.
		// Note: build a fresh slice so the caller's backing array is not reused.
		args = append([]string{"-c", "core.quotePath=false", "-c", "core.fsmonitor=false"}, args...)
	}
	cmd := exec.CommandContext(cmdCtx, command, args...)
	cmd.Env = vcsCommandEnv()
	if dir != "" {
		cmd.Dir = dir
	}
	return cmd, cmdCtx, cancelFn
}

func formatVcsCommandError(ctx context.Context, command string, args []string, stdout string, stderr string, err error) error {
	errStr := strings.TrimSpace(stderr)
	if errStr == "" {
		errStr = strings.TrimSpace(stdout)
	}
	if ctxErr := ctx.Err(); errors.Is(ctxErr, context.DeadlineExceeded) {
		timeoutMsg := fmt.Sprintf("timed out after %s", DefaultVcsCommandTimeout)
		if errStr == "" {
			errStr = timeoutMsg
		} else {
			errStr += " (" + timeoutMsg + ")"
		}
	} else if errors.Is(ctxErr, context.Canceled) {
		if errStr == "" {
			errStr = "command canceled"
		} else {
			errStr += " (command canceled)"
		}
	}
	if errStr == "" {
		errStr = err.Error()
	}
	return fmt.Errorf("%s %s: %s", command, strings.Join(args, " "), errStr)
}

func runVcsCommandOutput(ctx context.Context, dir string, command string, trimOutput bool, logFailure bool, args ...string) (string, error) {
	cmd, cmdCtx, cancelFn := newVcsCommand(ctx, dir, command, args...)
	defer cancelFn()
	var stdout bytes.Buffer
	var stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	startTime := time.Now()
	err := cmd.Run()
	elapsed := time.Since(startTime)
	outStr := stdout.String()
	if trimOutput {
		outStr = strings.TrimSpace(outStr)
	}
	if err != nil {
		if logFailure {
			logVcsCommandFailure(dir, command, args, stdout.String(), stderr.String(), elapsed, err, cmdCtx.Err())
		}
		return outStr, formatVcsCommandError(cmdCtx, command, args, stdout.String(), stderr.String(), err)
	}
	return outStr, nil
}

type svnInfoXML struct {
	Entries []struct {
		WcInfo struct {
			WcRootAbsPath string `xml:"wcroot-abspath"`
		} `xml:"wc-info"`
	} `xml:"entry"`
}

type svnLogXML struct {
	Entries []svnLogEntry `xml:"logentry"`
}

type svnLogEntry struct {
	Revision string `xml:"revision,attr"`
	Author   string `xml:"author"`
	Date     string `xml:"date"`
	Message  string `xml:"msg"`
}

type svnStatusXML struct {
	Targets []struct {
		Entries []svnStatusEntry `xml:"entry"`
	} `xml:"target"`
}

type svnStatusEntry struct {
	Path     string `xml:"path,attr"`
	WCStatus struct {
		Item string `xml:"item,attr"`
	} `xml:"wc-status"`
	ReposStatus struct {
		Item string `xml:"item,attr"`
	} `xml:"repos-status"`
}

type detectedRepoRoot struct {
	RepoType string
	RootPath string
}

func runVcsCommand(ctx context.Context, dir string, command string, args ...string) (string, error) {
	return runVcsCommandOutput(ctx, dir, command, true, false, args...)
}

func runVcsCommandLogged(ctx context.Context, dir string, command string, args ...string) (string, error) {
	return runVcsCommandOutput(ctx, dir, command, true, true, args...)
}

func runSvnStatusXMLCommand(ctx context.Context, dir string) (string, error) {
	args := []string{"status", "--xml"}
	cmd, cmdCtx, cancelFn := newVcsCommand(ctx, dir, "svn", args...)
	defer cancelFn()
	var stdout bytes.Buffer
	var stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	outStr := strings.TrimSpace(stdout.String())
	if err == nil {
		return outStr, nil
	}
	if outStr != "" {
		var parsed svnStatusXML
		if parseErr := xml.Unmarshal([]byte(outStr), &parsed); parseErr == nil {
			return outStr, nil
		}
	}
	return outStr, formatVcsCommandError(cmdCtx, "svn", args, stdout.String(), stderr.String(), err)
}

func runSvnRemoteStatusXMLCommand(ctx context.Context, dir string) (string, error) {
	args := []string{"status", "-u", "--xml", "--non-interactive"}
	cmd, cmdCtx, cancelFn := newVcsCommand(ctx, dir, "svn", args...)
	defer cancelFn()
	var stdout bytes.Buffer
	var stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	outStr := strings.TrimSpace(stdout.String())
	if err == nil {
		return outStr, nil
	}
	if outStr != "" {
		var parsed svnStatusXML
		if parseErr := xml.Unmarshal([]byte(outStr), &parsed); parseErr == nil {
			return outStr, nil
		}
	}
	return outStr, formatVcsCommandError(cmdCtx, "svn", args, stdout.String(), stderr.String(), err)
}

func runSvnLogXMLCommand(ctx context.Context, dir string, args ...string) (string, error) {
	cmd, cmdCtx, cancelFn := newVcsCommand(ctx, dir, "svn", args...)
	defer cancelFn()
	var stdout bytes.Buffer
	var stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	outStr := strings.TrimSpace(stdout.String())
	if err == nil {
		return outStr, nil
	}
	if outStr != "" {
		var parsed svnLogXML
		if parseErr := xml.Unmarshal([]byte(outStr), &parsed); parseErr == nil {
			return outStr, nil
		}
	}
	errStr := strings.TrimSpace(stderr.String())
	if errStr == "" {
		if ctxErr := cmdCtx.Err(); ctxErr != nil {
			errStr = ctxErr.Error()
			if outStr != "" {
				errStr += " before svn returned complete XML output"
			}
		} else if outStr != "" {
			errStr = "svn returned incomplete XML output"
		} else {
			errStr = err.Error()
		}
	}
	return outStr, fmt.Errorf("svn %s: %s", strings.Join(args, " "), errStr)
}

func runVcsCommandRaw(ctx context.Context, dir string, command string, args ...string) (string, error) {
	return runVcsCommandOutput(ctx, dir, command, false, false, args...)
}

func runVcsCommandRawLogged(ctx context.Context, dir string, command string, args ...string) (string, error) {
	return runVcsCommandOutput(ctx, dir, command, false, true, args...)
}

func normalizeVcsInputPath(path string) string {
	trimmedPath := strings.TrimSpace(path)
	if !strings.HasPrefix(trimmedPath, "wsh://") {
		return trimmedPath
	}
	parsedUrl, err := url.Parse(trimmedPath)
	if err != nil || parsedUrl.Path == "" {
		return trimmedPath
	}
	parsedPath := parsedUrl.Path
	if strings.HasPrefix(parsedPath, "//") {
		return parsedPath[1:]
	}
	if strings.HasPrefix(parsedPath, "/~/") || parsedPath == "/~" {
		return parsedPath[1:]
	}
	if runtime.GOOS == "windows" && len(parsedPath) >= 3 && parsedPath[0] == '/' && parsedPath[2] == ':' {
		return parsedPath[1:]
	}
	return parsedPath
}

func normalizeVcsBasePath(path string) (string, error) {
	path = normalizeVcsInputPath(path)
	if strings.TrimSpace(path) == "" {
		return "", fmt.Errorf("path is required")
	}
	expandedPath, err := wavebase.ExpandHomeDir(path)
	if err != nil {
		return "", fmt.Errorf("cannot expand path %q: %w", path, err)
	}
	cleanPath := filepath.Clean(expandedPath)
	stat, statErr := os.Stat(cleanPath)
	if statErr == nil {
		if stat.IsDir() {
			return cleanPath, nil
		}
		return filepath.Dir(cleanPath), nil
	}
	parent := filepath.Dir(cleanPath)
	parentStat, parentErr := os.Stat(parent)
	if parentErr == nil && parentStat.IsDir() {
		return parent, nil
	}
	return "", fmt.Errorf("cannot access %q: %w", cleanPath, statErr)
}

func repoRootId(repoType string, rootPath string) string {
	return fmt.Sprintf("%s:%s", repoType, rootPath)
}

func normalizeRepoRootPath(path string) string {
	cleanPath := filepath.Clean(strings.TrimSpace(path))
	if cleanPath == "" || cleanPath == "." {
		return ""
	}
	if absPath, err := filepath.Abs(cleanPath); err == nil && absPath != "" {
		cleanPath = filepath.Clean(absPath)
	}
	if evalPath, err := filepath.EvalSymlinks(cleanPath); err == nil && evalPath != "" {
		cleanPath = filepath.Clean(evalPath)
	}
	return cleanPath
}

func repoRootPathKey(path string) string {
	normalizedPath := normalizeRepoRootPath(path)
	if runtime.GOOS == "windows" {
		return strings.ToLower(normalizedPath)
	}
	return normalizedPath
}

func repoRootDedupKey(repoType string, path string) string {
	typeKey := strings.ToLower(strings.TrimSpace(repoType))
	pathKey := repoRootPathKey(path)
	if typeKey == "" || pathKey == "" {
		return ""
	}
	return fmt.Sprintf("%s:%s", typeKey, pathKey)
}

func makeDetectedRepoRoot(repoType string, path string) (detectedRepoRoot, bool) {
	typeKey := strings.ToLower(strings.TrimSpace(repoType))
	normalizedPath := normalizeRepoRootPath(path)
	if typeKey == "" || normalizedPath == "" {
		return detectedRepoRoot{}, false
	}
	return detectedRepoRoot{
		RepoType: typeKey,
		RootPath: normalizedPath,
	}, true
}

func sortDetectedRepoRootsByPath(entries []detectedRepoRoot) {
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].RootPath != entries[j].RootPath {
			return entries[i].RootPath < entries[j].RootPath
		}
		return entries[i].RepoType < entries[j].RepoType
	})
}

func sortDetectedRepoRootsBySpecificity(entries []detectedRepoRoot) {
	sort.Slice(entries, func(i, j int) bool {
		if len(entries[i].RootPath) != len(entries[j].RootPath) {
			return len(entries[i].RootPath) > len(entries[j].RootPath)
		}
		if entries[i].RootPath != entries[j].RootPath {
			return entries[i].RootPath < entries[j].RootPath
		}
		return entries[i].RepoType < entries[j].RepoType
	})
}

func buildResolvedRepoRoots(gitRoot string, svnRoot string) []detectedRepoRoot {
	entries := make([]detectedRepoRoot, 0, 2)
	if entry, ok := makeDetectedRepoRoot("git", gitRoot); ok {
		entries = append(entries, entry)
	}
	if entry, ok := makeDetectedRepoRoot("svn", svnRoot); ok {
		entries = append(entries, entry)
	}
	sortDetectedRepoRootsBySpecificity(entries)
	return entries
}

func detectGitRoot(ctx context.Context, path string) string {
	out, err := runVcsCommand(ctx, path, "git", "rev-parse", "--show-toplevel")
	if err != nil || out == "" {
		return ""
	}
	return normalizeRepoRootPath(out)
}

// hasVcsMarkerEntry reports whether path holds a .git/.svn marker (a directory,
// or a gitfile for worktrees/submodules). A marker pins the repository root, so
// probing for it can skip the process spawns entirely.
func hasVcsMarkerEntry(path string, name string) bool {
	if strings.TrimSpace(path) == "" {
		return false
	}
	_, err := os.Stat(filepath.Join(path, name))
	return err == nil
}

// detectGitAndSvnRoots runs the two independent root probes concurrently. They
// each spawn a process chain and neither reads the other's result, so serial
// probing doubled the latency of a resolve/scan with no benefit.
func detectGitAndSvnRoots(ctx context.Context, path string) (string, string) {
	var gitRoot, svnRoot string
	var waitGroup sync.WaitGroup
	waitGroup.Add(2)
	go func() {
		defer waitGroup.Done()
		gitRoot = detectGitRoot(ctx, path)
	}()
	go func() {
		defer waitGroup.Done()
		svnRoot = detectSvnRoot(ctx, path)
	}()
	waitGroup.Wait()
	return gitRoot, svnRoot
}

func detectSvnRoot(ctx context.Context, path string) string {
	out, err := runVcsCommand(ctx, path, "svn", "info", "--show-item", "wc-root")
	if err == nil && out != "" {
		return normalizeRepoRootPath(out)
	}
	xmlOut, xmlErr := runVcsCommand(ctx, path, "svn", "info", "--xml")
	if xmlErr != nil || xmlOut == "" {
		return ""
	}
	var info svnInfoXML
	if unmarshalErr := xml.Unmarshal([]byte(xmlOut), &info); unmarshalErr != nil {
		return ""
	}
	if len(info.Entries) == 0 {
		return ""
	}
	if info.Entries[0].WcInfo.WcRootAbsPath == "" {
		return ""
	}
	return normalizeRepoRootPath(info.Entries[0].WcInfo.WcRootAbsPath)
}

func detectRepoType(ctx context.Context, rootPath string) string {
	if _, err := os.Stat(filepath.Join(rootPath, ".git")); err == nil {
		return "git"
	}
	if stat, err := os.Stat(filepath.Join(rootPath, ".svn")); err == nil && stat.IsDir() {
		return "svn"
	}
	if detectGitRoot(ctx, rootPath) != "" {
		return "git"
	}
	if detectSvnRoot(ctx, rootPath) != "" {
		return "svn"
	}
	return ""
}

func shouldSkipVcsScanDir(name string) bool {
	_, found := vcsScanSkipDirNames[name]
	return found
}

func detectRepoRoots(ctx context.Context, basePath string, scanDepth int, includeParent bool) []detectedRepoRoot {
	if scanDepth <= 0 {
		scanDepth = DefaultVcsScanDepth
	}
	repoSet := make(map[string]detectedRepoRoot)
	addRepo := func(repoType string, path string) {
		entry, ok := makeDetectedRepoRoot(repoType, path)
		if !ok {
			return
		}
		dedupKey := repoRootDedupKey(entry.RepoType, entry.RootPath)
		if dedupKey == "" {
			return
		}
		if _, exists := repoSet[dedupKey]; exists {
			return
		}
		repoSet[dedupKey] = entry
	}
	if includeParent {
		if hasVcsMarkerEntry(basePath, ".git") {
			// The marker already pins the git root: skip both
			// `git rev-parse --show-toplevel` and the doomed `svn info` probes.
			addRepo("git", basePath)
		} else {
			gitRoot, svnRoot := detectGitAndSvnRoots(ctx, basePath)
			if gitRoot != "" {
				addRepo("git", gitRoot)
			}
			if svnRoot != "" {
				addRepo("svn", svnRoot)
			}
		}
	}
	_ = filepath.WalkDir(basePath, func(path string, entry os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		relPath, relErr := filepath.Rel(basePath, path)
		if relErr != nil {
			return nil
		}
		depth := 0
		if relPath != "." {
			depth = strings.Count(relPath, string(os.PathSeparator)) + 1
		}
		if depth > scanDepth && entry.IsDir() {
			return filepath.SkipDir
		}
		name := entry.Name()
		if entry.IsDir() {
			if name == ".git" || name == ".svn" {
				addRepo(strings.TrimPrefix(name, "."), filepath.Dir(path))
				return filepath.SkipDir
			}
			if shouldSkipVcsScanDir(name) {
				return filepath.SkipDir
			}
			if len(repoSet) >= MaxVcsRepos {
				return filepath.SkipDir
			}
			return nil
		}
		if name == ".git" {
			addRepo("git", filepath.Dir(path))
		}
		return nil
	})
	repos := make([]detectedRepoRoot, 0, len(repoSet))
	for _, repo := range repoSet {
		repos = append(repos, repo)
	}
	sortDetectedRepoRootsByPath(repos)
	if len(repos) > MaxVcsRepos {
		repos = repos[:MaxVcsRepos]
	}
	return repos
}

func chooseResolvedRepoRoot(gitRoot string, svnRoot string) (string, string) {
	resolved := buildResolvedRepoRoots(gitRoot, svnRoot)
	if len(resolved) == 0 {
		return "", ""
	}
	return resolved[0].RepoType, resolved[0].RootPath
}

func makeRepoInfo(repoType string, repoRoot string) wshrpc.VcsRepositoryInfo {
	repoInfo := wshrpc.VcsRepositoryInfo{
		RepoId:   repoRootId(repoType, repoRoot),
		RepoType: repoType,
		RootPath: repoRoot,
		Name:     filepath.Base(repoRoot),
	}
	if repoInfo.Name == "" || repoInfo.Name == "." {
		repoInfo.Name = repoRoot
	}
	return repoInfo
}

// decodeGitPathToken decodes a single path token emitted by git.
//
// git quotes paths that contain special characters using C-style escapes
// (see git's quote.c). With the default core.quotePath=true every byte of a
// non-ASCII path is emitted as a 3-digit octal escape, e.g.
//
//	"\346\226\260\345\273\272\346\226\207\344\273\266.txt"
//
// which decodes back to the original UTF-8 bytes. Tokens that are not quoted
// are returned unchanged.
func decodeGitPathToken(token string) string {
	if !strings.HasPrefix(token, `"`) {
		return token
	}
	var sb strings.Builder
	sb.Grow(len(token))
	for i := 1; i < len(token); {
		ch := token[i]
		if ch == '"' {
			// Closing quote: stop here and ignore anything that follows.
			return sb.String()
		}
		if ch != '\\' {
			sb.WriteByte(ch)
			i++
			continue
		}
		if i+1 >= len(token) {
			// Unterminated escape at the end of the token: keep the backslash
			// verbatim instead of failing.
			sb.WriteByte(ch)
			i++
			continue
		}
		esc := token[i+1]
		switch esc {
		case 'a':
			sb.WriteByte('\a')
			i += 2
		case 'b':
			sb.WriteByte('\b')
			i += 2
		case 'f':
			sb.WriteByte('\f')
			i += 2
		case 'n':
			sb.WriteByte('\n')
			i += 2
		case 'r':
			sb.WriteByte('\r')
			i += 2
		case 't':
			sb.WriteByte('\t')
			i += 2
		case 'v':
			sb.WriteByte('\v')
			i += 2
		case '"':
			sb.WriteByte('"')
			i += 2
		case '\\':
			sb.WriteByte('\\')
			i += 2
		default:
			if esc >= '0' && esc <= '7' {
				// Octal escape: 1 to 3 digits, restored as a single byte.
				value := int(esc - '0')
				digits := 1
				next := i + 2
				for digits < 3 && next < len(token) && token[next] >= '0' && token[next] <= '7' {
					value = value*8 + int(token[next]-'0')
					next++
					digits++
				}
				sb.WriteByte(byte(value))
				i = next
				continue
			}
			// Unknown escape: keep the escaped character (C-like behavior).
			sb.WriteByte(esc)
			i += 2
		}
	}
	return sb.String()
}

// splitGitRenamePath splits a git rename record ("<old> -> <new>") and returns
// the new path. The separator is only recognized outside of quoted sections so
// that a path containing " -> " does not confuse the split.
func splitGitRenamePath(raw string) (string, bool) {
	inQuote := false
	for i := 0; i < len(raw); i++ {
		ch := raw[i]
		if inQuote && ch == '\\' {
			// Skip the escaped character so an escaped quote does not end the
			// quoted section.
			i++
			continue
		}
		if ch == '"' {
			inQuote = !inQuote
			continue
		}
		if inQuote {
			continue
		}
		if ch == ' ' && i+3 < len(raw) && raw[i+1] == '-' && raw[i+2] == '>' && raw[i+3] == ' ' {
			return raw[i+4:], true
		}
	}
	return raw, false
}

func parseGitStatus(statusOut string, statusLimit int) []wshrpc.VcsFileStatus {
	if statusLimit <= 0 {
		statusLimit = DefaultVcsStatusLimit
	}
	lines := strings.Split(statusOut, "\n")
	statuses := make([]wshrpc.VcsFileStatus, 0, len(lines))
	for _, rawLine := range lines {
		line := strings.TrimRight(rawLine, "\r")
		if strings.TrimSpace(line) == "" || len(line) < 3 {
			continue
		}
		code := strings.TrimSpace(line[0:2])
		if code == "" {
			code = line[0:2]
		}
		path := strings.TrimSpace(line[3:])
		if renamedPath, ok := splitGitRenamePath(path); ok {
			path = renamedPath
		}
		path = decodeGitPathToken(path)
		if path == "" {
			continue
		}
		fileStatus := wshrpc.VcsFileStatus{
			Path:      filepath.ToSlash(path),
			Code:      code,
			Staged:    line[0] != ' ' && line[0] != '?',
			Untracked: strings.HasPrefix(line, "??"),
		}
		statuses = append(statuses, fileStatus)
		if len(statuses) >= statusLimit {
			break
		}
	}
	sort.Slice(statuses, func(i, j int) bool {
		return statuses[i].Path < statuses[j].Path
	})
	return statuses
}

// gitSnapshot is the repository state carried by a single
// `git status --porcelain=v2 --branch` invocation: current branch, working tree
// entries, upstream name and the upstream ahead/behind counters.
//
// Loading these four pieces used to take four serial git processes per
// repository (rev-parse branch, status, rev-parse @{u}, rev-list --count); they
// all live in the porcelain v2 branch headers, so one spawn replaces them.
type gitSnapshot struct {
	Branch         string
	Detached       bool
	Statuses       []wshrpc.VcsFileStatus
	Upstream       string
	HasUpstream    bool
	Ahead          int
	Behind         int
	HasAheadBehind bool
}

// gitStatusV2Code converts a porcelain v2 XY pair into the porcelain v1
// spelling. v2 writes '.' for "unchanged"; v1 used a space, and every caller
// (plus the UI) is keyed on the v1 form (e.g. " M" for an unstaged edit).
func gitStatusV2Code(xy string) string {
	return strings.TrimSpace(strings.ReplaceAll(xy, ".", " "))
}

func makeGitStatusFromV2(xy string, filePath string, untracked bool) (wshrpc.VcsFileStatus, bool) {
	path := strings.TrimSpace(filePath)
	if path == "" {
		return wshrpc.VcsFileStatus{}, false
	}
	indexCode := byte(' ')
	if len(xy) > 0 {
		indexCode = xy[0]
	}
	return wshrpc.VcsFileStatus{
		Path:      filepath.ToSlash(decodeGitPathToken(path)),
		Code:      gitStatusV2Code(xy),
		Staged:    indexCode != '.' && indexCode != ' ' && indexCode != '?',
		Untracked: untracked,
	}, true
}

// parseGitStatusV2 parses `git status --porcelain=v2 --branch -uall` output.
// The branch headers are optional: they are only emitted with --branch, and
// `# branch.upstream` / `# branch.ab` only when an upstream is configured.
func parseGitStatusV2(statusOut string, statusLimit int) gitSnapshot {
	if statusLimit <= 0 {
		statusLimit = DefaultVcsStatusLimit
	}
	snapshot := gitSnapshot{Statuses: make([]wshrpc.VcsFileStatus, 0, 16)}
	for _, rawLine := range strings.Split(statusOut, "\n") {
		line := strings.TrimRight(rawLine, "\r")
		if line == "" {
			continue
		}
		switch {
		case strings.HasPrefix(line, "# "):
			rest := strings.TrimPrefix(line, "# ")
			switch {
			case strings.HasPrefix(rest, "branch.head "):
				head := strings.TrimSpace(strings.TrimPrefix(rest, "branch.head "))
				if head == "(detached)" {
					// Legacy label: `rev-parse --abbrev-ref HEAD` printed HEAD for a
					// detached worktree; the short hash is resolved by loadGitSnapshot.
					snapshot.Detached = true
					snapshot.Branch = "HEAD"
				} else {
					snapshot.Branch = head
				}
			case strings.HasPrefix(rest, "branch.upstream "):
				snapshot.Upstream = strings.TrimSpace(strings.TrimPrefix(rest, "branch.upstream "))
				snapshot.HasUpstream = snapshot.Upstream != ""
			case strings.HasPrefix(rest, "branch.ab "):
				ahead, behind, err := parseGitAheadBehind(strings.ReplaceAll(strings.TrimPrefix(rest, "branch.ab "), " ", "\t"))
				if err == nil {
					snapshot.Ahead = ahead
					snapshot.Behind = behind
					snapshot.HasAheadBehind = true
				}
			}
		case strings.HasPrefix(line, "1 "):
			// 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>
			fields := strings.SplitN(line, " ", 9)
			if len(fields) < 9 {
				continue
			}
			if status, ok := makeGitStatusFromV2(fields[1], fields[8], false); ok {
				snapshot.Statuses = append(snapshot.Statuses, status)
			}
		case strings.HasPrefix(line, "2 "):
			// 2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path><sep><origPath>
			fields := strings.SplitN(line, " ", 10)
			if len(fields) < 10 {
				continue
			}
			// The new path comes first, separated from the original path by a TAB
			// (v1 reported "<old> -> <new>"; callers only keep the new path).
			newPath := fields[9]
			if tabIdx := strings.IndexByte(newPath, '\t'); tabIdx >= 0 {
				newPath = newPath[:tabIdx]
			}
			if status, ok := makeGitStatusFromV2(fields[1], newPath, false); ok {
				snapshot.Statuses = append(snapshot.Statuses, status)
			}
		case strings.HasPrefix(line, "u "):
			// u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>
			fields := strings.SplitN(line, " ", 11)
			if len(fields) < 11 {
				continue
			}
			if status, ok := makeGitStatusFromV2(fields[1], fields[10], false); ok {
				snapshot.Statuses = append(snapshot.Statuses, status)
			}
		case strings.HasPrefix(line, "? "):
			if status, ok := makeGitStatusFromV2("??", strings.TrimPrefix(line, "? "), true); ok {
				snapshot.Statuses = append(snapshot.Statuses, status)
			}
		}
		if len(snapshot.Statuses) >= statusLimit {
			break
		}
	}
	sort.Slice(snapshot.Statuses, func(i, j int) bool {
		return snapshot.Statuses[i].Path < snapshot.Statuses[j].Path
	})
	return snapshot
}

// loadGitSnapshot collects branch + status + upstream + ahead/behind with one
// git process. A detached HEAD needs one extra `rev-parse --short` because
// porcelain v2 only prints the full object id, and the UI shows the abbreviated
// hash (pre-merge behavior preserved).
func loadGitSnapshot(ctx context.Context, repoPath string, statusLimit int) (gitSnapshot, error) {
	statusOut, statusErr := runVcsCommandRaw(ctx, repoPath, "git", "status", "--porcelain=v2", "--branch", "-uall")
	if statusErr != nil {
		return gitSnapshot{}, statusErr
	}
	snapshot := parseGitStatusV2(statusOut, statusLimit)
	if snapshot.Detached {
		shortHash, hashErr := runVcsCommand(ctx, repoPath, "git", "rev-parse", "--short", "HEAD")
		if hashErr == nil && shortHash != "" {
			snapshot.Branch = "detached@" + shortHash
		}
	}
	return snapshot, nil
}

func loadGitRepoState(ctx context.Context, repoPath string, statusLimit int) (string, []wshrpc.VcsFileStatus, error) {
	snapshot, snapshotErr := loadGitSnapshot(ctx, repoPath, statusLimit)
	if snapshotErr == nil {
		return snapshot.Branch, snapshot.Statuses, nil
	}
	// The merged call failed (index lock, unreadable worktree, ...). Fall back to
	// the pre-merge probes so the branch is still reported when rev-parse works.
	return loadGitRepoStateWithProbes(ctx, repoPath, statusLimit)
}

// loadGitRepoStateWithProbes is the pre-merge (two/three-process) code path. It
// is only used when the merged snapshot command fails.
func loadGitRepoStateWithProbes(ctx context.Context, repoPath string, statusLimit int) (string, []wshrpc.VcsFileStatus, error) {
	branch, branchErr := runVcsCommand(ctx, repoPath, "git", "rev-parse", "--abbrev-ref", "HEAD")
	if branchErr != nil {
		return "", nil, branchErr
	}
	if branch == "HEAD" {
		shortHash, hashErr := runVcsCommand(ctx, repoPath, "git", "rev-parse", "--short", "HEAD")
		if hashErr == nil && shortHash != "" {
			branch = "detached@" + shortHash
		}
	}
	// Use the raw output here: porcelain v1 lines start with a two-column
	// status code, so an unstaged modification begins with a space (" M
	// path"). Trimming the whole output would drop that leading space of the
	// first line and shift the path by one character.
	statusOut, statusErr := runVcsCommandRaw(ctx, repoPath, "git", "status", "--porcelain=1", "-uall")
	if statusErr != nil {
		return branch, nil, statusErr
	}
	return branch, parseGitStatus(statusOut, statusLimit), nil
}

func appendRemoteStateError(state *wshrpc.VcsRemoteState, err error) {
	if state == nil || err == nil {
		return
	}
	errMsg := strings.TrimSpace(err.Error())
	if errMsg == "" {
		return
	}
	if state.Error == "" {
		state.Error = errMsg
		return
	}
	state.Error += "\n" + errMsg
}

func parseGitAheadBehind(out string) (int, int, error) {
	fields := strings.Fields(strings.TrimSpace(out))
	if len(fields) < 2 {
		return 0, 0, fmt.Errorf("invalid ahead/behind output %q", out)
	}
	ahead, aheadErr := strconv.Atoi(fields[0])
	if aheadErr != nil {
		return 0, 0, fmt.Errorf("invalid ahead count %q: %w", fields[0], aheadErr)
	}
	behind, behindErr := strconv.Atoi(fields[1])
	if behindErr != nil {
		return 0, 0, fmt.Errorf("invalid behind count %q: %w", fields[1], behindErr)
	}
	return ahead, behind, nil
}

func loadGitRemoteCommits(ctx context.Context, repoPath string, rangeSpec string, limit int) ([]wshrpc.VcsCommitInfo, error) {
	if limit <= 0 {
		limit = 20
	}
	if limit > DefaultVcsCommitLimit {
		limit = DefaultVcsCommitLimit
	}
	args := []string{
		"log",
		"--max-count=" + strconv.Itoa(limit),
		"--pretty=format:%H%x1f%an%x1f%aI%x1f%s%x1f%ae%x1f%P%x1f%D%x1e",
		rangeSpec,
	}
	out, err := runVcsCommand(ctx, repoPath, "git", args...)
	if err != nil {
		return nil, err
	}
	return parseGitCommits(out), nil
}

func loadGitRemoteCommitLists(ctx context.Context, repoPath string, state *wshrpc.VcsRemoteState, commitLimit int) {
	if state.Behind > 0 {
		incoming, incomingErr := loadGitRemoteCommits(ctx, repoPath, "HEAD..@{u}", commitLimit)
		if incomingErr != nil {
			appendRemoteStateError(state, incomingErr)
		} else {
			state.Incoming = incoming
		}
	}
	if state.Ahead > 0 {
		outgoing, outgoingErr := loadGitRemoteCommits(ctx, repoPath, "@{u}..HEAD", commitLimit)
		if outgoingErr != nil {
			appendRemoteStateError(state, outgoingErr)
		} else {
			state.Outgoing = outgoing
		}
	}
}

// loadGitRemoteStateFromSnapshot derives upstream + ahead/behind from the merged
// snapshot. Only the commit lists (needed when ahead/behind are non-zero) still
// spawn git, because porcelain v2 carries the counters but not the subjects.
func loadGitRemoteStateFromSnapshot(ctx context.Context, repoPath string, snapshot gitSnapshot, commitLimit int) *wshrpc.VcsRemoteState {
	state := &wshrpc.VcsRemoteState{}
	if !snapshot.HasUpstream {
		state.Error = "No upstream configured."
		return state
	}
	state.Upstream = snapshot.Upstream
	if !snapshot.HasAheadBehind {
		// git omits branch.ab when the configured upstream ref cannot be
		// resolved; keep the pre-merge counts (and their error text).
		countOut, countErr := runVcsCommand(ctx, repoPath, "git", "rev-list", "--left-right", "--count", "HEAD...@{u}")
		if countErr != nil {
			appendRemoteStateError(state, countErr)
			return state
		}
		ahead, behind, parseErr := parseGitAheadBehind(countOut)
		if parseErr != nil {
			appendRemoteStateError(state, parseErr)
			return state
		}
		state.Ahead = ahead
		state.Behind = behind
	} else {
		state.Ahead = snapshot.Ahead
		state.Behind = snapshot.Behind
	}
	loadGitRemoteCommitLists(ctx, repoPath, state, commitLimit)
	return state
}

func loadGitRemoteState(ctx context.Context, repoPath string, commitLimit int) *wshrpc.VcsRemoteState {
	snapshot, snapshotErr := loadGitSnapshot(ctx, repoPath, DefaultVcsStatusLimit)
	if snapshotErr == nil {
		return loadGitRemoteStateFromSnapshot(ctx, repoPath, snapshot, commitLimit)
	}
	return loadGitRemoteStateWithProbes(ctx, repoPath, commitLimit)
}

// loadGitRemoteStateWithProbes is the pre-merge probe path, used only when the
// merged snapshot command fails.
func loadGitRemoteStateWithProbes(ctx context.Context, repoPath string, commitLimit int) *wshrpc.VcsRemoteState {
	state := &wshrpc.VcsRemoteState{}
	upstream, upstreamErr := runVcsCommand(ctx, repoPath, "git", "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}")
	if upstreamErr != nil {
		state.Error = "No upstream configured."
		return state
	}
	state.Upstream = strings.TrimSpace(upstream)
	countOut, countErr := runVcsCommand(ctx, repoPath, "git", "rev-list", "--left-right", "--count", "HEAD...@{u}")
	if countErr != nil {
		appendRemoteStateError(state, countErr)
		return state
	}
	ahead, behind, parseErr := parseGitAheadBehind(countOut)
	if parseErr != nil {
		appendRemoteStateError(state, parseErr)
		return state
	}
	state.Ahead = ahead
	state.Behind = behind
	loadGitRemoteCommitLists(ctx, repoPath, state, commitLimit)
	return state
}

func parseSvnStatus(statusOut string, statusLimit int) []wshrpc.VcsFileStatus {
	if statusLimit <= 0 {
		statusLimit = DefaultVcsStatusLimit
	}
	lines := strings.Split(statusOut, "\n")
	statuses := make([]wshrpc.VcsFileStatus, 0, len(lines))
	for _, rawLine := range lines {
		line := strings.TrimRight(rawLine, "\r")
		if strings.TrimSpace(line) == "" {
			continue
		}
		code := strings.TrimSpace(line)
		if len(line) >= 1 {
			code = string(line[0])
		}
		path := strings.TrimSpace(line)
		if len(line) >= 8 {
			path = strings.TrimSpace(line[8:])
		}
		if path == "" {
			continue
		}
		statusCode := strings.TrimSpace(code)
		statuses = append(statuses, wshrpc.VcsFileStatus{
			Path:      filepath.ToSlash(path),
			Code:      statusCode,
			Staged:    statusCode == "A" || statusCode == "M" || statusCode == "D" || statusCode == "R",
			Untracked: statusCode == "?",
		})
		if len(statuses) >= statusLimit {
			break
		}
	}
	sort.Slice(statuses, func(i, j int) bool {
		return statuses[i].Path < statuses[j].Path
	})
	return statuses
}

func mapSvnStatusItemToCode(item string) string {
	switch item {
	case "added":
		return "A"
	case "modified":
		return "M"
	case "deleted":
		return "D"
	case "replaced":
		return "R"
	case "conflicted":
		return "C"
	case "missing", "incomplete":
		return "!"
	case "ignored":
		return "I"
	case "external":
		return "X"
	case "obstructed":
		return "~"
	case "unversioned":
		return "?"
	default:
		return ""
	}
}

func parseSvnStatusXML(statusOut string, statusLimit int) []wshrpc.VcsFileStatus {
	if statusLimit <= 0 {
		statusLimit = DefaultVcsStatusLimit
	}
	var parsed svnStatusXML
	if err := xml.Unmarshal([]byte(statusOut), &parsed); err != nil {
		return parseSvnStatus(statusOut, statusLimit)
	}
	statuses := make([]wshrpc.VcsFileStatus, 0)
	for _, target := range parsed.Targets {
		for _, entry := range target.Entries {
			path := strings.TrimSpace(entry.Path)
			if path == "" {
				continue
			}
			code := mapSvnStatusItemToCode(strings.TrimSpace(entry.WCStatus.Item))
			if code == "" {
				continue
			}
			statuses = append(statuses, wshrpc.VcsFileStatus{
				Path:      filepath.ToSlash(path),
				Code:      code,
				Staged:    code == "A" || code == "M" || code == "D" || code == "R",
				Untracked: code == "?",
			})
			if len(statuses) >= statusLimit {
				sort.Slice(statuses, func(i, j int) bool {
					return statuses[i].Path < statuses[j].Path
				})
				return statuses
			}
		}
	}
	sort.Slice(statuses, func(i, j int) bool {
		return statuses[i].Path < statuses[j].Path
	})
	return statuses
}

func parseSvnRemoteStatusXML(statusOut string, statusLimit int) []wshrpc.VcsFileStatus {
	if statusLimit <= 0 {
		statusLimit = DefaultVcsStatusLimit
	}
	var parsed svnStatusXML
	if err := xml.Unmarshal([]byte(statusOut), &parsed); err != nil {
		return nil
	}
	statuses := make([]wshrpc.VcsFileStatus, 0)
	for _, target := range parsed.Targets {
		for _, entry := range target.Entries {
			path := strings.TrimSpace(entry.Path)
			if path == "" {
				continue
			}
			item := strings.TrimSpace(entry.ReposStatus.Item)
			code := mapSvnStatusItemToCode(item)
			if code == "" {
				continue
			}
			statuses = append(statuses, wshrpc.VcsFileStatus{
				Path: filepath.ToSlash(path),
				Code: code,
			})
			if len(statuses) >= statusLimit {
				sort.Slice(statuses, func(i, j int) bool {
					return statuses[i].Path < statuses[j].Path
				})
				return statuses
			}
		}
	}
	sort.Slice(statuses, func(i, j int) bool {
		return statuses[i].Path < statuses[j].Path
	})
	return statuses
}

// decodeSvnUrlPath decodes percent-encoded bytes in svn URL paths.
//
// svn prints URL paths with RFC 3986 percent-encoding, so a repository under a
// non-ASCII directory yields e.g. "^/%E6%95%B0%E6%8D%AE" for "^/数据". Branch
// labels must show the decoded form; inputs without escapes (or with broken
// escapes) are returned unchanged.
func decodeSvnUrlPath(value string) string {
	if !strings.Contains(value, "%") {
		return value
	}
	decoded, err := url.PathUnescape(value)
	if err != nil || decoded == "" {
		return value
	}
	return decoded
}

func loadSvnRepoState(ctx context.Context, repoPath string, statusLimit int) (string, []wshrpc.VcsFileStatus, error) {
	branch, branchErr := runVcsCommand(ctx, repoPath, "svn", "info", "--show-item", "relative-url")
	if branchErr != nil || branch == "" {
		branch, branchErr = runVcsCommand(ctx, repoPath, "svn", "info", "--show-item", "url")
		if branchErr != nil {
			return "", nil, branchErr
		}
	}
	branch = decodeSvnUrlPath(branch)
	statusOut, statusErr := runSvnStatusXMLCommand(ctx, repoPath)
	if statusErr != nil {
		return branch, nil, statusErr
	}
	return branch, parseSvnStatusXML(statusOut, statusLimit), nil
}

func loadSvnRemoteState(ctx context.Context, repoPath string, statusLimit int) *wshrpc.VcsRemoteState {
	state := &wshrpc.VcsRemoteState{}
	upstream, upstreamErr := runVcsCommand(ctx, repoPath, "svn", "info", "--show-item", "url")
	if upstreamErr != nil {
		appendRemoteStateError(state, upstreamErr)
	} else {
		state.Upstream = strings.TrimSpace(upstream)
	}
	statusOut, statusErr := runSvnRemoteStatusXMLCommand(ctx, repoPath)
	if statusErr != nil {
		appendRemoteStateError(state, statusErr)
		return state
	}
	state.Files = parseSvnRemoteStatusXML(statusOut, statusLimit)
	return state
}

func normalizeRepositoryBrowseUrl(remoteURL string) string {
	trimmed := strings.TrimSpace(strings.TrimSuffix(remoteURL, "/"))
	if trimmed == "" {
		return ""
	}
	if strings.HasPrefix(trimmed, "http://") || strings.HasPrefix(trimmed, "https://") {
		return strings.TrimSuffix(trimmed, ".git")
	}
	if strings.HasPrefix(trimmed, "ssh://") {
		withoutScheme := strings.TrimPrefix(trimmed, "ssh://")
		if atIdx := strings.Index(withoutScheme, "@"); atIdx >= 0 {
			withoutScheme = withoutScheme[atIdx+1:]
		}
		slashIdx := strings.Index(withoutScheme, "/")
		if slashIdx <= 0 || slashIdx >= len(withoutScheme)-1 {
			return ""
		}
		host := withoutScheme[:slashIdx]
		path := strings.Trim(withoutScheme[slashIdx+1:], "/")
		path = strings.TrimSuffix(path, ".git")
		if host == "" || path == "" {
			return ""
		}
		return "https://" + host + "/" + path
	}
	if strings.HasPrefix(trimmed, "git://") {
		withoutScheme := strings.TrimPrefix(trimmed, "git://")
		slashIdx := strings.Index(withoutScheme, "/")
		if slashIdx <= 0 || slashIdx >= len(withoutScheme)-1 {
			return ""
		}
		host := withoutScheme[:slashIdx]
		path := strings.Trim(withoutScheme[slashIdx+1:], "/")
		path = strings.TrimSuffix(path, ".git")
		if host == "" || path == "" {
			return ""
		}
		return "https://" + host + "/" + path
	}
	if strings.Contains(trimmed, "@") && strings.Contains(trimmed, ":") && !strings.Contains(trimmed, "://") {
		afterUser := trimmed
		if atIdx := strings.LastIndex(trimmed, "@"); atIdx >= 0 {
			afterUser = trimmed[atIdx+1:]
		}
		parts := strings.SplitN(afterUser, ":", 2)
		if len(parts) != 2 {
			return ""
		}
		host := strings.TrimSpace(parts[0])
		path := strings.Trim(strings.TrimSpace(parts[1]), "/")
		path = strings.TrimSuffix(path, ".git")
		if host == "" || path == "" {
			return ""
		}
		return "https://" + host + "/" + path
	}
	return ""
}

func loadGitRemoteUrls(ctx context.Context, repoPath string) (string, string) {
	remoteUrl, remoteErr := runVcsCommand(ctx, repoPath, "git", "remote", "get-url", "origin")
	if remoteErr != nil || strings.TrimSpace(remoteUrl) == "" {
		remotesOut, remotesErr := runVcsCommand(ctx, repoPath, "git", "remote")
		if remotesErr == nil && strings.TrimSpace(remotesOut) != "" {
			for _, remoteName := range strings.Split(remotesOut, "\n") {
				remoteName = strings.TrimSpace(remoteName)
				if remoteName == "" {
					continue
				}
				candidate, candidateErr := runVcsCommand(ctx, repoPath, "git", "remote", "get-url", remoteName)
				if candidateErr == nil && strings.TrimSpace(candidate) != "" {
					remoteUrl = candidate
					break
				}
			}
		}
	}
	remoteUrl = strings.TrimSpace(remoteUrl)
	if remoteUrl == "" {
		return "", ""
	}
	return remoteUrl, normalizeRepositoryBrowseUrl(remoteUrl)
}

func loadSvnRemoteUrls(ctx context.Context, repoPath string) (string, string) {
	remoteUrl, remoteErr := runVcsCommand(ctx, repoPath, "svn", "info", "--show-item", "url")
	if remoteErr != nil {
		return "", ""
	}
	remoteUrl = strings.TrimSpace(remoteUrl)
	if remoteUrl == "" {
		return "", ""
	}
	browseUrl := normalizeRepositoryBrowseUrl(remoteUrl)
	if browseUrl == "" {
		browseUrl = remoteUrl
	}
	return remoteUrl, browseUrl
}

func parseGitCommits(logOut string) []wshrpc.VcsCommitInfo {
	records := strings.Split(logOut, "\x1e")
	commits := make([]wshrpc.VcsCommitInfo, 0, len(records))
	for _, record := range records {
		trimmed := strings.TrimSpace(record)
		if trimmed == "" {
			continue
		}
		fields := strings.Split(trimmed, "\x1f")
		if len(fields) < 4 {
			continue
		}
		commit := wshrpc.VcsCommitInfo{
			Hash:    fields[0],
			Author:  fields[1],
			Date:    fields[2],
			Subject: fields[3],
		}
		// optional trailing fields (authoremail / parents / refs) keep the
		// four legacy fields stable so mixed old/new callers still parse
		if len(fields) > 4 {
			commit.AuthorEmail = fields[4]
		}
		if len(fields) > 5 {
			commit.Parents = splitNonEmpty(fields[5], " ")
		}
		if len(fields) > 6 {
			commit.Refs = splitNonEmpty(fields[6], ",")
		}
		commits = append(commits, commit)
	}
	return commits
}

// splitNonEmpty splits raw on sep and drops empty/whitespace-only tokens.
func splitNonEmpty(raw string, sep string) []string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.Split(raw, sep)
	values := make([]string, 0, len(parts))
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed != "" {
			values = append(values, trimmed)
		}
	}
	if len(values) == 0 {
		return nil
	}
	return values
}

func toRepoRelativePath(repoPath string, filePath string) string {
	trimmed := strings.TrimSpace(strings.Trim(normalizeVcsInputPath(filePath), "\""))
	if trimmed == "" {
		return ""
	}
	if expanded, err := wavebase.ExpandHomeDir(trimmed); err == nil {
		trimmed = expanded
	}
	cleanPath := filepath.Clean(trimmed)
	if filepath.IsAbs(cleanPath) {
		relPath, err := filepath.Rel(repoPath, cleanPath)
		if err == nil && relPath == "." {
			return ""
		}
		if err == nil && !strings.HasPrefix(relPath, "..") {
			return filepath.ToSlash(relPath)
		}
	}
	return filepath.ToSlash(cleanPath)
}

func loadGitCommitsWithOffset(ctx context.Context, repoPath string, filePath string, limit int, offset int) ([]wshrpc.VcsCommitInfo, error) {
	if limit <= 0 {
		limit = DefaultVcsCommitLimit
	}
	if limit > MaxVcsCommitScanLimit {
		limit = MaxVcsCommitScanLimit
	}
	if offset < 0 {
		offset = 0
	}
	args := []string{
		"log",
		"--date=iso-strict",
		"--pretty=format:%H%x1f%an%x1f%ad%x1f%s%x1f%ae%x1f%P%x1f%D%x1e",
		"-n",
		strconv.Itoa(limit),
	}
	if offset > 0 {
		args = append(args, "--skip", strconv.Itoa(offset))
	}
	relPath := toRepoRelativePath(repoPath, filePath)
	if relPath != "" {
		args = append(args, "--", relPath)
	}
	out, err := runVcsCommand(ctx, repoPath, "git", args...)
	if err != nil {
		return nil, err
	}
	return parseGitCommits(out), nil
}

func loadGitCommits(ctx context.Context, repoPath string, filePath string, limit int) ([]wshrpc.VcsCommitInfo, error) {
	return loadGitCommitsWithOffset(ctx, repoPath, filePath, limit, 0)
}

func parseSvnCommits(logOut string) ([]wshrpc.VcsCommitInfo, error) {
	var parsed svnLogXML
	if err := xml.Unmarshal([]byte(logOut), &parsed); err != nil {
		return nil, fmt.Errorf("cannot parse svn log xml: %w", err)
	}
	commits := make([]wshrpc.VcsCommitInfo, 0, len(parsed.Entries))
	for _, entry := range parsed.Entries {
		subject := strings.TrimSpace(entry.Message)
		if idx := strings.Index(subject, "\n"); idx >= 0 {
			subject = subject[:idx]
		}
		commits = append(commits, wshrpc.VcsCommitInfo{
			Hash:    entry.Revision,
			Author:  strings.TrimSpace(entry.Author),
			Date:    strings.TrimSpace(entry.Date),
			Subject: subject,
		})
	}
	return commits, nil
}

func loadSvnCommits(ctx context.Context, repoPath string, filePath string, limit int) ([]wshrpc.VcsCommitInfo, error) {
	if limit <= 0 {
		limit = DefaultVcsCommitLimit
	}
	if limit > MaxVcsCommitScanLimit {
		limit = MaxVcsCommitScanLimit
	}
	args := []string{"log", "--xml", "-l", strconv.Itoa(limit)}
	relPath := toRepoRelativePath(repoPath, filePath)
	if relPath != "" {
		args = append(args, "--", relPath)
	}
	out, err := runSvnLogXMLCommand(ctx, repoPath, args...)
	if err != nil {
		return nil, err
	}
	return parseSvnCommits(out)
}

func parseCommitFilterTime(val string, endOfDay bool) (*time.Time, error) {
	trimmed := strings.TrimSpace(val)
	if trimmed == "" {
		return nil, nil
	}
	layouts := []string{
		time.RFC3339Nano,
		time.RFC3339,
		"2006-01-02 15:04:05",
		"2006-01-02",
	}
	for _, layout := range layouts {
		parsed, err := time.Parse(layout, trimmed)
		if err != nil {
			continue
		}
		if layout == "2006-01-02" {
			if endOfDay {
				parsed = parsed.Add(24*time.Hour - time.Nanosecond)
			}
		}
		return &parsed, nil
	}
	return nil, fmt.Errorf("invalid time format %q", val)
}

func parseCommitDate(dateStr string) *time.Time {
	trimmed := strings.TrimSpace(dateStr)
	if trimmed == "" {
		return nil
	}
	layouts := []string{
		time.RFC3339Nano,
		time.RFC3339,
		"2006-01-02 15:04:05 -0700",
		"2006-01-02 15:04:05",
	}
	for _, layout := range layouts {
		parsed, err := time.Parse(layout, trimmed)
		if err == nil {
			return &parsed
		}
	}
	return nil
}

func commitMatchesTimeRange(commit wshrpc.VcsCommitInfo, sinceTime *time.Time, untilTime *time.Time) bool {
	if sinceTime == nil && untilTime == nil {
		return true
	}
	commitTime := parseCommitDate(commit.Date)
	if commitTime == nil {
		return false
	}
	if sinceTime != nil && commitTime.Before(*sinceTime) {
		return false
	}
	if untilTime != nil && commitTime.After(*untilTime) {
		return false
	}
	return true
}

func commitMatchesKeyword(commit wshrpc.VcsCommitInfo, keyword string) bool {
	trimmedKeyword := strings.TrimSpace(strings.ToLower(keyword))
	if trimmedKeyword == "" {
		return true
	}
	return strings.Contains(strings.ToLower(commit.Hash), trimmedKeyword) ||
		strings.Contains(strings.ToLower(commit.Author), trimmedKeyword) ||
		strings.Contains(strings.ToLower(commit.Subject), trimmedKeyword) ||
		strings.Contains(strings.ToLower(commit.Date), trimmedKeyword)
}

func filterAndPaginateCommits(
	commits []wshrpc.VcsCommitInfo,
	offset int,
	limit int,
	sinceTime *time.Time,
	untilTime *time.Time,
	keyword string,
) ([]wshrpc.VcsCommitInfo, bool) {
	filtered := make([]wshrpc.VcsCommitInfo, 0, len(commits))
	for _, commit := range commits {
		if !commitMatchesTimeRange(commit, sinceTime, untilTime) {
			continue
		}
		if !commitMatchesKeyword(commit, keyword) {
			continue
		}
		filtered = append(filtered, commit)
	}
	if offset < 0 {
		offset = 0
	}
	if limit <= 0 {
		limit = DefaultVcsCommitLimit
	}
	if offset >= len(filtered) {
		return []wshrpc.VcsCommitInfo{}, false
	}
	end := offset + limit
	if end > len(filtered) {
		end = len(filtered)
	}
	hasMore := end < len(filtered)
	return filtered[offset:end], hasMore
}

func loadGitCommitsForQuery(
	ctx context.Context,
	repoPath string,
	limit int,
	offset int,
	since string,
	until string,
	keyword string,
) ([]wshrpc.VcsCommitInfo, bool, error) {
	if limit <= 0 {
		limit = DefaultVcsCommitLimit
	}
	if limit > 500 {
		limit = 500
	}
	if offset < 0 {
		offset = 0
	}
	sinceTime, err := parseCommitFilterTime(since, false)
	if err != nil {
		return nil, false, err
	}
	untilTime, err := parseCommitFilterTime(until, true)
	if err != nil {
		return nil, false, err
	}
	trimmedKeyword := strings.TrimSpace(keyword)
	if sinceTime == nil && untilTime == nil && trimmedKeyword == "" {
		rawCommits, err := loadGitCommitsWithOffset(ctx, repoPath, "", limit+1, offset)
		if err != nil {
			return nil, false, err
		}
		hasMore := len(rawCommits) > limit
		if hasMore {
			rawCommits = rawCommits[:limit]
		}
		return rawCommits, hasMore, nil
	}
	scanLimit := offset + limit + 1
	if scanLimit < 500 {
		scanLimit = 500
	}
	if scanLimit > MaxVcsCommitScanLimit {
		scanLimit = MaxVcsCommitScanLimit
	}
	rawCommits, err := loadGitCommits(ctx, repoPath, "", scanLimit)
	if err != nil {
		return nil, false, err
	}
	filteredCommits, hasMore := filterAndPaginateCommits(rawCommits, offset, limit, sinceTime, untilTime, trimmedKeyword)
	return filteredCommits, hasMore, nil
}

func loadSvnCommitsForQuery(
	ctx context.Context,
	repoPath string,
	limit int,
	offset int,
	since string,
	until string,
	keyword string,
) ([]wshrpc.VcsCommitInfo, bool, error) {
	if limit <= 0 {
		limit = DefaultVcsCommitLimit
	}
	if limit > 500 {
		limit = 500
	}
	if offset < 0 {
		offset = 0
	}
	sinceTime, err := parseCommitFilterTime(since, false)
	if err != nil {
		return nil, false, err
	}
	untilTime, err := parseCommitFilterTime(until, true)
	if err != nil {
		return nil, false, err
	}
	scanLimit := offset + limit + 1
	if sinceTime != nil || untilTime != nil || strings.TrimSpace(keyword) != "" {
		if scanLimit < 500 {
			scanLimit = 500
		}
	}
	if scanLimit > MaxVcsCommitScanLimit {
		scanLimit = MaxVcsCommitScanLimit
	}
	rawCommits, err := loadSvnCommits(ctx, repoPath, "", scanLimit)
	if err != nil {
		return nil, false, err
	}
	filteredCommits, hasMore := filterAndPaginateCommits(rawCommits, offset, limit, sinceTime, untilTime, keyword)
	return filteredCommits, hasMore, nil
}

func parseGitCommitFiles(nameStatusOut string) []wshrpc.VcsCommitFileInfo {
	files := make([]wshrpc.VcsCommitFileInfo, 0)
	for _, rawLine := range strings.Split(nameStatusOut, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}
		fields := strings.Split(line, "\t")
		if len(fields) < 2 {
			continue
		}
		code := strings.TrimSpace(fields[0])
		filePath := strings.TrimSpace(fields[len(fields)-1])
		filePath = decodeGitPathToken(filePath)
		filePath = filepath.ToSlash(filePath)
		if filePath == "" {
			continue
		}
		files = append(files, wshrpc.VcsCommitFileInfo{
			Path: filePath,
			Code: code,
		})
	}
	sort.Slice(files, func(i, j int) bool {
		return files[i].Path < files[j].Path
	})
	return files
}

// parseGitNumstat parses `git show --numstat --pretty=format:` output
// ("added\tdeleted\tpath" lines, "-" for binary files) into a path -> counts map.
// Renames ("{a => b}" brace or "old => new" full-rename forms) are skipped:
// only exact paths get counts so we never attach numbers to the wrong file.
func parseGitNumstat(numstatOut string) map[string][2]int {
	counts := make(map[string][2]int)
	for _, rawLine := range strings.Split(numstatOut, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}
		fields := strings.Split(line, "\t")
		if len(fields) != 3 {
			continue
		}
		filedPath := strings.TrimSpace(fields[2])
		if filedPath == "" || strings.Contains(filedPath, "=>") || strings.ContainsAny(filedPath, "{}") {
			continue
		}
		filedPath = decodeGitPathToken(filedPath)
		filedPath = filepath.ToSlash(filedPath)
		if filedPath == "" {
			continue
		}
		added, deleted := 0, 0
		if fields[0] != "-" {
			if value, err := strconv.Atoi(fields[0]); err == nil {
				added = value
			}
		}
		if fields[1] != "-" {
			if value, err := strconv.Atoi(fields[1]); err == nil {
				deleted = value
			}
		}
		counts[filedPath] = [2]int{added, deleted}
	}
	if len(counts) == 0 {
		return nil
	}
	return counts
}

func loadGitCommitFiles(ctx context.Context, repoPath string, revision string, filePath string) ([]wshrpc.VcsCommitFileInfo, error) {
	trimmedRevision := strings.TrimSpace(revision)
	if trimmedRevision == "" {
		return nil, fmt.Errorf("revision is required")
	}
	args := []string{"show", "--name-status", "--pretty=format:", trimmedRevision}
	relPath := toRepoRelativePath(repoPath, filePath)
	if relPath != "" {
		args = append(args, "--", relPath)
	}
	out, err := runVcsCommandRaw(ctx, repoPath, "git", args...)
	if err != nil {
		return nil, err
	}
	files := parseGitCommitFiles(out)
	if len(files) == 0 {
		return files, nil
	}
	// Second call: `--numstat` and `--name-status` are mutually exclusive diff
	// output formats, so line counts need their own invocation. Failure here is
	// non-fatal — the file list still works, stats just stay empty.
	numstatArgs := []string{"show", "--numstat", "--pretty=format:", trimmedRevision}
	if relPath != "" {
		numstatArgs = append(numstatArgs, "--", relPath)
	}
	if numstatOut, numstatErr := runVcsCommandRaw(ctx, repoPath, "git", numstatArgs...); numstatErr == nil {
		counts := parseGitNumstat(numstatOut)
		for index := range files {
			if counts == nil {
				break
			}
			if addedDeleted, ok := counts[files[index].Path]; ok {
				files[index].Added = addedDeleted[0]
				files[index].Deleted = addedDeleted[1]
			}
		}
	}
	return files, nil
}

func parseSvnCommitFiles(repoPath string, summarizeOut string) []wshrpc.VcsCommitFileInfo {
	files := make([]wshrpc.VcsCommitFileInfo, 0)
	for _, rawLine := range strings.Split(summarizeOut, "\n") {
		line := strings.TrimRight(rawLine, "\r")
		if strings.TrimSpace(line) == "" {
			continue
		}
		code := strings.TrimSpace(string(line[0]))
		filePath := strings.TrimSpace(line[1:])
		filePath = toRepoRelativePath(repoPath, filePath)
		if filePath == "" {
			continue
		}
		files = append(files, wshrpc.VcsCommitFileInfo{
			Path: filePath,
			Code: code,
		})
	}
	sort.Slice(files, func(i, j int) bool {
		return files[i].Path < files[j].Path
	})
	return files
}

func loadSvnCommitFiles(ctx context.Context, repoPath string, revision string, filePath string) ([]wshrpc.VcsCommitFileInfo, error) {
	trimmedRevision := strings.TrimSpace(revision)
	if strings.HasPrefix(trimmedRevision, "r") {
		trimmedRevision = strings.TrimPrefix(trimmedRevision, "r")
	}
	if trimmedRevision == "" {
		return nil, fmt.Errorf("revision is required")
	}
	args := []string{"diff", "--summarize", "-c", trimmedRevision}
	relPath := toRepoRelativePath(repoPath, filePath)
	if relPath != "" {
		args = append(args, relPath)
	}
	out, err := runVcsCommandRaw(ctx, repoPath, "svn", args...)
	if err != nil {
		return nil, err
	}
	return parseSvnCommitFiles(repoPath, out), nil
}

func normalizeCommitPaths(repoPath string, files []string) []string {
	uniquePaths := make(map[string]struct{})
	for _, filePath := range files {
		relPath := toRepoRelativePath(repoPath, filePath)
		if relPath == "" || relPath == "." {
			continue
		}
		uniquePaths[relPath] = struct{}{}
	}
	normalized := make([]string, 0, len(uniquePaths))
	for path := range uniquePaths {
		normalized = append(normalized, path)
	}
	sort.Strings(normalized)
	return normalized
}

func commitGit(ctx context.Context, repoPath string, message string, files []string) (string, error) {
	if len(files) == 0 {
		return "", fmt.Errorf("no files selected")
	}
	addArgs := append([]string{"add", "--"}, files...)
	if _, err := runVcsCommandLogged(ctx, repoPath, "git", addArgs...); err != nil {
		return "", err
	}
	commitArgs := append([]string{"commit", "-m", message, "--"}, files...)
	out, err := runVcsCommandLogged(ctx, repoPath, "git", commitArgs...)
	if err != nil {
		return out, err
	}
	return out, nil
}

func commitSvn(ctx context.Context, repoPath string, message string, files []string) (string, error) {
	if len(files) == 0 {
		return "", fmt.Errorf("no files selected")
	}
	addArgs := append([]string{"add", "--force"}, files...)
	_, _ = runVcsCommandLogged(ctx, repoPath, "svn", addArgs...)
	commitArgs := append([]string{"commit", "-m", message}, files...)
	out, err := runVcsCommandLogged(ctx, repoPath, "svn", commitArgs...)
	if err != nil {
		return out, err
	}
	return out, nil
}

func loadSvnRepositoryInfo(ctx context.Context, repoRoot string, statusLimit int) wshrpc.VcsRepositoryInfo {
	repoInfo := makeRepoInfo("svn", repoRoot)
	branch, status, statusErr := loadSvnRepoState(ctx, repoRoot, statusLimit)
	remoteUrl, browseUrl := loadSvnRemoteUrls(ctx, repoRoot)
	repoInfo.Branch = branch
	repoInfo.RemoteUrl = remoteUrl
	repoInfo.BrowseUrl = browseUrl
	repoInfo.Remote = loadSvnRemoteState(ctx, repoRoot, statusLimit)
	repoInfo.Status = status
	if statusErr != nil {
		repoInfo.StatusErr = statusErr.Error()
	}
	return repoInfo
}

func loadGitRepositoryInfo(ctx context.Context, repoRoot string, statusLimit int) wshrpc.VcsRepositoryInfo {
	repoInfo := makeRepoInfo("git", repoRoot)
	// The state snapshot (one merged `git status --porcelain=v2 --branch`) and
	// the remote URL lookup are independent spawn chains: run them concurrently
	// instead of one after the other.
	var (
		snapshot    gitSnapshot
		snapshotErr error
		remoteUrl   string
		browseUrl   string
	)
	var waitGroup sync.WaitGroup
	waitGroup.Add(2)
	go func() {
		defer waitGroup.Done()
		snapshot, snapshotErr = loadGitSnapshot(ctx, repoRoot, statusLimit)
	}()
	go func() {
		defer waitGroup.Done()
		remoteUrl, browseUrl = loadGitRemoteUrls(ctx, repoRoot)
	}()
	waitGroup.Wait()
	repoInfo.RemoteUrl = remoteUrl
	repoInfo.BrowseUrl = browseUrl
	if snapshotErr == nil {
		repoInfo.Branch = snapshot.Branch
		repoInfo.Status = snapshot.Statuses
		repoInfo.Remote = loadGitRemoteStateFromSnapshot(ctx, repoRoot, snapshot, 20)
		return repoInfo
	}
	// Merged call failed: fall back to the pre-merge probe path.
	branch, status, statusErr := loadGitRepoStateWithProbes(ctx, repoRoot, statusLimit)
	repoInfo.Branch = branch
	repoInfo.Status = status
	repoInfo.Remote = loadGitRemoteStateWithProbes(ctx, repoRoot, 20)
	if statusErr != nil {
		repoInfo.StatusErr = statusErr.Error()
	}
	return repoInfo
}

func loadVcsRepositoryInfo(ctx context.Context, repoRoot detectedRepoRoot, statusLimit int) wshrpc.VcsRepositoryInfo {
	switch repoRoot.RepoType {
	case "git":
		return loadGitRepositoryInfo(ctx, repoRoot.RootPath, statusLimit)
	case "svn":
		return loadSvnRepositoryInfo(ctx, repoRoot.RootPath, statusLimit)
	default:
		return makeRepoInfo(repoRoot.RepoType, repoRoot.RootPath)
	}
}

func (impl *ServerImpl) RemoteVcsRepositoriesCommand(ctx context.Context, data wshrpc.CommandRemoteVcsRepositoriesData) (*wshrpc.RemoteVcsRepositoriesRtnData, error) {
	basePath, err := normalizeVcsBasePath(data.Path)
	if err != nil {
		return nil, err
	}
	statusLimit := data.StatusLimit
	if statusLimit <= 0 {
		statusLimit = DefaultVcsStatusLimit
	}
	if statusLimit > 2000 {
		statusLimit = 2000
	}
	scanDepth := data.ScanDepth
	if scanDepth <= 0 {
		scanDepth = DefaultVcsScanDepth
	}
	repoRoots := detectRepoRoots(ctx, basePath, scanDepth, data.IncludeParent)
	repositories := make([]wshrpc.VcsRepositoryInfo, len(repoRoots))
	if len(repoRoots) > 0 {
		// Repositories are independent, so inspect them through a bounded
		// concurrency pool instead of one long serial chain.
		var waitGroup sync.WaitGroup
		semaphore := make(chan struct{}, vcsRepoScanConcurrency)
		for idx, repoRoot := range repoRoots {
			waitGroup.Add(1)
			go func(idx int, repoRoot detectedRepoRoot) {
				defer waitGroup.Done()
				semaphore <- struct{}{}
				defer func() { <-semaphore }()
				repositories[idx] = loadVcsRepositoryInfo(ctx, repoRoot, statusLimit)
			}(idx, repoRoot)
		}
		waitGroup.Wait()
	}
	sort.Slice(repositories, func(i, j int) bool {
		if repositories[i].RootPath != repositories[j].RootPath {
			return repositories[i].RootPath < repositories[j].RootPath
		}
		return repositories[i].RepoType < repositories[j].RepoType
	})
	return &wshrpc.RemoteVcsRepositoriesRtnData{
		BasePath:     basePath,
		Repositories: repositories,
	}, nil
}

// resolvePathRepoRoots resolves the git/svn roots for a path without redundant
// probes: a .git marker pins the git root and makes the svn probe dead weight
// (two failing `svn info` processes per resolve inside every git checkout);
// otherwise the two independent probes run concurrently.
func resolvePathRepoRoots(ctx context.Context, basePath string) (string, string) {
	if hasVcsMarkerEntry(basePath, ".git") {
		return normalizeRepoRootPath(basePath), ""
	}
	if hasVcsMarkerEntry(basePath, ".svn") {
		return detectGitRoot(ctx, basePath), normalizeRepoRootPath(basePath)
	}
	return detectGitAndSvnRoots(ctx, basePath)
}

func (impl *ServerImpl) RemoteVcsResolvePathCommand(ctx context.Context, data wshrpc.CommandRemoteVcsResolvePathData) (*wshrpc.RemoteVcsResolvePathRtnData, error) {
	result := &wshrpc.RemoteVcsResolvePathRtnData{
		Path: strings.TrimSpace(data.Path),
	}
	basePath, err := normalizeVcsBasePath(data.Path)
	if err != nil {
		result.Error = err.Error()
		log.Printf("[vcsresolve] normalize failed path=%q err=%v", data.Path, err)
		return result, nil
	}
	result.BasePath = basePath
	gitRoot, svnRoot := resolvePathRepoRoots(ctx, basePath)
	resolvedRepos := buildResolvedRepoRoots(gitRoot, svnRoot)
	if len(resolvedRepos) == 0 {
		log.Printf("[vcsresolve] no repo path=%q base=%q git=%q svn=%q", data.Path, basePath, gitRoot, svnRoot)
		return result, nil
	}
	result.Matched = true
	result.Repositories = make([]wshrpc.VcsRepositoryInfo, 0, len(resolvedRepos))
	for _, resolvedRepo := range resolvedRepos {
		result.Repositories = append(result.Repositories, makeRepoInfo(resolvedRepo.RepoType, resolvedRepo.RootPath))
	}
	firstRepo := result.Repositories[0]
	result.RepoType = firstRepo.RepoType
	result.RepoPath = firstRepo.RootPath
	result.RepoId = firstRepo.RepoId
	result.RepoName = firstRepo.Name
	log.Printf("[vcsresolve] matched path=%q base=%q repos=%v git=%q svn=%q", data.Path, basePath, result.Repositories, gitRoot, svnRoot)
	return result, nil
}

func (impl *ServerImpl) RemoteVcsCommitsCommand(ctx context.Context, data wshrpc.CommandRemoteVcsCommitsData) (*wshrpc.RemoteVcsCommitsRtnData, error) {
	repoPath, err := normalizeVcsBasePath(data.RepoPath)
	if err != nil {
		return nil, err
	}
	repoType := strings.ToLower(strings.TrimSpace(data.RepoType))
	if repoType == "" {
		repoType = detectRepoType(ctx, repoPath)
	}
	if repoType != "git" && repoType != "svn" {
		return nil, fmt.Errorf("unsupported repo type %q", repoType)
	}
	limit := data.Limit
	if limit <= 0 {
		limit = DefaultVcsCommitLimit
	}
	if limit > 500 {
		limit = 500
	}
	offset := data.Offset
	if offset < 0 {
		offset = 0
	}
	var commits []wshrpc.VcsCommitInfo
	var hasMore bool
	switch repoType {
	case "git":
		commits, hasMore, err = loadGitCommitsForQuery(ctx, repoPath, limit, offset, data.Since, data.Until, data.Keyword)
	case "svn":
		commits, hasMore, err = loadSvnCommitsForQuery(ctx, repoPath, limit, offset, data.Since, data.Until, data.Keyword)
	}
	if err != nil {
		return nil, err
	}
	return &wshrpc.RemoteVcsCommitsRtnData{
		RepoPath: repoPath,
		RepoType: repoType,
		Commits:  commits,
		Offset:   offset,
		Limit:    limit,
		HasMore:  hasMore,
	}, nil
}

func (impl *ServerImpl) RemoteVcsCommitFilesCommand(
	ctx context.Context,
	data wshrpc.CommandRemoteVcsCommitFilesData,
) (*wshrpc.RemoteVcsCommitFilesRtnData, error) {
	repoPath, err := normalizeVcsBasePath(data.RepoPath)
	if err != nil {
		return nil, err
	}
	repoType := strings.ToLower(strings.TrimSpace(data.RepoType))
	if repoType == "" {
		repoType = detectRepoType(ctx, repoPath)
	}
	if repoType != "git" && repoType != "svn" {
		return nil, fmt.Errorf("unsupported repo type %q", repoType)
	}
	revision := strings.TrimSpace(data.Revision)
	if revision == "" {
		return nil, fmt.Errorf("revision is required")
	}
	filePath := strings.TrimSpace(data.FilePath)
	var files []wshrpc.VcsCommitFileInfo
	switch repoType {
	case "git":
		files, err = loadGitCommitFiles(ctx, repoPath, revision, filePath)
	case "svn":
		files, err = loadSvnCommitFiles(ctx, repoPath, revision, filePath)
	}
	if err != nil {
		return nil, err
	}
	return &wshrpc.RemoteVcsCommitFilesRtnData{
		RepoPath: repoPath,
		RepoType: repoType,
		Revision: revision,
		Files:    files,
	}, nil
}

func (impl *ServerImpl) RemoteVcsCommitCommand(ctx context.Context, data wshrpc.CommandRemoteVcsCommitData) (*wshrpc.RemoteVcsCommitRtnData, error) {
	repoPath, err := normalizeVcsBasePath(data.RepoPath)
	if err != nil {
		return nil, err
	}
	repoType := strings.ToLower(strings.TrimSpace(data.RepoType))
	if repoType == "" {
		repoType = detectRepoType(ctx, repoPath)
	}
	if repoType != "git" && repoType != "svn" {
		return nil, fmt.Errorf("unsupported repo type %q", repoType)
	}
	commitMessage := strings.TrimSpace(data.Message)
	if commitMessage == "" {
		return &wshrpc.RemoteVcsCommitRtnData{
			Success: false,
			Error:   "commit message is required",
		}, nil
	}
	files := normalizeCommitPaths(repoPath, data.Files)
	if len(files) == 0 {
		return &wshrpc.RemoteVcsCommitRtnData{
			Success: false,
			Error:   "no files selected for commit",
		}, nil
	}
	var output string
	switch repoType {
	case "git":
		output, err = commitGit(ctx, repoPath, commitMessage, files)
	case "svn":
		output, err = commitSvn(ctx, repoPath, commitMessage, files)
	}
	if err != nil {
		return &wshrpc.RemoteVcsCommitRtnData{
			Success: false,
			Output:  output,
			Error:   err.Error(),
		}, nil
	}
	return &wshrpc.RemoteVcsCommitRtnData{
		Success: true,
		Output:  output,
	}, nil
}

func (impl *ServerImpl) RemoteVcsSyncCommand(ctx context.Context, data wshrpc.CommandRemoteVcsSyncData) (*wshrpc.RemoteVcsSyncRtnData, error) {
	repoPath, err := normalizeVcsBasePath(data.RepoPath)
	if err != nil {
		return nil, err
	}
	repoType := strings.ToLower(strings.TrimSpace(data.RepoType))
	if repoType == "" {
		repoType = detectRepoType(ctx, repoPath)
	}
	if repoType != "git" && repoType != "svn" {
		return nil, fmt.Errorf("unsupported repo type %q", repoType)
	}

	var output string
	action := strings.ToLower(strings.TrimSpace(data.Action))
	if action == "" {
		if repoType == "svn" {
			action = "update"
		} else {
			action = "pull"
		}
	}
	defaultOutput := ""
	switch repoType {
	case "git":
		switch action {
		case "fetch":
			output, err = runVcsCommandRawLogged(ctx, repoPath, "git", "fetch", "--prune")
			defaultOutput = "Fetch completed."
		case "pull":
			output, err = runVcsCommandRawLogged(ctx, repoPath, "git", "pull", "--ff-only")
			defaultOutput = "Pull completed."
		case "push":
			output, err = runVcsCommandRawLogged(ctx, repoPath, "git", "push")
			defaultOutput = "Push completed."
		default:
			return &wshrpc.RemoteVcsSyncRtnData{
				Success: false,
				Error:   fmt.Sprintf("unsupported git sync action %q", action),
			}, nil
		}
	case "svn":
		switch action {
		case "update":
			output, err = runVcsCommandRawLogged(ctx, repoPath, "svn", "update", "--accept", "postpone", "--non-interactive")
			defaultOutput = "Update completed."
		case "fetch":
			_, err = runSvnRemoteStatusXMLCommand(ctx, repoPath)
			output = ""
			defaultOutput = "Remote status checked."
		default:
			return &wshrpc.RemoteVcsSyncRtnData{
				Success: false,
				Error:   fmt.Sprintf("unsupported svn sync action %q", action),
			}, nil
		}
	}
	if err != nil {
		return &wshrpc.RemoteVcsSyncRtnData{
			Success: false,
			Output:  strings.TrimSpace(output),
			Error:   err.Error(),
		}, nil
	}
	trimmedOutput := strings.TrimSpace(output)
	if trimmedOutput == "" {
		trimmedOutput = defaultOutput
	}
	return &wshrpc.RemoteVcsSyncRtnData{
		Success: true,
		Output:  trimmedOutput,
	}, nil
}

func (impl *ServerImpl) RemoteVcsFileHistoryCommand(ctx context.Context, data wshrpc.CommandRemoteVcsFileHistoryData) (*wshrpc.RemoteVcsFileHistoryRtnData, error) {
	repoPath, err := normalizeVcsBasePath(data.RepoPath)
	if err != nil {
		return nil, err
	}
	repoType := strings.ToLower(strings.TrimSpace(data.RepoType))
	if repoType == "" {
		repoType = detectRepoType(ctx, repoPath)
	}
	if repoType != "git" && repoType != "svn" {
		return nil, fmt.Errorf("unsupported repo type %q", repoType)
	}
	filePath := strings.TrimSpace(data.FilePath)
	if filePath == "" {
		return nil, fmt.Errorf("filepath is required")
	}
	limit := data.Limit
	if limit <= 0 {
		limit = DefaultVcsCommitLimit
	}
	var commits []wshrpc.VcsCommitInfo
	switch repoType {
	case "git":
		commits, err = loadGitCommits(ctx, repoPath, filePath, limit)
	case "svn":
		commits, err = loadSvnCommits(ctx, repoPath, filePath, limit)
	}
	if err != nil {
		return nil, err
	}
	return &wshrpc.RemoteVcsFileHistoryRtnData{
		RepoPath: repoPath,
		RepoType: repoType,
		FilePath: toRepoRelativePath(repoPath, filePath),
		Commits:  commits,
	}, nil
}

func loadGitDiff(ctx context.Context, repoPath string, filePath string, revision string) (string, error) {
	relPath := toRepoRelativePath(repoPath, filePath)
	if relPath == "" {
		return "", fmt.Errorf("filepath is required")
	}
	var out string
	var err error
	if strings.TrimSpace(revision) == "" {
		out, err = runVcsCommandRaw(ctx, repoPath, "git", "diff", "HEAD", "--", relPath)
	} else {
		out, err = runVcsCommandRaw(ctx, repoPath, "git", "show", "--pretty=format:", revision, "--", relPath)
	}
	if err != nil {
		return "", err
	}
	return out, nil
}

func loadSvnDiff(ctx context.Context, repoPath string, filePath string, revision string) (string, error) {
	relPath := toRepoRelativePath(repoPath, filePath)
	if relPath == "" {
		return "", fmt.Errorf("filepath is required")
	}
	trimmedRev := strings.TrimSpace(revision)
	if strings.HasPrefix(trimmedRev, "r") {
		trimmedRev = strings.TrimPrefix(trimmedRev, "r")
	}
	var out string
	var err error
	if trimmedRev == "" {
		out, err = runVcsCommandRaw(ctx, repoPath, "svn", "diff", relPath)
	} else {
		out, err = runVcsCommandRaw(ctx, repoPath, "svn", "diff", "-c", trimmedRev, relPath)
	}
	if err != nil {
		return "", err
	}
	return out, nil
}

func makeStringPtr(val string) *string {
	return &val
}

func toRepoAbsolutePath(repoPath string, relPath string) (string, error) {
	nativeRel := filepath.Clean(filepath.FromSlash(relPath))
	if nativeRel == "." || nativeRel == ".." || strings.HasPrefix(nativeRel, ".."+string(os.PathSeparator)) {
		return "", fmt.Errorf("filepath %q escapes repository", relPath)
	}
	return filepath.Join(repoPath, nativeRel), nil
}

func normalizeTextContent(content string) (string, error) {
	if strings.ContainsRune(content, '\x00') {
		return "", errVcsNonTextContent
	}
	if !utf8.ValidString(content) {
		return "", errVcsNonTextContent
	}
	return content, nil
}

func readWorkingTreeTextFile(repoPath string, relPath string) (string, error) {
	absPath, err := toRepoAbsolutePath(repoPath, relPath)
	if err != nil {
		return "", err
	}
	data, err := os.ReadFile(absPath)
	if err != nil {
		return "", err
	}
	if bytes.IndexByte(data, 0) >= 0 {
		return "", errVcsNonTextContent
	}
	if !utf8.Valid(data) {
		return "", errVcsNonTextContent
	}
	return string(data), nil
}

func isGitPathMissingError(err error) bool {
	if err == nil {
		return false
	}
	lowerErr := strings.ToLower(err.Error())
	return strings.Contains(lowerErr, "does not exist in") ||
		strings.Contains(lowerErr, "exists on disk, but not in") ||
		strings.Contains(lowerErr, "unknown revision or path not in the working tree")
}

func isSvnPathMissingError(err error) bool {
	if err == nil {
		return false
	}
	lowerErr := strings.ToLower(err.Error())
	return strings.Contains(lowerErr, "non-existent") ||
		strings.Contains(lowerErr, "path not found") ||
		strings.Contains(lowerErr, "not under version control") ||
		strings.Contains(lowerErr, "e200009")
}

func isSvnNotFileError(err error) bool {
	if err == nil {
		return false
	}
	return strings.Contains(strings.ToLower(err.Error()), "e200009")
}

func loadGitFileAtRevision(ctx context.Context, repoPath string, relPath string, revision string) (string, error) {
	showSpec := fmt.Sprintf("%s:%s", revision, relPath)
	out, err := runVcsCommandRaw(ctx, repoPath, "git", "show", showSpec)
	if err != nil {
		return "", err
	}
	return normalizeTextContent(out)
}

func loadSvnFileAtRevision(ctx context.Context, repoPath string, relPath string, revision string) (string, error) {
	out, err := runVcsCommandRaw(ctx, repoPath, "svn", "cat", "-r", revision, relPath)
	if err != nil {
		return "", err
	}
	return normalizeTextContent(out)
}

func loadGitDiffContentPair(ctx context.Context, repoPath string, filePath string, revision string) (*string, *string) {
	relPath := toRepoRelativePath(repoPath, filePath)
	if relPath == "" {
		return nil, nil
	}
	trimmedRevision := strings.TrimSpace(revision)
	if trimmedRevision == "" {
		original, originalErr := loadGitFileAtRevision(ctx, repoPath, relPath, "HEAD")
		modified, modifiedErr := readWorkingTreeTextFile(repoPath, relPath)
		if isGitPathMissingError(originalErr) {
			original = ""
			originalErr = nil
		}
		if errors.Is(modifiedErr, os.ErrNotExist) {
			modified = ""
			modifiedErr = nil
		}
		if errors.Is(originalErr, errVcsNonTextContent) || errors.Is(modifiedErr, errVcsNonTextContent) {
			return nil, nil
		}
		if originalErr != nil || modifiedErr != nil {
			return nil, nil
		}
		return makeStringPtr(original), makeStringPtr(modified)
	}
	parentRevision := trimmedRevision + "^"
	original, originalErr := loadGitFileAtRevision(ctx, repoPath, relPath, parentRevision)
	modified, modifiedErr := loadGitFileAtRevision(ctx, repoPath, relPath, trimmedRevision)
	if isGitPathMissingError(originalErr) {
		original = ""
		originalErr = nil
	}
	if isGitPathMissingError(modifiedErr) {
		modified = ""
		modifiedErr = nil
	}
	if errors.Is(originalErr, errVcsNonTextContent) || errors.Is(modifiedErr, errVcsNonTextContent) {
		return nil, nil
	}
	if originalErr != nil || modifiedErr != nil {
		return nil, nil
	}
	return makeStringPtr(original), makeStringPtr(modified)
}

func parseSvnRevision(revision string) int {
	trimmed := strings.TrimSpace(revision)
	trimmed = strings.TrimPrefix(strings.ToLower(trimmed), "r")
	if trimmed == "" {
		return 0
	}
	parsed, err := strconv.Atoi(trimmed)
	if err != nil || parsed < 0 {
		return 0
	}
	return parsed
}

func loadSvnDiffContentPair(ctx context.Context, repoPath string, filePath string, revision string) (*string, *string) {
	relPath := toRepoRelativePath(repoPath, filePath)
	if relPath == "" {
		return nil, nil
	}
	trimmedRevision := strings.TrimSpace(revision)
	if trimmedRevision == "" {
		original, originalErr := loadSvnFileAtRevision(ctx, repoPath, relPath, "BASE")
		modified, modifiedErr := readWorkingTreeTextFile(repoPath, relPath)
		if isSvnPathMissingError(originalErr) {
			original = ""
			originalErr = nil
		}
		if errors.Is(modifiedErr, os.ErrNotExist) {
			modified = ""
			modifiedErr = nil
		}
		if errors.Is(originalErr, errVcsNonTextContent) || errors.Is(modifiedErr, errVcsNonTextContent) {
			return nil, nil
		}
		if originalErr != nil || modifiedErr != nil {
			return nil, nil
		}
		return makeStringPtr(original), makeStringPtr(modified)
	}
	revisionNum := parseSvnRevision(trimmedRevision)
	if revisionNum == 0 {
		return nil, nil
	}
	modified, modifiedErr := loadSvnFileAtRevision(ctx, repoPath, relPath, strconv.Itoa(revisionNum))
	if isSvnNotFileError(modifiedErr) {
		return nil, nil
	}
	if isSvnPathMissingError(modifiedErr) {
		modified = ""
		modifiedErr = nil
	}
	original := ""
	var originalErr error
	if revisionNum > 1 {
		original, originalErr = loadSvnFileAtRevision(ctx, repoPath, relPath, strconv.Itoa(revisionNum-1))
		if isSvnNotFileError(originalErr) {
			return nil, nil
		}
		if isSvnPathMissingError(originalErr) {
			original = ""
			originalErr = nil
		}
	}
	if errors.Is(originalErr, errVcsNonTextContent) || errors.Is(modifiedErr, errVcsNonTextContent) {
		return nil, nil
	}
	if originalErr != nil || modifiedErr != nil {
		return nil, nil
	}
	return makeStringPtr(original), makeStringPtr(modified)
}

func (impl *ServerImpl) RemoteVcsFileDiffCommand(ctx context.Context, data wshrpc.CommandRemoteVcsFileDiffData) (*wshrpc.RemoteVcsFileDiffRtnData, error) {
	repoPath, err := normalizeVcsBasePath(data.RepoPath)
	if err != nil {
		return nil, err
	}
	repoType := strings.ToLower(strings.TrimSpace(data.RepoType))
	if repoType == "" {
		repoType = detectRepoType(ctx, repoPath)
	}
	if repoType != "git" && repoType != "svn" {
		return nil, fmt.Errorf("unsupported repo type %q", repoType)
	}
	filePath := strings.TrimSpace(data.FilePath)
	if filePath == "" {
		return nil, fmt.Errorf("filepath is required")
	}
	revision := strings.TrimSpace(data.Revision)
	var diffText string
	var originalText *string
	var modifiedText *string
	switch repoType {
	case "git":
		diffText, err = loadGitDiff(ctx, repoPath, filePath, revision)
		originalText, modifiedText = loadGitDiffContentPair(ctx, repoPath, filePath, revision)
	case "svn":
		diffText, err = loadSvnDiff(ctx, repoPath, filePath, revision)
		originalText, modifiedText = loadSvnDiffContentPair(ctx, repoPath, filePath, revision)
	}
	if err != nil {
		return nil, err
	}
	return &wshrpc.RemoteVcsFileDiffRtnData{
		RepoPath: repoPath,
		RepoType: repoType,
		FilePath: toRepoRelativePath(repoPath, filePath),
		Diff:     diffText,
		Original: originalText,
		Modified: modifiedText,
	}, nil
}

func (impl *ServerImpl) RemoteVcsStatCommand(ctx context.Context, data wshrpc.CommandRemoteVcsStatData) (*wshrpc.RemoteVcsStatRtnData, error) {
	path, err := normalizeVcsBasePath(data.Path)
	if err != nil {
		return &wshrpc.RemoteVcsStatRtnData{Error: err.Error()}, nil
	}
	gitRoot := detectGitRoot(ctx, path)
	if gitRoot == "" {
		return &wshrpc.RemoteVcsStatRtnData{}, nil
	}
	// branch
	branch, _ := runVcsCommand(ctx, gitRoot, "git", "rev-parse", "--abbrev-ref", "HEAD")
	if branch == "HEAD" {
		shortHash, hashErr := runVcsCommand(ctx, gitRoot, "git", "rev-parse", "--short", "HEAD")
		if hashErr == nil && shortHash != "" {
			branch = "detached@" + shortHash
		}
	}
	// numstat: added/removed lines
	added := 0
	removed := 0
	numstat, numstatErr := runVcsCommand(ctx, gitRoot, "git", "diff", "--numstat", "HEAD")
	if numstatErr == nil {
		for _, line := range strings.Split(numstat, "\n") {
			if strings.TrimSpace(line) == "" {
				continue
			}
			parts := strings.SplitN(line, "\t", 3)
			if len(parts) < 3 {
				continue
			}
			// binary files show "-\t-\tpath"
			if parts[0] == "-" || parts[1] == "-" {
				continue
			}
			added += parseNumstatInt(parts[0])
			removed += parseNumstatInt(parts[1])
		}
	}
	// file count
	files := 0
	statusOut, _ := runVcsCommand(ctx, gitRoot, "git", "status", "--porcelain=1", "-uall")
	if statusOut != "" {
		for _, rawLine := range strings.Split(statusOut, "\n") {
			line := strings.TrimRight(rawLine, "\r")
			if len(line) >= 3 {
				files++
			}
		}
	}
	return &wshrpc.RemoteVcsStatRtnData{
		Branch:  branch,
		Added:   added,
		Removed: removed,
		Files:   files,
	}, nil
}

func parseNumstatInt(s string) int {
	n, err := strconv.Atoi(strings.TrimSpace(s))
	if err != nil {
		return 0
	}
	return n
}

func (impl *ServerImpl) RemoteVcsBranchListCommand(ctx context.Context, data wshrpc.CommandRemoteVcsBranchListData) (*wshrpc.RemoteVcsBranchListRtnData, error) {
	repoPath, err := normalizeVcsBasePath(data.RepoPath)
	if err != nil {
		return nil, err
	}
	repoType := strings.ToLower(strings.TrimSpace(data.RepoType))
	if repoType == "" {
		repoType = detectRepoType(ctx, repoPath)
	}
	if repoType != "git" {
		return &wshrpc.RemoteVcsBranchListRtnData{
			RepoPath: repoPath,
			RepoType: repoType,
			Error:    "branch listing only supported for git repositories",
		}, nil
	}

	result := &wshrpc.RemoteVcsBranchListRtnData{
		RepoPath: repoPath,
		RepoType: repoType,
	}

	// Get current branch
	currentBranch, currentErr := runVcsCommand(ctx, repoPath, "git", "rev-parse", "--abbrev-ref", "HEAD")
	if currentErr == nil {
		result.Current = strings.TrimSpace(currentBranch)
	}

	// List local branches with hash, ahead/behind
	localOut, localErr := runVcsCommand(ctx, repoPath, "git", "branch", "-vv", "--format=%(refname:short)\t%(objectname:short)\t%(upstream:trackshort)")
	if localErr == nil {
		for _, line := range strings.Split(localOut, "\n") {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			parts := strings.Split(line, "\t")
			if len(parts) < 2 {
				continue
			}
			branch := wshrpc.VcsBranchInfo{
				Name: strings.TrimSpace(parts[0]),
				Hash: strings.TrimSpace(parts[1]),
			}
			if branch.Name == result.Current {
				branch.IsCurrent = true
			}
			// Parse ahead/behind from trackshort
			if len(parts) >= 3 {
				track := strings.TrimSpace(parts[2])
				if strings.HasPrefix(track, "+") || strings.Contains(track, ">") {
					branch.Ahead = 1
				}
				if strings.HasPrefix(track, "-") || strings.Contains(track, "<") {
					branch.Behind = 1
				}
			}
			result.Local = append(result.Local, branch)
		}
	}

	// List remote branches
	remoteOut, remoteErr := runVcsCommand(ctx, repoPath, "git", "branch", "-r", "--format=%(refname:short)\t%(objectname:short)")
	if remoteErr == nil {
		for _, line := range strings.Split(remoteOut, "\n") {
			line = strings.TrimSpace(line)
			if line == "" || strings.Contains(line, "HEAD ->") {
				continue
			}
			parts := strings.Split(line, "\t")
			if len(parts) < 2 {
				continue
			}
			result.Remote = append(result.Remote, wshrpc.VcsBranchInfo{
				Name:     strings.TrimSpace(parts[0]),
				Hash:     strings.TrimSpace(parts[1]),
				IsRemote: true,
			})
		}
	}

	return result, nil
}

func (impl *ServerImpl) RemoteVcsSwitchBranchCommand(ctx context.Context, data wshrpc.CommandRemoteVcsSwitchBranchData) (*wshrpc.RemoteVcsSwitchBranchRtnData, error) {
	repoPath, err := normalizeVcsBasePath(data.RepoPath)
	if err != nil {
		return &wshrpc.RemoteVcsSwitchBranchRtnData{Error: err.Error()}, nil
	}
	branch := strings.TrimSpace(data.Branch)
	if branch == "" || strings.ContainsAny(branch, "\r\n") {
		return &wshrpc.RemoteVcsSwitchBranchRtnData{RepoPath: repoPath, Error: "branch name is required"}, nil
	}
	// If it names an existing local branch, a plain switch is enough.
	_, localErr := runVcsCommandLogged(ctx, repoPath, "git", "rev-parse", "--verify", "--quiet", "refs/heads/"+branch)
	if localErr != nil {
		// Otherwise treat it as a remote-tracking ref (e.g. origin/foo) and create a
		// local branch that tracks it. git derives the local name itself, so we hand over
		// the whole remote ref rather than stripping a segment.
		_, switchErr := runVcsCommandLogged(ctx, repoPath, "git", "switch", "--track", branch)
		if switchErr != nil {
			return &wshrpc.RemoteVcsSwitchBranchRtnData{RepoPath: repoPath, Error: switchErr.Error()}, nil
		}
		return &wshrpc.RemoteVcsSwitchBranchRtnData{RepoPath: repoPath, Branch: branch}, nil
	}
	// Existing local branch.
	if _, switchErr := runVcsCommandLogged(ctx, repoPath, "git", "switch", branch); switchErr != nil {
		return &wshrpc.RemoteVcsSwitchBranchRtnData{RepoPath: repoPath, Error: switchErr.Error()}, nil
	}
	return &wshrpc.RemoteVcsSwitchBranchRtnData{RepoPath: repoPath, Branch: branch}, nil
}

func (impl *ServerImpl) RemoteVcsCreateBranchCommand(ctx context.Context, data wshrpc.CommandRemoteVcsCreateBranchData) (*wshrpc.RemoteVcsCreateBranchRtnData, error) {
	repoPath, err := normalizeVcsBasePath(data.RepoPath)
	if err != nil {
		return &wshrpc.RemoteVcsCreateBranchRtnData{Error: err.Error()}, nil
	}
	repoType := strings.ToLower(strings.TrimSpace(data.RepoType))
	if repoType == "" {
		repoType = detectRepoType(ctx, repoPath)
	}
	if repoType != "git" {
		return &wshrpc.RemoteVcsCreateBranchRtnData{RepoPath: repoPath, Error: "branch creation only supported for git repositories"}, nil
	}
	branch := strings.TrimSpace(data.Branch)
	if branch == "" || strings.ContainsAny(branch, "\r\n\x00 \t") || strings.HasPrefix(branch, "-") {
		return &wshrpc.RemoteVcsCreateBranchRtnData{RepoPath: repoPath, Error: "invalid branch name"}, nil
	}
	if strings.HasPrefix(branch, "refs/heads/") {
		branch = strings.TrimPrefix(branch, "refs/heads/")
	}
	// Reject refs that would escape refs/heads (e.g. "../x" or "heads/../x").
	cleaned := path.Clean(branch)
	if cleaned == "." || cleaned == ".." || strings.HasPrefix(cleaned, "../") || strings.HasPrefix(cleaned, "/") || strings.Contains(cleaned, "/../") {
		return &wshrpc.RemoteVcsCreateBranchRtnData{RepoPath: repoPath, Error: "invalid branch name"}, nil
	}
	// Ensure the branch does not already exist.
	if _, verifyErr := runVcsCommand(ctx, repoPath, "git", "rev-parse", "--verify", "--quiet", "refs/heads/"+branch); verifyErr == nil {
		return &wshrpc.RemoteVcsCreateBranchRtnData{RepoPath: repoPath, Error: "branch already exists: " + branch}, nil
	}
	startPoint := strings.TrimSpace(data.StartPoint)
	if startPoint == "" {
		startPoint = "HEAD"
	}
	args := []string{"switch", "-c", branch, startPoint}
	if _, switchErr := runVcsCommandLogged(ctx, repoPath, "git", args...); switchErr != nil {
		return &wshrpc.RemoteVcsCreateBranchRtnData{RepoPath: repoPath, Error: switchErr.Error()}, nil
	}
	return &wshrpc.RemoteVcsCreateBranchRtnData{RepoPath: repoPath, Branch: branch}, nil
}

func (impl *ServerImpl) RemoteVcsDeleteBranchCommand(ctx context.Context, data wshrpc.CommandRemoteVcsDeleteBranchData) (*wshrpc.RemoteVcsDeleteBranchRtnData, error) {
	repoPath, err := normalizeVcsBasePath(data.RepoPath)
	if err != nil {
		return &wshrpc.RemoteVcsDeleteBranchRtnData{Error: err.Error()}, nil
	}
	repoType := strings.ToLower(strings.TrimSpace(data.RepoType))
	if repoType == "" {
		repoType = detectRepoType(ctx, repoPath)
	}
	if repoType != "git" {
		return &wshrpc.RemoteVcsDeleteBranchRtnData{RepoPath: repoPath, Error: "branch deletion only supported for git repositories"}, nil
	}
	branch := strings.TrimSpace(data.Branch)
	if branch == "" || strings.ContainsAny(branch, "\r\n\x00") {
		return &wshrpc.RemoteVcsDeleteBranchRtnData{RepoPath: repoPath, Error: "branch name is required"}, nil
	}
	if strings.HasPrefix(branch, "refs/heads/") {
		branch = strings.TrimPrefix(branch, "refs/heads/")
	}
	currentBranch, currentErr := runVcsCommand(ctx, repoPath, "git", "rev-parse", "--abbrev-ref", "HEAD")
	if currentErr == nil && strings.TrimSpace(currentBranch) == branch {
		return &wshrpc.RemoteVcsDeleteBranchRtnData{RepoPath: repoPath, Error: "cannot delete the current branch"}, nil
	}
	if _, verifyErr := runVcsCommand(ctx, repoPath, "git", "rev-parse", "--verify", "--quiet", "refs/heads/"+branch); verifyErr != nil {
		return &wshrpc.RemoteVcsDeleteBranchRtnData{RepoPath: repoPath, Error: "branch not found: " + branch}, nil
	}
	if _, delErr := runVcsCommandLogged(ctx, repoPath, "git", "branch", "-D", branch); delErr != nil {
		return &wshrpc.RemoteVcsDeleteBranchRtnData{RepoPath: repoPath, Error: delErr.Error()}, nil
	}
	return &wshrpc.RemoteVcsDeleteBranchRtnData{RepoPath: repoPath, Branch: branch}, nil
}

func (impl *ServerImpl) RemoteVcsPipelineListCommand(ctx context.Context, data wshrpc.CommandRemoteVcsPipelineListData) (*wshrpc.RemoteVcsPipelineListRtnData, error) {
	repoPath, err := normalizeVcsBasePath(data.RepoPath)
	if err != nil {
		return nil, err
	}
	repoType := strings.ToLower(strings.TrimSpace(data.RepoType))
	if repoType == "" {
		repoType = detectRepoType(ctx, repoPath)
	}

	result := &wshrpc.RemoteVcsPipelineListRtnData{
		RepoPath: repoPath,
		RepoType: repoType,
	}

	if repoType != "git" {
		result.Error = "pipeline listing only supported for git repositories"
		return result, nil
	}

	limit := data.Limit
	if limit <= 0 {
		limit = 20
	}
	if limit > 50 {
		limit = 50
	}

	// Resolve gh through the current process environment. Do not invoke the
	// Unix-only `which` command: this RPC also runs on native Windows hosts.
	ghPath, ghErr := exec.LookPath("gh")
	if ghErr != nil {
		result.Error = "gh CLI not found; install GitHub CLI to view pipeline runs"
		return result, nil
	}

	// List workflow runs using the resolved gh executable.
	ghOut, ghErr := runVcsCommand(ctx, repoPath, ghPath, "run", "list",
		"--limit", strconv.Itoa(limit),
		"--json", "databaseId,name,headBranch,status,conclusion,headSha,createdAt,updatedAt,url,event",
	)
	if ghErr != nil {
		result.Error = fmt.Sprintf("failed to list workflow runs: %s", ghErr.Error())
		return result, nil
	}

	// Parse gh JSON output
	type ghRun struct {
		Id          int64  `json:"databaseId"`
		Name        string `json:"name"`
		HeadBranch  string `json:"headBranch"`
		Status      string `json:"status"`
		Conclusion  string `json:"conclusion"`
		HeadSha     string `json:"headSha"`
		CreatedAt   string `json:"createdAt"`
		UpdatedAt   string `json:"updatedAt"`
		Url         string `json:"url"`
		Event       string `json:"event"`
	}
	var ghRuns []ghRun
	if jsonErr := json.Unmarshal([]byte(ghOut), &ghRuns); jsonErr != nil {
		result.Error = fmt.Sprintf("failed to parse workflow runs: %s", jsonErr.Error())
		return result, nil
	}

	for _, ghRun := range ghRuns {
		run := wshrpc.VcsPipelineRunInfo{
			Id:         ghRun.Id,
			Name:       ghRun.Name,
			Branch:     ghRun.HeadBranch,
			Status:     ghRun.Status,
			Conclusion: ghRun.Conclusion,
			Commit:     ghRun.HeadSha,
			Author:     ghRun.Event,
			StartedAt:  ghRun.CreatedAt,
			EndedAt:    ghRun.UpdatedAt,
			Url:        ghRun.Url,
		}
		result.Runs = append(result.Runs, run)
	}

	return result, nil
}
