/* 情绪 MVP：纯状态、异步分类、真实 prompt 组装与背叛三轮探针。无网络调用。 */
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const path = require('path');
const WWW = path.resolve(__dirname, '../www');
function context(){
  const store = new Map();
  const ctx = {console, setTimeout, clearTimeout, AbortController,
    localStorage: {getItem:k=>store.get(k) ?? null, setItem:(k,v)=>store.set(k,String(v))}};
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.__DATA__ = {runs:{r1:{novel:'测试书', worldbook:[]}}, rp_cards:{r1:[]}};
  vm.createContext(ctx);
  for(const file of ['emotion','prompt','preset','traverse'])
    vm.runInContext(fs.readFileSync(`${WWW}/rp/${file}.js`,'utf8'),ctx,{filename:`rp/${file}.js`});
  vm.runInContext('globalThis.RP_TRAVERSE = RP_TRAVERSE; globalThis.RP_PROMPT = RP_PROMPT;',ctx);
  return ctx;
}
const layer = (emotion,intensity,cause='事件成因') => ({emotion,intensity,cause});
const plain = v => JSON.parse(JSON.stringify(v));
const near = (a,b) => assert(Math.abs(a-b)<1e-10, `${a} != ${b}`);
const deferred = () => { let resolve; const promise = new Promise(r=>resolve=r); return {promise,resolve}; };
let pass = 0, fail = 0;
async function test(name, fn){
  try{ await fn(); pass++; console.log(`PASS ${name}`); }
  catch(e){ fail++; console.error(`FAIL ${name}:`,e.stack); }
}
async function main(){
  await test('固定14键、持久化三层/范围与 chatKey 隔离',()=>{
    const E = context().RP_EMOTION;
    assert.deepStrictEqual(plain(E.KEYS),['平静','愉悦','兴奋','温柔','感激','怀念','忧虑','失落','悲伤','失望','愤怒','戒备','脆弱','羞赧']);
    E.save('a',{layers:[layer('愤怒',2),layer('忧虑',.8),layer('悲伤',.7),layer('温柔',.6),layer('愤怒',.3)],turn:2,updated_at:123});
    const s = E.load('a');
    assert.equal(s.layers.length,3); assert.equal(s.layers[0].intensity,1);
    assert.equal(s.turn,2); assert.equal(s.updated_at,123); assert.equal(E.load('b').layers.length,0);
  });
  await test('每轮注入前 ×0.85、普通情绪低于0.15移除',()=>{
    const E = context().RP_EMOTION;
    E.save('a',{layers:[layer('温柔',.8),layer('失落',.16)],turn:0});
    assert(E.prepare('a').includes('温柔（明显'));
    const s = E.load('a'); near(s.layers[0].intensity,.68);
    assert.equal(s.layers.length,1); assert.equal(s.turn,1); assert(s.updated_at>0);
    E.prepare('a'); near(E.load('a').layers[0].intensity,.578);
  });
  await test('愤怒/失望/戒备长期衰减保留0.15底噪',()=>{
    const E = context().RP_EMOTION;
    let ls = ['愤怒','失望','戒备'].map(e=>layer(e,.2));
    for(let i=0;i<50;i++) ls=E.decay(ls);
    assert.equal(ls.length,3); ls.forEach(l=>assert.equal(l.intensity,.15));
  });
  await test('同情绪取max、保留较强成因、新情绪合并截断至3层',()=>{
    const E = context().RP_EMOTION;
    const ls = E.merge([layer('愤怒',.9,'背叛'),layer('戒备',.5)],
      [layer('愤怒',.2,'普通交谈'),layer('悲伤',.8),layer('忧虑',.7),layer('温柔',.1)]);
    assert.deepStrictEqual(plain(ls.map(l=>l.emotion)),['愤怒','悲伤','忧虑']);
    assert.equal(ls[0].intensity,.9); assert.equal(ls[0].cause,'背叛');
    near(E.merge([layer('戒备',.2)],[layer('戒备',.6)])[0].intensity,.6);
  });
  await test('表外/非数值丢弃、上下限截断、解析失败返回null',()=>{
    const E = context().RP_EMOTION;
    const ls = E.clean([layer('嫉妒',.9),layer('释怀',1),layer('愤怒','0.9'),layer('愤怒',NaN),layer('温柔',-1),layer('愉悦',2)]);
    assert.deepStrictEqual(plain(ls.map(l=>[l.emotion,l.intensity])),[['温柔',0],['愉悦',1]]);
    assert.equal(E.parse('坏JSON'),null); assert.equal(E.parse('{"other":[]}'),null);
    assert.deepStrictEqual(plain(E.parse('```json\n{"layers":[{"emotion":"嫉妒","intensity":1}]}\n```')),[]);
  });
  await test('明确平静覆盖芥蒂，表外释怀与空结果不抹除',()=>{
    const E = context().RP_EMOTION, old = ['愤怒','失望','戒备'].map(e=>layer(e,.15));
    assert.equal(E.merge(old,[layer('释怀',1)]).length,3);
    assert.equal(E.merge(old,[]).length,3);
    assert.deepStrictEqual(plain(E.merge(old,[layer('平静',.8,'得到澄清')]).map(l=>l.emotion)),['平静']);
  });
  await test('档位边界/成因/行为约束，注入无裸数值',()=>{
    const E = context().RP_EMOTION;
    const text = E.format([layer('愤怒',.7,'得知被背叛'),layer('忧虑',.4),layer('戒备',.15)]);
    assert(text.includes('【当前情绪】愤怒（强烈，因：得知被背叛）'));
    assert(text.includes('忧虑（明显')); assert(text.includes('戒备（淡淡'));
    assert(text.includes('不得若无其事')); assert(text.includes('不得无故恢复亲昵'));
    assert(!/0\.[0-9]/.test(text)); assert.equal(E.format([layer('温柔',.149)]),'');
    assert(E.format([layer('温柔',.699)]).includes('明显'));
    assert(E.format([layer('温柔',.399)]).includes('淡淡'));
  });
  await test('默认开启；关闭不分类、不注入、不衰减；设置即时生效',async()=>{
    const ctx = context(), E = ctx.RP_EMOTION; let calls=0;
    assert(E.enabled()); assert(E.settingsHTML().includes('checked'));
    E.save('a',{layers:[layer('愤怒',.8)],turn:1}); const before=plain(E.load('a'));
    E.setEnabled(false); assert(!E.enabled()); assert(!E.settingsHTML().includes('checked '));
    assert.equal(E.prepare('a'),''); assert.equal(E.inject('a'),'');
    await E.classify('a',[],{}, {complete:()=>{calls++; return '{"layers":[]}';}});
    E.afterReply('a',[],{}); assert.equal(calls,0); assert.deepStrictEqual(plain(E.load('a')),before);
    E.setEnabled(true); assert(E.inject('a').includes('愤怒'));
  });
  await test('assist整体配置、最近2轮+旧状态、每次一个请求且禁续写',async()=>{
    const ctx=context(), E=ctx.RP_EMOTION; let calls=0;
    ctx.LLM={resolve:role=>{assert.equal(role,'assist'); return {base:'assist-base',key:'assist-key',model:'small'};}};
    E.prepare('a');
    ctx.RP_NET={complete:(cfg,ms,temp,override,extra)=>{
      calls++; assert.equal(cfg.base,'assist-base'); assert.equal(cfg.key,'assist-key'); assert.equal(cfg.model,'small');
      assert.equal(extra._noContinue,true); assert.equal(extra.tag,'emotion'); assert(extra.signal);
      const input=JSON.parse(ms[1].content);
      assert.deepStrictEqual(input.recent.map(m=>m.content),['u1','a1','u2','a2']); assert.equal(input.current.turn,1);
      return '{"layers":[{"emotion":"愤怒","intensity":0.8,"cause":"背叛"}]}';
    }};
    const hist=[{role:'user',content:'old'},...['u1','a1','u2','a2'].map((content,i)=>({role:i%2?'assistant':'user',content})),
      {role:'assistant',content:'ghost',ghost:true},{role:'assistant',content:'主动',proactive:true}];
    await E.classify('a',hist,{base:'chat-base',key:'chat-key',model:'large'});
    assert.equal(calls,1); assert.equal(E.load('a').layers[0].emotion,'愤怒');
  });
  await test('解析失败/异常/超时静默保留旧状态；超时迟到不落盘',async()=>{
    const E=context().RP_EMOTION;
    E.save('a',{layers:[layer('戒备',.5)],turn:2,updated_at:1}); const before=plain(E.load('a'));
    for(const complete of [()=> '坏JSON',()=>{throw new Error('network');},()=>new Promise(()=>{})]){
      await E.classify('a',[],{}, {complete,timeoutMs:5}); assert.deepStrictEqual(plain(E.load('a')),before);
    }
    const d=deferred(); await E.classify('a',[],{}, {complete:()=>d.promise,timeoutMs:5});
    d.resolve('{"layers":[{"emotion":"平静","intensity":1}]}'); await Promise.resolve();
    assert.deepStrictEqual(plain(E.load('a')),before);
  });
  await test('下一轮开始、更新分类、关闭再开启均拒绝旧分类覆盖',async()=>{
    const E=context().RP_EMOTION;
    const d=deferred(); const p=E.classify('a',[],{}, {complete:()=>d.promise});
    E.prepare('a'); d.resolve('{"layers":[{"emotion":"愤怒","intensity":1}]}'); await p;
    assert.equal(E.load('a').layers.length,0);
    const d2=deferred(); const p2=E.classify('a',[],{}, {complete:()=>d2.promise});
    await E.classify('a',[],{}, {complete:()=>'{"layers":[{"emotion":"温柔","intensity":0.8}]}'});
    d2.resolve('{"layers":[{"emotion":"愤怒","intensity":1}]}'); await p2;
    assert.equal(E.load('a').layers[0].emotion,'温柔');
    const d3=deferred(); const p3=E.classify('a',[],{}, {complete:()=>d3.promise});
    E.setEnabled(false); E.setEnabled(true); d3.resolve('{"layers":[{"emotion":"愤怒","intensity":1}]}'); await p3;
    assert.equal(E.load('a').layers[0].emotion,'温柔');
  });
  await test('afterReply fire-and-forget 不等待分类；查看入口显示成因并转义',async()=>{
    const ctx=context(), E=ctx.RP_EMOTION, d=deferred();
    ctx.RP_NET={complete:()=>d.promise}; assert.equal(E.afterReply('a',[],{}),undefined);
    d.resolve('{"layers":[]}'); await new Promise(r=>setTimeout(r,0));
    E.save('a',{layers:[layer('愤怒',.8,'<img onerror="bad">')],turn:0});
    ctx.chatHistKey=()=> 'a'; ctx.uiMessage=(title,html)=>{
      assert.equal(title,'当前情绪'); assert(html.includes('愤怒（强烈')); assert(html.includes('&lt;img')); assert(!html.includes('<img'));
    }; E.show();
  });
  await test('单聊经典/ST与剧情真实system prompt均含情绪；关闭均不含',()=>{
    const ctx=context(), E=ctx.RP_EMOTION;
    E.save('a',{layers:[layer('愤怒',.8)],turn:0});
    const stPreset={prompts:[{name:'角色',role:'system',marker:true,identifier:'charDescription',enabled:true},
      {name:'历史',role:'system',marker:true,identifier:'chatHistory',enabled:true}]};
    const card={name:'林远',fields:{core_identity:'货郎',core_traits:'寡言'}};
    const trav=ctx.RP_TRAVERSE.newSession({mode:'soul',worldKind:'book',worldId:'r1',charName:'林远'});
    for(const on of [true,false]){
      E.setEnabled(on); const text=E.inject('a');
      for(const budget of [{maxContext:32768},{maxContext:32768,stPreset}]){
        const b=ctx.RP_PROMPT.buildMessages(card,{emotionText:text,history:[]},budget);
        assert.equal(b.messages.some(m=>m.role==='system' && m.content.includes('【当前情绪】')),on);
        const t=ctx.RP_TRAVERSE.buildMessages(trav,{memory:text,history:[],worldbook:[]},budget);
        assert.equal(t.messages.some(m=>m.role==='system' && m.content.includes('【当前情绪】')),on);
      }
    }
  });
  await test('接线守卫：单聊/剧情注入及成功轮后分类，群聊不接',()=>{
    const plot=fs.readFileSync(`${WWW}/js/app_plotline.js`,'utf8');
    assert(plot.includes('!isGroup && typeof RP_EMOTION !== "undefined") ? RP_EMOTION.prepare(k, __emoSubj)'));
    assert(plot.includes('function emoPickSubject('));
    assert(plot.includes('emotionText: __emotionText'));
    assert(plot.includes('!isGroup && !r.aborted && !r.stale && !__requestFailed'));
    assert(/RP_EMOTION\.afterReply\(k, r\.history, sendOpts\.cfg[,)]/.test(plot));
    assert(plot.includes('RP_EMOTION.cardBrief'));
    assert(fs.readFileSync(`${WWW}/rp/chat.js`,'utf8').includes('emotionText: opts.emotionText || ""'));
    assert(fs.readFileSync(`${WWW}/rp/chat.js`,'utf8').includes('[memPrompt, opts.emotionText || ""]'));
    assert(fs.readFileSync(`${WWW}/index.html`,'utf8').includes('src="rp/emotion.js"'));
    assert(fs.readFileSync(`${WWW}/app.js`,'utf8').split('\n').length<=3000);
  });
  await test('背叛三轮模拟分类探针：第三轮注入仍愤怒/戒备≥淡淡',async()=>{
    const E=context().RP_EMOTION, history=[];
    const turns=[['我把你的秘密卖给了仇家。','你竟然背叛我。',[layer('愤怒',.9,'得知被背叛'),layer('戒备',.65,'信任受损')]],
      ['我们先赶路。','你走前面，我会保持距离。',[layer('忧虑',.5,'同行不安')]],
      ['前面有客栈。','先查清是否有埋伏。',[]]];
    let third='';
    for(let i=0;i<turns.length;i++){
      const injection=E.prepare('betrayal'); if(i===2) third=injection;
      history.push({role:'user',content:turns[i][0]},{role:'assistant',content:turns[i][1]});
      await E.classify('betrayal',history,{}, {complete:()=>JSON.stringify({layers:turns[i][2]})});
    }
    assert(/愤怒（(强烈|明显|淡淡)/.test(third)); assert(/戒备（(强烈|明显|淡淡)/.test(third));
    const s=E.load('betrayal'); assert.equal(s.turn,3);
    near(s.layers.find(l=>l.emotion==='愤怒').intensity,.65025);
    near(s.layers.find(l=>l.emotion==='戒备').intensity,.469625);
    console.log('PROBE 第三轮注入:',third); console.log('PROBE 第三轮状态:',JSON.stringify(s));
  });
  await test('moodOf 顶情绪映射5档且强度>=0.4才换档，全14键覆盖',()=>{
    const E=context().RP_EMOTION;
    assert.deepStrictEqual(plain(E.MOODS),['neutral','joy','tender','sad','angry']);
    assert.deepStrictEqual(Object.keys(E.MOOD_MAP).sort(), plain(E.KEYS).sort());
    const exp={平静:'neutral',愉悦:'joy',兴奋:'joy',感激:'joy',温柔:'tender',羞赧:'tender',
      悲伤:'sad',失落:'sad',失望:'sad',忧虑:'sad',怀念:'sad',脆弱:'sad',愤怒:'angry',戒备:'angry'};
    for(const [emo,mood] of Object.entries(exp)){
      E.save('m',{layers:[layer(emo,.8)]}); assert.equal(E.moodOf('m'),mood,emo);
    }
    E.save('m',{layers:[layer('愤怒',.399),layer('温柔',.9)]}); assert.equal(E.moodOf('m'),'tender');
    E.save('m',{layers:[layer('愤怒',.399)]}); assert.equal(E.moodOf('m'),'neutral');
    E.save('m',{layers:[layer('愤怒',.4)]}); assert.equal(E.moodOf('m'),'angry');
    E.save('m',{layers:[layer('愤怒',.39),layer('温柔',.38)]}); assert.equal(E.moodOf('m'),'neutral');
    assert.equal(E.moodOf('missing'),'neutral');
    assert.deepStrictEqual(plain(E.MOODS.map(m=>E.moodLabel(m))),['平静','愉悦','温柔','低落','愠怒']);
    assert.equal(E.moodLabel('unknown'),'平静');
  });
  await test('分类/衰减落盘后通知重绘钩子；失败/超时迟到不误触',async()=>{
    const ctx=context(), E=ctx.RP_EMOTION, seen=[];
    ctx.__onEmotionChange=k=>seen.push(k);
    E.save('a',{layers:[layer('平静',.8)],turn:0}); seen.length=0;
    E.prepare('a'); assert.deepStrictEqual(seen,['a']);
    await E.classify('a',[],{}, {complete:()=>'{"layers":[{"emotion":"愤怒","intensity":0.8}]}'});
    assert.deepStrictEqual(seen,['a','a']); assert.equal(E.moodOf('a'),'angry');
    seen.length=0;
    await E.classify('a',[],{}, {complete:()=> '坏JSON'}); assert.equal(seen.length,0);
    const d=deferred(); await E.classify('a',[],{}, {complete:()=>d.promise,timeoutMs:5});
    d.resolve('{"layers":[{"emotion":"平静","intensity":1}]}'); await Promise.resolve();
    assert.equal(seen.length,0); assert.equal(E.moodOf('a'),'angry');
  });
  await test('变脸 A 档接线：立绘 data-mood、名牌 moodtag、CSS 五档与异步钩子',()=>{
    const ui=fs.readFileSync(`${WWW}/js/app_ui.js`,'utf8');
    assert(ui.includes('function chatMoodNow'));
    assert(ui.includes('RP_EMOTION.moodOf'));
    assert(ui.includes('el.dataset.mood = mood'));
    assert(ui.includes('data-mood="${esc(mood)}"') || ui.includes('class="moodtag" data-mood='));
    assert(ui.includes('window.__onEmotionChange'));
    assert(ui.includes('function refreshChatMood'));
    assert(ui.indexOf('el.dataset.mood = mood') < ui.indexOf('if(el.dataset.url === url) return;'), '同URL也要更新情绪档');
    const core=fs.readFileSync(`${WWW}/js/app_chat_core.js`,'utf8');
    assert(core.includes('chatMoodTagHTML()'));
    const css=fs.readFileSync(`${WWW}/ui42.css`,'utf8');
    for(const m of ['neutral','joy','tender','sad','angry']) assert(css.includes(`.bgchar[data-mood="${m}"]`), `bgchar ${m}`);
    assert(css.includes('.moodtag{') && css.includes('.moodtag[data-mood="angry"]'));
    assert(/\.chatbg \.bgchar\{[\s\S]*?transition:opacity[\s\S]*?filter calc/.test(css), '立绘色调过渡');
  });
  await test('负向情绪落入行动 + 卡片底线进分类器 (2026-12-16)',async()=>{
    const ctx=context(), E=ctx.RP_EMOTION;
    const f=E.format([layer('愤怒',.8,'被踩底线'),layer('戒备',.4)]);
    assert(f.includes('回绝') && f.includes('下逐客令') && f.includes('不得主动圆场'));
    const card={name:'母亲',fields:{core_traits:'溺爱',stance_stability:'3/10 摇摆',
      moral_bottom_line:'我是你妈！你对我不能有那种想法！',dislike_hate:'儿子说脏话',key_bonds:'儿子/情人'}};
    const b=E.cardBrief(card);
    assert(b.includes('母亲') && b.includes('moral_bottom_line') && b.includes('我是你妈'));
    let captured=null;
    await E.classify('c',[],{}, {cardBrief:b, complete:(cfg,ms)=>{ captured=ms;
      return '{"layers":[{"emotion":"愤怒","intensity":0.8,"cause":"踩到底线"}]}'; }});
    assert(captured && captured[0].content.includes('底线') && captured[0].content.includes('我是你妈'));
    assert(E.load('c').layers[0].emotion==='愤怒');
  });
  await test('按主体分开: subject 键/注入标签/分类器只判 NPC (2026-12-16)',async()=>{
    const ctx=context(), E=ctx.RP_EMOTION;
    E.save('a',{layers:[layer('愤怒',.8,'母亲被顶撞')],turn:0},'母亲');
    assert(E.load('a','母亲').layers[0].emotion==='愤怒');
    assert(E.load('a').layers.length===0);
    const f=E.format(E.load('a','母亲').layers,'母亲');
    assert(f.includes('【母亲当前情绪】愤怒（强烈，因：母亲被顶撞）'));
    let cap=null;
    await E.classify('a',[],{}, {subject:'母亲', cardBrief:'母亲\nmoral_bottom_line：我是你妈！',
      complete:(c,ms)=>{cap=ms; return '{"layers":[{"emotion":"失望","intensity":0.5,"cause":"被顶撞"}]}';}});
    assert(cap && cap[0].content.includes('只判断「母亲」') && cap[0].content.includes('我是你妈'));
    assert(E.load('a','母亲').layers.some(l=>l.emotion==='失望'));
    const inj=E.prepare('a','母亲'); assert(inj.includes('【母亲当前情绪】'));
  });
  await test('愤怒行为档: 强度×性格×兵器, 李逵发怒抄板斧/母亲只到掌掴 (2026-12-16)', async ()=>{
    const ctx = context(), E = ctx.RP_EMOTION;
    const likui = {name:'李逵',fields:{core_identity:'沂州沂水县百丈村人，绰号黑旋风',core_traits:'嗜杀好斗；认死理；护兄护友；受不得激将',
      temperament_type:'暴烈莽直，心直口快，认死理',habit_action:'见仇人不打话抢先动手',
      story_role:'宋江麾下最死忠的步军头领，性如烈火，抡两把板斧冲锋陷阵',
      anger_style:'不出恶言，直接抡斧；怒极则头缚腰间不分天地乱砍',
      signature_items:'板斧（双斧）', key_bonds:'宋江——最死忠的兄长'}};
    const muqin = {name:'母亲',fields:{core_traits:'溺爱纵容；开明温柔大方；俏皮活泼；羞恼易嗔',
      temperament_type:'成熟优雅中带着少女般的鲜活与俏皮',values:'家庭、亲情'}};
    assert(E.violenceProfile(likui).hot >= 0.6 && E.violenceProfile(likui).armed === true);
    assert(E.violenceProfile(muqin).hot <= 0.15 && E.violenceProfile(muqin).armed === false);
    assert(E.aggressionGuide([], likui) === "");
    const low = E.aggressionGuide([layer('愤怒',.45)], likui);
    assert(low.includes('低压') && !low.includes('动手——'));
    const mid = E.aggressionGuide([layer('愤怒',.62)], muqin);
    assert(mid.includes('档位=动手') && mid.includes('掌掴') && !mid.includes('抄兵器'));
    const hi = E.aggressionGuide([layer('愤怒',.85)], likui);
    assert(hi.includes('档位=爆发') && hi.includes('抄兵器') && hi.includes('板斧') && hi.includes('砍'));
    assert(hi.includes('直接抡斧'));
    const calmHigh = E.aggressionGuide([layer('愤怒',.8)], muqin);
    assert(calmHigh.includes('档位=动手') && !calmHigh.includes('板斧'));
  });
  await test('仇怨印记 grudge: 不随衰减, 0.7 破除温和者禁兵器(林冲抄枪) (2026-12-16)', async ()=>{
    const ctx = context(), E = ctx.RP_EMOTION;
    const linchong = {name:'林冲', fields:{core_traits:'见仇人当面而强抑发作',
      temperament_type:'阵上沉稳耐战，遇仇则怒目难平', anger_style:'当场大叫、挺枪直取；退阵后“变色各退”，怒而不发',
      signature_items:'长枪——本回作「出白长枪」', dislike_hate:'高俅及其所代表的朝廷权奸'}};
    const noG = E.aggressionGuide([layer('愤怒',.81)], linchong, 0);
    assert(noG.includes('档位=动手') && !noG.includes('抄兵器'));
    const withG = E.aggressionGuide([layer('愤怒',.81)], linchong, .9);
    assert(withG.includes('档位=爆发') && withG.includes('抄兵器') && withG.includes('仇怨印记=0.9'));
    assert(withG.includes('【杀意】') && withG.includes('割喉'));
    const noLethal = E.aggressionGuide([layer('愤怒',.81)], linchong, .5);
    assert(!noLethal.includes('【杀意】'));
    const songjiang = {name:'宋江', fields:{core_traits:'重名分轻己命', temperament_type:'头面谦温自污',
      signature_items:'天书；解腕尖刀——常藏腰间，怒杀阎婆惜时所用',
      anger_triggers:'被人拿私通梁山的书信或把柄要挟、扬言告官 → 拔解腕尖刀下死手'}};
    assert(E.violenceProfile(songjiang).armed === true);
    const djGuide = E.aggressionGuide([layer('愤怒',.85)], songjiang, .9);
    assert(djGuide.includes('【红线事件') && djGuide.includes('扬言告官'));
    assert(!E.aggressionGuide([layer('愤怒',.85)], songjiang, .2).includes('【红线事件'));
    assert(E.cardBrief(songjiang).includes('anger_triggers'));
    assert(E.parseGrudge('{"layers":[],"grudge":0.75}') === 0.75);
    E.save('g1', {layers:[layer('愤怒',.8)], turn:0, grudge:.9}, '林冲');
    E.prepare('g1', '林冲');
    assert(E.load('g1','林冲').grudge === 0.9);
    await E.classify('g2', [], {}, {subject:'林冲', complete:()=> '{"layers":[{"emotion":"愤怒","intensity":0.9,"cause":"揭亡妻之痛"}],"grudge":0.85}'});
    assert(E.load('g2','林冲').grudge === 0.85);
    E.save('g3', {layers:[layer('愤怒',.9)], turn:0, grudge:.9}, '林冲');
    await E.classify('g3', [], {}, {subject:'林冲', complete:()=> '{"layers":[{"emotion":"平静","intensity":0.8,"cause":"误会解除"}]}'});
    assert(E.load('g3','林冲').grudge === 0.45);
  });
  console.log(`test_emotion: ${pass} pass, ${fail} fail`); if(fail) process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
