/* RP_POINTS「点 · 每日日程」纯模块单测（纯 Node，自建 localStorage mock）。 */
const fs = require('fs');
const path = require('path');

const store = Object.create(null);
global.localStorage = {
  getItem: k => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
};
global.window = {};

const WWW = fs.existsSync(path.join(__dirname, '..', 'assets', 'www'))
  ? path.join(__dirname, '..', 'assets', 'www')
  : path.join(__dirname, '..', 'www');
const P = require(path.join(WWW, 'rp', 'points.js'));
const A = require(path.join(WWW, 'rp', 'adult_ticket.js'));

let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log('FAIL:', n); } };
const snap = v => JSON.stringify(v);
const clone = v => JSON.parse(JSON.stringify(v));
const labels = ['今天', '明天', '后天', '4天后', '5天后', '6天后', '7天后', '8天后'];
const slots = ['morning', 'afternoon', 'evening'];

function sampleRaw(){
  const lines = ['<point_widget version="1" updatedAt="2026-01-01T00:00:00.000Z">'];
  for(let i = 0; i < 8; i++){
    const kinds = i % 3 === 0 ? ['main', 'hidden', 'bond'] : ['main', 'bond', 'hidden'];
    lines.push(`  <day id="d${i + 1}" offset="${i}" label="${labels[i]}" weather="${i % 2 ? '小雨' : '晴'}" temp="${18 + i}℃" locked="false">`);
    for(let s = 0; s < 3; s++){
      lines.push(`    <point slot="${slots[s]}" kind="${kinds[s]}" adult="false" ticketId="">`);
      lines.push(`      <title>第${i + 1}天-${slots[s]}-标题</title>`);
      lines.push(`      <text>第${i + 1}天 ${slots[s]} 的具体安排 &amp; 留白</text>`);
      lines.push('    </point>');
    }
    lines.push('  </day>');
  }
  lines.push('</point_widget>');
  return lines.join('\n');
}
const fullRaw = sampleRaw();
const full = P.parseSchedule(fullRaw);

/* ── 导出、常量与存储键 ── */
{
  t('UMD 导出 window.RP_POINTS / globalThis / module.exports 同一对象',
    !!P && globalThis.RP_POINTS === P && global.window.RP_POINTS === P);
  t('常量与接口齐全',
    P.PREFIX === 'nd_rp_points_v1::' && P.VERSION === 1 && P.DAY_COUNT === 8 &&
    snap(P.SLOTS) === snap(slots) &&
    ['scopeKey', 'load', 'save', 'clear', 'emptyState', 'buildGenerationPrompt',
      'parseSchedule', 'serializeSchedule', 'lockDay', 'unlockDay', 'markAdultTicket',
      'promptInjection', 'summary'].every(k => typeof P[k] === 'function'));
  t('scopeKey 稳定格式',
    P.scopeKey('run1', '默认') === 'nd_rp_points_v1::run1::默认' &&
    P.scopeKey(null, null) === 'nd_rp_points_v1::::');
  const es = P.emptyState();
  t('emptyState 形状', es.version === 1 && Array.isArray(es.days) && es.days.length === 0 && es.updatedAt === '');
}

/* ── 8 天结构 ── */
{
  t('解析得到规范化 8 天', full.days.length === 8 && full.version === 1);
  t('offset 0..7、id/label 规范',
    full.days.every((d, i) => d.offset === i && d.id === 'd' + (i + 1) && d.label === labels[i]));
  t('每天三个 slot 顺序固定',
    full.days.every(d => d.points.length === 3 && d.points.every((p, j) => p.slot === slots[j])));
  t('点字段规范且 kind 三类保留',
    full.days.every(d => typeof d.weather === 'string' && typeof d.temp === 'string' &&
      d.locked === false && d.points.every(p =>
        typeof p.title === 'string' && typeof p.text === 'string' &&
        ['main', 'hidden', 'bond'].includes(p.kind) &&
        p.adult === false && p.ticketId === '')));
  t('天气/温度/正文 XML 实体回读', full.days[0].weather === '晴' && full.days[1].weather === '小雨' &&
    full.days[7].temp === '25℃' && full.days[0].points[0].text === '第1天 morning 的具体安排 & 留白');
  t('默认空日程为 8 天空占位', (() => {
    const e = P.createEmptySchedule();
    return e.days.length === 8 && e.days.every(d => d.points.length === 3 &&
      d.points.every(p => p.title === '' && p.text === ''));
  })());
}

