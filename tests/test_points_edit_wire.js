/* RP_POINTS P1/P2 点日程手动编辑/跨天 UI 接线回归：
 * 面板控件绑定（天气/温度/时段 title/text/kind 编辑）、锁定天拒绝与禁用提示、
 * 当前天下拉 setCurrentDay 高亮、⌛ 跨天推进 re-render、旧状态无 currentIndex 兼容、
 * prompt 注入按 currentDay 取当前天+未来 5 天（含无数据零变化保持）。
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
const pStart = ac.indexOf("/* ============ 点 · 每日日程");
const pEnd = ac.indexOf("/* ============ 事件线 · 线", pStart);
const pBlock = pStart >= 0 && pEnd > pStart ? ac.slice(pStart, pEnd) : "";
t("points 面板区块存在", pBlock.length > 0);
t("面板含当前天下拉 #pointsCurrentDay 与 ⌛ 跨天推进 #pointsAdvance",
  pBlock.includes('id="pointsCurrentDay"')
  && pBlock.includes('id="pointsAdvance"')
  && pBlock.includes("⌛ 跨天推进"));
t("面板为每天/每时段提供手动编辑控件与保存按钮",
  pBlock.includes('"data-points-act", "save-day"')
  && pBlock.includes('"data-points-act", "save-point"')
  && pBlock.includes('"data-points-field": "weather"')
  && pBlock.includes('"data-points-field": "temp"')
  && pBlock.includes('"data-points-field": "title"')
  && pBlock.includes('"data-points-field": "kind"')
  && pBlock.includes('"data-points-field": "text"')
  && pBlock.includes('"保存天气"') && pBlock.includes('"保存时段"'));
t("面板接线 RP_POINTS.editPoint/editDay/setCurrentDay/advanceDays/summary/save",
  /RP_POINTS\.editPoint\(/.test(pBlock)
  && /RP_POINTS\.editDay\(/.test(pBlock)
  && /RP_POINTS\.setCurrentDay\(/.test(pBlock)
  && /RP_POINTS\.advanceDays\(/.test(pBlock)
  && /RP_POINTS\.summary\(/.test(pBlock)
  && /RP_POINTS\.save\(/.test(pBlock));
t("锁定策略：锁定天渲染禁用控件与锁定提示，保存前检查 locked",
  pBlock.includes("points-locked-hint") && pBlock.includes("禁止手动编辑")
  && /if\(day && day\.locked\)/.test(pBlock)
  && /if\(locked\) wSave\.disabled = true/.test(pBlock)
  && /if\(locked\) pSave\.disabled = true/.test(pBlock));
t("动态控件用 DOM/textContent/value，无 innerHTML/insertAdjacentHTML",
  /pointsPanelFindField\(/.test(pBlock)
  && /\.value = String\(/.test(pBlock)
  && !/\.innerHTML/.test(pBlock)
  && !/insertAdjacentHTML/.test(pBlock));
t("保留 AI 生成/成人票标记/锁天行为",
  pBlock.includes("AI 生成点日程")
  && /RP_POINTS\.markAdultTicket\(normalized,\s*adultMode(?:,\s*adultGate)?\)/.test(pBlock)
  && /RP_POINTS\.lockDay\(/.test(pBlock) && /RP_POINTS\.unlockDay\(/.test(pBlock));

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
    this.rows = 0;
    this.type = "";
    this.autocomplete = "";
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
  matches(sel){
    sel = String(sel || "").trim();
    if(!sel) return false;
    if(sel.charAt(0) === "."){
      const cls = sel.slice(1);
      return String(this.className || "").split(/\s+/).indexOf(cls) >= 0;
    }
    const m = sel.match(/^([a-zA-Z0-9]*)((?:\[[^\]]+\])+)$/);
    if(m){
      if(m[1] && this.tagName !== m[1].toUpperCase()) return false;
      const attrs = [...m[2].matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)];
      return attrs.every(a => {
        const has = Object.prototype.hasOwnProperty.call(this.attributes, a[1]);
        if(!has) return false;
        return a[2] === undefined ? true : this.attributes[a[1]] === a[2];
      });
    }
    if(/^[a-zA-Z0-9]+$/.test(sel)) return this.tagName === sel.toUpperCase();
    return false;
  }
  closest(sel){
    let cur = this;
    while(cur){
      if(cur.matches && cur.matches(sel)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelectorAll(sel){
    const out = [];
    const walk = el => {
      for(const c of el.children){
        if(c.matches && c.matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel){ return this.querySelectorAll(sel)[0] || null; }
}
function mkDoc(){
  const byId = {};
  const doc = {
    createElement(tag){ return new El(tag); },
    getElementById(id){ return byId[id] || null; },
    __set(id, tag){
      const el = new El(tag || "div");
      el.id = id;
      byId[id] = el;
      return el;
    }
  };
  return doc;
}
function findOne(root, pred){
  const walk = el => {
    for(const c of el.children){
      if(pred(c)) return c;
      const r = walk(c);
      if(r) return r;
    }
    return null;
  };
  return walk(root);
}
function findAll(root, pred){
  const out = [];
  const walk = el => {
    for(const c of el.children){
      if(pred(c)) out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out;
}
function dayElOf(listEl, dayId){
  return findOne(listEl, el => el.getAttribute("data-points-day") === dayId);
}
function fieldOf(dayEl, field, slot){
  return findOne(dayEl, el => el.getAttribute("data-points-field") === field
    && (!slot || el.getAttribute("data-slot") === slot));
}
function btnOf(root, act, dayId, slot){
  return findOne(root, el => el.tagName === "BUTTON"
    && el.getAttribute("data-points-act") === act
    && (!dayId || el.getAttribute("data-day-id") === dayId)
    && (!slot || el.getAttribute("data-slot") === slot));
}

/* ================= 3. 面板行为 VM ================= */
function mkPanelCtx(){
  const store = new Map();
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
    clear: () => { store.clear(); }
  };
  const document = mkDoc();
  ["pointsPanel", "pointsSummary", "pointsList", "pointsGen", "pointsAdvance",
   "pointsCurrentDay", "pointsMsg"].forEach(id => document.__set(id));
  const ctx = {
    console: { log(){}, warn(){}, error(){}, info(){} },
    JSON, Math, Date, parseInt, parseFloat, isFinite, String, Number, Object, Array,
    Boolean, RegExp, Map, Set, Promise, setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval(){}, localStorage, document
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("www/rp/points.js"), ctx, { filename: "rp/points.js" });
  vm.runInContext(pBlock, ctx, { filename: "app_character-points.js" });
  return { ctx, store, document };
}
const { ctx, store, document } = mkPanelCtx();
const P = vm.runInContext("RP_POINTS", ctx);
const card = { name: "阿茶" };
const scope = P.scopeKey("imported", "阿茶");
let init = P.createEmptySchedule();
init = P.editPoint(init, "d1", "morning", { title: "清晨茶香", text: "阿茶开门迎客", kind: "main" });
init = P.editPoint(init, "d2", "morning", { title: "次日清晨", text: "次日正文", kind: "hidden" });
init = P.editPoint(init, "d2", "evening", { title: "夜话", text: "打烊后闲聊", kind: "bond" });
init.days[1].points[1].adult = true;
init.days[1].points[1].ticketId = "T-02";
P.save(scope, init);

