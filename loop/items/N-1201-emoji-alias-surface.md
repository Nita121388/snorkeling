---
id: N-1201-emoji-alias-surface
title: "Emoji 搜索词外部可写：aliases 后端化 + wsh emoji alias + MCP 四工具 + 前端换源迁移"
type: feature
priority: P2
status: open
origin: self
source: "nita 2026-12-01 拍板：Q1=(a) CommonText 列表行；Q2=不放开非 agent 卡；本包只做 Phase A"
task: 11-30-emoji-external-surface
order: 100
touch: [pkg/aisessions/emoji_alias_store.go, pkg/aisessions/emoji_alias_store_test.go, pkg/aisessions/fixtures/emoji-alias-golden.json, pkg/aisessions/sqlite_index.go, pkg/wshrpc/wshrpctypes.go, pkg/wshrpc/wshserver/resolvers.go, pkg/wshrpc/wshserver/emoji_alias_commands.go, pkg/wshrpc/wshclient/wshclient.go, pkg/agentmcp/tools.go, cmd/wsh/cmd/wshcmd-emoji.go, cmd/wsh/cmd/wshcmd-mcp.go, pkg/agentmcp/server_test.go, frontend/types/gotypes.d.ts, frontend/app/store/wshclientapi.ts, frontend/app/element/markdown-transform/emoji-aliases.ts, frontend/app/element/markdown-transform/emoji-alias-golden.test.ts, frontend/app/element/markdown-transform/emoji-aliases.backend.test.ts, .trellis/spec/snorkeling-docs/backend/index.md, .trellis/spec/snorkeling-docs/frontend/state-management.md, docs/project/verify-ledger.md, HANDOFF.md, .trellis/tasks/11-30-emoji-external-surface/**, loop/items/N-1201-emoji-alias-surface.md]
rollback: null
budget: {minutes: 240, retries: 2}
releaseCandidate: false
createdAt: "2026-12-02T00:44:58Z"
---

# Emoji 搜索词外部可写：aliases 后端化 + wsh emoji alias + MCP 四工具 + 前端换源迁移

## 背景

emoji 搜索词（右键设置 emoji 含义）现在只活在渲染进程 localStorage，后端零感知，wsh/MCP 完全够不到。本包把 aliases 升级为后端唯一真源（ai_emoji_alias 表），暴露 wsh emoji alias get/set/list/remove 与 4 个 MCP 工具；前端 emoji-aliases.ts 导出 API 与语义不变，内部改成后端读 + 乐观写 + localStorage 迁移兜底。三面 UI 入口（Overview 新建弹窗 / CommonText 列表行 / agent create --emoji）属后续 Phase B/C，不在本包。

## 来源

- self：nita 2026-12-01 拍板：Q1=(a) CommonText 列表行；Q2=不放开非 agent 卡；本包只做 Phase A

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/aisessions -run EmojiAlias -count=1; exit $LASTEXITCODE" && echo EMOJI_ALIAS_GO_OK` → `EMOJI_ALIAS_GO_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go build ./pkg/aisessions ./pkg/wshrpc/... ./pkg/agentmcp ./cmd/wsh/...; exit $LASTEXITCODE" && echo GO_BUILD_OK` → `GO_BUILD_OK`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/agentmcp -count=1; exit $LASTEXITCODE" && echo MCP_OK` → `MCP_OK`
- [ ] `npx vitest run frontend/app/element/markdown-transform/emoji-aliases.test.ts frontend/app/element/markdown-transform/emoji.test.ts && echo ALIASES_TS_OK` → `ALIASES_TS_OK`
- [ ] `npx vitest run frontend/app/element/markdown-transform/emoji-alias-golden.test.ts && echo GOLDEN_TS_OK` → `GOLDEN_TS_OK`

## 记录

- 2026-12-01 实现完成，`queue prove` **5/5 绿**；tsc `62 = 基线 62`；emoji-picker.dom 6/6。
- 落地：`pkg/aisessions/emoji_alias_store.go`（DDL 入 sqlite_index ensure 链）+ `wshserver/emoji_alias_commands.go`
  + `cmd/wsh/cmd/wshcmd-emoji.go` + MCP 四工具 + 前端 `emoji-aliases.ts` 换源 + 黄金向量双跑
  （`pkg/aisessions/fixtures/emoji-alias-golden.json`）。
- 白名单三次补登见上方批注（RPC handler 独立文件 / MCP 接线 / fakeBackend 与 back-end 测试），均未越出 Phase A 范围。
- **真机验证 skipped**：nita 2026-12-01「本机性能不够不要进行真机验证」；且本包无 UI 改动。
  已写 `docs/project/verify-ledger.md`（含 skipped 理由）。G7 待 nita 按 PRD AC1/AC4/AC5 真机复跑。
- 环境注记：本机 `go test ./pkg/aisessions` 全量有**预存失败** `TestSQLiteIndexEmojiTablesCreatedIdempotently`
  （进程内 sqlite init fast-path 命中后不再跑 DDL，与本次改动无关——已在 stash 掉本包 sqlite_index.go 后复现）。
  本包新测试通过写 meta 文件使 stamp 变化，模拟「新进程打开老库」来绕开快路径，属预期行为。
- 未做（属 Phase B/C）：agent create `--emoji`/MCP 参数/New Agent 弹窗；CommonText 列表行 emoji。

- 2026-12-12（交卷复核）：2026-12-12 复测：go test ./pkg/aisessions -run EmojiAlias ok；go test ./pkg/agentmcp ok；markdown-transform 267 passed（含 emoji-aliases / emoji / alias-golden）。