/* ── 生成 prompt ── */
{
  const prompt = P.buildGenerationPrompt(
    { name: '林晚', description: '安静的旧书店店主' },
    '昨晚她收留了一只淋雨的小猫。',
    { todayLabel: '今天' }
  );
  t('生成 prompt 中文且含 point_widget 与 8 天约束',
    prompt.includes('<point_widget>') && prompt.includes('8 天') &&
    prompt.includes('4天后') && prompt.includes('8天后') &&
    prompt.includes('weather') && prompt.includes('temp'));
  t('生成 prompt 含三个时段与 main/hidden/bond',
    slots.every(s => prompt.includes(s)) &&
    ['main', 'hidden', 'bond'].every(k => prompt.includes(k)));
  t('生成 prompt 含 adult:true 标记且要求不写露骨内容',
    prompt.includes('adult:true') && /不写露骨|不写.*直白/.test(prompt) &&
    /成年人|自愿/.test(prompt));
  t('生成 prompt 带入角色与最近剧情', prompt.includes('林晚') && prompt.includes('旧书店') &&
    prompt.includes('淋雨的小猫'));
  t('生成 prompt 不含露骨器官词',
    !/阴茎|阴道|乳房|插入|性交/.test(prompt));
  t('生成 prompt 容错空参', (() => {
    const p = P.buildGenerationPrompt(null, null);
    return typeof p === 'string' && p.includes('<point_widget>');
  })());
}

/* ── 解析容错 ── */
{
  const bad = [
    '前言废话',
    '<point_widget version="1">',
    '  <day id="d1" offset="0" weather="晴" temp="20℃">',
    '    <point slot="morning" kind="main"><title>好点一</title><text>保留我</text></point>',
    '    <point slot="noon" kind="hidden"><title>坏时段</title><text>丢弃</text></point>',
    '    <point slot="afternoon" kind="weird"><title>怪种类</title><text>回退主线</text></point>',
    '    这一行是完全的坏行 <<< >>>',
    '  </day>',
    '  <day offset="1" weather="多云">',
    '    <point slot="evening"><title>缺闭合</title><text>也要保留</text>',
    '  </day>',
    '  <day offset="9" weather="坏偏移"><point slot="morning"><title>越界</title><text>忽略</text></point></day>',
    '  <day offset="2"><point slot="morning" kind="bond"><title>第三天</title><text>正常</text></point></day>',
    '</point_widget>'
  ].join('\n');
  let bs = null, threw = false;
  try { bs = P.parseSchedule(bad); } catch(e) { threw = true; }
  t('解析坏行不抛异常且保持 8 天', !threw && !!bs && bs.days.length === 8);
  t('保留坏行之前的好点', bs.days[0].points[0].title === '好点一' &&
    bs.days[0].points[0].text === '保留我');
  t('坏 slot 跳过，好 slot 仍解析', bs.days[0].points[1].title === '怪种类' &&
    bs.days[0].points[1].kind === 'main');
  t('不覆盖坏槽位占位', bs.days[0].points[2].title === '');
  t('缺闭合标签的段仍保留', bs.days[1].points[2].title === '缺闭合' &&
    bs.days[1].points[2].text === '也要保留');
  t('越界 offset 不崩溃，后续正常天保留',
    bs.days[2].points[0].title === '第三天' && bs.days[2].points[0].kind === 'bond');
  t('空输入/乱码/非文本不抛异常', (() => {
    return [null, undefined, '', 'garbage', 42, []].every(x => {
      try { const r = P.parseSchedule(x); return r && r.days.length === 8; }
      catch(e) { return false; }
    });
  })());
  t('未知 kind 回退 main、缺失 weather 为空', (() => {
    const r = P.parseSchedule('<day offset="0"><point slot="morning" kind="xxx"><title>t</title><text>x</text></point></day>');
    return r.days[0].points[0].kind === 'main' && r.days[0].weather === '';
  })());
}

