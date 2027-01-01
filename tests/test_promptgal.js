"use strict";
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const { parsePlaceholders, ratioOf, adultReason, selectWorks } = require("../tools/build_prompt_gallery");

const DATA = JSON.parse(fs.readFileSync("www/data/prompt_gallery.js", "utf8")
  .replace(/^window\.__PROMPT_GALLERY_DATA__\s*=\s*/, "").replace(/;\s*$/, ""));
const UI = fs.readFileSync("www/js/app_promptgal.js", "utf8");
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

t("占位符解析：普通引号与转义引号都得到 name/default", () => {
  const p = '{argument name="character" default="林黛玉"} / {argument name=\\"scene\\" default=\\"潇湘馆\\"}';
  assert.deepStrictEqual(parsePlaceholders(p), [
    { name: "character", default: "林黛玉" }, { name: "scene", default: "潇湘馆" }
  ]);
});

t("占位符填空：重复占位符全部替换，未提供值保留 default", () => {
  const p = '{argument name="character" default="角色"} 在 {argument name="scene" default="场景"}，再次出现 {argument name="character" default="角色"}';
  const out = vm.runInNewContext(`(${JSON.stringify(p)}).replace(/\\{argument\\s+name=(\\\\?\")(.*?)\\1\\s+default=\\1(.*?)\\1\\s*\\}/g, function(all, q, name, def){ return name === "character" ? "黛玉" : def; })`);
  assert.strictEqual(out, "黛玉 在 场景，再次出现 黛玉");
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  vm.runInContext(UI, ctx);
  assert.strictEqual(vm.runInContext(`promptGalleryFill(${JSON.stringify(p)}, {character:"黛玉"})`, ctx), "黛玉 在 场景，再次出现 黛玉");
});

t("精选产物：条数、字段、画风图鉴分组和文件体积", () => {
  assert(DATA.length >= 300 && DATA.length <= 500);
  assert.strictEqual(DATA.filter(x => x.category === "画风图鉴").length, 32);
  assert(DATA.filter(x => x.placeholders.length > 0).length >= 300 - 40);
  assert(new Set(DATA.map(x => x.prompt.slice(0, 200))).size === DATA.length);
  const keys = Object.keys(DATA[0]).sort();
  assert.deepStrictEqual(keys, ["category", "id", "placeholders", "prompt", "ratio", "subcategory", "title"]);
  assert(fs.statSync("www/data/prompt_gallery.js").size <= 400 * 1024);
  assert.strictEqual(ratioOf(1024, 1536), "2:3");
});

t("离线筛选：成人子类/成人词过滤，相关分类保留，首 200 字去重", () => {
  assert(adultReason({subcategory: "大凶美女", title: "安全", prompt: "普通"}));
  assert(adultReason({subcategory: "动漫", title: "安全", prompt: "明确的比基尼写真"}));
  assert.strictEqual(adultReason({subcategory: "动漫", title: "古风少女", prompt: "水墨山水与角色板"}), "");
  const picked = selectWorks([
    {id: "a", title: "好", category: "动漫二次元", subcategory: "动漫", width: 1, height: 1, prompt: "短模板 {argument name=\"subject\" default=\"人\"}"},
    {id: "b", title: "重复", category: "动漫二次元", subcategory: "动漫", width: 1, height: 1, prompt: "短模板 {argument name=\"subject\" default=\"人\"} 后文不同"},
    {id: "c", title: "成人", category: "动漫二次元", subcategory: "动漫", width: 1, height: 1, prompt: "比基尼写真"},
    {id: "d", title: "无关但子类相关", category: "海报设计", subcategory: "电影封面", width: 2, height: 3, prompt: "电影封面"},
    {id: "e", title: "无关", category: "产品电商", subcategory: "商品", width: 1, height: 1, prompt: "商品"}
  ], {target: 10, maxBytes: 100000});
  assert.strictEqual(picked.output.length, 3);
  assert(!picked.output.some(x => x.title === "成人" || x.title === "无关"));
  assert.strictEqual(picked.output.find(x => x.id === "d").ratio, "2:3");
});

t("分类筛选与关键词搜索：标题/分类/提示词均可命中", () => {
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  vm.runInContext(UI, ctx);
  const match = vm.runInContext("promptGalleryMatches", ctx);
  assert.strictEqual(match({title: "古风角色", category: "动漫二次元", subcategory: "角色板", prompt: "山水"}, "动漫二次元", "古风"), true);
  assert.strictEqual(match({title: "海报", category: "海报设计", subcategory: "电影封面", prompt: "东方水墨"}, "动漫二次元", "电影"), false);
  assert.strictEqual(match({title: "海报", category: "海报设计", subcategory: "电影封面", prompt: "东方水墨"}, "全部", "水墨"), true);
});

t("模板文本渲染转义：prompt 中的 HTML 不产生裸标签", () => {
  const ctx = { window: {}, console, escH: s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;") };
  vm.createContext(ctx);
  vm.runInContext(UI, ctx);
  const out = vm.runInContext("promptGalleryEsc('<img src=x onerror=alert(1)>')", ctx);
  assert.strictEqual(out, "&lt;img src=x onerror=alert(1)&gt;");
  assert(!UI.includes("<pre>' + item.prompt"));
});

t("懒加载接线：模板数据不在 startup，入口和动态 script 在位", () => {
  const html = fs.readFileSync("www/index.html", "utf8");
  const startup = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(html)[1];
  assert(!startup.includes("app_promptgal.js"));
  assert(!startup.includes("prompt_gallery.js"));
  assert(html.includes('<script src="js/app_promptgal.js"></script>'));
  assert(UI.includes('script.src = "data/prompt_gallery.js"'));
  assert(fs.readFileSync("www/js/app_gallery.js", "utf8").includes('onclick="showPromptGallery()"'));
});

console.log("PASS:", n, "项");
