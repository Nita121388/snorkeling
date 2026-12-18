---
id: N59-1219-macos-test-reds-verified
title: "INBOX #11/#12 macOS 既有红核验：均为过时报告（真修复已在 HEAD），12-08 定性部分有误（electron mock 缺方法实为 stdout 噪音）"
type: question
priority: P2
status: open
origin: self
source: "第 60 轮核验——INBOX #11/#12 兑现"
task: 12-18-docs-readme-intro
order: 100
touch: [loop/red/N59-1219-macos-test-reds.txt]
rollback: "git checkout 即回滚；纯证据文档"
budget: {minutes: 60, retries: 1}
releaseCandidate: false
answers: [{text: "INBOX #11/#12 均为过时报告（12-08 时点）：#11 三例真修复=cb5efaf5d（rAF 焦点竞态，红证 N5-1216 原文佐证；mock 缺方法三行是全绿用例也打的 try/catch 噪音，非根因）+cfd757585（searchCommitTimerRef 没消失，是单行排版正则失配）；#12 第 28 轮 ba8b3bd39 已修（G7 CI 实测绿）。HEAD 现状：compose-modal 49 例全绿、commontext 231 全绿、agentcontrol -count=5 ok 107.8s、焦点用例×3 轮无间歇。证据 loop/red/N59-1219-macos-test-reds.txt；两条 INBOX 可勾", at: "2026-12-18T20:20:52.510Z", note: null}]
createdAt: "2026-12-18T20:20:52Z"
---

# INBOX #11/#12 macOS 既有红核验：均为过时报告（真修复已在 HEAD），12-08 定性部分有误（electron mock 缺方法实为 stdout 噪音）

## 背景

_（待补）_

## 来源

- self：第 60 轮核验——INBOX #11/#12 兑现

## 验收判据

- [ ] `grep -c "cb5efaf5d" loop/red/N59-1219-macos-test-reds.txt` → `1`

## 记录

_（待补）_
