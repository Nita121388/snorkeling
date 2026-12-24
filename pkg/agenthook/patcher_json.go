// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
)

// patcher_json.go is the structured JSON patcher for host hook configs
// (codex hooks.json, claude settings.json, antigravity hooks.json).
//
// Contract (P3 red line): never rewrite the file as a whole-document blob.
// Inject and remove only the entries whose command carries the Snorkeling
// integration id marker (IsManagedHookCommand), so the user's own hooks —
// and every other key in the document — survive byte-identical semantics.

// ReadJSONObjectFile parses path as a JSON object; a missing or empty file is
// an empty object, never an error.
func ReadJSONObjectFile(path string) (map[string]any, error) {
	barr, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return map[string]any{}, nil
	}
	if err != nil {
		return nil, err
	}
	if len(strings.TrimSpace(string(barr))) == 0 {
		return map[string]any{}, nil
	}
	var data map[string]any
	if err := json.Unmarshal(barr, &data); err != nil {
		return nil, fmt.Errorf("failed to parse %s: %w", path, err)
	}
	if data == nil {
		data = map[string]any{}
	}
	return data, nil
}

// WriteJSONObjectFile writes the object back with stable 2-space indent.
func WriteJSONObjectFile(path string, data map[string]any) error {
	barr, err := json.MarshalIndent(data, "", "  ")
	if err != nil {
		return err
	}
	barr = append(barr, '\n')
	return os.WriteFile(path, barr, 0o644)
}

// MarshalJSONObject renders an object exactly the way WriteJSONObjectFile
// writes it, so dry-run diffs show the same bytes an install would produce.
func MarshalJSONObject(data map[string]any) ([]byte, error) {
	barr, err := json.MarshalIndent(data, "", "  ")
	if err != nil {
		return nil, err
	}
	return append(barr, '\n'), nil
}

// EnsureHooksObject returns the "hooks" object of a host config document,
// creating it when absent.
func EnsureHooksObject(data map[string]any, path string) (map[string]any, error) {
	rawHooks, found := data["hooks"]
	if !found {
		hooks := map[string]any{}
		data["hooks"] = hooks
		return hooks, nil
	}
	hooks, ok := rawHooks.(map[string]any)
	if !ok {
		return nil, fmt.Errorf("hooks in %s must be a JSON object", path)
	}
	return hooks, nil
}

// EnsureCommandHook adds the managed command hook for one event unless the
// exact command is already present.
func EnsureCommandHook(hooks map[string]any, event string, command string, timeout int, matcher string) error {
	entries, err := HookEntries(hooks[event], event)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		entryObj, ok := entry.(map[string]any)
		if !ok {
			continue
		}
		hookList, ok := entryObj["hooks"].([]any)
		if !ok {
			continue
		}
		for _, hook := range hookList {
			hookObj, ok := hook.(map[string]any)
			if !ok {
				continue
			}
			if hookObj["type"] == "command" && hookObj["command"] == command {
				return nil
			}
		}
	}

	hook := map[string]any{
		"type":    "command",
		"command": command,
		"timeout": float64(timeout),
	}
	entry := map[string]any{
		"hooks": []any{hook},
	}
	if matcher != "" {
		entry["matcher"] = matcher
	}
	hooks[event] = append(entries, entry)
	return nil
}

func HookEntries(raw any, event string) ([]any, error) {
	if raw == nil {
		return []any{}, nil
	}
	entries, ok := raw.([]any)
	if !ok {
		return nil, fmt.Errorf("hook entries for %s must be a JSON array", event)
	}
	return entries, nil
}

func CommandHookInstalled(path string, event string, command string) bool {
	file, err := ReadJSONObjectFile(path)
	if err != nil {
		return false
	}
	hooks, err := EnsureHooksObject(file, path)
	if err != nil {
		return false
	}
	entries, err := HookEntries(hooks[event], event)
	if err != nil {
		return false
	}
	for _, entry := range entries {
		entryObj, ok := entry.(map[string]any)
		if !ok {
			continue
		}
		hookList, ok := entryObj["hooks"].([]any)
		if !ok {
			continue
		}
		for _, hook := range hookList {
			hookObj, ok := hook.(map[string]any)
			if !ok {
				continue
			}
			if hookObj["type"] == "command" && hookObj["command"] == command {
				return true
			}
		}
	}
	return false
}

