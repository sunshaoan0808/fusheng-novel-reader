/* RP_BGM 纯状态 / 网络接口 / 播放器 mock 回归（Node，无 DOM）。 */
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
function baseCfg(ls, extra){
  ls.setItem(S.CFG_KEY, JSON.stringify(Object.assign({base: "https://gw.test/__music", token: "tok123"}, extra || {})));
}
function resetPlayerEnv(ls, fetchFn){
  S._resetAudio();
  S._resetEnv();
  S._setStorage(ls);
  if(fetchFn) S._setFetch(fetchFn);
}

(async () => {
  /* ================= 1. 配置 ================= */
  const lsEmpty = mockLS();
  resetPlayerEnv(lsEmpty);
  eq("默认 cfg base/token", S.loadCfg(), {base: S.DEFAULT_BASE, token: ""});
  t("默认 base 指向音乐网关", S.DEFAULT_BASE === "https://fusheng.claw.ssan.me/__music");
  const saved = S.saveCfg({base: "https://example.test/music///", token: "  secret-tok  "});
  eq("saveCfg 规范化并去掉末尾斜杠", saved, {base: "https://example.test/music", token: "secret-tok"});
  eq("loadCfg 读回已保存配置", S.loadCfg(), saved);
  lsEmpty.setItem(S.CFG_KEY, "{broken json");
  eq("损坏 cfg JSON 回落默认", S.loadCfg(), {base: S.DEFAULT_BASE, token: ""});
  lsEmpty.setItem(S.CFG_KEY, JSON.stringify([1, 2, 3]));
  eq("数组 cfg 回落默认", S.loadCfg(), {base: S.DEFAULT_BASE, token: ""});
  lsEmpty.setItem(S.CFG_KEY, JSON.stringify({base: "   ", token: 123}));
  eq("空白 base 回落默认、token 转字符串", S.loadCfg(), {base: S.DEFAULT_BASE, token: "123"});
  const lsThrow = {getItem(){ throw new Error("boom"); }, setItem(){ throw new Error("boom"); }, removeItem(){ throw new Error("boom"); }};
  S._setStorage(lsThrow);
  eq("storage 异常时 loadCfg 不抛错", S.loadCfg(), {base: S.DEFAULT_BASE, token: ""});
  let saveThrew = false;
  try{ S.saveCfg({base: "https://x", token: "y"}); }catch(e){ saveThrew = true; }
  t("storage 异常时 saveCfg 不抛错", !saveThrew);

  /* ================= 2. loadState 容错 ================= */
  const ls = mockLS();
  resetPlayerEnv(ls);
  eq("无存储时默认空状态", S.loadState(), S.emptyState());
  ls.setItem(S.STATE_KEY, "{not json");
  eq("损坏 state JSON 回落默认", S.loadState(), S.emptyState());
  ls.setItem(S.STATE_KEY, JSON.stringify({version: 1, queue: [null, "x", 3, {id: ""}, {id: "a", title: 1, artist: null, cover: 2, duration: "bad"}, {id: "a", title: "dup"}], index: 99, mode: "bad", volume: 5, updatedAt: 123}));
  const dirty = S.loadState();
  t("脏队列过滤非对象/空 id 并去重", dirty.queue.length === 1 && dirty.queue[0].id === "a");
  eq("脏字段规范化", dirty.queue[0], {id: "a", title: "1", artist: "", album: "", cover: "2", duration: 0});
  t("越界 index 归 -1", dirty.index === -1);
  t("非法 mode 归 list", dirty.mode === "list");
  t("volume 超界 clamp 到 1", dirty.volume === 1);
  t("updatedAt 转字符串", dirty.updatedAt === "123");
  ls.setItem(S.STATE_KEY, JSON.stringify({queue: [track("1")], index: 0, mode: "shuffle", volume: -3}));
  const dirty2 = S.loadState();
  t("volume 小于 0 clamp 到 0", dirty2.volume === 0);
  t("合法 mode 保留", dirty2.mode === "shuffle");
  ls.setItem(S.STATE_KEY, JSON.stringify({queue: [track("1")], index: 0, volume: "0.3"}));
  t("字符串 volume 可解析", Math.abs(S.loadState().volume - 0.3) < 1e-9);
  ls.setItem(S.STATE_KEY, JSON.stringify({queue: [track("1")], index: 0}));
  t("缺失 volume 回落 0.7", S.loadState().volume === 0.7);
  const savedState = S.saveState({queue: [track("9")], index: 0, mode: "one", volume: 0.5});
  t("saveState 返回规范化状态", savedState.queue.length === 1 && savedState.mode === "one");
  t("loadState 读回 saveState", S.loadState().queue[0].id === "9");
  S.clearState();
  t("clearState 清除存储", ls.getItem(S.STATE_KEY) === null && S.loadState().queue.length === 0);

  /* ================= 3. addTrack / addTracks ================= */
  const st0 = {version: 1, queue: [track("1")], index: 0, mode: "list", volume: 0.7, updatedAt: ""};
  const st0Snapshot = JSON.stringify(st0);
  const st1 = S.addTrack(st0, {id: "2", title: " 标题 ", artist: ["甲", "乙"], album: null, cover: " https://c/2 ", duration: "88"});
  t("addTrack 不改原 state", JSON.stringify(st0) === st0Snapshot);
  t("addTrack 返回新对象", st1 !== st0 && st1.queue !== st0.queue);
  eq("addTrack 字段清洗", st1.queue[1], {id: "2", title: "标题", artist: "甲 / 乙", album: "", cover: "https://c/2", duration: 88});
  const stDup = S.addTrack(st1, {id: "2", title: "重复"});
  t("addTrack 按 id 去重", stDup.queue.length === 2 && stDup.queue[1].title === "标题");
  const stBad = S.addTrack(st1, {title: "无 id"});
  t("addTrack 忽略非法曲目", stBad.queue.length === 2);
  const stMany = S.addTracks(st0, [{id: "2"}, {id: "1", title: "重复"}, null, {id: "3", title: "三"}]);
  t("addTracks 追加并去重 + 不改原", stMany.queue.length === 3 && st0.queue.length === 1 && stMany.queue.map(x => x.id).join(",") === "1,2,3");
  t("addTracks 非数组容错", S.addTracks(st0, null).queue.length === 1);

  /* ================= 4. removeTrack / clearQueue / storers ================= */
  const rmBase = () => S.normalizeState({queue: [track("a"), track("b"), track("c")], index: 2, mode: "shuffle", volume: 0.4});
  const r1 = S.removeTrack(rmBase(), "a");
  t("removeTrack 删除当前之前的曲目 index 左移", r1.index === 1 && r1.queue.map(x => x.id).join(",") === "b,c");
  const r2 = S.removeTrack(rmBase(), "c");
  t("removeTrack 删除当前末曲 index 回退到最后一首", r2.index === 1 && r2.queue.map(x => x.id).join(",") === "a,b");
  const mid = S.normalizeState({queue: [track("a"), track("b"), track("c")], index: 1});
  const r3 = S.removeTrack(mid, "b");
  t("removeTrack 删除当前曲 index 指向下一首", r3.index === 1 && r3.queue.map(x => x.id).join(",") === "a,c");
  const r4 = S.removeTrack(S.normalizeState({queue: [track("a")], index: 0}), "a");
  t("removeTrack 删空队列 index -1", r4.index === -1 && r4.queue.length === 0);
  const r5 = S.removeTrack(mid, "不存在");
  t("removeTrack 不存在 id 保持结构", r5.index === 1 && r5.queue.length === 3);
  const cq = S.clearQueue(S.normalizeState({queue: [track("a")], index: 0, mode: "one", volume: 0.2}));
  t("clearQueue 清空队列与 index 但保留模式音量", cq.queue.length === 0 && cq.index === -1 && cq.mode === "one" && cq.volume === 0.2);
  const sm = S.setMode(mid, "one");
  t("setMode 设置合法模式", sm.mode === "one" && sm !== mid);
  t("setMode 非法模式保持原值", S.setMode(sm, "bogus").mode === "one");
  const si = S.setIndex(mid, 99);
  t("setIndex 超界 clamp 到末首", si.index === 2);
  t("setIndex 负数归 -1", S.setIndex(mid, -1).index === -1);
  t("currentTrack 空队列返回 null", S.currentTrack(S.emptyState()) === null);
  t("currentTrack 返回当前曲目副本", S.currentTrack(mid).id === "b" && S.currentTrack(mid) !== mid.queue[1]);
  const sv = S.setVolume(mid, -5);
  t("setVolume(state,v) clamp 下界 0", sv.volume === 0);
  t("setVolume(state,v) clamp 上界 1", S.setVolume(mid, 5).volume === 1);
  t("setVolume(state,v) 保留合法值且不改原", S.setVolume(mid, 0.35).volume === 0.35 && mid.volume === 0.7);
  t("setVolume(state,NaN) 保持原音量", S.setVolume(mid, NaN).volume === 0.7);

  /* ================= 5. nextIndex / prevIndex ================= */
  const mkq = (mode, index) => S.normalizeState({queue: [track("1"), track("2"), track("3")], index: index, mode: mode});
  const list0 = mkq("list", 0), list2 = mkq("list", 2), listEmpty = S.emptyState();
  t("list next 顺序前进", S.nextIndex(list0) === 1 && S.nextIndex(mkq("list", 1)) === 2);
  t("list next 末首停止返回 -1", S.nextIndex(list2) === -1);
  t("list next loop 选项循环到 0", S.nextIndex(list2, {loop: true}) === 0);
  t("list next 无当前 index 从 0 开始", S.nextIndex(S.normalizeState({queue: [track("1"), track("2")], index: -1})) === 0);
  t("list prev 顺序后退", S.prevIndex(mkq("list", 2)) === 1 && S.prevIndex(mkq("list", 1)) === 0);
  t("list prev 首曲停止返回 -1", S.prevIndex(list0) === -1);
  t("list prev loop 选项循环到末首", S.prevIndex(list0, {loop: true}) === 2);
  t("空队列 next/prev 均 -1", S.nextIndex(listEmpty) === -1 && S.prevIndex(listEmpty) === -1);
  t("one next 重复当前", S.nextIndex(mkq("one", 1)) === 1 && S.prevIndex(mkq("one", 1)) === 1);
  t("one 无当前 index 时从 0 开始", S.nextIndex(S.normalizeState({queue: [track("1")], index: -1, mode: "one"})) === 0);
  t("shuffle next 注入 random=0 不重复当前", S.nextIndex(mkq("shuffle", 0), {random: () => 0}) === 1);
  t("shuffle next 注入 random 接近 1 取候选末尾", S.nextIndex(mkq("shuffle", 0), {random: () => 0.999}) === 2);
  t("shuffle next 永不连续重复当前", S.nextIndex(mkq("shuffle", 1), {random: () => 0}) === 0 && S.nextIndex(mkq("shuffle", 1), {random: () => 0.99}) === 2);
  t("shuffle prev 也不重复当前", S.prevIndex(mkq("shuffle", 2), {random: () => 0}) === 0);
  t("shuffle 单曲队列返回 0", S.nextIndex(S.normalizeState({queue: [track("1")], mode: "shuffle"}), {random: () => 0}) === 0 && S.nextIndex(S.normalizeState({queue: [track("1")], index: 0, mode: "shuffle"}), {random: () => 0}) === 0);
  t("shuffle 无当前 index 时可选任意首", S.nextIndex(S.normalizeState({queue: [track("1"), track("2")], index: -1, mode: "shuffle"}), {random: () => 0}) === 0);
  t("空队列 shuffle 也 -1", S.nextIndex(S.normalizeState({queue: [], mode: "shuffle"})) === -1);
  t("random 抛错/非法值容错", S.nextIndex(mkq("shuffle", 0), {random: () => { throw new Error("x"); }}) === 1 && S.nextIndex(mkq("shuffle", 0), {random: () => NaN}) === 1);

  /* ================= 6. 网络接口 mock ================= */
  const lsApi = mockLS();
  baseCfg(lsApi, {base: "https://gw.test/__music/", token: "tok123"});
  let handler = null;
  const mf = mockFetch((url, init) => handler(url, init));
  resetPlayerEnv(lsApi, mf.fetch);
  handler = (url) => {
    if(url.includes("/search?") && url.includes("type=song")) return jsonRes({ok: true, items: [{id: 1, title: " 歌 ", artist: " 手 ", album: null, cover: "https://c/1", duration: "12"}]});
    if(url.includes("/search?") && url.includes("type=playlist")) return jsonRes({ok: true, items: [{id: "p1", title: " 歌单 ", cover: "https://c/p", trackCount: "5", creator: {nickname: " 某 "}}]});
    if(url.includes("/discover")) return jsonRes({ok: true, items: [
      {id: "s1", title: "单曲", artist: "手", duration: 30},
      {id: "p2", title: "推荐歌单", cover: "https://c/p2", trackCount: 8, creator: "甲"},
      {kind: "playlist", id: "p3", title: "显式 kind", trackCount: 2}
    ]});
    if(url.includes("/discover-array")) return jsonRes([{id: "s2", title: "数组歌", artist: "乙"}]);
    if(url.includes("/resolve-playlist")) return jsonRes({ok: true, playlistId: 12345, title: "解析歌单"});
    if(url.includes("/playlist")) return jsonRes({ok: true, id: 12345, title: "整单", cover: "https://c/pl", items: [{id: "1", title: "一", artist: "甲", duration: 10}, {id: "2", title: "二", artist: "乙", duration: 20}]});
    if(url.includes("/song?id=bad")) return jsonRes({ok: true, playable: false, url: "", reason: "VIP"});
    if(url.includes("/song?")) return jsonRes({ok: true, playable: true, url: "https://audio.test/a.mp3", br: "320000"});
    if(url.includes("/lyrics")) return jsonRes({ok: true, lyrics: {text: "歌词", translated: "trans", romaji: "roma"}});
    if(url.includes("/account")) return jsonRes({ok: true, loggedIn: true, user: {nickname: "我", avatar: "https://a/x.png"}, playlists: [{id: "p9", title: "我的"}]});
    if(url.includes("/login/qr")) return jsonRes({ok: true, key: "qrkey", qrUrl: "https://qr.test/x.png", qrImage: "data:image/png;base64,xx"});
    if(url.includes("/login/check")) return jsonRes({ok: true, code: 803, message: "ok"});
    if(url.includes("/logout")) return jsonRes({ok: true});
    if(url.includes("/fail")) return jsonRes({ok: false, error: {code: "E1", message: "坏了 tok123"}});
    return jsonRes({ok: true, items: []});
  };
  const sr = await S.search("周杰伦", "song", {limit: 10});
  t("search 返回数组且带 .items 别名", Array.isArray(sr) && sr.items === sr && sr.length === 1);
  eq("search 歌曲字段规范化", sr[0], {id: "1", title: "歌", artist: "手", album: "", cover: "https://c/1", duration: 12});
  const srCall = mf.calls[0];
  t("search URL 使用配置 base 与 query", srCall.url.startsWith("https://gw.test/__music/search?") && srCall.url.includes("q=%E5%91%A8%E6%9D%B0%E4%BC%A6") && srCall.url.includes("type=song") && srCall.url.includes("limit=10"));
  t("请求头带 X-FS-Music-Token", srCall.init.headers["X-FS-Music-Token"] === "tok123");
  const sp = await S.search("古风", "playlist");
  t("search 歌单字段规范化", sp.length === 1 && sp[0].id === "p1" && sp[0].title === "歌单" && sp[0].trackCount === 5 && sp[0].creator === "某");
  const disc = await S.discover();
  t("discover 混合数组并推断 kind", Array.isArray(disc) && disc.length === 3 && disc[0].kind === "song" && disc[1].kind === "playlist" && disc[2].kind === "playlist");
  t("discover 歌曲/歌单字段保留", disc[0].artist === "手" && disc[1].trackCount === 8 && disc[1].creator === "甲");
  const rp = await S.resolvePlaylist("分享文案 https://music.163.com/playlist?id=12345");
  t("resolvePlaylist 委托服务端并接受 playlistId", rp.id === "12345" && rp.title === "解析歌单");
  const rpCall = mf.calls[mf.calls.length - 1];
  t("resolvePlaylist 把整段分享文案发给 /resolve-playlist", rpCall.url.includes("/resolve-playlist?input=") && decodeURIComponent(rpCall.url.split("input=")[1]) === "分享文案 https://music.163.com/playlist?id=12345");
  const pl = await S.playlist("12345");
  t("playlist 解析 items 回落 tracks", pl.id === "12345" && pl.title === "整单" && pl.tracks.length === 2 && pl.tracks[0].duration === 10 && pl.items === pl.tracks);
  const sg = await S.song("1");
  t("song 解析 playable/url/br", sg.playable === true && sg.url === "https://audio.test/a.mp3" && sg.br === 320000);
  const sgBad = await S.song("bad");
  t("song playable:false 保留 reason", sgBad.playable === false && sgBad.reason === "VIP" && sgBad.url === "");
  const ly = await S.lyrics("1");
  t("lyrics 解析三段文本", ly.text === "歌词" && ly.translated === "trans" && ly.romaji === "roma" && ly.lyrics === ly);
  const acc = await S.account();
  t("account 解析登录状态与 user", acc.loggedIn === true && acc.user.nickname === "我" && acc.user.avatar === "https://a/x.png");
  t("account 保留可选 playlists 给 UI", Array.isArray(acc.playlists) && acc.playlists[0].id === "p9");
  const qr = await S.loginQr();
  t("loginQr 解析 key/qrUrl/qrImage", qr.key === "qrkey" && qr.qrUrl === "https://qr.test/x.png" && qr.qrImage.startsWith("data:image/"));
  t("loginQr 使用 POST", mf.calls[mf.calls.length - 1].init.method === "POST");
  const lc = await S.loginCheck("qrkey");
  t("loginCheck 解析 code/message", lc.code === 803 && lc.message === "ok");
  const lcCall = mf.calls[mf.calls.length - 1];
  t("loginCheck POST body 为 JSON {key}", lcCall.init.method === "POST" && lcCall.init.body === '{"key":"qrkey"}' && lcCall.init.headers["Content-Type"] === "application/json");
  const lo = await S.logout();
  t("logout POST 并返回 ok", lo.ok === true && mf.calls[mf.calls.length - 1].init.method === "POST");
  let failErr = null;
  try{ await S.api("/fail"); }catch(e){ failErr = e; }
  t("ok:false 抛 Error(message) 且脱敏 token", failErr instanceof Error && /坏了/.test(failErr.message) && !/tok123/.test(failErr.message));
  let httpErr = null;
  try{ await S.api("/x", {query: {a: "b"}}); }catch(e){ httpErr = e; }
  t("api query 拼接编码", !httpErr && mf.calls[mf.calls.length - 1].url.endsWith("/x?a=b"));
  const lsNoToken = mockLS();
  baseCfg(lsNoToken, {base: "https://gw2.test/__music", token: ""});
  const mf2 = mockFetch(() => jsonRes({ok: true, items: []}));
  resetPlayerEnv(lsNoToken, mf2.fetch);
  await S.search("a", "song");
  t("空 token 不发 X-FS-Music-Token 且使用覆盖 base", !("X-FS-Music-Token" in mf2.calls[0].init.headers) && mf2.calls[0].url.startsWith("https://gw2.test/__music/search?"));
  const lsTok = mockLS();
  baseCfg(lsTok, {token: "abcSECRET"});
  const mf3 = mockFetch(() => { throw new Error("network fail abcSECRET"); });
  resetPlayerEnv(lsTok, mf3.fetch);
  let netErr = null;
  try{ await S.search("a", "song"); }catch(e){ netErr = e; }
  t("fetch 拒绝抛 Error 且不泄漏 token", netErr instanceof Error && !/abcSECRET/.test(netErr.message));
  t("resolvePlaylist 空输入拒绝", await S.resolvePlaylist("   ").then(() => false, () => true));
  t("song 空 id 拒绝", await S.song("").then(() => false, () => true));

  /* ================= 7. 播放器 mock Audio ================= */
  const pls = mockLS();
  baseCfg(pls, {base: "https://gw.test/__music", token: ""});
  pls.setItem(S.STATE_KEY, JSON.stringify({version: 1, queue: [track("1"), track("2"), track("3")], index: -1, mode: "list", volume: 0.5, updatedAt: ""}));
  const audio = mockAudio();
  const songMap = {};
  const pFetch = mockFetch((url) => {
    if(url.includes("/song?")){
      const m = url.match(/[?&]id=([^&]+)/);
      const id = m ? decodeURIComponent(m[1]) : "";
      if(songMap[id]) return jsonRes(songMap[id]);
      return jsonRes({ok: true, playable: true, url: "https://audio.test/" + id + ".mp3"});
    }
    return jsonRes({ok: true, items: []});
  });
  resetPlayerEnv(pls, pFetch.fetch);
  S._setAudio(audio);
  t("ensureAudio 返回注入的 mock 单例", S.ensureAudio() === audio);
  t("ensureAudio 设置 preload=none 并挂事件", audio.preload === "none" && typeof audio.onended === "function" && typeof audio.onerror === "function" && typeof audio.ontimeupdate === "function");
  let stateEvents = 0;
  const unsub = S.onStateChange(() => { stateEvents++; });
  const rPlay = await S.playAt(0);
  t("playAt 成功取 /song、设置 src 并 play", rPlay.ok === true && rPlay.index === 0 && audio.src === "https://audio.test/1.mp3" && audio.playCalls >= 1);
  t("playAt 成功后保存 state.index 与 volume", S.loadState().index === 0 && audio.volume === 0.5);
  t("playAt 触发 onStateChange 回调", stateEvents >= 1);
  t("getPlaybackInfo 形状正确", (() => {
    const info = S.getPlaybackInfo();
    return info.index === 0 && info.playing === true && typeof info.currentTime === "number" && typeof info.duration === "number" && info.needsGesture === false;
  })());
  audio.currentTime = 12; audio.duration = 100;
  t("seek 设置 currentTime 并 clamp", S.seek(30) === 30 && audio.currentTime === 30 && S.seek(999) === 100 && audio.currentTime === 100);
  S.seek(-5);
  t("seek 负数归 0", audio.currentTime === 0);
  const pv = S.pause();
  t("pause 暂停并置 playing=false", pv.playing === false && audio.paused === true && audio.pauseCalls >= 1);
  const rv = await S.resume();
  t("resume 复用已有 src 不再请求 /song", rv.playing === true && audio.playing !== false && audio.playCalls >= 2 && pFetch.calls.filter(c => c.url.includes("/song?id=1")).length === 1);
  const tgl = await S.toggle();
  t("toggle 按当前播放态暂停", tgl.playing === false && audio.paused === true);
  t("播放器 setVolume(v) clamp 并更新 audio", S.setVolume(2) === 1 && audio.volume === 1 && S.loadState().volume === 1 && S.setVolume(-1) === 0 && audio.volume === 0);
  const sv2 = S.setVolume(0.4);
  t("播放器 setVolume(v) 保存配置", sv2 === 0.4 && S.loadState().volume === 0.4 && audio.volume === 0.4);
  unsub();
  const beforeUnsub = stateEvents;
  S.pause();
  t("onStateChange 返回的取消函数生效", stateEvents === beforeUnsub);

  /* needsGesture */
  const audioG = mockAudio();
  audioG.playResult = Promise.reject(Object.assign(new Error("blocked"), {name: "NotAllowedError"}));
  S._resetAudio(); S._setStorage(pls); S._setFetch(pFetch.fetch); S._setAudio(audioG);
  const gRes = await S.playAt(0);
  t("play() NotAllowedError 返回 needsGesture 不抛错", gRes.needsGesture === true && gRes.playing === false);
  t("needsGesture 写入 getPlaybackInfo", S.getPlaybackInfo().needsGesture === true);
  const audioG2 = mockAudio();
  audioG2.playResult = "throw";
  S._resetAudio(); S._setStorage(pls); S._setFetch(pFetch.fetch); S._setAudio(audioG2);
  const gRes2 = await S.playAt(0);
  t("play() 同步抛 NotAllowedError 也返回 needsGesture", gRes2.needsGesture === true && gRes2.playing === false);

  /* playable:false 跳过 */
  const audioSkip = mockAudio();
  S._resetAudio(); S._setStorage(pls); S._setFetch(pFetch.fetch); S._setAudio(audioSkip);
  songMap["1"] = {ok: true, playable: false, url: "", reason: "VIP"};
  const sRes = await S.playAt(0);
  t("playable:false 自动跳到下一首可播曲目", sRes.ok === true && sRes.index === 1 && audioSkip.src === "https://audio.test/2.mp3" && S.loadState().index === 1);
  t("playable:false 跳过时保留 reason 可查", pFetch.calls.filter(c => c.url.includes("id=1")).length >= 2);
  delete songMap["1"];
  songMap["1"] = {ok: true, playable: false, url: "", reason: "VIP"};
  songMap["2"] = {ok: true, playable: false, url: "", reason: "VIP"};
  songMap["3"] = {ok: true, playable: true, url: ""};
  const audioSkipAll = mockAudio();
  S._resetAudio(); S._setStorage(pls); S._setFetch(pFetch.fetch); S._setAudio(audioSkipAll);
  S.saveState(S.normalizeState({queue: [track("1")], index: -1}));
  let skipErr = null;
  try{ await S.playAt(0); }catch(e){ skipErr = e; }
  t("全部不可播时抛错带 reason", skipErr instanceof Error && /VIP/.test(skipErr.message));
  delete songMap["1"]; delete songMap["2"]; delete songMap["3"];

  /* onended 三模式 */
  const eOne = mockAudio();
  S._resetAudio(); S._setStorage(pls); S._setFetch(pFetch.fetch); S._setAudio(eOne);
  let stOne = S.normalizeState({queue: [track("1"), track("2")], index: -1, mode: "one"});
  S.saveState(stOne);
  await S.playAt(0);
  const eOneCallsBefore = pFetch.calls.filter(c => c.url.includes("id=1")).length;
  const eOneR = await eOne.onended();
  t("onended one 模式重播当前曲", eOneR.index === 0 && eOne.src === "https://audio.test/1.mp3" && eOne.playCalls >= 2 && pFetch.calls.filter(c => c.url.includes("id=1")).length === eOneCallsBefore + 1);

  const eList = mockAudio();
  S._resetAudio(); S._setStorage(pls); S._setFetch(pFetch.fetch); S._setAudio(eList);
  S.saveState(S.normalizeState({queue: [track("1"), track("2")], index: -1, mode: "list"}));
  await S.playAt(0);
  const eListR = await eList.onended();
  t("onended list 模式播下一首", eListR.index === 1 && eList.src === "https://audio.test/2.mp3" && S.loadState().index === 1);
  const pauseBeforeEnd = eList.pauseCalls;
  const eListEnd = await eList.onended();
  t("onended list 末首停止并 pause", eListEnd.stopped === true && S.getPlaybackInfo().playing === false && eList.pauseCalls === pauseBeforeEnd + 1);

  const eShuf = mockAudio();
  S._resetAudio(); S._setStorage(pls); S._setFetch(pFetch.fetch); S._setAudio(eShuf);
  S.saveState(S.normalizeState({queue: [track("1"), track("2"), track("3")], index: -1, mode: "shuffle"}));
  await S.playAt(0);
  const oldRandom = Math.random;
  Math.random = () => 0;
  let eShufR;
  try{ eShufR = await eShuf.onended(); } finally { Math.random = oldRandom; }
  t("onended shuffle 模式随机下一首且不连续重复", eShufR.index === 1 && eShuf.src === "https://audio.test/2.mp3");

  /* onerror：重取一次新 URL 重试 */
  const eErr = mockAudio();
  S._resetAudio(); S._setStorage(pls); S._setFetch(pFetch.fetch); S._setAudio(eErr);
  S.saveState(S.normalizeState({queue: [track("1"), track("2")], index: -1, mode: "list"}));
  await S.playAt(0);
  const before1 = pFetch.calls.filter(c => c.url.includes("id=1")).length;
  songMap["1"] = {ok: true, playable: true, url: "https://audio.test/1-fresh.mp3"};
  const errR = await eErr.onerror();
  t("onerror 重新 /song 取一次新 URL 并更新 src", errR.retried === true && eErr.src === "https://audio.test/1-fresh.mp3" && pFetch.calls.filter(c => c.url.includes("id=1")).length === before1 + 1);
  t("onerror 重试成功后继续播放当前曲", errR.index === 0 && S.getPlaybackInfo().playing === true);

  /* onerror：重试仍失败（第二次 error）则跳过下一首 */
  const retryCallsBefore = pFetch.calls.filter(c => c.url.includes("id=1")).length;
  const errR2 = await eErr.onerror();
  t("onerror 最多重试一次后跳过下一首", errR2.skipped === true && errR2.index === 1 && eErr.src === "https://audio.test/2.mp3" && pFetch.calls.filter(c => c.url.includes("id=1")).length === retryCallsBefore);
  t("onerror 跳过后 state.index 指向下一首", S.loadState().index === 1);

  /* onerror：重取返回 playable:false 直接跳过 */
  const eErr2 = mockAudio();
  S._resetAudio(); S._setStorage(pls); S._setFetch(pFetch.fetch); S._setAudio(eErr2);
  S.saveState(S.normalizeState({queue: [track("1"), track("2")], index: -1, mode: "list"}));
  songMap["1"] = {ok: true, playable: true, url: "https://audio.test/old.mp3"};
  await S.playAt(0);
  songMap["1"] = {ok: true, playable: false, url: "", reason: "过期"};
  const errSkip = await eErr2.onerror();
  t("onerror 重取 playable:false 跳过下一首", errSkip.skipped === true && errSkip.index === 1 && eErr2.src === "https://audio.test/2.mp3");

  /* onerror：单曲队列仍失败返回错误信息并停止 */
  const eErrOne = mockAudio();
  S._resetAudio(); S._setStorage(pls); S._setFetch(pFetch.fetch); S._setAudio(eErrOne);
  S.saveState(S.normalizeState({queue: [track("1")], index: -1, mode: "list"}));
  songMap["1"] = {ok: true, playable: true, url: "https://audio.test/only.mp3"};
  await S.playAt(0);
  songMap["1"] = {ok: true, playable: false, url: "", reason: "没了"};
  const errEnd = await eErrOne.onerror();
  t("onerror 无下一首时返回错误信息并停止", errEnd.ok === false && /没了/.test(errEnd.error || "") && S.getPlaybackInfo().playing === false);
  delete songMap["1"];

  /* next / prev / stop / playQueue */
  const navAudio = mockAudio();
  S._resetAudio(); S._setStorage(pls); S._setFetch(pFetch.fetch); S._setAudio(navAudio);
  S.saveState(S.normalizeState({queue: [track("1"), track("2"), track("3")], index: 0, mode: "list"}));
  const n1 = await S.next();
  t("next 播放下一首", n1.index === 1 && S.loadState().index === 1 && navAudio.src === "https://audio.test/2.mp3");
  const p1 = await S.prev();
  t("prev 播放上一首", p1.index === 0 && navAudio.src === "https://audio.test/1.mp3");
  const stp = S.stop();
  t("stop 停止并重置 currentTime", stp.playing === false && navAudio.currentTime === 0 && navAudio.pauseCalls >= 1);
  const pq = await S.playQueue([track("7"), track("8")], 1);
  t("playQueue 替换队列并从 startIndex 播放", pq.index === 1 && S.loadState().queue.map(x => x.id).join(",") === "7,8" && navAudio.src === "https://audio.test/8.mp3");
  let pqErr = null;
  try{ await S.playQueue([]); }catch(e){ pqErr = e; }
  t("playQueue 空队列拒绝", pqErr instanceof Error);

  /* Node 无 Audio 不崩 */
  S._resetAudio(); S._resetEnv(); S.setVolume && 0;
  const lsNoAudio = mockLS();
  baseCfg(lsNoAudio, {base: "https://gw.test/__music", token: ""});
  lsNoAudio.setItem(S.STATE_KEY, JSON.stringify({version: 1, queue: [track("1")], index: 0, mode: "list", volume: 0.7}));
  S._setStorage(lsNoAudio);
  const mfNoAudio = mockFetch(() => jsonRes({ok: true, playable: true, url: "https://audio.test/1.mp3"}));
  S._setFetch(mfNoAudio.fetch);
  t("Node 无 Audio 时 ensureAudio 返回 null", S.ensureAudio() === null);
  let noAudioThrew = false;
  try{ S.pause(); S.stop(); S.seek(5); S.setVolume(0.2); S.getPlaybackInfo(); }catch(e){ noAudioThrew = true; }
  t("Node 无 Audio 时控制接口不抛错", !noAudioThrew);
  const noAudioPlay = await S.playAt(0);
  t("Node 无 Audio 时 playAt 返回错误对象不崩", noAudioPlay && noAudioPlay.ok === false && !!noAudioPlay.error);

  /* ================= 8. 静态：无远程脚本 / 不耦合 TTS ================= */
  const indexHtml = fs.readFileSync(path.join(__dirname, "..", "www", "index.html"), "utf8");
  const srcs = [...indexHtml.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);
  t("index.html 静态脚本无远程 URL", srcs.every(s => !/^(?:https?:)?\/\//i.test(s)));
  const bgmSrc = fs.readFileSync(path.join(__dirname, "..", "www", "rp", "bgm.js"), "utf8");
  const appBgmSrc = fs.readFileSync(path.join(__dirname, "..", "www", "js", "app_bgm.js"), "utf8");
  t("rp/bgm.js 不包含 TTS/speechSynthesis 逻辑", !/speechSynthesis|TTS_PLAY|app_tts/.test(bgmSrc));
  t("app_bgm.js 不动态加载远程脚本", !/createElement\s*\(\s*["']script["']\s*\)/.test(appBgmSrc) && !/https?:\/\/[^"']+\.js/.test(appBgmSrc));
  t("整段 app_bgm 无 alert", !/\balert\s*\(/.test(appBgmSrc));
  t("RP_BGM 提供计划别名 addToQueue/removeFromQueue/playTrack", S.addToQueue === S.addTrack && S.removeFromQueue === S.removeTrack && S.playTrack === S.playAt);
  t("RP_BGM 提供计划别名 qrLogin/checkLogin", S.qrLogin === S.loginQr && S.checkLogin === S.loginCheck);

  console.log(`bgm_state: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("bgm_state crashed:", e && e.stack || e);
  process.exit(1);
});
