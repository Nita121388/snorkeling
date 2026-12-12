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
await p.selectOption("#evtype", "note");   // typeKey：option value = ASCII key，显示仍是中文名 await p.selectOption("#evrender", "list");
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

console.log("\n[9] R5-B1：批量分级 + 计数诚实 + 庆祝诚实 + 浮层收口");
// E 分级：混选含待批派发门 → 首个批量按钮变「先看 N 条权限门」
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click('[data-sel="r1"]'); await p.click('[data-sel="r3"]'); await p.waitForTimeout(100);
const apBtn = p.locator("#ebulkapprove");
ok("混选含派发门 → 按钮变「先看 1 条权限门」", (await apBtn.textContent()).includes("先看 1 条"), await apBtn.textContent());
ok("按钮 data-bulk 切到 gate", (await p.getAttribute("#ebulkapprove", "data-bulk")) === "gate");
await p.click("#ebulkapprove"); await p.waitForTimeout(250);
ok("点 gate 按钮直接打开权限门详情", await p.isVisible("#epeek.on") && (await p.inputValue("#pkname")).includes("派发门"));
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
// 批量计数诚实：幂等跳过也算 skipped，不再虚报 done
await p.click('[data-sel="r3"]');  // 取消门，只留两条提议
await p.click('[data-sel="r2"]'); await p.waitForTimeout(100);
await p.click("#ebulkapprove"); await p.waitForTimeout(250);
ok("首次批量同意：2 条已执行", (await p.textContent("#enotice")).includes("2 条已执行"), (await p.textContent("#enotice")).slice(0, 40));
await p.click('[data-sel="r1"]'); await p.click('[data-sel="r2"]'); await p.waitForTimeout(100);
await p.click("#ebulkapprove"); await p.waitForTimeout(250);
ok("重复批量：0 条已执行（不再虚报）", (await p.textContent("#enotice")).includes("0 条已执行"), (await p.textContent("#enotice")).slice(0, 40));
// 庆祝诚实：全拒绝不说「已继续跑」——端到端逐条拒（R9-B2：直接改 decided.act 是链外改写，哈希链会如实抓到）
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
for (const rid of ["r1", "r2"]) {
  await p.click('#evsolobody tr[data-peek="' + rid + '"]'); await p.waitForTimeout(200);
  await p.click('#epeek [data-act="reject"]'); await p.waitForTimeout(220);
  await p.keyboard.press("Escape"); await p.waitForTimeout(120);
}
await p.click('#evsolobody tr[data-peek="r3"]'); await p.waitForTimeout(200);
await p.click('#epeek [data-act="seen"]'); await p.waitForTimeout(220);   // 派发门「已看过（不授权）」也属回掉家族
await p.keyboard.press("Escape"); await p.waitForTimeout(120);
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="pending"]'); await p.waitForTimeout(150);   // [5.5] 把分段留在了 faces，切回要你批
const celebTxt = (await p.textContent("#evsolobody")).replace(/\s+/g, " ");
ok("全拒绝 → 「都回掉了」而非「已继续跑」", celebTxt.includes("都回掉了") && !celebTxt.includes("已继续跑"), celebTxt.slice(0, 50));
ok("简单档 title 说人话", (await p.evaluate(() => document.title)).includes("今天要你动手的事"));
await p.click("#emode-data"); await p.waitForTimeout(150);
// 浮层收口：scope=p 字段退出编辑器 + 批完立即重建
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click('#evsolobody tbody tr:has([data-act])'); await p.waitForTimeout(300);
ok("浮层不再暴露 status/rev 编辑器", (await n("#epeek [data-pk=\"status\"]")) === 0 && (await n("#epeek [data-pk=\"rev\"]")) === 0);
const revBefore = await p.evaluate(() => Number(document.querySelector("#epeek .pkmeta").textContent.match(/rev (\d+)/)[1]));
await p.click('#epeek [data-act="approve"]'); await p.waitForTimeout(300);
ok("浮层内批完：浮层仍在且显示新裁定", await p.isVisible("#epeek.on") && (await p.textContent("#epeek")).includes("同意 · 人"));
const revAfter = await p.evaluate(() => Number(document.querySelector("#epeek .pkmeta").textContent.match(/rev (\d+)/)[1]));
ok("浮层内 rev 即时更新", revAfter === revBefore + 1, `${revBefore} → ${revAfter}`);
await p.keyboard.press("Escape"); await p.waitForTimeout(200);

console.log("\n[10] R5-B2：键盘流（j/k · Enter · y/n · x · ?）");
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(150);
await p.evaluate(() => document.activeElement && document.activeElement.blur());
ok("游标默认在第一行（可见键盘位置）", await p.isVisible("#evsolobody .krow"));
const kid1 = await p.getAttribute("#evsolobody .krow", "data-peek");
await p.keyboard.press("j"); await p.waitForTimeout(100);
const kid2 = await p.getAttribute("#evsolobody .krow", "data-peek");
ok("j 下移游标", kid1 !== kid2, `${kid1} → ${kid2}`);
await p.keyboard.press("k"); await p.waitForTimeout(100);
ok("k 上移回游标", (await p.getAttribute("#evsolobody .krow", "data-peek")) === kid1);
await p.keyboard.press("Enter"); await p.waitForTimeout(250);
ok("Enter 打开游标行详情", await p.isVisible("#epeek.on"));
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
await p.keyboard.press("x"); await p.waitForTimeout(150);
ok("x 选中游标行（批量条出现）", await p.isVisible("#eacthint.selecting"));
await p.keyboard.press("x"); await p.waitForTimeout(150);
ok("再按 x 取消选中", !(await p.isVisible("#eacthint.selecting")));
const pendK = await num("#epending");
await p.keyboard.press("y"); await p.waitForTimeout(250);
ok("y 直接同意 → 待批 -1", (await num("#epending")) === pendK - 1, `${pendK} → ${await num("#epending")}`);
await p.keyboard.press("?"); await p.waitForTimeout(120);
ok("? 打开键盘小抄", await p.isVisible("#ekbdhelp"));
await p.keyboard.press("?"); await p.waitForTimeout(120);
ok("? 再按收起小抄", !(await p.isVisible("#ekbdhelp")));

console.log("\n[11] R5-B3：决断时刻（全屏单卡）");
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="pending"]'); await p.waitForTimeout(150);
ok("入口可见且排除派发门", (await p.textContent("#estartdecide")).includes("（2）"), await p.textContent("#estartdecide"));
await p.click("#estartdecide"); await p.waitForTimeout(250);
ok("决断覆盖层打开", await p.isVisible("#edecide"));
ok("单卡有进度条", /\d+ \/ \d+/.test(await p.textContent("#edecidecard .dprog")), await p.textContent("#edecidecard .dprog"));
ok("一次只呈现一条（dname 唯一）", (await n("#edecidecard .dname")) === 1);
ok("派发门不进卡流但提示在等", (await p.textContent("#edecidecard .dgate")).includes("1 条卡住的"));
const pendBeforeD = await num("#ependings");
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
ok("Esc 退出且不动数据", !(await p.isVisible("#edecide")) && (await num("#ependings")) === pendBeforeD);
await p.click("#estartdecide"); await p.waitForTimeout(200);
await p.keyboard.press("Enter"); await p.waitForTimeout(250);
ok("Enter 批第一条 → 待批 -1", (await num("#ependings")) === pendBeforeD - 1, `${pendBeforeD} → ${await num("#ependings")}`);
await p.keyboard.press("n"); await p.waitForTimeout(250);
ok("n 拒最后一条 → 过完自动退出", !(await p.isVisible("#edecide")) && (await num("#ependings")) === pendBeforeD - 2);
ok("无可决断时入口隐藏", !(await p.isVisible("#estartdecide")));

