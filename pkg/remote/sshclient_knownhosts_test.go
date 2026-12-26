// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remote

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/skeema/knownhosts"
	"golang.org/x/crypto/ssh"
	xknownhosts "golang.org/x/crypto/ssh/knownhosts"
)

// makeTestHostKey mints a throwaway Ed25519 host key and returns its
// authorized-line form ("<type> <base64>") without a trailing newline.
func makeTestHostKey(t *testing.T) (ssh.PublicKey, string) {
	t.Helper()
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate ed25519 key: %v", err)
	}
	pub, err := ssh.NewPublicKey(priv.Public())
	if err != nil {
		t.Fatalf("ssh.NewPublicKey: %v", err)
	}
	line := strings.TrimSpace(string(ssh.MarshalAuthorizedKey(pub)))
	return pub, line
}

// writeTempKnownHosts writes content into a 0600 temp known_hosts inside
// t.TempDir() (never touches ~/.ssh).
func writeTempKnownHosts(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "known_hosts")
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		t.Fatalf("write temp known_hosts: %v", err)
	}
	return path
}

// W1 (INBOX L66): one malformed line in known_hosts must not brick the whole
// connection setup. filterKnownHostsFile skips exactly the bad line, keeps
// comments/blanks/valid lines, and leaves the original file byte-identical.
func TestKnownHostsFilterSkipsMalformedLine(t *testing.T) {
	_, validLine := makeTestHostKey(t)
	content := "# test known_hosts\n" +
		"\n" +
		"bad-host-only-no-keytype\n" +
		"filter-test-host " + validLine + "\n"
	path := writeTempKnownHosts(t, content)
	original, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read original: %v", err)
	}

	validContent, warnings, err := filterKnownHostsFile(path)
	if err != nil {
		t.Fatalf("filterKnownHostsFile: %v", err)
	}

	// Exactly one warning, on line 3 (the keyless record).
	if len(warnings) != 1 {
		t.Fatalf("warnings = %+v, want exactly 1", warnings)
	}
	w := warnings[0]
	if w.File != path || w.Line != 3 || w.Reason == "" {
		t.Fatalf("warning = %+v, want {File:%s Line:3 Reason:non-empty}", w, path)
	}

	// The filtered content keeps the comment, the blank line, and the valid
	// entry; the bad line is gone.
	filtered := string(validContent)
	if strings.Contains(filtered, "bad-host-only-no-keytype") {
		t.Fatalf("filtered content still contains the bad line:\n%s", filtered)
	}
	for _, want := range []string{"# test known_hosts", "\n\n", "filter-test-host " + validLine} {
		if !strings.Contains(filtered, want) {
			t.Fatalf("filtered content missing %q:\n%s", want, filtered)
		}
	}

	// The original file is untouched, byte for byte.
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("re-read original: %v", err)
	}
	if !bytes.Equal(original, after) {
		t.Fatal("filterKnownHostsFile must never modify the source file")
	}
}

// TestKnownHostsFilterKeepsMITMProtection: a DB built from the filtered
// content must accept the genuine key for the surviving host and still
// reject a different (MITM) key with *xknownhosts.KeyError.
func TestKnownHostsFilterKeepsMITMProtection(t *testing.T) {
	goodPub, validLine := makeTestHostKey(t)
	content := "# test known_hosts\n" +
		"\n" +
		"bad-host-only-no-keytype\n" +
		"filter-test-host " + validLine + "\n"
	path := writeTempKnownHosts(t, content)

	validContent, warnings, err := filterKnownHostsFile(path)
	if err != nil || len(warnings) != 1 {
		t.Fatalf("filterKnownHostsFile = (%d warnings, %v), want 1 warning", len(warnings), err)
	}

	// Build the DB the same way createHostKeyCallback does after filtering:
	// a 0600 temp copy of the valid content.
	dbPath := filepath.Join(t.TempDir(), "filtered-known_hosts")
	if err := os.WriteFile(dbPath, validContent, 0600); err != nil {
		t.Fatalf("write filtered known_hosts: %v", err)
	}
	db, err := knownhosts.NewDB(dbPath)
	if err != nil {
		t.Fatalf("knownhosts.NewDB(filtered): %v", err)
	}
	callback := db.HostKeyCallback()

	fakeAddr := &net.TCPAddr{IP: net.ParseIP("127.0.0.1").To4(), Port: 22}

	// Genuine key: verification passes (nil).
	if err := callback("filter-test-host:22", fakeAddr, goodPub); err != nil {
		t.Fatalf("genuine host key must verify, got %v", err)
	}

	// Different key: MITM protection intact (KeyError, not nil).
	_, wrongPriv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate attacker key: %v", err)
	}
	wrongPub, err := ssh.NewPublicKey(wrongPriv.Public())
	if err != nil {
		t.Fatalf("ssh.NewPublicKey(attacker): %v", err)
	}
	err = callback("filter-test-host:22", fakeAddr, wrongPub)
	if err == nil {
		t.Fatal("an unknown host key must fail verification (MITM protection)")
	}
	var keyErr *xknownhosts.KeyError
	if !errors.As(err, &keyErr) {
		t.Fatalf("expected *xknownhosts.KeyError, got %T: %v", err, err)
	}

	// A host that only existed on the skipped line is simply unknown: same
	// KeyError class, which downstream routes into the unknown-key
	// verification flow (never a silent accept).
	err = callback("bad-host-only-no-keytype:22", fakeAddr, wrongPub)
	if err == nil {
		t.Fatal("host from a skipped line must be treated as unknown, not accepted")
	}
	if !errors.As(err, &keyErr) {
		t.Fatalf("unknown host must surface as *xknownhosts.KeyError, got %T: %v", err, err)
	}
}
