/* 蒸馏字段覆盖回归：叙事/行为字段不能只存在蒸馏包里却未登记进 LAYERS。 */
const fs = require('fs'), vm = require('vm');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log('FAIL:', n)); };
const ctx = { console }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('www/rp/prompt.js', 'utf8'), ctx);
const P = vm.runInContext('RP_PROMPT', ctx);
const all = {}; Object.values(P.LAYERS).forEach(a => a.forEach(k => all[k] = 1));
const need = ['story_role','self_cognition','belief_anchor','restraint_threshold','inner_conflict',
  'private_self','disguise_switch','cognitive_limits','decision_rules','reward_logic','emotion_model',
  'anger_triggers','social_mode','strengths','weaknesses','forbidden_behaviors','world_rule_fit',
  'rule_view','plot_restriction','background_imprint','life_experience','trauma_scar','preference_like',
  'dislike_hate','interest_claim','resource_dependence','trade_principle','anger_style','joy_style','grievance_style'];
t('新增叙事字段全部进 LAYERS', need.every(k => all[k]));
t('新增字段全部有中文 LABELS', need.every(k => P.LABELS[k]));
const meta = ['description_count','dialogue_count','thought_count','chunk_count','evidence_source','contradiction_note'];
t('计数/审计字段不进 prompt', meta.every(k => !all[k]));
/* 行为验证：字段值能渲染出来 */
const card = { fields: Object.fromEntries(need.map((k, i) => [k, '值' + i])) };
const out = P.renderFields(card, P.LAYERS.identity.concat(P.LAYERS.core, P.LAYERS.background), '', undefined);
t('renderFields 渲染缺失字段', need.every((k, i) => out.indexOf('值' + i) >= 0));
console.log(`distill_fields_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
