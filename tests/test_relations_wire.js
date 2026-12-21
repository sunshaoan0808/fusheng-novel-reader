/* 原著线 P2-c · 势力/关系固定点推理接入运行时回归（纯 Node，无依赖、无网络）。
 * 覆盖：worldtick factions/relations/metadata 归一化与原型污染；同势力 allied 对称、
 * 敌对势力 enemy 双向、同势力敌对例外/坏数据、无 factions 空；李逵知虎 informed 仅在李逵，
 * 显式 relay+trust 达阈才扩到宋江且不写宋江 knowledge；低信任/无 relay/同势力默认不扩散；
 * relay 链固定点/环/上限/幂等；sync/run/background tick 后 relations 持久化与重载；
 * 旧 plotrun 兼容；RP_TRAVERSE 导出与 UI 关系摘要（esc/无内联事件/上限 5）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const WT = require(path.join(WWW, "rp", "worldtick.js"));
const travSrc = fs.readFileSync(path.join(WWW, "rp", "traverse.js"), "utf8");
const appChrSrc = fs.readFileSync(path.join(WWW, "js", "app_character.js"), "utf8");
const { APP_FILES } = require("./lib_appsrc.js");

let pass = 0, fail = 0;
function t(name, ok, extra){
  if(ok) pass++;
  else { fail++; console.log("FAIL:", name, extra !== undefined ? (" :: " + extra) : ""); }
}
const json = v => JSON.stringify(v);
const sorted = a => a.slice().sort();

function mkStore(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; }
  };
}

const NODES = [
  { id:"e707", stageId:"stage-00", title:"李逵背娘夜过沂岭", intent:"李逵背母夜过沂岭回乡。",
    actorIds:["actor-李逵"], dependsOn:[], execution:"foreground", conditions:[], constraints:[] },
  { id:"e709", stageId:"stage-00", title:"李逵杀四虎", intent:"李逵怒杀四虎。",
    actorIds:["actor-李逵"], dependsOn:["e707"], execution:"background", conditions:[], constraints:[] }
];
const WC_REL = {
  name: "水浒关系测试",
  directorDefinitions: [{
    title: "水浒传",
    stages: [{ id:"stage-00", title:"第一幕", description:"李逵回乡。", nodeIds:["e707","e709"], completion:false }],
    nodes: NODES,
    events: NODES.map(n => Object.assign({}, n)),
    factions: [
      { id:"liangshan", name:"梁山", hostile:["villagers"] },
      { id:"villagers", name:"乡民", hostile:[] }
    ],
    characters: [
      { id:"actor-李逵", name:"李逵", faction:"liangshan" },
      { id:"actor-宋江", name:"宋江", group:"liangshan" },
      { id:"actor-戴宗", name:"戴宗", affiliation:"liangshan" },
      { id:"actor-其他", name:"猎户", faction:"villagers" }
    ],
    coverage: { complete:true, gaps:[] }
  }]
};
const WC_PLAIN = {
  name: "水浒无势力测试",
  directorDefinitions: [{
    title: "水浒传",
    stages: [{ id:"stage-00", title:"第一幕", description:"李逵回乡。", nodeIds:["e707","e709"], completion:false }],
    nodes: NODES,
    events: NODES.map(n => Object.assign({}, n)),
    characters: [{ id:"actor-李逵", name:"李逵" }, { id:"actor-其他", name:"其他人物" }],
    coverage: { complete:true, gaps:[] }
  }]
};

function mkPureCtx(store, wc){
  const ls = store || mkStore();
  const ctx = { console, JSON, Math, Date, Promise, localStorage: ls,
    getWorldcard: id => (id === "r1" ? (wc || WC_REL) : null) };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/prompt.js", "rp/plotrun.js", "rp/plotbranch.js", "rp/worldtick.js", "rp/worldrules.js", "rp/traverse.js"]){
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
  }
  const ev = s => vm.runInContext(s, ctx);
  return { ctx, ls, ev, T: ev("RP_TRAVERSE"), P: ev("RP_PLOTRUN"), W: ev("RP_WORLDTICK") };
}
function mkTrav(T, P){
  const st = P.start("r1", "stage-00");
  const trav = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
    worldName:"《水浒传》", plotrunId: st.id, directorMode:"rewrite" });
  T.syncPlotBranch(trav);
  return { st, trav };
}
function addTiger(T, trav){
  return T.addPlotKnowledge(trav, [{
    actorId:"actor-李逵", factId:"k-yiling-tiger", text:"沂岭有虎",
    tags:["yiling_tiger"], source:"traveler", confidence:0.9
  }], {});
}
function installCounters(ctx){
  const calls = { net: 0, llm: 0 };
  ctx.RP_NET = { complete: function(){ calls.net++; return Promise.resolve("{}"); } };
  ctx.LLM = { resolve: function(){ calls.llm++; return { base:"http://x", key:"k", model:"m" }; } };
  return calls;
}

/* ---------- 1. WT 状态支持 factions / relations / metadata + 污染防护 ---------- */
{
  const d = WT.normalizeState(null);
  t("normalizeState 默认含空 factions/relations 且坏输入不抛",
    d.v === 1 && json(d.factions) === "{}"
    && json(d.relations) === json({ allied:[], enemy:[], informed:[] })
    && WT.normalizeState("{bad").v === 1);
  const w = WT.normalizeState({
    factions: [
      { id:"f1", name:"甲帮", hostile:["f2", "f2", "__proto__"] },
      { id:"f2", name:"乙帮", enemies:"f3, f2" },
      "bad", null, { id:"__proto__", name:"毒" }
    ],
    actors: {
      a: { id:"a", factionId:"f1", trust:{ b:0.8 }, relay:["b"] },
      b: { id:"b", faction:"f1" },
      c: { id:"c", affiliation:"f2" },
      d: { id:"d", group:"f3" }
    },
    relations: {
      allied: [["a","b"], { a:"b", b:"a" }, "bad", ["__proto__","x"]],
      enemy: [{ from:"a", to:"c" }],
      informed: [{ actorId:"a", factId:"k1" }, ["b", "k1"]]
    },
    metadata: { relay: [{ from:"a", to:"b" }], trust: { b: { a:0.8 } }, trustThreshold: 0.6 }
  });
  t("factions/actor faction 别名/relations/metadata 归一化、去重与危险键过滤",
    !!(w.factions.f1 && w.factions.f1.name === "甲帮")
    && json(w.factions.f1.hostile) === json(["f2"])
    && json(w.factions.f2.hostile) === json(["f3","f2"])
    && !Object.prototype.hasOwnProperty.call(w.factions, "__proto__")
    && w.actors.a.factionId === "f1" && w.actors.b.factionId === "f1"
    && w.actors.c.factionId === "f2" && w.actors.d.factionId === "f3"
    && json(w.actors.a.relay) === json(["b"])
    && w.actors.a.trust.b === 0.8
    && json(w.relations.allied) === json([["a","b"],["b","a"]])
    && json(w.relations.enemy) === json([["a","c"]])
    && json(w.relations.informed) === json([["a","k1"],["b","k1"]])
    && !!(w.metadata && w.metadata.trust && w.metadata.trust.b.a === 0.8));
  const polluted = JSON.parse('{"__proto__":{"polluted":true},"factions":{"__proto__":{"id":"__proto__"},"constructor":{"id":"constructor"},"ok":{"id":"ok","name":"好","hostile":["__proto__","prototype","ok"]}},"actors":{"__proto__":{"id":"__proto__"},"a":{"id":"a","factionId":"ok","relay":{"__proto__":true,"b":true}}},"relations":{"__proto__":[["a","b"]],"allied":[["__proto__","a"],["a","b"]],"enemy":[{"a":"a","b":"__proto__"}],"informed":[{"actorId":"a","factId":"__proto__"}]},"metadata":{"__proto__":{"experimental":true},"trust":{"__proto__":1,"b":{"a":{"__proto__":1}}}}}');
  const p = WT.normalizeState(polluted);
  t("原型污染/恶意关系数据被丢弃且不污染 Object.prototype",
    ({}).polluted === undefined
    && !Object.prototype.hasOwnProperty.call(p.factions, "__proto__")
    && !Object.prototype.hasOwnProperty.call(p.actors, "__proto__")
    && json(p.relations.allied) === json([["a","b"]])
    && json(p.relations.enemy) === json([])
    && json(p.relations.informed) === json([])
    && !(p.metadata && p.metadata.__proto__ && p.metadata.__proto__.experimental === true));
}

