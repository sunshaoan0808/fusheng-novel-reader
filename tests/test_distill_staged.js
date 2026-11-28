/* 分阶段保存回归 (2026-11-28 用户真机实报): 蒸馏时单个角色完成必须立刻
 * 经 onCharacterDone 交给 UI 落卡, 不等整轮结束; 否则中途切页/卡住 = 包里 0 卡。
 * 这里钉住核心契约: 乙的调用挂起时, 甲的回调先到、整轮 promise 未决;
 * 放行后 final 与回调条目一致。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const mem = new Map();
const localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
};
let releaseYi = null;
const DISTILL_LLM = {
  chat: async function(messages) {
    const usr = (messages.find(m => m.role === "user") || {}).content || "";
    let req = null;
    try { req = JSON.parse(usr); } catch (e) {}
    const name = req && req.characters ? req.characters[0] : "?";
    if (name === "顾晚舟") {
      await new Promise(r => { releaseYi = r; });
    }
    return { content: "- core_identity: " + name + "是关键人物。\n- core_traits: 沉稳, 果断\n- speech_style: 言简意赅\n" };
  },
};
const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
  parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set, DISTILL_LLM,
  DISTILL_CHUNK: { MAX_CHARS: 6000 } };
const ctx = vm.createContext(sb);
sb.window = sb; sb.globalThis = sb;
["distill_prompt_full.js", "distill_core.js"].forEach(f => vm.runInContext(rp(f), ctx, { filename: f }));

(async function () {
  const C = sb.DISTILL_CORE;
  t("FULL_MODE 开", C.FULL_MODE === true);
  const text = "沈砚秋看着江面。沈砚秋起身。顾晚舟端茶进来，顾晚舟笑道。沈砚秋对顾晚舟说：晚舟，坐。顾晚舟点头。沈砚秋又道：顾晚舟，你可明白。";
  const chunks = [{ id: "c1", text, stage: "mid" }];
  const doneCalls = [];
  let resolved = false;
  const promise = C.distillNovel(chunks, ["沈砚秋", "顾晚舟"], {
    checkpoint: {}, aliasMap: {},
    onCharacterDone: (ch, entry) => doneCalls.push({ ch, entry }),
  }).then(r => { resolved = true; return r; });

  /* 等甲的回调到达（乙还挂着） */
  const t0 = Date.now();
  while (!doneCalls.length && Date.now() - t0 < 5000) await new Promise(r => setTimeout(r, 50));
  t("乙挂起时甲已单独回调", doneCalls.length === 1 && doneCalls[0].ch === "沈砚秋");
  t("回调条目带完整 fields", !!(doneCalls[0] && doneCalls[0].entry && doneCalls[0].entry.fields &&
    String(doneCalls[0].entry.fields.core_identity || "").includes("沈砚秋")));
  t("整轮 promise 此时未决", resolved === false);

  releaseYi();
  const final = await promise;
  t("放行后整轮完成", resolved === true);
  t("两人都回调过", doneCalls.length === 2 && doneCalls.some(d => d.ch === "顾晚舟"));
  t("final 与回调条目一致", JSON.stringify(final["沈砚秋"].fields) === JSON.stringify(doneCalls[0].entry.fields));
  console.log(`test_distill_staged: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERR", e && e.stack || e); process.exit(1); });
