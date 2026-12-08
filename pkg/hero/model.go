// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package hero

import (
	"fmt"
	"sort"
	"strings"
)

// ModelOption is one (model id, provider) catalog entry.
//
// Provider may be empty: provider-less entries (claude / codex catalogs) never
// constrain qualification, because those CLIs expect bare model names.
type ModelOption struct {
	ID       string
	Provider string
}

// QualifyModel expands a bare model id into its provider-qualified form
// "provider/id" (F-1205).
//
// Why: pi resolves a bare id against every *authenticated* provider and
// refuses to start when several of them offer it — `Error: Model "..." is
// ambiguous across providers ... Use --provider or provider/model.` A hero or
// scheduled task stores its model inside plain JSON (hero.json / settings), so
// the failure only surfaces on stage, at launch time. Qualifying at create
// time bakes the unambiguous form into that JSON.
//
// Rules:
//   - empty            -> "" (no model; the caller keeps the profile default)
//   - provider/id form -> passed through untouched (explicit user choice)
//   - bare, exactly one provider offers the id -> "provider/id"
//   - bare, several providers offer the id    -> error listing the candidates;
//     we never guess, because picking the wrong provider is a silent
//     authentication failure at launch
//   - bare, unknown id (or only provider-less entries) -> passed through
//     untouched, so unknown/custom model names stay backward compatible
func QualifyModel(model string, options []ModelOption) (string, error) {
	requested := strings.TrimSpace(model)
	if requested == "" {
		return "", nil
	}
	// A slash already means the caller qualified the model explicitly. The
	// catalog is not consulted: hero models are also used by CLIs whose
	// catalog entries may be stale, and an explicit provider/model must never
	// be rewritten.
	if strings.Contains(requested, "/") {
		return requested, nil
	}
	seen := make(map[string]bool, 2)
	providers := make([]string, 0, 2)
	for _, option := range options {
		provider := strings.TrimSpace(option.Provider)
		if option.ID != requested || provider == "" || seen[provider] {
			continue
		}
		seen[provider] = true
		providers = append(providers, provider)
	}
	sort.Strings(providers)
	switch len(providers) {
	case 0:
		// Unknown model or a provider-less catalog entry: keep the caller's
		// spelling (backward compatible with custom model names).
		return requested, nil
	case 1:
		return providers[0] + "/" + requested, nil
	default:
		candidates := make([]string, 0, len(providers))
		for _, provider := range providers {
			candidates = append(candidates, provider+"/"+requested)
		}
		return "", fmt.Errorf(
			"model %q is ambiguous across providers (%s); use the provider/model form: %s",
			requested, strings.Join(providers, ", "), strings.Join(candidates, ", "))
	}
}
