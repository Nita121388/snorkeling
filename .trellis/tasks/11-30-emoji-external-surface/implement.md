# Implement — Emoji 外部可写与三面可设 emoji

执行顺序即依赖顺序；每步的验证命令通过才进下一步。

## Phase A — aliases 通道（R1/R2/R3）✅ 2026-12-01 完成（loop 包 N-1201-emoji-alias-surface，prove 5/5）

- [x] A1 Go 归一函数 `NormalizeEmojiAliasList`（pkg/aisessions/emoji_alias_store.go）
  - 规则对齐 TS `normalizeAliases`；越限返回 error（不静默截断）；note 超 80 字静默截断并回 truncated 标记
  - 验证：`go test ./pkg/aisessions -run EmojiAlias -v`
- [x] A2 表 + store API（同文件）
  - DDL 直接进 `sqlite_index.go` 的启动 ensure 链（与 ai_emoji_prefs 同模式，无需单独 ensure 函数）
  - `GetEmojiAlias` / `SetEmojiAlias` / `RemoveEmojiAlias` / `AllEmojiAliases` + Manager 包装
  - 验证：`go test ./pkg/aisessions -run EmojiAlias -v`（含重开 DB 不挂的用例）
- [x] A3 RPC 四件套（wshrpctypes.go 接口+DTO / wshserver/emoji_alias_commands.go handler / wshclient.go 生成 / wshcmd-mcp.go rpcBackend）
  - 验证：`go build ./...` + `go test ./pkg/wshrpc/...`
- [x] A4 CLI `wsh emoji alias`（cmd/wsh/cmd/wshcmd-emoji.go + 注册）
  - 二进制冒烟（不接 daemon）：`wsh emoji alias --help` 四子命令齐
  - dry-run 默认 / `--yes` 落库 / `--json`
  - 验证（AC1/AC2）：
    ```bash
    wsh emoji alias remove ✅ --yes --json
    wsh emoji alias set ✅ --alias "已解决" --alias "done" --note "回归通过" --yes --json
    wsh emoji alias get ✅ --json
    wsh emoji alias set ✅ --alias <13条> --yes --json        # 期望非 0
    wsh emoji alias set ✅ --alias <25字> --yes --json        # 期望非 0
    wsh emoji alias set ✅ --alias 临时 --json                 # dry-run，get 无「临时」
    ```
- [x] A5 MCP 四工具（pkg/agentmcp/tools.go；`TestToolsIncludeEmojiAliasDictionary` 断言注册，工具总数 31→35）
  - 验证（AC5）：`wsh mcp list --json | rg snorkeling_emoji_alias` + `go test ./pkg/agentmcp`
- [x] A6 前端数据源切换（emoji-aliases.ts 内部重写，导出不变；新增导出 `normalizeAliasNote` 与测试钩子 `__setEmojiAliasBackendForTests`，均纯增量）
  - backend 行为测试 9 例在 emoji-aliases.backend.test.ts（hydration / 迁移 / 乐观写回滚 / remove 回滚 / 空写=删除）
  - boot RPC 拉表 / 乐观写 + RPC 落库 / 失败回滚 / storage 事件 + focus refetch / localStorage fallback
  - 验证：`npm run test -- emoji-aliases emoji.test emoji-picker`（现有测试零改动通过）
- [x] A7 迁移（emoji-aliases.ts boot 分支；只补后端缺的 key，全部成功才清 localStorage key；foreign 版本永不迁移）
  - 验证（AC4）：造 localStorage 旧数据 → 重启 → `wsh emoji alias get <emoji>` 读到，key 已清
- [x] A8 黄金向量双跑测试
  - `pkg/aisessions/fixtures/emoji-alias-golden.json`（与 grapheme fixtures 同目录）+ Go runner（emoji_alias_store_test.go）+ TS runner（emoji-alias-golden.test.ts）
  - 验证：`go test ./pkg/aisessions -run EmojiAliasGolden && npm run test -- emoji-alias-golden`

## Phase B — agent create 带 emoji（R6）

- [ ] B1 `AgentLaunchRequest.Emoji` 字段（wshrpctypes.go）+ gotypes.d.ts 刷新
- [ ] B2 后端落点（agentlaunch.go）：创建成功后 NormalizeEmoji → 非法告警不阻断 / 合法 SessionEmojiSet(source=ai)
  - 验证：`go test ./pkg/wshrpc/wshserver -run AgentLaunch -v`（新增两例：合法/非法 emoji）
- [ ] B3 CLI `--emoji`（wshcmd-agent-launch.go）
  - 验证（AC6）：`wsh agent create --profile pi --cwd . --emoji 🐛 --json` → `wsh session emoji get <key>` == 🐛 / source=ai
- [ ] B4 MCP `emoji` 参数（agentCreateArgs + schema）
  - 验证：`go test ./pkg/agentmcp`
- [ ] B5 GUI：overview-add-agent-modal emoji 槽（PageIconSlot 模式）+ 创建后 user 写路径
  - 验证：`npm run test -- overview-add-agent-modal`（新增断言：选中 emoji 进 create 请求体）

## Phase C — 三面入口（R4/R5，Q1/Q2 拍板后细化）

- [ ] C1 CommonText 列表行 emoji（Q1 = a）：列表行渲染 `CommonTextItem.emoji` + 点开 `PageIconSlot` 同款 picker 改写同一字段
  - 验证：`npx vitest run frontend/commontext --echo COMMONTEXT_OK`（新增：列表行渲染 emoji / 选中后写回 model）
- ~~C2 Overview 看板非 agent 卡 emoji~~ → **Q2 决定不放开**，本步删除（emoji 保持「会话人设」语义）

## Review gates

- A 全绿才开 B（B 不依赖 A 的表，但依赖 PR 拆包边界清晰）；B/C 无相互依赖。
- 提交前（Phase A 实际执行）：prove 5/5 = go test EmojiAlias / build 触达包 / go test agentmcp / vitest emoji-aliases+emoji / vitest golden；另 emoji-picker.dom 6/6、tsc 62=基线 62。真机验证 skipped（nita 2026-12-01 指示本机性能不够，verify-ledger 已记）
- 真机验证（AGENTS.md）：UI 改动跑 `node scripts/verify/index.mjs` 对应 area；ledger 入库 `docs/project/verify-ledger.md`。

## Rollback points

- 每 Phase 一个 commit；A 回滚不影响现状（localStorage 照旧可用），B 回滚删字段即可。
