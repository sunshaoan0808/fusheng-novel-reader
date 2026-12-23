/* heartbeat 骰子口径（2026-12-12）：主动消息先掷 d10，1-3 沉默；4-5 问候；
 * 6-7 约定跟进；8-9 未完待续；10 同修复习。素材缺失回退问候。
 * 覆盖：骰面映射、类型回退、掷空不调模型且清零轮次、typed prompt 注入素材/场景、
 * 旧行为（不传 dice）保持不变。修前红：没有 rollDice/chooseType/renderTypedPrompt。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore() {
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for (const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length() { return Object.keys(m).length; }
  };
}
function load() {
  const store = mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout() {}, localStorage: store };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of [...STUDY_FILES, "rp/heartbeat.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return { store, ctx, HB: ctx.RP_HB };
}

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; }
  catch (e) { fail++; console.log("FAIL:", name, "—", e.message); }
};
const face = n => (n - 0.5) / 10; /* 稳定命中第 n 面 */

t("rollDice：d10 面位对应沉默/四类消息", () => {
  const { HB } = load();
  assert.equal(HB.rollDice(() => face(1)).send, false);
  assert.equal(HB.rollDice(() => face(3)).send, false);
  assert.equal(HB.rollDice(() => face(4)).type, "greeting");
  assert.equal(HB.rollDice(() => face(5)).type, "greeting");
  assert.equal(HB.rollDice(() => face(6)).type, "promise");
  assert.equal(HB.rollDice(() => face(7)).type, "promise");
  assert.equal(HB.rollDice(() => face(8)).type, "continuation");
  assert.equal(HB.rollDice(() => face(9)).type, "continuation");
  assert.equal(HB.rollDice(() => face(10)).type, "study");
  assert.equal(HB.rollDice(() => 2).die, 10, "越界值钳制到最后一面");
});

t("chooseType：缺素材回退问候，不硬凑类型", () => {
  const { HB } = load();
  assert.equal(HB.chooseType(HB.rollDice(() => face(6)), {}), "greeting");
  assert.equal(HB.chooseType(HB.rollDice(() => face(8)), {}), "greeting");
  assert.equal(HB.chooseType(HB.rollDice(() => face(10)), {}), "greeting");
  assert.equal(HB.chooseType(HB.rollDice(() => face(6)), { promises: ["甲"] }), "promise");
  assert.equal(HB.chooseType(HB.rollDice(() => face(8)), { continuation: "上回说到" }), "continuation");
  assert.equal(HB.chooseType(HB.rollDice(() => face(10)), { study: "到期复习" }), "study");
  assert.equal(HB.chooseType(HB.rollDice(() => face(1)), { promises: ["甲"] }), "");
  assert(HB.TYPE_NAMES.promise.indexOf("约定") >= 0);
});

t("掷空：不调用模型，不产生消息，轮次清零并落日志", async () => {
  const { HB } = load();
  HB.saveCfg(Object.assign(HB.getCfg(), { roundsSince: 9 }));
  let called = 0;
  const r = await HB.runCheck({
    charName: "林黛玉", hist: [{ role: "user", content: "你好", ts: 1 }],
    dice: true, rng: () => face(2),
    complete: async () => { called++; return '{"need":true,"message":"不该出现"}'; }
  });
  assert.equal(r.ok, true);
  assert.equal(r.send, false);
  assert.equal(r.need, false);
  assert.equal(r.die, 2);
  assert.equal(r.type, "");
  assert.equal(called, 0, "骰子说不发就不花模型调用");
  const c = HB.getCfg();
  assert.equal(c.roundsSince, 0);
  assert.equal(c.log[c.log.length - 1].skipped, "dice");
  assert.equal(c.log[c.log.length - 1].die, 2);
});

