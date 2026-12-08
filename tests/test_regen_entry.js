/* 输入行常驻「↻ 重生」入口回归（2026-12-08）
 * 背景：重生原先只藏在「点按最后一条 AI 气泡」才浮现的消息工具条里，用户找不到；
 *       工具条里「↻ 重生」与「↩ 重选」还挨着，容易点错。
 * 改法：输入行 .cb-tools 末尾加常驻 #regenbtn（onclick=regenFromBar()）。regenFromBar
 *       按模式分流：普通/群聊→regenMsg()，穿越→regenMsgAt(idx)（穿越下 regenMsg 的
 *       CHAT.runId 为空，会拼出空 key，故必须走 regenMsgAt）。仅当最后一条是真 AI
 *       回复时可用；不可用时置灰（disabled），生成中整条工具行按既有惯例换成
 *       「输入+停止」，钮随行消失。
 * 本测试从 app 源码里抽出 chatbarInner / regenEntryAvailable / refreshRegenEntry，
 * 用假 DOM 与假历史跑真实渲染结果，不靠纯 grep。
 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { appSource: __appSource } = require("./lib_appsrc.js");

const src = __appSource(WWW);
let pass = 0, fail = 0;
function ok(name, cond){ if(cond){ pass++; console.log("  PASS", name); } else { fail++; console.log("  FAIL", name); } }

/* 从 mark 处的第一个 { 开始做括号配平，返回整段（含结尾 }）。字符串里的 ${...}
 * 与大括号都是配平的，源码里没有裸的不配对大括号，故朴素计数够用。 */
function takeBlock(s, mark){
  const i = s.indexOf(mark);
  if(i < 0) throw new Error("not found: " + mark);
  let d = 0, started = false;
  for(let k = i; k < s.length; k++){
    const ch = s[k];
    if(ch === "{"){ d++; started = true; }
    else if(ch === "}"){ d--; if(started && d === 0) return s.slice(i, k + 1); }
  }
  throw new Error("unbalanced: " + mark);
}

const fnLast = takeBlock(src, "function lastMsgInfo(");
const fnAvail = takeBlock(src, "function regenEntryAvailable(");
const fnFromBar = takeBlock(src, "window.regenFromBar = ");
const fnBar = takeBlock(src, "function chatbarInner(");
const fnRefresh = takeBlock(src, "window.refreshRegenEntry = ");

/* ---- 假环境：历史可换、document 只认 #regenbtn ---- */
function makeHarness(messages, mode){
  const store = { k: messages.map(m => Object.assign({}, m)) };
  let regenCalls = 0, toastCalls = 0;
  const regenAt = [];
  const btn = {
    disabled: false,
    attrs: {},
    setAttribute(n, v){ this.attrs[n] = v; },
  };
  const doc = {
    getElementById: id => (id === "regenbtn" ? btn : null),
  };
  const ctx = {
    console,
    CHAT: { mode: mode || "single", runId: "r1", name: "林黛玉", members: [], pushStory: false, narrMode: false },
    RP_SCENEPLAY: undefined,
    document: doc,
    icon: () => "<i></i>",
    esc: s => String(s),
    travPlayerName: () => "我",
    getHistSafe: k => store[k] || [],
    chatHistKey: () => "k",
    regenMsg: () => { regenCalls++; },
    regenMsgAt: i => { regenAt.push(i); },
    rpToast: () => { toastCalls++; },
  };
  /* 与仓库其它测试一致：window/globalThis/self 都指回上下文本身，这样源码里的
   * `window.regenFromBar = ...` 才会成为裸全局 regenFromBar（onclick 里就是裸调它）。 */
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fnLast + ";\n" + fnAvail + ";\n" + fnFromBar + ";\n" + fnRefresh + ";\n" + fnBar + ";\n", ctx);
  const bar = dis => vm.runInContext("chatbarInner(" + (dis ? "true" : "false") + ")", ctx);
  const refresh = () => vm.runInContext("window.refreshRegenEntry()", ctx);
  return {
    bar, refresh, btn, store,
    setHist: h => { store.k = h.map(m => Object.assign({}, m)); },
    regenCalls: () => regenCalls,
    regenAt: () => regenAt,
    toastCalls: () => toastCalls,
    click: () => {
      /* 钮不存在或没有 onclick 时静默返回：让后续「点击真的调到…」断言自然变红，
       * 而不是抛 TypeError 把整份测试打断（这样「钮不存在」也被稳稳抓住）。 */
      const tag = regenTag(bar(false));
      if(!tag) return;
      const m = /onclick="([^"]*)"/.exec(tag);
      if(!m) return;
      return vm.runInContext(m[1], ctx);
    },
    avail: () => vm.runInContext("regenEntryAvailable()", ctx),
  };
}
/* 取 #regenbtn 的开放标签（属性段），用于断言 disabled / title / aria */
function regenTag(html){
  const i = html.indexOf('id="regenbtn"');
  if(i < 0) return null;
  const a = html.lastIndexOf("<", i);
  const b = html.indexOf(">", i);
  return html.slice(a, b + 1);
}

const USER = c => ({ role: "user", content: c });
const AI = c => ({ role: "assistant", content: c });

