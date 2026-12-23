/* 原著线 P1-a：旅人身份模板 / 自定义 / 现代直穿 / 导演档接入回归
 * 覆盖：模板复用与 6 chip、选模板填字段、自定义+现代直穿、
 * 书本线/导入卡线开局前选身份、续玩有身份直接续聊、playerNameOf、
 * 我的身份页、prompt 身份段（有/无身份）、初始物品仅空时同步。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES } = require("./lib_appsrc.js");

function mkEl(){
  const _listeners = {};
  const el = {innerHTML: "", textContent: "", value: "", checked: false,
    classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
    style: {}, dataset: {}, children: [],
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    addEventListener(type, fn){ (_listeners[type] = _listeners[type] || []).push(fn); },
    removeEventListener(){}, appendChild(){}, remove(){},
    setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
    closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
    getBoundingClientRect(){ return {left:0,top:0,right:0,bottom:0,width:0,height:0}; }};
  return el;
}
const els = {};
const ls = (function(){ const m = {}; return {
  getItem: k => (k in m ? m[k] : null),
  setItem: (k, v) => { m[k] = String(v); },
  removeItem: k => { delete m[k]; },
  key: i => Object.keys(m)[i] || null,
  get length(){ return Object.keys(m).length; }};})();
const document = {
  body: mkEl(), head: mkEl(), documentElement: mkEl(),
  getElementById: id => els[id] || (els[id] = mkEl()),
  querySelector: sel => {
    const mm = String(sel).match(/^#([\w-]+)$/);
    if(!mm) return null;
    return els[mm[1]] || (els[mm[1]] = mkEl());
  },
  querySelectorAll: () => [],
  createElement: () => mkEl(),
  addEventListener(){}, removeEventListener(){},
};
const DATA = {
  index: [{run_id: "r1", novel: "红楼梦", characters: ["林黛玉", "贾宝玉"], n_chunks: 10}],
  runs: {r1: {run_id: "r1", novel: "红楼梦", worldbook: [], relations: [], profiles: []}},
  rp_cards: {r1: [{name: "林黛玉", fields: {core_identity: "林如海之女", core_traits: "敏感多思"}}]},
};
const ctx = {localStorage: ls, document, console,
  alert(){}, confirm(){ return true; }, prompt(){ return null; },
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  fetch: () => Promise.reject(new Error("no net")), scrollTo(){}, devicePixelRatio: 2,
  navigator: {userAgent: "node"},
  Image: function(){ const el = mkEl(); el.src = ""; return el; }};
ctx.window = ctx; ctx.globalThis = ctx; ctx.__DATA__ = DATA;
vm.createContext(ctx);
for(const f of ["data.js", "icons.js", "data/char_plots.js", "rp/escutil.js", "rp/prompt.js", "rp/persona.js",
  "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js", "rp/aifill.js",
  "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js", ...__APP_FILES(WWW)]){
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}
vm.runInContext("window.__DATA__ = " + JSON.stringify(DATA), ctx);
vm.runInContext("INDEX = window.__DATA__.index;", ctx);

/* 剧情进度桩：书本线只需要 start/load/listStages */
const plotStates = {};
ctx.RP_PLOTRUN = {
  start(runId, stageId){
    const st = {id: "pr_" + stageId, runId, stageId};
    plotStates[st.id] = st;
    return st;
  },
  load(id){ return plotStates[id] || null; },
  listStages(runId){
    return [{id: "stage-1", title: "第一幕"}, {id: "stage-2", title: "第二幕"}];
  },
  hudHTML(){ return ""; },
};

let pass = 0, fail = 0;
const t = (name, cond, detail) => {
  if(cond){ pass++; }
  else { fail++; console.log("FAIL:", name, detail === undefined ? "" : detail); }
};
const viewHTML = () => els["view"].innerHTML;
const ev = (code) => vm.runInContext(code, ctx);

