// screenshot.mjs — 四方案逐个截图：node screenshot.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("E:/code/snorkeling/.cache/npm/_npx/e41f203b7505f1fb/node_modules/playwright-core");
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch({ executablePath: "C:/Users/chemclin/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe" });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto("file:///" + path.join(dir, "index.html").replaceAll("\\", "/"));
for (const v of ["A", "B", "C", "D"]) {
  await page.click(`.tabs button[data-v="${v}"]`);
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(dir, `shot-${v}.png`), fullPage: true });
  console.log("shot", v);
}
await browser.close();
