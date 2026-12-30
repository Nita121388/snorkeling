# ExecLoopRunner 无 WaitDelay 超时非硬超时——孙进程继承 stdout/stderr 管道时 cmd.Run() 阻塞无上限（agenthook 8bb620b18 同型镜像遗漏）：defaultLoopRunnerTimeout=15s 声明的硬超时实际无上限，挂死 Hub RPC worker（scout 深读候选 1，把握~85%）

## Goal

与 agenthook N-1231-agenthook-probe-hard-timeout（8bb620b18）完全同型：exec.CommandContext 只杀直接子进程，孙进程持有管道时 Wait 阻塞。Hub Apply 调 loop CLI（node）若其再 spawn 孙进程（插件/hook/构建脚本）且挂卡死，15s 超时后 Run 仍无限期阻塞，占用 Hub RPC worker。修法一行 cmd.WaitDelay=500ms（与 agenthook 修法对齐，硬上限=timeout+WaitDelay）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
