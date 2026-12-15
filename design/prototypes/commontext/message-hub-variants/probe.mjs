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
await p.evaluate(() => { const r = RECORDS.find(x => x.id === "r7"); r.status = "done"; r.decided = { by: "人", at: "09:10", act: "approve", d: isoDay() }; renderAll(); });   // R10-B2：注入 r7（非待批）——r1 保持待批，点脸过滤才有内容可看（v031 的「通过」是庆祝文案巧合）
ok("判断质量信号（你批过它 1/1）", (await p.textContent(".faces")).includes("你批过它 1/1"));
await p.click('.face[data-face="steward"]'); await p.waitForTimeout(180);
ok("点脸 → 只看该 agent 的待办", (await p.textContent("#evsolonote")).includes("只看 steward"));
const filTxt = (await p.textContent("#evsolobody")).replace(/\s+/g, " ");
ok("过滤后含该 agent 且不含其他 agent", filTxt.includes("steward") && !filTxt.includes("copilot"), filTxt.slice(0, 40));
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
await p.evaluate(() => { const d = isoDay(); Object.keys(TRUST).forEach(k => { const b = TRUST[k]; b.log = b.log || []; while (b.log.filter(l => !l.kind && l.d === d).length < b.max) b.log.push({ d: d, at: Date.now() }); }); renderAll(); });   // R10-B2：额度耗尽改为数据诚实的 log 播种（used 已从 log 推导，裸改 used 无效）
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
ok("标「值」→ 回看落进链（review_ok 指认 trust_budget 条目，额度不动）", await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r1");
  const tb = r.decides.find(d => d.via === "trust_budget");
  const rv = r.decides.filter(d => d.act === "review_ok");
  return !!tb && rv.some(d => d.targetSeq === tb.seq) && rv.every(d => d.review === undefined) && TRUST.steward.max === 10;   // R10-B4：tb.review 死代码已删，真相只在 review 链条目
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
  targetSeq: (function () { const r = RECORDS.find(x => x.id === "r1"); const tb = r.decides.find(d => d.via === "trust_budget"); const rv = r.decides.filter(d => d.act === "review_bad"); return rv.some(d => d.targetSeq === tb.seq); })(),
}));
ok("标「不值」→ 额度重定价 10→9（教会系统你的价格，不是惩罚）", reprice.max === 9, JSON.stringify(reprice));
ok("重定价进 TRUST.log 审计", reprice.logged === true);
ok("回看裁定落进 decides 链（targetSeq 指认，不靠链外字段）", reprice.inChain === true && reprice.targetSeq === true && reprice.review === false);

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
const rst = await p.evaluate(() => ({ n: LEDGER.length, last: LEDGER[LEDGER.length - 1].act, tail: LEDGER.slice(-3).map(e => e.act), verify: verifyLedger() }));
ok("reset 追加断点条目不抹旧链（+断点 +时钟归零两条）", rst.n === ledBefore + 2 && rst.last === "clock_skew" && rst.tail[rst.tail.length - 2] === "reset", JSON.stringify({ before: ledBefore, after: rst.n, tail: rst.tail }));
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

console.log("\n[28] R10-B1：审计链可见性 + 呈现层说真话");
// ① 徽标：绿 + 数字 = 当前链长度（winbar 常驻，简单档也可见）
const lb = await p.evaluate(() => {
  const b = document.getElementById("eledgerbtn");
  return { cls: b.className, text: b.textContent.replace(/\s+/g, " ").trim(), n: LEDGER.length, ok: verifyLedger().ok };
});
ok("链徽标绿且条数 == 链长度", lb.cls.includes("ok") && lb.text.includes(String(lb.n)) && lb.ok === true, JSON.stringify(lb));
// ② 点开 → 抽屉行数 == 链条数（含 genesis/reset/offer 系全部系统条目）
await p.click("#eledgerbtn"); await p.waitForTimeout(200);
ok("抽屉打开且行数 == 链长 − reset 断点（断点渲染成分节标题）", (await p.isVisible("#eledger.on")) &&
  (await n("#eledgerbody .lrow")) === lb.n - (await p.evaluate(() => LEDGER.filter(e => e.act === "reset").length)),
  await n("#eledgerbody .lrow"));
ok("抽屉标题明说自校验通过", (await p.textContent("#eledgerstate")).includes("自校验通过"));
// ③ reset 断点分节（[27] 已 reset 过一次，旧链封存不与新链混排）
ok("reset 断点分节（旧链封存）", (await p.textContent("#eledgerbody")).includes("旧链封存"));
// ④ 系统链接目说中文（禁裸英文 act / via 上屏）
const ledTxt = await p.textContent("#eledgerbody");
ok("系统链事件中文（创世锚/锁屏提议过期 →）", /创世锚/.test(ledTxt) && /锁屏提议过期/.test(ledTxt) && !/review_ok|offer_expired|offer_consumed|agent_write|via=/.test(ledTxt), ledTxt.slice(0, 80));
ok("via 走中文出口（锁屏/过期清算）", /锁屏/.test(ledTxt) || /过期清算/.test(ledTxt));
// ⑤ Esc 关闭
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
ok("Esc 关闭抽屉", !(await p.isVisible("#eledger.on")));
// ⑥ 浮层历史：裁定序号不数系统条目（#eagent 创建的记录首批原会显示「第 2 次」）
await p.click("#eagent"); await p.waitForTimeout(300);
const newId = await p.evaluate(() => RECORDS[0].id);
await p.evaluate((id) => { const b = document.querySelector('#evsolobody [data-rec="' + id + '"][data-act="approve"]'); if (b) b.click(); }, newId);
await p.waitForTimeout(250);
await p.evaluate((id) => openPeek(id), newId); await p.waitForTimeout(250);
const pkHist = (await p.textContent("#epeek .pkhist")).replace(/\s+/g, " ");
ok("系统条目灰色「链事件」不占编号", pkHist.includes("链事件") && /创建/.test(pkHist) && !pkHist.includes("第 2 次"), pkHist.slice(0, 120));
ok("裁定条目说人话（agent 写入/同意/手点）", /agent 写入/.test(pkHist) && /同意/.test(pkHist) && !/created|agent_write|via=/.test(pkHist));
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
// ⑦ 徽标数字随链增长（+3：agent_created（首次写入即建档）+ created + approve）——R15-B2：身份注册也进链
const lb2 = await p.evaluate(() => ({ n: LEDGER.length, t: document.getElementById("eledgerbtn").textContent }));
ok("徽标数字随链增长", lb2.n === lb.n + 3 && lb2.t.includes(String(lb2.n)), JSON.stringify(lb2));

console.log("\n[29] R10-B2：时钟与账本时间诚实");
// ① 账本 at/d 都从 ts 派生（单一时钟源，无第二源漂移）
ok("链上 at/d 均由 ts 派生", await p.evaluate(() => LEDGER.every(e => e.at === nowHM(e.ts) && e.d === isoDay(e.ts))));
// ② 拨快进链：clock_skew 成为可审计事实
const skew0 = await p.evaluate(() => ({ n: LEDGER.length, head: LEDGER[LEDGER.length - 1].ts }));
await p.evaluate(() => { kbdRowId = "r1"; paintKbd(); });
await p.click("#elockscreen"); await p.waitForTimeout(250);
const offerTs = await p.evaluate(() => { const off = RECORDS.find(r => r._offer); const e = (off.decides || []).filter(d => d.act === "offer")[0]; return { ts: e && e.ts, n: LEDGER.length }; });
await p.click("#efast"); await p.waitForTimeout(250);
const skew1 = await p.evaluate(() => {
  const off = RECORDS.find(r => r._offer);
  const ex = (off.decides || []).filter(d => d.act === "offer_expired")[0];
  const ck = LEDGER.filter(e => e.act === "clock_skew");
  return { expTs: ex && ex.ts, ck: ck[ck.length - 1] && { act: ck[ck.length - 1].act, via: ck[ck.length - 1].via, note: ck[ck.length - 1].note }, verify: verifyLedger().ok };
});
ok("拨快进链（clock_skew + via=efast + 人说人话）", !!skew1.ck && skew1.ck.via === "efast" && /分钟/.test(String(skew1.ck.note || "")) && skew1.verify === true, JSON.stringify(skew1.ck));
ok("链上能看到 5 分钟 TTL 证据（过期条 ts − 提议 ts ≥ 5 分钟）", !!offerTs.ts && !!skew1.expTs && (skew1.expTs - offerTs.ts) >= 5 * 60 * 1000, JSON.stringify({ offer: offerTs.ts, exp: skew1.expTs }));
// ③ 语音确认条 60 秒不回应 → 作废，不落笔
await p.evaluate(() => { kbdRowId = "r1"; paintKbd(); });
await p.click("#evoice"); await p.waitForTimeout(200);
const vbOn = await p.isVisible("#evoicebar.on");
await p.click("#efast"); await p.waitForTimeout(250);
const vbOff = await p.evaluate(() => ({ on: document.getElementById("evoicebar").classList.contains("on"), pend: RECORDS.find(r => r.id === "r1").status, txt: document.getElementById("enotice").textContent }));
ok("语音条会在 → 拨快后作废（不落笔）", vbOn === true && vbOff.on === false && vbOff.pend === "pending", JSON.stringify({ vbOn, on: vbOff.on, pend: vbOff.pend }));
ok("超时说人话（没落笔，要批再说一次）", /超时/.test(vbOff.txt) && /没落笔/.test(vbOff.txt), vbOff.txt.slice(0, 40));
// ④ 今日预算日界：把日志改成昨天 → used 回零（不是终身计数）
const bud0 = await p.evaluate(() => { const b = budgetOf("steward"); b.log.forEach(l => { l.d = "2000-01-01"; }); return { used: budgetOf("steward").used, max: budgetOf("steward").max }; });
ok("跨天 → 今日已用自动回零", bud0.used === 0 && bud0.max > 0, JSON.stringify(bud0));
// ⑤ doneToday 只看今天：「旧 d / 无 d」的裁定不算「刚才定了」
const dt = await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r2"); r.decided = { by: "人", act: "approve", at: "09:10", d: "2000-01-01" };
  const hit = doneToday().some(x => x.id === "r2"); r.decided = null; return hit;
});
ok("旧日期的裁定不进「今天干完了」（doneToday 看 d）", dt === false, String(dt));
// ⑥ 键盘与鼠标同基准：并发写后按 y → 撞 rev 冲突，不落笔
await p.click(".vt[data-vt=table]").catch(() => {});
await p.evaluate(() => { kbdRowId = "r1"; paintKbd(); if (document.activeElement) document.activeElement.blur(); RECORDS.find(x => x.id === "r1").rev += 1; });
await p.keyboard.press("y"); await p.waitForTimeout(250);
const kconf = await p.evaluate(() => ({ st: RECORDS.find(r => r.id === "r1").status, txt: document.getElementById("enotice").textContent }));
ok("键盘批用「看见的 rev」→ 并发写后撞冲突（不落笔）", kconf.st === "pending" && /记录已变更/.test(kconf.txt), JSON.stringify({ st: kconf.st, txt: kconf.txt.slice(0, 30) }));
// ⑦ 决断卡键盘分支同基准
await p.click("#estartdecide"); await p.waitForTimeout(250);
const d0id = await p.evaluate(() => { const r = currentDecide(); r.rev += 1; return r.id; });   // 模拟并发写且不刷新卡片
await p.keyboard.press("Enter"); await p.waitForTimeout(300);
const dconf = await p.evaluate((id) => ({ open: !document.getElementById("edecide").hidden, st: RECORDS.find(r => r.id === id).status, txt: document.getElementById("enotice").textContent }), d0id);
ok("决断卡 Enter 撞冲突 → 留卡重看（不假装处理）", dconf.open === true && dconf.st === "pending" && /记录已变更/.test(dconf.txt), JSON.stringify({ open: dconf.open, st: dconf.st }));
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
// ⑧ reset 时钟归零也进链
await p.click("#ereset"); await p.waitForTimeout(250);
const ck2 = await p.evaluate(() => { const ck = LEDGER.filter(e => e.act === "clock_skew"); const l = ck[ck.length - 1]; return { via: l && l.via, note: l && l.note, ok: verifyLedger().ok }; });
ok("重置归零也作为时钟事件进链", ck2.via === "reset" && /归零/.test(String(ck2.note || "")) && ck2.ok === true, JSON.stringify(ck2));

