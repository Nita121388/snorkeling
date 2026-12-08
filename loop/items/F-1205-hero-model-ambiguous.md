---
id: F-1205-hero-model-ambiguous
title: "Hero/定时任务的裸模型名在多 provider 认证下登场直接失败"
type: bug
priority: P2
severity: S2
solution: fixed
status: released
origin: self
source: "2026-12-05T08:30:09Z"
task: 12-05-f-1205-hero-model-ambiguous
order: 100
touch: [pkg/hero/, cmd/wsh/cmd/wshcmd-hero.go, cmd/wsh/cmd/wshcmd-scheduledtask.go, docs/project/hero-system.md]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
score: {value: 4, by: nita, at: "2026-12-08T15:25:36Z", note: "��真机项按 2026-12-08 指示留在后续实机复核"}
createdAt: "2026-12-05T08:30:09Z"
---

# Hero/定时任务的裸模型名在多 provider 认证下登场直接失败

## 背景

2026-12-05 侍从 Hero 登场报：Error: Model "deepseek-v4.1-flash" is ambiguous across providers (7 个已认证 provider)。hero.json 的 model 被原样拼进 pi --model，裸模型名不唯一即失败；app-installer 未设 model 故不报错。临时规避：清空 hero-forge/steward/a25c3feb 的 model。

## 来源

- self：（待补）

## 验收判据

- [ ] `go test ./pkg/hero/... -run TestModelQualifier -count=1 && echo HERO_MODEL_OK` → `HERO_MODEL_OK`
- [ ] `go run ./cmd/wsh hero create --name zzq --model deepseek-v4.1-flash --root tmp/hero-probe --dry-run | grep -c "qualified from"` → `1`
- [ ] `go run ./cmd/wsh hero create --name zzq2 --model deepseek/deepseek-v4.1-flash --root tmp/hero-probe --dry-run | grep -c "would create"` → `1`
- [ ] `go build ./cmd/wsh/ && echo BUILD_OK` → `BUILD_OK`

## 记录

- 2026-12-08（macOS 实现收口）：新增 `pkg/hero/model.go` 的 `QualifyModel`（纯函数）+ 两个持久化面接线
  （`wsh hero create`、`wsh scheduledtask create/update`）。裸名唯一命中自动限定 `provider/model`；
  真歧义报错列出全部候选；未知名保持裸名。判据由 Windows `./wsh.exe`+findstr 改为 `go run` + POSIX grep。
  实跑：hero 测试 ok / build ok / 裸名限定输出 1 / 已限定名 would create 1。红证：loop/red/F-1205-hero-model-ambiguous-g2.txt。
