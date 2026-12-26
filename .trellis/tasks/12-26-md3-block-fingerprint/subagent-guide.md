# Snorkeling Subagent 操作指南 — Pack MD-3 (`N73-1226-md3-block-fingerprint`)

> 执行角色：Snorkeling Pi Worker（`deepseek/deepseek-v4.1-flash`）
> **唯一允许工作目录**：`E:\code\snorkeling-md3`（独立 `git worktree`，分支 `feat/pack-md3`）
> **严禁触碰**：`E:\code\snorkeling` 主目录、`loop/**`、`.trellis/**`；**严禁执行 `git commit` / `git push` / `git checkout` / `git stash`**。

## 1. 设计与编码规范
- 所有文件测试必须用 `t.TempDir()`，严禁碰仓库内文件或用户真实目录。
- `cmd/wsh/cmd/wshcmd-md.go` 必须是纯标准库 + `pkg/mdblock` + 既有 `readTextPayloadFile`（位于 `cmd/wsh/cmd/wshcmd-textinput.go`），确保 `go build -tags wshremote ./cmd/wsh` 零依赖报错！
- 保留文件原换行符（检测原内容是否含 `\r\n`，写回一致）；文件未改动块**严格按字节偏移保留原文**，零无意义 Git diff！

## 2. 精确任务拆解

### 子任务 1：新建 `pkg/mdblock/`
1. `pkg/mdblock/fingerprint.go`：
   - `ComputeRev(data []byte) string`：`sha1.Sum(data)` 前 6 字节 hex（12 字符小写）。
   - `BlockFingerprint(kind BlockKind, rawText string) string`：对 `string(kind) + "\x00" + strings.TrimSpace(rawText)` 做 SHA1，取前 4 字节（每字节 `% 32`）映射到无混淆 32 字符表 `"23456789abcdefghijkmnpqrstuvwxyz"`（4 字符）。
   - `FormatRef(index int, fp string) string` → `#<index>~<fp>`；`ParseRef(ref string) (index int, fp string, err error)`（支持 `#3~k7f2` 或 `3~k7f2`，校验合法性）。
2. `pkg/mdblock/outline.go`：
   - `ParseBlocks(content []byte) []Block`：精确切分顶层块，支持：
     - 文件顶部 YAML frontmatter（`---` 起止）→ `BlockFrontmatter`
     - Fenced code block（```` ``` ```` 或 `~~~`，正确处理内部空行不被拆断！）→ `BlockCode`
     - ATX heading（`#`..`######`）→ `BlockHeading`（含 `Level`）
     - Horizontal rule（`---`/`***`/`___`）→ `BlockThematicBreak`
     - Blockquote（连续 `>` 行）→ `BlockQuote`
     - GFM Table（表头 + `|---` 分隔行 + 连续行）→ `BlockTable`
     - List（有序/无序列表项含缩进续行）→ `BlockList`
     - Paragraph（其余连续非空行）→ `BlockParagraph`
   - 每个 `Block` 精确记录 `Index`（1-based）、`Kind`、`StartByte`、`EndByte`、`StartLine`、`EndLine`、`Raw`、`Preview`（首行最多 80 rune）、`Fingerprint`、`Ref`。
3. `pkg/mdblock/lcs_diff.go`：
   - `DiffBlocks(before, after []Block) []BlockChange`：按 `(Kind, Fingerprint)` 做块级 LCS（当 `len(before) > MaxLCSBlocks || len(after) > MaxLCSBlocks`（2000）时退化为前缀/后缀快速 diff 保护性能），输出 `equal`/`added`/`removed`/`changed`。
4. `pkg/mdblock/patch.go`：
   - 哨兵错误：`ErrStaleRef = errors.New("E_STALE_REF")`、`ErrConflict = errors.New("E_CONFLICT")`、`ErrUsage = errors.New("E_USAGE")`；
   - `ResolveRef(blocks []Block, ref string) (Block, bool, error)`：返回值 `(block, drifted, err)`——位置+指纹均匹配则 `drifted=false`；位置不符但全篇唯一指纹匹配则 `drifted=true`；否则返回 `ErrStaleRef`；
   - `PatchBytes(orig []byte, req PatchRequest) (PatchResult, error)`：纯内存执行 `replace` / `insert-after` / `insert-before` / `delete`（仅替换目标字节区间，其余字节 100% 原样保留！），校验 `ExpectedRev`，返回新 `Rev`、`Drifted`、以及 `Changes`（LCS diff）；
   - `PatchFile(path string, req PatchRequest) (PatchResult, error)`：`DryRun=true` 不写盘；否则在写盘前二次校验磁盘 rev 后原子 temp+rename 写盘。
5. `pkg/mdblock/mdblock_test.go`：全面覆盖解析、指纹、漂移跟踪、重复指纹拒绝 `ErrStaleRef`、错 rev 拒绝 `ErrConflict` 且文件 mtime/内容不变、CRLF 保留、LCS diff、超 2000 块降级不超时。

### 子任务 2：新建 `cmd/wsh/cmd/wshcmd-md.go` + `wshcmd-md_test.go`
1. 先查看 `cmd/wsh/cmd/wshcmd-textinput.go` 确认 `readTextPayloadFile` 函数签名，以及 `cmd/wsh/cmd/wshcmd-root.go` 命令注册方式（`init()` 里 `rootCmd.AddCommand(mdCmd)`）。
2. 实现：
   - `wsh md outline <file> [--json]`
   - `wsh md read <file> [--ref <ref>] [--json]`
   - `wsh md patch <file> --ref <ref> [--rev <12hex>] (--replace-file <path|-> | --insert-after-file <path|-> | --insert-before-file <path|-> | --delete) [--dry-run] [--yes] [--json]`
     - 安全默认：不传 `--yes` 一律按 dry-run 预览返回 diff，绝不悄悄写盘！
3. 新建 `cmd/wsh/cmd/wshcmd-md_test.go`：端到端测试 `outline`、`read --ref`、`patch` 默认 dry-run 不改盘、`patch --yes` 写入含中文 UTF-8 内容、错 rev 报错不改盘。
4. 可选：在 `pkg/agentguide/agentguide.go` 如有必要不破坏 `TestSkillCommandsMatchGuide` 的前提下可不改（若改了必须确认 `go test ./pkg/agentskill/... ./pkg/agentguide/...` 全绿！如果测试要求同步 `commands.md` 而不在白名单内，则不碰 `agentguide.go`，由主控后续统一 `generatego`）。

## 3. 验证命令（在 `E:\code\snorkeling-md3` 执行）
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command ". .\scripts\use-local-env.ps1 -Quiet; go test -v ./pkg/mdblock/...; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go test ./cmd/wsh/cmd/ -run TestWshMd -v; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go test ./cmd/wsh/cmd/; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go vet ./pkg/mdblock/... ./cmd/wsh/cmd/...; if (`$LASTEXITCODE -ne 0) { exit `$LASTEXITCODE }; go build -tags wshremote ./cmd/wsh; if (`$LASTEXITCODE -eq 0 -and (Test-Path .\wsh.exe)) { Remove-Item .\wsh.exe -Force }"
git status --short
```
（确认零残留二进制，严禁 commit。）