/* ---------- 1) 模板唯一数据源 + 6 chip ---------- */
{
  const ps = ev("RP_TRAVERSE2.IDENT_PRESETS");
  t("IDENT_PRESETS 恰 6 款", ps.length === 6);
  const p0 = ev("RP_TRAVERSE2.getPreset(0)");
  t("getPreset 复用 IDENT_PRESETS 同一数据源",
    p0 && p0.name === ps[0].d.name && p0.origin === ps[0].d.origin && p0.modern === false);
  ev("var __p0 = RP_TRAVERSE2.getPreset(0); __p0.name = '被改了'; __p0.items.push('X')");
  t("getPreset 返回副本不改模板", ps[0].d.name !== "被改了" && ps[0].d.items.indexOf("X") < 0);
  const html = ev("RP_TRAVERSE2.plotlineIdentityHTML()");
  t("选择页渲染 6 个模板 chip",
    [0,1,2,3,4,5].every(i => html.indexOf('data-pl-preset="' + i + '"') >= 0));
  t("选择页显示 6 款模板 label", ps.every(p => html.indexOf(p.label) >= 0));
  t("选择页含自定义入口/现代直穿/导演档/开始按钮",
    html.indexOf("自定义") >= 0 && html.indexOf('id="idModern"') >= 0
    && html.indexOf('id="plDirRewrite"') >= 0 && html.indexOf('id="plDirCanon"') >= 0
    && html.indexOf("改命档") >= 0 && html.indexOf("原著档") >= 0
    && html.indexOf("开始原著线") >= 0);
  t("导演档默认改命档", /id="plDirRewrite"[^>]*checked/.test(html) && !/id="plDirCanon"[^>]*checked/.test(html));
  t("十项字段表单齐全",
    ["idName","idGender","idAge","idLooks","idOrigin","idTraits","idTalent","idItems","idSituation","idHooks"]
      .every(id => html.indexOf('id="' + id + '"') >= 0));
  const src = fs.readFileSync(WWW + "/rp/traverse2.js", "utf8");
  t("模板数据未复制到第二处", (src.match(/落魄书生 \u00b7 沈砚/g) || []).length === 1);
}

/* ---------- 2) 书本线：选幕 → 选身份页 → 选模板填入表单 → 开始 ---------- */
{
  ev("CHAT = {mode:'single'}; NAV = 'traverse';");
  ev("plotlineStart('r1','stage-1','')");
  t("书本线未绑定身份先进入选身份页（非直接聊天）",
    ev("NAV !== 'chat'") && viewHTML().indexOf("开始原著线") >= 0
    && viewHTML().indexOf('data-pl-preset="0"') >= 0);
  ev("RP_TRAVERSE2.applyPlotlinePreset(0)");
  t("选模板把姓名填进表单", ev("document.querySelector('#idName').value") === "沈砚");
  t("选模板把性别/年龄/出身/特长填进同一表单",
    ev("document.querySelector('#idGender').value") === "男"
    && ev("document.querySelector('#idAge').value") === "二十二三岁"
    && ev("document.querySelector('#idOrigin').value").indexOf("江南寒门") >= 0
    && ev("document.querySelector('#idTalent').value").indexOf("小楷") >= 0);
  t("选模板把携带物/关系钩子填进表单",
    ev("document.querySelector('#idItems').value").indexOf("青布直裰") >= 0
    && ev("document.querySelector('#idHooks').value").indexOf("书铺掌柜") >= 0);
  t("选模板取消现代直穿", ev("document.getElementById('idModern').checked") === false);
  t("模板填入后仍可手改", (function(){
    ev("document.querySelector('#idAge').value = '二十岁'");
    return ev("document.querySelector('#idAge').value") === "二十岁";
  })());
  ev("plotlineIdentityStart()");
  const sess = ev("RP_TRAVERSE.recent()[0]");
  t("新会话 mode=plotline 且带 identityId",
    sess && sess.mode === "plotline" && !!sess.identityId && sess.plotrunId === "pr_stage-1");
  t("新会话默认导演档=rewrite", sess && sess.directorMode === "rewrite");
  const idt = ev("RP_TRAVERSE.getIdentity('" + sess.identityId + "')");
  t("身份卡走 nd_identity_ 存储并保留可改字段",
    !!ls.getItem("nd_identity_" + sess.identityId)
    && idt.name === "沈砚" && idt.age === "二十岁"
    && idt.items.some(it => (it.name || it) === "青布直裰"));
  t("进入聊天", ev("CHAT.mode") === "traverse" && ev("CHAT.travId") === sess.id);
  const st = ev("RP_TRAVERSE.getState('" + sess.id + "')");
  t("新 plotline 会话空状态同步身份携带物",
    st.items.length === 5 && st.items.some(it => (it.name || it) === "青布直裰"));

  /* 续玩已有 identityId 的会话：直接续聊，不重复选身份 */
  ev("CHAT = {mode:'single'}; NAV = 'traverse'; view.innerHTML = '';");
  ev("plotlineStart('r1','stage-1','pr_stage-1')");
  t("续玩已有身份会话直接续聊不重复选",
    ev("CHAT.travId") === sess.id && ev("NAV") === "chat"
    && viewHTML().indexOf("开始原著线") < 0);
}

