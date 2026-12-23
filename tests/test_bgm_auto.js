/* RP_BGM_AUTO 纯 Node 回归：prompt/数据块解析剥离/配置/手动锁/匹配/切换判定/搜索解析。 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const A = require(path.join(__dirname, "..", "www", "rp", "bgm_auto.js"));

let pass = 0, fail = 0;
function t(name, cond, extra){
  try{ assert.ok(cond); pass++; }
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
const HAD_OWN_LS = Object.prototype.hasOwnProperty.call(globalThis, "localStorage");
const ORIG_LS_DESC = HAD_OWN_LS ? Object.getOwnPropertyDescriptor(globalThis, "localStorage") : null;
function useLS(ls){ global.localStorage = ls; }
function block(obj){
  return "<!-- <fsbgm-data>" + (typeof obj === "string" ? obj : JSON.stringify(obj)) + "</fsbgm-data> -->";
}
const track = (id, title, artist) => ({id: id, title: title, artist: artist || "", duration: 180});

(async () => {
  /* ================= 1. buildPrompt ================= */
  const p0 = A.buildPrompt(null);
  t("buildPrompt 返回中文提示段且 <=500 字", typeof p0 === "string" && p0.length > 0 && p0.length <= 500, "len=" + p0.length);
  t("buildPrompt 含真实歌曲/不要编造/URL/正文/数据块关键词",
    /真实存在/.test(p0) && /不要编造/.test(p0) && /URL/i.test(p0) && /正文/.test(p0) && /<fsbgm-data>/.test(p0));
  t("buildPrompt 含空 title 与恰好一个示例块骨架",
    /title 留空/.test(p0) && (p0.match(/<fsbgm-data>/g) || []).length === 1 &&
    p0.includes('{"title":"","artist":""}'));
  const pCur = A.buildPrompt({title: "后来", artist: "刘若英"});
  t("buildPrompt 给 current 时带入歌名歌手并提示延续", pCur.includes("后来") && pCur.includes("刘若英") && /延续/.test(pCur));
  const pLong = A.buildPrompt({title: "长".repeat(300), artist: "歌".repeat(300)});
  t("buildPrompt 超长 current 仍 <=500 字", pLong.length <= 500, "len=" + pLong.length);

  /* ================= 2. promptFor ================= */
  useLS(mockLS());
  const pfDefault = A.promptFor("nd_chat_r_a");
  t("promptFor 默认 enabled 返回非空提示", typeof pfDefault === "string" && pfDefault.length > 0);
  const lsState = mockLS({
    nd_rp_bgm_v1: JSON.stringify({version: 1, queue: [track("1", "晴天", "周杰伦")], index: 0, mode: "list", volume: 0.7})
  });
  useLS(lsState);
  t("promptFor 读取当前 track 注入 current", A.promptFor("s").includes("晴天") && A.promptFor("s").includes("周杰伦"));
  useLS(mockLS());
  {
    const oldBgm = globalThis.RP_BGM;
    globalThis.RP_BGM = {currentTrack(){ return {title: "内存曲", artist: "内存手"}; }};
    t("promptFor 兼容 RP_BGM.currentTrack 兜底", A.promptFor("s").includes("内存曲") && A.promptFor("s").includes("内存手"));
    const r = A.shouldSwitch({title: "旧曲", artist: "甲"}, {title: "新曲", artist: "乙"}, {now: 1000, locked: false, scope: "sw0"});
    A.lock("sw0");
    t("shouldSwitch scope 锁优先于 locked:false", A.shouldSwitch({title: "旧曲", artist: "甲"}, {title: "新曲", artist: "乙"}, {now: 1000, locked: false, scope: "sw0"}) === false && r === true);
    A.unlock("sw0");
    if(oldBgm === undefined) delete globalThis.RP_BGM; else globalThis.RP_BGM = oldBgm;
  }
  useLS(lsState);
  A.saveAutoCfg({enabled: false});
  t("promptFor enabled=false 返回空串", A.promptFor("s") === "");
  A.setEnabled(true);
  A.lock("scopeA");
  t("promptFor manual lock 当前 scope 返回空串", A.promptFor("scopeA") === "");
  t("promptFor 未锁 scope 仍非空", A.promptFor("scopeB").length > 0);
  A.unlock("scopeA");
  const lsBad = { getItem(){ throw new Error("boom"); }, setItem(){ throw new Error("boom"); }, removeItem(){ throw new Error("boom"); } };
  useLS(lsBad);
  let badThrew = false, badRes = "";
  try{ badRes = A.promptFor("s"); }catch(e){ badThrew = true; }
  t("promptFor 坏存储不抛错并安全返回字符串", !badThrew && typeof badRes === "string");
  useLS(mockLS({nd_rp_bgm_auto_v1: "{broken", nd_rp_bgm_v1: "{also broken"}));
  let corruptThrew = false;
  try{ A.promptFor("s"); }catch(e){ corruptThrew = true; }
  t("promptFor 损坏 JSON 不抛错", !corruptThrew);

  /* ================= 3. parseBlock ================= */
  const pb1 = A.parseBlock("正文\n" + block({title: " 后来 ", artist: " 刘若英 "}));
  t("parseBlock 正常解析 found=true 且 trim", pb1.found === true && pb1.selection && pb1.selection.title === "后来" && pb1.selection.artist === "刘若英");
  const pb2 = A.parseBlock(block({title: "一", artist: "甲"}) + "\n" + block({title: "二", artist: "乙"}));
  t("parseBlock 多个块取最后一个", pb2.found && pb2.selection && pb2.selection.title === "二" && pb2.selection.artist === "乙");
  let pbInvalidThrew = false, pbInv;
  try{ pbInv = A.parseBlock(block("{not json")); }catch(e){ pbInvalidThrew = true; }
  t("parseBlock 非法 JSON 返回 null selection 且 found=true 不抛",
    !pbInvalidThrew && pbInv.found === true && pbInv.selection === null);
  const pbEmpty = A.parseBlock(block({title: "   ", artist: "某人"}));
  t("parseBlock 空 title 视为无选曲", pbEmpty.found === true && pbEmpty.selection === null);
  const pbNone = A.parseBlock("没有区块的普通正文 <fsbgm-data> 未闭合");
  t("parseBlock 无完整块 found=false selection=null", pbNone.found === false && pbNone.selection === null);
  const pbLong = A.parseBlock(block({title: "长".repeat(200), artist: "手".repeat(200)}));
  t("parseBlock 超长 title/artist 截断到 120",
    pbLong.selection && pbLong.selection.title.length === 120 && pbLong.selection.artist.length === 120);
  const pbCtrl = A.parseBlock(block('{"title":"歌\\u0001名\\n","artist":"手\\u0007"}'));
  t("parseBlock 去除控制字符并 trim", pbCtrl.selection && pbCtrl.selection.title === "歌名" && pbCtrl.selection.artist === "手");
  const pbScript = A.parseBlock(block({title: "<script>alert(1)</script>", artist: "x"}));
  t("parseBlock 脚本注入 HTML 标签被拒绝", pbScript.selection === null);
  const pbUrl = A.parseBlock(block({title: "https://evil.test/x.mp3", artist: "x"}));
  const pbUrl2 = A.parseBlock(block({title: "正常歌", artist: "javascript:alert(1)"}));
  t("parseBlock title/artist 中的 URL 被拒绝", pbUrl.selection === null && pbUrl2.selection === null);
  const pbBadType = A.parseBlock(block({title: 123, artist: "x"}));
  t("parseBlock 非字符串 title 拒绝", pbBadType.selection === null);

  /* ================= 4. stripBlock ================= */
  const sb1 = A.stripBlock("正文\n\n" + block({title: "后来", artist: "刘若英"}) + "\n");
  t("stripBlock 移除注释包裹完整块并清洁尾部空白行", sb1.changed === true && sb1.text === "正文", JSON.stringify(sb1));
  const sb2 = A.stripBlock("前文<fsbgm-data>{\"title\":\"x\"}</fsbgm-data>后文");
  t("stripBlock 移除裸完整闭合块且保留前后正文", sb2.changed === true && sb2.text === "前文后文");
  const sb3 = A.stripBlock("正文 <!-- <fsbgm-data>{\"title\":\"x\"}");
  t("stripBlock 未闭合块原样不动", sb3.changed === false && sb3.text === "正文 <!-- <fsbgm-data>{\"title\":\"x\"}");
  const sb4 = A.stripBlock("这是普通正文，没有任何区块。");
  t("stripBlock 普通文本不动", sb4.changed === false && sb4.text === "这是普通正文，没有任何区块。");
  const sb5 = A.stripBlock("甲\n" + block({title: "1"}) + "\n乙\n" + block({title: "2"}) + "\n");
  t("stripBlock 多个完整块全部移除并压掉块留空白行", sb5.changed === true && sb5.text === "甲\n乙", JSON.stringify(sb5));
  const sb6 = A.stripBlock("第一段\n\n" + block({title: "1"}) + "\n\n第二段");
  t("stripBlock 中间块移除后保留段落分隔", sb6.changed === true && sb6.text === "第一段\n\n第二段", JSON.stringify(sb6));
  const sb7 = A.stripBlock("甲\n" + block({title: "1"}) + "未闭合<fsbgm-data>{\"title\":\"2\"}");
  t("stripBlock 完整块移除、未闭合块保留", sb7.changed === true && sb7.text.indexOf("<fsbgm-data>") >= 0 && sb7.text.indexOf("甲") === 0);

  /* ================= 5. normalizeKey / matchSelection ================= */
  t("normalizeKey NFKC/trim/lower/去空白",
    A.normalizeKey("  Ｓｏｎｇ　Name  ") === "songname" && A.normalizeKey("A B\tC") === "abc");
  const t1 = track("1", "Song Name", "A");
  const t2 = track("2", "songname", "B");
  t("matchSelection 标题规范化精确匹配", A.matchSelection([t1, t2], {title: "  Song   Name ", artist: "A"}) === t1);
  const tMulti = track("3", "合唱歌", "B / A");
  t("matchSelection 多艺人分隔符拆分后排序比对", A.matchSelection([tMulti], {title: "合唱歌", artist: "A、B"}) === tMulti);
  const tContain = track("4", "某歌", "A feat B");
  t("matchSelection 歌手包含匹配（降级）", A.matchSelection([tContain], {title: "某歌", artist: "A"}) === tContain);
  const tEmptyArtist = track("5", "无手歌", "");
  t("matchSelection 候选空歌手可降级", A.matchSelection([tEmptyArtist], {title: "无手歌", artist: "某人"}) === tEmptyArtist);
  const tWrongArtist = track("6", "某歌", "C");
  t("matchSelection 歌手不匹配返回 null", A.matchSelection([tWrongArtist], {title: "某歌", artist: "A"}) === null);
  const tUniq = track("7", "唯一标题", "X");
  t("matchSelection 无 artist 唯一标题命中", A.matchSelection([tUniq], {title: "唯一标题", artist: ""}) === tUniq);
  const tDupA = track("8", "重名", "甲"), tDupB = track("9", "重名", "乙");
  t("matchSelection 无 artist 多条同标题不猜", A.matchSelection([tDupA, tDupB], {title: "重名", artist: ""}) === null);
  t("matchSelection 多条同标题优先 exact artist",
    A.matchSelection([tDupA, tDupB], {title: "重名", artist: "乙"}) === tDupB &&
    A.matchSelection([tDupB, tDupA], {title: "重名", artist: "甲"}) === tDupA);
  const arr = [t1, t2, tWrongArtist];
  const snapshot = arr.slice();
  A.matchSelection(arr, {title: "Song Name", artist: "A"});
  t("matchSelection 不修改输入数组", arr.length === snapshot.length && arr.every((x, i) => x === snapshot[i]));
  t("matchSelection 找不到返回 null", A.matchSelection([t1], {title: "不存在", artist: "A"}) === null);

  /* ================= 6. autoCfg / manual lock ================= */
  useLS(mockLS());
  const defCfg = A.loadAutoCfg();
  t("autoCfg 默认 enabled=true/cooldownSec=30/version=1",
    defCfg.enabled === true && defCfg.cooldownSec === 30 && defCfg.version === 1);
  const savedCfg = A.saveAutoCfg({enabled: false, cooldownSec: 12});
  eq("saveAutoCfg 规范化并落盘", savedCfg, {version: 1, enabled: false, cooldownSec: 12});
  eq("loadAutoCfg 读回保存值", A.loadAutoCfg(), savedCfg);
  A.saveAutoCfg({enabled: true, cooldownSec: 0});
  eq("saveAutoCfg 允许 cooldownSec=0", A.loadAutoCfg().cooldownSec, 0);
  global.localStorage.setItem(A.AUTO_KEY, "{broken");
  eq("autoCfg 损坏 JSON 回落默认 enabled=true", A.loadAutoCfg(), {version: 1, enabled: true, cooldownSec: 30});
  A.setEnabled(false);
  t("setEnabled(false) 保存关闭", A.loadAutoCfg().enabled === false);
  A.setEnabled(true);
  t("setEnabled(true) 保存开启", A.loadAutoCfg().enabled === true);
  A.lock("s1");
  t("lock/unlock 按 scope 隔离", A.isLocked("s1") === true && A.isLocked("s2") === false);
  t("lock 写入 locked:true 与 at", JSON.parse(global.localStorage.getItem(A.MANUAL_PREFIX + "s1")).locked === true &&
    typeof JSON.parse(global.localStorage.getItem(A.MANUAL_PREFIX + "s1")).at === "number");
  A.unlock("s1");
  t("unlock 后当前 scope 解锁且不影响其它 scope", A.isLocked("s1") === false && A.isLocked("s2") === false);
  A.unlock("");
  t("unlock 空 scope 安全返回", A.isLocked("") === false);

  /* ================= 7. shouldSwitch ================= */
  useLS(mockLS());
  const now = 1000000;
  t("shouldSwitch 无 prev 返回 true", A.shouldSwitch(null, t1, {now: now}) === true);
  t("shouldSwitch 空 next 返回 false", A.shouldSwitch(t1, null, {now: now}) === false &&
    A.shouldSwitch(t1, {title: ""}, {now: now}) === false);
  t("shouldSwitch 同曲规范化相等返回 false",
    A.shouldSwitch(t1, track("9", "  SONG  name ", "a"), {now: now}) === false);
  t("shouldSwitch 自动关闭返回 false", A.shouldSwitch(null, t2, {now: now, enabled: false}) === false);
  A.lock("sw");
  t("shouldSwitch 手动锁 scope 返回 false", A.shouldSwitch(null, t2, {now: now, scope: "sw"}) === false);
  A.unlock("sw");
  t("shouldSwitch cooldown 内返回 false",
    A.shouldSwitch(t1, t2, {now: now, lastAt: now - 5 * 1000, cooldownSec: 30}) === false);
  t("shouldSwitch cooldown 外返回 true",
    A.shouldSwitch(t1, t2, {now: now, lastAt: now - 31 * 1000, cooldownSec: 30}) === true);
  t("shouldSwitch 使用 autoCfg cooldownSec 默认值",
    A.shouldSwitch(t1, t2, {now: now, lastAt: now - 10 * 1000}) === false &&
    A.shouldSwitch(t1, t2, {now: now, lastAt: now - 40 * 1000}) === true);
  t("shouldSwitch lastAt=0 不触发 cooldown", A.shouldSwitch(t1, t2, {now: 1000, lastAt: 0}) === true);

  /* ================= 8. resolveSelection ================= */
  {
    const calls = [];
    let limitSeen = null;
    const searchFn = async (q, type, opts) => {
      calls.push({q: q, type: type});
      limitSeen = opts && opts.limit;
      if(q === "后来 刘若英") return [track("x", "别的歌", "别人"), track("a", "后来", "刘若英")];
      return [];
    };
    const r = await A.resolveSelection({title: "后来", artist: "刘若英"}, {searchFn});
    t("resolveSelection 先搜 title+artist 并命中",
      r.track && r.track.id === "a" && r.query === "后来 刘若英" &&
      r.tried.join("|") === "后来 刘若英" && calls[0].q === "后来 刘若英" && calls[0].type === "song" && limitSeen === 30);
  }
  {
    const calls = [];
    const searchFn = async (q) => {
      calls.push(q);
      if(q === "后来") return [track("a", "后来", "刘若英")];
      return [];
    };
    const r = await A.resolveSelection({title: "后来", artist: "刘若英"}, {searchFn});
    t("resolveSelection 首个组合未命中再仅搜 title",
      r.track && r.track.id === "a" && r.query === "后来" &&
      r.tried.join("|") === "后来 刘若英|后来" && calls.join("|") === "后来 刘若英|后来");
  }
  {
    const r = await A.resolveSelection({title: "没有这首歌", artist: "某人"}, {
      searchFn: async () => []
    });
    t("resolveSelection 未命中返回 error=not-found", r && r.error === "not-found");
    t("resolveSelection 未命中记录 tried", Array.isArray(r.tried) && r.tried.length >= 2);
  }
  {
    let threw = false, r = null;
    try{
      r = await A.resolveSelection({title: "某歌", artist: "某人"}, {
        searchFn: async () => { throw new Error("network down"); }
      });
    }catch(e){ threw = true; }
    t("resolveSelection 网络错误返回 search-failed 不抛",
      !threw && r && r.error === "search-failed" && r.message === "network down");
  }
  {
    const calls = [];
    const payload = {title: "歌'; alert(1);//", artist: "<script>x</script>"};
    const r1 = await A.resolveSelection(payload, {searchFn: async () => []});
    t("resolveSelection 含脚本标签的输入被拒绝且不调用搜索", r1.error === "not-found" && calls.length === 0);
    const r2 = await A.resolveSelection({title: "歌 name", artist: "手"}, {
      searchFn: async (q) => { calls.push(q); return [track("z", "歌 name", "手")]; }
    });
    t("resolveSelection 只把 title/artist 当搜索词字符串",
      r2.track && r2.track.id === "z" && calls.length === 1 && typeof calls[0] === "string");
  }
  {
    useLS(mockLS());
    const oldBgm = globalThis.RP_BGM;
    const seen = [];
    globalThis.RP_BGM = { search: async (q) => { seen.push(q); return [track("def", "默认接口", "手")]; } };
    const r = await A.resolveSelection({title: "默认接口", artist: "手"});
    t("resolveSelection 默认走 RP_BGM.search", r.track && r.track.id === "def" && seen[0] === "默认接口 手");
    if(oldBgm === undefined) delete globalThis.RP_BGM; else globalThis.RP_BGM = oldBgm;
  }

  /* 可播性探测 + 钢琴回退：原曲/VIP 都不可播时选可播翻奏 */
  {
    const queried = [];
    const fakeSearch = async (q, type, opts) => {
      queried.push(q);
      if(q === "平凡的一天 毛不易") return [track("vip1", "平凡的一天", "毛不易")];
      if(q === "平凡的一天") return [track("vip1", "平凡的一天", "毛不易")];
      if(q === "平凡的一天 钢琴") return [track("p1", "平凡的一天 钢琴版", "昼夜")];
      return [];
    };
    const r = await A.resolveSelection({title: "平凡的一天", artist: "毛不易"}, {
      searchFn: fakeSearch,
      probeFn: async (tr) => tr.id === "p1"
    });
    t("probe 拒绝不可播原曲后回退钢琴版", r.track && r.track.id === "p1" && r.query === "平凡的一天 钢琴");
    t("probe 回退标记 fallback", r.fallback === true);
    t("probe 查询顺序", queried.join("|") === "平凡的一天 毛不易|平凡的一天|平凡的一天 钢琴");
  }
  {
    const r = await A.resolveSelection({title: "下雨天", artist: "南拳妈妈"}, {
      searchFn: async (q) => q.indexOf("钢琴") >= 0 ? [track("c1", "【钢琴】下雨天", "昼夜")] : [],
      probeFn: async () => true
    });
    t("probe 宽松候选可匹配 piano 标题", r.track && r.track.id === "c1" && r.fallback === true);
  }
  {
    const r = await A.resolveSelection({title: "无版权歌", artist: "某人"}, {
      searchFn: async () => [track("x", "无版权歌", "某人")],
      probeFn: async () => false
    });
    t("probe 全不可播返回 not-found", r.error === "not-found");
  }
  {
    const r = await A.resolveSelection({title: "普通歌", artist: "某人"}, {
      searchFn: async () => [track("ok", "普通歌", "某人")],
      probeFn: async () => true
    });
    t("probe 精确可播直接返回 primary", r.track && r.track.id === "ok" && r.fallback === false);
  }

  /* 氛围兜底（模型漏隐藏块时） */
  {
    t("inferMoodQuery 雨夜", A.inferMoodQuery("雨点敲着玻璃，小萌抱膝坐在窗边") === "雨夜 钢琴 纯音乐");
    t("inferMoodQuery 清晨早餐", A.inferMoodQuery("清晨巷口的早餐摊，豆浆热气腾腾") === "清晨 轻音乐 吉他");
    t("inferMoodQuery 旧照片", A.inferMoodQuery("她翻到一张泛黄的照片") === "回忆 钢琴 纯音乐");
    t("inferMoodQuery 兜底", A.inferMoodQuery("他们只是安静地坐着") .length > 0);
    const r = await A.resolveMood("雨夜窗边", {
      searchFn: async (q) => [track("m1", "雨夜钢琴", "p"), track("m2", "雨夜纯音乐", "q")],
      probeFn: async (tr) => tr.id === "m2"
    });
    t("resolveMood 选可播候选", r.track && r.track.id === "m2" && r.mode === "mood");
    const r2 = await A.resolveMood("雨夜", {searchFn: async () => [], probeFn: async () => true});
    t("resolveMood 空结果 not-found", r2.error === "not-found");
  }

  /* ================= 9. 导出完整性 ================= */
  const need = ["buildPrompt", "promptFor", "parseBlock", "stripBlock", "normalizeKey", "matchSelection",
    "loadAutoCfg", "saveAutoCfg", "setEnabled", "isLocked", "lock", "unlock", "shouldSwitch", "resolveSelection", "inferMoodQuery", "resolveMood"];
  t("导出全部 API", need.every(k => typeof A[k] === "function"));
  t("index.html 加载 rp/bgm_auto.js",
    fs.readFileSync(path.join(__dirname, "..", "www", "index.html"), "utf8").includes('<script src="rp/bgm_auto.js"></script>'));

  if(ORIG_LS_DESC) Object.defineProperty(globalThis, "localStorage", ORIG_LS_DESC);
  else delete globalThis.localStorage;
  console.log(`bgm_auto: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
