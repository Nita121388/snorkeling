// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hero

import (
	"strings"
	"testing"
)

// TestModelQualifier guards the F-1205 contract: hero.json / task models may
// be bare only when the provider is unambiguous. pi refuses a bare id that is
// authenticated under several providers ("ambiguous across providers"), so
// the create path must expand it to provider/id up front — or refuse with
// the candidate list instead of persisting a launch that will die on stage.
func TestModelQualifier(t *testing.T) {
	// Mirrors the real failure: one bare id offered by three authenticated
	// providers, one by exactly one provider, one provider-less entry
	// (claude/codex style) and one unknown id.
	catalog := []ModelOption{
		{ID: "deepseek-v4.1-flash", Provider: "deepseek"},
		{ID: "deepseek-v4.1-flash", Provider: "deepseek-copy"},
		{ID: "deepseek-v4.1-flash", Provider: "kakkakou"},
		{ID: "glm-5.2", Provider: "cc-switch-open-code-go"},
		{ID: "claude-sonnet-4-6"},
	}
	cases := []struct {
		name    string
		model   string
		want    string
		wantErr string
	}{
		{"empty stays empty", "", "", ""},
		{"bare id under exactly one provider is qualified", "glm-5.2", "cc-switch-open-code-go/glm-5.2", ""},
		{"provider/id form passes through untouched", "deepseek/deepseek-v4.1-flash", "deepseek/deepseek-v4.1-flash", ""},
		{"unknown model passes through (compat)", "totally-unknown-model", "totally-unknown-model", ""},
		{"provider-less catalog id stays bare", "claude-sonnet-4-6", "claude-sonnet-4-6", ""},
		{"surrounding whitespace is trimmed", "  glm-5.2  ", "cc-switch-open-code-go/glm-5.2", ""},
		{"ambiguous bare id is an error, not a guess", "deepseek-v4.1-flash", "", "is ambiguous across providers"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := QualifyModel(tc.model, catalog)
			if tc.wantErr != "" {
				if err == nil {
					t.Fatalf("QualifyModel(%q) = %q, want an error containing %q", tc.model, got, tc.wantErr)
				}
				if !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("error %q must contain %q", err.Error(), tc.wantErr)
				}
				// The error must list every candidate so the caller can pick.
				for _, candidate := range []string{
					"deepseek/deepseek-v4.1-flash",
					"deepseek-copy/deepseek-v4.1-flash",
					"kakkakou/deepseek-v4.1-flash",
				} {
					if !strings.Contains(err.Error(), candidate) {
						t.Fatalf("error must list candidate %s, got: %v", candidate, err)
					}
				}
				// ...and point at the provider/model fix.
				if !strings.Contains(err.Error(), "provider/model") {
					t.Fatalf("error must point at the provider/model form, got: %v", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("QualifyModel(%q) errored: %v", tc.model, err)
			}
			if got != tc.want {
				t.Fatalf("QualifyModel(%q) = %q, want %q", tc.model, got, tc.want)
			}
		})
	}
}

// TestModelQualifierEmptyCatalog: with no model discovery at all (fresh
// machine, no pi models.json), every model — bare or qualified — must pass
// through untouched. Qualification must never break creates.
func TestModelQualifierEmptyCatalog(t *testing.T) {
	for _, model := range []string{"deepseek-v4.1-flash", "deepseek/deepseek-v4.1-flash", ""} {
		got, err := QualifyModel(model, nil)
		if err != nil {
			t.Fatalf("QualifyModel(%q) with a nil catalog errored: %v", model, err)
		}
		if got != model {
			t.Fatalf("QualifyModel(%q) with a nil catalog = %q, want passthrough", model, got)
		}
	}
}
