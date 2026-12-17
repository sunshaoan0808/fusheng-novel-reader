/* ST 角色卡局部正则（extensions.regex_scripts）回归测试（纯 Node，不依赖浏览器）。
 * 覆盖：normalizeTavern 提取/清洗/上限、ensureCompat 旧卡回填、用户级开关与恢复、
 * 角色卡脚本与预设脚本合并应用/不串卡、单聊/穿越解析与缺字段不抛错。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkCtx(){
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    key: i => Object.keys(store)[i] || null,
    get length(){ return Object.keys(store).length; }
  };
  const ctx = { console, localStorage, setTimeout, clearTimeout, TextDecoder,
    atob: s => Buffer.from(String(s), "base64").toString("binary"),
    btoa: s => Buffer.from(String(s), "binary").toString("base64") };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.__DATA__ = { runs: {}, rp_cards: {} };
  vm.createContext(ctx);
  ["rp/escutil.js", "rp/prompt.js", "rp/preset.js", "rp/cardimport.js"]
    .forEach(f => vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f }));
  return { ctx, store };
}
const run = (ctx, code) => vm.runInContext(code, ctx);

let pass = 0, fail = 0;
const t = (n, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", n); } };

/* ---------- 1) normalizeTavern 提取 / 字段清洗 / 上限 ---------- */
(function(){
  const { ctx } = mkCtx();
  const CI = run(ctx, "RP_CARDIMPORT");
  const longFind = "a".repeat(5000);
  const longRep = "b".repeat(5000);
  const longName = "名".repeat(200);
  const longScripts = [];
  for(let i = 0; i < 150; i++)
    longScripts.push({ scriptName: "s" + i, findRegex: "x" + i, replaceString: "y" });
  const card = CI.normalizeTavern({
    name: "卡A",
    extensions: {
      regex_scripts: [
        { id: "r1", scriptName: "脚本一", findRegex: "/foo/gi", replaceString: "bar",
          trimStrings: ["x", 123, null, ""], placement: [1, 2, "2", "bad"],
          disabled: false, markdownOnly: true, promptOnly: true,
          minDepth: 0, maxDepth: "5", runOnEdit: true,
          extraField: "should-drop", unsupported: { deep: true } },
        { scriptName: "缺 findRegex" },
        null,
        "string-entry",
        [],
        { scriptName: "坏正则", findRegex: "([a/" },
        { scriptName: "非字符串 find", findRegex: 123 },
        { id: "long", scriptName: longName, findRegex: longFind, replaceString: longRep,
          placement: [2] }
      ]
    }
  });
  t("normalizeTavern 提取 regex_scripts", Array.isArray(card.regexScripts) && card.regexScripts.length === 2);
  const r0 = card.regexScripts[0];
  t("normalizeTavern 保留 ST 字段", r0 && r0.id === "r1" && r0.scriptName === "脚本一"
    && r0.findRegex === "/foo/gi" && r0.replaceString === "bar"
    && r0.disabled === false && r0.markdownOnly === true && r0.promptOnly === true
    && r0.minDepth === 0 && r0.maxDepth === 5 && r0.runOnEdit === true);
  t("normalizeTavern 只保留白名单字段", r0 && !("extraField" in r0) && !("unsupported" in r0));
  t("normalizeTavern trimStrings/placement 清洗",
    r0 && r0.trimStrings.length === 2 && r0.trimStrings[0] === "x" && r0.trimStrings[1] === "123"
    && r0.placement.length === 2 && r0.placement[0] === 1 && r0.placement[1] === 2);
  const r1 = card.regexScripts[1];
  t("normalizeTavern 字符串截断 4000/120",
    r1 && r1.findRegex.length === 4000 && r1.replaceString.length === 4000 && r1.scriptName.length === 120);
  const many = CI.normalizeTavern({ name: "多", extensions: { regex_scripts: longScripts } });
  t("normalizeTavern regex_scripts 最多 100 条", many.regexScripts.length === 100);

  const empty1 = CI.normalizeTavern({ name: "无扩展" });
  const empty2 = CI.normalizeTavern({ name: "坏扩展", extensions: { regex_scripts: "not-array" } });
  const empty3 = CI.normalizeTavern({ name: "坏条目", extensions: { regex_scripts: [null, 1, {}, { findRegex: null }] } });
  t("normalizeTavern 缺字段/坏输入返回空数组不抛错",
    empty1.regexScripts.length === 0 && empty2.regexScripts.length === 0 && empty3.regexScripts.length === 0);
})();