/* ---------- 2. 固定点推导：同阵营 allied / 敌对阵营 enemy / 例外与坏数据 ---------- */
{
  const noFactions = WT.deriveRelations(WT.normalizeState({
    actors: { a:{ id:"a", factionId:"f1" }, b:{ id:"b", factionId:"f1" } }
  }));
  t("无 factions 时 relations 保持空且不报错",
    noFactions.ok && noFactions.relations.allied.length === 0 && noFactions.relations.enemy.length === 0);

  const same = WT.normalizeState({
    factions: { f1:{ id:"f1", name:"梁山", hostile:[] }, f2:{ id:"f2", name:"乡民", hostile:[] } },
    actors: { a:{ id:"a", factionId:"f1" }, b:{ id:"b", factionId:"f1" }, c:{ id:"c", factionId:"f2" }, z:{ id:"z" } }
  });
  const sameBefore = json(same);
  const sameRes = WT.deriveRelations(same);
  t("同阵营非敌对 actors → allied 对称、去重、无自环、排序稳定",
    sameRes.ok && json(sameRes.relations.allied) === json([["a","b"],["b","a"]])
    && sameRes.relations.enemy.length === 0
    && json(same) === sameBefore
    && json(WT.deriveRelations(sameRes.state).relations) === json(sameRes.relations));
  t("relationAllied 对称且未知/自杀不成立；relationEnemy 同理",
    WT.relationAllied(same, "a", "b") === true && WT.relationAllied(same, "b", "a") === true
    && WT.relationAllied(same, "a", "c") === false
    && WT.relationAllied(same, "a", "a") === false
    && WT.relationAllied(same, "a", "unknown") === false
    && WT.relationEnemy(same, "a", "c") === false);

  const hostile = WT.normalizeState({
    factions: { f1:{ id:"f1", hostile:["f2"] }, f2:{ id:"f2", hostile:[] } },
    actors: { a:{ id:"a", factionId:"f1" }, b:{ id:"b", factionId:"f1" },
      c:{ id:"c", factionId:"f2" }, d:{ id:"d", factionId:"f2" } }
  });
  const hRes = WT.deriveRelations(hostile);
  const expectedEnemy = [["a","c"],["a","d"],["b","c"],["b","d"],["c","a"],["c","b"],["d","a"],["d","b"]];
  t("敌对阵营成员 → enemy 双向（单向声明也对称），同阵营内部仍 allied",
    json(hRes.relations.enemy) === json(expectedEnemy)
    && json(hRes.relations.allied) === json([["a","b"],["b","a"],["c","d"],["d","c"]])
    && WT.relationEnemy(hostile, "a", "c") === true && WT.relationEnemy(hostile, "c", "a") === true
    && WT.relationAllied(hostile, "a", "c") === false);

  const selfHostile = WT.normalizeState({
    factions: { f3:{ id:"f3", hostile:["f3"] } },
    actors: { x:{ id:"x", factionId:"f3" }, y:{ id:"y", factionId:"f3" } }
  });
  const sRes = WT.deriveRelations(selfHostile);
  t("同阵营自敌对例外：不推 allied，改推 enemy（双向）且冲突记录可查",
    sRes.relations.allied.length === 0
    && json(sRes.relations.enemy) === json([["x","y"],["y","x"]])
    && WT.relationAllied(selfHostile, "x", "y") === false
    && WT.relationEnemy(selfHostile, "x", "y") === true);

  const manualEnemy = WT.normalizeState({
    factions: { f1:{ id:"f1" } },
    actors: { a:{ id:"a", factionId:"f1" }, b:{ id:"b", factionId:"f1" }, c:{ id:"c", factionId:"f1" } },
    relations: { enemy: [["a","b"]] }
  });
  const meRes = WT.deriveRelations(manualEnemy);
  t("同阵营手写敌对例外：a-b 不 allied 保留 enemy，其余同阵营仍 allied",
    WT.relationEnemy(manualEnemy, "a", "b") === true
    && WT.relationAllied(manualEnemy, "a", "b") === false
    && WT.relationAllied(manualEnemy, "b", "c") === true
    && meRes.relations.allied.every(p => !(p[0] === "a" && p[1] === "b") && !(p[0] === "b" && p[1] === "a"))
    && meRes.relations.enemy.some(p => p[0] === "a" && p[1] === "b")
    && meRes.relations.enemy.some(p => p[0] === "b" && p[1] === "a"));

  const actorHostile = WT.normalizeState({
    factions: { f1:{ id:"f1" } },
    actors: { a:{ id:"a", factionId:"f1", hostile:["b","__proto__"] }, b:{ id:"b", factionId:"f1" }, c:{ id:"c", factionId:"f1" } }
  });
  t("actor 显式 hostile 同阵营例外 + 坏数据不抛",
    WT.relationEnemy(actorHostile, "a", "b") === true
    && WT.relationAllied(actorHostile, "a", "b") === false
    && WT.relationAllied(actorHostile, "a", "c") === true);

  const bad = { get factions(){ throw new Error("boom"); }, get actors(){ throw new Error("boom"); }, relations: null };
  t("derive/关系查询对坏输入不抛",
    (() => {
      try{
        const r = WT.deriveRelations(bad);
        return r.ok === true && WT.relationAllied(bad, "a", "b") === false
          && WT.relationEnemy(null, null, null) === false
          && json(WT.informedOf(bad, "k")) === "[]";
      }catch(e){ return false; }
    })());
}

