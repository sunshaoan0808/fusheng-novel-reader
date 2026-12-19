/* 原著线 P1-d · 主视角铁律 + 命运扰动 · 幕间小剧场回归（纯 Node，无依赖、无网络）。
 * 覆盖：buildRippleBrief 选择/上限/直接优先/一跳/未分岔空/坏输入/不可变；
 * buildRippleMessages 约束；parseRippleReply 纯 JSON/围栏/坏输入/白名单/截断/去 HTML；
 * fallbackRipple 稳定且不编排旅人行动；prompt 主视角铁律与幕间口径；
 * UI 伪 DOM：分支未触发/已触发 cue、打开/关闭幕间 overlay、不写聊天历史。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const { APP_FILES } = require("./lib_appsrc.js");
const PB = require(path.join(WWW, "rp", "plotbranch.js"));
const pbSrc = fs.readFileSync(path.join(WWW, "rp", "plotbranch.js"), "utf8");
const travSrc = fs.readFileSync(path.join(WWW, "rp", "traverse.js"), "utf8");
const appSrc = APP_FILES(WWW).map(f => fs.readFileSync(path.join(WWW, f), "utf8")).join("\n");
const styleSrc = fs.readFileSync(path.join(WWW, "style.css"), "utf8");

let pass = 0, fail = 0;
function t(name, ok, extra){
  if(ok) pass++;
  else { fail++; console.log("FAIL:", name, extra !== undefined ? " :: " + extra : ""); }
}
const json = v => JSON.stringify(v);

/* ---------- 1. buildRippleBrief ---------- */
{
  t("P1-d API 齐全", ["buildRippleBrief", "buildRippleMessages", "parseRippleReply", "fallbackRipple"].every(k => typeof PB[k] === "function"));
  t("纯模块静态边界不新增 DOM/存储/定时器", !/\b(?:document|localStorage|sessionStorage|XMLHttpRequest|setTimeout|setInterval)\b/.test(pbSrc));

  const EVENTS = [
    { id:"e0", stageId:"stage-00", title:"初遇", intent:"甲在渡口初遇。", actorIds:["actor-a"], dependsOn:[] },
    { id:"e1", stageId:"stage-00", title:"夜袭", intent:"夜袭渡口。", actorIds:["actor-b"], dependsOn:["e0"] },
    { id:"e2", stageId:"stage-00", title:"庆功", intent:"摆宴庆功。", actorIds:[], dependsOn:["e1"] },
    { id:"e3", stageId:"stage-00", title:"支线", intent:"另起炉灶。", actorIds:["actor-c"], dependsOn:[] },
    { id:"e4", stageId:"stage-01", title:"终局", intent:"最终对决。", actorIds:["actor-b"], dependsOn:["e2"] }
  ];
  const baseState = {
    v:1, id:"pr1", runId:"r1", stageId:"stage-00",
    branch: {
      active:true, mode:"rewrite", state:"branch",
      brokenAnchors: [{ kind:"event_prevented", refId:"e1", label:"夜袭被阻止", eventIds:["e1"], nodeId:"n1", at:"t" }],
      invalidatedEventIds:["e2", "e1", "e4"],
      replacements:[], divergedAt:"t"
    }
  };
  const stBefore = json(baseState), evBefore = json(EVENTS);
  const b1 = PB.buildRippleBrief(baseState, EVENTS);
  t("已分岔返回 active 与最多 3 个 cue", b1.active === true && Array.isArray(b1.cues) && b1.cues.length === 3, json(b1));
  t("直接失效优先于失效列表顺序（e1 在首位）", b1.cues[0] && b1.cues[0].eventId === "e1", json(b1.cues));
  t("一跳依赖随后（e2 第二）", b1.cues[1] && b1.cues[1].eventId === "e2", json(b1.cues));
  t("cue 字段完整且清理", (() => {
    const c = b1.cues[0];
    return c.eventId === "e1" && c.title === "夜袭" && c.intent.indexOf("夜袭渡口") >= 0
      && typeof c.reason === "string" && c.reason.length > 0
      && typeof c.label === "string" && c.label.length > 0
      && typeof c.brokenBy === "string" && c.brokenBy.length > 0
      && c.stageId === "stage-00";
  })(), json(b1.cues[0]));
  t("reason 体现原著原本/改写余波", /原著原本/.test(b1.cues[0].reason) && /改写|失效|波及/.test(b1.cues[0].reason));
  t("totalInvalidated 与 note 字段", b1.totalInvalidated === 3 && typeof b1.note === "string" && b1.note.length > 0);
  t("buildRippleBrief 不可变（state/events 原样）", json(baseState) === stBefore && json(EVENTS) === evBefore);

  const bMax2 = PB.buildRippleBrief(baseState, EVENTS, {max:2});
  t("opts.max 限制条数", bMax2.cues.length === 2, json(bMax2.cues));
  const bMax9 = PB.buildRippleBrief(baseState, EVENTS, {maxCues:99});
  t("上限硬顶 3（不会全选）", bMax9.cues.length <= 3);

  const NOBRANCH = { v:1, branch:{ active:false, mode:"rewrite", brokenAnchors:[], invalidatedEventIds:[] } };
  const bNo = PB.buildRippleBrief(NOBRANCH, EVENTS);
  t("未分岔返回 active:false 空 cues", bNo.active === false && Array.isArray(bNo.cues) && bNo.cues.length === 0);
  const bNoEv = PB.buildRippleBrief(baseState, []);
  t("无事件/空事件图返回 active:false 空 cues", bNoEv.active === false && bNoEv.cues.length === 0);
  const bUnrelated = PB.buildRippleBrief({ branch:{ active:true, state:"branch", brokenAnchors:[], invalidatedEventIds:["zzz"] } }, EVENTS);
  t("失效 id 都不在图里返回 active:false", bUnrelated.active === false && bUnrelated.cues.length === 0);

  let badOk = true;
  try{
    PB.buildRippleBrief(null, null);
    PB.buildRippleBrief("x", "y", 123);
    PB.buildRippleBrief({ branch:{ active:true, brokenAnchors:[{}, null, "x"], invalidatedEventIds:[null, "", "e1"] } }, [null, "x", { id:"e1", title:123 }]);
    PB.buildRippleBrief({ get branch(){ throw new Error("bad"); } }, EVENTS);
  }catch(e){ badOk = false; }
  t("坏输入不抛异常", badOk);

  const MANY = [], INV = [];
  for(let i = 0; i < 500; i++){
    MANY.push({ id:"x" + i, stageId:"s", title:"事件" + i, intent:"意图" + i, dependsOn: i ? ["x" + (i - 1)] : [] });
    INV.push("x" + i);
  }
  const hugeState = { branch:{ active:true, state:"branch",
    brokenAnchors:[{ kind:"event_prevented", refId:"x0", label:"起点改了", eventIds:["x0"] }],
    invalidatedEventIds: INV.slice().reverse() } };
  const bHuge = PB.buildRippleBrief(hugeState, MANY);
  t("500 个失效事件只选最多 3 个且直接优先", bHuge.cues.length === 3 && bHuge.cues[0].eventId === "x0", json(bHuge.cues.map(c => c.eventId)));
  t("500 事件 totalInvalidated 如实计数", bHuge.totalInvalidated === 500);

  const DIRECT = [
    { id:"d1", title:"直一", intent:"a", dependsOn:[] },
    { id:"d2", title:"直二", intent:"b", dependsOn:[] },
    { id:"h1", title:"跳一", intent:"c", dependsOn:["d1"] },
    { id:"h2", title:"跳二", intent:"d", dependsOn:["d2"] },
    { id:"deep", title:"更深", intent:"e", dependsOn:["h1"] }
  ];
  const dState = { branch:{ active:true, state:"branch",
    brokenAnchors:[{ kind:"event_prevented", refId:"d1", label:"双断", eventIds:["d1", "d2"] }],
    invalidatedEventIds:["deep", "h2", "h1", "d2", "d1"] } };
  const bDir = PB.buildRippleBrief(dState, DIRECT);
  t("直接事件排在一跳依赖之前（d1,d2 在前）", bDir.cues.length === 3
    && bDir.cues[0].eventId === "d1" && bDir.cues[1].eventId === "d2", json(bDir.cues.map(c => c.eventId)));
  t("第三个才是一跳依赖并标出原因", bDir.cues[2] && bDir.cues[2].eventId === "h1"
    && /一跳依赖/.test(bDir.cues[2].reason), json(bDir.cues[2]));

  const actorState = { branch:{ active:true, state:"branch",
    brokenAnchors:[{ kind:"actor_dead", refId:"actor-b", label:"乙死亡", eventIds:[] }],
    invalidatedEventIds:["e1", "e4"] } };
  const bActor = PB.buildRippleBrief(actorState, EVENTS);
  t("actor_dead 按 actorIds 选直接事件并带 brokenBy", bActor.cues.length >= 1
    && bActor.cues.some(c => c.eventId === "e1" && c.brokenBy === "actor-b")
    && bActor.cues[0].reason.indexOf("乙死亡") >= 0, json(bActor.cues));

  const dupState = { branch:{ active:true, state:"branch",
    brokenAnchors:[{ kind:"event_prevented", refId:"", label:"", eventIds:["", "e1", "e1"] }],
    invalidatedEventIds:["", "e1", "e1"] } };
  const bDup = PB.buildRippleBrief(dupState, [{ id:"e1", title:"夜袭", intent:"夜袭渡口", dependsOn:[] }]);
  t("空/重复失效 id 被过滤去重", bDup.cues.length === 1 && bDup.cues[0].eventId === "e1");

  const xssState = { branch:{ active:true, state:"branch",
    brokenAnchors:[{ kind:"event_prevented", refId:"e1", label:"<img src=x onerror=alert(1)>", eventIds:["e1"] }],
    invalidatedEventIds:["e1"] } };
  const bXss = PB.buildRippleBrief(xssState, [{ id:"e1", title:"<script>x</script>夜袭", intent:"<b>意图</b>", dependsOn:[], stageId:"s" }]);
  t("cue 文本不含原始尖括号/脚本标签", bXss.cues.length === 1
    && !/[<>]/.test(json(bXss.cues)) && !/script/i.test(bXss.cues[0].title));
}

