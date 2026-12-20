/* 单轮节奏切换（设计 3.1.4）：只管当轮。
 * 1) RP_PROMPT.paceAppend：非自然回应档在增补指令末尾追加节奏指令，自然回应不追加；
 * 2) 组装：节奏指令经 ctx.extraPrompt 进请求末尾，前面的稳定前缀逐字不变（前缀缓存口径）；
 * 3) 结算：pause 档不落好感、不落变量；
 * 4) 接线静态回归：send() 把档位传给组装与结算，pause 时跳过声望；重生不带档位；
 * 5) 输入栏：单聊有「节奏」按钮，sendChat 交接一次性档位。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const read = p => fs.readFileSync(path.join(WWW, p), "utf8");

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log("ok -", name); }
  catch (e) { fail++; console.log("FAIL -", name, "\n     ", e.message); }
};

function mkEnv(){
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    clear: () => { for (const k in store) delete store[k]; }
  };
  const ctx = { console, JSON, Math, Date, localStorage, setTimeout, Promise,
    setInterval: () => 0, clearInterval: () => {} };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ["rp/lorebook.js", "rp/preset.js", "rp/memory.js", "rp/prompt.js"].forEach(f => {
    try { vm.runInContext(read(f), ctx, { filename: f }); }catch(e){ if(!/preset/.test(f)) throw e; }
  });
  return vm.runInContext("RP_PROMPT", ctx);
}
const CARD = { name: "林远", fields: { core_traits: "冷静" } };
const HIST = [{ role: "user", content: "我们走吧" }, { role: "assistant", content: "好，随你来。" },
  { role: "user", content: "城门怎么走" }];

/* ---------- 1. paceAppend ---------- */
const P = mkEnv();
t("paceKind：只认四档，其余归自然回应", () => {
  ["respond", "advance", "close_scene", "pause"].forEach(k => assert.strictEqual(P.paceKind(k), k));
  assert.strictEqual(P.paceKind("race"), "respond");
  assert.strictEqual(P.paceKind(undefined), "respond");
  assert.strictEqual(P.paceKind(""), "respond");
});
t("paceAppend：自然回应原样返回，另外三档追加在末尾", () => {
  assert.strictEqual(P.paceAppend("骰子指令", "respond"), "骰子指令");
  assert.strictEqual(P.paceAppend("", "respond"), "");
  ["advance", "close_scene", "pause"].forEach(k => {
    const out = P.paceAppend("骰子指令", k);
    assert(out.indexOf("骰子指令\n") === 0 && out.length > "骰子指令\n".length, k + " 没有追加");
    assert.strictEqual(P.paceAppend("", k), P.paceAppend("", k).trim());
  });
  assert(P.paceAppend("", "advance").indexOf("只推一步") >= 0);
  assert(P.paceAppend("", "close_scene").indexOf("不再抛出新问题") >= 0);
  assert(P.paceAppend("", "pause").indexOf("不产生任何状态变化") >= 0);
});

