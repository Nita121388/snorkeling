// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hub

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const defaultLoopRunnerTimeout = 15 * time.Second

// LoopRunner executes the loop engine CLI against a consumer repository. It is
// an injected seam so LoopAdapter writebacks never bypass the engine's
// single-writer contract and so tests can run fully offline without node.
type LoopRunner interface {
	Run(ctx context.Context, repoRoot string, args []string) (stdout, stderr string, err error)
}

// ExecLoopRunner spawns `node <loopBin> <args...>` with a strict argv slice
// (zero shell interpolation), cwd = repoRoot, and a hard timeout.
type ExecLoopRunner struct {
	NodeBin string
	LoopBin string
	Timeout time.Duration
}

func NewExecLoopRunner(loopBin string) *ExecLoopRunner {
	return &ExecLoopRunner{LoopBin: strings.TrimSpace(loopBin)}
}

// resolveLoopBin picks the loop engine entry point in deterministic order:
// explicit config → <repoRoot>/loop/queue.mjs → LOOP_BIN env → error.
func resolveLoopBin(configured, repoRoot string) (string, error) {
	if v := strings.TrimSpace(configured); v != "" {
		return v, nil
	}
	if strings.TrimSpace(repoRoot) != "" {
		candidate := filepath.Join(repoRoot, "loop", "queue.mjs")
		if fi, err := os.Stat(candidate); err == nil && !fi.IsDir() {
			return candidate, nil
		}
	}
	if v := strings.TrimSpace(os.Getenv("LOOP_BIN")); v != "" {
		return v, nil
	}
	return "", fmt.Errorf("loop CLI binary not found: set loopBin in hub source config, place loop/queue.mjs under %q, or export LOOP_BIN", repoRoot)
}

func (r *ExecLoopRunner) Run(ctx context.Context, repoRoot string, args []string) (string, string, error) {
	if err := ctx.Err(); err != nil {
		return "", "", err
	}
	nodeBin := strings.TrimSpace(r.NodeBin)
	if nodeBin == "" {
		nodeBin = "node"
	}
	loopBin, err := resolveLoopBin(r.LoopBin, repoRoot)
	if err != nil {
		return "", "", err
	}
	timeout := r.Timeout
	if timeout <= 0 {
		timeout = defaultLoopRunnerTimeout
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	argv := make([]string, 0, len(args)+1)
	argv = append(argv, loopBin)
	argv = append(argv, args...)
	cmd := exec.CommandContext(runCtx, nodeBin, argv...)
	cmd.Dir = repoRoot
	// N-1231-hub-runner-hard-timeout：CommandContext 只杀直接子进程，孙进程继承
	// stdout/stderr 管道时 Wait 被管道 copier 阻塞（无上限）；WaitDelay 让 ctx
	// 超时/直接子进程退出后再给管道一小段排空时间即强制返回（硬上限=timeout+WaitDelay）。
	// 与 agenthook 8bb620b18 修法对齐。
	cmd.WaitDelay = 500 * time.Millisecond
	// LOOP_ROOT pins the engine's consumer-repo resolution to this source even
	// when repoRoot has no .git/.trellis marker directory (e.g. test fixtures).
	cmd.Env = append(os.Environ(), "LOOP_ROOT="+repoRoot)
	applyHiddenWindow(cmd)

	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if runCtx.Err() == context.DeadlineExceeded {
			return stdout.String(), stderr.String(), fmt.Errorf("loop CLI timed out after %s: %w", timeout, err)
		}
		return stdout.String(), stderr.String(), err
	}
	return stdout.String(), stderr.String(), nil
}
