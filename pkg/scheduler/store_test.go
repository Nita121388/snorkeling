// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package scheduler

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

func TestPersistentRunStoreRoundTrip(t *testing.T) {
	dir := t.TempDir()
	histPath := filepath.Join(dir, "scheduledtask-runs", "history.jsonl")

	s1 := NewPersistentRunStore(histPath)
	exitOK := 0
	s1.RecordRunRecord(wconfig.ScheduledTaskRunRecord{
		TaskId:     "t-1",
		Status:     RunStatusSuccess,
		DurationMs: 123,
		Mode:       "headless",
		Trigger:    TriggerSchedule,
		ExitCode:   &exitOK,
		OutputPath: filepath.Join(dir, "agent-runs", "run-1.jsonl"),
		RunId:      "run-1",
		Output:     "ok",
	})
	s1.RecordRunRecord(wconfig.ScheduledTaskRunRecord{
		TaskId:     "t-1",
		Status:     RunStatusError,
		DurationMs: 45,
		Mode:       "block",
		Trigger:    TriggerManual,
		BlockId:    "blk-42",
		Error:      "boom",
	})

	// Append a malformed line to ensure reload skips it gracefully.
	f, err := os.OpenFile(histPath, os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		t.Fatalf("open history: %v", err)
	}
	_, _ = f.WriteString("{not json\n")
	_ = f.Close()

	s2 := NewPersistentRunStore(histPath)
	runs := s2.GetRuns("t-1", 10)
	if len(runs) != 2 {
		t.Fatalf("expected 2 reloaded runs, got %d", len(runs))
	}
	// Newest first
	if runs[0].Status != RunStatusError || runs[0].BlockId != "blk-42" || runs[0].Trigger != TriggerManual || runs[0].RunAt == "" {
		t.Fatalf("unexpected newest record: %+v", runs[0])
	}
	if runs[1].Status != RunStatusSuccess || runs[1].RunId != "run-1" || runs[1].ExitCode == nil || *runs[1].ExitCode != 0 {
		t.Fatalf("unexpected older record: %+v", runs[1])
	}
}

func TestRunStoreRecordRunFillsRunAt(t *testing.T) {
	s := NewRunStore()
	s.RecordRun("t-mem", RunStatusSuccess, 10, "", "hello")
	runs := s.GetRuns("t-mem", 5)
	if len(runs) != 1 {
		t.Fatalf("expected 1 run, got %d", len(runs))
	}
	if runs[0].RunAt == "" {
		t.Fatalf("expected RunAt to be populated automatically")
	}
}

func TestRunTaskWithTriggerRecordsFields(t *testing.T) {
	dir := t.TempDir()
	histPath := filepath.Join(dir, "history.jsonl")
	store := NewPersistentRunStore(histPath)
	runner := &DefaultTaskRunner{
		Store: store,
		LaunchBlockWithID: func(task *wconfig.ScheduledTaskType) (string, error) {
			return "blk-new-1", nil
		},
	}
	task := &wconfig.ScheduledTaskType{
		Id:   "t-blk",
		Name: "block job",
		Mode: "block",
	}
	res := runner.RunTaskWithTrigger(task, TriggerCatchup)
	if res.Status != RunStatusSuccess || res.BlockId != "blk-new-1" || res.Trigger != TriggerCatchup || res.Mode != "block" {
		t.Fatalf("unexpected run result: %+v", res)
	}
	runs := store.GetRuns("t-blk", 1)
	if len(runs) != 1 || runs[0].BlockId != "blk-new-1" || runs[0].Trigger != TriggerCatchup || runs[0].Mode != "block" {
		t.Fatalf("unexpected stored record: %+v", runs)
	}
}

func TestValidateRunLogPath(t *testing.T) {
	root := t.TempDir()
	allowed := []string{
		filepath.Join(root, "scheduledtask-runs"),
		filepath.Join(root, "agent-runs"),
	}
	for _, d := range allowed {
		if err := os.MkdirAll(d, 0700); err != nil {
			t.Fatal(err)
		}
	}
	okLog := filepath.Join(allowed[0], "a.log")
	okJsonl := filepath.Join(allowed[1], "b.jsonl")
	// The validator resolves symlinks on the target path; the files must exist
	// or macOS keeps /var/... un-resolved while the root resolves to /private/var/...
	for _, f := range []string{okLog, okJsonl} {
		if err := os.WriteFile(f, []byte{}, 0600); err != nil {
			t.Fatal(err)
		}
	}
	badTxt := filepath.Join(allowed[0], "secret.txt")
	outside := filepath.Join(root, "other", "c.log")

	for _, p := range []string{okLog, okJsonl} {
		if _, err := ValidateRunLogPath(p, allowed); err != nil {
			t.Fatalf("expected %s to be allowed, got %v", p, err)
		}
	}
	if _, err := ValidateRunLogPath(badTxt, allowed); err == nil {
		t.Fatalf("expected .txt to be rejected")
	}
	if _, err := ValidateRunLogPath(outside, allowed); err == nil {
		t.Fatalf("expected outside path to be rejected")
	}
	traversal := filepath.Join(allowed[0], "..", "other", "c.log")
	if _, err := ValidateRunLogPath(traversal, allowed); err == nil {
		t.Fatalf("expected traversal path to be rejected")
	}
}

func TestReadTextLogTail(t *testing.T) {
	p := filepath.Join(t.TempDir(), "out.log")
	content := strings.Repeat("0123456789", 20)
	if err := os.WriteFile(p, []byte(content), 0600); err != nil {
		t.Fatal(err)
	}
	got, truncated, err := ReadTextLogTail(p, 50)
	if err != nil {
		t.Fatal(err)
	}
	if !truncated {
		t.Fatalf("expected truncated=true")
	}
	if got != content[len(content)-50:] {
		t.Fatalf("unexpected tail: %q", got)
	}
}
