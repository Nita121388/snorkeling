package scheduler

import (
	"sync"
	"sync/atomic"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// The per-task in-flight guard currently protects send mode only. A headless
// task whose run outlasts its interval would spawn overlapping agent
// subprocesses for the same task (same hero files, same workdir) — the second
// concurrent run must be skipped instead.
func TestRunTaskHeadlessInFlightSkipped(t *testing.T) {
	var active int32
	started := make(chan struct{})
	release := make(chan struct{})
	var startedOnce sync.Once
	r := &DefaultTaskRunner{
		RunHeadlessAgent: func(task *wconfig.ScheduledTaskType) *RunResult {
			// The hook must never see two concurrent runs of the same task.
			if atomic.AddInt32(&active, 1) > 1 {
				return &RunResult{TaskId: task.Id, Status: RunStatusError, Error: "overlapping run entered the executor"}
			}
			startedOnce.Do(func() { close(started) })
			<-release
			atomic.AddInt32(&active, -1)
			return &RunResult{TaskId: task.Id, Status: RunStatusSuccess, Mode: "headless"}
		},
	}
	task := &wconfig.ScheduledTaskType{Id: "t-headless-guard", Mode: "headless", Prompt: "slow work"}
	done := make(chan *RunResult, 1)
	go func() { done <- r.RunTask(task) }()
	<-started
	// The first run is inside RunHeadlessAgent (still in flight): a second run
	// of the same task must be skipped, not run concurrently.
	res2 := r.RunTask(task)
	if res2.Status != RunStatusSkipped {
		t.Fatalf("second concurrent run of the same headless task must be skipped, got status %q (err %q) — overlapping agent subprocesses", res2.Status, res2.Error)
	}
	close(release)
	res1 := <-done
	if res1.Status != RunStatusSuccess {
		t.Fatalf("first run status = %q, want success (err %q)", res1.Status, res1.Error)
	}
}
