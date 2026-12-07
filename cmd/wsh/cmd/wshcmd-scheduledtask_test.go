// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

func TestScheduleDescribe(t *testing.T) {
	ival := int64(10 * 60 * 1000)
	wd := 1
	runAt := "2026-11-20T09:30:00Z"
	cases := []struct {
		name string
		in   wconfig.ScheduledTaskType
		want string
	}{
		{"cron", wconfig.ScheduledTaskType{Schedule: wconfig.ScheduledTaskScheduleType{Type: "cron", CronExpr: "0 9 * * 1-5"}}, "cron:0 9 * * 1-5"},
		{"interval", wconfig.ScheduledTaskType{Schedule: wconfig.ScheduledTaskScheduleType{Type: "interval", IntervalMs: &ival}}, "every:600000ms"},
		{"once", wconfig.ScheduledTaskType{Schedule: wconfig.ScheduledTaskScheduleType{Type: "once", RunAt: &runAt}}, "once@2026-11-20T09:30:00Z"},
		{"daily", wconfig.ScheduledTaskType{Schedule: wconfig.ScheduledTaskScheduleType{Type: "daily", TimeOfDay: "09:30"}}, "daily@09:30"},
		{"weekly", wconfig.ScheduledTaskType{Schedule: wconfig.ScheduledTaskScheduleType{Type: "weekly", DayOfWeek: &wd, TimeOfDay: "09:30"}}, "weekly@1@09:30"},
	}
	for _, c := range cases {
		if got := scheduleDescribe(c.in); got != c.want {
			t.Fatalf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}

func TestDerefStr(t *testing.T) {
	s := "x"
	if derefStr(&s) != "x" {
		t.Fatal("derefStr(&\"x\") != x")
	}
	if derefStr(nil) != "" {
		t.Fatal("derefStr(nil) != empty")
	}
}

// TestValidateSendTarget pins the create/update gate for Mode=send: a target
// must be named up front (explicit block id, or explicit tab id + hero), and
// the block-creating tab values are refused because send never creates a block.
func TestValidateSendTarget(t *testing.T) {
	cases := []struct {
		name string
		task wconfig.ScheduledTaskType
		want string // "" = expect no error
	}{
		{"non-send mode ignores target", wconfig.ScheduledTaskType{Mode: "block", Tab: "new"}, ""},
		{"headless ignores target", wconfig.ScheduledTaskType{Mode: "", Tab: "new"}, ""},
		{"send with block id", wconfig.ScheduledTaskType{Mode: "send", Block: "b1"}, ""},
		{"send with tab+hero", wconfig.ScheduledTaskType{Mode: "send", Tab: "tab1", Hero: "hero1"}, ""},
		{"send with no target", wconfig.ScheduledTaskType{Mode: "send"}, "--block <blockid>, or --tab <tabid> with --hero"},
		{"send with tab new", wconfig.ScheduledTaskType{Mode: "send", Tab: "new", Hero: "hero1"}, "--tab new is not compatible with --mode send"},
		{"send with tab current", wconfig.ScheduledTaskType{Mode: "send", Tab: "current"}, "--block <blockid>, or --tab <tabid> with --hero"},
		{"send with tab but no hero", wconfig.ScheduledTaskType{Mode: "send", Tab: "tab1"}, "requires --hero"},
		{"send mode case-insensitive", wconfig.ScheduledTaskType{Mode: "SEND", Block: "b1"}, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			err := validateSendTarget(c.task)
			if c.want == "" {
				if err != nil {
					t.Fatalf("unexpected error: %v", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("err = %v, want substring %q", err, c.want)
			}
			if !strings.Contains(err.Error(), "E_USAGE") {
				t.Fatalf("err = %v, want E_USAGE prefix", err)
			}
		})
	}
}

// TestScheduledTaskSendJSONFields pins the persistence shape of the new send
// fields: `list --json` marshals the task verbatim, so the field names must be
// exactly block / fallbackLaunch, and omitempty must keep legacy tasks byte-
// identical (no new keys for headless/block tasks).
func TestScheduledTaskSendJSONFields(t *testing.T) {
	send := wconfig.ScheduledTaskType{Id: "t1", Mode: "send", Block: "b1", Prompt: "ping"}
	raw, err := json.Marshal(send)
	if err != nil {
		t.Fatalf("marshal send task: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if m["block"] != "b1" {
		t.Fatalf("json block = %v, want b1 (raw %s)", m["block"], raw)
	}
	if _, ok := m["fallbackLaunch"]; ok {
		t.Fatalf("fallbackLaunch must stay out of JSON when false: %s", raw)
	}
	fb := wconfig.ScheduledTaskType{Id: "t1", Mode: "send", Block: "b1", FallbackLaunch: true}
	raw, _ = json.Marshal(fb)
	if !strings.Contains(string(raw), `"fallbackLaunch":true`) {
		t.Fatalf("explicit fallbackLaunch must be emitted: %s", raw)
	}

	legacy := wconfig.ScheduledTaskType{Id: "t2", Mode: "block", Tab: "new", Prompt: "ping"}
	raw, err = json.Marshal(legacy)
	if err != nil {
		t.Fatalf("marshal legacy task: %v", err)
	}
	var lm map[string]any
	if err := json.Unmarshal(raw, &lm); err != nil {
		t.Fatalf("unmarshal legacy: %v", err)
	}
	if _, ok := lm["block"]; ok {
		t.Fatalf("legacy task must not grow a block key: %s", raw)
	}
	if _, ok := lm["fallbackLaunch"]; ok {
		t.Fatalf("legacy task must not grow a fallbackLaunch key: %s", raw)
	}
}

// TestScheduledTaskDraftCarriesBlockFlag guards the flag -> task mapping for
// create (the update path reuses the same draft builder).
func TestScheduledTaskDraftCarriesBlockFlag(t *testing.T) {
	restore := func() {
		schedTaskName = ""
		schedTaskPrompt = ""
		schedTaskSchedule = ""
		schedTaskMode = ""
		schedTaskAgent = ""
		schedTaskHero = ""
		schedTaskModel = ""
		schedTaskWorkdir = ""
		schedTaskTab = ""
		schedTaskBlock = ""
	}
	defer restore()
	schedTaskName = "send-probe"
	schedTaskPrompt = "ping"
	schedTaskMode = "send"
	schedTaskBlock = "b1"
	task, err := schedTaskDraftFromFlags("")
	if err != nil {
		t.Fatalf("draft: %v", err)
	}
	if task.Block != "b1" {
		t.Fatalf("draft block = %q, want b1", task.Block)
	}
	if task.Mode != "send" {
		t.Fatalf("draft mode = %q, want send", task.Mode)
	}
	if err := validateSendTarget(task); err != nil {
		t.Fatalf("draft should pass send validation: %v", err)
	}
}
