// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshremote

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// These tests pin the *process fan-out* of a single-repository VCS snapshot.
//
// A repository scan used to run several serial git probes (branch, dirty
// status, upstream, ahead/behind) plus a couple of `svn info` attempts even
// when the path was obviously a git checkout. Every probe is a process spawn,
// so a workspace scan multiplied the 5-8 processes by the number of repos.
//
// The fake `git`/`svn` scripts below are resolved through PATH, so they record
// exactly how many times the snapshot shells out and with which subcommand.
// Counts are asserted on the merged (`git status --porcelain=v2 --branch`)
// path; before the merge these tests fail with 4 state probes and 2 svn
// probes respectively.

// fakeVcsBins installs counting `git`/`svn` shims into a temp dir and puts that
// dir in front of PATH for the duration of the test.
type fakeVcsBins struct {
	binDir  string
	logPath string
}

func newFakeVcsBins(t *testing.T) *fakeVcsBins {
	t.Helper()
	root := t.TempDir()
	binDir := filepath.Join(root, "bin")
	if err := os.Mkdir(binDir, 0o755); err != nil {
		t.Fatalf("mkdir fake bin: %v", err)
	}
	logPath := filepath.Join(root, "calls.log")
	if err := os.WriteFile(logPath, nil, 0o644); err != nil {
		t.Fatalf("create call log: %v", err)
	}

	if runtime.GOOS == "windows" {
		// Windows resolves commands through PATHEXT, so a shebang script named `git` is
		// never consulted (the real system git.exe wins). The shims must be .cmd batches
		// that mirror the POSIX bodies below: log the raw args, then answer the probed
		// subcommand. Dispatch is substring-based on the full arg string, which includes
		// the `-c key=value` global options newVcsCommand prepends.
		//
		// The log append is guarded by a mkdir-lock: cmd.exe `>>` from concurrent
		// processes silently loses lines (verified 60/60 without the lock, 38/60 with it),
		// and the product fans the state probe out next to the remote lookup, so the two
		// shims can run simultaneously.
		logPrefix := "@echo off\r\n" +
			"setlocal\r\n" +
			"set \"LOG=\"" + logPath + "\"\"\r\n" +
			"set \"LOCK=%LOG%.lock\"\r\n" +
			"set /a tries=0\r\n" +
			":lockwait\r\n" +
			"md \"%LOCK%\" 2>nul\r\n" +
			"if not errorlevel 1 goto locked\r\n" +
			"set /a tries+=1\r\n" +
			"if %tries% geq 500 goto locked\r\n" +
			"goto lockwait\r\n" +
			":locked\r\n"
		logSuffix := "rd \"%LOCK%\" 2>nul\r\n"
		gitCmd := logPrefix +
			">>\"%LOG%\" echo git %*\r\n" +
			logSuffix +
			"set \"A= %* \"\r\n" +
			"echo %A%| findstr /C:\" status\" >nul && goto do_status\r\n" +
			"echo %A%| findstr /C:\" rev-parse\" >nul && goto do_revparse\r\n" +
			"echo %A%| findstr /C:\" rev-list\" >nul && goto do_revlist\r\n" +
			"echo %A%| findstr /C:\" remote\" >nul && goto do_remote\r\n" +
			"exit /b 0\r\n" +
			":do_status\r\n" +
			"echo # branch.oid 1111111111111111111111111111111111111111\r\n" +
			"echo # branch.head main\r\n" +
			"echo # branch.upstream origin/main\r\n" +
			"echo # branch.ab +0 -0\r\n" +
			"echo 1 .M N... 100644 100644 100644 1111111 1111111 src/first.txt\r\n" +
			"echo ? untracked.txt\r\n" +
			"exit /b 0\r\n" +
			":do_revparse\r\n" +
			"echo %A%| findstr /C:\" --show-toplevel\" >nul && goto rv_toplevel\r\n" +
			"echo %A%| findstr /C:\" --short\" >nul && goto rv_short\r\n" +
			"echo main\r\n" +
			"exit /b 0\r\n" +
			":rv_toplevel\r\n" +
			"echo %CD%\r\n" +
			"exit /b 0\r\n" +
			":rv_short\r\n" +
			"echo 1111111\r\n" +
			"exit /b 0\r\n" +
			":do_revlist\r\n" +
			"echo 0\t0\r\n" +
			"exit /b 0\r\n" +
			":do_remote\r\n" +
			"echo https://github.com/acme/repo.git\r\n" +
			"exit /b 0\r\n"
		svnCmd := logPrefix +
			">>\"%LOG%\" echo svn %*\r\n" +
			logSuffix +
			"exit /b 1\r\n"
		if err := os.WriteFile(filepath.Join(binDir, "git.cmd"), []byte(gitCmd), 0o755); err != nil {
			t.Fatalf("write fake git.cmd: %v", err)
		}
		if err := os.WriteFile(filepath.Join(binDir, "svn.cmd"), []byte(svnCmd), 0o755); err != nil {
			t.Fatalf("write fake svn.cmd: %v", err)
		}
		t.Setenv("PATH", binDir+string(os.PathListSeparator)+os.Getenv("PATH"))
		return &fakeVcsBins{binDir: binDir, logPath: logPath}
	}

	gitScript := `#!/bin/sh
LOG_FILE="` + logPath + `"
printf 'git %s\n' "$*" >> "$LOG_FILE"

# skip git global options (-c key=value) so $1 is the subcommand
while [ $# -gt 0 ]; do
  case "$1" in
    -c) shift 2 ;;
    -*) shift ;;
    *) break ;;
  esac
done
subcommand="$1"
if [ $# -gt 0 ]; then shift; fi

case "$subcommand" in
  status)
    cat <<'STATUS_OUT'
# branch.oid 1111111111111111111111111111111111111111
# branch.head main
# branch.upstream origin/main
# branch.ab +0 -0
1 .M N... 100644 100644 100644 1111111 1111111 src/first.txt
? untracked.txt
STATUS_OUT
    ;;
  rev-parse)
    case "$*" in
      *--show-toplevel*) pwd ;;
      *--short*) echo 1111111 ;;
      *) echo main ;;
    esac
    ;;
  rev-list) printf '0\t0\n' ;;
  remote) echo "https://github.com/acme/repo.git" ;;
  *) exit 0 ;;
esac
`
	svnScript := `#!/bin/sh
LOG_FILE="` + logPath + `"
printf 'svn %s\n' "$*" >> "$LOG_FILE"
# No svn working copy here: every svn probe fails, like on a plain git checkout.
exit 1
`

	if err := os.WriteFile(filepath.Join(binDir, "git"), []byte(gitScript), 0o755); err != nil {
		t.Fatalf("write fake git: %v", err)
	}
	if err := os.WriteFile(filepath.Join(binDir, "svn"), []byte(svnScript), 0o755); err != nil {
		t.Fatalf("write fake svn: %v", err)
	}

	t.Setenv("PATH", binDir+string(os.PathListSeparator)+os.Getenv("PATH"))
	return &fakeVcsBins{binDir: binDir, logPath: logPath}
}

