# wsh token 要求过严格 — 查因与放宽方案报告

- 轮次：工作接力第 55 轮（查因轮，只读不改码）
- 基线：`4f3970e67`（2026-12-19，`git fetch origin main` 核对一致）
- 任务书：`E:/primary/heros/task-dispatcher/work/tasks/snorkeling-wsh-token-strictness.md`
- 用户原话：「wsh 的 token要求太严格了 导致每次都要再snorkeling内获取」
- 红线遵守：本报告不含任何真实 token 值；所有涉及值的位置一律以 `<redacted>` 或字段名/路径表述。

---

## 1. 现状：wsh 的三套凭据与取用链

wsh/wavesrv 侧实际有**三套互不相同的凭据**，严格性主要落在第三套（外部 agent scoped token）上。

### 1.1 渲染层 HTTP AuthKey（与 wsh CLI 无关，但常被误认为是「那个 token」）

| 环节 | 位置 | 机制 |
| --- | --- | --- |
| 生成 | `emain/authkey.ts:10` | `crypto.randomUUID()`，**每次 Electron 启动随机**，仅存内存 |
| 注入 wavesrv | `emain/emain-wavesrv.ts:175` | 以 `WAVETERM_AUTH_KEY` env 传给 wavesrv 子进程 |
| 服务端收取 | `pkg/authkey/authkey.go:28-34` + `cmd/server/main-server.go:426` | wavesrv 启动读 env 后立即 `os.Unsetenv`，之后只活在进程内存 |
| 渲染进程使用 | `emain/authkey.ts:21-25` | `session.webRequest.onBeforeSendHeaders` 自动给 renderer 的请求加 `X-AuthKey` header（`pkg/web/web.go:485` 校验） |

**不落盘、不上屏、外部进程无从读取**（env 已 unset，header 由 Electron session 注入）。这套是 renderer→wavesrv 专用，外部 agent 明确被禁止寻找它（`pkg/agentguide/agentguide.go:489` 红线：「If the token is missing, stop and ask. Never look for WAVETERM_AUTH_KEY」）。

### 1.2 块内 in-app JWT（`WAVETERM_JWT`）

- app 为每个 shell block 签发 app 级 JWT 并注入 shell 环境：`pkg/blockcontroller/shellcontroller.go:712-738`（本地块）、`durableshellcontroller.go:259-264`（常驻 shell）。
- wavesrv 启动时清掉自己 env 里的 `WAVETERM_JWT`（`cmd/server/main-server.go:445`），外部进程天然没有。
- 签名密钥是 ed25519 keypair，**持久化在 wavedb 的 MainServer 单例**（`pkg/wcore/wcore.go:182-204`：首次生成后存库，之后每启动从库加载）——app 重启不换密钥。
- wsh CLI 在块内自动取用：`cmd/wsh/cmd/wshcmd-root.go:184`（取用链第 4 步）。

**外部 agent（无块）没有这条路** —— 即 INBOX #14 的「headless agent 无 wsh 凭据，RPC 全失败」。

### 1.3 外部 agent scoped token（`wsh auth grant`，严格性的主战场）

**签发**（两条入口，都要求在 app 内）：

1. CLI：`wsh auth grant --name <n> --scope observe,navigate,data --ttl 30m --out <file>`（`cmd/wsh/cmd/wshcmd-auth.go:62-66` 定义 flags；`authGrantRun` 在 `:107-142`）。
2. 设置面板：Settings → Agent Access（`frontend/app/view/waveconfig/waveconfig-model.ts:147` 路由注册；`agentaccesssettings.tsx:37-74` grant 调用）。

**签发服务端**（`pkg/wshrpc/wshserver/auth_commands.go:36-118`）：

