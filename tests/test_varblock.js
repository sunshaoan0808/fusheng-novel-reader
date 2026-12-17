/* 变量更新块兼容回归（纯 Node，零依赖）：
 *  - 识别大小写/属性/多块/跨行/未闭合尾块/<update> 变体，忽略非 update 标签
 *  - stripBlocks 不修改入参、保留正文边界/选项块/摘要/content 标签
 *  - renderDisplay 输出折叠 details、未闭合 summary、所有块内文本 HTML 转义（XSS）
 *  - getRpCfg 默认 true（缺字段按 true，主动关闭保持 false）
 *  - prompt.js buildMessages / chat.js mapHistory 出站剥离（出站副本，不改历史存储）
 *  - app_prefs varBlockPrepare 开关与占位回填顺序（不破坏 @@STREGn@@）
 */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.resolve(__dirname, "..");
const WWW = fs.existsSync(path.join(ROOT, "assets/www")) ? path.join(ROOT, "assets/www") : path.join(ROOT, "www");

let pass = 0, fail = 0;
const t = (n, c, d) => { c ? pass++ : (fail++, console.log("FAIL:", n, d === undefined ? "" : d)); };
const E = (ctx, code) => vm.runInContext(code, ctx);

/* ================= 1. 纯函数模块（require 与 window 命名空间） ================= */
const VB = require(path.join(WWW, "rp/varblock.js"));
t("模块导出 stripBlocks/renderDisplay", typeof VB.stripBlocks === "function" && typeof VB.renderDisplay === "function");
{
  const ctx = { console };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp/varblock.js"), "utf8"), ctx, { filename: "varblock.js" });
  t("window.RP_VARBLOCK 命名空间可用",
    !!ctx.window.RP_VARBLOCK && typeof ctx.window.RP_VARBLOCK.stripBlocks === "function");
}

/* ================= 2. 识别与剥离 ================= */
{
  const full = "前文\n<UpdateVariable>好感+1</UpdateVariable>\n后文";
  t("完整大写块识别", VB.findBlocks(full).length === 1
    && VB.findBlocks(full)[0].tag === "updatevariable" && VB.findBlocks(full)[0].closed === true);
  t("stripBlocks 移除完整块并保留边界", VB.stripBlocks(full) === "前文\n\n后文");
  t("stripBlocks 不改入参", (() => { const s = String(full); VB.stripBlocks(s); return s === full; })());

  const lower = "A<updatevariable>状态: 开心</updatevariable>B";
  t("小写 updatevariable 识别/剥离", VB.findBlocks(lower).length === 1 && VB.stripBlocks(lower) === "AB");

  const mixed = "x<UpDaTeVaRiAbLe class=\"v\" data-x='1'>值</uPdAtEvArIaBlE>y";
  t("大小写混合 + 属性识别", VB.findBlocks(mixed).length === 1
    && VB.findBlocks(mixed)[0].inner === "值" && VB.stripBlocks(mixed) === "xy");

  const upd = "甲<update mood=\"happy\">心情好</update>乙";
  t("update 变体 + 属性", VB.findBlocks(upd).length === 1
    && VB.findBlocks(upd)[0].tag === "update" && VB.stripBlocks(upd) === "甲乙");

  const multi = "正<UpdateVariable>a\nb</UpdateVariable>文<update>c</update>尾";
  t("多块/跨行全部移除", VB.stripBlocks(multi) === "正文尾"
    && VB.findBlocks(multi).length === 2 && VB.findBlocks(multi)[0].inner === "a\nb");

  const unclosed = "正文\n<UpdateVariable>好感+1\n时间: 夜";
  const ub = VB.findBlocks(unclosed);
  t("未闭合尾块识别为 closed=false", ub.length === 1 && ub[0].closed === false && ub[0].inner === "好感+1\n时间: 夜");
  t("未闭合尾块剥离保留前文", VB.stripBlocks(unclosed) === "正文\n");

  const unclosedOpt = "正文<UpdateVariable>好感+1\n<small>\n请选择：\n1. 甲\n2. 乙\n</small>";
  const uo = VB.stripBlocks(unclosedOpt);
  t("未闭合尾块不吞选项块 small", uo.indexOf("<UpdateVariable>") < 0 && uo.indexOf("<small>") >= 0
    && uo.indexOf("1. 甲") >= 0);
  const unclosedRp = "正文<update>变量\n<roleplay_options>\n甲: 动作一\n乙: 动作二\n</roleplay_options>";
  const ur = VB.stripBlocks(unclosedRp);
  t("未闭合尾块不吞 roleplay_options", ur.indexOf("<roleplay_options>") >= 0 && ur.indexOf("甲: 动作一") >= 0);

  t("忽略 updated / update-x 等非目标标签",
    VB.findBlocks("<updated>no</updated><update-x>no</update-x><update>yes</update>").length === 1
    && VB.stripBlocks("<updated>no</updated><update-x>no</update-x>") === "<updated>no</updated><update-x>no</update-x>");

  const boundary = "<content>正文段落</content>\n<UpdateVariable>变量</UpdateVariable>\n<摘要>摘要内容</摘要>\n<small>\n请选择：\n1. 甲\n2. 乙\n</small>";
  const sb = VB.stripBlocks(boundary);
  t("剥离保留 content/摘要/small 选项块", sb.indexOf("<content>正文段落</content>") >= 0
    && sb.indexOf("<摘要>摘要内容</摘要>") >= 0 && sb.indexOf("<small>") >= 0 && sb.indexOf("2. 乙") >= 0
    && sb.indexOf("UpdateVariable") < 0 && sb.indexOf("变量") < 0);
}

