#!/usr/bin/env node
/* PF-2 字体按需预热 + PF-3 立绘重压/图片属性（2026-12-13）
 *
 * PF-2：启动后 warmFontsBoot 只热「当前字体组」，不再遍历 5 组；
 *       字体预载按 nd_fontset_v1 选当前组的 common 子集（默认组不预载文楷 3.26MB）；
 *       切组后字体族仍由 RP_THEME.applyFont 落到 --serif/--sans（文字正确性断言）。
 * PF-3：data/charimg 总体积 ≤10MB；PNG 已全部转 JPEG 且引用同步（零 .png 残留）；
 *       头像/立绘 <img> 带 width/height + loading=lazy + decoding=async（不抖动）。
 */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const WWW = path.join(ROOT, "www");
const rd = f => fs.readFileSync(path.join(WWW, f), "utf8");
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`); };

/* ---------- PF-2 ---------- */
const chatcore = rd("js/app_chat_core.js");
const html = rd("index.html");
const theme = rd("rp/theme.js");

const boot = (chatcore.match(/function warmFontsBoot\(\)\{[\s\S]*?\n\}/) || [""])[0];
t("warmFontsBoot 存在", boot.length > 50);
t("warmFontsBoot 不再遍历 FONTSETS", !boot.includes("FONTSETS.forEach"));
t("warmFontsBoot 只取当前组 fontDef(getFont())", boot.includes("RP_THEME.fontDef(RP_THEME.getFont())"));
t("warmFontsBoot 区分全文同族组", boot.includes("fullText"));
/* 预载是动态的：按 nd_fontset_v1 选文件 */
t("index.html 不再静态 preload 文楷", !html.includes('href="fonts/LXGWWenKai-400-common.woff2"'));
t("index.html 不再静态 preload 思源宋 600", !html.includes('href="fonts/NotoSerifSC-600-common.woff2"'));
t("index.html 动态预载读 nd_fontset_v1", /nd_fontset_v1/.test(html) && /MAP\[id\]/.test(html));
t("预载表覆盖 5 组", ["default", "songti", "wenkai", "maobi", "deyi"].every(k => new RegExp(k + ":").test(html)));
t("默认组只预载 1 个文件", /default: \["NotoSerifSC-600"\]/.test(html));

/* 字体族应用：applyFont 写 --serif/--sans 且落 localStorage（切组后文字正确的现有通道） */
t("applyFont 写 --serif", /root\.style\.setProperty\("--serif"/.test(theme));
t("applyFont 写 --sans", /root\.style\.setProperty\("--sans"/.test(theme));
t("applyFont 持久化 nd_fontset_v1", theme.includes('localStorage.setItem(FKEY'));
t("5 套字体组字段完整", (theme.match(/\{id:"(default|wenkai|songti|maobi|deyi)"/g) || []).length === 5);

/* ---------- PF-3 ---------- */
function dirBytes(dir) {
  let n = 0;
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) n += dirBytes(p); else n += fs.statSync(p).size;
  }
  return n;
}
function walk(dir, out = []) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const imgDir = path.join(WWW, "data/charimg");
const imgFiles = walk(imgDir);
const imgBytes = dirBytes(imgDir);
t(`charimg 总体积 ${(imgBytes / 1048576).toFixed(2)}MB ≤ 10MB`, imgBytes <= 10 * 1048576, imgBytes);
t("charimg 无 PNG 残留（全 JPEG）", imgFiles.every(f => /\.(jpg|jpeg)$/i.test(f)), imgFiles.filter(f => !/\.(jpg|jpeg)$/i.test(f)));
t("charimg 张数不变（46）", imgFiles.length === 46, imgFiles.length);
const avatars = walk(path.join(WWW, "data/avatars"));
t(`avatars 总体积 ${(dirBytes(path.join(WWW, "data/avatars")) / 1048576).toFixed(2)}MB ≤ 1.2MB`, dirBytes(path.join(WWW, "data/avatars")) <= 1.2 * 1048576);

/* 引用一致性：charimg.js 里每条路径真实存在（旧 png 名零残留） */
const charimgJs = rd("data/charimg.js");
t("charimg.js 无 .png 引用", !/charimg\/[^"]+\.png/.test(charimgJs));
const refs = [...charimgJs.matchAll(/"([^"]+\.(?:jpg|jpeg|png))"/g)].map(m => m[1]);
t("charimg.js 引用共 46 条", refs.length === 46, refs.length);
const missing = refs.filter(r => !fs.existsSync(path.join(WWW, r)));
t("charimg.js 引用文件全部存在", missing.length === 0, missing);

/* 图片属性：头像与立绘 img 带尺寸 + lazy + async */
const ui = rd("js/app_ui.js");
const mavImgs = [...ui.matchAll(/<img src="\$\{esc\((?:p\.url|av|url)\)\}"[^>]*>/g)].map(m => m[0]);
t("app_ui 头像 img 全部带 width/height", mavImgs.length >= 3 && mavImgs.every(s => /width="\d+"/.test(s) && /height="\d+"/.test(s)), mavImgs);
t("app_ui 头像 img 全部 lazy+async", mavImgs.length >= 3 && mavImgs.every(s => /loading="lazy"/.test(s) && /decoding="async"/.test(s)));
/* 其他角色图 <img>（charCardHTML / 选人页封面）也补齐 */
const appAll = require("./lib_appsrc.js").appSource(WWW);
const charCardImg = (appAll.match(/<img class="charimg"[^>]*>/g) || []);
t("charCardHTML 立绘 img 带尺寸+lazy", charCardImg.length > 0 && charCardImg.every(s => /width="\d+"/.test(s) && /height="\d+"/.test(s) && /loading="lazy"/.test(s)), charCardImg);

console.log(`\npf2-pf3: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