- TTL：默认 30 分钟、**硬上限 24 小时**（`auth_commands.go:27-28` `defaultAgentTokenTTL = 30 * time.Minute` / `maxAgentTokenTTL = 24 * time.Hour`；`:49-50` 超限报错）。面板 UI 的 TTL 档位最大只有 **8h**（`agentaccesssettings.tsx:30-38`，28800s）。
- **in-app-only**：`requireInApp`（`auth_commands.go:161-166` + `callerIsAgent :147-158`）——agent token 不能管理凭据（防 agent 给自己或他人签 token 的提权）。
- **socket 绑定**：token claims 嵌入签发时刻的 socket 名（`auth_commands.go:63-74`，`Sock: sockName`，取自服务器自身 `wavebase.GetMainRpcSocketName()`），且是服务器侧事实、不信任调用方声明（`:56-62` 注释明确）。
- token 是 ed25519 签名 JWT（`pkg/wavejwt/wavejwt.go:27-44` claims：`AgentName/Scope/Sock/RouteId` + jti + exp；`:110-141` Sign/ValidateAndExtract）。
- 落盘 **0600 单一写者** `agentaccess.WriteTokenFile`（`pkg/agentaccess/tokenfile.go:44-86`）；默认路径 `~/.config/snorkeling/agent-token.json`（`cmd/wsh/cmd/wshcmd-root.go:103-108`）。
- 注册表可审计/吊销：`~/.snorkeling/agent-data/agent-access/tokens.json`（`pkg/agentaccess/store.go:46-59`），吊销后**每次 authenticate 惰性检查**即失效（`pkg/wshutil/wshrouter_controlimpl.go:327-333`）。
- scope 白名单：observe/navigate/data，destructive 永不签发（`auth_commands.go:121-152`）；每命令 scope 映射在 `pkg/agentscope/scope.go`。
- 限速：每 jti 60 次控制调用/分钟（`pkg/agentaccess/ratelimit.go:15`）。

**取用链**（`cmd/wsh/cmd/wshcmd-root.go:159-190` `preRunSetupRpcClient`）：

```
--token-file 参数 > SNORKELING_AGENT_TOKEN_FILE env > SNORKELING_AGENT_TOKEN(裸值) env
> WAVETERM_JWT(块内) > 默认路径 ~/.config/snorkeling/agent-token.json 自动探测（文件存在即用）
```

即 **默认路径的自动发现已经存在**（`:184-188`）。MCP 面同样支持：`wsh mcp serve --stdio --token-file ...`（`cmd/wsh/cmd/wshcmd-mcp.go:42`）。验证时走 `AuthenticateTokenCommand` → 签名+exp+吊销检查 → grant 绑定到连接（`wshrouter_controlimpl.go:168-217` `SetLinkGrant`）。

### 1.4 关键事实：Windows 上 app 重启杀死所有已发 token

- Windows 的 wsh RPC 监听是 **随机端口 TCP**：`pkg/web/web.go:517-522` → `MakeTCPListener("wsh-rpc")` → `net.Listen("tcp", "127.0.0.1:")` 端口 0（`web.go:495-503`），启动后 `wavebase.SetMainRpcSocketName(wshListener.Addr().String())`（`cmd/server/main-server.go:641`）。
- token 的 claims 嵌的是**签发时刻**的 socket 名（`auth_commands.go:74`），wsh 验证后按 `token.RpcContext.SockName` 拨号（`wshcmd-root.go:239-244` `setupRpcClientWithRawToken` → `SetupDomainSocketRpcClient`）。
- 因此 **Windows 上每次 app/wavesrv 重启（含 OOM respawn），所有已发 scoped token 的 Sock 都指向死端口**——TTL 未到也全部失效。（代码级确认；建议按 §4 验收标准 0 实测复核。）Unix/macOS 是固定路径 domain socket（`pkg/wavebase/wavebase.go:263-265`），无此问题。

---

## 2. 原因：为什么「每次都要进 Snorkeling 里获取」

四个因素叠加，前两个是主因：

