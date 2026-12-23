/* 真浏览器：穿越剧情模式小助手 chat_regen -> 改动单确认 -> 真实穿越重生链 -> 原地替换。
 * 假 LLM。回归点：不再返回"当前不在聊天里"，不再提示穿越不支持定向重写。 */
import { chromium } from 'playwright';
const browser = await chromium.launch();
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n); };
const idea = '让她婉拒同行，独自去查那封信';
const oldReply = '黛玉应允，随你同行。';
const fresh = '黛玉婉拒同行，独自拆开密信，发现信上另有暗记。';
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.addInitScript(() => {
  localStorage.setItem('nd_onboarded', '1');
  localStorage.setItem('nd_api_cfg_v1', JSON.stringify({ base: 'https://llm.test/v1', key: 'test', model: 'test' }));
  localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({ typewriter: false, worldsim: false, director: false, apex: false, temporal: false, ppaMode: 'off' }));
});
const page = await ctx.newPage();
let prompts = [], results = [], errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('https://llm.test/**', async route => {
  const b = JSON.parse(route.request().postData() || '{}'), ms = b.messages || [], all = ms.map(m => m.content || '').join('\n');
  let content;
  if (all.includes('【本轮重新回复要求】')) { prompts.push(all); content = fresh; }
  else if (all.includes('[工具结果·chat_regen]')) { results.push(all); content = all.includes(fresh) ? '已经按你的思路改好：' + fresh : '未取得新正文'; }
  else content = '<tool>' + JSON.stringify({ name: 'chat_regen', args: { instruction: idea } }) + '</tool>';
  const msg = JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] });
  if (b.stream) await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: null }] }) + '\n\ndata: [DONE]\n\n' });
  else await route.fulfill({ status: 200, contentType: 'application/json', body: msg });
});
try {
  await page.goto(process.env.E2E_BASE || 'http://127.0.0.1:8901/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => typeof startChat === 'function' && typeof RP_TRAVERSE !== 'undefined');
  const travId = await page.evaluate(async () => {
    await RP_LAZY.ensureRun('honglou_full');
    const s = RP_TRAVERSE.newSession({ mode: 'soul', worldKind: 'book', worldId: 'honglou_full', worldName: '红楼梦', charName: '林黛玉', anchorTitle: '黛玉进府' });
    saveHist('nd_travchat_' + s.id, [
      { role: 'user', content: '你愿意随我同行吗？' },
      { role: 'assistant', content: '黛玉应允，随你同行。' },
    ]);
    CHAT = { mode: 'traverse', travId: s.id };
    setNav('chat');
    return s.id;
  });
  await page.waitForSelector('#chatlog', { timeout: 20000 });
  await page.waitForFunction(() => document.getElementById('chatlog') && document.getElementById('chatlog').textContent.includes('黛玉应允'));
  t('进入穿越聊天且历史已载入', await page.evaluate(id => CHAT.mode === 'traverse' && CHAT.travId === id, travId));
  await page.evaluate(() => openAssistant());
  await page.waitForFunction(() => typeof ASSISTANT !== 'undefined' && typeof RP_TOOLREG !== 'undefined');
  await page.waitForSelector('#asst_win.on #asst_in', { state: 'visible' });
  await page.waitForFunction(() => !__asstBusy);
  await page.evaluate(() => ASSISTANT.clearHistory());
  await page.fill('#asst_in', '请按我的思路重新回复：' + idea);
  await page.evaluate(() => sendAssistant());
  await page.waitForFunction(() => !__asstBusy);
  await page.waitForSelector('.asst_confirm');
  t('改动单包含具体改写思路', (await page.locator('.asst_confirm').textContent()).includes(idea));
  t('确认前保留原回复', await page.evaluate(id => getHist('nd_travchat_' + id).at(-1).content === '黛玉应允，随你同行。', travId));
  await page.locator('.asst_confirm .btn:not(.ghost)').click();
  await page.waitForFunction(() => !__asstBusy, null, { timeout: 30000 });
  const h = await page.evaluate(id => getHist('nd_travchat_' + id), travId);
  t('穿越重生请求携带改写思路', prompts.length > 0 && prompts[0].includes(idea));
  t('穿越重生不新增用户回合，原地替换新回复', h.length === 2 && h[0].content === '你愿意随我同行吗？' && h[1].content === fresh);
  t('旧回复保留候选，新候选选中', h[1].candidates?.[0] === oldReply && h[1].candidates?.[h[1].ci] === fresh);
  t('工具结果带新正文回喂助手', results.length > 0 && results[0].includes('[新回复]') && results[0].includes(fresh));
  t('工具结果不再报不在聊天里', results.length > 0 && !results[0].includes('当前不在聊天里'));
  t('助手最终汇报包含新内容', (await page.locator('#asst_msgs').textContent()).includes(fresh));
  t('无页面异常', errors.length === 0);
} catch (e) {
  fail++; console.error(e); console.log('诊断：', JSON.stringify({ prompts: prompts.length, results: results.length, errors }));
  console.log('页面：', await page.locator('body').textContent());
} finally {
  await browser.close();
  console.log(`${pass} pass, ${fail} fail`);
  process.exitCode = fail ? 1 : 0;
}