// PruneManagedCommandHooks removes every managed command hook entry (ours),
// leaving every user hook entry in place. Events that become empty are
// dropped; a "hooks" object that becomes empty is dropped by
// StripManagedHooks.
func PruneManagedCommandHooks(hooks map[string]any) {
	for event, rawEntries := range hooks {
		entries, ok := rawEntries.([]any)
		if !ok {
			continue
		}
		var keptEntries []any
		for _, entry := range entries {
			entryObj, ok := entry.(map[string]any)
			if !ok {
				keptEntries = append(keptEntries, entry)
				continue
			}
			hookList, ok := entryObj["hooks"].([]any)
			if !ok {
				keptEntries = append(keptEntries, entry)
				continue
			}
			var keptHooks []any
			for _, hook := range hookList {
				hookObj, ok := hook.(map[string]any)
				if !ok {
					keptHooks = append(keptHooks, hook)
					continue
				}
				if hookObj["type"] == "command" && IsManagedHookCommand(fmt.Sprint(hookObj["command"])) {
					continue
				}
				keptHooks = append(keptHooks, hook)
			}
			if len(keptHooks) == 0 {
				continue
			}
			entryObj["hooks"] = keptHooks
			keptEntries = append(keptEntries, entryObj)
		}
		if len(keptEntries) == 0 {
			delete(hooks, event)
		} else {
			hooks[event] = keptEntries
		}
	}
}

// IsManagedHookCommand reports whether a hook command belongs to the Snorkeling
// integration (the script basename is the marker).
func IsManagedHookCommand(command string) bool {
	return strings.Contains(command, HookInstallBaseName+".sh") ||
		strings.Contains(command, HookInstallBaseName+".ps1") ||
		strings.Contains(command, HookInstallBaseName+".cmd")
}

// StripManagedHooks is the in-memory uninstall transform for hooks-object
// host configs: prune our entries, drop an emptied "hooks" key, leave
// everything else (and unknown document keys) untouched.
func StripManagedHooks(data map[string]any) {
	hooks, ok := data["hooks"].(map[string]any)
	if !ok {
		return
	}
	PruneManagedCommandHooks(hooks)
	if len(hooks) == 0 {
		delete(data, "hooks")
	}
}

// PlanJSONTransform is the pure core of both install and uninstall: parse the
// current file bytes, apply mutate to the parsed object, and render the
// would-be new bytes without touching the disk.
func PlanJSONTransform(current []byte, mutate func(map[string]any) error) ([]byte, bool, error) {
	var data map[string]any
	trimmed := strings.TrimSpace(string(current))
	if trimmed != "" {
		if err := json.Unmarshal(current, &data); err != nil {
			return nil, false, fmt.Errorf("failed to parse JSON: %w", err)
		}
	}
	if data == nil {
		data = map[string]any{}
	}
	if mutate != nil {
		if err := mutate(data); err != nil {
			return nil, false, err
		}
	}
	after, err := MarshalJSONObject(data)
	if err != nil {
		return nil, false, err
	}
	changed := trimmed == "" || string(after) != string(current)
	return after, changed, nil
}

// HasManagedHookCommand reports whether a parsed hooks file still carries any
// managed command entry.
func HasManagedHookCommand(data map[string]any) bool {
	hooks, ok := data["hooks"].(map[string]any)
	if !ok {
		return false
	}
	for _, rawEntries := range hooks {
		entries, ok := rawEntries.([]any)
		if !ok {
			continue
		}
		for _, entry := range entries {
			entryObj, ok := entry.(map[string]any)
			if !ok {
				continue
			}
			hookList, ok := entryObj["hooks"].([]any)
			if !ok {
				continue
			}
			for _, hook := range hookList {
				hookObj, ok := hook.(map[string]any)
				if !ok {
					continue
				}
				if hookObj["type"] == "command" && IsManagedHookCommand(fmt.Sprint(hookObj["command"])) {
					return true
				}
			}
		}
	}
	return false
}
