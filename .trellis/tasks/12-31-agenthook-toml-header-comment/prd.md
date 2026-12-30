# tomlTableHeader 不认表头尾注释（[features] # comment）与内部空格（[ features ]）——CodexConfigContentHooksEnabled 误报 disabled + BuildCodexConfigWithHooks 追加第二个 [features] 表产出非法 TOML 写坏用户 config.toml（scout 深读候选 1，把握最高）

## Goal

用户 config.toml 含 [features] # my settings 或 [ features ] 时：① CheckCodex 判 NeedsInstall（误报 disabled）② InstallWithBackup 重写文件时 BuildCodexConfigWithHooks 追加第二个 [features] 表（表重定义非法 TOML）写坏配置。修法：tomlTableHeader 剥尾注释再验 + 头内 TrimSpace；codexConfigContentHooksEnabled 的值解析同样剥注释。scout 给了确定性红证思路（CodexConfigContentHooksEnabled(in)==false + strings.Count(out, "[features]")==2）。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
