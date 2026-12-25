// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/mdblock"
)

// N73-1226-md3-block-fingerprint: `wsh md` subcommand contracts. The command
// is fully local (no RPC), so these tests drive the RunE functions directly
// against files in t.TempDir().

const mdTestDoc = "---\ntitle: 测试\n---\n" +
	"# 中文标题\n" +
	"\n" +
	"第一段。\n" +
	"\n" +
	"```go\nfmt.Println(\"hi\")\n```\n"

func resetMDFlags() {
	mdJSON = false
	mdRef = ""
	mdRev = ""
	mdReplaceFile = ""
	mdInsertAfterFile = ""
	mdInsertBeforeFile = ""
	mdDelete = false
	mdDryRun = false
	mdYes = false
}

func withMDOutput(t *testing.T) *bytes.Buffer {
	t.Helper()
	oldOut, oldErr := WrappedStdout, WrappedStderr
	buf := &bytes.Buffer{}
	WrappedStdout = buf
	WrappedStderr = buf
	t.Cleanup(func() {
		WrappedStdout, WrappedStderr = oldOut, oldErr
		resetMDFlags()
	})
	return buf
}

func writeMDTestFile(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "doc.md")
	if err := os.WriteFile(path, []byte(content), 0644); err != nil {
		t.Fatal(err)
	}
	return path
}

func mdOutlineJSON(t *testing.T, path string) (rev string, refs []string) {
	t.Helper()
	buf := withMDOutput(t)
	mdJSON = true
	if err := mdOutlineRun(mdOutlineCmd, []string{path}); err != nil {
		t.Fatal(err)
	}
	var parsed struct {
		Rev    string `json:"rev"`
		Blocks []struct {
			Index int    `json:"index"`
			Kind  string `json:"kind"`
			Ref   string `json:"ref"`
		} `json:"blocks"`
	}
	if err := json.Unmarshal(buf.Bytes(), &parsed); err != nil {
		t.Fatalf("outline JSON parse: %v\n%s", err, buf.String())
	}
	for _, b := range parsed.Blocks {
		refs = append(refs, b.Ref)
	}
	resetMDFlags() // the helper must not leak --json into the caller's patch call
	return parsed.Rev, refs
}

func TestWshMdSubcommandsRegistered(t *testing.T) {
	registered := map[string]bool{}
	for _, c := range rootCmd.Commands() {
		registered[c.Name()] = true
	}
	if !registered["md"] {
		t.Fatalf("wsh md is not registered on rootCmd")
	}
	find := func(name string) *cobra.Command {
		for _, c := range mdCmd.Commands() {
			if c.Name() == name {
				return c
			}
		}
		return nil
	}
	for _, name := range []string{"outline", "read", "patch"} {
		if find(name) == nil {
			t.Fatalf("wsh md %s is not registered", name)
		}
	}
	for _, flag := range []string{"ref", "rev", "replace-file", "insert-after-file", "insert-before-file", "delete", "dry-run", "yes", "json"} {
		if mdPatchCmd.Flag(flag) == nil {
			t.Errorf("wsh md patch is missing --%s", flag)
		}
	}
	if mdOutlineCmd.Flag("json") == nil || mdReadCmd.Flag("json") == nil {
		t.Errorf("outline/read are missing the inherited --json flag")
	}
}

func TestWshMdOutline(t *testing.T) {
	path := writeMDTestFile(t, mdTestDoc)
	buf := withMDOutput(t)
	if err := mdOutlineRun(mdOutlineCmd, []string{path}); err != nil {
		t.Fatal(err)
	}
	out := buf.String()
	for _, want := range []string{"rev: ", "#1~", "frontmatter", "heading(1)", "中文标题", "code", "paragraph", "第一段。"} {
		if !strings.Contains(out, want) {
			t.Fatalf("outline output missing %q:\n%s", want, out)
		}
	}

	mdJSON = true
	buf2 := withMDOutput(t)
	if err := mdOutlineRun(mdOutlineCmd, []string{path}); err != nil {
		t.Fatal(err)
	}
	var parsed struct {
		Rev    string `json:"rev"`
		Blocks []struct {
			Index       int    `json:"index"`
			Kind        string `json:"kind"`
			Ref         string `json:"ref"`
			Fingerprint string `json:"fingerprint"`
			Preview     string `json:"preview"`
			Raw         string `json:"raw"`
		} `json:"blocks"`
	}
	if err := json.Unmarshal(buf2.Bytes(), &parsed); err != nil {
		t.Fatalf("outline JSON parse: %v\n%s", err, buf2.String())
	}
	if parsed.Rev != mdblock.ComputeRev([]byte(mdTestDoc)) {
		t.Fatalf("outline rev = %q", parsed.Rev)
	}
	if len(parsed.Blocks) != 4 {
		t.Fatalf("outline found %d blocks, want 4: %+v", len(parsed.Blocks), parsed.Blocks)
	}
	for _, b := range parsed.Blocks {
		if b.Raw != "" {
			t.Errorf("outline JSON must not carry raw block content, block %d did", b.Index)
		}
	}
	if parsed.Blocks[1].Kind != "heading" || parsed.Blocks[1].Fingerprint == "" {
		t.Fatalf("heading block wrong: %+v", parsed.Blocks[1])
	}
}