func (bins *fakeVcsBins) calls(t *testing.T) []string {
	t.Helper()
	data, err := os.ReadFile(bins.logPath)
	if err != nil {
		t.Fatalf("read call log: %v", err)
	}
	lines := make([]string, 0, 16)
	for _, rawLine := range strings.Split(string(data), "\n") {
		if strings.TrimSpace(rawLine) == "" {
			continue
		}
		lines = append(lines, rawLine)
	}
	return lines
}

func (bins *fakeVcsBins) gitCalls(t *testing.T) []string {
	t.Helper()
	gitCalls := make([]string, 0, 16)
	for _, line := range bins.calls(t) {
		if strings.HasPrefix(line, "git ") {
			gitCalls = append(gitCalls, line)
		}
	}
	return gitCalls
}

func (bins *fakeVcsBins) svnCalls(t *testing.T) []string {
	t.Helper()
	svnCalls := make([]string, 0, 4)
	for _, line := range bins.calls(t) {
		if strings.HasPrefix(line, "svn ") {
			svnCalls = append(svnCalls, line)
		}
	}
	return svnCalls
}

// gitStateSubcommands are the probes that build a repository state snapshot:
// branch, dirty status, upstream and ahead/behind.
var gitStateSubcommands = map[string]struct{}{
	"status":    {},
	"rev-parse": {},
	"rev-list":  {},
}

// gitStateProbes returns the state-building git invocations (ignoring
// independent lookups such as `git remote get-url`, which cannot be folded
// into the porcelain v2 output).
func (bins *fakeVcsBins) gitStateProbes(t *testing.T) []string {
	t.Helper()
	probes := make([]string, 0, 8)
	for _, line := range bins.gitCalls(t) {
		if _, found := gitStateSubcommands[gitCallSubcommand(line)]; found {
			probes = append(probes, line)
		}
	}
	return probes
}

