// 临时校验（跑完即删）：逐行逐格提取表格内容
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("E:/code/snorkeling/.cache/npm/_npx/e41f203b7505f1fb/node_modules/playwright-core");
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const b = await chromium.launch({ executablePath: "C:/Users/chemclin/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe" });
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
await p.goto("file:///" + path.join(dir, "index.html").replaceAll("\\", "/"));
await p.waitForTimeout(400);
const head = await p.evaluate(() => [...document.querySelectorAll("#evsolobody thead th")].map(th => th.textContent.trim()));
const hidden = await p.evaluate(() => [...document.querySelectorAll("#evsolobody thead th")].map(th => getComputedStyle(th).display));
const rows = await p.evaluate(() =>
  [...document.querySelectorAll("#evsolobody tbody tr")].map(tr =>
    [...tr.children].map(td => td.textContent.trim()))
);
console.log("HEAD:", head);
console.log("HEAD display:", hidden);
rows.forEach((r, i) => console.log(`ROW${i}:`, JSON.stringify(r)));
await b.close();
