/* 跨书串门：真实注册表/取卡/世界书链，UI 另由 Playwright 点通。 */
const fs = require('fs'), vm = require('vm'), assert = require('assert');
let pass = 0;
function t(name, fn){ fn(); pass++; console.log('ok:', name); }
const store = {};
const packages = {p1:{id:'p1',novel:'水浒传',characters:[{name:'林冲'}]},p2:{id:'p2',novel:'另一水浒',characters:[]}};
let source = {_distill:{core_identity:'枪棒教头',core_traits:'隐忍重义',height:'很高'},description:'有证据的身份',personality:'克制'};
const ctx = {console,localStorage:{getItem:k=>store[k] || null,setItem:(k,v)=>{store[k]=String(v);}},
  DISTILL_PACKAGE:{getPackage:id=>packages[id],getCharacterCard:(id,n)=>id==='p1'&&n==='林冲'?source:null,getData:()=>({})},
  __DATA__:{runs:{target:{novel:'红楼梦',worldbook:[]}},rp_cards:{target:[{name:'林冲',fields:{core_identity:'目标同名主角'}}]}},
  setTimeout,clearTimeout, setInterval:()=>0,clearInterval:()=>{},fetch:()=>Promise.reject(new Error('no net'))};
ctx.window=ctx;ctx.globalThis=ctx; vm.createContext(ctx);
for(const f of ['scope','lorebook','prompt','classics','chat']) vm.runInContext(fs.readFileSync('www/rp/'+f+'.js','utf8'),ctx);
const C=ctx.ND_CLASSICS, RP=vm.runInContext('RP',ctx);
t('未收录不建群',()=>assert.throws(()=>C.bindVisitor('p1','林冲','target',['林冲'])));
C.toggle('p1','林冲','水浒传');
t('1–2主角限制',()=>{for(const hosts of [[],['甲','乙','丙'],['甲','甲']])assert.throws(()=>C.bindVisitor('p1','林冲','target',hosts));});
t('不能串门到原包',()=>assert.throws(()=>C.bindVisitor('p1','林冲','distill_p1',['林冲'])));
const visit=C.bindVisitor('p1','林冲','target',['林冲']);
t('以目标run绑定，访客与同名主角分离',()=>{assert.equal(visit.worldRunId,'target');assert.equal(visit.members.length,2);assert.notEqual(visit.member,'林冲');assert(visit.member.includes('水浒传'));});
t('来源记录持久化',()=>{assert.equal(JSON.parse(store.nd_crossbook_v1).target[visit.member].pkgId,'p1');assert.equal(C.visitorFor('target',visit.member).worldRunId,'target');});
const card=RP.findCard('target',visit.member);
t('访客按origin包蒸馏分支取卡',()=>{assert.equal(card.originPkgId,'p1');assert.equal(card.fields.core_identity,'枪棒教头');assert.equal(card.worldRunId,'target');});
t('同名主角仍取目标卡',()=>assert.equal(RP.findCard('target','林冲').fields.core_identity,'目标同名主角'));
t('人格保留，场景/世界/系统提示不穿门',()=>{assert.equal(card.fields.core_traits,'隐忍重义');assert(!card.fields.height);assert.equal(card.scenario,'');assert.equal(card.worldbook.length,0);assert(!card.systemPrompt);});
t('别名撞主角自动消歧',()=>assert.notEqual(C.bindVisitor('p1','林冲','target',[visit.member]).member,visit.member));
t('字段缺失优雅薄卡回落，不拿目标同名卡',()=>{source={fields:{speech_style:'短句'}};let c=RP.findCard('target',visit.member);assert.equal(c.fields.speech_style,'短句');source=null;c=RP.findCard('target',visit.member);assert(c.visitor&&c.thin);assert.equal(Object.keys(c.fields).length,0);});
source={_distill:{core_identity:'教头'}};
const wb=vm.runInContext('promptWorldbook',ctx);
store.nd_lore_target=JSON.stringify([{title:'用户目标条目',content:'目标补充',constant:true}]);
store.nd_lore_distill_p1=JSON.stringify([{title:'原书用户条目',content:'原书污染',constant:true}]);
t('目标世界书+目标用户lore，排除访客世界书与原包lore',()=>{const result=wb({worldbook:[{title:'目标规则',content:'目标世界'}]},'target',{visitor:true,worldbook:[{title:'原书污染',content:'错世界'}]},visit.member);const s=JSON.stringify(result);assert(s.includes('目标世界')&&s.includes('目标补充'));assert(!s.includes('原书污染')&&!s.includes('错世界'));});
t('普通主角卡世界书不被误删',()=>assert(JSON.stringify(wb({worldbook:[]},'target',{worldbook:[{title:'目标卡规则',content:'主角世界'}]},'林冲')).includes('主角世界')));
t('持久记录键不原型污染',()=>{C.bindVisitor('p1','林冲','__proto__',['主角']);assert(Object.prototype.hasOwnProperty.call(JSON.parse(store.nd_crossbook_v1),'__proto__'));assert(!({}).worldRunId);});
t('存储失败不返回已建群',()=>{const save=ctx.localStorage.setItem;ctx.localStorage.setItem=()=>{throw new Error('quota');};assert.throws(()=>C.bindVisitor('p1','林冲','other',['主角']));ctx.localStorage.setItem=save;});
t('界面入口及委托链均接上',()=>{const ui=fs.readFileSync('www/rp/distill_ui.js','utf8');for(const act of ['crossBook','crossTarget','crossStart'])assert(ui.includes('case "'+act+'"'));assert(ui.includes('送TA串门'));});
console.log(`cross_book: ${pass} pass, 0 fail`);