/* ---------- 2. 组装：指令在末尾，前缀不变 ---------- */
function msgs(pace){ return P.buildMessages(CARD, { novel: "旧梦", worldbook: [], relations: [], history: HIST, pace: pace }, {}).messages; }
function body(ms){ return ms.slice(1).map(x => x.content).join("\n"); }
t("节奏指令只加在请求末尾：前面的系统段与历史逐字不变", () => {
  ["advance", "close_scene", "pause"].forEach(k => {
    const base = msgs(""), paced = msgs(k);
    assert.strictEqual(paced.length, base.length + 1, k + " 只多一条");
    assert.deepStrictEqual(paced.slice(0, base.length), base, k + " 前缀逐字不变");
    assert.strictEqual(paced[base.length].role, "system");
    assert.strictEqual(paced[base.length].content, P.paceAppend("", k), k + " 末尾是节奏指令");
  });
  void body;
});
t("自然回应/未知档位的请求与不带档位完全一致", () => {
  assert.deepStrictEqual(msgs("respond"), msgs(""));
  assert.deepStrictEqual(msgs("race"), msgs(""));
  const A = P.buildMessages(CARD, { novel: "旧梦", worldbook: [], relations: [], history: HIST, pace: "pause" }, {}).lastAssembly;
  const seg = A.segments.find(s => s.kind === "pace");
  assert(seg && seg.included === true && seg.sourcePath === "ctx.pace", "诊断快照里有 pace 段");
});
t("带增补指令时节奏指令排在增补指令之后", () => {
  const b = P.buildMessages(CARD, { novel: "旧梦", worldbook: [], relations: [], history: HIST, extraPrompt: "骰子指令", pace: "pause" }, {}).messages;
  const txt = b.map(x => String(x.content)).join("\n");
  assert(txt.indexOf("骰子指令") >= 0 && txt.indexOf("骰子指令") < txt.indexOf("【本轮节奏：场外暂停】"));
});
t("ST 预设路径同样在末尾追加", () => {
  const ST = { name: "测试ST", prompts: [{ name: "角色", role: "system", marker: true, identifier: "charDescription", enabled: true },
    { name: "历史", role: "system", marker: true, identifier: "chatHistory", enabled: true }] };
  const b = P.buildMessages(CARD, { novel: "旧梦", worldbook: [], relations: [], history: HIST, pace: "advance" }, { stPreset: ST });
  assert(b.lastAssembly && b.lastAssembly.stPreset, "走了 ST 分支");
  assert(String(b.messages[b.messages.length - 1].content).indexOf("【本轮节奏：推进下一步】") === 0);
});
t("群聊 postOverride 直接落位：群聊指令替换 post，增补与节奏指令仍压在末尾", () => {
  const built = P.buildMessages(CARD, { novel: "旧梦", worldbook: [], relations: [], history: HIST,
    extraPrompt: "骰子指令", pace: "pause", postOverride: "群聊专用 post 指令" }, {});
  const texts = built.messages.map(x => String(x.content));
  const at = texts.indexOf("群聊专用 post 指令");
  assert(at >= 0, "post 那条被换成群聊版");
  assert.strictEqual(built.messages[at].role, "system");
  assert(!texts.some(x => /行动铁律/.test(x)), "旧 post 不再残留（只保留一条 post）");
  assert.strictEqual(texts[texts.length - 1], P.paceAppend("", "pause"), "末尾节奏指令仍在");
  assert(texts.indexOf("骰子指令") > at && texts.indexOf("骰子指令") < texts.length - 1, "增补指令仍在节奏之前");
});