console.log("\n[12] R5-B4：信任预算面");
await p.click("#emode-data"); await p.waitForTimeout(150);   // [11] 收尾在简单档，而演示按钮在数据档
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="faces"]'); await p.waitForTimeout(150);
ok("每个 agent 脸都有预算条（人没有）", (await n(".face .fbudget")) === (await n(".face")) - 1, `${await n(".face .fbudget")}/${await n(".face")}`);
const faceTxt2 = (await p.textContent(".faces")).replace(/\s+/g, " ");
ok("预算文案 = 今日自动批 used/max", /今日自动批\s*\d+\/\d+/.test(faceTxt2), faceTxt2.slice(0, 40));
await p.evaluate(() => { const r = RECORDS.find(x => x.id === "r1"); r.status = "done"; r.decided = { by: "人", at: "09:10", act: "approve" }; renderAll(); });
ok("判断质量信号（你批过它 1/1）", (await p.textContent(".faces")).includes("你批过它 1/1"));
await p.click('.face[data-face="steward"]'); await p.waitForTimeout(180);
ok("点脸 → 只看该 agent 的待办", (await p.textContent("#evsolonote")).includes("只看 steward"));
const filTxt = (await p.textContent("#evsolobody")).replace(/\s+/g, " ");
ok("过滤后不含其他 agent", filTxt.includes("steward") && !filTxt.includes("copilot"), filTxt.slice(0, 40));
await p.click("#eclearsrc"); await p.waitForTimeout(150);
ok("× 取消脸部过滤", !(await p.textContent("#evsolonote")).includes("只看"));
await p.click("#emode-data"); await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#etrust"); await p.waitForTimeout(300);
const tb = await p.evaluate(() => {
  const r = RECORDS.filter(x => x.decided && x.decided.via === "trust_budget")[0];
  return r ? { by: r.decided.by, via: r.decided.via, act: r.decided.act, used: TRUST["steward"].used } : null;
});
ok("预算自动批：审计写 agent:steward + via=trust_budget", !!tb && tb.by === "agent:steward" && tb.via === "trust_budget" && tb.act === "approve", JSON.stringify(tb));
ok("预算 used 自增 3→4", !!tb && tb.used === 4, tb && tb.used);
ok("回执说明剩余额度", (await p.textContent("#enotice")).includes("剩 6 条"), (await p.textContent("#enotice")).slice(0, 40));
await p.evaluate(() => { Object.keys(TRUST).forEach(k => { TRUST[k].used = TRUST[k].max; }); renderAll(); });
const pendX = await num("#epending");
await p.click("#etrust"); await p.waitForTimeout(250);
ok("额度耗尽 → 不再自动批（降回只能提议）", (await num("#epending")) === pendX && (await p.textContent("#enotice")).includes("额度用完"));
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="faces"]'); await p.waitForTimeout(150);
ok("耗尽的脸出「+3」按钮", (await n(".face .fb-add")) >= 1, await n(".face .fb-add"));
await p.click('[data-budget-add="copilot"]'); await p.waitForTimeout(200);
ok("+3 = 预算上限 10→13", (await p.evaluate(() => TRUST.copilot.max)) === 13, await p.evaluate(() => TRUST.copilot.max));

console.log("\n[13] R6-B1：决断卡诚实性 + a11y 硬伤");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="pending"]'); await p.waitForTimeout(150);
await p.click("#estartdecide"); await p.waitForTimeout(250);
ok("决断卡是 dialog 且焦点收进卡内", (await p.getAttribute("#edecide", "role")) === "dialog" &&
  (await p.evaluate(() => document.activeElement && document.activeElement.id)) === "edecidecard");
const prog1 = (await p.textContent("#edecidecard .dprog")).trim();
await p.keyboard.press(" "); await p.waitForTimeout(150);
ok("Space 不再静默跳过（留给原生按钮激活）", (await p.textContent("#edecidecard .dprog")).trim() === prog1 && await p.isVisible("#edecide"), prog1);
// rev 冲突：卡片按钮带旧 rev，并发写后点击 → 留在原卡不假装处理
await p.evaluate(() => { var r = currentDecide(); r.rev = (r.rev || 1) + 1; });   // 模拟并发写且不刷新卡片
await p.click('#edecidecard [data-dact]'); await p.waitForTimeout(300);
ok("rev 冲突：留在原卡不推进", await p.isVisible("#edecide") &&
  (await p.textContent("#edecidecard .dprog")).trim() === prog1);
ok("冲突提示可见", (await p.textContent("#enotice")).includes("记录已变更"));
ok("冲突后卡片刷新到新 rev", (await p.evaluate(() => Number(document.querySelector('#edecidecard [data-dact]').dataset.rev))) ===
  (await p.evaluate(() => currentDecide().rev)));
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
await p.click("#estartdecide"); await p.waitForTimeout(250);
await p.keyboard.press("ArrowRight"); await p.waitForTimeout(150);
ok("→ 跳过会标记（不是消失）", (await p.textContent("#edecidecard .dprog")).includes("跳过"));
await p.keyboard.press("ArrowLeft"); await p.waitForTimeout(150);
ok("← 回到上一条", !(await p.textContent("#edecidecard .dprog")).includes("跳过 1"));
await p.keyboard.press("ArrowRight"); await p.waitForTimeout(150);
await p.keyboard.press("ArrowRight"); await p.waitForTimeout(300);
ok("全跳过：诚实回执不说完成", (await p.textContent("#enotice")).includes("都跳过了"), (await p.textContent("#enotice")).slice(0, 40));
ok("全跳过：不出现庆祝态", !(await p.textContent("#evsolobody")).includes("都处理完了"));

console.log("\n[14] R6-B2：提议即 Patch（字段级 diff）");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click('#evsolobody tr[data-peek="r1"]'); await p.waitForTimeout(300);
ok("浮层：待批提议的字段变只读 diff（不再是编辑器）", (await n("#epeek .pkdiff")) >= 1 &&
  (await n("#epeek [data-pk=\"sum\"]")) === 0, `${await n("#epeek .pkdiff")} diff / ${await n("#epeek [data-pk=\"sum\"]")} editor`);
ok("旧值划线 + 新值高亮", (await p.textContent("#epeek .pkdiff .dold")).includes("spawn 后") &&
  (await p.textContent("#epeek .pkdiff .dnew")).includes("spawn 前设"));
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
await p.click('#evsolobody tr[data-peek="r4"]'); await p.waitForTimeout(300);
ok("无 patch 记录照旧给编辑器", (await n("#epeek .pkdiff")) === 0 && (await n("#epeek [data-pk]")) >= 6, `${await n("#epeek .pkdiff")} diff / ${await n("#epeek [data-pk]")} editor`);
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click("#estartdecide"); await p.waitForTimeout(250);
ok("决断卡带迷你 diff", (await n("#edecidecard .ddiff .drow")) >= 1, await n("#edecidecard .ddiff .drow"));
ok("决断卡 diff 有旧值与新值", (await p.textContent("#edecidecard .ddiff")).includes("→"));
await p.keyboard.press("Escape"); await p.waitForTimeout(200);

