# Backend Development Guidelines

> 本项目的后端（Go / `pkg/**`）约定与不变量。

---

## Guidelines Index

| Guide | Description | Status |
|---|---|---|
| [AI Sessions 扫描与加载契约](./aisessions-scan-contract.md) | 全量扫描 single-flight + 时间/内存预算；轮询允许 stale、详情要求 current；进度事件契约 | 有效 |
| [AI Sessions 声明式 Provider 契约](./aisessions-declarative-provider-contract.md) | `agent:sessionproviders` 配置接入新会话源不动代码；只读 + 必须实现 SummaryFileProvider；列缺失字段级降级；来源清单单一真源 GetSourceList；持久化筛选值不因未知名被清空 | 有效 |
| [Agent 会话 resume 契约](./agent-session-resume-contract.md) | 前端 meta ↔ 后端 resume 派生：拆分类「复制 meta」必须剥会话身份；主动打开会话路径不动 | 有效 |
| [VCS 路径编码契约](./vcs-path-encoding-contract.md) | git 路径必须关闭 quotePath + 解析端反转义；SVN 走 XML 天然 UTF-8；前端不做编解码 | 有效 |
| [Agent OS 通知抑制契约](./agent-os-notify-contract.md) | toast 抑制链固定 8 步顺序；默认值在 TS 层不在 Go；合并写入与 unset≠false 语义 | 有效 |
| [AI Prompt 配置契约](./ai-prompt-config-contract.md) | `aiprompts.json` 按功能注册；空=内置默认；只提案不落库；enabled 显式 false 才禁用 | 有效 |
| [Agent Catalog 单一事实来源契约](./agent-catalog-contract.md) | agent/模型目录唯一来源；解析优先级；RPC/CLI/调度器/UI 同源；未知 model 不阻断 | 有效 |
| [Agent 命令探测契约](./agent-command-detection-contract.md) | 本地/远程候选目录单一来源；LookPath→候选目录→登录 shell PATH；GUI 裸 PATH 必命中 | 有效 |
| [AI 会话标题契约](./aisessions-title-contract.md) | titleSource 优先级 user>ai>first_user_message>…；setMetaTx 合并规则；后台自动生成开关/幂等/静默 | 有效 |
| [Agent Control Surface 契约](./agent-control-surface-contract.md) | ACS 分层职责；遍历只允许一份 `ListBlocksScoped`；读取有界+白名单脱敏；前端路由调用必须可注入；`--wait` 判据为「队列排空 + leaforder 含该块」；错误码冻结 | 有效 |
| [Agent 状态时间戳契约](./agentstatus-timestamps-contract.md) | activeSince（state 段）vs phaseSince（阶段段）的粒度与消费方；两戳都不参与 sameStatus/指纹；前端读取优先级 | 有效 |
| [Agent Status Hook 安装契约（Antigravity）](./agentstatus-antigravity-hooks-contract.md) | 写入他人配置文件的结构必须由对方校验器验收；agy hooks.json 混合式结构（工具事件 matcher+hooks、非工具事件裸 handler）；黄金夹具双侧夹住；旧结构判需重装 | 有效 |
| [AI 会话消息时间戳契约](./aisessions-message-timestamps-contract.md) | 一条消息一个条目时间戳；assistant 条目时间戳=生成完成/工具发起时刻；think 只能估算必须标注；批量取数禁用 ReadTurns，需专用纯数字轻量读+段数封顶 | 有效 |
| [Persona 存储契约](./hero-store-contract.md) | 目录名=id 写死；CHARTER+MEMORY 单一真源、agents/AGENTS 是生成物；记忆纯 Markdown 不进 DB；写命令默认 dry-run + 幂等；名册是注入面；scope 门在 A2.5 | 有效 |
| [CommonText 同步实时推送契约](./commontext-sync-realtime-contract.md) | WS 只发 rev 信号不带数据；协议不因新端点 bump；timer 永远在、watcher 只是加速器；`ErrAlreadyRunning` 一律良性；`Realtime` 只在握手成功后置真 | 有效 |
| [Session Watch 订阅契约](./sessionwatch-contract.md) | 唤醒复用 agent send 异步 dispatch；at-least-once+eid；取消/租约/回收一等公民；不持久化；5s debounce 只对 state、紧急沿直发；队列用 mutex slice 不用 channel（锁序 registry→watch）；behavior 白名单与 agentscope 同 commit | 有效 |
| [数据目录 Env 注入契约](./datadir-env-contract.md) | `app:datadir` → 七个 env 键只填空位；`WAVETERM_SNORKELING_HOME` 统一口禁止新硬编码 home；优先级总序 用户 env > E_USER_DATA > legacy waveHome > dataDir > 默认；回滚先停新 env 后端；datamigrate 防御（AI 路径在根外拒迁） | 有效 |

---

## 通用约定（本项目实证）

1. **重活必须有预算。** 遍历用户数据（会话文件、索引、目录扫描）的路径要同时具备
   时间预算与内存预算，并且可被单个 env 开关关闭（便于线上排查）。
2. **并发共享而不是并发重复。** 同一份昂贵结果，多个调用方应 join 同一个 calculation
   （参见 `pkg/aisessions/scancoordinator.go` 的 flight 实现），不要每个 RPC 各跑一遍。
