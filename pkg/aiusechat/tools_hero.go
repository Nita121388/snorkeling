// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aiusechat

import (
	"context"
	"fmt"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/aiusechat/uctypes"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
)

// HeroToolSummary is the compact identity card surfaced to Wave AI's
// `list_heroes` built-in tool (L67).
type HeroToolSummary struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Emoji    string `json:"emoji,omitempty"`
	Role     string `json:"role,omitempty"`
	Provider string `json:"provider,omitempty"`
}

// HeroToolDispatchResult is returned by Wave AI's `send_to_hero` tool.
type HeroToolDispatchResult struct {
	HeroID    string `json:"heroId"`
	RunID     string `json:"runId,omitempty"`
	Mode      string `json:"mode"`
	SkippedBy string `json:"skippedBy,omitempty"`
}

// Runtime seams wired by pkg/wshrpc/wshserver so pkg/aiusechat stays free of
// import cycles and unit tests run offline.
var (
	HeroListFn func(ctx context.Context) ([]HeroToolSummary, error)
	HeroSendFn func(ctx context.Context, heroID, message string, asInbox bool) (HeroToolDispatchResult, error)
)

type sendToHeroParams struct {
	HeroID  string `json:"hero_id"`
	Message string `json:"message"`
	AsInbox bool   `json:"as_inbox,omitempty"`
}

// GetListHeroesToolDefinition returns the Wave AI tool for discovering Heroes
// and their roles without requiring the user to memorize `@hero-id`.
func GetListHeroesToolDefinition() uctypes.ToolDefinition {
	return uctypes.ToolDefinition{
		Name:        "list_heroes",
		DisplayName: "List Heroes",
		Description: "List all configured Snorkeling Heroes (persistent specialized agents) with their id, name, emoji, and role. Call this when the user asks to delegate work without specifying an @hero id.",
		ToolLogName: "hero:list",
		InputSchema: map[string]any{
			"type":       "object",
			"properties": map[string]any{},
		},
		ToolAnyCallback: func(_ any, _ *uctypes.UIMessageDataToolUse) (any, error) {
			if HeroListFn == nil {
				return nil, fmt.Errorf("hero directory is unavailable")
			}
			heroes, err := HeroListFn(context.Background())
			if err != nil {
				return nil, err
			}
			return map[string]any{
				"heroes": heroes,
				"count":  len(heroes),
			}, nil
		},
	}
}

// GetSendToHeroToolDefinition returns the Wave AI tool for dispatching a task
// or message to a specific Hero via TriggerDispatcher.
func GetSendToHeroToolDefinition() uctypes.ToolDefinition {
	return uctypes.ToolDefinition{
		Name:        "send_to_hero",
		DisplayName: "Send to Hero",
		Description: "Send a task or message to a Snorkeling Hero by hero_id (use list_heroes first if the user did not specify @hero-id). Routes through TriggerDispatcher with anti-loop cooldown guards.",
		ToolLogName: "hero:send",
		InputSchema: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"hero_id": map[string]any{
					"type":        "string",
					"description": "Target Hero id (from @mention or list_heroes).",
				},
				"message": map[string]any{
					"type":        "string",
					"description": "Task instruction or message to deliver to the Hero.",
				},
				"as_inbox": map[string]any{
					"type":        "boolean",
					"description": "If true, append to the Hero's MEMORY/inbox.md instead of waking it immediately.",
				},
			},
			"required": []string{"hero_id", "message"},
		},
		ToolAnyCallback: func(input any, _ *uctypes.UIMessageDataToolUse) (any, error) {
			if HeroSendFn == nil {
				return nil, fmt.Errorf("hero dispatch is unavailable")
			}
			var params sendToHeroParams
			if err := utilfn.ReUnmarshal(&params, input); err != nil {
				return nil, fmt.Errorf("invalid input: %w", err)
			}
			heroID := strings.TrimSpace(params.HeroID)
			message := strings.TrimSpace(params.Message)
			if heroID == "" || message == "" {
				return nil, fmt.Errorf("hero_id and message are required")
			}
			return HeroSendFn(context.Background(), heroID, message, params.AsInbox)
		},
	}
}