console.log("\n[15] R6-B3：决断仪式（变率奖励）+ 回执/庆祝诚实");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
// 回执诚实：同意说后果，已读不邀功
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click('#evsolobody tr[data-peek="r1"] [data-act="approve"]'); await p.waitForTimeout(250);
ok("同意回执带后果", (await p.textContent("#evsolobody")).includes("会照做"));
// 决断仪式：两轮同规模，第二轮出现「上一轮」对比
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click("#estartdecide"); await p.waitForTimeout(250);
await p.keyboard.press("Enter"); await p.waitForTimeout(250);
await p.keyboard.press("n"); await p.waitForTimeout(400);
ok("决断后留下本轮摘要（不闪退）", (await p.textContent("#evsolonote")).includes("这轮定了"), (await p.textContent("#evsolonote")).slice(0, 40));
ok("摘要带耗时秒数", /\d+ 秒/.test(await p.textContent("#evsolonote")));
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click("#estartdecide"); await p.waitForTimeout(250);
await p.keyboard.press("Enter"); await p.waitForTimeout(250);
await p.keyboard.press("n"); await p.waitForTimeout(400);
ok("同规模对比出现「上一轮」", (await p.textContent("#evsolonote")).includes("上一轮"), (await p.textContent("#evsolonote")).slice(0, 50));
// 判断质量：从不拒不是满分
await p.evaluate(() => {
  ["r1", "r6", "r7"].forEach(id => {
    const r = RECORDS.find(x => x.id === id);
    if (r && !r.decided) r.decided = { by: "人", at: "10:00", act: "approve" };
  });
  renderAll();
});
await p.click('#esimpseg button[data-sv="faces"]'); await p.waitForTimeout(200);
ok("从不拒 → 「你几乎没拒过它」", (await p.textContent(".faces")).includes("你几乎没拒过它"));

console.log("\n[16] R7-B1：裁定链（decides[] + 日期）+ 拒绝理由即数据");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click('#evsolobody tr[data-peek="r1"]'); await p.waitForTimeout(250);
await p.click('#epeek [data-act="reject"]'); await p.waitForTimeout(250);
const r1chain = await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r1");
  return { n: (r.decides || []).length, act: r.decided && r.decided.act, hasTs: typeof (r.decided || {}).ts === "number", d: (r.decided || {}).d };
});
ok("裁定写入 decides 链", r1chain.n === 1 && r1chain.act === "reject", JSON.stringify(r1chain));
ok("裁定带毫秒时间戳", r1chain.hasTs === true);
ok("裁定带 ISO 日期（周回看可算）", /^\d{4}-\d{2}-\d{2}$/.test(r1chain.d || ""), r1chain.d);
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// 第二次裁定不能抹掉第一次（单槽覆盖 = R7 修复的地基裂缝）
await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r1");
  r.decides.push({ by: "人", at: "10:02", act: "approve", d: "2026-12-13", ts: Date.now() });
  r.decided = r.decides[r.decides.length - 1];
  renderAll();
});
await p.click('#evsolobody tr[data-peek="r1"]'); await p.waitForTimeout(250);
ok("变更历史显示全部裁定（不覆盖）", (await p.textContent("#epeek .pkhist")).includes("第 2 次"), (await p.textContent("#epeek .pkhist")).slice(0, 50));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// 拒因 chip：有历史拒因 → 点选即带理由拒绝；首拒不给 chip（零负担）
await p.evaluate(() => {
  // 历史拒因用一条「数据诚实」的演示记录带出（R9-B2：直接改已入链条目的 note 是链外改写，哈希链会抓到）
  RECORDS.unshift({ id: "t0", name: "⚡ 曾被拒的 lessons", type: "proposal", src: "steward", status: "read",
    sum: "旧事", time: "08:00", date: "2026-12-12", rev: 2, tags: [], ai: true,
    decides: [{ by: "人", at: "08:05", act: "reject", note: "阈值别动", d: "2026-12-12", ts: 1 }] });
  RECORDS.unshift({ id: "t1", name: "⚡ 再提 lessons", type: "proposal", src: "steward", status: "pending",
    sum: "GOMEMLIMIT 要在 spawn 前设", time: "刚刚", date: "2026-12-13", rev: 1, tags: [], ai: true });
  renderAll();
});
await p.click('#evsolobody tr[data-peek="t1"]'); await p.waitForTimeout(250);
ok("有历史拒因 → 浮层出现拒因 chip", (await n("#epeek .rchip")) >= 1, await n("#epeek .rchip"));
await p.click('#epeek .rchip'); await p.waitForTimeout(300);
const t1 = await p.evaluate(() => { const r = RECORDS.find(x => x.id === "t1"); return r.decided || null; });
ok("点 chip = 带理由拒绝（理由进 decided.note）", !!t1 && t1.act === "reject" && t1.note === "阈值别动", JSON.stringify(t1));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
await p.evaluate(() => {
  RECORDS.unshift({ id: "t2", name: "⚡ 全新提议", type: "proposal", src: "codex", status: "pending",
    sum: "新事", time: "刚刚", date: "2026-12-13", rev: 1, tags: [], ai: false });
  renderAll();
});
await p.click('#evsolobody tr[data-peek="t2"]'); await p.waitForTimeout(250);
ok("首拒（无历史拒因）不给 chip", (await n("#epeek .reasonrow")) === 0);
await p.click('#epeek [data-act="reject"]'); await p.waitForTimeout(250);
const t2 = await p.evaluate(() => RECORDS.find(x => x.id === "t2").decided);
ok("首拒仍是一键拒（无理由也放行）", !!t2 && t2.act === "reject" && !t2.note, JSON.stringify(t2));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// 预算消费审计：TRUST.log
await p.click("#etrust"); await p.waitForTimeout(300);
const trlog = await p.evaluate(() => (TRUST.copilot.log || []).length);
ok("预算消费留痕（TRUST.log）", trlog >= 1, trlog);
// 决断卡拒因 chip：带理由拒后进审计链
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r2");
  r.decides = [{ by: "人", at: "09:00", act: "reject", note: "晨报别太早", d: "2026-12-12", ts: 1 }];
  r.decided = r.decides[0];
  renderAll();
});
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="pending"]'); await p.waitForTimeout(150);
await p.click("#estartdecide"); await p.waitForTimeout(250);
await p.keyboard.press("ArrowRight"); await p.waitForTimeout(250);   // 跳过 r1（steward 无拒因历史），到 r2（copilot）
ok("决断卡出现拒因 chip", (await n("#edecidecard .rchip")) >= 1, await n("#edecidecard .rchip"));
await p.click('#edecidecard .rchip'); await p.waitForTimeout(300);
const dnote = await p.evaluate(() => RECORDS.filter(r => r.decided && r.decided.note === "晨报别太早" && r.decided.act === "reject").length);
ok("决断卡点 chip = 带理由拒并推进", dnote >= 1, dnote);
await p.keyboard.press("Escape"); await p.waitForTimeout(200);

