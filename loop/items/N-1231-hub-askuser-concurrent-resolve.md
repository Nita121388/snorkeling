---
id: N-1231-hub-askuser-concurrent-resolve
title: "ResolveAskUser 并发双解 race——pending 检查与锁外 resolve() 之间释放锁，两个并发调用者（牌桌+GUI 渠道）各调一次 resolve → agent 收到两次 permission/respond，违背注释承诺 the late one must not double-write（scout 深读候选 4，现有顺序测试测不出）"
type: bug
priority: P2
severity: S2
status: open
origin: self
source: "2026-12-31 第 98 轮 relay：pkg/hub 深读 scout（adapter_askuser.go:164-201：176-177 unlock → 183 resolve，事后锁内 re-check 只保护板内 status 不保护 resolve 外部副作用）"
task: 12-31-hub-askuser-concurrent-resolve
order: 100
touch: [pkg/hub/adapter_askuser.go, pkg/hub/adapter_askuser_test.go]
rollback: "还原 in-flight 标记与新增测试，零持久化状态"
budget: {minutes: 45, retries: 2}
releaseCandidate: false
createdAt: "2026-12-30T23:02:55Z"
---

# ResolveAskUser 并发双解 race——pending 检查与锁外 resolve() 之间释放锁，两个并发调用者（牌桌+GUI 渠道）各调一次 resolve → agent 收到两次 permission/respond，违背注释承诺 the late one must not double-write（scout 深读候选 4，现有顺序测试测不出）

## 背景

注释承诺第二次 resolve 是 no-op（both channels may answer; the late one must not double-write）——对顺序调用成立，对并发不成立。修法：pending 检查通过后在锁内置 in-flight 标记再解锁调 resolve；成功后锁内清标记置终态，失败回滚标记回 pending（约 5-8 行）。红证用 barrier：resolver 阻塞在 channel 上，两个 goroutine 并发 Resolve，断言 resolver 恰被调用 1 次（当前 2 次）。

## 来源

- self：2026-12-31 第 98 轮 relay：pkg/hub 深读 scout（adapter_askuser.go:164-201：176-177 unlock → 183 resolve，事后锁内 re-check 只保护板内 status 不保护 resolve 外部副作用）

## 验收判据

- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/hub/ -run TestAskUserBoardConcurrentResolve -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go test ./pkg/hub/ -count=1 2>&1 | tail -1 | grep -c ok` → `1`
- [ ] `cd /Users/nita/Primary/projects/snorkeling && go vet ./pkg/hub/ && echo VETOK` → `VETOK`

## 记录

- 红证：`loop/red/N-1231-hub-askuser-concurrent-resolve.txt`——barrier 设计确定性红："resolver entered twice (calls=2)"（A 阻塞在 resolve 内时 status 仍 pending，B 必然通过检查进入 resolve）。
- 根因：`ResolveAskUser` pending 检查（锁内）与 `resolve()`（锁外）之间释放锁——牌桌 Apply 与 in-GUI 直连渠道并发时各调一次 resolve，agent 收到两次 permission/respond；注释承诺的 "the late one must not double-write" 只对顺序成立，事后 re-check 只保护板内 status 不保护外部副作用。
- 修法（`pkg/hub/adapter_askuser.go`，+16/-1）：`askUserRecord` 加 `resolveInFlight` 字段；锁内通过检查后置 true 再解锁；成功置终态时清除；resolve 失败回滚标记回 pending（可重试）。并发第二位调用者 no-op 返回 `(false, StatusPending, nil)`；resolve 保持锁外调用。
- prove 3/3 绿：并发用例 ok（calls 2→1）/ hub 整包 ok（顺序语义不回归）/ vet 0；**-count=3 三迭代稳定 + `-race` race detector 干净**；detect-changes 2 symbols low。
- 产出方式：pkg/hub 深读 scout 候选 4 → worker 红证+修复合一（barrier 测试带 5s 超时防挂死）→ 主链路复核+gate/pick/prove。
- 边界：G7 ⏭ skipped（并发语义修复，无用户可见变化）。

