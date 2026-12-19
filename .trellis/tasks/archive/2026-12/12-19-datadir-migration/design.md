# 技术设计：数据目录可迁移

## 0. 总体架构

三层改动，各层职责单一：

```
┌─ 设置 UI（renderer, waveconfig 新分区）─ 显示/选择/触发迁移，进度 overlay
├─ Electron 主进程（emain/emain-datadir.ts 新模块）
│    · 启动注入：settings.json → env / userData（boot 期）
│    · 迁移编排：停 wavesrv → 跑一次性迁移工具 → 写设置 → 新 env 重启 → 自检/回滚
└─ Go 迁移引擎（pkg/datamigrate 新包 + cmd/server 一次性模式）
     · 预检 / VACUUM INTO 快照 / 复制 / 校验 / 改名 .old / 清理半成品
```

**核心原则**：路径解析逻辑不复制。Go 侧四个 `WAVETERM_AI_SESSIONS_*` env 口
（`pkg/aisessions/paths.go`）与 `WAVETERM_DATA_HOME`（`pkg/wavebase`）已存在且不动；
Electron 只负责「把设置变成 env」，迁移工具自己解析「当前生效的源路径」。

## 1. 设置项

- 键：`app:datadir`，string，`omitempty`。Go 宿主：`pkg/wconfig/settingsconfig.go`
  `SettingsType`（`AppDataDir string \`json:"app:datadir,omitempty"\``），同步
  `gotypes.d.ts` 生成器重出。
- 存储：现有 settings.json（config 目录不动，`~/.config/snorkeling/`）。
- 语义：空 = 默认位置（现状逐字节一致，零注入）；非空 = dataDir 根。
- 重启生效（userData 必须在 `whenReady` 前定向；env 注入在 boot 期）。

## 2. 目录布局（dataDir 非空时）

`~/.snorkeling` **整体平移**（不做子目录挑选，惰性残留一并带走）：

```
<dataDir>/
  ai-sessions/     ← WAVETERM_AI_SESSIONS_INDEX/_SQLITE_INDEX/_META/_DELETED_DIR
                     （index.json、index-v2.sqlite、meta.json、deleted/）
  agent-runs/       ← WAVETERM_SNORKELING_HOME/agent-runs（新 env 口）
  scheduledtask-runs/ ← 同上
  heroes/           ← HERO_ROOT（既有 env）
  db/ agent-data/ personas/ …  ← 其余 ~/.snorkeling 内容原样随迁
  data/             ← WAVETERM_DATA_HOME（db/filestore.db、*-vendors/、缓存、wave.sock…）
  electron/         ← Electron userData（app.setPath）
```

注意：`DefaultSQLiteIndexPath` 从 `DefaultIndexPath()` 推目录，四个 env 全部显式注入，
不留隐式推导。

## 3. 启动注入（Electron 主进程）

位置：`emain/emain-platform.ts` 模块加载早期（现有
`WAVETERM_ELECTRON_USER_DATA_HOME` 处理的旁边），此时 `app.whenReady()` 未发生，
`launchWaveSrv`（`emain-wavesrv.ts`，`envCopy = {...process.env}`）尚未执行。

实现：`resolveDataDirLaunch(launchSettings, process.env)`（纯函数，可单测）：
1. 读 `getLaunchSettings()`（已存在，直接读 settings.json，不依赖 wavesrv）；
2. `app:datadir` 为空 → 返回 null，什么都不做（默认路径行为零变化）；
3. 非空 → 依次「仅当未设置时」写入 `process.env`：
   - `WAVETERM_AI_SESSIONS_INDEX` = `<dataDir>/ai-sessions/index.json`
   - `WAVETERM_AI_SESSIONS_SQLITE_INDEX` = `<dataDir>/ai-sessions/index-v2.sqlite`
   - `WAVETERM_AI_SESSIONS_META` = `<dataDir>/ai-sessions/meta.json`
   - `WAVETERM_AI_SESSIONS_DELETED_DIR` = `<dataDir>/ai-sessions/deleted`
   - `WAVETERM_SNORKELING_HOME` = `<dataDir>`（agent-runs / scheduledtask-runs 派生）
   - `HERO_ROOT` = `<dataDir>/heroes`
   - `WAVETERM_DATA_HOME` = `<dataDir>/data`
   （**用户显式设置的 env 一律优先**——注入只填空位，绝不覆盖）
4. `app.setPath("userData", <dataDir>/electron)`，同样优先级低于
   `WAVETERM_ELECTRON_USER_DATA_HOME`；目标目录不存在则递归创建。

副作用收益：wavesrv、以及终端块里用户手跑的 `wsh` CLI 都继承这些 env → 迁移后
CLI 与 GUI 看到同一份数据（改前 CLI 读旧默认路径，会与 GUI 分叉）。

优先级总序（每项独立）：**用户 env > `WAVETERM_ELECTRON_USER_DATA_HOME`（仅 userData）>
legacy waveHome（仅 data home）> app:datadir > 系统默认**。
`app:datadir` 是显式用户选择，胜过 legacy `~/.snorkeling` waveHome 检测。

