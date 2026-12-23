/* 普适人物一致性修复：事实包 / absent 硬边界 / 魂穿叙事 / 生成后守卫 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (name, ok, extra) => ok ? pass++ : (fail++, console.log("FAIL:", name, extra || ""));

/* 分层事实包 */
{
  const ctx = { console, localStorage: {getItem:()=>null, setItem:()=>{}, removeItem:()=>{}}, window:{} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/group.js", "utf8"), ctx);
  const G = vm.runInContext("RP_GROUP", ctx);
  const card = {name:"母亲", fields:{
    core_identity:"艺术生出身的母亲", story_role:"主要角色", core_traits:"开明温柔但边界摇摆",
    identity_anchor:"母亲身份", speech_style:"生活化、俏皮、会反问", signature_phrases:["我的宝贝"],
    appearance_feature:"右肩胛骨卡罗拉玫瑰", signature_items:["卡地亚耳钉"],
    habit_action:"递蜂蜜水", life_experience:"二十岁大三偷偷领证生子",
    typical_lines:["我的宝贝"], key_bonds:["夏文嘉：儿子"]
  }};
  const p = G.factPackage(card, "耳钉 纹身", {maxDetails:5});
  t("事实包核心常驻", p.includes("核心事实") && p.includes("艺术生出身的母亲") && p.includes("说话方式"), p);
  t("事实包按场景召回细节", p.includes("耳钉") || p.includes("卡地亚"), p);
  t("事实包不是42字截断", p.length > 100 && p.includes("二十岁大三"), p.length);
}

/* 剧情 absent：显式名单优先，演员名按名字输出 */
{
  const m = {}, store = {getItem:k=>m[k]||null,setItem:(k,v)=>{m[k]=String(v)},removeItem:k=>delete m[k],key:i=>Object.keys(m)[i]||null,get length(){return Object.keys(m).length}};
  const wc = {directorDefinitions:[{characters:[{id:"actor-夏文嘉",name:"夏文嘉"},{id:"actor-母亲",name:"母亲"},{id:"actor-父亲",name:"父亲"}], stages:[{id:"s0",title:"第一幕",nodeIds:["e0"],absentCharacterIds:["actor-父亲"]}], nodes:[{id:"e0",stageId:"s0",title:"母亲在客厅",intent:"母亲照料夏文嘉",actorIds:["actor-母亲","actor-夏文嘉"]}]}]};
  const ctx = {console, localStorage:store, window:{__WORLDCARD_r:wc}, getWorldcard:()=>wc};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js", "utf8"), ctx);
  const P = ctx.RP_PLOTRUN, st = P.start("r", "s0");
  t("absent名单含父亲", P.absenceNames("r","s0","e0").includes("父亲"), P.absenceNames("r","s0","e0"));
  t("当前演员不含父亲", P.actorsOf("r","e0").join("、") === "母亲、夏文嘉", P.actorsOf("r","e0"));
  const d = P.directorBlock(st);
  t("导演注入禁止登场", d.includes("本幕禁止登场") && d.includes("父亲") && d.includes("默认 absent"), d);
}

/* 生成后硬守卫：提及允许，开口/楼上/行动拦截 */
{
  const V = require("../" + WWW + "/rp/verify.js");
  const ctx = {absentNames:[{name:"父亲",aliases:["你爸"]}]};
  t("absent提及允许", V.hardCheck("母亲提到父亲的解酒药在电视柜。", ctx).length === 0);
  t("absent开口拦截", V.hardCheck("父亲：怎么跳闸了？", ctx).some(x=>x.type === "缺席登场"));
  t("absent楼上在场拦截", V.hardCheck("父亲还在楼上书房。", ctx).some(x=>x.type === "缺席登场"));
  const marker = V.hardCheck("夏文嘉低头看着小臂上的纹身。", {markerFacts:[{name:"夏文嘉",marker:"纹身",location:"右肩胛骨"}]});
  t("标志物位置矛盾拦截", marker.some(x=>x.type === "标志物矛盾" && x.severity === "severe"), marker);
}

/* 魂穿 prompt 边界 */
{
  const ctx = {console, localStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}}, window:{__DATA__:{runs:{r:{run_id:"r",novel:"测试书",worldbook:[]}},rp_cards:{r:[]}}}, RP:{findCard:()=>({name:"夏文嘉",fields:{core_identity:"青年"}})}, RP_GROUP:{factPackage:()=>""}};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/ooc.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/prompt.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/traverse.js", "utf8"), ctx);
  const T=vm.runInContext("RP_TRAVERSE", ctx), s=T.newSession({mode:"soul",worldKind:"book",worldId:"r",worldName:"《测试书》",charName:"夏文嘉"});
  const b=T.buildMessages(s,{history:[],memory:""},{maxContext:8192});
  const all=b.messages.map(x=>x.content).join("\n");
  t("魂穿叙事边界注入", all.includes("玩家就是夏文嘉") && all.includes("旁白只写环境"), all);
  t("魂穿同一角色(身份段)", all.includes("玩家扮演的是「夏文嘉」") && all.includes("不是旁观者或另一个来客"), all);
  t("魂穿禁第三方并存", all.includes("不得把夏文嘉写成与「你」并存的另一个角色") && all.includes("与「你」是同一个人"), all);
  t("魂穿卡片第三人称描述归玩家", all.includes("全都指玩家本人扮演的「夏文嘉」"), all);
  /* 2026-12-15 魂穿归属硬守卫(所有剧本通用): 旁白第三人称写角色名 → 命中重写 */
  t("双主角守卫: 旁白第三人称命中", !!T.soulSplitCheck("夏文嘉低头看着小臂上的纹身。你站在门边。", "夏文嘉"));
  t("双主角守卫: 引号内点名不误杀", T.soulSplitCheck("母亲道：「夏文嘉，我不是不让你飞。」", "夏文嘉") === null);
  t("双主角守卫: 选项卡不误杀", T.soulSplitCheck("母亲看着你。\n<small>请选择你的下一步行动\n1️⃣ 问夏文嘉</small>", "夏文嘉") === null);
  t("双主角守卫: 正常第二人称不命中", T.soulSplitCheck("母亲看着你，慢慢放下手里的橙子。", "夏文嘉") === null);
  t("双主角守卫: <ws> 块不误杀", T.soulSplitCheck("雨停了。\n<ws>{\"loc\":\"夏文嘉的房间\"}</ws>", "夏文嘉") === null);
  const _chatSrc = fs.readFileSync(WWW + "/rp/chat.js", "utf8");
  t("穿越发送接入 soul-split 重写", _chatSrc.includes("RP_TRAVERSE.soulSplitCheck") && _chatSrc.includes('_oocHit.id === "soul-split"'));
}

console.log("consistency-fix:", pass, "pass,", fail, "fail");
process.exit(fail ? 1 : 0);
