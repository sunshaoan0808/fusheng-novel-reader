/* RP_SELFCHECK 上一轮复盘回归：配置 review/reviewContentOnly、
 * buildSeparateMessages 复盘+修复方向、buildReviewRequest/parseReviewBlock/formatRepairDirectives、
 * chat.js 静态接线与 VM/stub 验证（关闭零变化、开启复盘+勾选修复方向、contentOnly、无块按 ok）。
 * 纯 Node，不联网。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, detail ? (":: " + detail) : ""); }
};

function mkCtx(files) {
  const store = new Map();
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
    clear: () => { store.clear(); }
  };
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    JSON, Math, Date, parseInt, isFinite, String, Number, Object, Array, Boolean, RegExp,
    Map, Set, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
    localStorage
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync(f, "utf8"), ctx, { filename: f }));
  return { ctx, store };
}

/* ---------- 1. 配置：prompt.js 与 app_character.js 两份 normalize ---------- */
const { ctx: pCtx, store: pStore } = mkCtx([
  path.join(WWW, "rp", "selfcheck.js"),
  path.join(WWW, "rp", "prompt.js"),
  path.join(WWW, "rp", "preset.js")
]);
const P = vm.runInContext("RP_PROMPT", pCtx);
const SC = vm.runInContext("RP_SELFCHECK", pCtx);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", pCtx);
const defPreset = P.normalizeCfg(null).preset;

t("prompt normalizeCfg 默认 review=false / reviewContentOnly=false",
  P.normalizeCfg(null).review === false && P.normalizeCfg(null).reviewContentOnly === false);
t("prompt normalizeCfg 旧配置缺 review 字段兼容回落 false",
  P.normalizeCfg({ mode: "separate", preset: defPreset, updatedAt: "" }).review === false
  && P.normalizeCfg({ mode: "separate", preset: defPreset, updatedAt: "" }).reviewContentOnly === false);
t("prompt normalizeCfg 接受显式布尔 true",
  P.normalizeCfg({ mode: "separate", preset: defPreset, review: true, reviewContentOnly: true }).review === true
  && P.normalizeCfg({ mode: "separate", preset: defPreset, review: true, reviewContentOnly: true }).reviewContentOnly === true);
t("prompt normalizeCfg 非法 review 值回落 false（字符串/数字/对象/数组）",
  P.normalizeCfg({ mode: "separate", preset: defPreset, review: "true" }).review === false
  && P.normalizeCfg({ mode: "separate", preset: defPreset, review: 1 }).review === false
  && P.normalizeCfg({ mode: "separate", preset: defPreset, review: {} }).review === false
  && P.normalizeCfg({ mode: "separate", preset: defPreset, review: [] }).review === false
  && P.normalizeCfg({ mode: "separate", preset: defPreset, review: "yes", reviewContentOnly: "true" }).reviewContentOnly === false);
t("prompt save/load 持久化 review/reviewContentOnly",
  (() => {
    P.saveSelfcheckCfg({ mode: "separate", preset: defPreset, review: true, reviewContentOnly: true, updatedAt: "" });
    const c = P.loadSelfcheckCfg();
    pStore.delete("nd_rp_selfcheck_cfg_v1");
    return c.mode === "separate" && c.review === true && c.reviewContentOnly === true;
  })());
t("prompt 损坏配置仍回落 off + review=false/reviewContentOnly=false",
  P.normalizeCfg("{broken").review === false && P.normalizeCfg("{broken").reviewContentOnly === false
  && P.normalizeCfg({ mode: "separate", preset: "bad", review: true }).review === false);

const acSrc = fs.readFileSync(path.join(WWW, "js", "app_character.js"), "utf8");
const acNormStart = acSrc.indexOf("function selfcheckDefaultPreset(){");
const acNormEnd = acSrc.indexOf("function selfcheckLoadCfg(){", acNormStart);
const acNormCode = acSrc.slice(acNormStart, acNormEnd);
const acCtx = mkCtx([]).ctx;
acCtx.RP_SELFCHECK = SC;
vm.runInContext(acNormCode, acCtx, { filename: "app_character.selfcheck.js" });
const acNormalize = acCtx.selfcheckNormalizeCfg;
t("app_character selfcheckNormalizeCfg 默认/旧配置 review=false",
  acNormalize(null).review === false && acNormalize(null).reviewContentOnly === false
  && acNormalize({ mode: "separate", preset: defPreset }).review === false);
t("app_character selfcheckNormalizeCfg true 与非法值回落",
  acNormalize({ mode: "separate", preset: defPreset, review: true, reviewContentOnly: true }).review === true
  && acNormalize({ mode: "separate", preset: defPreset, review: true, reviewContentOnly: true }).reviewContentOnly === true
  && acNormalize({ mode: "separate", preset: defPreset, review: "true", reviewContentOnly: 1 }).review === false
  && acNormalize({ mode: "separate", preset: defPreset, review: "true", reviewContentOnly: 1 }).reviewContentOnly === false);
