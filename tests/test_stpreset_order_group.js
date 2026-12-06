const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
/* prompt_order 多组选择回归（2026-12-06 天琴座 V2 实测驱动）：
 * 导出文件可含多组 order（每角色一组）。旧逻辑只看第一组且 80% 覆盖门
 * 让两组都不采用，天琴座 144 条只启用 12 条。新逻辑：选覆盖最多的一组
 * （并列优先 character_id 100001）；覆盖>=80% 走旧语义（未入组保留原始
 * 启用）；覆盖<80% 但组内>=30 条时按主配置组语义（未入组禁用）；
 * 只有十几条的残缺组不采用。 */
function mkCtx(){
const store = {};
const localStorage = {
getItem: (k)=> (k in store ? store[k] : null),
setItem: (k, v)=>{ store[k] = String(v); },
removeItem: (k)=>{ delete store[k]; },
};
const ctx = {console, localStorage};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for(const f of ["rp/prompt.js", "rp/preset.js", "rp/cardimport.js"]){
vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}
return ctx;
}
let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };
const run = (ctx, code)=> vm.runInContext(code, ctx);

function mkPrompts(n, enabledFlags){
const arr = [];
for(let i = 0; i < n; i++){
arr.push({name: "条目" + i, identifier: "id" + i, content: "内容" + i,
role: "system", enabled: enabledFlags ? enabledFlags[i] : true});
}
return arr;
}
function parse(ctx, obj){
return run(ctx, "RP_PRESET.parseFile(" + JSON.stringify(JSON.stringify(obj)) + ")");
}

/* A) 天琴座型：小残留组在前 + 主配置组在后（主组覆盖 32/50=64%，
 * 未达 80% 旧门，但组内 32 条 >= 30 走主配置组语义：未入组禁用） */
{
const ctx = mkCtx();
const prompts = mkPrompts(50, null);
const main = [];
for(let i = 0; i < 32; i++) main.push({identifier: "id" + i, enabled: i < 20});
const obj = {name: "双组", prompts: prompts, prompt_order: [
{character_id: 100000, order: [{identifier: "id0", enabled: true}, {identifier: "id1", enabled: true}, {identifier: "id2", enabled: false}]},
{character_id: 100001, order: main},
]};
const r = parse(ctx, obj);
t("A parse ok", r.ok === true);
const en = r.preset.prompts.filter(p=>p.enabled);
t("A 选主组而非残留组（启用数=20）", en.length === 20);
t("A 未入组条目禁用", r.preset.prompts.filter(p=>parseInt(p.identifier.slice(2), 10) >= 32 && p.enabled).length === 0);
t("A 组内禁用保持禁用", r.preset.prompts.some(p=>p.identifier === "id25" && p.enabled === false));
t("A 排序按主组（首条 id0）", r.preset.prompts[0].identifier === "id0");
}

/* B) 只有残缺小：不采用，原始启用全保留 */
{
const ctx = mkCtx();
const obj = {name: "残留组", prompts: mkPrompts(40, null), prompt_order: [
{character_id: 100000, order: [0,1,2,3,4].map(i=>({identifier: "id" + i, enabled: false}))},
]};
const r = parse(ctx, obj);
t("B parse ok", r.ok === true);
t("B 残缺组不采用（启用仍 40）", r.preset.prompts.filter(p=>p.enabled).length === 40);
}

/* C) 旧路径：单组覆盖 >=80%，未入组保留原始启用 */
{
const ctx = mkCtx();
const flags = []; for(let i = 0; i < 10; i++) flags.push(true);
const order = [];
for(let i = 0; i < 9; i++) order.push({identifier: "id" + i, enabled: i < 5});
const obj = {name: "旧路径", prompts: mkPrompts(10, flags), prompt_order: [
{character_id: 100001, order: order},
]};
const r = parse(ctx, obj);
t("C parse ok", r.ok === true);
t("C 组内启用=5", r.preset.prompts.filter(p=>p.enabled && p.identifier !== "id9").length === 5);
t("C 未入组保留原始启用", r.preset.prompts.some(p=>p.identifier === "id9" && p.enabled === true));
}

/* D) 并列覆盖时优先 100001 组 */
{
const ctx = mkCtx();
const o1 = []; for(let i = 0; i < 35; i++) o1.push({identifier: "id" + i, enabled: false});
const o2 = []; for(let i = 0; i < 35; i++) o2.push({identifier: "id" + i, enabled: true});
const rawOff = []; for(let i = 0; i < 40; i++) rawOff.push(false);
const obj = {name: "并列", prompts: mkPrompts(40, rawOff), prompt_order: [
{character_id: 100000, order: o1},
{character_id: 100001, order: o2},
]};
const r = parse(ctx, obj);
t("D 并列优先 100001（启用=35）", r.preset.prompts.filter(p=>p.enabled).length === 35);
}

console.log("test_stpreset_order_group: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
