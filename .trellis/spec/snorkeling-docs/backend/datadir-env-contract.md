---
description: 数据目录 env 注入契约——app:datadir → 七个 env 键 + userData 的优先级总序、只填空位规则、迁移回滚的进程纪律
paths:
  - pkg/wavebase/**
  - pkg/aisessions/paths.go
  - pkg/agentrun/**
  - pkg/scheduler/**
  - pkg/hero/**
  - pkg/datamigrate/**
  - emain/emain-datadir*.ts
  - emain/emain-platform.ts
  - emain/emain-wavesrv.ts
  - frontend/app/view/waveconfig/datadirsettings.tsx
---

# 数据目录 Env 注入契约（app:datadir）

## 七个注入键与单一真源

设置 `app:datadir`（`SettingsType.AppDataDir`）非空时，Electron 主进程在
`emain/emain-platform.ts` 模块加载期（`whenReady` 之前、`launchWaveSrv` 之前）
解析出七个 env 键 + userData 路径，**只填空位**（已存在的 env 一律不覆盖）：

| env 键 | 值 | 消费方 |
| --- | --- | --- |
| `WAVETERM_AI_SESSIONS_INDEX` | `<dataDir>/ai-sessions/index.json` | `pkg/aisessions/paths.go` |
| `WAVETERM_AI_SESSIONS_SQLITE_INDEX` | `<dataDir>/ai-sessions/index-v2.sqlite` | 同上 |
| `WAVETERM_AI_SESSIONS_META` | `<dataDir>/ai-sessions/meta.json` | 同上 |
| `WAVETERM_AI_SESSIONS_DELETED_DIR` | `<dataDir>/ai-sessions/deleted` | 同上 |
| `WAVETERM_SNORKELING_HOME` | `<dataDir>` | `wavebase.SnorkelingHome()` |
| `HERO_ROOT` | `<dataDir>/heroes` | `pkg/hero`（HERO_ROOT 本就优先） |
| `WAVETERM_DATA_HOME` | `<dataDir>/data` | `wavebase` / wavesrv 数据根 |

键名字符串的唯一真源是 `emain/emain-datadir.ts` 的常量组；新增消费者从那里
import，不要手写字符串（跨层拼写漂移 = 数据面分叉）。

## 硬规则（违反即数据分叉/丢失）

1. **`WAVETERM_SNORKELING_HOME` 是统一口**：任何「`~/.snorkeling` 下子目录」的
   新写入方必须走 `wavebase.SnorkelingHome()` 派生，禁止再写
   `Join(home, ".snorkeling", ...)` 硬编码（本机实测 agent-runs、
   scheduledtask-runs 曾因此迁移后仍写 C 盘）。
2. **`DefaultSQLiteIndexPath` 从 `DefaultIndexPath()` 推目录**：Electron 注入
   时四个 AI_SESSIONS 键必须全部显式给，不留隐式推导。
3. **优先级总序（每键独立）**：用户 env > `WAVETERM_ELECTRON_USER_DATA_HOME`
   （仅 userData）> legacy waveHome（仅 data home）> `app:datadir` > 系统默认。
   `launchWaveSrv` 不得用计算值覆盖 `process.env` 里已存在的
   `WAVETERM_DATA_HOME`（legacy waveHome 曾静默压掉注入值）。
4. **未设 `app:datadir` = 零注入**：`process.env` 不新增任何键，userData 不动
   ——默认行为必须逐字节等于改动前（单测锁住）。
5. **迁移回滚的进程纪律**：自检失败回滚时，必须先停掉用新 env 拉起的
   wavesrv 再用旧 env 重启，否则留下孤儿后端继续写新目录（回归用例：
   「两次 SIGINT kill」）。
6. **迁移引擎防御**（`pkg/datamigrate`）：AI_SESSIONS 有效路径在 home 根外
   且真实存在 → 拒绝迁移（否则整根搬运丢数据）；home/data 根重叠 → 拒绝。
   均为 fixture 实测过的行为。

## 外部性

设了 dataDir 后，直接读 `~/.snorkeling` 的外部工具（journal skill 等）会读到
旧位置（`.old` 或空）——文档已声明，不做兼容层；终端块里手跑的 `wsh` 因继承
注入 env 与 GUI 同源，不受影响。
