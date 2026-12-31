/* RP_BGM MediaSession 适配回归：元数据/播放态/媒体键注册/无环境降级/旧状态机结果不变。 */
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
  t(name, ok, ok ? "" : `a=${JSON.stringify(a)} b=${JSON.stringify(b)}`);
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
function track(id, extra){
  return Object.assign({id: id, title: "曲" + id, artist: "手" + id, album: "辑", cover: "https://c/" + id + ".jpg", duration: 100}, extra || {});
}
function mockAudio(){
  return {
    src: "", volume: 1, currentTime: 0, duration: 0, preload: "", paused: true,
    playCalls: 0, pauseCalls: 0, playResult: null, error: null,
    onended: null, onerror: null, ontimeupdate: null,
    play(){
      this.playCalls++;
      this.paused = false;
      if(this.playResult === "throw") { const e = new Error("blocked"); e.name = "NotAllowedError"; throw e; }
      if(this.playResult) return this.playResult;
      return Promise.resolve();
    },
    pause(){ this.pauseCalls++; this.paused = true; }
  };
}
function fakeMediaSession(){
  const handlers = {};
  return {
    metadata: undefined,
    playbackState: undefined,
    handlers,
    setActionHandler(action, fn){ handlers[action] = fn; },
    trigger(action, arg){ return handlers[action] && handlers[action](arg); }
  };
}
function baseCfg(ls){
  ls.setItem(S.CFG_KEY, JSON.stringify({base: "https://gw.test/__music", token: "tok123"}));
}
function resetEnv(ls, fetchFn, ms){
  S._resetAudio();
  S._resetEnv();
  S._setStorage(ls);
  if(fetchFn) S._setFetch(fetchFn);
  if(ms !== undefined) S._setNavigator({mediaSession: ms});
}

