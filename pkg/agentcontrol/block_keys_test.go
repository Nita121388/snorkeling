// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentcontrol

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentgate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

type keyWrite struct {
	blockId string
	bytes   []byte
}

func stubBlockKeys(t *testing.T) *[]keyWrite {
	t.Helper()
	var mu sync.Mutex
	writes := []keyWrite{}
	oldSend, oldSnap, oldSleep := blockKeysSendInputFn, blockKeysSnapshotFn, blockKeysSleepFn
	blockKeysSendInputFn = func(ctx context.Context, blockId string, data []byte) error {
		mu.Lock()
		writes = append(writes, keyWrite{blockId: blockId, bytes: append([]byte(nil), data...)})
		mu.Unlock()
		return nil
	}
	blockKeysSnapshotFn = func(ctx context.Context, blockId string, rows, cols int) (agentgate.ScreenSnapshot, error) {
		return agentgate.ScreenSnapshot{
			Lines:       []string{"line-1", "line-2", "Paste your API key: sk-abcdefgh12345678"},
			InAltScreen: true,
			ContentHash: "hash-after",
		}, nil
	}
	blockKeysSleepFn = func(ctx context.Context, d time.Duration) bool { return true }
	t.Cleanup(func() {
		blockKeysSendInputFn, blockKeysSnapshotFn, blockKeysSleepFn = oldSend, oldSnap, oldSleep
		resetBlockKeysRateForTesting()
	})
	resetBlockKeysRateForTesting()
	return &writes
}

func insertKeysBlock(t *testing.T, blockId string, meta waveobj.MetaMapType) {
	t.Helper()
	setupUIStore(t)
	ctx := context.Background()
	tabId := blockId + "-tab"
	if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tabId, Name: "t", BlockIds: []string{blockId}}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = wstore.DBDelete(ctx, waveobj.OType_Block, blockId)
		_ = wstore.DBDelete(ctx, waveobj.OType_Tab, tabId)
	})
	if err := wstore.DBInsert(ctx, &waveobj.Block{
		OID:        blockId,
		ParentORef: waveobj.MakeORef(waveobj.OType_Tab, tabId).String(),
		Meta:       meta,
	}); err != nil {
		t.Fatal(err)
	}
}

func TestSendBlockKeysWritesNamedKeysInOrder(t *testing.T) {
	writes := stubBlockKeys(t)
	insertKeysBlock(t, "keys-blk-1", waveobj.MetaMapType{waveobj.MetaKey_View: "term"})

	res, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{
		BlockId: "keys-blk-1",
		Keys:    []string{"down", "2", "Enter"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Ok || res.Version != wshrpc.AgentControlVersion {
		t.Fatalf("unexpected result: %+v", res)
	}
	if len(*writes) != 3 {
		t.Fatalf("expected 3 writes, got %d", len(*writes))
	}
	want := []string{"\x1b[B", "2", "\r"}
	for i, w := range *writes {
		if string(w.bytes) != want[i] {
			t.Fatalf("write %d = %q, want %q", i, string(w.bytes), want[i])
		}
	}
	if res.ContentHash != "hash-after" || !res.InAltScreen {
		t.Fatalf("snapshot fields missing: %+v", res)
	}
	if len(res.SentKeys) != 3 || res.SentKeys[0] != "down" {
		t.Fatalf("sentkeys not echoed: %+v", res.SentKeys)
	}
	for _, line := range res.ScreenLines {
		if strings.Contains(line, "sk-abcdefgh12345678") {
			t.Fatalf("snapshot leaked a credential: %q", line)
		}
	}
}

func TestSendBlockKeysRejectsRawEscapesAndUnknownKeys(t *testing.T) {
	writes := stubBlockKeys(t)
	insertKeysBlock(t, "keys-blk-2", waveobj.MetaMapType{waveobj.MetaKey_View: "term"})
	cases := [][]string{
		{"\x1b[A"},
		{"abc"},
		{"ctrl+x"},
		{"\\x03"},
	}
	for _, keys := range cases {
		_, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{BlockId: "keys-blk-2", Keys: keys})
		var ae *Error
		if !errors.As(err, &ae) || ae.Code != CodeUsage {
			t.Fatalf("keys %q must be E_USAGE, got %v", keys, err)
		}
	}
	tooMany := make([]string, blockKeysMaxPerCall+1)
	for i := range tooMany {
		tooMany[i] = "1"
	}
	_, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{BlockId: "keys-blk-2", Keys: tooMany})
	var ae *Error
	if !errors.As(err, &ae) || ae.Code != CodeUsage {
		t.Fatalf("over-limit key count must be E_USAGE, got %v", err)
	}
	if len(*writes) != 0 {
		t.Fatalf("rejected calls must not write anything, got %d", len(*writes))
	}
}

