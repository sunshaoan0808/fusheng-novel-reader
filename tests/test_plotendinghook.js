/* P2 · PlotendingHook 导演提示适配纯模块回归
 * 直接运行：node tests/test_plotendinghook.js
 * 覆盖：模块形态/静态边界；未结算/已结算；幂等与无副作用；坏输入与缺依赖不抛；
 * 安全边界（无未结算候选/未来内容、清洗恶意文本、危险键不污染）；maxLen 截断。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "plotendinghook.js");
require(path.join(ROOT, "www", "rp", "story.js"));
const STATE = require(path.join(ROOT, "www", "rp", "storystate.js"));
require(path.join(ROOT, "www", "rp", "plotending.js"));
const RUNTIME = require(path.join(ROOT, "www", "rp", "plotendingruntime.js"));
const HOOK = require(MODULE_PATH);
const src = fs.readFileSync(MODULE_PATH, "utf8");

let pass = 0, fail = 0;
function t(name, fn){
  try { fn(); pass++; }
  catch(e){
    fail++;
    console.log("FAIL: " + name + " :: " + (e && e.stack || e));
  }
}
const json = v => JSON.stringify(v);

/* 合成 fixture，不引用真实作品、人物或地名。 */
function fixture(){
  return {
    story_id: "story-hook-fx",
    title: "合成导演提示故事",
    mode: "restore",
    arcs: [],
    chapters: [],
    scenes: [],
    anchors: []
  };
}
function baseState(overrides){
  const st = STATE.create({
    storyId: "story-hook-fx", storyVersion: 1, sessionId: "sess-hook",
    chapterId: "ch-hook", sceneId: "sc-hook", checkpointId: "cp-hook",
    time: "09:00", location: "合成地点"
  });
  if(overrides){
    Object.keys(overrides).forEach(k => { st[k] = overrides[k]; });
  }
  return st;
}
const ENDING = {
  id: "ending-alpha",
  title: "合成结局甲",
  summary: "合成摘要甲",
  basis: "合成依据甲",
  canonical: false
};
function makeStore(){
  const m = Object.create(null), log = [];
  return {
    m, log,
    getItem(k){ log.push(["get", k]); return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v){ log.push(["set", k]); m[k] = String(v); },
    removeItem(k){ log.push(["remove", k]); delete m[k]; },
    key(i){ const ks = Object.keys(m); return i < ks.length ? ks[i] : null; },
    get length(){ return Object.keys(m).length; }
  };
}
function settledStore(){
  const store = makeStore();
  const story = fixture(), st = baseState();
  const r = RUNTIME.settle(story, st, ENDING, {
    storage: store, settledAt: "2026-01-02T03:04:05.000Z"
  });
  assert.strictEqual(r.ok, true, json(r));
  return store;
}
function saveGlobals(){
  return {
    R: globalThis.RP_PLOTENDINGRUNTIME,
    P: globalThis.RP_PLOTENDING
  };
}
function restoreGlobals(saved){
  globalThis.RP_PLOTENDINGRUNTIME = saved.R;
  globalThis.RP_PLOTENDING = saved.P;
}

/* ---------- 模块形态 / 静态边界 ---------- */
t("导出 API 与 version，并挂到 globalThis.RP_PLOTENDINGHOOK", function(){
  assert.strictEqual(typeof HOOK.VERSION, "number");
  assert.strictEqual(typeof HOOK.version, "number");
  assert.strictEqual(HOOK.version, HOOK.VERSION);
  ["isSettled", "promptBlock", "summary"]
    .forEach(k => assert.strictEqual(typeof HOOK[k], "function", "缺少 API: " + k));
  assert.strictEqual(globalThis.RP_PLOTENDINGHOOK, HOOK);
});

