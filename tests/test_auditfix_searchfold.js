/* aibox 审计 P1 修复回归: 搜索跳转命中折叠长文时高亮被截断看不见 ->
 * 跳转前 ensureHitUnfolded 置内存展开标记（P2-1 起不写历史）+ scrollToHit DOM 兜底。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const src = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
t("ensureHitUnfolded 已定义", src.includes("function ensureHitUnfolded(){"));
const __fnBody = (src.slice(src.indexOf("function ensureHitUnfolded(){"), src.indexOf("window.chatSearchInput")) || "");
t("历史走 getHist 不直读 localStorage", __fnBody.includes("getHist(k)") && !__fnBody.includes("localStorage.getItem"));
t("展开只记内存不写历史", __fnBody.includes("window.__searchUnfold.add(") && !__fnBody.includes("saveHist(k, h)"));
t("ghost 与已展开跳过", src.includes("if(!m || m.ghost || m.foldOpen) return;"));
t("两入口在 renderChat 前调用", src.includes("if(SEARCH.cur >= 0) ensureHitUnfolded();\nrenderChat(false, {noAnim:true});") && src.includes("ensureHitUnfolded();\nrenderChat(false, {noAnim:true});\nupdateSearchBar();\nscrollToHit();"));
t("scrollToHit 有 DOM 兜底展开", src.includes('el.querySelector(".foldable.collapsed")'));
/* audit8B-03: 执行真实 renderChat 重算分支和搜索函数，不复制修复算法。 */
{
  const vm = require("vm"), assert = require("assert");
  const start = src.indexOf('if(SEARCH.active && SEARCH.q.trim()){ // 新消息进来时重算命中');
  const end = src.indexOf('let lastAI = -1;', start);
  assert(start >= 0 && end > start, '定位真实重算分支');
  const refresh = src.slice(start, end);
  const functions = src.slice(src.indexOf('function searchHits(){'), src.indexOf('/* CG 定格自动落图回挂'));
  const num = {textContent:""};
  let hist = [], arc = 0, scrolls = 0;
  const c = {
    console, SEARCH:{active:true,q:"甲",hits:[],cur:-1}, window:{__searchUnfold:new Set()},
    chatHistKey:()=>"chat", getHistSafe:()=>hist, getHist:()=>hist,
    RP_CHATARC:{searchCount:()=>arc}, markProgScroll:()=>{},
    document:{getElementById:id=>id === "cs_num" ? num : {querySelector:()=>null,scrollIntoView:()=>scrolls++}},
    renderChat:()=>vm.runInContext(refresh, c),
  };
  vm.createContext(c); vm.runInContext(functions, c);
  const run = code=>vm.runInContext(code, c);
  const redraw = ()=>run(refresh);
  c.window.chatSearchInput("甲");
  t("动态搜索起点零命中", c.SEARCH.cur === -1 && num.textContent === "0/0");
  hist = [{content:"甲"},{content:"甲"}]; redraw();
  t("零变二选中首项并显示1/2", c.SEARCH.cur === 0 && num.textContent === "1/2");
  t("后台新增命中不抢滚动", scrolls === 0);
  c.window.chatSearchGo(-1);
  t("首项上一条环绕到末项", c.SEARCH.cur === 1 && num.textContent === "2/2");
  hist = [{content:"甲"}]; redraw();
  t("二变一限制上界", c.SEARCH.cur === 0 && num.textContent === "1/1");
  hist = []; redraw();
  t("变零恢复无游标", c.SEARCH.cur === -1 && num.textContent === "0/0");
  arc = 3; redraw();
  t("仅归档命中不生成当前历史游标", c.SEARCH.cur === -1 && c.SEARCH.hits.length === 0 && num.textContent === "0/0 +归档3");
  arc = 0; hist = [{content:"甲"},{content:"甲"},{content:"甲"}]; c.SEARCH.cur=1; redraw();
  t("合法中间游标保留", c.SEARCH.cur === 1 && num.textContent === "2/3");
}
console.log(`\nsearchfold: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
