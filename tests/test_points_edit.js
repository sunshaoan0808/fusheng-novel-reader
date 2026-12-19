/* RP_POINTS 手动编辑 / 跨天推进 / 当前天 纯函数单测（纯 Node）。 */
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

let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log('FAIL:', n); } };
const snap = v => JSON.stringify(v);
const clone = v => JSON.parse(JSON.stringify(v));
const labels = ['今天', '明天', '后天', '4天后', '5天后', '6天后', '7天后', '8天后'];
const slots = ['morning', 'afternoon', 'evening'];

function fullSchedule(){
  const s = P.createEmptySchedule();
  s.days.forEach((d, i) => {
    d.weather = '晴';
    d.temp = (18 + i) + '℃';
    d.points.forEach((p, j) => {
      p.title = `D${i + 1}-${slots[j]}-标题`;
      p.text = `D${i + 1}-${slots[j]}-正文`;
      p.kind = ['main', 'hidden', 'bond'][j];
    });
  });
  return s;
}

/* ── 接口与旧字段兼容 ── */
{
  t('新增纯函数全部导出',
    ['editPoint', 'editDay', 'setCurrentDay', 'currentDay', 'advanceDays']
      .every(k => typeof P[k] === 'function'));
  t('emptyState / createEmptySchedule 默认 currentIndex 为 0',
    P.emptyState().currentIndex === 0 && P.createEmptySchedule().currentIndex === 0 &&
    P.currentDay(P.emptyState()) === 0 && P.currentDay(P.createEmptySchedule()) === 0);
}

/* ── editPoint 标题/正文/kind ── */
{
  const s0 = fullSchedule();
  const s0snap = snap(s0);
  const s1 = P.editPoint(s0, 'd1', 'morning', {
    title: '  新标题  ',
    text: '新正文\n第二行',
    kind: 'hidden'
  });
  t('editPoint 返回新 state 且不改输入',
    !!s1 && s1 !== s0 && snap(s0) === s0snap &&
    s0.days[0].points[0].title === 'D1-morning-标题');
  t('editPoint 修改指定天指定 slot 的标题/正文/kind',
    s1.days[0].points[0].title === '新标题' &&
    s1.days[0].points[0].text === '新正文\n第二行' &&
    s1.days[0].points[0].kind === 'hidden' &&
    s1.days[0].points[1].title === 'D1-afternoon-标题');
  t('editPoint 支持按 label 定位天',
    P.editPoint(s0, '明天', 'evening', { title: '按标签' }).days[1].points[2].title === '按标签');
  const longTitle = '标'.repeat(200);
  const longText = '文'.repeat(900);
  const clipped = P.editPoint(s0, 'd1', 'afternoon', { title: longTitle, text: longText });
  const cp = clipped.days[0].points[1];
  t('editPoint title 按 MAX_TITLE=80 截断',
    cp.title.length === 80 && cp.title.endsWith('…') &&
    cp.title === longTitle.slice(0, 79) + '…');
  t('editPoint text 按 MAX_TEXT=500 截断',
    cp.text.length === 500 && cp.text.endsWith('…') &&
    cp.text === longText.slice(0, 499) + '…');
  t('editPoint kind 合法值 main/hidden/bond 均接受',
    ['main', 'hidden', 'bond'].every(k =>
      P.editPoint(s0, 'd1', 'morning', { kind: k }).days[0].points[0].kind === k));
  const badKind = P.editPoint(s0, 'd1', 'morning', { kind: 'xxx', title: '不应生效' });
  t('editPoint kind 非法返回 null 且不改输入',
    badKind === null && snap(s0) === s0snap);
  const pAdult = P.editPoint(s0, 'd1', 'morning', {
    title: '手改',
    adult: true,
    ticketId: 'ADULT-TICKET-99'
  });
  t('editPoint 忽略 adult/ticketId，防手改绕过成人标记',
    pAdult.days[0].points[0].adult === false &&
    pAdult.days[0].points[0].ticketId === '' &&
    pAdult.days[0].points[0].title === '手改');
  const markedSource = clone(s0);
  markedSource.days[0].points[1].adult = true;
  markedSource.days[0].points[1].ticketId = 'ADULT-TICKET-01';
  const afterEdit = P.editPoint(markedSource, 'd1', 'afternoon', {
    title: '保留票', adult: false, ticketId: ''
  });
  t('editPoint 不改变既有 adult/ticketId',
    afterEdit.days[0].points[1].adult === true &&
    afterEdit.days[0].points[1].ticketId === 'ADULT-TICKET-01');
  const locked = P.lockDay(s0, 'd1');
  const lockedSnap = snap(locked);
  t('editPoint 锁定天拒绝修改返回 null 且不改输入',
    P.editPoint(locked, 'd1', 'morning', { title: '不能改' }) === null &&
    P.editPoint(locked, 'd1', 'morning', { kind: 'bad' }) === null &&
    snap(locked) === lockedSnap);
  t('editPoint 非锁定天的编辑不影响锁定天',
    P.editPoint(locked, 'd2', 'morning', { title: '可改' }).days[1].points[0].title === '可改' &&
    locked.days[0].locked === true);
  t('editPoint 坏参数返回 null 不抛异常',
    [null, undefined, 12, [], {}].every(v => {
      try { return P.editPoint(v, 'd1', 'morning', { title: 'x' }) === null; }
      catch(e) { return false; }
    }) &&
    P.editPoint(s0, '不存在', 'morning', { title: 'x' }) === null &&
    P.editPoint(s0, 'd1', 'noon', { title: 'x' }) === null &&
    P.editPoint(s0, 'd1', 'morning', null) === null &&
    P.editPoint(s0, 'd1', 'morning', 'bad') === null);
}

