package wshserver

import "testing"

// A notify target whose block is gone (no controller object at all) counts as
// dead for the owner-dead recycle decision — that is the most common dead case
// (block deleted while its watch keeps retrying every ~500ms).
func TestSourceRunningForRecycleBlockGoneIsDead(t *testing.T) {
	if sourceRunningForRecycle("no-such-block-xyz") {
		t.Fatal("a block with no controller object must count as dead for the recycle decision, got running")
	}
}