/* ---------- 3. informed 固定点：私有知识起点 / 显式 relay+trust 阈值 / 环 / 上限 / spread ---------- */
{
  const base = WT.normalizeState({
    actors: {
      a: { id:"a", name:"甲", knowledge:{ k:{ id:"k", text:"沂岭有虎" } }, trust:{} },
      b: { id:"b", name:"乙", trust:{} },
      c: { id:"c", name:"丙", trust:{} }
    }
  });
  t("默认不广播：仅 a 知道 k → informed 只有 a，不牵连 b/c",
    json(WT.informedOf(base, "k")) === json(["a"])
    && json(WT.deriveRelations(base).relations.informed) === json([["a","k"]]));

  const relayTrust = WT.normalizeState({
    actors: {
      a: { id:"a", knowledge:{ k:{ id:"k", text:"沂岭有虎" } } },
      b: { id:"b", trust:{ a:0.8 } },
      c: { id:"c", trust:{ a:0.9 } }
    },
    metadata: { relay: [{ from:"a", to:"b" }] }
  });
  const rt = WT.deriveRelations(relayTrust);
  t("显式 relay + 接收者信任发送者达阈 → b 进 informed；不在 relay 的 c 不进",
    json(WT.informedOf(relayTrust, "k")) === json(["a","b"])
    && json(rt.relations.informed) === json([["a","k"],["b","k"]])
    && Object.keys(rt.state.actors.b.knowledge).length === 0);

  const lowTrust = WT.normalizeState({
    actors: { a:{ id:"a", knowledge:{ k:{ id:"k", text:"虎" } } }, b:{ id:"b", trust:{ a:0.3 } } },
    metadata: { relay: [{ from:"a", to:"b" }] }
  });
  const noRelay = WT.normalizeState({
    actors: { a:{ id:"a", knowledge:{ k:{ id:"k", text:"虎" } } }, b:{ id:"b", trust:{ a:0.99 } } }
  });
  const boundary = WT.normalizeState({
    actors: { a:{ id:"a", knowledge:{ k:{ id:"k", text:"虎" } } }, b:{ id:"b", trust:{ a:0.6 } } },
    metadata: { relay: [{ from:"a", to:"b" }] }
  });
  t("低信任(<阈值)/无 relay 不扩散；trust==0.6 默认阈值边界生效",
    json(WT.informedOf(lowTrust, "k")) === json(["a"])
    && json(WT.informedOf(noRelay, "k")) === json(["a"])
    && json(WT.informedOf(boundary, "k")) === json(["a","b"]));

  const sameFaction = WT.normalizeState({
    factions: { f1:{ id:"f1", hostile:[] } },
    actors: {
      a:{ id:"a", factionId:"f1", knowledge:{ k:{ id:"k", text:"虎" } } },
      b:{ id:"b", factionId:"f1", trust:{ a:0.9 } }
    }
  });
  t("同阵营默认不自动 relay（李逵知虎 ≠ 同阵营宋江自动知）；显式 sameFactionRelay 才按信任扩",
    json(WT.informedOf(sameFaction, "k")) === json(["a"])
    && json(WT.informedOf(WT.deriveRelations(sameFaction, { sameFactionRelay:true }).state, "k")) === json(["a","b"]));

  const chain = WT.normalizeState({
    actors: {
      a:{ id:"a", knowledge:{ k:{ id:"k", text:"虎" } }, relay:["b"] },
      b:{ id:"b", trust:{ a:0.8 }, relay:["c"] },
      c:{ id:"c", trust:{ b:0.7 }, relay:["a"] },
      d:{ id:"d", trust:{ c:0.9 } }
    }
  });
  const chainRes = WT.deriveRelations(chain);
  const chainAgain = WT.deriveRelations(chainRes.state);
  t("relay 链固定点 + 环收敛：a→b→c→a 收敛，d 无 relay 不进；重复推导幂等",
    json(WT.informedOf(chain, "k")) === json(["a","b","c"])
    && chainRes.converged === true && chainRes.capped === false
    && json(chainAgain.relations) === json(chainRes.relations)
    && Object.keys(chainRes.state.actors.b.knowledge).length === 0
    && Object.keys(chainRes.state.actors.c.knowledge).length === 0);

  const capped = WT.deriveRelations(chain, { maxInformed: 2 });
  t("informed 有上限（maxInformed=2）并标记 capped，不无界膨胀",
    capped.relations.informed.length <= 2 && capped.capped === true);

  const longChain = WT.normalizeState({
    actors: {
      a:{ id:"a", knowledge:{ k:{ id:"k", text:"虎" } }, relay:["b"] },
      b:{ id:"b", trust:{ a:0.9 }, relay:["c"] },
      c:{ id:"c", trust:{ b:0.9 }, relay:["d"] },
      d:{ id:"d", trust:{ c:0.9 }, relay:["e"] },
      e:{ id:"e", trust:{ d:0.9 } }
    }
  });
  t("relay 链受 maxIterations 限制（1 轮只到 1 跳；5 轮闭合）",
    json(WT.deriveRelations(longChain, { maxIterations:1 }).relations.informed) === json([["a","k"],["b","k"]])
    && json(WT.deriveRelations(longChain, { maxIterations:5 }).relations.informed)
      === json([["a","k"],["b","k"],["c","k"],["d","k"],["e","k"]]));

  /* 重算会移除失效推导（同一状态关系变化/撤销 relay），同时保留手写配置（relationAllied 查询读已存视图） */
  const staleBase = WT.deriveRelations(WT.normalizeState({
    factions: { f1:{ id:"f1", hostile:[] }, f2:{ id:"f2", hostile:[] } },
    actors: {
      a:{ id:"a", factionId:"f1", knowledge:{ k:{ id:"k", text:"虎" } }, relay:["b"] },
      b:{ id:"b", factionId:"f1", trust:{ a:0.8 } }
    }
  }));
  const staled = WT.normalizeState(staleBase.state);
  staled.actors.a.relay = [];
  staled.factions.f1.hostile = ["f1"];
  const reRes = WT.deriveRelations(staled);
  t("重算移除失效推导：撤销 relay/势力转敌对后旧 allied 与 relay informed 消失，新 enemy 生效",
    json(reRes.relations.allied) === "[]"
    && json(reRes.relations.enemy) === json([["a","b"],["b","a"]])
    && json(reRes.relations.informed) === json([["a","k"]])
    && reRes.changed === true);

  const noRelayWorld = WT.normalizeState({
    actors: { a:{ id:"a", knowledge:{ k:{ id:"k", text:"虎" } } }, b:{ id:"b", trust:{ a:0.8 } } }
  });
  const sp0 = WT.spreadInformed(noRelayWorld);
  const spRelay = WT.spreadInformed(noRelayWorld, { relay: [{ from:"a", to:"b" }] });
  const spAgain = WT.spreadInformed(spRelay.state, { relay: [{ from:"a", to:"b" }] });
  const spLow = WT.spreadInformed(WT.normalizeState({
    actors: { a:{ id:"a", knowledge:{ k:{ id:"k", text:"虎" } } }, b:{ id:"b", trust:{ a:0.2 } } }
  }), { relay: [{ from:"a", to:"b" }] });
  t("spreadInformed：默认不广播，显式 relay+信任才扩到 b；低信任不扩散；幂等；不写 b.knowledge",
    json(WT.informedOf(sp0.state, "k")) === json(["a"])
    && json(WT.informedOf(spRelay.state, "k")) === json(["a","b"])
    && json(spRelay.added) === json([["b","k"]])
    && spRelay.changed === true
    && spAgain.changed === false && spAgain.newPairs.length === 0
    && json(WT.informedOf(spLow.state, "k")) === json(["a"])
    && Object.keys(spLow.state.actors.b.knowledge).length === 0
    && Object.keys(spRelay.state.actors.b.knowledge).length === 0);
  const spFn = WT.spreadInformed(noRelayWorld, { relay: (from,to) => from === "a" && to === "b" });
  const spCap = WT.spreadInformed(chain, { maxInformed: 2 });
  t("spreadInformed 支持 relay(from,to) 谓词与上限/环；坏 opts/原型污染不抛",
    json(WT.informedOf(spFn.state, "k")) === json(["a","b"])
    && spCap.informed.length <= 2 && spCap.capped === true
    && (() => {
      try{
        const r = WT.spreadInformed(null, { relay:"bad", threshold:"x", maxInformed:-1 });
        const p = WT.spreadInformed(chain, JSON.parse('{"__proto__":{"bad":true},"relay":[["a","b"]]}'));
        return r.ok === true && p.ok === true && ({}).bad === undefined;
      }catch(e){ return false; }
    })());
}

