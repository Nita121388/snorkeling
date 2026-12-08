---
id: F-1207-agent-gate-screen-rules
title: "Agent TUI 启动门 Pack 1：pkg/agentgate（VT 屏幕快照+脱敏+具名按键表+JSON 规则热加载）+ BlockRead 后台快照兜底"
type: feature
priority: P1
status: released
origin: self
source: "nita 2026-12-07 指令：接手 design/plans/agent-tui-startup-gate-and-control-2026-12-07.md §5 Pack 1；D1-D5 按推荐默认（D1 ConfigDir/agent-gates + plugins/gate-detectors，D2 默认 ask_user，D3 脚本默认关，D4 同步早返回，D5 BlockSendKeys=Launch）"
task: 12-07-f-1207-agent-gate-screen-rules
order: 100
touch: [pkg/agentgate/**, pkg/agentcontrol/ui.go, pkg/agentcontrol/ui_e2e_test.go, docs/project/verify-ledger.md, HANDOFF.md]
rollback: null
budget: {minutes: 240, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:34Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-07T10:59:41Z"
---

# Agent TUI 启动门 Pack 1：pkg/agentgate（VT 屏幕快照+脱敏+具名按键表+JSON 规则热加载）+ BlockRead 后台快照兜底

## 背景

现有就绪门只靠静默 + 3 个硬编码启动词（agentsend.go waitForTermQuiet/termTailShowsStartup），TUI 交互弹窗画完即静默≥400ms 被误判就绪，直接盲注用户消息并对原始字节跑正则。本包先建识别底座：轻量 VT/ANSI 屏幕还原 + 脱敏 + 具名按键表 + 内置/外置 JSON 规则热加载引擎 + BlockRead 后台未挂载 Tab 快照兜底；不接发送链路（Pack 2）。

## 来源

- self：nita 2026-12-07 指令：接手 design/plans/agent-tui-startup-gate-and-control-2026-12-07.md §5 Pack 1；D1-D5 按推荐默认（D1 ConfigDir/agent-gates + plugins/gate-detectors，D2 默认 ask_user，D3 脚本默认关，D4 同步早返回，D5 BlockSendKeys=Launch）

## 验收判据

- [ ] `go test ./pkg/agentgate/ -count=1 && echo AGENTGATE_OK` → `AGENTGATE_OK`
- [ ] `go test ./pkg/agentcontrol/ -run "ReadBlock|ReadTerm|Truncate" -count=1 && echo BLOCKREAD_OK` → `BLOCKREAD_OK`
- [ ] `go vet ./pkg/agentgate/ ./pkg/agentcontrol/ && echo VET_OK` → `VET_OK`
- [ ] `go build ./cmd/wsh/ && echo WSH_BUILD_OK` → `WSH_BUILD_OK`

## 记录

_（待补）_
