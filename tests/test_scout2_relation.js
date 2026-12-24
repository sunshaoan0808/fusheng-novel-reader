/* scout2 关系状态：有向 pairwise、四元组强注入、证据裁定、相处小目标、视角隔离。 */
"use strict";
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function store(){ const m = {}; return {
  getItem:k => (k in m ? m[k] : null), setItem:(k,v)=>{m[k]=String(v);},
  removeItem:k=>{delete m[k];}, key:i=>Object.keys(m)[i] || null,
  get length(){return Object.keys(m).length;}
}; }
function env(){
  const localStorage = store();
  const ctx = {console, localStorage, JSON, Math, Date, Array, Object, String, Number,
    Boolean, RegExp, Error, isFinite, parseInt, parseFloat};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/scope.js", "rp/adjudicate.js",
    "rp/agent_relations.js", "rp/lorebook.js", "rp/prompt.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename:f});
  return {ctx, R:ctx.AGENT_RELATIONS, A:ctx.RP_ADJUDICATE, P:ctx.RP_PROMPT};
}
function text(b){ return b.messages.filter(x=>x.role === "system").map(x=>x.content || "").join("\n"); }
let pass=0, fail=0;
function t(name, fn){ try{ fn(); pass++; console.log("ok -", name); }
  catch(e){ fail++; console.log("FAIL -", name, "-", e.message); } }

const evi = "甲把药递给乙，乙低声道谢。";

t("有向 pairwise：A→B 与 B→A 分开存储、合并和注入", () => {
  const {R, P} = env();
  R.setDyn("r", "甲", [
    {a:"甲", b:"乙", summary:"甲信任乙", score:30, closeness:30, trust:70, tension:10, unresolved:"甲仍在观察", goal:{text:"找机会道谢", status:"open"}},
    {a:"乙", b:"甲", summary:"乙仍防备甲", score:5, closeness:5, trust:20, tension:60, unresolved:"乙没有说出旧事"}
  ]);
  const a = R.merged("r", [], "甲");
  assert.equal(a.length, 2);
  assert.equal(a[0].relationship_summary, "甲信任乙");
  assert.equal(a[1].relationship_summary, "乙仍防备甲");
  const ba = P.buildMessages({name:"甲", fields:{}}, {runId:"r", novel:"书", relations:a, history:[]}, {maxContext:4096});
  const ta = text(ba);
  assert(ta.includes("甲信任乙") && !ta.includes("乙仍防备甲"), "甲视角串入乙→甲");
  const bb = P.buildMessages({name:"乙", fields:{}}, {runId:"r", novel:"书", relations:a, history:[]}, {maxContext:4096});
  const tb = text(bb);
  assert(tb.includes("乙仍防备甲") && !tb.includes("甲信任乙"), "乙视角串入甲→乙");
});

t("四元组和小目标在预算紧张时仍注入，关系段不静默丢失", () => {
  const {R, P} = env();
  const rel = {a:"甲", b:"乙", summary:"刚刚和解", closeness:42, trust:31, tension:8,
    unresolved:"赔礼仍未说明", goal:{text:"找机会道谢", status:"open"}};
  R.setDyn("r2", "甲", [rel]);
  const merged = R.merged("r2", [], "甲");
  const b = P.buildMessages({name:"甲", fields:{}}, {runId:"r2", novel:"书", relations:merged, history:[]},
    {maxContext:1024, response:0, priming:0});
  const all = text(b);
  assert(all.includes("亲疏") && all.includes("信任") && all.includes("张力") && all.includes("未了"), all);
  assert(all.includes("找机会道谢"), all);
  const seg = b.lastAssembly.segments.find(x=>x.kind === "relations");
  assert(seg && seg.included, "关系段被预算静默丢失");
});