/* ── 序列化回读 ── */
{
  const tricky = clone(full);
  tricky.days[0].points[0].title = '标题含 & < > " \' 符号';
  tricky.days[0].points[0].text = '正文 <tag> & 引号 "x"';
  tricky.days[3].locked = true;
  tricky.days[4].points[1].adult = true;
  tricky.days[4].points[1].ticketId = 'ADULT-TICKET-05';
  const xml = P.serializeSchedule(tricky);
  t('序列化为 point_widget 文本', typeof xml === 'string' &&
    xml.trim().startsWith('<point_widget') && xml.includes('</point_widget>') &&
    xml.includes('<day ') && xml.includes('<point '));
  const back = P.parseSchedule(xml);
  t('序列化回读 days 完全一致（含转义/锁/票）',
    snap(back.days) === snap(tricky.days));
  t('回读转义标题正确', back.days[0].points[0].title === tricky.days[0].points[0].title &&
    back.days[0].points[0].text === tricky.days[0].points[0].text &&
    back.days[3].locked === true && back.days[4].points[1].adult === true &&
    back.days[4].points[1].ticketId === 'ADULT-TICKET-05');
  t('空 state 序列化也可回读为 8 天空天',
    P.parseSchedule(P.serializeSchedule(P.emptyState())).days.length === 8);
}

/* ── 锁点不丢 ── */
{
  const s0 = P.parseSchedule(fullRaw);
  const s0snap = snap(s0);
  const s1 = P.lockDay(s0, 'd2');
  t('lockDay 返回新对象且不改原 state',
    s1 !== s0 && snap(s0) === s0snap && s0.days[1].locked === false &&
    s1.days[1].locked === true && s1.days[0].locked === false);
  const s2 = P.unlockDay(s1, 'd2');
  t('unlockDay 返回新对象且不改 s1',
    s2 !== s1 && s1.days[1].locked === true && s2.days[1].locked === false);
  t('未知 dayId 不抛且返回独立副本', (() => {
    const x = P.lockDay(s0, '不存在');
    return x !== s0 && snap(x) === snap(s0);
  })());
  const key = P.scopeKey('run-lock', '默认');
  P.save(key, s1);
  const loaded = P.load(key);
  t('锁定状态随 save/load 保留', loaded.days[1].locked === true &&
    loaded.days[1].points[0].title === s1.days[1].points[0].title);
  const changedRaw = fullRaw.replace('第2天-morning-标题', '被重排的新标题')
    .replace('第2天-morning-标题', '被重排的新标题');
  const merged = P.parseSchedule(changedRaw, s1);
  t('解析覆盖时锁定天不被重排/覆盖',
    merged.days[1].locked === true &&
    merged.days[1].points[0].title === '第2天-morning-标题' &&
    merged.days[1].points[0].text === s1.days[1].points[0].text &&
    merged.days[0].points[0].title === s1.days[0].points[0].title);
  const m2 = P.mergeSchedule(s1, P.parseSchedule(changedRaw));
  t('mergeSchedule 同样保护锁定天', m2.days[1].points[0].title === '第2天-morning-标题');
  t('锁定天通过序列化回读保留', P.parseSchedule(P.serializeSchedule(s1)).days[1].locked === true);
}

