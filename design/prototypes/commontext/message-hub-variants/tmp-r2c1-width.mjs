// 临时校验（跑完即删）：表格宽度 vs 容器宽度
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
console.log(await p.evaluate(() => {
  const w = document.querySelector("#evsolo .vbody"), t = document.querySelector("#evsolobody table");
  const ths = [...document.querySelectorAll("#evsolobody thead th")].filter(th => getComputedStyle(th).display !== "none");
  return {
    wrapW: w.clientWidth, tableW: t.scrollWidth, overflow: t.scrollWidth - w.clientWidth,
    cols: ths.map(th => [th.dataset.key || th.textContent.trim(), Math.round(th.getBoundingClientRect().width)]),
  };
}));
await b.close();
