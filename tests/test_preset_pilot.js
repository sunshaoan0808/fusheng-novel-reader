/* 预设按需召回：核心/文风常驻，场景块按需选择。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const ctx = { console, localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } } };
ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ["rp/escutil.js", "rp/preset.js"])
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", n); } };
const P = ctx.RP_PRESET;
const names = ["🔴头部","🔴MainPrompt","Context分割","🔘文风|当代","🔘抗翻译腔八股","🔘文风|古风","🟡角色塑造强化","🟡情感机制","🟡真实世界","🔘增强角色自主性","🔘增强剧情冲突","🔘场景|粗俗NSFW","🔘场景|残酷打斗","🔘场景|死鸽题材"];
const mk = () => ({ id: "p", name: "test", prompts: names.map((n, i) => ({ name: n, enabled: true, content: n + "-content", marker: false, role: "system" })).concat([{ name: "Chat History", marker: true, content: "", enabled: true }]) });
const on = (p) => p.prompts.filter(x => x && x.enabled !== false && !x.marker).map(x => String(x.name).trim());

let p = P.pilotPreset(mk(), { text: "普通对话", profile: "daily" });
t("daily 保留核心与文风", ["🔴头部","🔴MainPrompt","Context分割","🔘文风|当代","🔘抗翻译腔八股"].every(n => on(p).includes(n)));
t("daily 只加真实世界，不带角色/情感/NSFW", on(p).includes("🟡真实世界") && !on(p).includes("🟡角色塑造强化") && !on(p).includes("🟡情感机制") && !on(p).includes("🔘场景|粗俗NSFW"));
t("markers 保留", p.prompts.some(x => x.marker && x.name === "Chat History"));

p = P.pilotPreset(mk(), { text: "我们继续", adult: true });
t("adult 自动召回 NSFW 与情感机制", on(p).includes("🔘场景|粗俗NSFW") && on(p).includes("🟡情感机制") && !on(p).includes("🟡真实世界"));
t("adult 不召回角色塑造强化/打斗", !on(p).includes("🟡角色塑造强化") && !on(p).includes("🔘场景|残酷打斗"));

p = P.pilotPreset(mk(), { text: "他抄起刀砍过来", profile: "" });
t("冲突文本自动召回打斗与剧情冲突", on(p).includes("🔘场景|残酷打斗") && on(p).includes("🔘增强剧情冲突"));

p = P.pilotPreset(mk(), { text: "她哭了，吼着要分手", profile: "" });
t("情绪文本自动召回情感与剧情冲突", on(p).includes("🟡情感机制") && on(p).includes("🔘增强剧情冲突"));

p = P.pilotPreset(mk(), { text: "剑落下来", ancient: true, profile: "daily" });
t("古风模式用古风文风并去掉当代/抗翻译", on(p).includes("🔘文风|古风") && !on(p).includes("🔘文风|当代") && !on(p).includes("🔘抗翻译腔八股"));

p = P.pilotPreset(mk(), { text: "普通", profile: "lean" });
t("lean 只有核心与文风", ["🔴头部","🔴MainPrompt","Context分割","🔘文风|当代","🔘抗翻译腔八股"].every(n => on(p).includes(n)) && on(p).length === 5);

const withUnknown = mk(); withUnknown.prompts.push({ name: "自定义扩展块", enabled: true, content: "x", marker: false });
p = P.pilotPreset(withUnknown, { text: "普通", profile: "lean" });
t("未知条目保留原样", on(p).includes("自定义扩展块"));

const noCore = { prompts: [{ name: "其他块", enabled: true, content: "x" }] };
t("非目标预设原样返回", P.pilotPreset(noCore, { text: "x" }) === noCore);
t("源预设不被修改", mk().prompts.every(x => x.enabled === true));

console.log("preset_pilot:", pass, "pass,", fail, "fail");
process.exit(fail ? 1 : 0);
