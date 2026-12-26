//go:build !wshremote

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import "testing"

func TestParseWatchDebounceMs(t *testing.T) {
	cases := []struct {
		raw     string
		want    int
		wantErr bool
	}{
		{"", 2000, false},
		{"500ms", 500, false},
		{"2s", 2000, false},
		{"1m", 60000, false},
		{"0s", 0, true},
		{"-1s", 0, true},
		{"not-a-duration", 0, true},
	}
	for _, tc := range cases {
		got, err := parseWatchDebounceMs(tc.raw)
		if tc.wantErr {
			if err == nil {
				t.Errorf("parseWatchDebounceMs(%q) expected error, got %d", tc.raw, got)
			}
			continue
		}
		if err != nil {
			t.Errorf("parseWatchDebounceMs(%q) unexpected error: %v", tc.raw, err)
			continue
		}
		if got != tc.want {
			t.Errorf("parseWatchDebounceMs(%q) = %d, want %d", tc.raw, got, tc.want)
		}
	}
}