/* ---------- 4. 运行时接线：worldcard factions/characters → sync/run/background 持久化 ---------- */
{
  const { ctx, ls, T, P } = mkPureCtx(null, WC_REL);
  const { st, trav } = mkTrav(T, P);
  T.syncWorldTick(trav);
  const saved = P.load(st.id);
  const w = saved.worldTick;
  t("syncWorldTick 从 worldcard faction/affiliation/group + factions 推导并持久化",
    saved.worldTick && w.factions.liangshan && w.factions.villagers
    && w.actors["actor-李逵"].factionId === "liangshan"
    && w.actors["actor-宋江"].factionId === "liangshan"
    && w.actors["actor-戴宗"].factionId === "liangshan"
    && w.actors["actor-其他"].factionId === "villagers"
    && WT.relationAllied(w, "actor-李逵", "actor-宋江") === true
    && WT.relationAllied(w, "actor-宋江", "actor-李逵") === true
    && WT.relationEnemy(w, "actor-李逵", "actor-其他") === true
    && WT.relationEnemy(w, "actor-其他", "actor-李逵") === true
    && WT.relationAllied(w, "actor-李逵", "actor-其他") === false
    && WT.relationEnemy(w, "actor-李逵", "actor-宋江") === false);
  t("RP_TRAVERSE 导出 deriveWorldRelations/relationAllied/relationEnemy/informedOf/spreadInformed",
    ["deriveWorldRelations","relationAllied","relationEnemy","informedOf","spreadInformed"].every(k => typeof T[k] === "function"));
  const d1 = T.deriveWorldRelations(trav);
  const d2 = T.deriveWorldRelations(trav);
  t("deriveWorldRelations(trav) 重算并持久化，二跑幂等",
    d1 && d1.ok === true && d1.world === d1 && d1.state === d1
    && json(d1.relations) === json(P.load(st.id).worldTick.relations)
    && d2 && d2.changed === false && json(d2.relations) === json(d1.relations));

  /* 知识隔离：李逵知道虎情，只有李逵 informed，不自动广播宋江/戴宗，也不写知识账 */
  addTiger(T, trav);
  const afterKnow = P.load(st.id).worldTick;
  t("李逵 knows k-yiling-tiger → informed 仅含李逵，不含宋江/戴宗；他人 knowledge 账为空",
    json(WT.informedOf(afterKnow, "k-yiling-tiger")) === json(["actor-李逵"])
    && WT.informedOf(afterKnow, "k-yiling-tiger").indexOf("actor-宋江") < 0
    && WT.informedOf(afterKnow, "k-yiling-tiger").indexOf("actor-戴宗") < 0
    && Object.keys(afterKnow.actors["actor-宋江"].knowledge).length === 0
    && Object.keys(afterKnow.actors["actor-戴宗"].knowledge).length === 0);

  /* 显式 relay + 信任达阈 → 宋江 informed，但宋江 knowledge 账仍未写入 */
  const stRelay = P.load(st.id);
  stRelay.worldTick.actors["actor-李逵"].relay = ["actor-宋江"];
  stRelay.worldTick.actors["actor-宋江"].trust = { "actor-李逵": 0.8 };
  P.save(stRelay);
  T.syncWorldTick(trav);
  const afterRelay = P.load(st.id).worldTick;
  t("显式 relay+trust≥0.6 → 宋江进 informed，戴宗仍不进；宋江 knowledge 未被自动写入",
    json(WT.informedOf(afterRelay, "k-yiling-tiger")) === json(sorted(["actor-李逵","actor-宋江"]))
    && afterRelay.relations.informed.some(p => p[0] === "actor-宋江" && p[1] === "k-yiling-tiger")
    && !afterRelay.relations.informed.some(p => p[0] === "actor-戴宗" && p[1] === "k-yiling-tiger")
    && Object.keys(afterRelay.actors["actor-宋江"].knowledge).length === 0
    && Object.keys(afterRelay.actors["actor-戴宗"].knowledge).length === 0);

  /* spreadInformed 运行时导出同样不写知识账 */
  const sp = T.spreadInformed(afterRelay, { relay: [{ from:"actor-宋江", to:"actor-戴宗" }] });
  const afterRelay2 = P.load(st.id).worldTick;
  afterRelay2.actors["actor-戴宗"].trust = { "actor-宋江": 0.9 };
  const sp2 = T.spreadInformed(afterRelay2, { relay: [{ from:"actor-宋江", to:"actor-戴宗" }] });
  t("RP_TRAVERSE.spreadInformed 仅扩展关系视图不写戴宗 knowledge；缺 relay/低信任不扩散",
    sp && sp.ok === true
    && sp2 && json(WT.informedOf(sp2.state, "k-yiling-tiger")) === json(sorted(["actor-李逵","actor-宋江","actor-戴宗"]))
    && Object.keys(sp2.state.actors["actor-戴宗"].knowledge).length === 0
    && json(WT.informedOf(spRelayNoOptsCheck(), "k-yiling-tiger")) === json(sorted(["actor-李逵","actor-宋江"])));
  function spRelayNoOptsCheck(){
    const a = P.load(st.id).worldTick;
    const noRelayState = WT.normalizeState({
      actors: {
        "actor-李逵": a.actors["actor-李逵"],
        "actor-宋江": a.actors["actor-宋江"],
        "actor-戴宗": a.actors["actor-戴宗"]
      }
    });
    return noRelayState;
  }

  /* 低信任不扩散（新场景） */
  {
    const { T: T2, P: P2 } = mkPureCtx(null, WC_REL);
    const s = mkTrav(T2, P2);
    addTiger(T2, s.trav);
    const st2 = P2.load(s.st.id);
    st2.worldTick.actors["actor-李逵"].relay = ["actor-宋江"];
    st2.worldTick.actors["actor-宋江"].trust = { "actor-李逵": 0.3 };
    P2.save(st2);
    T2.syncWorldTick(s.trav);
    t("显式 relay 但 trust=0.3 低于阈值 → 宋江不进 informed",
      json(WT.informedOf(P2.load(s.st.id).worldTick, "k-yiling-tiger")) === json(["actor-李逵"]));
  }

  /* 背景 tick 后重算并持久化，重载仍可见，不调 LLM/网络；duplicate 幂等 */
  {
    const store = mkStore();
    const { ctx: c2, T: T3, P: P3 } = mkPureCtx(store, WC_REL);
    const calls = installCounters(c2);
    const s = mkTrav(T3, P3);
    addTiger(T3, s.trav);
    const st3 = P3.load(s.st.id);
    st3.worldTick.actors["actor-李逵"].relay = ["actor-宋江", "actor-戴宗"];
    st3.worldTick.actors["actor-宋江"].trust = { "actor-李逵": 0.8 };
    st3.worldTick.actors["actor-戴宗"].trust = { "actor-李逵": 0.7 };
    P3.save(st3);
    const bg = T3.runBackgroundTick(s.trav, { days:1, reason:"time_advance", key:"rel-bg-1" });
    const bgSaved = P3.load(s.st.id);
    t("runBackgroundTick 后 relations 重算持久化（含宋江/戴宗）且无 LLM/网络调用、knowledge 不扩散",
      bg.ok && bg.changed && bg.day === 1
      && calls.net === 0 && calls.llm === 0
      && bgSaved.worldTick.clock.day === 1
      && json(WT.informedOf(bgSaved.worldTick, "k-yiling-tiger")) === json(sorted(["actor-李逵","actor-宋江","actor-戴宗"]))
      && Object.keys(bgSaved.worldTick.actors["actor-宋江"].knowledge).length === 0
      && Object.keys(bgSaved.worldTick.actors["actor-戴宗"].knowledge).length === 0);
    const bd = T3.runBackgroundTick(s.trav, { days:1, reason:"time_advance", key:"rel-bg-1" });
    t("同 key 后台 tick duplicate 幂等且 relations 仍在",
      bd.ok && bd.duplicate === true && bd.changed === false
      && json(WT.informedOf(P3.load(s.st.id).worldTick, "k-yiling-tiger")) === json(sorted(["actor-李逵","actor-宋江","actor-戴宗"])));
    const P2 = mkPureCtx(store, WC_REL);
    const reloaded = P2.P.load(s.st.id);
    t("新上下文重载 localStorage 后 relations 持久化仍在",
      reloaded && reloaded.worldTick && reloaded.worldTick.relations
      && WT.relationAllied(reloaded.worldTick, "actor-李逵", "actor-宋江") === true
      && WT.relationEnemy(reloaded.worldTick, "actor-李逵", "actor-其他") === true
      && json(WT.informedOf(reloaded.worldTick, "k-yiling-tiger")) === json(sorted(["actor-李逵","actor-宋江","actor-戴宗"])));
  }
}

