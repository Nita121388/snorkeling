// probe.mjs — 交互回归：视图切换 / 审批 / agent 写入 / 自定义视图；node probe.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("E:/code/snorkeling/.cache/npm/_npx/e41f203b7505f1fb/node_modules/playwright-core");

const b = await chromium.launch({
  executablePath: "C:/Users/chemclin/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe",
});
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
const errs = [];
p.on("pageerror", (e) => errs.push(String(e).slice(0, 140)));
await p.goto("file:///E:/code/snorkeling/design/prototypes/commontext/message-hub-variants/index.html");
await p.waitForTimeout(300);
const R = { errs };

// 1) schema + 视图 + 类型注册
R.schemaFields = await p.locator("#efields .fieldrow").count();
R.types = await p.locator("#etypes .etype").count();
R.viewChips = await p.locator("#evchips .vchip").count();
R.typeChips = await p.locator("#evtypes .vt").count();
R.reserved = await p.locator("#evtypes .vt.reserved").count();
R.parallel = await p.isVisible("#eviews");

// 2) 逐个视图渲染
for (const t of ["table", "list", "feed", "board", "tree", "stat", "chart", "matrix", "calendar", "timeline", "gallery"]) {
  await p.click(`.vt[data-vt="${t}"]`);
  await p.waitForTimeout(90);
  R[t] = (await p.isVisible("#evsolo")) ? "ok" : "FAIL";
}

// 3) 审批：表格里点同意
await p.click('.vt[data-vt="table"]');
await p.waitForTimeout(120);
R.actsTable = await p.locator("#evsolobody [data-act]").count();
R.pendingBefore = await p.textContent("#epending");
await p.click('#evsolobody [data-act="approve"]');
await p.waitForTimeout(250);
R.pendingAfter = await p.textContent("#epending");

// 4) 三投影里的动作也生效（并排模式）
await p.click("#evpar");
await p.waitForTimeout(150);
R.actsParallel = await p.locator("#eviews [data-act]").count();

// 5) 自定义视图
await p.click("#evnew");
await p.fill("#evname", "只有笔记");
await p.selectOption("#evtype", "笔记");
await p.selectOption("#evrender", "list");
await p.click("#evsave");
await p.waitForTimeout(150);
R.viewChipsAfter = await p.locator("#evchips .vchip").count();
R.noteViewCount = await p.textContent("#ecount");

// 6) agent 写入 + agent 消息
await p.click('.vchip[data-vid="v-all"]');
await p.click("#eagent");
await p.waitForTimeout(150);
R.afterAgentWrite = await p.textContent("#ecount");
await p.click("#emsg");
await p.waitForTimeout(1600);
R.afterAgentMsg = await p.textContent("#ecount");

// 7) 重置
await p.click("#ereset");
R.afterReset = await p.textContent("#ecount");

console.log(JSON.stringify(R, null, 1));
await b.close();