/* ── 成人票映射 ── */
{
  const clean = P.parseSchedule(fullRaw);
  const cleanSnap = snap(clean);
  const prevAdult = globalThis.RP_ADULT;
  globalThis.RP_ADULT = A;
  try {
    t('未开启模式时成人标记全 false/空', (() => {
      const x = P.markAdultTicket(clean, '');
      return x.days.every(d => d.points.every(p => p.adult === false && p.ticketId === ''));
    })());
    const mixed = P.markAdultTicket(clean, 'mixed');
    const plan = A.ticketPlan('mixed', 14).slice(0, 8);
    t('mixed 按票序前 8 位映射成人票日', (() => {
      for(let i = 0; i < 8; i++){
        const ads = mixed.days[i].points.filter(p => p.adult);
        if(plan[i].adult){
          if(ads.length !== 1) return false;
          if(ads[0].ticketId !== plan[i].id) return false;
          if(!/^ADULT-TICKET-\d\d$/.test(ads[0].ticketId)) return false;
          if(ads[0].slot !== slots[i % 3]) return false;
        } else {
          if(ads.length !== 0) return false;
          if(!mixed.days[i].points.every(p => p.ticketId === '')) return false;
        }
      }
      return true;
    })());
    t('markAdultTicket 只改 adult/ticketId 字段', (() => {
      const revert = clone(mixed);
      for(let i = 0; i < 8; i++){
        for(let j = 0; j < 3; j++){
          revert.days[i].points[j].adult = clean.days[i].points[j].adult;
          revert.days[i].points[j].ticketId = clean.days[i].points[j].ticketId;
        }
      }
      return snap(revert) === cleanSnap;
    })());
    t('markAdultTicket 不修改输入 state 且确定性可重复',
      snap(clean) === cleanSnap && snap(P.markAdultTicket(clean, 'mixed')) === snap(mixed));
    const dom = P.markAdultTicket(clean, 'dominant');
    const domPlan = A.ticketPlan('dominant', 14).slice(0, 8);
    t('dominant 映射数量与票序一致', (() => {
      let expect = 0;
      dom.days.forEach(d => { expect += d.points.filter(p => p.adult).length; });
      return domPlan.filter(x => x.adult).length > plan.filter(x => x.adult).length &&
        expect === domPlan.filter(x => x.adult).length;
    })());
    const offFromAdult = P.markAdultTicket(mixed, 'off');
    t('mode=off 全部清回 false/空', offFromAdult.days.every(d =>
      d.points.every(p => p.adult === false && p.ticketId === '')));
    t('干净 state 上 off 零变化', snap(P.markAdultTicket(clean, 'off')) === cleanSnap);
    t('不生成露骨内容（仅布尔/票号）', (() => {
      const text = P.serializeSchedule(mixed);
      return !/阴茎|阴道|乳房|插入|性交/.test(text) &&
        mixed.days.every(d => d.points.every(p => typeof p.adult === 'boolean' &&
          typeof p.ticketId === 'string'));
    })());
    globalThis.RP_ADULT = undefined;
    window.RP_ADULT = undefined;
    t('RP_ADULT 不存在时安全降级全 false/空', (() => {
      const x = P.markAdultTicket(clean, 'mixed');
      return x.days.every(d => d.points.every(p => p.adult === false && p.ticketId === ''));
    })());
    globalThis.RP_ADULT = { ticketPlan: () => { throw new Error('boom'); } };
    t('RP_ADULT.ticketPlan 抛错/不可用容错', (() => {
      const x = P.markAdultTicket(clean, 'dominant');
      return x.days.every(d => d.points.every(p => p.adult === false && p.ticketId === ''));
    })());
  } finally {
    globalThis.RP_ADULT = prevAdult;
    window.RP_ADULT = prevAdult;
  }
}

