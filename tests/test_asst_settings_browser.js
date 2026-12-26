const assert = require('assert/strict');
const {chromium} = require('playwright');
const {pathToFileURL} = require('url');
(async()=>{
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:360,height:800}});
    page.setDefaultTimeout(12000);
    await page.addInitScript(()=>{
      localStorage.nd_onboarded = '1';
      localStorage.nd_llm_v2_mode = JSON.stringify({mode:'on',by:'user'});
      localStorage.nd_llm_providers_v1 = JSON.stringify([{id:'p1',name:'test',base:'https://example.invalid',models:['m1','m2']}]);
      localStorage.nd_llm_roles_v1 = JSON.stringify({chat:{pid:'p1',model:'m1'},assist:{pid:'p1',model:'old'}});
    });
    await page.goto(pathToFileURL(__dirname+'/../www/index.html').href);
    page.setDefaultTimeout(3000);
    const errors = [];
    async function test(name,fn){
      try { await fn(); console.log('ok',name); }
      catch(e){ errors.push(name+': '+e.message.slice(0,250)); }
    }
    for(const v2 of [false,true]) await test(v2?'v2':'legacy',async()=>{
      await page.evaluate(v2=>{
        if(v2) LLM.v2.saveRole('assist',{conn:'p1',model:'old'});
        const box = document.createElement('div');
        document.getElementById('view').replaceChildren(box);
        (v2 ? LLM_UI : LLM_ROLES_UI).mount(box);
        box.querySelectorAll('details').forEach(d=>d.open=true);
      },v2);
      const input = page.locator(v2?'#lm_role_m_assist':'#lr_mc_assist');
      const select = page.locator(v2?'#lm_role_s_assist':'#lr_m_assist');
      const saved = ()=>page.evaluate(v2=>(v2?LLM.v2.state().roles:LLM_ROLES.getRoles()).assist.model,v2);
      await input.fill('old');
      await select.selectOption('m2');
      const selected = await saved();
      await input.fill('manual'); await input.blur();
      assert.deepEqual([selected,await saved()],['m2','manual']);
    });
    await page.evaluate(()=>{ window.hits=0; window.openAssistant=()=>window.hits++; });
    async function tap(selector){
      const el = page.locator(selector), before = await page.evaluate(()=>hits);
      await el.waitFor({state:'visible'});
      await el.click();
      assert.equal(await page.evaluate(()=>hits),before+1);
    }
    await test('study',async()=>{ await page.evaluate(()=>showStudy()); await tap('body.studymode #asst_fab'); });
    await test('character',async()=>{ await page.evaluate(()=>{setNav('create');charDetail('honglou_full','林黛玉');}); await page.waitForSelector('.chx, [onclick*="charTab"]');await tap('body:has(.chx) #asst_fab'); });
    await test('chat',async()=>{
      await page.evaluate(()=>{
        CHAT={mode:'single',runId:'honglou_full',name:'林黛玉'}; NAV='chat';
        saveHist(chatHistKey(), Array.from({length:25},(_,i)=>({role:i%2?'assistant':'user',content:'历史记录'.repeat(12)})));
        showChat();
      });
      await page.waitForSelector('#chatlog .msg');
      await page.click('.menubtn[onclick="toggleDrawer(true)"]');
      await page.waitForSelector('#drawer.on');
      const fold = page.locator('details:not([open]):has(.ditem[onclick*="openAssistant"]) > summary');
      if(await fold.count()) await fold.first().click();
      await tap('.ditem[onclick*="openAssistant"]');
    });
    await test('immersive',async()=>{
      await page.evaluate(()=>{document.querySelector('#chatlog').scrollTop=0; window.__setHeadHidden(true);});
      await page.click('body.immersive #immstrip:not(.away)');
      await page.click('.menubtn[onclick="toggleDrawer(true)"]');
      await tap('.ditem[onclick*="openAssistant"]');
    });
    await test('reader',async()=>{
      await page.evaluate(()=>{setNav('create'); openReader('shuihu_full');});
      await page.waitForSelector('.rd-bar-top');
      await tap('body.readermode #asst_fab');
    });
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e); process.exitCode=1;});
