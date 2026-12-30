# vitest --sequence.shuffle 顺序依赖收口：5 个测试文件在随机顺序下红（i18n 语言泄漏×2 / mock 覆盖不还原 / 共享 oref id 段缓存污染 / doMock 泄漏）

## Goal

乱序跑暴露 5 个测试内部顺序依赖：① conntypeahead-i18n en 用例 changeLanguage(en) 后不还原 zh；② preview-load-error-i18n zh 用例切 zh 不还原、en 用例只靠 beforeAll(en)；③ wos-prime 首用例 oref(0..189) 与其他用例的 oref(0/1) 共享区段，乱序时被 WOV 缓存污染成 189；④ emain-datadir-migration configured 用例 getWaveDataDir.mockImplementation 覆盖后不还原（默认 /fake/data/home 被改）；⑤ previewutil 首用例 doMock(platformutil) 泄漏。修法均为测试隔离修补，产品零改动。

## Requirements

- TBD

## Acceptance Criteria

- [ ] TBD

## Notes

- Keep `prd.md` focused on requirements, constraints, and acceptance criteria.
- Lightweight tasks can remain PRD-only.
- For complex tasks, add `design.md` for technical design and `implement.md` for execution planning before `task.py start`.