/* ---------- 2) ensureCompat 旧卡从 raw.extensions 回填（不写回存储） ---------- */
(function(){
  const { ctx, store } = mkCtx();
  const CI = run(ctx, "RP_CARDIMPORT");
  const old = {
    id: "old1", name: "旧卡",
    raw: { extensions: { regex_scripts: [
      { scriptName: "旧卡脚本", findRegex: "/old/g", replaceString: "new",
        placement: [2], promptOnly: true, disabled: false },
      { scriptName: "坏", findRegex: "" }
    ] } }
  };
  const out = CI.ensureCompat(old);
  t("ensureCompat 回填 card.regexScripts", out === old && Array.isArray(old.regexScripts)
    && old.regexScripts.length === 1 && old.regexScripts[0].scriptName === "旧卡脚本");
  t("ensureCompat 不写回存储", !("nd_imported_cards" in store));
  const noRaw = CI.ensureCompat({ id: "old2", name: "无 raw" });
  t("ensureCompat 无 raw 也补空数组", Array.isArray(noRaw.regexScripts) && noRaw.regexScripts.length === 0);
  t("ensureCompat(null) 不抛错", CI.ensureCompat(null) === null);
})();

/* ---------- 3) 用户级开关覆盖与恢复默认（与预设 key 隔离） ---------- */
(function(){
  const { ctx, store } = mkCtx();
  const CR = run(ctx, "RP_CARD_REGEX");
  const card = {
    id: "cardB", name: "卡B",
    regexScripts: [
      { scriptName: "默认开", findRegex: "a", replaceString: "A", placement: [2], disabled: false, promptOnly: true },
      { scriptName: "默认关", findRegex: "b", replaceString: "B", placement: [2], disabled: true, promptOnly: true }
    ]
  };
  let list = CR.scriptsForCard(card);
  t("尊重脚本自带 disabled", list.length === 2 && list[0].disabled === false && list[1].disabled === true);
  CR.regexSetDisabled("cardB", 0, true);
  CR.regexSetDisabled("cardB", 1, false);
  t("开关覆盖存独立 key nd_cardregex_off_<cardId>",
    !!store["nd_cardregex_off_cardB"] && !("nd_stregex_off_cardB" in store));
  list = CR.scriptsForCard(card);
  t("用户覆盖生效（停用默认开 / 启用默认关）",
    list[0].disabled === true && list[1].disabled === false);
  t("不改原卡数据", card.regexScripts[0].disabled === false && card.regexScripts[1].disabled === true);
  CR.regexResetDisabled("cardB");
  list = CR.scriptsForCard(card);
  t("恢复默认清除覆盖并回到脚本原始 disabled",
    !("nd_cardregex_off_cardB" in store) && list[0].disabled === false && list[1].disabled === true);
})();