console.log("\n[17] R7-B2：提议指纹 + 重提计数 + 批后回访");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
// 先拒 r1（带 _patch 指纹），agent 再换名字重提同一件事
await p.click('#evsolobody tr[data-peek="r1"]'); await p.waitForTimeout(250);
await p.click('#epeek [data-act="reject"]'); await p.waitForTimeout(300);
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
for (let i = 0; i < 4; i++) { await p.click("#eagent"); await p.waitForTimeout(90); }   // 第 4 条 = 同指纹重提
const reprop = await p.evaluate(() => {
  const r = RECORDS.find(x => (x.reprop || 0) >= 2);
  return r ? { recId: r.id, reprop: r.reprop, supersedes: r.supersedes, pending: r.status } : null;
});
ok("同指纹重提被认出（reprop≥2 + supersedes 指向被拒记录）", !!reprop && reprop.reprop >= 2 && reprop.supersedes === "r1" && reprop.pending === "pending", JSON.stringify(reprop));
ok("表格行带「第N次」徽标", (await p.textContent("#evsolobody")).includes("第2次"));
ok("重提记录浮层历史链回被拒记录", await (async () => {
  await p.click('#evsolobody tr[data-peek="' + reprop.recId + '"]'); await p.waitForTimeout(250);
  return (await p.textContent("#epeek .pkhist")).includes("次提");
})());
ok("重提记录继承同一 _patch diff", await p.evaluate(() => {
  const r = RECORDS.find(x => x.reprop >= 2);
  return !!(r._patch && r._patch.sum && r._patch.sum.to === "GOMEMLIMIT 要在 spawn 前设");
}));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// 脸墙：它在等你说清楚为什么
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="faces"]'); await p.waitForTimeout(200);
ok("脸墙：重提提示「等你说清楚为什么」", (await p.textContent(".faces")).includes("等你说清楚为什么"));
// 回访：它自己搞定了（显式演示，不伪造时间）
await p.click("#emode-data"); await p.waitForTimeout(150);
await p.click("#eresolve"); await p.waitForTimeout(250);
ok("自解记录生成（_resolvedFrom 链回被拒记录）", await p.evaluate(() => RECORDS.some(x => x._resolvedFrom === "r1" && x.src === "steward")));
ok("自解记录不冒充待办（status=done）", await p.evaluate(() => RECORDS.every(x => !x._resolvedFrom || x.status !== "pending")));
await p.click("#emode-simple"); await p.waitForTimeout(150);
ok("脸墙浮「上次你拒绝的它自己搞定了」", (await p.textContent(".faces")).includes("上次你拒绝的它自己搞定了"));
// 点 badge → 开自解记录 + 阅后即焚
await p.click(".fregret"); await p.waitForTimeout(300);
ok("点回访 badge 开自解记录（历史链可见）", (await p.isVisible("#epeek.on")) && (await p.textContent("#epeek .pkhist")).includes("没再麻烦你"));
ok("阅后即焚：看过一次后 badge 消失", !(await p.textContent(".faces")).includes("上次你拒绝的它自己搞定了"));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);

console.log("\n[18] R7-B3：Ctrl+K 命令面板");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(150);
await p.keyboard.press("Control+k"); await p.waitForTimeout(220);
ok("Ctrl+K 打开面板（修饰键守卫之前接线）", await p.isVisible("#epalette"));
ok("面板列出条目", (await n("#epallist .palitem")) >= 5, await n("#epallist .palitem"));
ok("焦点收进搜索框", await p.evaluate(() => document.activeElement && document.activeElement.id === "epalq"));
// 中文 fuzzy：搜「写入」命中记录
await p.fill("#epalq", "写入"); await p.waitForTimeout(180);
ok("中文子串搜索命中记录", (await p.textContent("#epallist")).includes("写入"));
// 动作项：绑当前游标记录（y/n 的替代入口）
await p.fill("#epalq", "同意"); await p.waitForTimeout(180);
ok("搜「同意」出现动作项（绑游标记录）", (await p.textContent("#epallist")).includes("同意") && (await p.textContent("#epallist")).includes("动作"));
// 面板打开时 y/n 让路（不能被面板拆穿为裁定）
const pendPre = await p.evaluate(() => RECORDS.filter(r => r.status === "pending").length);
await p.fill("#epalq", ""); await p.waitForTimeout(120);
await p.keyboard.type("y"); await p.waitForTimeout(180);
ok("面板内按 y = 输入字母，不触发同意", (await p.inputValue("#epalq")) === "y" &&
  (await p.evaluate(() => RECORDS.filter(r => r.status === "pending").length)) === pendPre);
// Esc 关闭 + 焦点还原
await p.keyboard.press("Escape"); await p.waitForTimeout(180);
ok("Esc 关闭面板且焦点不留在隐藏面板", !(await p.isVisible("#epalette")) &&
  (await p.evaluate(() => document.activeElement && document.activeElement.id !== "epalq")));
// 简单档：词条收窄（搜不到视图）
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.keyboard.press("Control+k"); await p.waitForTimeout(200);
await p.fill("#epalq", "视图"); await p.waitForTimeout(180);
ok("简单档不出现视图/schema 技术词条", !(await p.textContent("#epallist")).includes("视图"), (await p.textContent("#epallist")).slice(0, 30));
// ★空查询即队列：首项 = 开始决断，Enter 两键进决断
await p.fill("#epalq", ""); await p.waitForTimeout(180);
ok("空查询首项 = 开始决断", (await p.textContent("#epallist .palitem")).includes("开始决断"));
await p.keyboard.press("Enter"); await p.waitForTimeout(280);
ok("Enter 执行首项 → 决断卡打开", await p.isVisible("#edecide"));
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
ok("入口按钮可见（触屏也有入口）", await p.isVisible("#epalfind"));
await p.click("#emode-data"); await p.waitForTimeout(120);

console.log("\n[19] R7-B4：预算校准仪式（回看 + 重定价）");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#etrust"); await p.waitForTimeout(300);   // 自动批消化 r1（steward）
ok("自动批带 via=trust_budget 且未回看", await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r1");
  return !!(r.decides || []).some(d => d.via === "trust_budget" && !d.review);
}));
// 清空 pending（含门）→ 简单档庆祝态出现回看入口
await p.evaluate(() => {
  RECORDS.forEach(r => { if (r.status === "pending") { r.status = "read"; if (!r.decided) r.decided = { by: "人", at: "00:00", act: "dismiss" }; } });
  renderAll();
});
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="pending"]'); await p.waitForTimeout(180);
ok("庆祝态出现「回看它替你定的」入口（只挂庆祝态尾巴，不 nagging）", (await p.textContent("#evsolobody")).includes("回看它替你定的"));
await p.click("#estartreview"); await p.waitForTimeout(250);
ok("回看卡打开（全屏单卡，复用决断卡骨架）", await p.isVisible("#ereview"));
ok("回看卡显示自动批记录", (await p.textContent("#ereviewcard")).includes("lessons"));
await p.keyboard.press("Enter"); await p.waitForTimeout(300);   // Enter = 这条值
ok("标「值」后回看结束", !(await p.isVisible("#ereview")));
ok("标「值」→ 回看落进 trust_budget 条目，额度不动", await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r1");
  return r.decides.some(d => d.via === "trust_budget" && d.review === "ok") && TRUST.steward.max === 10;
}));
ok("回看完 → 庆祝态不再出现回看入口", !(await p.textContent("#evsolobody")).includes("回看它替你定的"));
// 标「不值」→ 重定价（额度 -1，log 留痕）
await p.click("#emode-data"); await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#etrust"); await p.waitForTimeout(300);
await p.evaluate(() => {
  RECORDS.forEach(r => { if (r.status === "pending") { r.status = "read"; if (!r.decided) r.decided = { by: "人", at: "00:00", act: "dismiss" }; } });
  renderAll();
});
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click("#estartreview"); await p.waitForTimeout(250);
await p.keyboard.press("2"); await p.waitForTimeout(300);   // 2 = 这条不值
const reprice = await p.evaluate(() => ({
  max: TRUST.steward.max,
  logged: (TRUST.steward.log || []).some(x => x.kind === "repricing"),
  review: RECORDS.find(x => x.id === "r1").decides.some(d => d.via === "trust_budget" && d.review === "bad"),
  inChain: RECORDS.find(x => x.id === "r1").decides.some(d => d.act === "review_bad"),
}));
ok("标「不值」→ 额度重定价 10→9（教会系统你的价格，不是惩罚）", reprice.max === 9, JSON.stringify(reprice));
ok("重定价进 TRUST.log 审计", reprice.logged === true);
ok("回看裁定落进 decides 链（审计不破例）", reprice.inChain === true && reprice.review === true);

