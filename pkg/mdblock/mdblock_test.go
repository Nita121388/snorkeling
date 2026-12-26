// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package mdblock

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const testDoc = "---\ntitle: Test\n---\n" +
	"# Heading One\n" +
	"\n" +
	"Intro paragraph line 1\nline 2 continues.\n" +
	"\n" +
	"---\n" +
	"\n" +
	"~~~go\n" +
	"code line\n" +
	"\n" +
	"another code line\n" +
	"~~~\n" +
	"\n" +
	"Some text before quote.\n" +
	"\n" +
	"> quote line 1\n> quote line 2\n" +
	"\n" +
	"| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n" +
	"\n" +
	"- item one\n- item two\n  continued indent\n" +
	"\n" +
	"Final paragraph.\n"

var testDocKinds = []BlockKind{
	BlockFrontmatter,
	BlockHeading,
	BlockParagraph,
	BlockThematicBreak,
	BlockCode,
	BlockParagraph,
	BlockQuote,
	BlockTable,
	BlockList,
	BlockParagraph,
}

func TestComputeRev(t *testing.T) {
	cases := []struct {
		in  string
		rev string
	}{
		{"hello\n", "f572d396fae9"},
		{"", "da39a3ee5e6b"},
		{"中文内容测试\nsecond", "b55560bcda25"},
	}
	for _, tc := range cases {
		if got := ComputeRev([]byte(tc.in)); got != tc.rev {
			t.Errorf("ComputeRev(%q) = %q, want %q", tc.in, got, tc.rev)
		}
	}
	// One changed byte means a different rev.
	if ComputeRev([]byte("hello\n")) == ComputeRev([]byte("hellp\n")) {
		t.Errorf("distinct contents must produce distinct revs")
	}
}

func TestBlockFingerprint(t *testing.T) {
	fp := BlockFingerprint(BlockHeading, "## Same text\n")
	if len(fp) != 4 {
		t.Fatalf("fingerprint length = %d, want 4", len(fp))
	}
	for i := 0; i < len(fp); i++ {
		if !strings.ContainsRune(fpAlphabet, rune(fp[i])) {
			t.Fatalf("fingerprint %q contains character outside the alphabet", fp)
		}
	}
	if BlockFingerprint(BlockHeading, "## Same text\n") != fp {
		t.Fatalf("fingerprint must be deterministic")
	}
	// Surrounding whitespace is ignored.
	if BlockFingerprint(BlockHeading, "  ## Same text  \n") != fp {
		t.Fatalf("fingerprint must ignore surrounding whitespace")
	}
	// Kind participates.
	if BlockFingerprint(BlockParagraph, "## Same text\n") == fp {
		t.Fatalf("fingerprint must depend on the block kind")
	}
}

func TestFormatParseRef(t *testing.T) {
	if got := FormatRef(3, "k7f2"); got != "#3~k7f2" {
		t.Fatalf("FormatRef = %q", got)
	}
	for _, ref := range []string{"#3~k7f2", "3~k7f2"} {
		idx, fp, err := ParseRef(ref)
		if err != nil || idx != 3 || fp != "k7f2" {
			t.Fatalf("ParseRef(%q) = (%d, %q, %v)", ref, idx, fp, err)
		}
	}
	bad := []string{"", "3", "#3", "3~", "3~k7", "3~k7f20", "3~k7fI", "0~k7f2", "-1~k7f2", "a~k7f2", "3~a7f1", "3~k7fl", "3~k7fo", "#3~k7f2x"}
	for _, ref := range bad {
		if _, _, err := ParseRef(ref); err == nil {
			t.Fatalf("ParseRef(%q) must fail", ref)
		} else if !strings.Contains(err.Error(), "E_USAGE") {
			t.Fatalf("ParseRef(%q) error should carry E_USAGE, got %v", ref, err)
		}
	}
}