vm.runInContext("pointsPanelBind('imported', '阿茶', {name:'阿茶'});", ctx);
const listEl = document.getElementById("pointsList");
const sumEl = document.getElementById("pointsSummary");
const curSel = document.getElementById("pointsCurrentDay");
const msgEl = document.getElementById("pointsMsg");
const advBtn = document.getElementById("pointsAdvance");

t("绑定后渲染 8 天卡片、首天高亮为当前天、下拉含 8 项且选中 0",
  listEl.children.length === 8
  && dayElOf(listEl, "d1").getAttribute("data-current") === "1"
  && dayElOf(listEl, "d2").getAttribute("data-current") === null
  && curSel.children.length === 8
  && curSel.value === "0"
  && curSel.disabled === false);
t("summary 显示当前天/天数（RP_POINTS.summary）",
  sumEl.textContent.includes("每日日程：8 天") && sumEl.textContent.includes("当前天")
  && sumEl.textContent.includes("今天") && sumEl.textContent.includes("第 1 / 8 天"));

/* 3.1 天气/温度手动编辑 */
let d1El = dayElOf(listEl, "d1");
fieldOf(d1El, "weather").value = "多云";
fieldOf(d1El, "temp").value = "23℃";
listEl.listeners.click[0]({ target: btnOf(d1El, "save-day", "d1") });
let saved = P.load(scope);
t("保存天气/温度：editDay 持久化并保留其它字段",
  saved.days[0].weather === "多云" && saved.days[0].temp === "23℃"
  && saved.days[0].points[0].title === "清晨茶香"
  && /已保存天气\/温度/.test(msgEl.textContent));
t("保存后重渲染：输入框显示新值",
  fieldOf(dayElOf(listEl, "d1"), "weather").value === "多云"
  && fieldOf(dayElOf(listEl, "d1"), "temp").value === "23℃");

