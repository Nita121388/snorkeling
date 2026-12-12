// 临时校验（跑完即删）：简单档看板视图
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("E:/code/snorkeling/.cache/npm/_npx/e41f203b7505f1fb/node_modules/playwright-core");
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const b = await chromium.launch({ executablePath: "C:/Users/chemclin/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe" });
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
await p.goto("file:///" + path.join(dir, "index.html").replaceAll("\\", "/"));
await p.waitForTimeout(350);
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click('.vt[data-vt="board"]'); await p.waitForTimeout(200);
await p.click("#emode-simple"); await p.waitForTimeout(300);
console.log("cards:", await p.evaluate(() =>
  [...document.querySelectorAll("#evsolobody .ekcard")].map(c => c.textContent.replace(/\s+/g, " ").trim())));
await p.screenshot({ path: path.join(dir, "tmp-r2c1-board.png"), fullPage: true });
await b.close();
