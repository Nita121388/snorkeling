// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package objectservice

import (
	"testing"
	"time"
)

func TestResolveMoveBlockToNewTabBaseName(t *testing.T) {
	tests := []struct {
		name           string
		sourceTabName  string
		fallbackBase   string
		expectedResult string
	}{
		{
			name:           "prefers source tab name",
			sourceTabName:  "Project",
			fallbackBase:   "Block",
			expectedResult: "Project",
		},
		{
			name:           "falls back to provided base",
			sourceTabName:  "   ",
			fallbackBase:   "Block",
			expectedResult: "Block",
		},
		{
			name:           "falls back to Tab",
			sourceTabName:  "   ",
			fallbackBase:   "   ",
			expectedResult: "Tab",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			actual := resolveMoveBlockToNewTabBaseName(tc.sourceTabName, tc.fallbackBase)
			if actual != tc.expectedResult {
				t.Fatalf("expected %q, got %q", tc.expectedResult, actual)
			}
		})
	}
}

// 「打开新 Tab / 冷 Tab 容易黑屏」后端契约（design/plans/new-tab-black-screen-fix-2026-12-07.md
// §4.6 / E4②）：
//
//	wstore 用 SetMaxOpenConns(1)（单连接），filestore flush 或高频状态写入时
//	object.GetObject 会直接撞上 2s 的 context deadline exceeded，首屏读取被击穿。
//
// 这条用例锁住 DefaultTimeout 必须 >= 5s（留够单连接争用的排队时间），
// 否则新 Tab 首屏的必读对象在写争用高发期会成片超时。
func TestDefaultTimeoutAllowsSqliteContention(t *testing.T) {
	if DefaultTimeout < 5*time.Second {
		t.Fatalf("DefaultTimeout = %v, want >= 5s (single-connection SQLite contention)", DefaultTimeout)
	}
}