func TestWshMdReadWholeFileAndByRef(t *testing.T) {
	path := writeMDTestFile(t, mdTestDoc)

	// Whole file: raw bytes.
	buf := withMDOutput(t)
	if err := mdReadRun(mdReadCmd, []string{path}); err != nil {
		t.Fatal(err)
	}
	if buf.String() != mdTestDoc {
		t.Fatalf("read without --ref must dump the file verbatim, got %q", buf.String())
	}

	// By ref: exactly the heading block.
	mdRef = mdblock.FormatRef(2, mdblock.BlockFingerprint(mdblock.BlockHeading, "# 中文标题\n"))
	buf = withMDOutput(t)
	if err := mdReadRun(mdReadCmd, []string{path}); err != nil {
		t.Fatal(err)
	}
	if buf.String() != "# 中文标题\n" {
		t.Fatalf("read --ref output = %q", buf.String())
	}

	// JSON mode with a ref.
	mdJSON = true
	mdRef = mdblock.FormatRef(2, mdblock.BlockFingerprint(mdblock.BlockHeading, "# 中文标题\n"))
	buf = withMDOutput(t)
	if err := mdReadRun(mdReadCmd, []string{path}); err != nil {
		t.Fatal(err)
	}
	var parsed struct {
		Rev     string `json:"rev"`
		Drifted bool   `json:"drifted"`
		Block   struct {
			Index int    `json:"index"`
			Kind  string `json:"kind"`
			Raw   string `json:"raw"`
		} `json:"block"`
	}
	if err := json.Unmarshal(buf.Bytes(), &parsed); err != nil {
		t.Fatalf("read JSON parse: %v\n%s", err, buf.String())
	}
	if parsed.Drifted || parsed.Block.Index != 2 || parsed.Block.Kind != "heading" || parsed.Block.Raw != "# 中文标题\n" {
		t.Fatalf("read --ref --json wrong: %+v", parsed)
	}
}

