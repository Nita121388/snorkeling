---
id: N-1231-hub-acceptg7-solution-truncation
title: "parseAcceptG7EditText 静默截断多词 solution——牌桌 accept_g7 输入 \"fix the login bug\" 落账只剩 \"fix\"，其余词无声丢弃（12-26 score 修复引入的回归：修复前 --solution 是 editText 原文透传）（scout 深读候选 3）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-31 第 97 轮 relay：pkg/hub 深读 scout（adapter_loop.go:998-1040 token 循环 if solution == \"\" { solution = tok } 只收第一个非 score token）"
task: 12-31-hub-acceptg7-solution-truncation
order: 100
touch: [pkg/hub/adapter_loop.go, pkg/hub/adapter_loop_test.go]
rollback: "还原 solution 收集逻辑与新增测试，零持久化状态"
budget: {minutes: 30, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T22:57:40Z"
---

# parseAcceptG7EditText 静默截断多词 solution——牌桌 accept_g7 输入 "fix the login bug" 落账只剩 "fix"，其余词无声丢弃（12-26 score 修复引入的回归：修复前 --solution 是 editText 原文透传）（scout 深读候选 3）

## 背景

回归链：12-26 前 --solution 是 editText 原文透传（多词合法）；12-26 补 --score 解析时把 solution 降为单 token 且不报错——用户在牌桌输入一句修复说明，落账 solution 只剩第一个词。修法：非 score=/solution= token 全部收进 solution（strings.TrimSpace(solution + " " + tok)，约 1 行）。argv 是切片传给 exec（无 shell），多词安全。

## 来源

- self：2026-12-31 第 97 轮 relay：pkg/hub 深读 scout（adapter_loop.go:998-1040 token 循环 if solution == "" { solution = tok } 只收第一个非 score token）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/hub/ -run TestParseAcceptG7EditText -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/hub/ -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/hub/ && echo VETOK` → `VETOK`

## 记录

- 红证：`loop/red/N-1231-hub-acceptg7-solution-truncation.txt`——4 用例未修实现上 **3 failed | 1 passed**：① `"fix the login bug"` 得 `"fix"`；② `"4 fixed the login bug"` 得 `"fixed"`；③ `buildLoopCLIArgs` argv `--solution` 只剩 `"fix"`；④ 既有形态回归（""/"4"/"score=4 solution=fixed"/"score=9" 报错/"4 fixed"/" retry-loop "）改前即绿。
- 根因：token 循环 `if solution == "" { solution = tok }` 只收第一个非 score token，其余静默丢弃——**12-26 补 --score 解析引入的回归**（修复前 --solution 是 editText 原文透传，多词合法）。
- 修法（`pkg/hub/adapter_loop.go`，1 行 + 注释）：裸 token 分支改 `solution = strings.TrimSpace(solution + " " + tok)`（`solution=` 前缀分支仍优先 continue；"solution=multi word" → "multi word"）。
- prove 3/3 绿：4 用例 ok / hub 整包 ok / vet 0；-count=3 跨迭代稳定；detect-changes 1 symbol low。
- 产出方式：pkg/hub 深读 scout 候选 3 → worker 红证+修复合一 → 主链路复核+gate/pick/prove。
- 边界：G7 ⏭ skipped（牌桌文本解析纯函数层，无用户可见变化）。