// gitCallSubcommand extracts the git subcommand, skipping "-c key=value" pairs.
func gitCallSubcommand(line string) string {
	fields := strings.Fields(strings.TrimPrefix(line, "git "))
	for idx := 0; idx < len(fields); idx++ {
		switch {
		case fields[idx] == "-c":
			idx++
		case strings.HasPrefix(fields[idx], "-"):
			// other global option without argument
		default:
			return fields[idx]
		}
	}
	return ""
}

func makeFakeGitRepoDir(t *testing.T) string {
	t.Helper()
	repoPath := t.TempDir()
	if err := os.MkdirAll(filepath.Join(repoPath, ".git"), 0o755); err != nil {
		t.Fatalf("mkdir .git: %v", err)
	}
	if err := os.MkdirAll(filepath.Join(repoPath, "src"), 0o755); err != nil {
		t.Fatalf("mkdir src: %v", err)
	}
	return repoPath
}

// A single repository snapshot must shell out to git exactly once for
// branch + dirty status + upstream + ahead/behind. Before the merge this took
// four probes: rev-parse --abbrev-ref HEAD, status --porcelain=1,
// rev-parse --abbrev-ref --symbolic-full-name @{u} and rev-list --count.
func TestVcsRepositoriesSnapshotMergesGitStateProbes(t *testing.T) {
	bins := newFakeVcsBins(t)
	repoPath := makeFakeGitRepoDir(t)

	impl := &ServerImpl{}
	repos, err := impl.RemoteVcsRepositoriesCommand(context.Background(), wshrpc.CommandRemoteVcsRepositoriesData{
		Path:        repoPath,
		StatusLimit: 50,
		ScanDepth:   1,
	})
	if err != nil {
		t.Fatalf("repositories command: %v", err)
	}

	stateProbes := bins.gitStateProbes(t)
	t.Logf("git state probes=%d total git calls=%d svn calls=%d",
		len(stateProbes), len(bins.gitCalls(t)), len(bins.svnCalls(t)))
	for _, probe := range stateProbes {
		t.Logf("  state probe: %s", probe)
	}
	if len(stateProbes) != 1 {
		t.Fatalf("expected 1 merged git state probe per repo, got %d: %v", len(stateProbes), stateProbes)
	}
	merged := stateProbes[0]
	for _, want := range []string{"status", "--porcelain=v2", "--branch"} {
		if !strings.Contains(merged, want) {
			t.Fatalf("expected merged probe to contain %q, got %q", want, merged)
		}
	}

	// The merged output must still produce the same external state.
	if len(repos.Repositories) != 1 {
		t.Fatalf("expected 1 repository, got %d (%#v)", len(repos.Repositories), repos.Repositories)
	}
	repo := repos.Repositories[0]
	if repo.StatusErr != "" {
		t.Fatalf("unexpected status error: %s", repo.StatusErr)
	}
	if repo.Branch != "main" {
		t.Fatalf("expected branch main, got %q", repo.Branch)
	}
	if repo.Remote == nil {
		t.Fatal("expected remote state")
	}
	if repo.Remote.Error != "" {
		t.Fatalf("unexpected remote error: %s", repo.Remote.Error)
	}
	if repo.Remote.Upstream != "origin/main" {
		t.Fatalf("expected upstream origin/main, got %q", repo.Remote.Upstream)
	}
	if repo.Remote.Ahead != 0 || repo.Remote.Behind != 0 {
		t.Fatalf("expected clean ahead/behind, got ahead=%d behind=%d", repo.Remote.Ahead, repo.Remote.Behind)
	}
	statusByPath := make(map[string]wshrpc.VcsFileStatus, len(repo.Status))
	for _, status := range repo.Status {
		statusByPath[status.Path] = status
	}
	modified, ok := statusByPath["src/first.txt"]
	if !ok {
		t.Fatalf("expected src/first.txt in status, got %#v", repo.Status)
	}
	if modified.Code != "M" || modified.Staged {
		t.Fatalf("expected unstaged M for src/first.txt, got %#v", modified)
	}
	untracked, ok := statusByPath["untracked.txt"]
	if !ok {
		t.Fatalf("expected untracked.txt in status, got %#v", repo.Status)
	}
	if !untracked.Untracked || untracked.Staged {
		t.Fatalf("expected untracked entry for untracked.txt, got %#v", untracked)
	}
}

