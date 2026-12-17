/* 聊天页纵向密度回归（UI 清单 ④＋⑥ 合并单，2026-12-08）
 * 目标：顶栏/场景条/世界条/日期分隔收紧，动作钮单行横滑，面板与输入行小幅收紧。
 * 本测试只做静态断言：关键 CSS 规则在位 + chatbarInner 的钮顺序（重生在掷骰之前）。
 * 真机高度由 Muse 真浏览器复核；本文件不依赖浏览器。
 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { appSource: __appSource } = require("./lib_appsrc.js");

const css = fs.readFileSync(WWW + "/ui42.css", "utf8");
const src = __appSource(WWW);

let pass = 0, fail = 0;
function ok(name, cond){ if(cond){ pass++; console.log("  PASS", name); } else { fail++; console.log("  FAIL", name); } }

/* 取某个选择器的规则体：selector 必须与源码逐字一致（含 `{` 前无空格）。 */
function ruleBody(sel){
  const i = css.indexOf(sel + "{");
  if(i < 0) return "";
  let d = 0, started = false;
  for(let k = i; k < css.length; k++){
    const ch = css[k];
    if(ch === "{"){ d++; started = true; }
    else if(ch === "}"){ d--; if(started && d === 0) return css.slice(i + sel.length + 1, k); }
  }
  return "";
}

/* ---- ④-1 场景条：保留元素，去独立底色/边框，压成 12px 小字 + 2px 12px ---- */
const scen = ruleBody("body.chatmode #scenbar.scenbar");
ok("scenbar 规则存在", scen.length > 0);
ok("scenbar 与顶栏同底(--bg 混色)", /background\s*:\s*color-mix\(in srgb,\s*var\(--bg\) 88%,\s*transparent\)/.test(scen));
ok("scenbar 不再用独立深条色", !/--simbar-bg/.test(scen));
ok("scenbar 无上下边框", /border\s*:\s*0/.test(scen));
ok("scenbar 内边距 2px 12px", /padding\s*:\s*2px\s+12px/.test(scen));
ok("scenbar 字号 12px", /font-size\s*:\s*calc\(12px\s*\*\s*var\(--fs\)\)/.test(scen));
ok("scenbar 高度不再预留 94px", /min-height\s*:\s*0/.test(scen));
ok("#scenbar 元素与 id 仍在", src.includes('<div id="scenbar" class="scenbar"></div>'));
ok("scenbar 仍在沉浸显隐名单", src.includes('const scen = document.getElementById("scenbar")'));

/* ---- ④-4 世界模拟条：同规格跟随，仍在沉浸名单 ---- */
const sim = ruleBody("body.chatmode #simbar.simbar");
ok("simbar 规则存在", sim.length > 0);
ok("simbar 与顶栏同底(--bg 混色)", /background\s*:\s*color-mix\(in srgb,\s*var\(--bg\) 88%,\s*transparent\)/.test(sim));
ok("simbar 不再用独立深条色", !/--simbar-bg/.test(sim));
ok("simbar 无下边框", /border-bottom\s*:\s*0/.test(sim));
ok("simbar 内边距 2px 12px", /padding\s*:\s*2px\s+12px/.test(sim));
ok("simbar 字号 12px", /font-size\s*:\s*calc\(12px\s*\*\s*var\(--fs\)\)/.test(sim));
ok("simbar 仍在显隐名单(现查收编)", src.includes('"simbar", "sw_chead"'));

/* ---- ④-2 顶栏瘦身 ---- */
const head = ruleBody("body.chatmode .chathead");
ok("chathead 上下内边距收紧到 4px", /padding\s*:\s*calc\(4px\s*\+\s*env\(safe-area-inset-top\)\)\s+12px\s+4px/.test(head));
ok("顶栏标题行高收紧", /line-height\s*:\s*1\.15/.test(ruleBody("body.chatmode .chathead .cname")));
const menubtn = ruleBody("body.chatmode .chathead .menubtn");
ok("顶栏菜单钮 44px 命中区（无障碍下限）", /width\s*:\s*44px/.test(menubtn) && /height\s*:\s*44px/.test(menubtn));
ok("顶栏菜单钮不再被压到 36px", !/width\s*:\s*36px/.test(menubtn));

/* ---- ④-3 日期分隔 margin 减半（6→3） ---- */
const day = ruleBody("body.chatmode .daysep");
ok("daysep 上 margin 减半为 3px", /margin\s*:\s*3px\s+8px\s+0/.test(day));

/* ---- ⑥-5 动作钮单行横滑 + 右侧渐隐 ---- */
const tools = ruleBody("body.chatmode .chatbar .cb-tools");
ok("cb-tools 单行不换行", /flex-wrap\s*:\s*nowrap/.test(tools));
ok("cb-tools 横向滚动", /overflow-x\s*:\s*auto/.test(tools));
ok("cb-tools 允许收缩(min-width:0)", /min-width\s*:\s*0/.test(tools));
ok("cb-tools 右侧渐隐提示", /--fade-r\s*:\s*22px/.test(tools));
ok("cb-tools 隐藏滚动条", css.includes("body.chatmode .chatbar .cb-tools::-webkit-scrollbar{ display:none; }"));
const tool = ruleBody("body.chatmode .chatbar .cb-tool");
ok("cb-tool flex:none(防撑破)", /flex\s*:\s*none/.test(tool));
ok("cb-tool 高 44px 命中区", /min-height\s*:\s*44px/.test(tool) && /height\s*:\s*44px/.test(tool));
ok("cb-tool 不再被压到 36px", !/height\s*:\s*36px/.test(tool));
ok("cb-tool 字号 13px", /font-size\s*:\s*calc\(13px\s*\*\s*var\(--fs\)\)/.test(tool));

/* ---- ⑥-6 面板内边距与输入行收紧，输入框不低于 40px ---- */
const bar = ruleBody("body.chatmode .chatbar");
ok("chatbar 内边距+安全区 (P1-8)", /padding\s*:\s*10px\s+12px\s+calc\(10px \+ env\(safe-area-inset-bottom\)\)/.test(bar));
const input = ruleBody("body.chatmode .chatbar .cb-inputrow input");
ok("输入框 min-height 44px", /min-height\s*:\s*44px/.test(input));
ok("输入框不再被压到 40px", !/min-height\s*:\s*40px/.test(input));
const cbsend = ruleBody("body.chatmode .chatbar .cbsend");
ok("发送钮同步 44px", /min-height\s*:\s*44px/.test(cbsend));
ok("发送钮不再被压到 40px", !/min-height\s*:\s*40px/.test(cbsend));

/* ---- ⑥-5 红线：重生排在掷骰之前，首屏前四个 = 推剧情/旁白/帮我说/重生 ---- */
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
const fnBar = takeBlock(src, "function chatbarInner(");
const iPush = fnBar.indexOf('id="pushbtn"');
const iNarr = fnBar.indexOf('id="narrbtn"');
const iHelp = fnBar.indexOf("帮我说");
const iRegen = fnBar.indexOf("+ regenB");
const iDice = fnBar.indexOf("wireDiceRoll()");
ok("钮顺序: 推剧情 < 旁白 < 帮我说 < 重生 < 掷骰",
  iPush >= 0 && iNarr > iPush && iHelp > iNarr && iRegen > iHelp && iDice > iRegen);
ok("重生钮仍只有一个", (fnBar.match(/id="regenbtn"/g) || []).length === 1);
ok("重生 onclick 仍走 regenFromBar", fnBar.includes('onclick="regenFromBar()"'));

console.log(`\nchat_density: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