t("源码零 DOM/网络/定时器/动态执行/存储写入/外部依赖，且不写死 fixture 名称", function(){
  assert.ok(!/\b(?:document|window|localStorage|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/(?<![A-Za-z.])prompt\(/.test(src));
  assert.ok(!/(story-hook-fx|ch-hook|sc-hook|cp-hook|sess-hook|ending-alpha|合成结局甲|合成摘要甲|合成依据甲|合成导演提示故事|合成地点)/.test(src));
});

/* ---------- 未结算 ---------- */
t("未结算：isSettled settled=false，promptBlock 空串，summary 归零且只读", function(){
  const story = fixture(), st = baseState(), store = makeStore();
  const storyBefore = json(story), stateBefore = json(st);
  const info = HOOK.isSettled(story, st, { storage: store });
  assert.deepStrictEqual(info, {
    ok: true, runId: "sess-hook", settled: false, endingId: "", title: ""
  });
  assert.strictEqual(HOOK.promptBlock(story, st, { storage: store }), "");
  assert.deepStrictEqual(HOOK.summary(story, st, { storage: store }), {
    settled: false, endingId: "", title: "", promptLen: 0
  });
  assert.strictEqual(json(story), storyBefore);
  assert.strictEqual(json(st), stateBefore);
  assert.ok(store.log.length >= 3);
  assert.ok(store.log.every(e => e[0] === "get"));
});

/* ---------- 已结算 / 幂等 / 只读 ---------- */
t("结算后可取导演提示块：含标题/摘要、明确非玩家状态边界、长度受限", function(){
  const story = fixture(), st = baseState(), store = settledStore();
  const logLen = store.log.length;
  const storyBefore = json(story), stateBefore = json(st);
  const info = HOOK.isSettled(story, st, { storage: store });
  assert.deepStrictEqual(info, {
    ok: true, runId: "sess-hook", settled: true,
    endingId: "ending-alpha", title: "合成结局甲"
  });
  const block = HOOK.promptBlock(story, st, { storage: store });
  assert.strictEqual(typeof block, "string");
  assert.ok(block.length > 0 && block.length <= 800);
  assert.ok(block.indexOf(ENDING.title) >= 0);
  assert.ok(block.indexOf(ENDING.summary) >= 0);
  assert.ok(block.indexOf("已结算") >= 0);
  assert.ok(block.indexOf("导演") >= 0);
  assert.ok(block.indexOf("不是玩家新状态") >= 0);
  assert.ok(!/[<>]/.test(block));
  const sm = HOOK.summary(story, st, { storage: store });
  assert.strictEqual(sm.settled, true);
  assert.strictEqual(sm.endingId, "ending-alpha");
  assert.strictEqual(sm.title, "合成结局甲");
  assert.strictEqual(sm.promptLen, block.length);
  assert.strictEqual(json(story), storyBefore);
  assert.strictEqual(json(st), stateBefore);
  assert.ok(store.log.slice(logLen).every(e => e[0] === "get"));
});

t("重复调用幂等且无副作用（不改入参、不写存储）", function(){
  const story = fixture(), st = baseState(), store = settledStore();
  const beforeLog = store.log.length;
  const storyBefore = json(story), stateBefore = json(st);
  const b1 = HOOK.promptBlock(story, st, { storage: store });
  const b2 = HOOK.promptBlock(story, st, { storage: store });
  const s1 = HOOK.summary(story, st, { storage: store });
  const s2 = HOOK.summary(story, st, { storage: store });
  assert.strictEqual(b1, b2);
  assert.deepStrictEqual(s1, s2);
  assert.strictEqual(s1.promptLen, b1.length);
  assert.strictEqual(json(story), storyBefore);
  assert.strictEqual(json(st), stateBefore);
  assert.ok(store.log.slice(beforeLog).every(e => e[0] === "get"));
});

t("提示块不包含未结算候选或未来内容", function(){
  const story = fixture();
  story.future_sentinel = "未来未结算故事线";
  const st = baseState();
  st.future_sentinel = "未来未结算世界线";
  const store = makeStore();
  const r = RUNTIME.settle(story, st, ENDING, { storage: store });
  assert.strictEqual(r.ok, true, json(r));
  const opts = {
    storage: store,
    candidates: [{ title: "未结算候选甲" }, { title: "未结算候选乙" }],
    future: "未来内容哨兵"
  };
  const block = HOOK.promptBlock(story, st, opts);
  ["未结算候选甲", "未结算候选乙", "未来内容哨兵",
    "未来未结算故事线", "未来未结算世界线"]
    .forEach(x => assert.strictEqual(block.indexOf(x), -1, "不应包含: " + x));
  assert.strictEqual(block.indexOf("未结算"), -1);
  assert.strictEqual(block.indexOf("未来"), -1);
});

/* ---------- maxLen 截断 ---------- */
t("maxLen 截断：小上限、默认可截断、非法值回落默认", function(){
  const story = fixture(), st = baseState(), store = settledStore();
  const full = HOOK.promptBlock(story, st, { storage: store });
  assert.ok(full.length > 60);
  const cut = HOOK.promptBlock(story, st, { storage: store, maxLen: 60 });
  assert.ok(cut.length > 0 && cut.length <= 60);
  assert.strictEqual(cut, HOOK.promptBlock(story, st, { storage: store, maxLen: 60 }));
  const tiny = HOOK.promptBlock(story, st, { storage: store, maxLen: 1 });
  assert.ok(tiny.length > 0 && tiny.length <= 1);
  assert.strictEqual(HOOK.promptBlock(story, st, { storage: store, maxLen: "bad" }), full);
  assert.strictEqual(HOOK.promptBlock(story, st, { storage: store, maxLen: 0 }), full);

  const saved = saveGlobals();
  try {
    globalThis.RP_PLOTENDING = null;
    globalThis.RP_PLOTENDINGRUNTIME = {
      status: function(){
        return { run_id: "run-long", hasSettled: true, endingId: "e-long", title: "长结局" };
      },
      prompt: function(){ return "长".repeat(2000); }
    };
    const longDefault = HOOK.promptBlock(story, st, { storage: store });
    assert.ok(longDefault.length > 0 && longDefault.length <= 800);
    const longCut = HOOK.promptBlock(story, st, { storage: store, maxLen: 50 });
    assert.ok(longCut.length > 0 && longCut.length <= 50);
  } finally {
    restoreGlobals(saved);
  }
});

/* ---------- 坏输入 / 缺依赖 ---------- */
t("无依赖 VM：不抛，settled=false，提示空串，摘要归零", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const H = ctx.RP_PLOTENDINGHOOK;
  assert.ok(H && typeof H.promptBlock === "function");
  const inputs = [
    [fixture(), baseState()], [null, null], [undefined, undefined], [0, "x"], [[], []]
  ];
  let threw = false;
  try {
    inputs.forEach(pair => {
      const s = pair[0], st = pair[1];
      const info = H.isSettled(s, st);
      assert.strictEqual(info.settled, false);
      assert.strictEqual(info.ok, false);
      assert.strictEqual(info.endingId, "");
      assert.strictEqual(info.title, "");
      assert.strictEqual(H.promptBlock(s, st), "");
      const sm = H.summary(s, st);
      assert.strictEqual(sm.settled, false);
      assert.strictEqual(sm.endingId, "");
      assert.strictEqual(sm.title, "");
      assert.strictEqual(sm.promptLen, 0);
    });
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
});

t("坏 state/畸形 opts/抛错 getter 不抛并安全降级", function(){
  const story = fixture(), store = makeStore();
  let threw = false;
  try {
    const badOpts = {};
    Object.defineProperty(badOpts, "runId", { get(){ throw new Error("boom"); } });
    Object.defineProperty(badOpts, "storage", { get(){ return store; } });
    Object.defineProperty(badOpts, "maxLen", { get(){ throw new Error("boom"); } });
    const badState = {};
    Object.defineProperty(badState, "session_id", { get(){ throw new Error("boom"); } });
    const values = [null, undefined, 0, "bad", [], {}, badState];
    values.forEach(st => {
      const info = HOOK.isSettled(story, st, { storage: store });
      assert.strictEqual(info.settled, false);
      assert.strictEqual(HOOK.promptBlock(story, st, { storage: store }), "");
      assert.strictEqual(HOOK.summary(story, st, { storage: store }).promptLen, 0);
    });
    const info2 = HOOK.isSettled(story, baseState(), badOpts);
    assert.strictEqual(info2.settled, false);
    assert.strictEqual(HOOK.promptBlock(story, baseState(), badOpts), "");
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
});

/* ---------- mock / 降级 / 安全清洗 ---------- */
t("mock runtime：清洗恶意文本、忽略危险键、输出固定键且不污染原型", function(){
  const saved = saveGlobals();
  const story = fixture(), st = baseState();
  try {
    globalThis.RP_PLOTENDING = null;
    globalThis.RP_PLOTENDINGRUNTIME = {
      status: function(){
        return {
          run_id: "run-mock", hasSettled: true,
          endingId: "ending-mock", title: "合成结局乙", extra: "不应直接进入输出"
        };
      },
      prompt: function(){
        return "<script>alert(1)</script><b>安全正文</b> onerror=alert(2) javascript:void(0) __proto__";
      }
    };
    const opts = JSON.parse('{"runId":"run-mock","__proto__":{"polluted":true},"maxLen":180}');
    const info = HOOK.isSettled(story, st, opts);
    assert.deepStrictEqual(info, {
      ok: true, runId: "run-mock", settled: true,
      endingId: "ending-mock", title: "合成结局乙"
    });
    assert.deepStrictEqual(Object.keys(info).sort(),
      ["endingId", "ok", "runId", "settled", "title"]);
    const block = HOOK.promptBlock(story, st, opts);
    assert.ok(block.length > 0 && block.length <= 180);
    assert.ok(block.indexOf("安全正文") >= 0);
    assert.ok(block.indexOf("不是玩家新状态") >= 0);
    assert.ok(!/[<>]/.test(block));
    assert.ok(!/script|alert|onerror|javascript:/i.test(block));
    assert.strictEqual(({}).polluted, undefined);
    const sm = HOOK.summary(story, st, opts);
    assert.strictEqual(sm.settled, true);
    assert.strictEqual(sm.endingId, "ending-mock");
    assert.strictEqual(sm.title, "合成结局乙");
    assert.strictEqual(sm.promptLen, block.length);
    assert.deepStrictEqual(Object.keys(sm).sort(),
      ["endingId", "promptLen", "settled", "title"]);
  } finally {
    restoreGlobals(saved);
  }
});

t("仅 RP_PLOTENDING：经 loadSettledEnding/endingPrompt 降级取得提示块", function(){
  const saved = saveGlobals();
  try {
    globalThis.RP_PLOTENDINGRUNTIME = null;
    globalThis.RP_PLOTENDING = {
      loadSettledEnding: function(runId){
        if(runId !== "run-p") return null;
        return { id: "ending-p", title: "合成结局丙", summary: "摘要丙", basis: "依据丙" };
      },
      endingPrompt: function(rec){
        return "【模拟结局提示】" + rec.title + "：" + rec.summary;
      }
    };
    const info = HOOK.isSettled(fixture(), baseState(), { runId: "run-p" });
    assert.deepStrictEqual(info, {
      ok: true, runId: "run-p", settled: true,
      endingId: "ending-p", title: "合成结局丙"
    });
    const block = HOOK.promptBlock(fixture(), baseState(), { runId: "run-p" });
    assert.ok(block.indexOf("合成结局丙") >= 0);
    assert.ok(block.indexOf("不是玩家新状态") >= 0);
    assert.strictEqual(HOOK.summary(fixture(), baseState(), { runId: "run-p" }).promptLen, block.length);
  } finally {
    restoreGlobals(saved);
  }
});

console.log(`plotendinghook: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