console.log("\n[20] R8-B1：写侧收口 + 盲批删除 + 通道审计 + 指纹计数诚实");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
// ① 已批记录不能被拒因 chip 二次裁定（写侧校验 def.when）
await p.evaluate(() => {   // 先造一条 steward 的被拒记录（有拒因），让 r1 的浮层长出拒因 chip
  const d = { by: "人", at: "09:05", act: "reject", note: "阈值别动", d: "2026-12-12", ts: 1 };
  RECORDS.unshift({ id: "z1", name: "⚡ 旧的 steward 提议", type: "proposal", src: "steward", status: "read", sum: "旧事",
    time: "09:00", date: "2026-12-12", rev: 2, tags: [], ai: true, decides: [d], decided: d });
  renderAll();
});
await p.click('#evsolobody tr[data-peek="r1"]'); await p.waitForTimeout(250);
await p.click('#epeek [data-act="approve"]'); await p.waitForTimeout(300);
await p.keyboard.press("Escape"); await p.waitForTimeout(120);
await p.click('#evsolobody tr[data-peek="r1"]'); await p.waitForTimeout(250);
ok("已批记录仍出现拒因 chip（UI 不藏）", (await n("#epeek .rchip")) >= 1, await n("#epeek .rchip"));
await p.click('#epeek .rchip'); await p.waitForTimeout(300);
const r1state = await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r1");
  return { n: r.decides.length, status: r.status, notice: document.getElementById("enotice").textContent };
});
ok("点 chip 被写侧拦住（decides 不多一条，状态不变）", r1state.n === 1 && r1state.status === "done", JSON.stringify(r1state));
ok("拦截提示说清「不能」（不静默）", r1state.notice.includes("不能"), r1state.notice);
await p.keyboard.press("Escape"); await p.waitForTimeout(120);
// ② palette 无游标不出动作项（删 cand[0] 盲批回退）
await p.click('.vt[data-vt="stat"]'); await p.waitForTimeout(200);
await p.evaluate(() => { kbdRowId = null; });
await p.keyboard.press("Control+k"); await p.waitForTimeout(200);
await p.fill("#epalq", "同意"); await p.waitForTimeout(180);
ok("无游标时 palette 不出动作项（不盲批）", !(await p.textContent("#epallist")).includes("动作"), (await p.textContent("#epallist")).slice(0, 40));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// ③ 批量与键盘代批进审计链（via 可区分：keyboard / batch+batchId）
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(150);
await p.evaluate(() => {
  ["k1", "k2"].forEach((id, i) => RECORDS.push({ id, name: "⚡ 通道测试 " + (i + 1), type: "proposal", src: "codex",
    status: "pending", sum: "x", time: "刚刚", date: "2026-12-13", rev: 1, tags: [], ai: false }));
  renderAll();
});
await p.evaluate(() => { kbdRowId = "k1"; paintKbd(); });
await p.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
await p.keyboard.press("y"); await p.waitForTimeout(250);
const kb = await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "k1");
  return r.decided ? { via: r.decided.via, act: r.decided.act } : null;
});
ok("键盘代批写 via=keyboard", kb && kb.via === "keyboard" && kb.act === "approve", JSON.stringify(kb));
await p.click('[data-sel="k2"]'); await p.waitForTimeout(100);
await p.click("#ebulkapprove"); await p.waitForTimeout(300);
const batch = await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "k2");
  return r.decided ? { via: r.decided.via, batchId: r.decided.batchId } : null;
});
ok("批量代批写 via=batch + batchId", batch && batch.via === "batch" && !!batch.batchId, JSON.stringify(batch));
// ④ reset 清 decide 队列（决断中重置不留僵尸卡）
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click("#estartdecide"); await p.waitForTimeout(250);
ok("决断卡打开", await p.isVisible("#edecide"));
// 决断中遮罩挡住底层按钮——真实路径是经 Ctrl+K 面板切档后执行「重置」（R8 一致性师指出的叠开路径；简单档 palette 无重置词条，先切数据档）
await p.keyboard.press("Control+k"); await p.waitForTimeout(200);
await p.fill("#epalq", "数据档"); await p.waitForTimeout(180);
await p.keyboard.press("Enter"); await p.waitForTimeout(250);
ok("决断中面板可切档（卡片仍开）", await p.isVisible("#edecide"));
await p.keyboard.press("Control+k"); await p.waitForTimeout(200);
await p.fill("#epalq", "重置"); await p.waitForTimeout(180);
await p.keyboard.press("Enter"); await p.waitForTimeout(300);
ok("决断中重置 → 决断卡不残留", !(await p.isVisible("#edecide")));
// ⑤ 指纹计数不少报：同指纹连提两次 → 第 3 次
await p.click("#emode-data"); await p.waitForTimeout(150);   // ④ 收尾在简单档（palette 重置），演示按钮与视图条都在数据档
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click('#evsolobody tr[data-peek="r1"]'); await p.waitForTimeout(200);
await p.click('#epeek [data-act="reject"]'); await p.waitForTimeout(250);
await p.keyboard.press("Escape"); await p.waitForTimeout(120);
for (let i = 0; i < 8; i++) { await p.click("#eagent"); await p.waitForTimeout(70); }
ok("同指纹连续重提 → 计数 2、3（不少报）", await p.evaluate(() => {
  const rs = RECORDS.filter(x => (x.reprop || 0) >= 2).map(x => x.reprop).sort();
  return rs.length >= 2 && rs[0] === 2 && rs[rs.length - 1] === 3;
}), await p.evaluate(() => RECORDS.filter(x => (x.reprop || 0) >= 2).map(x => x.reprop).join(",")));

console.log("\n[21] R8-B2：goto 语义拆分（authorize/seen）+ 通知脱敏");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
// seen：看过但不授权 → read（不再直接落 done）
await p.click('#evsolobody tr[data-peek="r3"]'); await p.waitForTimeout(250);
ok("派发门动作拆为「放行 / 已看过（不授权）」", (await p.textContent("#epeek")).includes("放行") && (await p.textContent("#epeek")).includes("已看过（不授权）"));
await p.click('#epeek [data-act="seen"]'); await p.waitForTimeout(300);
const seenState = await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r3");
  return { status: r.status, act: r.decided && r.decided.act };
});
ok("已看过（不授权）→ status=read（不再丢活到 done）", seenState.status === "read" && seenState.act === "seen", JSON.stringify(seenState));
await p.keyboard.press("Escape"); await p.waitForTimeout(120);
// authorize：放行 → done + 回执
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('#evsolobody tr[data-peek="r3"]'); await p.waitForTimeout(250);
await p.click('#epeek [data-act="authorize"]'); await p.waitForTimeout(300);
const authState = await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r3");
  return { status: r.status, act: r.decided && r.decided.act };
});
ok("放行 → done + decided.act=authorize", authState.status === "done" && authState.act === "authorize", JSON.stringify(authState));
ok("放行回执「已放行 · 继续跑了」", (await p.textContent("#evsolobody")).includes("已放行"));
await p.keyboard.press("Escape"); await p.waitForTimeout(120);
// 通知脱敏：gatebar 不透内容原文（锁屏通知同模板）
await p.click("#emode-simple"); await p.waitForTimeout(150);
const gb = (await p.textContent("#egatebar")).replace(/\s+/g, " ");
ok("gatebar 只说「有事等你」（不透内容原文）", gb.includes("等你说句话") && !gb.includes("waiting") && !gb.includes("目录信任"), gb);
ok("gatebar 保留「去看看」入口", gb.includes("去看看"));

