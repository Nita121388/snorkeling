// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/filestore"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// N-1228-termsend-tail-read: termTailShowsStartup 改走 Stat+ReadAt 尾部范围读后，
// 启动标记判定行为必须与旧「整读后截尾」实现等价。
func writeTermRaw(t *testing.T, blockId string, raw string) {
	t.Helper()
	setupGateStore(t)
	if st, err := filestore.WFS.Stat(context.Background(), blockId, wavebase.BlockFile_Term); err != nil || st == nil {
		if err := filestore.WFS.MakeFile(context.Background(), blockId, wavebase.BlockFile_Term, nil, wshrpc.FileOpts{}); err != nil {
			t.Fatal(err)
		}
	}
	if err := filestore.WFS.WriteFile(context.Background(), blockId, wavebase.BlockFile_Term, []byte(raw)); err != nil {
		t.Fatal(err)
	}
}

func TestTermTailShowsStartupContract(t *testing.T) {
	cases := []struct {
		name  string
		raw   string
		start bool
	}{
		{"marker at tail", strings.Repeat("x", 8192) + "\nstartup is still in progress\n", true},
		{"marker earlier but inside tail window", strings.Repeat("y", 3000) + "starting up\n" + strings.Repeat("z", 1000), true},
		{"marker outside tail window", "startup is still in progress\n" + strings.Repeat("q", 9000), false},
		{"no marker", strings.Repeat("plain output\n", 700), false},
		{"small file no marker", "ready", false},
	}
	for _, c := range cases {
		blockId := "blk-tailtest-" + c.name[:6]
		writeTermRaw(t, blockId, c.raw)
		if got := termTailShowsStartup(blockId); got != c.start {
			t.Errorf("%s: termTailShowsStartup = %v, want %v", c.name, got, c.start)
		}
	}
}

func TestTermTailShowsStartupNoFile(t *testing.T) {
	setupGateStore(t)
	if termTailShowsStartup("blk-tailtest-missing") {
		t.Error("missing term file must not look like startup")
	}
}

func TestReadTermTailBounds(t *testing.T) {
	setupGateStore(t)
	writeTermRaw(t, "blk-tailtest-bounds", strings.Repeat("a", 10000))
	data := readTermTail(context.Background(), "blk-tailtest-bounds", termTailReadBytes)
	if len(data) != termTailReadBytes {
		t.Fatalf("readTermTail returned %d bytes, want %d", len(data), termTailReadBytes)
	}
	if string(data[0]) != "a" || string(data[len(data)-1]) != "a" {
		t.Error("tail read must return the trailing slice of the file")
	}
	// 尾部窗口小于请求长度时返回整个文件。
	writeTermRaw(t, "blk-tailtest-bounds2", "short")
	if got := readTermTail(context.Background(), "blk-tailtest-bounds2", termTailReadBytes); string(got) != "short" {
		t.Errorf("readTermTail on short file = %q, want %q", got, "short")
	}
	// n<=0 一律空。
	if got := readTermTail(context.Background(), "blk-tailtest-bounds", 0); got != nil {
		t.Errorf("readTermTail n=0 must return nil, got %d bytes", len(got))
	}
}
