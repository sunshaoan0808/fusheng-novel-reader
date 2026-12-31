/* RP_BGM CC0 兜底 API 与直链播放回归：fetchFallback / fallbackForMood / 播放器直链。 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const S = require(path.join(__dirname, "..", "www", "rp", "bgm.js"));

let pass = 0, fail = 0;
function t(name, cond, extra){
  try{ assert.ok(cond, extra || ""); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
function eq(name, a, b){
  let ok = false;
  try{ assert.deepStrictEqual(a, b); ok = true; }catch(e){}
  t(name, ok, ok ? "" : "a=" + JSON.stringify(a) + " b=" + JSON.stringify(b));
}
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
function mockFetch(handler){
  const calls = [];
  const fetch = function(url, init){
    calls.push({url, init: init || {}});
    try{ return Promise.resolve(handler(url, init || {}, calls)); }
    catch(e){ return Promise.reject(e); }
  };
  return {fetch, calls};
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
function baseCfg(ls, extra){
  ls.setItem(S.CFG_KEY, JSON.stringify(Object.assign({base: "https://gw.test/__music", token: "tok123"}, extra || {})));
}
function resetEnv(ls, fetchFn){
  S._resetAudio();
  S._resetEnv();
  S._setStorage(ls);
  if(fetchFn) S._setFetch(fetchFn);
}
const sampleTracks = () => ([
  {id: "rain", title: " 雨夜 ", artist: " CC0 曲库 ", mood: "雨夜", url: "/__music/tracks/rain.mp3", license: "CC0"},
  {id: "gu", title: "古风", artist: "CC0", mood: "古风", url: "tracks/gu.ogg", license: "CC0"},
  {id: "warm", title: "温馨", artist: "CC0", mood: "温馨", url: "https://cdn.test/warm.wav", license: "CC0"},
  {id: "susp", title: "悬疑", artist: "CC0", mood: "悬疑", url: "/__music/tracks/susp.ogg"}
]);

(async () => {
  const ls = mockLS();
  baseCfg(ls);
  let handler = null;
  const mf = mockFetch((url, init) => handler(url, init));
  resetEnv(ls, mf.fetch);

  /* ================= 1. fetchFallback 解析/过滤 ================= */
  handler = (url) => {
    if(url.includes("/fallback")) return jsonRes({
      ok: true,
      tracks: [
        ...sampleTracks(),
        {id: "js", title: "坏协议", url: "javascript:alert(1)"},
        {id: "proto", title: "协议相对", url: "//evil.test/x.mp3"},
        {id: "up", title: "带凭据", url: "https://user:pass@evil.test/x.mp3"},
        {id: "rel", title: "相对穿越", url: "../secret.mp3"},
        {id: "noTitle", url: "/__music/tracks/x.mp3"},
        {id: "noUrl", title: "无地址"},
        {id: "vip", title: "非 CC0", url: "/__music/tracks/vip.mp3", license: "VIP"},
        {id: "rain", title: "重复 id", url: "/__music/tracks/dup.mp3"},
        {title: "缺 id", url: "/__music/tracks/noid.mp3"},
        null, "bad", []
      ]
    });
    return jsonRes({ok: true, tracks: []});
  };
  const fb = await S.fetchFallback();
  t("fetchFallback 返回数组且带 .items 别名", Array.isArray(fb) && fb.items === fb);
  t("fetchFallback 只保留有效条目且过滤非法 URL/字段/重复 id", fb.length === 4, "len=" + fb.length);
  eq("fetchFallback 归一化字段并补全绝对 URL", fb[0], {
    id: "rain", title: "雨夜", artist: "CC0 曲库", mood: "雨夜",
    url: "https://gw.test/__music/tracks/rain.mp3", license: "CC0"
  });
  t("fetchFallback 相对路径按 base 补全", fb[1].url === "https://gw.test/__music/tracks/gu.ogg" &&
    fb[2].url === "https://cdn.test/warm.wav" && fb[3].license === "CC0");
  const fbCall = mf.calls[mf.calls.length - 1];
  t("fetchFallback 经现有 api 基地址与 token", fbCall.url === "https://gw.test/__music/fallback" &&
    fbCall.init.headers["X-FS-Music-Token"] === "tok123");

  handler = () => jsonRes(sampleTracks());
  const fbArr = await S.fetchFallback();
  t("fetchFallback 兼容直接数组响应", fbArr.length === 4 && fbArr[0].id === "rain");
  handler = () => jsonRes({ok: true, items: sampleTracks()});
  t("fetchFallback 兼容 items 字段", (await S.fetchFallback()).length === 4);

  handler = () => jsonRes({ok: true, tracks: "bad"});
  eq("fetchFallback 坏 tracks 字段安全返回空数组", await S.fetchFallback(), []);
  handler = () => jsonRes({ok: true});
  eq("fetchFallback 缺少曲目字段返回空数组", await S.fetchFallback(), []);
  handler = () => jsonRes({ok: true, tracks: []});
  eq("fetchFallback 空列表返回空数组", await S.fetchFallback(), []);
  handler = () => jsonRes({ok: false, error: {code: "E", message: "bad"}});
  eq("fetchFallback ok:false 安全返回空数组", await S.fetchFallback(), []);
  handler = () => { throw new Error("network down"); };
  eq("fetchFallback 网络失败安全返回空数组", await S.fetchFallback(), []);
  handler = () => jsonRes({ok: true, tracks: null}, 500, false);
  eq("fetchFallback HTTP 失败安全返回空数组", await S.fetchFallback(), []);

  /* ================= 2. fallbackForMood ================= */
  handler = (url) => {
    if(url.includes("/fallback")) return jsonRes({ok: true, tracks: sampleTracks()});
    return jsonRes({ok: true, tracks: []});
  };
  t("fallbackForMood 按雨夜分类优先匹配",
    (await S.fallbackForMood("雨夜窗边")).id === "rain" &&
    (await S.fallbackForMood("rainy night")).id === "rain");
  t("fallbackForMood 按古风/悬疑/温馨分类匹配",
    (await S.fallbackForMood("古风 江湖")).id === "gu" &&
    (await S.fallbackForMood("紧张 危险")).id === "susp" &&
    (await S.fallbackForMood("温馨 治愈")).id === "warm");
  t("fallbackForMood 缺失/未知 mood 回落默认第一个",
    (await S.fallbackForMood("不存在的分类")).id === "rain" &&
    (await S.fallbackForMood("")).id === "rain" &&
    (await S.fallbackForMood(null)).id === "rain");
  const beforeCalls = mf.calls.length;
  const direct = await S.fallbackForMood("雨夜", {tracks: [
    {id: "gu", title: "古风", mood: "古风", url: "/__music/tracks/gu.ogg"},
    {id: "rain", title: "雨夜", mood: "雨夜", url: "/__music/tracks/rain.mp3"}
  ]});
  t("fallbackForMood 可传 tracks 且不请求网络", direct && direct.id === "rain" &&
    direct.url === "https://gw.test/__music/tracks/rain.mp3" && mf.calls.length === beforeCalls);
  eq("fallbackForMood 空列表返回 null", await S.fallbackForMood("雨夜", {tracks: []}), null);
  handler = () => jsonRes({ok: true, tracks: []});
  eq("fallbackForMood 接口无曲目返回 null", await S.fallbackForMood("雨夜"), null);
  handler = () => { throw new Error("down"); };
  eq("fallbackForMood 网络失败返回 null", await S.fallbackForMood("雨夜"), null);
  eq("fallbackForMood 仅有非法条目时返回 null", await S.fallbackForMood("雨夜", {tracks: [
    {id: "bad", title: "坏", url: "javascript:alert(1)"}
  ]}), null);

  /* ================= 3. 播放器直链（不调用 /song） ================= */
  const pls = mockLS();
  baseCfg(pls);
  const audio = mockAudio();
  const pFetch = mockFetch((url) => {
    if(url.includes("/fallback")) return jsonRes({ok: true, tracks: sampleTracks()});
    if(url.includes("/song?")) return jsonRes({ok: true, playable: false, url: "", reason: "不应调用 /song"});
    return jsonRes({ok: true, items: []});
  });
  resetEnv(pls, pFetch.fetch);
  S._setAudio(audio);
  const list = await S.fetchFallback();
  pls.setItem(S.STATE_KEY, JSON.stringify({version: 1, queue: [list[0]], index: -1, mode: "list", volume: 0.5, updatedAt: ""}));
  const norm = S.loadState();
  t("状态规范化保留兜底曲目 url/license/mood",
    norm.queue[0].url === list[0].url && norm.queue[0].license === "CC0" && norm.queue[0].mood === "雨夜");
  t("currentTrack 返回兜底曲目 url/license/mood",
    (() => {
      const st = S.setIndex(norm, 0);
      S.saveState(st);
      const cur = S.currentTrack(S.loadState());
      return cur && cur.url === list[0].url && cur.license === "CC0" && cur.mood === "雨夜";
    })());
  const rDirect = await S.playAt(0);
  t("playAt 兜底曲目直接播放直链且不请求 /song",
    rDirect.ok === true && audio.src === list[0].url &&
    pFetch.calls.filter(c => c.url.includes("/song?")).length === 0);
  const errRetry = await audio.onerror();
  t("onerror 兜底直链重试一次仍不请求 /song",
    errRetry && errRetry.retried === true && audio.src === list[0].url &&
    pFetch.calls.filter(c => c.url.includes("/song?")).length === 0);

  const navAudio = mockAudio();
  resetEnv(pls, pFetch.fetch);
  S._setAudio(navAudio);
  const beforeSong = pFetch.calls.filter(c => c.url.includes("/song?")).length;
  const rQueue = await S.playQueue(list, 1);
  t("playQueue 可播放兜底列表并从指定曲目开始",
    rQueue.ok === true && rQueue.index === 1 && navAudio.src === list[1].url &&
    S.loadState().queue.length === 4 && S.loadState().queue[1].license === "CC0");
  t("playQueue 兜底曲目全程不请求 /song",
    pFetch.calls.filter(c => c.url.includes("/song?")).length === beforeSong);

  /* ================= 4. 无兜底时旧播放路径不变 ================= */
  const oldLs = mockLS();
  baseCfg(oldLs);
  const oldAudio = mockAudio();
  const oldFetch = mockFetch((url) => {
    if(url.includes("/fallback")) return jsonRes({ok: true, tracks: []});
    if(url.includes("/song?")) return jsonRes({ok: true, playable: true, url: "https://audio.test/old.mp3"});
    return jsonRes({ok: true, items: []});
  });
  resetEnv(oldLs, oldFetch.fetch);
  S._setAudio(oldAudio);
  oldLs.setItem(S.STATE_KEY, JSON.stringify({
    version: 1, queue: [{id: "101", title: "旧曲", artist: "歌手"}],
    index: -1, mode: "list", volume: 0.7, updatedAt: ""
  }));
  const noFb = await S.fetchFallback();
  const rOld = await S.playAt(0);
  t("无兜底曲目时旧曲仍走 /song 播放",
    noFb.length === 0 && rOld.ok === true && oldAudio.src === "https://audio.test/old.mp3" &&
    oldFetch.calls.filter(c => c.url.includes("/song?id=101")).length === 1);

  const src = fs.readFileSync(path.join(__dirname, "..", "www", "rp", "bgm.js"), "utf8");
  t("bgm.js 导出 fetchFallback/fallbackForMood 且无远程脚本/eval",
    /\bfetchFallback\s*:/.test(src) && /\bfallbackForMood\s*:/.test(src) &&
    !/\beval\s*\(/.test(src) && !/new\s+Function\b/.test(src) && !/createElement\s*\(\s*["']script["']\s*\)/.test(src));

  console.log(`bgm_cc0: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("bgm_cc0 crashed:", e && e.stack || e);
  process.exit(1);
});