/* ================= 3. 折叠展示与转义 ================= */
{
  t("renderDisplay 完整块结构",
    VB.renderDisplay("前<UpdateVariable>好感+1</UpdateVariable>后") ===
      '前<details class="varblock"><summary>变量更新</summary><pre>好感+1</pre></details>后');
  const un = VB.renderDisplay("前<UpdateVariable>好感+1");
  t("renderDisplay 未闭合 summary 为更新中",
    un.indexOf('<summary>变量更新（更新中）</summary>') >= 0
    && un.indexOf("<pre>好感+1</pre>") >= 0 && un.indexOf("前") === 0);
  const xss = VB.renderDisplay("正文<UpdateVariable></details><img src=x onerror=alert(1)><script>x</script></UpdateVariable>尾巴");
  t("renderDisplay 块内 HTML 转义防注入",
    xss.indexOf("<img") < 0 && xss.indexOf("<script") < 0
    && xss.indexOf("&lt;/details&gt;&lt;img") >= 0
    && xss.indexOf("&lt;script&gt;") >= 0);
  t("renderDisplay 只有自身一个闭合 details 标签", (xss.match(/<\/details>/g) || []).length === 1);
  const rawBody = VB.renderDisplay("A & B <b>保留</b> <UpdateVariable>x</UpdateVariable>");
  t("renderDisplay 正文其他部分原样返回",
    rawBody.indexOf("A & B <b>保留</b> ") === 0 && rawBody.indexOf('<details class="varblock">') > 0);
  const two = VB.renderDisplay("<update>a</update><UpdateVariable>b");
  t("renderDisplay 多块都替换", (two.match(/class="varblock"/g) || []).length === 2
    && two.indexOf("变量更新（更新中）") >= 0 && two.indexOf("UpdateVariable") < 0);
  const tok = VB.toDisplayTokens("x<UpdateVariable>a<details>b</UpdateVariable>y");
  t("toDisplayTokens 生成独立占位与 details HTML",
    tok.text === "x@@RP_VB0@@y" && tok.blocks.length === 1
    && tok.blocks[0].indexOf("&lt;details&gt;") >= 0 && tok.text.indexOf("@@STREG") < 0);
}

/* ================= 4. 配置默认值与开关 ================= */
function loadCore(seed){
  const store = {};
  if(seed) store["nd_rp_cfg_v1"] = JSON.stringify(seed);
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  };
  const ctx = { console, localStorage, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){} };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WWW, "js/app_chat_core.js"), "utf8"), ctx, { filename: "app_chat_core.js" });
  return { ctx, store };
}
{
  const fresh = loadCore(null);
  t("新装默认 varBlockHide/varBlockFold 均为 true",
    E(fresh.ctx, "getRpCfg().varBlockHide") === true && E(fresh.ctx, "getRpCfg().varBlockFold") === true);
  const old = loadCore({ temperature: 0.8 });
  t("旧配置缺字段按 true 处理",
    E(old.ctx, "getRpCfg().varBlockHide") === true && E(old.ctx, "getRpCfg().varBlockFold") === true);
  const off = loadCore({ varBlockHide: false, varBlockFold: false });
  t("主动关闭后保存为 false 不被默认值盖回",
    E(off.ctx, "getRpCfg().varBlockHide") === false && E(off.ctx, "getRpCfg().varBlockFold") === false);
  const half = loadCore({ varBlockHide: false });
  t("只关一个开关时不半开报错（另一个仍默认 true）",
    E(half.ctx, "getRpCfg().varBlockHide") === false && E(half.ctx, "getRpCfg().varBlockFold") === true);
}

