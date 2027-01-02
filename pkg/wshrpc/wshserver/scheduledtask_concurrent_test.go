package wshserver

import (
	"context"
	"fmt"
	"sync"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
)

// Concurrent task mutations are a read-modify-write over settings.json
// (loadScheduledTaskItems → mutate slice → SetBaseConfigValue writes the
// whole stale slice). RPC handlers run concurrently (one goroutine per
// request), so concurrent creates must not lose each other's tasks.
func TestScheduledTaskCreateConcurrentNoLostUpdate(t *testing.T) {
	dir := t.TempDir()
	prevCfg := wavebase.ConfigHome_VarCache
	prevData := wavebase.DataHome_VarCache
	wavebase.ConfigHome_VarCache = dir
	wavebase.DataHome_VarCache = dir
	t.Cleanup(func() {
		wavebase.ConfigHome_VarCache = prevCfg
		wavebase.DataHome_VarCache = prevData
	})

	const n = 8
	ws := &WshServer{}
	ctx := context.Background()
	var wg sync.WaitGroup
	start := make(chan struct{})
	errs := make([]error, n)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			_, errs[i] = ws.ScheduledTaskCreateCommand(ctx, wconfig.ScheduledTaskType{
				Id:      fmt.Sprintf("wstest-conc-task-%d", i),
				Enabled: true,
			})
		}(i)
	}
	close(start)
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Fatalf("create %d failed: %v", i, err)
		}
	}

	items := loadScheduledTaskItems()
	seen := map[string]bool{}
	for _, it := range items {
		if len(it.Id) > len("wstest-conc-task-") && it.Id[:len("wstest-conc-task-")] == "wstest-conc-task-" {
			seen[it.Id] = true
		}
	}
	if len(seen) != n {
		t.Fatalf("lost update: %d/%d concurrently created tasks persisted (settings.json read-modify-write is not atomic)", len(seen), n)
	}
}
