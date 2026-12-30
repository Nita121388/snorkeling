<p align="center">
  <a href="https://github.com/Nita121388/snorkeling">
	<picture>
		<source media="(prefers-color-scheme: dark)" srcset="./assets/snorkeling-icon.svg">
		<source media="(prefers-color-scheme: light)" srcset="./assets/snorkeling-icon.svg">
		<img alt="Snorkeling Logo" src="./assets/snorkeling-icon.svg" width="220">
	</picture>
  </a>
  <br/>
</p>

# Snorkeling（基於 Wave）

<div align="center">

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [한국어](README.ko.md)

</div>

[![FOSSA Status](https://app.fossa.com/api/projects/git%2Bgithub.com%2Fwavetermdev%2Fwaveterm.svg?type=shield)](https://app.fossa.com/projects/git%2Bgithub.com%2Fwavetermdev%2Fwaveterm?ref=badge_shield)

> 本文件為社群繁體中文翻譯版本。最新原文請參閱 [README.md](README.md)。

## Snorkeling 定製開發重點

- 本倉庫基於官方 `wavetermdev/waveterm` 持續定製維護，主開發分支為 `main`（預設分支）；歸檔分支：`archive/upstream-main`（上游鏡像）、`archive/refactor-snorkeling`（歷史開發線）。上游同步透過 `upstream` remote。
- 產品目標：盡可能讓核心流程「足不出終端機」（開啟、編輯、對比、提交、啟動 Agent）。
- 品牌資源：Snorkeling 圖示採用 Twemoji 潛水面鏡（`🤿`，`1f93f`），倉庫原始檔為 [`assets/snorkeling-icon.svg`](./assets/snorkeling-icon.svg)。

**Agent 工作流**

- 右側導航獨立 `Agent` 入口；啟動同時考慮終端機上下文與當前聚焦的 Files 路徑——一致時自動命中直接啟動，不一致時彈出選擇器供選擇。
- 支援 Agent Profile 設定（`agent:defaultprofile`、`agent:profiles`）與會話自動續接。
- 外部 Agent 控制面：`wsh` CLI 與 MCP 工具可 launch/send/resume，observe/data scope 模型預設拒絕、顯式白名單授權。
- Hero Bot（雙模式）：常駐無頭對話抽屜，由 `pkg/agentrun` 驅動，支援三階段連續性（熱複用 -> 冷會話恢復 -> CHARTER+摘要重建），並可一鍵透過 `AgentResumeCommand` 升級為互動式 TUI 區塊（`pkg/hero/thread.go`、`frontend/app/view/hero/hero-bot-chat.tsx`）。
- 聯邦式資料驅動 Hub：CommonText 內建多視圖 Hub（圓桌審批台、審批清單、跨專案收件匣、筆記、Hero Studio、資料來源），僅查詢外部專案的 `INBOX.md` 而不接管其所有權，執行雜湊鎖定的原地回寫，強制 `schema_mount` 審批閘門，並以防乒乓冷卻觸發 Hero 喚醒（`pkg/hub`、`frontend/app/commontext/hub/`）。
- 外部插件體系：agent 插件帶 Manifest v1、安裝級信任閘門與 ACP sidecar 生命週期，並內建零配置範例迴路 `echo-acp`（`pkg/agentplugin/manifest.go`、`pkg/agentplugin/trust.go`、`pkg/agentplugin/acp_sidecar.go`）。
- Hook 引擎：宣告式工作流規則 + 設定頁「外掛與 Hook 中心」（`pkg/agenthook/workflow_runner.go`、`frontend/app/view/waveconfig/agentpluginshooks/plugins-tab.tsx`）。
- 人在環內容審批：agent 建立的 CommonText 卡片帶 Pending review 徽章、核准後才同步；agent AskUser 權限請求落圓桌審批台，核准/拒絕雙向回寫（`pkg/commontextstore`、`pkg/hub/adapter_askuser.go`）。
- 宣告式 `hub:views` 資料視圖：先審後掛，僅桌面 UI 可核准——agent 不能自審自掛（`pkg/hub/views.go`）。
- 內建晨報 Hero：06:50 每日跨倉脈衝模板，`wsh hero morning-brief install` 一鍵安裝（`pkg/hero/morningbrief.go`）。

**AI Sessions**

- 右側導航獨立 `Sessions` 入口，瀏覽本機 Codex、Claude Code、OpenCode、Pi 會話歷史，並支援配置宣告的 SQLite provider。
- 支援搜尋、來源篩選、新舊排序、對話大綱、備註、標記、刪除二次確認與恢復會話。
- 搜尋同時匹配時間戳（ISO 8601 / epoch 前綴）；會話概覽時間線按階段（思考 / 命令 / 待批准）為 working 段著色。
- 會話搜尋可選啟用 FTS5 trigram 前置篩選（建置加 `-tags sqlite_fts5`；預設建置自動回落既有掃描路徑，行為不變）（`pkg/aisessions/fts5_index.go`）。
- 設定頁「資料位置」維護：佔用顯示 + 會話索引一鍵 VACUUM（實測 -44%）（`pkg/wshrpc/wshserver/session_commands.go`）。
- 當前範圍是本機會話檔案，遠端主機會話瀏覽是後續擴充方向。

**檔案與版本控制**

- 支援定向開啟目標（`🧭`、`←`、`→`、`↑`、`↓`），檔案/目錄可在目標區塊開啟。
- 編輯器與 Diff 檢視支援 `🪧 Copy Context`（絕對路徑 + 行號 + 程式碼片段）；Files 右鍵選單支援 `Open VS Code Here`（本地連線）。
- 獨立 `VCS`、`File History`、`File Diff` 區塊：並排/內嵌視覺化 Diff、從歷史記錄直接開啟 Diff、倉庫路徑/連結複製與跳轉遠端倉庫。

**輸入與可用性**

- IME 合成守衛收斂到 `keyutil` 並覆蓋各輸入面，合成期按鍵不再被吞。
- 支援 `Move Tab to New Window`（將當前 Tab 彈出到新視窗）。

**效能與穩定性**

- 入口 chunk 佈局治理：Monaco/shiki 脫離入口靜態閉包（31.52MB → 10.62MB），重型視圖懶載入。
- 目錄列表虛擬化、終端機熱更新路徑縮窄、隱藏計時器休眠。
- AI Sessions SQLite 索引整改：刪重複索引、user 索引改部分索引（約 -95%），全文搜尋串流判定命中即停。
- 後端降 CPU：sysinfo 零訂閱者停止採集、RPC 反射結果快取。
- 資料位置遷移精靈：預檢 + VACUUM INTO 快照複製 + 行數對拍 + 失敗全量回滾（`pkg/datamigrate`）。

**wsh CLI 與整合**

- UTF-8 文字參數 flag（`--send-file` / `--text-file` / `--prompt-file` / `--message-file`，`-`=stdin）覆蓋 agent / run / scheduledtask / ai 入口，非 ASCII 文字不再受 Windows argv 亂碼影響。
- Session watch 支援 include / `!` 排除 selector 訂閱程序級會話事件。
- `wsh block refresh` 原地重載 web 塊（blockId 與 URL 均不變）。
- 外部 Agent 易用性：`wsh agent list --json`、`wsh session wait` 上限 30 分鐘且退出碼有文件說明。
- `wsh hub sources|list|act|propose-mount` 預設 dry-run；並為無頭 Hero Bot 與 ScheduledTask 執行自動注入暫存 `observe+data` 的 `SNORKELING_AGENT_TOKEN_FILE`（`cmd/wsh/cmd/wshcmd-hub.go`、`pkg/wshrpc/wshserver/headless_auth.go`）。
- 新無頭入口：`wsh agent run`（背景執行：start/list/get/logs/send/abort/close）、`wsh agentstatus`、`wsh hero`、`wsh data create`、`wsh session annotate`（`cmd/wsh/cmd/wshcmd-agent-run.go`、`cmd/wsh/cmd/wshcmd-agentstatus.go`、`cmd/wsh/cmd/wshcmd-hero.go`、`cmd/wsh/cmd/wshcmd-data.go`、`cmd/wsh/cmd/wshcmd-session.go`）。

Wave 是一款開源、整合 AI 的終端機應用程式，支援 macOS、Linux 與 Windows。它可以搭配任何 AI 模型使用——自行提供 OpenAI、Claude 或 Gemini 的 API 金鑰，或透過 Ollama 與 LM Studio 執行本地模型，完全不需要註冊帳號。

Wave 同時支援**持久化 SSH 連線**，即使網路中斷或應用程式重新啟動，連線也會自動恢復。你可以使用內建的圖形化編輯器直接編輯遠端檔案，也能在不離開終端機的情況下即時預覽檔案內容。

### 介面預覽

Snorkeling 定製效果圖：

![Snorkeling 定製效果圖](./assets/snorkeling-custom-screenshot.png)

原始 Wave 截圖：

![WaveTerm Screenshot](./assets/wave-screenshot.webp)

## 主要功能

- Wave AI：可讀取終端機輸出、分析元件上下文並執行檔案操作的上下文感知助手
- 持久化 SSH 連線：連線中斷、網路切換、Wave 重啟後自動重連並保留會話狀態
- 靈活拖拽佈局：自由編排終端機塊、編輯器、網頁瀏覽器與 AI 助手
- 內建編輯器：支援遠端檔案編輯、語法高亮和現代編輯能力
- 豐富檔案預覽：支援 Markdown、圖片、影片、PDF、CSV、目錄等遠端檔案類型
- 塊級全螢幕切換：任意塊可快速全螢幕並一鍵回到多塊佈局
- 多模型 AI 聊天：支援 OpenAI、Claude、Azure、Perplexity、Ollama
- Command Blocks：按命令隔離與追蹤輸出
- 一鍵遠端連線：完整存取遠端終端機與檔案系統
- 本地安全密鑰儲存：使用系統原生後端保存 API Key 與憑證
- 高度自訂：標籤頁主題、終端機樣式、背景圖片
- 強大的 `wsh` 命令系統：CLI 管理工作區並在會話間共享資料
- `wsh file` 檔案互通：本地與遠端 SSH 主機間複製和同步檔案
- 本機 AI 會話瀏覽：支援 Codex 與 Claude Code 對話歷史

## Wave AI

Wave AI 是具備工作區上下文感知能力的終端機助手：

- **終端機上下文**：讀取終端機輸出與捲動緩衝，用於分析與除錯
- **檔案操作**：支援讀寫和編輯檔案，帶自動備份與使用者確認
- **CLI 整合**：透過 `wsh ai` 在命令列中直接管道輸出或附加檔案
- **BYOK 支援**：支援 OpenAI、Claude、Gemini、Azure 等多家模型提供方
- **本地模型**：可使用 Ollama、LM Studio 及其他 OpenAI 相容介面
- **免費 Beta**：體驗優化期間提供 AI 額度
- **即將上線**：命令執行（需使用者授權）

更多說明請參考 [Wave AI 文件](https://nita121388.github.io/snorkeling/waveai) 和 [Wave AI Modes 文件](https://nita121388.github.io/snorkeling/waveai-modes)。

Snorkeling 專屬功能請見 [Snorkeling 文件站](https://nita121388.github.io/snorkeling/) 中的 [Snorkeling 功能](https://nita121388.github.io/snorkeling/snorkeling-features)、[Agent 工作流](https://nita121388.github.io/snorkeling/agent-workflow)、[AI 會話](https://nita121388.github.io/snorkeling/ai-sessions)、[版本控制](https://nita121388.github.io/snorkeling/version-control) 頁面。

## 安裝

Wave Terminal 支援 macOS、Linux 與 Windows。

各平台的安裝說明請參閱[此處](https://docs.waveterm.dev/gettingstarted)。

你也可以直接從官方下載頁面安裝：[www.waveterm.dev/download](https://www.waveterm.dev/download)。

### 最低系統需求

Wave Terminal 支援以下平台：

- macOS 11 或更新版本（arm64、x64）
- Windows 10 1809 或更新版本（x64）
- 基於 glibc-2.28 或更新版本的 Linux（Debian 10、RHEL 8、Ubuntu 20.04 等）（arm64、x64）

WSH 輔助程式支援以下平台：

- macOS 11 或更新版本（arm64、x64）
- Windows 10 或更新版本（x64）
- Linux Kernel 2.6.32 或更新版本（x64）、Linux Kernel 3.1 或更新版本（arm64）

## 發展藍圖

Wave 持續進化中！發展藍圖會隨每次發行版本持續更新，請至[此處](./ROADMAP.md)查閱。

想為未來版本提供建議？歡迎加入 [Discord](https://discord.gg/XfvZ334gwU) 社群，或提交 [Feature Request](https://github.com/wavetermdev/waveterm/issues/new/choose)！

## Snorkeling 專案文件

- 專案章程（中文）：[docs/project/snorkeling-project-charter.md](./docs/project/snorkeling-project-charter.md)
- Agent 設定（中文）：[docs/project/agent-config.md](./docs/project/agent-config.md)
- AI Sessions（中文）：[docs/project/ai-sessions.md](./docs/project/ai-sessions.md)
- CI/CD 與發布（中文）：[docs/project/ci-cd-release.md](./docs/project/ci-cd-release.md)
- 上游同步手冊（中文）：[docs/project/upstream-sync-playbook.md](./docs/project/upstream-sync-playbook.md)

## 連結

- 官方網站 &mdash; https://www.waveterm.dev
- 下載頁面 &mdash; https://www.waveterm.dev/download
- 技術文件 &mdash; https://docs.waveterm.dev
- X（Twitter）&mdash; https://x.com/wavetermdev
- Discord 社群 &mdash; https://discord.gg/XfvZ334gwU

## 從原始碼建置

請參閱 [Building Snorkeling](BUILD.md)。

### 開發快速上手

先安裝 Git 與 Node.js 22.12 或更高版本，然後在倉庫根目錄執行：

```sh
npm run setup
npm run dev
```

`npm run setup` 會把固定版本的 Task、Go 與 Zig 工具鏈安裝到倉庫 `.tools/` 目錄，不修改系統 PATH。`npm run dev` 使用該工具鏈，並把開發資料保存在 `.runcfg/`。

帶顯式 profile 與 Vite 連接埠再啟動一個實例：

```sh
npm run dev -- --profile review --vite-port 51742
```

需要 Electron CDP 檢視時使用預置偵錯入口：

```sh
npm run dev:cdp
```

它使用 `cdp` profile，並從 Vite 連接埠 `51742` 與 CDP 連接埠 `9222` 開始探測；啟動器會自動跳過被佔用的連接埠並列印實際位址，用列印出的值存取 `curl.exe .../json/version` 和 `inspect-electron-ui.mjs`。Profile 資料位於 `.runcfg/<profile>/`。加 `--strict-port` 可讓連接埠衝突直接失敗而不是自動切換。

## 貢獻

Wave 使用 GitHub Issues 進行問題追蹤。

更多資訊請參閱[貢獻指南](CONTRIBUTING.md)，其中包含：

- [貢獻方式](CONTRIBUTING.md#contributing-to-wave-terminal)
- [貢獻規範](CONTRIBUTING.md#high-level-expectations)

### 贊助 Wave ❤️

如果 Wave Terminal 對你或你的公司有幫助，歡迎贊助開發工作。

贊助有助於支持專案的建置與維護所投入的時間。

- https://github.com/sponsors/wavetermdev

## 授權條款

Wave Terminal 採用 Apache-2.0 授權條款。相依性資訊請參閱[此處](./ACKNOWLEDGEMENTS.md)。
