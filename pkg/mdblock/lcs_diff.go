// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package mdblock

// MaxLCSBlocks caps the dynamic-programming diff. Documents larger than
// this fall back to prefix/suffix trimming, keeping the diff fast on huge
// machine-generated files at the cost of coarser middle changes.
const MaxLCSBlocks = 2000

// BlockChangeType is the kind of one diff entry.
type BlockChangeType string

const (
	ChangeEqual   BlockChangeType = "equal"
	ChangeAdded   BlockChangeType = "added"
	ChangeRemoved BlockChangeType = "removed"
	ChangeChanged BlockChangeType = "changed"
)

// BlockChange is one entry of a block-level diff, in document order.
// BeforeIndex/AfterIndex are 0 when that side has no block.
type BlockChange struct {
	Type        BlockChangeType `json:"type"`
	BeforeIndex int             `json:"beforeIndex,omitempty"`
	AfterIndex  int             `json:"afterIndex,omitempty"`
	Kind        BlockKind       `json:"kind,omitempty"`
	Preview     string          `json:"preview,omitempty"`
}

// diffKey is the identity a diff matches on: same kind, same fingerprint.
func diffKey(b Block) string {
	return string(b.Kind) + "\x00" + b.Fingerprint
}

// DiffBlocks computes a block-level diff between two parsed versions of a
// document, matching blocks by (Kind, Fingerprint) with a longest common
// subsequence. Adjacent runs of removed+added blocks are collapsed into
// single "changed" entries (first removed paired with first added, extras
// stay removed/added), which is what a human wants to read.
//
// When either side exceeds MaxLCSBlocks, the LCS is skipped: common prefix
// and suffix are matched, and the whole middle collapses into one "changed"
// entry (or removed/added when one middle is empty), so the call stays fast
// on very large documents.
func DiffBlocks(before, after []Block) []BlockChange {
	if len(before) > MaxLCSBlocks || len(after) > MaxLCSBlocks {
		return diffByPrefixSuffix(before, after)
	}
	matched := lcsMatchedIndices(before, after)
	return buildChanges(before, after, matched)
}

// diffByPrefixSuffix is the oversized-document fallback.
func diffByPrefixSuffix(before, after []Block) []BlockChange {
	var changes []BlockChange
	p := 0
	for p < len(before) && p < len(after) && diffKey(before[p]) == diffKey(after[p]) {
		changes = append(changes, change(ChangeEqual, before[p], after[p]))
		p++
	}
	bEnd := len(before) - 1
	aEnd := len(after) - 1
	for bEnd >= p && aEnd >= p && diffKey(before[bEnd]) == diffKey(after[aEnd]) {
		bEnd--
		aEnd--
	}
	if bEnd >= p {
		if aEnd >= p {
			changes = append(changes, BlockChange{
				Type:        ChangeChanged,
				BeforeIndex: before[p].Index,
				AfterIndex:  after[p].Index,
				Kind:        after[p].Kind,
				Preview:     after[p].Preview,
			})
		} else {
			for i := p; i <= bEnd; i++ {
				changes = append(changes, BlockChange{Type: ChangeRemoved, BeforeIndex: before[i].Index, Kind: before[i].Kind, Preview: before[i].Preview})
			}
		}
	} else if aEnd >= p {
		for i := p; i <= aEnd; i++ {
			changes = append(changes, BlockChange{Type: ChangeAdded, AfterIndex: after[i].Index, Kind: after[i].Kind, Preview: after[i].Preview})
		}
	}
	for i, j := bEnd+1, aEnd+1; i < len(before) && j < len(after); i, j = i+1, j+1 {
		changes = append(changes, change(ChangeEqual, before[i], after[j]))
	}
	return changes
}

// change builds an equal entry pairing a before and an after block.
func change(t BlockChangeType, b, a Block) BlockChange {
	c := BlockChange{Type: t}
	if b.Index != 0 {
		c.BeforeIndex = b.Index
		c.Kind = b.Kind
		c.Preview = b.Preview
	}
	if a.Index != 0 {
		c.AfterIndex = a.Index
		if c.Kind == "" {
			c.Kind = a.Kind
		}
		if c.Preview == "" {
			c.Preview = a.Preview
		}
	}
	return c
}

// lcsMatchedIndices returns the list of (beforeIdx, afterIdx) matched pairs
// forming an LCS of the two key sequences, in order.
func lcsMatchedIndices(before, after []Block) [][2]int {
	n, m := len(before), len(after)
	if n == 0 || m == 0 {
		return nil
	}
	// dp[i][j] = LCS length of before[i:], after[j:]
	dp := make([][]int32, n+1)
	for i := range dp {
		dp[i] = make([]int32, m+1)
	}
	for i := n - 1; i >= 0; i-- {
		bk := diffKey(before[i])
		for j := m - 1; j >= 0; j-- {
			if bk == diffKey(after[j]) {
				dp[i][j] = dp[i+1][j+1] + 1
			} else if dp[i+1][j] >= dp[i][j+1] {
				dp[i][j] = dp[i+1][j]
			} else {
				dp[i][j] = dp[i][j+1]
			}
		}
	}
	var matched [][2]int
	i, j := 0, 0
	for i < n && j < m {
		if diffKey(before[i]) == diffKey(after[j]) {
			matched = append(matched, [2]int{i, j})
			i++
			j++
		} else if dp[i+1][j] >= dp[i][j+1] {
			i++
		} else {
			j++
		}
	}
	return matched
}

// buildChanges walks the match list and emits the change sequence,
// collapsing adjacent removed+added runs into "changed".
func buildChanges(before, after []Block, matched [][2]int) []BlockChange {
	var changes []BlockChange
	bi, ai := 0, 0
	emitRun := func(removedCount, addedCount int) {
		for k := 0; k < removedCount || k < addedCount; k++ {
			if k < removedCount && k < addedCount {
				changes = append(changes, BlockChange{
					Type:        ChangeChanged,
					BeforeIndex: before[bi+k].Index,
					AfterIndex:  after[ai+k].Index,
					Kind:        before[bi+k].Kind,
					Preview:     before[bi+k].Preview,
				})
			} else if k < removedCount {
				changes = append(changes, BlockChange{Type: ChangeRemoved, BeforeIndex: before[bi+k].Index, Kind: before[bi+k].Kind, Preview: before[bi+k].Preview})
			} else {
				changes = append(changes, BlockChange{Type: ChangeAdded, AfterIndex: after[ai+k].Index, Kind: after[ai+k].Kind, Preview: after[ai+k].Preview})
			}
		}
	}
	for _, pair := range matched {
		bIdx, aIdx := pair[0], pair[1]
		if bIdx > bi || aIdx > ai {
			emitRun(bIdx-bi, aIdx-ai)
		}
		changes = append(changes, change(ChangeEqual, before[bIdx], after[aIdx]))
		bi = bIdx + 1
		ai = aIdx + 1
	}
	if bi < len(before) || ai < len(after) {
		emitRun(len(before)-bi, len(after)-ai)
	}
	return changes
}