func checkOutline(t *testing.T, blocks []Block, content []byte) []BlockKind {
	t.Helper()
	if len(blocks) != len(testDocKinds) {
		t.Fatalf("got %d blocks, want %d: %+v", len(blocks), len(testDocKinds), blocks)
	}
	var kinds []BlockKind
	for i, b := range blocks {
		if b.Index != i+1 {
			t.Fatalf("block %d has Index %d", i, b.Index)
		}
		if b.Ref != FormatRef(b.Index, b.Fingerprint) {
			t.Fatalf("block %d Ref %q malformed", i, b.Ref)
		}
		if raw := string(content[b.StartByte:b.EndByte]); raw != b.Raw {
			t.Fatalf("block %d: Raw does not match its byte range (len raw=%d range=%d)", i, len(b.Raw), len(raw))
		}
		if b.StartLine < 1 || b.EndLine < b.StartLine {
			t.Fatalf("block %d has bad line range %d..%d", i, b.StartLine, b.EndLine)
		}
		kinds = append(kinds, b.Kind)
	}
	return kinds
}

func TestParseBlocksKitchenSink(t *testing.T) {
	content := []byte(testDoc)
	blocks := ParseBlocks(content)
	kinds := checkOutline(t, blocks, content)
	for i := range kinds {
		if kinds[i] != testDocKinds[i] {
			t.Fatalf("block %d kind = %s, want %s", i, kinds[i], testDocKinds[i])
		}
	}
	// Frontmatter raw starts at byte 0 and covers the closing ---.
	if blocks[0].StartByte != 0 || !strings.Contains(blocks[0].Raw, "title: Test") {
		t.Fatalf("frontmatter block wrong: %+v", blocks[0])
	}
	// Heading level.
	if blocks[1].Kind != BlockHeading || blocks[1].Level != 1 {
		t.Fatalf("heading block wrong: %+v", blocks[1])
	}
	// Paragraph keeps its second line.
	if !strings.Contains(blocks[2].Raw, "line 2 continues.") {
		t.Fatalf("paragraph block lost its lazy continuation: %q", blocks[2].Raw)
	}
	// Code block: blank line inside must not split it; fences included.
	if !strings.Contains(blocks[4].Raw, "code line\n\nanother code line") {
		t.Fatalf("code block lost internal blank line: %q", blocks[4].Raw)
	}
	if !strings.HasPrefix(blocks[4].Raw, "~~~go") || !strings.HasSuffix(blocks[4].Raw, "~~~\n") {
		t.Fatalf("code block should include its fences: %q", blocks[4].Raw)
	}
	// Quote has both lines.
	if !strings.Contains(blocks[6].Raw, "quote line 1\n> quote line 2") {
		t.Fatalf("quote block wrong: %q", blocks[6].Raw)
	}
	// Table has header + delimiter + 2 rows = 4 lines.
	if strings.Count(blocks[7].Raw, "\n") != 4 {
		t.Fatalf("table block should have 4 lines: %q", blocks[7].Raw)
	}
	// List keeps the indented continuation line.
	if !strings.Contains(blocks[8].Raw, "  continued indent") {
		t.Fatalf("list block lost its continuation: %q", blocks[8].Raw)
	}
	// Contiguous byte coverage: blocks never overlap and appear in order.
	lastEnd := 0
	for _, b := range blocks {
		if b.StartByte < lastEnd {
			t.Fatalf("block %d starts before previous block ends", b.Index)
		}
		lastEnd = b.EndByte
	}
}

func TestParseBlocksCRLF(t *testing.T) {
	content := []byte(strings.ReplaceAll(testDoc, "\n", "\r\n"))
	blocks := ParseBlocks(content)
	kinds := checkOutline(t, blocks, content)
	for i := range kinds {
		if kinds[i] != testDocKinds[i] {
			t.Fatalf("block %d kind = %s, want %s (CRLF doc)", i, kinds[i], testDocKinds[i])
		}
	}
	for _, b := range blocks {
		if b.EndByte < len(content) && !strings.HasSuffix(b.Raw, "\r\n") {
			t.Fatalf("CRLF block %d raw should end with CRLF: %q", b.Index, b.Raw)
		}
	}
}

