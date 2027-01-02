package wstore

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// DBUpdate against an oid that no longer exists must surface an error. Today
// the RETURNING row is absent, tx.GetInt silently returns 0, the caller object
// gets version 0 stamped onto it, and a ghost Update event is broadcast for an
// object that does not exist in the db.
func TestDBUpdateMissingOIDReturnsError(t *testing.T) {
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

	obj := &waveobj.Client{OID: "no-such-client-oid", Version: 3}
	err := DBUpdate(context.Background(), obj)
	if err == nil {
		t.Fatal("DBUpdate on a missing oid must return an error, got nil (silent success + version reset)")
	}
	if !strings.Contains(err.Error(), "not found") {
		t.Fatalf("expected a not-found style error, got: %v", err)
	}
	if obj.Version != 3 {
		t.Fatalf("the caller's object must not be mutated on failure, version %d != 3", obj.Version)
	}
}
