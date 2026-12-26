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
  await p.getByText(/首次分叉 event-e343/).waitFor();
  assert.equal(await snapshot(),before);
  await click('回到本次改动前');
  await click('上次对照');
  await p.getByText(/首次分叉 event-e343/).waitFor();
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.nd_simulator)[0].cost.llmCalls),0);
  console.log('PASS: mobile storyline → simulator → comparison → replay');
 }finally{await browser.close();}
})();
