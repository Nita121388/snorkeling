// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package iochan_test

import (
	"context"
	"io"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/util/iochan"
)

const (
	buflen = 1024
)

func TestIochan_Basic(t *testing.T) {
	// Write the packet to the source pipe from a goroutine
	srcPipeReader, srcPipeWriter := io.Pipe()
	packet := []byte("hello world")
	go func() {
		srcPipeWriter.Write(packet)
		srcPipeWriter.Close()
	}()

	// Initialize the reader channel. The callbacks fire from the streaming goroutines, so
	// they are observed through buffered channels instead of a fixed sleep: a sleep races
	// the goroutine scheduler (the window that a slow machine or Windows can miss).
	readerChanCallbackCalled := make(chan struct{}, 1)
	readerChanCallback := func() {
		srcPipeReader.Close()
		select {
		case readerChanCallbackCalled <- struct{}{}:
		default:
		}
	}
	defer readerChanCallback() // Ensure the callback is called
	ioch := iochan.ReaderChan(context.TODO(), srcPipeReader, buflen, readerChanCallback)

	// Initialize the destination pipe and the writer channel
	destPipeReader, destPipeWriter := io.Pipe()
	writerChanCallbackCalled := make(chan struct{}, 1)
	writerChanCallback := func() {
		destPipeReader.Close()
		destPipeWriter.Close()
		select {
		case writerChanCallbackCalled <- struct{}{}:
		default:
		}
	}
	defer writerChanCallback() // Ensure the callback is called
	iochan.WriterChan(context.TODO(), destPipeWriter, ioch, writerChanCallback, func(err error) {})

	// Read the packet from the destination pipe and compare it to the original packet
	buf := make([]byte, buflen)
	n, err := destPipeReader.Read(buf)
	if err != nil {
		t.Fatalf("Read failed: %v", err)
	}
	if n != len(packet) {
		t.Fatalf("Read length mismatch: %d != %d", n, len(packet))
	}
	if string(buf[:n]) != string(packet) {
		t.Fatalf("Read data mismatch: %s != %s", buf[:n], packet)
	}

	// Both callbacks are observable events, not timing guesses: ReaderChan's callback runs
	// after EOF, WriterChan's after the channel closes.
	waitForCallback(t, "ReaderChan", readerChanCallbackCalled)
	waitForCallback(t, "WriterChan", writerChanCallbackCalled)
}

// waitForCallback waits for a streaming callback with a generous bound that only a real
// hang can exceed.
func waitForCallback(t *testing.T, name string, called <-chan struct{}) {
	t.Helper()
	select {
	case <-called:
	case <-time.After(5 * time.Second):
		t.Fatalf("%s callback not called", name)
	}
}
