// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

// TestMain warms the Windows .cmd spawn path (cmd.exe cold start + real-time scan of a
// freshly written batch file) before any detector test asserts against its budget: the
// first cold spawn under parallel `go test` package load can take >10s (N45 实测，
// 后续同会话 spawn 仅 ~1s)，会被 10s 产品上限掐成假超时。预热 spawn 不做任何断言，
// 30s 封顶尽力而为，非 Windows 零开销。
func TestMain(m *testing.M) {
	if runtime.GOOS == "windows" {
		dir, err := os.MkdirTemp("", "agentgate-warmup")
		if err == nil {
			defer os.RemoveAll(dir)
			warm := filepath.Join(dir, "warm.cmd")
			if os.WriteFile(warm, []byte("@echo off\r\necho warm\r\n"), 0o755) == nil {
				done := make(chan struct{})
				go func() {
					_ = exec.Command(warm).Run()
					close(done)
				}()
				select {
				case <-done:
				case <-time.After(30 * time.Second):
				}
			}
		}
	}
	os.Exit(m.Run())
}

// writeDetectorScriptFixture writes a detector script that the gate executor can actually
// run on this platform: POSIX shells execute the .sh body directly, while Windows can only
// start .cmd/.bat through cmd.exe (a .sh file is not a valid Win32 application).
func writeDetectorScriptFixture(t *testing.T, dir, name, posixBody, windowsBody string) string {
	t.Helper()
	if runtime.GOOS == "windows" {
		path := filepath.Join(dir, name+".cmd")
		if err := os.WriteFile(path, []byte(windowsBody), 0o755); err != nil {
			t.Fatalf("write %s: %v", path, err)
		}
		return path
	}
	path := filepath.Join(dir, name+".sh")
	if err := os.WriteFile(path, []byte(posixBody), 0o755); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
	return path
}

// Red probe for the external detector-script executor (F-1207 Pack 2).
func TestDetectorScriptValidDecision(t *testing.T) {
	dir := t.TempDir()
	decisionJSON := `{"state":"blocked","kind":"update_prompt","confidence":0.99,"summary":"from script","action":{"type":"ask_user"}}`
	// The budget must stay far from the timing edge: this test pins decision parsing,
	// not the timeout bound (the dedicated timeout test does), and the Windows .cmd
	// fixture pays cmd.exe + batch startup cost while go test runs packages in parallel.
	script := writeDetectorScriptFixture(t, dir, "detect",
		"#!/bin/sh\necho '"+decisionJSON+"'",
		"@echo off\r\necho "+decisionJSON+"\r\n")
	d := RunDetectorScript(context.Background(), script, GateInput{Provider: "codex", ScreenLines: []string{"Update available"}}, 15000)
	if d.State != StateBlocked || d.Kind != KindUpdatePrompt {
		t.Fatalf("script decision lost: %+v", d)
	}
	if d.Detector != "script:"+filepath.Base(script) {
		t.Fatalf("detector label wrong: %q", d.Detector)
	}
}

func TestDetectorScriptTimeoutDegradesToUnknown(t *testing.T) {
	dir := t.TempDir()
	// Both bodies sleep ~5s without reading stdin (cmd's `timeout` refuses redirected
	// stdin, hence the classic ping delay trick on Windows).
	script := writeDetectorScriptFixture(t, dir, "slow",
		"#!/bin/sh\nsleep 5",
		"@echo off\r\nping -n 6 127.0.0.1 >nul\r\n")
	start := time.Now()
	d := RunDetectorScript(context.Background(), script, GateInput{}, 200)
	if d.State != StateUnknown {
		t.Fatalf("timeout must degrade to unknown, got %+v", d)
	}
	if time.Since(start) > 2*time.Second {
		t.Fatalf("timeout not enforced: %v", time.Since(start))
	}
	if d.Trace == nil || !strings.Contains(d.Trace[0].Error, "timeout") {
		t.Fatalf("timeout must be traced: %+v", d.Trace)
	}
}

func TestDetectorScriptBadOutputDegradesToUnknown(t *testing.T) {
	dir := t.TempDir()
	script := writeDetectorScriptFixture(t, dir, "bad",
		"#!/bin/sh\necho not-json",
		"@echo off\r\necho not-json\r\n")
	d := RunDetectorScript(context.Background(), script, GateInput{}, 1000)
	if d.State != StateUnknown {
		t.Fatalf("bad output must degrade to unknown, got %+v", d)
	}
}