/* ================= 5. 出站剥离：prompt.js buildMessages ================= */
function mkPromptCtx(){
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  };
  const ctx = { console, localStorage, setTimeout, clearTimeout, JSON, Math, Date };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.__DATA__ = { runs: {}, rp_cards: {} };
  vm.createContext(ctx);
  ["rp/escutil.js", "rp/varblock.js", "rp/prompt.js"].forEach(f => {
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
  });
  return ctx;
}
{
  const ctx = mkPromptCtx();
  const hist = [
    { role: "user", content: "玩家文本<UpdateVariable>不该动?</UpdateVariable>" },
    { role: "assistant", content: "正文<content>保留</content>\n<UpdateVariable>好感+1</UpdateVariable>\n<摘要>摘要保留</摘要>" },
    { role: "assistant", content: "前<update>变量</update>后<small>选项</small>" }
  ];
  const card = { name: "阿茶", fields: {} };
  const built = E(ctx, `RP_PROMPT.buildMessages(${JSON.stringify(card)},
    {novel:"书", personaName:"我", history:${JSON.stringify(hist)}}, {maxContext:32768})`);
  const assistants = built.messages.filter(m => m.role === "assistant");
  t("buildMessages 出站 assistant 消息剥离 UpdateVariable/update 块",
    assistants.every(m => m.content.indexOf("UpdateVariable") < 0 && m.content.indexOf("<update>") < 0));
  t("buildMessages 保留 content/摘要/选项正文",
    assistants[0].content.indexOf("<content>保留</content>") >= 0 && assistants[0].content.indexOf("<摘要>摘要保留</摘要>") >= 0
    && assistants[1].content.indexOf("前") === 0 && assistants[1].content.indexOf("后<small>选项</small>") >= 0);
  t("buildMessages 只剥 assistant，不误删用户正文",
    built.messages[1].role === "user" && built.messages[1].content.indexOf("玩家文本") >= 0
    && built.messages[1].content.indexOf("不该动?") >= 0);
  t("buildMessages 不改原历史数组内容",
    hist[1].content.indexOf("<UpdateVariable>好感+1</UpdateVariable>") >= 0
    && hist[2].content.indexOf("<update>变量</update>") >= 0);

  E(ctx, "function getRpCfg(){ return { varBlockHide: false }; }");
  const offBuilt = E(ctx, `RP_PROMPT.buildMessages(${JSON.stringify(card)},
    {novel:"书", personaName:"我", history:${JSON.stringify(hist)}}, {maxContext:32768})`);
  const offA = offBuilt.messages.filter(m => m.role === "assistant");
  t("varBlockHide=false 时 buildMessages 原样不剥离",
    offA[0].content.indexOf("<UpdateVariable>好感+1</UpdateVariable>") >= 0
    && offA[1].content.indexOf("<update>变量</update>") >= 0);
  E(ctx, "getRpCfg = function(){ return { varBlockHide: false, varBlockFold: true }; }");
  t("半开配置不报错", E(ctx, "RP_PROMPT.buildMessages({name:'阿茶',fields:{}},{novel:'书',history:[]},{maxContext:32768}).messages.length") > 0);
}

/* ================= 6. 出站剥离：chat.js mapHistory（单聊/群聊/穿越共用） ================= */
{
  const chatSrc = fs.readFileSync(path.join(WWW, "rp/chat.js"), "utf8");
  function extract(src, name){
    const re = new RegExp("function\\s+" + name + "\\s*\\(");
    const m = src.match(re);
    if(!m) throw new Error("not found: " + name);
    const j = src.indexOf("{", m.index);
    let depth = 0;
    for(let k = j; k < src.length; k++){
      if(src[k] === "{") depth++;
      else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
    }
    throw new Error("unbalanced: " + name);
  }
  const ctx = { console };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp/varblock.js"), "utf8"), ctx, { filename: "varblock.js" });
  vm.runInContext(extract(chatSrc, "mapHistory"), ctx);
  const h = [
    { role: "assistant", speaker: "阿茶", content: "正文<UpdateVariable>好感+1</UpdateVariable>\n<摘要>保留</摘要>" },
    { role: "user", content: "你好<update>x</update>" },
    { role: "assistant", content: "尾<updatevariable>状态</updatevariable>" }
  ];
  const mapped = E(ctx, `mapHistory(${JSON.stringify(h)})`);
  t("mapHistory 剥离 assistant 变量块并保留 speaker 前缀/摘要",
    mapped[0].content.indexOf("阿茶：正文") === 0 && mapped[0].content.indexOf("<摘要>保留</摘要>") >= 0
    && mapped[0].content.indexOf("UpdateVariable") < 0);
  t("mapHistory 不剥 user 消息", mapped[1].content === "你好<update>x</update>");
  t("mapHistory 覆盖大小写变体", mapped[2].content === "尾");
  t("mapHistory 不改入参历史", h[0].content.indexOf("<UpdateVariable>好感+1</UpdateVariable>") >= 0
    && h[2].content.indexOf("<updatevariable>状态</updatevariable>") >= 0);
  E(ctx, "function getRpCfg(){ return { varBlockHide: false }; }");
  const mappedOff = E(ctx, `mapHistory(${JSON.stringify(h)})`);
  t("mapHistory 在 varBlockHide=false 时原样出站",
    mappedOff[0].content.indexOf("<UpdateVariable>好感+1</UpdateVariable>") >= 0
    && mappedOff[2].content.indexOf("<updatevariable>状态</updatevariable>") >= 0);
}