3. **包依赖单向。** `pkg/aisessions` 不 import `wps`；需要向前端推进度时用回调，
   由 `pkg/service/*` 层转事件。
4. **不写用户数据。** 扫描/索引类代码只读 agent 写入的文件（`~/.pi`、`~/.codex`），
   派生数据一律落在 Snorkeling 自己的索引里。
5. **AI 端点密钥的优先级只有一处定义。** 任何要拿 AI 端点密钥的代码（聊天链路、
   设置编辑器的 "Test connection" / "Fetch models" 探测）都必须走
   `aiusechat.ResolveAPIToken(apiToken, secretName)`：显式密钥（mode 的 `ai:apitoken`）
   优先，其次按名字读本机密钥库（`ai:apitokensecretname`）。不要在其它包里重写一遍
   取密钥逻辑——历史上正因为探测按钮与聊天链路各写一份，导致同一份 mode 配置
   “聊天能用、按钮 401”。
   - 探测类请求（GET 之类的无副作用读）**不得**因为没有密钥就提前失败：匿名端点要继续可用；
     但被 401/403 拒了必须说清楚原因（“no API key was sent: secret ... is not in the
     Settings > Secrets store”），不能只回传服务端的裸 401。
   - 会产生副作用的请求（Test connection 会真的跑一次 completion）保留前置拦截，
     但提示要点名是哪个 secret 没找到。
6. **面向用户的平台文案必须由 `runtime.GOOS` 推导，不得硬编码单一平台。**
   典型错误：`pkg/service/aisessionsservice/origins.go` 曾把本机 origin 的 label 写死为
   `"This Mac"`，Windows 用户的下拉里也显示 “This Mac”（2026-11-03 修复）。
   - 正确做法：抽成纯函数 `localOriginLabelFor(goos string) string` 并用表驱动单测覆盖
     `windows` / `darwin` / 其他（`Origins()` 只调 `localOriginLabel()`）。
   - Windows 上本机统一叫 **“This PC”**，与既有 `wshremote.WindowsDrivesDisplayName`
     （`pkg/wshrpc/wshremote/windows_drives.go`）保持一致；不要另造 “My Computer” 之类新词。
   - 前端在数据未就绪时的 fallback 文案也要平台中性（`"this machine"`），
     不要复制后端某个平台的写死值。
7. **整表覆盖的写路径上不许承载同步状态。** 任何「前端把整份数组写回、后端整表 upsert」
   的数据（典型：`commontext:items` → `SaveFromConfigMap` → `saveCommonTextItemsToDB`），
   都**不能**把同步水位、dirty 标记、last-synced 时间戳这类「谁同步过」的字段放在同一行。
   前端手里的数组是同步**之前**读到的快照，一次置顶/改名/记用量就会把水位写回旧值，
   表现成「同步成功后过一会儿又变回待上传」。
   - 正确做法：水位放独立表（如 `db_common_text_sync`），读路径 JOIN 后以**只读投影**字段
     （`syncstate` / `syncedrev`）暴露；写路径的 normalize 函数逐字段重建结构体，天然丢弃投影。
   - 判定经验：**同步判定要比「本地写入的值」而不是「本机当前时钟」**。`syncedupdatedat`
     存的是被确认那一刻条目的 `updatedat` 原值；存 `now()` 会让另一台机器创建的条目
     （时钟可能超前）永远 pending。
   - 增量推送必须配一个「远端被重置」自愈：远端 rev 掉到 0 而本地还记着 syncedrev 时，
     只推 pending 等于永远不推，且**没有任何报错**。开工前先问一句：
     「这套过滤在远端失忆时会发生什么？」

8. **全局 emoji 词表：一个表、一个语义、外部可写。**（2026-12-01, N-1201-emoji-alias-surface）
   `ai_emoji_alias`（char → aliases_json + note + updated_at）是右键「这个 emoji 对我什么意思」
   的**全局个人字典**，所有窗口、`wsh emoji alias *`、`snorkeling_emoji_alias_*` MCP 工具共用；
   **不要**把它挂到 `SessionEmoji*` 家族或会话级 props（那是「会话人设」，语义不同）。
   - 校验只有两套且必须共享黄金向量：Go `NormalizeEmojiAliasList` / `NormalizeEmojiAliasNote`
     与 TS `normalizeAliases` / `normalizeAliasNote`，同一份 `fixtures/emoji-alias-golden.json`
     两边都跑。两侧有意不同的地方（TS 静默截断超限、Go 报错）留在各自单测里，不进黄金向量。
   - 外部写通道（CLI/MCP）**超限必须报错**（>12 条 / 单条 >24 字），不允许静默截断：
     调用方是 agent，不知道写残了等于数据丢了。note >80 字静默截断并回 `truncated=true`。
   - 写是整行覆盖（last write wins），不做 merge；空 aliases + 空 note = 删除。
   - 写操作默认 dry-run，`--yes`/`confirm` 才落库（与 `wsh session emoji set` 同惯例）。
   - 前端不再以 localStorage 为源：见 frontend `state-management.md` 的「后端为唯一真源」四条。
