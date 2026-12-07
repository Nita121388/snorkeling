// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"fmt"
	"strings"
)

// MaxKeysPerCall bounds one named-key write. TUI menus need 1-3 keys (e.g.
// ["2", "Enter"]); a larger budget invites blind automation.
const MaxKeysPerCall = 8

// namedKeys is the single-source whitelist of TUI navigation/control keys.
// Raw escape sequences are never accepted from callers: they must name a key
// from this table (or a single visible ASCII character).
var namedKeys = map[string]string{
	"up":        "\x1b[A",
	"down":      "\x1b[B",
	"right":     "\x1b[C",
	"left":      "\x1b[D",
	"enter":     "\r",
	"esc":       "\x1b",
	"tab":       "\t",
	"shift+tab": "\x1b[Z",
	"space":     " ",
	"backspace": "\x7f",
	"ctrl+c":    "\x03",
	"ctrl+d":    "\x04",
}

var keyAliases = map[string]string{
	"return":    "enter",
	"escape":    "esc",
	"shift-tab": "shift+tab",
	"spacebar":  "space",
	"del":       "backspace",
	"ctrl-c":    "ctrl+c",
	"ctrl-d":    "ctrl+d",
}

// NamedKeyNames returns the canonical whitelist (for diagnostics / docs).
func NamedKeyNames() []string {
	out := make([]string, 0, len(namedKeys))
	for name := range namedKeys {
		out = append(out, name)
	}
	return out
}

// EncodeKeys validates and encodes up to MaxKeysPerCall named keys or single
// visible ASCII characters. Anything else (raw ESC sequences, multi-char
// strings not in the table, control characters) is rejected with E_USAGE: the
// controlled-key surface must never become a raw escape-sequence passthrough.
func EncodeKeys(keys []string) ([]byte, error) {
	if len(keys) == 0 {
		return nil, fmt.Errorf("E_USAGE: at least 1 key is required")
	}
	if len(keys) > MaxKeysPerCall {
		return nil, fmt.Errorf("E_USAGE: at most %d keys per call (got %d)", MaxKeysPerCall, len(keys))
	}
	var out strings.Builder
	for _, key := range keys {
		name := strings.ToLower(strings.TrimSpace(key))
		if name == "" {
			return nil, fmt.Errorf("E_USAGE: empty key")
		}
		if canon, ok := keyAliases[name]; ok {
			name = canon
		}
		if seq, ok := namedKeys[name]; ok {
			out.WriteString(seq)
			continue
		}
		// single visible ASCII letter/digit (menu numbers, y/n answers)
		if len(name) == 1 {
			c := name[0]
			if (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') {
				out.WriteString(name)
				continue
			}
		}
		return nil, fmt.Errorf("E_USAGE: unsupported key %q (named keys only; raw escape sequences are rejected)", key)
	}
	return []byte(out.String()), nil
}