## 4. 设置 UI

`frontend/app/view/waveconfig/` 新增 `datadirsettings.tsx`（+ `.test.ts`）：

- 显示三行：AI Sessions 目录 / 应用数据目录 / Electron userData，各自当前值（默认
  或自定义）+ 占用大小（du，经 main 进程 IPC 取，不阻塞渲染）；
- 「更改数据位置」按钮 → 系统目录选择框（main 进程 `dialog.showOpenDialog`）→
  设置 `app:datadir`（走现有 SettingCommand 保存）→ 提示「重启后生效」；
- 「迁移数据到新位置」向导：选目标 → 预检结果展示（空间/大小/警告）→ 确认 →
  进度 overlay（全屏，明示「迁移期间应用不可用」）→ 结果（成功/失败原因）。
- i18n：en/zh 双语（`element`/`common` 命名空间按现有分区先例）。

分区组件的启用/注册挂在 `waveconfig.tsx` 现有分区列表。

## 5. 迁移引擎（Go，pkg/datamigrate）

纯库 + 一次性 CLI 模式，全部可用临时 fixture 测试。

### 5.1 CLI 入口

`cmd/server/main-server.go` 顶部：`os.Args` 检测 `--migratedatadir <target>` →
一次性模式：跑迁移、stdout 输出 JSON lines 进度事件、退出（0 成功 / 1 失败），
不起 HTTP/RPC 服务。main 调用时**原样传入当前 process.env**，工具按当前 env 解析
「当前生效的源路径」——与运行中 server 完全同源，无路径逻辑分叉。

### 5.2 源根解析

三个逻辑根（按当前 env/默认逻辑解析，处理嵌套去重）：
1. snorkeling home 根 = `~/.snorkeling`（**整体**：ai-sessions、agent-runs、
   scheduledtask-runs、heroes 及惰性残留全在里面；不挑子目录）
2. wavesrv 数据根 = `GetWaveDataDir()`（AppData\Local\snorkeling\Data）
3. Electron userData 根 = 由 main 经 flag 显式传入（`--electron-userdata <path>`；
   Go 不复刻 Electron 路径逻辑）

Go 侧新 env 口（批 1 同步落地，白名单见 §10）：
- `pkg/wavebase`（或 `pkg/aisessions/paths.go` 同层）新增 `SnorkelingHome()`：
  读 `WAVETERM_SNORKELING_HOME`，缺省 `~/.snorkeling`
- `pkg/agentrun/types.go:194` `defaultLogDir` → `Join(SnorkelingHome(), "agent-runs")`
- `pkg/scheduler/runner.go:445` → `Join(SnorkelingHome(), "scheduledtask-runs")`
- `pkg/hero` 默认根 → `Join(SnorkelingHome(), "heroes")`（保留 `HERO_ROOT` 优先）
- `pkg/agentdata` / `pkg/agentaccess` 的 home 回落分支同批改从 `SnorkelingHome()` 派生
  （生产路径走 `DataHome_VarCache`，不受影响；回落分支仅为 env 缺失时的兼容路径）

### 5.3 流程（可回滚点标注）

```
precheck:
  目标可写（建目录+写探针文件+删）/ 非同一路径 / 不互为父子（大小写不敏感）
  / 目标为空目录或不存在 / 磁盘剩余空间 > 源总大小 × 1.1
  （失败 → exit 1，零副作用）
migrate（源不动，目标先写 `<target>/.migrating-tmp`，全部成功才原子改名到位）:
  对每个 sqlite db（index-v2.sqlite、filestore.db）:
      VACUUM INTO → tmp 下同名文件（在线一致快照，仓库既有先例）
  其余文件按清单流式复制（deleted/、meta.json、index.json、vendors、缓存…）
  进度事件：{phase, file, bytesDone, bytesTotal}
verify:
  目标每个 sqlite: PRAGMA integrity_check == ok
  关键表行数对拍：ai_sessions / filestore 主表（源 vs 目标）
  文件数 + 字节数对拍（清单内逐项）
  （任何失败 → 删除 .migrating-tmp → exit 1 → 源完好，等价于零副作用）
commit:
  tmp 改名到位（同卷内 rename 原子）
  源根逐个改名 `<root>.old`（ai-sessions.old / data 根 .old / electron 根 best-effort：
  Windows 下运行中的 Electron 仍持有 userData 句柄，改名失败仅告警不回滚——
  userData 以缓存为主，真状态 tab-collapse.json 已复制）
  输出最终 JSON：{sessionCount, fileCount, totalBytes, renamedOld: [...]}
exit 0
```

**回滚语义**：commit 之前任何失败 = 删 tmp、源零触碰、exit 1。commit 之后失败
（改名阶段）= 已改名成功的保留 `.old`，失败的根留在原地——两者数据都在，工具输出
每个根的最终态，由 main 判定后处理（见 §6）。

### 5.4 中断处理

工具自身处理 SIGINT/SIGTERM/ctx 取消：任何阶段中断 → 走与失败相同的清理路径
（删 tmp）。幂等重跑：目标存在 `.migrating-tmp` 即清掉重来。

