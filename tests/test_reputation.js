/* ⑦ 世界如何看你（声望/传闻）回归测试：
 * 纯逻辑（账本/档位/标记解析剥离/限幅/传闻上限/好感大幅变动同步/briefing/HUD HTML 转义）
 * + 接线源码断言（chat.js 注入与结算、wiring.js 好感同步、app_chat_hud.js chip/入口）
 * + 真实 wiring settleReply 集成（好感大幅变动同步成传闻）
 * 思想：每聊天键小账本，传闻文案优先于数值；不做全 NPC 网络传播。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c, detail) => { c ? pass++ : (fail++, console.log("FAIL:", n, detail || "")); };

function makeLs() {
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for (const k in m) delete m[k]; },
    _raw: m
  };
}
function makeCtx(ls) {
  const c = { localStorage: ls, console, Math, Date, JSON, Object, Array, String, Number, isFinite, parseInt };
  c.window = c; c.globalThis = c;
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(WWW + "/rp/worldsim.js", "utf8"), c, { filename: "rp/worldsim.js" });
  return c;
}

/* ---------- 1. 纯逻辑 ---------- */
{
  const ls = makeLs(), c = makeCtx(ls);
  const R = c.RP_REPUTATION, W = c.RP_WORLDSIM;
  t("模块导出齐全", !!(R && R.applyReply && R.renderPrompt && R.briefHTML && R.syncFavorRumor));
  t("存储键前缀 nd_reputation_", R.keyOf("nd_chat_r1_林黛玉") === "nd_reputation_nd_chat_r1_林黛玉");

  /* 档位边界 */
  t("档位：0 无名之辈", R.tierName(0) === "无名之辈");
  t("档位：19 无名之辈", R.tierName(19) === "无名之辈");
  t("档位：20 略有耳闻", R.tierName(20) === "略有耳闻");
  t("档位：40 小有名气", R.tierName(40) === "小有名气");
  t("档位：60 声名远扬", R.tierName(60) === "声名远扬");
  t("档位：80 名动一方", R.tierName(80) === "名动一方");
  t("档位：越界 999 钳 100 名动一方", R.clampRep(999) === 100 && R.tierName(999) === "名动一方");
  t("档位：负数钳 0", R.clampRep(-9) === 0 && R.tierOf(-5).index === 0);

  /* 标记解析（复用 worldsim.parseMarkers） */
  const mk = W.parseMarkers("她抬眼⟦声望+2⟧，又低声⟦声望+1⟧⟦传闻=林家丫头近日入了贾母的眼⟧");
  t("parseMarkers 声望累加", mk.repDelta === 3);
  t("parseMarkers 传闻字段", mk.rumor === "林家丫头近日入了贾母的眼");
  const mk2 = W.parseMarkers("⟦声望=60⟧⟦传闻=<b>坏</b>家伙>⟧");
  t("parseMarkers 声望=目标值", mk2.repSet === 60);
  t("parseMarkers 传闻剔尖括号并限长", mk2.rumor === "b坏/b家伙" && mk2.rumor.length <= 40);
  const mk3 = W.parseMarkers("⟦声望-1⟧");
  t("parseMarkers 声望负向", mk3.repDelta === -1);

  /* applyReply：落账 + 剥离 + 限幅 */
  const key = "nd_chat_r1_林黛玉";
  const r1 = R.applyReply(key, "她笑道⟦声望+1⟧，风声传开⟦传闻=园子里都在说你的好⟧。", {});
  t("applyReply 落账返回 changed", r1.changed === true && r1.delta === 1);
  t("applyReply 剥离两类标记", r1.clean === "她笑道，风声传开。", JSON.stringify(r1.clean));
  const st1 = R.get(key);
  t("applyReply 落盘分数 1 / 传闻 1 条", st1.rep === 1 && st1.rumors.length === 1 && st1.rumors[0].text === "园子里都在说你的好");

  const r2 = R.applyReply(key, "两人对饮⟦声望+99⟧。", {});
  t("单轮增量限幅 +3（99 被钳到 3）", r2.delta === 3 && R.get(key).rep === 4);
  const r3 = R.applyReply(key, "⟦声望+1⟧⟦声望+2⟧", {});
  t("多条累加 3 后仍单轮封顶 3", r3.delta === 3 && R.get(key).rep === 7);
  const r4 = R.applyReply(key, "⟦声望-99⟧", {});
  t("负向增量限幅 -3", r4.delta === -3 && R.get(key).rep === 4);
  R.applyDelta(key, -99, {manual: true});
  t("手动调整可到底并钳 0", R.get(key).rep === 0);
  const rset = R.applyReply(key, "⟦声望=60⟧", {});
  t("声望=N 也受单轮限幅（0→3 不是 60）", rset.delta === 3 && R.get(key).rep === 3);

  /* 传闻上限 3 + 相邻去重 + 文案优先 */
  R.addRumor(key, "传闻甲", "ai");
  R.addRumor(key, "传闻甲", "ai");
  const dedup = R.get(key).rumors.filter(x => x.text === "传闻甲").length;
  t("相邻重复传闻不重复记", dedup === 1);
  R.addRumor(key, "传闻乙", "ai");
  R.addRumor(key, "传闻丙", "ai");
  R.addRumor(key, "传闻丁", "ai");
  const list = R.get(key).rumors.map(x => x.text);
  t("最多保留最近 3 条（淘汰最旧）", list.length === 3 && list.join("|") === "传闻乙|传闻丙|传闻丁", list.join("|"));
  const longRumor = "长".repeat(80);
  R.addRumor(key, longRumor, "ai");
  t("传闻文案限长 40 字", R.get(key).rumors.slice(-1)[0].text.length === 40);

  /* renderPrompt：一行摘要，档位 + 最近传闻（文案优先，非裸数值） */
  const prompt = R.renderPrompt(key, {});
  const lines = prompt.split("\n");
  t("briefing 为一行摘要（仅前导换行）", lines.length === 2 && lines[0] === "" && lines[1].length > 0);
  t("briefing 含档位与最新传闻", prompt.includes(R.tierName(R.get(key).rep)) && prompt.includes("「" + "长".repeat(40) + "」"));
  t("briefing 教协议标记", prompt.includes("声望+1") && prompt.includes("传闻="));
  t("briefing 不裸露底账数字", !/声望：\d/.test(prompt) && !prompt.includes("分数"));

  /* briefHTML：挂世界状态条 chip，XSS 转义 */
  R.addRumor(key, '<img src=x onerror="window.__pwn=1">坊间', "ai");
  const html = R.briefHTML(key, {});
  t("chip 挂 simchip 且入口 repEditor", html.includes("simchip") && html.includes("repEditor()"));
  t("chip 含档位名", html.includes(R.tierName(R.get(key).rep)));
  t("chip 不含原样标签（XSS）", !html.includes("<img") && !html.includes("onerror=\"window"));
  /* 绕过 addRumor 直接落盘脏数据也必须转义 */
  const stDirty = R.get(key); stDirty.rumors.push({ text: '<script>bad</script>', src: "x", ts: 1 }); R.save(key, stDirty);
  const html2 = R.briefHTML(key, {});
  t("chip 对落盘脏传闻也转义", !html2.includes("<script>") && html2.includes("&lt;script&gt;"));
  t("briefHTML 空态人话：尚无传闻不报错", (function () { const h = R.briefHTML("other_chat", {}); return h.includes("simchip") && !h.includes("undefined"); })());

  /* disabled 开关 */
  c.getRpCfg = () => ({ reputation: false });
  t("reputation=false 时 renderPrompt/briefHTML 不输出", R.renderPrompt(key, {}) === "" && R.briefHTML(key, {}) === "");
  t("禁用时 applyReply 原样透传", R.applyReply("off_chat", "好⟦声望+1⟧", {}).clean === "好⟦声望+1⟧");
  t("禁用时好感大变动不落传闻账本", R.syncFavorRumor("off_fav", "林黛玉", 6, 20) === false && !R.get("off_fav"));
  delete c.getRpCfg;

  /* 与 worldsim.applyReply 串接：声望标记由本模块剥离，其余留给世界模拟 */
  const rSplit = R.applyReply("split_chat", "雨落⟦声望+1⟧，天色⟦天气=雨⟧。", {});
  t("applyReply 只剥声望/传闻标记", rSplit.clean === "雨落，天色⟦天气=雨⟧。", JSON.stringify(rSplit.clean));
  const wRes = W.applyReply("split_chat", rSplit.clean, {});
  t("worldsim.applyReply 再剥其余标记", wRes.clean === "雨落，天色。" && c.RP_WORLDSIM.get("split_chat").wx === 3);

  /* 好感大幅变动同步成传闻 */
  const favKey = "fav_chat";
  t("好感 +2（小幅）不同步传闻", R.syncFavorRumor(favKey, "林黛玉", 2, 12) === false && !R.get(favKey));
  t("好感 +5 同步成正面传闻", R.syncFavorRumor(favKey, "林黛玉", 5, 20) === true);
  t("好感传闻含角色名与文案", /林黛玉/.test(R.get(favKey).rumors.slice(-1)[0].text) && /亲近/.test(R.get(favKey).rumors.slice(-1)[0].text));
  t("好感 -6 同步成负面传闻", R.syncFavorRumor(favKey, "林黛玉", -6, 5) === true && /嫌隙/.test(R.get(favKey).rumors.slice(-1)[0].text));
  t("好感传闻同样受 3 条上限", (function () {
    R.syncFavorRumor(favKey, "甲", 5, 50); R.syncFavorRumor(favKey, "乙", 5, 50); R.syncFavorRumor(favKey, "丙", 5, 50);
    return R.get(favKey).rumors.length === 3;
  })());
}

