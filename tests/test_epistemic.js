/* 无网络认知图测试：状态、真实 prompt 组装、调度与传闻探针。 */
const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const WWW=path.resolve(__dirname,'../www');
function context(){
 const store=new Map(),c={console,setTimeout,clearTimeout,AbortController,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v))}};
 c.window=c;c.globalThis=c;c.CHAT={mode:'single',name:'林远'};c.getSceneText=()=> '客栈';c.getChapterIdx=()=>1;
 c.__DATA__={runs:{r1:{novel:'测试书',worldbook:[]}},rp_cards:{r1:[]}};vm.createContext(c);
 /* PF-6 步骤1：epistemic.js 已并入 rp/emotion.js（同一分段），加载路径随之改，断言不变。 */
 for(const f of ['emotion','prompt','preset','traverse']) vm.runInContext(fs.readFileSync(`${WWW}/rp/${f}.js`,'utf8'),c);
 vm.runInContext('globalThis.RP_PROMPT=RP_PROMPT;globalThis.RP_TRAVERSE=RP_TRAVERSE',c);return c;
}
const plain=v=>JSON.parse(JSON.stringify(v));
const entry=(tag,fact='事实',extra={})=>({tag,subject:'林远',fact,source:'亲历',turn:1,retired:false,...extra});
const hist=n=>Array.from({length:n*2},(_,i)=>({role:i%2?'assistant':'user',content:'对话'+i}));
const result=(entries=[],retire=[])=>JSON.stringify({entries,retire});
let pass=0,fail=0;async function test(name,fn){try{await fn();pass++;console.log('PASS '+name);}catch(e){fail++;console.error('FAIL '+name,e.stack);}}
async function main(){
 await test('五标签持久化/target/独立chatKey',()=>{const E=context().RP_EPISTEMIC;
 assert.deepStrictEqual(plain(E.TAGS),['knows','suspects','believes','unaware','concealing']);
 E.save('a',{entries:E.TAGS.map(t=>entry(t,t,{target:'赵明'}))});assert.equal(E.load('a').entries.length,5);assert.equal(E.load('b').entries.length,0);
 assert.equal(E.load('a').entries.find(e=>e.tag==='concealing').target,'赵明');assert.equal(E.clean([entry('concealing')]).length,0);
 });
 await test('retire旧id保留退役标记，不注入/新条目合并',()=>{const E=context().RP_EPISTEMIC;
 const old=E.clean([entry('suspects','背叛',{id:'old'})]);E.save('a',{entries:E.merge(old,[entry('knows','已澄清')],['old'])});
 assert(E.load('a').entries.find(e=>e.id==='old').retired);assert(!E.inject('a','林远').includes('背叛'));assert(E.inject('a','林远').includes('已澄清'));
 });
 await test('40条上限：低重要度旧记录淘汰/退役优先',()=>{const E=context().RP_EPISTEMIC;
 const es=Array.from({length:42},(_,i)=>entry('knows','事实'+i,{id:''+i,turn:i,importance:i===0?3:1}));
 E.save('a',{entries:es});const s=E.load('a');assert.equal(s.entries.length,40);assert(s.entries.some(e=>e.id==='0'));assert(!s.entries.some(e=>e.id==='1'||e.id==='2'));
 es[0].retired=true;E.save('a',{entries:es});assert(!E.load('a').entries.some(e=>e.id==='0'));
 });
 await test('注入三条硬约束/角色隔离/600字封顶/五类定性',()=>{const E=context().RP_EPISTEMIC;
 E.save('a',{entries:[...E.TAGS.map(t=>entry(t,t,{target:'赵明'})),entry('knows','他人秘密',{subject:'他人'})]});
 const t=E.inject('a','林远');for(const rule of ['怀疑≠定罪，传闻先怀疑','不知道的事不得表现出知道','隐瞒的事不得主动说破','知道','怀疑','误信','不知道','对赵明']) assert(t.includes(rule));
 assert(!t.includes('他人秘密'));assert.equal(E.inject('a',''), '');
 E.save('a',{entries:Array.from({length:40},(_,i)=>entry('knows','长'.repeat(180)+i,{id:''+i}))});assert(E.inject('a','林远').length<=600);
 });
 await test('unaware不知情事实不得明文注入prompt，其余认知照常注入',()=>{const E=context().RP_EPISTEMIC;
 E.save('a',{entries:[entry('knows','已掌握的线索'),entry('unaware','绝密暗号XYZ不知情'),entry('concealing','藏信',{target:'赵明'})]});
 const t=E.inject('a','林远');
 assert(!t.includes('绝密暗号XYZ'),'unaware事实明文泄漏进了prompt');
 assert(t.includes('不知道（unaware）'),'应保留unaware类别占位');
 assert(t.includes('已掌握的线索')&&t.includes('藏信'),'其他标签不应被误伤');
 });
 await test('关闭不注入、不抽取、不更新，默认开/设置',async()=>{const c=context(),E=c.RP_EPISTEMIC;let calls=0;c.RP_NET={complete:()=>{calls++;return result();}};
 assert(E.enabled());assert(E.settingsHTML().includes('checked'));E.save('a',{entries:[entry('knows')]});E.setEnabled(false);const before=plain(E.load('a'));
 assert.equal(E.inject('a','林远'),'');assert.equal(E.prepare('a',hist(12),{}),'');E.afterReply('a',hist(12),{});await E.extract('a',hist(12),{}, {complete:()=>{calls++;}});
 assert.equal(calls,0);assert.deepStrictEqual(plain(E.load('a')),before);E.setEnabled(true);assert(E.inject('a','林远'));
 });
 await test('assist整体配置/增量输入/未退役旧图/[retire]',async()=>{const c=context(),E=c.RP_EPISTEMIC;
 E.save('a',{entries:[entry('suspects','旧猜测',{id:'old'}),entry('knows','退役',{id:'gone',retired:true})],cursor:2,turn:1,scene:'旧'});
 c.LLM={resolve:r=>{assert.equal(r,'assist');return {base:'assist',key:'assist-key',model:'small'};}};
 c.RP_NET={complete:(cfg,ms,temp,over,extra)=>{assert.equal(cfg.base,'assist');assert.equal(cfg.key,'assist-key');assert.equal(extra.tag,'epistemic');assert(extra._noContinue);assert(extra.signal);
 const input=JSON.parse(ms[1].content);assert.equal(input.recent.length,2);assert.equal(input.current.length,1);assert(ms[0].content.includes('只能suspects'));return JSON.stringify({entries:[entry('knows','澄清')],'[retire]':['old']});}};
 await E.extract('a',hist(2),{key:'chat-key'},{scene:'新'});assert.equal(E.load('a').cursor,4);assert.equal(E.load('a').scene,'新');assert(E.load('a').entries.find(e=>e.id==='old').retired);
 });
 await test('解析失败/坏条目/网络异常/超时保留旧图',async()=>{const E=context().RP_EPISTEMIC;E.save('a',{entries:[entry('suspects')],turn:1});const before=plain(E.load('a'));
 for(const complete of [()=> '坏JSON',()=>result([entry('bad')]),()=>{throw Error('network');},()=>new Promise(()=>{})]){await E.extract('a',hist(2),{}, {complete,timeoutMs:5});assert.deepStrictEqual(plain(E.load('a')),before);}
 assert.equal(E.parse('null'),null);
 });
 await test('默认12轮/可调EVERY/场景章节变化异步触发',async()=>{const c=context(),E=c.RP_EPISTEMIC;let calls=0;c.RP_NET={complete:()=>{calls++;return result([entry('suspects')]);}};
 assert.equal(E.EVERY,12);E.prepare('a',hist(11),{});await new Promise(r=>setTimeout(r,0));assert.equal(calls,0);
 assert.equal(E.afterReply('a',hist(12),{}),undefined);await new Promise(r=>setTimeout(r,0));assert.equal(calls,1);
 c.getChapterIdx=()=>2;E.prepare('a',hist(13),{});await new Promise(r=>setTimeout(r,0));assert.equal(calls,2);
 E.EVERY=1;E.afterReply('a',hist(14),{});await new Promise(r=>setTimeout(r,0));assert.equal(calls,3);
 });
 await test('在飞关闭重开拒绝迟到结果/并发仅一个请求',async()=>{const E=context().RP_EPISTEMIC;let resolve,calls=0;
 const p=E.extract('a',hist(1),{}, {complete:()=>{calls++;return new Promise(r=>resolve=r);}});await Promise.resolve();await Promise.resolve();
 await E.extract('a',hist(1),{}, {complete:()=>{calls++;return result();}});E.setEnabled(false);E.setEnabled(true);resolve(result([entry('knows')]));await p;assert.equal(calls,1);assert.equal(E.load('a').entries.length,0);
 });
 await test('单聊经典/ST/剧情真实system含认知，关闭不含',()=>{const c=context(),E=c.RP_EPISTEMIC;E.save('a',{entries:[entry('suspects','背叛传闻')]});
 const trav=c.RP_TRAVERSE.newSession({mode:'soul',worldKind:'book',worldId:'r1',charName:'玩家'});
 for(const on of [true,false]){E.setEnabled(on);const t=E.inject('a','林远');for(const budget of [{maxContext:32768},{maxContext:32768,stPreset:{prompts:[{name:'角色',role:'system',marker:true,identifier:'charDescription',enabled:true},{name:'历史',role:'system',marker:true,identifier:'chatHistory',enabled:true}]}}]){
 const b=c.RP_PROMPT.buildMessages({name:'林远',fields:{core_identity:'货郎'}},{epistemicText:t,history:[]},budget);
 assert.equal(b.messages.some(m=>m.role==='system'&&m.content.includes('【当前角色认知')),on);
 const b2=c.RP_TRAVERSE.buildMessages(trav,{memory:t,history:[],worldbook:[]},budget);assert.equal(b2.messages.some(m=>m.role==='system'&&m.content.includes('【当前角色认知')),on);}}
 });
 await test('剧情不泄漏玩家身份/多人无唯一回应角色不注入',()=>{const c=context(),E=c.RP_EPISTEMIC;const trav=c.RP_TRAVERSE.newSession({mode:'soul',charName:'玩家',worldKind:'book',worldId:'r1'});trav.plotrunId='p';c.RP_TRAVERSE.save(trav);c.CHAT={mode:'traverse',name:'玩家',travId:trav.id};
 let actors=['玩家','林远'];c.RP_PLOTRUN={load:()=>({runId:'r1',currentNodeId:'n'}),actorsOf:()=>actors};
 assert.equal(E.context().subject,'林远');actors=['林远','赵明'];assert.equal(E.context().subject,'');
 });
 await test('接线唯一/群聊不接/3000行闸/查看转义',()=>{const c=context(),E=c.RP_EPISTEMIC;
 const plot=fs.readFileSync(`${WWW}/js/app_plotline.js`,'utf8');assert.equal((plot.match(/RP_EPISTEMIC.prepare\(/g)||[]).length,1);assert.equal((plot.match(/RP_EPISTEMIC.afterReply\(/g)||[]).length,1);assert(plot.includes('(!isGroup && typeof RP_EPISTEMIC'));assert(plot.includes('epistemicText: sendOpts.epistemicText'));
 /* PF-6 步骤1：epistemic.js 并入 emotion.js 后不再单独静态引入——
   断言改为「宿主 rp/emotion.js 静态在位 + 不再有独立标签 + 该文件仍承载 RP_EPISTEMIC」，
   功能类断言（接线唯一/3000行闸/查看转义）原样保留。 */
 assert.equal((fs.readFileSync(`${WWW}/index.html`,'utf8').match(/src="rp\/emotion.js"/g)||[]).length,1);
 assert.equal((fs.readFileSync(`${WWW}/index.html`,'utf8').match(/src="rp\/epistemic.js"/g)||[]).length,0);
 assert(fs.readFileSync(`${WWW}/rp/emotion.js`,'utf8').includes('var RP_EPISTEMIC = (function(){'));assert(fs.readFileSync(`${WWW}/app.js`,'utf8').split('\n').length<=3000);
 E.save('a',{entries:[entry('knows','<img>')]});c.chatHistKey=()=> 'a';c.uiMessage=(title,html)=>{assert.equal(title,'认知图');assert(html.includes('&lt;img&gt;'));for(const tag of E.TAGS)assert(html.includes(tag));};E.show();
 });
 await test('传闻背叛序列探针：误标knows也降suspects，不先定罪',async()=>{const E=context().RP_EPISTEMIC;
 const history=[{role:'user',content:'听说赵明把你的秘密卖给仇家，但只是传闻。'},{role:'assistant',content:'我尚未见到证据，先查清楚。'},{role:'user',content:'酒客也这么说，没有人亲眼见到。'},{role:'assistant',content:'不能因传闻定罪。'}];
 await E.extract('rumor',history,{}, {complete:()=>result([entry('knows','赵明可能背叛',{source:'酒客传闻，未经证实'})])});
 const t=E.inject('rumor','林远');assert(t.includes('suspects'));assert(!t.includes('knows'));assert(t.includes('怀疑≠定罪'));console.log('PROBE 传闻背叛注入:',t);
 });
 await test('关系图双视图/中心当前角色/五标签分簇/concealing红边/点击来源',()=>{const c=context(),E=c.RP_EPISTEMIC;
 E.save('a',{entries:[entry('knows','知道秘密',{source:'<b>亲历</b>'}),
  entry('concealing','藏了信',{target:'赵明',source:'夜谈<b>'})]});
 c.chatHistKey=()=> 'a';let html='';c.uiMessage=(title,h)=>{assert.equal(title,'认知图');html=h;};E.show();
 assert(html.includes('<svg')&&html.includes('id="epiList"')&&html.includes('id="epiGraph"'));
 assert(html.includes('>列表</button>')&&html.includes('>关系图</button>'));
 assert(html.includes("switchView('list')")&&html.includes("switchView('graph')"));
 assert(html.includes('>林远</text>'));
 for(const t of E.TAGS)assert(html.includes(t));
 assert(html.includes('#ef4444')&&html.includes('marker-end="url(#epiArrow)"'));
 assert(html.includes('data-fact="藏了信"')&&html.includes('data-target="赵明"'));
 assert(html.includes('data-source="&lt;b&gt;亲历&lt;/b&gt;"'));assert(!html.includes('<b>亲历</b>'));
 assert(html.includes('对赵明'));
 const els={epiList:{style:{}},epiGraph:{style:{}},epiTabList:{style:{}},epiTabGraph:{style:{}},epiSrc:{textContent:''}};
 c.document={getElementById:id=>els[id]||null};
 assert.equal(E.switchView('graph'),'graph');assert.equal(els.epiList.style.display,'none');assert.equal(els.epiGraph.style.display,'');
 assert.equal(E.switchView('list'),'list');assert.equal(els.epiList.style.display,'');assert.equal(els.epiGraph.style.display,'none');
 const attrs={'data-tag':'concealing','data-subject':'林远','data-fact':'藏了信','data-source':'夜谈<b>','data-target':'赵明'};
 const line=E.nodeSource({getAttribute:k=>attrs[k]||''});
 assert(line.includes('隐瞒')&&line.includes('对赵明')&&line.includes('来源：夜谈<b>'));
 assert.equal(els.epiSrc.textContent,line);
 E.save('b',{entries:[entry('knows','他人',{subject:'别人'})]});c.chatHistKey=()=> 'b';
 let h2='';c.uiMessage=(t,h)=>{h2=h;};E.show();assert(h2.includes('当前角色暂无认知记录'));
 });
 console.log(`test_epistemic: ${pass} pass, ${fail} fail`);if(fail)process.exitCode=1;
}main().catch(e=>{console.error(e);process.exitCode=1;});
