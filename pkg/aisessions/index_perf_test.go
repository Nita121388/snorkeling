// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aisessions

import (
	"strings"
	"testing"
)

func legacySummaryMatchesQuery(summary SessionSummary, query string) bool {
	query = strings.ToLower(strings.TrimSpace(query))
	if query == "" {
		return true
	}
	text := strings.ToLower(strings.Join([]string{
		summary.Key,
		summary.ID,
		summary.Source,
		summary.Title,
		summary.Snippet,
		summary.ProjectPath,
		summary.FilePath,
		summary.Note,
		strings.Join(summary.Tags, " "),
	}, " "))
	if strings.Contains(text, query) {
		return true
	}
	if stripped, changed := trimSessionIDQueryPrefix(query); changed {
		if strings.Contains(strings.ToLower(summary.ID), stripped) ||
			strings.Contains(strings.ToLower(summary.Key), stripped) {
			return true
		}
	}
	return timestampQueryMatches(summary.CreatedAt, summary.UpdatedAt, query)
}

func TestSummaryMatchesQueryExactParity(t *testing.T) {
	summaries := []SessionSummary{
		{
			Key:         "pi:abc-123:/tmp/a.jsonl",
			ID:          "abc-123",
			Source:      "pi",
			Title:       "Fix Handle Leak in Snorkeling",
			Snippet:     "Investigated ManualResetEvent leak",
			ProjectPath: "E:/code/snorkeling",
			FilePath:    "C:/Users/demo/.pi/abc-123.jsonl",
			Note:        "重要修复 NAÏVE İstanbul Kelvin",
			Tags:        []string{"perf", "后端"},
			CreatedAt:   1797780000000,
			UpdatedAt:   1797780500000,
		},
		{
			Key:         "codex:xyz-999:/tmp/b.jsonl",
			ID:          "xyz-999",
			Source:      "codex",
			Title:       "Refactor Hero Bot",
			Snippet:     "Added headless continuity",
			ProjectPath: "E:/code/other",
			Tags:        []string{"hero", "bot"},
		},
	}
	queries := []string{
		"",
		"snorkeling",
		"HANDLE",
		"missing-token",
		"后端",
		"naïve",
		"i\u0307stanbul",
		"kelvin",
		"pi abc-123", // cross-field multi-word query
		"session:abc-123",
		"id:xyz-999",
		"perf",
		"17977800",
	}

	for _, s := range summaries {
		for _, q := range queries {
			got := summaryMatchesQuery(s, q)
			want := legacySummaryMatchesQuery(s, q)
			if got != want {
				t.Fatalf("parity mismatch for id=%q query=%q: got=%v want=%v", s.ID, q, got, want)
			}
		}
	}
}

func BenchmarkSummaryMatchesQuery(b *testing.B) {
	summaries := make([]SessionSummary, 200)
	for i := range summaries {
		summaries[i] = SessionSummary{
			Key:         "pi:sess-9f8e7d6c5b4a:C:/Users/chemclin/.pi/agent/sessions/sess-9f8e7d6c5b4a.jsonl",
			ID:          "sess-9f8e7d6c5b4a",
			Source:      "pi",
			Title:       "Implement federated hub adapters and writeback verification",
			Snippet:     "Checking optimistic lock hash and CRLF preservation across files",
			ProjectPath: "E:/code/snorkeling",
			FilePath:    "C:/Users/chemclin/.pi/agent/sessions/sess-9f8e7d6c5b4a.jsonl",
			Note:        "phase-1a benchmark fixture",
			Tags:        []string{"hub", "backend", "perf"},
		}
	}
	b.Run("optimized-miss", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			for j := range summaries {
				_ = summaryMatchesQuery(summaries[j], "nomatchtoken")
			}
		}
	})
	b.Run("legacy-miss", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			for j := range summaries {
				_ = legacySummaryMatchesQuery(summaries[j], "nomatchtoken")
			}
		}
	})
	b.Run("optimized-hit-title", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			for j := range summaries {
				_ = summaryMatchesQuery(summaries[j], "federated")
			}
		}
	})
	b.Run("legacy-hit-title", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			for j := range summaries {
				_ = legacySummaryMatchesQuery(summaries[j], "federated")
			}
		}
	})
}
