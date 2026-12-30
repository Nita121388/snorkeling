# 查因报告：`wsh agent launch --send-file` 提交确认耗时 21–25s / submitretries 28–42（INBOX #15①）

> 2026-12-30 值日生第 81 轮（question 包 N-1230-agentsend-confirm-report）。
> 背景：12-28 实测（28 个活动块时）`--send-file` 确认提交耗时 21–25s、submitretries 达 28–42。
> 12-28 夜班第 12 轮落了「附带项」修复（IO 放大），本报告完成整条根因链并给出残差定性。

## 1. 链路解剖（谁在耗时）

`deliverAgentSend` → `waitForSendReady`（静默窗）→ bracketed paste → CR → `confirmSubmit` 循环：

```
for retries <= budget:                    # budget = SubmitWaitMs/VerifyMs + 4（默认 180s/700ms ≈ 261，封顶 2000）
  termTailShowsStartup?                    # 启动门：读 term 尾部 4KB 匹配 marker
  ├─ 命中 → 只等 500ms，不打 CR            # TUI 还在启动，CR 必被吞
  └─ 未命中 → sendInputReady(CR) → ack 循环等确认
       agent 块：等 agentstatus hook 新报 working（seq > baseline）
       非 agent 块：等 term 输出增长（100ms 轮询）
```

**确认的语义**（2026-11-21 真机两事故后定稿）：agent 块只认 hook `agent_start → working`——即
「agent 真正开始干这一轮」才算提交成功。pi 扩展只挂 agent_start/tool_call/agent_settled
（见 agentsend_gate.go 注释），所以从 CR 到确认 = pi 实际开工的时间。

## 2. 根因清单

| # | 根因 | 状态 | 证据 |
|---|---|---|---|
| R1 | **IO 放大**：`termTailShowsStartup` 每次轮询 ReadFile 整读 2MB 环形缓冲再内存截尾 4KB；每次重试窗口读多次 → 28 活动块下 filestore 缓存锁竞争放大 | ✅ 已修 12-28（feec69d43）：Stat+ReadAt 尾部范围读，契约 `agentsend_tail_test.go` 8 例 | INBOX #15① 附带项 |
| R2 | **忙等自旋**：ack 循环 agent 分支只做内存 map 读（`agentstatus.Get`）后立即回循环头，**零 sleep**——每个 700ms 窗口烧满一核，28-42 次重试 ≈ 20-30s 全核自旋，重载机器上拖慢包括目标 agent 在内的一切 | ✅ 已修 12-30（849ec4e8a）：补 `select+time.After(sendPollInterval=100ms)`；红证 200ms 窗口 **3,950,815–4,136,725 次状态查询 → 修后 3 次** | `loop/red/N-1230-agentsend-ack-spin-fix.txt` |
| R3 | **语义时延（设计口径，非 bug）**：确认时点 = agent 真正开工。pi 冷启动先跑 `npm view` 查扩展更新（先例实测 40s+，`DefaultSubmitWaitMs=180000` 就是为此设的宽窗），28 块负载下开工慢 → 20+s 属「等 agent 干活」，不是「等代码确认」 | ⏳ 残差 | 2026-11-21 事故注释 + DefaultSubmitWaitMs 设计注释 |
| R4 | **启动门盲区**：marker 正则只认 `startup is still in progress\|starting up\|initializing` 三个英文短语；pi 启动 banner 不含时门形同虚设 → CR 从第 1 秒起补发（28-42 次空 CR；文字已在输入框，安全但无效，还会给 TUI 输入缓冲添噪） | ⏳ 残差（需真机采样 pi banner 文本才能补 marker） | `termStartupMarkers` 定义 |

## 3. 结论与建议（待 nita 拍板，本轮不落码）

1. **真机复测**（首要）：在带今天的两个修复的版本上重跑 `wsh agent launch --send-file` 场景
   （28 块活动），观察 `submitretries`、总耗时、CPU。预期：CPU 尖刺消失；耗时取决于 R3。
2. **可选 A — CR 指数退避**（~10 行）：ack 未确认后的下一次 CR 补发间隔从固定 700ms 改为
   700ms→1s→1.5s→2s 封顶。降低空 CR 噪声；不改变确认语义。风险低但动了 2026-11-23 预算
   灾难后的调参区，建议真机复测数据出来再决定。
3. **可选 B — 启动门 marker 补全**：真机采一次 pi 冷启动的 term 尾部文本，把稳定出现的
   banner 关键词补进 `termStartupMarkers`（或按 provider 配置）。收益：冷启动期不再空打 CR。
4. **不动**：确认只认 hook 的语义（2026-11-21 两次误判的教训，「输出增长 ≠ 提交成功」）。

## 4. 关联

- INBOX #15②（`wsh agent wait --block`）：方案已出（`1228-agent-wait-block-proposal.md`，
  推荐 term 文件尾增量等待），与本报告 R3 互补——master 侧的阻塞等待原语。
- verify-ledger：N-1228-termsend-tail-read（12-29）、N-1230-agentsend-ack-spin-fix（12-30）两行。