/* ── editDay 天气/温度 ── */
{
  const s0 = fullSchedule();
  const s0snap = snap(s0);
  const s1 = P.editDay(s0, 'd1', { weather: '  多云  ', temp: ' 23℃ ' });
  t('editDay 修改天气/温度且不改输入',
    s1 !== s0 && snap(s0) === s0snap &&
    s1.days[0].weather === '多云' && s1.days[0].temp === '23℃' &&
    s1.days[0].points[0].title === 'D1-morning-标题' &&
    s1.days[0].locked === false);
  const longW = '雨'.repeat(100);
  const longT = '温'.repeat(100);
  const clipped = P.editDay(s0, 'd1', { weather: longW, temp: longT });
  t('editDay weather/temp 截断到 40 字符',
    clipped.days[0].weather.length === 40 && clipped.days[0].temp.length === 40);
  const ignoresOther = P.editDay(s0, 'd1', {
    weather: '晴', temp: '20℃', locked: true, title: '不应改', adult: true
  });
  t('editDay 忽略 weather/temp 之外的字段',
    ignoresOther.days[0].locked === false &&
    ignoresOther.days[0].points[0].adult === false &&
    ignoresOther.days[0].points[0].title === 'D1-morning-标题');
  const locked = P.lockDay(s0, 'd2');
  const lockedSnap = snap(locked);
  t('editDay 锁定天拒绝修改返回 null 且不改输入',
    P.editDay(locked, 'd2', { weather: '雪' }) === null &&
    snap(locked) === lockedSnap);
  t('editDay 坏参数返回 null 不抛异常',
    P.editDay(null, 'd1', { weather: '晴' }) === null &&
    P.editDay(s0, '不存在', { weather: '晴' }) === null &&
    P.editDay(s0, 'd1', null) === null &&
    P.editDay(s0, 'd1', []) === null);
}