(async () => {
  /* ================= 1. 纯函数 buildMediaMetadata ================= */
  eq("buildMediaMetadata 完整曲目", S.buildMediaMetadata(track("1")), {
    title: "曲1",
    artist: "手1",
    artwork: [{src: "https://c/1.jpg"}]
  });
  eq("buildMediaMetadata 数组歌手拼接并 trim", S.buildMediaMetadata({
    id: "a", title: " 标题 ", artist: ["甲", " 乙 "], cover: " https://c/a.jpg "
  }), {
    title: "标题",
    artist: "甲 / 乙",
    artwork: [{src: "https://c/a.jpg"}]
  });
  eq("buildMediaMetadata 无封面不编造 artwork", S.buildMediaMetadata({
    id: "b", title: "无封面", artist: "歌手", cover: ""
  }), {title: "无封面", artist: "歌手"});
  t("buildMediaMetadata 无封面时不含 artwork 键", !Object.prototype.hasOwnProperty.call(
    S.buildMediaMetadata({id: "b", title: "无封面", artist: "歌手"}), "artwork"
  ));
  eq("buildMediaMetadata 轻量对象（无 id）可取标题/歌手/封面", S.buildMediaMetadata({
    title: "轻量", artist: "某歌手", coverUrl: "https://c/l.jpg"
  }), {
    title: "轻量",
    artist: "某歌手",
    artwork: [{src: "https://c/l.jpg"}]
  });
  eq("buildMediaMetadata 非白名单封面协议不写入 artwork", S.buildMediaMetadata({
    id: "x", title: "危险", artist: "歌手", cover: "javascript:alert(1)"
  }), {title: "危险", artist: "歌手"});
  t("buildMediaMetadata null/数组返回 null", S.buildMediaMetadata(null) === null && S.buildMediaMetadata([]) === null);

  /* ================= 2. 设置 metadata（fake navigator.mediaSession） ================= */
  const ls0 = mockLS();
  baseCfg(ls0);
  const ms1 = fakeMediaSession();
  resetEnv(ls0, null, ms1);
  const okMeta1 = S.setMediaSessionMetadata(track("2", {title: " 夜曲 ", artist: "周某", cover: "https://c/2.jpg"}));
  t("setMediaSessionMetadata 成功返回 true", okMeta1 === true);
  eq("metadata title/artist/artwork 来自当前曲目", ms1.metadata, {
    title: "夜曲",
    artist: "周某",
    artwork: [{src: "https://c/2.jpg"}]
  });
  S.setMediaSessionMetadata(track("3", {title: "无图", artist: "某人", cover: ""}));
  eq("当前曲目无封面时 metadata 不含 artwork", ms1.metadata, {title: "无图", artist: "某人"});
  S.setMediaSessionMetadata(null);
  t("setMediaSessionMetadata(null) 清空 metadata", ms1.metadata === null);

  /* MediaMetadata 构造器存在时优先使用 */
  const oldMMDesc = Object.getOwnPropertyDescriptor(globalThis, "MediaMetadata");
  let constructed = [];
  try{
    globalThis.MediaMetadata = function FakeMM(data){ this.data = data; constructed.push(this); };
    S.setMediaSessionMetadata(track("4", {title: "构造", artist: "歌手", cover: "https://c/4.jpg"}));
    t("存在 MediaMetadata 构造器时使用 new MediaMetadata(data)",
      constructed.length === 1 && constructed[0].data.title === "构造" && ms1.metadata === constructed[0]);
  }finally{
    if(oldMMDesc) Object.defineProperty(globalThis, "MediaMetadata", oldMMDesc);
    else { try{ delete globalThis.MediaMetadata; }catch(e){ globalThis.MediaMetadata = undefined; } }
  }

  /* 通过真实 global navigator 读取 mediaSession（不注入 _setNavigator） */
  const oldNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const realNavMs = fakeMediaSession();
  try{
    S._resetEnv();
    Object.defineProperty(globalThis, "navigator", {
      value: {mediaSession: realNavMs}, configurable: true, writable: true
    });
    S.setMediaSessionMetadata(track("5", {title: "全局", artist: "导航"}));
    S.setMediaSessionPlaybackState("playing");
    t("未注入时从 globalThis.navigator.mediaSession 读取并写入元数据/播放态",
      realNavMs.metadata && realNavMs.metadata.title === "全局" &&
      realNavMs.metadata.artist === "导航" && realNavMs.playbackState === "playing");
  }finally{
    if(oldNavDesc) Object.defineProperty(globalThis, "navigator", oldNavDesc);
    else { try{ delete globalThis.navigator; }catch(e){} }
    S._resetEnv();
  }

  /* ================= 3. 播放态同步 ================= */
  const ms2 = fakeMediaSession();
  resetEnv(ls0, null, ms2);
  t("播放态 playing 写入", S.setMediaSessionPlaybackState("playing") === true && ms2.playbackState === "playing");
  S.setMediaSessionPlaybackState("paused");
  t("播放态 paused 写入", ms2.playbackState === "paused");
  S.setMediaSessionPlaybackState("none");
  t("播放态 none 写入", ms2.playbackState === "none");
  S.setMediaSessionPlaybackState("bogus");
  t("非法播放态回落 none", ms2.playbackState === "none");
  S.setMediaSessionPlaybackState(" PLAYING ");
  t("播放态大小写/空白规范化", ms2.playbackState === "playing");
  t("syncMediaSession 同时同步元数据与播放态",
    S.syncMediaSession(track("6", {title: "同步", artist: "歌手"}), "paused") === true &&
    ms2.metadata.title === "同步" && ms2.playbackState === "paused");
  t("syncMediaSession 仅同步元数据不改播放态",
    S.syncMediaSession(track("7", {title: "仅元数据", artist: "歌手"})) === true &&
    ms2.metadata.title === "仅元数据" && ms2.playbackState === "paused");

  /* ================= 4. action handler 注册 ================= */
  const ms3 = fakeMediaSession();
  resetEnv(ls0, null, ms3);
  const called = [];
  const handlers = {
    play: function(){ called.push("play"); return Promise.resolve({ok: true}); },
    pause: function(){ called.push("pause"); },
    nexttrack: function(){ called.push("nexttrack"); },
    previoustrack: function(){ called.push("previoustrack"); }
  };
  t("bindMediaSessionActions 注册四个 action", S.bindMediaSessionActions(handlers) === true);
  t("四个 action 都调用 setActionHandler",
    ["play", "pause", "nexttrack", "previoustrack"].every(k => typeof ms3.handlers[k] === "function"));
  ms3.trigger("play");
  ms3.trigger("pause");
  ms3.trigger("nexttrack");
  ms3.trigger("previoustrack");
  eq("action handler 调用到传入函数", called, ["play", "pause", "nexttrack", "previoustrack"]);

  /* 缺失/非函数 handler 跳过，不编造行为 */
  const ms4 = fakeMediaSession();
  resetEnv(ls0, null, ms4);
  S.bindMediaSessionActions({play: function(){}, pause: null, nexttrack: "x"});
  t("只传入可用 handler 时仅注册该 action",
    typeof ms4.handlers.play === "function" &&
    !Object.prototype.hasOwnProperty.call(ms4.handlers, "pause") &&
    !Object.prototype.hasOwnProperty.call(ms4.handlers, "nexttrack") &&
    !Object.prototype.hasOwnProperty.call(ms4.handlers, "previoustrack"));
  const ms5 = fakeMediaSession();
  resetEnv(ls0, null, ms5);
  S.bindMediaSessionActions({});
  t("handlers 为空对象时不注册任何 action", Object.keys(ms5.handlers).length === 0);

  /* 个别 action 抛错不影响其他 action */
  const ms6 = fakeMediaSession();
  resetEnv(ls0, null, ms6);
  ms6.setActionHandler = function(action, fn){
    if(action === "play") throw new Error("unsupported");
    this.handlers[action] = fn;
  };
  t("个别 action 注册抛错时跳过并继续其余 action",
    S.bindMediaSessionActions(handlers) === true &&
    !Object.prototype.hasOwnProperty.call(ms6.handlers, "play") &&
    typeof ms6.handlers.pause === "function" &&
    typeof ms6.handlers.nexttrack === "function" &&
    typeof ms6.handlers.previoustrack === "function");

  /* 默认映射到现有播放器函数（resume/pause/next/prev） */
  const ms7 = fakeMediaSession();
  resetEnv(ls0, null, ms7);
  t("不传 handlers 时默认注册现有播放器四操作",
    S.bindMediaSessionActions() === true &&
    ["play", "pause", "nexttrack", "previoustrack"].every(k => typeof ms7.handlers[k] === "function"));

  /* handler 同步抛错/Promise reject 不外泄 */
  const ms8 = fakeMediaSession();
  resetEnv(ls0, null, ms8);
  S.bindMediaSessionActions({
    play: function(){ throw new Error("boom"); },
    pause: function(){ return Promise.reject(new Error("reject")); }
  });
  let directThrew = false;
  try{ ms8.trigger("play"); }catch(e){ directThrew = true; }
  t("action handler 同步抛错被吞掉", !directThrew);
  let unhandled = false;
  const onUnhandled = function(){ unhandled = true; };
  process.once("unhandledRejection", onUnhandled);
  ms8.trigger("pause");
  await new Promise(r => setTimeout(r, 10));
  process.removeListener("unhandledRejection", onUnhandled);
  t("action handler 返回 rejected Promise 不产生未处理拒绝", !unhandled);

  /* 无 setActionHandler 的 mediaSession 静默跳过 */
  const msNoFn = {metadata: null, playbackState: "none"};
  resetEnv(ls0, null, msNoFn);
  let bindThrew = false, bindRes;
  try{ bindRes = S.bindMediaSessionActions(handlers); }catch(e){ bindThrew = true; }
  t("mediaSession 无 setActionHandler 时返回 false 且不抛错", bindThrew === false && bindRes === false);

  /* ================= 5. 无 navigator.mediaSession 静默降级 ================= */
  const noMsCases = [
    ["_setNavigator(null)", () => { S._resetEnv(); S._setNavigator(null); }],
    ["navigator 无 mediaSession", () => { S._resetEnv(); S._setNavigator({}); }],
    ["_setMediaSession(null)", () => { S._resetEnv(); S._setMediaSession(null); }]
  ];
  noMsCases.forEach(([label, setup]) => {
    setup();
    let threw = false;
    let results = [];
    try{
      results.push(S.setMediaSessionMetadata(track("1")));
      results.push(S.setMediaSessionPlaybackState("playing"));
      results.push(S.syncMediaSession(track("1"), "paused"));
      results.push(S.bindMediaSessionActions(handlers));
    }catch(e){ threw = true; }
    t("无 mediaSession（" + label + "）全部 no-op 不抛错", !threw && results.every(x => x === false));
  });

  /* ================= 6. 播放器状态机集成且旧结果不变 ================= */
  const lsP = mockLS();
  baseCfg(lsP);
  lsP.setItem(S.STATE_KEY, JSON.stringify({
    version: 1, queue: [track("1"), track("2")], index: -1, mode: "list", volume: 0.5, updatedAt: ""
  }));
  const audioP = mockAudio();
  const pFetch = mockFetch((url) => {
    const m = url.match(/[?&]id=([^&]+)/);
    const id = m ? decodeURIComponent(m[1]) : "";
    return jsonRes({ok: true, playable: true, url: "https://audio.test/" + id + ".mp3"});
  });
  const msP = fakeMediaSession();
  resetEnv(lsP, pFetch.fetch, msP);
  S._setAudio(audioP);
  const playRes = await S.playAt(0);
  t("有 mediaSession 时 playAt 旧结果不变",
    playRes.ok === true && playRes.index === 0 && playRes.playing === true &&
    audioP.src === "https://audio.test/1.mp3" && S.loadState().index === 0 && S.loadState().volume === 0.5);
  t("playAt 后 metadata 指向当前曲目且 playbackState=playing",
    msP.metadata && msP.metadata.title === "曲1" && msP.metadata.artist === "手1" &&
    msP.metadata.artwork && msP.metadata.artwork[0].src === "https://c/1.jpg" &&
    msP.playbackState === "playing");
  const pauseRes = S.pause();
  t("pause 旧结果不变（playing=false 且暂停 audio）", pauseRes.playing === false && audioP.paused === true);
  t("pause 后 playbackState=paused", msP.playbackState === "paused");
  const resumeRes = await S.resume();
  t("resume 旧结果不变且 playbackState 回 playing",
    resumeRes.ok === true && resumeRes.playing === true && msP.playbackState === "playing");
  const nextRes = await S.next();
  t("next 切歌旧结果不变（index=1）", nextRes.ok === true && nextRes.index === 1 && audioP.src === "https://audio.test/2.mp3");
  t("next 切歌后 metadata 跟随当前曲目", msP.metadata.title === "曲2" && msP.metadata.artist === "手2");
  const stopRes = S.stop();
  t("stop 旧结果不变（playing=false/currentTime=0）", stopRes.playing === false && audioP.currentTime === 0 && audioP.pauseCalls >= 1);
  t("stop 后 playbackState=none", msP.playbackState === "none");

  /* 无 mediaSession 时同一套操作结果保持一致 */
  const lsN = mockLS();
  baseCfg(lsN);
  lsN.setItem(S.STATE_KEY, JSON.stringify({
    version: 1, queue: [track("1"), track("2")], index: -1, mode: "list", volume: 0.5, updatedAt: ""
  }));
  const audioN = mockAudio();
  resetEnv(lsN, pFetch.fetch);
  S._setNavigator(null);
  S._setAudio(audioN);
  const playResN = await S.playAt(0);
  const pauseResN = S.pause();
  const stopResN = S.stop();
  t("无 mediaSession 时播放器旧结果一致",
    playResN.ok === true && playResN.index === 0 && playResN.playing === true &&
    pauseResN.playing === false && stopResN.playing === false &&
    audioN.src === "https://audio.test/1.mp3");

  /* needsGesture（NotAllowedError）同样同步 paused 且返回不变 */
  const lsG = mockLS();
  baseCfg(lsG);
  lsG.setItem(S.STATE_KEY, JSON.stringify({
    version: 1, queue: [track("1")], index: -1, mode: "list", volume: 0.5, updatedAt: ""
  }));
  const audioG = mockAudio();
  audioG.playResult = "throw";
  const msG = fakeMediaSession();
  resetEnv(lsG, pFetch.fetch, msG);
  S._setAudio(audioG);
  const gRes = await S.playAt(0);
  t("自动播放被拦时旧结果 needsGesture/playing 不变",
    gRes.needsGesture === true && gRes.playing === false);
  t("自动播放被拦时 metadata 已设置且 playbackState=paused",
    msG.metadata && msG.metadata.title === "曲1" && msG.playbackState === "paused");

  /* ================= 7. app_bgm.js 接线静态 ================= */
  const appBgm = fs.readFileSync(path.join(__dirname, "..", "www", "js", "app_bgm.js"), "utf8");
  const bgmSrc = fs.readFileSync(path.join(__dirname, "..", "www", "rp", "bgm.js"), "utf8");
  t("rp/bgm.js 通过 navigator.mediaSession 适配并导出新接口",
    /nav && nav\.mediaSession/.test(bgmSrc) &&
    /setActionHandler/.test(bgmSrc) &&
    ["buildMediaMetadata", "setMediaSessionMetadata", "setMediaSessionPlaybackState", "bindMediaSessionActions", "syncMediaSession"].every(k => new RegExp("\\b" + k + "\\s*:").test(bgmSrc)));
  t("rp/bgm.js 不直接访问远程资源/eval",
    !/\beval\s*\(/.test(bgmSrc) && !/new\s+Function\b/.test(bgmSrc) && !/<script\b/i.test(bgmSrc));
  t("app_bgm 在播放/切歌/停止入口调用 MediaSession 同步",
    /function syncMediaSessionNow\(/.test(appBgm) &&
    /B\.setMediaSessionMetadata\(tr\)/.test(appBgm) &&
    /B\.setMediaSessionPlaybackState\(state\)/.test(appBgm) &&
    /applyPlayResult\(res,\s*stopped\)/.test(appBgm) &&
    /applyPlayResult\(info0,\s*true\)/.test(appBgm) &&
    /syncMediaSessionNow\(false,\s*playRes\)/.test(appBgm));
  t("app_bgm 注册 play/pause/nexttrack/previoustrack 并映射到现有播放器函数",
    /function setupMediaSessionActions\(/.test(appBgm) &&
    /bindMediaSessionActions\(handlers\)/.test(appBgm) &&
    /handlers\.play\s*=/.test(appBgm) && /B\.resume\(\)/.test(appBgm) &&
    /handlers\.pause\s*=/.test(appBgm) && /B\.pause\(\)/.test(appBgm) &&
    /handlers\.nexttrack\s*=/.test(appBgm) && /B\.next\(\)/.test(appBgm) &&
    /handlers\.previoustrack\s*=/.test(appBgm) && /B\.prev\(\)/.test(appBgm));
  t("app_bgm 对缺失的播放器操作不硬绑 handler",
    /typeof B\.resume === "function"/.test(appBgm) &&
    /typeof B\.pause === "function"/.test(appBgm) &&
    /typeof B\.next === "function"/.test(appBgm) &&
    /typeof B\.prev === "function"/.test(appBgm));
  t("app_bgm 不新增内联 onclick/alert/动态 script",
    !/onclick\s*=/i.test(appBgm) && !/\balert\s*\(/.test(appBgm) &&
    !/createElement\s*\(\s*["']script["']\s*\)/.test(appBgm) &&
    !/\beval\s*\(/.test(appBgm) && !/new\s+Function\b/.test(appBgm));

  /* 清理全局覆盖，避免影响同进程后续用例 */
  S._resetAudio();
  S._resetEnv();
  S.setVolume && 0;

  console.log(`bgm_media_session: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("bgm_media_session crashed:", e && e.stack || e);
  process.exit(1);
});