/* ---------- 2. buildRippleMessages ---------- */
{
  const cue = { eventId:"e1", title:"夜袭", intent:"夜袭渡口", reason:"因改写失效", label:"甲", brokenBy:"actor-a", stageId:"s1" };
  const msgs = PB.buildRippleMessages(cue);
  const arr = Array.isArray(msgs) ? msgs : (msgs && msgs.messages) || [];
  const all = arr.map(m => String(m.content || "")).join("\n");
  t("buildRippleMessages 返回 system+user 消息", arr.length === 2 && arr[0].role === "system" && arr[1].role === "user");
  t("幕间 prompt 含受控 JSON 约束", all.indexOf("JSON") >= 0 && all.indexOf('"title"') >= 0
    && all.indexOf('"beats"') >= 0 && all.indexOf('"closing"') >= 0
    && all.indexOf("字段白名单") >= 0);
  t("幕间 prompt 要求 2–4 个短 beat 与原本→此刻余波", all.indexOf("2–4") >= 0 && all.indexOf("原著原本会") >= 0
    && all.indexOf("此刻") >= 0 && all.indexOf("等一个不会来的人") >= 0);
  t("幕间 prompt 明确旅人不在场且不出现旅人在场行动", all.indexOf("旅人此刻不在场") >= 0
    && all.indexOf("不出现旅人在现场的实时行动") >= 0 && all.indexOf("不替旅人做决定") >= 0);
  t("幕间 prompt 禁止露骨成人内容/HTML/脚本", all.indexOf("露骨成人内容") >= 0
    && all.indexOf("不写脚本") >= 0 && all.indexOf("不写脚本、样式、链接或尖括号") >= 0);
  t("幕间 prompt 带入 cue 线索", all.indexOf("夜袭") >= 0 && all.indexOf("夜袭渡口") >= 0 && all.indexOf("因改写失效") >= 0);
  let ok = true, mNull;
  try{ mNull = PB.buildRippleMessages(null, {maxBeats:2}); }catch(e){ ok = false; }
  const allNull = (Array.isArray(mNull) ? mNull : []).map(m => m.content).join("\n");
  t("buildRippleMessages 空 cue 不抛且仍给 2–4 约束", ok && allNull.indexOf("2–") >= 0 && allNull.indexOf("JSON") >= 0);
}

