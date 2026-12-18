// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"fmt"
	"os"
)

// Text delivered through argv can be corrupted before Go ever sees it: on
// Windows, MSYS shims and cmd.exe re-encode CJK/emoji in command-line
// arguments (INBOX #16, steward 2026-12-11: `agent launch --send` and
// `scheduledtask create --prompt` stored mojibake). The --<x>-file flags below
// read the payload straight from a file (or stdin, "-"), so the UTF-8 bytes
// never pass through argv.

// readTextPayloadFile reads a message payload from path. "-" reads stdin.
func readTextPayloadFile(path string) (string, error) {
	if path == "-" {
		return readStdinText()
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("reading text file: %w", err)
	}
	return string(data), nil
}

// resolveTextPayload picks one of the three text sources a command accepts:
// the inline --<inlineFlag> value, the bool --<stdinFlag> switch, or
// --<fileFlag> <path|-> (read without touching argv). Inline/stdin keep their
// existing precedence (stdin wins over inline); the file source is rejected
// when combined with either so a caller cannot double-specify.
func resolveTextPayload(inline string, useStdin bool, file string, inlineFlag, stdinFlag, fileFlag string) (string, error) {
	if file != "" {
		if inline != "" {
			return "", fmt.Errorf("E_USAGE: --%s and --%s are mutually exclusive", inlineFlag, fileFlag)
		}
		if useStdin {
			return "", fmt.Errorf("E_USAGE: --%s and --%s are mutually exclusive", stdinFlag, fileFlag)
		}
		return readTextPayloadFile(file)
	}
	if useStdin {
		return readStdinText()
	}
	return inline, nil
}
