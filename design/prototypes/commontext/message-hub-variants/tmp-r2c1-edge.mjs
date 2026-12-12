// 临时校验（跑完即删）：右缘放大核实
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
const clip = await p.evaluate(() => {
  const r = document.querySelector("#evsolobody table").getBoundingClientRect();
  return { x: Math.max(0, r.right - 560), y: Math.max(0, r.top - 10), width: 560, height: Math.min(500, r.height + 20) };
});
await p.screenshot({ path: path.join(dir, "tmp-r2c1-rightedge.png"), clip });
const btn = await p.evaluate(() => {
  const x = [...document.querySelectorAll('#evsolobody [data-act="edit"]')][0];
  const r = x.getBoundingClientRect();
  return { text: x.textContent, right: r.right, vw: window.innerWidth, cut: r.right > window.innerWidth };
});
console.log(btn);
await b.close();