/* ── currentDay / setCurrentDay / 序列化兼容 ── */
{
  const s0 = fullSchedule();
  const s0snap = snap(s0);
  const s1 = P.setCurrentDay(s0, 3);
  t('setCurrentDay 返回新 state 且不改输入',
    s1 !== s0 && snap(s0) === s0snap && s1.currentIndex === 3 && P.currentDay(s1) === 3);
  t('currentDay/setCurrentDay clamp 到 0..7',
    P.currentDay({ currentIndex: -5 }) === 0 &&
    P.currentDay({ currentIndex: 99 }) === 7 &&
    P.setCurrentDay(s0, -2).currentIndex === 0 &&
    P.setCurrentDay(s0, 100).currentIndex === 7 &&
    P.setCurrentDay(s0, 7).currentIndex === 7 &&
    P.setCurrentDay(s0, 'abc').currentIndex === 0);
  const oldState = clone(s0);
  delete oldState.currentIndex;
  t('旧 state 无 currentIndex 时 currentDay 默认 0',
    P.currentDay(oldState) === 0 && P.summary(oldState).currentIndex === 0);
  const xml = P.serializeSchedule(s1);
  t('序列化包含 currentIndex 属性', xml.includes('currentIndex="3"'));
  const back = P.parseSchedule(xml);
  t('解析保留 currentIndex 且 days 不变',
    back.currentIndex === 3 && snap(back.days) === snap(s1.days));
  const legacyText = '<point_widget version="1" updatedAt="2026-01-01T00:00:00.000Z">\n' +
    '  <day id="d1" offset="0" label="今天" weather="晴" temp="22℃" locked="false">\n' +
    '    <point slot="morning" kind="main" adult="false" ticketId="">\n' +
    '      <title>旧标题</title><text>旧正文</text>\n' +
    '    </point>\n  </day>\n</point_widget>';
  const legacyParsed = P.parseSchedule(legacyText);
  t('旧 point_widget 无 currentIndex 兼容为 0',
    legacyParsed.currentIndex === 0 && legacyParsed.days.length === 8 &&
    legacyParsed.days[0].points[0].title === '旧标题');
  const legacyJson = clone(s0);
  delete legacyJson.currentIndex;
  t('旧 JSON state 归一化兼容 currentIndex=0',
    P.normalizeState(legacyJson).currentIndex === 0 &&
    P.parseSchedule(legacyJson).currentIndex === 0);
  t('解析新文本缺 currentIndex 时继承 baseState.currentIndex',
    P.parseSchedule(legacyText, s1).currentIndex === 3);
  const key = P.scopeKey('run-ci', '对话');
  P.save(key, s1);
  const loaded = P.load(key);
  t('save/load 保留 currentIndex',
    loaded.currentIndex === 3 && loaded.days[0].points[0].title === s1.days[0].points[0].title);
  P.clear(key);
}

/* ── summary ── */
{
  const s0 = fullSchedule();
  const sm0 = P.summary(s0);
  t('summary 旧字段保持不变并新增 currentIndex',
    sm0.days === 8 && sm0.points === 24 && sm0.adultPoints === 0 && sm0.locked === 0 &&
    typeof sm0.text === 'string' && sm0.currentIndex === 0);
  const s1 = P.lockDay(P.setCurrentDay(s0, 4), 'd1');
  const sm1 = P.summary(s1);
  t('summary 反映当前天与锁定统计',
    sm1.currentIndex === 4 && sm1.locked === 1 && sm1.days === 8 && sm1.points === 24);
  t('空 state summary 含 currentIndex=0 且旧字段不变',
    P.summary(P.emptyState()).currentIndex === 0 &&
    P.summary(null).currentIndex === 0 &&
    P.summary(null).text === '');
}

/* ── advanceDays 跨天推进 ── */
{
  const s0 = P.setCurrentDay(fullSchedule(), 5);
  const s0snap = snap(s0);
  const s1 = P.advanceDays(s0, 1);
  t('advanceDays 默认推进 1 天且不改输入',
    !!s1 && s1 !== s0 && snap(s0) === s0snap &&
    snap(P.advanceDays(s0, 1).days) === snap(s1.days));
  t('advanceDays 后仍 8 天、offset/id/label 正确',
    s1.days.length === 8 &&
    s1.days.every((d, i) => d.offset === i && d.id === 'd' + (i + 1) && d.label === labels[i] &&
      d.points.length === 3 && d.points.every((p, j) => p.slot === slots[j])));
  t('advanceDays 移除第一天，其余整体前移，末尾补空白',
    s1.days[0].points[0].title === 'D2-morning-标题' &&
    s1.days[6].points[2].title === 'D8-evening-标题' &&
    s1.days[7].points.every(p => p.title === '' && p.text === '') &&
    s1.days[7].weather === '' && s1.days[7].locked === false);
  t('advanceDays 同步前移 currentIndex 并更新 updatedAt',
    s1.currentIndex === 4 && typeof s1.updatedAt === 'string' && s1.updatedAt.length > 0);
  const s2 = P.advanceDays(s0, 2);
  t('advanceDays(s,2) 移除前两天并补两个空白天',
    s2.days[0].points[0].title === 'D3-morning-标题' &&
    s2.days[5].points[0].title === 'D8-morning-标题' &&
    s2.days[6].points.every(p => p.title === '') &&
    s2.days[7].points.every(p => p.title === '') &&
    s2.currentIndex === 3);
  t('advanceDays 保留 moved 天的天气温度与点内容',
    s2.days[0].weather === '晴' && s2.days[0].temp === '20℃' &&
    s2.days[0].points[1].kind === 'hidden');
  t('advanceDays(s,0) 保持顺序且仍 8 天',
    snap(P.advanceDays(s0, 0).days) === snap(s0.days));
}