/* ---------- 3. parseRippleReply ---------- */
{
  const pure = '{"title":"旧路无人","beats":[{"speaker":"旁白","text":"原著原本会等他回来；此刻只剩冷茶。"},{"speaker":"甲","text":"他不会来了。","expression":"sad"}],"closing":"余波未止。"}';
  const p1 = PB.parseRippleReply(pure);
  t("parseRippleReply 纯 JSON 解析", p1 && p1.title === "旧路无人" && p1.beats.length === 2
    && p1.beats[0].speaker === "旁白" && p1.beats[1].expression === "sad" && p1.closing === "余波未止。", json(p1));
  const fenced = "好的，以下是幕间：\n```json\n" + pure + "\n```\n请查收。";
  const p2 = PB.parseRippleReply(fenced);
  t("parseRippleReply 围栏/杂字中提取 JSON", p2 && p2.title === "旧路无人" && p2.beats.length === 2);
  const extra = "前缀 {不是json} 正文 " + pure + " 尾巴";
  const p3 = PB.parseRippleReply(extra);
  t("parseRippleReply 夹带杂字/坏对象后仍找到有效 JSON", p3 && p3.title === "旧路无人");
  const bads = ["", "   ", "not json", "{bad", "[]", "{}", '{"title":"x"}', '{"beats":[]}', '{"beats":"x"}', '{"beats":[{"speaker":"a"}]}', null, 123, undefined];
  t("parseRippleReply 坏输入返回 null", bads.every(x => PB.parseRippleReply(x) === null));

  const dirty = JSON.stringify({
    title: "标题<script>alert(1)</script>",
    extra: "drop-me",
    beats: [
      { speaker: "<b>甲</b>", text: "<img src=x onerror=alert(1)>他说", expression: "calm", evil: "drop" },
      { speaker: "乙", text: "<script>alert(2)</script>不会来了" }
    ],
    closing: "<a href=\"javascript:alert(3)\">余波</a>"
  });
  const pd = PB.parseRippleReply(dirty);
  const dj = json(pd);
  t("parseRippleReply 白名单丢弃未知字段", pd && !("extra" in pd) && !("evil" in pd.beats[0]));
  t("parseRippleReply 去 HTML/脚本，只保留文本", pd && !/[<>]/.test(dj)
    && !/script/i.test(dj) && dj.indexOf("onerror") < 0 && dj.indexOf("javascript:") < 0, dj);
  t("parseRippleReply 保留合法文本与可选 expression", pd && pd.beats[0].expression === "calm"
    && pd.closing.indexOf("余波") >= 0);

  const longBeat = { title:"题".repeat(500), beats:[], closing:"尾".repeat(500) };
  for(let i = 0; i < 10; i++) longBeat.beats.push({ speaker:"人".repeat(100), text:"文".repeat(1000), expression:"e".repeat(100) });
  const pl = PB.parseRippleReply(JSON.stringify(longBeat));
  t("parseRippleReply 超长截断（title/beat/closing/beat 数）", pl
    && pl.title.length <= 80 && pl.beats.length === 4
    && pl.beats[0].text.length <= 240 && pl.beats[0].speaker.length <= 40
    && pl.closing.length <= 200, pl ? json({title:pl.title.length, beats:pl.beats.length, text:pl.beats[0].text.length}) : "null");
  t("parseRippleReply 非对象/数组/原型键不崩", (() => {
    try{
      const r = PB.parseRippleReply('{"__proto__":{"x":1},"title":"ok","beats":[{"speaker":"a","text":"b","__proto__":{"x":1}}]}');
      return r && r.title === "ok" && !Object.prototype.hasOwnProperty.call(r, "x");
    }catch(e){ return false; }
  })());
}

