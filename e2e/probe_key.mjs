import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
await page.addInitScript(() => {
  localStorage.setItem('nd_onboarded', '1');
  localStorage.setItem('nd_llm_providers_v1', JSON.stringify([
    { id: 'p1', name: '测试厂家', base: 'https://opencode.ai/zen/go/v1', key: 'sk-SECRETKEY123456', models: ['deepseek-v4.1-flash'] },
  ]));
});
await page.goto('http://127.0.0.1:8901/index.html', { waitUntil: 'load' });
await page.waitForTimeout(600);
const probe = await page.evaluate(() => {
  const box = document.createElement('div');
  box.id = 'llm_roles_box';
  document.body.appendChild(box);
  LLM_ROLES_UI.mount(box);
  const addForm = {
    keyInBox: box.innerHTML.includes('sk-SECRETKEY123456'),
    lrKeyType: (document.getElementById('lr_key') || {}).type || null,
  };
  LLM_ROLES_UI.edit('p1');
  const editForm = {
    keyInBox: box.innerHTML.includes('sk-SECRETKEY123456'),
    lrKeyType: (document.getElementById('lr_key') || {}).type || null,
    lrKeyVal: (document.getElementById('lr_key') || {}).value || '',
    lrKeyPlaceholder: (document.getElementById('lr_key') || {}).placeholder || '',
  };
  return { addForm, editForm };
});
console.log(JSON.stringify(probe, null, 1));
await browser.close();
