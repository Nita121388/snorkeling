// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentgate

import (
	"fmt"
	"strings"
)

// GateDiagnostic is the structured context behind a waiting_user dispatch. It
// is rendered into a Markdown pack that a user can paste into any agent so it
// can fix the local rule/plugin instead of guessing.
type GateDiagnostic struct {
	Version int `json:"version"`

	Provider   string   `json:"provider,omitempty"`
	Profile    string   `json:"profile,omitempty"`
	Cmd        string   `json:"cmd,omitempty"`
	Args       []string `json:"args,omitempty"`
	BlockId    string   `json:"blockId"`
	TabId      string   `json:"tabId,omitempty"`
	DispatchId string   `json:"dispatchId,omitempty"`

	ElapsedMs   int64  `json:"elapsedMs"`
	QuietMs     int64  `json:"quietMs"`
	HookSeen    bool   `json:"hookSeen"`
	HookState   string `json:"hookState,omitempty"`
	InAltScreen bool   `json:"inAltScreen"`

	Decision    GateDecision `json:"decision"`
	ScreenLines []string     `json:"screenLines"` // already redacted by the snapshot

	RulesDir     string `json:"rulesDir,omitempty"`
	DetectorsDir string `json:"detectorsDir,omitempty"`
}

// ruleProtocolTemplate is deliberately tiny: an agent can copy it and only
// replace the strings, with no schema guessing.
const ruleProtocolTemplate = `{
  "version": 1,
  "provider": "<provider|*>",
  "rules": [
    {
      "id": "<unique-id>",
      "priority": 100,
      "match": { "allContains": ["<text on screen>"], "anyRegex": ["(?i)<pattern>"] },
      "result": {
        "state": "blocked",
        "kind": "update_prompt",
        "confidence": 0.9,
        "summary": "<one line>",
        "action": { "type": "ask_user" }
      }
    }
  ]
}`

const scriptProtocolTemplate = `#!/bin/sh
# stdin: GateInput JSON (screenLines, inAltScreen, hookSeen, ...)
# stdout: one GateDecision JSON object — nothing else.
cat >/dev/null
echo '{"state":"blocked","kind":"unknown","confidence":0.7,"summary":"why","action":{"type":"ask_user"}}'
`

// FormatDiagnosticForAgent renders a redacted, self-contained Markdown pack:
// the user pastes it to an agent and the agent can edit the local rule/plugin
// files it names, or help with controlled TUI keys.
func FormatDiagnosticForAgent(diag GateDiagnostic) string {
	var b strings.Builder
	b.WriteString("## Background agent TUI is stuck on a startup interaction gate\n\n")
	b.WriteString("The message below was **not injected** (it is preserved server-side as `waiting_user`).\n")
	b.WriteString("Please: 1) identify what this screen is (login / update prompt / directory trust / first-run onboarding / already ready);\n")
	b.WriteString("2) add or fix a local gate rule file (or detector script) for it and explain why;\n")
	b.WriteString("3) for low-risk prompts (e.g. skip an update) you may also use `wsh block read` / `wsh block key` if available.\n\n")

	b.WriteString("### Context\n\n")
	b.WriteString("| field | value |\n|---|---|\n")
	writeRow := func(k, v string) {
		if v == "" {
			v = "—"
		}
		b.WriteString(fmt.Sprintf("| %s | %s |\n", k, mdCell(v)))
	}
	writeRow("provider", diag.Provider)
	writeRow("profile", diag.Profile)
	writeRow("cmd", strings.TrimSpace(diag.Cmd+" "+strings.Join(diag.Args, " ")))
	writeRow("blockId", diag.BlockId)
	writeRow("tabId", diag.TabId)
	writeRow("dispatchId", diag.DispatchId)
	writeRow("elapsedMs", fmt.Sprintf("%d", diag.ElapsedMs))
	writeRow("quietMs", fmt.Sprintf("%d", diag.QuietMs))
	writeRow("hookSeen", fmt.Sprintf("%v", diag.HookSeen))
	writeRow("hookState", diag.HookState)
	writeRow("inAltScreen", fmt.Sprintf("%v", diag.InAltScreen))
	writeRow("gate", fmt.Sprintf("%s/%s (detector: %s)", diag.Decision.State, diag.Decision.Kind, diag.Decision.Detector))
	writeRow("summary", diag.Decision.Summary)

	b.WriteString("\n### Local rule / plugin paths\n\n")
	if diag.RulesDir != "" {
		b.WriteString(fmt.Sprintf("- User rules directory: `%s/` (one JSON file per provider, e.g. `%s.json`)\n", diag.RulesDir, firstNonEmpty(diag.Provider, "default")))
	}
	if diag.DetectorsDir != "" {
		b.WriteString(fmt.Sprintf("- Detector scripts directory: `%s/` (e.g. `%s.sh` or `default.py`; scripts require `agent:gatedetector.enablescripts: true`)\n", diag.DetectorsDir, firstNonEmpty(diag.Provider, "default")))
	}

	b.WriteString("\n### Detector trace\n\n")
	if len(diag.Decision.Trace) == 0 {
		b.WriteString("(no detector ran or none recorded)\n")
	} else {
		for _, tr := range diag.Decision.Trace {
			if tr.Error != "" {
				b.WriteString(fmt.Sprintf("- `%s` — error: %s\n", tr.Detector, tr.Error))
				continue
			}
			b.WriteString(fmt.Sprintf("- `%s` — matched=%v state=%s kind=%s\n", tr.Detector, tr.Matched, tr.State, tr.Kind))
		}
	}

	b.WriteString("\n### Current screen (redacted)\n\n")
	screenLines := RedactScreenLines(diag.ScreenLines)
	if len(screenLines) == 0 {
		b.WriteString("(screen snapshot unavailable — the block has no readable term output)\n")
	} else {
		b.WriteString("```text\n")
		for i, line := range screenLines {
			b.WriteString(fmt.Sprintf("%3d | %s\n", i+1, line))
		}
		b.WriteString("```\n")
	}

	b.WriteString("\n### Rule file template (JSON)\n\n```json\n")
	b.WriteString(ruleProtocolTemplate)
	b.WriteString("\n```\n")

	b.WriteString("\n### Detector script template (stdin=GateInput JSON, stdout=GateDecision JSON)\n\n```sh\n")
	b.WriteString(scriptProtocolTemplate)
	b.WriteString("```\n")

	b.WriteString("\n### Note\n\n")
	b.WriteString("- Rules/screens are already redacted; do not ask for raw terminal output containing credentials.\n")
	b.WriteString("- High-risk gates (`auth_required`, `trust_prompt`, `unknown`) are always suspended for a human; no rule or script can auto-skip them.\n")
	return b.String()
}

func mdCell(s string) string {
	s = strings.ReplaceAll(s, "\n", " ")
	s = strings.ReplaceAll(s, "|", "\\|")
	return s
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}
