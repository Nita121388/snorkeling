// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agenthook

import (
	"fmt"
	"strings"
)

// diff.go is the in-memory unified-diff renderer behind HookDiffCommand.
// It exists so a dry-run can show exactly what an install or uninstall would
// change without writing a single byte to the host config.

type diffOp struct {
	kind byte // ' ' equal, '-' delete, '+' add
	text string
}

// diffLines computes the edit script between two line slices using the
// classic Myers greedy algorithm. Inputs are host config files (a few hundred
// lines at most); for degenerate inputs the edit script falls back to a
// whole-file replace so a pathological file can never blow up memory.
func diffLines(a, b []string) []diffOp {
	if len(a) == 0 {
		ops := make([]diffOp, 0, len(b))
		for _, l := range b {
			ops = append(ops, diffOp{'+', l})
		}
		return ops
	}
	if len(b) == 0 {
		ops := make([]diffOp, 0, len(a))
		for _, l := range a {
			ops = append(ops, diffOp{'-', l})
		}
		return ops
	}
	// Trim common prefix/suffix first: the common case (unchanged head/tail)
	// then reduces to a tiny core.
	start := 0
	for start < len(a) && start < len(b) && a[start] == b[start] {
		start++
	}
	endA, endB := len(a), len(b)
	for endA > start && endB > start && a[endA-1] == b[endB-1] {
		endA--
		endB--
	}
	coreA := a[start:endA]
	coreB := b[start:endB]
	ops := make([]diffOp, 0, start+len(coreA)+len(coreB)+(len(a)-endA))
	for i := 0; i < start; i++ {
		ops = append(ops, diffOp{' ', a[i]})
	}
	if ops2, ok := myersDiff(coreA, coreB); ok {
		ops = append(ops, ops2...)
	} else {
		for _, l := range coreA {
			ops = append(ops, diffOp{'-', l})
		}
		for _, l := range coreB {
			ops = append(ops, diffOp{'+', l})
		}
	}
	for i := endA; i < len(a); i++ {
		ops = append(ops, diffOp{' ', a[i]})
	}
	return ops
}

// myersDiff runs the greedy O(ND) algorithm and returns the edit script.
// ok=false means the input exceeded the memory/time budget (caller falls
// back to a wholesale replace).
func myersDiff(a, b []string) ([]diffOp, bool) {
	n, m := len(a), len(b)
	if n == 0 && m == 0 {
		return nil, true
	}
	max := n + m
	if max > 20_000 {
		return nil, false
	}
	const maxTouched = 8_000_000
	offset := max
	v := make([]int, 2*max+1)
	var trace [][]int
	touched := 0
	dFound := -1
	for d := 0; d <= max; d++ {
		for k := -d; k <= d; k += 2 {
			var x int
			if k == -d || (k != d && v[offset+k-1] < v[offset+k+1]) {
				x = v[offset+k+1]
			} else {
				x = v[offset+k-1] + 1
			}
			y := x - k
			for x < n && y < m && a[x] == b[y] {
				x++
				y++
			}
			v[offset+k] = x
			if x >= n && y >= m {
				dFound = d
				break
			}
		}
		snapshot := make([]int, len(v))
		copy(snapshot, v)
		trace = append(trace, snapshot)
		touched += len(snapshot)
		if touched > maxTouched {
			return nil, false
		}
		if dFound >= 0 {
			break
		}
	}
	if dFound < 0 {
		return nil, false
	}
	// Backtrace from (n, m) to (0, 0). trace[d] is V after iteration d.
	var ops []diffOp
	x, y := n, m
	for d := dFound; d > 0; d-- {
		vPrev := trace[d-1]
		k := x - y
		var prevK int
		if k == -d || (k != d && vPrev[offset+k-1] < vPrev[offset+k+1]) {
			prevK = k + 1
		} else {
			prevK = k - 1
		}
		prevX := vPrev[offset+prevK]
		prevY := prevX - prevK
		for x > prevX && y > prevY {
			ops = append(ops, diffOp{' ', a[x-1]})
			x--
			y--
		}
		if x == prevX {
			// insertion: y decreased by one more than x
			ops = append(ops, diffOp{'+', b[y-1]})
			y--
		} else {
			ops = append(ops, diffOp{'-', a[x-1]})
			x--
		}
	}
	for x > 0 && y > 0 {
		ops = append(ops, diffOp{' ', a[x-1]})
		x--
		y--
	}
	// ops is reversed; undo.
	for i, j := 0, len(ops)-1; i < j; i, j = i+1, j-1 {
		ops[i], ops[j] = ops[j], ops[i]
	}
	return ops, true
}

// UnifiedDiff renders a unified diff (3 lines of context) between before and
// after. An empty result means the contents are identical.
func UnifiedDiff(before, after string, path string) string {
	if before == after {
		return ""
	}
	a := splitLines(before)
	b := splitLines(after)
	ops := diffLines(a, b)
	var out strings.Builder
	fmt.Fprintf(&out, "--- %s\n+++ %s\n", path, path)
	const context = 3
	type hunkRange struct{ first, last int }
	var groups []hunkRange
	for i, op := range ops {
		if op.kind == ' ' {
			continue
		}
		if len(groups) > 0 && i-groups[len(groups)-1].last <= 2*context {
			groups[len(groups)-1].last = i
		} else {
			groups = append(groups, hunkRange{first: i, last: i})
		}
	}
	for _, g := range groups {
		ctxStart := g.first - context
		if ctxStart < 0 {
			ctxStart = 0
		}
		ctxEnd := g.last + 1 + context
		if ctxEnd > len(ops) {
			ctxEnd = len(ops)
		}
		aLine, bLine := 1, 1
		for i := 0; i < ctxStart; i++ {
			switch ops[i].kind {
			case ' ':
				aLine++
				bLine++
			case '-':
				aLine++
			case '+':
				bLine++
			}
		}
		aCount, bCount := 0, 0
		for i := ctxStart; i < ctxEnd; i++ {
			switch ops[i].kind {
			case ' ':
				aCount++
				bCount++
			case '-':
				aCount++
			case '+':
				bCount++
			}
		}
		fmt.Fprintf(&out, "@@ -%d,%d +%d,%d @@\n", aLine, aCount, bLine, bCount)
		for i := ctxStart; i < ctxEnd; i++ {
			out.WriteByte(ops[i].kind)
			out.WriteString(ops[i].text)
			out.WriteByte('\n')
		}
	}
	return out.String()
}

// splitLines splits on \n and keeps no trailing empty element.
func splitLines(s string) []string {
	s = strings.TrimSuffix(s, "\n")
	if s == "" {
		return nil
	}
	return strings.Split(s, "\n")
}

// MakeFileDiff builds one HookFileDiff: content pair plus unified diff.
func MakeFileDiff(path string, before string, after string) HookFileDiff {
	return HookFileDiff{
		Path:        path,
		Before:      before,
		After:       after,
		UnifiedDiff: UnifiedDiff(before, after, path),
		Changed:     before != after,
	}
}
