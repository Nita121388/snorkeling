# Pack 3 技术设计：BlockSendKeys 受控按键原语

> 母设计 §4.14–4.15；键表与策略单源在 `pkg/agentgate`（Pack 1）。

## 1. 类型（wshrpc）

```go
type BlockSendKeysRequest struct {
    BlockId     string   `json:"blockid"`
    Keys        []string `json:"keys"`
    StepDelayMs int      `json:"stepdelayms,omitempty"` // 默认 80，[20,1000]
    WaitAfterMs int      `json:"waitafterms,omitempty"` // 默认 400，[0,3000]
    ReadTail    int      `json:"readtail,omitempty"`    // 默认 40，[1,80]
}

type BlockSendKeysResult struct {
    Version     int      `json:"version"`
    Ok          bool     `json:"ok"`
    BlockId     string   `json:"blockid"`
    SentKeys    []string `json:"sentkeys"`
    ScreenLines []string `json:"screenlines,omitempty"` // 操作后脱敏快照
    InAltScreen bool     `json:"inaltscreen,omitempty"`
    ContentHash string   `json:"contenthash,omitempty"`
    Warnings    []string `json:"warnings,omitempty"`
}
```

## 2. 编排（pkg/agentcontrol/block_keys.go）

```
SendBlockKeys(ctx, req):
  1. blockId 非空 → E_USAGE；block 存在 → E_NOT_FOUND
  2. view == "term" → 否则 E_USAGE；连接非 local → E_UNSUPPORTED
  3. agentgate.EncodeKeys(keys) → 错误原样上抛（E_USAGE 家族）；len 编码字节 > 0
  4. 限流：10s 滑窗 ≤20 键（含本次），超限 E_RATE_LIMITED（CodeConflict 家族？新增 E_RATE_LIMITED 常量）
  5. 逐键写入（seam：blockKeysSendInputFn = blockcontroller.SendInput）；键间隔 stepDelay（首键不睡）
  6. 等待 waitAfterMs（ctx 感知）
  7. 快照：agentgate.ReadTermSnapshot（rows/cols 取 RuntimeOpts.TermSize），
     取最后 readTail 行 → SentKeys 原样回显、ContentHash/InAltScreen；失败 → warning
  8. 结构化日志：block、sentKeys、写入字节数、前后 hash
```

限流器：`map[blockId][]time.Time`（记录每个成功写入键的时间戳），清理窗口外条目；
测试可注入 `blockKeysNowFn`。

## 3. 权限与入口

- `agentscope.commandScopes["blocksendkeys"] = Launch`（D5，与 agentsend/agentlaunch 同级）。
- `wshserver/block_commands.go`：`BlockSendKeysCommand` → `agentcontrol.SendBlockKeys` 一行。
- CLI（cmd/wsh/cmd/wshcmd-block.go）：`wsh block key <block|this> <key1> [key2...]
  [--step-delay 80] [--wait-after 400] [--read-tail 40] [--json]`，键名交给后端校验（CLI 不做第二套白名单）。
- MCP（pkg/agentmcp/tools.go）：`snorkeling_block_keys`，Scope Launch，schema
  blockid/keys/stepdelayms/waitafterms/readtail；`rpcBackend`（wshcmd-mcp.go）一行转调；
  工具数 38→39（server_test.go 更新）。
- 文档：agentguide 命令表加 `block key`；agentcap 命令广告/可发现性同步；generate 刷新
  `reference/commands.md`、wshclient.go、gotypes.d.ts、wshclientapi.ts。

## 4. 测试

`pkg/agentcontrol/block_keys_test.go`（seam 注入，不起 WshRouter）：
1. 白名单逐键写入顺序与字节（Enter→\r、Down→\x1b[B、单字符）；
2. 原始 ESC / 未知词 → E_USAGE；>8 键 → E_USAGE；
3. 非 term 视图 / 远端连接 / 未知块 → 对应错误码；
4. 滑窗限流：20 键放行、第 21 键 E_RATE_LIMITED（注入时钟）；
5. 写后快照：ScreenLines 脱敏 + readtail 截断 + hash 非空；无 term 文件 → warning 不报错；
6. stepDelayMs/waitAfterMs/readTail 越界钳位（负值/超限）。
agentscope 断言 Launch 档；agentmcp 断言工具数与注册；agentguide/agentskill drift；agentcap。

## 5. 回滚

单 commit revert；新 RPC 只是新增方法；新 scope 条目是纯加法；CLI/MCP 新子命令无旧行为改动。