console.log("\n[22] R8-B3：语音批复复述确认层（识别错误不静默）");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
// 复述确认：识别结果先回显，确认才落笔
await p.evaluate(() => { kbdRowId = "r1"; paintKbd(); });
await p.click("#evoice"); await p.waitForTimeout(200);
ok("识别结果先回显（复述确认条）", (await p.isVisible("#evoicebar.on")) && (await p.textContent("#evoicebar")).includes("识别为"));
ok("未确认前不落笔", await p.evaluate(() => { const r = RECORDS.find(x => x.id === "r1"); return !r.decided; }));
await p.click("[data-voice-ok]"); await p.waitForTimeout(300);
const vb = await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r1");
  return r.decided ? { via: r.decided.via, conf: typeof r.decided.confidence, status: r.status } : null;
});
ok("确认后落笔 via=voice + confidence（识别置信度进审计链）", vb && vb.via === "voice" && vb.conf === "number" && vb.status === "done", JSON.stringify(vb));
ok("确认后确认条消失", !(await p.isVisible("#evoicebar.on")));
ok("语音批进回看队列（可校准）", await p.evaluate(() => unreviewedAuto().length >= 1));
// 取消路径：不确认不落笔
await p.click("#ereset"); await p.waitForTimeout(200);
await p.evaluate(() => { kbdRowId = "r2"; paintKbd(); });
await p.click("#evoice"); await p.waitForTimeout(200);
await p.click("[data-voice-cancel]"); await p.waitForTimeout(200);
ok("取消 → 不落笔（识别错误不静默成裁定）", await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r2");
  return r.status === "pending" && !r.decided;
}));
// 无游标拒绝盲批
await p.click("#ereset"); await p.waitForTimeout(200);
await p.evaluate(() => { kbdRowId = null; });
await p.click("#evoice"); await p.waitForTimeout(200);
ok("无游标语音批被拒（不盲批）", !(await p.isVisible("#evoicebar.on")) && (await p.evaluate(() => !RECORDS.some(x => x.decided))));

console.log("\n[23] R9-B1：修两真 bug + 四入口 via + 预算扣费收口");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
// ② 预算扣费只在成功后：消息没有「同意」动作 → etrust 不扣额度也不记消费
// （消息池全局轮转：[8] 已用 pool[0] steward，这里拿到 pool[1] copilot——有预算但无「同意」动作，正好走失败分支）
await p.click("#emsg"); await p.waitForTimeout(60);   // 消息还在 pending，排在最前
await p.click("#etrust"); await p.waitForTimeout(250);
ok("批不了的动作不扣额度（steward 仍 3）", (await p.evaluate(() => TRUST["steward"].used)) === 3, await p.evaluate(() => TRUST["steward"].used));
ok("不静默：提示「额度没扣」", (await p.textContent("#enotice")).includes("额度没扣"), (await p.textContent("#enotice")).slice(0, 30));
// ① #emsg 回执走 runAction（decides 有条目 + rev+1 + via=msg_ack），不再裸改 status
await p.click("#emsg"); await p.waitForTimeout(1700);
const ack = await p.evaluate(() => {
  const m = RECORDS.find(x => x.type === "msg");
  return m ? { status: m.status, rev: m.rev, act: m.decided && m.decided.act, via: m.decided && m.decided.via,
               chain: Array.isArray(m.decides) ? m.decides.length : 0 } : null;
});
ok("回执走 runAction：decides 有 msg_ack 条目 + rev 递增", ack && ack.status === "done" && ack.act === "msg_ack" && ack.via === "msg_ack" && ack.chain === 1 && ack.rev === 2, JSON.stringify(ack));
ok("回执动作不出 UI 按钮（hidden 只给机器通道）", !(await p.textContent("#evsolobody")).includes("投递回执"));
// ③ TRUST 懒授予默认 0：未知 agent 无凭据不发额度
ok("新 agent 默认 0 额度（授权须留痕）", (await p.evaluate(() => budgetOf("陌生agent").max)) === 0);
// ④ paintKbd 清游标：stat 视图里 y 不对不可见记录落笔
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click('#evsolobody tr[data-peek="r1"]'); await p.waitForTimeout(180);
await p.keyboard.press("Escape"); await p.waitForTimeout(120);
await p.click('.vt[data-vt="stat"]'); await p.waitForTimeout(180);
ok("无 [data-peek] 视图里游标被清空", (await p.evaluate(() => kbdRowId)) === null);
await p.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
await p.keyboard.press("y"); await p.waitForTimeout(200);
ok("stat 视图按 y 不对不可见记录落笔", await p.evaluate(() => { const r = RECORDS.find(x => x.id === "r1"); return r.status === "pending" && !r.decided; }));
// ⑤ 四入口 via 可区分：click / decide / palette
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click('#evsolobody tr[data-peek="r1"]'); await p.waitForTimeout(200);
await p.click('#epeek [data-act="approve"]'); await p.waitForTimeout(250);
ok("浮层手点写 via=click", (await p.evaluate(() => { const d = RECORDS.find(x => x.id === "r1").decided; return d && d.via; })) === "click");
await p.keyboard.press("Escape"); await p.waitForTimeout(120);
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click("#estartdecide"); await p.waitForTimeout(250);
await p.keyboard.press("1"); await p.waitForTimeout(250);
ok("决断卡写 via=decide", await p.evaluate(() => RECORDS.some(x => x.decided && x.decided.via === "decide")));
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click('#evsolobody tr[data-peek="r1"]'); await p.waitForTimeout(180);
await p.keyboard.press("Escape"); await p.waitForTimeout(120);
await p.keyboard.press("Control+k"); await p.waitForTimeout(200);
await p.fill("#epalq", "同意"); await p.waitForTimeout(180);
await p.keyboard.press("Enter"); await p.waitForTimeout(250);
ok("palette 写 via=palette", (await p.evaluate(() => { const d = RECORDS.find(x => x.id === "r1").decided; return d && d.via; })) === "palette");

