// 临时校验（跑完即删）：简单档人话 / 回执 / 两档截图
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("E:/code/snorkeling/.cache/npm/_npx/e41f203b7505f1fb/node_modules/playwright-core");
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const b = await chromium.launch({
  executablePath: "C:/Users/chemclin/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe",
});
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
const errs = [];
p.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
await p.goto("file:///" + path.join(dir, "index.html").replaceAll("\\", "/"));
await p.waitForTimeout(350);

const say = (k, v) => console.log(`  ${k} = ${JSON.stringify(v)}`);

say("标题", (await p.textContent("#wtitle")).trim());
say("提示条", (await p.textContent("#ehintdefault")).replace(/\s+/g, " ").trim());
say("卡住了 pill 数", await p.locator("#evsolobody .pill", { hasText: "卡住了" }).count().catch(() => 0));
const pills = await p.locator("#evsolobody td").allTextContents();
say("表格首列含卡住了", pills.some((t) => t.includes("卡住了")));
say("人话行", pills.filter((t) => t.includes("在等你决定")).slice(0, 3));
say("动作按钮", await p.locator("#evsolobody [data-act]").allTextContents());
say("派发门两键可见", [
  await p.isVisible('#evsolobody [data-act="goto"]'),
  await p.isVisible('#evsolobody [data-act="dismiss"]'),
]);
say("技术面隐藏", [
  await p.isVisible(".eschema"), await p.isVisible(".vtypebar"), await p.isVisible("#eagent"),
  await p.isVisible("#emsg"), await p.isVisible("#ereset"),
]);
await p.screenshot({ path: path.join(dir, "shot-r2c1-simple.png"), fullPage: true });

// 点「允许」→ 回执写进记录
await p.click('#evsolobody [data-act="goto"]');
await p.waitForTimeout(300);
say("待批计数", (await p.textContent("#epending")).trim());
say("标题(动作后)", (await p.textContent("#wtitle")).trim());
say("回执", await p.locator("#evsolobody .receipt").allTextContents());
await p.screenshot({ path: path.join(dir, "shot-r2c1-simple-after.png"), fullPage: true });

// 切数据档
await p.click("#emode-data");
await p.waitForTimeout(300);
say("数据档 body.simple", await p.evaluate(() => document.body.classList.contains("simple")));
say("数据档 派发门 字面量", await p.locator("#evsolobody .pill", { hasText: "派发门" }).count());
say("数据档 动作文案", await p.locator("#evsolobody [data-act]").allTextContents());
say("数据档 回执隐藏", await p.locator("#evsolobody .receipt:visible").count());
say("数据档 技术面可见", [
  await p.isVisible(".eschema"), await p.isVisible(".vtypebar"), await p.isVisible("#eagent"),
]);
await p.screenshot({ path: path.join(dir, "shot-r2c1-data.png"), fullPage: true });

say("pageerror", errs);
await b.close();