/* ── advanceDays 锁天策略 ── */
{
  const base = fullSchedule();
  // 锁定在保留区间内（offset>=n）：随推进正常前移并保留 locked
  const lockD2 = P.lockDay(base, 'd2');
  const a1 = P.advanceDays(lockD2, 1);
  t('锁定天在保留区间内随推进前移且 locked 保留',
    a1.days.length === 8 && a1.days[0].locked === true &&
    a1.days[0].points[0].title === 'D2-morning-标题' &&
    a1.days[1].locked === false);
  // 锁定被移除的前缀天：不丢失，顺延到尾部空位，仍保持 8 天
  const lockD1 = P.lockDay(base, 'd1');
  const lockD1Snap = snap(lockD1);
  const b1 = P.advanceDays(lockD1, 1);
  t('被移除的锁定天不丢失，顺延到尾部且仍为 8 天',
    snap(lockD1) === lockD1Snap && b1.days.length === 8 &&
    b1.days[7].locked === true && b1.days[7].offset === 7 && b1.days[7].label === '8天后' &&
    b1.days[7].points[0].title === 'D1-morning-标题' &&
    b1.days[0].points[0].title === 'D2-morning-标题' &&
    b1.days[6].points[0].title === 'D8-morning-标题');
  // 前 n 天多个锁定：按原顺序顺延到尾部空位
  const lock12 = P.lockDay(P.lockDay(base, 'd1'), 'd2');
  const b2 = P.advanceDays(lock12, 2);
  t('多个被移除的锁定天按顺序顺延到尾部空位',
    b2.days.length === 8 &&
    b2.days[0].points[0].title === 'D3-morning-标题' &&
    b2.days[5].points[0].title === 'D8-morning-标题' &&
    b2.days[6].locked === true && b2.days[6].points[0].title === 'D1-morning-标题' &&
    b2.days[7].locked === true && b2.days[7].points[0].title === 'D2-morning-标题' &&
    b2.days.every((d, i) => d.offset === i && d.label === labels[i] && d.id === 'd' + (i + 1)));
  // 混合：只锁前缀中的一天，其余前缀天丢弃并用空白补齐尾部空位
  const onlyD2 = P.lockDay(base, 'd2');
  const b2mix = P.advanceDays(onlyD2, 2);
  t('前缀仅部分锁定时空白补足剩余尾部空位',
    b2mix.days.length === 8 &&
    b2mix.days[5].points[0].title === 'D8-morning-标题' &&
    b2mix.days[6].locked === true && b2mix.days[6].points[0].title === 'D2-morning-标题' &&
    b2mix.days[7].locked === false &&
    b2mix.days[7].points.every(p => p.title === '') &&
    b2mix.days[0].points[0].title === 'D3-morning-标题');
  // 极端：8 天全锁定，推进不会丢任何天，窗口仍为 8 天（轮转占满，无空白新天）
  let allLocked = fullSchedule();
  allLocked.days.forEach((d, i) => { allLocked = P.lockDay(allLocked, 'd' + (i + 1)); });
  const c = P.advanceDays(allLocked, 1);
  const titles = c.days.map(d => d.points[0].title);
  t('8 天全锁定时推进仍为 8 天且不丢任何锁定安排（容量上限轮转）',
    c.days.length === 8 && c.days.every(d => d.locked === true) &&
    titles.includes('D1-morning-标题') && titles.includes('D8-morning-标题') &&
    titles[0] === 'D2-morning-标题' && titles[7] === 'D1-morning-标题' &&
    new Set(titles).size === 8);
  const d8 = P.advanceDays(P.lockDay(base, 'd3'), 8);
  t('推进 8 天只保留锁定天，其余补空白且仍 8 天',
    d8.days.length === 8 && d8.currentIndex === 0 &&
    d8.days[0].locked === true && d8.days[0].points[0].title === 'D3-morning-标题' &&
    d8.days[1].locked === false && d8.days[1].points.every(p => p.title === ''));
  t('advanceDays 坏参数不抛异常且非法 state 返回 null',
    P.advanceDays(null, 1) === null && P.advanceDays(undefined) === null &&
    P.advanceDays('bad', 1) === null &&
    (() => {
      try {
        const x = P.advanceDays(base, 'bad');
        const y = P.advanceDays(base, -3);
        const z = P.advanceDays(base, 99);
        return x.days.length === 8 && y.days.length === 8 && z.days.length === 8 &&
          snap(x.days) === snap(base.days);
      } catch(e) { return false; }
    })());
}

