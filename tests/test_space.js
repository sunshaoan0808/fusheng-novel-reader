/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* RP_SPACE「间 · 局外聊天」只读工作台回归（纯 Node，无依赖、无网络）。
 * 覆盖：UMD/globalThis 导出、scopeKey/load 损坏容错/save/clear、buildContext 截断与
 * 无世界书空块/不含 API key/extra 上限、buildMessages 系统约束/上下文/历史截取 12/
 * 空输入、appendMessage 角色校验/空拒绝/上限 40/纯函数、normalizeState、静态面板接线。 */
"use strict";
const fs = require("fs");
const path = require("path");

let pass = 0, fail = 0;
const t = (name, ok) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name); }
};

function mkStore() {
  const m = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { m[k] = String(v); },
    removeItem(k) { delete m[k]; },
    clear() { for (const k in m) delete m[k]; },
    _dump() { return m; }
  };
}
const store = mkStore();
const prevLS = globalThis.localStorage;
globalThis.localStorage = store;

const S = require(path.join(__dirname, "..", "www", "rp", "space.js"));
const DEFAULT_STATE = JSON.stringify({version: 1, messages: [], updatedAt: ""});

/* ---------- 1. 导出与存储 ---------- */
t("导出函数与 globalThis.RP_SPACE",
  typeof S.scopeKey === "function"
  && typeof S.load === "function"
  && typeof S.save === "function"
  && typeof S.clear === "function"
  && typeof S.buildContext === "function"
  && typeof S.buildMessages === "function"
  && typeof S.appendMessage === "function"
  && typeof S.normalizeState === "function"
  && globalThis.RP_SPACE === S);
t("scopeKey 前缀与格式", S.scopeKey("imported", "阿茶") === "nd_rp_space_v1::imported::阿茶");
t("scopeKey 空值容错", S.scopeKey(null, undefined) === "nd_rp_space_v1::::");
t("load 缺失返回默认 state", JSON.stringify(S.load(S.scopeKey("imported", "甲"))) === DEFAULT_STATE);
t("load 损坏 JSON 返回默认 state",
  (() => {
    const k = S.scopeKey("imported", "坏");
    store.setItem(k, "{not json");
    return JSON.stringify(S.load(k)) === DEFAULT_STATE;
  })());
t("load 非对象/数组/缺 messages 返回默认 state",
  (() => {
    const k = S.scopeKey("imported", "坏2");
    store.setItem(k, JSON.stringify([1, 2, 3]));
    const a = JSON.stringify(S.load(k)) === DEFAULT_STATE;
    store.setItem(k, JSON.stringify({version: 1, messages: "no", updatedAt: ""}));
    const b = JSON.stringify(S.load(k)) === DEFAULT_STATE;
    return a && b;
  })());
t("load 过滤非法消息并保留合法 user/assistant/system",
  (() => {
    const k = S.scopeKey("imported", "清洗");
    store.setItem(k, JSON.stringify({version: 1, updatedAt: "t0", messages: [
      {role: "user", content: " 问 "},
      {role: "tool", content: "非法"},
      {role: "assistant", content: "   "},
      {role: "assistant", content: "答", at: "t1"},
      {role: "system", content: "系统"}
    ]}));
    const v = S.load(k);
    return v.version === 1 && v.updatedAt === "t0" && v.messages.length === 3
      && v.messages[0].content === "问" && v.messages[1].content === "答"
      && v.messages[1].at === "t1" && v.messages[2].role === "system";
  })());
t("save/load 往返一致",
  (() => {
    const k = S.scopeKey("custom", "乙");
    const st = S.appendMessage(S.emptyState(), "user", "你好", "2026-12-18T00:00:00.000Z");
    S.save(k, st);
    return JSON.stringify(S.load(k)) === JSON.stringify(st);
  })());
t("clear 删除 key 后 load 回默认",
  (() => {
    const k = S.scopeKey("custom", "乙");
    S.clear(k);
    return store.getItem(k) === null && JSON.stringify(S.load(k)) === DEFAULT_STATE;
  })());
t("localStorage 异常时 load/save/clear 不抛错",
  (() => {
    const old = globalThis.localStorage;
    globalThis.localStorage = {
      getItem() { throw new Error("boom"); },
      setItem() { throw new Error("boom"); },
      removeItem() { throw new Error("boom"); }
    };
    let ok = true;
    try {
      ok = JSON.stringify(S.load("x")) === DEFAULT_STATE;
      S.save("x", S.emptyState());
      S.clear("x");
    } catch (e) { ok = false; }
    globalThis.localStorage = old;
    return ok;
  })());

