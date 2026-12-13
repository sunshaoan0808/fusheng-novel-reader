/* kimi 审计 U4+U7 小修回归 (2026-12-09):
 * U4 (P1) 快捷工具条删除绕过确认 —— 工具条「删除」必须走 delMsgAsk 确认路径;
 *   全仓 delMsg 的直接调用方只允许出现在确认路径 (delMsgAsk) 内部。
 * U7 (P2) 存储写失败仍报成功 —— saveCfg/setRole 传播真实写结果, applyChatModel
 *   写后回读确认; 失败时提示「保存失败，仍在使用原模型」且不关面板。
 * 零依赖: Node vm 按真实加载顺序载入 rp/llm_roles.js + js/app_chat_core.js;
 * U4 前半为源码接线守卫 (渲染在重 DOM, 仓库已有 test_msgmenu 用同口径)。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function sandbox(fixtures, opts) {
  const mem = new Map();
  Object.keys(fixtures || {}).forEach(k => mem.set(k, JSON.stringify(fixtures[k])));
  const quotaFail = new Set((opts && opts.failKeys) || []);
  const failOnce = Object.create(null);
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => {
      if (quotaFail.has(k) || failOnce[k]) { delete failOnce[k]; throw new Error("QuotaExceededError"); }
      mem.set(k, String(v));
    },
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };
  const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
    Promise, Map, Set, document: { getElementById: () => null, createElement: () => ({ setAttribute() {}, classList: { add() {}, remove() {} } }) },
    addEventListener() {}, confirm: () => true };
  const ctx = vm.createContext(sb);
  sb.window = sb; sb.globalThis = sb;
  return ctx;
}
function load(sb) {
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm_roles.js", "utf8"), sb, { filename: "llm_roles.js" });
  vm.runInContext(fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8"), sb, { filename: "app_chat_core.js" });
}
const run = (sb, expr) => vm.runInContext(expr, sb);

/* ---------- U4: 工具条删除统一走 delMsgAsk 确认路径 ---------- */
{
  const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
  const foreshadow = fs.readFileSync(WWW + "/js/app_foreshadow.js", "utf8");
  /* 三个渲染分支（ghost / 末条AI / 其余消息）的工具条删除都改为 delMsgAsk */
  const toolCalls = (prefs.match(/delMsgAsk\(\$\{jq\(idx\)\}\)/g) || []).length;
  t("U4: 工具条三处删除均走 delMsgAsk", toolCalls === 3);
  t("U4: 渲染层不再有裸 delMsg 直调", /onclick="event\.stopPropagation\(\);delMsg\(/.test(prefs) === false);
  /* 全仓 delMsg 直接调用方只剩确认路径内部（app_foreshadow.js 的 delMsgAsk 体内） */
  const files = ["app.js", "js/app_prefs.js", "js/app_foreshadow.js", "js/app_msgmenu.js", "js/app_plotline.js",
    "js/app_saves.js", "js/app_character.js", "js/app_group.js", "js/app_picker.js", "js/app_chat_core.js"];
  let outside = 0;
  for (const f of files) {
    if (!fs.existsSync(WWW + "/" + f)) continue;
    const src = fs.readFileSync(WWW + "/" + f, "utf8");
    /* 2026-12-13 PF-1 施工：原先写死行号 404–446，注释/代码一动行就误红。
     * 改为按 delMsgAsk→(window.delMsg 定义) 的函数体区间计算豁免区。 */
    const lines = src.split("\n");
    let lo = -1, hi = -1;
    if (f === "js/app_foreshadow.js") {
      lo = lines.findIndex(l => /^window\.delMsgAsk = /.test(l));
      /* 豁免到确认弹窗的两个 onclick 结束（delask_msg 绑定点） */
      const end = lines.findIndex(l => /#delask_msg"\)\.onclick/.test(l));
      hi = end >= 0 ? end : (lo >= 0 ? lo + 60 : -1);
    }
    lines.forEach((line, i) => {
      if (/\bdelMsg\(/.test(line) && !/\bdelMsgAsk\(/.test(line) && !/window\.delMsg = /.test(line)) {
        if (!(f === "js/app_foreshadow.js" && lo >= 0 && i >= lo && i <= hi)) outside++;
      }
    });
  }
  t("U4: delMsg 直接调用方只剩确认路径内部", outside === 0);
  t("U4: delMsgAsk 仍有确认语义（已走 uiConfirm）", /await uiConfirm\("删除消息", "删除这条消息？", "删除"\)/.test(foreshadow)
    && /delask_both/.test(foreshadow) && /delask_msg/.test(foreshadow));
}

/* ---------- U7a: setRole / saveRoles 传播真实写结果 ---------- */
const FIX = {
  nd_api_cfg_v1: { base: "https://legacy/v1", key: "LK", model: "legacy-a" },
  nd_llm_providers_v1: [{ id: "p1", name: "主厂", base: "https://role/v1", key: "RK", models: ["m1", "m2"] }],
  nd_llm_roles_v1: { chat: { pid: "p1", model: "m1" }, distill: null, image: null, tts: null }
};
{
  const sb = sandbox(FIX);
  load(sb);
  t("U7: setRole 正常写回返回 true", run(sb, "LLM_ROLES.setRole('chat', 'p1', 'm2')") === true);
  t("U7: setRole 写回后回读生效", run(sb, "LLM_ROLES.getRoles().chat.model") === "m2");
  t("U7: setRole 未知 role 返回 false", run(sb, "LLM_ROLES.setRole('nope', 'p1', 'm2')") === false);
  t("U7: setRole 清空指派成功", run(sb, "LLM_ROLES.setRole('chat', null, '')") === true);
}
{
  const sb = sandbox(FIX, { failKeys: ["nd_llm_roles_v1"] });
  load(sb);
  t("U7: 存储拒绝时 setRole 返回 false", run(sb, "LLM_ROLES.setRole('chat', 'p1', 'm2')") === false);
  const roles = JSON.parse(sb.localStorage.getItem("nd_llm_roles_v1"));
  t("U7: 存储拒绝时旧指派未被覆盖", roles.chat.model === "m1");
  t("U7: 存储拒绝时 resolve 仍解析旧模型", run(sb, "(LLM_ROLES.resolve('chat')||{}).model") === "m1");
}

/* ---------- U7b: saveCfg 传播写结果 ---------- */
{
  const sb = sandbox(FIX);
  load(sb);
  t("U7: saveCfg 正常写回返回 true", run(sb, "saveCfg({base:'b',key:'k',model:'x'})") === true);
  const sb2 = sandbox(FIX, { failKeys: ["nd_api_cfg_v1"] });
  load(sb2);
  t("U7: saveCfg 存储拒绝返回 false", run(sb2, "saveCfg({base:'b',key:'k',model:'x'})") === false);
  t("U7: saveCfg 失败后旧配置未被破坏", run(sb2, "getCfg().model") === "m1");
}

/* ---------- U7c: applyChatModel 写后回读确认；失败不报成功 ---------- */
{
  const sb = sandbox(FIX);
  load(sb);
  t("U7: 旧表单路径切换成功且回读生效",
    run(sb, "applyChatModel('legacy-b')") === true && run(sb, "getCfg().model") === "legacy-b");
  const sb3 = sandbox({
    nd_api_cfg_v1: { base: "https://legacy/v1", key: "LK", model: "legacy-a" },
    nd_llm_providers_v1: [], nd_llm_roles_v1: { chat: null, distill: null, image: null, tts: null }
  });
  load(sb3);
  t("U7: role 路径切换成功且回读生效",
    run(sb3, "applyChatModel('m2')") === true && run(sb3, "getCfg().model") === "m2");
}
{
  /* role 指派路径写失败 → applyChatModel 必须返回 false, 旧模型仍在 */
  const sb = sandbox(FIX, { failKeys: ["nd_llm_roles_v1"] });
  load(sb);
  t("U7: role 路径写失败 applyChatModel 返回 false", run(sb, "applyChatModel('m2')") === false);
  t("U7: role 路径写失败后生效模型仍是原值", run(sb, "getCfg().model") === "m1");
}
{
  /* 旧表单路径写失败 → 同样返回 false, 旧模型仍在 */
  const sb = sandbox({
    nd_api_cfg_v1: { base: "https://legacy/v1", key: "LK", model: "legacy-a" },
    nd_llm_providers_v1: [], nd_llm_roles_v1: { chat: null, distill: null, image: null, tts: null }
  }, { failKeys: ["nd_api_cfg_v1"] });
  load(sb);
  t("U7: 旧表单路径写失败 applyChatModel 返回 false", run(sb, "applyChatModel('legacy-b')") === false);
  t("U7: 旧表单路径写失败后生效模型仍是原值", run(sb, "getCfg().model") === "legacy-a");
}
{
  /* 失败提示语义: pickChatModel 失败时提示「保存失败，仍在使用原模型」且不关面板 */
  const core = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
  const pick = core.slice(core.indexOf("function pickChatModel"), core.indexOf("function chatModelManualApply"));
  t("U7: 失败提示为「保存失败，仍在使用原模型」", pick.indexOf("保存失败，仍在使用原模型") >= 0);
  t("U7: 失败时不关面板（关闭在成功分支之后）",
    pick.indexOf("applyChatModel(m)") < pick.indexOf("closeChatModelPicker();")
    && pick.indexOf("已切换到 ") > pick.indexOf("closeChatModelPicker();"));
  {
    const sb = sandbox(FIX);
    load(sb);
    t("U7: 空模型名不算成功", run(sb, "applyChatModel('')") === false);
  }
}

console.log("auditfix_u4u7: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