/* ---------- 3) 导入卡线：自定义身份 + 现代直穿 + 原著档 ---------- */
{
  ev("RP_CARDIMPORT.add({id:'imp1', name:'白月光', scenario:'大周京城', fields:{}, worldbook:[]})");
  ls.setItem("nd_wb2_card_imp1", JSON.stringify({bg:"大周京城", anchors:["雪夜初见","朝堂风云"]}));
  ev("CHAT = {mode:'single'}; NAV = 'traverse';");
  ev("plotlineStartCard('imp1',0)");
  t("导入卡线开局前同样进入选身份页",
    ev("NAV !== 'chat'") && viewHTML().indexOf("开始原著线") >= 0
    && viewHTML().indexOf("idHooks") >= 0);
  ev(`
    window._idtDraft = null;
    document.querySelector('#idName').value = '林小满';
    document.querySelector('#idGender').value = '女';
    document.querySelector('#idAge').value = '二十四岁';
    document.querySelector('#idLooks').value = '短发，卫衣牛仔裤';
    document.querySelector('#idOrigin').value = '现代都市';
    document.querySelector('#idTraits').value = '冷静爱吐槽';
    document.querySelector('#idTalent').value = '会用手机查资料';
    document.querySelector('#idItems').value = '';
    document.querySelector('#idSituation').value = '雪夜误入城门';
    document.querySelector('#idHooks').value = '与守门少年有一面之缘\\n欠了茶楼掌柜茶钱';
    document.querySelector('#idModern').checked = true;
    document.getElementById('plDirCanon').checked = true;
  `);
  ev("plotlineIdentityStart()");
  const sess = ev("RP_TRAVERSE.recent()[0]");
  t("导入卡自定义会话 worldKind=card 带 identityId",
    sess && sess.mode === "plotline" && sess.worldKind === "card"
    && sess.worldId === "imp1" && !!sess.identityId);
  t("导入卡会话保存原著档 directorMode=canon", sess && sess.directorMode === "canon");
  const idt = ev("RP_TRAVERSE.getIdentity('" + sess.identityId + "')");
  t("自定义身份字段落盘 + modern=true",
    idt.name === "林小满" && idt.gender === "女" && idt.looks.indexOf("卫衣") >= 0
    && idt.trait === undefined && idt.traits === "冷静爱吐槽" && idt.modern === true);
  t("现代直穿默认携带现代三件套",
    idt.items.length === 3 && idt.items[0].name === "手机"
    && idt.items[1].name === "打火机" && idt.items[2].name === "一包纸巾");
  t("自定义 hooks 两行落盘",
    idt.hooks.length === 2 && idt.hooks[0].indexOf("守门少年") >= 0);
  const st = ev("RP_TRAVERSE.getState('" + sess.id + "')");
  t("现代直穿物品同步到世界状态", st.items.length === 3 && st.items[0].name === "手机");

  /* 导入卡续玩已有 identityId：不重复选 */
  ev("CHAT = {mode:'single'}; NAV = 'traverse'; view.innerHTML = '';");
  ev("plotlineStartCard('imp1',0)");
  t("导入卡续玩已有身份直接续聊", ev("CHAT.travId") === sess.id && ev("NAV") === "chat");

  /* 自定义留空也允许开始（走通用旅人兜底） */
  ev("localStorage.setItem('nd_wb2_card_imp1', JSON.stringify({bg:'大周', anchors:['雪夜初见','第二幕']}))");
  ev("plotlineStartCard('imp1',1)");
  ev(`
    window._idtDraft = null;
    ['idName','idGender','idAge','idLooks','idOrigin','idTraits','idTalent','idItems','idSituation','idHooks']
      .forEach(id => { document.querySelector('#' + id).value = ''; });
    document.getElementById('idModern').checked = false;
    document.getElementById('plDirCanon').checked = false;
  `);
  ev("plotlineIdentityStart()");
  const sBlank = ev("RP_TRAVERSE.recent()[0]");
  const idtBlank = ev("RP_TRAVERSE.getIdentity('" + sBlank.identityId + "')");
  t("自定义十项留空仍可开局",
    !!sBlank && sBlank.identityId && idtBlank && idtBlank.name === "" && sBlank.directorMode === "rewrite");
  t("空身份卡名称 playerNameOf 回退旅人",
    ev("RP_TRAVERSE.playerNameOf(RP_TRAVERSE.recent()[0])") === "旅人");
}

