/* P0 成人票年龄门控 + 点·成人票位与 RP_ADULT 联动回归（纯 Node）。 */
const fs = require('fs');
const path = require('path');
const store = Object.create(null);
global.localStorage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
global.window = {};
const WWW = path.join(__dirname, '..', 'www');
const A = require(path.join(WWW, 'rp', 'adult_ticket.js'));
const P = require(path.join(WWW, 'rp', 'points.js'));
let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log('FAIL:', n); } };

/* 年龄解析：只读、保守，不静默改 */
t('字段 age_stage 中文年龄 39 岁 => adult', A.ageInfo({ name: '张琪', fields: { age_stage: '三十九岁' } }).status === 'adult');
t('age_stage 十六岁左右 => minor', A.ageInfo({ name: '晴雯', fields: { age_stage: '十六岁左右' } }).status === 'minor');
t('少女（自陈十五岁）=> minor', A.ageInfo({ name: '黛玉', fields: { age_stage: '少女（自陈长了今年十五岁）' } }).status === 'minor');
t('成年阶段 => adult', A.ageInfo({ age_stage: '成年' }).status === 'adult');
t('青年新妇 => adult', A.ageInfo({ age_stage: '青年新妇' }).status === 'adult');
t('无年龄字段 => unknown', A.ageInfo({ name: '无年龄' }).status === 'unknown');
t('raw.age 22 => adult', A.ageInfo({ raw: { age: '22' } }).status === 'adult');
t('core_identity 内“年龄：12” => minor', A.ageInfo({ core_identity: '小学生，年龄：12' }).status === 'minor');
t('string "28岁" => adult', A.ageInfo('28岁').status === 'adult');
t('string "未成年" => minor', A.ageInfo('未成年').status === 'minor');
t('ageInfo 不改原对象', (() => { const c = { name: 'x', age: '22' }; const b = JSON.stringify(c); A.ageInfo(c); return JSON.stringify(c) === b; })());

/* 门控聚合：所有参与者都必须明确 >=18 */
const adult = { name: '甲', fields: { age_stage: '三十九岁' } };
const minor = { name: '乙', fields: { age_stage: '十五岁' } };
const unknown = { name: '丙' };
t('全部成年 => ok', A.ageGate([adult, { name: '丁', age_stage: '成年' }]).ok === true);
t('含未成年 => minor/不通过', (() => { const g = A.ageGate([adult, minor]); return !g.ok && g.status === 'minor' && g.notice.indexOf('未满 18') >= 0 && g.blocked.length === 1; })());
t('含年龄不明 => unknown/不通过', (() => { const g = A.ageGate([adult, unknown]); return !g.ok && g.status === 'unknown' && g.notice.indexOf('年龄未标明') >= 0 && g.blocked[0].name === '丙'; })());
t('空列表 => 不通过 none', A.ageGate([]).ok === false && A.ageGate([]).status === 'none');
t('群聊成员逐个门控', A.ageGate([adult, minor, unknown]).blocked.length === 2);
t('gateForSources(card/members/trav)', (() => { const g = A.gateForSources({ card: adult, members: [minor] }); return g.ok === false && g.blocked.some(x => x.name === '乙'); })());

/* 票型降级 */
const gateBad = A.ageGate([unknown]);
const gateGood = A.ageGate([adult]);
const adultTk = A.ticketPlan('dominant').find(x => x.adult);
t('成人票在门控失败时 gateTicket 降级', (() => { const x = A.gateTicket(adultTk, gateBad); return x.adult === false && x.downgraded === true && x.id === adultTk.id; })());
t('普通票不会被误标降级', (() => { const x = A.gateTicket({ id: 'ADULT-TICKET-01', adult: false }, gateBad); return x.adult === false && !x.downgraded; })());
t('buildPrompt 门控失败 => 普通票 + 年龄门控提示', (() => {
  const p = A.buildPrompt('dominant', adultTk, gateBad);
  return p.indexOf('普通票') >= 0 && p.indexOf('成人票：本轮是成年向亲密回合') < 0 && p.indexOf('【年龄门控】') >= 0 &&
    p.indexOf('不得静默改写年龄字段') >= 0 && p.indexOf('本轮禁止描写任何成人内容') >= 0;
})());
t('buildPrompt 门控通过 => 保留成人票文案', (() => {
  const p = A.buildPrompt('dominant', adultTk, gateGood);
  return p.indexOf('成人票：本轮是成年向亲密回合') >= 0 && p.indexOf('【年龄门控】') < 0;
})());
t('buildPromptForHistory 透传 gate', A.buildPromptForHistory('dominant', [], gateBad).indexOf('年龄门控') >= 0);