/* ── prompt 注入摘要 ── */
{
  t('空状态注入为空串', P.promptInjection(P.emptyState()) === '' &&
    P.promptInjection(null) === '' && P.promptInjection(undefined) === '');
  t('全空占位日程注入为空串', P.promptInjection(P.createEmptySchedule()) === '');
  const st = P.parseSchedule(fullRaw);
  st.days[0].truth = '秘密真相-不应注入';
  st.days[0].points[0].truth = '私密真相-不应注入';
  const inj = P.promptInjection(st);
  t('注入摘要非空且最多 5 条点', typeof inj === 'string' && inj.length > 0 &&
    inj.split('\n').filter(l => l.startsWith('- ')).length <= 5 &&
    inj.split('\n').filter(l => l.startsWith('- ')).length === 5);
  t('注入摘要含当前天天气与点内容', inj.includes('今天') && inj.includes('晴') &&
    inj.includes('第1天-morning-标题'));
  t('注入摘要不含 truth 私密字段', !inj.includes('秘密真相') && !inj.includes('私密真相'));
  const inj2 = P.promptInjection(st, '4天后');
  t('todayLabel 可指定起始天', inj2.includes('4天后') && !inj2.split('\n')[1].includes('今天'));
  const inj3 = P.promptInjection(st, 3);
  t('todayLabel 支持数字 offset', inj3.includes('4天后'));
  t('注入摘要不含露骨词', !/阴茎|阴道|乳房|插入|性交/.test(inj));
}

/* ── summary ── */
{
  const es = P.summary(P.emptyState());
  t('空状态 summary 全 0 且 text 空',
    es.days === 0 && es.points === 0 && es.adultPoints === 0 && es.locked === 0 && es.text === '');
  const st = P.parseSchedule(fullRaw);
  let sm = P.summary(st);
  t('满日程 summary 8 天 24 点 0 成人票 0 锁定',
    sm.days === 8 && sm.points === 24 && sm.adultPoints === 0 && sm.locked === 0 &&
    typeof sm.text === 'string' && sm.text.length > 0);
  const prev = globalThis.RP_ADULT;
  globalThis.RP_ADULT = A;
  const marked = P.lockDay(P.markAdultTicket(st, 'mixed'), 'd1');
  globalThis.RP_ADULT = prev;
  sm = P.summary(marked);
  const expectedAdults = A.ticketPlan('mixed', 14).slice(0, 8).filter(x => x.adult).length;
  t('summary 统计成人票与锁定', sm.days === 8 && sm.points === 24 &&
    sm.adultPoints === expectedAdults && sm.locked === 1 &&
    sm.text.includes('8 天'));
}

/* ── 存储容错 ── */
{
  const key = P.scopeKey('run-x', '对话');
  P.clear(key);
  t('缺失 key load 返回空状态', (() => {
    const x = P.load(key);
    return x.version === 1 && Array.isArray(x.days) && x.days.length === 0;
  })());
  localStorage.setItem(key, '{坏 JSON');
  t('坏 JSON load 返回空状态', P.load(key).days.length === 0);
  localStorage.setItem(key, JSON.stringify({ version: 1, days: '不是数组' }));
  t('days 非数组 load 返回空状态', P.load(key).days.length === 0);
  localStorage.setItem(key, JSON.stringify([1, 2, 3]));
  t('根非对象数组 load 返回空状态', P.load(key).days.length === 0);
  localStorage.setItem(key, JSON.stringify(null));
  t('null load 返回空状态', P.load(key).days.length === 0);
  const st = P.parseSchedule(fullRaw);
  const saved = P.save(key, st);
  t('save 返回带 updatedAt 的规范状态', saved.updatedAt.length > 0 && saved.days.length === 8);
  const loaded = P.load(key);
  t('save/load 8 天完整回读', snap(loaded.days) === snap(saved.days));
  P.clear(key);
  t('clear 后 load 返回空状态', P.load(key).days.length === 0 && localStorage.getItem(key) === null);
  t('save/load 非法 state 不抛', (() => {
    const k2 = P.scopeKey('run-bad', 'x');
    try { P.save(k2, null); return P.load(k2).days.length === 0; }
    catch(e) { return false; }
  })());
}

console.log('points:', pass, 'pass,', fail, 'fail');
if (fail) process.exit(1);