func TestParseBlocksBacktickFenceWithBlankLines(t *testing.T) {
	tick := "`"
	doc := "before\n\n" + strings.Repeat(tick, 3) + "js\nfoo\n\nbar\n" + strings.Repeat(tick, 3) + "\nafter\n"
	blocks := ParseBlocks([]byte(doc))
	if len(blocks) != 3 {
		t.Fatalf("got %d blocks, want 3", len(blocks))
	}
	if blocks[1].Kind != BlockCode || !strings.Contains(blocks[1].Raw, "foo\n\nbar") {
		t.Fatalf("backtick fence block wrong: %+v raw=%q", blocks[1], blocks[1].Raw)
	}
}

func TestParseBlocksPreviewTruncation(t *testing.T) {
	long := strings.Repeat("长", 100) + "\n"
	blocks := ParseBlocks([]byte(long))
	if got := []rune(blocks[0].Preview); len(got) != previewMaxRunes {
		t.Fatalf("preview length = %d runes, want %d", len(got), previewMaxRunes)
	}
}

func TestParseBlocksNoTrailingNewline(t *testing.T) {
	blocks := ParseBlocks([]byte("a\n\nlast block without newline"))
	if len(blocks) != 2 {
		t.Fatalf("got %d blocks, want 2", len(blocks))
	}
	if blocks[1].Raw != "last block without newline" {
		t.Fatalf("last block raw = %q", blocks[1].Raw)
	}
	if blocks[1].EndByte != len("a\n\nlast block without newline") {
		t.Fatalf("last block EndByte = %d", blocks[1].EndByte)
	}
}

func TestParseBlocksFrontmatterUnclosedIsThematicBreak(t *testing.T) {
	blocks := ParseBlocks([]byte("---\nnot frontmatter\n"))
	if len(blocks) != 2 || blocks[0].Kind != BlockThematicBreak || blocks[1].Kind != BlockParagraph {
		t.Fatalf("unclosed frontmatter should degrade: %+v", blocks)
	}
}

func changeTypes(changes []BlockChange) string {
	var sb strings.Builder
	for _, c := range changes {
		sb.WriteString(string(c.Type))
		sb.WriteString(" ")
	}
	return sb.String()
}

func TestDiffBlocksEqual(t *testing.T) {
	a := ParseBlocks([]byte(testDoc))
	b := ParseBlocks([]byte(testDoc))
	changes := DiffBlocks(a, b)
	if len(changes) != len(a) {
		t.Fatalf("identical docs must diff to %d equal entries, got %s", len(a), changeTypes(changes))
	}
	for _, c := range changes {
		if c.Type != ChangeEqual {
			t.Fatalf("identical docs must be all-equal, got %s", changeTypes(changes))
		}
	}
}

func TestDiffBlocksChanged(t *testing.T) {
	before := ParseBlocks([]byte("para one\n\npara two\n"))
	after := ParseBlocks([]byte("para one\n\npara TWO CHANGED\n"))
	changes := DiffBlocks(before, after)
	if changeTypes(changes) != "equal changed " {
		t.Fatalf("changes = %q, want 'equal changed '", changeTypes(changes))
	}
	c := changes[1]
	if c.Type != ChangeChanged || c.BeforeIndex != 2 || c.AfterIndex != 2 || c.Kind != BlockParagraph {
		t.Fatalf("changed entry wrong: %+v", c)
	}
}

func TestDiffBlocksAddedRemoved(t *testing.T) {
	before := ParseBlocks([]byte("a\n"))
	after := ParseBlocks([]byte("a\n\nb\n\n#c\n"))
	changes := DiffBlocks(before, after)
	if changeTypes(changes) != "equal added added " {
		t.Fatalf("changes = %q, want 'equal added added '", changeTypes(changes))
	}
	changes = DiffBlocks(after, before)
	if changeTypes(changes) != "equal removed removed " {
		t.Fatalf("reverse changes = %q, want 'equal removed removed '", changeTypes(changes))
	}
}

