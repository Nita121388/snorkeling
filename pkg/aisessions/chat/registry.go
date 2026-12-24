// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chat

import (
	"fmt"
	"os/exec"
	"sort"
	"sync"
	"time"
)

// ProviderDescriptor is the GUI-chat capability information for one source.
type ProviderDescriptor struct {
	Source       string       `json:"source"`
	Capabilities Capabilities `json:"capabilities"`
}

// ProviderFactory creates a fresh adapter for one live GUI chat session.
type ProviderFactory func() Provider

var providerFactories = map[string]ProviderFactory{
	SourcePi:          NewPiAdapter,
	SourceClaude:      NewClaudeAdapter,
	SourceCodex:       NewCodexAdapter,
	SourceAntigravity: NewAntigravityAdapter,
	SourceOpencode:    NewOpencodeAdapter,
}

// RegisterProviderFactory overrides the adapter factory for one source and
// returns the previous factory (nil if none). Intended for tests (offline
// fake providers) and future dynamic plugin providers (Pack P5); production
// code uses the compile-time table. Callers must restore the previous
// factory when done.
func RegisterProviderFactory(source string, factory ProviderFactory) ProviderFactory {
	prev := providerFactories[source]
	if factory == nil {
		delete(providerFactories, source)
	} else {
		providerFactories[source] = factory
	}
	return prev
}

// cliProbeTTL bounds the process-level exec.LookPath cache behind
// Capabilities.CLIAvailable. The probe is a PATH stat so it is cheap, but
// AvailableProviders answers an HTTP request; caching keeps the endpoint
// constant-time even with a polluted PATH.
const cliProbeTTL = 30 * time.Second

type cliProbeEntry struct {
	available bool
	probedAt  time.Time
}

var cliProbeCache = struct {
	sync.Mutex
	byBinary map[string]cliProbeEntry
}{byBinary: map[string]cliProbeEntry{}}

// ProbeCLIAvailable reports whether binary is resolvable on PATH (30s TTL
// cache). Empty binary names are "available" (adapters without a CLI).
func ProbeCLIAvailable(binary string) bool {
	if binary == "" {
		return true
	}
	cliProbeCache.Lock()
	if entry, ok := cliProbeCache.byBinary[binary]; ok && time.Since(entry.probedAt) < cliProbeTTL {
		cliProbeCache.Unlock()
		return entry.available
	}
	cliProbeCache.Unlock()
	_, err := exec.LookPath(binary)
	available := err == nil
	cliProbeCache.Lock()
	cliProbeCache.byBinary[binary] = cliProbeEntry{available: available, probedAt: time.Now()}
	cliProbeCache.Unlock()
	return available
}

// ResetCLIProbeCacheForTest flushes the probe cache (tests only).
func ResetCLIProbeCacheForTest() {
	cliProbeCache.Lock()
	cliProbeCache.byBinary = map[string]cliProbeEntry{}
	cliProbeCache.Unlock()
}

// ProviderForSource resolves a GUI-chat source from the central registry.
func ProviderForSource(source string) (Provider, error) {
	factory, ok := providerFactories[source]
	if !ok {
		return nil, fmt.Errorf("chat not supported for source %q", source)
	}
	provider := factory()
	if provider == nil || provider.Source() != source {
		return nil, fmt.Errorf("invalid chat provider registration for source %q", source)
	}
	return provider, nil
}

// AvailableProviders lists the sources that can be driven through GUI chat.
func AvailableProviders() []ProviderDescriptor {
	sources := make([]string, 0, len(providerFactories))
	for source := range providerFactories {
		sources = append(sources, source)
	}
	sort.Strings(sources)

	providers := make([]ProviderDescriptor, 0, len(sources))
	for _, source := range sources {
		provider, err := ProviderForSource(source)
		if err == nil {
			providers = append(providers, ProviderDescriptor{
				Source:       source,
				Capabilities: provider.Capabilities(),
			})
		}
	}
	return providers
}
