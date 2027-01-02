package scheduler

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// RunNow on an unknown or disabled task must not silently succeed: the CLI
// prints "ok", the user waits for a result that never comes, and nothing (no
// error, no run record, no log) explains why.
func TestRunNowUnknownOrDisabledReturnsError(t *testing.T) {
	s := NewInProcessScheduler(nil)

	// Unknown id: must surface E_NOT_FOUND, not silent nil.
	if err := s.RunNow("no-such-task"); err == nil || !strings.Contains(err.Error(), "not found") {
		t.Fatalf("RunNow on an unknown task must return a not-found error, got %v", err)
	}

	// Disabled task: AddTask skips insertion (by design), so RunNow must say
	// so instead of pretending success.
	s.AddTask(&wconfig.ScheduledTaskType{
		Id:      "task-disabled-1",
		Enabled: false,
	})
	if err := s.RunNow("task-disabled-1"); err == nil || !strings.Contains(err.Error(), "disabled") {
		t.Fatalf("RunNow on a disabled task must return a disabled error (or run it), got %v", err)
	}
}