1. **续期必须人在 app 内操作**：`wsh auth grant` 与 Agent Access 面板是仅有的两个签发面，而 grant 服务端 `requireInApp` 拒绝一切 agent 链路（`auth_commands.go:161-166`）——外部 agent 既不能自己拿 token，也不能自动续期。这是**有意的安全设计**（防 agent 自我提权，设计文档 `design/plans/agent-control-surface.md:1264` D11），但代价是每次过期都要人回 app 手动重签。
2. **TTL 短**：默认 30m、CLI 上限 24h、面板上限 8h（`auth_commands.go:27-28`；`agentaccesssettings.tsx:30-38`）。设计理由是「长寿命 token 泄露窗口太大」（`design/plans/agent-control-surface.md:922`）。对常驻外部 agent（如挂在终端外的 Claude Code）来说，24h 意味着至少每天回 app 取一次。
3. **Windows socket 随机端口绑进 token**（§1.4）：重启即全灭，即使 24h TTL 也活不过一次重启。推断这是 Windows 主场用户「每次都要重新获取」体感的最大放大器。
4. **token 不上屏、只落文件**（`agentaccesssettings.tsx:19-21` 刻意设计：防截图/聊天记录泄漏）：用户必须知道文件路径；默认路径自动探测已缓解大半，但 grant 时若用了自定义 `--out`，外部还要 `--token-file`/`SNORKELING_AGENT_TOKEN_FILE` 对上才生效。

另注：app 重启**不**换签名密钥（§1.2），Unix 上 token 理论可活到 TTL；所以「重启失效」是 Windows 特有放大项，「TTL 短 + 续期 in-app-only」是跨平台根因。

---

## 3. 放宽方案

> 共同前提（所有方案不变的安全底座）：签发永远 in-app-only（`requireInApp` 不动）、ed25519 签名验证不动、jti 注册表 + 惰性吊销不动、destructive 永不出现在 token scope、每 jti 60/min 限速不动。

### 方案 ①：observe-only 长效 TTL 档（改 TTL 上限，最小改动）

- **做法**：TTL 上限按 scope 分级——`observe` 允许 7d/30d（或 `--ttl 0` = 无 exp 的 observe token）；`navigate`/`data` 维持 24h。落点：`auth_commands.go:45-50` TTL 校验 + `normalizeScopes`；面板 TTLS 档位（`agentaccesssettings.tsx:30-38`）加长效档；`wshcmd-auth.go` help 文案。
- **治什么**：因素 2（TTL 短）。observe 是只读面（`pkg/agentscope/scope.go:71-98` 全是 session/tab/block 读命令），泄露后的爆炸半径＝「读本机会话/块状态」，无写路径。
- **安全边界**：最小权限原则保持方式＝**长效只给最小 scope**，写能力（data）仍 24h 强轮换；observe 长效 token 仍受 60/min 限速 + jti 一键吊销约束。风险：observe 面含会话内容读取，长寿命泄露窗口客观变大——用注册表默认把 30d 档标出来（`wsh auth list` 已可见 TTL）缓解。
- **影响面**：2 个文件的产品代码（服务端校验 + 面板档位）+ 文档；验收可机器判定。
- **风险评级**：低-中。

### 方案 ②：socket 解绑——token 不再嵌死 socket，拨号走动态发现（治 Windows 重启全灭）

- **做法**：wavesrv 启动时把当前 socket 名写到固定发现文件（如 `~/.snorkeling/agent-data/agent-access/current-sock`，0600）；token 的 `Sock` claim 降级为提示性字段（或停写），wsh 在 token 内 Sock 拨号失败时回落读发现文件重拨。验证路径（签名+exp+吊销）完全不变。
- **治什么**：因素 3（Windows 随机端口重启失效）。Unix 上等价于把既有固定路径事实搬到 Windows。
- **安全边界**：发现文件只含「本机回环地址+端口」，本身不含凭据，0600 权限即可；token 仍需 ed25519 签名才被接受，读到 socket ≠ 拿到控制权。最小权限不变化。
- **影响面**：`main-server.go:641` 附近写发现文件；`wshcmd-root.go:setupRpcClientWithRawToken` 拨号回落；`wshadapter`/连接重试面少量；与 wavesrv respawn（11-19-wavesrv-oom-flash-quit / 11-30-wavesrv-respawn-fix 两包）有交集，需协同。
- **风险评级**：低（行为收紧为「失效条件从重启+TTL 变成只有 TTL」）。

