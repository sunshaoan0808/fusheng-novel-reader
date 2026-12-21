/* 小剧场「棱」三候选 / 换一版 静态接线回归（纯 Node，无依赖、无网络）。
 * 覆盖：候选数 select + 轻量 cfg、候选渲染 esc、采用调用 pickCandidate/addPiece、
 * 换一版重生成覆盖、无内联事件、不写聊天历史/主线、XSS 基线不增长。 */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

let pass = 0, fail = 0;
const t = (name, ok) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name); }
};
const ROOT = path.join(__dirname, "..");
const ac = fs.readFileSync(path.join(ROOT, "www", "js", "app_character.js"), "utf8");

const panelStart = ac.indexOf("/* ============ 小剧场 · 棱");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const archiveStart = ac.indexOf("/* 1k. 2026-12-18 小剧场 · 棱");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
const combo = panelBlock + "\n" + archiveBlock;
const candHtmlStart = panelBlock.indexOf("function theaterCandListHTML");
const candHtmlEnd = panelBlock.indexOf("function theaterPanelMsg", candHtmlStart);
const candHtmlFn = candHtmlStart >= 0 && candHtmlEnd > candHtmlStart
  ? panelBlock.slice(candHtmlStart, candHtmlEnd) : "";
const adoptStart = panelBlock.indexOf("target.closest('[data-theater-act=\"adopt\"]')");
const adoptBlock = adoptStart >= 0 ? panelBlock.slice(Math.max(0, adoptStart - 400), adoptStart + 2200) : "";

t("定位到小剧场面板与档案页面板区段",
  !!panelBlock && !!archiveBlock && !!candHtmlFn);

t("档案页有候选数 select（1/2/3，默认 1）",
  archiveBlock.includes('<select id="theaterCandCount"')
  && archiveBlock.includes('data-theater-act="cand-count"')
  && archiveBlock.includes('<option value="1" selected>1</option>')
  && archiveBlock.includes('<option value="2">2</option>')
  && archiveBlock.includes('<option value="3">3</option>')
  && archiveBlock.includes("候选数"));

t("cfg 键为 nd_rp_theater_cfg_v1 且结构为 {candidates}",
  panelBlock.includes("nd_rp_theater_cfg_v1")
  && /JSON\.stringify\(\{candidates:\s*n\}\)/.test(panelBlock)
  && /return \{candidates:\s*n\}/.test(panelBlock));

t("cfg 读取失败回落 1 且经过 normalizeCandidateCount",
  (() => {
    const a = panelBlock.indexOf("function theaterCandCfgLoad");
    const b = panelBlock.indexOf("function theaterCandCfgSave", a);
    const fn = a >= 0 && b > a ? panelBlock.slice(a, b) : "";
    return fn.includes("let n = 1")
      && fn.includes("catch(e){ n = 1; }")
      && fn.includes("theaterNormalizeCandCount")
      && panelBlock.includes("RP_THEATER.normalizeCandidateCount");
  })());

t("候选数 select 改变时保存 cfg",
  panelBlock.includes("candSel.addEventListener(\"change\"")
  && panelBlock.includes("theaterCandCfgSave({candidates: candSel.value})")
  && panelBlock.includes("candSel.value = String(theaterCandCfgLoad().candidates)"));

t("候选数=1 分支保留旧单次生成/保存流程",
  panelBlock.includes("if(count <= 1)")
  && /RP_NET\.complete\(cfg, msgs, 0\.8, null, \{maxTokens:1500\}\)/.test(panelBlock)
  && panelBlock.includes("RP_THEATER.addPiece(RP_THEATER.load(scope), {prompt: text, content: content, at: at})")
  && panelBlock.includes("已生成并保存在本聊的小剧场列表"));

t("多候选按候选数调用 buildMessages variant",
  panelBlock.includes("RP_THEATER.buildMessages(text, contextText, {style: style, variant: i + 1, card: card || null, runId: runId, name: nm, selfcheckText: theaterSelfcheck})")
  && panelBlock.includes("for(let i = 0; i < count; i++)"));

t("多候选每候选 maxTokens 1500 并支持单失败不拖垮",
  /RP_NET\.complete\(cfg, msgsI, 0\.8, null, \{maxTokens:1500\}\)/.test(panelBlock)
  && panelBlock.includes("Promise.all(msgsList.map")
  && panelBlock.includes("String((e && e.message) || e || \"未知错误\")"));

t("loading 显示「生成候选 1/2/3…」",
  panelBlock.includes("theaterPanelMsg(\"生成候选 \" + labels.join(\"/\") + \"…\")"));

