// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/mdblock"
)

// wsh md: structure-aware Markdown block editing. The whole command is
// local-file only (no RPC), so it also works in the wshremote slim build:
// an agent on a remote host can outline/read/patch Markdown notes with the
// same byte-precision guarantees as locally.

var (
	mdJSON             bool
	mdRef              string
	mdRev              string
	mdReplaceFile      string
	mdInsertAfterFile  string
	mdInsertBeforeFile string
	mdDelete           bool
	mdDryRun           bool
	mdYes              bool
)

var mdCmd = &cobra.Command{
	Use:   "md",
	Short: "Structure-aware Markdown block editing (outline/read/patch)",
	Long: `Edit Markdown by block instead of by line.

  wsh md outline <file> [--json]     list blocks with refs + file rev
  wsh md read <file> [--ref <ref>] [--json]
                                      read the file or one block (resolves
                                      refs that drifted to a new position)
  wsh md patch <file> --ref <ref> --rev <rev> (--replace-file <path|-> |
      --insert-after-file <path|-> | --insert-before-file <path|-> | --delete)
      [--dry-run] [--yes] [--json]
                                      patch one block by ref

A ref is #<index>~<fingerprint>, printed by outline/read. The rev is the
12-hex revision of the file from the same output; a patch refuses to write
when the rev does not match what is on disk. Payloads come from files (or
"-" for stdin), never argv, so CJK text stays intact on Windows.

Patches are dry-run by default: without --yes the command only prints the
block-level diff preview and never writes.`,
}

var mdOutlineCmd = &cobra.Command{
	Use:   "outline <file>",
	Short: "List the top-level blocks of a Markdown file (refs + rev)",
	Args:  cobra.ExactArgs(1),
	RunE:  mdOutlineRun,
}

var mdReadCmd = &cobra.Command{
	Use:   "read <file> [--ref <ref>] [--json]",
	Short: "Read the whole file or one block (by ref)",
	Args:  cobra.ExactArgs(1),
	RunE:  mdReadRun,
}

var mdPatchCmd = &cobra.Command{
	Use:   "patch <file> --ref <ref> [--rev <12hex>] (--replace-file <path|-> | --insert-after-file <path|-> | --insert-before-file <path|-> | --delete) [--dry-run] [--yes] [--json]",
	Short: "Patch one Markdown block by ref (dry-run unless --yes)",
	Args:  cobra.ExactArgs(1),
	RunE:  mdPatchRun,
}

func init() {
	mdCmd.PersistentFlags().BoolVar(&mdJSON, "json", false, "output as JSON")
	mdReadCmd.Flags().StringVar(&mdRef, "ref", "", "block ref (#<index>~<fingerprint>) to read instead of the whole file")
	mdPatchCmd.Flags().StringVar(&mdRef, "ref", "", "block ref (#<index>~<fingerprint>) to patch (required)")
	mdPatchCmd.Flags().StringVar(&mdRev, "rev", "", "expected 12-hex file revision (required; the patch refuses to write on mismatch)")
	mdPatchCmd.Flags().StringVar(&mdReplaceFile, "replace-file", "", "replace the target block with this UTF-8 file (or '-' for stdin)")
	mdPatchCmd.Flags().StringVar(&mdInsertAfterFile, "insert-after-file", "", "insert this file's content as a new block after the target")
	mdPatchCmd.Flags().StringVar(&mdInsertBeforeFile, "insert-before-file", "", "insert this file's content as a new block before the target")
	mdPatchCmd.Flags().BoolVar(&mdDelete, "delete", false, "delete the target block")
	mdPatchCmd.Flags().BoolVar(&mdDryRun, "dry-run", false, "preview the diff without writing (default behavior without --yes)")
	mdPatchCmd.Flags().BoolVar(&mdYes, "yes", false, "confirm the real write (without it the command only previews)")

	mdCmd.AddCommand(mdOutlineCmd, mdReadCmd, mdPatchCmd)
	rootCmd.AddCommand(mdCmd)
}