// A workspace scan with several repositories goes through the bounded
// concurrency pool: every repo must still come back complete and in the same
// deterministic order as the serial implementation.
func TestVcsRepositoriesScansMultipleRepos(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skipf("git not available: %v", err)
	}
	basePath := t.TempDir()
	for _, name := range []string{"alpha", "beta"} {
		repoPath := filepath.Join(basePath, name)
		if err := os.Mkdir(repoPath, 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", name, err)
		}
		runGitForTest(t, repoPath, "init")
		runGitForTest(t, repoPath, "config", "user.name", "Test User")
		runGitForTest(t, repoPath, "config", "user.email", "test@example.com")
		if err := os.WriteFile(filepath.Join(repoPath, "file.txt"), []byte(name+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		runGitForTest(t, repoPath, "add", ".")
		runGitForTest(t, repoPath, "commit", "-qm", "initial "+name)
	}

	impl := &ServerImpl{}
	repos, err := impl.RemoteVcsRepositoriesCommand(context.Background(), wshrpc.CommandRemoteVcsRepositoriesData{
		Path:      basePath,
		ScanDepth: 2,
	})
	if err != nil {
		t.Fatalf("repositories command: %v", err)
	}
	if len(repos.Repositories) != 2 {
		t.Fatalf("expected 2 repositories, got %d (%#v)", len(repos.Repositories), repos.Repositories)
	}
	first := repos.Repositories[0]
	second := repos.Repositories[1]
	if !strings.HasSuffix(first.RootPath, "alpha") || !strings.HasSuffix(second.RootPath, "beta") {
		t.Fatalf("expected sorted alpha then beta, got %q then %q", first.RootPath, second.RootPath)
	}
	for _, repo := range []wshrpc.VcsRepositoryInfo{first, second} {
		if repo.RepoType != "git" || repo.Branch == "" || repo.StatusErr != "" {
			t.Fatalf("incomplete git snapshot: %#v", repo)
		}
		if len(repo.Status) != 0 {
			t.Fatalf("expected clean worktree for %q, got %#v", repo.RootPath, repo.Status)
		}
	}
}

// A path that already carries a .git marker must not be probed for svn: the
// two `svn info` spawns per repo were pure overhead on every git checkout.
func TestVcsRepositoriesSkipsSvnProbeWhenGitMarkerPresent(t *testing.T) {
	bins := newFakeVcsBins(t)
	repoPath := makeFakeGitRepoDir(t)

	impl := &ServerImpl{}
	repos, err := impl.RemoteVcsRepositoriesCommand(context.Background(), wshrpc.CommandRemoteVcsRepositoriesData{
		Path:          repoPath,
		StatusLimit:   50,
		ScanDepth:     1,
		IncludeParent: true,
	})
	if err != nil {
		t.Fatalf("repositories command: %v", err)
	}

	svnCalls := bins.svnCalls(t)
	t.Logf("svn calls=%d %v", len(svnCalls), svnCalls)
	if len(svnCalls) != 0 {
		t.Fatalf("expected 0 svn probes inside a git repo, got %d: %v", len(svnCalls), svnCalls)
	}

	if len(repos.Repositories) != 1 || repos.Repositories[0].RepoType != "git" {
		t.Fatalf("expected 1 git repository, got %#v", repos.Repositories)
	}
}

// RemoteVcsResolvePathCommand probes both VCS types; with a .git marker the
// svn probe is dead weight (two failing `svn info` processes per resolve).
func TestVcsResolvePathSkipsSvnProbeWhenGitMarkerPresent(t *testing.T) {
	bins := newFakeVcsBins(t)
	repoPath := makeFakeGitRepoDir(t)

	impl := &ServerImpl{}
	result, err := impl.RemoteVcsResolvePathCommand(context.Background(), wshrpc.CommandRemoteVcsResolvePathData{
		Path: repoPath,
	})
	if err != nil {
		t.Fatalf("resolve path command: %v", err)
	}

	svnCalls := bins.svnCalls(t)
	t.Logf("svn calls=%d %v", len(svnCalls), svnCalls)
	if len(svnCalls) != 0 {
		t.Fatalf("expected 0 svn probes for a git path, got %d: %v", len(svnCalls), svnCalls)
	}
	if !result.Matched || result.RepoType != "git" {
		t.Fatalf("expected git match, got %#v", result)
	}
	if len(result.Repositories) != 1 || result.Repositories[0].RepoType != "git" {
		t.Fatalf("expected only the git repository, got %#v", result.Repositories)
	}
}