/* ---------- 4) playerNameOf 有/无身份 ---------- */
{
  const idt = ev("RP_TRAVERSE.saveIdentity({name:'陈拾', gender:'男', origin:'走街郎中'})");
  t("playerNameOf plotline 有身份取身份卡名",
    ev("RP_TRAVERSE.playerNameOf({mode:'plotline', identityId:'" + idt.id + "'})") === "陈拾");
  const empty = ev("RP_TRAVERSE.saveIdentity({name:''})");
  t("playerNameOf plotline 身份名为空回退旅人",
    ev("RP_TRAVERSE.playerNameOf({mode:'plotline', identityId:'" + empty.id + "'})") === "旅人");
  t("playerNameOf plotline 无身份保持旅人",
    ev("RP_TRAVERSE.playerNameOf({mode:'plotline'})") === "旅人"
    && ev("RP_TRAVERSE.playerNameOf({mode:'plotline', identityId:''})") === "旅人");
  t("playerNameOf body 仍取身份卡名",
    ev("RP_TRAVERSE.playerNameOf({mode:'body', identityId:'" + idt.id + "'})") === "陈拾");
}

/* ---------- 5) 我的身份页：plotline 按十项字段展示 / 无身份旧说明 ---------- */
{
  const sess = ev("RP_TRAVERSE.recent().find(s => s.worldKind === 'card' && s.worldId === 'imp1' && s.identityId && RP_TRAVERSE.getIdentity(s.identityId).name === '林小满')");
  ev("CHAT = {mode:'traverse', travId:'" + sess.id + "'}");
  ev("travIdentityView()");
  const h = viewHTML();
  t("身份页 plotline 有身份展示十项字段",
    h.indexOf("林小满") >= 0 && h.indexOf("女") >= 0 && h.indexOf("二十四岁") >= 0
    && h.indexOf("短发") >= 0 && h.indexOf("现代都市") >= 0 && h.indexOf("冷静爱吐槽") >= 0
    && h.indexOf("查资料") >= 0 && h.indexOf("雪夜误入城门") >= 0
    && h.indexOf("手机") >= 0 && h.indexOf("守门少年") >= 0);
  t("身份页 plotline modern 徽章", h.indexOf("现代人直穿") >= 0);
  t("身份页 plotline 显示导演档", h.indexOf("原著档") >= 0);

  const oldS = ev("RP_TRAVERSE.newSession({mode:'plotline', worldKind:'book', worldId:'r1', worldName:'《红楼梦》', anchorTitle:'旧会话'})");
  ev("CHAT = {mode:'traverse', travId:'" + oldS.id + "'}");
  ev("travIdentityView()");
  const hOld = viewHTML();
  t("身份页 plotline 无身份显示旧说明",
    hOld.indexOf("旅人") >= 0 && hOld.indexOf('id="idName"') < 0
    && hOld.indexOf("不是书中任何既有角色") >= 0);
  t("身份页 plotline 无身份不误用 body 分支（无 携带物（P1））",
    hOld.indexOf("携带物（P1）") < 0);
}