/* ---------- 5. 旧 plotrun/无 factions 兼容、手写关系兼容、坏输入与运行期推导 ---------- */
{
  const { T, P } = mkPureCtx(null, WC_PLAIN);
  const { st, trav } = mkTrav(T, P);
  const w = T.syncWorldTick(trav);
  t("旧/无 factions worldcard：syncWorldTick 不报错，relations 为空数组",
    w && json(w.factions) === "{}"
    && json(w.relations) === json({ allied:[], enemy:[], informed:[] }));
  const bg = T.runBackgroundTick(trav, { days:1, reason:"time_advance", key:"plain-1" });
  t("无 factions 旧状态 runBackgroundTick 正常推进且 relations 持久化为空",
    bg.ok && bg.changed && P.load(st.id).worldTick.clock.day === 1
    && json(P.load(st.id).worldTick.relations) === json({ allied:[], enemy:[], informed:[] }));

  /* 旧 plotrun 已有 worldTick 但缺 factions/relations/factionId：sync 补默认并从世界卡补水 */
  const hyd = mkPureCtx(null, WC_REL);
  const T3 = hyd.T, P3 = hyd.P;
  const old = P3.start("r1", "stage-00");
  old.worldTick = { v:1, clock:{ day:4, label:"第四日" }, actors:[{ id:"actor-李逵", name:"李逵" }], events:[], log:[] };
  P3.save(old);
  const travOld = T3.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
    worldName:"《水浒传》", plotrunId: old.id, directorMode:"rewrite" });
  T3.syncPlotBranch(travOld);
  const synced = T3.syncWorldTick(travOld);
  t("旧 plotrun worldTick 缺字段：保留旧 clock/day/actors，补 factions/factionId/relations 不抛",
    synced && synced.clock.day === 4
    && synced.actors["actor-李逵"].name === "李逵"
    && synced.factions.liangshan
    && synced.actors["actor-李逵"].factionId === "liangshan"
    && json(synced.relations.allied) === "[]" && Array.isArray(synced.relations.informed)
    && P3.load(old.id).worldTick.clock.day === 4);

  /* 手写关系配置兼容：手动加入的 enemy 在重算后保留且压制同阵营 allied */
  const { T: T2, P: P2 } = mkPureCtx(null, WC_REL);
  const s2 = mkTrav(T2, P2);
  T2.syncWorldTick(s2.trav);
  const stM = P2.load(s2.st.id);
  stM.worldTick.relations.enemy.push(["actor-宋江", "actor-李逵"]);
  P2.save(stM);
  T2.deriveWorldRelations(s2.trav);
  const wM = P2.load(s2.st.id).worldTick;
  t("运行时已有/手写关系兼容：手写 enemy 保留并压制 allied",
    WT.relationEnemy(wM, "actor-宋江", "actor-李逵") === true
    && WT.relationAllied(wM, "actor-宋江", "actor-李逵") === false);

  /* 坏输入/污染不抛 */
  t("运行时导出坏输入不抛（null/坏 trav/污染 world）",
    (() => {
      try{
        const w2 = T.deriveWorldRelations(null);
        const w3 = T.deriveWorldRelations({ mode:"soul" });
        const polluted = JSON.parse('{"__proto__":{"bad":true},"factions":{"f":{"id":"f","hostile":["__proto__"]}},"actors":{"__proto__":{"id":"__proto__"},"a":{"id":"a","factionId":"f"}}}');
        const rel = T.relationAllied(polluted, "a", "b");
        const inf = T.informedOf(polluted, "k");
        return w2 === null && w3 === null && rel === false && json(inf) === "[]" && ({}).bad === undefined;
      }catch(e){ return false; }
    })());
}

