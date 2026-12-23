/* 真 Chromium + 手机触摸；不打桩改名、弹窗、存储或渲染函数。 */
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
const browser = await chromium.launch();
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:8901/index.html';
try {
 for (const oldValue of [null, '0', '1']) {
  const ctx = await browser.newContext({...devices['Pixel 7'], viewport:{width:360,height:800}});
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e=>errors.push(e.message));
  await page.addInitScript(old=>{localStorage.setItem('nd_onboarded','1'); if(old !== null) localStorage.setItem('nd_home_v11',old);},oldValue);
  await page.goto(BASE);
  await page.waitForSelector('#whroot');
  assert.equal(await page.evaluate(()=>typeof worldToggleHome), 'undefined', '双首页开关不存在');
  await page.locator('.wh-seg-b').filter({hasText:'书架'}).tap();
  await page.waitForSelector('.bw-ren');
  if(oldValue === '0'){
   /* 曾选旧首页且打开内置书，返回时仍必须走唯一首页及其书架分区。 */
   await page.locator('.bw-card').first().locator('.bw-name').tap();
   await page.waitForSelector('.runbanner');
   await page.evaluate(()=>showHomeRoute());
   await page.waitForSelector('#whroot');
   await page.locator('.wh-seg-b').filter({hasText:'书架'}).tap();
  }
  const card = page.locator('.bw-card').first();
  const original = await card.locator('.bw-name').textContent();
  const onclick = await card.getAttribute('onclick');
  const cover = card.locator('.bw-cover, .bw-cover-default');
  assert.equal(await cover.evaluate(el=>{const r=el.getBoundingClientRect();return Math.abs(r.width/r.height-3/4)<0.02;}),true,'书封始终3/4，不被HTML尺寸撑高');
  const rename = card.locator('.bw-ren').filter({hasText:/^改名$/});
  async function askRename(){
    await rename.tap();
    await page.waitForFunction(()=>{const d=document.querySelector('.cfcheck');return d && d.classList.contains('on') && !d.inert;});
  }
  await rename.scrollIntoViewIfNeeded();
  assert.equal(await rename.evaluate(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;}),true,'按钮未被遮挡');
  await askRename(); await page.waitForSelector('#cfp_in');
  assert.equal(await page.locator('#cfp_in').inputValue(),original,'弹窗原名');
  await page.locator('#cfp_in').fill('   '); await page.locator('#cfp_yes').tap();
  assert.equal(await card.locator('.bw-name').textContent(),original,'空名不修改');
  assert.equal(await page.evaluate(()=>localStorage.getItem('nd_book_names_v1')),null,'空名不落盘');
  // 弹窗退场是异步的；等旧 DOM 摘除，避免下一次 fill/tap 命中已关闭弹窗。
  await page.waitForSelector('.cfcheck',{state:'detached'});
  await askRename(); await page.locator('#cfp_in').fill('取消测试'); await page.locator('#cfp_no').tap();
  await page.waitForSelector('.cfcheck',{state:'detached'});
  assert.equal(await card.locator('.bw-name').textContent(),original,'取消不修改');
  await askRename(); await page.locator('#cfp_in').fill('回归石头记');
  assert.equal(await page.locator('#cfp_in').inputValue(),'回归石头记','提交前输入值');
  await page.locator('#cfp_yes').tap();
  await page.waitForFunction(()=>/回归石头记/.test(localStorage.getItem('nd_book_names_v1')||'')).catch(async e=>{console.error('保存诊断',await page.evaluate(()=>({input:document.querySelector('#cfp_in')?.value,closed:document.querySelector('.cfcheck')?.__closed,storage:localStorage.getItem('nd_book_names_v1'),errors:document.body.innerText.slice(-500)})));throw e;});
  assert.match(await page.evaluate(()=>localStorage.getItem('nd_book_names_v1')),/回归石头记/,'保存落盘');
  await page.waitForSelector('.bw-name',{timeout:3000});
  assert.equal(await card.locator('.bw-name').textContent(),'回归石头记','保存后仍显示书架新名');
  assert.equal(await card.getAttribute('onclick'),onclick,'书籍 id 不变');
  await page.reload();
  await page.locator('.wh-seg-b').filter({hasText:'书架'}).tap();
  await page.waitForSelector('.bw-name');
  assert.equal(await card.locator('.bw-name').textContent(),'回归石头记','刷新持久化');
  await card.locator('.bw-ren').filter({hasText:'恢复原名'}).tap();
  await page.waitForFunction(()=>{const d=document.querySelector('.cfcheck');return d && d.classList.contains('on') && !d.inert;});
  await page.locator('#cfy_yes').tap();
  assert.equal(await card.locator('.bw-name').textContent(),original,'恢复原名');
  assert.deepEqual(errors,[],'无浏览器异常');
  console.log(`PASS 唯一首页（旧配置=${oldValue}）：触摸→弹窗→空名/取消→保存→刷新→恢复`);
  await ctx.close();
 }
} finally { await browser.close(); }
