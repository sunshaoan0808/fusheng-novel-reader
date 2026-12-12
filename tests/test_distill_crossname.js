/* 串名防线第一步回归 (2026-12-03): parseFullProfile 别名感知选段 + 阳性证据拒收
 * + 选段分类埋点。覆盖: 他人段在前 / 别名标题命中 / 子串双段双向 / 多段与单段
 * 他人档案拒收 (crossname) / 结构小标题多段不误杀 / 无段纯字段不回归 /
 * 旧两参口径不回归 / 端到端重摇后 gateFailures 记 crossname + parseStats 挂返回值。
 * 只用 Node vm, 零依赖 (沙盒搭法同 test_distill_full_parity.js)。 */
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

(async function () {
  /* ── 1. 选段加固 (带在册名单) ─────────────────────────────────── */
  {
    const sb = sandbox({ DISTILL_CHUNK: { MAX_CHARS: 6000 } });
    load(sb, ["distill_prompt_full.js", "distill_core.js"]);
    const C = sb.DISTILL_CORE;
    const aliasIndex = C.buildAliasIndex({ "黛玉": "林黛玉", "宝玉": "贾宝玉" });
    const roster = ["林黛玉", "贾宝玉", "宝玉", "薛宝钗"];
    const P = (md, ch) => { const out = {}; const f = C.parseFullProfile(md, ch, { characters: roster, aliasIndex, out }); return { f, out }; };
    const before = C.getParseStats();

    /* 他人段在前、本人段在后: 取本人段, 他人独有字段不入 */
    {
      const md = ["## 薛宝钗", "- speech_style: 端庄稳重", "## 林黛玉", "- core_identity: 贾府表小姐"].join("\n");
      const { f, out } = P(md, "林黛玉");
      t("他人在前: 取本人段", f.core_identity === "贾府表小姐");
      t("他人在前: 他人字段不入", !("speech_style" in f));
      t("他人在前: 不算串名", !out.crossname && out.category === "multi_matched_self");
    }
    /* 别名标题命中: ## 黛玉 归林黛玉; 同 md 里贾宝玉段的独有字段不入 */
    {
      const md = ["## 贾宝玉", "- speech_style: 温文尔雅", "## 黛玉", "- core_identity: 贾府表小姐"].join("\n");
      const { f } = P(md, "林黛玉");
      t("别名标题: 取别名段", f.core_identity === "贾府表小姐");
      t("别名标题: 他人字段不入", !("speech_style" in f));
    }
    /* 子串陷阱双向: ## 贾宝玉 与 ## 宝玉 同存 */
    {
      const md = ["## 贾宝玉", "- core_identity: 贾府二公子", "## 宝玉", "- core_identity: 衔玉而生者"].join("\n");
      const a = P(md, "宝玉");
      t("子串双段: 蒸宝玉取宝玉段", a.f.core_identity === "衔玉而生者");
      const b = P(md, "贾宝玉");
      t("子串双段: 蒸贾宝玉取贾宝玉段", b.f.core_identity === "贾府二公子");
    }
    /* 拒收: 多段全是他人 -> 空 + crossname */
    {
      const md = ["## 贾宝玉", "- core_identity: 贾府二公子", "## 薛宝钗", "- core_identity: 薛家千金"].join("\n");
      const { f, out } = P(md, "林黛玉");
      t("多段全他人: 返回空", Object.keys(f).length === 0);
      t("多段全他人: crossname 置位", out.crossname === true && out.category === "multi_matched_other_rejected");
    }
    /* 拒收: 单段就是他人 (旧口径会整段吞下) */
    {
      const md = ["## 贾宝玉", "- core_identity: 贾府二公子"].join("\n");
      const { f, out } = P(md, "林黛玉");
      t("单段他人: 返回空", Object.keys(f).length === 0);
      t("单段他人: crossname 置位", out.crossname === true && out.category === "single_matched_other_rejected");
    }
    /* 结构性小标题多段: 无任何在册归属 -> 保持旧全量口径, 不误杀 */
    {
      const md = ["## 外在", "- appearance_feature: 眉眼含愁", "## 经历", "- life_experience: 幼年丧母寄居贾府"].join("\n");
      const { f, out } = P(md, "林黛玉");
      t("结构多段: 两段字段都在", (f.appearance_feature || "").includes("含愁") && (f.life_experience || "").includes("丧母"));
      t("结构多段: 不算串名", !out.crossname && out.category === "multi_nomatch_legacy");
    }
    /* 结构性单段小标题: 取段 */
    {
      const md = ["## 外在", "- appearance_feature: 眉眼含愁"].join("\n");
      const { f, out } = P(md, "林黛玉");
      t("结构单段: 取段", (f.appearance_feature || "").includes("含愁") && out.category === "single_nomatch_taken");
    }
    /* 单段本人标题: single_section */
    {
      const md = ["## 林黛玉", "- core_identity: 贾府表小姐"].join("\n");
      const { f, out } = P(md, "林黛玉");
      t("单段本人: 取段", f.core_identity === "贾府表小姐" && out.category === "single_section");
    }
    /* 无段纯字段 md: 不回归 */
    {
      const md = ["- core_identity: 贾府表小姐", "- values: 守拙=8"].join("\n");
      const { f, out } = P(md, "林黛玉");
      t("无段纯字段: 正常解析", f.core_identity === "贾府表小姐" && out.category === "no_section");
    }
    /* 埋点累计与用例对账 */
    {
      const after = C.getParseStats();
      const d = k => after[k] - before[k];
      t("埋点: multi_matched_self x4", d("multi_matched_self") === 4);
      t("埋点: multi_matched_other_rejected x1", d("multi_matched_other_rejected") === 1);
      t("埋点: single_matched_other_rejected x1", d("single_matched_other_rejected") === 1);
      t("埋点: multi_nomatch_legacy x1", d("multi_nomatch_legacy") === 1);
      t("埋点: single_nomatch_taken x1", d("single_nomatch_taken") === 1);
      t("埋点: single_section x1", d("single_section") === 1);
      t("埋点: no_section x1", d("no_section") === 1);
    }
  }

  /* ── 1b. 多段无归属: 逐段独立解析, 禁止后段覆盖/段标题串味 (审计 #8) ── */
  {
    const sb = sandbox({ DISTILL_CHUNK: { MAX_CHARS: 6000 } });
    load(sb, ["distill_prompt_full.js", "distill_core.js"]);
    const C = sb.DISTILL_CORE;
    const aliasIndex = C.buildAliasIndex({});
    const roster = ["林黛玉", "贾宝玉"];
    const P = (md, ch) => C.parseFullProfile(md, ch, { characters: roster, aliasIndex, out: {} });
    const md1 = ["## 外在", "- appearance_feature: 甲貌", "## 补记", "- appearance_feature: 乙貌"].join("\n");
    t("结构多段: 同字段先段优先不覆盖", P(md1, "林黛玉").appearance_feature === "甲貌");
    const md2 = ["## 外在", "- appearance_feature: 眉眼含愁", "## 经历", "- life_experience: 幼年丧母"].join("\n");
    const f2 = P(md2, "林黛玉");
    t("结构多段: 段标题不混入上段字段值", f2.appearance_feature === "眉眼含愁");
    t("结构多段: 两段各自字段都在", f2.life_experience === "幼年丧母");
  }

  /* ── 2. 旧两参口径不回归 ─────────────────────────────────────── */
  {
    const sb = sandbox({ DISTILL_CHUNK: { MAX_CHARS: 6000 } });
    load(sb, ["distill_prompt_full.js", "distill_core.js"]);
    const C = sb.DISTILL_CORE;
    const md = ["## 林黛玉", "- core_identity: 贾府表小姐"].join("\n");
    t("旧口径: 单段本人", C.parseFullProfile(md, "林黛玉").core_identity === "贾府表小姐");
    const mdOther = ["## 贾宝玉", "- core_identity: 贾府二公子"].join("\n");
    t("旧口径: 单段他人仍整段取 (无名单不拒收)", C.parseFullProfile(mdOther, "林黛玉").core_identity === "贾府二公子");
  }

  /* ── 3. 端到端: 串名档案重摇后记 crossname, parseStats 挂返回值 ── */
  {
    let attempts = 0;
    const stubLLM = { chat: async () => { attempts++; return { content: "## 贾宝玉\n### 基础身份定位\n- core_identity: 贾府二公子\n- values: 守拙=8" }; } };
    const sb = sandbox({ DISTILL_CHUNK: { MAX_CHARS: 6000 }, DISTILL_LLM: stubLLM });
    load(sb, ["distill_prompt_full.js", "distill_core.js"]);
    const C = sb.DISTILL_CORE;
    const chunks = [{ id: "c1", title: "一", stage: "early", text: "林黛玉进贾府，林黛玉见贾母，林黛玉行礼。" }];
    /* 贾宝玉不在本轮名单, 靠 aliasMap 本名进在册名单 (rosterNames) */
    const fin = await C.distillNovel(chunks, ["林黛玉"], { checkpoint: {}, concurrency: 1, aliasMap: { "宝玉": "贾宝玉", "黛玉": "林黛玉" } });
    t("端到端: 重摇一次共两次调用", attempts === 2);
    t("端到端: 条目保留", !!fin["林黛玉"]);
    t("端到端: 串名字段未落盘", !!fin["林黛玉"] && !String(fin["林黛玉"].fields.core_identity || "").trim());
    t("端到端: gateFailures 记 crossname",
      !!fin["林黛玉"] && (fin["林黛玉"].gateFailures || []).length === 1 && fin["林黛玉"].gateFailures[0].kind === "crossname");
    t("端到端: parseStats 挂返回值", !!fin.parseStats && fin.parseStats.single_matched_other_rejected === 2);
    t("端到端: parseStats 不可枚举", Object.keys(fin).indexOf("parseStats") < 0);
  }

  console.log("distill_crossname: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
