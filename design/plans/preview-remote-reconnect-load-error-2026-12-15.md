# Preview 远程重连后卡在 `Load Error: undefined` 诊断与修复跟踪（2026-12-15）

- **Loop 工作项**：`N-1215-preview-remote-reconnect-load-error`（`bug` / `P1`）
- **Trellis 目录**：`.trellis/tasks/12-15-preview-remote-reconnect-load-error`
- **协作模式**：Antigravity 主控（诊断、建包、G2 红证、审查、prove、记账、提交）+ Snorkeling Pi Worker（GitNexus impact、代码落地、自测）
- **文件白名单**：
  - `frontend/app/view/preview/preview-model.tsx`
  - `frontend/app/view/preview/preview-remote-reconnect.test.ts`

## 1. 根因与现场日志铁证

现场截图：`C:\Users\chemclin\AppData\Local\snorkeling\Data\commontext-images\waveterm_paste_1797303665547_1ggdk.png`
日志来源：`C:\Users\chemclin\AppData\Local\snorkeling\Data\waveapp.log`

1. `10:52:54.656`（L47146-47154）：连接 `mengzhonghua@192.168.11.15` 失败（`C:\Users\chemclin\.ssh\known_hosts:72: missing key type pattern`）。
2. `10:52:55.234`（L47155-47160）：`PreviewModel.connection` catch 住 `ConnEnsureCommand` 失败后仍返回 `connName` → `statFile` 盲发 `Stat: wsh://mengzhonghua@192.168.11.15/~` → 后端返回 `no route for "conn:mengzhonghua@192.168.11.15"` → `statFile` catch 后未 return，在 Jotai 中永久缓存为 `undefined`。
3. `10:57:09 → 10:57:24.748`（L48112-48229）：用户修复后重连成功（`Status:"connected", WshEnabled:true`），但之后再无任何 `Stat:` 请求发出。

代码 4 个连环 Bug（`frontend/app/view/preview/preview-model.tsx`）：
1. `statFile`（L1045）与 `fullFile`（L1156）未订阅 `this.connStatus`，重连成功不重拉；
2. 远端未 `connected` 或 `!wshenabled` 时仍盲发 `FileInfoCommand` / `FileReadCommand`；
3. `getSpecializedView`（L1471-1483）在 `await` 后才 `getFn` 同步 atom、先判 `!fileInfo` 后判 `connErr`、且直接拼 `` `Load Error: ${genErr?.text}` `` 产出字面量 `"Load Error: undefined"`；
4. `endIconButtons`（L939-941）在 `!explorerActive && !mimeType` 时 `return null`，藏掉了 `Refresh` 按钮导致死锁。

## 2. 进度记录

- [x] 根因诊断 + 方案经用户确认
- [x] G2 红证单测写入 `frontend/app/view/preview/preview-remote-reconnect.test.ts`（5/5 稳定复现失败，含字面量 `Load Error: undefined`）
- [x] `loop` 建包 `N-1215-preview-remote-reconnect-load-error` + 过 G2 门 + `--emit-pick`（已进入 `running`）
- [x] Pi Worker 任务书已落盘：`C:\Users\chemclin\.gemini\antigravity\brain\9031857c-efb4-4d77-a63a-adbc2435003e\scratch\pi-worker-brief-N-1215.md`
- [x] 拉起 Snorkeling Pi Worker（`block=d9e27c48-b6c9-4c54-a197-d48b834abe8d`）执行修复与自测
- [x] 主控全量 diff 复审 + 官方 `queue prove` 3/3 全绿 + GitNexus `detect-changes`（`medium`，4 符号，3 条受影响流程）+ `ledger verify` → `green` + `git commit` + 关闭 Worker 块

## 3. 验收判据（`queue prove` 3/3 全绿）

1. `npx vitest run frontend/app/view/preview/preview-remote-reconnect.test.ts` → **5 passed**（16.16s）
2. `npx vitest run frontend/app/view/preview/preview-model.test.ts` → **passed**（17.24s）
3. `node -e "const fs=require('fs');const s=fs.readFileSync('frontend/app/view/preview/preview-model.tsx','utf8');if(s.includes('Load Error: ${genErr?.text}'))process.exit(1);console.log('NO_RAW_UNDEFINED_INTERP')"` → **`NO_RAW_UNDEFINED_INTERP`**

## 4. G7 真机复核项（留给用户）
- 打开一个指向 SSH 远端的 Preview 块，在连接失败后修复并重连 → 应自动拉取远端目录/文件，不再卡在 `Load Error: undefined`；
- 即使加载出错，头部仍保留 `Refresh` 按钮可手动重试；若远端未启用 `wsh`，显示具体禁用原因而非 `Load Error: undefined`。