func TestSendBlockKeysRejectsNonTermAndRemoteAndMissing(t *testing.T) {
	stubBlockKeys(t)
	insertKeysBlock(t, "keys-blk-preview", waveobj.MetaMapType{waveobj.MetaKey_View: "preview"})
	if _, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{BlockId: "keys-blk-preview", Keys: []string{"enter"}}); err == nil {
		t.Fatal("non-term block must be rejected")
	} else if ae, ok := err.(*Error); !ok || ae.Code != CodeUsage {
		t.Fatalf("expected E_USAGE for non-term, got %v", err)
	}

	insertKeysBlock(t, "keys-blk-remote", waveobj.MetaMapType{
		waveobj.MetaKey_View:       "term",
		waveobj.MetaKey_Connection: "user@host",
	})
	if _, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{BlockId: "keys-blk-remote", Keys: []string{"enter"}}); err == nil {
		t.Fatal("remote block must be rejected")
	} else if ae, ok := err.(*Error); !ok || ae.Code != CodeUnsupported {
		t.Fatalf("expected E_UNSUPPORTED for remote, got %v", err)
	}

	if _, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{BlockId: "no-such-block", Keys: []string{"enter"}}); err == nil {
		t.Fatal("missing block must be rejected")
	} else if ae, ok := err.(*Error); !ok || ae.Code != CodeNotFound {
		t.Fatalf("expected E_NOT_FOUND, got %v", err)
	}
	if _, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{BlockId: "  ", Keys: []string{"enter"}}); err == nil {
		t.Fatal("empty block id must be rejected")
	}
}

func TestSendBlockKeysRateLimit(t *testing.T) {
	writes := stubBlockKeys(t)
	insertKeysBlock(t, "keys-blk-rate", waveobj.MetaMapType{waveobj.MetaKey_View: "term"})
	now := time.Now()
	oldNow := blockKeysNowFn
	clock := now
	blockKeysNowFn = func() time.Time { return clock }
	t.Cleanup(func() { blockKeysNowFn = oldNow })
	resetBlockKeysRateForTesting()

	// 20 writes pass (4 calls x 5 keys)
	for i := 0; i < 4; i++ {
		if _, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{
			BlockId: "keys-blk-rate",
			Keys:    []string{"1", "2", "3", "4", "5"},
		}); err != nil {
			t.Fatalf("call %d within the window must pass: %v", i, err)
		}
		clock = clock.Add(10 * time.Millisecond)
	}
	// the 21st key is rejected
	_, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{BlockId: "keys-blk-rate", Keys: []string{"6"}})
	var ae *Error
	if !errors.As(err, &ae) || ae.Code != CodeRateLimited {
		t.Fatalf("expected E_RATE_LIMITED, got %v", err)
	}
	if len(*writes) != 20 {
		t.Fatalf("rejected key must not be written, got %d writes", len(*writes))
	}
	// after the window slides the block accepts keys again
	clock = clock.Add(11 * time.Second)
	if _, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{BlockId: "keys-blk-rate", Keys: []string{"6"}}); err != nil {
		t.Fatalf("window did not slide: %v", err)
	}
}

func TestSendBlockKeysSnapshotUnavailableIsWarning(t *testing.T) {
	stubBlockKeys(t)
	insertKeysBlock(t, "keys-blk-nosnap", waveobj.MetaMapType{waveobj.MetaKey_View: "term"})
	oldSnap := blockKeysSnapshotFn
	blockKeysSnapshotFn = func(ctx context.Context, blockId string, rows, cols int) (agentgate.ScreenSnapshot, error) {
		return agentgate.ScreenSnapshot{}, errors.New("no term output")
	}
	t.Cleanup(func() { blockKeysSnapshotFn = oldSnap })

	res, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{BlockId: "keys-blk-nosnap", Keys: []string{"enter"}})
	if err != nil {
		t.Fatalf("missing snapshot is a warning, not an error: %v", err)
	}
	if !res.Ok || len(res.ScreenLines) != 0 {
		t.Fatalf("unexpected result: %+v", res)
	}
	found := false
	for _, w := range res.Warnings {
		if w == "keys-snapshot-unavailable" {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected keys-snapshot-unavailable warning, got %#v", res.Warnings)
	}
}

func TestSendBlockKeysClampsParametersAndReadTail(t *testing.T) {
	stubBlockKeys(t)
	insertKeysBlock(t, "keys-blk-clamp", waveobj.MetaMapType{waveobj.MetaKey_View: "term"})

	// absurd negative delay/wait values are clamped, not rejected
	res, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{
		BlockId:     "keys-blk-clamp",
		Keys:        []string{"enter"},
		StepDelayMs: -100,
		WaitAfterMs: -100,
		ReadTail:    -5,
	})
	if err != nil {
		t.Fatal(err)
	}
	// negative readtail falls back to the default (40); the stub only has 3 lines
	if !res.Ok || len(res.ScreenLines) != 3 {
		t.Fatalf("readtail default fallback failed: lines=%d", len(res.ScreenLines))
	}
	// readtail above the max is clamped to 80
	res, err = SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{
		BlockId:  "keys-blk-clamp",
		Keys:     []string{"enter"},
		ReadTail: 1000,
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(res.ScreenLines) > blockKeysMaxReadTail {
		t.Fatalf("readtail cap violated: %d", len(res.ScreenLines))
	}
}

func TestSendBlockKeysCancelledWaitIsTimeout(t *testing.T) {
	stubBlockKeys(t)
	insertKeysBlock(t, "keys-blk-cancel", waveobj.MetaMapType{waveobj.MetaKey_View: "term"})
	oldSleep := blockKeysSleepFn
	blockKeysSleepFn = func(ctx context.Context, d time.Duration) bool { return false }
	t.Cleanup(func() { blockKeysSleepFn = oldSleep })

	_, err := SendBlockKeys(context.Background(), wshrpc.BlockSendKeysRequest{
		BlockId: "keys-blk-cancel",
		Keys:    []string{"down", "enter"},
	})
	var ae *Error
	if !errors.As(err, &ae) || ae.Code != CodeTimeout {
		t.Fatalf("expected E_TIMEOUT, got %v", err)
	}
}