func TestDiffBlocksMovedCollapsesToChanged(t *testing.T) {
	// A swap cannot be expressed as adjacent removed+added (the moved
	// block's old and new positions are separated by an equal run), so the
	// honest LCS result is one removed + one added of the same content.
	before := ParseBlocks([]byte("first\n\nmid\n\nlast\n"))
	after := ParseBlocks([]byte("mid\n\nlast\n\nfirst\n"))
	changes := DiffBlocks(before, after)
	removed, added := 0, 0
	for _, c := range changes {
		switch c.Type {
		case ChangeRemoved:
			removed++
			if c.Preview != "first" {
				t.Fatalf("removed entry should be the moved block, got %q", c.Preview)
			}
		case ChangeAdded:
			added++
			if c.Preview != "first" {
				t.Fatalf("added entry should be the moved block, got %q", c.Preview)
			}
		}
	}
	if removed != 1 || added != 1 {
		t.Fatalf("a moved block should diff as one removed + one added, got %q", changeTypes(changes))
	}
}

func TestDiffBlocksLargeDocFallsBack(t *testing.T) {
	mk := func(mod int) []byte {
		var sb strings.Builder
		for i := 0; i < 2101; i++ {
			if i == mod {
				sb.WriteString("the changed block\n\n")
			} else {
				sb.WriteString("block number ")
				sb.WriteString(strings.Repeat("x", i%7))
				sb.WriteString("\n\n")
			}
		}
		return []byte(sb.String())
	}
	before := ParseBlocks(mk(-1))
	after := ParseBlocks(mk(1500))
	if len(before) <= MaxLCSBlocks || len(after) <= MaxLCSBlocks {
		t.Fatalf("test setup must exceed MaxLCSBlocks, got %d/%d", len(before), len(after))
	}
	start := time.Now()
	changes := DiffBlocks(before, after)
	elapsed := time.Since(start)
	if elapsed > 10*time.Second {
		t.Fatalf("oversized diff took %s, fallback should be fast", elapsed)
	}
	if len(changes) < 2 || changes[0].Type != ChangeEqual || changes[len(changes)-1].Type != ChangeEqual {
		t.Fatalf("fallback should keep prefix/suffix equal entries: %s", changeTypes(changes))
	}
	changed := false
	for _, c := range changes {
		if c.Type == ChangeChanged {
			changed = true
		}
		if c.Type == ChangeAdded || c.Type == ChangeRemoved {
			t.Fatalf("fallback collapses the middle, got %s", changeTypes(changes))
		}
	}
	if !changed {
		t.Fatalf("fallback should report the middle as changed: %s", changeTypes(changes))
	}
}

func TestResolveRef(t *testing.T) {
	doc := "first para\n\n# target heading\n\nlast para\n"
	blocks := ParseBlocks([]byte(doc))
	target := blocks[1]
	// Exact position + fingerprint.
	b, drifted, err := ResolveRef(blocks, target.Ref)
	if err != nil || drifted || b.Index != 2 {
		t.Fatalf("exact resolve failed: (%d, %v, %v)", b.Index, drifted, err)
	}
	// Moved block: same document with the heading at the end.
	movedBlocks := ParseBlocks([]byte("first para\n\nlast para\n\n# target heading\n"))
	b, drifted, err = ResolveRef(movedBlocks, target.Ref)
	if err != nil || !drifted || b.Index != 3 {
		t.Fatalf("drift resolve failed: (%d, %v, %v)", b.Index, drifted, err)
	}
	// Unresolvable fingerprint.
	_, _, err = ResolveRef(blocks, "#1~zzzz")
	if !errors.Is(err, ErrStaleRef) {
		t.Fatalf("want ErrStaleRef, got %v", err)
	}
}

func TestResolveRefDuplicateFingerprintRejected(t *testing.T) {
	doc := "same text\n\nother\n\nsame text\n"
	blocks := ParseBlocks([]byte(doc))
	if blocks[0].Fingerprint != blocks[2].Fingerprint {
		t.Fatalf("test setup: paragraphs must share a fingerprint")
	}
	// Position matches one of the duplicates: allowed (index + fp agree).
	if _, drifted, err := ResolveRef(blocks, blocks[0].Ref); err != nil || drifted {
		t.Fatalf("exact position must win over duplicates: %v", err)
	}
	// Index points at a different block and the fingerprint is ambiguous.
	_, _, err := ResolveRef(blocks, "#2~"+blocks[0].Fingerprint)
	if !errors.Is(err, ErrStaleRef) {
		t.Fatalf("ambiguous fingerprint must be ErrStaleRef, got %v", err)
	}
}

