const {chromium}=require('playwright'),assert=require('assert');
(async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  await page.route('http://memory.local/**',r=>r.fulfill({contentType:'text/html',body:'<main id="view"></main>'}));
  await page.goto('http://memory.local/');
  await page.evaluate(()=>Object.assign(window,{getRpCfg:()=>({leanmem:true,apex:true}),icon:()=>'',esc:String,jq:String,rpToast:()=>{},__backAction:null,titleEl:{},subEl:{}}));
  for(const f of ['rp/scope','rp/apex','rp/memory','rp/soul_mem','js/app_memory'])await page.addScriptTag({path:'www/'+f+'.js'});
  await page.evaluate(()=>{
   const raw={profile:['甲喜欢茶','两人是恋人','两人已订婚'],event:[{topic:'饮食',state:'甲不喜欢茶'}],record:['助手已完成修补']};
   RP_MEM.save('r','甲',RP_MEM.parseState3(JSON.stringify(raw),{}));
   openAlbum('r','甲');
  });
  assert.equal(await page.getByText('疑似冲突',{exact:true}).count(),2);
  const click=name=>page.getByRole('button',{name,exact:true}).first().click({timeout:2000});
  await click('确认');await click('忽略');await click('批量确认');
  const st=await page.evaluate(()=>RP_MEM.get('r','甲'));
  assert.equal(st.pending.length,0);assert.equal(st.record3.length,1);
  assert(st.profile3.some(x=>x.text==='两人是恋人'));assert(!st.profile3.some(x=>x.text==='两人已订婚'));
  console.log('ok album review and conflict flags');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
