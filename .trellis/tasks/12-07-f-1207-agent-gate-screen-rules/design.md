# Pack 1 技术设计：pkg/agentgate 识别底座 + BlockRead 后台兜底

> 母设计：`design/plans/agent-tui-startup-gate-and-control-2026-12-07.md` §4.1–4.8 + §5 Pack 1。
> 本文件只写「本包落地形状」；规则语义以母文档为准，冲突时以母文档为准并回写此处。

## 1. 包边界与依赖

```
pkg/agentgate                    (纯 Go，零新依赖)
  ├─ 依赖：pkg/filestore, pkg/wavebase   （读 BlockFile_Term / ConfigDir）
  ├─ 不依赖：wstore / wshrpc / agentcontrol / waveobj（避免环，也便于单测不起 DB）
  └─ 被依赖：pkg/agentcontrol (readTermBlock 回退) → wshserver → CLI/MCP

禁止：agentgate → agentcontrol（环）。脱敏器因此必须在 agentgate 内自实现，
     不能复用 agentcontrol.RedactString（那是 meta 用的，规则也不同）。
```

`waveobj` 不进 agentgate：`TermSize` 由调用方（agentcontrol）解成两个 int 传入。
`wstore` 不进 agentgate：快照只认 `blockId` 字符串做 filestore zoneId。

## 2. 类型契约（Pack 2/3 会复用，先定死）

```go
// screen.go
type ScreenSnapshot struct {
    Lines       []string `json:"screenLines"`   // 已脱敏；尾部空行已裁；最多 60 行
    InAltScreen bool     `json:"inAltScreen"`
    CursorRow   int      `json:"cursorRow"`
    CursorCol   int      `json:"cursorCol"`
    RawTailSize int64    `json:"rawTailSize"`
    ContentHash string   `json:"contentHash"`   // sha256(join(Lines,"\n")) 前 16 hex
}

// screen.go：从原始尾部字节还原屏幕（纯函数，便于单测）
func RenderSnapshot(raw []byte, rows, cols int) ScreenSnapshot

// agentgate.go：从 filestore 读块尾部并还原（有界 64 KiB）
func ReadTermSnapshot(ctx context.Context, blockId string, maxBytes, rows, cols int) (ScreenSnapshot, error)

// keys.go
func EncodeKeys(keys []string) ([]byte, error)   // 1..8 个具名键或单可见 ASCII；其余 E_USAGE

// rules.go
func NewRuleStore(cfgDir string) *RuleStore      // cfgDir = <wave config dir>/agent-gates
func (s *RuleStore) Evaluate(in GateInput) GateDecision   // 内部先 refreshIfChanged
func (s *RuleStore) Reload() error                        // 强制重载（测试/诊断用）

// policy.go
type GatePolicy struct {
    AutoSkipKinds []string // 允许自动按键的 kind（只认 update_prompt / onboarding）
    MaxAutoSteps  int      // 默认 2，硬上限 2
}
func DecideGateAction(d GateDecision, p GatePolicy, attempts int) GateDecision
```

`GateInput` / `GateDecision` 字段与母文档 §4.5 的 JSON 一一对应（json tag 相同），
Pack 2 直接把它序列化给外部脚本，不得另立一套字段名。

枚举字符串常量集中在 `agentgate.go`：`StateReady|StateStarting|StateBlocked|StateUnknown`、
`KindAuthRequired|KindTrustPrompt|KindUpdatePrompt|KindOnboarding|KindUnknown`、
`ActionAskUser|ActionSendKeys`。

## 3. VT/ANSI 还原器（screen.go）

解析入口 `RenderSnapshot(raw, rows, cols)`；`rows/cols<=0` 时回退 `120x40`，`rows` 上限 200。

**首部对齐**：尾部切片可能从一帧中间开始。解析前跳过首部直到第一个 `\n` / `\r` / `\x1b`
（丢弃残片行），随后按地面状态解析。该行为用测试锁定。

**支持序列**（其余 CSI 消费后忽略，不把参数当文本）：

