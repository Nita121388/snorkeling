// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestTrustApproveVerifyRevokeRoundtrip(t *testing.T) {
	trustPath := filepath.Join(t.TempDir(), "plugin-trust.json")
	store, err := LoadTrustStore(trustPath)
	if err != nil {
		t.Fatal(err)
	}
	if len(store.Records()) != 0 {
		t.Fatalf("fresh store has records: %+v", store.Records())
	}

	_, err = store.Approve("echo-acp", Sha256Hex([]byte("manifest")), Sha256Hex([]byte("entry")), ApprovedByCLI)
	if err != nil {
		t.Fatal(err)
	}

	// Exact bytes → trusted.
	if got := store.Verify("echo-acp", Sha256Hex([]byte("manifest")), Sha256Hex([]byte("entry"))); got != TrustTrusted {
		t.Fatalf("Verify(match) = %q, want trusted", got)
	}
	// Tampered manifest bytes → stale.
	if got := store.Verify("echo-acp", Sha256Hex([]byte("tampered")), Sha256Hex([]byte("entry"))); got != TrustStale {
		t.Fatalf("Verify(manifest tamper) = %q, want trust_stale", got)
	}
	// Tampered entry bytes → stale.
	if got := store.Verify("echo-acp", Sha256Hex([]byte("manifest")), Sha256Hex([]byte("entry-tampered"))); got != TrustStale {
		t.Fatalf("Verify(entry tamper) = %q, want trust_stale", got)
	}
	// No record → untrusted.
	if got := store.Verify("other", Sha256Hex([]byte("manifest")), ""); got != TrustUntrusted {
		t.Fatalf("Verify(unknown) = %q, want untrusted", got)
	}

	// Records survive reload from disk (atomic write + JSON roundtrip).
	reloaded, err := LoadTrustStore(trustPath)
	if err != nil {
		t.Fatal(err)
	}
	rec, ok := reloaded.Record("echo-acp")
	if !ok || rec.ManifestSha256 != Sha256Hex([]byte("manifest")) || rec.EntrySha256 != Sha256Hex([]byte("entry")) {
		t.Fatalf("reloaded record = %+v", rec)
	}
	if rec.ApprovedBy != ApprovedByCLI || rec.ApprovedAt == "" {
		t.Fatalf("approval metadata missing: %+v", rec)
	}

	// Revoke → untrusted again, and file no longer carries the record.
	if err := reloaded.Revoke("echo-acp"); err != nil {
		t.Fatal(err)
	}
	if got := reloaded.Verify("echo-acp", Sha256Hex([]byte("manifest")), Sha256Hex([]byte("entry"))); got != TrustUntrusted {
		t.Fatalf("Verify(after revoke) = %q, want untrusted", got)
	}
	after, err := LoadTrustStore(trustPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := after.Record("echo-acp"); ok {
		t.Fatal("revoked record still on disk")
	}
}

func TestTrustStoreRejectsBadInput(t *testing.T) {
	store, err := LoadTrustStore(filepath.Join(t.TempDir(), "plugin-trust.json"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Approve("Bad_ID", "x", "", ""); err == nil {
		t.Fatal("expected error for invalid plugin id")
	}
	if _, err := store.Approve("ok-id", "", "", ""); err == nil {
		t.Fatal("expected error for empty manifest hash")
	}
}

func TestTrustStoreCorruptFileIsError(t *testing.T) {
	trustPath := filepath.Join(t.TempDir(), "plugin-trust.json")
	if err := os.WriteFile(trustPath, []byte("{corrupt"), 0600); err != nil {
		t.Fatal(err)
	}
	_, err := LoadTrustStore(trustPath)
	if err == nil {
		t.Fatal("corrupt trust file must not load as an empty store")
	}
	if !strings.Contains(err.Error(), "trust store") && !strings.Contains(err.Error(), "parse") {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestTrustStoreEnvOverride(t *testing.T) {
	dir := t.TempDir()
	override := filepath.Join(dir, "custom-trust.json")
	t.Setenv(TrustFileEnvVar, override)
	if got := TrustStorePath(); got != override {
		t.Fatalf("TrustStorePath() = %q, want %q", got, override)
	}
	// Missing file at the override path loads as an empty store.
	store, err := LoadTrustStore("")
	if err != nil {
		t.Fatal(err)
	}
	if len(store.Records()) != 0 {
		t.Fatalf("expected empty store, got %+v", store.Records())
	}
}

func TestSha256FileStable(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "f.txt")
	if err := os.WriteFile(path, []byte("hello"), 0644); err != nil {
		t.Fatal(err)
	}
	got, err := Sha256File(path)
	if err != nil {
		t.Fatal(err)
	}
	if got != Sha256Hex([]byte("hello")) {
		t.Fatalf("Sha256File mismatch: %s", got)
	}
}
