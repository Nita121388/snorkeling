# RunProbe 超时非硬超时：孙进程继承 stdout/stderr 管道时 cmd.Run() 阻塞远超 timeout（scout 实测 200ms 超时 5.02s 才返回）——wsh hook ping 会被挂死而非宣传的 5s 上限；补 cmd.WaitDelay

## Goal

RunProbe 注释自称 hard timeout，但 Go exec.CommandContext 超时只 kill 直接子进程；子进程派生的孙进程继承 stdout/stderr 管道使 cmd.Run()（内部 Wait 等管道 EOF）阻塞到孙进程退出。scout 本机实测：RunProbe("sh", ["-c","sleep 5 & echo started"], 200ms) 实际 ~5.02s 返回。修法一行：cmd.WaitDelay（go1.20+，本仓 go1.25）——Wait 在 ctx 超时后再等 WaitDelay 即强制返回（管道残余内容丢弃）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