t("关系变化必须有本轮证据并受单轮幅度限制，拒绝与通过均留痕", () => {
  const {R, A} = env();
  A.clearAuditLog();
  R.setDyn("r3", "甲", [{a:"甲", b:"乙", summary:"旧状态", score:10, closeness:10, trust:10, tension:10}]);
  const no = R.proposeChange("r3", "甲", {a:"甲", b:"乙", summary:"无凭据变化", closeness:12, eventId:"ev-missing"}, {transcript:evi});
  assert(!no.ok && no.reason === "missing-evidence");
  const noTranscript = R.proposeChange("r3", "甲", {a:"甲", b:"乙", summary:"脱离原文变化", closeness:12, evidence:evi, eventId:"ev-no-transcript"});
  assert(!noTranscript.ok && noTranscript.reason === "missing-evidence");
  const tooMuch = R.proposeChange("r3", "甲", {a:"甲", b:"乙", summary:"夸大变化", closeness:30, evidence:evi, eventId:"ev-big"},
    {transcript:evi});
  assert(!tooMuch.ok && tooMuch.reason === "delta-exceeded");
  const ok = R.proposeChange("r3", "甲", {a:"甲", b:"乙", summary:"关系略有缓和", closeness:13, trust:12,
    tension:9, unresolved:"仍需说明旧事", evidence:"乙低声道谢", eventId:"ev-1"}, {transcript:evi});
  assert(ok.ok, ok.detail || ok.reason);
  const row = R.getDyn("r3", "甲")[0];
  assert.equal(row.closeness, 13); assert.equal(row.trust, 12); assert.equal(row.tension, 9);
  const audit = A.getAuditLog({scope:"r3::甲"});
  assert(audit.some(x=>x.reason === "missing-evidence" && x.decision === "rejected" && x.eventId === "ev-missing"));
  assert(audit.some(x=>x.reason === "missing-evidence" && x.decision === "rejected" && x.eventId === "ev-no-transcript"));
  assert(audit.some(x=>x.reason === "delta-exceeded" && x.decision === "rejected" && x.eventId === "ev-big"));
  assert(audit.some(x=>x.decision === "accepted" && x.eventId === "ev-1"));
});

t("小目标只保留一个活动项，支持达成和过期后更新", () => {
  const {R} = env();
  R.setDyn("r4", "甲", [{a:"甲", b:"乙", summary:"关系缓和", type:"positive", evidence:evi}]);
  const first = R.ensureGoal("r4", "甲", "甲", "乙");
  assert(first && first.status === "open" && first.text);
  const done = R.updateGoal("r4", "甲", "甲", "乙", "complete");
  assert(done && done.status === "completed");
  const second = R.ensureGoal("r4", "甲", "甲", "乙");
  assert(second.status === "open" && second.text && second.text !== first.text || second.status === "open");
  const dyn = R.getDyn("r4", "甲")[0];
  dyn.goal.due = Date.now() - 1;
  R.setDyn("r4", "甲", [dyn]);
  const third = R.ensureGoal("r4", "甲", "甲", "乙");
  assert(third.status === "open");
  assert(R.getDyn("r4", "甲")[0].goal.status === "open");
});

t("静态关系也带一个可执行的小目标", () => {
  const {P} = env();
  const b = P.buildMessages({name:"甲", fields:{}}, {novel:"书", relations:[
    {source_character:"甲", target_character:"乙", relationship_summary:"双方仍有误会", type:"complicated"}
  ], history:[]}, {maxContext:4096});
  assert(text(b).includes("下次相处小目标：找机会澄清未解的芥蒂"));
});

t("配角视角不能拿到他人私密关系底牌", () => {
  const {P} = env();
  const rel = {source_character:"甲", target_character:"乙", relationship_summary:"甲暗中准备背叛乙",
    closeness:10, trust:5, tension:90, unresolved:"绝密计划", knowledge:{world:"private", characterIds:["甲"]}};
  const b = P.buildMessages({name:"乙", fields:{}}, {novel:"书", relations:[rel], history:[],
    perspective:{role:"character", characterIds:["乙"]}}, {maxContext:4096});
  assert(!text(b).includes("绝密计划"));
});

console.log(`scout2_relation: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
