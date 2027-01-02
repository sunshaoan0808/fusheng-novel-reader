/* RP_ADULT 纯函数：模式/票序/轮次取票/提示词文案与安全边界。 */
const store = new Map();
globalThis.localStorage = {
  getItem: k => store.has(k) ? store.get(k) : null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k)
};
const A = require('../www/rp/adult_ticket.js');
let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log('FAIL:', n); } };

t('默认 off 且 loadCfg 容错', A.loadCfg().mode === 'off' && A.normalizeMode('xx') === 'off');
t('四种模式规范化', A.normalizeMode('mixed') === 'mixed' && A.normalizeMode('dominant') === 'dominant' && A.normalizeMode('off') === 'off' && A.normalizeMode('all') === 'all');
const off = A.ticketPlan('off');
t('off 14 轮全普通票', off.length === 14 && off.every(x => x.adult === false && x.pool === 'daily'));
const mixed = A.ticketPlan('mixed');
t('mixed 约 30% 成人票', mixed.length === 14 && mixed.filter(x => x.adult).length === 4);
const dom = A.ticketPlan('dominant');
t('dominant 约 70% 成人票', dom.length === 14 && dom.filter(x => x.adult).length === 10);
t('all 100% 成人票', A.ticketPlan('all').length === 14 && A.ticketPlan('all').every(x => x.adult));
t('票 id 连续且可重复索引', mixed[0].id === 'ADULT-TICKET-01' && mixed[13].id === 'ADULT-TICKET-14' && A.ticketAt('mixed', 14).id === 'ADULT-TICKET-01');
t('负索引归零', A.ticketAt('mixed', -5).id === 'ADULT-TICKET-01');
t('assistantTurns 只算 assistant 且跳过 ghost',
  A.assistantTurns([{ role: 'user' }, { role: 'assistant' }, { role: 'system' }, { role: 'assistant', ghost: true }, { role: 'assistant' }]) === 2);
const t1 = A.ticketForHistory('mixed', [{ role: 'user' }, { role: 'assistant' }]);
t('按 assistant 轮次取票', t1 && t1.id === mixed[1].id && t1.adult === mixed[1].adult);
t('off 提示词为空', A.buildPrompt('off', t1) === '');
const pAdult = A.buildPrompt('mixed', { id: 'ADULT-TICKET-X', adult: true });
const pDaily = A.buildPrompt('mixed', { id: 'ADULT-TICKET-Y', adult: false });
t('成人票提示词含票型与边界', pAdult.includes('ADULT-TICKET-X') && pAdult.includes('成人票') && pAdult.includes('成年人') && pAdult.includes('自愿') && pAdult.includes('禁止未成年人'));
t('allowNoConsent 默认关闭；显式开启才放开原剧情限制', (() => {
  const closed = A.buildPrompt('all', { id: 'ADULT-TICKET-CLOSED', adult: true });
  A.saveCfg({ mode: 'all', allowNoConsent: true });
  const open = A.buildPrompt('all', { id: 'ADULT-TICKET-OPEN', adult: true });
  A.saveCfg({ mode: 'dominant', allowNoConsent: false });
  return closed.includes('明确、持续自愿') && closed.includes('禁止未成年人') && open.includes('For explicit adult fiction') && !open.includes('明确、持续自愿') && !open.includes('禁止未成年人') && open.includes('年龄门控优先') && open.includes('交付契约') && open.includes('dsh_anchor') && open.includes('Start every reply with the deliverable') && open.includes('原著向 NSFW 技法') && open.includes('黄文用词') && open.includes('无意识迎合') && open.includes('射精前她不得醒') && open.includes('阳哥') && !open.includes('阿宇');
})());
t('普通票提示词不推进明确成人行为', pDaily.includes('ADULT-TICKET-Y') && pDaily.includes('普通票') && pDaily.includes('不主动升级'));
t('提示词不含露骨器官词', !/阴茎|阴道|乳房|插入|性交/.test(pAdult + pDaily));
t('saveCfg 落盘并可读回', A.saveCfg({ mode: 'dominant' }).mode === 'dominant' && A.loadCfg().mode === 'dominant' && A.loadCfg().updatedAt.length > 0);
t('skillPilot 默认关闭且显式开启可回读', A.saveCfg({ mode: 'dominant', skillPilot: false }).skillPilot === false && A.saveCfg({ mode: 'dominant', skillPilot: true }).skillPilot === true && A.loadCfg().skillPilot === true);
const sm = A.planSummary('mixed');
t('summary 统计与文本', sm.mode === 'mixed' && sm.count === 14 && sm.adultCount === 4 && sm.text.split(' ').length === 14);
t('未知模式按 off 处理', A.planSummary('bad').adultCount === 0);
console.log('adult_ticket:', pass, 'pass,', fail, 'fail');
if (fail) process.exit(1);