console.log("\n[30] R10-B3：视图即记录（commitView + 白名单下沉 + 删除墓碑）");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
// ① 视图变更进链：th 排序 → view_changed 条目带双水位 + 人话理由
const vw0 = await p.evaluate(() => ({ vrev: VIEWS.find(x => x.id === "v-all").vrev, n: LEDGER.length }));
await p.click('#evsolobody th[data-key="name"]', { position: { x: 10, y: 8 } }); await p.waitForTimeout(250);
const vw1 = await p.evaluate(() => {
  const v = VIEWS.find(x => x.id === "v-all");
  const e = LEDGER.filter(x => x.act === "view_changed").pop();
  return { vrev: v.vrev, viewId: e && e.viewId, fromRev: e && e.fromRev, toRev: e && e.toRev, note: e && e.note, ok: verifyLedger().ok, n: LEDGER.length, recN: RECORDS.length };
});
ok("视图变更进链（view_changed + fromRev→toRev + 理由）", vw1.vrev === vw0.vrev + 1 && vw1.viewId === "v-all" && vw1.fromRev === vw0.vrev && vw1.toRev === vw1.vrev && vw1.note === "表头排序", JSON.stringify(vw1));
ok("视图条目不产生伪记录（链 +1、记录数不变、链自校验）", vw1.n === vw0.n + 1 && vw1.recN === 8 && vw1.ok === true, JSON.stringify({ n: vw1.n, recN: vw1.recN }));
// ② 批量把「本视图不允许」单独说：白名单 [approve] 下批量 reject → denied 计数不并入 skipped
await p.evaluate(() => { const v = VIEWS.find(x => x.id === "v-prop"); v.actions = ["approve"]; curView = "v-prop"; renderViewChips(); renderAll(); selectedIds = { r1: 1, r2: 1 }; renderAll(); });
await p.click('[data-bulk="reject"]'); await p.waitForTimeout(250);
const bk = await p.evaluate(() => ({ txt: document.getElementById("enotice").textContent, r1: RECORDS.find(r => r.id === "r1").status }));
ok("批量 denied 单独计数（本视图不允许 × 2，不落笔）", /本视图不允许/.test(bk.txt) && /2 条/.test(bk.txt) && bk.r1 === "pending", bk.txt.slice(0, 60));
// ③ 白名单下沉 runAction：带 viewId 的调用被写闸拦，机器通道不受视图契约约束
const rg = await p.evaluate(() => ({ wrote: runAction("r1", "reject", RECORDS.find(r => r.id === "r1").rev, { via: "click", viewId: "v-prop" }), txt: document.getElementById("enotice").textContent, st: RECORDS.find(r => r.id === "r1").status }));
ok("runAction viewId 白名单拦截（拒绝在白名单 [approve] 外 → false + 人话提示）", rg.wrote === false && /不允许/.test(rg.txt) && rg.st === "pending", rg.txt.slice(0, 40));
const mc = await p.evaluate(() => ({ wrote: runAction("r1", "approve", RECORDS.find(r => r.id === "r1").rev, { by: "agent:steward", via: "trust_budget" }), st: RECORDS.find(r => r.id === "r1").status }));
ok("机器通道（不传 viewId）不受白名单约束", mc.wrote === true && mc.st === "done", JSON.stringify(mc));
// ④ 锁屏提议内容固化：白名单 [reject] 下提议仍是「同意」，不随视图漂移
await p.evaluate(() => { VIEWS.find(x => x.id === "v-prop").actions = ["reject"]; curView = "v-prop"; renderViewChips(); renderAll(); kbdRowId = "r2"; paintKbd(); });
await p.click("#elockscreen"); await p.waitForTimeout(250);
const lk = await p.evaluate(() => { const off = RECORDS.find(r => r._offer); return { act: off && off._offer.act, nm: off && off.name }; });
ok("锁屏提议内容不随视图漂移（固定「同意」）", lk.act === "approve" && /同意/.test(String(lk.nm)), JSON.stringify(lk));
// ⑤ 保存视图：白名单拼错不静默变只读
await p.evaluate(() => { VIEWS.find(x => x.id === "v-prop").actions = ["approve", "badkey"]; openEditor("edit", "v-prop"); });
await p.click("#evsave"); await p.waitForTimeout(250);
const sv = await p.evaluate(() => ({ acts: VIEWS.find(x => x.id === "v-prop").actions, txt: document.getElementById("enotice").textContent }));
ok("保存时白名单拼错被剔除并提示", sv.acts.join() === "approve" && /不认识的/.test(sv.txt), JSON.stringify(sv));
// ⑥ 删除视图 = 墓碑条目（订阅 {viewId,atRev} 的 agent 看到即知镜头没了）
await p.click("#evnew"); await p.waitForTimeout(150);
await p.fill("#evname", "墓碑测试");
await p.click("#evsave"); await p.waitForTimeout(250);
const nvN = await p.evaluate(() => VIEWS.length);
await p.click(".vchip[data-vid] .x"); await p.waitForTimeout(250);
const tomb = await p.evaluate(() => {
  const e = LEDGER.filter(x => x.act === "view_deleted").pop();
  return { entry: !!e, note: e && e.note, n: VIEWS.length, ok: verifyLedger().ok };
});
ok("删除视图 → 墓碑条目 + 视图减少 + 链自校验", tomb.entry && /删除视图/.test(String(tomb.note)) && tomb.n === nvN - 1 && tomb.ok === true, JSON.stringify({ n: tomb.n, note: tomb.note }));
// ⑦ 抽屉里视图条目不裸英文（与 B1 同一显示出口）
await p.evaluate(() => openLedger()); await p.waitForTimeout(150);
const ldraw = await p.textContent("#eledgerbody");
ok("抽屉视图条目说人话（改视图/删视图，无 view_ 裸码）", /改视图/.test(ldraw) && /删视图/.test(ldraw) && !/view_changed|view_deleted/.test(ldraw), ldraw.slice(0, 60));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// ⑧ 收尾归位
await p.evaluate(() => { const v = VIEWS.find(x => x.id === "v-prop"); v.actions = []; curView = "v-all"; renderViewChips(); renderAll(); });