console.log("\n[24] R9-B2：单一提交闸 + prevHash 哈希链 + 裸写收口");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
// ① 创世锚：条目 0 = genesis + 种子快照哈希；整链自校验
const g = await p.evaluate(() => ({
  act: LEDGER[0].act,
  snapLen: (LEDGER[0].snapshotHash || "").length,
  verify: verifyLedger(),
}));
ok("创世锚住种子快照（条目 0 = genesis + 32位哈希）", g.act === "genesis" && g.snapLen === 32, JSON.stringify({ act: g.act, snapLen: g.snapLen }));
ok("整链自校验通过", g.verify.ok === true, JSON.stringify(g.verify));
// ② 裁定进链：etrust 自动批 r1 → 条目带 seq/prevHash/hash，链可校验
await p.click("#etrust"); await p.waitForTimeout(300);
const ch = await p.evaluate(() => {
  const d = RECORDS.find(x => x.id === "r1").decided;
  return { act: d.act, seq: typeof d.seq, prev: (d.prevHash || "").length, hash: (d.hash || "").length, verify: verifyLedger() };
});
ok("裁定条目带 seq/prevHash/hash（进链）", ch.act === "approve" && ch.seq === "number" && ch.prev === 32 && ch.hash === 32, JSON.stringify({ act: ch.act, seq: ch.seq, prev: ch.prev, hash: ch.hash }));
ok("裁定后整链仍自校验通过", ch.verify.ok === true);
// ③ 回看进链且 targetSeq 指认原条目；不改写 decided 单槽
await p.evaluate(() => { RECORDS.forEach(r => { if (r.status === "pending") { r.status = "read"; if (!r.decided) r.decided = { by: "人", at: "00:00", act: "dismiss" }; } }); renderAll(); });
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="pending"]'); await p.waitForTimeout(180);
await p.click("#estartreview"); await p.waitForTimeout(250);
await p.keyboard.press("Enter"); await p.waitForTimeout(300);
const rv = await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r1");
  const rvE = (r.decides || []).filter(d => d.act === "review_ok")[0];
  const tbE = (r.decides || []).filter(d => d.via === "trust_budget")[0];
  return { hasR: !!rvE, target: rvE && rvE.targetSeq, tbSeq: tbE && tbE.seq, setDecided: r.decided.act, verify: verifyLedger() };
});
ok("回看写 review_ok 条目并 targetSeq 指认自动批条目", rv.hasR && rv.target === rv.tbSeq, JSON.stringify({ target: rv.target, tbSeq: rv.tbSeq }));
ok("回看不改写 decided 单槽（回执不被回看顶掉）", rv.setDecided === "approve", rv.setDecided);
ok("回看后整链仍自校验通过", rv.verify.ok === true);
// ④ #eagent 创建进链
await p.click("#emode-data"); await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#eagent"); await p.waitForTimeout(200);
const cr = await p.evaluate(() => {
  const r = RECORDS.find(x => (x.decides || []).some(d => d.act === "created"));
  return r ? { act: r.decides[0].act, by: r.decides[0].by } : null;
});
ok("#eagent 记录诞生进链（act=created + by=agent:*）", !!cr && cr.act === "created" && /^agent:/.test(cr.by), JSON.stringify(cr && { act: cr.act, by: cr.by }));
// ⑤ #eresolve 双向可验证
await p.click('#evsolobody tr[data-peek="r1"]'); await p.waitForTimeout(180);
await p.click('#epeek [data-act="reject"]'); await p.waitForTimeout(250);
await p.keyboard.press("Escape"); await p.waitForTimeout(120);
await p.click("#eresolve"); await p.waitForTimeout(250);
const res = await p.evaluate(() => {
  const r1 = RECORDS.find(x => x.id === "r1");
  return { has: (r1.decides || []).some(d => d.act === "resolved_externally"), decided: r1.decided.act, verify: verifyLedger() };
});
ok("#eresolve 在被拒记录上留引用条目（删自解记录证据不蒸发）", res.has === true && res.decided === "reject", JSON.stringify({ has: res.has, decided: res.decided }));
ok("自解后整链仍自校验通过", res.verify.ok === true);
// ⑥ reset 不清链：追加 reset 断点，旧链仍可校验
const ledBefore = await p.evaluate(() => LEDGER.length);
await p.click("#ereset"); await p.waitForTimeout(200);
const rst = await p.evaluate(() => ({ n: LEDGER.length, last: LEDGER[LEDGER.length - 1].act, verify: verifyLedger() }));
ok("reset 追加断点条目不抹旧链", rst.n === ledBefore + 1 && rst.last === "reset", JSON.stringify({ before: ledBefore, after: rst.n, last: rst.last }));
ok("reset 后旧链仍自校验（重置掩盖裁定会留断链证据）", rst.verify.ok === true);
// ⑦ 篡改检测：改一条链目 → 自校验抓到；还原后恢复
const tamper = await p.evaluate(() => {
  const i = LEDGER.length - 1; const old = LEDGER[i].by;
  LEDGER[i].by = "tampered";
  const bad = verifyLedger();
  LEDGER[i].by = old;
  const back = verifyLedger();
  return { badOk: bad.ok, why: bad.why, backOk: back.ok };
});
ok("改链目 → 自校验抓到（hash 不符）", tamper.badOk === false && /hash/.test(tamper.why || ""), JSON.stringify(tamper));
ok("还原后自校验恢复", tamper.backOk === true);

console.log("\n[25] R9-B3：typeKey 稳定化（ASCII key 单一真相，显示名派生）");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
// ① 数据键全走 ASCII：SCHEMA.types key / 字段 options 派生 / ACTIONS 键 / 视图 filter val 四处同源
const keyOk = await p.evaluate(() => {
  const d = SCHEMA.types.find(t => t.key === "proposal");
  return { key: d.key, label: d.label,
           options: SCHEMA.fields.find(f => f.key === "type").options[0],
           hasAction: !!ACTIONS.proposal,
           filter: VIEWS.find(v => v.id === "v-prop").filters[0].val,
           icon: typeIcon("gate") };
});
ok("四处同源：options/ACTIONS/视图 val 都是 proposal", keyOk.options === "proposal" && keyOk.hasAction && keyOk.filter === "proposal", JSON.stringify(keyOk));
ok("图标进 SCHEMA.types（icon=⏸，删掉两份手写 ICON 表）", keyOk.icon === "⏸", keyOk.icon);
// ② 硬判据：改显示名 label → 动作/筛选/胶囊全部不断链
const relabel = await p.evaluate(() => {
  const d = SCHEMA.types.find(t => t.key === "proposal");
  d.label = "建议";
  renderSchema(); renderAll();
  const r = RECORDS.find(x => x.id === "r1");
  const out = {
    pill: document.querySelector("#evsolobody").textContent.includes("建议"),
    approveBtn: !!(document.querySelector('#evsolobody tr[data-peek="r1"] [data-act="approve"]')),
    acts: actionsFor(r).map(a => a.key).join(","),
    olabel: optionLabel("type", "proposal"),
    viewCount: VIEWS.filter(v => v.filters.some(f => f.key === "type" && f.val === "proposal")).length
  };
  d.label = "提议";
  renderSchema(); renderAll();
  return out;
});
ok("改 label：胶囊跟显示名（数据键不动）", relabel.pill === true);
ok("改 label：动作按钮仍在（键不跟 label 走）", relabel.approveBtn === true);
ok("改 label：actionsFor 不变（approve/reject/edit）", relabel.acts === "approve,reject,edit", relabel.acts);
ok("改 label：筛选器人话显示跟 label（建议）", relabel.olabel === "建议", relabel.olabel);
ok("改 label：视图 filter 仍命中同一批记录", relabel.viewCount >= 1, String(relabel.viewCount));
// ③ 存量兑底：旧中文名 filter val → ASCII key
const mig = await p.evaluate(() => {
  const v = { id: "v-mig", name: "迁移", filters: [{ key: "type", op: "is", val: "提议" }], render: "table", sorts: [], groupBy: "", hidden: [] };
  normalizeView(v);
  return v.filters[0].val;
});
ok("旧中文 filter val 自动迁移为 ASCII key", mig === "proposal", mig);

