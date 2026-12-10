# 批注/元数据 AI 生成报 403：inferaiapi 端点 Access denied

## Goal

记录 2026-12-10 发现的 AI 后台生成 403 报错（inferaiapi 端点 Access denied），留全证据链与疑点清单供日后调查修复。本任务为**问题记录**，修复另开工或续用本任务。

## 现象（用户原话，2026-12-10）

> 批注 AI：ai completion failed: failed to stream openai-chat chat: API returned status 403 from https://api.inferaiapi.com/v1/chat/completions: Access denied

## 证据链（预调研，file:line）

- 错误包装点：`pkg/aiusechat/completion.go:90`（`RunCompletion` → `ai completion failed: %w`）
- 上游触发面（后台 AI 生成，均走 RunCompletion）：
  - 批注 assist：`pkg/aisessions/annotation_assist.go:479, 521`
  - 会话元数据（标题等）：`pkg/aisessions/metagenerate.go:63, 68`、`titlegenerate.go:39`
  - 属性生成：`pkg/aisessions/propertygenerate.go:224, 229`
- 端点 `https://api.inferaiapi.com/v1/chat/completions` 全仓**无硬编码** → 来自用户 AI 配置（AIMode / openai-chat 兼容端点 + 密钥）
- 已知无关项：completion.go 里历史 ClientId 问题是 **400**（Invalid X-Wave-ClientId），本次是 **403 服务端拒绝**，性质不同，可排除该根因
- 用户端点为 openai-chat 兼容流式接口，403 发生在 stream 阶段

## 疑点清单（调查阶段逐条核）

1. apikey 失效 / 账号权限被撤（最可能：Access denied 典型特征）
2. 端点按 IP / 客户端特征校验（代理出口 IP 变化、UA 风控）
3. 套餐到期 / 余额问题（部分网关以 403 表达）
4. 配置层面：AIMode 指向 inferaiapi 但密钥为空/过期 → 检查 Snorkeling 设置里该 provider 的 key 与 base URL 拼写
5. 密钥与端点不匹配（key 属于别家网关）

## 调查步骤（建议）

1. 读当前 AI 配置（settings 里该 AIMode 的 base URL / key 存在与否）
2. 用同一 key `curl -s -o /dev/null -w "%{http_code}" https://api.inferaiapi.com/v1/models` 直连复现，区分「key 无效」vs「端点拒绝」
3. 若直连同 403 → 纯配置/账号问题，改配置即愈；若直连 200 → 回到代码层查请求头（ClientId / 风控头）
4. 修复后跑一次批注生成端到端验证

## Acceptance Criteria

- [ ] 根因定位到上述疑点之一并有复现证据
- [ ] 给出修复/改配方案并落地，批注/标题/Note/Tags 后台生成恢复
- [ ] 若属配置问题，在本任务 notes 记录正确配置要点，防复发

## 边界

- 记录态任务：不动代码、不 commit / 不 push
- 环境提醒：Trellis 脚本用 `python`（miniforge3）调；`python3` 是 WindowsApps 桩会静默 exit 49

## Notes

- 同日另有记录类任务：`12-10-overview-scrollbar-aesthetics`（看板滚动条美化），互不相关。
