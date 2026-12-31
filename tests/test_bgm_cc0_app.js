/* CC0 兜底在 app_bgm 中的行为回归（VM）：自动选曲/手动搜索/不可播/不抢当前曲/手动锁/待播。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

let pass = 0, fail = 0;
function t(name, cond, extra){
  try{ assert.ok(cond, extra || ""); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
function read(rel){ return fs.readFileSync(path.join(__dirname, "..", rel), "utf8"); }

const bgmSrc = read("www/rp/bgm.js");
const autoSrc = read("www/rp/bgm_auto.js");
let appSrc = read("www/js/app_bgm.js");
const marker = "})();";
const idx = appSrc.lastIndexOf(marker);
appSrc = appSrc.slice(0, idx) +
  "\n  window.__bgmTest = {handleBgmChoice: handleBgmChoice, doSearch: doSearch, playSingle: playSingle, playAutoPending: playAutoPending, pickFallbackTrack: pickFallbackTrack, ui: ui};\n" +
  appSrc.slice(idx);

function mockLS(seed){
  const m = Object.assign({}, seed || {});
  return {
    data: m,
    getItem(k){ return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v){ m[k] = String(v); },
    removeItem(k){ delete m[k]; }
  };
}
function jsonRes(data, status, ok){
  return {ok: ok !== false, status: status || 200, json(){ return Promise.resolve(data); }};
}
function mockAudio(){
  return {
    src: "", volume: 1, currentTime: 0, duration: 0, preload: "", paused: true,
    playCalls: 0, pauseCalls: 0, playResult: null, error: null,
    onended: null, onerror: null, ontimeupdate: null,
    play(){
      this.playCalls++;
      this.paused = false;
      if(this.playResult) return this.playResult;
      return Promise.resolve();
    },
    pause(){ this.pauseCalls++; this.paused = true; }
  };
}
function makeEl(id){
  return {
    id, value: "", textContent: "", hidden: false, disabled: false, checked: false, attrs: {},
    setAttribute(k, v){ this.attrs[k] = String(v); if(k === "hidden") this.hidden = true; },
    removeAttribute(k){ delete this.attrs[k]; if(k === "hidden") this.hidden = false; },
    getAttribute(k){ return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    classList: {add(){}, remove(){}, contains(){ return false; }},
    addEventListener(){}, appendChild(){}, querySelector(){ return null; }, querySelectorAll(){ return []; }
  };
}
const fallbackTracks = () => ([
  {id: "cc0-rain", title: "雨夜", artist: "CC0 曲库", mood: "雨夜", url: "/__music/tracks/rain.mp3", license: "CC0"},
  {id: "cc0-gu", title: "古风", artist: "CC0 曲库", mood: "古风", url: "/__music/tracks/gu.ogg", license: "CC0"},
  {id: "cc0-warm", title: "温馨", artist: "CC0 曲库", mood: "温馨", url: "/__music/tracks/warm.wav", license: "CC0"},
  {id: "cc0-susp", title: "悬疑", artist: "CC0 曲库", mood: "悬疑", url: "/__music/tracks/susp.ogg", license: "CC0"}
]);
function makeCtx(opts){
  opts = opts || {};
  const elements = {};
  (opts.elements || []).forEach(id => { elements[id] = makeEl(id); });
  if(opts.searchValue != null){
    elements.bgmSearchQ = makeEl("bgmSearchQ");
    elements.bgmSearchQ.value = opts.searchValue;
  }
  elements.bgmErr = elements.bgmErr || makeEl("bgmErr");
  elements.bgmSearchBtn = elements.bgmSearchBtn || makeEl("bgmSearchBtn");
  const lsSeed = Object.assign({
    nd_rp_bgm_cfg_v1: JSON.stringify({base: "https://gw.test/__music", token: ""})
  }, opts.ls || {});
  if(opts.state) lsSeed.nd_rp_bgm_v1 = JSON.stringify(opts.state);
  const LS = mockLS(lsSeed);
  const audio = mockAudio();
  if(opts.gesture){
    audio.playResult = Promise.reject(Object.assign(new Error("blocked"), {name: "NotAllowedError"}));
  }
  const calls = [];
  const handlerRef = {fn: opts.fetch || (() => jsonRes({ok: true, items: []}))};
  const fetchFn = function(url, init){
    calls.push({url, init: init || {}});
    try{ return Promise.resolve(handlerRef.fn(url, init || {}, calls)); }
    catch(e){ return Promise.reject(e); }
  };
  const listeners = {};
  const documentStub = {
    getElementById(id){ return elements[id] || null; },
    querySelector(){ return null; },
    querySelectorAll(){ return []; },
    addEventListener(){},
    createElement(tag){ return makeEl(tag); },
    body: {appendChild(){}, classList: {add(){}, remove(){}, contains(){ return false; }}},
    documentElement: {style: {}}
  };
  const sb = {
    console: {log(){}, warn(){}, error(){}},
    setTimeout, clearTimeout,
    URL,
    localStorage: LS,
    document: documentStub,
    CHAT: {mode: "single", runId: "r1", name: "n1"},
    chatKey(a, b){ return String(a) + "::" + String(b); },
    addEventListener(type, fn){ (listeners[type] = listeners[type] || []).push(fn); },
    dispatchEvent(){ return true; }
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(bgmSrc, sb, {filename: "rp/bgm.js"});
  vm.runInContext(autoSrc, sb, {filename: "rp/bgm_auto.js"});
  vm.runInContext(appSrc, sb, {filename: "js/app_bgm.js"});
  const B = sb.RP_BGM;
  B._resetEnv();
  B._setStorage(LS);
  B._setFetch(fetchFn);
  B._setAudio(audio);
  return {
    sb, LS, audio, calls, B, A: sb.RP_BGM_AUTO, ui: sb.__bgmTest.ui,
    test: sb.__bgmTest, handlerRef,
    fireChoice(detail){
      const list = listeners["fs:bgm-choice"] || [];
      for(const fn of list) fn({detail});
    },
    getErr(){ return elements.bgmErr ? elements.bgmErr.textContent : ""; }
  };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
async function waitFor(cond, tries){
  for(let i = 0; i < (tries || 40); i++){
    if(cond()) return true;
    await tick();
  }
  return !!cond();
}
const emptySearch = () => jsonRes({ok: true, items: []});

(async () => {
  /* ================= 1. 自动配乐：搜索无结果使用 CC0 兜底 ================= */
  {
    const ctx = makeCtx({
      fetch(url){
        if(url.includes("/search?")) return emptySearch();
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: fallbackTracks()});
        if(url.includes("/song?")) return jsonRes({ok: true, playable: false, url: ""});
        return jsonRes({ok: true, items: []});
      }
    });
    ctx.fireChoice({scope: "r1::n1", title: "不存在的歌", artist: "无人"});
    const ok = await waitFor(() => ctx.audio.src && ctx.B.loadState().queue.length > 0);
    const st = ctx.B.loadState();
    t("自动配乐搜索无结果时拉取并使用 CC0 兜底", ok && ctx.calls.some(c => c.url.includes("/fallback")) &&
      st.queue.length === 1 && st.queue[0].license === "CC0" && st.index === 0 &&
      ctx.audio.src === "https://gw.test/__music/tracks/rain.mp3");
    t("自动使用兜底保留手动锁/epoch 行为（不视为手动操作）",
      ctx.LS.getItem("nd_rp_bgm_manual_v1::r1::n1") === null &&
      !ctx.sb.__bgmUserEpoch);
    t("自动兜底播放前不请求兜底曲目的 /song",
      ctx.calls.filter(c => c.url.includes("/song?id=cc0")).length === 0);
  }

  /* ================= 2. 当前可播曲目不因 fallback 被抢走 ================= */
  {
    const ctx = makeCtx({
      state: {version: 1, queue: [{id: "101", title: "旧曲", artist: "甲"}], index: 0, mode: "list", volume: 0.7, updatedAt: ""},
      fetch(url){
        if(url.includes("/song?id=101")) return jsonRes({ok: true, playable: true, url: "https://audio.test/old.mp3"});
        if(url.includes("/search?")) return emptySearch();
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: fallbackTracks()});
        return jsonRes({ok: true, items: []});
      }
    });
    ctx.audio.src = "https://audio.test/old.mp3";
    ctx.fireChoice({scope: "r1::n1", title: "不存在的歌", artist: "无人"});
    const done = await waitFor(() => /未找到角色选曲/.test(ctx.ui.autoMsg || ""));
    const st = ctx.B.loadState();
    t("搜索失败时当前可播曲目保留，不拉取/切到兜底",
      done && st.queue.length === 1 && st.queue[0].id === "101" && st.index === 0 &&
      ctx.audio.src === "https://audio.test/old.mp3" &&
      !ctx.calls.some(c => c.url.includes("/fallback")));
  }

  /* ================= 3. 当前曲目不可播时允许切到 CC0 兜底 ================= */
  {
    const ctx = makeCtx({
      state: {version: 1, queue: [{id: "101", title: "旧曲", artist: "甲"}], index: 0, mode: "list", volume: 0.7, updatedAt: ""},
      fetch(url){
        if(url.includes("/song?id=101")) return jsonRes({ok: true, playable: false, url: "", reason: "VIP"});
        if(url.includes("/search?")) return emptySearch();
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: fallbackTracks()});
        return jsonRes({ok: true, items: []});
      }
    });
    ctx.fireChoice({scope: "r1::n1", fallback: true, text: "雨夜 窗边 安静"});
    const ok = await waitFor(() => ctx.audio.src && ctx.B.loadState().queue.some(x => x.license === "CC0"));
    const st = ctx.B.loadState();
    t("氛围兜底发现当前曲目不可播时切到匹配 mood 的 CC0 曲目",
      ok && st.queue.length === 2 && st.queue[st.index].id === "cc0-rain" &&
      st.queue[st.index].license === "CC0" &&
      ctx.audio.src === "https://gw.test/__music/tracks/rain.mp3");
  }

  /* ================= 4. 手动锁优先：锁定 scope 不触发 fallback ================= */
  {
    const ctx = makeCtx({
      fetch(url){
        if(url.includes("/search?")) return emptySearch();
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: fallbackTracks()});
        return jsonRes({ok: true, items: []});
      }
    });
    ctx.A.lock("r1::n1");
    const before = ctx.calls.length;
    ctx.fireChoice({scope: "r1::n1", title: "不存在的歌", artist: "无人"});
    await tick(); await tick();
    t("手动锁 scope 下自动/兜底都不搜索不播放",
      ctx.calls.length === before && ctx.audio.playCalls === 0 &&
      ctx.B.loadState().queue.length === 0);
  }

  /* ================= 5. 自动待播：needsGesture 保留待播并可由迷你条播放 ================= */
  {
    const ctx = makeCtx({
      gesture: true,
      fetch(url){
        if(url.includes("/search?")) return emptySearch();
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: fallbackTracks()});
        return jsonRes({ok: true, items: []});
      }
    });
    ctx.fireChoice({scope: "r1::n1", fallback: true, text: "雨夜"});
    const ok = await waitFor(() => ctx.ui.autoPending && ctx.ui.autoPending.id === "cc0-rain");
    t("自动兜底被自动播放策略拦截时设置 autoPending 与 CC0 提示",
      ok && ctx.ui.autoPending.id === "cc0-rain" &&
      /CC0 兜底/.test(ctx.ui.notice || "") &&
      ctx.B.getPlaybackInfo().needsGesture === true);
    ctx.audio.playResult = null;
    await ctx.test.playAutoPending();
    const st = ctx.B.loadState();
    t("playAutoPending 可继续播放兜底曲目直链并清除待播",
      ctx.ui.autoPending === null && st.queue[st.index].id === "cc0-rain" &&
      ctx.audio.src === "https://gw.test/__music/tracks/rain.mp3" &&
      ctx.B.getPlaybackInfo().playing === true);
  }

  /* ================= 6. 手动搜索无结果/失败时展示 CC0 兜底列表 ================= */
  {
    const ctx = makeCtx({
      searchValue: "找不到的歌",
      fetch(url){
        if(url.includes("/search?")) return emptySearch();
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: fallbackTracks()});
        return jsonRes({ok: true, items: []});
      }
    });
    await ctx.test.doSearch();
    t("手动搜索无结果显示 CC0 兜底列表且不改变当前播放",
      ctx.ui.searchResults.length === 4 && ctx.ui.searchResults[0].license === "CC0" &&
      /CC0 兜底曲目/.test(ctx.ui.searchMsg) && ctx.B.loadState().queue.length === 0 &&
      ctx.audio.playCalls === 0);
    await ctx.test.playSingle(ctx.ui.searchResults[0]);
    const st = ctx.B.loadState();
    t("手动点击兜底结果可播放直链且保留手动锁/epoch",
      st.queue.length === 1 && st.queue[0].id === "cc0-rain" &&
      ctx.audio.src === "https://gw.test/__music/tracks/rain.mp3" &&
      ctx.LS.getItem("nd_rp_bgm_manual_v1::r1::n1") !== null &&
      ctx.sb.__bgmUserEpoch > 0);
  }
  {
    const ctx = makeCtx({
      searchValue: "搜索失败",
      fetch(url){
        if(url.includes("/search?")) return jsonRes({ok: false, error: {code: "UP", message: "上游错误"}});
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: fallbackTracks()});
        return jsonRes({ok: true, items: []});
      }
    });
    await ctx.test.doSearch();
    t("手动搜索失败时回退展示 CC0 列表",
      ctx.ui.searchResults.length === 4 && /CC0 兜底曲目/.test(ctx.ui.searchMsg) &&
      /搜索失败/.test(ctx.getErr()));
  }

  /* ================= 7. 手动点不可播曲：优先同名可播，找不到时用 CC0 ================= */
  {
    const ctx = makeCtx({
      fetch(url){
        if(url.includes("/song?id=1")) return jsonRes({ok: true, playable: false, url: "", reason: "VIP"});
        if(url.includes("/search?")) return emptySearch();
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: fallbackTracks()});
        return jsonRes({ok: true, items: []});
      }
    });
    await ctx.test.playSingle({id: "1", title: "雨天", artist: "某人"});
    const st = ctx.B.loadState();
    t("手动点不可播且搜索探测无结果时切到匹配 mood 的 CC0 兜底",
      st.queue.some(x => x.id === "cc0-rain" && x.license === "CC0") &&
      st.queue[st.index].id === "cc0-rain" &&
      ctx.audio.src === "https://gw.test/__music/tracks/rain.mp3" &&
      /CC0 兜底/.test(ctx.ui.notice || ""));
    t("手动兜底仍走 userTouch（epoch 递增且手动锁生效）",
      ctx.sb.__bgmUserEpoch === 1 &&
      ctx.LS.getItem("nd_rp_bgm_manual_v1::r1::n1") !== null);
  }

  /* ================= 8. 无 fallback 时不破坏旧行为 ================= */
  {
    const ctx = makeCtx({
      searchValue: "没有结果",
      fetch(url){
        if(url.includes("/search?")) return emptySearch();
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: []});
        return jsonRes({ok: true, items: []});
      }
    });
    await ctx.test.doSearch();
    t("无兜底时手动搜索空结果保持旧文案",
      ctx.ui.searchResults.length === 0 && ctx.ui.searchMsg === "没有找到结果" &&
      !/CC0/.test(ctx.ui.searchMsg));
    const ctx2 = makeCtx({
      searchValue: "坏网络",
      fetch(url){
        if(url.includes("/search?")) return jsonRes({ok: false, error: {code: "UP", message: "上游错误"}});
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: []});
        return jsonRes({ok: true, items: []});
      }
    });
    await ctx2.test.doSearch();
    t("无兜底时手动搜索失败保持旧文案与错误提示",
      ctx2.ui.searchResults.length === 0 && ctx2.ui.searchMsg === "搜索失败" &&
      /^搜索失败：/.test(ctx2.getErr()) && !/CC0/.test(ctx2.getErr()));
  }
  {
    const ctx = makeCtx({
      fetch(url){
        if(url.includes("/search?")) return emptySearch();
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: []});
        return jsonRes({ok: true, items: []});
      }
    });
    ctx.fireChoice({scope: "r1::n1", title: "不存在的歌", artist: "无人"});
    const done = await waitFor(() => /未找到角色选曲/.test(ctx.ui.autoMsg || ""));
    t("无兜底时自动搜索无结果保持旧提示且不改队列",
      done && ctx.B.loadState().queue.length === 0 && ctx.audio.playCalls === 0 &&
      /未找到角色选曲：不存在的歌/.test(ctx.ui.autoMsg));
    const ctx2 = makeCtx({
      fetch(url){
        if(url.includes("/song?id=1")) return jsonRes({ok: true, playable: false, url: "", reason: "VIP"});
        if(url.includes("/search?")) return emptySearch();
        if(url.includes("/fallback")) return jsonRes({ok: true, tracks: []});
        return jsonRes({ok: true, items: []});
      }
    });
    await ctx2.test.playSingle({id: "1", title: "雨天", artist: "某人"});
    const st2 = ctx2.B.loadState();
    t("无兜底时手动不可播曲不新增队列且不误播",
      st2.queue.length === 1 && st2.queue[0].id === "1" &&
      !st2.queue.some(x => x.license === "CC0") && ctx2.audio.playCalls === 0);
  }

  /* ================= 9. 静态安全与接线 ================= */
  t("app_bgm 调用 fetchFallback/fallbackForMood 并显示 CC0 标识",
    /fetchFallback/.test(appSrc) && /fallbackForMood/.test(appSrc) &&
    /CC0 兜底/.test(appSrc) && /isCc0Track\(/.test(appSrc));
  t("app_bgm 无新增内联 onclick/模板插值/动态 script",
    !/onclick\s*=/i.test(appSrc) && !appSrc.includes("${") &&
    !/createElement\s*\(\s*["']script["']\s*\)/.test(appSrc) &&
    !/\beval\s*\(/.test(appSrc) && !/new\s+Function\b/.test(appSrc));
  t("app_bgm 仍保留手动锁/待播/TTS epoch 接线",
    /function userTouch\(\)/.test(appSrc) && /__bgmUserEpoch/.test(appSrc) &&
    /function setAutoPending\(/.test(appSrc) && /A\.shouldSwitch\(prev, track/.test(appSrc));

  console.log(`bgm_cc0_app: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("bgm_cc0_app crashed:", e && e.stack || e);
  process.exit(1);
});