/* ---------- 2. buildContext ---------- */
const cardBase = {
  name: "阿茶",
  description: "茶馆掌柜。".repeat(200) + "描述尾巴",
  apiKey: "sk-SECRET-KEY",
  key: "SECRET2",
  worldbook: Array.from({length: 13}, (_, i) => ({
    title: "条目" + (i + 1),
    content: "内容" + (i + 1)
  }))
};
const ctx = S.buildContext(cardBase);
t("buildContext 含角色名", ctx.includes("角色：阿茶"));
t("buildContext 描述截断 800 字内且不含尾巴",
  (() => {
    const line = ctx.split("\n").find(x => x.indexOf("简介：") === 0) || "";
    return line.length <= 3 + 800 && line.includes("茶馆掌柜") && !line.includes("描述尾巴");
  })());
t("buildContext 世界书只取前 12 条", ctx.includes("条目12") && !ctx.includes("条目13"));
t("buildContext 不含 API key", !ctx.includes("sk-SECRET-KEY") && !ctx.includes("SECRET2"));
t("buildContext 世界书块截断共 4000 字内",
  (() => {
    const wbCard = {
      name: "长书",
      worldbook: Array.from({length: 12}, (_, i) => ({
        title: "书" + i,
        content: "长".repeat(700)
      }))
    };
    const out = S.buildContext(wbCard);
    const start = out.indexOf("世界书：\n");
    const end = out.indexOf("\n补充资料：", start);
    const block = out.slice(start + 5, end >= 0 ? end : out.length);
    return start >= 0 && block.length <= 4000 && !out.includes("长".repeat(5000));
  })());
t("无 worldbook 不输出世界书空块",
  (() => {
    const out = S.buildContext({name: "阿茶", description: "简介"});
    return out.includes("角色：阿茶") && out.includes("简介：简介") && !out.includes("世界书");
  })());
t("opts.extra 追加最多 1000 字",
  (() => {
    const extra = "补".repeat(1200) + "尾巴";
    const out = S.buildContext(cardBase, {extra: extra, apiKey: "opts-secret"});
    const idx = out.indexOf("补充资料：\n");
    const tail = idx >= 0 ? out.slice(idx + 6) : "";
    return idx >= 0 && tail.length <= 1000 && !out.includes("尾巴") && !out.includes("opts-secret");
  })());
t("buildContext 空卡返回空字符串",
  S.buildContext(null) === "" && S.buildContext({}) === "" && S.buildContext({worldbook: []}) === "");

/* ---------- 3. buildMessages ---------- */
const state0 = S.emptyState();
t("buildMessages 空输入返回空数组",
  S.buildMessages(state0, "", "资料").length === 0
  && S.buildMessages(state0, "   \n\t ", "资料").length === 0
  && S.buildMessages(state0, null, "资料").length === 0);
const msgs = S.buildMessages(state0, "  分析一下设定矛盾  ", "角色：阿茶\n简介：茶馆掌柜");
t("buildMessages system 约束关键词齐全",
  msgs.length === 2 && msgs[0].role === "system"
  && msgs[0].content.includes("局外顾问")
  && msgs[0].content.includes("讨论") && msgs[0].content.includes("查询")
  && msgs[0].content.includes("分析") && msgs[0].content.includes("建议")
  && msgs[0].content.includes("不写角色扮演正文")
  && msgs[0].content.includes("不改写设定")
  && msgs[0].content.includes("不生成可应用卡片")
  && msgs[0].content.includes("不声称已保存任何改动")
  && msgs[0].content.includes("只依据给定资料")
  && msgs[0].content.includes("不知道")
  && msgs[0].content.includes("不编造"));
t("buildMessages 附上下文【当前资料】且最后是 user 输入",
  msgs[0].content.includes("【当前资料】")
  && msgs[0].content.includes("角色：阿茶")
  && msgs[msgs.length - 1].role === "user"
  && msgs[msgs.length - 1].content === "分析一下设定矛盾");
t("buildMessages 无上下文时不塞空【当前资料】",
  (() => {
    const m = S.buildMessages(state0, "问", "");
    return m.length === 2 && !m[0].content.includes("【当前资料】");
  })());
const histState = {
  version: 1,
  updatedAt: "t",
  messages: Array.from({length: 15}, (_, i) => ({
    role: i % 2 === 0 ? "user" : "assistant",
    content: "历史" + i
  }))
};
t("buildMessages 只取最近 12 条历史",
  (() => {
    const m = S.buildMessages(histState, "新问题", "资料");
    const hist = m.slice(1, -1);
    return m.length === 14 && hist.length === 12
      && hist[0].content === "历史3" && hist[11].content === "历史14"
      && !m.some(x => x.content === "历史0" || x.content === "历史1" || x.content === "历史2");
  })());