func TestWshMdReadDriftedRefStillResolves(t *testing.T) {
	path := writeMDTestFile(t, mdTestDoc)
	headingRef := mdblock.FormatRef(2, mdblock.BlockFingerprint(mdblock.BlockHeading, "# 中文标题\n"))
	// Rewrite the file with a new first block, so the heading moved to #3.
	updated := "intro line\n\n" + mdTestDoc
	if err := os.WriteFile(path, []byte(updated), 0644); err != nil {
		t.Fatal(err)
	}
	mdRef = headingRef
	buf := withMDOutput(t)
	if err := mdReadRun(mdReadCmd, []string{path}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(buf.String(), "drifted") || !strings.Contains(buf.String(), "# 中文标题") {
		t.Fatalf("a drifted ref must still resolve, got:\n%s", buf.String())
	}
}

func TestWshMdPatchDefaultIsDryRun(t *testing.T) {
	path := writeMDTestFile(t, mdTestDoc)
	rev, refs := mdOutlineJSON(t, path)
	payload := filepath.Join(t.TempDir(), "payload.md")
	if err := os.WriteFile(payload, []byte("# 换掉的标题\n第二行"), 0644); err != nil {
		t.Fatal(err)
	}
	mdRef = refs[1] // the heading
	mdRev = rev
	mdReplaceFile = payload
	// No --yes: must preview and must not write.
	buf := withMDOutput(t)
	if err := mdPatchRun(mdPatchCmd, []string{path}); err != nil {
		t.Fatal(err)
	}
	out := buf.String()
	if !strings.Contains(out, "dry-run") {
		t.Fatalf("default patch must be a dry-run preview:\n%s", out)
	}
	if !strings.Contains(out, "changes:") || !strings.Contains(out, "~ #2 heading") {
		t.Fatalf("dry-run must show the block diff:\n%s", out)
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(after) != mdTestDoc {
		t.Fatalf("a patch without --yes must not modify the file")
	}
}

func TestWshMdPatchYesWritesChinese(t *testing.T) {
	path := writeMDTestFile(t, mdTestDoc)
	rev, refs := mdOutlineJSON(t, path)
	payload := filepath.Join(t.TempDir(), "payload.md")
	if err := os.WriteFile(payload, []byte("# 换掉的标题\n第二行"), 0644); err != nil {
		t.Fatal(err)
	}
	mdRef = refs[1]
	mdRev = rev
	mdReplaceFile = payload
	mdYes = true
	buf := withMDOutput(t)
	if err := mdPatchRun(mdPatchCmd, []string{path}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(buf.String(), "written") {
		t.Fatalf("patch --yes must report a write:\n%s", buf.String())
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(after), "# 换掉的标题\n第二行\n") {
		t.Fatalf("file must contain the Chinese replacement, got %q", after)
	}
	if !strings.Contains(string(after), "第一段。") || !strings.Contains(string(after), "title: 测试") {
		t.Fatalf("other blocks must survive the patch, got %q", after)
	}
	if mdblock.ComputeRev(after) == rev {
		t.Fatalf("rev must change after a real write")
	}
}

func TestWshMdPatchWrongRevRefuses(t *testing.T) {
	path := writeMDTestFile(t, mdTestDoc)
	_, refs := mdOutlineJSON(t, path)
	payload := filepath.Join(t.TempDir(), "payload.md")
	if err := os.WriteFile(payload, []byte("# nope"), 0644); err != nil {
		t.Fatal(err)
	}
	mdRef = refs[1]
	mdRev = "000000000000"
	mdReplaceFile = payload
	mdYes = true
	buf := withMDOutput(t)
	err := mdPatchRun(mdPatchCmd, []string{path})
	if err == nil || !errors.Is(err, mdblock.ErrConflict) {
		t.Fatalf("wrong rev must be ErrConflict, got %v", err)
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(after) != mdTestDoc {
		t.Fatalf("a rejected patch must leave the file unchanged, got %q", after)
	}
	_ = buf
}

func TestWshMdPatchUsageErrors(t *testing.T) {
	path := writeMDTestFile(t, mdTestDoc)
	rev, refs := mdOutlineJSON(t, path)

	// No payload op.
	mdRef = refs[1]
	mdRev = rev
	if err := mdPatchRun(mdPatchCmd, []string{path}); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("missing payload must be E_USAGE, got %v", err)
	}

	// Two payload ops.
	resetMDFlags()
	mdRef = refs[1]
	mdRev = rev
	mdDelete = true
	mdInsertAfterFile = "-"
	if err := mdPatchRun(mdPatchCmd, []string{path}); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("conflicting payloads must be E_USAGE, got %v", err)
	}

	// Missing --ref.
	resetMDFlags()
	mdRev = rev
	mdDelete = true
	if err := mdPatchRun(mdPatchCmd, []string{path}); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("missing --ref must be E_USAGE, got %v", err)
	}

	// Missing --rev.
	resetMDFlags()
	mdRef = refs[1]
	mdDelete = true
	if err := mdPatchRun(mdPatchCmd, []string{path}); err == nil || !strings.Contains(err.Error(), "E_USAGE") {
		t.Fatalf("missing --rev must be E_USAGE, got %v", err)
	}
}

func TestWshMdPatchDeleteAndInsert(t *testing.T) {
	path := writeMDTestFile(t, "aaa\n\nbbb\n\nccc\n")
	rev, refs := mdOutlineJSON(t, path)

	// Delete the middle block.
	mdRef = refs[1]
	mdRev = rev
	mdDelete = true
	mdYes = true
	if err := mdPatchRun(mdPatchCmd, []string{path}); err != nil {
		t.Fatal(err)
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(after) != "aaa\n\nccc\n" {
		t.Fatalf("delete result = %q", after)
	}

	// Insert after the first block.
	resetMDFlags()
	rev2, refs2 := mdOutlineJSON(t, path)
	payload := filepath.Join(t.TempDir(), "payload.md")
	if err := os.WriteFile(payload, []byte("新增段落 中文"), 0644); err != nil {
		t.Fatal(err)
	}
	mdRef = refs2[0]
	mdRev = rev2
	mdInsertAfterFile = payload
	mdYes = true
	if err := mdPatchRun(mdPatchCmd, []string{path}); err != nil {
		t.Fatal(err)
	}
	after, err = os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(after) != "aaa\n\n新增段落 中文\n\nccc\n" {
		t.Fatalf("insert-after result = %q", after)
	}
}