// mdBlockJSON is the wire shape of one block. Raw is only included by
// `read` (outline stays slim).
type mdBlockJSON struct {
	Index       int    `json:"index"`
	Kind        string `json:"kind"`
	Level       int    `json:"level,omitempty"`
	StartLine   int    `json:"startLine"`
	EndLine     int    `json:"endLine"`
	StartByte   int    `json:"startByte"`
	EndByte     int    `json:"endByte"`
	Ref         string `json:"ref"`
	Fingerprint string `json:"fingerprint"`
	Preview     string `json:"preview"`
	Raw         string `json:"raw,omitempty"`
}

func blockToJSON(b mdblock.Block, includeRaw bool) mdBlockJSON {
	out := mdBlockJSON{
		Index:       b.Index,
		Kind:        string(b.Kind),
		Level:       b.Level,
		StartLine:   b.StartLine,
		EndLine:     b.EndLine,
		StartByte:   b.StartByte,
		EndByte:     b.EndByte,
		Ref:         b.Ref,
		Fingerprint: b.Fingerprint,
		Preview:     b.Preview,
	}
	if includeRaw {
		out.Raw = b.Raw
	}
	return out
}

func writeMDJSON(payload any) error {
	enc := json.NewEncoder(WrappedStdout)
	enc.SetIndent("", "  ")
	enc.SetEscapeHTML(false)
	return enc.Encode(payload)
}

func mdOutlineRun(cmd *cobra.Command, args []string) (rtnErr error) {
	content, err := os.ReadFile(args[0])
	if err != nil {
		return fmt.Errorf("E_USAGE: reading %s: %w", args[0], err)
	}
	blocks := mdblock.ParseBlocks(content)
	rev := mdblock.ComputeRev(content)
	if mdJSON {
		slim := make([]mdBlockJSON, len(blocks))
		for i, b := range blocks {
			slim[i] = blockToJSON(b, false)
		}
		return writeMDJSON(map[string]any{"rev": rev, "blocks": slim})
	}
	WriteStdout("rev: %s\n", rev)
	for _, b := range blocks {
		kind := string(b.Kind)
		if b.Kind == mdblock.BlockHeading {
			kind = fmt.Sprintf("heading(%d)", b.Level)
		}
		WriteStdout("%s %-14s L%-9s %s\n", b.Ref, kind, fmt.Sprintf("%d-%d", b.StartLine, b.EndLine), b.Preview)
	}
	return nil
}

func mdReadRun(cmd *cobra.Command, args []string) (rtnErr error) {
	content, err := os.ReadFile(args[0])
	if err != nil {
		return fmt.Errorf("E_USAGE: reading %s: %w", args[0], err)
	}
	rev := mdblock.ComputeRev(content)
	blocks := mdblock.ParseBlocks(content)
	if mdRef == "" {
		if mdJSON {
			full := make([]mdBlockJSON, len(blocks))
			for i, b := range blocks {
				full[i] = blockToJSON(b, true)
			}
			return writeMDJSON(map[string]any{"rev": rev, "blocks": full})
		}
		WriteStdout("%s", content)
		return nil
	}
	block, drifted, err := mdblock.ResolveRef(blocks, mdRef)
	if err != nil {
		return err
	}
	if mdJSON {
		return writeMDJSON(map[string]any{
			"rev":     rev,
			"drifted": drifted,
			"block":   blockToJSON(block, true),
		})
	}
	if drifted {
		WriteStderr("note: ref drifted; block now at %s\n", block.Ref)
	}
	WriteStdout("%s", block.Raw)
	return nil
}

