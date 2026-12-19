# 执行计划：数据目录可迁移

前置：本计划开工前需过 loop G1 需求门（nita 对 scope/白名单/判据签核）。
判据原则：每步先写「命令 → 期望输出」，红证先行（G2 器具门）。

## 批次划分（4 批，每批独立可验收）

### 批 0：loop 工作项 + 判据定稿
- [ ] `loop/` 建工作项（含白名单、判据、red-proof 计划），过 G1（nita 签）
- 判据形态：
  - `go test ./pkg/datamigrate/ -count=1` → ok（改前包不存在/红）
  - `npx vitest run emain/emain-datadir.test.ts` → 新契约全绿（改前红）
  - fixture 迁移演练脚本 → 会话数前后一致（改前命令不存在）

### 批 1：设置项 + 启动注入（Go 字段 + env 口 + TS 纯函数 + 单测）
- [ ] `pkg/wconfig/settingsconfig.go` 加 `AppDataDir`（`app:datadir`）+
      既有 settings 测试文件补断言
- [ ] `gotypes.d.ts` 生成器重出（仅 +1 字段，diff 核对）
- [ ] `pkg/wavebase` 新增 `SnorkelingHome()`（`WAVETERM_SNORKELING_HOME`，缺省
      `~/.snorkeling`）；接线 4 处硬编码：`agentrun/types.go`、`scheduler/runner.go`、
      `hero/hero.go`（保留 `HERO_ROOT` 优先）、`agentdata/patch.go` + `agentaccess/store.go`
      回落分支；每处配 env/默认 单测（paths.go 同口径）
- [ ] `emain/emain-datadir.ts`：`resolveDataDirLaunch()` 纯函数（§3 全部优先级规则，
      含 `WAVETERM_SNORKELING_HOME` / `HERO_ROOT` / `WAVETERM_DATA_HOME` 共 7 键）
- [ ] `emain/emain-platform.ts` boot 期接线（userData setPath + env 填空）
- [ ] 单测（vitest，参考既有 emain-*.test.ts 形态）：
      - 未设 → env 零新增、userData 不动
      - 设 → 七个注入键全对、userData 指向 `<dataDir>/electron`
      - 用户 env 已设 → 不覆盖
      - `WAVETERM_ELECTRON_USER_DATA_HOME` > dataDir
- 红证：契约先写先跑（改前 fail），落 `loop/red/`
- 验证：`powershell ". .\scripts\use-local-env.ps1 -Quiet; go vet ./pkg/wconfig/ ./pkg/agentrun/ ./pkg/scheduler/ ./pkg/hero/ ./pkg/agentdata/ ./pkg/agentaccess/ ./pkg/wavebase/`"
  + `go test ./pkg/agentrun/ ./pkg/scheduler/ ./pkg/hero/ ./pkg/agentdata/ ./pkg/agentaccess/ ./pkg/wavebase/`
  + vitest + `tsc`（基线 62）

### 批 2：Go 迁移引擎（pkg/datamigrate + 一次性 CLI）
- [ ] `pkg/datamigrate/`：source roots 解析、precheck、plan 清单
- [ ] VACUUM INTO 快照 + 流式复制 + 进度回调
- [ ] verify（integrity_check / 行数对拍 / 文件对拍）
- [ ] commit（tmp→原子改名、源根→.old）与失败清理（幂等重跑）
- [ ] `cmd/server/main-server.go` argv 分流（--migratedatadir，JSON lines）
- [ ] Go 单测（fixture 库，临时目录）：
      - 成功路径：两库 + 杂文件，行数一致，.old 存在
      - §7 失败矩阵全量（不可写/空间/同路径/父子/integrity/中断重跑）
- 验证：`go test ./pkg/datamigrate/ -count=1` → ok；`go vet` 0 行；
  `go build ./cmd/server/` 通过；全仓 `go test ./...` 既有全绿不回归
- 红证：批 0 判据脚本改前红证归档

### 批 3：主进程编排 + UI
- [ ] `emain/emain-datadir.ts` 编排态机（§6 全流程 + migration 模式抑制 respawn）
- [ ] `emain/emain-wavesrv.ts`：migration 模式（停机不触发 respawn 限流弹窗）
- [ ] `emain/emain-ipc.ts`：`datadir:begin/progress/cancel` handler
- [ ] `frontend/app/view/waveconfig/datadirsettings.tsx` + 测试（jsdom，分区组件
      + 向导状态机，参考 syncsettings 先例）
- [ ] waveconfig.tsx 注册分区；i18n en/zh 双语键
- [ ] fixture 端到端演练（临时 HOME 指向 fixture，假库 ~百 MB 量级）：
      设置 → 迁移 → 自检 → 回滚各跑一遍
- 验证：vitest（waveconfig 面 + emain 面）全绿；eslint 0；tsc = 基线；
  `i18n:check` allowlist 外 0 + parity 0
- 红证：UI 契约改前红证归档

### 批 4：文档 + 收尾
- [ ] `docs/`（或 README 各语言）「数据目录 / 迁移」一节：改法、迁移内部流程、
      回滚、env 手动指定、外部工具（journal skill 等）注意事项
- [ ] `RELEASES.md` / CHANGELOG 按仓库格式记一笔
- [ ] loop prove 全判据绿；台账落账；G7 人验收留给 nita
- [ ] 真机实测（含真实 3.5GB 库）：**单独问 nita 确认后再做**，不在本包默认范围

## 回滚点

- 每批独立 commit；批 1/2 纯增量（新包 + 新函数接线），revert 单批不影响其他批
- 批 3 出问题 revert 后 = 无 UI 的「可编程迁移能力」（env 手动可用，行为同现状）

## 验证命令汇总

```bash
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test ./pkg/datamigrate/ ./pkg/wconfig/ -count=1; go vet ./pkg/datamigrate/ ./cmd/server/"
node scripts/run-task.mjs test:coverage  # 或仓库前端测试任务（vitest）
npm run i18n:check
```

## 约束提醒（执行时逐条对）

- 全程不动 `C:\Users\chemclin\.snorkeling` / `AppData\Local\snorkeling`；
  所有演练走临时 HOME fixture（env 重定向，同 N47 测试隔离先例）
- 真机迁移实测先问 nita
- 子 agent 不写台账不提交；主 agent 唯一写者
