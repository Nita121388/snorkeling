// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Red probe for the external detector-script executor (F-1207 Pack 2).
func TestDetectorScriptValidDecision(t *testing.T) {
	dir := t.TempDir()
	script := filepath.Join(dir, "detect.sh")
	if err := os.WriteFile(script, []byte("#!/bin/sh\n"+
		`echo '{"state":"blocked","kind":"update_prompt","confidence":0.99,"summary":"from script","action":{"type":"ask_user"}}'`), 0o755); err != nil {
		t.Fatal(err)
	}
	d := RunDetectorScript(context.Background(), script, GateInput{Provider: "codex", ScreenLines: []string{"Update available"}}, 1000)
	if d.State != StateBlocked || d.Kind != KindUpdatePrompt {
		t.Fatalf("script decision lost: %+v", d)
	}
	if d.Detector != "script:"+filepath.Base(script) {
		t.Fatalf("detector label wrong: %q", d.Detector)
	}
}

func TestDetectorScriptTimeoutDegradesToUnknown(t *testing.T) {
	dir := t.TempDir()
	script := filepath.Join(dir, "slow.sh")
	if err := os.WriteFile(script, []byte("#!/bin/sh\nsleep 5"), 0o755); err != nil {
		t.Fatal(err)
	}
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
	script := filepath.Join(dir, "bad.sh")
	if err := os.WriteFile(script, []byte("#!/bin/sh\necho not-json"), 0o755); err != nil {
		t.Fatal(err)
	}
	d := RunDetectorScript(context.Background(), script, GateInput{}, 1000)
	if d.State != StateUnknown {
		t.Fatalf("bad output must degrade to unknown, got %+v", d)
	}
}
