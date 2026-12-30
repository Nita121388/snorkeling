# LatestBackup 后缀匹配歧义：backup 文件名 <ts>-<baseName> 只按 "-"+baseName 后缀匹配——my-config.toml 的备份会命中 config.toml 的查询（RestoreBackup 写错文件的 bytes、footprint 报错路径）（scout 深读候选 3）

## Goal

备份名 <ts>-<baseName>（ts 固定宽 20060102-150405-000）。只按后缀匹配时 baseName 为 config.toml 的查询会命中 my-config.toml 的备份（HasSuffix("<ts>-my-config.toml", "-config.toml")=true）。当前 5 provider 恰好没有共享后缀文件，但这是 helper 级明确逻辑 bug：RestoreBackup 会把错文件的 bytes 写进 sourcePath（错误恢复）。修法：匹配精确形状（长度=len(tsLayout)+1+len(baseName) 且 ts 段匹配 ^\d{8}-\d{6}-\d{3}-$）。scout 给了确定性红证（备份 my-config.toml 后查 config.toml 应 ok=false 但当前 true）。另 ListBackups 的 Base 字段语义与 LatestBackup 不一致（entry.Name() vs baseName）顺手对齐。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