t("buildMessages 历史不含 system 消息",
  (() => {
    const st = {version: 1, updatedAt: "", messages: [
      {role: "system", content: "SYS-ONLY"},
      {role: "user", content: "旧问"},
      {role: "assistant", content: "旧答"}
    ]};
    const m = S.buildMessages(st, "新问", "");
    return !m.some(x => x.content === "SYS-ONLY")
      && m.some(x => x.content === "旧问") && m.some(x => x.content === "旧答");
  })());
t("buildMessages 纯函数不改入参",
  (() => {
    const before = JSON.stringify(histState);
    S.buildMessages(histState, "新问题", "资料");
    return JSON.stringify(histState) === before;
  })());

/* ---------- 4. appendMessage / normalizeState ---------- */
const baseState = S.appendMessage(S.emptyState(), "user", "第一句", "t1");
const appended = S.appendMessage(baseState, "user", "  第二句  ", "t2");
t("appendMessage 返回新 state 且不原地改",
  baseState.messages.length === 1 && appended.messages.length === 2
  && baseState.messages[0].content === "第一句"
  && appended.messages[1].content === "第二句"
  && appended.messages[1].at === "t2" && appended.updatedAt === "t2"
  && appended !== baseState);
t("appendMessage 支持 system 角色",
  (() => {
    const s = S.appendMessage(baseState, "system", "系统说明", "t3");
    return s.messages.length === 2 && s.messages[1].role === "system";
  })());
t("appendMessage 拒绝非法角色与空内容",
  (() => {
    const badRole = S.appendMessage(baseState, "tool", "x", "t");
    const badEmpty = S.appendMessage(baseState, "assistant", "   ", "t");
    return badRole.messages.length === 1 && badEmpty.messages.length === 1
      && badRole.updatedAt === baseState.updatedAt;
  })());
t("appendMessage 上限 40 条丢最旧",
  (() => {
    let st = S.emptyState();
    for (let i = 0; i < 40; i++) st = S.appendMessage(st, "user", "m" + i, "t" + i);
    const next = S.appendMessage(st, "assistant", "new", "t40");
    return st.messages.length === 40 && next.messages.length === 40
      && next.messages[0].content === "m1"
      && next.messages[39].content === "new";
  })());
t("normalizeState 容错默认与过滤",
  (() => {
    const d = S.normalizeState(null);
    const d2 = S.normalizeState("bad");
    const d3 = S.normalizeState({version: 9, messages: "x", updatedAt: 3});
    return JSON.stringify(d) === DEFAULT_STATE
      && JSON.stringify(d2) === DEFAULT_STATE
      && d3.version === 1 && Array.isArray(d3.messages)
      && d3.messages.length === 0 && d3.updatedAt === "3";
  })());
t("normalizeState 超过 40 条截尾保留最新",
  (() => {
    const st = S.normalizeState({version: 1, updatedAt: "", messages:
      Array.from({length: 45}, (_, i) => ({role: "user", content: "c" + i}))});
    return st.messages.length === 40 && st.messages[0].content === "c5"
      && st.messages[39].content === "c44";
  })());

/* ---------- 5. 静态接线与脚本数 ---------- */
const html = fs.readFileSync(path.join(__dirname, "..", "www", "index.html"), "utf8");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 加载 rp/space.js 且在 rp/lines.js、rp/imgstore.js 之后",
  scripts.includes("rp/space.js")
  && scripts.indexOf("rp/space.js") > scripts.indexOf("rp/lines.js")
  && scripts.indexOf("rp/space.js") > scripts.indexOf("rp/imgstore.js"));
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("index 静态脚本数 <= 236（+rp/points.js / +rp/theater_light.js / +rp/worldtick.js）", scripts.length <= 236);
const p1 = fs.readFileSync(path.join(__dirname, "test_p1_media.js"), "utf8");
const pf6 = fs.readFileSync(path.join(__dirname, "test_pf6_lazy_groups.js"), "utf8");
t("脚本数门禁同步 236 并注明 +rp/space.js / +rp/events.js +rp/darklines.js / +rp/imglook.js / +rp/bgm_auto.js / +rp/points.js / +rp/theater_light.js",
  p1.includes("<= 236") && p1.includes("+rp/space.js") && p1.includes("+rp/events.js") && p1.includes("+rp/darklines.js") && p1.includes("+rp/imglook.js")
  && pf6.includes("<= 236") && pf6.includes("+rp/space.js") && pf6.includes("+rp/events.js") && pf6.includes("+rp/darklines.js") && pf6.includes("+rp/imglook.js"));