| 类别 | 序列 | 行为 |
|---|---|---|
| SGR | `CSI ... m` | 剥离 |
| OSC | `ESC ] ... (BEL | ESC \)` | 剥离（标题/超链接） |
| 光标定位 | `CSI r;c H` / `f`，`d`(VPA)，`` G ``(CHA)，`A/B/C/D`，`E/F` | 移动光标（1-based，越界钳位） |
| 保存/恢复 | `ESC 7`/`ESC 8`，`CSI s`/`u` | 保存/恢复光标位置 |
| 擦除 | `CSI 0/1/2/3 J`（ED），`CSI 0/1/2 K`（EL），`CSI n X`（ECH） | 清屏/清行/清字符 |
| alt-screen | `CSI ?1049h/l`，`?1047h/l`，`?47h/l` | 置位/清位 `InAltScreen` |
| 其它私有模式 | `?25h/l`、`?2004h/l`、`?1h` 等 | 忽略 |
| 控制字节 | `\r`（列 0）、`\n`（行 +1，列不变）、`\b`（列 -1）、`\t`（下一个 8 的倍数）、BEL 忽略 | 按终端语义 |
| 打印字符 | 其余 UTF-8 码点 | 写入当前光标；宽度 > 剩余列则先换行；越过末行则整屏上滚 |

**宽度**：`runeWidth` 内置表——组合符（U+0300–U+036F、U+200B–U+200F 等）0 列；
CJK/日文假名/韩文/全角/常见 emoji 区段 2 列；其余 1 列。只影响列对齐，保证 CJK TUI 不被挤错位。

**输出**：去尾部空行 → 只保留最后 60 行 → `ContentHash`。

## 4. 脱敏器（redact.go）

`RedactScreenLines([]string) []string`，逐行替换为 `***`：

- `(?i)(api[_-]?key|apikey|token|secret|password|passwd|credential)` 后的 `[:=]` 值；
- `Bearer <token>`；
- `sk-[A-Za-z0-9_-]{8,}`；`ghp_/gho_/ghs_/ghu_/github_pat_…`；`xox[baprs]-…`；`AKIA[0-9A-Z]{16}`；
- JWT 形态 `eyJ…\.…\.…`；
- URL 查询串 `[?&](token|key|api_key|apikey|secret|password)=<v>`。

不做「长十六进制/base64 一律抹掉」——会误伤 git sha / 依赖哈希 / hash 输出，得不偿失（测试锁住这些不误伤）。

## 5. 具名按键表（keys.go）

单源映射（大小写不敏感，别名收敛）：

```
up→\x1b[A  down→\x1b[B  right→\x1b[C  left→\x1b[D
enter|return→\r  esc|escape→\x1b  tab→\t  shift+tab→\x1b[Z
space→' '  backspace→\x7f  ctrl+c→\x03  ctrl+d→\x04
```

长度 1 且落在 `[0-9A-Za-z]` 直接透传；其余（含 `\x1b` 原文、长度 >1 未登记词）→ `E_USAGE`；
`len(keys)` 为 0 或 >8 → `E_USAGE`。错误统一 `newError` 风格的可判别字符串（Pack 3 会包装成 agentcontrol 错误码）。

## 6. 规则引擎（rules.go + builtin/rules.json）

- **结构**：`{version, provider, rules:[{id, priority, disabled, match:{allContains, anyContains,
  noneContains, anyRegex, noneRegex, inAltScreen}, result:{state, kind, confidence, summary, action}}]}`。
  正则用 Go RE2（无灾难回溯），加载时编译一次；坏正则 → 跳过该规则并记 trace。
- **加载**：`<wave config dir>/agent-gates/*.json`（D1）+ `go:embed builtin/rules.json`。
  `refreshIfChanged` 只做 `os.Stat`（目录 + 每个文件 mtime/size）；未变零读盘。
  解析失败 → 保留 last-good + `TraceEntry.Error`（L-0002：不许静默变空）。
- **合并**：同 `id` 用户规则覆盖内置；`disabled:true` 移出集合。排序 priority 降序，同 priority 按 id。
- **求值**：过滤 provider（规则级 `provider` > 文件级 > `"*"`），按序匹配；`match` 全满足才命中。
  命中 `state != unknown` 立即返回；命中 `unknown` 记 trace 后继续查后续规则。
  无命中 → `state:unknown, kind:unknown, action:ask_user`。`ScreenLines` 先按行拼接再匹配
  （`(all|any|none)Contains` 在整屏文本上找子串）。
