// probe.mjs — 交互回归（带断言，失败 exit 1）：node probe.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("E:/code/snorkeling/.cache/npm/_npx/e41f203b7505f1fb/node_modules/playwright-core");

const b = await chromium.launch({
  executablePath: "C:/Users/chemclin/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe",
});
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
const errs = [];
p.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
await p.goto("file:///E:/code/snorkeling/design/prototypes/commontext/message-hub-variants/index.html");
await p.waitForTimeout(350);

const fails = [];
const ok = (name, cond, got) => {
  if (cond) console.log(`  ✓ ${name}` + (got !== undefined ? ` = ${got}` : ""));
  else { fails.push(`${name} (got ${JSON.stringify(got)})`); console.log(`  ✗ ${name} = ${JSON.stringify(got)}`); }
};
const num = async (sel) => Number((await p.textContent(sel)).trim());
const n = (sel) => p.locator(sel).count();

console.log("\n[1] 骨架");
// 产品默认简单档：先锁默认态（切档前断言），再切数据档跑功能回归（原 26 项断言零改动）
ok("默认档 = 简单（body.simple 且 #emode-data 未激活）",
  (await p.evaluate(() => document.body.classList.contains("simple"))) &&
  !(await p.evaluate(() => document.getElementById("emode-data").classList.contains("on"))));
ok("简单档隐藏技术面（.eschema / .vtypebar / #eagent 不可见）",
  !(await p.isVisible(".eschema")) && !(await p.isVisible(".vtypebar")) && !(await p.isVisible("#eagent")));
await p.click("#emode-data"); await p.waitForTimeout(120);   // 功能回归全部在数据档跑
ok("schema 字段", (await n("#efields .fieldrow")) >= 6, await n("#efields .fieldrow"));
ok("实体类型", (await n("#etypes .etype")) === 8, await n("#etypes .etype"));
ok("视图预设", (await n("#evchips .vchip")) === 4, await n("#evchips .vchip"));
ok("视图类型 14 种", (await n("#evtypes .vt")) === 14, await n("#evtypes .vt"));
// 5 = 14 种视图里 5 个预留（date 进 schema 后 calendar 转可用；原 6 是派生化之前的快照数）
ok("预留 5 个", (await n("#evtypes .vt.reserved")) === 5, await n("#evtypes .vt.reserved"));
ok("默认单视图（不是并排）", !(await p.isVisible("#eviews")));

console.log("\n[2] 14 种视图全渲染");
for (const t of ["table","list","feed","board","tree","stat","chart","matrix","calendar","timeline","gallery"]) {
  await p.click(`.vt[data-vt="${t}"]`); await p.waitForTimeout(70);
  ok(t, await p.isVisible("#evsolo"));
}

console.log("\n[3] P0：看板不丢记录（edit 状态也在）");
await p.click('.vt[data-vt="board"]'); await p.waitForTimeout(120);
const total = await num("#ecount");
const cards = await n("#evsolobody .ekcard");
ok("看板卡片数 == 记录数", cards === total, `${cards} vs ${total}`);
ok("看板列数 == status options 数", (await n("#evsolobody .ecol")) === 5, await n("#evsolobody .ecol"));

console.log("\n[4] P0：agent 写入后树形不崩");
await p.click("#eagent"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="tree"]'); await p.waitForTimeout(200);
ok("agent 写入后 tree 可渲染", await p.isVisible("#evsolobody"));
ok("无 pageerror", errs.length === 0, errs);

console.log("\n[5] 审批");
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
const before = await num("#epending");
ok("表格有动作按钮", (await n("#evsolobody [data-act]")) > 0, await n("#evsolobody [data-act]"));
await p.click('#evsolobody [data-act="approve"]'); await p.waitForTimeout(250);
const after = await num("#epending");
ok("同意后待批 -1", after === before - 1, `${before} → ${after}`);

console.log("\n[5.5] R2-C2：详情浮层 + 一张脸墙");
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click('#evsolobody tbody tr:has([data-act])'); await p.waitForTimeout(300);
ok("点行打开浮层", await p.isVisible("#epeek.on"));
ok("浮层有属性行", (await n("#epeek .pkrow")) >= 8, await n("#epeek .pkrow"));
ok("浮层有动作", (await n("#epeek [data-act]")) > 0, await n("#epeek [data-act]"));
await p.keyboard.press("Escape"); await p.waitForTimeout(250);
ok("Esc 关闭浮层", !(await p.isVisible("#epeek.on")));
await p.click("#emode-simple"); await p.waitForTimeout(200);
await p.click('#esimpseg button[data-sv="faces"]'); await p.waitForTimeout(200);
ok("脸墙渲染", (await n(".face")) >= 4, await n(".face"));
const faceTxt = (await p.textContent(".face")).replace(/\s+/g, " ").slice(0, 50);
ok("脸显示 agent 与状态", /正在干活|等你|做完了/.test(faceTxt), faceTxt);
await p.click("#emode-data"); await p.waitForTimeout(200);

console.log("\n[6] 三投影并排（显式开关）");
await p.click("#evpar"); await p.waitForTimeout(150);
ok("并排可见", await p.isVisible("#eviews"));
ok("并排有动作", (await n("#eviews [data-act]")) > 0, await n("#eviews [data-act]"));
await p.click("#evpar"); await p.waitForTimeout(120);
ok("再点回单视图", !(await p.isVisible("#eviews")));

console.log("\n[7] 自定义视图");
await p.click("#evnew"); await p.fill("#evname", "只有笔记");
await p.selectOption("#evtype", "笔记"); await p.selectOption("#evrender", "list");
await p.click("#evsave"); await p.waitForTimeout(150);
ok("视图数 +1", (await n("#evchips .vchip")) === 5, await n("#evchips .vchip"));
ok("筛出 1 条", (await num("#ecount")) === 1, await num("#ecount"));

console.log("\n[8] agent 通信 + 重置");
await p.click('.vchip[data-vid="v-all"]'); await p.waitForTimeout(100);
await p.click("#emsg"); await p.waitForTimeout(1600);
ok("消息记录已生成", (await num("#ecount")) === 10, await num("#ecount"));
await p.click("#ereset"); await p.waitForTimeout(200);
ok("重置还原记录", (await num("#ecount")) === 8, await num("#ecount"));
ok("重置还原视图", (await n("#evchips .vchip")) === 4, await n("#evchips .vchip"));

console.log(`\n${fails.length ? "❌ 失败 " + fails.length + " 项" : "✅ 全部通过"}`);
if (fails.length) { fails.forEach((f) => console.log("   - " + f)); await b.close(); process.exit(1); }
await b.close();
