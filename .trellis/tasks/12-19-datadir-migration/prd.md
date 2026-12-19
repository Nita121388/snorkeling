> **Confirmed: 2026-12-19 @nita**

# 数据目录可迁移：设置 dataDir + env 注入 + 一键安全迁移

## Goal

把「数据目录迁移」从手工 robocopy + mklink /J 变成产品能力：设置页新增数据位置管理（显示当前目录与占用），新设置 `app:datadir`（重启生效，主进程注入 env 并重定向 Electron userData），内置一键安全迁移（预检 / VACUUM INTO 快照 / 校验 / 原子切换 / 失败自动回滚）。不设 dataDir 时行为与现状逐字节一致。验收判据见「## Acceptance Criteria」。

## 背景

`C:\Users\chemclin\.snorkeling\ai-sessions\index-v2.sqlite`（3.47 GB 且持续增长）把 C 盘吃满
（120 GB 剩 ~9 GB）。目前用户想迁移只能手工 robocopy + `mklink /J`（junction）——这是维护 hack，
不是产品能力。需要在 `E:\code\snorkeling` 仓库实现「设置里改数据目录 + 一键安全迁移」，
用户不需要知道 junction / 环境变量。

### 已核实的事实（起点，不重复探索）

1. 库路径解析已有 env 覆盖口（`pkg/aisessions/paths.go`）：
   - `DefaultIndexPath()` → `WAVETERM_AI_SESSIONS_INDEX`，否则 `~/.snorkeling/ai-sessions/index.json`
   - `DefaultSQLiteIndexPath()` → `WAVETERM_AI_SESSIONS_SQLITE_INDEX`，否则 `Dir(DefaultIndexPath())/index-v2.sqlite`
   - `DefaultMetaPath()` → `WAVETERM_AI_SESSIONS_META`
   - `DefaultDeletedDir()` → `WAVETERM_AI_SESSIONS_DELETED_DIR`
