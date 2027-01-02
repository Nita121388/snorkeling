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

// The OType half of an ORef flows into fmt.Sprintf table names (SELECT/UPDATE
// ... FROM %s). It must be validated as a plain lowercase identifier before it
// ever reaches the SQL layer: an OType like "x WHERE 1=0 UNION SELECT ... --"
// (accepted by objectservice.parseORef, which only splits on ":") is an SQL
// injection surface on the /wave/service endpoint.
func TestOTypeInjectionRejectedBeforeSQL(t *testing.T) {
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

	malicious := []string{
		"x WHERE 1=0 UNION SELECT oid,version,data FROM db_client --",
		"client; DROP TABLE db_client--",
		`client" -- `,
	}
	ctx := context.Background()
	for _, m := range malicious {
		_, err := DBGetORef(ctx, waveobj.ORef{OType: m, OID: "some-oid"})
		if err == nil {
			t.Fatalf("malicious otype %q must be rejected", m)
		}
		if !strings.Contains(err.Error(), "invalid object type") {
			t.Fatalf("otype %q must fail validation before reaching SQL, got: %v", m, err)
		}
		ok, err := DBExistsORef(ctx, waveobj.ORef{OType: m, OID: "some-oid"})
		if err == nil && ok {
			t.Fatalf("malicious otype %q must not be usable in DBExistsORef", m)
		}
	}
}
