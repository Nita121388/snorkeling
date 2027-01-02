package wstore

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// A panic inside a WithTx closure rolls the DB transaction back (txwrap's
// deferred recover), so the ctx update frame must be rolled back too. Today
// the wstore defer only looks at the named return value (nil during a panic)
// and commits the frame, merging ghost updates for rows the DB never wrote
// into the parent frame.
func TestWithTxPanicRollsBackCtxUpdates(t *testing.T) {
	tmpDir := t.TempDir()
	dbDir := filepath.Join(tmpDir, wavebase.WaveDBDir)
	if err := os.MkdirAll(dbDir, 0o700); err != nil {
		t.Fatal(err)
	}
	origDataHome := wavebase.DataHome_VarCache
	wavebase.DataHome_VarCache = tmpDir
	t.Cleanup(func() {
		wavebase.DataHome_VarCache = origDataHome
		globalDB = nil
	})
	t.Setenv(wavebase.WaveDataHomeEnvVar, tmpDir)
	if err := InitWStore(); err != nil {
		t.Fatalf("InitWStore: %v", err)
	}

	ctx := waveobj.ContextWithUpdates(context.Background())
	func() {
		defer func() { _ = recover() }() // swallow the panic; the frame below must not survive
		_ = WithTx(ctx, func(tx *TxWrap) error {
			waveobj.ContextAddUpdate(ctx, waveobj.WaveObjUpdate{
				UpdateType: waveobj.UpdateType_Update,
				OType:      "block",
				OID:        "ghost-block-from-rolled-back-tx",
			})
			panic("boom: tx must roll back")
		})
	}()

	updates := waveobj.ContextGetUpdatesRtn(ctx)
	for _, u := range updates {
		if u.OID == "ghost-block-from-rolled-back-tx" {
			t.Fatalf("ghost update from a rolled-back tx leaked into the parent frame: %+v", u)
		}
	}
}