console.log("\n[26] R9-B4：view-as-contract（vrev / audience / actions 白名单）");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
// ① normalizeView 补齐三键
const vc = await p.evaluate(() => {
  const v = VIEWS.find(x => x.id === "v-all");
  normalizeView(v);
  return { vrev: v.vrev, aud: Array.isArray(v.audience), acts: Array.isArray(v.actions), audLen: v.audience.length, actsLen: v.actions.length, vvue: v.vrev };
});
ok("三键默认：vrev=1 / audience=[] / actions=[]", vc.vrev === 1 && vc.aud && vc.acts && vc.audLen === 0 && vc.actsLen === 0, JSON.stringify(vc));
// ② 视图变更 → vrev 递增（th 点击排序 = 一处变更，单一 bumpView 出缝）
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
const vrev0 = await p.evaluate(() => VIEWS.find(x => x.id === "v-all").vrev);
await p.click('#evsolobody th[data-key="name"]', { position: { x: 10, y: 8 } }); await p.waitForTimeout(250);   // 点标签区（避开右端 ⋯ 菜单）
const vrev1 = await p.evaluate(() => VIEWS.find(x => x.id === "v-all").vrev);
ok("视图变更 → vrev +1（替换散点计数）", vrev1 === vrev0 + 1, `${vrev0} → ${vrev1}`);
// ③ 动作白名单：v-prop 设 actions=[approve] → 拒绝按钮消失（数据键不是画皮）
const wl = await p.evaluate(() => {
  const v = VIEWS.find(x => x.id === "v-prop");
  v.actions = ["approve"];
  bumpView(v);
  curView = "v-prop"; renderViewChips(); renderAll();
  const body = document.querySelector("#evsolobody");
  return { hasApprove: !!body.querySelector('[data-act="approve"]'), hasReject: !!body.querySelector('[data-act="reject"]') };
});
ok("白名单 actions=[approve] → 拒绝按钮消失", wl.hasApprove && !wl.hasReject, JSON.stringify(wl));
await p.evaluate(() => { const v = VIEWS.find(x => x.id === "v-prop"); v.actions = []; bumpView(v); curView = "v-all"; renderViewChips(); renderAll(); });
ok("白名单清空 → 拒绝按钮回归全量", await p.evaluate(() => {
  curView = "v-prop"; renderAll();
  const has = !!document.querySelector('#evsolobody [data-act="reject"]');
  curView = "v-all"; renderAll();
  return has;
}));
// ④ audience 数据形态：["*"] 表全部 agent，默认 [] = 仅自己
const aud = await p.evaluate(() => {
  const v = { id: "v-aud", name: "受众", filters: [], render: "table", sorts: [], groupBy: "", hidden: [], audience: ["*"] };
  normalizeView(v);
  return v.audience.join(",") === "*";
});
ok("audience=[\"*\"] 保留（全部 agent 可订阅）", aud === true);

console.log("\n[27] R9-B4：★锁屏只递话不落笔（pending_confirm + 过期）");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
// ① 锁屏「同意」→ 目标记录零改动，只多一条 offer 链目 + 待认证提议
await p.evaluate(() => { kbdRowId = "r1"; paintKbd(); });
await p.click("#elockscreen"); await p.waitForTimeout(250);
const of1 = await p.evaluate(() => {
  const r1 = RECORDS.find(x => x.id === "r1");
  const off = RECORDS.find(x => x._offer);
  const e = (off.decides || []).filter(d => d.act === "offer")[0];
  return { targetStatus: r1.status, targetDecided: !!r1.decided, offerStatus: off.status,
           offerEntry: !!e, by: e && e.by, verify: verifyLedger() };
});
ok("锁屏「同意」不落笔（目标记录零改动）", of1.targetStatus === "pending" && of1.targetDecided === false, of1.targetStatus);
ok("offer 作为链条目写入（by=lockscreen）", of1.offerEntry && of1.by === "lockscreen" && of1.offerStatus === "pending", JSON.stringify({ by: of1.by, st: of1.offerStatus }));
ok("offer 后整链仍自校验", of1.verify.ok === true);
ok("待认证条出现且明说「还没落笔」", (await p.isVisible("#eofferbar.on")) && (await p.textContent("#eofferbar")).includes("还没落笔"));
// ② 认证两步：点「认证并落笔」→ 复述确认；未确认不落笔
await p.click("[data-offer-confirm]"); await p.waitForTimeout(150);
ok("认证先复述确认（未确认不落笔）", (await p.textContent("#eofferbar")).includes("确认是你本人") &&
  await p.evaluate(() => { const r1 = RECORDS.find(x => x.id === "r1"); return r1.status === "pending" && !r1.decided; }));
await p.click("[data-offer-cancel]"); await p.waitForTimeout(150);
ok("取消认证 → 提议仍在、不落笔", (await p.isVisible("#eofferbar.on")) &&
  await p.evaluate(() => !RECORDS.find(x => x.id === "r1").decided));
// ③ 认证通过 → 才落笔（via=pending_confirm + confirmOf 链回 offer 条目）
await p.click("[data-offer-confirm]"); await p.waitForTimeout(120);
await p.click("[data-offer-ok]"); await p.waitForTimeout(300);
const of2 = await p.evaluate(() => {
  const r1 = RECORDS.find(x => x.id === "r1");
  const off = RECORDS.find(x => x._offer);
  return { status: r1.status, via: r1.decided && r1.decided.via, confirmOf: r1.decided && typeof r1.decided.confirmOf,
           offerStatus: off.status, consumed: (off.decides || []).some(d => d.act === "offer_consumed"), verify: verifyLedger() };
});
ok("认证通过 → 落笔 via=pending_confirm + confirmOf 链回提议", of2.status === "done" && of2.via === "pending_confirm" && of2.confirmOf === "number", JSON.stringify({ status: of2.status, via: of2.via }));
ok("提议标 consumed · 条消失 · 链自校验", of2.offerStatus === "done" && of2.consumed && of2.verify.ok === true && !(await p.isVisible("#eofferbar.on")));
// ④ 过期：不认证 → 时钟拨快 5 分钟 → 记 offer_expired，目标仍零改动
await p.click("#ereset"); await p.waitForTimeout(200);
await p.evaluate(() => { kbdRowId = "r2"; paintKbd(); });
await p.click("#elockscreen"); await p.waitForTimeout(250);
await p.click("#efast"); await p.waitForTimeout(300);
const of3 = await p.evaluate(() => {
  const r2 = RECORDS.find(x => x.id === "r2");
  const off = RECORDS.find(x => x._offer);
  return { targetStatus: r2.status, targetDecided: !!r2.decided, offerStatus: off.status,
           expired: (off.decides || []).some(d => d.act === "offer_expired"), verify: verifyLedger() };
});
ok("过期 → 记 offer_expired 链条目", of3.expired === true && of3.offerStatus === "read", JSON.stringify({ exp: of3.expired, st: of3.offerStatus }));
ok("过期不落笔（目标记录仍零改动）", of3.targetStatus === "pending" && of3.targetDecided === false, of3.targetStatus);
ok("过期后条消失 · 链自校验通过", !(await p.isVisible("#eofferbar.on")) && of3.verify.ok === true);

console.log(`\n${fails.length ? "❌ 失败 " + fails.length + " 项" : "✅ 全部通过"}`);
if (fails.length) { fails.forEach((f) => console.log("   - " + f)); await b.close(); process.exit(1); }
await b.close();