/* ---------- 2. 接线源码断言 ---------- */
{
  const index = fs.readFileSync(WWW + "/index.html", "utf8");
  const worldsimSrc = fs.readFileSync(WWW + "/rp/worldsim.js", "utf8");
  const chatSrc = fs.readFileSync(WWW + "/rp/chat.js", "utf8");
  const wiringSrc = fs.readFileSync(WWW + "/rp/wiring.js", "utf8");
  const hudSrc = fs.readFileSync(WWW + "/js/app_chat_hud.js", "utf8");
  t("RP_REPUTATION 定义在既有静态脚本 worldsim.js（无新静态 script）", worldsimSrc.includes("var RP_REPUTATION = (function(){"));
  t("index.html 未新增 reputation 静态脚本", !/rp\/reputation\.js/.test(index));
  t("index.html 未重复引入 worldsim.js", (index.match(/src="rp\/worldsim\.js"/g) || []).length === 1);
  t("chat.js briefing 注入声望摘要", chatSrc.includes("RP_REPUTATION.renderPrompt(wsId, wsHint)"));
  t("chat.js 回复结算前解析声望/传闻标记", chatSrc.includes("RP_REPUTATION.applyReply(wsId, reply, wsHint)"));
  t("chat.js 声望结算顺序不依赖世界模拟开关（先声望后世界）",
    chatSrc.indexOf("RP_REPUTATION.applyReply(wsId, reply, wsHint)") < chatSrc.indexOf("RP_WORLDSIM.applyReply(wsId, reply, wsHint)"));
  t("wiring.js 好感大变动同步传闻", wiringSrc.includes("syncFavorRumor(_repKey, ch.name, ch.delta, ch.total)"));
  t("app_chat_hud.js 世界状态条挂声望 chip", hudSrc.includes("RP_REPUTATION.briefHTML(simChatKey(), simHint())") && hudSrc.includes("stageChip + repChip"));
  t("app_chat_hud.js 界面入口 repEditor", hudSrc.includes("window.repEditor = ()=>") && hudSrc.includes("window.repAdjust = (d)=>"));
  t("chip 点击事件用固定字符串（无插值拼 onclick）", /onclick="event\.stopPropagation\(\);repEditor\(\)"/.test(worldsimSrc));
}