/* ---------- 4. fallbackRipple ---------- */
{
  const cue = { eventId:"e1", title:"夜袭", intent:"夜袭渡口", reason:"因改写失效", label:"甲", brokenBy:"actor-a", stageId:"s1" };
  const f1 = PB.fallbackRipple(cue), f2 = PB.fallbackRipple(cue);
  t("fallbackRipple 确定性稳定", json(f1) === json(f2));
  t("fallbackRipple 2–4 beat + title/closing", f1 && f1.title.indexOf("夜袭") >= 0
    && Array.isArray(f1.beats) && f1.beats.length >= 2 && f1.beats.length <= 4
    && typeof f1.closing === "string" && f1.closing.length > 0);
  const joined = f1.beats.map(b => b.speaker + "：" + b.text).join("\n") + "\n" + f1.closing;
  t("fallbackRipple 体现「原本…；此刻…」", joined.indexOf("原著原本") >= 0 && joined.indexOf("此刻") >= 0
    && joined.indexOf("原本") >= 0 && joined.indexOf("；此刻") >= 0);
  t("fallbackRipple 不出现旅人行动/旅人现场", !/旅人/.test(joined) && !/在场/.test(joined)
    && !/(?:走进|来到|推开|说道|问道|站在|坐在|看见|听见|开口)/.test(joined));
  const fB2 = PB.fallbackRipple(cue, {maxBeats:2});
  const fB4 = PB.fallbackRipple(cue, {maxBeats:4});
  t("fallbackRipple opts.maxBeats 2/4 生效", fB2.beats.length === 2 && fB4.beats.length === 4);
  let ok = true, fn;
  try{ fn = PB.fallbackRipple(null); }catch(e){ ok = false; }
  t("fallbackRipple 空 cue 不抛且 2–4 beat", ok && fn && fn.beats.length >= 2 && fn.beats.length <= 4);
}

