// Run separately against www/ served at SIM_URL, with e2e dependencies.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch();
 try{
  const p=await browser.newPage({viewport:{width:360,height:800}});
  p.setDefaultTimeout(5000);
  p.on('pageerror',e=>console.warn(e.message));
  await p.addInitScript(()=>localStorage.nd_onboarded='1');
  await p.goto(process.env.SIM_URL);
  await p.evaluate(async()=>{await RP_LAZY.ensureRun('honglou_full');openRun('honglou_full');});
  await p.click('[data-tab=storyline]');
  const click=name=>p.getByRole('button',{name,exact:true}).click();
  await click('单变量模拟器');
  await click('林黛玉');
  await click('多心善感 → 豁达平和');
  const snapshot=()=>p.evaluate(()=>JSON.stringify([__DATA__.rp_cards.honglou_full,RP_PLOTRUN.allStates(),Object.entries(localStorage).filter(([k])=>/hist|plotrun|relation|world|wire/.test(k))]));
  const before=await snapshot();
  await click('规则快推');
  await p.getByText(/首次行动差异 event-e343/).waitFor();
  await p.getByText(/状态分叉 event-e457/).waitFor();
  await p.getByText(/对方反应：贾宝玉/).first().waitFor();
  await p.getByText(/反应状态增量/).first().waitFor();
  await p.getByText(/派生判定（非原著结局）/).first().waitFor();
  assert.equal(await snapshot(),before);
  await click('回到本次改动前');
  await click('上次对照');
  await p.getByText(/首次行动差异 event-e343/).waitFor();
  assert.equal(await snapshot(),before);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.nd_simulator)[0].cost.llmCalls),0);
  console.log('PASS: mobile storyline → simulator → comparison → replay');
  await click('关闭');
  await p.evaluate(async()=>{await RP_LAZY.ensureRun('qinganlu');openRun('qinganlu');});
  await p.click('[data-tab=storyline]');
  await click('单变量模拟器');
  await click('凌安');
  await click('随意型（对楚灵均） → 审慎型（对楚灵均）');
  const qbefore=await snapshot();
  await click('规则快推');
  await p.getByText(/状态分叉 sim-qingan-invitation-response/).waitFor();
  await p.getByText(/对方反应：楚灵均/).first().waitFor();
  await p.getByText(/沟通准备不足走向 \/ 沟通准备充分走向/).first().waitFor();
  assert.equal(await snapshot(),qbefore);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.nd_simulator_qinganlu)[0].cost.llmCalls),0);
  console.log('PASS: qingan invitation followup → reaction → terminal, isolated and free');
 }finally{await browser.close();}
})();
