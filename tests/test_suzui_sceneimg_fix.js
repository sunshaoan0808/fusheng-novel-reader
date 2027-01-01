"use strict";
/* 宿醉场景配图三问题回归（2026-12-15）：
 * 1) 人物锚点注入性别/年龄/纹身位置，不再 40 字截断；翻译提示保留性别/纹身；免费通道 seedKey 稳定。
 * 2) 后续无场景标记的回复沿用上一张场景卡上下文，自动配图不中断。
 * 3) 开场白无场景卡时用在场名单兜底并强制触发自动配图。
 * 测试根目录可用 ROOT 覆盖（用于旧代码红验证）。 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = process.env.ROOT || process.cwd();
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let n = 0, fails = 0;
const run = async (name, fn) => {
  try { await fn(); n++; console.log("ok -", name); }
  catch (e) { fails++; console.log("FAIL -", name, "::", (e && e.message) || e); }
};
const t = (name, fn) => run(name, fn);

function loadSceneimg(extra) {
  const ctx = { console, Date, setTimeout, clearTimeout, Promise, Math, String, Object, Array, JSON };
  Object.assign(ctx, extra || {});
  vm.createContext(ctx);
  vm.runInContext(R("www/rp/sceneimg.js"), ctx);
  return vm.runInContext("RP_SCENEIMG", ctx);
}
const cards = JSON.parse(R("www/data/rp_cards_suzui_after.json"));
const cardOf = (nm) => cards.find((c) => c.name === nm);

function loadRundata(opts) {
  const S = loadSceneimg({ getRpCfg: opts.getRpCfg });
  const calls = [];
  S.autoSceneImage = async (args) => { calls.push(args); return "https://image.pollinations.ai/test"; };
  const store = opts.store || {};
  const histCache = opts.histCache || {};
  const win = { __DATA__: { rp_cards: { suzui_after: cards }, runs: { suzui_after: { novel: "宿醉" } } } };
  const ctx = {
    console, Date, setTimeout, clearTimeout, Promise, Set, Object, Array, String, Math, JSON,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    },
    document: { getElementById: () => null, createElement: () => ({}), body: { appendChild: () => {} } },
    window: win,
    RP_SCENEIMG: S,
    CHAT: opts.CHAT || { mode: "single", runId: "suzui_after", name: "夏文嘉" },
    getCfg: () => ({}),
    getRpCfg: opts.getRpCfg,
    chatHistKey: () => opts.k || "nd_chat_suzui_after_夏文嘉",
    getHist: k => histCache[k].slice(),
    getHistSafe: (k) => (histCache[k] || []).slice(),
    saveHist: (k, h) => { histCache[k] = h.slice(); },
    renderChat: () => {},
    portraitCardFor: (runId, nm) => cardOf(nm) || null,
    RP_TRAVERSE: opts.RP_TRAVERSE || { get: () => ({ worldKind: "book", worldId: "suzui_after" }) },
    RP_PLOTRUN: opts.RP_PLOTRUN || { load: () => ({ runId: "suzui_after", stageId: "stage-00" }), stageActorsOf: () => ["夏文嘉", "母亲"] },
    RP_LAZY: { ensureRun: async () => {} },
    runReady: () => true
  };
  vm.createContext(ctx);
  vm.runInContext(R("www/rp/sceneimg.js"), ctx);
  ctx.RP_SCENEIMG = S;
  vm.runInContext(R("www/js/app_rundata.js"), ctx);
  win.shrinkImgForStore = async (u) => u;
  win.markFreshImg = () => {};
  win.capChatImgs = () => {};
  return { S, win, calls, histCache, ctx };
}

(async () => {
/* ---------- 问题 1：人物锚点 / prompt / seed ---------- */
await t("characterAnchor: 宿醉男女主注入性别/年龄/纹身位置", () => {
  const S = loadSceneimg();
  assert.strictEqual(typeof S.characterAnchor, "function");
  const male = S.characterAnchor(cardOf("夏文嘉").fields);
  const female = S.characterAnchor(cardOf("母亲").fields);
  assert.ok(male.includes("性别：男"), male);
  assert.ok(male.includes("红发"), male);
  assert.ok(male.includes("右肩胛骨") && male.includes("蝴蝶纹身"), male);
  assert.ok(female.includes("性别：女"), female);
  assert.ok(female.includes("右肩胛骨") && female.includes("卡罗拉玫瑰"), female);
  assert.ok(!/[「」]/.test(male) && !/\(ch\d/.test(male), "不应带原文引句/证据编号");
});

await t("buildPrompt: 锚点不截断、位于画面之后且带硬约束", () => {
  const S = loadSceneimg();
  const aMale = S.characterAnchor(cardOf("夏文嘉").fields);
  const aFemale = S.characterAnchor(cardOf("母亲").fields);
  const p = S.buildPrompt(
    { place: "客厅", period: "night", weather: "rain", present: ["夏文嘉", "母亲"], diary: "他抬头看她，母亲坐在沙发上" },
    { appearance: { "夏文嘉": aMale, "母亲": aFemale } });
  assert.ok(p.includes("夏文嘉（" + aMale.slice(0, 320) + "）"), "男主锚点应完整注入");
  assert.ok(p.includes("性别：男") && p.includes("性别：女"));
  assert.ok(p.includes("右肩胛骨蝴蝶纹身") && p.includes("右肩胛骨纹卡罗拉玫瑰"));
  assert.ok(p.indexOf("在场：") > p.indexOf("画面："), "人物锚点应在画面描述之后");
  assert.ok(p.includes("人物设定优先于画面描述"), "应有防冲淡硬约束");
});

await run("translatePrompt: 英文改写提示明确要求保留性别/纹身", async () => {
  let seen = "";
  const S = loadSceneimg({ RP_NET: { complete: async (cfg, msgs) => {
    seen = msgs[0].content;
    return "A living room at night, a young man with red hair, a woman with a rose tattoo on right shoulder blade, cinematic illustration";
  } } });
  const en = await S.translatePrompt({}, "场景插画。地点：客厅。在场：夏文嘉（性别：男）。母亲（性别：女；外貌：右肩胛骨纹卡罗拉玫瑰）。");
  assert.ok(/gender/i.test(seen) && /tattoo/i.test(seen), "翻译提示需明确保留性别/纹身");
  assert.ok(en.includes("living room"));
});

await run("autoSceneImage: seedKey 稳定 seed，不同人物不同 seed", async () => {
  let now = 1000;
  const S = loadSceneimg({ Date: { now: () => now } });
  const a = await S.autoSceneImage({ cfg: {}, scene: { place: "客厅" }, seedKey: "suzui_after|夏文嘉|母亲" });
  now = 9000;
  const b = await S.autoSceneImage({ cfg: {}, scene: { place: "客厅" }, seedKey: "suzui_after|夏文嘉|母亲" });
  const seedOf = (u) => (/[?&]seed=(\d+)/.exec(u) || [])[1];
  assert.ok(seedOf(a) && seedOf(a) === seedOf(b), "同 seedKey 应得稳定 seed（a=" + seedOf(a) + " b=" + seedOf(b) + "）");
  const c = await S.autoSceneImage({ cfg: {}, scene: { place: "客厅" }, seedKey: "suzui_after|林黛玉" });
  assert.notStrictEqual(seedOf(c), seedOf(a));
});

/* ---------- 问题 2：后续回复无场景标记仍自动配图（沿用上一场景） ---------- */
await run("后续无场景标记回复：沿用场景上下文并触发自动配图（带性别/纹身锚点）", async () => {
  const cfg = () => ({ sceneAuto: true, sceneAutoMode: "scene", sceneAutoEvery: 3 });
  const { win, calls, histCache } = loadRundata({ getRpCfg: cfg, k: "nd_chat_suzui_after_夏文嘉" });
  const hist = [
    { mid: "m1", role: "assistant", content: "开场", scene: { place: "客厅", present: ["夏文嘉", "母亲"] } },
    { mid: "m2", role: "user", content: "继续。" },
    { mid: "m3", role: "assistant", content: "他笑了笑，把西瓜放在桌上。" }
  ];
  histCache["nd_chat_suzui_after_夏文嘉"] = hist;
  win.autoSceneImgsAfterSend("nd_chat_suzui_after_夏文嘉", hist, 2);
  await new Promise((r) => setTimeout(r, 30));
  const m = hist[2];
  assert.ok(m.scene && m.scene.place === "客厅", "应沿用上一张场景卡地点");
  assert.ok(Array.isArray(m.scene.present) && m.scene.present.includes("夏文嘉") && m.scene.present.includes("母亲"));
  assert.strictEqual(m.scene.autoTried, 1);
  assert.strictEqual(calls.length, 1, "无场景标记的后续回复也应触发自动配图");
  const ap = calls[0].appearance || {};
  assert.ok(ap["夏文嘉"] && ap["夏文嘉"].includes("性别：男") && ap["夏文嘉"].includes("右肩胛骨"), JSON.stringify(ap));
  assert.ok(ap["母亲"] && ap["母亲"].includes("性别：女") && ap["母亲"].includes("卡罗拉玫瑰"), JSON.stringify(ap));
  assert.strictEqual(calls[0].seedKey, "suzui_after|夏文嘉|母亲");
});

/* ---------- 问题 3：开场白无场景卡也自动配图（强制触发 + 在场兜底） ---------- */
await run("开场白：补场景卡并强制自动配图", async () => {
  const cfg = () => ({ sceneAuto: true, sceneAutoMode: "turns", sceneAutoEvery: 3 });
  const { win, calls, histCache } = loadRundata({ getRpCfg: cfg, k: "nd_chat_suzui_after_夏文嘉" });
  const hist = [{ mid: "o1", role: "assistant", content: "傍晚的楼道里，一个刚染了红发的青年抱着西瓜上楼。" }];
  histCache["nd_chat_suzui_after_夏文嘉"] = hist;
  win.autoSceneImgsAfterSend("nd_chat_suzui_after_夏文嘉", hist, 0, { opening: true, force: true });
  await new Promise((r) => setTimeout(r, 30));
  const m = hist[0];
  assert.ok(m.scene && m.scene.place === "开场", "开场白应补出场景卡");
  assert.ok(m.scene.present.includes("夏文嘉"), "开场在场应含当前角色");
  assert.strictEqual(m.scene.autoTried, 1);
  assert.strictEqual(calls.length, 1, "开场白应强制触发自动配图（即使每N轮模式）");
  assert.ok(calls[0].appearance["夏文嘉"].includes("性别：男"));
});

/* ---------- 追加：穿越/走原著线开场白（第一幕）自动配图 + 落盘目标 ---------- */
await run("穿越开场白：从本幕演员取在场与锚点，自动配图并挂回开场消息", async () => {
  const cfg = () => ({ sceneAuto: true, sceneAutoMode: "scene", sceneAutoEvery: 3 });
  const k = "nd_travchat_t1";
  const { win, calls, histCache } = loadRundata({
    getRpCfg: cfg, k,
    CHAT: { mode: "traverse", travId: "t1" },
    RP_TRAVERSE: { get: () => ({ worldKind: "book", worldId: "suzui_after", plotrunId: "pr1", charName: "夏文嘉" }) },
    RP_PLOTRUN: { load: () => ({ runId: "suzui_after", stageId: "stage-00" }), stageActorsOf: () => ["夏文嘉", "母亲"] }
  });
  const hist = [{ mid: "to1", role: "assistant", content: "你睁开眼，客厅里母亲正蹲着摆弄扫地机器人。" }];
  histCache[k] = hist;
  win.autoSceneImgsAfterSend(k, hist, 0, { opening: true, force: true });
  await new Promise((r) => setTimeout(r, 50));
  const m = hist[0];
  assert.ok(m.scene && m.scene.place === "开场", "穿越开场应补场景卡");
  assert.ok(m.scene.present.includes("夏文嘉") && m.scene.present.includes("母亲"), JSON.stringify(m.scene));
  assert.strictEqual(calls.length, 1, "穿越开场应自动配图");
  assert.ok(calls[0].appearance["夏文嘉"].includes("性别：男"));
  assert.ok(calls[0].appearance["母亲"].includes("右肩胛骨纹卡罗拉玫瑰"));
  assert.strictEqual(calls[0].seedKey, "suzui_after|夏文嘉|母亲");
  assert.strictEqual(m.scene.img, "https://image.pollinations.ai/test", "生成的图应挂回开场消息");
});

await run("群聊开场白：自动配图并带成员锚点", async () => {
  const cfg = () => ({ sceneAuto: true, sceneAutoMode: "turns", sceneAutoEvery: 3 });
  const k = "nd_group_suzui_after_夏文嘉_母亲";
  const { win, calls, histCache } = loadRundata({
    getRpCfg: cfg, k,
    CHAT: { mode: "group", runId: "suzui_after", members: ["夏文嘉", "母亲"] }
  });
  const hist = [{ mid: "go1", role: "assistant", speaker: "母亲", content: "客厅只开了盏落地灯。" }];
  histCache[k] = hist;
  win.autoSceneImgsAfterSend(k, hist, 0, { opening: true, force: true });
  await new Promise((r) => setTimeout(r, 50));
  const m = hist[0];
  assert.ok(m.scene && m.scene.present.includes("夏文嘉") && m.scene.present.includes("母亲"));
  assert.strictEqual(calls.length, 1);
  assert.ok(calls[0].appearance["夏文嘉"].includes("性别：男"));
  assert.ok(calls[0].appearance["母亲"].includes("性别：女"));
});

await run("穿越场景有显式在场时，不把同幕演员全塞进配图（无关爸爸不再每次出现）", async () => {
  const cfg = () => ({ sceneAuto: true, sceneAutoMode: "scene", sceneAutoEvery: 3 });
  const k = "nd_travchat_t2";
  const { win, calls, histCache } = loadRundata({
    getRpCfg: cfg, k,
    CHAT: { mode: "traverse", travId: "t2" },
    RP_TRAVERSE: { get: () => ({ worldKind: "book", worldId: "suzui_after", plotrunId: "pr2", charName: "珂珂" }) },
    RP_PLOTRUN: { load: () => ({ runId: "suzui_after", stageId: "stage-00" }), stageActorsOf: () => ["妈妈", "珂珂", "爸爸", "后娘"] }
  });
  const hist = [{ mid: "t2m1", role: "assistant", content: "客厅里只有妈妈和我。", scene: { place: "客厅", period: "night", present: ["妈妈"] } }];
  histCache[k] = hist;
  win.autoSceneImgsAfterSend(k, hist, 0, { opening: true, force: true });
  await new Promise((r) => setTimeout(r, 50));
  const m = hist[0];
  assert.deepStrictEqual(m.scene.present, ["妈妈"], JSON.stringify(m.scene.present));
  assert.ok(!calls[0].scene.present.includes("爸爸"), "爸爸不在场不应被配图带上");
  assert.strictEqual(calls[0].seedKey, "suzui_after|妈妈");
});

await run("局部场景标记（只有天气）继承上一张地点/在场，场景卡与配图不丢信息", async () => {
  const cfg = () => ({ sceneAuto: true, sceneAutoMode: "scene", sceneAutoEvery: 3 });
  const k = "nd_travchat_t3";
  const { win, calls, histCache } = loadRundata({
    getRpCfg: cfg, k,
    CHAT: { mode: "traverse", travId: "t3" },
    RP_TRAVERSE: { get: () => ({ worldKind: "book", worldId: "suzui_after", plotrunId: "pr3", charName: "珂珂" }) },
    RP_PLOTRUN: { load: () => ({ runId: "suzui_after", stageId: "stage-00" }), stageActorsOf: () => ["妈妈", "珂珂", "爸爸", "后娘"] }
  });
  const hist = [
    { mid: "t3m1", role: "assistant", content: "客厅里只有妈妈。", scene: { place: "客厅", period: "night", present: ["妈妈"] } },
    { mid: "t3m2", role: "assistant", content: "窗外下起雨。", scene: { weather: "rain" } }
  ];
  histCache[k] = hist;
  win.autoSceneImgsAfterSend(k, hist, 1, { opening: true, force: true });
  await new Promise((r) => setTimeout(r, 50));
  const m = hist[1];
  assert.strictEqual(m.scene.weather, "rain");
  assert.strictEqual(m.scene.place, "客厅");
  assert.deepStrictEqual(m.scene.present, ["妈妈"]);
  assert.strictEqual(calls[0].seedKey, "suzui_after|妈妈");
});

await t("单聊 CHAT 缺 mode 字段（深链/恢复路径）仍补当前角色在场", () => {
  const cfg = () => ({ sceneAuto: true, sceneAutoMode: "scene", sceneAutoEvery: 3 });
  const { win, calls, histCache } = loadRundata({
    getRpCfg: cfg,
    CHAT: { runId: "suzui_after", name: "夏文嘉" }
  });
  const k = "nd_chat_suzui_after_夏文嘉";
  const hist = [{ mid: "n1", role: "assistant", content: "他抱着西瓜上楼。" }];
  histCache[k] = hist;
  win.autoSceneImgsAfterSend(k, hist, 0, { opening: true, force: true });
  assert.ok(hist[0].scene && hist[0].scene.present.includes("夏文嘉"));
});

await t("pin: 单聊/穿越/群聊开场路径均接入自动配图触发", () => {
  const core = R("www/js/app_chat_core.js");
  const app = R("www/app.js");
  const grp = R("www/js/app_group.js");
  const hits = (s) => (s.match(/autoSceneImgsAfterSend\(k, _oh, _oh\.length-1, \{opening:true, force:true\}\)/g) || []).length;
  assert.ok(hits(core) >= 2, "单聊指定开场与 greeting 两条路径都要触发");
  assert.ok(hits(app) >= 1, "穿越/走原著线开场路径要触发");
  assert.ok(hits(grp) >= 1, "群聊开场路径要触发");
  assert.ok(core.includes('mid:(typeof nextMsgId==="function"?nextMsgId()'), "开场消息需带 mid");
  assert.ok(app.includes('const _openMsg = {mid:(typeof nextMsgId==="function"?nextMsgId()'), "穿越开场消息需带 mid");
});

console.log("\n" + n + " 项通过, " + fails + " 项失败");
if (fails) process.exit(1);
})().catch((e) => { console.error("FAIL:", e && e.stack || e); process.exit(1); });