/* 1) 最后一条是 AI 回复：钮出现且可用，onclick 指向 regenFromBar；普通模式下
 *    regenFromBar 最终走 regenMsg（不能直接写 onclick=regenMsg()，否则穿越模式坏 key）。 */
{
  const t = makeHarness([USER("你好"), AI("旧回复")]);
  const html = t.bar(false);
  const tag = regenTag(html);
  ok("最后一条AI: 输入行有常驻重生钮", !!tag);
  ok("最后一条AI: 未置灰", tag && !/\sdisabled/.test(tag));
  ok("最后一条AI: 文案写清重新生成这条回复",
    tag && tag.indexOf('title="重新生成这条回复"') >= 0 && tag.indexOf('aria-label="重新生成这条回复"') >= 0);
  ok("最后一条AI: onclick 指向 regenFromBar(分流入口)", tag && tag.indexOf('onclick="regenFromBar()"') >= 0);
  t.click();
  ok("最后一条AI: 点击经 regenFromBar 调到 regenMsg", t.regenCalls() === 1 && t.regenAt().length === 0);
}

/* 1b) 穿越模式：onclick 仍是同一个 regenFromBar，但它必须改走 regenMsgAt(idx)，
 *     不能落到 regenMsg（穿越下 CHAT.runId 为空，regenMsg 会拼出空 key）。 */
{
  const t = makeHarness([USER("行动"), AI("旧回复")], "traverse");
  const tag = regenTag(t.bar(false));
  ok("穿越模式: 输入行有常驻重生钮", !!tag);
  ok("穿越模式: onclick 指向 regenFromBar(分流入口)", tag && tag.indexOf('onclick="regenFromBar()"') >= 0);
  t.click();
  ok("穿越模式: 点击改走 regenMsgAt(最后一条AI的 idx=1)",
    t.regenAt().length === 1 && t.regenAt()[0] === 1);
  ok("穿越模式: 不误调普通 regenMsg", t.regenCalls() === 0);
}

/* 2) 最后一条是用户消息：置灰不可用 */
{
  const t = makeHarness([AI("上一条回复"), USER("刚说的话")]);
  const tag = regenTag(t.bar(false));
  ok("最后一条用户: 钮仍在(不跳位)", !!tag);
  ok("最后一条用户: 置灰", tag && /\sdisabled/.test(tag));
  ok("最后一条用户: aria-disabled=true", tag && tag.indexOf('aria-disabled="true"') >= 0);
  ok("最后一条用户: 判定函数返回 false", t.avail() === false);
}

/* 3) 生成中：按该行既有惯例整条工具行换成「输入+停止」，钮随之不可用（不在 DOM） */
{
  const t = makeHarness([USER("你好"), AI("回复")]);
  const html = t.bar(true);
  ok("生成中: 不出现重生钮", regenTag(html) === null);
  ok("生成中: 走既有输入+停止分支", html.indexOf('id="chat_in"') >= 0 && html.indexOf("stopbtn") >= 0);
}

/* 4) 空历史 / 读不到历史：置灰 */
{
  const t = makeHarness([]);
  const tag = regenTag(t.bar(false));
  ok("空历史: 钮在但置灰", !!tag && /\sdisabled/.test(tag));
}
{
  const t = makeHarness([]);
  t.store.k = null; // 模拟历史读不到
  ok("读不到历史: 判定为不可用", t.avail() === false);
}

/* 5) 末尾挂的是推剧情注记/幕转场/结算/骰卡/摘要（role=assistant 但不占气泡）：
 *    要往前找到真回复，不能因为装饰条目就把钮关了 */
{
  const t = makeHarness([USER("行动"), AI("正文回复"),
    { role: "assistant", content: "", pushNote: 1 },
    { role: "assistant", content: "", stageDiv: { stageNo: 2 } },
    { role: "assistant", content: "", digest: { lines: [] } },
    { role: "assistant", content: "", fate: { nodeId: "n1" } }]);
  ok("装饰条目结尾: 仍判定可用", t.avail() === true);
  const tag = regenTag(t.bar(false));
  ok("装饰条目结尾: 钮未置灰", tag && !/\sdisabled/.test(tag));
}

/* 6) refreshRegenEntry：删/改消息后（renderChat 不重建 .chatbar）只同步可用态 */
{
  const t = makeHarness([USER("你好"), AI("回复")]);
  t.refresh();
  ok("refresh: AI 结尾 -> 可用", t.btn.disabled === false && t.btn.attrs["aria-disabled"] === "false");
  t.setHist([AI("回复"), USER("新的一条")]);
  t.refresh();
  ok("refresh: 变成用户结尾 -> 置灰", t.btn.disabled === true && t.btn.attrs["aria-disabled"] === "true");
  t.setHist([USER("你好"), AI("又一条")]);
  t.refresh();
  ok("refresh: 新回复到达 -> 恢复可用", t.btn.disabled === false && t.btn.attrs["aria-disabled"] === "false");
}

/* 7) 两条路都通：消息工具条里的原「↻ 重生」保留（本单只加常驻入口，不删旧路） */
{
  ok("消息工具条原重生保留(regenMsg)", src.indexOf("regenMsg()") >= 0);
  ok("消息工具条原重生保留(regenMsgAt)", src.indexOf("regenMsgAt(${jq(idx)})") >= 0);
  ok("消息工具条重选保留", src.indexOf("repickOption()") >= 0);
}

/* 8) 没有新增顶部元素：regenbtn 全源码只出现一次（就在输入行） */
{
  const n = (src.match(/id="regenbtn"/g) || []).length;
  ok("regenbtn 只出现一次(输入行)", n === 1);
}

console.log(`\nregen_entry: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
