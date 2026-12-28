const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// 群聊 v2: planSpeakers / findMentioned / nextInList / talkativeness / order
const src = fs.readFileSync(WWW+"/rp/group.js", "utf8");
const ctx = {console};
vm.createContext(ctx);
vm.runInContext(src, ctx);
const G = vm.runInContext("RP_GROUP", ctx);

let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };

const MS = ["贾宝玉", "林黛玉", "薛宝钗", "王熙凤"];

// 点名
t("点名全名", G.findMentioned("宝钗你怎么看", MS).join() === "薛宝钗");
t("点名去姓简称", G.findMentioned("黛玉来了", MS).join() === "林黛玉");
t("无点名", G.findMentioned("今天天气不错", MS).length === 0);
t("点名多人", G.findMentioned("宝玉黛玉都来", MS).join() === "贾宝玉,林黛玉");
// 简称重名冲突时不点
t("简称冲突不误点",
  G.findMentioned("熙凤来了", ["王熙凤", "李熙凤"]).length === 0);

// planSpeakers: 被点名者优先（其余 talk=0 不激活）
let sp = G.planSpeakers("宝钗你怎么看", MS, {"贾宝玉":0,"林黛玉":0,"薛宝钗":0,"王熙凤":0}, null);
t("点名优先且唯一", sp.join() === "薛宝钗");

// talkativeness 100 全激活，上限 3
sp = G.planSpeakers("大家好", MS, {"贾宝玉":100,"林黛玉":100,"薛宝钗":100,"王熙凤":100}, null);
t("全员激活上限3", sp.length === 3);
t("激活按成员顺序", sp.join() === "贾宝玉,林黛玉,薛宝钗");

// talkativeness 0 无人激活 → 随机兜底恰好 1 人
sp = G.planSpeakers("大家好", MS, {"贾宝玉":0,"林黛玉":0,"薛宝钗":0,"王熙凤":0}, "贾宝玉");
t("兜底恰好1人", sp.length === 1);
t("兜底不连庄", sp[0] !== "贾宝玉");

// 点名 + talk 激活混合：点名排第一
sp = G.planSpeakers("@王熙凤", MS, {"贾宝玉":100,"林黛玉":0,"薛宝钗":0,"王熙凤":0}, null);
t("点名排第一", sp[0] === "王熙凤" && sp.includes("贾宝玉"));

// 兼容接口
t("pickSpeaker 单人", G.pickSpeaker("宝钗你怎么看", MS, null, null) === "薛宝钗");

// 轮流
t("nextInList 轮转", G.nextInList(MS, "林黛玉") === "薛宝钗");
t("nextInList 回绕", G.nextInList(MS, "王熙凤") === "贾宝玉");
t("nextInList 无上轮", G.nextInList(MS, null) === "贾宝玉");

// 默认值（node 无 localStorage）
t("getTalk 默认50", G.getTalk("r1", "贾宝玉") === 50);
t("getOrder 默认natural", G.getOrder("r1", "k") === "natural");
t("MAX_SPEAKERS 为3", G.MAX_SPEAKERS === 3);

console.log(`\ngroup v2: ${pass} pass, ${fail} fail`);

// app_group.js: setTalkVal must be callable without an implicit browser `event`.
const appGroupSrc = fs.readFileSync(WWW+"/js/app_group.js", "utf8");
const appCtx = {console, window: {}, CHAT: {}, RP_GROUP: {
  setTalk: (runId, name, value)=> { appCtx._setTalk = [runId, name, value]; }
}};
vm.createContext(appCtx);
vm.runInContext(appGroupSrc, appCtx);
let noEventOk = true;
try { appCtx.window.setTalkVal("贾宝玉", "55"); } catch (e) { noEventOk = false; }
t("setTalkVal 无 event 不崩溃", noEventOk && appCtx._setTalk && appCtx._setTalk[2] === "55");

console.log(`app_group safety: ${noEventOk ? 1 : 0} pass, ${noEventOk ? 0 : 1} fail`);

// A greeting resolves after navigation; it must not write into the old chat.
const greetingStart = appGroupSrc.indexOf("RP.greeting(CHAT.runId, sp, cfg");
const greetingEnd = appGroupSrc.indexOf("});\n}\nwindow.forceSpeaker", greetingStart);
const greetingBody = appGroupSrc.slice(greetingStart, greetingEnd < 0 ? appGroupSrc.length : greetingEnd);
const guardAt = greetingBody.indexOf("if(__navGone()) return;");
const writeAt = greetingBody.indexOf("saveHist(k,");
t("greeting 写入前检查导航", greetingStart >= 0 && guardAt >= 0 && writeAt >= 0 && guardAt < writeAt);

const safetyFail = !noEventOk || !(greetingStart >= 0 && guardAt >= 0 && writeAt >= 0 && guardAt < writeAt);
{
  const core = fs.readFileSync('www/js/app_chat_core.js','utf8');
  const db = {}, c = {localStorage:{getItem:k=>db[k]??null,setItem:(k,v)=>db[k]=v}, console};
  vm.createContext(c);
  vm.runInContext(core.slice(core.indexOf('const groupKey ='),core.indexOf('const chatHistKey =')) + '\nthis.key=groupKey;',c);
  vm.runInContext(core.match(/const getHist = [\s\S]*?\n};/)[0]+'\nthis.hist=getHist;',c);
  vm.runInContext(fs.readFileSync('www/rp/group_host.js','utf8')+'\nthis.host=RP_GROUP_HOST;',c);
  const x=['A_','B'], y=['A','_B'], a=c.key('r',x), b=c.key('r',y);
  t('边界下划线隔离且换序稳定',a!==b && a===c.key('r',x.slice().reverse()));
  db.nd_group_r_A___B='[{"mid":"old"}]';
  t('歧义不分发',!c.hist(a).length && !c.hist(b).length && !!db.nd_group_r_A___B);
  for(const [k,m,id] of [[a,x,'one'],[b,y,'two']]){
    db[k]=JSON.stringify([{mid:id}]); c.host.acceptInput(k,'r',m,{eventId:id});
  }
  for(const [k,m,id] of [[a,x,'one'],[b,y,'two']]){
    const events=c.host.ensure(k,'r',m).guard.events;
    t('重开隔离 '+id,c.hist(k)[0].mid===id && events.length===1 && events[0].id===id);
  }
  t('拒绝身份不符',c.host.ensure(a,'r',y).ok===false);
  const old='nd_group_r_A_B', names=['A','B'], fresh=c.key('r',names);
  db[old]='[{"mid":"legacy"}]';
  c.host.acceptInput(old,'r',names,{eventId:'legacy'});
  t('旧历史与主持迁移',fresh!==old && c.hist(fresh)[0]?.mid==='legacy' && db[fresh]===db[old] && c.host.ensure(fresh,'r',names).guard.events[0]?.id==='legacy');
}
process.exit(fail || safetyFail ? 1 : 0);
