// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentplugin

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Trust states reported for every discovered plugin (design §4.1).
const (
	// TrustBuiltin: compiled into the binary; no trust pin needed.
	TrustBuiltin = "builtin"
	// TrustUntrusted: external plugin with no trust record yet.
	TrustUntrusted = "untrusted"
	// TrustTrusted: external plugin whose current manifest + entry bytes match
	// the approved SHA-256 pins.
	TrustTrusted = "trusted"
	// TrustStale: a trust record exists but the on-disk manifest/entry bytes
	// changed; the plugin is refused (no subprocess spawn, no hook write).
	TrustStale = "trust_stale"
)

// Approval actors recorded in TrustRecord.ApprovedBy.
const (
	ApprovedByUI  = "user-ui"
	ApprovedByCLI = "cli"
)

// TrustFileEnvVar overrides the trust store path (<WaveDataDir>/plugin-trust.json)
// so tests never touch the real user data directory.
const TrustFileEnvVar = "SNORKELING_PLUGIN_TRUST_FILE"

// TrustRecord pins one external plugin version: the SHA-256 of manifest.json
// plus the SHA-256 of the executable entry file (the chat sidecar script, when
// present). Any byte change on disk invalidates the pin.
type TrustRecord struct {
	PluginID       string `json:"pluginId"`
	ManifestSha256 string `json:"manifestSha256"`
	EntrySha256    string `json:"entrySha256"`
	ApprovedAt     string `json:"approvedAt"`
	ApprovedBy     string `json:"approvedBy"`
}

type trustFileData struct {
	Version int                    `json:"version"`
	Records map[string]TrustRecord `json:"records"`
}

// Sha256Hex returns the lowercase hex SHA-256 of data.
func Sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// Sha256File returns the SHA-256 hex of one file's bytes.
func Sha256File(path string) (string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	return Sha256Hex(data), nil
}

// TrustStorePath resolves the trust store file: env override first, then
// <WaveDataDir>/plugin-trust.json.
func TrustStorePath() string {
	if p := strings.TrimSpace(os.Getenv(TrustFileEnvVar)); p != "" {
		return p
	}
	return filepath.Join(waveDataDir(), "plugin-trust.json")
}

// TrustStore is the on-disk plugin trust record set, guarded by a mutex for
// concurrent readers/writers inside one process.
type TrustStore struct {
	mu      sync.Mutex
	path    string
	records map[string]TrustRecord
}

// LoadTrustStore reads the trust file (missing file = empty store). A corrupt
// file is an error: silently treating it as empty would hide pins the user
// approved earlier.
func LoadTrustStore(path string) (*TrustStore, error) {
	if path == "" {
		path = TrustStorePath()
	}
	store := &TrustStore{path: path, records: map[string]TrustRecord{}}
	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return store, nil
		}
		return nil, fmt.Errorf("read trust store: %w", err)
	}
	var parsed trustFileData
	if err := json.Unmarshal(data, &parsed); err != nil {
		return nil, fmt.Errorf("parse trust store %s: %w", path, err)
	}
	for id, rec := range parsed.Records {
		store.records[id] = rec
	}
	return store, nil
}

// Path returns the backing file path.
func (s *TrustStore) Path() string { return s.path }

// Record returns the stored trust record for a plugin id (zero value if none).
func (s *TrustStore) Record(pluginID string) (TrustRecord, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	rec, ok := s.records[pluginID]
	return rec, ok
}

// Records returns all records sorted by plugin id.
func (s *TrustStore) Records() []TrustRecord {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]TrustRecord, 0, len(s.records))
	for _, rec := range s.records {
		out = append(out, rec)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].PluginID < out[j].PluginID })
	return out
}

// Verify compares a discovered external plugin's current bytes against the
// stored pin. It never mutates state: no record -> untrusted, record with
// mismatching manifest or entry hash -> trust_stale, exact match -> trusted.
func (s *TrustStore) Verify(pluginID, manifestSha256, entrySha256 string) string {
	s.mu.Lock()
	rec, ok := s.records[pluginID]
	s.mu.Unlock()
	if !ok {
		return TrustUntrusted
	}
	if rec.ManifestSha256 != manifestSha256 {
		return TrustStale
	}
	// A plugin whose approved entry hash is non-empty must still carry that
	// exact entry hash; an absent entry at approve time stays absent only if
	// the current entry hash is also empty.
	if rec.EntrySha256 != entrySha256 {
		return TrustStale
	}
	return TrustTrusted
}

// Approve pins the current manifest and entry bytes for a plugin id and
// persists the store atomically.
func (s *TrustStore) Approve(pluginID, manifestSha256, entrySha256, approvedBy string) (TrustRecord, error) {
	if !pluginIDPattern.MatchString(pluginID) {
		return TrustRecord{}, fmt.Errorf("invalid plugin id %q", pluginID)
	}
	if strings.TrimSpace(manifestSha256) == "" {
		return TrustRecord{}, fmt.Errorf("manifestSha256 is required")
	}
	if approvedBy == "" {
		approvedBy = ApprovedByUI
	}
	rec := TrustRecord{
		PluginID:       pluginID,
		ManifestSha256: manifestSha256,
		EntrySha256:    entrySha256,
		ApprovedAt:     time.Now().UTC().Format(time.RFC3339),
		ApprovedBy:     approvedBy,
	}
	s.mu.Lock()
	s.records[pluginID] = rec
	err := s.saveLocked()
	s.mu.Unlock()
	if err != nil {
		return TrustRecord{}, err
	}
	return rec, nil
}

// Revoke removes the trust pin for a plugin id.
func (s *TrustStore) Revoke(pluginID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.records[pluginID]; !ok {
		return nil
	}
	delete(s.records, pluginID)
	return s.saveLocked()
}

// saveLocked writes the store atomically (temp file + rename, 0600).
func (s *TrustStore) saveLocked() error {
	dir := filepath.Dir(s.path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return fmt.Errorf("create trust store dir: %w", err)
	}
	data, err := json.MarshalIndent(trustFileData{Version: 1, Records: s.records}, "", "  ")
	if err != nil {
		return fmt.Errorf("encode trust store: %w", err)
	}
	tmp, err := os.CreateTemp(dir, ".plugin-trust-*.tmp")
	if err != nil {
		return fmt.Errorf("create trust temp file: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := func() { _ = os.Remove(tmpName) }
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		cleanup()
		return fmt.Errorf("write trust temp file: %w", err)
	}
	if err := tmp.Chmod(0600); err != nil {
		_ = tmp.Close()
		cleanup()
		return fmt.Errorf("chmod trust temp file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		cleanup()
		return fmt.Errorf("close trust temp file: %w", err)
	}
	if err := os.Rename(tmpName, s.path); err != nil {
		cleanup()
		return fmt.Errorf("replace trust store: %w", err)
	}
	return nil
}
