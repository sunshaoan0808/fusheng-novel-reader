import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  await page.addInitScript(() => localStorage.setItem('nd_onboarded','1'));
  await page.goto(process.env.E2E_BASE || 'http://127.0.0.1:8962/index.html');
  await page.waitForFunction(() => typeof showTraverse === 'function');
  await page.evaluate(() => showTraverse());
  await page.waitForFunction(() => window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs.shuihu_full);
  await page.evaluate(() => chatWith('shuihu_full','林冲'));
  await page.waitForFunction(() => document.getElementById('chatlog') || document.querySelector('#opensheet.on .opitem'));
  const opening = page.locator('#opensheet.on .opitem').first();
  if(await opening.count()) await opening.tap();
  await page.waitForSelector('#chatlog');
  await page.evaluate(() => openAssistant());
  await page.waitForFunction(() => typeof AGENT_CARDEVO !== 'undefined' && typeof ASSISTANT !== 'undefined');
  const result = await page.evaluate(async () => {
    const key = 'nd_cardevo_book_甲', lore = 'nd_lore_book';
    const seed = '[{"field":"core_traits","newVal":"新性格","status":"pending"}]';
    const set = Storage.prototype.setItem, get = Storage.prototype.getItem;
    const messages = [], message = window.uiMessage;
    window.uiMessage = (...a) => messages.push(a.join(' / '));
    CHAT.runId = 'book'; CHAT.name = '甲';
    try {
      localStorage.setItem(key,seed);
      showCardEvo();
      const pending = document.getElementById('view').textContent.includes('1 待处理');
      Storage.prototype.setItem = function(k,v){if(k === key) throw Error('QUOTA'); return set.call(this,k,v);};
      [...document.querySelectorAll('#view button')].find(b => b.textContent.trim() === '接受').click();
      const failed = messages.length === 1 && JSON.parse(localStorage.getItem(key))[0].status === 'pending' && document.getElementById('view').textContent.includes('1 待处理');
      Storage.prototype.setItem = function(k,v){if(k.startsWith('nd_cardfield_')) throw Error('QUOTA'); return set.call(this,k,v);};
      messages.length = 0;
      [...document.querySelectorAll('#view button')].find(b => b.textContent.trim() === '接受').click();
      const accepted = messages.length === 0 && JSON.parse(localStorage.getItem(key))[0].status === 'accepted' && document.getElementById('view').textContent.includes('0 待处理');
      Storage.prototype.setItem = set;
      localStorage.setItem(lore,'[{"title":"旧事实","content":"必须保留"}]');
      localStorage.setItem('nd_lorekeeper_count_book','3');
      Storage.prototype.getItem = function(k){if(k === lore) throw Error('READ_FAIL'); return get.call(this,k);};
      const read = await AGENT_LOREKEEPER.onReply('book','甲',[],async()=> '[{"title":"新事实","content":"新增"}]',{});
      Storage.prototype.getItem = get;
      const retained = read.added === 0 && JSON.parse(localStorage.getItem(lore))[0].title === '旧事实';
      localStorage.setItem('nd_lorekeeper_count_book','3');
      Storage.prototype.setItem = function(k,v){if(k === lore) throw Error('QUOTA'); return set.call(this,k,v);};
      const write = await AGENT_LOREKEEPER.onReply('book','甲',[],async()=> '[{"title":"新事实","content":"新增"}]',{});
      Storage.prototype.setItem = set;
      const quota = write.added === 0 && write.error === 'write_failed' && JSON.parse(localStorage.getItem(lore)).length === 1;
      localStorage.setItem('nd_idbcopied_nd_asst_memory_v1::book::fix16-smoke','1');
      let strict = false;
      try{ ASSISTANT._tools.remember.run({text:'新记忆'},{worldKind:'book',worldId:'fix16-smoke'}); }catch(e){ strict = /HIST_NOT_WARMED/.test(e.message); }
      return {pending,failed,accepted,retained,quota,strict};
    } finally {Storage.prototype.setItem = set; Storage.prototype.getItem = get; window.uiMessage = message;}
  });
  for(const [name,ok] of Object.entries(result)){assert.equal(ok,true,name); console.log('PASS '+name);}
  console.log('fix16a storage browser smoke: 6 pass, 0 fail');
} finally {await browser.close();}
