#!/usr/bin/env node
/* =========================================================
   bump-version.mjs — バージョンの自動採番（SemVer）
   usage:
     node scripts/bump-version.mjs patch [--note "…"]
     node scripts/bump-version.mjs minor [--note "…"] [--date 2026-12-13]
     node scripts/bump-version.mjs major [--note "…"]
     node scripts/bump-version.mjs --show
   正本: js/version.js
   同期先: index.html の ?v= / <title> / バージョン表示のフォールバック
   ========================================================= */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(new URL("..", import.meta.url).pathname);
const versionFile = path.join(root, "js", "version.js");
const htmlFile = path.join(root, "index.html");

const args = process.argv.slice(2);
const kind = args.find((a) => ["patch", "minor", "major"].includes(a));
const noteIdx = args.indexOf("--note");
const note = noteIdx >= 0 ? args[noteIdx + 1] : "";
const dateIdx = args.indexOf("--date");
const date = dateIdx >= 0 ? args[dateIdx + 1] : new Date().toISOString().slice(0, 10);

let src = fs.readFileSync(versionFile, "utf8");
const cur = src.match(/version:\s*"(\d+)\.(\d+)\.(\d+)"/);
if (!cur) {
  console.error("js/version.js に version が見つかりません");
  process.exit(1);
}
const [maj, min, pat] = cur.slice(1).map(Number);

if (!kind) {
  console.log(`現在のバージョン: v${maj}.${min}.${pat}`);
  console.log("usage: node scripts/bump-version.mjs patch|minor|major [--note \"変更内容\"]");
  process.exit(0);
}

let next;
if (kind === "major") next = [maj + 1, 0, 0];
else if (kind === "minor") next = [maj, min + 1, 0];
else next = [maj, min, pat + 1];
const nextStr = next.join(".");
const prevStr = `${maj}.${min}.${pat}`;

/* --- js/version.js を書き換え --- */
src = src.replace(/(version:\s*")\d+\.\d+\.\d+(")/, `$1${nextStr}$2`);
src = src.replace(/(released:\s*")[^"]*(")/, `$1${date}$2`);
src = src.replace(/(build:\s*")[^"]*(")/, `$1b${date.replace(/-/g, "")}-${kind}$2`);

const entry = `      {\n        version: "${nextStr}",\n        date: ${JSON.stringify(date)},\n        kind: ${JSON.stringify(kind)},\n        changes: [\n          ${JSON.stringify(note || `${kind} 更新`)}\n        ]\n      },\n`;
src = src.replace(/(history:\s*\[\n)/, `$1${entry}`);
fs.writeFileSync(versionFile, src);

/* --- index.html のアセット版数とフォールバック表記を同期 --- */
let html = fs.readFileSync(htmlFile, "utf8");
html = html.replace(/\?v=[\d.]+/g, `?v=${nextStr}`);
html = html.replace(/(<em data-app-version[^>]*>)v[\d.]+ FREE(<\/em>)/, `$1v${nextStr} FREE$2`);
html = html.replace(/<title>[^<]*<\/title>/, `<title>Blue Stamp AI Council v${nextStr} — 自動討論・記事生成プラットフォーム</title>`);
fs.writeFileSync(htmlFile, html);

console.log(`v${prevStr} → v${nextStr} (${kind})`);
console.log("更新: js/version.js, index.html の ?v= / title / 表示フォールバック");
