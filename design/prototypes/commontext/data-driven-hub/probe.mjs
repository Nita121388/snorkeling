// probe.mjs — 自动化交互回归与实拍截图：node probe.mjs
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = require("E:/code/snorkeling/.cache/npm/_npx/e41f203b7505f1fb/node_modules/playwright-core");

const browser = await chromium.launch({
  executablePath: "C:/Users/chemclin/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe",
});
const page = await browser.newPage({ viewport: { width: 1480, height: 920 } });

const errs = [];
page.on("pageerror", (e) => errs.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error") errs.push(m.text());
});

const fileUrl = "file:///" + path.join(__dirname, "index.html").replace(/\\/g, "/");
await page.goto(fileUrl);
await page.waitForTimeout(300);

const fails = [];
const ok = (name, cond, detail) => {
  if (cond) {
    console.log("  ✓ " + name + (detail !== undefined ? " = " + detail : ""));
  } else {
    fails.push(name + " (got " + JSON.stringify(detail) + ")");
    console.log("  ✗ " + name + " = " + JSON.stringify(detail));
  }
};

console.log("\n[1] 初始骨架、审批中心与高风险二次确认");
const initPend = Number((await page.textContent("#navApprovalCnt")).trim());
ok("初始待批数量 == 4", initPend === 4, initPend);
await page.screenshot({ path: path.join(__dirname, "shot-approval.png") });

// 高风险项首次点击应进入 armed 二次确认，不立即执行
await page.click('[data-rec="rec-prop-2"][data-key="approve"]');
await page.waitForTimeout(150);
const armedTxt = await page.textContent('[data-rec="rec-prop-2"][data-key="approve"]');
ok("高风险项首击进入二次确认（未立即执行）", armedTxt.includes("再点确认") && Number((await page.textContent("#navApprovalCnt")).trim()) === 4, armedTxt);

console.log("\n[2] 牌桌模式跳过 & 低风险批量审批边界");
await page.click('[data-act="approval-sub"][data-sub="deck"]');
await page.waitForTimeout(150);
const firstDeckTitle = await page.textContent(".deck-card h3");
await page.click("#deckSkipBtn");
await page.waitForTimeout(150);
const secondDeckTitle = await page.textContent(".deck-card h3");
ok("牌桌模式点跳过切换到下一张", firstDeckTitle !== secondDeckTitle, firstDeckTitle + " -> " + secondDeckTitle);
await page.click('[data-act="approval-sub"][data-sub="list"]');
await page.waitForTimeout(120);
// 批量批准低风险：首次点击 arm，二次点击只批 2 条低风险（留下 1 门禁 + 1 高风险）
await page.click("#bulkApproveBtn");
await page.waitForTimeout(120);
await page.click("#bulkApproveBtn");
await page.waitForTimeout(200);
const afterBulk = Number((await page.textContent("#navApprovalCnt")).trim());
ok("批量批准低风险后仅剩 2 条（门禁 + 高风险受保护）", afterBulk === 2, afterBulk);

console.log("\n[3] 跨项目联邦 Inbox（不接管原文件）");
await page.click('[data-act="select-view"][data-view="v-inbox"]');
await page.waitForTimeout(150);
const inboxCards = await page.locator(".rec-card").count();
ok("跨项目 Inbox 聚合 >= 5 条", inboxCards >= 5, inboxCards);
const bodyTxt = await page.textContent(".hub-body");
ok("同时包含 snorkeling 与 hnode-demo 原文件溯源", bodyTxt.includes("snorkeling/INBOX.md") && bodyTxt.includes("hnode-demo/docs/INBOX.md"));
await page.screenshot({ path: path.join(__dirname, "shot-inbox-federated.png") });

