/* :::newspaper 状态栏兜底回归（纯 Node）：
 * 模型把分隔符写丢/多写 # 时，applyDisplay 仍应输出彩色状态栏卡片而不是普通文字。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
function mk() {
  const store = {};
  const ctx = {
    console, setTimeout, clearTimeout,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ["rp/escutil.js", "rp/preset.js"]) vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return ctx;
}
const ctx = mk();
ctx.localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({summaryCardShow:true}));
let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", n); } };

/* 用户真机样例：缺时间前的 |、缺 ✦、开头没有 ::: */
const sample = "newspaper 9月30日|星期二108:12/母亲#葱花与旧疤#晨光落在灶台，粥汽漫过窗沿#那年的伤，如今能兑几两酒#公寓厨房令晴，日光微凉";
let r = vm.runInContext("RP_ST_REGEX.applyDisplay(" + JSON.stringify(sample) + ",'assistant',[],{depth:0})", ctx);
t("畸形 newspaper 输出占位与卡片块", r.blocks.length === 1 && r.text.indexOf("@@STREG0@@") >= 0 && r.text.indexOf("newspaper") < 0);
const html = r.blocks[0] || "";
t("卡片含彩色状态栏结构与标题", html.indexOf("np-fb-status") >= 0 && html.indexOf("葱花与旧疤") >= 0);
t("日期/星期/角色/诗句/地点/天气保留", html.indexOf("9月30日") >= 0 && html.indexOf("星期二") >= 0 && html.indexOf("母亲") >= 0
  && html.indexOf("晨光落在灶台") >= 0 && html.indexOf("那年的伤") >= 0 && html.indexOf("公寓厨房") >= 0 && html.indexOf("日光微凉") >= 0);

/* 用户真机样例 2：开头只有单冒号、newspaper 与日期粘连、无空格、缺闭合 ::: */
const sample2 = ":newspaper2024年9月21日|星期六118:20/妈妈#灶上水开#暮色压着窗台，落发缠在指间。她数着冰箱里的菜，等一个人回来吃饭，等到水壶先开了口。那个含糊的钟点，像鱼线甩出去，收不回。#家中客厅秋老虎余威未散的傍晚，天边挂着半截橘红的云";
r = vm.runInContext("RP_ST_REGEX.applyDisplay(" + JSON.stringify(sample2) + ",'assistant',[],{depth:0})", ctx);
t("单冒号粘连 newspaper 输出占位与卡片块", r.blocks.length === 1 && r.text.indexOf("@@STREG0@@") >= 0 && r.text.indexOf("newspaper") < 0);
const html2 = r.blocks[0] || "";
t("单冒号卡片保留 日期/星期/时间/角色/标题/诗句/地点", html2.indexOf("np-fb-status") >= 0 && html2.indexOf("2024年9月21日") >= 0 && html2.indexOf("星期六") >= 0 && html2.indexOf("18:20") >= 0 && html2.indexOf("妈妈") >= 0 && html2.indexOf("灶上水开") >= 0 && html2.indexOf("暮色压着窗台") >= 0 && html2.indexOf("家中客厅") >= 0);

/* 跨行畸形样本：无闭合 :::，连续行应整块解析，不露出协议文本 */
const sample3 = ":newspaper2024年9月21日|星期六\n118:20/妈妈#灶上水开#暮色压着窗台，落发缠在指间。\n她数着冰箱里的菜，等一个人回来吃饭。#家中客厅秋老虎余威未散\n的傍晚，天边挂着半截橘红的云";
r = vm.runInContext("RP_ST_REGEX.applyDisplay(" + JSON.stringify(sample3) + ",'assistant',[],{depth:0})", ctx);
t("跨行单冒号 newspaper 仍输出一张卡片", r.blocks.length === 1 && r.text.indexOf("newspaper") < 0 && r.blocks[0].indexOf("家中客厅") >= 0);

/* 空白分隔符缺省时，地点末尾的“云”不能被误拆成天气 */
const sample2b = ":newspaper2024年9月21日|星期六118:20/妈妈#灶上水开#暮色压着窗台#家中客厅秋老虎余威未散的傍晚，天边挂着半截橘红的云";
r = vm.runInContext("RP_ST_REGEX.applyDisplay(" + JSON.stringify(sample2b) + ",'assistant',[],{depth:0})", ctx);
const html2b = r.blocks[0] || "";
t("地点+无分隔天气不误拆“云”", html2b.indexOf("家里客厅") < 0 && html2b.indexOf("家中客厅秋老虎余威未散的傍晚，天边挂着半截橘红的云") >= 0 && html2b.indexOf("np-fb-foot") >= 0);

/* 标准格式不应被兜底抢走（无脚本时保持原文） */
const canonical = ":::newspaper 9月30日|星期二|08:12 / 母亲 # 葱花与旧疤 # 晨光落在灶台，粥汽漫过窗沿 # 公寓厨房 ✦ 晴 :::";
r = vm.runInContext("RP_ST_REGEX.applyDisplay(" + JSON.stringify(canonical) + ",'assistant',[],{depth:0})", ctx);
t("标准格式不触发 fallback", r.blocks.length === 0 && r.text.indexOf(":::newspaper") >= 0);

/* 默认隐藏时标准格式也摘掉，不靠 fallback */
const ctxC = mk(); const canonical2 = ":::newspaper 9月30日|星期二|08:12 / 母亲 # 葱花与旧疤 # 晨光落在灶台 # 公寓厨房 ✦ 晴 :::";
r = vm.runInContext("RP_ST_REGEX.applyDisplay(" + JSON.stringify(canonical2) + ",'assistant',[],{depth:0})", ctxC);
t("默认隐藏：标准 newspaper 块也摘掉", r.blocks.length === 0 && r.text.indexOf("newspaper") < 0 && r.text.indexOf("葱花与旧疤") < 0);

/* 用户消息不处理 */
r = vm.runInContext("RP_ST_REGEX.applyDisplay(" + JSON.stringify(sample) + ",'user',[],{depth:0})", ctx);
t("仅 assistant 触发兜底", r.blocks.length === 0 && r.text.indexOf("newspaper") >= 0);

/* 文本必须转义，不能被当 HTML 注入 */
const xss = "newspaper 9月30日|星期二10:12/母亲#<img src=x onerror=alert(1)>#<script>alert(2)</script>#公寓厨房晴";
r = vm.runInContext("RP_ST_REGEX.applyDisplay(" + JSON.stringify(xss) + ",'assistant',[],{depth:0})", ctx);
const h2 = r.blocks[0] || "";
t("兜底卡片不注入用户 HTML", r.blocks.length === 1 && h2.indexOf("<img") < 0 && h2.indexOf("<script") < 0 && h2.indexOf("onerror=") < 0);

/* 默认关闭摘要卡：不渲染卡片也不露出协议 */
const ctx0 = mk();
r = vm.runInContext("RP_ST_REGEX.applyDisplay(" + JSON.stringify(sample2) + ",'assistant',[],{depth:0})", ctx0);
t("摘要卡默认隐藏：无卡片块、无 newspaper 文本", r.blocks.length === 0 && r.text.indexOf("newspaper") < 0 && r.text.indexOf("暮色压着窗台") < 0);
/* 显式关闭同样隐藏 */
ctx0.localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({summaryCardShow:false}));
r = vm.runInContext("RP_ST_REGEX.applyDisplay(" + JSON.stringify(sample2) + ",'assistant',[],{depth:0})", ctx0);
t("摘要卡开关关闭：不渲染", r.blocks.length === 0 && r.text.indexOf("newspaper") < 0);

console.log(`newspaper_fallback: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