2. `emain/*.ts` 没有任何 `WAVETERM_AI_SESSIONS` 引用——Electron 侧没把设置注入 Go 子进程 env。
3. Electron userData / wavesrv 数据目录在另一处：`C:\Users\chemclin\AppData\Local\snorkeling\`
   （`Data/db/filestore.db` 0.16 GB + 缓存），目前只能靠 `WAVETERM_DATA_HOME` /
   `WAVETERM_ELECTRON_USER_DATA_HOME` env 配置（`emain/emain-platform.ts` 已支持，但无设置面）。
4. 真实规模：`.snorkeling` 3.5 GB；`AppData\Local\snorkeling` 0.38 GB；C 盘 ~9/120 GB。
5. wavesrv 启动时 Electron 主进程已统一构造 env（`emain/emain-wavesrv.ts` `launchWaveSrv` 的
   `envCopy = { ...process.env }`）——注入点现成。
6. SQLite 在线快照方式 `VACUUM INTO` 在仓库已有多处先例（`pkg/aisessions/sqlite_index.go`
   `backupSQLiteBeforeMigration`、`pkg/agentdata/patch.go`）。
7. 设置持久化在 `~/.config/snorkeling/settings.json`（Go 侧 `pkg/wconfig/settingsconfig.go`
   `SettingsType`，前端 `frontend/app/view/waveconfig/` 各分区组件）。
8. `~/.snorkeling` 本机实测内容（2026-12-19 只读盘点）：`ai-sessions` 3.6G、`agent-runs`
   2.7M（`pkg/agentrun/types.go:194` 硬编码无 env）、`scheduledtask-runs` 46K
   （`pkg/scheduler/runner.go:445` 硬编码无 env）、`heroes` 1K（有 `HERO_ROOT` env）、
   `db` 124K / `agent-data` 4K（历史残留，生产路径走 `DataHome_VarCache`→AppData）、
   `personas` 0（无 Go 写入方）。真实数据 home 是 `AppData\Local\snorkeling\Data`
   （`db` 179M + logs 88M + pslog 52M + vendors…，`~/.snorkeling/wave.lock` 不存在，
   legacy waveHome 未激活）。

## Requirements

### R1 设置项与持久化
- 新设置 `app:datadir`（字符串，可选，空/缺省 = 默认位置，行为完全不变）
- 存 Electron/Go 共用的 settings.json，重启生效
- 设置页新增「数据位置」分区：显示当前数据目录（默认/自定义）、各数据文件占用、迁移入口

### R2 路径注入
- 启动 wavesrv 前，主进程按 `app:datadir` 注入：
  - 四个 AI Sessions env：`WAVETERM_AI_SESSIONS_INDEX`、
    `WAVETERM_AI_SESSIONS_SQLITE_INDEX`、`WAVETERM_AI_SESSIONS_META`、
    `WAVETERM_AI_SESSIONS_DELETED_DIR`（注意 `DefaultSQLiteIndexPath` 从
    `DefaultIndexPath()` 推目录，四个都要显式给）
  - `WAVETERM_DATA_HOME`（wavesrv 数据，含 `Data/db/filestore.db`）
  - **新增统一 env 口 `WAVETERM_SNORKELING_HOME`**（默认 `~/.snorkeling`）：
    `pkg/agentrun` 的 agent-runs、`pkg/scheduler` 的 scheduledtask-runs 目前硬编码
    home 路径没有 env 口（本机实测 ~/.snorkeling 下分别 2.7M / 46K 且活跃增长），
    迁移后不补口会继续写 C 盘；改为从该 env 派生（hero 的 `HERO_ROOT` 与
    agentdata/agentaccess 的 home 回落同批接入）
- Electron userData（`app.setPath('userData', ...)`，须在 `app.whenReady()` 之前）
  一并指向 `dataDir` 下的子目录
- 未设 `app:datadir` 时行为与现状逐字节一致；用户显式设置的 env 仍优先（注入只填空位，
  绝不覆盖已存在值）
- dataDir 布局（`~/.snorkeling` 整体平移，不做子目录挑选）：
  - `<dataDir>/ai-sessions/`、`<dataDir>/agent-runs/`、`<dataDir>/scheduledtask-runs/`、
    `<dataDir>/heroes/` 等（= 原 `~/.snorkeling` 全部内容，含惰性残留 db/、agent-data/、
    personas/，一并不挑不删）
  - `<dataDir>/data/`（wavesrv 数据）
  - `<dataDir>/electron/`（userData）

### R3 迁移流程（安全、可回滚、零数据丢失）
1. 预检：目标可写、空间够、非同一路径、不互为父子
2. 暂停写入：停会写库的后端/子进程，确认无进程持有 db 句柄
3. sqlite 用 `VACUUM INTO` 做一致快照，其余文件复制（filestore.db、meta、index、deleted）
4. 校验：文件数 + 字节比对；`PRAGMA integrity_check`；关键表行数前后一致
5. 原子切换：写新设置 → 用新 env 重启子进程
6. 自检：能打开新库、会话条数一致、新建写入落新位置
7. 旧目录改名 `<原路径>.old` 留一轮；任何一步失败自动回滚，不留半迁移状态
- 迁移期间 UI 显示进度且明示不可用；失败给原因不静默吞错；大库不阻塞主线程

### R4 兼容与边界
- 默认路径行为零变化；已存在的 env 环境变量仍优先
- 迁移后老目录（.old）不再读写
- 跨平台路径处理沿用 `paths.go` 口径
- 文档明说：改了 dataDir 后，直接读 `~/.snorkeling` 的外部工具（如 journal skill）需同步调整

### R5 测试
- Go 单测：路径解析（env/默认/优先级）；迁移核心用临时 fixture 库
- 覆盖失败路径：目标不可写、空间不足、中断、integrity_check 失败、回滚成功
- Electron 侧：设置→env 注入单测
- 现有测试全过

### R6 文档
- README/docs 新增「数据目录 / 迁移」一节：改法、迁移做了什么、回滚、env 手动指定
- CHANGELOG/RELEASES 按仓库格式记一笔

## 硬约束

- **不动本机真实活库** `C:\Users\chemclin\.snorkeling` / `AppData\Local\snorkeling`：全部用
  临时 fixture 验证；真要实测迁移先问用户
- 不改数据库 schema、不动云同步协议、不引入不必要的新依赖
- 迁移实现不得用 junction/symlink（那正是要替代的 hack）
- 白名单外不写（loop 门链纪律）

## Acceptance Criteria

- [ ] 设置页能看当前数据目录与占用；不设 dataDir 时行为同改动前（无任何 env 注入）
- [ ] 设置 dataDir 重启后，四个 AI_SESSIONS env 全指向新目录；userData（filestore.db）也在新目录
- [ ] 用户显式设置的 env 优先于 dataDir 注入（单测覆盖）
- [ ] 点迁移能把 GB 级库安全搬走（fixture 实测），会话数前后一致，新写入落新位置，无需手工 junction
- [ ] 迁移任意一步失败可自动回滚，原库正常打开（fixture 实测：目标不可写/integrity 失败/中断）
- [ ] 旧目录改名 .old 留存且迁移后不再读写
- [ ] Go + TS 测试通过；文档含回滚与外部工具注意事项