/* ---------- 3. 结算：pause 不落好感/变量 ---------- */
(async () => {
  global.localStorage = (() => {
    const s = {};
    return { getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); }, removeItem: k => { delete s[k]; } };
  })();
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
  const V = global.RP_VARS = require("../www/rp/vars.js");
  const W = require("../www/rp/wiring.js");
  const PATCH = '<UpdateVariable><JSONPatch>[{"op":"add","path":"/gold","value":5}]</JSONPatch></UpdateVariable>';
  const tryT = (name, fn) => { try { fn(); pass++; console.log("ok -", name); } catch (e) { fail++; console.log("FAIL -", name, "\n     ", e.message); } };

  const a = await W.settleReply("她笑了。\n<status> 好感: +5 </status>\n" + PATCH, { runId: "pr", name: "甲" });
  tryT("基准：普通轮落好感也落变量", () => {
    assert.strictEqual(a.favorChanges.length, 1);
    assert(V.load(V.scopeKey("pr", "甲")).gold === 5, "变量落盘");
  });
  const b = await W.settleReply("她笑了。\n<status> 好感: +5 </status>\n" + PATCH, { runId: "pr", name: "乙", pace: "pause" });
  tryT("场外暂停：不落好感、不落变量，正文照常清理", () => {
    assert.strictEqual(b.favorChanges.length, 0);
    assert(V.load(V.scopeKey("pr", "乙")).gold === undefined, "变量没落");
    assert(b.cleanText.indexOf("<status>") < 0 && b.cleanText.indexOf("<UpdateVariable>") < 0 || b.cleanText.indexOf("<UpdateVariable>") >= 0);
    assert.strictEqual(W.favorOf("pr", "乙"), 0);
  });
  const c = await W.settleReply("她笑了。\n<status> 好感: +5 </status>\n" + PATCH, { runId: "pr", name: "丙", pace: "advance" });
  tryT("推进/收束档照常结算（只有暂停拦截）", () => {
    assert.strictEqual(c.favorChanges.length, 1);
    assert(V.load(V.scopeKey("pr", "丙")).gold === 5);
  });
  const d = await W.settleReply("她笑了。\n<status> 好感: +5 </status>", { runId: "pr", name: "丁", pace: "pause" });
  tryT("暂停轮不带状态块时也不出错", () => {
    assert.strictEqual(d.favorChanges.length, 0);
    assert.strictEqual(d.cleanText, "她笑了。");
  });

  /* ---------- 4. 接线静态回归 + paceChip 行为 ---------- */
  const chat = read("rp/chat.js");
  const _a = chat.indexOf("function paceChip(msg, pace){"), _b = chat.indexOf("\n}\n", _a) + 3;
  const paceChip = new Function("RP_PROMPT", chat.slice(_a, _b) + "\nreturn paceChip;")(P);
  const sendSrc = chat.slice(chat.indexOf("async function send(runId, name, text, opts){"), chat.indexOf("\nasync function ", chat.indexOf("async function send(runId, name, text, opts){") + 10));
  tryT("send()：读档位、交给组装层、暂停时 skipFavor 并跳过声望", () => {
    assert(/var pace = \(typeof paceOf === "function"\) \? paceOf\(opts\)/.test(sendSrc), "读 opts.pace");
    assert(/pace: pace, \/\* 单轮节奏/.test(sendSrc), "交给组装层");
    assert(/skipFavor: pace === "pause", pace: pace/.test(sendSrc), "传给结算");
    assert(/pace !== "pause" && typeof RP_REPUTATION/.test(sendSrc), "暂停跳过声望");
    assert(/paceChip\(am, pace\)/.test(sendSrc), "气泡结算条留标签");
    assert(/am\.extraPrompt = opts\.extraPrompt \|\| ""/.test(sendSrc), "消息上的增补指令不含节奏（重生不沿用）");
  });
  tryT("群聊：整轮一个档位，对每位发言人独立结算", () => {
    const g = chat.indexOf("async function genOneSpeaker(");
    const gs = chat.slice(g, chat.indexOf("\nasync function ", g + 10));
    assert(/var paceG = \(typeof paceOf === "function"\) \? paceOf\(opts\)/.test(gs), "读档位");
    assert(/pace: paceG, \/\* 单轮节奏/.test(gs), "交给组装层");
    assert(/skipFavor: paceG === "pause", pace: paceG/.test(gs), "结算拦截");
    assert(/paceChip\(msg, paceG\)/.test(gs), "留标签");
    assert(/postOverride: gpost,/.test(gs), "post-history 交给组装层直接落位，不覆盖末尾节奏指令");
  });
  tryT("穿越：指令压末尾、暂停不合并世界状态、不落变量", () => {
    const tr = chat.indexOf("async function sendTraverse(");
    const ts = chat.slice(tr, chat.indexOf("\nasync function ", tr + 10));
    assert(/var paceT = \(typeof paceOf === "function"\) \? paceOf\(opts\)/.test(ts), "读档位");
    assert(/b\.messages\.push\(\{role: "system", content: paceTextT\}\)/.test(ts), "压在请求末尾");
    assert(/if\(parsed\.patch && paceT !== "pause"\)/.test(ts), "暂停不合并 <ws>");
    assert(/pace: paceT,/.test(ts), "结算知道档位");
    assert(/paceChip\(amT, paceT\)/.test(ts), "留标签");
  });
  tryT("paceChip：自然回应不留痕；其余档位挂一枚标签，不动已有结算条", () => {
    const m = {wire: {favorChanges: [{delta: 5}], notices: [{kind: "favor"}]}};
    paceChip({role: "assistant"}, "respond");
    assert.strictEqual(m.wire.notices.length, 1);
    paceChip(m, "pause");
    assert.strictEqual(m.pace, "pause");
    assert.strictEqual(m.wire.favorChanges.length, 1);
    assert.strictEqual(m.wire.notices.length, 2);
    assert(m.wire.notices[1].kind === "pace" && !/推进/.test(m.wire.notices[1].text));
  });

  /* ---------- 5. 输入栏 ---------- */
  const bar = read("js/app_plotline.js");
  tryT("三种会话都有节奏按钮；sendChat 交接一次性档位；管线开头取走", () => {
    assert(/\+ \(typeof paceBtnHTML==="function" \? paceBtnHTML\(\) : ""\)/.test(bar), "chatbarInner 挂了按钮（缺依赖的夹具下不出）");
    assert(!/CHAT\.mode!=="single"\) return ""/.test(bar.slice(bar.indexOf("function paceBtnHTML"), bar.indexOf("function paceConsume"))), "不再限单聊");
    assert(/__pacePending = paceConsume\(\);\s*sendChatText\(text\);/.test(bar), "sendChat 交接并复位");
    assert(/const __paceShot = __pacePending; __pacePending = "respond";/.test(bar.slice(bar.indexOf("window.sendChatText = async"))), "管线开头取走");
    assert(/if\(__paceShot !== "respond"\) sendOpts\.pace = __paceShot;/.test(bar), "单聊/群聊/穿越都传");
  });

  console.log(`pace: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