/* 点·成人票位闭环 */
function sampleRaw(){
  const lines = ['<point_widget version="1" updatedAt="2026-01-01T00:00:00.000Z">'];
  const labels = ['今天','明天','后天','4天后','5天后','6天后','7天后','8天后'];
  const slots = ['morning','afternoon','evening'];
  for(let i = 0; i < 8; i++){
    lines.push(`  <day id="d${i + 1}" offset="${i}" label="${labels[i]}" weather="晴" temp="22℃" locked="false">`);
    for(let s = 0; s < 3; s++){
      lines.push(`    <point slot="${slots[s]}" kind="main" adult="false" ticketId="">`);
      lines.push(`      <title>第${i + 1}天-${slots[s]}</title><text>安排 ${i}-${s}</text>`);
      lines.push('    </point>');
    }
    lines.push('  </day>');
  }
  lines.push('</point_widget>');
  return lines.join('\n');
}
const full = P.parseSchedule(sampleRaw());
const markedGood = P.markAdultTicket(full, 'dominant', gateGood);
const sumGood = P.summary(markedGood);
t('门控通过：按 RP_ADULT 票序生成成人票位', sumGood.adultPoints > 0 && markedGood.days.some(d => d.points.some(p => p.adult && /^ADULT-TICKET-/.test(p.ticketId))));
t('成人票位 ticketId 与 RP_ADULT 票序一一对应', markedGood.days.every((d, i) => d.points.filter(p => p.adult).every(p => p.ticketId === A.ticketAt('dominant', i, 14).id)));
const markedBad = P.markAdultTicket(full, 'dominant', gateBad);
t('门控失败：点日程不签发任何成人票', P.summary(markedBad).adultPoints === 0 && markedBad.days.every(d => d.points.every(p => p.adult === false && p.ticketId === '')));
const injGood = P.promptInjection(markedGood, 0);
t('promptInjection 仅对 adult:true 点附成人票标记', injGood.indexOf('成人票') >= 0 && injGood.split('\n').filter(l => l.indexOf('成人票') >= 0).every(l => l.indexOf('成人票') >= 0));
const injBad = P.promptInjection(markedBad, 0);
t('门控失败注入中无成人票位', injBad.indexOf('成人票') < 0);
const gpBad = P.buildGenerationPrompt(adult, '', { mode: 'dominant', gate: gateBad });
t('生成点日程 prompt 含年龄门控约束', gpBad.indexOf('年龄门控') >= 0 && gpBad.indexOf('adult 必须写 "false"') >= 0);
t('门控通过生成 prompt 不含年龄门控约束', P.buildGenerationPrompt(adult, '', { mode: 'dominant', gate: gateGood }).indexOf('年龄门控') < 0);

/* 接线守卫 */
const prompt = fs.readFileSync(path.join(WWW, 'rp', 'prompt.js'), 'utf8');
const chat = fs.readFileSync(path.join(WWW, 'rp', 'chat.js'), 'utf8');
const appc = fs.readFileSync(path.join(WWW, 'js', 'app_character.js'), 'utf8');
t('单聊 prompt 接线 ageGate', prompt.indexOf('ageGate(__adSubj)') >= 0 && prompt.indexOf('buildPromptForHistory(__adCfg.mode, ctx.history || [], __adGate)') >= 0);
t('穿越 prompt 接线 ageGate', chat.indexOf('ageGate(__adSubjT)') >= 0 && chat.indexOf('buildPromptForHistory(__adCfgT.mode, h, __adGateT)') >= 0);
t('穿越魂穿主角年龄从角色卡取，避免误降级普通票', chat.indexOf('trav.mode === "soul"') >= 0 && chat.indexOf('RP.findCard(trav.worldId, trav.charName)') >= 0);
const builtin = fs.readFileSync(path.join(WWW, 'rp', 'distill_builtin.js'), 'utf8');
t('剧本包成年向节奏规则注入 run.worldbook', builtin.indexOf('rulesIn') >= 0 && builtin.indexOf('成年向节奏') >= 0 && builtin.indexOf('constant: true') >= 0);
t('面板/点生成接线 ageGate 与 markAdultTicket gate', appc.indexOf('ageGate([') >= 0 && appc.indexOf('markAdultTicket(normalized, adultMode, adultGate)') >= 0 && appc.indexOf('adultPanelBind(card)') >= 0);
t('成人面板可配置 prefill', appc.indexOf('id="adultPrefill"') >= 0 && appc.indexOf('prefill: prefEl') >= 0);
t('DeepSeek 无预填自动用默认起句', chat.indexOf('__adPrefillT') >= 0 && chat.indexOf('/deepseek/i') >= 0 && chat.indexOf('我扶着鸡巴顶进去。') >= 0);

console.log(`test_adult_gate: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