func mdPatchRun(cmd *cobra.Command, args []string) (rtnErr error) {
	path := args[0]
	// Exactly one payload source.
	type opSource struct {
		flag string
		op   mdblock.PatchOp
		file string
	}
	var sources []opSource
	if mdReplaceFile != "" {
		sources = append(sources, opSource{"--replace-file", mdblock.OpReplace, mdReplaceFile})
	}
	if mdInsertAfterFile != "" {
		sources = append(sources, opSource{"--insert-after-file", mdblock.OpInsertAfter, mdInsertAfterFile})
	}
	if mdInsertBeforeFile != "" {
		sources = append(sources, opSource{"--insert-before-file", mdblock.OpInsertBefore, mdInsertBeforeFile})
	}
	if mdDelete {
		sources = append(sources, opSource{"--delete", mdblock.OpDelete, ""})
	}
	if len(sources) == 0 {
		return fmt.Errorf("E_USAGE: pick one of --replace-file / --insert-after-file / --insert-before-file / --delete")
	}
	if len(sources) > 1 {
		names := make([]string, len(sources))
		for i, s := range sources {
			names[i] = s.flag
		}
		return fmt.Errorf("E_USAGE: %s are mutually exclusive", strings.Join(names, " + "))
	}
	src := sources[0]
	if mdRef == "" {
		return fmt.Errorf("E_USAGE: --ref is required (get one from 'wsh md outline')")
	}
	if mdRev == "" {
		return fmt.Errorf("E_USAGE: --rev is required (get it from 'wsh md outline' or 'wsh md read')")
	}
	newText := ""
	if src.op != mdblock.OpDelete {
		text, err := readTextPayloadFile(src.file)
		if err != nil {
			return err
		}
		newText = text
	}
	// Safety default: without --yes nothing is ever written; --dry-run
	// forces the preview even when --yes is present.
	write := mdYes && !mdDryRun
	res, err := mdblock.PatchFile(path, mdblock.PatchRequest{
		Ref:         mdRef,
		Op:          src.op,
		NewText:     newText,
		ExpectedRev: mdRev,
		DryRun:      !write,
	})
	if err != nil {
		// Sentinel errors already carry their machine-readable code.
		if errors.Is(err, mdblock.ErrConflict) || errors.Is(err, mdblock.ErrStaleRef) || errors.Is(err, mdblock.ErrUsage) {
			return err
		}
		return fmt.Errorf("E_USAGE: %w", err)
	}
	if mdJSON {
		changes := make([]map[string]any, 0, len(res.Changes))
		for _, c := range res.Changes {
			changes = append(changes, map[string]any{
				"type":        string(c.Type),
				"beforeIndex": c.BeforeIndex,
				"afterIndex":  c.AfterIndex,
				"kind":        string(c.Kind),
				"preview":     c.Preview,
			})
		}
		return writeMDJSON(map[string]any{
			"file":    path,
			"dryRun":  res.DryRun,
			"drifted": res.Drifted,
			"oldRev":  res.OldRev,
			"rev":     res.Rev,
			"changes": changes,
		})
	}
	WriteStdout("file:  %s\n", path)
	WriteStdout("rev:   %s -> %s\n", res.OldRev, res.Rev)
	if res.Drifted {
		WriteStdout("drift: yes (the block moved since the ref was taken; resolved by fingerprint)\n")
	} else {
		WriteStdout("drift: no\n")
	}
	WriteStdout("changes:\n")
	shown := 0
	for _, c := range res.Changes {
		if c.Type == mdblock.ChangeEqual {
			continue
		}
		marker := map[mdblock.BlockChangeType]string{
			mdblock.ChangeAdded:   "+",
			mdblock.ChangeRemoved: "-",
			mdblock.ChangeChanged: "~",
		}[c.Type]
		where := fmt.Sprintf("#%d", c.AfterIndex)
		if c.AfterIndex == 0 {
			where = fmt.Sprintf("#%d", c.BeforeIndex)
		}
		WriteStdout("  %s %s %-8s %s\n", marker, where, c.Kind, c.Preview)
		shown++
	}
	if shown == 0 {
		WriteStdout("  (no block-level changes)\n")
	}
	if res.DryRun {
		WriteStdout("dry-run: nothing written (pass --yes to write)\n")
	} else {
		WriteStdout("written: %s\n", path)
	}
	return nil
}