/* ---------- 6. UI 关系摘要：静态 + 伪 DOM esc/上限/空态/无内联事件 ---------- */
{
  const relIdx = appChrSrc.indexOf("势力与关系（推断）");
  const relSnippet = relIdx >= 0 ? appChrSrc.slice(Math.max(0, relIdx - 1200), relIdx + 5200) : "";
  t("UI 静态：世界推进报告含关系摘要、空态文案、esc 且无内联事件",
    relIdx >= 0
    && relSnippet.indexOf("暂无同盟/敌对关系") >= 0
    && relSnippet.indexOf("pl-world-rel-allied") >= 0
    && relSnippet.indexOf("pl-world-rel-enemy") >= 0
    && relSnippet.indexOf("pl-world-rel-informed") >= 0
    && relSnippet.indexOf("esc(") >= 0
    && relSnippet.indexOf("onclick=") < 0 && relSnippet.indexOf("onerror=") < 0
    && relSnippet.indexOf("innerHTML") < 0);

  const ls = mkStore();
  const els = {};
  function mkEl(){
    return { innerHTML:"", textContent:"", value:"", checked:false, style:{}, dataset:{},
      classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } },
      children:[], onclick:null, addEventListener(){}, removeEventListener(){},
      appendChild(){}, remove(){}, setAttribute(){}, getAttribute(){ return null; },
      removeAttribute(){}, closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
      querySelector(){ return null; }, querySelectorAll(){ return []; },
      getBoundingClientRect(){ return { left:0, top:0, right:0, bottom:0, width:0, height:0 }; } };
  }
  const document = {
    body: mkEl(), head: mkEl(), documentElement: mkEl(),
    getElementById: id => els[id] || (els[id] = mkEl()),
    querySelector: sel => { const m = String(sel).match(/^#([\w-]+)$/); return m ? (els[m[1]] || (els[m[1]] = mkEl())) : null; },
    querySelectorAll: () => [], createElement: () => mkEl(),
    addEventListener(){}, removeEventListener(){}
  };
  const WC_UI = JSON.parse(JSON.stringify(WC_REL));
  WC_UI.directorDefinitions[0].characters[0].name = "李逵<script>alert(1)</script>";
  WC_UI.directorDefinitions[0].characters[1].name = "宋江<img src=x onerror=1>";
  const DATA = { index:[{ run_id:"r1", novel:"水浒", characters:["李逵","宋江"], n_chunks:1 }],
    runs:{ r1:{ run_id:"r1", novel:"水浒", worldbook:[], relations:[], profiles:[] } }, rp_cards:{ r1:[] } };
  const ctx = { localStorage: ls, document, console: { log(){}, warn(){}, error(){} },
    alert(){}, confirm(){ return true; }, prompt(){ return null; },
    setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
    fetch: () => Promise.reject(new Error("no net")), scrollTo(){}, devicePixelRatio: 2,
    navigator:{ userAgent:"node" }, TextDecoder,
    Image: function(){ const el = mkEl(); el.src = ""; return el; },
    getWorldcard: id => (id === "r1" ? WC_UI : null) };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.__DATA__ = DATA; ctx.__WORLDCARD_r1 = WC_UI;
  vm.createContext(ctx);
  const files = ["data.js", "icons.js", "data/char_plots.js", "rp/escutil.js", "rp/prompt.js", "rp/preset.js",
    "rp/persona.js", "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/plotrun.js", "rp/plotbranch.js",
    "rp/worldtick.js", "rp/worldrules.js", "rp/chat.js", "rp/aifill.js", "rp/group.js", "rp/cardexport.js", "rp/cardimport.js",
    "rp/traverse.js", "rp/traverse2.js", ...APP_FILES(WWW)];
  let loadErr = null;
  for(const f of files){
    try{ vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f }); }
    catch(e){ loadErr = e; break; }
  }
  t("UI 伪 DOM 上下文载入不抛错", !loadErr, loadErr && loadErr.stack);
  if(!loadErr){
    vm.runInContext("window.__DATA__ = " + JSON.stringify(DATA) + "; INDEX = window.__DATA__.index; window.__WORLDCARD_r1 = __WORLDCARD_r1;", ctx);
    const ev = code => vm.runInContext(code, ctx);
    const TUI = ev("RP_TRAVERSE"), PUI = ev("RP_PLOTRUN");
    const stUI = PUI.start("r1", "stage-00");
    const travUI = TUI.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
      worldName:"《水浒传》", plotrunId: stUI.id, directorMode:"rewrite" });
    TUI.syncPlotBranch(travUI);
    TUI.addPlotKnowledge(travUI, [{
      actorId:"actor-李逵", factId:"k-yiling-tiger", text:"沂岭有虎<b>x</b>",
      tags:["yiling_tiger"], source:"traveler", confidence:0.9
    }], {});
    const stR = PUI.load(stUI.id);
    stR.worldTick.actors["actor-李逵"].relay = ["actor-宋江"];
    stR.worldTick.actors["actor-宋江"].trust = { "actor-李逵": 0.8 };
    stR.worldTick.relations.enemy.push(["<img src=x onerror=2>", "actor-宋江"]);
    stR.worldTick.relations.allied.push(
      ...["a1","a2","a3","a4","a5","a6"].map((x, i) => ["actor-李逵", "额外" + x])
    );
    PUI.save(stR);
    ev("CHAT = {mode:'traverse', travId: '" + travUI.id + "'};");
    ev("travBranchReview()");
    const html = els.view.innerHTML;
    const relPart = html.slice(html.indexOf("势力与关系（推断）"));
    const relCount = (relPart.match(/pl-world-rel-allied/g) || []).length;
    const alliedLine = relPart.slice(relPart.indexOf("pl-world-rel-allied"), relPart.indexOf("pl-world-rel-enemy"));
    const alliedNames = (alliedLine.match(/↔/g) || []).length;
    t("UI 伪 DOM 关系摘要：同盟/敌对/知情均显示，各最多 5 条，动态文本 esc，无裸 HTML/内联事件",
      html.indexOf("势力与关系（推断）") >= 0
      && relPart.indexOf("pl-world-rel-allied") >= 0
      && relPart.indexOf("pl-world-rel-enemy") >= 0
      && relPart.indexOf("pl-world-rel-informed") >= 0
      && relCount === 1 && alliedNames > 0 && alliedNames <= 5
      && html.indexOf("&lt;script&gt;") >= 0
      && html.indexOf("&lt;img src=x onerror=1&gt;") >= 0
      && html.indexOf("&lt;img src=x onerror=2&gt;") >= 0
      && html.indexOf("&lt;b&gt;x&lt;/b&gt;") >= 0
      && html.indexOf("<script>") < 0 && html.indexOf("<img src=x") < 0
      && html.indexOf("<b>x</b>") < 0
      && relSnippet.indexOf("onclick=") < 0,
      json({ relCount, alliedNames, hasEsc: html.indexOf("&lt;script&gt;") >= 0 }));

    /* 空态：空世界状态报告显示「暂无同盟/敌对关系」 */
    const stEmpty = PUI.start("r1", "stage-00");
    stEmpty.worldTick = { v:1, clock:{ day:0, label:"" }, actors:{}, events:{}, factions:{},
      relations:{ allied:[], enemy:[], informed:[] }, log:[] };
    PUI.save(stEmpty);
    const travEmpty = TUI.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
      worldName:"《水浒传》", plotrunId: stEmpty.id, directorMode:"rewrite" });
    TUI.syncPlotBranch(travEmpty);
    ev("CHAT = {mode:'traverse', travId: '" + travEmpty.id + "'};");
    ev("travBranchReview()");
    const htmlEmpty = els.view.innerHTML;
    t("UI 伪 DOM 空关系态显示「暂无同盟/敌对关系」且无内联事件",
      htmlEmpty.indexOf("势力与关系（推断）") >= 0
      && htmlEmpty.indexOf("暂无同盟/敌对关系") >= 0
      && htmlEmpty.indexOf("暂无知情关系") >= 0
      && htmlEmpty.indexOf("onclick=") < 0);
  }
}

console.log("relations_wire: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