const ac = fs.readFileSync(path.join(__dirname, "..", "www", "js", "app_character.js"), "utf8");
const panelStart = ac.indexOf("/* ============ 间 · 局外聊天");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const archiveStart = ac.indexOf("/* 1j. 2026-12-18 间 · 局外聊天");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
const combo = panelBlock + "\n" + archiveBlock;
t("档案页有「间 · 局外聊天」面板与输入/发送/清空/消息容器",
  ac.includes("间 · 局外聊天")
  && archiveBlock.includes('id="spacePanel"')
  && archiveBlock.includes('id="spaceMeta"')
  && archiveBlock.includes('id="spaceList"')
  && archiveBlock.includes('id="spaceInput"')
  && archiveBlock.includes('id="spaceSend"')
  && archiveBlock.includes('id="spaceClear"')
  && archiveBlock.includes('id="spaceMsg"')
  && archiveBlock.includes("<textarea")
  && archiveBlock.includes('data-space-act="send"')
  && archiveBlock.includes('data-space-act="clear"'));
t("面板在写作自检面板后并绑定 spacePanelBind",
  ac.indexOf("/* 1h. 2026-12-18 写作自检") < archiveStart
  && ac.indexOf("selfcheckPanelBind();") >= 0
  && ac.indexOf("selfcheckPanelBind();") < ac.indexOf("spacePanelBind(runId, nm, card);")
  && /function spacePanelBind\(runId, nm, card\)/.test(panelBlock));
t("面板调用 RP_SPACE.buildContext/buildMessages/appendMessage/load/save/clear",
  /RP_SPACE\.buildContext\(/.test(panelBlock)
  && /RP_SPACE\.buildMessages\(/.test(panelBlock)
  && /RP_SPACE\.appendMessage\(/.test(panelBlock)
  && /RP_SPACE\.load\(/.test(panelBlock)
  && /RP_SPACE\.save\(/.test(panelBlock)
  && /RP_SPACE\.clear\(/.test(panelBlock)
  && /RP_SPACE\.scopeKey\(/.test(panelBlock));
t("面板使用小助手配置与 RP_NET.complete 参数",
  panelBlock.includes('RP_LLM.resolve("assist")')
  && panelBlock.includes('LLM.resolve("assist")')
  && panelBlock.includes("RP_LLM.config()")
  && panelBlock.includes("llmNeedCfg(\"assist\")")
  && /RP_NET\.complete\(cfg, msgs, 0\.6, null, \{maxTokens:1000\}\)/.test(panelBlock));
t("面板有 loading/防重复点击与失败提示不抛",
  panelBlock.includes("SPACE_SENDING")
  && panelBlock.includes("sendBtn.disabled = true")
  && panelBlock.includes("finally")
  && panelBlock.includes("catch(e)")
  && panelBlock.includes("局外聊天失败"));
t("清空对话有 window.confirm 二次确认",
  /window\.confirm\(/.test(panelBlock) && panelBlock.includes("清空"));
t("列表显示 user/assistant 且空状态说明只读、不写主线",
  panelBlock.includes('m.role === "user"')
  && panelBlock.includes('m.role === "assistant"')
  && panelBlock.includes("局外顾问")
  && panelBlock.includes("只读")
  && panelBlock.includes("不写主线"));
t("面板动态文本走 esc/textContent，无内联事件",
  combo.includes("esc(who)")
  && combo.includes("esc(m.content)")
  && combo.includes("esc(spaceMetaText(")
  && panelBlock.includes("el.textContent = msg || \"\"")
  && !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(combo));
t("面板不写 saveHist/getHist/聊天历史/世界书/设定",
  !/\b(?:saveHist|getHist|setHist)\s*\(/.test(panelBlock + archiveBlock)
  && !panelBlock.includes("saveHist") && !panelBlock.includes("getHist")
  && !/localStorage\.setItem\(/.test(panelBlock + archiveBlock)
  && !/setLore|saveLore|RP_LOREBOOK\.save/.test(panelBlock + archiveBlock));
t("panel 使用 addEventListener，不新增远程脚本",
  panelBlock.includes('addEventListener("click"')
  && !/<script[^>]+src=["']\s*https?:/i.test(html));

if (prevLS === undefined) delete globalThis.localStorage;
else globalThis.localStorage = prevLS;

console.log(`space: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