t("app 与 prompt normalizeCfg 的 review 字段同口径",
  [null, { mode: "inline", preset: defPreset }, { mode: "separate", preset: defPreset, review: true, reviewContentOnly: true },
   { mode: "separate", preset: defPreset, review: "bad", reviewContentOnly: 1 }].every(raw => {
    const a = acNormalize(raw), p = P.normalizeCfg(raw);
    return a.review === p.review && a.reviewContentOnly === p.reviewContentOnly;
  }));

/* ---------- 2. selfcheck 纯函数 ---------- */
const body20k = "甲".repeat(20000) + "TAIL_SENTINEL";
const rr = SC.buildReviewRequest([{ id: "q1", answer: "旧答", evidence: "旧据" }],
  `<thinking>隐藏</thinking><content>${body20k}</content>`, { contentOnly: true });
t("buildReviewRequest contentOnly 只取 content 并截断 20000 字",
  rr && rr.indexOf("旧答") >= 0 && rr.indexOf("甲".repeat(20000)) >= 0
  && rr.indexOf("TAIL_SENTINEL") < 0 && rr.indexOf("隐藏") < 0);
t("buildReviewRequest contentOnly 无 content 返回空串",
  SC.buildReviewRequest([], "<thinking>x</thinking>", { contentOnly: true }) === ""
  && SC.buildReviewRequest([], "<content>  </content>", { contentOnly: true }) === "");
t("buildReviewRequest 非 contentOnly 保留原文且含 issue 模板要求",
  (() => {
    const r = SC.buildReviewRequest("", "<thinking>思考</thinking><content>正文</content>", {});
    return typeof r === "string" && r.indexOf("思考") >= 0 && r.indexOf("正文") >= 0
      && r.indexOf("<rp_previous_review>") >= 0 && /最多\s*3\s*条/.test(r)
      && r.indexOf("<status>") >= 0 && r.indexOf("<evidence>") >= 0;
  })());

const rv = SC.parseReviewBlock(`<rp_previous_review><status>warning</status>
  <issue><type>边界</type><description>读心</description><evidence>“我懂”</evidence><suggestion>改观察</suggestion></issue>
  <issue><type>格式</type><description>缺字段</description><evidence>e</evidence><suggestion>s</suggestion></issue>
  <issue><type>情绪</type><description>无铺垫</description><evidence>e</evidence><suggestion>s</suggestion></issue>
  <issue><type>多余</type><description>第四条</description><evidence>e</evidence><suggestion>s</suggestion></issue>
</rp_previous_review>`);
t("parseReviewBlock 最多 3 条且四字段完整、有 issue 强制 warning",
  rv && rv.status === "warning" && rv.issues.length === 3
  && rv.issues[0].type === "边界" && rv.issues[0].description === "读心"
  && rv.issues[0].evidence === "“我懂”" && rv.issues[0].suggestion === "改观察");
t("parseReviewBlock 无块返回 null、ok 无 issue 为 ok",
  SC.parseReviewBlock("无块") === null
  && SC.parseReviewBlock("<rp_previous_review><status>ok</status></rp_previous_review>").status === "ok"
  && SC.parseReviewBlock("<rp_previous_review><status>ok</status></rp_previous_review>").issues.length === 0);

t("formatRepairDirectives trim/过滤空/去重/最多 5 条",
  JSON.stringify(SC.formatRepairDirectives(["  甲  ", "甲", "", "  ", "乙", "丙", "丁", "戊", "己"]))
    === JSON.stringify(["甲", "乙", "丙", "丁", "戊"]));
t("formatRepairDirectives 非数组/非字符串过滤、兼容对象且不改输入",
  (() => {
    const input = [{ suggestion: " 建议A " }, { description: "描述B" }, null, 42, "  丙 "];
    const snap = JSON.stringify(input);
    const out = SC.formatRepairDirectives(input);
    return typeof SC.formatRepairDirectives === "function"
      && SC.formatRepairDirectives(null).length === 0
      && SC.formatRepairDirectives("x").length === 0
      && JSON.stringify(out) === JSON.stringify(["建议A", "描述B", "丙"])
      && JSON.stringify(input) === snap;
  })());

const oldMsgs = SC.buildSeparateMessages(defPreset.questions, { scene: "书房", step: 2 });
t("buildSeparateMessages 无 review 字段时兼容旧行为（不含复盘/修复方向）",
  oldMsgs.length === 2 && oldMsgs[0].role === "system" && oldMsgs[1].role === "user"
  && oldMsgs[0].content.indexOf("<rp_previous_review>") < 0
  && oldMsgs[0].content.indexOf("<rp_check>") >= 0
  && oldMsgs[1].content.indexOf("上一轮复盘") < 0
  && oldMsgs[1].content.indexOf("修复方向") < 0
  && oldMsgs[1].content.indexOf("书房") >= 0 && oldMsgs[1].content.indexOf("step") >= 0);
t("buildSeparateMessages 空 reviewRequest/空 repairDirectives 不产生复盘内容",
  (() => {
    const m = SC.buildSeparateMessages(defPreset.questions, { scene: "书房", reviewRequest: "  ", repairDirectives: [] });
    return m[0].content.indexOf("<rp_previous_review>") < 0
      && m[1].content.indexOf("上一轮复盘") < 0 && m[1].content.indexOf("修复方向") < 0;
  })());

