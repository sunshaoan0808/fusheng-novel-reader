/* 浮生 · app 分段 20：AI 诊断日志页（2026-11-26 新增，非迁移）：RP_AILOG 的查看/分析/导出界面。
 * 列表 → 详情（提示词/思考/答复三段全文）→ AI 分析（最近 10 条交给
 * 当前聊天模型做诊断，结论留存）。导出诊断包是给外部迭代用的：
 * 把 JSON 发给开发者/Muse，就能按真实记录修提示词与代码（飞轮）。 */
"use strict";

/* 分析对象勾选与类别过滤（2026-11-27）：勾选集跨重渲染保留 */
var __aiLogSel = new Set();
var __aiLogFilter = "all";
/* 分析在途防重入（2026-12 打磨）：分析要十几秒，期间用户返回再进入，
 * 重新渲染出的按钮不再带 disabled，能再发一次调用（双份计费/结果互覆） */
var __aiLogAnalyzing = false;
window.aiLogSelToggle = (el)=>{
  const id = el && el.dataset ? el.dataset.lid : "";
  if(!id) return;
  if(el.checked) __aiLogSel.add(id); else __aiLogSel.delete(id);
};
window.aiLogSetFilter = (f)=>{
  __aiLogFilter = f || "all";
  showAiLog();
};
/* 问题台账：状态推进 open → fixed（已修待验）→ verified（已验证） */
window.aiLogIssueNext = (id)=>{
  const list = RP_AILOG.loadIssues();
  const it = list.find(x=>x.id === id);
  if(!it) return;
  const nxt = it.status === "open" ? "fixed" : "verified";
  RP_AILOG.setIssueStatus(id, nxt);
  rpToast(nxt === "fixed" ? "已标为「已修待验」——下次分析会复查它" : "已标为「已验证」，台账闭环");
  showAiLog();
};
window.aiLogIssueDel = (id)=>{
  RP_AILOG.delIssue(id);
  showAiLog();
};
/* 安全审计 F-L1：导入条目逐条显式启用后才参与纠偏回注 */
window.aiLogIssueToggleEnable = async (id)=>{
  const it = RP_AILOG.loadIssues().find(x=>x.id === id);
  if(!it || it.origin !== "import") return;
  if(it.enabled !== true){
    const body = `<div class="kv">启用后，以下纠正指令会注入后续聊天提示词（仍受「纠偏回注」总开关约束）：</div><div class="kv" style="margin-top:6px">${esc(String(it.fix || it.title || ""))}</div>`;
    if(!(await uiConfirm("启用导入条目", body, "启用注入"))) return;
    RP_AILOG.setIssueEnabled(id, true);
    rpToast("已启用该导入条目的注入");
  }else{
    RP_AILOG.setIssueEnabled(id, false);
    rpToast("已停用该导入条目的注入");
  }
  showAiLog();
};
/* 台账条目跳来源记录（证据链接） */
window.aiLogIssueSrc = (id)=>{
  const it = RP_AILOG.loadIssues().find(x=>x.id === id);
  const src = it && (it.srcIds || []).find(sid=>RP_AILOG.get(sid));
  if(src) showAiLogDetail(src);
  else rpToast("来源记录已被环形淘汰，清掉啦");
};
/* 导入诊断包（管线 trace 包 / 其他设备导出的包） */
window.aiLogImportFile = (input)=>{
  const f = input && input.files && input.files[0];
  if(!f) return;
  /* F-D1: 先卡大小再读。诊断包含全量记录/分析，16MB 已远超正常包体积 */
  readFileLimited(f, 16 * 1024 * 1024, "text").then(async (text)=>{
    try{
      const obj = JSON.parse(String(text || ""));
      /* 安全审计 F-L1：导入前列出全部 fix 原文让用户确认；导入条目默认不参与纠偏回注 */
      const iss = (obj && Array.isArray(obj.issues)) ? obj.issues : [];
      const fixes = iss.map(it=>String((it && (it.fix || it.title)) || "").slice(0, 120)).filter(Boolean);
      const body = `<div class="kv">将导入台账 ${iss.length} 条。导入条目<b>默认不会注入</b>后续聊天提示词，需逐条手动启用。请核对以下纠正指令原文：</div>`
        + (fixes.length ? `<ol style="margin:6px 0 0 18px">${fixes.map(s=>`<li>${esc(s)}</li>`).join("")}</ol>` : `<div class="kv">（无纠正指令）</div>`);
      if(!(await uiConfirm("导入诊断包", body, "确认导入"))){ showAiLog(); return; }
      const r = RP_AILOG.importObj(obj);
      rpToast("已导入：记录 " + r.records + " 条 · 台账 " + r.issues + " 条 · 分析 " + r.analyses + " 份");
    }catch(e){ rpToast("导入失败：" + ((e && e.message) || e)); }
    showAiLog();
  }).catch((e)=>{ rpToast("导入失败：" + ((e && e.message) || e)); showAiLog(); });
  input.value = "";
};

