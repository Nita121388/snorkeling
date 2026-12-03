# Agent Status Hook 安装契约（Antigravity / agy hooks.json）

> 适用范围：`pkg/agentstatus/hooksinstall.go`（`antigravityHookEntry` / `antigravityHookCommandsInstalled`）、
> `scripts/verify/antigravity-hooks-format/`、`scripts/verify/agent-1130-trio/verify.mjs`。
> 来源：2026-12-03 `12-03-antigravity-hooks-format-logo`（N-1203，生产事故：hook 从未触发）。

## 为什么有这个契约

Snorkeling 往 **别的工具** 的配置文件里写内容（`~/.gemini/config/hooks.json`、`~/.codex/hooks.json`、
`~/.claude/settings.json`、opencode plugin、pi extension）。这些文件是**对方解析**的，格式写错的后果
不是「少个功能」：agy 的做法是**整个 hooks.json 被跳过**，于是 hook 一次都不触发、状态永不更新，
而且 Snorkeling 侧看不到任何错误（脚本没被调用 = 没日志）。

2026-11-30 的 Antigravity 接入就是这样：写入了「所有事件都套 `{matcher, hooks:[...]}` 包装」的结构，
agy 1.5.22 报 `invalid hook ...: command hook must specify 'command'`，整文件跳过。**1,752,598 行**
hook 日志里 `provider=antigravity` 命中 0 条。

## 必须遵守的不变量

### 1. agy hooks.json 是「混合式」结构，工具事件与非工具事件不同形

顶层 = 命名 hook 表（hook 名 → 事件表），不是 Claude 的 `{"hooks": {...}}` 包裹：

```jsonc
{
  "snorkeling-agentstatus": {
    "enabled": true,
    // 工具事件：matcher + hooks 包装
    "PreToolUse":  [{ "matcher": "*", "hooks": [{ "type": "command", "command": "...", "timeout": 10 }] }],
    "PostToolUse": [{ "matcher": "*", "hooks": [{ "type": "command", "command": "...", "timeout": 10 }] }],
    // 非工具事件：裸 handler，**不得**套 matcher/hooks
    "SessionStart":  [{ "type": "command", "command": "...", "timeout": 10 }],
    "PreInvocation": [{ "type": "command", "command": "...", "timeout": 10 }],
    "Stop":          [{ "type": "command", "command": "...", "timeout": 10 }]
  }
}
```

给非工具事件套 `{matcher, hooks:[...]}` 会被 agy 当 handler 解析 → `command hook must specify 'command'`
→ 整文件跳过。合法事件名：`SessionStart` / `PreInvocation` / `PostInvocation` / `PreToolUse` /
`PostToolUse` / `Stop`（工具事件必须带 `matcher`，正则匹配工具名；`*` 合法）。

### 2. 单一形状真源：黄金夹具 + 双侧夹住

- 夹具：`pkg/agentstatus/fixtures/antigravity-hooks-entry.json`（command 用 `<CMD>` 占位）。
- Go 侧：`TestAntigravityHookEntryMatchesGoldenShape` 归一化 command 后与夹具逐字段比对，
  并对「非工具事件裸 handler / 工具事件 matcher+hooks」做硬断言。
- 真机侧：`node scripts/verify/antigravity-hooks-format/verify.mjs` 把夹具包成临时插件，
  交给真 `agy plugin validate --strict`（离线、零额度、用**同一个 loader**）。
- 两面任一漂移即红。改了结构只改夹具 + 生成函数，别只改一边。

### 3. 用对方的校验器验收，不要「跑一下看看」

新增/修改任何「写别人配置文件」的逻辑，验收必须是**对方工具自己的校验器 + 退出码**：

| 目标 | 校验命令 |
|---|---|
| agy（Antigravity CLI） | `agy plugin validate <dir> --strict`（缓存插件算不上，把目标 JSON 包成临时插件） |
| 通用 JSON | 解析 + 逐字段断言（见上文 Go 测试做法） |

在没有校验器的场景，至少要有「安装 → 读回 → 按目标 schema 断言」的 roundtrip 测试，
且日志里能看到一次真实触发（hook 侧 `[ENTER] provider=<x>` 计数 ≥ 1）。

### 4. 版本号/旧结构必须被判为「需重装」

结构变更后，`check*Hooks()` 的 `Current` 判定要按新结构识别（`antigravityHookCommandsInstalled`）；
旧结构 → `needsInstall=true`，UI 给出重装入口。**不要**靠「文件存在」判定已安装。

## 踩过的坑

- `agy plugin validate` 对**非插件**的 hooks.json 不能直接跑：包一层临时 `plugin.json` 即可（只读、不安装）。
- 现场排障先看对方自己的日志：`~/.gemini/antigravity-cli/cli.log` 会明确写出
  `Failed to parse hooks file ...`；不要只看 Snorkeling 的 hook 日志（脚本没被调用时它什么都没写）。
- 判据命令走 `prove`（cmd.exe）时，`powershell -Command "... && echo OK"` 在 Windows PowerShell 5.1
  下是语法错误——用 `;` + `if ($LASTEXITCODE -eq 0) { Write-Output OK }`。
- 单条判据不得逼近 prove 的 120s 单命令上限（全量 `tsc` 实测 ~115s）：长检查要么缩小范围，
  要么作为人工证据记录，不要当判据。
