/* aibox 审计 P1 修复回归（ST 预设三处）：
 * (1) 预设自带采样参数时设置页输入框只读+明示，不再改了被静默覆盖；
 * (2) 内置预设条目详情页禁用输入+复制为我的预设，不再走完流程才发现存不了；
 * (3) 条目编辑页返回查脏（快照比对+确认），开关切换不再整页重渲染冲掉未保存编辑。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const src = fs.readFileSync(WWW + "/app.js", "utf8") + "\n" + fs.readFileSync(WWW + "/js/app_prefs.js", "utf8"); /* 辅助函数在分段文件, 与仓库 bucket 口径一致 */
t("syncSamplingLock 已定义且回填预设值", src.includes("function syncSamplingLock(){") && src.includes("t.value = pp.temperature != null ? pp.temperature : rc.temperature;"));
t("采样提示位在设置页", src.includes('id="r_sampling_hint"'));
t("下拉切换刷新锁定态", src.includes("sel.onchange = ()=>{ try{ syncSamplingLock(); }"));
t("保存后同步锁定态", (src.match(/syncSamplingLock\(\);/g) || []).length >= 3);
t("条目返回查脏已定义", src.includes("window.stPresetEntryBack = async (pid)=>{") && src.includes("stPresetEntryFormSnap() !== window.__peSnap"));
t("详情页返回走查脏", src.includes('onclick="stPresetEntryBack(\'${jq(pid)}\')"') && src.includes("__backAction = ()=>stPresetEntryBack(pid);"));
t("进入详情页存快照/保存清快照", src.includes("window.__peSnap = stPresetEntryFormSnap();") && src.includes("window.__peSnap = null;\nrenderStPresetSel();"));
t("内置只读: 输入禁用+复制按钮", src.includes('const ro = stPresetReadonly(pid), dis = ro ? " disabled" : "";') && src.includes("stPresetCloneToMine('${jq(pid)}')") && src.includes("复制为我的预设"));
t("克隆生成用户格式 id 并清 builtin", src.includes('p.id = "st" + Date.now().toString(36)') && src.includes("delete p.builtin;"));
t("开关切换不整页重渲染", src.includes('sw.classList.toggle("on", p.prompts[i].enabled !== false)'));
console.log(`\nstpreset: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