t("候选列表容器与卡片渲染（标题 + 摘要/全文折叠）",
  archiveBlock.includes('id="theaterCandList"')
  && panelBlock.includes("theaterPanelMsg")
  && candHtmlFn.includes('<details class="card theater-cand">')
  && candHtmlFn.includes("<summary")
  && candHtmlFn.includes("theater-text"));

t("候选渲染全部动态文本走 esc",
  candHtmlFn.includes("esc(String(list.length))")
  && candHtmlFn.includes("esc(String(c.idx))")
  && candHtmlFn.includes("esc(c.title || \"\")")
  && candHtmlFn.includes("esc(excerpt)")
  && candHtmlFn.includes("esc(content)")
  && candHtmlFn.includes("esc(f.label || \"候选\")")
  && candHtmlFn.includes("esc(f.error || \"未知错误\")"));

t("失败候选标失败原因，至少 1 个成功展示候选",
  panelBlock.includes("fails.push({")
  && panelBlock.includes("label: \"候选 \" + (ri + 1)")
  && panelBlock.includes("if(!valid.length)")
  && panelBlock.includes("小剧场生成失败：\" + reason")
  && panelBlock.includes("renderCands(valid, fails)"));

t("每张候选有「采用这版」按钮 data-theater-act=adopt",
  panelBlock.includes("采用这版")
  && candHtmlFn.includes('data-theater-act="adopt"')
  && candHtmlFn.includes('data-theater-idx="${esc(String(c.idx))}"'));

t("采用走事件委托而非内联 onclick",
  panelBlock.includes('target.closest(\'[data-theater-act="adopt"]\')')
  && panelBlock.includes("candEl.addEventListener(\"click\""));

t("采用调用 RP_THEATER.pickCandidate 且只保存选中一版",
  adoptBlock.includes("RP_THEATER.pickCandidate(theaterCands, idx)")
  && adoptBlock.includes("RP_THEATER.addPiece(RP_THEATER.load(scope), {")
  && adoptBlock.includes("title: picked.title || \"\"")
  && adoptBlock.includes("prompt: picked.prompt || theaterCandPrompt || \"\"")
  && adoptBlock.includes("content: picked.content")
  && adoptBlock.includes("at: at")
  && adoptBlock.includes("RP_THEATER.save(scope, next)")
  && adoptBlock.includes("theaterPanelRefresh(runId, nm, card, scope)"));

t("存档保留候选 at 时间",
  adoptBlock.includes("const at = theaterCandAt || new Date().toISOString()"));

t("换一版按钮按候选数重生成并覆盖旧候选",
  archiveBlock.includes('id="theaterReroll"')
  && archiveBlock.includes('data-theater-act="reroll"')
  && archiveBlock.includes("换一版")
  && panelBlock.includes('rerollBtn.addEventListener("click", ()=>{ send(true); })')
  && panelBlock.includes("if(isReroll)")
  && panelBlock.includes("theaterCands = []")
  && panelBlock.includes("candEl.innerHTML = \"\""));

t("请求中/空输入禁用防重复且复用 theaterPanelMsg 报错",
  panelBlock.includes("if(THEATER_SENDING) return")
  && panelBlock.includes("if(!text){ theaterPanelMsg(\"请输入想看的小剧场需求\"); return; }")
  && panelBlock.includes("sendBtn.disabled = true")
  && panelBlock.includes("rerollBtn.disabled = true")
  && panelBlock.includes("theaterPanelMsg(\"小剧场生成失败：\" + ((e && e.message) || e || \"未知错误\"))"));

t("不写聊天历史/主线存储",
  !/\b(?:saveHist|getHist|setHist)\s*\(/.test(combo)
  && !/\blocalStorage\.setItem\(/.test(combo)
  && !/\b(?:setLore|saveLore|RP_LOREBOOK\.save)\b/.test(combo));

t("无内联 onclick/onchange 等事件",
  !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(combo)
  && panelBlock.includes('addEventListener("click"')
  && panelBlock.includes('addEventListener("change"'));

t("XSS 防线基线不增长（test_xss_guard 通过）",
  (() => {
    const r = spawnSync(process.execPath, [path.join(__dirname, "test_xss_guard.js")], {
      cwd: ROOT, encoding: "utf8"
    });
    return r.status === 0 && /xss_guard:\s*\d+\s+pass,\s*0\s+fail/.test(String(r.stdout || ""));
  })());

console.log(`theater_cand_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
