// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentguide

import (
	"strings"
	"testing"
)

// N63-1219：文本入参命令必须在能力表写明 file/stdin 通道。Windows 的 MSYS/
// cmd.exe 会在 Go 进程之前重编码 argv 里的 CJK/emoji（INBOX #16，r59 落地
// --send-file/--text-file/--prompt-file），agent 只看这一张表——表里不写，
// agent 就继续用 argv 传中文，落库即乱码。
func TestGuideTextEntryCommandsCarryFileFlagNote(t *testing.T) {
	// 命令名 -> 该命令的文本入参 file flag 名
	wants := map[string]string{
		"agent run start":            "--prompt-file",
		"agent run send|abort|close": "--text-file",
		"session annotate":           "--body-file",
		"hero memory add":            "--text-file",
		"hero journal append":        "--text-file",
		"agent card set":             "--note-file",
	}
	for _, c := range Commands() {
		fileFlag, ok := wants[c.Cmd]
		if !ok {
			continue
		}
		flagListed := false
		for _, f := range c.Flags {
			if strings.Contains(f, fileFlag) {
				flagListed = true
			}
		}
		if !flagListed {
			t.Errorf("%s: flags 必须列出 %s（agent 只看这张表），实际: %v", c.Cmd, fileFlag, c.Flags)
		}
		joined := strings.Join(c.Notes, "\n")
		if !strings.Contains(joined, "argv") {
			t.Errorf("%s: Notes 必须写明非 ASCII 文本走 file/stdin、argv 会被 Windows 重编码，实际: %v", c.Cmd, c.Notes)
		}
		if len(c.Notes) == 0 {
			t.Errorf("%s: Notes 不能为空", c.Cmd)
		}
	}
	// 防拼错命令名导致测试空转
	if len(wants) == 0 {
		t.Fatal("wants 为空")
	}
}

// r58 遗留漂移：auth grant 实际有 launch scope（wshcmd-auth.go 的 Use 与 flag
// help 都写了 observe,navigate,data,launch），表里旧列表会让 agent 以为
// --scope launch 不存在。
func TestGuideAuthGrantScopeListsLaunch(t *testing.T) {
	for _, c := range Commands() {
		if c.Cmd != "auth grant" {
			continue
		}
		joined := strings.Join(c.Flags, " ")
		if !strings.Contains(joined, "launch") {
			t.Errorf("auth grant 的 --scope 列表必须含 launch（与 wshcmd-auth.go 一致），实际: %v", c.Flags)
		}
		return
	}
	t.Fatal("agent guide 能力表缺 auth grant 条目")
}