/* 3.2 时段 title/text/kind 手动编辑，adult/ticketId 不被手改 */
const d2El = dayElOf(listEl, "d2");
fieldOf(d2El, "title", "morning").value = "改后标题";
fieldOf(d2El, "text", "morning").value = "改后正文";
fieldOf(d2El, "kind", "morning").value = "bond";
listEl.listeners.click[0]({ target: btnOf(d2El, "save-point", "d2", "morning") });
saved = P.load(scope);
const d2morning = saved.days[1].points[0];
t("保存时段：editPoint 更新 title/text/kind",
  d2morning.title === "改后标题" && d2morning.text === "改后正文"
  && d2morning.kind === "bond" && /已保存时段/.test(msgEl.textContent));
const d2afternoon = saved.days[1].points[1];
t("手动编辑不改变既有 adult/ticketId 成人票标记",
  d2afternoon.adult === true && d2afternoon.ticketId === "T-02");
t("保存后重渲染：时段输入框显示新值",
  fieldOf(dayElOf(listEl, "d2"), "title", "morning").value === "改后标题"
  && fieldOf(dayElOf(listEl, "d2"), "text", "morning").value === "改后正文"
  && fieldOf(dayElOf(listEl, "d2"), "kind", "morning").value === "bond");

/* 3.3 锁定天：按钮禁用 + 提示 + 拒绝编辑 */
let d1BeforeLock = dayElOf(listEl, "d1");
listEl.listeners.click[0]({ target: btnOf(d1BeforeLock, "lock", "d1") });
saved = P.load(scope);
t("锁定按钮仍走 lockDay 并保存", saved.days[0].locked === true);
let d1Locked = dayElOf(listEl, "d1");
t("锁定天渲染禁用输入/保存按钮与锁定提示",
  fieldOf(d1Locked, "weather").disabled === true
  && fieldOf(d1Locked, "title", "morning").disabled === true
  && fieldOf(d1Locked, "text", "morning").disabled === true
  && fieldOf(d1Locked, "kind", "morning").disabled === true
  && btnOf(d1Locked, "save-day", "d1").disabled === true
  && btnOf(d1Locked, "save-point", "d1", "morning").disabled === true
  && findOne(d1Locked, el => el.getAttribute("data-points-locked") === "1") !== null
  && d1Locked.textContent.includes("禁止手动编辑"));
const lockedSnap = JSON.stringify(saved.days[0]);
fieldOf(d1Locked, "weather").value = "暴雨";
fieldOf(d1Locked, "title", "morning").value = "越权修改";
listEl.listeners.click[0]({ target: btnOf(d1Locked, "save-day", "d1") });
listEl.listeners.click[0]({ target: btnOf(d1Locked, "save-point", "d1", "morning") });
saved = P.load(scope);
t("锁定天保存点击被拒绝：状态不变并提示先解锁",
  JSON.stringify(saved.days[0]) === lockedSnap
  && /已锁定/.test(msgEl.textContent) && /解锁/.test(msgEl.textContent));
/* 解锁恢复可编辑 */
listEl.listeners.click[0]({ target: btnOf(dayElOf(listEl, "d1"), "unlock", "d1") });
t("解锁后恢复可编辑", P.load(scope).days[0].locked === false
  && fieldOf(dayElOf(listEl, "d1"), "weather").disabled === false);

/* 3.4 当前天下拉 → setCurrentDay 保存 + 高亮 */
curSel.value = "2";
curSel.listeners.change[0]();
saved = P.load(scope);
t("当前天下拉调用 setCurrentDay 并保存 currentIndex=2",
  saved.currentIndex === 2);
t("切换当前天后重渲染高亮第 3 天并更新 summary/下拉选中值",
  dayElOf(listEl, "d3").getAttribute("data-current") === "1"
  && dayElOf(listEl, "d1").getAttribute("data-current") === null
  && curSel.value === "2"
  && sumEl.textContent.includes("后天")
  && sumEl.textContent.includes("第 3 / 8 天")
  && /当前天已切换/.test(msgEl.textContent));

/* 3.5 ⌛ 跨天推进 → advanceDays(state, 1) 后重渲染 */
const beforeAdvance = P.load(scope);
const oldD2Title = beforeAdvance.days[1].points[0].title;
advBtn.listeners.click[0]();
const afterAdvance = P.load(scope);
t("跨天推进调用 advanceDays(state,1) 并保存 8 天窗口",
  Array.isArray(afterAdvance.days) && afterAdvance.days.length === 8
  && afterAdvance.currentIndex === 1
  && afterAdvance.days[0].id === "d1" && afterAdvance.days[0].label === "今天"
  && afterAdvance.days[0].points[0].title === oldD2Title);
t("跨天推进后重渲染：列表 8 天、当前天高亮/下拉/summary 同步",
  listEl.children.length === 8
  && dayElOf(listEl, "d2").getAttribute("data-current") === "1"
  && curSel.value === "1"
  && sumEl.textContent.includes("明天")
  && /已跨天推进 1 天/.test(msgEl.textContent));