/* ---------- 4) 角色卡脚本 + 预设脚本合并应用 / 不串卡 / 缺字段不抛错 ---------- */
(function(){
  const { ctx } = mkCtx();
  const CI = run(ctx, "RP_CARDIMPORT");
  const CR = run(ctx, "RP_CARD_REGEX");
  const P = run(ctx, "RP_PROMPT");
  const ST = run(ctx, "RP_ST_REGEX");
  const presetScripts = [
    { scriptName: "预设", findRegex: "/BASE/g", replaceString: "[PRESET]",
      placement: [2], promptOnly: true, markdownOnly: true, disabled: false }
  ];
  const preset = {
    id: "p1", name: "测试预设",
    prompts: [
      { name: "sys", role: "system", content: "SYS", marker: false, enabled: true, injection_position: "", injection_depth: null },
      { name: "hist", role: "system", content: "", marker: true, identifier: "chatHistory", enabled: true, injection_position: "", injection_depth: null }
    ],
    regexScripts: presetScripts
  };
  const cardA = CI.normalizeTavern({
    name: "卡A",
    extensions: { regex_scripts: [
      { scriptName: "卡A提示", findRegex: "/SECRET/g", replaceString: "[CARDA]",
        placement: [2], promptOnly: true, disabled: false },
      { scriptName: "卡A显示", findRegex: "/CARDDISP/g", replaceString: "CARD_BLOCK",
        placement: [2], markdownOnly: true, disabled: false },
      { scriptName: "卡A默认停用", findRegex: "/BASE/g", replaceString: "SHOULD_NOT",
        placement: [2], promptOnly: true, disabled: true }
    ] }
  });
  const cardB = CI.normalizeTavern({
    name: "卡B",
    extensions: { regex_scripts: [
      { scriptName: "卡B提示", findRegex: "/SECRET/g", replaceString: "[CARDB]",
        placement: [2], promptOnly: true, disabled: false }
    ] }
  });
  CI.add(cardA); CI.add(cardB);

  /* 4a) prompt.js buildMessages: 预设正则 + 当前卡正则合并，脚本自带 disabled 生效 */
  const msgs = [
    { role: "user", content: "BASE SECRET" },
    { role: "assistant", content: "BASE SECRET" }
  ];
  const built = P.buildMessages(cardA, { history: msgs, worldbook: [] }, { maxContext: 32768, stPreset: preset });
  const assistantMsg = built.messages.filter(m => m.role === "assistant").slice(-1)[0];
  t("buildMessages 合并应用预设与角色卡 promptOnly 正则",
    assistantMsg && assistantMsg.content.indexOf("[PRESET]") >= 0
    && assistantMsg.content.indexOf("[CARDA]") >= 0
    && assistantMsg.content.indexOf("SHOULD_NOT") < 0);
  t("applyPrompt 不改写原历史消息数组",
    msgs[1].content === "BASE SECRET");

  /* 4b) 单聊 currentScripts 跟随 CHAT，切卡不串用，离开为空 */
  ctx.CHAT = { mode: "single", runId: "imported", name: "卡A" };
  let cur = CR.currentScripts();
  t("单聊当前卡脚本只取当前卡启用项", cur.length === 2 && cur.some(s => s.scriptName === "卡A提示")
    && !cur.some(s => s.scriptName === "卡B提示")
    && !cur.some(s => s.scriptName === "卡A默认停用"));
  CR.regexSetDisabled(cardA.id, 0, true);
  t("用户停用后当前卡启用脚本立即减少", CR.currentScripts().length === 1
    && CR.currentScripts()[0].scriptName === "卡A显示");
  CR.regexResetDisabled(cardA.id);
  ctx.CHAT = { mode: "single", runId: "imported", name: "卡B" };
  cur = CR.currentScripts();
  t("切换角色后只应用新卡脚本，不串用旧卡",
    cur.length === 1 && cur[0].scriptName === "卡B提示");
  ctx.CHAT = { mode: "single", runId: null, name: null };
  t("离开聊天后当前卡脚本失效为空", CR.currentScripts().length === 0);

  /* 4c) applyDisplay: 预设 + 当前卡 markdownOnly 合并；预设列表行为不变 */
  const disp = ST.applyDisplay("BASE CARDDISP", "assistant",
    presetScripts.concat(CR.scriptsForCard(cardA)), { depth: 0 });
  t("applyDisplay 合并应用预设与角色卡 markdownOnly 正则",
    disp.blocks.length === 2 && disp.text.indexOf("@@STREG0@@") >= 0 && disp.text.indexOf("@@STREG1@@") >= 0);

  /* 4d) 穿越路径可拿到卡片世界绑定的卡；会话缺失时返回空且不抛错 */
  const travOk = { id: "t1", mode: "soul", worldKind: "card", worldId: cardA.id, charName: "卡A" };
  ctx.RP_TRAVERSE = { get: id => (id === "t1" ? travOk : null) };
  ctx.CHAT = { mode: "traverse", travId: "t1" };
  cur = CR.currentScripts();
  t("穿越卡片世界能解析当前角色卡脚本",
    cur.length === 2 && cur.some(s => s.scriptName === "卡A提示"));
  ctx.CHAT = { mode: "traverse", travId: "missing" };
  t("穿越会话缺失返回空不抛错", CR.currentScripts().length === 0);

  /* 4e) 缺字段/坏输入不抛错 */
  let safe = true;
  try{
    CR.scriptsForCard(null);
    CR.scriptsForCard(undefined);
    CR.scriptsForCard({});
    CR.scriptsForCard("no-such-card");
    CR.scriptsForCard({ id: "bad", regexScripts: "not-array" });
    CR.activeScripts();
    CR.activeScripts({});
    CR.activeScripts({ chat: null });
    CR.currentScripts();
    ST.applyPrompt([{ role: "assistant", content: "x" }], null, {});
    ST.applyDisplay("x", "assistant", null, {});
  }catch(e){ safe = false; }
  t("缺字段/坏输入不抛错", safe);
})();

/* ---------- 5) 正则管理页包含角色卡局部正则区与来源文案 ---------- */
(function(){
  const lore = fs.readFileSync(WWW + "/js/app_lore.js", "utf8");
  t("stRegexMgr 页面包含角色卡局部正则区",
    lore.indexOf("角色卡局部正则") >= 0 && lore.indexOf("cardRegexSectionHTML") >= 0);
  t("角色卡正则区显示卡名/id 与来源标签",
    lore.indexOf("角色卡 id") >= 0 && lore.indexOf("来源：角色卡局部") >= 0);
  t("角色卡正则区支持停用/启用与恢复默认",
    lore.indexOf("window.cardRegexToggle") >= 0 && lore.indexOf("window.cardRegexReset") >= 0
    && lore.indexOf("恢复角色卡默认开关") >= 0);
})();

console.log(`test_card_regex: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