function aiLogTime(ts){
  const d = new Date(ts);
  const p = (n)=> String(n).padStart(2, "0");
  return (d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
}
window.showAiLog = ()=>{
const __kp = __scrollKeepBegin("ailog");
  __backAction = ()=>showSettings();
  document.body.classList.remove("chatmode", "immersive");
  titleEl.textContent = "AI 诊断日志";
  const st = (typeof RP_AILOG !== "undefined") ? RP_AILOG.stats() : {n: 0, chars: 0, enabled: false};
  subEl.textContent = st.enabled ? ("自动记录中 · " + st.n + " 条") : "自动记录已关";
  const sums = (typeof RP_AILOG !== "undefined") ? RP_AILOG.summaries() : [];
  const diagModel = (typeof RP_AILOG !== "undefined" && RP_AILOG.getDiagModel) ? RP_AILOG.getDiagModel() : "";
  const injectOn = (typeof RP_AILOG !== "undefined" && RP_AILOG.injectEnabled) ? RP_AILOG.injectEnabled() : false;
  const dirN = (typeof RP_AILOG !== "undefined" && RP_AILOG.directives) ? RP_AILOG.directives().length : 0;
  const analyses = (typeof RP_AILOG !== "undefined") ? RP_AILOG.loadAnalyses() : [];
  let h = `<button class="back" onclick="showSettings()">${icon("back")} 返回设置</button>`
    + `<div class="card"><div class="kv">每一次调用 AI 的<b>完整提示词、思考过程、答复</b>都记在这里（主聊天、导演、世界模拟、摘要等全覆盖），只存本机。上限 ${st.maxN || 40} 条 / 约 ${Math.round((st.maxChars || 1200000) / 10000)} 万字，超限自动淘汰最旧的。</div>`
    + `<div class="kv" style="margin-top:6px">当前 ${st.n} 条 · 共 ${st.chars} 字 · 自动记录 <b>${st.enabled ? "开" : "关"}</b></div>`
    + `<div class="kv" style="margin-top:2px">分环：聊天类 ${st.chatN || 0}/${st.maxChat || 30} 条 · 蒸馏类 ${st.distillN || 0}/${st.maxDistill || 15} 条（互不冲走）</div>`
    + (()=>{ const hint = (typeof RP_AILOG !== "undefined" && RP_AILOG.diagHint) ? RP_AILOG.diagHint() : null;
        return (hint && (hint.unseen >= 8 || hint.openHigh > 0))
          ? `<div class="kv" style="margin-top:2px;color:var(--gold,#d4a24e)">🩺 新增 ${hint.unseen} 条还没诊断${hint.open ? " · 台账 " + hint.open + " 条未闭环" : ""}${hint.openHigh ? "（高危 " + hint.openHigh + "）" : ""}，建议跑一次 AI 分析</div>` : ""; })()
    + `<div class="btnrow" style="margin-top:8px">`
    + `<button class="btn" ${__aiLogAnalyzing ? "disabled" : ""} onclick="aiLogAnalyze(this)">AI 分析最近 10 条</button>`
    + `<div class="kv" style="margin-top:4px">注意：AI 分析会把所选记录的聊天原文再发给当前模型一次。</div>`
    + `<button class="btn ghost" onclick="aiLogExport()">导出诊断包</button>`
    + `<button class="btn ghost" onclick="document.getElementById('ailog_file').click()">导入诊断包</button>`
    + `<input type="file" id="ailog_file" accept=".json,application/json" style="display:none" onchange="aiLogImportFile(this)">`
    + `<button class="btn ghost" onclick="toggleAiLog()">${st.enabled ? "暂停记录" : "开启记录"}</button>`
    + `<button class="btn ghost" onclick="toggleAilogInject()">${injectOn ? "纠偏回注：开" : "纠偏回注：关"}</button>`
    + `<button class="btn danger" onclick="aiLogClear()">清空</button></div>`
    + `<div class="field" hidden style="margin-top:10px"><label>审核模型（交叉审核：用另一个模型审，避开自诊盲区；留空 = 当前聊天模型）</label>`
    + `<input hidden id="ailog_model" placeholder="填模型名，如 deepseek-chat" value="${esc(diagModel)}" onchange="aiLogSetModel(this.value)"></div>`
    + `<div class="kv" style="margin-top:6px">纠偏回注：台账里未闭环的问题会生成纠正指令，自动注入后续聊天的提示词末尾；下一次诊断复查判定问题已消失后，自动停止注入。当前生效 ${dirN} 条。</div>`
    + `<div id="ailog_result"></div></div>`;
  if(analyses.length){
    h += `<h2 class="sec">历次分析</h2>` + analyses.slice().reverse().map((a, ri)=>{
      const i = analyses.length - 1 - ri;
      return `<div class="card" style="cursor:pointer" onclick="showAiAnalysis(${jq(i)})"><div class="kv"><b>${esc(aiLogTime(a.ts))}</b> · ${esc(a.scope || "")}</div><div class="kv" style="opacity:.75">${esc(String(a.text || "").slice(0, 90))}…</div></div>`;
    }).join("");
  }
  const issues = (typeof RP_AILOG !== "undefined" && RP_AILOG.loadIssues) ? RP_AILOG.loadIssues() : [];
  if(issues.length){
    const stLabel = {open: "待修", fixed: "已修待验", verified: "已验证"};
    h += `<h2 class="sec">问题台账（${issues.filter(x=>x.status !== "verified").length} 条未闭环）</h2>`
      + issues.slice().reverse().map(x=>`<div class="card">`
        + `<div class="kv"><b>${x.status === "verified" ? "✅" : (x.status === "fixed" ? "🔧" : "🔴")} ${esc(x.title)}</b> <span style="opacity:.65">${esc(stLabel[x.status] || x.status)} · ${esc(x.severity || "")} · ${esc(aiLogTime(x.ts))}${x.origin === "import" ? (x.enabled === true ? " · 导入·已启用注入" : " · 导入·未注入") : ""}</span></div>`
        + (x.evidence ? `<div class="kv" style="opacity:.75">证据：${esc(x.evidence)}</div>` : "")
        + (x.lastVerdict ? `<div class="kv" style="opacity:.75">上次复查：${x.lastVerdict === "gone" ? "已消失（自动闭环）" : "仍存在"} · ${esc(aiLogTime(x.lastVerdictTs || x.ts))}</div>` : "")
        + `<div class="btnrow" style="margin-top:6px">${x.status !== "verified" ? `<button class="btn ghost" onclick="aiLogIssueNext('${jq(x.id)}')">${x.status === "open" ? "标为已修待验" : "标为已验证"}</button>` : ""}${(x.srcIds && x.srcIds.length) ? `<button class="btn ghost" onclick="aiLogIssueSrc('${jq(x.id)}')">来源记录</button>` : ""}${x.origin === "import" ? `<button class="btn ghost" onclick="aiLogIssueToggleEnable('${jq(x.id)}')">${x.enabled === true ? "停用注入" : "启用注入"}</button>` : ""}<button class="btn ghost" onclick="aiLogIssueDel('${jq(x.id)}')">删除</button></div></div>`).join("");
  }
  const shown = sums.filter(s=> __aiLogFilter === "all" ? true : (__aiLogFilter === "distill" ? s.tag === "distill" : s.tag !== "distill"));
  const chip = (f, label)=>`<button class="btn ${__aiLogFilter === f ? "" : "ghost"}" style="padding:2px 12px" onclick="aiLogSetFilter('${jq(f)}')">${label}</button>`;
  h += `<h2 class="sec">记录</h2>`
    + `<div class="btnrow" style="margin-bottom:8px">${chip("all", "全部")}${chip("chat", "聊天类")}${chip("distill", "蒸馏类")}<span class="kv" style="align-self:center">勾选后点「AI 分析」只审勾选的；不勾选则审最近 10 条</span></div>`;
  if(!shown.length) h += `<div class="empty">${sums.length ? "这个类别下暂无记录" : "还没有记录，去聊几句再回来"}</div>`;
  h += shown.map(s=>`<div class="card" style="cursor:pointer" onclick="showAiLogDetail('${jq(s.id)}')">`
    + `<div class="kv"><b>${esc(aiLogTime(s.ts))}</b> · ${esc(s.model || "?")}${s.stream ? " · 流式" : ""}${s.tag ? " · " + esc(s.tag) : ""} · ${(s.ms / 1000).toFixed(1)}s${s.finish ? " · 结束 " + esc(s.finish) : ""}</div>`
    + `<div class="kv" style="opacity:.75">提示词 ${s.promptChars} 字（${s.msgs} 段）${s.thinkChars ? " · 思考 " + s.thinkChars + " 字" : ""} · 答复 ${s.replyChars} 字${s.error ? " · ⚠️ " + esc(s.error) : ""}</div>`
    + `<label class="ailog-ck" onclick="event.stopPropagation()"><input type="checkbox" data-lid="${esc(s.id)}"${__aiLogSel.has(s.id) ? " checked" : ""} onchange="aiLogSelToggle(this)"> 选入分析</label></div>`).join("")
    + `<div style="height:40px"></div>`;
  view.innerHTML = h;
__scrollKeepEnd(__kp);
};
window.showAiLogDetail = (id)=>{
  const e = (typeof RP_AILOG !== "undefined") ? RP_AILOG.get(id) : null;
  if(!e){ showAiLog(); return; }
  __backAction = ()=>showAiLog();
  titleEl.textContent = "记录详情";
  subEl.textContent = aiLogTime(e.ts) + " · " + (e.model || "") + (e.finish ? " · 结束 " + e.finish : "") + (e.bv ? " · 版本 " + e.bv : "");
  const pre = (label, text)=>`<h2 class="sec">${label}</h2><div class="card"><pre class="ailog-pre">${esc(text || "（无）")}</pre></div>`;
  const msgs = (e.messages || []).map(m=>`【${m.role || "?"}】\n${m.content || ""}`).join("\n\n");
  const paramTxt = e.params ? Object.keys(e.params).map(k=>k + "=" + e.params[k]).join(" · ") : "";
  const assembly = e.assemblyId && RP_AILOG.getAssembly ? RP_AILOG.getAssembly(e.assemblyId) : null;
  const assemblyTxt = assembly ? JSON.stringify(assembly, null, 2) : "";
  view.innerHTML = `<button class="back" onclick="showAiLog()">${icon("back")} 返回日志</button>`
    + (e.error ? `<div class="card"><div class="kv">⚠️ 本次调用出错：${esc(e.error)}</div></div>` : "")
    + ((paramTxt || e.partial) ? `<div class="card"><div class="kv">${paramTxt ? "参数：" + esc(paramTxt) : ""}${e.partial ? " · ⚠️ 流式中断，下面是中断前已生成的半截答复" : ""}</div></div>` : "")
    + pre("提示词（实际发送的全部内容）", msgs)
    + (assembly ? `<div class="card"><div class="kv">本轮请求装配 · ${esc(assembly.id)} · ${assembly.segments ? assembly.segments.length : 0} 段</div><pre class="ailog-pre">${esc(assemblyTxt)}</pre></div>`
      : `<div class="card"><div class="kv">暂无关联的请求装配快照</div></div>`)
    + pre("AI 的思考", e.thinking)
    + pre("AI 的答复", e.reply)
    + `<div style="height:40px"></div>`;
  try{ window.scrollTo(0, 0); }catch(e2){ console.warn('[fusheng]', e2 && e2.message || e2); }
};
window.showAiAnalysis = (i)=>{
  const list = (typeof RP_AILOG !== "undefined") ? RP_AILOG.loadAnalyses() : [];
  const a = list[i];
  if(!a){ showAiLog(); return; }
  __backAction = ()=>showAiLog();
  titleEl.textContent = "分析结论";
  subEl.textContent = aiLogTime(a.ts) + " · " + (a.scope || "");
  view.innerHTML = `<button class="back" onclick="showAiLog()">${icon("back")} 返回日志</button>`
    + `<div class="card"><pre class="ailog-pre">${esc(a.text || "")}</pre></div><div style="height:40px"></div>`;
  try{ window.scrollTo(0, 0); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.aiLogAnalyze = async (btn)=>{
  if(__aiLogAnalyzing){ rpToast("分析进行中，请稍候…"); return; }
  let box = document.getElementById("ailog_result");
  /* 勾选优先：先把已不存在的勾选清掉 */
  let selIds = [];
  try{
    const alive = new Set(RP_AILOG.summaries().map(s=>s.id));
    __aiLogSel.forEach(id=>{ if(!alive.has(id)) __aiLogSel.delete(id); });
    selIds = Array.from(__aiLogSel);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const scopeTxt = selIds.length ? ("勾选的 " + selIds.length + " 条") : "最近 10 条";
  if(box) box.innerHTML = "<div class=\"kv\" style=\"margin-top:8px\">诊断中…（把" + scopeTxt + "的提示词/思考/答复交给审核模型分析，约十几秒）</div>";
  if(btn) btn.disabled = true;
  __aiLogAnalyzing = true;
  let doneHtml = null;
  try{
    const cfg = getCfg();
    if(!cfg.base || !cfg.model) throw new Error(llmNeedCfg("diag"));
    const dm = (typeof RP_AILOG !== "undefined" && RP_AILOG.getDiagModel) ? RP_AILOG.getDiagModel() : "";
    const effCfg = typeof LLM !== "undefined" ? LLM.resolve("diag") : (dm ? Object.assign({}, cfg, {model: dm}) : cfg);
    const text = await RP_AILOG.analyze((c, ms, t)=>RP_NET.complete(c, ms, t), effCfg, 10, selIds.length ? selIds : null);
    const lr = (typeof RP_AILOG !== "undefined" && RP_AILOG.getLastReview) ? RP_AILOG.getLastReview() : null;
    const lrTxt = (lr && lr.missing) ? " 注意：本次审核未给出结构化复查结论，台账没有自动推进，请到台账里手动核对。"
      : ((lr && lr.closed) ? (" 台账自动闭环 " + lr.closed + " 条（复查确认已消失）" + (lr.still ? "，" + lr.still + " 条仍存在" : "") + "。") : "");
    doneHtml = `<div class="kv" style="margin-top:8px"><b>诊断完成</b>（已存入历次分析）${esc(lrTxt)}</div><pre class="ailog-pre">${esc(text)}</pre>`;
  }catch(e){
    if(box) box.innerHTML = `<div class="kv" style="margin-top:8px">分析失败：${esc((e && (e.message || String(e))) || "未知错误")}</div>`;
  }
  __aiLogAnalyzing = false;
  if(btn) btn.disabled = false;
  /* 成功后重渲染（2026-12 打磨）：analyze 会落台账/存分析/推进复查判定，
   * 不刷新建台与列表全是旧的；且历次分析按数组下标寻址，超 5 条上限后
   * 旧下标错位。若用户已离开诊断页则不抢页面（数据已落库，下次进入自然
   * 是新的），在页内则把结论写进重渲染后的新结果框。 */
  if(doneHtml && titleEl.textContent === "AI 诊断日志"){
    showAiLog();
    box = document.getElementById("ailog_result");
    if(box) box.innerHTML = doneHtml;
  }
};
window.aiLogSetModel = (v)=>{
  RP_AILOG.setDiagModel((v || "").trim());
  rpToast(RP_AILOG.getDiagModel() ? ("审核模型已设为 " + RP_AILOG.getDiagModel()) : "审核模型已清空（跟随聊天模型）");
};
window.aiLogExport = async ()=>{
  if(!(await uiConfirm("导出诊断包", "诊断包包含你的全部聊天原文、提示词与思考记录，等于完整聊天记录。只发给可信的人（比如你自己的 Muse）做迭代诊断，不要公开分享。", "导出"))) return;
  const full = await uiConfirm("选择导出方式", "「完整导出」含聊天原文；取消则做「脱敏导出」：只保留结构、模型、耗时与字数，正文全部替换为占位（分析结论也不带）。记录超过 7 天会自动清理。", "完整导出");
  try{
    const obj = RP_AILOG.exportObj({ redact: !full });
    const d = new Date();
    downloadJson("fusheng-ailog-" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + ".json", obj);
    rpToast(full ? "诊断包已导出（含全部记录与分析）" : "诊断包已脱敏导出（不含正文）");
  }catch(e){ rpToast("导出失败：" + (e.message || e)); }
};
window.aiLogClear = async ()=>{
  if(!(await uiConfirm("清空诊断记录", "清空全部诊断记录？（分析结论会保留）", "清空"))) return;
  RP_AILOG.clear();
  showAiLog();
};
window.toggleAilogInject = ()=>{
  const on = RP_AILOG.injectEnabled();
  RP_AILOG.setInjectEnabled(!on);
  rpToast(!on ? "纠偏回注已开启" : "纠偏回注已关闭");
  showAiLog();
};
window.toggleAiLog = ()=>{
  const on = RP_AILOG.enabled();
  RP_AILOG.setEnabled(!on);
  rpToast(!on ? "自动记录已开启" : "自动记录已暂停");
  if(titleEl.textContent === "AI 诊断日志") showAiLog(); else showSettings();
};