/* ---------- 3. 真实 wiring settleReply 集成（好感大幅变动→传闻落账） ---------- */
const store = {};
global.localStorage = {
  getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem(k, v) { store[k] = String(v); },
  removeItem(k) { delete store[k]; }
};
global.createZoneStore = require("../www/rp/zonestore.js").createZoneStore;
global.createFavorEngine = require("../www/rp/status.js").createFavorEngine;
global.createTurnOrchestrator = require("../www/rp/onturn.js").createTurnOrchestrator;
global.createActionManager = require("../www/rp/action.js").createActionManager;
global.createArtStage = require("../www/rp/art.js").createArtStage;
global.createCgGallery = require("../www/rp/cg.js").createCgGallery;
global.createCheck = require("../www/rp/check.js").createCheck;
global.createDiary = require("../www/rp/diary.js").createDiary;
global.createSceneManager = require("../www/rp/scene.js").createSceneManager;
global.createNotificationCenter = require("../www/rp/system.js").createNotificationCenter;
global.RP_BEATS = require("../www/rp/beats.js");
global.RP_ADJUDICATE = require("../www/rp/adjudicate.js");
{
  const c = makeCtx({ getItem: k => global.localStorage.getItem(k), setItem: (k, v) => global.localStorage.setItem(k, v), removeItem: k => global.localStorage.removeItem(k) });
  global.RP_REPUTATION = c.RP_REPUTATION;
  const W = require("../www/rp/wiring.js");
  (async () => {
    let r = await W.settleReply("她把茶推过来。\n<status> 好感: +2 </status>", { runId: "rep_r1", name: "林黛玉" });
    t("集成：好感 +2 不产生传闻", r.favorChanges.length === 1 && !global.RP_REPUTATION.get(global.RP_REPUTATION.chatKeyOf("rep_r1", "林黛玉")), JSON.stringify(r.favorChanges));
    r = await W.settleReply("雨声里她握住你的手。\n<status> 好感: +5 </status>", { runId: "rep_r1", name: "林黛玉" });
    const st = global.RP_REPUTATION.get(global.RP_REPUTATION.chatKeyOf("rep_r1", "林黛玉"));
    t("集成：好感 +5 同步一条正面传闻", r.favorChanges.length === 1 && !!st && st.rumors.length === 1 && /亲近/.test(st.rumors[0].text) && /林黛玉/.test(st.rumors[0].text));
    t("集成：好感传闻落 localStorage 账本键", Object.keys(store).some(k => k.indexOf("nd_reputation_") === 0));
    r = await W.settleReply("争执之后她拂袖而去。\n<status> 好感: -5 </status>", { runId: "rep_r1", name: "林黛玉" });
    const st2 = global.RP_REPUTATION.get(global.RP_REPUTATION.chatKeyOf("rep_r1", "林黛玉"));
    t("集成：好感 -5 同步负面传闻", r.favorChanges.length === 1 && st2.rumors.length === 2 && /嫌隙/.test(st2.rumors[1].text));
    console.log(`reputation: ${pass} pass, ${fail} fail`);
    process.exit(fail ? 1 : 0);
  })();
}
