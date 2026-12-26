// Chromium smoke: real DOM selection/click handlers and persisted reversible actions.
const {chromium}=require('playwright');const fs=require('fs'),assert=require('assert');
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:360,height:800}});
 await page.route('http://memoa3.local/**',r=>r.fulfill({contentType:'text/html',body:'<main id="view"></main>'}));await page.goto('http://memoa3.local/');
 await page.evaluate(()=>{window.getRpCfg=()=>({leanmem:true,apex:true});window.esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/\'/g,'&#39;');window.icon=()=>'';window.rpToast=s=>window.notice=s;window.view=document.querySelector('main');});
 for(const f of ['rp/scope.js','rp/apex.js','rp/memory.js','rp/agent_relations.js','rp/relation_archive.js','js/app_memory.js','js/app_relation.js'])await page.addScriptTag({content:fs.readFileSync('www/'+f,'utf8')});
 await page.evaluate(()=>{ALBUM={runId:'r',name:'甲'};RP_MEM.save('r','甲',{migrated3:true,short:[],profile3:[],record3:[],event3:[{id:1,topic:'旧约',state:'旧结论'},{id:2,topic:'新约',state:'新结论'}]});window.renderAlbum=()=>{const e=RP_APEX.latestOf(RP_MEM.get('r','甲').event3).find(e=>e.id===1);view.innerHTML=e.supersededBy?'<button onclick="eventRestore(1)">恢复</button>':'<button onclick="eventSupersedeForm(1)">替代旧条目</button>';};renderAlbum();});
 await page.getByRole('button',{name:'替代旧条目',exact:true}).click();await page.locator('#event-replacement').selectOption('0');await page.getByRole('button',{name:'确认替代'}).click();
 assert(await page.evaluate(()=>RP_APEX.latestOf(RP_MEM.get('r','甲').event3).find(e=>e.id===1).supersededBy===2&&!RP_MEM.renderBudgeted('r','甲',4000,{}).text.includes('旧结论')));
 await page.getByRole('button',{name:'恢复',exact:true}).click();assert(await page.evaluate(()=>RP_MEM.renderBudgeted('r','甲',4000,{}).text.includes('旧结论')));
 console.log('memoa3 browser event: 1 pass, 0 fail (selection / supersede / restore / prompt)');
 await page.evaluate(()=>{const proposal=summary=>AGENT_RELATIONS.proposeChange('r','甲',{a:'甲',b:'乙',summary,evidence:'一起守约'},{transcript:'一起守约'});proposal('旧摘要');proposal('新摘要');AGENT_RELATIONS.setLock('r','甲','乙',true,'甲');REL_ARCHIVE={runId:'r',name:'甲'};window.openRelationArchive=()=>view.innerHTML=relDynamicHistoryCard(REL_ARCHIVE);openRelationArchive();});
 await page.getByRole('button',{name:/回滚到上一版/}).click();assert(await page.evaluate(()=>{const d=AGENT_RELATIONS.getDyn('r','甲')[0];return d.summary==='旧摘要'&&d.locked;}));
 await page.getByRole('button',{name:/回滚到上一版/}).click();assert(await page.evaluate(()=>{const d=AGENT_RELATIONS.getDyn('r','甲')[0];return d.summary==='新摘要'&&d.locked;}));
 console.log('memoa3 browser relation: 1 pass, 0 fail (history / rollback / undo / locked)');
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