const reviewMsgs = SC.buildSeparateMessages(defPreset.questions, {
  cardName: "阿茶",
  reviewRequest: "REVIEW_REQ_SENTINEL：请复盘上一轮",
  repairDirectives: ["先补格式再推进", "先补格式再推进", "情绪降温"]
});
const sysReview = reviewMsgs[0].content, usrReview = reviewMsgs[1].content;
t("buildSeparateMessages 有 reviewRequest 时要求先复盘后自检（system+user）",
  sysReview.indexOf("<rp_previous_review>") >= 0 && sysReview.indexOf("<rp_check>") >= 0
  && sysReview.indexOf("<rp_previous_review>") < sysReview.indexOf("<rp_check>")
  && /先[\s\S]*<rp_previous_review>[\s\S]*再[\s\S]*<rp_check>/.test(sysReview)
  && usrReview.indexOf("REVIEW_REQ_SENTINEL") >= 0
  && usrReview.indexOf("先完整输出 <rp_previous_review>") >= 0);
t("buildSeparateMessages 严格模板含 status 与 issue 四字段、最多 3 条、无依据可 ok",
  sysReview.indexOf("<status>") >= 0 && sysReview.indexOf("<status>ok|warning</status>") >= 0
  && sysReview.indexOf("<type>") >= 0 && sysReview.indexOf("<description>") >= 0
  && sysReview.indexOf("<evidence>") >= 0 && sysReview.indexOf("<suggestion>") >= 0
  && /最多\s*3\s*条/.test(sysReview) && /status\s*=\s*ok|status=ok/.test(sysReview));
t("buildSeparateMessages repairDirectives 注入 1..N 并去重/保留无则不加",
  usrReview.indexOf("上一轮用户确认的修复方向") >= 0
  && usrReview.indexOf("1. 先补格式再推进") >= 0 && usrReview.indexOf("2. 情绪降温") >= 0
  && usrReview.indexOf("3. ") < 0
  && /不得生硬重置剧情/.test(usrReview)
  && reviewMsgs[0].content.indexOf("上一轮用户确认的修复方向") < 0);
t("buildSeparateMessages 上下文 JSON 不重复塞入 reviewRequest/repairDirectives 键",
  usrReview.indexOf('"reviewRequest"') < 0 && usrReview.indexOf('"repairDirectives"') < 0
  && usrReview.indexOf("阿茶") >= 0);

/* ---------- 3. chat.js 静态接线 ---------- */
const chatSrc = fs.readFileSync(path.join(WWW, "rp", "chat.js"), "utf8");
function bodyBetween(src, startMark, endMark) {
  const a = src.indexOf(startMark);
  if (a < 0) return "";
  const b = src.indexOf(endMark, a + startMark.length);
  return b < 0 ? src.slice(a) : src.slice(a, b);
}
const sepHelperBlock = bodyBetween(chatSrc, "/* ---------- RP_SELFCHECK separate", "/* 发送一轮。");
const sendBody = bodyBetween(chatSrc, "async function send(runId, name, text, opts){", "/* regenerate：");
const regenBody = bodyBetween(chatSrc, "async function regenerate(runId, name, opts){", "async function swipe(");

t("chat.js 读取上一轮 last items 且检查 ok/items",
  sepHelperBlock.indexOf("selfcheckReadLast") >= 0
  && sepHelperBlock.indexOf("nd_rp_selfcheck_last_v1") >= 0
  && /prevLast\.ok\s*===\s*true/.test(sepHelperBlock)
  && /Array\.isArray\(prevLast\.items\)/.test(sepHelperBlock));
t("chat.js 取上一轮 assistant 正文并兼容 content/text",
  sepHelperBlock.indexOf("selfcheckPrevAssistantText") >= 0
  && /m\.role\s*!==\s*"assistant"/.test(sepHelperBlock)
  && /m\.text/.test(sepHelperBlock) && /m\.content/.test(sepHelperBlock));
