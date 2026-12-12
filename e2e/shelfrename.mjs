/* 真 Chromium + 手机触摸；不打桩改名、弹窗、存储或渲染函数。 */
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
const browser = await chromium.launch();
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:8901/index.html';
try {
 for (const legacy of [false, true]) {
  const ctx = await browser.newContext({...devices['Pixel 7'], viewport:{width:360,height:800}});
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e=>errors.push(e.message));
  await page.addInitScript(old=>{localStorage.setItem('nd_onboarded','1'); if(old) localStorage.setItem('nd_home_v11','0');},legacy);
  await page.goto(BASE);
  if(!legacy) await page.locator('.wh-seg-b').filter({hasText:'书架'}).tap();
  await page.waitForSelector('.bw-ren');
  if(legacy){
   /* 曾打开内置书，再由阅读器等返回 showRuns：保留 RUN 的真实旧入口状态。 */
   await page.locator('.bw-card').first().locator('.bw-name').tap();
   await page.waitForSelector('.runbanner');
   await page.evaluate(()=>showRuns());
  }
  const card = page.locator('.bw-card').first();
  const original = await card.locator('.bw-name').textContent();
  const onclick = await card.getAttribute('onclick');
  const rename = card.locator('.bw-ren').filter({hasText:/^改名$/});
  await rename.scrollIntoViewIfNeeded();
  assert.equal(await rename.evaluate(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;}),true,'按钮未被遮挡');
  await rename.tap(); await page.waitForSelector('#cfp_in');
  assert.equal(await page.locator('#cfp_in').inputValue(),original,'弹窗原名');
  await page.locator('#cfp_in').fill('   '); await page.locator('#cfp_yes').tap();
  assert.equal(await card.locator('.bw-name').textContent(),original,'空名不修改');
  assert.equal(await page.evaluate(()=>localStorage.getItem('nd_book_names_v1')),null,'空名不落盘');
  await rename.tap(); await page.locator('#cfp_in').fill('取消测试'); await page.locator('#cfp_no').tap();
  assert.equal(await card.locator('.bw-name').textContent(),original,'取消不修改');
  await rename.tap(); await page.locator('#cfp_in').fill('回归石头记'); await page.locator('#cfp_yes').tap();
  assert.match(await page.evaluate(()=>localStorage.getItem('nd_book_names_v1')),/回归石头记/,'保存落盘');
  await page.waitForSelector('.bw-name',{timeout:3000});
  assert.equal(await card.locator('.bw-name').textContent(),'回归石头记','保存后仍显示书架新名');
  assert.equal(await card.getAttribute('onclick'),onclick,'书籍 id 不变');
  await page.reload();
  if(!legacy) await page.locator('.wh-seg-b').filter({hasText:'书架'}).tap();
  await page.waitForSelector('.bw-name');
  assert.equal(await card.locator('.bw-name').textContent(),'回归石头记','刷新持久化');
  await card.locator('.bw-ren').filter({hasText:'恢复原名'}).tap(); await page.locator('#cfy_yes').tap();
  assert.equal(await card.locator('.bw-name').textContent(),original,'恢复原名');
  assert.deepEqual(errors,[],'无浏览器异常');
  console.log(`PASS ${legacy?'旧书架（曾打开内置书）':'新首页书架'}：触摸→弹窗→空名/取消→保存→刷新→恢复`);
  await ctx.close();
 }
} finally { await browser.close(); }
