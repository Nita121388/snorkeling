---
id: N68-1219-datadir-migration
title: "数据目录可迁移：设置 app:datadir + env 注入 + 一键安全迁移（C 盘救急）"
type: feature
priority: P1
status: open
origin: internal
source: "nita 会话任务书 2026-12-19：C 盘被 ai-sessions 3.5GB 吃满，把 robocopy+mklink 手工 hack 变成产品能力"
task: 12-19-datadir-migration
order: 50
touch: [pkg/datamigrate/**, cmd/server/main-server.go, pkg/wconfig/settingsconfig.go, pkg/wconfig/*_test.go, pkg/wavebase/wavebase.go, pkg/wavebase/*_test.go, pkg/agentrun/**, pkg/scheduler/**, pkg/hero/**, pkg/agentdata/patch.go, pkg/agentdata/*_test.go, pkg/agentaccess/store.go, pkg/agentaccess/*_test.go, frontend/types/gotypes.d.ts, emain/emain-datadir*.ts, emain/emain-platform.ts, emain/emain-wavesrv*.ts, emain/emain.ts, emain/emain-ipc.ts, frontend/app/view/waveconfig/**, frontend/i18n/**, emain/preload.ts, frontend/types/custom.d.ts, frontend/preview/mock/preview-electron-api.ts, schema/settings.json, docs/**, README*.md, RELEASES.md, .trellis/tasks/12-19-datadir-migration/**, loop/red/**, loop/items/N68-1219-datadir-migration.md]
rollback: "每批独立 commit 可单独 revert；新包+新函数纯增量，revert 后行为=改动前；数据迁移失败自动回滚删 tmp 零副作用"
budget: {minutes: 180, retries: 2}
releaseCandidate: false
createdAt: "2026-12-19T12:53:56Z"
---

# 数据目录可迁移：设置 app:datadir + env 注入 + 一键安全迁移（C 盘救急）

## 背景

默认数据目录（~/.snorkeling 3.6GB ai-sessions + AppData Data 0.4GB + Electron userData）在 C 盘吃满磁盘。需要产品化的设置项+安全迁移，替代手工 robocopy+mklink /J。设计见 .trellis/tasks/12-19-datadir-migration/{prd,design,implement}.md。批1 env 口+设置项，批2 Go 迁移引擎，批3 主进程编排+UI，批4 文档。全程不碰真实活库，fixture 验证。

## 来源

- internal：nita 会话任务书 2026-12-19：C 盘被 ai-sessions 3.5GB 吃满，把 robocopy+mklink 手工 hack 变成产品能力

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/datamigrate/ -count=1" 2>&1 | grep -c ^ok` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/wavebase/ ./pkg/agentrun/ ./pkg/scheduler/ ./pkg/hero/ -count=1" 2>&1 | grep -c ^ok` → `4`
- [ ] `npx vitest run emain/emain-datadir.test.ts >nul 2>&1 && echo DATADIR_ENV_OK` → `DATADIR_ENV_OK`
- [ ] `npx vitest run frontend/app/view/waveconfig/datadirsettings.test.tsx >nul 2>&1 && echo DATADIR_UI_OK` → `DATADIR_UI_OK`

## 记录

- 2026-12-20 prove 判据修正（L-0012 族）：vitest 两条判据原写 `>/dev/null`，在 Windows cmd.exe 下 `系统找不到指定的路径` 判红；改为 `>nul 2>&1 && echo <MARKER>`，语义不变（退出码为准）。
- 2026-12-20 批 1/2/3 完成与 fixture 端到端演练：Go 7 包 + datamigrate 21 例全绿；vitest emain 面 32 例 + waveconfig 面 93 例全绿；tsc 62=基线；eslint 0；i18n 0/0。真实 wavesrv 一次性工具演练三连：成功（7 会话行数对拍 7=7、filestore 5=5、三根 .old）、损坏库失败回滚（exit 1、verify 阶段报错、源零触碰、tmp 清空）、无 env 裸跑被 overlap/AI-路径防御拒绝（真实 ~/.snorkeling 零触碰——防御实测有效）。

- 2026-12-20 批 3 白名单补签（主 agent 裁决，同 N56/N57 先例）：`emain/preload.ts`、`frontend/types/custom.d.ts`、`frontend/preview/mock/preview-electron-api.ts`（IPC 四处同步既有纪律：handler+preload+typing+mock）、`schema/settings.json`（generateschema 生成物，含 app:datadir）。custom.d.ts 与 schema/settings.json 同时混入前几轮未提交改动（cold-tab-switch 字段 / pendingreview 字段），提交时按 hunk 拆分。
- 2026-12-20 trellis-check 全量核查通过：8 Go 包 ok + 全仓 go test 80 包 ok（唯一 FAIL pkg/agentgate 为既有环境 flaky，单跑 3.8s 过，与本包无关）；vitest 125/125；tsc 62=基线；eslint 0；i18n 0/0。三个非阻塞发现中两件已当场修复：回滚双后端（rollback 先 stop 新 env 后端再重启旧 env 后端，新增回归用例「两次 SIGINT kill」锁住）、datadir.mdx 自检措辞漂移（en+zh 同步修正）。