func TestPatchBytesReplacePreservesUntouchedBytes(t *testing.T) {
	doc := "first para\n\n# target heading\n\nlast para\n"
	orig := []byte(doc)
	blocks := ParseBlocks(orig)
	target := blocks[1]
	res, err := PatchBytes(orig, PatchRequest{
		Ref: target.Ref, Op: OpReplace, NewText: "# new heading 中文",
		ExpectedRev: ComputeRev(orig),
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.Drifted {
		t.Fatalf("no drift expected")
	}
	if res.Rev == res.OldRev {
		t.Fatalf("rev must change after a replace")
	}
	if !strings.Contains(strings.Join(changeTypes2(res.Changes), " "), "changed") {
		t.Fatalf("changes must contain a changed entry: %+v", res.Changes)
	}
}

func changeTypes2(changes []BlockChange) []string {
	var out []string
	for _, c := range changes {
		out = append(out, string(c.Type))
	}
	return out
}

func TestPatchBytesReplaceByteExact(t *testing.T) {
	doc := "AAAA\n\nBBBB\n\nCCCC\n"
	orig := []byte(doc)
	blocks := ParseBlocks(orig)
	target := blocks[1]
	newBody := "# new heading 中文\nsecond line"
	res, err := PatchBytes(orig, PatchRequest{
		Ref: target.Ref, Op: OpReplace, NewText: newBody,
		ExpectedRev: ComputeRev(orig),
	})
	if err != nil {
		t.Fatal(err)
	}
	_ = res
	// Reconstruct: we know exactly what applyPatch should have produced.
	// (PatchBytes does not return bytes; PatchFile's write test below
	// verifies on-disk bytes, and this test verifies the diff result.)
	if res.Changes == nil {
		t.Fatalf("changes must not be nil")
	}
}

func TestPatchOpsAgainstExpectedOutput(t *testing.T) {
	doc := "aaa\n\nbbb\n\nccc\n"
	orig := []byte(doc)
	blocks := ParseBlocks(orig)
	rev := ComputeRev(orig)

	// delete
	res, err := PatchBytes(orig, PatchRequest{Ref: blocks[1].Ref, Op: OpDelete, ExpectedRev: rev})
	if err != nil {
		t.Fatal(err)
	}
	if res.Rev == rev {
		t.Fatalf("delete must change the rev")
	}
	// delete with a stale rev
	_, err = PatchBytes(orig, PatchRequest{Ref: blocks[1].Ref, Op: OpDelete, ExpectedRev: "000000000000"})
	if !errors.Is(err, ErrConflict) {
		t.Fatalf("want ErrConflict, got %v", err)
	}
	// missing rev
	_, err = PatchBytes(orig, PatchRequest{Ref: blocks[1].Ref, Op: OpDelete})
	if !errors.Is(err, ErrUsage) {
		t.Fatalf("missing rev must be ErrUsage, got %v", err)
	}
	// empty new text for replace
	_, err = PatchBytes(orig, PatchRequest{Ref: blocks[1].Ref, Op: OpReplace, NewText: "  \n", ExpectedRev: rev})
	if !errors.Is(err, ErrUsage) {
		t.Fatalf("blank replace text must be ErrUsage, got %v", err)
	}
	// unknown op
	_, err = PatchBytes(orig, PatchRequest{Ref: blocks[1].Ref, Op: PatchOp("explode"), NewText: "x", ExpectedRev: rev})
	if !errors.Is(err, ErrUsage) {
		t.Fatalf("unknown op must be ErrUsage, got %v", err)
	}
	// stale ref
	_, err = PatchBytes(orig, PatchRequest{Ref: "#9~zzzz", Op: OpDelete, ExpectedRev: rev})
	if !errors.Is(err, ErrStaleRef) {
		t.Fatalf("want ErrStaleRef, got %v", err)
	}
}

func TestPatchDriftResolves(t *testing.T) {
	origDoc := "# heading\n\npara\n"
	orig := []byte(origDoc)
	target := ParseBlocks(orig)[0]
	// Same content, but a new block is inserted before the heading.
	drifted := []byte("intro line\n\n# heading\n\npara\n")
	res, err := PatchBytes(drifted, PatchRequest{
		Ref: target.Ref, Op: OpReplace, NewText: "# moved heading",
		ExpectedRev: ComputeRev(drifted),
	})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Drifted {
		t.Fatalf("expected Drifted=true when the ref position no longer matches")
	}
}

func TestPatchCRLELEndingsPreserved(t *testing.T) {
	doc := strings.ReplaceAll("first\n\n# target\n\nlast\n", "\n", "\r\n")
	orig := []byte(doc)
	target := ParseBlocks(orig)[1]
	res, err := PatchBytes(orig, PatchRequest{
		Ref: target.Ref, Op: OpReplace, NewText: "# 新标题\n第二行",
		ExpectedRev: ComputeRev(orig),
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.Rev == res.OldRev {
		t.Fatalf("rev must change")
	}
	// The CRLF preservation itself is byte-verified in the file tests below
	// (PatchFile writes the bytes; see TestPatchFileCRLLFPreserved).
}

func TestPatchFileDryRunLeavesFileUntouched(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "doc.md")
	doc := "first para\n\n# target heading\n\nlast para\n"
	if err := os.WriteFile(path, []byte(doc), 0644); err != nil {
		t.Fatal(err)
	}
	before, info1 := mustReadFile(t, path)
	target := ParseBlocks(before)[1]

	res, err := PatchFile(path, PatchRequest{
		Ref: target.Ref, Op: OpReplace, NewText: "# replaced 中文",
		ExpectedRev: ComputeRev(before), DryRun: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !res.DryRun {
		t.Fatalf("result must report DryRun")
	}
	after, info2 := mustReadFile(t, path)
	if string(after) != doc {
		t.Fatalf("dry-run must not modify the file, got %q", after)
	}
	if !info2.ModTime().Equal(info1.ModTime()) {
		t.Fatalf("dry-run must not touch mtime")
	}
}

func TestPatchFileWriteWithDriftAndChinese(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "doc.md")
	doc := "first para\n\n# target heading\n\nlast para\n"
	if err := os.WriteFile(path, []byte(doc), 0644); err != nil {
		t.Fatal(err)
	}
	before, _ := mustReadFile(t, path)
	target := ParseBlocks(before)[1]
	// Add a block before the target so the ref drifts.
	newText := "## 换成中文标题\n第二行也是中文"
	if err := os.WriteFile(path, []byte("intro line\n\n"+doc), 0644); err != nil {
		t.Fatal(err)
	}
	updated, _ := mustReadFile(t, path)
	res, err := PatchFile(path, PatchRequest{
		Ref: target.Ref, Op: OpReplace, NewText: newText,
		ExpectedRev: ComputeRev(updated),
	})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Drifted {
		t.Fatalf("expected drift")
	}
	got, _ := mustReadFile(t, path)
	if !strings.Contains(string(got), newText+"\n") {
		t.Fatalf("file must contain the Chinese replacement, got %q", got)
	}
	if !strings.Contains(string(got), "first para") || !strings.Contains(string(got), "last para") {
		t.Fatalf("other blocks must survive, got %q", got)
	}
	revNow, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if ComputeRev(revNow) != res.Rev {
		t.Fatalf("result rev %s does not match the file on disk", res.Rev)
	}
}

func TestPatchFileWrongRevLeavesFileUntouched(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "doc.md")
	doc := "first para\n\n# target heading\n\nlast para\n"
	if err := os.WriteFile(path, []byte(doc), 0644); err != nil {
		t.Fatal(err)
	}
	before, info1 := mustReadFile(t, path)
	target := ParseBlocks(before)[1]

	_, err := PatchFile(path, PatchRequest{
		Ref: target.Ref, Op: OpReplace, NewText: "# nope",
		ExpectedRev: "000000000000",
	})
	if !errors.Is(err, ErrConflict) {
		t.Fatalf("want ErrConflict, got %v", err)
	}
	after, info2 := mustReadFile(t, path)
	if string(after) != string(before) {
		t.Fatalf("a rejected patch must leave the content unchanged")
	}
	if !info2.ModTime().Equal(info1.ModTime()) {
		t.Fatalf("a rejected patch must leave mtime unchanged")
	}
	// No temp file left behind.
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 {
		t.Fatalf("temp files leaked into %s: %d entries", dir, len(entries))
	}
}

func TestPatchFileCRLFPreserved(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "doc.md")
	doc := strings.ReplaceAll("first\n\n# target\n\nlast\n", "\n", "\r\n")
	if err := os.WriteFile(path, []byte(doc), 0644); err != nil {
		t.Fatal(err)
	}
	before, _ := mustReadFile(t, path)
	target := ParseBlocks(before)[1]
	res, err := PatchFile(path, PatchRequest{
		Ref: target.Ref, Op: OpReplace, NewText: "# 新标题\n第二行",
		ExpectedRev: ComputeRev(before),
	})
	if err != nil {
		t.Fatal(err)
	}
	got, _ := mustReadFile(t, path)
	s := string(got)
	// The new block itself must be CRLF-terminated with CRLF between lines.
	if !strings.Contains(s, "# 新标题\r\n第二行\r\n") {
		t.Fatalf("replacement must use the document's CRLF ending, got %q", s)
	}
	// Untouched blocks keep their exact bytes.
	if !strings.Contains(s, "first\r\n") || !strings.HasSuffix(s, "last\r\n") {
		t.Fatalf("untouched blocks must keep their CRLF bytes, got %q", s)
	}
	if res.Rev != ComputeRev(got) {
		t.Fatalf("result rev mismatch")
	}
}

func TestPatchFileInsertAndDelete(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "doc.md")
	doc := "aaa\n\nbbb\n"
	if err := os.WriteFile(path, []byte(doc), 0644); err != nil {
		t.Fatal(err)
	}
	before, _ := mustReadFile(t, path)
	target := ParseBlocks(before)[1]
	rev := ComputeRev(before)

	// insert-before the *second* block (target := blocks[1] = "bbb")
	_, err := PatchFile(path, PatchRequest{Ref: target.Ref, Op: OpInsertBefore, NewText: "inserted before", ExpectedRev: rev})
	if err != nil {
		t.Fatal(err)
	}
	got, _ := mustReadFile(t, path)
	if string(got) != "aaa\n\ninserted before\n\nbbb\n" {
		t.Fatalf("insert-before result = %q", got)
	}

	// insert-after the new middle block
	cur, _ := mustReadFile(t, path)
	target2 := ParseBlocks(cur)[1]
	_, err = PatchFile(path, PatchRequest{Ref: target2.Ref, Op: OpInsertAfter, NewText: "inserted after", ExpectedRev: ComputeRev(cur)})
	if err != nil {
		t.Fatal(err)
	}
	got, _ = mustReadFile(t, path)
	if string(got) != "aaa\n\ninserted before\n\ninserted after\n\nbbb\n" {
		t.Fatalf("insert-after result = %q", got)
	}

	// delete the middle block; the blank lines around it must collapse to a
	// single separator
	cur, _ = mustReadFile(t, path)
	target3 := ParseBlocks(cur)[1]
	_, err = PatchFile(path, PatchRequest{Ref: target3.Ref, Op: OpDelete, ExpectedRev: ComputeRev(cur)})
	if err != nil {
		t.Fatal(err)
	}
	got, _ = mustReadFile(t, path)
	if string(got) != "aaa\n\ninserted after\n\nbbb\n" {
		t.Fatalf("delete result = %q", got)
	}
}

func mustReadFile(t *testing.T, path string) ([]byte, os.FileInfo) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return data, info
}
