/* RP_SPACE P2「间」候选卡草稿 UI 接线回归：
 * intent 路由（draft_card → buildDraftMessages/parseDraftReply/validateDraft；
 * query/answer 保持旧只读 buildMessages 路径）、候选卡预览渲染（安全 DOM/textContent）、
 * validation errors 禁用应用、应用到新卡/存为草稿卡经 confirm 后走现有建卡/存卡 API
 * 且不修改当前 base/主线/世界书、草稿路由不写旧对话记录。
 * 纯 Node + VM + 轻量假 DOM，不联网，不调用 LLM。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, detail ? (":: " + detail) : ""); }
};
const read = rel => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");

/* ================= 1. 静态接线检查 ================= */
const ac = read("www/js/app_character.js");
const sStart = ac.indexOf("/* ============ 间 · 局外聊天");
const sEnd = ac.indexOf("/* ============ 小剧场 · 棱", sStart);
const sBlock = sStart >= 0 && sEnd > sStart ? ac.slice(sStart, sEnd) : "";
t("间面板区块存在", sBlock.length > 0);
const archiveStart = ac.indexOf("/* 1j. 2026-12-18 间 · 局外聊天");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
t("档案页面板含候选卡预览容器与「应用到新卡」「存为草稿卡」「丢弃草稿」按钮",
  archiveBlock.includes('id="spaceDraft"')
  && archiveBlock.includes('id="spaceDraftApply"')
  && archiveBlock.includes('id="spaceDraftSave"')
  && archiveBlock.includes('id="spaceDraftDiscard"')
  && archiveBlock.includes("应用到新卡")
  && archiveBlock.includes("存为草稿卡")
  && archiveBlock.includes('data-space-act="draft-apply"')
  && archiveBlock.includes('data-space-act="draft-save"'));
