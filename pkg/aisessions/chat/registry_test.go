// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import "testing"

func TestProviderRegistry(t *testing.T) {
	provider, err := ProviderForSource(SourcePi)
	if err != nil {
		t.Fatalf("ProviderForSource(%q): %v", SourcePi, err)
	}
	if provider.Source() != SourcePi {
		t.Fatalf("provider source = %q, want %q", provider.Source(), SourcePi)
	}

	providers := AvailableProviders()
	var pi *ProviderDescriptor
	for i := range providers {
		if providers[i].Source == SourcePi {
			pi = &providers[i]
			break
		}
	}
	if pi == nil {
		t.Fatalf("AvailableProviders() = %#v, want pi", providers)
	}
	if !pi.Capabilities.SupportsStreaming {
		t.Fatal("pi provider must advertise streaming support")
	}
}

func TestProviderForSourceRejectsUnknownSource(t *testing.T) {
	if _, err := ProviderForSource("unknown"); err == nil {
		t.Fatal("ProviderForSource accepted an unknown source")
	}
}

// TestAvailableProvidersIncludesAllHarnesses pins the multi-harness registry
// (F-1213 Pack 4/4b): pi, claude, codex and antigravity are all advertised.
func TestAvailableProvidersIncludesAllHarnesses(t *testing.T) {
	providers := AvailableProviders()
	got := map[string]bool{}
	for _, p := range providers {
		got[p.Source] = true
	}
	for _, want := range []string{SourcePi, SourceClaude, SourceCodex, SourceAntigravity} {
		if !got[want] {
			t.Fatalf("AvailableProviders() is missing %q: %#v", want, providers)
		}
	}
	// Every advertised provider must resolve back to itself.
	for _, want := range []string{SourceClaude, SourceCodex, SourceAntigravity} {
		p, err := ProviderForSource(want)
		if err != nil {
			t.Fatalf("ProviderForSource(%q): %v", want, err)
		}
		if p.Source() != want {
			t.Fatalf("provider source = %q, want %q", p.Source(), want)
		}
	}
}