/* ---------- 6) prompt 注入：有身份字段 / 边界；无身份旧文案字节兼容 ---------- */
{
  const sess = ev("RP_TRAVERSE.recent().find(s => s.plotrunId && s.identityId)");
  const ib = ev("RP_TRAVERSE.identityBlock(RP_TRAVERSE.get('" + sess.id + "'))");
  t("prompt 身份段包含十项字段",
    ib.indexOf("姓名：沈砚") >= 0 && ib.indexOf("性别：男") >= 0 && ib.indexOf("年龄：二十岁") >= 0
    && ib.indexOf("相貌：") >= 0 && ib.indexOf("出身：") >= 0 && ib.indexOf("性格：") >= 0
    && ib.indexOf("特长：") >= 0 && ib.indexOf("当前处境：") >= 0
    && ib.indexOf("携带物：") >= 0 && ib.indexOf("关系钩子：") >= 0);
  t("prompt 身份段保留最高边界与守则",
    ib.indexOf("不是原著既有角色") >= 0 && ib.indexOf("不得被当成或写成任何原著角色") >= 0
    && ib.indexOf("守则：") >= 0 && ib.indexOf("由玩家输入决定") >= 0);
  const b = ev("RP_TRAVERSE.buildMessages(RP_TRAVERSE.get('" + sess.id + "'), {history:[], memory:'', worldbook:[]}, {maxContext:8192})");
  const sysAll = b.messages.map(m => m.content).join("\n");
  t("buildMessages 注入身份字段与走原著线身份约束",
    sysAll.indexOf("姓名：沈砚") >= 0 && sysAll.indexOf("携带物：") >= 0
    && sysAll.indexOf("不得把玩家当成/写成原著角色") >= 0);
  const modernS = ev("RP_TRAVERSE.recent().find(s => s.worldKind === 'card' && s.worldId === 'imp1' && s.identityId && RP_TRAVERSE.getIdentity(s.identityId).name === '林小满')");
  const ibM = ev("RP_TRAVERSE.identityBlock(RP_TRAVERSE.get('" + modernS.id + "'))");
  t("现代直穿身份段带 modern 说明与三件套",
    ibM.indexOf("现代人直穿") >= 0 && ibM.indexOf("手机") >= 0);

  const oldIb = ev("RP_TRAVERSE.identityBlock({mode:'plotline', identityId:'', anchorTitle:'凤姐设局'})");
  const perspective = "【主视角铁律】叙事镜头始终跟随旅人（玩家本人），只写旅人所在场景可感知的人/事、他人对旅人的言行、旅人自己的动作与感受；不得跳场写旅人不在场的原著角色内心、幕后事件或全知信息。关键事件若旅人不在场：正文不得硬切视角去演；后果交由「命运扰动 · 幕间小剧场」另呈，旅人不能凭空知道幕间内容。";
  const oldExpected = "「你的身份」你是玩家本人，以「旅人」的身份活在书中世界：\n"
    + "身份：旅人——你是初入此世的玩家本人，不是书中任何既有角色；书中人物各有其名与人生，他们不是“你”，不得把玩家当成或写成任何原著角色。\n"
    + "当前处境：凤姐设局\n"
    + "守则：你的言行举止必须符合一个旅人的见识与能力；不要带入现代知识。你的动作、言语、选择与内心完全由玩家输入决定。\n"
    + perspective;
  t("无身份 plotline 身份段保留旧文案并追加主视角铁律", oldIb === oldExpected);
  const oldPost = ev("RP_TRAVERSE.postInstructions({mode:'plotline', identityId:'', oocRemind:false})");
  t("无身份 plotline 后置约束保持旧文案",
    oldPost.indexOf("【走原著线身份约束】玩家是「旅人」，不是原著中任何既有角色；不得把玩家当成/写成原著角色（如把玩家当成王熙凤等），不得替玩家行动、说话或做决定。") >= 0);
  const oldNoId = ev("RP_TRAVERSE.identityBlock({mode:'plotline', anchorTitle:'x'})");
  t("undefined identityId 也保持旧通用旅人文案", oldNoId.indexOf("身份：旅人——") >= 0);
}

