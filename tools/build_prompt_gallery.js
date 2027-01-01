#!/usr/bin/env node
/*
 * Build the offline prompt-gallery subset used by the app.
 * Source is intentionally outside the repository and is never modified.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DEFAULT_SOURCE = "/home/hatch/workspace/research_notes/prompt-gallery/data/works.json";
const DEFAULT_OUTPUT = path.resolve(__dirname, "../www/data/prompt_gallery.js");
const TARGET_COUNT = 420;
const MAX_BYTES = 390 * 1024;
const CORE_CATEGORIES = new Set(["动漫二次元", "插画艺术", "画风图鉴", "游戏", "建筑空间"]);
const RELATED_SUBCATEGORY = /(古风|东方|电影封面|角色板)/;
const ADULT_SUBCATEGORY = /(大凶|不漏诱惑|媚眼诱惑|性感写真|成人|色情)/;
const ADULT_TERMS = [
  "色情", "成人内容", "成人向", "性爱", "性交", "淫秽", "裸体", "全裸", "裸身", "露点",
  "私处", "阴部", "生殖器", "口交", "肛交", "自慰", "露乳", "乳沟", "巨乳", "爆乳",
  "内衣", "比基尼", "丁字裤", "床照", "裸露", "性暗示", "性感写真", "诱惑写真"
];

function parsePlaceholders(prompt) {
  const out = [];
  const seen = new Set();
  const re = /\{argument\s+name=(\\?")(.*?)\1\s+default=\1(.*?)\1\s*\}/g;
  let m;
  while ((m = re.exec(String(prompt || "")))) {
    const name = m[2].replace(/\\"/g, '"').trim();
    const value = m[3].replace(/\\"/g, '"');
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, default: value });
  }
  return out;
}

function ratioOf(width, height) {
  const w = Number(width), h = Number(height);
  if (!(w > 0) || !(h > 0)) return "";
  let a = Math.round(w), b = Math.round(h);
  while (b) { const t = a % b; a = b; b = t; }
  return `${Math.round(w) / a}:${Math.round(h) / a}`;
}

function isRelevant(work) {
  return CORE_CATEGORIES.has(String(work.category || "")) || RELATED_SUBCATEGORY.test(String(work.subcategory || ""));
}

function adultReason(work) {
  const subcategory = String(work.subcategory || "");
  if (ADULT_SUBCATEGORY.test(subcategory)) return `subcategory:${subcategory}`;
  const haystack = `${String(work.title || "")}\n${String(work.prompt || "")}`;
  for (const term of ADULT_TERMS) if (haystack.includes(term)) return `text:${term}`;
  return "";
}

function first200Hash(prompt) {
  return crypto.createHash("sha1").update(String(prompt || "").slice(0, 200)).digest("hex");
}

function scoreWork(work, placeholders) {
  const categoryScore = CORE_CATEGORIES.has(String(work.category || "")) ? 500 : 0;
  const subcategoryScore = RELATED_SUBCATEGORY.test(String(work.subcategory || "")) ? 450 : 0;
  const styleScore = work.category === "画风图鉴" ? 10000 : 0;
  const templateScore = placeholders.length ? 4000 + placeholders.length * 180 : 0;
  const length = String(work.prompt || "").length;
  // Shorter templates keep the lazy file below the 400 KB delivery target while
  // still ranking placeholder skeletons above prose-only examples.
  const lengthScore = Math.max(-5000, 1400 - length * 2.5);
  return styleScore + templateScore + categoryScore + subcategoryScore + lengthScore;
}

function compactWork(work, placeholders) {
  return {
    id: String(work.id == null ? "" : work.id),
    title: String(work.title || ""),
    category: String(work.category || ""),
    subcategory: String(work.subcategory || ""),
    prompt: String(work.prompt || ""),
    ratio: ratioOf(work.width, work.height),
    placeholders
  };
}

function selectWorks(input, options = {}) {
  const target = Number(options.target || TARGET_COUNT);
  const byteLimit = Number(options.maxBytes || MAX_BYTES);
  const candidates = [];
  const seen = new Set();
  const stats = { source: input.length, relevant: 0, adult: 0, noPrompt: 0, duplicate: 0 };

  for (const work of input) {
    if (!isRelevant(work)) continue;
    stats.relevant++;
    if (!String(work.prompt || "").trim()) { stats.noPrompt++; continue; }
    if (adultReason(work)) { stats.adult++; continue; }
    const placeholders = parsePlaceholders(work.prompt);
    const key = first200Hash(work.prompt);
    if (seen.has(key)) { stats.duplicate++; continue; }
    seen.add(key);
    candidates.push({ work, placeholders, score: scoreWork(work, placeholders) });
  }

  candidates.sort((a, b) => b.score - a.score || String(a.work.id).localeCompare(String(b.work.id)));
  const selected = [];
  const selectedKeys = new Set();
  const add = item => {
    if (selected.length >= target) return false;
    const key = first200Hash(item.work.prompt);
    if (selectedKeys.has(key)) return false;
    const next = compactWork(item.work, item.placeholders);
    const bytes = Buffer.byteLength(JSON.stringify(selected.concat(next)), "utf8");
    if (bytes > byteLimit) return false;
    selectedKeys.add(key);
    selected.push(next);
    return true;
  };

  // Keep the complete style atlas as its own visible group whenever possible.
  for (const item of candidates.filter(x => x.work.category === "画风图鉴")) add(item);
  for (const item of candidates) if (selected.length < target) add(item);

  const output = selected;
  stats.selected = output.length;
  stats.styleAtlas = output.filter(x => x.category === "画风图鉴").length;
  stats.template = output.filter(x => x.placeholders.length > 0).length;
  stats.bytes = Buffer.byteLength(JSON.stringify(output), "utf8");
  return { output, stats };
}

function main() {
  const source = path.resolve(process.argv[2] || DEFAULT_SOURCE);
  const output = path.resolve(process.argv[3] || DEFAULT_OUTPUT);
  const input = JSON.parse(fs.readFileSync(source, "utf8"));
  if (!Array.isArray(input)) throw new Error("works.json must contain an array");
  const { output: selected, stats } = selectWorks(input);
  if (selected.length < 300) throw new Error(`only selected ${selected.length} works`);
  if (selected.length > 500) throw new Error(`selected ${selected.length} works`);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const payload = "window.__PROMPT_GALLERY_DATA__ = " + JSON.stringify(selected) + ";\n";
  fs.writeFileSync(output, payload, "utf8");
  stats.bytes = Buffer.byteLength(payload, "utf8");
  console.log(JSON.stringify({ source, output, ...stats }, null, 2));
}

if (require.main === module) main();
module.exports = { parsePlaceholders, ratioOf, isRelevant, adultReason, selectWorks };