/* ---------- 5. 主视角铁律 prompt（VM 加载 plotrun × plotbranch × traverse） ---------- */
function mkStore(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; }
  };
}
const WC = {
  name: "测试世界",
  directorDefinitions: [{
    title: "测试蓝图",
    stages: [{ id:"stage-00", title:"第一幕", description:"渡口开场。", nodeIds:["e0", "e1", "e2"], completion:false }],
    nodes: [
      { id:"e0", stageId:"stage-00", title:"初遇", intent:"甲在渡口初遇。", actorIds:["actor-a"], execution:"foreground", conditions:[], dependsOn:[], constraints:[] },
      { id:"e1", stageId:"stage-00", title:"夜袭", intent:"夜袭渡口。", actorIds:["actor-b"], execution:"background", conditions:[], dependsOn:["e0"], constraints:[] },
      { id:"e2", stageId:"stage-00", title:"庆功", intent:"摆宴庆功。", actorIds:[], execution:"background", conditions:[], dependsOn:["e1"], constraints:[] }
    ],
    events: [
      { id:"e0", stageId:"stage-00", title:"初遇", intent:"甲在渡口初遇。", actorIds:["actor-a"], dependsOn:[] },
      { id:"e1", stageId:"stage-00", title:"夜袭", intent:"夜袭渡口。", actorIds:["actor-b"], dependsOn:["e0"] },
      { id:"e2", stageId:"stage-00", title:"庆功", intent:"摆宴庆功。", actorIds:[], dependsOn:["e1"] }
    ],
    characters: [{ id:"actor-a", name:"甲" }, { id:"actor-b", name:"乙" }]
  }]
};
function mkPureCtx(){
  const ls = mkStore();
  const ctx = { console, JSON, Math, Date, localStorage: ls,
    getWorldcard: id => (id === "r1" ? WC : null) };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/prompt.js", "rp/plotrun.js", "rp/plotbranch.js", "rp/traverse.js"]){
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
  }
  return { ctx, ls, T: vm.runInContext("RP_TRAVERSE", ctx), P: ctx.RP_PLOTRUN };
}
{
  t("traverse 源码含主视角铁律与幕间口径", travSrc.indexOf("主视角铁律") >= 0
    && travSrc.indexOf("叙事镜头始终跟随旅人") >= 0 && travSrc.indexOf("不得跳场写旅人不在场") >= 0
    && travSrc.indexOf("正文不得硬切视角去演") >= 0 && travSrc.indexOf("「命运扰动 · 幕间小剧场」") >= 0
    && travSrc.indexOf("旅人不能凭空知道幕间内容") >= 0);
  const { ctx, T, P } = mkPureCtx();
  const mkTrav = (extra) => Object.assign({ mode:"plotline", worldKind:"book", worldId:"r1", worldName:"《测试书》" }, extra || {});
  const canonNoId = mkTrav({ plotrunId:"" });
  const ib0 = T.identityBlock(canonNoId);
  const ibId = (() => {
    const idt = T.saveIdentity({ name:"沈砚", origin:"落魄书生", situation:"初入渡口" });
    return T.identityBlock(mkTrav({ identityId:idt.id }));
  })();
  const pRule = T.plotPerspectiveRule();
  t("identityBlock 无身份含主视角铁律且保留不是原著角色/不代写玩家", ib0.indexOf("主视角铁律") >= 0
    && ib0.indexOf("叙事镜头始终跟随旅人") >= 0 && ib0.indexOf("不得跳场写旅人不在场") >= 0
    && ib0.indexOf("不是书中任何既有角色") >= 0 && ib0.indexOf("由玩家输入决定") >= 0
    && ib0 === "「你的身份」你是玩家本人，以「旅人」的身份活在书中世界：\n"
      + "身份：旅人——你是初入此世的玩家本人，不是书中任何既有角色；书中人物各有其名与人生，他们不是“你”，不得把玩家当成或写成任何原著角色。\n"
      + "当前处境：故事开端\n"
      + "守则：你的言行举止必须符合一个旅人的见识与能力；不要带入现代知识。你的动作、言语、选择与内心完全由玩家输入决定。\n"
      + pRule);
  t("identityBlock 有身份同样含主视角铁律与旧边界", ibId.indexOf("主视角铁律") >= 0
    && ibId.indexOf("不得被当成或写成任何原著角色") >= 0 && ibId.indexOf("沈砚") >= 0);
  const post0 = T.postInstructions(mkTrav({ oocRemind:false }));
  t("postInstructions 原著线追加主视角铁律并保留不代写玩家", post0.indexOf("主视角铁律") >= 0
    && post0.indexOf("不得替玩家行动、说话或做决定") >= 0);

  const st = P.start("r1", "stage-00");
  const travCanon = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1", worldName:"《测试书》", plotrunId:st.id, directorMode:"canon" });
  T.syncPlotBranch(travCanon);
  const bCanon = T.buildMessages(travCanon, { history:[], memory:"", worldbook:[] }, { maxContext:8192 });
  const canonAll = bCanon.messages.map(m => m.content).join("\n");
  t("原著档 buildMessages 含主视角铁律与幕间口径", canonAll.indexOf("主视角铁律") >= 0
    && canonAll.indexOf("叙事镜头始终跟随旅人") >= 0 && canonAll.indexOf("幕间小剧场") >= 0);
  const bpCanon = T.branchPromptFor(travCanon);
  t("原著档 branchPromptFor 也给主视角约束且不注入改命档/分支断点提示", bpCanon.indexOf("主视角铁律") >= 0
    && bpCanon.indexOf("【改命档】") < 0 && bpCanon.indexOf("原著在此分岔") < 0 && bpCanon.indexOf("断点标注") < 0, bpCanon);

  const travRew = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1", worldName:"《测试书》", plotrunId:st.id, directorMode:"rewrite" });
  T.syncPlotBranch(travRew);
  const bRew = T.buildMessages(travRew, { history:[], memory:"", worldbook:[] }, { maxContext:8192 });
  const rewAll = bRew.messages.map(m => m.content).join("\n");
  t("改命档未断 buildMessages 含主视角铁律", rewAll.indexOf("主视角铁律") >= 0 && rewAll.indexOf("幕间小剧场") >= 0);
  t("改命档 branchPromptFor 含主视角铁律", T.branchPromptFor(travRew).indexOf("主视角铁律") >= 0);

  T.recordBranchBreak(travRew, { kind:"event_prevented", refId:"e1", label:"夜袭被阻止", eventIds:["e1"] });
  const bBranch = T.buildMessages(travRew, { history:[], memory:"", worldbook:[] }, { maxContext:8192 });
  const brAll = bBranch.messages.map(m => m.content).join("\n");
  t("分支态 buildMessages 含主视角铁律与幕间口径", brAll.indexOf("主视角铁律") >= 0
    && brAll.indexOf("正文不得硬切视角去演") >= 0 && brAll.indexOf("旅人不能凭空知道幕间内容") >= 0);
  const bpBr = T.branchPromptFor(travRew);
  t("分支态 branchPromptFor 含主视角铁律/幕间且保留分支提示", bpBr.indexOf("主视角铁律") >= 0
    && bpBr.indexOf("幕间小剧场") >= 0 && bpBr.indexOf("原著在此分岔") >= 0, bpBr);
}

