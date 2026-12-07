---
id: F-1205-hero-model-ambiguous
title: "Hero/定时任务的裸模型名在多 provider 认证下登场直接失败"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-05T08:30:09Z"
task: 12-05-f-1205-hero-model-ambiguous
order: 100
touch: [pkg/hero/, cmd/wsh/cmd/wshcmd-hero.go, cmd/wsh/cmd/wshcmd-scheduledtask.go, docs/project/hero-system.md]
rollback: null
budget: {minutes: 40, retries: 2}
releaseCandidate: false
createdAt: "2026-12-05T08:30:09Z"
---

# Hero/定时任务的裸模型名在多 provider 认证下登场直接失败

## 背景

2026-12-05 侍从 Hero 登场报：Error: Model "deepseek-v4.1-flash" is ambiguous across providers (7 个已认证 provider)。hero.json 的 model 被原样拼进 pi --model，裸模型名不唯一即失败；app-installer 未设 model 故不报错。临时规避：清空 hero-forge/steward/a25c3feb 的 model。

## 来源

- self：（待补）

## 验收判据

- [ ] `go test ./pkg/hero/... -run TestModelQualifier -v` → `PASS`
- [ ] `./wsh.exe hero create --name zzq --model deepseek-v4.1-flash --root tmp/hero-probe --dry-run 2>&1 | findstr /C:"provider/model"` → `provider/model`
- [ ] `./wsh.exe hero create --name zzq2 --model deepseek/deepseek-v4.1-flash --root tmp/hero-probe --dry-run 2>&1 | findstr /C:"would create"` → `would create`
- [ ] `go build ./cmd/wsh/ && echo BUILD_OK` → `BUILD_OK`

## 记录

_（待补）_
