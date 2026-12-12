#!/usr/bin/env node
// snap.mjs — 原型版本快照 / 回滚 / 列表
//
//   node snap.mjs                       # 快照当前 index.html（自动递增版本号）
//   node snap.mjs -m "三投影动作按钮"    # 带说明
//   node snap.mjs --list                # 列出所有版本
//   node snap.mjs --diff 3              # 对比 v003 与当前
//   node snap.mjs --restore 3           # 回滚到 v003（当前文件先自动备份为 pre-restore）
//
// 快照只存 index.html（唯一产物），README/probe 走 git。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, "index.html");
const VDIR = path.join(ROOT, "versions");
const IDX = path.join(VDIR, "index.json");

const args = process.argv.slice(2);
const opt = (name, def = null) => {
	const i = args.indexOf(name);
	return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : def;
};
const flag = (name) => args.includes(name);

fs.mkdirSync(VDIR, { recursive: true });
const idx = fs.existsSync(IDX) ? JSON.parse(fs.readFileSync(IDX, "utf8")) : { versions: [] };
const hash = (s) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 10);

if (flag("--list")) {
	if (!idx.versions.length) console.log("（还没有版本）");
	for (const v of idx.versions) {
		const cur = v.sha === hash(fs.readFileSync(SRC, "utf8")) ? " ← 当前" : "";
		console.log(`v${String(v.n).padStart(3, "0")}  ${v.time.slice(0, 16)}  ${String(v.bytes).padStart(7)}B  ${v.note}${cur}`);
	}
	process.exit(0);
}

const n = opt("--restore") ?? opt("--diff");
if (n) {
	const v = idx.versions.find((x) => x.n === Number(n));
	if (!v) { console.error(`没有 v${n}`); process.exit(1); }
	const p = path.join(VDIR, v.file);
	const old = fs.readFileSync(p, "utf8");

	if (flag("--diff")) {
		const cur = fs.readFileSync(SRC, "utf8");
		const ol = old.split("\n"), cl = cur.split("\n");
		console.log(`v${String(v.n).padStart(3, "0")} (${ol.length} 行 ${v.bytes}B)  →  当前 (${cl.length} 行 ${Buffer.byteLength(cur)}B)`);
		console.log(`变化：${cl.length - ol.length >= 0 ? "+" : ""}${cl.length - ol.length} 行`);
		process.exit(0);
	}

	// restore
	const bak = `index.pre-restore-${Date.now()}.html`;
	fs.copyFileSync(SRC, path.join(VDIR, bak));
	fs.writeFileSync(SRC, old);
	idx.versions.push({
		n: idx.versions.at(-1).n + 1,
		time: new Date().toISOString(),
		bytes: Buffer.byteLength(old),
		sha: v.sha,
		file: bak,
		note: `回滚前自动备份（回滚到 v${String(v.n).padStart(3, "0")}）`,
	});
	fs.writeFileSync(IDX, JSON.stringify(idx, null, 1));
	console.log(`✓ 已回滚到 v${String(v.n).padStart(3, "0")}：${v.note}`);
	console.log(`  回滚前的版本存为 ${bak}（要撤销回滚就 --restore ${idx.versions.at(-1).n}）`);
	process.exit(0);
}

// 建快照
const src = fs.readFileSync(SRC, "utf8");
const sha = hash(src);
if (idx.versions.length && idx.versions.at(-1).sha === sha) {
	console.log("内容与上一版相同，不重复快照。");
	process.exit(0);
}
const next = (idx.versions.at(-1)?.n ?? 0) + 1;
const file = `v${String(next).padStart(3, "0")}.html`;
fs.writeFileSync(path.join(VDIR, file), src);
idx.versions.push({
	n: next,
	time: new Date().toISOString(),
	bytes: Buffer.byteLength(src),
	sha,
	file,
	note: opt("-m", opt("--message", "（无说明）")),
});
fs.writeFileSync(IDX, JSON.stringify(idx, null, 1));
console.log(`✓ v${String(next).padStart(3, "0")}  ${Buffer.byteLength(src)}B  ${idx.versions.at(-1).note}`);
console.log(`  累计 ${idx.versions.length} 版`);
