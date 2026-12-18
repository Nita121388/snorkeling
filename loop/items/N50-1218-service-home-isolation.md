---
id: N50-1218-service-home-isolation
title: "service 包 provider 根 HOME 级隔离：DefaultProviders 不再注册/扫描开发机真实 agent 数据（codex 152MB/opencode 711MB/pi 2.6GB），套件 82.5s→14.8s"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "第 51 轮 relay：第 47 轮线索 2（残余暴露面）兑现，第 50 轮 fixture 级修法推广到整包"
task: .trellis/tasks/12-18-service-home-isolation
order: 100
touch: [pkg/service/aisessionsservice/main_test.go]
rollback: "git checkout main_test.go 即回滚；纯测试隔离零产品代码"
budget: {minutes: 60, retries: 2}
releaseCandidate: false
createdAt: "2026-12-18T04:38:46Z"
---

# service 包 provider 根 HOME 级隔离：DefaultProviders 不再注册/扫描开发机真实 agent 数据（codex 152MB/opencode 711MB/pi 2.6GB），套件 82.5s→14.8s

## 背景

第 47 轮线索 2 兑现（第 50 轮 fixture 级修法推广到整包）。provider 普查（DefaultProviders 注册链）：codex（CODEX_HOME，本机 180 文件 152MB）、claude（CLAUDE_CONFIG_DIR 只增不减恒追加 ~/.claude/projects，77 文件）、opencode（OPENCODE_DB stat 门控，711MB db）、pi（PI_CODING_AGENT_SESSION_DIR，3354 文件 2.6GB）、antigravity（无 env 纯 HOME 派生）、用户声明式（settings.json wconfig home 派生链）。凡走 newLocalManager() 的 List/refresh 用例都会全量扫描真实目录（7 个测试文件完全不设 HOME）。

## 来源

- self：第 51 轮 relay：第 47 轮线索 2（残余暴露面）兑现，第 50 轮 fixture 级修法推广到整包

## 验收判据

- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/service/aisessionsservice/ -count=1" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go test ./pkg/service/aisessionsservice/ -count=2" 2>&1 | grep -c "^ok"` → `1`
- [ ] `powershell -NoProfile -ExecutionPolicy Bypass -Command ". ./scripts/use-local-env.ps1 -Quiet; go vet ./pkg/service/aisessionsservice/" 2>&1 | wc -l` → `0`

## 记录

- 修法（仅 main_test.go 一个文件，91+/7-，零产品代码）：TestMain 重定向 HOME/USERPROFILE（**无条件**——两者在真实机器恒有值，if-unset 恒 no-op，worker 以新契约打红实证后报 supervisor 裁决批准）+ CODEX_HOME/CLAUDE_CONFIG_DIR/OPENCODE_DB/PI_CODING_AGENT_SESSION_DIR（if-unset 保留外部值，第 47/50 轮语义）；测试内 t.Setenv 永远赢；新增契约 TestIsolationContract_ProviderRootsStayInIsolationDir（child marker 豁免 HOME 重定向保突变红性质）。
- 红证：loop/red/N50-1218-service-home-isolation.txt（改前真实 env 82.520s vs 诱饵 home 16.144s 差值 ~66s；DefaultClaudeProjectDirs 改前实测仍返回真实路径；慢点 TestUserOutline 16.8s、TestOrigins×3 各 ~10.5s）。
- prove 3/3 判据绿（主链路实测 count=1 ok 16.3s）；worker 侧 -count=2 ok、vet 0 行；改后全包 14.8s 且诱饵 home total 0；全包无任何用例依赖真实 HOME（改前诱饵跑全 PASS 实证）。
- 真机 ⏭ skipped；G7 留 nita。