### 方案 ③：签发自动化——面板「自动续期」开关 + headless bootstrap（INBOX #14 联动）

- **做法**：Agent Access 面板对指定 name+scope 的 token 加「自动续期」：app 在过期前（如剩余 5min）自动 re-mint 写回同一文件（app 是签发者，不违反 requireInApp）。headless 侧：定时任务/hero 拉起外部 agent 时由 app 预先注入 scoped token（observe+data）到子进程 env 或 `--token-file`，与 #14「定时拉起自动带 scoped token」同解。
- **治什么**：因素 1（人肉回 app）+ 因素 4（外部进程零感知）。
- **安全边界**：自动续期是 **app 替用户做用户已批准过的动作**（scope 不升级、name 不变），审计记录每个新 jti；headless 注入只在拉起时刻给、scope 最小化。风险：若用户开了自动续期后离开，等于一个长效 token——所以必须默认关、面板明示。
- **影响面**：前端面板 + `auth_commands.go` 新增 re-grant 内部路径（仍 requireInApp）+ agentrun/scheduledtask 拉起链路（12-13-f-1213-agentrun-* 系列协同）。
- **风险评级**：中。

### 不推荐的方向（记录否决理由）

- **本机环回免鉴权/全局放宽到 127.0.0.1 任意进程**：任何本地进程（含恶意脚本）即可获得 app 级控制，等于取消外部 agent 的全部安全设计（scope/限速/吊销/审计），直接否决。
- **agent 自助续期**：grant 若对 agent 链路开放即提权（`auth_commands.go:161-166` 注释明示），否决。

### 推荐组合

**方案 ②（必做，治 Windows 重启全灭）＋ 方案 ①（observe-only 长效档，治每日过期）**；方案 ③ 作为 INBOX #14 headless 设计轮的输入，不与本两件混包。理由：② 消除「重启即全灭」这个最伤体感的硬失效；① 用最小权限方式把回 app 频率从「每天」降到「每月」；两者都保持「app 是唯一签发者 + 写能力强轮换」的最小权限结构。改动量合计约 3-4 个文件产品代码，验收全部可机器判定。

---

## 4. 验收标准（命令 → 期望输出）

实现轮按此 prove（当前全部为「未实现」状态，以下为改后期望）：

1. **Windows 重启存活（方案②）**：Windows 上 grant 后重启 app，`wsh --token-file <file> ui active --json` → **仍成功**（改前：连接失败）。
2. **observe 长效（方案①）**：`wsh auth grant --name t --scope observe --ttl 720h --out <f>` → exit 0；`wsh auth list` 显示 30d 过期。`wsh auth grant --name t --scope data --ttl 720h` → **E_USAGE 报错**（写 scope 长效仍被拒）。
3. **吊销即时性不回退**：`wsh auth revoke --name t` 后同一文件 `wsh ... ui active` → E_UNAUTHORIZED（现有行为保持）。
4. **限速不回退**：burst 70 次调用 → 第 61 次起被限（现有 60/min 保持）。
5. **安全底座不回退（回归）**：agent token 链路调 `authenticatetoken grant` 系命令 → 仍 E_FORBIDDEN（requireInApp 生效）。

---

## 5. 给下一棒的线索

1. 方案② 与 wavesrv respawn 双包（`11-19-wavesrv-oom-flash-quit` / `11-30-wavesrv-respawn-fix`，后者本就含「端点/AuthKey/globalWS 重定向」）是同一失效面，实现轮应合拍避免各改一刀。
2. INBOX #28「wsh CLI 重命名 + agent 封装通信工具总设计」明确要合并 #14/#27/#29/#15/#16——本报告应作为该设计轮的现状输入之一。
3. `wsh auth list` 的 CLI 与面板共用 `agentaccess.List()`（`store.go:116`），若加「自动续期」字段，注册表 schema（`tokens.json`）要向后兼容旧条目。