- **内置规则集**（保守，全部可被用户覆盖/关闭）：
  - `starting`：`initializing` / `starting up` / `startup is still in progress` / `Loading…`；
  - `auth_required`：`sign in` / `log in` / `authenticate` / `api key` / `oauth` / `not logged in` / `session expired`；
  - `trust_prompt`：`do you trust` / `trust this folder` / `trust the authors` / `workspace trust`；
  - `update_prompt`：`update available` / `new version available` / `update now`；
  - `onboarding`：`welcome to` / `choose a theme` / `help us improve`；
  - `ready` 只放高置信一条（claude 的 `? for shortcuts`），其余就绪判定留给 Hook / Pack 2 兼容路径。

## 7. 策略门（policy.go）

```go
func DecideGateAction(d GateDecision, p GatePolicy, attempts int) GateDecision
```

- `kind ∈ {auth_required, trust_prompt, unknown}` → 无条件 `action=ask_user`（并清 `Keys`），
  即使规则/脚本给出 `send_keys`；同时保留原始建议在 `Decision.Suggested`（诊断包可见，执行不可见）。
- `kind ∈ {update_prompt, onboarding}` → 仅当 `kind ∈ p.AutoSkipKinds` 且 `attempts < min(p.MaxAutoSteps,2)`
  且 `action.type == send_keys` 且键全部通过 `EncodeKeys` 校验时放行；否则 `ask_user`。
- 其余/未知 kind → `ask_user`。

## 8. BlockRead 回退（pkg/agentcontrol/ui.go）

`readTermBlock` 两处失败路径（找不到 tab / 前端路由报错）改为：

1. 先尝试 `agentgate.ReadTermSnapshot(ctx, blk.OID, 64KiB, rows, cols)`（`rows/cols` 取
   `blk.RuntimeOpts.TermSize`，否则 120x40）；
2. 有内容：`payload.lines = join(snapshot.Lines,"\n")`，`payload.source="backend-snapshot"`，
   `payload.inaltscreen`，`payload.contenthash`，`payload.totallines=len(Lines)`，
   `rtn.Bytes`，`rtn.Warnings += "term-backend-snapshot"`（非致命，`payload.warning` 不设
   `term-route-unavailable`）；
3. 无内容/读失败：保持现状（`warning=term-route-unavailable` + `rtn.Warnings += ...`）。

路由可用路径不动（R8）。`payload.lines` 仍是**字符串**（与现状一致，测试 `TestReadTermBlockViaStub`
锁着 `"l4\nl5"` 形状），前端与 CLI 不用改。

## 9. 可测性与测试矩阵

| 文件 | 断言重点 |
|---|---|
| `screen_test.go` | CUP/相对移动/ED/EL/CR·LF·BS·TAB/回绕/滚屏/alt-screen 开关/CJK 宽字符/截断首行/60 行上限/ContentHash 变化 |
| `redact_test.go` | 6 类密钥抹掉；git sha、依赖版本、普通单词不误伤 |
| `keys_test.go` | 12 具名键编码逐字节、大小写别名、单字符、非法原始 ESC/超 8 键拒收 |
| `rules_test.go` | 内置命中（auth/trust/update/starting）、用户同 id 覆盖、`disabled` 关内置、mtime 热加载生效、坏 JSON 保留 last-good、priority 顺序、provider 过滤、unknown 不短路 |
| `policy_test.go` | auth/trust/unknown 强制 ask_user（即使建议 send_keys）、update 未配置 → ask_user、配置后放行、attempts≥2 拦停 |
| `ui_e2e_test.go`（追加） | 路由不可达 + term 文件有内容 → `source=backend-snapshot`，行已脱敏；都不可用 → 原 warning；路由可用 → 零变化 |

测试用 `t.Setenv` 或直接传目录参数隔离（`NewRuleStore(dir)` 收参数，不读全局 env）。
filestore 写入用 `agentcontrol` 测试已有 `wavebase.DataHome_VarCache` 临时目录。

## 10. 回滚

单 commit 反向 revert 即可；无 DB/schema/生成物改动，无 wire 类型变更，无前端改动。
