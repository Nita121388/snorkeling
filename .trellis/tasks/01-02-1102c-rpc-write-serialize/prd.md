# chat JsonlRpcProcess 无写锁：Send 的 stdin.Write 并发交错破坏 JSONL 行（>PIPE_BUF 帧如带图 prompt），两请求双超时 prompt 静默丢失；WriteRawFrame 的 stdinMu 与 Send 路径互不串行——scout B4（75%）

## Goal

chat JsonlRpcProcess 无写锁：Send 的 stdin.Write 并发交错破坏 JSONL 行（>PIPE_BUF 帧如带图 prompt），两请求双超时 prompt 静默丢失；WriteRawFrame 的 stdinMu 与 Send 路径互不串行——scout B4（75%）

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
