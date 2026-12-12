/* 串名防线第二步回归 (2026-12-03): 高危字段主语分诊 -> LLM 裁判复核 -> 判 cross 清空。
 * 覆盖: 整段他人事迹被标记判 cross 清空+记录 / 含本人名不标记零调用 /
 * relationships_summary 密提他人不标记 / 裁判判 ok 保留 / 裁判抛错与非 JSON
 * 时字段保留+unverified / 无标记角色零调用 / 名单口径 / 端到端 distillNovelFull
 * 收尾接线 (crossnameStripped 挂返回值且不可枚举)。
 * 只用 Node vm, 零依赖 (沙盒搭法同 test_distill_crossname.js)。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function sandbox(extra) {
  const mem = new Map();
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };
  const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set };
  if (extra) Object.assign(sb, extra);
  const ctx = vm.createContext(sb);
  sb.window = sb; sb.globalThis = sb;
  return ctx;
}
const load = (ctx, files) => files.forEach(f => vm.runInContext(rp(f), ctx, { filename: f }));

const ALIAS_INDEX = { "林黛玉": ["黛玉"], "贾宝玉": ["宝玉"] };
const ROSTER = ["林黛玉", "贾宝玉", "薛宝钗"];
const BAOYU_EVENTS = "贾宝玉大闹学堂，宝玉被贾政笞挞，宝玉卧床数日不起";

(async function () {
  /* ── 0. 高危名单口径 ─────────────────────────────────────────── */
  {
    const sb = sandbox({ DISTILL_LLM: { chat: async () => ({ content: "{}" }) } });
    load(sb, ["distill_crossname.js"]);
    const X = sb.DISTILL_CROSSNAME;
    ["brief_intro", "key_events", "arc_summary", "core_identity", "life_experience",
     "background_imprint", "life_timeline", "arc_start", "arc_mid", "arc_end"].forEach(k =>
      t("名单含 " + k, X.HIGH_RISK_FIELDS.indexOf(k) >= 0));
    /* 审计 #9 扩围: 性格/心理类字段同样以本人为主语, 整段写别人也是串名 */
    ["core_traits", "temperament_type", "big_five", "self_cognition", "shadow_side",
     "fatal_flaw", "emotion_model", "fear_triggers", "inner_conflict",
     "thinking_style", "decision_rules", "soul_goal", "values", "worldview"].forEach(k =>
      t("扩围名单含 " + k, X.HIGH_RISK_FIELDS.indexOf(k) >= 0));
    ["relationships_summary", "others_impression", "key_bonds", "foil_pairs", "reputation"].forEach(k =>
      t("名单排除 " + k, X.HIGH_RISK_FIELDS.indexOf(k) < 0));
  }

  /* ── 1. 分诊纯函数 ───────────────────────────────────────────── */
  {
    const sb = sandbox({});
    load(sb, ["distill_crossname.js"]);
    const X = sb.DISTILL_CROSSNAME;
    const f1 = X.triageFields({ key_events: BAOYU_EVENTS }, "林黛玉", ROSTER, ALIAS_INDEX);
    t("分诊: 整段他人事迹被标记", f1.length === 1 && f1[0].field === "key_events");
    t("分诊: 命中的他人名记本名", f1.length === 1 && f1[0].others.indexOf("贾宝玉") >= 0);
    const f2 = X.triageFields({ key_events: "林黛玉葬花，宝玉在旁陪葬" }, "林黛玉", ROSTER, ALIAS_INDEX);
    t("分诊: 含本名不标记", f2.length === 0);
    const f3 = X.triageFields({ key_events: "黛玉焚稿断痴情，宝玉大婚当日昏厥" }, "林黛玉", ROSTER, ALIAS_INDEX);
    t("分诊: 含别名不标记", f3.length === 0);
    const f4 = X.triageFields({ relationships_summary: "与宝玉青梅竹马，与宝钗时有龃龉" }, "林黛玉", ROSTER, ALIAS_INDEX);
    t("分诊: 关系字段不标记", f4.length === 0);
    const f5 = X.triageFields({ key_events: "" }, "林黛玉", ROSTER, ALIAS_INDEX);
    t("分诊: 空字段跳过", f5.length === 0);
    /* 审计 #9 扩围: 性格/心理字段里整段写别人, 也要分诊出来 */
    const f6 = X.triageFields({ core_traits: "贾宝玉性情温顺，宝玉待人宽厚" }, "林黛玉", ROSTER, ALIAS_INDEX);
    t("分诊扩围: 性格字段整段他人被标记", f6.length === 1 && f6[0].field === "core_traits");
    const f7 = X.triageFields({ core_traits: "黛玉敏感多疑，常自伤身世" }, "林黛玉", ROSTER, ALIAS_INDEX);
    t("分诊扩围: 含别名不标记", f7.length === 0);
  }

  /* ── 2. 裁判判 cross: 清空 + 记录; 无标记角色零调用 ─────────── */
  {
    let judgeCalls = 0;
    const stub = { chat: async () => { judgeCalls++; return { content: JSON.stringify({ key_events: "cross" }) }; } };
    const sb = sandbox({ DISTILL_LLM: stub });
    load(sb, ["distill_crossname.js"]);
    const X = sb.DISTILL_CROSSNAME;
    const fin = {
      "林黛玉": { fields: { key_events: BAOYU_EVENTS, core_identity: "林黛玉是贾府表小姐" } },
      "薛宝钗": { fields: { key_events: "薛宝钗扑蝶，宝钗品茶" } }
    };
    const res = await X.reviewProfiles(fin, { rosterNames: ROSTER, aliasIndex: ALIAS_INDEX });
    t("cross: 字段清空", fin["林黛玉"].fields.key_events === "");
    t("cross: 本人字段不动", fin["林黛玉"].fields.core_identity === "林黛玉是贾府表小姐");
    t("cross: 记录在案", res.stripped.length === 1 && res.stripped[0].character === "林黛玉" &&
      res.stripped[0].field === "key_events" && res.stripped[0].others.indexOf("贾宝玉") >= 0);
    t("cross: 无 unverified", res.unverified.length === 0);
    t("cross: 只为有标记的角色调用一次", judgeCalls === 1);
    t("cross: 无标记角色字段不动", fin["薛宝钗"].fields.key_events === "薛宝钗扑蝶，宝钗品茶");
  }

  /* ── 3. 裁判判 ok: 原样保留 ──────────────────────────────────── */
  {
    const stub = { chat: async () => ({ content: JSON.stringify({ key_events: "ok" }) }) };
    const sb = sandbox({ DISTILL_LLM: stub });
    load(sb, ["distill_crossname.js"]);
    const fin = { "林黛玉": { fields: { key_events: BAOYU_EVENTS } } };
    const res = await sb.DISTILL_CROSSNAME.reviewProfiles(fin, { rosterNames: ROSTER, aliasIndex: ALIAS_INDEX });
    t("ok: 字段保留", fin["林黛玉"].fields.key_events === BAOYU_EVENTS);
    t("ok: 无 stripped 无 unverified", res.stripped.length === 0 && res.unverified.length === 0);
  }

  /* ── 4. 裁判抛错: 字段保留 + unverified ─────────────────────── */
  {
    const stub = { chat: async () => { throw new Error("网关超时"); } };
    const sb = sandbox({ DISTILL_LLM: stub });
    load(sb, ["distill_crossname.js"]);
    const fin = { "林黛玉": { fields: { key_events: BAOYU_EVENTS } } };
    const res = await sb.DISTILL_CROSSNAME.reviewProfiles(fin, { rosterNames: ROSTER, aliasIndex: ALIAS_INDEX });
    t("抛错: 字段保留", fin["林黛玉"].fields.key_events === BAOYU_EVENTS);
    t("抛错: unverified 记录", res.unverified.length === 1 && res.unverified[0].field === "key_events" &&
      /网关超时/.test(res.unverified[0].error || ""));
    t("抛错: 无 stripped", res.stripped.length === 0);
  }

  /* ── 5. 裁判非 JSON / 漏判字段: 保留 + unverified ───────────── */
  {
    const stub = { chat: async () => ({ content: "这不是 JSON" }) };
    const sb = sandbox({ DISTILL_LLM: stub });
    load(sb, ["distill_crossname.js"]);
    const fin = { "林黛玉": { fields: { key_events: BAOYU_EVENTS } } };
    const res = await sb.DISTILL_CROSSNAME.reviewProfiles(fin, { rosterNames: ROSTER, aliasIndex: ALIAS_INDEX });
    t("非JSON: 字段保留", fin["林黛玉"].fields.key_events === BAOYU_EVENTS);
    t("非JSON: unverified 记录", res.unverified.length === 1 && res.stripped.length === 0);
  }
  {
    const stub = { chat: async () => ({ content: JSON.stringify({ other_field: "cross" }) }) };
    const sb = sandbox({ DISTILL_LLM: stub });
    load(sb, ["distill_crossname.js"]);
    const fin = { "林黛玉": { fields: { key_events: BAOYU_EVENTS } } };
    const res = await sb.DISTILL_CROSSNAME.reviewProfiles(fin, { rosterNames: ROSTER, aliasIndex: ALIAS_INDEX });
    t("漏判: 字段保留", fin["林黛玉"].fields.key_events === BAOYU_EVENTS);
    t("漏判: unverified 记录", res.unverified.length === 1 && res.stripped.length === 0);
  }

  /* ── 6. 端到端: distillNovelFull 收尾接线 ────────────────────── */
  {
    let distillCalls = 0, judgeCalls = 0;
    const md = ["## 林黛玉",
      "- life_experience: 贾宝玉衔玉而生，宝玉在大观园里题额，宝玉挨了贾政的笞挞",
      "- core_identity: 林黛玉是贾府表小姐，寄居荣国府"].join("\n");
    const stub = { chat: async (msgs) => {
      const sys = (msgs[0] && msgs[0].content) || "";
      if (sys.indexOf("串名复核员") >= 0) { judgeCalls++; return { content: JSON.stringify({ life_experience: "cross" }) }; }
      distillCalls++;
      return { content: md };
    } };
    const sb = sandbox({ DISTILL_CHUNK: { MAX_CHARS: 6000 }, DISTILL_LLM: stub });
    load(sb, ["distill_prompt_full.js", "distill_crossname.js", "distill_core.js"]);
    const C = sb.DISTILL_CORE;
    const chunks = [{ id: "c1", title: "一", stage: "early", text: "林黛玉进贾府，林黛玉见贾母，林黛玉行礼，林黛玉落座。" }];
    const fin = await C.distillNovel(chunks, ["林黛玉"], { checkpoint: {}, concurrency: 1,
      aliasMap: { "黛玉": "林黛玉", "宝玉": "贾宝玉" } });
    t("端到端: 蒸馏调用一次", distillCalls === 1);
    t("端到端: 裁判调用一次", judgeCalls === 1);
    t("端到端: 串名字段清空", !!fin["林黛玉"] && fin["林黛玉"].fields.life_experience === "");
    t("端到端: 本人字段保留", !!fin["林黛玉"] && /表小姐/.test(fin["林黛玉"].fields.core_identity || ""));
    t("端到端: crossnameStripped 挂返回值", Array.isArray(fin.crossnameStripped) && fin.crossnameStripped.length === 1 &&
      fin.crossnameStripped[0].field === "life_experience" && fin.crossnameStripped[0].others.indexOf("贾宝玉") >= 0);
    t("端到端: crossnameStripped 不可枚举", Object.keys(fin).indexOf("crossnameStripped") < 0);
    t("端到端: crossnameUnverified 为空且不可枚举", Array.isArray(fin.crossnameUnverified) &&
      fin.crossnameUnverified.length === 0 && Object.keys(fin).indexOf("crossnameUnverified") < 0);
  }

  /* ── 7. 模块不在场: 主流程不受影响 ──────────────────────────── */
  {
    const stub = { chat: async () => ({ content: "## 林黛玉\n- life_experience: 贾宝玉衔玉而生，宝玉挨了笞挞" }) };
    const sb = sandbox({ DISTILL_CHUNK: { MAX_CHARS: 6000 }, DISTILL_LLM: stub });
    load(sb, ["distill_prompt_full.js", "distill_core.js"]);
    const C = sb.DISTILL_CORE;
    const chunks = [{ id: "c1", title: "一", stage: "early", text: "林黛玉进贾府，林黛玉见贾母，林黛玉行礼。" }];
    const fin = await C.distillNovel(chunks, ["林黛玉"], { checkpoint: {}, concurrency: 1,
      aliasMap: { "黛玉": "林黛玉", "宝玉": "贾宝玉" } });
    t("无模块: 字段原样 (不复核)", !!fin["林黛玉"] && /衔玉而生/.test(fin["林黛玉"].fields.life_experience || ""));
    t("无模块: 记录为空数组", Array.isArray(fin.crossnameStripped) && fin.crossnameStripped.length === 0);
  }

  console.log("distill_crossname_review: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
