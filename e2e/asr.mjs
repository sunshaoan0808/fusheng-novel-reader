/* ASR real browser smoke: actual settings and chat input, no live API key. */
import { chromium, devices } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
let pass = 0, fail = 0;
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('dialog', d => d.accept());
const t = (name, ok) => { console.log(`${ok ? 'ok' : 'FAIL'}: ${name}`); ok ? pass++ : fail++; };
try {
  await page.addInitScript(() => localStorage.setItem('nd_onboarded', '1'));
  await page.goto(process.env.E2E_BASE || 'http://127.0.0.1:8936/index.html');
  await page.waitForFunction(() => typeof setNav === 'function' && typeof asrMicClick === 'function');
  await page.evaluate(() => setNav('settings', 'asr_cfg_card'));
  await page.waitForSelector('#asr_test_btn', { state: 'visible' });
  t('语音识别位于模型与接口折叠组', await page.locator('#asr_cfg_card').evaluate(e => e.closest('.settings-fold')?.dataset.fold === 'model'));
  await page.waitForFunction(() => document.getElementById('a_probe')?.textContent.includes('recognition=false'));
  t('探针显示两个布尔', await page.locator('#a_probe').evaluate(e => e.textContent.includes('onDevice=false')));
  await page.locator('#asr_test_btn').tap();
  t('桌面探针可点且优雅降级', await page.locator('#a_test_result').evaluate(e => e.textContent.includes('recognition=false')));
  await page.locator('#a_model').fill('FunAudioLLM/SenseVoiceSmall');
  await page.locator('#btn_save_asr').tap();
  t('设置保存不需要 Key', await page.evaluate(() => JSON.parse(localStorage.getItem('nd_api_cfg_v1')).asrModel === 'FunAudioLLM/SenseVoiceSmall'));
  await page.evaluate(() => chatWith('honglou_full', '林黛玉'));
  await page.waitForSelector('#opensheet.on .opitem');
  await page.locator('#opensheet.on .opitem').first().tap();
  await page.waitForSelector('#chat_in');
  await page.waitForSelector('#asrbtn');
  t('动态按钮在输入栏内且44px', await page.locator('#asrbtn').evaluate(e => {
    const r = e.getBoundingClientRect();
    return !!e.closest('.chatbar .cb-inputrow') && r.width >= 44 && r.height >= 44;
  }));
  await page.locator('#asrbtn').tap();
  t('无桥点击保持空闲', await page.locator('#asrbtn').getAttribute('data-asr-state') === 'idle');
  await page.evaluate(() => {
    window.Android = { asrAvailable: () => '{"recognition":true,"onDevice":false}', asrStart() {}, asrStop() {} };
    document.getElementById('chat_in').value = '原文';
  });
  await page.locator('#asrbtn').tap();
  t('假桥启动进入聆听', await page.locator('#asrbtn').getAttribute('data-asr-state') === 'listening');
  await page.evaluate(() => window.__asrEvent({ type: 'partial', text: '草稿' }));
  t('partial 保留已有输入', await page.locator('#chat_in').inputValue() === '原文草稿');
  await page.locator('#asrbtn').tap();
  t('停止时显示转写中', await page.locator('#asrbtn').getAttribute('data-asr-state') === 'transcribing');
  await page.evaluate(() => window.__asrEvent({ type: 'final', text: '定稿' }));
  t('final 定稿回空闲', await page.locator('#chat_in').inputValue() === '原文定稿' && await page.locator('#asrbtn').getAttribute('data-asr-state') === 'idle');
  t('输入栏无横向溢出', await page.locator('.chatbar').evaluate(e => e.getBoundingClientRect().right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1));
  t('无未捕获异常', errors.length === 0);
} finally {
  await browser.close();
}
console.log(`asr-e2e: ${pass} pass, ${fail} fail`);
process.exitCode = fail ? 1 : 0;