t("掷中约定：typed prompt 带约定素材，返回类型/骰面/投递标志", async () => {
  const { HB } = load();
  let prompt = "";
  const r = await HB.runCheck({
    charName: "林黛玉", hist: [{ role: "user", content: "我明天要去桥头", ts: 1 }],
    dice: true, rng: () => face(6),
    material: { promises: ["明天酉时在桥头见"] },
    complete: async (cfg, ms) => { prompt = ms[0].content; return '{"need":true,"message":"酉时桥头，别失约。"}'; }
  });
  assert.equal(r.ok, true);
  assert.equal(r.need, true);
  assert.equal(r.send, true);
  assert.equal(r.die, 6);
  assert.equal(r.type, "promise");
  assert(prompt.indexOf("约定跟进") >= 0, "typed prompt 类型");
  assert(prompt.indexOf("明天酉时在桥头见") >= 0, "约定素材");
  assert(prompt.indexOf("只输出一个 JSON") >= 0);
});

t("掷中同修：沿用 studyInjection 文本与回传 study 入口", async () => {
  const { HB } = load();
  let prompt = "";
  const r = await HB.runCheck({
    charName: "林黛玉", hist: [], now: 1,
    dice: true, rng: () => face(10),
    studyText: "【到期复习】还有 2 张复习闪卡到期了。",
    complete: async (cfg, ms) => { prompt = ms[0].content; return '{"need":true,"message":"那两张卡，今晚要不要一起过？"}'; }
  });
  assert.equal(r.type, "study");
  assert(prompt.indexOf("同修复习") >= 0);
  assert(prompt.indexOf("到期复习") >= 0);
  assert(r.study && r.study.due === 2, "回传待复习入口");
});

t("非同修类型不读取/不消耗同修摘要", async () => {
  const { HB } = load();
  let prompt = "";
  const r = await HB.runCheck({
    charName: "林黛玉", hist: [], now: 1,
    dice: true, rng: () => face(8),
    material: { promises: ["桥头见"] },
    studyText: "【到期复习】还有 2 张复习闪卡到期了。",
    complete: async (cfg, ms) => { prompt = ms[0].content; return '{"need":true,"message":"桥头见。"}'; }
  });
  assert.equal(r.type, "promise");
  assert.equal(r.study, null, "约定消息不挂同修入口");
  assert(prompt.indexOf("到期复习") < 0, "不把同修摘要塞进约定 prompt");
});

t("场景线：typed prompt 带当前场景，消息接在原会话上", async () => {
  const { HB } = load();
  let prompt = "";
  const r = await HB.runCheck({
    charName: "林黛玉", hist: [{ role: "assistant", content: "雨还没停。", ts: 1 }],
    dice: true, rng: () => face(4),
    sceneText: "地点：潇湘馆；时段：night；天气：rain",
    complete: async (cfg, ms) => { prompt = ms[0].content; return '{"need":true,"message":"雨声小了，你还在吗？"}'; }
  });
  assert.equal(r.type, "greeting");
  assert(prompt.indexOf("【当前场景】") >= 0);
  assert(prompt.indexOf("潇湘馆") >= 0);
  assert(prompt.indexOf("接着当时的场景") >= 0 || prompt.indexOf("场景线") >= 0);
});

t("旧调用（不传 dice）保持原行为，不掷骰", async () => {
  const { HB } = load();
  const r = await HB.runCheck({
    charName: "林黛玉", hist: [{ role: "user", content: "你好", ts: 1 }],
    complete: async () => '{"need":true,"message":"想你了"}'
  });
  assert.equal(r.ok, true);
  assert.equal(r.need, true);
  assert.equal(r.die, 0);
  assert.equal(r.type, "");
});

t("接线：App 侧只在前台用骰子，且投递回原会话", () => {
  const hb = fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8");
  const plot = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  assert(/dice:\s*true/.test(hb), "hbAfterSend/检查一次走骰子");
  assert(/dice:\s*true/.test(plot), "ambientOnOpen 走骰子");
  assert(/saveHist\(target\.key/.test(hb), "主动消息写回目标会话历史");
  assert(/proactive:\s*true/.test(hb) && /hbType/.test(hb), "渲染层可识别主动消息与类型");
});

console.log(`heartbeat_dice: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