/* ---------- 7) 物品仅空时同步，不覆盖已有、不凭空刷 ---------- */
{
  const idt = ev("RP_TRAVERSE.saveIdentity({name:'秦燎', items:['短刀','干粮半袋']})");
  ev(`
    var _sEmpty = RP_TRAVERSE.newSession({mode:'plotline', worldKind:'book', worldId:'r1', worldName:'《红楼梦》', identityId:'${idt.id}', anchorTitle:'新会话'});
    RP_TRAVERSE.saveState(_sEmpty.id, {date:'', loc:'', favor:{}, items:[], progress:'', flags:{}});
    CHAT = {mode:'single'}; travBegin(_sEmpty);
  `);
  const stEmpty = ev("RP_TRAVERSE.getState(_sEmpty.id)");
  t("新 plotline 会话世界状态空时拷贝身份物品",
    stEmpty.items.length === 2 && stEmpty.items[0] === "短刀" && stEmpty.items[1] === "干粮半袋");

  ev(`
    var _sFull = RP_TRAVERSE.newSession({mode:'plotline', worldKind:'book', worldId:'r1', worldName:'《红楼梦》', identityId:'${idt.id}', anchorTitle:'已有物品'});
    RP_TRAVERSE.saveState(_sFull.id, {date:'', loc:'', favor:{}, items:['AI 给的旧物'], progress:'', flags:{}});
    travBegin(_sFull);
  `);
  const stFull = ev("RP_TRAVERSE.getState(_sFull.id)");
  t("世界状态已有物品时不覆盖", stFull.items.length === 1 && stFull.items[0] === "AI 给的旧物");

  const idtNo = ev("RP_TRAVERSE.saveIdentity({name:'孙守拙', items:[]})");
  ev(`
    var _sNo = RP_TRAVERSE.newSession({mode:'plotline', worldKind:'book', worldId:'r1', worldName:'《红楼梦》', identityId:'${idtNo.id}', anchorTitle:'无物品'});
    var _stNo = RP_TRAVERSE.getState(_sNo.id);
    travBegin(_sNo);
  `);
  const stNo = ev("RP_TRAVERSE.getState(_sNo.id)");
  t("身份无物品时不凭空刷资源", stNo.items.length === 0);
}

/* ---------- 8) 自传体包：默认魂穿主角，不走旅人 ---------- */
{
  ev(`window.__DATA__.runs.mem = {run_id:'mem', novel:'sxsy_laoma', characters:['妈妈','珂珂','爸爸','后娘'], mode:'memoir', pov:'first', protagonist:'珂珂', recommendedIdentityMode:'soul'}; window.__DATA__.index.push({run_id:'mem', novel:'sxsy_laoma'});`);
  ev("CHAT = {mode:'single'}; NAV = 'traverse';");
  ev("plotlineStart('mem','stage-mem','')");
  t("自传体包选身份页默认勾选主角珂珂", /plsoulchip on[^>]*data-pl-soul="珂珂"/.test(viewHTML()) || /data-pl-soul="珂珂"[^>]*class="[^"]*on/.test(viewHTML()));
  t("自传体包 window._plSoul 默认=珂珂", ev("window._plSoul") === "珂珂");
  t("自传体包按钮显示魂穿珂珂", ev("document.getElementById('plIdentityStart').textContent") === "开始原著线 · 魂穿珂珂");
  ev("plotlineIdentityStart()");
  const ms = ev("RP_TRAVERSE.recent().find(s => s.mode === 'soul' && s.charName === '珂珂' && s.worldId === 'mem')");
  t("不手选直接开始 -> 创建 soul 会话（玩家=珂珂）", !!ms);
}

console.log(`plotline_identity: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