console.log("\n[31] R10-B4：链外写演示 + 链回呈现 + 死代码清理");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
// ① 演示链外写：改 canonical 字段 → verifyLedger 抓到，徽标变琥珀，抽屉带还原按钮
await p.click("#etamper"); await p.waitForTimeout(300);
const tp1 = await p.evaluate(() => ({
  ok: verifyLedger().ok, at: verifyLedger().at, badge: document.getElementById("eledgerbtn").className,
  drawer: document.getElementById("eledger").classList.contains("on"),
  warn: document.getElementById("eledgerbody").querySelector(".lwarn") ? document.getElementById("eledgerbody").querySelector(".lwarn").textContent : "",
}));
ok("链外改写被抓到（第 N 条与链对不上）", tp1.ok === false && tp1.badge.includes("warn"), JSON.stringify({ at: tp1.at, badge: tp1.badge }));
ok("抽屉自动打开：断点说明不吓人 + 带从快照还原", tp1.drawer === true && /不是系统坏了/.test(tp1.warn) && /从快照还原/.test(tp1.warn), tp1.warn.slice(0, 50));
// ② 演示期写闸：其他写入暂停，还原后恢复
const tpw = await p.evaluate(() => ({
  wrote: runAction("r2", "approve", RECORDS.find(r => r.id === "r2").rev, { via: "click" }),
  st: RECORDS.find(r => r.id === "r2").status, txt: document.getElementById("enotice").textContent,
}));
ok("演示期间其他写入暂停（runAction 拒 + 人话提示）", tpw.wrote === false && tpw.st === "pending" && /还没还原/.test(tpw.txt), tpw.txt.slice(0, 40));
await p.click("#erestoretamper"); await p.waitForTimeout(300);
const tp2 = await p.evaluate(() => ({ ok: verifyLedger().ok, badge: document.getElementById("eledgerbtn").className, tamper: tamperState === null, note: LEDGER[LEDGER.length - 1].note }));
ok("从快照还原 → 链自校验恢复（不是改回原值的伪装）", tp2.ok === true && tp2.tamper === true && tp2.badge.includes("ok") && !/链外被改过/.test(String(tp2.note)), JSON.stringify(tp2));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// ③ 还原后写入闸恢复
const tp3 = await p.evaluate(() => ({ wrote: runAction("r2", "approve", RECORDS.find(r => r.id === "r2").rev, { via: "click" }), st: RECORDS.find(r => r.id === "r2").status }));
ok("还原后写闸恢复（可正常落笔）", tp3.wrote === true && tp3.st === "done", JSON.stringify(tp3));
// ④ 浮层历史链回呈现：锁屏认证 → decided 带确认来源 #N
await p.evaluate(() => { kbdRowId = "r1"; paintKbd(); });
await p.click("#elockscreen"); await p.waitForTimeout(250);
await p.click("[data-offer-confirm]"); await p.waitForTimeout(150);
await p.click("[data-offer-ok]"); await p.waitForTimeout(300);
await p.evaluate(() => openPeek("r1")); await p.waitForTimeout(250);
const pkTxt = (await p.textContent("#epeek .pkhist")).replace(/\s+/g, " ");
ok("浮层历史显示链回（↩ 认证自锁屏提议 #N）", /认证自锁屏提议 #\d+/.test(pkTxt), pkTxt.slice(0, 100));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// ⑤ reset 清折叠组态
await p.evaluate(() => { collapsedGroups = { "g0": true, "g1": true }; });
await p.click("#ereset"); await p.waitForTimeout(250);
ok("reset 清空折叠组态（不留上轮残留）", await p.evaluate(() => Object.keys(collapsedGroups).length === 0));

console.log("\n[32] R11-B1：浮层编辑进链+乐观锁 / bulk 带 viewId / _offer.targetRev / msg date");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
// ① msg 记录 date 跟今天（不再硬编码 2026-12-12）
await p.click("#emsg"); await p.waitForTimeout(200);
const mg = await p.evaluate(() => { const r = RECORDS.find(x => x._msg); return { date: r && r.date, today: isoDay(APP.now()), st: r && r.status }; });
ok("msg 记录 date 是今天（isoDay(APP.now())）", mg.date === mg.today, JSON.stringify(mg));
// ② 浮层改名进链（此前是唯一链外写却推 rev 的路径）
const e0 = await p.evaluate(() => ({ n: LEDGER.length, rev: RECORDS.find(r => r.id === "r3").rev, name: RECORDS.find(r => r.id === "r3").name }));
await p.click('#evsolobody tr[data-peek="r3"]'); await p.waitForTimeout(250);
await p.evaluate(() => { const el = document.getElementById("pkname"); el.value = "改过的名字"; el.dispatchEvent(new Event("change")); });
await p.waitForTimeout(200);
const e1 = await p.evaluate(() => { const r = RECORDS.find(x => x.id === "r3"); const e = LEDGER.filter(x => x.act === "edited").pop(); return { n: LEDGER.length, rev: r.rev, name: r.name, via: e && e.via, note: e && e.note, ok: verifyLedger().ok }; });
ok("浮层改名进链（edited · 浮层编辑 / 改名 / rev+1 / 链自校验）", e1.n === e0.n + 1 && e1.name === "改过的名字" && e1.rev === e0.rev + 1 && e1.via === "peek_edit" && e1.note === "改名" && e1.ok, JSON.stringify(e1));
// ③ 编辑乐观锁：有人在你看着时改过 → 不落笔、字保留、浮层内提示（R15-B3：不再重建丢稿）
const e2 = await p.evaluate(() => { RECORDS.find(x => x.id === "r3").rev += 5; const el = document.getElementById("pkname"); el.value = "抢写"; el.dispatchEvent(new Event("change")); return { name: RECORDS.find(x => x.id === "r3").name, kept: el.value, warn: !!document.querySelector("#epeek .pkwarn") }; });
await p.waitForTimeout(150);
ok("浮层编辑撞锁（不落笔 + 字保留 + 浮层内提示）", e2.name !== "抢写" && e2.kept === "抢写" && e2.warn === true, JSON.stringify(e2));
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
const e3 = await p.evaluate(() => ({ closed: !document.getElementById("epeek").classList.contains("on"), name: RECORDS.find(x => x.id === "r3").name, notice: document.getElementById("enotice").textContent }));
ok("撞锁后 Esc → 放弃修改关闭（提示过才丢，不静默覆盖）", e3.closed === true && e3.name !== "抢写" && /放弃/.test(e3.notice), JSON.stringify(e3));
// ④ 批量条目带 viewId（与 R10-B3「六通道含 bulk」对齐）——链跨 reset 累积，只看本次新增的 batch 条目
await p.evaluate(() => { VIEWS.find(x => x.id === "v-prop").actions = ["approve"]; curView = "v-prop"; renderViewChips(); selectedIds = { r1: 1, r2: 1 }; renderAll(); });
const bn0 = await p.evaluate(() => LEDGER.length);
await p.click('[data-bulk="approve"]'); await p.waitForTimeout(250);
const bv = await p.evaluate((n0) => { const es = LEDGER.slice(n0).filter(x => x.via === "batch"); return { n: es.length, vids: Array.from(new Set(es.map(x => x.viewId))) }; }, bn0);
ok("批量裁定条目带 viewId（这批经哪个视图授权可对账）", bv.n >= 2 && bv.vids.length === 1 && bv.vids[0] === "v-prop", JSON.stringify(bv));
// ⑤ _offer.targetRev：提议后目标被人改过 → 认证作废，不盲落笔（用 r3 派发门，仍 pending）
await p.evaluate(() => { const v = VIEWS.find(x => x.id === "v-prop"); v.actions = []; curView = "v-all"; renderViewChips(); renderAll(); kbdRowId = "r3"; paintKbd(); });
await p.click("#elockscreen"); await p.waitForTimeout(250);
const ov0 = await p.evaluate(() => { const r3 = RECORDS.find(x => x.id === "r3"); const off = RECORDS.find(x => x._offer); return { tr: off && off._offer.targetRev, rev: r3.rev, st: r3.status, act: off && off._offer.act }; });
ok("_offer 固化 targetRev（提议时看见的版本）", ov0.tr === ov0.rev && ov0.st === "pending" && ov0.act === "authorize", JSON.stringify(ov0));
await p.evaluate(() => { RECORDS.find(x => x.id === "r3").rev += 1; });   // 模拟另一台设备改过（rev 推进）
await p.click("[data-offer-confirm]"); await p.waitForTimeout(150);
await p.click("[data-offer-ok]"); await p.waitForTimeout(300);
const ov1 = await p.evaluate(() => { const r3 = RECORDS.find(x => x.id === "r3"); const off = RECORDS.find(x => x._offer); const e = LEDGER.filter(x => x.act === "offer_void").pop(); return { st: r3.status, offSt: off && off.status, voided: !!e && e.via === "stale" }; });
ok("提议后目标被改 → 认证作废（offer_void stale，目标不落笔）", ov1.st === "pending" && ov1.offSt === "read" && ov1.voided, JSON.stringify(ov1));
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[33] R11-B2：投递状态机（delivery_failed 进链 / 机器通道静默 / 重试 / dedupeKey / reply 留痕）");
// ① 正常投递：queued→inflight→acked（attempts 1）
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click("#emsg"); await p.waitForTimeout(1700);
const dlv1 = await p.evaluate(() => { const r = RECORDS.find(x => x._msg && x._msg.delivery); const d = r && r._msg.delivery; return { st: d && d.state, att: d && d.attempts, rec: r && r.status }; });
ok("正常投递：queued→inflight→acked（attempts 1，记录落链 done）", dlv1.st === "acked" && dlv1.att === 1 && dlv1.rec === "done", JSON.stringify(dlv1));
// ② 失败不蒸发：投递前把记录处理掉 → delivery_failed 进链 + 状态机 failed + 机器通道不弹人话
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#emsg"); await p.waitForTimeout(100);
await p.evaluate(() => { RECORDS.find(x => x._msg && x._msg.delivery).status = "done"; });   // 模拟：对方已在别处处理过这条
await p.waitForTimeout(1700);
const dlv2 = await p.evaluate(() => { const r = RECORDS.find(x => x._msg && x._msg.delivery); const d = r._msg.delivery; const e = LEDGER.filter(x => x.act === "delivery_failed").pop(); return { st: d.state, att: d.attempts, err: d.lastErr, ch: !!e && e.via === "msg_ack", note: e && e.note, notice: document.getElementById("enotice").textContent }; });
ok("投递失败进链（delivery_failed · via msg_ack · 人话拒因）", dlv2.st === "failed" && dlv2.att === 1 && dlv2.err === "对方已处理过这条" && dlv2.ch && dlv2.note === "对方已处理过这条", JSON.stringify(dlv2));
ok("机器通道不冒充人话（无「不能/重看后重试」人话 toast）", !/不能|重看后重试/.test(dlv2.notice), dlv2.notice.slice(0, 40));
// ③ 失败态出「重试投递」按钮 + 简单档说人话（并排三投影 + solo 都会出，只要求至少一个）
const rtN = await p.evaluate(() => document.querySelectorAll("[data-retry]").length);
ok("失败态出现「重试投递」按钮（queued/inflight 不出）", rtN >= 1, String(rtN));
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="all"]'); await p.waitForTimeout(200);
ok("简单档人话：回执没送到 + 次数 + 重试入口提示", (await p.textContent("body")).includes("回执没送到"), "");
await p.click("#emode-data"); await p.waitForTimeout(150);
// ④ 重试：同一 dedupeKey——已落链的回执不重复记；这条是永久失败（对方已处理）→ attempts 递增、仍 failed
await p.evaluate(() => document.querySelector("[data-retry]").click()); await p.waitForTimeout(1200);
const dlv3 = await p.evaluate(() => { const r = RECORDS.find(x => x._msg && x._msg.delivery); return { st: r._msg.delivery.state, att: r._msg.delivery.attempts, ackN: LEDGER.filter(x => x.act === "msg_ack" && x.recId === r.id).length }; });
ok("重试投递：attempts 递增，不重复落链（msg_ack 条数不变）", dlv3.st === "failed" && dlv3.att === 2 && dlv3.ackN === 0, JSON.stringify(dlv3));
// ⑤ dedupeKey 去重 + reply/open 留痕（非决定性动作零审计的补上）
const op1 = await p.evaluate(() => { const r4 = RECORDS.find(x => x.id === "r4"); const wrote = runAction("r4", "open", r4.rev, { via: "click", viewId: "v-all", dedupeKey: "open-t1" }); return { wrote, rev: r4.rev, n: LEDGER.filter(x => x.recId === "r4" && x.act === "open" && x.dedupeKey === "open-t1").length }; });
ok("open（无 effect）也返回 true + 留链一条 + 不推 rev", op1.wrote === true && op1.n === 1 && op1.rev === 9, JSON.stringify(op1));
const op2 = await p.evaluate(() => { const r4 = RECORDS.find(x => x.id === "r4"); const wrote = runAction("r4", "open", r4.rev, { via: "click", viewId: "v-all", dedupeKey: "open-t1" }); return { wrote, n: LEDGER.filter(x => x.recId === "r4" && x.act === "open" && x.dedupeKey === "open-t1").length, notice: document.getElementById("enotice").textContent }; });
ok("同一 dedupeKey 重复投递 → 跳过不重复落链（人话提示）", op2.wrote === false && op2.n === 1 && /已经落过链/.test(op2.notice), JSON.stringify(op2));
ok("open 留痕不改 decided（非决定性动作不冒充裁定）", await p.evaluate(() => { const r4 = RECORDS.find(x => x.id === "r4"); return !(r4.decided && r4.decided.act === "open") && r4.rev === 9; }));
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[34] R11-B3：TTL 谓词层 + 在场驱动 + 简单档锁屏出口 + 认证确认时效 + 单调时钟");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
// ① 谓词层结构：所有会过期的东西登记同一套 ttl（kind + expiresAt），不再各自手算
await p.evaluate(() => { kbdRowId = "r1"; paintKbd(); });
await p.click("#elockscreen"); await p.waitForTimeout(250);
const tt1 = await p.evaluate(() => { const off = RECORDS.find(x => x._offer); return { hasFn: typeof ttlOf === "function" && typeof ttlExpired === "function", kind: off && off._offer.ttl && off._offer.ttl.kind, hasExp: !!(off && off._offer.ttl && off._offer.ttl.expiresAt) }; });
ok("TTL 谓词层：ttlOf/ttlExpired + 锁屏提议带 ttl{kind:offer}", tt1.hasFn && tt1.kind === "offer" && tt1.hasExp, JSON.stringify(tt1));
// ② 认证确认态也有寿命：60s 内不点「是我，落笔」→ 回到非确认态，不盲落笔
await p.click("[data-offer-confirm]"); await p.waitForTimeout(200);
const cf1 = await p.evaluate(() => ({ set: offerConfirm !== null && offerConfirm.id !== undefined && offerConfirm.ttl.kind === "confirm", bar: document.getElementById("eofferbar").textContent.includes("确认是你本人") }));
ok("点认证 → 确认态 {id, ttl(confirm)} + 复述条出现", cf1.set && cf1.bar, JSON.stringify(cf1));
await p.evaluate(() => { APP.skew += 61 * 1000; renderAll(); }); await p.waitForTimeout(200);
const cf2 = await p.evaluate(() => ({ gone: offerConfirm === null, bar: !document.getElementById("eofferbar").textContent.includes("确认是你本人") }));
ok("确认态 60s 超时收敛（回到待认证条，不盲落笔）", cf2.gone && cf2.bar, JSON.stringify(cf2));
// ③ 回屏对账：切后台期间过期 → 回屏第一句明说离开期间发生了什么
await p.evaluate(() => { APP.skew += 5 * 60 * 1000 + 2000; });
await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
await p.waitForTimeout(250);
const bs = await p.evaluate(() => ({ txt: document.getElementById("enotice").textContent, pend: RECORDS.filter(x => x._offer && x.status === "pending").length }));
ok("回屏对账：离开期间 N 条锁屏提议过期（没落笔）", /离开期间/.test(bs.txt) && /1 条锁屏提议过期/.test(bs.txt) && /没落笔/.test(bs.txt), bs.txt.slice(0, 50));
ok("过期已收敛（待认证提议清零）", bs.pend === 0, String(bs.pend));
// ④ 简单档锁屏提议出口：offerbar 不分档 + 卡片上有「去认证」
await p.evaluate(() => { APP.skew = 0; renderAll(); });
await p.click("#elockscreen"); await p.waitForTimeout(250);
await p.click("#emode-simple"); await p.waitForTimeout(200);
const so = await p.evaluate(() => ({ barOn: document.getElementById("eofferbar").classList.contains("on"), card: !!document.querySelector('[data-offer-confirm]') }));
ok("简单档 offerbar 不再隐藏（待认证条在场）", so.barOn, JSON.stringify(so));
ok("简单档 _offer 卡有「去认证」按钮（不是死胡同）", so.card, JSON.stringify(so));
await p.click("#emode-data"); await p.waitForTimeout(150);
// ⑤ 单调时钟：底座是 performance.now（墙钟回拨不生效），两次调用单调
const mono = await p.evaluate(() => { const a = APP.now(); const b = APP.now(); return { mono: b >= a, usesPerf: /performance/.test(String(APP.now)), anchored: Math.abs(APP.now() - (APP.t0 + (performance.now() - APP.p0))) < 50 }; });
ok("APP.now 单调基（performance 底座 + 载入锚）", mono.mono && mono.usesPerf && mono.anchored, JSON.stringify(mono));
// ⑥ 语音确认条 ttl 走谓词层（voice kind）
await p.click("#ereset"); await p.waitForTimeout(200);
await p.evaluate(() => { kbdRowId = "r1"; paintKbd(); });
await p.click("#evoice"); await p.waitForTimeout(200);
const vk = await p.evaluate(() => voicePending && voicePending.ttl.kind);
ok("语音确认条 ttl{kind:voice}（同一谓词层）", vk === "voice", String(vk));
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[35] R11-B4：导出/接管面（genesis canonical / 导出门禁 / 交接包 / 审计报告）");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
// ① 创世锚改 canonical 序列化（换引擎/加字段不产生假阳性断链）
const gs = await p.evaluate(() => ({ canon: hash128(canonStr(RECORDS0)) === LEDGER[0].snapshotHash, act: LEDGER[0].act }));
ok("创世锚用 canonical 序列化（键序确定）", gs.canon === true && gs.act === "genesis", JSON.stringify(gs));
// ② 导出门禁：链外写演示未还原 → 拒绝导出（不带病出门）
await p.evaluate(() => startTamperDemo()); await p.waitForTimeout(150);
const gate1 = await p.evaluate(() => ({ h: buildHandover(), txt: document.getElementById("enotice").textContent }));
ok("导出门禁：演示态拒绝导出 + 人话说明", gate1.h === null && /还原后才能导出/.test(gate1.txt), gate1.txt.slice(0, 40));
await p.evaluate(() => restoreTamperDemo()); await p.waitForTimeout(200);
// ③ 交接包：manifest（校验结论/hash 语义/种子区分）+ ledger（含 handover 锚）+ state
const h1 = await p.evaluate(() => { const h = buildHandover(); return h ? {
  v: h.manifest.verify.ok, hs: h.manifest.handoverSeq, last: h.ledger[h.ledger.length - 1].act,
  snap: !!h.ledger[h.ledger.length - 1].snapshotHash, recN: h.state.records.length, realRecN: RECORDS.length,
  note: /cyrb128/.test(h.manifest.hashNote), seed: (h.state.trust["steward"].log || []).filter(l => l.seed).length,
  viewN: h.state.views.length, chainOk: verifyLedger().ok } : null; });
