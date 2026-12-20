/* 引擎补强回归（对标平台级 RP 引擎；在上游 A1 诊断 / airpb1 之上只补上游没有的部分）：
 * 1. JSONPatch 的 insert 算子 + 变量仓前后做差（diffVars）
 * 2. 回溯锚点快照纳入变量仓（此前回溯后 <UpdateVariable> 变量留在「未来」）
 * 3. 请求带 prompt_cache_key 路由键，网关 400 时自动去掉重发并停止附带
 * 4. 世界书：8 条上限在预算裁剪之后计数；ST position=4 插进聊天记录（depth + role）
 * 5. 预设条目 injection_position 的数值 1 兼容为 "chat"
 * 6. 触发词高亮（玩家原话里标出命中的世界书触发词）
 * 7. 不再参考（级联屏蔽）
 * 零依赖：node tests/test_engine_strengthen.js
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const read = f => fs.readFileSync(WWW + "/" + f, "utf8");
const count = (s, re) => (s.match(re) || []).length;

(async () => {
  /* ---------- 1. insert 算子 + diffVars ---------- */
  const V = require("../" + WWW + "/rp/vars.js");
  const base = { bag: ["a", "b"], name: "阿绫" };
  const r = V.applyPatch(JSON.parse(JSON.stringify(base)), [
    { op: "insert", path: "/bag/1", value: "c" },
    { op: "insert", path: "/bag/-", value: "d" },
    { op: "insert", path: "/bag/99", value: "e" },              /* 下标超出：追加到末尾 */
  ]);
  t("insert 按下标插入", r.doc.bag[1] === "c" && r.doc.bag[3] === "d" && r.doc.bag[4] === "e");
  t("insert 计入 applied 且无报错", r.applied === 3 && r.errors.length === 0);
  const dv = V.diffVars({ a: { b: 1, c: 2 }, d: "x", keep: [1, 2] }, { a: { b: 5, c: 2 }, d: "y", e: 3, keep: [1, 2] });
  t("diffVars 列出变化路径", JSON.stringify(dv) === JSON.stringify([
    { path: "a.b", from: 1, to: 5 }, { path: "d", from: "x", to: "y" }, { path: "e", from: "—", to: 3 }]));
  t("diffVars 删除记 to=null", V.diffVars({ g: 1 }, {})[0].to === null);
  t("diffVars 无差异返回空", V.diffVars({ a: 1 }, { a: 1 }).length === 0);
  t("diffVars 封顶 12 条", V.diffVars({}, Object.fromEntries(Array.from({ length: 20 }, (_, i) => ["k" + i, i])), 12).length === 12);
  const wireSrc = read("rp/wiring.js");
  t("settleReply 用上游的变量作用域，结算前后做差并以 kind=var 通知进结算条",
    /RP_VARS\.diffVars\(__before, RP_VARS\.load\(__varScope\), 12\)/.test(wireSrc) && /kind: "var"/.test(wireSrc) && /scope: __varScope/.test(wireSrc));

  /* ---------- 2. 回溯带回变量仓 ---------- */
  const savesSrc = read("js/app_saves.js");
  function extract(name){
    const pats = ["function\\s+" + name + "\\s*\\(", "(?:let|const|var)\\s+" + name + "\\s*=\\s*function\\s*\\(",
      name + "\\s*=\\s*\\([^)]*\\)\\s*=>", "window\\." + name + "\\s*=\\s*\\([^)]*\\)\\s*=>",
      name + "\\s*=\\s*async\\s*\\([^)]*\\)\\s*=>", "window\\." + name + "\\s*=\\s*async\\s*\\([^)]*\\)\\s*=>"];
    for(const p of pats){
      const m = savesSrc.match(new RegExp(p));
      if(!m) continue;
      const j = savesSrc.indexOf("{", m.index);
      let depth = 0;
      for(let k = j; k < savesSrc.length; k++){
        if(savesSrc[k] === "{") depth++;
        else if(savesSrc[k] === "}"){ depth--; if(!depth) return savesSrc.slice(m.index, k + 1); }
      }
    }
    throw new Error("not found: " + name);
  }
  const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));
  const store = {};
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const histDB = {};
  const ctx = {
    console, localStorage, JSON, Date, Math, Object, Array, String, Number, RegExp,
    CHAT: {mode: "single", runId: "r1", name: "阿绫"},
    chatHistKey: () => "nd_chat_r1_阿绫",
    getHist: k => clone(histDB[k] || []),
    saveHist: (k, h) => { histDB[k] = clone(h); },
    RP_MEM: { get: () => null, save: () => {}, clear: () => {} },
    getPlot: () => null, savePlot: () => {},
    uiConfirm: async () => true,
    rpToast: () => {},
    uiMessage: () => {},
    esc: x => String(x == null ? "" : x),
    renderChat: () => {}, achvUnlock: () => {},
    BRANCH_KEY: "nd_branchsrc",
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("rp/vars.js"), ctx);   /* 真 RP_VARS */
  vm.runInContext("var REWIND_MAX = 20, REWIND_DAYS = 7;", ctx);
  const fns = ["savesKey", "savesStoreGet", "savesStoreSet", "getSaves", "getBranchSrc",
    "setBranchSrc", "rewindCheck", "snapRewindIdx", "stateJournalKey", "stateJournalRead",
    "stateJournalWrite", "cloneState", "cloneSnap", "currentSingleSnap", "captureStateSnapshot",
    "restoreStateForRewind", "wlHas", "lsTextRaw", "lsParseRaw", "lsWriteRaw", "wlSlotRead",
    "currentWorldlineSnap", "restoreWorldlineSnap", "wlSnippet", "wlWho", "wlMsgBrief"];
  const missing = [];
  for(const f of fns){ try{ vm.runInContext(extract(f), ctx); }catch(e){ missing.push(f); } }
  let rewindOk = true;
  try{ vm.runInContext(extract("rewindMsg"), ctx); }catch(e){ rewindOk = false; }
  if(missing.length || !rewindOk) console.log("  (回溯段依赖函数缺失，改用源码断言): " + missing.join(","));
  const VSCOPE = "nd_rp_vars_v1::r1::阿绫";
  if(!missing.length && rewindOk){
    const k = "nd_chat_r1_阿绫", now = Date.now();
    const h = [
      {mid: "u1", role: "user", content: "第1条", ts: now - 9000},
      {mid: "a1", role: "assistant", content: "第1答", ts: now - 8000},
      {mid: "u2", role: "user", content: "第2条", ts: now - 7000},
      {mid: "a2", role: "assistant", content: "第2答", ts: now - 6000},
    ];
    histDB[k] = clone(h);
    store[VSCOPE] = JSON.stringify({ budget: 100, trust: 50 });
    ctx.__h = clone(h.slice(0, 2));
    vm.runInContext("captureStateSnapshot(__h)", ctx);
    const j0 = vm.runInContext("stateJournalRead()", ctx)[0];
    t("锚点快照含变量仓", !!j0 && JSON.stringify(j0.vars) === JSON.stringify({ budget: 100, trust: 50 }));
    store[VSCOPE] = JSON.stringify({ budget: 70, trust: 55 });
    await vm.runInContext("rewindMsg(2)", ctx);
    t("回溯后变量仓回退到锚点", JSON.stringify(JSON.parse(store[VSCOPE])) === JSON.stringify({ budget: 100, trust: 50 }));
    histDB[k] = clone(h);
    store[VSCOPE] = JSON.stringify({ budget: 1 });
    const jr = vm.runInContext("stateJournalRead()", ctx).filter(e => e.mid !== "a1");
    jr.push({mid: "a1", ts: Date.now(), mem: null, favor: null, relations: []});
    store["nd_statejournal_" + k] = JSON.stringify(jr);
    await vm.runInContext("rewindMsg(2)", ctx);
    t("旧快照无 vars 保留当前变量仓", store[VSCOPE] === JSON.stringify({ budget: 1 }));
    histDB[k] = clone(h);
    const savedVars = ctx.RP_VARS;
    ctx.RP_VARS = undefined;
    ctx.__h = clone(h.slice(0, 2));
    t("无 RP_VARS 时快照不崩", vm.runInContext("captureStateSnapshot(__h)", ctx) === true);
    ctx.RP_VARS = savedVars;
  }else{
    t("源码：快照写入变量仓", /vars = cloneState\(RP_VARS\.load\(RP_VARS\.scopeKey\(CHAT\.runId \|\| "imported", CHAT\.name \|\| ""\)\)\)/.test(savesSrc));
    t("源码：回溯恢复变量仓", /RP_VARS\.save\(RP_VARS\.scopeKey\(CHAT\.runId \|\| "imported", CHAT\.name \|\| ""\), cloneState\(snap\.vars\) \|\| \{\}\)/.test(savesSrc));
  }

  /* ---------- 3. prompt_cache_key ---------- */
  const enc = new TextEncoder();
  const sse = 'data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
  const bodies = [];
  let failNext = false;
  const sb = { console, JSON, Math, Date, Object, Array, String, Number, RegExp,
    parseInt, parseFloat, isFinite, isNaN, setTimeout, clearTimeout, TextDecoder, TextEncoder, AbortController,
    localStorage: { getItem: () => null, setItem: () => {} },
    fetch: async (url, opt) => {
      bodies.push(JSON.parse(opt.body));
      if(failNext){ failNext = false; return { ok: false, status: 400, json: async () => ({}) }; }
      let sent = false;
      return { ok: true, json: async () => ({ choices: [{ message: { content: "非流式" }, finish_reason: "stop" }] }),
        body: { getReader: () => ({ read: async () => {
          if(sent) return { done: true };
          sent = true;
          return { done: false, value: enc.encode(sse) };
        } }) } };
    },
  };
  vm.createContext(sb); sb.window = sb; sb.globalThis = sb;
  vm.runInContext(read("rp/chat.js"), sb, { filename: "chat.js" });
  vm.runInContext("globalThis.RP_NET = RP_NET;", sb);
  const cfg = { base: "http://x/v1", key: "k", model: "m" };
  const ms = [{ role: "user", content: "hi" }];
  const NET = sb.RP_NET;
  await NET.stream(cfg, ms, { temperature: 0.9 }, () => {});
  t("未注入解析器：请求体不带缓存键", !("prompt_cache_key" in bodies[0]));
  NET.setCacheKeyResolver(() => "nd_chat_r1_阿绫");
  const o1 = await NET.stream(cfg, ms, { temperature: 0.9 }, () => {});
  t("流式请求带 prompt_cache_key", bodies[1].prompt_cache_key === "nd_chat_r1_阿绫" && o1 === "好");
  await NET.complete(cfg, ms, 0.3);
  t("非流式请求带 prompt_cache_key", bodies[2].prompt_cache_key === "nd_chat_r1_阿绫");
  NET.setCacheKeyResolver(() => "");
  await NET.stream(cfg, ms, { temperature: 0.9 }, () => {});
  t("解析器返回空串不带字段", !("prompt_cache_key" in bodies[3]));
  NET.setCacheKeyResolver(() => "x".repeat(100));
  await NET.stream(cfg, ms, { temperature: 0.9 }, () => {});
  t("缓存键截到 64 字符", bodies[4].prompt_cache_key.length === 64);
  NET.setCacheKeyResolver(() => { throw new Error("boom"); });
  await NET.stream(cfg, ms, { temperature: 0.9 }, () => {});
  t("解析器抛错不带字段不崩", !("prompt_cache_key" in bodies[5]));
  NET.setCacheKeyResolver(() => "nd_chat_r1_阿绫");
  failNext = true;
  const o2 = await NET.stream(cfg, ms, { temperature: 0.9 }, () => {});
  t("400 时去掉字段重发成功", o2 === "好" && bodies.length === 8
    && bodies[6].prompt_cache_key === "nd_chat_r1_阿绫" && !("prompt_cache_key" in bodies[7]));
  t("400 后标记停用", NET.cacheKeyOff() === true);
  await NET.stream(cfg, ms, { temperature: 0.9 }, () => {});
  t("400 之后的请求不再带", !("prompt_cache_key" in bodies[8]));
  t("应用层只给单聊注入缓存键", /RP_NET\.setCacheKeyResolver\(/.test(read("js/app_chat_core.js")) && /CHAT\.mode === "single" \? chatHistKey\(\) : ""/.test(read("js/app_chat_core.js")));

  /* ---------- 4a. 世界书：8 条上限在预算裁剪之后计数 ---------- */
  const lc = { console }; lc.window = lc; lc.globalThis = lc;
  vm.createContext(lc);
  vm.runInContext(read("rp/lorebook.js"), lc);
  const LB = lc.RP_LOREBOOK;
  const mk = (i, content) => ({ name: "条目" + i, key: ["剑"], content: content || ("设定" + i) });
  const ten = [mk(1, "长".repeat(900))].concat(Array.from({length: 9}, (_, i) => mk(i + 2)));
  const b = LB.build(ten, "提到剑", 900, 2);
  const reasonOf = (res, title) => (res.diagnostics.filter(d => d.name === title)[0] || {}).reason;
  t("被预算挤掉的大条目不占 8 条名额", b.hits.length === 8 && !b.hits.some(h => h.title === "条目1") && b.text.indexOf("条目9") >= 0);
  t("被预算挤掉的条目标 budget-exceeded", reasonOf(b, "条目1") === "budget-exceeded");
  const b12 = LB.build(Array.from({length: 12}, (_, i) => mk(i + 1)), "提到剑", 9000, 2);
  t("单轮注入仍封顶 8 条且超出者标 hit-limit", b12.hits.length === 8 && reasonOf(b12, "条目12") === "hit-limit" && reasonOf(b12, "条目1") === "matched");
  const anch = [{ name: "人设段", key: ["剑"], content: "甲", placement: "personality" }].concat(Array.from({length: 8}, (_, i) => mk(i + 2)));
  const ba = LB.build(anch, "提到剑", 9000, 2);
  t("锚定条目与默认段共用 8 条上限", ba.hits.length === 8 && ba.placed.core === "- 《人设段》：甲" && reasonOf(ba, "条目9") === "hit-limit");
  const anch2 = [{ name: "人设段", key: ["剑"], content: "甲", placement: "personality" }, mk(2, "长".repeat(900))].concat(Array.from({length: 7}, (_, i) => mk(i + 3)));
  const ba2 = LB.build(anch2, "提到剑", 900, 2);
  t("锚定条目在前也不让预算挤掉的条目占名额", ba2.hits.length === 8 && ba2.placed.core === "- 《人设段》：甲");

  /* ---------- 4b. 世界书：ST position 4 插进聊天记录 ---------- */
  const st = LB.importST({ entries: {
    a: { name: "合影规则", comment: "合影规则", content: "合影前先征得同意", key: ["合影"], position: 4, depth: 3, role: 0 },
    b: { name: "别名", comment: "别名", content: "正文", key: ["别名"], position: 4, depth: 2, role: 2, scan_depth: 6 },
    c: { name: "缺深度", comment: "缺深度", content: "正文丙", key: ["丙"], position: 4 },
    d: { name: "普通", comment: "普通", content: "正文丁", key: ["丁"], position: 1 },
  }});
  const byName = n => st.filter(e => e.name === n)[0];
  t("position 4 -> placement chat 且保留 depth", byName("合影规则").placement === "chat" && byName("合影规则").injectionDepth === 3 && byName("合影规则").depth === 3);
  t("role 0/1/2 映射 system/user/assistant", byName("合影规则").injectionRole === "system" && byName("别名").injectionRole === "assistant");
  t("scan_depth 与插入深度分开", byName("别名").depth === 6 && byName("别名").injectionDepth === 2);
  t("缺 depth 默认插在最新一条之前", byName("缺深度").injectionDepth === 1);
  t("position 1 仍走人设段", byName("普通").placement === "personality" && byName("普通").injectionDepth === 1);
  const ex = LB.exportST(st).entries;
  const exBy = n => Object.keys(ex).map(k => ex[k]).filter(e => e.comment === n)[0];
  t("导出回写 position 4 与插入深度", exBy("合影规则").position === 4 && exBy("合影规则").depth === 3 && exBy("合影规则").role === 0);
  t("导出回写扫描窗口", exBy("别名").depth === 2 && exBy("别名").scan_depth === 6 && exBy("别名").role === 2);
  t("导出不给普通条目写 role", exBy("普通").position === "after_char" && exBy("普通").role === undefined);
  const bc = LB.build(st, ["丙", "合影"], 9000, 2);
  t("build 把 chat 条目单列", bc.chat.length === 2 && bc.text === "" && bc.hits.length === 2);

  /* 组装：经典与 ST 预设两条路径都把条目插到历史里的指定深度 */
  const pc = { console, setTimeout, clearTimeout, AbortController,
    localStorage: { getItem: () => null, setItem: () => {} } };
  pc.window = pc; pc.globalThis = pc; pc.CHAT = { mode: "single", name: "林远" };
  pc.getSceneText = () => ""; pc.getChapterIdx = () => 1;
  pc.__DATA__ = { runs: {}, rp_cards: {} };
  vm.createContext(pc);
  for(const f of ["lorebook", "prompt", "preset"]) vm.runInContext(read("rp/" + f + ".js"), pc);
  vm.runInContext("globalThis.RP_PROMPT=RP_PROMPT;globalThis.RP_PRESET=RP_PRESET;", pc);
  const H = [
    { role: "user", content: "开场" },
    { role: "assistant", content: "回应一" },
    { role: "user", content: "回应二" },
    { role: "assistant", content: "回应三" },
    { role: "user", content: "我们去拍照合影吧" },
  ];
  const card = { name: "林远", fields: { core_identity: "货郎" } };
  const budgets = [{ maxContext: 32768 },
    { maxContext: 32768, stPreset: { prompts: [
      { name: "角色", role: "system", marker: true, identifier: "charDescription", enabled: true },
      { name: "历史", role: "system", marker: true, identifier: "chatHistory", enabled: true }] } }];
  budgets.forEach((budget, bi) => {
    const wb = [
      { name: "深度1规则", key: ["合影"], content: "深度一正文", placement: "chat", injectionDepth: 1, injectionRole: "system" },
      { name: "深度1旁白", key: ["合影"], content: "旁白正文", placement: "chat", injectionDepth: 1, injectionRole: "assistant" },
      { name: "深度0提醒", key: ["合影"], content: "深度零正文", placement: "chat", injectionDepth: 0, injectionRole: "system" },
    ];
    const msx = pc.RP_PROMPT.buildMessages(card, { worldbook: wb, history: H }, budget).messages;
    const iu = msx.map(m => m.content).indexOf("我们去拍照合影吧");
    const after = msx.slice(iu + 1), before = msx.slice(Math.max(0, iu - 2), iu);
    const tag = bi ? "ST" : "经典";
    t(tag + "：depth=1 插在最新一条之前，assistant 在前 system 在后",
      before.length === 2 && before[0].role === "assistant" && before[0].content.indexOf("旁白正文") >= 0
      && before[1].role === "system" && before[1].content.indexOf("深度一正文") >= 0);
    t(tag + "：depth=0 插在最新一条之后",
      after.length >= 2 && after[0].role === "system" && after[0].content.indexOf("深度零正文") >= 0);
    t(tag + "：chat 条目不进世界书段", !msx[0].content || (msx[0].content.indexOf("深度零正文") < 0 && msx[0].content.indexOf("深度一正文") < 0));
    const ms2 = pc.RP_PROMPT.buildMessages(card, { worldbook: [{ name: "超深", key: ["合影"], content: "超深正文", placement: "chat", injectionDepth: 99 }], history: H }, budgets[0]).messages;
    t(tag + "：深度超过历史长度时夹到历史开头之后", ms2[1].content.indexOf("超深正文") >= 0 && ms2[1].role === "system");
  });
  const ms3 = pc.RP_PROMPT.buildMessages(card, { worldbook: [{ name: "估值底牌", key: ["估值", "并购"], content: "底牌" }, { name: "密室", key: ["密室"], content: "密" }],
    history: [{ role: "user", content: "并购估值多少" }] }, budgets[0]);
  t("组装统计带命中的字面触发词（供高亮）", ms3.stats.loreKeys.join(",") === "估值,并购");

  /* ---------- 5. 预设条目 injection_position 数值 1 兼容 ---------- */
  const pp = pc.RP_PRESET.parseFile({ prompts: [
    { identifier: "a", name: "数值", content: "甲", injection_position: 1, injection_depth: 2 },
    { identifier: "b", name: "字符串", content: "乙", injection_position: "chat" },
    { identifier: "c", name: "默认", content: "丙" }] });
  const pget = id => pp.preset.prompts.filter(p => p.identifier === id)[0];
  t("injection_position=1 兼容为 chat", pp.ok && pget("a").injection_position === "chat" && pget("a").injection_depth === 2);
  t("字符串 chat 与默认值不变", pget("b").injection_position === "chat" && pget("c").injection_position === "");

  /* ---------- 6. 玩家原话触发词高亮 ---------- */
  const prefsSrc = read("js/app_prefs.js");
  const fnSrc = name => { const m = prefsSrc.match(new RegExp("function " + name + "\\(")); const j = prefsSrc.indexOf("{", m.index); let d = 0; for (let k = j; k < prefsSrc.length; k++){ if(prefsSrc[k] === "{") d++; else if(prefsSrc[k] === "}"){ d--; if(!d) return prefsSrc.slice(m.index, k + 1); } } };
  const hc = { console, String, RegExp, Array, Object }; vm.createContext(hc);
  vm.runInContext(fnSrc("hlLoreRaw") + "\n" + fnSrc("hlLoreRestore") + "\nglobalThis.F = {raw: hlLoreRaw, restore: hlLoreRestore};", hc);
  const F = hc.F;
  t("高亮占位包住命中的词", JSON.stringify(F.raw("签这份并购契约，估值多少？", ["估值", "并购"])) === JSON.stringify("签这份\u0003并购\u0004契约，\u0003估值\u0004多少？"));
  t("还原成带类名的 mark", F.restore("契约，\u0003估值\u0004多少") === "契约，<mark class=\"lorehit\" title=\"命中了世界书触发词\">估值</mark>多少");
  t("无占位 / 无触发词时原样返回", F.restore("<p>没有命中</p>") === "<p>没有命中</p>" && F.raw("任意文本", []) === "任意文本" && F.raw("", ["x"]) === "");
  t("英文不区分大小写", F.raw("call the butler now", ["Butler"]).indexOf("\u0003butler\u0004") >= 0);
  t("特殊字符的触发词不会破坏正则", F.raw("a.b 或 axb", ["a.b"]) === "\u0003a.b\u0004 或 axb");
  t("渲染只给下一条是 AI 回复且未被屏蔽的玩家消息取触发词", /h\[idx\+1\]\.role==="assistant" && !h\[idx\+1\]\.excluded\s*\)\s*\?\s*\(h\[idx\+1\]\.loreKeys\|\|\[\]\)/.test(prefsSrc));
  t("样式已定义", /mark\.lorehit\{/.test(read("style.css")));

  /* ---------- 7. 不再参考（级联屏蔽） ---------- */
  const HX = [
    { mid: "u1", role: "user", content: "第一句" },
    { mid: "a1", role: "assistant", content: "第一答" },
    { mid: "u2", role: "user", content: "聊歪的一句", excluded: true },
    { mid: "a2", role: "assistant", content: "聊歪的回话", excluded: true },
    { mid: "u3", role: "user", content: "后来的一句" },
  ];
  const mh = sb.mapHistory(HX).map(x => x.content);
  t("发给模型的历史只剩未屏蔽的三条", JSON.stringify(mh) === JSON.stringify(["第一句", "第一答", "后来的一句"]));
  const lh = sb.liveHist(HX);
  t("liveHist 返回新数组且不动原历史", Array.isArray(lh) && lh.length === 3 && HX.length === 5 && lh !== HX && HX[2].excluded === true);
  t("liveHist 容错空值", sb.liveHist(null).length === 0 && sb.liveHist([null, { role: "user" }]).length === 1);
  const chatSrc = read("rp/chat.js");
  const INL = /h\.filter\(function\(m\)\{ return m && !m\.excluded; \}\)/g;
  t("mapHistory 自身过滤 excluded", /if\(m\.excluded\) return false;/.test(chatSrc));
  t("记忆提炼 / 导演 / 时序检索 / 画像都走未屏蔽历史",
    count(chatSrc, /RP_MEM\.maybeAnalyze\([^)]*liveHist\(/g) === 1 && count(chatSrc, /RP_MEM\.maybeAnalyze\([^)]*\.filter\(function\(m\)\{ return m && !m\.excluded/g) === 2
    && count(chatSrc, /RP_DIRECTOR\.onUserMessage\([^\n]*history: liveHist\(/g) === 1 && count(chatSrc, /RP_DIRECTOR\.onUserMessage\([^\n]*history: h\.filter\(function\(m\)\{ return m && !m\.excluded/g) === 2
    && count(chatSrc, /temporalFor\([^\n]*liveHist\(/g) === 2 && count(chatSrc, /regenHist \|\| \[\]\)\.filter\(function\(m\)\{ return m && !m\.excluded; \}\)/g) === 1
    && /RP_PORTRAIT\.enrich\(card, text, liveHist\(h\)/.test(chatSrc));
  t("五处内联过滤一个不少", count(chatSrc, INL) === 4);
  t("没有把原始 h 直接交给这些消费者的漏网处", !/RP_MEM\.maybeAnalyze\([^)]*, h, cfg/.test(chatSrc) && !/onUserMessage\([^\n]*history: h[,}]/.test(chatSrc));
  t("代笔上下文跳过被屏蔽消息", /getHist\(key\) \|\| \[\]\)\.filter\(function\(m\)\{ return m && !m\.excluded; \}\)/.test(read("rp/aifill.js")));
  const menuSrc = read("js/app_msgmenu.js");
  t("长按菜单提供「不再参考此条及后续」", /exclAsk\(\$\{jq\(idx\)\}\)[^\n]*不再参考此条及后续/.test(menuSrc));
  t("屏蔽是级联的并先回退状态快照", /restoreStateForRewind\(h, idx - 1\)/.test(menuSrc) && /for\(let i = idx; i < h\.length; i\+\+\) if\(h\[i\]\) h\[i\]\.excluded = true;/.test(menuSrc));
  t("恢复参考只放回连续的一段", /for\(let i = idx; i < h\.length && h\[i\] && h\[i\]\.excluded; i\+\+\)\{ delete h\[i\]\.excluded;/.test(menuSrc));
  t("流式进行中不许屏蔽", /if\(STREAMING \|\| document\.getElementById\("live"\)\)[^\n]*\nmsgSheet\(false\);/.test(menuSrc));
  t("气泡位置下标对不上 id 时改按 id 定位（折叠后会错位）", count(menuSrc, /if\(!el \|\| \(el\.id && el\.id !== "smsg-"\+idx\)\) el = document\.getElementById\("smsg-"\+idx\) \|\| el;/g) === 3);
  t("屏蔽段折叠成提示条，展开后淡化显示", /class="exclbar"/.test(prefsSrc) && /\$\{m\.excluded\?" excluded":""\}/.test(prefsSrc));
  t("被屏蔽的消息不抢最后一条 AI 的工具条", /indexOf\("（已停止"\)!==0 && !m\.excluded\) lastAI = i;/.test(prefsSrc));
  t("渲染签名包含屏蔽标记与展开态（否则原地打标记后不会重绘）", /parts\.push\("excl:" \+ exclOpen\);/.test(prefsSrc) && /m\.excluded\?1:0\);/.test(prefsSrc));
  t("样式与图标已定义", /\.exclbar\{/.test(read("style.css")) && /\.msg\.excluded\{/.test(read("style.css")) && /"eye-off":/.test(read("icons.js")));

  console.log(`\nengine_strengthen: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e && e.stack || e); process.exit(1); });