/* 3.6 旧状态无 currentIndex 兼容 */
const rawOld = JSON.parse(JSON.stringify(P.load(scope)));
delete rawOld.currentIndex;
store.set(scope, JSON.stringify(rawOld));
let oldOk = true;
try{
  vm.runInContext("pointsPanelRefresh('imported', '阿茶', {name:'阿茶'});", ctx);
}catch(e){ oldOk = false; }
t("旧状态无 currentIndex：面板刷新不报错并按第 1 天兼容",
  oldOk && curSel.value === "0"
  && dayElOf(listEl, "d1").getAttribute("data-current") === "1"
  && sumEl.textContent.includes("当前天"));

/* ================= 4. prompt 注入按 currentDay 取当前天+未来 5 天 ================= */
function mkPromptCtx(withPoints){
  const store2 = new Map();
  const localStorage = {
    getItem: k => store2.has(k) ? store2.get(k) : null,
    setItem: (k, v) => { store2.set(k, String(v)); },
    removeItem: k => { store2.delete(k); },
    clear: () => { store2.clear(); }
  };
  const c = { console: { log(){}, warn(){}, error(){}, info(){} }, JSON, Math, Date,
    parseInt, parseFloat, isFinite, String, Number, Object, Array, Boolean, RegExp,
    Map, Set, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){},
    localStorage };
  c.window = c; c.globalThis = c;
  vm.createContext(c);
  const files = [];
  if(withPoints) files.push("www/rp/points.js");
  files.push("www/rp/prompt.js", "www/rp/preset.js");
  files.forEach(f => vm.runInContext(read(f), c, { filename: f }));
  return c;
}
const cardP = { name: "阿茶", fields: { background: "茶馆掌柜。" } };
const cNo = mkPromptCtx(false);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", cNo);
const bNo = vm.runInContext("RP_PROMPT", cNo).buildMessages(cardP, { novel: "茶馆", history: [] }, { maxContext: 8192 });

const cPts = mkPromptCtx(true);
const PT = vm.runInContext("RP_POINTS", cPts);
const PP = vm.runInContext("RP_PROMPT", cPts);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", cPts);
const pScope = PT.scopeKey("imported", "阿茶");
const emptyB = PP.buildMessages(cardP, { novel: "茶馆", history: [] }, { maxContext: 8192 });
t("无日程数据时 prompt messages/preview 与无模块基线逐字一致",
  JSON.stringify(emptyB.messages) === JSON.stringify(bNo.messages)
  && emptyB.preview === bNo.preview
  && emptyB.stats.segTokens.points === undefined);

let st = PT.createEmptySchedule();
st = PT.editPoint(st, "d1", "morning", { title: "过去天点", text: "不应注入" });
st = PT.editPoint(st, "d3", "morning", { title: "当前天点", text: "当前应注入" });
st = PT.editPoint(st, "d8", "morning", { title: "第五天后点", text: "窗口末端应注入" });
st = PT.setCurrentDay(st, 2);
PT.save(pScope, st);
const bCur2 = PP.buildMessages(cardP, { novel: "茶馆", history: [] }, { maxContext: 8192 });
const inj2 = bCur2.messages[bCur2.messages.length - 1];
t("prompt 注入使用 state.currentDay（currentIndex=2）：含当前天与未来第 5 天（8天后），不含过去天",
  inj2 && inj2.role === "system"
  && inj2.content.indexOf("【点 · 每日日程】") === 0
  && inj2.content.indexOf("当前天点") >= 0
  && inj2.content.indexOf("第五天后点") >= 0
  && inj2.content.indexOf("后天") >= 0
  && inj2.content.indexOf("8天后") >= 0
  && inj2.content.indexOf("过去天点") < 0
  && (bCur2.stats.segTokens.points || 0) > 0);
const st0 = PT.setCurrentDay(PT.load(pScope), 0);
PT.save(pScope, st0);
const bCur0 = PP.buildMessages(cardP, { novel: "茶馆", history: [] }, { maxContext: 8192 });
const inj0 = bCur0.messages[bCur0.messages.length - 1].content;
t("切回 currentIndex=0 后注入窗口随当前天变化：含今天与未来 5 天内，不含 8天后",
  inj0.indexOf("过去天点") >= 0 && inj0.indexOf("当前天点") >= 0
  && inj0.indexOf("第五天后点") < 0);
t("注入内容不含 truth 字段/露骨内容",
  bCur2.preview.indexOf("truth") < 0 && !/阴茎|阴道|乳房|插入|性交/.test(bCur2.preview));

console.log(`points_edit_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