## 6. 迁移编排（Electron 主进程，emain/emain-datadir.ts）

```
renderer 「迁移」 → main.ipc 'datadir:begin' {target}
  1. main 设 migration 模式（抑制 wavesrv respawn 限流逻辑误触发）
  2. 通知 renderer 进入 overlay（ipc 事件流 'datadir:progress'）
  3. wavesrv 优雅停机：proc.kill("SIGINT")（现有 before-quit 同款信号）+ 等 exit
     （超时则 SIGKILL；失败 → 取消迁移、恢复、报错）
  4. spawn 一次性 wavesrv: --migratedatadir <target> --electron-userdata <path>
     env = process.env；流式读 stdout JSON lines → 转发 renderer
  5. 成功：
     a. 原子写 settings.json 的 app:datadir（temp+rename；server 已停无竞争）
     b. 设置 process.env 新值（§3 同逻辑）
     c. launchWaveSrv()（复用现有启动；respawn hook 语义不变）
     d. 自检：RPC ping + 会话条数与迁移输出对拍 + 试写一个探针会话文件删掉
     e. 自检绿 → 提示「数据已迁移，建议重启应用完成收尾」；electron userData
        换位需应用重启（app.relaunch 可选提示）
     f. 自检红 → 回滚：settings.json 还原 / env 还原 / .old 改回原名 /
        重启 wavesrv → overlay 显示失败详情
  6. 失败：清目标残留（工具已自清）→ 解除 migration 模式 → 旧 env 重启 wavesrv
     → overlay 显示失败原因（预检失败则根本不停 wavesrv，直接提示）
```

renderer overlay 是主进程驱动的 IPC 事件流；wavesrv 已停，RPC 不可用，因此不经
wshclientapi，走 `initIpcHandlers` 新增 handler（preload 已有 ipc 面）。

## 7. 失败路径矩阵（测试覆盖）

| 场景 | 阶段 | 预期 |
| --- | --- | --- |
| 目标不可写 | precheck | exit 1，零副作用 |
| 空间不足 | precheck | exit 1，零副作用 |
| 目标=源 / 互为父子 | precheck | exit 1 |
| 目标非空 | precheck | exit 1 |
| db 损坏（integrity_check 失败）| verify | 删 tmp，源完好 |
| 复制中断（kill 工具）| migrate | tmp 残留，重跑清理，源完好 |
| 已设用户 env + 设 dataDir | boot | env 保持用户值，其余注入 |
| dataDir 未设 | boot | process.env 不新增任何键 |
| 自检红（新库打不开）| 编排 | §6.5f 全量回滚，原库可打开 |

## 8. 不做 / 边界

- 不动数据库 schema；不动云同步协议；不用 junction/symlink。
- config 目录（settings.json 所在）不迁移——它小且是「设置」本体。
- `~/.snorkeling` 里 ai-sessions 之外的残留（wave.lock 等）不迁移、不删除。
- 外部工具（journal skill 等直读 `~/.snorkeling`）：文档声明，不做兼容层。
- 远端 wsh / remote 场景不在本期（remote 有自己的 `.snorkeling` home，语义不同）。

## 9. 风险与对策

| 风险 | 对策 |
| --- | --- |
| `~/.snorkeling` legacy waveHome 与 dataDir 优先级打架 | §3 总序显式定义 + 单测 |
| Windows 句柄导致源目录改名失败 | electron 根 best-effort；ai-sessions/data 根在 wavesrv 停机后无持有者，失败即回滚 |
| settings.json 手写（server 停机时）与 wconfig watch 冲突 | server 已停无并发写；temp+rename 原子 |
| 3.5GB 复制期间用户断电 | tmp 未 commit = 重跑幂等；commit 后断电 = 新旧两份都在，boot 用新（settings 已写）——`.old` 兜底 |
| respawn 限流误判（停机被当崩溃） | migration 模式显式抑制 handleSrvExit 的 respawn 分支 |

## 10. 白名单（loop 门链，需 nita 签）

- Go：`pkg/datamigrate/**`、`cmd/server/main-server.go`（仅 argv 分流）、
  `pkg/wconfig/settingsconfig.go`（仅新增字段）、`gotypes.d.ts` 生成器产物、
  **env 口接线**：`pkg/wavebase/wavebase.go`（`SnorkelingHome()`）、
  `pkg/agentrun/types.go`、`pkg/scheduler/runner.go`、`pkg/hero/hero.go`、
  `pkg/agentdata/patch.go` / `pkg/agentaccess/store.go`（仅回落分支）、
  对应 `*_test.go`
- TS 主进程：`emain/emain-datadir.ts`（新）、`emain/emain-platform.ts`、
  `emain/emain-wavesrv.ts`（migration 模式）、`emain/emain.ts`（接线）、
  `emain/emain-ipc.ts`（新 handler）
- 前端：`frontend/app/view/waveconfig/datadirsettings.tsx`（新）+ `waveconfig.tsx`
  + i18n `frontend/i18n/**/element.json`（或对应命名空间）
- 文档：`docs/`、`README*.md`、`RELEASES.md`