t("chat.js 调用 buildReviewRequest(last.items, prevOutput, contentOnly)",
  /RP_SELFCHECK\.buildReviewRequest\([\s\S]*?prevLast\.items,\s*prevOutput,\s*\{contentOnly:\s*!!\(cfg\.reviewContentOnly\)\}/.test(sepHelperBlock));
t("chat.js 调用 parseReviewBlock 并保留 items（失败不丢 items）",
  sepHelperBlock.indexOf("RP_SELFCHECK.parseReviewBlock(resp)") >= 0
  && sepHelperBlock.indexOf("previousReview = {status: \"ok\", issues: []}") >= 0
  && /last\.previousReview\s*=\s*previousReview/.test(sepHelperBlock)
  && sepHelperBlock.indexOf("ok: true, mode: \"separate\", items: items") >= 0);
t("chat.js selected=true 的 suggestion/description 整理进 repairDirectives",
  /iss\.selected\s*!==\s*true/.test(sepHelperBlock)
  && /iss\.suggestion\s*\|\|\s*iss\.description/.test(sepHelperBlock)
  && /scCtx\.repairDirectives\s*=\s*directives/.test(sepHelperBlock)
  && sepHelperBlock.indexOf("RP_SELFCHECK.formatRepairDirectives") >= 0);
t("chat.js 复盘 issue 加稳定 id r1... 与 selected:false",
  /id:\s*"r"\s*\+\s*\(reviewIssues\.length\s*\+\s*1\)/.test(sepHelperBlock)
  && /selected:\s*false/.test(sepHelperBlock)
  && /issues\.slice\(0,\s*3\)/.test(sepHelperBlock));
t("chat.js review 默认关闭：由 cfg.review===true 守卫，关闭时不发复盘/不解析复盘",
  /if\(cfg\.review === true &&/.test(sepHelperBlock)
  && sepHelperBlock.indexOf("if(reviewSent) last.previousReview") >= 0
  && /if\(reviewSent\)\{/.test(sepHelperBlock));
t("chat.js 仅在 reviewRequest 非空时设置 scCtx.reviewRequest/repairDirectives",
  /if\(reviewRequest\)\{[\s\S]*?reviewSent = true;[\s\S]*?scCtx\.reviewRequest = reviewRequest/.test(sepHelperBlock)
  && /if\(directives && directives\.length\) scCtx\.repairDirectives = directives/.test(sepHelperBlock)
  && !/h\.push\(/.test(sepHelperBlock));
t("chat.js send/regenerate 传入不含本轮的 h（send 用 h、regen 用 h.slice(0, upto)）",
  /selfcheckSeparatePrepare\(card,\s*h,\s*text/.test(sendBody)
  && /selfcheckSeparatePrepare\(card,\s*h\.slice\(0,\s*upto\),\s*lastUserText/.test(regenBody));
t("chat.js 复盘不写聊天历史、不改正文（无 h.push / 无 content 改写）",
  !/h\.push\([^)]*previousReview/i.test(chatSrc)
  && !/h\.push\([^)]*review/i.test(chatSrc)
  && !/\.content\s*=\s*.*review/i.test(sepHelperBlock));

/* ---------- 4. 档案页静态断言 ---------- */
const panelStart = acSrc.indexOf("/* ============ 写作自检");
const archiveStart = acSrc.indexOf("/* 1h. 2026-12-18 写作自检");
const archiveEnd = acSrc.indexOf("/* 2. 世界书", archiveStart);
const panelBlock = panelStart >= 0 ? acSrc.slice(panelStart, acSrc.indexOf("window.openCardArchive", panelStart)) : "";
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? acSrc.slice(archiveStart, archiveEnd) : "";
const combo = panelBlock + "\n" + archiveBlock;

t("档案页含复盘 checkbox 与 contentOnly checkbox 文案",
  combo.includes('id="selfcheckReview"') && combo.includes("开启上一轮复盘（仅独立调用模式生效）")
  && combo.includes('id="selfcheckReviewContentOnly"') && combo.includes("复盘只读")
  && combo.includes("&lt;content&gt;") && combo.includes("默认关闭"));
t("档案页面板说明注明复盘仅 separate 生效、默认关闭、先复盘后自检",
  /上一轮复盘默认关闭[\s\S]*?separate[\s\S]*?&lt;rp_previous_review&gt;[\s\S]*?&lt;rp_check&gt;/.test(acSrc));
t("档案页 selfcheckReviewHTML 显示上一轮复盘/status/最多 3 条/勾选标签",
  panelBlock.indexOf("function selfcheckReviewHTML") >= 0
  && panelBlock.includes("上一轮复盘") && panelBlock.includes("状态：")
  && panelBlock.includes("最多 3 条") && panelBlock.includes("加入下一轮修复方向")
  && panelBlock.includes("data-selfcheck-review-idx=")
  && panelBlock.includes("selected ? \" checked\" : \"\""));
t("档案页复盘全字段走 esc（type/description/evidence/suggestion/status/id）",
  /const status = pr\.status === "warning" \? "warning" : "ok";/.test(panelBlock)
  && panelBlock.includes("${esc(status)}") && panelBlock.includes("${esc(type)}")
  && panelBlock.includes("${esc(desc)}") && panelBlock.includes("${esc(evidence)}")
  && panelBlock.includes("${esc(suggestion)}") && panelBlock.includes("${esc(id)}")
  && !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(combo));
t("档案页勾选事件委托 addEventListener 并读改写 last 只改 selected",
  /lastEl\.addEventListener\("change"/.test(panelBlock)
  && panelBlock.includes("localStorage.setItem(\"nd_rp_selfcheck_last_v1\"")
  && panelBlock.includes("localStorage.getItem(\"nd_rp_selfcheck_last_v1\"")
  && panelBlock.includes("issue.selected = !!target.checked")
  && panelBlock.includes("data-selfcheck-review-idx"));
t("档案页刷新/保存读写 review 与 reviewContentOnly 并禁用联动",
  /reviewEl\.checked = cfg\.review === true/.test(panelBlock)
  && /reviewContentOnlyEl\.checked = cfg\.reviewContentOnly === true/.test(panelBlock)
  && /reviewContentOnlyEl\.disabled = !\(cfg\.review === true\)/.test(panelBlock)
  && /review:\s*review,\s*reviewContentOnly:\s*reviewContentOnly/.test(panelBlock));

/* ---------- 5. VM/stub：chat.js separate 复盘流程 ---------- */
(async () => {
  const { ctx: sCtx, store: sStore } = mkCtx([]);
  sCtx.RP_PROMPT = P;
  sCtx.RP_SELFCHECK = SC;
  sCtx.mapHistory = h => (h || []).slice();
  sCtx.softPrep = function(ms, label, sig, fn) { return fn(sig); };
  sCtx.llmNeedCfg = function() {};
  let netImpl = async () => "";
  const netCalls = [];
  sCtx.RP_NET = {
    complete: function(cfg, msgs, temp, model, extra) {
      netCalls.push({ cfg, msgs, temp, model, extra });
      return netImpl(cfg, msgs, temp, model, extra);
    }
  };
  const assistCfg = { base: "https://assist.example/v1", key: "sk-assist-secret", model: "assist-m" };
  sCtx.RP_LLM = { resolve: role => (role === "assist" ? assistCfg : null), config: () => assistCfg };
  sCtx.LLM = sCtx.RP_LLM;
  vm.createContext(sCtx);
  vm.runInContext(sepHelperBlock, sCtx, { filename: "chat.selfcheck.review.js" });

  const scCard = { name: "阿茶", description: "茶馆掌柜。", fields: {} };
  const hist = [
    { role: "user", content: "你好" },
    { role: "assistant", content: "<content>上一轮正文：客官请坐。</content>" }
  ];
  const histSnap = JSON.stringify(hist);
  const checkOnly = "<rp_check><item id=\"q1\"><answer>本轮答</answer><evidence>本轮据</evidence></item></rp_check>";
  const reviewAndCheck = `<rp_previous_review><status>warning</status>
    <issue><type>边界</type><description>读心</description><evidence>“我知道”</evidence><suggestion>改观察</suggestion></issue>
    <issue><type>格式</type><description>缺字段</description><evidence>e2</evidence><suggestion>补字段</suggestion></issue>
    <issue><type>语气</type><description>报告式</description><evidence>e3</evidence><suggestion>口语化</suggestion></issue>
    <issue><type>多余</type><description>第四条</description><evidence>e4</evidence><suggestion>丢弃</suggestion></issue>
  </rp_previous_review>
  ${checkOnly}`;
  const prevLastFull = () => ({
    ok: true, mode: "separate",
    items: [{ id: "q1", answer: "上一轮答", evidence: "上一轮据" }],
    previousReview: {
      status: "warning",
      issues: [
        { id: "r1", type: "边界", description: "旧问题一", evidence: "e", suggestion: "  修复方向A  ", selected: true },
        { id: "r2", type: "格式", description: "旧问题二", evidence: "e", suggestion: "", selected: true },
        { id: "r3", type: "语气", description: "旧问题三", evidence: "e", suggestion: "未勾选不传", selected: false }
      ]
    },
    at: 111
  });

  /* A. review 关闭：零变化（不构造复盘、不传修复方向、last 无 previousReview） */
  P.saveSelfcheckCfg({ mode: "separate", preset: defPreset, review: false, reviewContentOnly: false, updatedAt: "" });
  sStore.set("nd_rp_selfcheck_last_v1", JSON.stringify(prevLastFull()));
  netImpl = async () => checkOnly;
  netCalls.length = 0;
  const offRes = await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续", {}, "imported", "阿茶");
  const offLast = JSON.parse(sStore.get("nd_rp_selfcheck_last_v1") || "null");
  const offUser = netCalls[0].msgs[1].content;
  const offSys = netCalls[0].msgs[0].content;
  t("VM review 关闭：不请求复盘、不注入修复方向、system 无复盘模板",
    offSys.indexOf("<rp_previous_review>") < 0
    && offUser.indexOf("上一轮复盘请求") < 0
    && offUser.indexOf("上一轮用户确认的修复方向") < 0
    && offUser.indexOf("修复方向A") < 0
    && offRes && offRes.text.indexOf("[q1] 本轮答") >= 0);
  t("VM review 关闭：last 保持旧结构（无 previousReview/带 items）、不写历史",
    offLast && offLast.ok === true && offLast.mode === "separate"
    && Array.isArray(offLast.items) && offLast.items.length === 1
    && !("previousReview" in offLast)
    && JSON.stringify(hist) === histSnap);

  /* B. review 开启：一次调用先复盘后自检 + 勾选修复方向 + 解析 issues 存 last */
  P.saveSelfcheckCfg({ mode: "separate", preset: defPreset, review: true, reviewContentOnly: false, updatedAt: "" });
  sStore.set("nd_rp_selfcheck_last_v1", JSON.stringify(prevLastFull()));
  netImpl = async () => reviewAndCheck;
  netCalls.length = 0;
  const onRes = await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续", {}, "imported", "阿茶");
  const onLast = JSON.parse(sStore.get("nd_rp_selfcheck_last_v1") || "null");
  const onMsgs = netCalls[0].msgs;
  const onUser = onMsgs[1].content, onSys = onMsgs[0].content;
  t("VM review 开启：一次独立调用发送复盘需求与上一轮正文/答案",
    netCalls.length === 1 && onMsgs.length === 2
    && onSys.indexOf("<rp_previous_review>") >= 0 && onSys.indexOf("<rp_check>") >= 0
    && onUser.indexOf("上一轮复盘请求") >= 0
    && onUser.indexOf("上一轮答") >= 0 && onUser.indexOf("上一轮正文：客官请坐") >= 0
    && onUser.indexOf("输出顺序：先完整输出 <rp_previous_review>") >= 0);
  t("VM review 开启：selected issues 仅传 suggestion/description 修复方向并去重",
    onUser.indexOf("上一轮用户确认的修复方向") >= 0
    && onUser.indexOf("1. 修复方向A") >= 0 && onUser.indexOf("2. 旧问题二") >= 0
    && onUser.indexOf("未勾选不传") < 0
    && onUser.indexOf("3. ") < 0);
  t("VM review 开启：解析复盘 issues 最多 3 条并加 r1..r3/selected:false",
    onLast && onLast.ok === true && onLast.mode === "separate"
    && Array.isArray(onLast.items) && onLast.items.length === 1 && onLast.items[0].answer === "本轮答"
    && onLast.previousReview && onLast.previousReview.status === "warning"
    && onLast.previousReview.issues.length === 3
    && onLast.previousReview.issues.map(x => x.id).join(",") === "r1,r2,r3"
    && onLast.previousReview.issues.every(x => x.selected === false && x.type && x.description && x.evidence && x.suggestion)
    && JSON.stringify(onLast).indexOf("<rp_check>") < 0
    && JSON.stringify(onLast).indexOf("<rp_previous_review>") < 0);
  t("VM review 开启：本轮自检结论仍注入且正文/history 不被改写",
    onRes.text.indexOf("【本轮写作前自检结论") === 0
    && onRes.text.indexOf("[q1] 本轮答") >= 0
    && onRes.text.indexOf("<rp_check>") < 0
    && JSON.stringify(hist) === histSnap);

  /* C. reviewContentOnly 只读 content 正文 */
  P.saveSelfcheckCfg({ mode: "separate", preset: defPreset, review: true, reviewContentOnly: true, updatedAt: "" });
  sStore.set("nd_rp_selfcheck_last_v1", JSON.stringify(prevLastFull()));
  const histFull = [
    { role: "user", content: "你好" },
    { role: "assistant", content: "<thinking>SECRET_THINK</thinking><content>VISIBLE_BODY</content>" }
  ];
  netImpl = async () => checkOnly;
  netCalls.length = 0;
  const coRes = await sCtx.selfcheckSeparatePrepare(scCard, histFull, "继续", {}, "imported", "阿茶");
  const coUser = netCalls[0].msgs[1].content;
  const coReviewSeg = (() => {
    const a = coUser.indexOf("上一轮复盘请求：");
    if (a < 0) return "";
    const ends = [coUser.indexOf("\n上一轮用户确认的修复方向", a), coUser.indexOf("\n请逐题自检：", a)]
      .filter(x => x > a);
    const b = ends.length ? Math.min.apply(null, ends) : -1;
    return b < 0 ? coUser.slice(a) : coUser.slice(a, b);
  })();
  t("VM reviewContentOnly：复盘请求只含 content 正文、不含 thinking",
    coReviewSeg.indexOf("VISIBLE_BODY") >= 0 && coReviewSeg.indexOf("SECRET_THINK") < 0
    && coRes.text.indexOf("[q1] 本轮答") >= 0);

  /* C2. contentOnly 且上一轮无 <content> => 跳过复盘，不产生 previousReview */
  sStore.set("nd_rp_selfcheck_last_v1", JSON.stringify(prevLastFull()));
  const histNoContent = [
    { role: "user", content: "你好" },
    { role: "assistant", content: "<thinking>只有思考</thinking>" }
  ];
  netImpl = async () => checkOnly;
  netCalls.length = 0;
  const coSkipRes = await sCtx.selfcheckSeparatePrepare(scCard, histNoContent, "继续", {}, "imported", "阿茶");
  const coSkipLast = JSON.parse(sStore.get("nd_rp_selfcheck_last_v1") || "null");
  t("VM contentOnly 无 content：跳过复盘、上下文无复盘需求、last 无 previousReview",
    netCalls[0].msgs[1].content.indexOf("上一轮复盘请求") < 0
    && coSkipRes.text.indexOf("[q1] 本轮答") >= 0
    && coSkipLast.ok === true && !("previousReview" in coSkipLast));

  /* D. 无上一轮 assistant / last 不是 ok 或 items 空 => 不构建 review */
  P.saveSelfcheckCfg({ mode: "separate", preset: defPreset, review: true, reviewContentOnly: false, updatedAt: "" });
  sStore.set("nd_rp_selfcheck_last_v1", JSON.stringify(prevLastFull()));
  netImpl = async () => checkOnly;
  netCalls.length = 0;
  const noAsstRes = await sCtx.selfcheckSeparatePrepare(scCard, [{ role: "user", content: "只有用户" }], "继续", {}, "imported", "阿茶");
  const noAsstLast = JSON.parse(sStore.get("nd_rp_selfcheck_last_v1") || "null");
  t("VM 无上一轮 assistant：不构建复盘、无 previousReview、不报错",
    netCalls[0].msgs[1].content.indexOf("上一轮复盘请求") < 0
    && noAsstRes.text.indexOf("[q1] 本轮答") >= 0
    && noAsstLast.ok === true && !("previousReview" in noAsstLast));
  sStore.set("nd_rp_selfcheck_last_v1", JSON.stringify({ ok: true, mode: "separate", items: [], at: 1 }));
  netImpl = async () => checkOnly;
  netCalls.length = 0;
  await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续", {}, "imported", "阿茶");
  t("VM 上一轮 last items 为空：不构建复盘", netCalls[0].msgs[1].content.indexOf("上一轮复盘请求") < 0);
  sStore.set("nd_rp_selfcheck_last_v1", JSON.stringify({ ok: false, mode: "separate", error: "x", items: [], at: 1 }));
  netImpl = async () => checkOnly;
  netCalls.length = 0;
  await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续", {}, "imported", "阿茶");
  t("VM 上一轮 last 失败状态：不构建复盘", netCalls[0].msgs[1].content.indexOf("上一轮复盘请求") < 0);

  /* E. 已发 review 但响应无复盘块 => 按 ok/[] 处理，不阻断且保留 items */
  sStore.set("nd_rp_selfcheck_last_v1", JSON.stringify(prevLastFull()));
  netImpl = async () => checkOnly;
  netCalls.length = 0;
  const noBlockRes = await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续", {}, "imported", "阿茶");
  const noBlockLast = JSON.parse(sStore.get("nd_rp_selfcheck_last_v1") || "null");
  t("VM 响应无复盘块：previousReview={status:ok,issues:[]} 且 items 保留",
    netCalls[0].msgs[1].content.indexOf("上一轮复盘请求") >= 0
    && noBlockRes.text.indexOf("[q1] 本轮答") >= 0
    && noBlockLast.ok === true && noBlockLast.items.length === 1
    && noBlockLast.previousReview && noBlockLast.previousReview.status === "ok"
    && Array.isArray(noBlockLast.previousReview.issues) && noBlockLast.previousReview.issues.length === 0);

  /* F. parseReviewBlock 抛错：不丢 items、不阻断，按 ok/[] 记 */
  sStore.set("nd_rp_selfcheck_last_v1", JSON.stringify(prevLastFull()));
  sCtx.RP_SELFCHECK = Object.assign({}, SC, {
    parseReviewBlock: function(raw) {
      if (String(raw).indexOf("<rp_previous_review>") >= 0) throw new Error("review parse boom");
      return SC.parseReviewBlock(raw);
    }
  });
  netImpl = async () => reviewAndCheck;
  netCalls.length = 0;
  const boomRes = await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续", {}, "imported", "阿茶");
  const boomLast = JSON.parse(sStore.get("nd_rp_selfcheck_last_v1") || "null");
  sCtx.RP_SELFCHECK = SC;
  t("VM 复盘解析抛错：不阻断、保留本轮 items、previousReview 按 ok/[]",
    boomRes.text.indexOf("[q1] 本轮答") >= 0
    && boomLast.ok === true && boomLast.items.length === 1
    && boomLast.previousReview.status === "ok" && boomLast.previousReview.issues.length === 0);

  /* G. 上一轮 assistant 为 raw message 的 text 字段 + mapHistory 形态兼容 */
  sStore.set("nd_rp_selfcheck_last_v1", JSON.stringify(prevLastFull()));
  netImpl = async () => checkOnly;
  netCalls.length = 0;
  const textHist = [
    { role: "user", text: "问" },
    { role: "assistant", text: "<content>TEXT_FIELD_BODY</content>" }
  ];
  P.saveSelfcheckCfg({ mode: "separate", preset: defPreset, review: true, reviewContentOnly: false, updatedAt: "" });
  await sCtx.selfcheckSeparatePrepare(scCard, textHist, "继续", {}, "imported", "阿茶");
  t("VM h 兼容 raw message text 字段作为上一轮正文",
    netCalls[0].msgs[1].content.indexOf("TEXT_FIELD_BODY") >= 0
    && netCalls[0].msgs[1].content.indexOf("上一轮复盘请求") >= 0);

  /* ---------- 6. VM 档案页：勾选保存 last + 下一次 context ---------- */
  const panelEnd = acSrc.indexOf("/* ============ 事件线", panelStart);
  const panelFuncs = acSrc.slice(acNormStart, panelEnd);
  const appStore = new Map();
  const els = {};
  function mkEl(id) {
    const el = {
      id, value: "", checked: false, disabled: false, innerHTML: "", textContent: "",
      handlers: {},
      addEventListener(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); },
      querySelectorAll() { return []; }
    };
    els[id] = el;
    return el;
  }
  ["selfcheckMode", "selfcheckReview", "selfcheckReviewContentOnly", "selfcheckMeta",
   "selfcheckList", "selfcheckLast", "selfcheckSave", "selfcheckMsg"].forEach(mkEl);
  const appCtx = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    JSON, Math, Date, parseInt, isFinite, String, Number, Object, Array, Boolean, RegExp,
    Map, Set, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
    localStorage: {
      getItem: k => appStore.has(k) ? appStore.get(k) : null,
      setItem: (k, v) => { appStore.set(k, String(v)); },
      removeItem: k => { appStore.delete(k); }
    },
    document: {
      getElementById: id => els[id] || null
    },
    esc: s => String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  };
  appCtx.window = appCtx; appCtx.globalThis = appCtx;
  appCtx.RP_SELFCHECK = SC;
  vm.createContext(appCtx);
  vm.runInContext(panelFuncs, appCtx, { filename: "app_character.selfcheck.review.js" });

  appStore.set("nd_rp_selfcheck_cfg_v1", JSON.stringify({
    mode: "separate", preset: defPreset, review: true, reviewContentOnly: false, updatedAt: ""
  }));
  const appLast = {
    ok: true, mode: "separate",
    items: [{ id: "q1", answer: "保留答案", evidence: "保留依据" }],
    previousReview: {
      status: "warning",
      issues: [
        { id: "r1", type: "边界", description: "读心", evidence: "我懂", suggestion: "改观察", selected: false },
        { id: "r2", type: "格式", description: "缺字段", evidence: "缺", suggestion: "补字段", selected: false }
      ]
    },
    at: 987654
  };
  appStore.set("nd_rp_selfcheck_last_v1", JSON.stringify(appLast));
  appCtx.selfcheckPanelBind();
  const rendered = els.selfcheckLast.innerHTML;
  t("VM 档案页：渲染上一轮复盘 status/最多 3 条/问题与勾选框",
    rendered.indexOf("上一轮复盘") >= 0 && rendered.indexOf("状态：") >= 0
    && rendered.indexOf("warning") >= 0 && rendered.indexOf("最多 3 条") >= 0
    && rendered.indexOf("读心") >= 0 && rendered.indexOf("我懂") >= 0
    && rendered.indexOf("补字段") >= 0 && rendered.indexOf("加入下一轮修复方向") >= 0
    && rendered.indexOf("data-selfcheck-review-idx=\"1\"") >= 0);
  t("VM 档案页：cfg 回填复选框并联动 disabled",
    els.selfcheckReview.checked === true && els.selfcheckReviewContentOnly.disabled === false
    && els.selfcheckReviewContentOnly.checked === false);

  const lastHandler = (els.selfcheckLast.handlers.change || [])[0];
  t("VM 档案页：last 容器注册 change 委托事件", typeof lastHandler === "function");
  if (typeof lastHandler === "function") {
    lastHandler({
      target: {
        getAttribute: name => name === "data-selfcheck-review-idx" ? "1" : null,
        checked: true
      }
    });
  }
  const savedLast = JSON.parse(appStore.get("nd_rp_selfcheck_last_v1") || "null");
  const expectedLast = JSON.parse(JSON.stringify(appLast));
  expectedLast.previousReview.issues[1].selected = true;
  t("VM 档案页：勾选读改写 last，仅改 selected、保留 items/status/at/其他 issue",
    JSON.stringify(savedLast) === JSON.stringify(expectedLast)
    && savedLast.items[0].answer === "保留答案"
    && savedLast.previousReview.status === "warning"
    && savedLast.previousReview.issues[0].selected === false
    && savedLast.previousReview.issues[1].selected === true
    && savedLast.at === 987654);

  /* 下一次 separate 调用把勾选 issue 作为修复方向传给模型 */
  sStore.set("nd_rp_selfcheck_last_v1", appStore.get("nd_rp_selfcheck_last_v1"));
  P.saveSelfcheckCfg({ mode: "separate", preset: defPreset, review: true, reviewContentOnly: false, updatedAt: "" });
  netImpl = async () => checkOnly;
  netCalls.length = 0;
  await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续", {}, "imported", "阿茶");
  const nextUser = netCalls[0].msgs[1].content;
  t("VM 勾选结果在下一次 separate 调用作为修复方向传给模型",
    nextUser.indexOf("上一轮用户确认的修复方向") >= 0
    && nextUser.indexOf("1. 补字段") >= 0 && nextUser.indexOf("改观察") < 0);

  /* 档案页保存配置：review/contentOnly checkbox 写入 cfg，关闭 review 时 contentOnly 落 false */
  els.selfcheckMode.value = "separate";
  els.selfcheckReview.checked = true;
  els.selfcheckReviewContentOnly.checked = true;
  const reviewChange = (els.selfcheckReview.handlers.change || [])[0];
  if (typeof reviewChange === "function") reviewChange();
  const cfgOn = JSON.parse(appStore.get("nd_rp_selfcheck_cfg_v1") || "null");
  t("VM 档案页：勾选 review/contentOnly 保存到 cfg 并可回读",
    cfgOn && cfgOn.mode === "separate" && cfgOn.review === true && cfgOn.reviewContentOnly === true
    && appCtx.selfcheckLoadCfg().review === true && appCtx.selfcheckLoadCfg().reviewContentOnly === true);
  els.selfcheckReview.checked = false;
  if (typeof reviewChange === "function") reviewChange();
  const cfgOff = JSON.parse(appStore.get("nd_rp_selfcheck_cfg_v1") || "null");
  t("VM 档案页：关闭 review 保存后 contentOnly 回落 false 且控件禁用",
    cfgOff && cfgOff.review === false && cfgOff.reviewContentOnly === false
    && els.selfcheckReviewContentOnly.disabled === true);

  console.log(`selfcheck_review: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FAIL: exception", e && e.stack || e); process.exit(1); });