/* ── promptInjection 当前天 + 未来 5 天 ── */
{
  function setDayContent(s, prefix){
    s.days.forEach((d, i) => d.points.forEach((p, j) => {
      p.title = `${prefix}-D${i + 1}-${slots[j]}`;
      p.text = `正文${i + 1}-${slots[j]}`;
    }));
    return s;
  }
  const s = setDayContent(fullSchedule(), '注入');
  s.days[2].weather = '多云';
  t('promptInjection 空状态仍为空串',
    P.promptInjection(P.emptyState()) === '' &&
    P.promptInjection(null) === '' &&
    P.promptInjection(undefined) === '' &&
    P.promptInjection(P.createEmptySchedule()) === '');
  const oldState = clone(s);
  delete oldState.currentIndex;
  const legacyInj = P.promptInjection(oldState);
  t('旧 state 无 currentIndex 时按 0 注入（兼容旧行为）',
    legacyInj.includes('今天') && legacyInj.includes('注入-D1-morning') &&
    legacyInj.split('\n').filter(l => l.startsWith('- ')).length === 5 &&
    !legacyInj.includes('注入-D3-'));
  const cur = P.setCurrentDay(s, 2);
  const curSnap = snap(cur);
  const inj = P.promptInjection(cur);
  const lines = inj.split('\n').filter(l => l.startsWith('- '));
  t('promptInjection 按 currentIndex 从当前天（offset2）起注入且不改输入',
    snap(cur) === curSnap && lines.length === 5 &&
    inj.includes('后天') && inj.includes('多云') && inj.includes('注入-D3-morning') &&
    !inj.includes('今天') && !inj.includes('明天') && !inj.includes('注入-D1-') &&
    !inj.includes('注入-D2-'));
  t('promptInjection 当前天 + 未来 5 天窗口内最多 5 条',
    lines.every(l => /D(3|4|5|6|7|8)-/.test(l)) &&
    lines.filter(l => l.includes('D3-')).length >= 1);
  const atLast = P.setCurrentDay(s, 7);
  const lastInj = P.promptInjection(atLast);
  t('promptInjection 当前天为最后一天时不越界，只取当天内容',
    lastInj.includes('8天后') && lastInj.includes('注入-D8-') &&
    !lastInj.includes('注入-D7-') &&
    lastInj.split('\n').filter(l => l.startsWith('- ')).length === 3);
  const override = P.promptInjection(cur, 4);
  t('promptInjection 传入 index 可覆盖 currentIndex',
    override.includes('5天后') && override.includes('注入-D5-') &&
    !override.includes('注入-D3-') && !override.includes('后天'));
  const byLabel = P.promptInjection(s, '4天后');
  t('promptInjection 兼容旧 label 起始天参数',
    byLabel.includes('4天后') && byLabel.includes('注入-D4-') && !byLabel.includes('今天'));
  t('promptInjection 坏参数不抛异常',
    (() => {
      try {
        return P.promptInjection(s, '不存在') === P.promptInjection(s, 0) &&
          P.promptInjection(s, 999).includes('8天后') &&
          P.promptInjection({ days: 'bad' }) === '';
      } catch(e) { return false; }
    })());
  const st = clone(s);
  st.days[0].truth = '秘密真相-不应注入';
  st.days[0].points[0].truth = '私密真相-不应注入';
  const noTruth = P.promptInjection(st);
  t('promptInjection 仍不注入 truth 字段',
    !noTruth.includes('秘密真相') && !noTruth.includes('私密真相'));
}

console.log('points_edit:', pass, 'pass,', fail, 'fail');
if (fail) process.exit(1);