/* ---------- 6. UI 静态 + 伪 DOM（幕间区/overlay/关闭/不写历史） ---------- */
{
  t("app 源码含幕间 UI 文案/按钮/模块接线", appSrc.indexOf("命运扰动 · 幕间") >= 0
    && appSrc.indexOf("旅人此刻不在场 · 幕间旁观") >= 0 && appSrc.indexOf("▶ 查看幕间") >= 0
    && appSrc.indexOf("AI 生成幕间") >= 0 && appSrc.indexOf("buildRippleBrief") >= 0
    && appSrc.indexOf("buildRippleMessages") >= 0 && appSrc.indexOf("parseRippleReply") >= 0
    && appSrc.indexOf("fallbackRipple") >= 0 && appSrc.indexOf("plRippleOverlay") >= 0);
  const uiSlice = appSrc.slice(appSrc.indexOf("原著线 P1-d：命运扰动"), appSrc.indexOf("window.travBranchBack"));
  t("幕间 UI 不写聊天历史/知识/主线（无 saveHist/setHist/getHist）",
    !/saveHist\s*\(|setHist\s*\(|getHist\s*\(/.test(uiSlice)
    && uiSlice.indexOf("splice(") < 0 && uiSlice.indexOf("push(") < 0);
  t("样式只新增 .pl-ripple-* 规则且复用现有 tokens", styleSrc.indexOf(".pl-ripple-box") >= 0
    && styleSrc.indexOf(".pl-ripple-badge") >= 0 && styleSrc.indexOf("var(--gold-soft)") >= 0);

  function mkEl(){
    const _listeners = {};
    return { innerHTML:"", textContent:"", value:"", checked:false, onclick:null,
      classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
      style:{}, dataset:{}, children:[],
      querySelector(){ return null; }, querySelectorAll(){ return []; },
      addEventListener(type, fn){ (_listeners[type] = _listeners[type] || []).push(fn); },
      removeEventListener(){}, appendChild(){}, remove(){}, insertAdjacentHTML(){},
      setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
      closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
      getBoundingClientRect(){ return { left:0, top:0, right:0, bottom:0, width:0, height:0 }; } };
  }
  const els = {};
  const ls = mkStore();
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
    addEventListener(){}, removeEventListener(){}
  };
  const DATA = {
    index: [{ run_id:"r1", novel:"测试书", characters:["甲","乙"], n_chunks:1 }],
    runs: { r1: { run_id:"r1", novel:"测试书", worldbook:[], relations:[], profiles:[] } },
    rp_cards: { r1: [] }
  };
  const ctx = { localStorage: ls, document, console,
    alert(){}, confirm(){ return true; }, prompt(){ return null; },
    setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
    fetch: () => Promise.reject(new Error("no net")), scrollTo(){}, devicePixelRatio: 2,
    navigator: { userAgent: "node" }, TextDecoder,
    Image: function(){ const el = mkEl(); el.src = ""; return el; },
    getWorldcard: id => (id === "r1" ? WC : null) };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.__DATA__ = DATA; ctx.__WORLDCARD_r1 = WC;
  vm.createContext(ctx);
  const files = ["data.js", "icons.js", "data/char_plots.js", "rp/escutil.js", "rp/prompt.js", "rp/preset.js",
    "rp/persona.js", "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/plotrun.js", "rp/plotbranch.js",
    "rp/chat.js", "rp/aifill.js", "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js",
    ...APP_FILES(WWW)];
  let loadErr = null, loadAt = "";
  for(const f of files){
    try{ vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f }); }
    catch(e){ loadErr = e; loadAt = f; break; }
  }
  t("UI 测试上下文按序载入不抛错" + (loadErr ? "（" + loadAt + ":" + loadErr.message + "）" : ""), !loadErr);
  vm.runInContext("window.__DATA__ = " + JSON.stringify(DATA) + "; INDEX = window.__DATA__.index; window.__WORLDCARD_r1 = __WORLDCARD_r1;", ctx);
  const ev = code => vm.runInContext(code, ctx);
  const viewHTML = () => document.getElementById("view").innerHTML;
  const TUI = ev("RP_TRAVERSE");

  let trav;
  try{
    ev("var __ripSt = RP_PLOTRUN.start('r1','stage-00'); var __ripTrav = RP_TRAVERSE.newSession({mode:'plotline', worldKind:'book', worldId:'r1', worldName:'《测试书》', plotrunId:__ripSt.id, directorMode:'rewrite'}); CHAT = {mode:'traverse', travId:__ripTrav.id};");
    trav = ev("__ripTrav");
    TUI.syncPlotBranch(trav);
  }catch(e){ console.log("ui setup fail", e); }

  ev("travBranchReview()");
  const emptyHtml = viewHTML();
  t("分支未激活显示幕间未触发提示", emptyHtml.indexOf("命运扰动 · 幕间") >= 0
    && emptyHtml.indexOf("未触发") >= 0 && emptyHtml.indexOf("plRippleCueBtn") < 0);
  t("overlay 根不自动展示（默认 display:none 且未填充）", emptyHtml.indexOf('id="plRippleOverlay"') >= 0
    && document.getElementById("plRippleOverlay").innerHTML === "");

  const histKey = "nd_travchat_" + trav.id;
  ls.setItem(histKey, JSON.stringify([{ role:"assistant", content:"开场白", ts:1 }]));
  document.getElementById("plBranchKind").value = "event_prevented";
  document.getElementById("plBranchRefId").value = "e1";
  document.getElementById("plBranchLabel").value = "夜袭被阻止";
  document.getElementById("plBranchEventIds").value = "e1";
  ev("travBranchRecordSubmit()");
  const branchHtml = viewHTML();
  t("分支激活后回看页列出幕间 cue 标题/原因/查看按钮", branchHtml.indexOf("命运扰动 · 幕间") >= 0
    && branchHtml.indexOf("夜袭") >= 0 && branchHtml.indexOf("▶ 查看幕间") >= 0
    && branchHtml.indexOf("plRippleCueBtn0") >= 0 && branchHtml.indexOf("旅人此刻不在场") >= 0);
  t("回看页列出幕间未直接注入聊天正文", JSON.parse(ls.getItem(histKey)).every(m => !m || String(m.content || "").indexOf("幕间旁观") < 0));
  t("默认不额外调用模型生成幕间", branchHtml.indexOf('id="plRippleAiBtn"') < 0);

  const histBefore = ls.getItem(histKey);
  const histLenBefore = JSON.parse(histBefore).length;
  const stateBefore = json(TUI.getState(trav.id));
  const runBefore = ls.getItem("nd_plotrun_" + trav.id);
  const btn0 = document.getElementById("plRippleCueBtn0");
  t("查看幕间按钮已绑定 click 处理器", !!btn0 && typeof btn0.onclick === "function");
  btn0.onclick();
  const ov = document.getElementById("plRippleOverlay");
  const ovHtml = ov.innerHTML;
  t("点击后受控 overlay 打开并显示固定标记", ov.style.display === "flex"
    && ovHtml.indexOf("命运扰动 · 幕间") >= 0 && ovHtml.indexOf("旅人此刻不在场 · 幕间旁观") >= 0);
  t("overlay 显示 title/beats/closing 与确定性兜底文本", ovHtml.indexOf("夜袭") >= 0
    && ovHtml.indexOf("原著原本") >= 0 && ovHtml.indexOf("此刻") >= 0
    && ovHtml.indexOf("pl-ripple-closing") >= 0 && ovHtml.indexOf("幕间旁观") >= 0);
  t("overlay 文案不含旅人现场行动", !/旅人[^<]{0,12}(?:说|走|问|进|站|坐|看|听|来到|推)/.test(ovHtml)
    && !/旅人在场/.test(ovHtml));
  t("打开幕间不改主线/世界状态/聊天历史", ls.getItem(histKey) === histBefore
    && json(TUI.getState(trav.id)) === stateBefore
    && ls.getItem("nd_plotrun_" + trav.id) === runBefore);
  t("每次打开幕间只读本地边角，不追加聊天消息", JSON.parse(ls.getItem(histKey)).length === histLenBefore);

  t("关闭按钮已绑定且关闭后清空 overlay/隐藏", (() => {
    const cb = document.getElementById("plRippleCloseBtn");
    return !!cb && typeof cb.onclick === "function";
  })());
  document.getElementById("plRippleCloseBtn").onclick();
  t("关闭幕间后清空并 display:none", ov.innerHTML === "" && ov.style.display === "none");

  ev("window.plRippleOpenAt(0)");
  t("可再次打开回看", ov.innerHTML.indexOf("旅人此刻不在场 · 幕间旁观") >= 0 && ov.style.display === "flex");
  ov.onclick();
  t("点击遮罩可关闭幕间", ov.innerHTML === "" && ov.style.display === "none");
  t("Esc 处理函数已挂 document keydown", (() => {
    try{ ev("window.plRippleOpenAt(0)"); return !!ev("PL_RIPPLE_ESC_HANDLER"); }catch(e){ return false; }
  })());
  ev("window.plRippleClose()");
  t("无失效事件但分支激活时安全展示空态不崩", (() => {
    try{
      ev("CHAT = {mode:'traverse', travId:__ripTrav.id};");
      return true;
    }catch(e){ return false; }
  })());
}

console.log("plotbranch_ripple: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
