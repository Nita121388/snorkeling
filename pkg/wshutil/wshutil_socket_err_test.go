// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshutil

import (
	"strings"
	"testing"
)

// A TCP host:port that cannot be dialed must report the TCP failure, not the
// misleading "socket path must be absolute" (INBOX 2026-12-11 #17③).
func TestSetupDomainSocketRpcClientReportsTCPEndpointFailure(t *testing.T) {
	_, err := SetupDomainSocketRpcClient("127.0.0.1:1", nil, "test")
	if err == nil {
		t.Fatal("expected a dial error for 127.0.0.1:1")
	}
	msg := err.Error()
	if !strings.Contains(msg, "tcp endpoint 127.0.0.1:1") {
		t.Fatalf("error %q does not name the tcp endpoint", msg)
	}
	if strings.Contains(msg, "socket path must be absolute") {
		t.Fatalf("error %q still uses the misleading unix-socket wording", msg)
	}
}

// A relative filesystem path keeps the original wording.
func TestSetupDomainSocketRpcClientReportsRelativePath(t *testing.T) {
	_, err := SetupDomainSocketRpcClient("relative/sock", nil, "test")
	if err == nil {
		t.Fatal("expected an error for a relative path")
	}
	if !strings.Contains(err.Error(), "socket path must be absolute") {
		t.Fatalf("error %q lost the absolute-path wording for a plain relative path", err.Error())
	}
}
