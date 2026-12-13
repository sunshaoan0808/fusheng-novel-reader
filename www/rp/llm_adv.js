/* 设置页「高级」折叠区（llm-v2 W4 §4.2⑤），最小 UI：
 *   - 迁移状态：当前模式（构建默认 / 用户覆盖）、schema/rev、迁移步骤、一致性提示条数；
 *   - 模式切换 legacy / shadow / on（写入 LLM.v2.setMode，再跑 boot）；
 *   - 「恢复迁移前备份」（二次确认：会丢失迁移后的改动）；
 *   - 「切回旧版设置」（mode=legacy, by=user；立即生效、v2 保留、镜像最新 ⇒ 零损失）。
 * 本文件只调 LLM.v2 API，不直接读写任何存储键（R-UI-1）；动态文本一律 escH()。 */
var LLM_ADV = (function(){
"use strict";
var MODE_LABEL = {legacy:"旧版设置（legacy）", shadow:"影子比对（shadow）", on:"新版设置（on）"};

function modeText(info){
  if(!info || !info.record || info.record.by !== "user") return "构建默认 · " + (MODE_LABEL[info ? info.mode : "legacy"] || "");
  return "用户选择 · " + (MODE_LABEL[info.mode] || info.mode) + "（by " + info.record.by + "）";
}
function btn(mode, cur, label){
  var cls = mode === cur ? "btn" : "btn ghost";
  return `<button class="${cls}" onclick="LLM_ADV.act('` + mode + `')">` + label + `</button>`;
}
function cardHTML(){
  if(typeof LLM === "undefined" || !LLM.v2) return "";
  var L = LLM.v2, info = L.modeInfo(), mig = L.mig() || {}, bak = L.backupInfo();
  var st = L.state(), rev = st && typeof st.rev === "number" ? st.rev : 0;
  var alerts = L.alerts().length;
  var okBoots = typeof mig.okBoots === "number" ? mig.okBoots : 0;
  var reflow = mig.reflow ? (" · 上次回流 " + escH(String(mig.reflow.rev || ""))) : "";
  var bakLine = bak
    ? ("迁移前备份：" + escH(String(bak.n)) + " 个键 · " + escH(new Date(bak.at || 0).toLocaleString()))
    : "还没有迁移前备份（默认 legacy 或未迁移时不存在）";
  return `<details class="setcard" id="llm_adv_box"><summary><b>${escH("高级（模型存储 / 回滚）")}</b></summary>`
  + `<div class="kv" style="margin-top:8px">${escH(modeText(info))}</div>`
  + `<div class="kv">结构 schema ${escH(String(L.SCHEMA))} · rev ${escH(String(rev))} · 迁移步骤 ${escH(String(mig.step || "未迁移"))}${reflow}</div>`
  + `<div class="kv">一致性提示 ${escH(String(alerts))} 条 · 连续通过启动校验 ${escH(String(okBoots))} 次</div>`
  + `<div class="btnrow" style="margin-top:8px">` + btn("legacy", info.mode, "旧版") + btn("shadow", info.mode, "影子比对") + btn("on", info.mode, "新版") + `</div>`
  + `<div class="hint">切换只改模式开关，不删除任何数据。旧版 → 新版会先迁移；新版 → 旧版立即生效（备份与镜像都保留）。</div>`
  + `<div class="btnrow" style="margin-top:8px"><button class="btn" onclick="LLM_ADV.backToLegacy()">切回旧版设置</button>`
  + `<button class="btn ghost" onclick="LLM_ADV.restore()">恢复迁移前备份</button></div>`
  + `<div class="hint">${bakLine}。恢复会覆盖当前旧键并删除新版结构，迁移后做过的模型设置改动会丢失，需二次确认。</div>`
  + `</details>`;
}
function toast(msg){
  if(typeof rpToast === "function"){ rpToast(msg); return; }
  if(typeof console !== "undefined") console.log("[llm-adv] " + msg);
}
function refresh(){
  if(typeof showSettings === "function") showSettings();
}
function act(mode){
  var L = typeof LLM !== "undefined" && LLM.v2;
  if(!L){ toast("新版模型设置不可用"); return; }
  var r = L.setMode(mode, {by:"user"});
  if(!r || !r.ok){ toast("切换失败：" + String(r && r.err || "未知错误")); return; }
  var b = null;
  try{ b = L.boot(); }catch(e){ b = {ok:false, err:String(e && e.message || e)}; }
  if(mode === "legacy") toast("已切回旧版设置（数据都还在）");
  else if(mode === "shadow") toast("已进入影子比对：不写新版结构" + (b && typeof b.diffs === "number" ? "，差异 " + b.diffs + " 处" : ""));
  else if(b && b.ok) toast("新版设置已启用");
  else toast("新版设置启动未完成：" + String(b && (b.err || b.step) || "未知原因") + "，仍走旧版");
  refresh();
}
function backToLegacy(){ act("legacy"); }
function restore(){
  var L = typeof LLM !== "undefined" && LLM.v2;
  if(!L){ toast("新版模型设置不可用"); return; }
  if(!L.backupInfo()){ toast("没有迁移前备份可恢复"); return; }
  var msg = "恢复迁移前备份：会用备份原样覆盖当前模型设置，并删除新版结构；迁移后做过的改动会丢失。确定继续？";
  function go(){
    var r = L.restoreBackup();
    if(r && r.ok) toast("已恢复到迁移前的模型设置（" + r.restored + "/" + r.total + " 个键）");
    else toast("恢复失败：" + String(r && r.err || "写入被拒绝"));
    refresh();
  }
  if(typeof uiConfirm === "function"){ uiConfirm("恢复迁移前备份", msg, "恢复").then(function(ok){ if(ok) go(); }); return; }
  toast("确认弹窗不可用，未执行恢复");
}

return {cardHTML:cardHTML, act:act, backToLegacy:backToLegacy, restore:restore, MODE_LABEL:MODE_LABEL};
})();
