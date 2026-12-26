> **Confirmed: 2026-12-25 @nita**

# PRD — Pack MD-3：借鉴 Quiet.md 实现 `pkg/mdblock` 块级指纹引用 + `rev` 乐观锁 + LCS Diff + `wsh md` CLI

- Loop ID：`N73-1226-md3-block-fingerprint`
- Trellis 任务目录：`.trellis/tasks/12-26-md3-block-fingerprint`
- 隔离 Worktree：`E:\code\snorkeling-md3`（分支 `feat/pack-md3`，基线 `c7ff89d17`）
- 关联总设计：`design/plans/markdown-preview-editor-redesign-2026-12-25.md` §3 Pack MD-3

## Goal

把 Quiet.md 最具价值的「面向 AI Agent 的防漂移块级 Markdown 读写原语」以纯 Go 落地为 `pkg/mdblock` + `wsh md` CLI：
1. **块级解析与自校验指纹（`pkg/mdblock/outline.go` + `fingerprint.go`）**：
   - 将 Markdown 文件按顶层语义块（`heading` / `paragraph` / `code` / `list` / `blockquote` / `table` / `thematic_break` / `frontmatter`）精确切分为带字节区间 `[StartByte, EndByte]` 与行号 `[StartLine, EndLine]` 的 `[]Block`；
   - 每个块计算 4 字符去混淆 Base32 指纹（`SHA1(kind + "\x00" + normalizedText)` 前 4 字节映射到 32 字符表 `23456789abcdefghijkmnpqrstuvwxyz` 或等效无 `0/1/l/o` 字符集），生成自校验引用 `#<1-based-index>~<fp>`（如 `#3~k7f2`）；
   - 计算整文件 12 位 hex SHA1 `Rev`（`ComputeRev(bytes)`）。
2. **防漂移定位与乐观锁改写（`pkg/mdblock/patch.go`）**：
   - `ResolveRef(blocks, ref)`：① 先检查位置+指纹是否同时匹配；② 若位置变化（例如人类在前面插入/删了段落），在全文档寻找**唯一**同指纹块自动跟踪；③ 若找不到或同指纹块不唯一 → 返回哨兵错误 `ErrStaleRef`（`E_STALE_REF`），绝不改错块！
   - `ApplyPatch(filePath, req)`：校验磁盘当前 `rev == req.ExpectedRev`（若提供且不符 → 返回 `ErrConflict` `E_CONFLICT` 且零写入）；支持 `replace` / `insert-after` / `insert-before` / `delete`；保留原文件 CRLF/LF 换行符；`DryRun: true` 时不写盘并返回块级 LCS diff；写盘走原子 temp+rename。
3. **块级 LCS Diff（`pkg/mdblock/lcs_diff.go`）**：
   - 借鉴 Quiet.md `changes.rs`，对修改前后块序列做 LCS（受 `MaxLCSBlocks = 2000` 保护防 O(n·m) 退化），输出 `[]BlockChange`（`kind: equal|added|removed|changed` + ref + 摘要）。
4. **本地 `wsh md` CLI（`cmd/wsh/cmd/wshcmd-md.go` + `_test.go`）**：
   - `wsh md outline <file> [--json]`（输出 `rev` + 所有块 `ref / kind / lines / preview`）
   - `wsh md read <file> [--ref #3~k7f2] [--json]`
   - `wsh md patch <file> --ref <ref> [--rev <12hex>] (--replace-file <f|-> | --insert-after-file <f|-> | --insert-before-file <f|-> | --delete) [--dry-run] [--yes] [--json]`（默认 dry-run，显式 `--yes` 才落盘；复用 `readTextPayloadFile` 防 Windows 中文 argv 乱码！）。

## Non-Goals
- 不改前端文件、不新增 RPC 命令（纯本地文件 CLI，天然兼容 `-tags wshremote`）；
- 不碰 `loop/**`、不 commit。

## Acceptance Criteria
1. `go test -v ./pkg/mdblock/...` 全绿：覆盖正常解析（含 frontmatter / fenced code / GFM table / CRLF）、人类插段后指纹漂移自动命中、重复指纹返回 `ErrStaleRef` 且 mtime 不变、错误 `rev` 返回 `ErrConflict` 且字节不变、LCS diff 正确输出 added/changed/removed。
2. `go test -v ./cmd/wsh/cmd/ -run TestWshMd` 全绿：覆盖 `outline` / `read` / `patch --dry-run` / `patch --yes`（含 CJK UTF-8 stdin/file）。
3. `go vet ./pkg/mdblock/... ./cmd/wsh/cmd/...` 0 行；`go build -tags wshremote ./cmd/wsh` exit 0。