console.log("\n[4] Note 视图编辑与 Markdown 预览");
await page.click('[data-act="select-view"][data-view="v-note"]');
await page.waitForTimeout(150);
await page.click('[data-act="note-mode"][data-mode="preview"]');
await page.waitForTimeout(120);
ok("Note Markdown 预览渲染 h1/h2", (await page.locator(".note-preview h1").count()) >= 1);

console.log("\n[5] Hero Bot 双模式抽屉（轻对话 + 遮罩点击关闭 + 一键开 TUI 会话）");
await page.click('[data-act="select-view"][data-view="v-approval"]');
await page.waitForTimeout(120);
await page.click("#wgHeroBtn");
await page.waitForTimeout(180);
ok("右侧 Hero 抽屉打开", await page.isVisible("#heroDrawer"));
await page.fill("#heroChatInput", "帮我复核一下今日阻塞项");
await page.click("#heroChatSendBtn");
await page.waitForTimeout(750);
const streamTxt = await page.textContent(".hd-stream");
ok("Bot 后台静默接话返回回复", streamTxt.includes("已经在后台静默跑完初步核查"));
await page.click("#openTuiToggleBtn");
await page.waitForTimeout(150);
await page.screenshot({ path: path.join(__dirname, "shot-hero-bot-drawer.png") });
const beforeWs = await page.textContent("#wsBlockCnt");
await page.click("#confirmLaunchTuiBtn");
await page.waitForTimeout(200);
const afterWs = await page.textContent("#wsBlockCnt");
ok("打开 TUI 会话后工作区块数增加", beforeWs !== afterWs && afterWs.includes("3 块"), beforeWs + " -> " + afterWs);

console.log("\n[6] Agent 建立新数据源 + 新视图（零硬编码扩展）");
await page.keyboard.press("Escape");
await page.waitForTimeout(120);
await page.click('[data-act="stage-tab"][data-tab="hub"]');
await page.waitForTimeout(120);
await page.click("#demoMountBtn");
await page.waitForTimeout(180);
await page.click('[data-rec="rec-mount-1"][data-key="approve_mount"]');
await page.waitForTimeout(250);
const relNavVisible = await page.isVisible('[data-act="select-view"][data-view="v-release-check"]');
ok("批准挂载后左侧动态长出「🚀 发版检查单」视图", relNavVisible, relNavVisible);
await page.click('[data-act="select-view"][data-view="v-release-check"]');
await page.waitForTimeout(180);
await page.screenshot({ path: path.join(__dirname, "shot-agent-extension.png") });

console.log("\n[7] Text 极速浮窗、数据视角与 1280px 窄窗零横向溢出");
await page.click("#demoTextBtn");
await page.waitForTimeout(150);
await page.click("#wgTextBtn");
await page.waitForTimeout(180);
ok("右侧 Text 极速浮窗打开", await page.isVisible("#textQuickPop"));
const tqTxt = await page.textContent("#textQuickPop");
ok("Text 浮窗可见 Agent 新建的 PendingReview 卡片", tqTxt.includes("CDP 真机样式取证脚本模板"));
await page.click(".layer-scrim");
await page.waitForTimeout(120);
ok("点击外部遮罩收起浮窗", !(await page.isVisible("#textQuickPop")));
await page.click("#modeDataBtn");
await page.waitForTimeout(150);
ok("数据 & Schema 视角正常渲染表格", (await page.locator("table.data-tbl tbody tr").count()) >= 12);

await page.setViewportSize({ width: 1280, height: 800 });
await page.waitForTimeout(120);
const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, barH: document.querySelector(".proto-bar").getBoundingClientRect().height }));
ok("1280px 窄窗零横向溢出且顶栏单行紧凑", ov.sw <= ov.iw && ov.barH <= 40, JSON.stringify(ov));
ok("全程零控制台/页面报错", errs.length === 0, errs);

await browser.close();
if (fails.length) {
  console.error("\nFAILED:\n - " + fails.join("\n - "));
  process.exit(1);
}
console.log("\nALL PROBE ASSERTIONS PASSED!");