t("发送路径按 RP_SPACE.classifyIntent 路由 draft_card 到草稿 API",
  /RP_SPACE\.classifyIntent\(text\)/.test(sBlock)
  && /intent === "draft_card"/.test(sBlock)
  && /RP_SPACE\.buildDraftMessages\(/.test(sBlock)
  && /RP_SPACE\.parseDraftReply\(/.test(sBlock)
  && /RP_SPACE\.validateDraft\(/.test(sBlock)
  && /RP_SPACE\.buildApplyPatch\(/.test(sBlock));
t("预览渲染包含 name/description/personality/scenario/首句/tags/warnings 且用 DOM/textContent",
  sBlock.includes('addLine("name"')
  && sBlock.includes('addLine("description"')
  && sBlock.includes('addLine("personality"')
  && sBlock.includes('addLine("scenario"')
  && sBlock.includes('addLine("首句（first_mes）"')
  && sBlock.includes('addLine("tags"')
  && sBlock.includes('addLine("warnings"')
  && /function spaceDraftRender\(/.test(sBlock));
const renderStart = sBlock.indexOf("function spaceDraftRender(");
const renderEnd = sBlock.indexOf("function spaceDraftValidateCurrent(", renderStart);
const renderBlock = renderStart >= 0 && renderEnd > renderStart ? sBlock.slice(renderStart, renderEnd) : "";
t("spaceDraftRender 不含 innerHTML/insertAdjacentHTML，全部 textContent 填值",
  renderBlock.length > 0 && !/innerHTML/.test(renderBlock)
  && !/insertAdjacentHTML/.test(renderBlock)
  && sBlock.includes("el.textContent = String(text)")
  && renderBlock.includes("spaceDraftNode("));
t("校验失败时禁用应用/保存按钮",
  /if\(applyBtn\) applyBtn\.disabled = !ok/.test(sBlock)
  && /if\(saveBtn\) saveBtn\.disabled = !ok/.test(sBlock)
  && /校验错误（不可应用）/.test(sBlock));
t("应用到新卡/存为草稿卡经 window.confirm 并走既有 RP_CARDIMPORT / RP_WRITER API",
  sBlock.includes("function spaceDraftApplyNew(")
  && sBlock.includes("function spaceDraftSaveCard(")
  && sBlock.includes("RP_CARDIMPORT.normalizeTavern")
  && sBlock.includes("RP_CARDIMPORT.add")
  && sBlock.includes("RP_WRITER.getCustomChars")
  && sBlock.includes("RP_WRITER.saveCustomChars")
  && (sBlock.match(/window\.confirm\(/g) || []).length >= 2
  && sBlock.includes("spaceDraftApplyPatch()"));
t("草稿/新卡不直接写 localStorage、不改当前卡/主线/世界书 API",
  !/localStorage\.setItem\(/.test(sBlock + archiveBlock)
  && !/\b(?:saveHist|getHist|setHist)\s*\(/.test(sBlock + archiveBlock)
  && !/setLore|saveLore|RP_LOREBOOK\.(?:save|add)/.test(sBlock + archiveBlock));
t("旧 query/answer 路径保持原 buildMessages 与 RP_NET.complete(cfg, msgs, 0.6, null, {maxTokens:1000})",
  /RP_SPACE\.buildMessages\(/.test(sBlock)
  && sBlock.includes("RP_NET.complete(cfg, msgs, 0.6, null, {maxTokens:1000})"));
t("新 UI 无内联 onclick/change 属性",
  !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(sBlock + archiveBlock));

/* ================= 2. 假 DOM ================= */
class El {
  constructor(tag){
    this.tagName = String(tag || "div").toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attributes = {};
    this.style = {};
    this.listeners = {};
    this.className = "";
    this.id = "";
    this.value = "";
    this.disabled = false;
    this._text = "";
    this._html = "";
  }
  get firstChild(){ return this.children.length ? this.children[0] : null; }
  appendChild(c){
    if(!c) return c;
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  removeChild(c){
    const i = this.children.indexOf(c);
    if(i >= 0){ this.children.splice(i, 1); c.parentNode = null; }
    return c;
  }
  setAttribute(k, v){
    this.attributes[String(k)] = String(v);
    if(k === "id") this.id = String(v);
    if(k === "class") this.className = String(v);
  }
  getAttribute(k){
    return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null;
  }
  addEventListener(type, fn){
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  }
  set textContent(v){ this._text = v == null ? "" : String(v); this.children = []; }
  get textContent(){
    return this._text + this.children.map(c => c.textContent || "").join("");
  }
  set innerHTML(v){ this._html = v == null ? "" : String(v); this.children = []; }
  get innerHTML(){ return this._html; }
  querySelectorAll(sel){
    const out = [];
    const walk = el => {
      for(const c of el.children){
        if(sel === "*" || c.tagName === String(sel || "").toUpperCase()) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
}
function mkDoc(){
  const byId = {};
  return {
    createElement(tag){ return new El(tag); },
    getElementById(id){ return byId[id] || null; },
    __set(id, tag){
      const el = new El(tag || "div");
      el.id = id;
      byId[id] = el;
      return el;
    }
  };
}

/* ================= 3. 面板块行为 VM ================= */
const store = new Map();
const localStorage = {
  getItem: k => store.has(k) ? store.get(k) : null,
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: k => { store.delete(k); },
  clear: () => { store.clear(); }
};
const document = mkDoc();
const ids = ["spacePanel", "spaceMeta", "spaceList", "spaceInput", "spaceSend",
  "spaceClear", "spaceMsg", "spaceDraft", "spaceDraftApply", "spaceDraftSave", "spaceDraftDiscard"];
ids.forEach(id => document.__set(id));

let confirmResult = true;
const ctx = {
  console: { log(){}, warn(){}, error(){}, info(){} },
  JSON, Math, Date, parseInt, parseFloat, isFinite, String, Number, Object, Array,
  Boolean, RegExp, Map, Set, Promise, setTimeout, clearTimeout,
  setInterval: () => 0, clearInterval(){}, localStorage, document,
  confirm: () => confirmResult
};
ctx.window = ctx; ctx.globalThis = ctx;
function esc(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
ctx.esc = esc;
vm.createContext(ctx);
vm.runInContext(read("www/rp/space.js"), ctx, { filename: "rp/space.js" });
const S = vm.runInContext("RP_SPACE", ctx);

/* 网络桩：记录每次调用参数，按队列返回 */
const netCalls = [];
let netQueue = [];
ctx.RP_NET = {
  complete: function(cfg, msgs, temp, signal, opts){
    netCalls.push({ cfg, msgs, temp, signal, opts });
    const v = netQueue.length ? netQueue.shift() : "";
    return Promise.resolve(v);
  }
};
/* 小助手配置桩 */
ctx.RP_LLM = { resolve: () => ({ base: "http://local.test", key: "k", model: "m" }) };

/* 现有建卡/存卡 API 桩（记录写入，不联网） */
const importedCards = [];
let cardImportAdded = 0;
ctx.RP_CARDIMPORT = {
  list: () => importedCards.slice(),
  find: name => importedCards.find(c => c.name === name) || null,
  normalizeTavern: d => ({
    id: "imp_" + d.name,
    name: d.name,
    novel: (d.tags && d.tags[0]) || "导入角色卡",
    fields: {
      core_identity: d.description || "",
      core_traits: d.personality || ""
    },
    greeting: d.first_mes || "",
    altGreetings: Array.isArray(d.alternate_greetings) ? d.alternate_greetings.slice() : [],
    scenario: d.scenario || "",
    tags: Array.isArray(d.tags) ? d.tags.slice() : [],
    raw: JSON.parse(JSON.stringify(d))
  }),
  add: card => { cardImportAdded++; importedCards.unshift(card); return card; }
};
const customCards = [];
ctx.RP_WRITER = {
  getCustomChars: () => customCards.slice(),
  saveCustomChars: list => { customCards.length = 0; list.forEach(c => customCards.push(c)); },
  findCustom: name => customCards.find(c => c.name === name) || null
};

vm.runInContext(sBlock, ctx, { filename: "app_character-space.js" });
async function main(){
const baseCard = {
  name: "阿茶",
  description: "茶馆掌柜原设定",
  personality: "温和",
  scenario: "老街茶馆",
  worldbook: [{ title: "世界书条目", content: "不可修改" }]
};
const baseSnap = JSON.stringify(baseCard);
const scope = S.scopeKey("imported", "阿茶");
const inputEl = document.getElementById("spaceInput");
const sendBtn = document.getElementById("spaceSend");
const clearBtn = document.getElementById("spaceClear");
const msgEl = document.getElementById("spaceMsg");
const draftBox = document.getElementById("spaceDraft");
const applyBtn = document.getElementById("spaceDraftApply");
const saveDraftBtn = document.getElementById("spaceDraftSave");
const discardBtn = document.getElementById("spaceDraftDiscard");
const scopeBefore = S.load(scope);

vm.runInContext("spacePanelBind('imported', '阿茶', __base);", Object.assign(ctx, { __base: baseCard }));
t("初始绑定：候选卡预览为空，应用/保存/丢弃按钮禁用",
  draftBox.children.length === 0 && applyBtn.disabled === true
  && saveDraftBtn.disabled === true && discardBtn.disabled === true);

/* 3.1 旧 query / answer 路径保持只读回答 */
t("classifyIntent 路由：查询/普通请求不走 draft_card",
  S.classifyIntent("分析一下设定矛盾") === "query"
  && S.classifyIntent("你好") === "answer"
  && S.classifyIntent("帮我生成一张角色卡") === "draft_card");
async function sendText(text){
  inputEl.value = text;
  await sendBtn.listeners.click[0]();
}
netQueue.push("分析回答：存在两处设定矛盾。");
await sendText("分析一下设定矛盾");
let call = netCalls[netCalls.length - 1];
let stAfterQuery = S.load(scope);
t("旧 query 路径仍用 RP_SPACE.buildMessages 与 0.6/1000 参数",
  call.msgs.length === 2 && call.msgs[0].role === "system"
  && call.msgs[0].content.includes("局外顾问")
  && call.msgs[0].content.includes("不生成可应用卡片")
  && call.msgs[0].content.includes("【当前资料】")
  && call.msgs[1].content === "分析一下设定矛盾"
  && call.temp === 0.6 && call.opts && call.opts.maxTokens === 1000);
t("旧 query 路径写入本聊局外记录并刷新列表，不生成草稿预览",
  stAfterQuery.messages.length === 2
  && stAfterQuery.messages[0].role === "user"
  && stAfterQuery.messages[1].role === "assistant"
  && stAfterQuery.messages[1].content.includes("分析回答")
  && document.getElementById("spaceList").innerHTML.includes("分析回答")
  && draftBox.children.length === 0 && applyBtn.disabled === true);
netQueue.push("你好，我可以帮你讨论或查询设定。");
await sendText("你好");
call = netCalls[netCalls.length - 1];
stAfterQuery = S.load(scope);
t("旧 answer 路径同样只读回答并追加记录",
  call.msgs.length >= 4
  && call.msgs[call.msgs.length - 1].role === "user"
  && call.msgs[call.msgs.length - 1].content === "你好"
  && call.temp === 0.6 && call.opts && call.opts.maxTokens === 1000
  && stAfterQuery.messages.length === 4
  && draftBox.children.length === 0);
const oldRecords = JSON.stringify(stAfterQuery);

/* 3.2 draft_card 路由：模型返回 JSON 草稿 → 预览渲染 */
const draftName = "新卡";
const draftPayload = {
  name: draftName,
  description: "简介 <b>x</b><script>alert(1)</script>",
  personality: "性格",
  scenario: "场景",
  first_mes: "开场白",
  alternate_greetings: ["备选一"],
  tags: ["标签1", "标签2"]
};
netQueue.push("```json\n" + JSON.stringify(draftPayload) + "\n```");
await sendText("帮我生成一张角色卡");
call = netCalls[netCalls.length - 1];
t("draft_card 路由调用 buildDraftMessages（系统含草稿JSON约束，user 为请求）与草稿参数",
  call.msgs.length === 2 && call.msgs[0].role === "system"
  && call.msgs[0].content.includes("角色卡草稿助手")
  && call.msgs[0].content.includes("只输出一个合法的 JSON 对象")
  && call.msgs[0].content.includes("【补充资料】")
  && call.msgs[1].role === "user" && call.msgs[1].content === "帮我生成一张角色卡"
  && call.temp === 0.5 && call.opts && call.opts.maxTokens === 1500);
t("草稿路由不写入旧局外对话记录",
  JSON.stringify(S.load(scope)) === oldRecords);
const draftText = draftBox.textContent;
t("候选卡预览渲染 name/description/personality/scenario/首句/tags/warnings",
  draftBox.children.length > 0
  && draftText.includes("候选卡预览")
  && draftText.includes("name") && draftText.includes(draftName)
  && draftText.includes("description") && draftText.includes("简介")
  && draftText.includes("personality") && draftText.includes("性格")
  && draftText.includes("scenario") && draftText.includes("场景")
  && draftText.includes("首句") && draftText.includes("开场白")
  && draftText.includes("tags") && draftText.includes("标签1") && draftText.includes("标签2")
  && draftText.includes("warnings"));
t("预览把模型文本按 textContent 安全呈现（不解析 HTML 标签）",
  draftText.includes("<script>alert(1)</script>")
  && draftText.includes("<b>x</b>")
  && draftBox.querySelectorAll("script").length === 0
  && draftBox.querySelectorAll("img").length === 0);
t("合法草稿启用应用到新卡/存为草稿卡/丢弃草稿按钮",
  applyBtn.disabled === false && saveDraftBtn.disabled === false
  && discardBtn.disabled === false);
t("生成草稿阶段未保存任何新卡/草稿卡，base 未改",
  importedCards.length === 0 && customCards.length === 0
  && JSON.stringify(baseCard) === baseSnap);

/* 3.3 应用补丁经 confirm 后应用到新卡；取消不保存 */
let patchCalls = 0;
const origBuildApplyPatch = S.buildApplyPatch;
S.buildApplyPatch = function(draft, base){ patchCalls++; return origBuildApplyPatch(draft, base); };
confirmResult = false;
applyBtn.listeners.click[0]();
t("应用到新卡：用户取消时不建卡、不伪造成功",
  importedCards.length === 0 && cardImportAdded === 0
  && JSON.stringify(baseCard) === baseSnap
  && /已取消应用新卡/.test(msgEl.textContent));
confirmResult = true;
applyBtn.listeners.click[0]();
t("应用到新卡：调用 buildApplyPatch 并通过 RP_CARDIMPORT.add 新建卡片",
  patchCalls >= 2 && importedCards.length === 1 && cardImportAdded === 1
  && importedCards[0].name === draftName
  && importedCards[0].fields.core_identity.includes("简介")
  && importedCards[0].fields.core_traits === "性格"
  && importedCards[0].greeting === "开场白"
  && importedCards[0].scenario === "场景"
  && /已应用为新卡/.test(msgEl.textContent));
t("应用到新卡后当前 base/主线/世界书未被修改，旧对话记录未被改",
  JSON.stringify(baseCard) === baseSnap
  && JSON.stringify(S.load(scope)) === oldRecords);

/* 3.4 存为草稿卡经 confirm 后走 RP_WRITER 既有存卡 API */
confirmResult = false;
saveDraftBtn.listeners.click[0]();
t("存为草稿卡：用户取消时不保存",
  customCards.length === 0 && /已取消存为草稿卡/.test(msgEl.textContent)
  && JSON.stringify(baseCard) === baseSnap);
confirmResult = true;
saveDraftBtn.listeners.click[0]();
t("存为草稿卡：调用 buildApplyPatch + RP_WRITER.saveCustomChars 保存标记 draft 的卡",
  patchCalls >= 4 && customCards.length === 1
  && customCards[0].name === draftName && customCards[0].draft === true
  && customCards[0].draftFrom === "space"
  && customCards[0].greeting === "开场白"
  && customCards[0].altGreetings[0] === "备选一"
  && customCards[0].fields.core_identity.includes("简介")
  && /已存为草稿卡/.test(msgEl.textContent));
t("存为草稿卡后当前 base/主线/世界书未被修改",
  JSON.stringify(baseCard) === baseSnap
  && JSON.stringify(S.load(scope)) === oldRecords);

/* 3.5 校验失败 errors：预览显示错误且禁用应用/保存，点击也不执行 */
const origParse = S.parseDraftReply;
S.parseDraftReply = function(){ return { card: { name: "", description: "坏草稿" }, warnings: [] }; };
netQueue.push("{}");
await sendText("新建一张角色卡");
const badText = draftBox.textContent;
t("校验失败时预览标记不可应用、列出 errors 且禁用应用/保存按钮",
  badText.includes("校验未通过")
  && badText.includes("校验错误（不可应用）")
  && badText.includes("name 不能为空")
  && applyBtn.disabled === true && saveDraftBtn.disabled === true);
const importBefore = importedCards.length;
const customBefore = customCards.length;
const patchBeforeBad = patchCalls;
applyBtn.listeners.click[0]();
saveDraftBtn.listeners.click[0]();
t("校验失败时点击应用/存为草稿卡不写入任何库且提示未保存",
  importedCards.length === importBefore && customCards.length === customBefore
  && patchCalls === patchBeforeBad
  && /校验未通过|未保存/.test(msgEl.textContent)
  && JSON.stringify(baseCard) === baseSnap);
S.parseDraftReply = origParse;
S.buildApplyPatch = origBuildApplyPatch;

/* 3.6 丢弃草稿与清空对话 */
applyBtn.disabled = false;
discardBtn.listeners.click[0]();
t("丢弃草稿清空预览并禁用应用/保存按钮",
  draftBox.children.length === 0 && applyBtn.disabled === true
  && saveDraftBtn.disabled === true && discardBtn.disabled === true);
confirmResult = true;
clearBtn.listeners.click[0]();
t("清空对话仍能清空本聊局外记录（经 confirm）",
  S.load(scope).messages.length === 0
  && JSON.stringify(baseCard) === baseSnap);

console.log(`space_wire2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
}
main().catch(e => {
  console.log("FAIL: unexpected error ::", (e && e.stack) || e);
  process.exit(1);
});
