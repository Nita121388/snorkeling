package scheduler

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// Two runs of the same task within the same second (run-now + scheduled fire,
// double-click, catch-up racing an interval start) must not overwrite each
// other's log: the timestamp has second resolution and os.WriteFile truncates,
// so the second run silently replaces the first run's output.
func TestWriteRunLogSameSecondNoCollision(t *testing.T) {
	root := t.TempDir()
	t.Setenv(wavebase.WaveSnorkelingHomeEnvVar, root)

	p1, err := writeRunLog("task-x", "first run output")
	if err != nil {
		t.Fatalf("first writeRunLog: %v", err)
	}
	p2, err := writeRunLog("task-x", "second run output")
	if err != nil {
		t.Fatalf("second writeRunLog: %v", err)
	}
	if p1 == p2 {
		t.Fatalf("two same-second runs wrote to the same path %q — the second run overwrote the first's log", p1)
	}
	// The first log must still hold the first run's output.
	b1, err := os.ReadFile(p1)
	if err != nil {
		t.Fatalf("read first log: %v", err)
	}
	if string(b1) != "first run output" {
		t.Fatalf("first log content = %q, want the first run's output", b1)
	}
	// Both files live under the scheduledtask-runs dir.
	dir := filepath.Join(root, "scheduledtask-runs")
	for _, p := range []string{p1, p2} {
		if filepath.Dir(p) != dir {
			t.Fatalf("log %s must live under %s", p, dir)
		}
	}
}
