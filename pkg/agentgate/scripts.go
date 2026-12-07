// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const (
	// DefaultScriptTimeoutMs is the detector-script budget. A script may call a
	// local/remote lightweight model, so the cap is generous but bounded.
	DefaultScriptTimeoutMs = 1500
	MaxScriptTimeoutMs     = 10000
)

// DetectorScriptSpec names one external detector: a command plus optional args.
// Configured scripts come from agent:gatedetector.scripts entries, which use
// the raw string form ("node ~/.snorkeling/detect.js --model x"); ParseScriptSpec
// splits a shell-like string (no quoting semantics — keep it simple and
// documented: paths with spaces go through the structured config instead).
type DetectorScriptSpec struct {
	Command string   `json:"command"`
	Args    []string `json:"args,omitempty"`
}

func ParseScriptSpec(raw string) (DetectorScriptSpec, bool) {
	fields := strings.Fields(strings.TrimSpace(raw))
	if len(fields) == 0 {
		return DetectorScriptSpec{}, false
	}
	return DetectorScriptSpec{Command: fields[0], Args: fields[1:]}, true
}

// DiscoverDetectorScripts lists scripts for a provider from the convention
// directory: <configdir>/plugins/gate-detectors/<provider>.<ext> or default.<ext>
// (mjs, js, py, sh, ps1, exe). Returned in a stable order.
func DiscoverDetectorScripts(detectorsDir, provider string) []DetectorScriptSpec {
	var out []DetectorScriptSpec
	exts := []string{"mjs", "js", "py", "sh", "ps1", "exe"}
	names := []string{}
	for _, name := range []string{strings.ToLower(provider), "default"} {
		for _, ext := range exts {
			names = append(names, name+"."+ext)
		}
	}
	for _, name := range names {
		path := filepath.Join(detectorsDir, name)
		if st, err := os.Stat(path); err == nil && !st.IsDir() {
			out = append(out, DetectorScriptSpec{Command: path})
		}
	}
	return out
}

// RunDetectorScript executes one detector script: GateInput JSON on stdin, one
// GateDecision JSON object on stdout. Every failure mode (non-zero exit,
// timeout, unparsable output) degrades to an unknown decision with a trace
// entry; the caller's pipeline is never blocked by a broken script.
func RunDetectorScript(ctx context.Context, command string, in GateInput, timeoutMs int) GateDecision {
	return runDetectorSpec(ctx, DetectorScriptSpec{Command: command}, in, timeoutMs)
}

// RunDetectorSpec runs a parsed spec (exported seam for the send-gate caller).
func RunDetectorSpec(ctx context.Context, spec DetectorScriptSpec, in GateInput, timeoutMs int) GateDecision {
	return runDetectorSpec(ctx, spec, in, timeoutMs)
}

func runDetectorSpec(ctx context.Context, spec DetectorScriptSpec, in GateInput, timeoutMs int) GateDecision {
	label := "script:" + filepath.Base(spec.Command)
	if spec.Command == "" {
		return unknownDecision(label, "empty command")
	}
	if timeoutMs <= 0 {
		timeoutMs = DefaultScriptTimeoutMs
	}
	if timeoutMs > MaxScriptTimeoutMs {
		timeoutMs = MaxScriptTimeoutMs
	}
	if in.Version == 0 {
		in.Version = 1
	}
	stdinData, err := json.Marshal(in)
	if err != nil {
		return unknownDecision(label, fmt.Sprintf("marshal input: %v", err))
	}
	runCtx, cancel := context.WithTimeout(ctx, time.Duration(timeoutMs)*time.Millisecond)
	defer cancel()
	cmd := exec.CommandContext(runCtx, spec.Command, spec.Args...)
	// WaitDelay bounds the pipe-drain wait: a killed script may leave a child
	// holding the stdout pipe open, and without this Wait() blocks on it.
	cmd.WaitDelay = 250 * time.Millisecond
	cmd.Stdin = bytes.NewReader(stdinData)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	runErr := cmd.Run()
	if runErr != nil {
		if ctx.Err() != nil {
			return unknownDecision(label, "caller cancelled")
		}
		if runCtx.Err() != nil {
			return unknownDecision(label, fmt.Sprintf("timeout after %d ms", timeoutMs))
		}
		return unknownDecision(label, fmt.Sprintf("exit: %v", runErr))
	}
	out := strings.TrimSpace(stdout.String())
	// Be lenient about trailing/leading noise: take the last line that parses as JSON.
	var d GateDecision
	var parseErr error
	for _, line := range strings.Split(out, "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "{") {
			continue
		}
		var cand GateDecision
		if err := json.Unmarshal([]byte(line), &cand); err != nil {
			parseErr = err
			continue
		}
		d = cand
	}
	if d.State == "" {
		if parseErr != nil {
			return unknownDecision(label, fmt.Sprintf("parse: %v", parseErr))
		}
		return unknownDecision(label, "no JSON decision on stdout")
	}
	if d.Action == nil {
		d.Action = &Action{Type: ActionAskUser}
	}
	d.Detector = label
	d.Trace = append(d.Trace, TraceEntry{Detector: label, State: d.State, Kind: d.Kind, Matched: true})
	return d
}

// DetectScripts runs the spec list in order and returns the first non-unknown
// decision; if all scripts are unknown (or the list is empty) the result is
// unknown with per-script trace entries.
func DetectScripts(ctx context.Context, specs []DetectorScriptSpec, in GateInput, timeoutMs int) GateDecision {
	d := GateDecision{
		State:  StateUnknown,
		Kind:   KindUnknown,
		Action: &Action{Type: ActionAskUser},
	}
	for _, spec := range specs {
		res := RunDetectorSpec(ctx, spec, in, timeoutMs)
		if res.State != StateUnknown && res.State != "" {
			return res
		}
		d.Trace = append(d.Trace, res.Trace...)
	}
	return d
}

func unknownDecision(label, reason string) GateDecision {
	return GateDecision{
		State:    StateUnknown,
		Kind:     KindUnknown,
		Action:   &Action{Type: ActionAskUser},
		Detector: label,
		Trace:    []TraceEntry{{Detector: label, Error: reason}},
	}
}
