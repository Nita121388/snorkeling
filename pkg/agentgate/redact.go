// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import "regexp"

// Every ScreenSnapshot exit (external detector scripts, diagnostics, RPC
// results) must go through RedactScreenLines: the restored screen may contain
// credentials a TUI echoed back (pasted API keys, OAuth codes, bearer tokens).
//
// The patterns are deliberately targeted. A blanket "long hex/base64 blob"
// rule would false-positive on git SHAs, dependency hashes and checksums that
// agent TUIs legitimately print on screen; those false positives are locked by
// tests in redact_test.go.

var redactPatterns = []*regexp.Regexp{
	// key=value / key: value forms ("api_key=sk-...", "Token: ghp_...")
	regexp.MustCompile(`(?i)((?:api[ _-]?key|apikey|token|secret|password|passwd|credential)[a-z_-]*\s*[:=]\s*)(\S+)`),
	// Authorization: Bearer <token>
	regexp.MustCompile(`(?i)(bearer\s+)([A-Za-z0-9._~+/=-]{8,})`),
	// OpenAI-style keys
	regexp.MustCompile(`\bsk-[A-Za-z0-9_-]{8,}`),
	// GitHub tokens (classic + fine-grained)
	regexp.MustCompile(`(?:ghp|gho|ghs|ghu|ghr)_[A-Za-z0-9]{16,}`),
	regexp.MustCompile(`github_pat_[A-Za-z0-9_]{20,}`),
	// Slack tokens
	regexp.MustCompile(`xox[baprs]-[A-Za-z0-9-]{8,}`),
	// AWS access key id
	regexp.MustCompile(`AKIA[0-9A-Z]{16}`),
	// JWT shape (three base64url segments)
	regexp.MustCompile(`eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}`),
	// URL query credentials (https://host/path?token=abc&x=1 -> token=***)
	regexp.MustCompile(`(?i)([?&](?:token|key|api[_-]?key|apikey|secret|password)=)[^&\s]+`),
}

const redactedMarker = "***"

// RedactScreenLines returns a copy of lines with credential-looking values
// masked. The input is never modified.
func RedactScreenLines(lines []string) []string {
	if len(lines) == 0 {
		return lines
	}
	out := make([]string, len(lines))
	for i, line := range lines {
		out[i] = RedactLine(line)
	}
	return out
}

// RedactLine masks credential-looking substrings in one screen line.
func RedactLine(line string) string {
	if line == "" {
		return line
	}
	for _, re := range redactPatterns {
		line = re.ReplaceAllString(line, "${1}"+redactedMarker)
	}
	return line
}