/* ================= 7. app_prefs 折叠辅助与占位顺序 ================= */
{
  const prefsSrc = fs.readFileSync(path.join(WWW, "js/app_prefs.js"), "utf8");
  function extract(src, name){
    const re = new RegExp("function\\s+" + name + "\\s*\\(");
    const m = src.match(re);
    if(!m) throw new Error("not found: " + name);
    const j = src.indexOf("{", m.index);
    let depth = 0;
    for(let k = j; k < src.length; k++){
      if(src[k] === "{") depth++;
      else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
    }
    throw new Error("unbalanced: " + name);
  }
  const ctx = { console };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp/varblock.js"), "utf8"), ctx, { filename: "varblock.js" });
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp/preset.js"), "utf8"), ctx, { filename: "preset.js" });
  vm.runInContext(extract(prefsSrc, "varBlockFoldOn"), ctx);
  vm.runInContext(extract(prefsSrc, "varBlockPrepare"), ctx);

  const src = "正文<UpdateVariable></details><img src=x onerror=alert(1)></UpdateVariable>\n<摘要>保留</摘要>";
  const prep = E(ctx, `varBlockPrepare(${JSON.stringify(src)}, "assistant")`);
  t("varBlockPrepare 默认折叠开启并换为占位", prep.text.indexOf("@@RP_VB0@@") >= 0
    && prep.text.indexOf("UpdateVariable") < 0 && prep.blocks.length === 1
    && prep.blocks[0].indexOf('<details class="varblock">') === 0
    && prep.blocks[0].indexOf("&lt;img") >= 0);
  const userPrep = E(ctx, `varBlockPrepare(${JSON.stringify(src)}, "user")`);
  t("varBlockPrepare 不处理 user 消息", userPrep.text === src && userPrep.blocks.length === 0);
  E(ctx, "function getRpCfg(){ return { varBlockFold: false }; }");
  const offPrep = E(ctx, `varBlockPrepare(${JSON.stringify(src)}, "assistant")`);
  t("varBlockFold=false 时原样返回", offPrep.text === src && offPrep.blocks.length === 0);
  E(ctx, "getRpCfg = function(){ return { varBlockFold: true }; }");

  /* 与 ST applyDisplay 的占位顺序：ST 正则命中摘要成 @@STREG0@@，
   * 变量块 token 仍存活并在 STREG 回填后还原成 details HTML，不被二次转义。 */
  const scripts = [{ scriptName: "摘要卡", findRegex: "<摘要>([\\s\\S]*?)<\\/摘要>",
    replaceString: '<details class="sum"><summary>摘要</summary>$1</details>',
    placement: [2], markdownOnly: true, promptOnly: false, disabled: false, minDepth: null, maxDepth: null }];
  const disp = E(ctx, `(function(){
    var prep = varBlockPrepare(${JSON.stringify(src)}, "assistant");
    var d = RP_ST_REGEX.applyDisplay(prep.text, "assistant", ${JSON.stringify(scripts)}, {depth:0});
    var html = (d.blocks.length ? d.text.replace(/@@STREG(\\d+)@@/g, function(_, n){ return d.blocks[+n] || ""; }) : d.text)
      .replace(/@@RP_VB(\\d+)@@/g, function(_, n){ return prep.blocks[+n] || ""; });
    return {html: html, stText: d.text, blocks: d.blocks.length};
  })()`);
  t("与 ST applyDisplay 占位互不冲突", disp.blocks === 1 && disp.html.indexOf("@@") < 0
    && disp.html.indexOf('<details class="varblock">') >= 0 && disp.html.indexOf('class="sum"') >= 0
    && disp.html.indexOf("&lt;img") >= 0 && disp.html.indexOf("<img") < 0);
  t("ST 正则输出未被变量详情替换弄坏", disp.html.indexOf("保留") >= 0 && disp.html.indexOf("正文") === 0);
}

console.log(`varblock: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