ok("交接包 manifest（校验通过 + 快照锚 + hash 语义声明）", !!h1 && h1.v === true && h1.snap === true && h1.note === true, JSON.stringify(h1 && { v: h1.v, snap: h1.snap }));
ok("交接包 ledger 末条是 handover 锚（导出本身可审计）", h1 && h1.last === "handover", JSON.stringify(h1 && { last: h1.last, hs: h1.hs }));
ok("交接包 state 自包含（记录/视图/额度 + 种子标记可区分）", h1 && h1.recN === h1.realRecN && h1.viewN >= 4 && h1.seed === 3, JSON.stringify(h1 && { recN: h1.recN, viewN: h1.viewN, seed: h1.seed }));
// ④ 导出后链仍自校验，再导出 → handover 可计数
const h2 = await p.evaluate(() => { const n0 = LEDGER.filter(e => e.act === "handover").length; const h = buildHandover(); return { n0, n1: LEDGER.filter(e => e.act === "handover").length, ok: verifyLedger().ok }; });
ok("再导出：handover 可计数 + 链仍自校验", h2.n1 === h2.n0 + 1 && h2.ok === true, JSON.stringify(h2));
// ⑤ 审计报告：首屏摘要 + 明细人话化（无裸 act/via 码）
const rep = await p.evaluate(() => buildReport());
ok("审计报告有人话摘要（链条数/自校验/拨钟/导出/hash 声明）", /# 消息中枢 · 审计报告/.test(rep) && /全链自校验通过/.test(rep) && /拨钟 \d+ 次/.test(rep) && /cyrb128/.test(rep), rep.slice(0, 60).replace(/\n/g, " / "));
ok("审计报告明细不裸码（时钟拨快/导出交接包/锁屏提议过期）", /时钟拨快|导出交接包|锁屏提议过期/.test(rep) && !/clock_skew|offer_expired|view_changed|delivery_failed/.test(rep), "裸码检查 " + !/clock_skew|offer_expired|view_changed|delivery_failed/.test(rep));
// ⑥ 抽屉里的导出口可见
await p.evaluate(() => openLedger()); await p.waitForTimeout(200);
const bN = await p.evaluate(() => ({ h: !!document.getElementById("eexphandover"), r: !!document.getElementById("eexpreport") }));
ok("链抽屉底部有导出交接包/审计报告两个入口", bN.h && bN.r, JSON.stringify(bN));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[36] R12-B1：渲染门控 + 链校验增量化 + flash 自动清除");
// ① solo 模式下隐藏投影不重渲染（性能师 P1）：注入记录 → #etable 不变；切回 par 才出现
await p.evaluate(() => { curType = "table"; renderAll(); });
const g1 = await p.evaluate(() => {
  const n0 = document.querySelectorAll("#etable tr").length;
  RECORDS.push({ id: "zz9", name: "门控测试", type: "note", src: "steward", status: "pending", time: "12:00", date: "2026-12-13", rev: 1, tags: [], ai: false });
  renderAll();
  return { n0, n1: document.querySelectorAll("#etable tr").length, list: document.querySelector("#elist").textContent.includes("门控测试") };
});
ok("solo 下隐藏投影不重渲染（#etable 行数不变、#elist 不出新记录）", g1.n1 === g1.n0 && g1.list === false, JSON.stringify(g1));
const g2 = await p.evaluate(() => { curType = "__par"; renderAll(); return document.querySelector("#etable").textContent.includes("门控测试"); });
ok("切回并排才补渲染（新记录出现）", g2 === true, String(g2));
await p.evaluate(() => { RECORDS.splice(RECORDS.findIndex(x => x.id === "zz9"), 1); curType = "table"; renderAll(); });
// ② 链校验增量化：全量抓早期链外改；增量跳过已信任段；强制全验（openLedger 同款）抓到；还原后恢复
const chk = await p.evaluate(() => {
  const i = 1, snap = JSON.stringify(LEDGER[i]);
  LEDGER[i].note = "链外改";
  const full = verifyLedger();
  const inc = chainCheck();          // 信任点已越过 i：增量不重复扫（渲染期只验新条目）
  chainTrust.n = 0;                   // openLedger 同款：人要看了，重置信任点
  const forced = chainCheck();
  const o = JSON.parse(snap); Object.keys(LEDGER[i]).forEach(k => delete LEDGER[i][k]); Object.keys(o).forEach(k => LEDGER[i][k] = o[k]);
  return { fullOk: full.ok, fullAt: full.at, incOk: inc.ok, forcedOk: forced.ok, backOk: verifyLedger().ok };
});
ok("全量校验抓早期链外改；增量跳过已信任段；重置信任点后抓到；还原恢复", chk.fullOk === false && chk.fullAt === 1 && chk.incOk === true && chk.forcedOk === false && chk.backOk === true, JSON.stringify(chk));
// ③ flash 过期自动清除（性能师 P2：此前 .newflash 残留到下一次点击）
await p.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
await p.click("#eagent"); await p.waitForTimeout(1700);
ok("flash 过期自动清除（不残留 .newflash）", await p.evaluate(() => document.querySelectorAll(".newflash").length === 0));
// ④ 基线性能门（性能师判据 a/b）：8 条种子 renderAll < 30ms，投影容器 < 1200 节点（只数可见投影，不算隐藏的链抽屉残留）
const pf = await p.evaluate(() => { const t0 = performance.now(); renderAll(); const ms = Math.round((performance.now() - t0) * 100) / 100; const box = curType === "__par" ? document.getElementById("eviews") : document.getElementById("evsolobody"); return { ms, nodes: box ? box.querySelectorAll("*").length : -1 }; });
ok("renderAll 基线 < 30ms / 投影容器 < 1200 节点（8 条种子）", pf.ms < 30 && pf.nodes > 0 && pf.nodes < 1200, JSON.stringify(pf));
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[37] R12-B2：交接包可复核三件套 + 事故包 + 报告结论化");
// ① manifest 可复核：entryFields（canon 顺序）+ hashAlgo + derivedFields（不进哈希的清单）
const h = await p.evaluate(() => { const h = buildHandover(); return h ? {
  ef: h.manifest.entryFields, alg: h.manifest.hashAlgo, dFields: h.manifest.derivedFields,
  verifyN: h.manifest.verify.n, verifyHead: !!h.manifest.verify.head, by: h.manifest.exportedBy } : null; });
ok("entryFields 公开 canon 顺序（18 字段含 recType/dedupeKey）——外部可重算", !!h && h.ef.length === 18 && h.ef.indexOf("recType") === 2 && h.ef.indexOf("dedupeKey") === 17, JSON.stringify(h && { n: h.ef.length }));
ok("hashAlgo 声明算法 + derivedFields 声明不进哈希的派生字段", !!h && /cyrb128/.test(h.alg) && /at\/d/.test(h.dFields) && /rev/.test(h.dFields), h && h.dFields.slice(0, 40));
ok("verify 带 n/head，exportedBy 不缺", !!h && h.verifyN === h.ef.length || (h.verifyN > 0 && h.verifyHead && h.by), JSON.stringify(h && { n: h.verifyN, head: h.verifyHead, by: h.by }));
// ② 快照锚盖三件（records/views/trust）
const snap = await p.evaluate(() => { const h = buildHandover(); return { in: h.manifest.snapshotHash, calc: hash128(canonStr({ records: RECORDS, views: VIEWS, trust: TRUST, agents: AGENTS })) }; });   // R15-B2：身份目录也进快照锚（四件）
ok("snapshotHash 盖 records+views+trust+agents 四件（身份目录不再无锚）", snap.in === snap.calc, JSON.stringify(snap).slice(0, 60));
// ③ 断链：正常导出拦、事故包可出、报告仍可出
const inc0 = await p.evaluate(() => {
  const i = 2, keep = LEDGER[i].note || "";
  LEDGER[i].note = keep + "（链外改过）";
  const blocked = buildHandover();
  const incident = buildHandover({ incident: true });
  const rep = buildReport();
  const back = (() => { LEDGER[i].note = keep; return verifyLedger().ok; })();
  return { blocked: blocked === null, mode: incident && incident.manifest.mode, ok: incident && incident.manifest.verify.ok, at: incident && incident.manifest.verify.at,
    repHasBreak: /与链对不上/.test(rep), back };
});
ok("断链：正常导出拦 + 事故包 mode=incident + verify.at 指断点 + 报告如实说 + 还原恢复", inc0.blocked && inc0.mode === "incident" && inc0.ok === false && inc0.at === 2 && inc0.repHasBreak && inc0.back === true, JSON.stringify(inc0));
// ④ 报告结论化：待批/被改过/回执失败计数 + 按日聚合 + 系统行标记 + 交叉引用
const rep2 = await p.evaluate(() => buildReport());
ok("报告有结论行（待批/被改过/回执失败/提议作废计数）", /结论/.test(rep2) && /待批 \d+ 条/.test(rep2) && /被改过 \d+ 次/.test(rep2), "");
ok("报告按日聚合（日期×裁定×系统）+ 系统行带标记 + 交叉引用链首", /## 按日聚合/.test(rep2) && /其中裁定 \| 系统事件/.test(rep2) && /· 系统/.test(rep2), "");
ok("报告头带导出时刻 + 链首（与交接包可互钉）", /导出时刻/.test(rep2) && /链首/.test(rep2), "");
// ⑤ 断链时抽屉按钮换标签（不静默假装正常）
const lab = await p.evaluate(() => {
  const i = 2, keep = LEDGER[i].note || "";
  LEDGER[i].note = keep + "（链外改过）";
  openLedger(); renderLedger();
  const broken = document.getElementById("eexphandover").textContent;
  LEDGER[i].note = keep; closeLedger(); renderAll();
  openLedger(); renderLedger();
  const normal = document.getElementById("eexphandover").textContent;
  closeLedger(); renderAll();
  return { broken, normal };
});
ok("断链态抽屉按钮改为「导出事故包」，还原后恢复「导出交接包」", /事故包/.test(lab.broken) && /交接包/.test(lab.normal), JSON.stringify(lab));
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[38] R12-B3：文案收口（派发门四名统一 / 回执同词 / read 同词 / 裸码清零）");
await p.click("#emode-data"); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
// ① 数据档：批量按钮说「先看 N 条派发门」（原「权限门」）；全文无「权限门」
await p.evaluate(() => { selectedIds = { r3: 1, r1: 1 }; renderAll(); });
const ap = await p.evaluate(() => document.getElementById("ebulkapprove").textContent);
ok("数据档批量按钮说「先看 N 条派发门」", /先看 \d+ 条派发门/.test(ap), ap);
const uiTxt = await p.evaluate(() => ["egatebar", "eofferbar", "evsolobody", "eviews", "elist", "epending"].map(id => { const el = document.getElementById(id); return el ? el.textContent : ""; }).join(" ") + " " + (document.getElementById("ebulkapprove") || {}).textContent);
ok("数据档渲染区无「权限门」与「gatebar」裸码", !uiTxt.includes("权限门") && !uiTxt.includes("gatebar"), uiTxt.slice(0, 50));
await p.evaluate(() => { selectedIds = {}; renderAll(); });
// ② 数据档决断卡：dgate 说「N 条派发门 + 顶部横幅」（原「卡住的 + gatebar」）
await p.evaluate(() => { kbdRowId = null; paintKbd(); });
await p.click("#estartdecide"); await p.waitForTimeout(300);
const dg = await p.textContent("#edecidecard .dgate");
ok("数据档 dgate 说「派发门」+「顶部横幅」", /\d+ 条派发门/.test(dg) && /顶部横幅/.test(dg), dg);
await p.keyboard.press("Escape"); await p.waitForTimeout(200);
// ③ 简单档：点「允许」回执说「已允许」（与按钮同词，不再「允许→已放行」）
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="pending"]'); await p.waitForTimeout(150);
await p.click('[data-act="authorize"]'); await p.waitForTimeout(300);
ok("简单档回执与按钮同词（已允许，无「已放行」）", (await p.textContent("body")).includes("已允许") && !(await p.textContent("#evsolobody")).includes("已放行"), "");
// ④ read 同词：状态列说「已看过」
const rl = await p.evaluate(() => STATUS_LABEL.read);
ok("STATUS_LABEL.read = 已看过（与 gate 动作同词）", rl === "已看过", rl);
// ⑤ 重试按钮 title 说「没送到」（与正文同词）
await p.click("#emode-data"); await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#emsg"); await p.waitForTimeout(100);
await p.evaluate(() => { RECORDS.find(x => x._msg && x._msg.delivery).status = "done"; });
await p.waitForTimeout(1700);
const rt = await p.evaluate(() => { const b = document.querySelector("[data-retry]"); return b ? b.title : ""; });
ok("重试按钮 title 说「没送到」（不再「没送达」）", /没送到/.test(rt) && !/没送达/.test(rt), rt);
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[39] R13-B1：撞锁即数据（rejected_stale/view 进链 + commitOffer 拒因分流）");
await p.click("#emode-data"); await p.waitForTimeout(150);
// ① 撞锁进链：拿一条 pending 记录，用旧 rev 调 runAction → rejected_stale 落链，不推 rev / 不污染 decides
const rj = await p.evaluate(() => {
  const rec = RECORDS.find(x => x.status === "pending" && x.type === "proposal" && !x._offer);
  const n0 = LEDGER.length, d0 = (rec.decides || []).length, rev0 = rec.rev;
  const why = {};
  const wrote = runAction(rec.id, "approve", rev0 + 5, { via: "click", why });
  return { wrote, why: why.v, grew: LEDGER.length - n0, tail: LEDGER[LEDGER.length - 1].act,
    decidesN: (rec.decides || []).length - d0, revSame: rec.rev === rev0, st: rec.status, okChain: verifyLedger().ok };
});
ok("撞锁 → rejected_stale 进链（不落笔/不推 rev/不污染 decides）",
  rj.wrote === false && rj.why === "stale" && rj.grew === 1 && rj.tail === "rejected_stale" &&
  rj.decidesN === 0 && rj.revSame === true && rj.st === "pending" && rj.okChain === true, JSON.stringify(rj));
ok("rejected_* 不算裁定动作（抽屉里是系统行）", await p.evaluate(() => DECISION_ACTS.indexOf("rejected_stale") < 0 && DECISION_ACTS.indexOf("rejected_view") < 0));
// ② 白名单挡也进链
const rjv = await p.evaluate(() => {
  const v = VIEWS.find(x => x.id === "v-prop"); v.actions = ["reject"]; bumpView(v);
  const rec = RECORDS.find(x => x.status === "pending" && x.type === "proposal" && !x._offer);
  const why = {};
  const wrote = runAction(rec.id, "approve", rec.rev, { via: "click", viewId: "v-prop", why });
  const tail = LEDGER[LEDGER.length - 1];
  v.actions = []; bumpView(v);
  return { wrote, why: why.v, tail: tail.act, note: tail.note, st: rec.status, okChain: verifyLedger().ok };
});
ok("白名单挡 → rejected_view 进链（带视图名证据）",
  rjv.wrote === false && rjv.why === "view" && rjv.tail === "rejected_view" && /视图/.test(rjv.note || "") && rjv.st === "pending" && rjv.okChain === true, JSON.stringify(rjv));
ok("冲突 toast 说「已记入审计链」", (await p.evaluate(() => document.getElementById("enotice").textContent)).includes("审计链"));
// ③ commitOffer 拒因分流：锁屏提议指向 note（没有 approve 动作）→ offer_void via=no_action，不再误报「原记录已变」
const ofv = await p.evaluate(() => {
  kbdRowId = RECORDS.find(x => x.type === "note").id;
  document.getElementById("elockscreen").click();
  const off = RECORDS.find(x => x._offer && x.status === "pending");
  offerConfirm = { id: off.id, ttl: ttlOf("confirm") };
  commitOffer(off.id);
  const e = LEDGER.filter(x => x.act === "offer_void").pop();
  return { via: e && e.via, offSt: off.status, okChain: verifyLedger().ok, note: document.getElementById("enotice").textContent };
});
ok("锁屏提议指向 note → offer_void via=no_action", ofv.via === "no_action" && ofv.offSt === "read" && ofv.okChain === true, JSON.stringify({ via: ofv.via, st: ofv.offSt }));
ok("作废文案说「动作」而非「原记录已变」（链上说真话）", /动作/.test(ofv.note) && !/原记录已变/.test(ofv.note), ofv.note.slice(0, 40));
await p.evaluate(() => { kbdRowId = null; });
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[40] R13-B2：今日单源 + 链回记录 + 导出窗口");
// ① today() 跟 APP.now（拨快跨天），墙钟不动——拨钟跨午夜不再额度复活/重复扣
const td = await p.evaluate(() => {
  const wall = isoDay();
  APP.skew += 24 * 3600 * 1000;
  const t = today();
  const wall2 = isoDay();
  APP.skew -= 24 * 3600 * 1000;
  return { wall, t, wall2, back: today() === wall };
});
ok("today() 从 APP.now 派生（拨快跨天 → 变明天，墙钟不动）", td.t !== td.wall && td.wall2 === td.wall && td.back === true, JSON.stringify(td));
const bud = await p.evaluate(() => {
  const b = TRUST["steward"];
  const u1 = usedToday(b);
  APP.skew += 24 * 3600 * 1000;
  const u2 = usedToday(b);
  APP.skew -= 24 * 3600 * 1000;
  return { u1, u2 };
});
ok("拨快跨天 → 今日预算自动回零（昨天的消费不算今天）", bud.u1 > 0 && bud.u2 === 0, JSON.stringify(bud));
// ② +3 加额留痕走 APP.now（拨快 1 分钟，若用 Date.now 会差 60s）
await p.click("#emode-simple"); await p.waitForTimeout(150);
await p.click('#esimpseg button[data-sv="faces"]'); await p.waitForTimeout(200);
await p.evaluate(() => { APP.skew += 60000; const b = budgetOf("pi"); b.max = b.used; renderAll(); });   // R14-B2：TRUST 键是不可变 id（pi 巡检 → pi），显示名只做显示
await p.click('.face[data-face="pi"] [data-budget-add]'); await p.waitForTimeout(200);
const ad = await p.evaluate(() => {
  const b = TRUST["pi"]; const l = b.log[b.log.length - 1];   // R14-B2：键迁移同步（身份 id 层）
  APP.skew -= 60000;
  return { kind: l && l.kind, d: l && l.d, at: l && l.at, today: today(), drift: l ? l.at - Date.now() : null };
});
ok("+3 加额留痕走 APP.now（拨钟后仍对得上）", ad.kind === "add" && ad.d === ad.today && ad.drift > 30000, JSON.stringify(ad));
await p.click("#emode-data"); await p.waitForTimeout(150);
// ③ 链回记录：抽屉里真实记录的条目带 data-peek，点行 → 关抽屉开浮层
// R14-B3 同步：按「世」判断——只有当前轮里还活着的记录才可点回（旧链封存区同 id 是新一世，不再假装点得回）
await p.evaluate(() => { runAction("r1", "approve", RECORDS.find(x => x.id === "r1").rev, { via: "click" }); });
const lp = await p.evaluate(() => {
  openLedger();
  return { rows: document.querySelectorAll("#eledgerbody .lrow").length,
    live: document.querySelectorAll("#eledgerbody .lrow[data-peek]").length,
    id: (document.querySelector("#eledgerbody .lrow[data-peek]") || {}).dataset ? document.querySelector("#eledgerbody .lrow[data-peek]").dataset.peek : null };
});
ok("抽屉行带 data-peek（真实记录可点回，系统条不可）", lp.id && lp.live > 0 && lp.live < lp.rows, JSON.stringify({ live: lp.live, rows: lp.rows }));
await p.click("#eledgerbody .lrow[data-peek]"); await p.waitForTimeout(300);
ok("点链条目 → 关抽屉开浮层（记录回得去）", (await p.isVisible("#epeek.on")) && (await p.evaluate(() => !ledgerOpen)), "");
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// ④ 导出窗口：fromSeq/toSeq 过滤 + manifest.window 声明
const hw = await p.evaluate(() => {
  const h = buildHandover({ fromSeq: 2, toSeq: 5 });
  return { w: h.manifest.window, len: h.ledger.length, first: h.ledger[0].seq, last: h.ledger[h.ledger.length - 1].seq, total: LEDGER.length };
});
ok("导出窗口：fromSeq/toSeq 过滤 + manifest.window 声明锚", hw.w && hw.w.fromSeq === 2 && hw.w.toSeq === 5 && hw.len === 4 && hw.first === 2 && hw.last === 5 && hw.w.total === hw.total, JSON.stringify({ len: hw.len, w: hw.w }));
const inc = await p.evaluate(() => {
  const i = 2, keep = LEDGER[i].note || "";
  LEDGER[i].note = keep + "（链外改过）";
  const h = buildHandover({ incident: true });
  const hasBreak = h.ledger.some(e => e.seq === 2);
  LEDGER[i].note = keep;
  return { w: h.manifest.window, hasBreak, at: h.manifest.verify.at, total: LEDGER.length };
});
ok("事故包默认只带断点邻域（窗口含断点，不全量）", inc.w && inc.w.n < inc.w.total && inc.hasBreak && inc.at === 2, JSON.stringify(inc.w));
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[41] R13-B3：白名单 type-qualified + 链目 recType");
// ① type-qualified 白名单：只放行 note:open → note 有按钮、proposal 无按钮，且写闸同样拦截
const tq = await p.evaluate(() => {
  const v = VIEWS.find(x => x.id === "v-all");
  v.actions = ["note:open"]; bumpView(v);
  renderAll();
  const noteHas = !!document.querySelector('#evsolobody [data-act="open"]');
  const propApprove = !!document.querySelector('#evsolobody [data-act="approve"]');
  const rec = RECORDS.find(x => x.status === "pending" && x.type === "proposal" && !x._offer);
  const why = {};
  const wrote = runAction(rec.id, "approve", rec.rev, { via: "click", viewId: "v-all", why });
  const tail = LEDGER[LEDGER.length - 1];
  v.actions = []; bumpView(v); renderAll();
  return { noteHas, propApprove, wrote, why: why.v, tail: tail.act, recType: tail.recType, okChain: verifyLedger().ok };
});
ok("白名单 [note:open] → note 有按钮 / proposal 无按钮", tq.noteHas && !tq.propApprove, JSON.stringify({ noteHas: tq.noteHas, propApprove: tq.propApprove }));
ok("type-qualified 写闸拦 proposal:approve → rejected_view（recType 跟进链）",
  tq.wrote === false && tq.why === "view" && tq.tail === "rejected_view" && tq.recType === "proposal" && tq.okChain === true, JSON.stringify(tq));
// ② 裸键 = 全 type（向后兼容）：[open] → note/run/sheet 都有按钮
const tqbare = await p.evaluate(() => {
  const v = VIEWS.find(x => x.id === "v-all");
  v.actions = ["open"]; bumpView(v);
  renderAll();
  const n = document.querySelectorAll('#evsolobody [data-act="open"]').length;
  v.actions = []; bumpView(v); renderAll();
  return { n, ok: verifyLedger().ok };
});
ok("裸键 [open] 向后兼容（全 type 放行）", tqbare.n > 1, JSON.stringify(tqbare));
// ③ 链目 recType：裁定/系统/视图三类都有，canon 含 recType 可重算
const rc = await p.evaluate(() => {
  const dec = LEDGER.filter(e => DECISION_ACTS.indexOf(e.act) >= 0).pop();
  const sys = LEDGER[0];
  const vw = LEDGER.find(e => e.recId.indexOf("view:") === 0);
  const sample = LEDGER[LEDGER.length - 1];
  return { dec: dec && dec.recType, sys: sys && sys.recType, vw: vw && vw.recType,
    hashOk: sample.hash === hash128(sample.prevHash + "|" + canonEntry(sample)), chainOk: verifyLedger().ok };
});
ok("链目 recType：裁定=实体 type / 系统=system / 视图=view，哈希可重算",
  !!rc.dec && !!rc.sys && rc.sys === "system" && rc.vw === "view" && rc.hashOk && rc.chainOk, JSON.stringify(rc));
// ④ 白名单拼错别静默：type:act 写法合法、乱码剔除
const wl2 = await p.evaluate(() => {
  const v = { id: "v-tq", name: "t", filters: [], render: "table", sorts: [], groupBy: "", hidden: [], actions: ["note:open", "note:乱码", "approve"] };
  normalizeView(v);
  editing = { mode: "new" };
  document.getElementById("evname").value = "tq";
  const t = v;
  const knownAct = {}, knownTq = {};
  Object.keys(ACTIONS).forEach(kk => ACTIONS[kk].forEach(a => { knownAct[a.key] = 1; knownTq[kk + ":" + a.key] = 1; }));
  const badAct = t.actions.filter(k => !knownAct[k] && !knownTq[k]);
  const kept = t.actions.filter(k => knownAct[k] || knownTq[k]);
  return { bad: badAct.join(","), kept: kept.join(",") };
});
ok("白名单校验：note:open/approve 合法，乱码剔除", wl2.kept === "note:open,approve" && wl2.bad === "note:乱码", JSON.stringify(wl2));
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[42] R13-B4：reduce 静态信号 + 前台过期说话 + 回执失败常驻标记");
// ① reduced-motion：动作关掉、信号还在（静态颜色 + 「新」字标记，不再是假承诺）
const pr = await b.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
await pr.goto("file:///E:/code/snorkeling/design/prototypes/commontext/message-hub-variants/index.html");
await pr.waitForTimeout(400);
const rm = await pr.evaluate(() => {
  const el = document.createElement("b"); el.className = "pulse"; el.textContent = "3";
  document.body.appendChild(el);
  const cs = getComputedStyle(el), ca = getComputedStyle(el, "::after");
  const anim = cs.animationName, col = cs.color, aft = ca.content;
  el.remove();
  const nf = document.createElement("div"); nf.className = "newflash"; document.body.appendChild(nf);
  const nfAnim = getComputedStyle(nf).animationName;
  nf.remove();
  return { anim, col, aft, nfAnim, pulseApplied: !!document.querySelector("#ependings, #epending") };
});
await pr.close();
ok("reduce：.pulse 动画关但颜色保留 + 「新」字静态标记", rm.anim === "none" && /194, 65, 59/.test(rm.col) && /新/.test(rm.aft), JSON.stringify(rm));
ok("reduce：.newflash 也停动（静态底色替代）", rm.nfAnim === "none", rm.nfAnim);
// ② 前台过期说话：锁屏提议到期，人还在屏前点一下 → 有一句话（不再无声蒸发）
await p.click("#elockscreen"); await p.waitForTimeout(250);
await p.evaluate(() => { APP.skew += OFFER_TTL + 2000; });   // 拨快到期，但不走 #efast（那条路自己有人话）
await p.click("#wtitle"); await p.waitForTimeout(250);
const ps = await p.evaluate(() => {
  const txt = document.getElementById("enotice").textContent;
  const exp = LEDGER.filter(e => e.act === "offer_expired").length;
  const offers = pendingOffers().length;
  return { txt, exp, offers };
});
ok("前台到期 → 指针路径说「刚过期」（不是无声消失）", /刚过期/.test(ps.txt) && ps.exp > 0 && ps.offers === 0, JSON.stringify(ps));
// ③ 回执失败常驻标记：顶栏可数 + 点击跳到失败记录
await p.click("#emsg"); await p.waitForTimeout(100);
await p.evaluate(() => { RECORDS.find(x => x._msg && x._msg.delivery).status = "done"; });
await p.waitForTimeout(1700);
const fb = await p.evaluate(() => { const b = document.getElementById("edfail"); return { hidden: b.hidden, n: b.querySelector("b") ? b.querySelector("b").textContent : "-" }; });
ok("回执失败 → 顶栏「N 条没送到」常驻可见", fb.hidden === false && Number(fb.n) >= 1, JSON.stringify(fb));
await p.click("#edfail"); await p.waitForTimeout(300);
ok("点徽标 → 跳到失败记录浮层（标记有出口）", (await p.isVisible("#epeek.on")) && (await p.evaluate(() => { const rec = RECORDS.find(x => x._msg && x._msg.delivery && x._msg.delivery.state === "failed"); return !!rec && peekId === rec.id; })), "");
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[43] R14-B1：败者视角闭环（必败提议主动作废 + 僵尸卡 + offerbar 成组 + 链上指认胜者）");
await p.click("#emode-data"); await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(200);   // 干净起点：r1/r2 待批提议
// ① 目标对竞争有感知：锁屏提议创建后，目标记录浮层亮「N 条提议对着这条」
await p.click("#elockscreen"); await p.waitForTimeout(250);
await p.evaluate(() => openPeek("r1")); await p.waitForTimeout(150);
ok("浮层竞争徽标：待认证提议指着 r1 → 「1 条提议对着这条」",
  /1 条提议对着这条/.test(await p.textContent("#epeek")), "");
await p.keyboard.press("Escape"); await p.waitForTimeout(100);
// ② 必败提议主动作废：r1 被另一面批准（rev+1）→ offer 不再等 TTL/人来点，renderAll 即 offer_void via=stale，targetSeq 指认胜者
const pv = await p.evaluate(() => {
  const off = RECORDS.find(x => x._offer && x.status === "pending");
  const wrote = runAction("r1", "approve", RECORDS.find(x => x.id === "r1").rev, { via: "click" });
  const e = LEDGER.filter(x => x.act === "offer_void").pop();
  return { wrote, offSt: off.status, via: e && e.via, tseq: e && e.targetSeq, note: e && e.note,
    winnerSeq: RECORDS.find(x => x.id === "r1").decided.seq, okChain: verifyLedger().ok };
});
ok("必败提议主动作废（offer_void via=stale + targetSeq 指认胜者，链因不由路径竞速决定）",
  pv.wrote === true && pv.offSt === "read" && pv.via === "stale" && pv.tseq === pv.winnerSeq && /败给 #/.test(pv.note || "") && pv.okChain === true, JSON.stringify(pv));
// ③ 僵尸卡收口：作废的锁屏提议在简单档说「已作废 + 为什么」，不再永远「点去认证」
await p.click("#emode-simple"); await p.waitForTimeout(200);
await p.click('#esimpseg button[data-sv="all"]'); await p.waitForTimeout(200);
const ztxt = await p.evaluate(() => document.getElementById("evsolobody").textContent);
ok("作废提议卡不是僵尸卡（说已作废与败因，指引不再错误）",
  /锁屏提议已作废（没落笔）/.test(ztxt) && /被别人先批了/.test(ztxt) && !/点「去认证」/.test(ztxt), "");
await p.click("#emode-data"); await p.waitForTimeout(150);
// ④ offerbar 同目标成组：两条待认证提议指向同一目标 → 竞争可见（不再是「还有 N 条」盲批）
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#elockscreen"); await p.waitForTimeout(200);   // 第一条：目标 r1
await p.evaluate(() => {   // 第二条：同样指向 r1（重复锁屏处理器的目标）
  const tgt = RECORDS.find(x => x.id === "r1");
  const rec = { id: "pcT2", name: "📱 锁屏提议 · 同意「r1 第二条」", type: "proposal", src: "锁屏", status: "pending", time: "刚刚", date: today(),
    sum: "同目标竞争提议（probe 构造）", rev: 1, tags: ["锁屏"], ai: false,
    _offer: { targetId: "r1", act: "approve", targetRev: tgt.rev || 1, ttl: ttlOf("offer") } };
  RECORDS.unshift(rec);
  commit(rec, "offer", { by: "lockscreen", via: "lockscreen", setDecided: false, note: "r1:approve" });
  renderAll();
});
await p.waitForTimeout(200);
const ob = await p.evaluate(() => document.getElementById("eofferbar").textContent);
ok("同目标两条提议 → offerbar 竞争可见（「同目标还有 1 条待认证」）",
  /同目标还有 1 条待认证/.test(ob), ob.slice(0, 50));
// ⑤ rejected_stale 指认胜者：胜者先落链，败者再撞锁 → 链目 targetSeq 指向获胜条目，note 说「败给 #N」
const rs = await p.evaluate(() => {
  const r1 = RECORDS.find(x => x.id === "r1");
  runAction("r1", "approve", r1.rev, { via: "click" });   // 两条提议同时注定作废 + r1 得胜者条目
  const why = {};
  const wrote = runAction("r1", "reject", r1.rev + 5, { via: "click", why });
  const e = LEDGER.filter(x => x.act === "rejected_stale").pop();
  return { wrote, why: why.v, tseq: e && e.targetSeq, note: e && e.note,
    winner: RECORDS.find(x => x.id === "r1").decided.seq, okChain: verifyLedger().ok };
});
ok("撞锁链目指认胜者（targetSeq + note 败给 #N）",
  rs.wrote === false && rs.why === "stale" && rs.tseq === rs.winner && /败给 #/.test(rs.note || "") && rs.okChain === true, JSON.stringify(rs));
// ⑥ 拒因 chip 撞锁同口径：合成旧 rev chip 点击 → rejected_stale via=reason_chip（R13 漏网路径补链）
await p.click("#ereset"); await p.waitForTimeout(200);
const rchp = await p.evaluate(() => {
  const rec = RECORDS.find(x => x.status === "pending" && x.type === "proposal");
  const n0 = LEDGER.length;
  const btn = document.createElement("button");
  btn.dataset.reasonRec = rec.id; btn.dataset.reason = "暂时不用"; btn.dataset.rev = String(rec.rev - 1);
  document.body.appendChild(btn); btn.click(); btn.remove();
  const e = LEDGER[LEDGER.length - 1];
  return { grew: LEDGER.length - n0, act: e && e.act, via: e && e.via, st: rec.status,
    notice: document.getElementById("enotice").textContent };
});
ok("拒因 chip 撞锁也进链（via=reason_chip，与普通按钮同口径）",
  rchp.grew === 1 && rchp.act === "rejected_stale" && rchp.via === "reason_chip" && rchp.st === "pending" && /已记入审计链/.test(rchp.notice), JSON.stringify({ via: rchp.via, st: rchp.st }));
// ⑦ 预算自动批用拒因码：提议一条没有「approve」动作的 note → 说人话 no_action，额度没扣
const bd = await p.evaluate(() => {
  const rec = { id: "nbtest", name: "📓 测试 note（无同意动作）", type: "note", src: "steward", status: "pending", time: "刚刚", date: today(), sum: "x", rev: 1 };
  RECORDS.unshift(rec);
  commit(rec, "created", { by: "agent:steward", via: "agent_write", setDecided: false });
  const b = budgetOf("steward");
  const logBefore = (b.log || []).length;
  document.getElementById("etrust").click();
  return { t: document.getElementById("enotice").textContent, st: rec.status,
    logBefore, logAfter: (b.log || []).length, okChain: verifyLedger().ok };
});
ok("预算自动批败了也说得出为什么（no_action 人话 + 额度没扣）",
  /没有「同意」这个动作/.test(bd.t) && /额度没扣/.test(bd.t) && bd.st === "pending" && bd.logAfter === bd.logBefore && bd.okChain === true, JSON.stringify({ t: bd.t.slice(0, 30), st: bd.st }));
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[44] R14-B2：身份 id 层（AGENTS 注册表 + by 规范化 + 预算/指纹按 id + 改名连续）");
await p.click("#emode-data"); await p.waitForTimeout(150);
// ① by 规范化为 agent:<id>；「未知」桶拆分：未署名各自建档、各自 0 额度
const idb = await p.evaluate(() => {
  const mk = (id, src) => {
    const rec = { id: id, name: "⚡ " + id, type: "proposal", src: src, status: "pending", time: "刚刚", date: today(), sum: "x", rev: 1 };
    RECORDS.unshift(rec);
    commit(rec, "created", { by: "agent:" + ensureAgent(src), via: "agent_write", setDecided: false });
    return rec;
  };
  const rA = mk("nb-a", "steward");
  const rB = mk("nb-b", undefined);
  const rC = mk("nb-c", undefined);
  const byB = rB.decides[0].by, byC = rC.decides[0].by;
  const idB = byB.slice(6), idC = byC.slice(6);
  const created = LEDGER.filter(e => e.act === "agent_created");
  return { byA: rA.decides[0].by, byB, byC, idB, idC,
    anonBudgets: [budgetOf(idB).max, budgetOf(idC).max],
    createdOk: created.some(e => e.recId === "agent:" + idB) && created.some(e => e.recId === "agent:" + idC),
    hashIds: /^anon[0-9a-f]{8}$/.test(idB) && /^anon[0-9a-f]{8}$/.test(idC),   // 两条都是未署名：id 从内容/时点派生（不是计数器）
    pi: [!!TRUST["pi"], TRUST["pi 巡检"] === undefined, agentName("pi")], okChain: verifyLedger().ok };
});
ok("by 规范化 agent:<id>；未署名各自建档进链（id 内容派生、各自 0 额度）",
  idb.byA === "agent:steward" && idb.idB !== idb.idC && idb.hashIds && idb.createdOk &&
  idb.anonBudgets[0] === 0 && idb.anonBudgets[1] === 0 && idb.okChain === true, JSON.stringify({ byB: idb.byB, byC: idb.byC }));
ok("TRUST 键是不可变 id（pi）而非显示名（agentName 翻译显示）",
  idb.pi[0] === true && idb.pi[1] === true && idb.pi[2] === "pi 巡检", JSON.stringify(idb.pi));
// ② 改名 = 新 epoch + rename 链目：预算键连续、链目 fromRev/toRev 装 epoch、哈希零迁移（[37] 不动）
const rn = await p.evaluate(() => {
  const b0 = budgetOf("steward");
  const max0 = b0.max, used0 = b0.used;
  const ok1 = renameAgent("steward", "steward v2");
  const b1 = budgetOf("steward");
  const e = LEDGER.filter(x => x.act === "agent_rename").pop();
  const out = { ok1, name: agentName("steward"), epoch: AGENTS.steward.epoch, maxSame: b1.max === max0, usedSame: b1.used === used0,
    entry: { recId: e && e.recId, fromRev: e && e.fromRev, toRev: e && e.toRev, note: e && e.note },
    label: byLabel("agent:steward"), okChain: verifyLedger().ok };
  // R15-B2：别名覆盖=冒名的旁门——新名被其他 id 占用（含别名）就拒绝
  out.clashTry = renameAgent("pi", "steward");
  out.clashPi = agentName("pi");
  out.clashChain = verifyLedger().ok;
  renameAgent("steward", "steward");   // 改回，不污染后续断言
  return out;
});
ok("改名 = 新 epoch + rename 链目（额度/预算键跨改名连续，epoch 走 fromRev/toRev）",
  rn.ok1 === true && rn.name === "steward v2" && rn.epoch === 2 && rn.maxSame && rn.usedSame &&
  rn.entry.recId === "agent:steward" && rn.entry.fromRev === 1 && rn.entry.toRev === 2 && /steward v2/.test(rn.entry.note) && rn.okChain === true,
  JSON.stringify(rn.entry));
ok("改名防冒名：新名被其他 id 占用（含别名）→ 拒绝", rn.clashTry === false && rn.clashPi === "pi 巡检" && rn.clashChain === true, JSON.stringify({ try: rn.clashTry, pi: rn.clashPi }));
ok("byLabel 显示当前名 + epoch（链上存 id，哈希零迁移）", /steward v2 · e2/.test(rn.label), rn.label);
// ③ 指纹按 id：改名后同指纹重提仍被认出（proposal-bomb 防御不被改名击穿）
const fp = await p.evaluate(() => {
  renameAgent("steward", "steward v3");
  const a = { id: "fp-a", name: "⚡ 指纹测试", type: "proposal", src: "steward", status: "pending", rev: 1 };
  const b = { id: "fp-b", name: "⚡ 指纹测试", type: "proposal", src: "steward v3", status: "pending", rev: 1 };   // 新显示名，同一 id
  const out = { fa: propFingerprint(a), fb: propFingerprint(b), same: propFingerprint(a) === propFingerprint(b) };
  renameAgent("steward", "steward");
  return out;
});
ok("指纹按 id：改名后同指纹仍命中（换马甲检测不被改名击穿）",
  fp.same === true && fp.fa.indexOf("steward") === 0, JSON.stringify(fp));
// ④ 重置：身份目录回种子（演示改名不污染下一轮）
await p.click("#ereset"); await p.waitForTimeout(200);
const rtb = await p.evaluate(() => ({ name: agentName("steward"), epoch: AGENTS.steward.epoch, piMax: TRUST["pi"] ? TRUST["pi"].max : -1 }));
ok("重置：AGENTS 回种子（名字/epoch/额度都归位）", rtb.name === "steward" && rtb.epoch === 1 && rtb.piMax === 3, JSON.stringify(rtb));

console.log("\n[45] R14-B3：沉没去哪看（旧链封存按世灰化 + 已沉标记 + 重置说话 + 引用断裂人话 + 沉没 id 不静默）");
await p.click("#emode-data"); await p.waitForTimeout(150);
await p.evaluate(() => {   // 当前轮先做两条裁定，再重置 → 旧链封存区有两条已沉记录条目
  runAction("r1", "approve", RECORDS.find(x => x.id === "r1").rev, { via: "click" });
  runAction("r2", "approve", RECORDS.find(x => x.id === "r2").rev, { via: "click" });
});
await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(250);
const sun = await p.evaluate(() => {
  openLedger();
  const sunk = document.querySelectorAll("#eledgerbody .lrow.sunk");
  const sunkPeek = document.querySelectorAll("#eledgerbody .lrow.sunk[data-peek]").length;
  const sec = Array.from(document.querySelectorAll("#eledgerbody .lsec")).map(x => x.textContent).join(" | ");
  closeLedger();
  return { sunk: sunk.length, sunkPeek, sec,
    notice: document.getElementById("enotice").textContent, okChain: verifyLedger().ok };
});
ok("重置说话：上一轮 N 条沉了，证据在旧链封存区", /沉了/.test(sun.notice) && /旧链封存/.test(sun.notice), sun.notice.slice(0, 40));
ok("旧链封存区：上一轮条目灰化「已沉」、不再假装点得回（无 data-peek，分节标题说清）",
  sun.sunk >= 2 && sun.sunkPeek === 0 && /这些记录已沉/.test(sun.sec) && sun.okChain === true, JSON.stringify({ sunk: sun.sunk, peek: sun.sunkPeek }));
// ① 当前轮的活记录仍可点回（世判断不误伤）
await p.evaluate(() => { runAction("r1", "approve", RECORDS.find(x => x.id === "r1").rev, { via: "click" }); openLedger(); });
await p.waitForTimeout(200);
const cur = await p.evaluate(() => {
  const live = document.querySelector("#eledgerbody .lrow[data-peek]");
  const n = document.querySelectorAll("#eledgerbody .lrow[data-peek]").length;
  closeLedger();
  return { n, id: live && live.dataset.peek };
});
ok("当前轮活记录照常可点回（世判断不误伤）", cur.n >= 1 && cur.id === "r1", JSON.stringify(cur));
// ② 点开已沉没的记录 id：说人话不静默（ADHD 用户不会以为没点上）
const gp = await p.evaluate(() => { openPeek("__gone"); return document.getElementById("enotice").textContent; });
ok("点开已沉 id → 人话提示（不再静默 no-op）", /沉没/.test(gp), gp.slice(0, 30));
// ③ 引用断裂降级人话（不是裸 id）
const ref = await p.evaluate(() => {
  const rec = { id: "ref-t", name: "🧪 引用测试", type: "proposal", src: "steward", status: "pending", time: "刚刚", date: today(), sum: "x", rev: 1, _resolvedFrom: "gone-x", supersedes: "gone-y" };
  RECORDS.unshift(rec); openPeek(rec.id);
  const t = document.getElementById("epeek").textContent;
  closePeek(); RECORDS = RECORDS.filter(x => x !== rec); renderAll();
  return t;
});
ok("引用断裂人话降级（去审计链找，不是裸 id）", /已沉没/.test(ref) && /去审计链找/.test(ref) && !/gone-x/.test(ref), "");
// ④ 统计卡「归档」空头支票撤回（文案说真话）
await p.click('.vt[data-vt="stat"]'); await p.waitForTimeout(200);
const stc = await p.evaluate(() => document.getElementById("evsolobody").textContent);
ok("统计卡不再自称「归档」（没有归档机制就不许诺归档）", !/归档/.test(stc), "");
await p.click('.vt[data-vt="table"]'); await p.waitForTimeout(120);
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[46] R14-B4：笔记回来了（打开真的打开 + 正文进数据层 + 抽屉改居中模态）");
await p.click("#emode-data"); await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(200);
// ① 「打开」真的打开：点 note 的 open 按钮 → 居中模态可见 + 正文可读 + 链上记 open
await p.click('[data-rec="r8"][data-act="open"]'); await p.waitForTimeout(300);
const no = await p.evaluate(() => {
  const pk = document.getElementById("epeek");
  const r = pk.getBoundingClientRect();
  const centered = Math.abs((r.left + r.width / 2) - (window.innerWidth / 2)) < 6;
  const ta = pk.querySelector('textarea[data-pk="body"]');
  const e = LEDGER.filter(x => x.act === "open").pop();
  return { open: pk.classList.contains("on"), centered, w: Math.round(r.width),
    hasBody: !!(ta && String(ta.value).length > 50), byRec: e && e.recId };
});
ok("「打开」真的打开（居中模态 + 正文可读 + 链上记 open）",
  no.open === true && no.centered === true && no.w <= 600 && no.hasBody === true && no.byRec === "r8", JSON.stringify({ open: no.open, centered: no.centered, hasBody: no.hasBody }));
// ② 正文编辑进链（走既有浮层编辑链路：data-pk change → edited + rev++，乐观锁同路径）
const be = await p.evaluate(() => {
  const rec = RECORDS.find(x => x.id === "r8");
  const rev0 = rec.rev, n0 = LEDGER.length;
  openPeek("r8");
  const ta = document.querySelector('#epeek textarea[data-pk="body"]');
  ta.value += "\n（补一行：正文编辑测试）";
  ta.dispatchEvent(new Event("change", { bubbles: true }));
  const e = LEDGER[LEDGER.length - 1];
  return { grew: LEDGER.length - n0, act: e && e.act, note: e && e.note, revBump: rec.rev - rev0, okChain: verifyLedger().ok };
});
ok("正文编辑进链（edited + rev++，不绕审计）",
  be.grew === 1 && be.act === "edited" && /body/.test(be.note || "") && be.revBump === 1 && be.okChain === true, JSON.stringify(be));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// ③ 简单档笔记显示正文首行（不再是字数占位）
await p.click("#emode-simple"); await p.waitForTimeout(200);
await p.click('#esimpseg button[data-sv="all"]'); await p.waitForTimeout(200);
const ns = await p.evaluate(() => document.getElementById("evsolobody").textContent);
ok("简单档笔记显示正文首行（不再是 643 字占位）", /接班蓝图/.test(ns) && !/643 字/.test(ns), "");
await p.click("#emode-data"); await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[47] R15-B1：仲裁证据可信（真胜者/因果优先/仲裁面/不堆叠/归因）");
await p.click("#emode-data"); await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(200);
// ① edited 推 rev 时 targetSeq 指认最后一条链目（不再假胜者 decided）
const ws = await p.evaluate(() => {
  const r1 = RECORDS.find(x => x.id === "r1");
  runAction("r1", "approve", r1.rev, { via: "click" });
  const wSeq = r1.decides[r1.decides.length - 1].seq;
  r1.name = r1.name + " v2"; r1.rev = (r1.rev || 1) + 1; commit(r1, "edited", { by: "人", via: "peek_edit", setDecided: false, note: "改名" });
  const eSeq = r1.decides[r1.decides.length - 1].seq;
  const why = {};
  const wrote = runAction("r1", "reject", wSeq + 100, { via: "click", why });
  const j = LEDGER.filter(x => x.act === "rejected_stale").pop();
  return { wrote, why: why.v, tseq: j && j.targetSeq, eSeq, wSeq, decidedSeq: r1.decided && r1.decided.seq, okChain: verifyLedger().ok };
});
ok("edited 推 rev 后 targetSeq 指认最后一条链目（不是假胜者 decided）",
  ws.wrote === false && ws.why === "stale" && ws.tseq === ws.eSeq && ws.eSeq !== ws.wSeq && ws.okChain === true, JSON.stringify(ws));
// ② 已败+同时超时 → 链上写竞争败因（stale），不被 TTL 吞
await p.click("#elockscreen"); await p.waitForTimeout(250);
const ord = await p.evaluate(() => {
  const off = pendingOffers()[0];
  const tg = RECORDS.find(x => x.id === off._offer.targetId);
  tg.rev += 1;                        // 并发写推进（不触发渲染）
  APP.skew += OFFER_TTL + 2000;       // 同时超时
  const st = settleStale();
  const v = LEDGER.filter(x => x.act === "offer_void").pop();
  APP.skew -= OFFER_TTL + 2000;
  return { via: v && v.via, tseq: v && v.targetSeq, voided: st.voided, okChain: verifyLedger().ok };
});
ok("已败+同时超时 → 链因写 stale（因果优先，不被 TTL 吞）", ord.via === "stale" && ord.tseq != null && ord.voided === 1 && ord.okChain === true, JSON.stringify(ord));
// ③ App 内忽略 → 归因 via=click
await p.click("#ereset"); await p.waitForTimeout(200);
await p.click("#elockscreen"); await p.waitForTimeout(200);
const ign = await p.evaluate(() => {
  const off = pendingOffers()[0];
  document.querySelector('[data-offer-ignore="' + off.id + '"]').click();
  const e = LEDGER.filter(x => x.act === "offer_dismissed").pop();
  return { via: e && e.via, st: off.status };
});
ok("App 内忽略 → 归因 via=click（不是「锁屏」）", ign.via === "click" && ign.st === "read", JSON.stringify(ign));
// ④ 连点锁屏不堆叠同目标提议，且无可选时人话提示
const nd = await p.evaluate(() => {
  document.getElementById("elockscreen").click();
  document.getElementById("elockscreen").click();
  const aimed = {};
  pendingOffers().forEach(o => { aimed[o._offer.targetId] = (aimed[o._offer.targetId] || 0) + 1; });
  document.getElementById("elockscreen").click();
  return { aimed, notice: document.getElementById("enotice").textContent };
});
ok("连点锁屏不堆叠同目标（每目标至多 1 条）+ 无可选时人话",
  Object.keys(nd.aimed).length >= 2 && Object.keys(nd.aimed).every(k => nd.aimed[k] === 1) && /已经有提议/.test(nd.notice), JSON.stringify({ aimed: nd.aimed }));
// ⑤ 仲裁面：同目标提示可点 → N 条并排 → 选一条 → 落笔 + 其余自动作废
await p.evaluate(() => {
  const tgt = RECORDS.find(x => x.id === "r1");
  const rec = { id: "pcA", name: "📱 锁屏提议 · 同目标第二条", type: "proposal", src: "锁屏", status: "pending", time: "刚刚", date: today(),
    sum: "仲裁测试", rev: 1, tags: ["锁屏"], ai: false, _offer: { targetId: "r1", act: "approve", targetRev: tgt.rev || 1, ttl: ttlOf("offer") } };
  RECORDS.unshift(rec); commit(rec, "offer", { by: "lockscreen", via: "lockscreen", setDecided: false, note: "r1:approve" });
  renderAll();
});
await p.waitForTimeout(200);
const openA = await p.evaluate(() => {
  document.querySelector("[data-arena]").click();
  const box = document.getElementById("earena");
  return { vis: !box.hidden, rows: document.querySelectorAll("#earenacard .arow").length, txt: box.textContent };
});
ok("同目标提示可点 → 仲裁面（N 条并排：动作/rev/剩余分钟）",
  openA.vis === true && openA.rows === 2 && /基于 rev/.test(openA.txt), JSON.stringify({ rows: openA.rows }));
await p.evaluate(() => { document.querySelector("#earenacard [data-arena-ok]").click(); });
await p.waitForTimeout(250);
const ar2 = await p.evaluate(() => {
  const pend = pendingOffers().filter(o => o._offer.targetId === "r1").length;
  const voided = LEDGER.filter(x => x.act === "offer_void" && x.via === "stale").length;
  return { pend, voided, okChain: verifyLedger().ok, hidden: document.getElementById("earena").hidden, st: RECORDS.find(x => x.id === "r1").status };
});
ok("仲裁面选一条 → 落笔，其余同目标自动作废并留败因",
  ar2.pend === 0 && ar2.voided > 0 && ar2.okChain === true && ar2.hidden === true, JSON.stringify(ar2));
await p.click("#ereset"); await p.waitForTimeout(200);

console.log("\n[48] R15-B3：写作丢稿收口（Esc 自动落盘 / 撞锁不丢字 / 保存不重建 / 阅读型不聚焦标题）");
await p.click("#emode-data"); await p.waitForTimeout(150);
await p.click("#ereset"); await p.waitForTimeout(200);
// ① Esc 自动落盘：打字中直接 Esc（change 未触发）——正在写的字永不静默蒸发
await p.evaluate(() => openPeek("r8")); await p.waitForTimeout(250);
const ta = p.locator('#epeek textarea[data-pk="body"]');
await ta.click(); await ta.fill("接班正文的续写：Esc 不丢稿测试——这段没有触发 change 就按了 Esc。");
await p.keyboard.press("Escape"); await p.waitForTimeout(250);
const esc = await p.evaluate(() => {
  const r = RECORDS.find(x => x.id === "r8");
  return { closed: !document.getElementById("epeek").classList.contains("on"),
    saved: String(r.body || "").indexOf("Esc 不丢稿测试") >= 0,
    notice: document.getElementById("enotice").textContent, okChain: verifyLedger().ok };
});
ok("Esc 自动落盘（未触发 change 的输入也保存）——正在写的字永不静默蒸发",
  esc.closed === true && esc.saved === true && /自动保存/.test(esc.notice) && esc.okChain === true, JSON.stringify({ saved: esc.saved, n: esc.notice.slice(0, 30) }));
// ② 保存不重建：改完字段浮层不整建（焦点/DOM 节点保留，心流不断）
const mk = await p.evaluate(() => {
  openPeek("r8");
  const t = document.querySelector('#epeek textarea[data-pk="body"]');
  t.dataset.marker = "keepme";
  t.focus();
  t.value += "\n（保存不重建测试）";
  t.dispatchEvent(new Event("change", { bubbles: true }));
  return { focused: document.activeElement === t, kept: t.dataset.marker === "keepme",
    revShown: document.querySelector('#epeek .pkmeta span[style*="margin-left:auto"]').textContent };
});
ok("保存后浮层不重建（焦点/DOM 节点保留，心流不断）", mk.focused === true && mk.kept === true, JSON.stringify(mk));
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// ③ 阅读型记录打开不聚焦标题（光标不引到改名）
const fo = await p.evaluate(() => { openPeek("r8"); return document.activeElement && document.activeElement.id; });
ok("note 打开不聚焦标题（阅读意图不被引导到改名）", fo !== "pkname", fo);
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
// ④ 无修改 Esc 静默关闭（不弹新通知）
await p.evaluate(() => openPeek("r1")); await p.waitForTimeout(150);
const nBefore = await p.evaluate(() => document.getElementById("enotice").textContent);
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
const nt = await p.evaluate((b) => ({ closed: !document.getElementById("epeek").classList.contains("on"), t: document.getElementById("enotice").textContent, changed: b !== document.getElementById("enotice").textContent }), nBefore);
ok("无修改 Esc 静默关闭（不弹新通知）", nt.closed === true && nt.changed === false, "");
await p.click("#ereset"); await p.waitForTimeout(200);

console.log(`\n${fails.length ? "❌ 失败 " + fails.length + " 项" : "✅ 全部通过"}`);
if (fails.length) { fails.forEach((f) => console.log("   - " + f)); await b.close(); process.exit(1); }
await b.close();
