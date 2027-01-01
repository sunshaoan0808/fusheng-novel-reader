/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* 小剧场「五幕开场」面板静态接线回归（纯 Node，无依赖、无网络）。
 * 覆盖：候选数 5 / 方向区（内置 chips+不选+自定义）/ direction 持久化 /
 * 五幕单次调用与 parseFive/validFive / 采用只落合格 / 单篇细化不自动保存 /
 * loading 防重复 / esc / 无新增内联 / 不写聊天历史 / XSS 基线与既有 theater 测试。 */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, extra ? (" :: " + extra) : ""); }
};
const ROOT = path.join(__dirname, "..");
const ac = fs.readFileSync(path.join(ROOT, "www", "js", "app_character.js"), "utf8");
const theaterJs = fs.readFileSync(path.join(ROOT, "www", "rp", "theater.js"), "utf8");
const index = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");

const panelStart = ac.indexOf("/* ============ 小剧场 · 棱");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const archiveStart = ac.indexOf("/* 1k. 2026-12-18 小剧场 · 棱");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
const combo = panelBlock + "\n" + archiveBlock;

const fiveStart = panelBlock.indexOf("if(count === 5){");
const fiveEnd = fiveStart >= 0 ? panelBlock.indexOf("if(count <= 1){", fiveStart) : -1;
const fiveBlock = fiveStart >= 0 && fiveEnd > fiveStart ? panelBlock.slice(fiveStart, fiveEnd) : "";

function sliceFromTo(src, startNeedle, endNeedle) {
  const a = src.indexOf(startNeedle);
  if (a < 0) return "";
  const b = src.indexOf(endNeedle, a + startNeedle.length);
  return b > a ? src.slice(a, b) : src.slice(a, a + 4000);
}

const adoptFiveBlock = sliceFromTo(panelBlock, "target.closest('[data-theater-act=\"adopt-five\"]')", "target.closest('[data-theater-act=\"refine-open\"]')");
const refineGoBlock = sliceFromTo(panelBlock, "target.closest('[data-theater-act=\"refine-go\"]')", 'candEl.addEventListener("input"');
const fiveHtmlFn = sliceFromTo(panelBlock, "function theaterFiveListHTML", "function theaterPanelMsg");
const dirHtmlFn = sliceFromTo(panelBlock, "function theaterDirChipsHTML", "function theaterFiveListHTML");
const cfgLoadFn = sliceFromTo(panelBlock, "function theaterCandCfgLoad", "function theaterCandCfgSave");
const cfgSaveFn = sliceFromTo(panelBlock, "function theaterCandCfgSave", "function theaterCandListHTML");

t("定位到小剧场面板/档案页区段与五幕分支", !!panelBlock && !!archiveBlock && !!fiveBlock);

/* ---------- 1. 候选数与方向区 ---------- */
t("候选数 select 保留 1/2/3 并新增 5（五幕一次生成）",
  archiveBlock.includes('<select id="theaterCandCount"')
  && archiveBlock.includes('data-theater-act="cand-count"')
  && archiveBlock.includes('<option value="1" selected>1</option>')
  && archiveBlock.includes('<option value="2">2</option>')
  && archiveBlock.includes('<option value="3">3</option>')
  && archiveBlock.includes('<option value="5">5（五幕一次生成）</option>')
  && archiveBlock.includes("五幕一次生成"));
t("normalizeCandidateCount 支持 5 且旧 1/2/3 兼容",
  theaterJs.includes("if(n === FIVE_COUNT) return FIVE_COUNT;")
  && panelBlock.includes("theaterNormalizeCandCount")
  && panelBlock.includes("if(f === 5) return 5;")
  && panelBlock.includes("RP_THEATER.normalizeCandidateCount"));
t("档案页有方向区（内置 chips 容器 + 不选方向 + 自定义方向 input）",
  archiveBlock.includes('id="theaterDirBlock"')
  && archiveBlock.includes('id="theaterDirChips"')
  && archiveBlock.includes("data-theater-dir")
  && archiveBlock.includes('id="theaterDirNone"')
  && archiveBlock.includes("不选方向")
  && archiveBlock.includes('id="theaterDirCustom"')
  && archiveBlock.includes('maxlength="120"')
  && archiveBlock.includes("自定义方向")
  && archiveBlock.includes("theaterDirChipsHTML("));
t("方向区默认隐藏、候选数=5 时显示", (() => {
  const a = archiveBlock.indexOf('id="theaterDirBlock"');
  const seg = a >= 0 ? archiveBlock.slice(a, a + 40) : "";
  return seg.includes("hidden")
    && panelBlock.includes("dirBlock.hidden = !isFive")
    && panelBlock.includes("const isFive = theaterNormalizeCandCount(candSel ? candSel.value : 1) === 5")
    && panelBlock.includes("syncDirUI(true)");
})());
t("方向 chips 由 RP_THEATER.DIRECTIONS 渲染并 esc 所有动态文本",
  dirHtmlFn.includes("RP_THEATER.DIRECTIONS")
  && dirHtmlFn.includes("esc(id)")
  && dirHtmlFn.includes("esc(label)")
  && dirHtmlFn.includes("esc(cls)")
  && dirHtmlFn.includes("esc(pressed)")
  && dirHtmlFn.includes("data-theater-dir="));
t("方向 chips 点选/取消与不选方向走事件委托/addEventListener",
  panelBlock.includes('dirChips.addEventListener("click"')
  && panelBlock.includes('target.closest("[data-theater-dir]")')
  && panelBlock.includes("theaterDirection === id || theaterDirection === label")
  && panelBlock.includes("applyDirection(same ? \"\" : id)")
  && panelBlock.includes('dirNone.addEventListener("click"')
  && panelBlock.includes("applyDirection(\"\")"));
t("自定义方向监听 input/change 并保存",
  panelBlock.includes('dirCustom.addEventListener("input"')
  && panelBlock.includes('dirCustom.addEventListener("change"')
  && panelBlock.includes("theaterCandCfgSave({direction: v})")
  && panelBlock.includes("theaterDirection = v"));
t("cfg 读取含 direction 且失败回落空",
  cfgLoadFn.includes("let direction = \"\"")
  && cfgLoadFn.includes("typeof parsed.direction === \"string\"")
  && cfgLoadFn.includes("direction = parsed.direction.trim().slice(0, 200)")
  && cfgLoadFn.includes("catch(e){ n = 1; }")
  && cfgLoadFn.includes("return {candidates: n, face: face, direction: direction}"));
t("cfg 保存合并 direction 且不覆盖 candidates/face",
  cfgSaveFn.includes("hasOwnProperty.call(cfg, \"direction\")")
  && cfgSaveFn.includes("JSON.stringify({candidates: n, face: face, direction: direction})")
  && cfgSaveFn.includes("return {candidates: n, face: face, direction: direction}")
  && panelBlock.includes("theaterCandCfgSave({direction: theaterDirection})"));
t("方向状态独立于生成，不触发自动保存/不写历史",
  !sliceFromTo(panelBlock, "const applyDirection", "if(candSel){").includes("addPiece")
  && !sliceFromTo(panelBlock, "const applyDirection", "if(candSel){").includes("RP_NET.complete"));

/* ---------- 2. 五幕一次生成 ---------- */
t("五幕分支存在且仅调用 buildFiveMessages（不循环/不 Promise.all）",
  !!fiveBlock
  && fiveBlock.includes("RP_THEATER.buildFiveMessages(text, contextText, {")
  && fiveBlock.includes("style: style,")
  && fiveBlock.includes("direction: theaterDirection")
  && !fiveBlock.includes("Promise.all")
  && !fiveBlock.includes("buildMessages("));
t("五幕分支只发一次 RP_NET.complete 且 maxTokens 约 3000",
  (fiveBlock.match(/RP_NET\.complete\(/g) || []).length === 1
  && fiveBlock.includes("RP_NET.complete(cfg, msgsFive, 0.8, null, {maxTokens:3000})"));
t("五幕解析走 parseFive + validFive 并渲染 5 篇候选",
  fiveBlock.includes("RP_THEATER.parseFive(replyFive)")
  && fiveBlock.includes("RP_THEATER.validFive(fiveCards)")
  && fiveBlock.includes("renderFive(fiveCards)")
  && fiveBlock.includes("renderFive(theaterFive)"));
t("五幕生成不解析交互面 fsstage-data",
  !fiveBlock.includes("theaterParseFaceReply")
  && !fiveBlock.includes("RP_THEATER_FACE")
  && !fiveBlock.includes("fsstage-data"));
t("五幕失败提示复用 theaterPanelMsg（含单篇/全失败）",
  fiveBlock.includes('theaterPanelMsg("小剧场生成失败：" + firstErr)')
  && fiveBlock.includes('theaterPanelMsg("小剧场生成失败：" + ((e && e.message) || e || "未知错误"))')
  && fiveBlock.includes('theaterPanelMsg("正在一次生成五幕…")')
  && fiveBlock.includes("小剧场模块未加载") === false);
t("五幕 loading 有 THEATER_SENDING/按钮禁用/finally 恢复",
  fiveBlock.includes("THEATER_SENDING = true")
  && fiveBlock.includes("sendBtn.disabled = true")
  && fiveBlock.includes('sendBtn.textContent = "生成中…"')
  && fiveBlock.includes("candSel.disabled = true")
  && fiveBlock.includes("finally")
  && fiveBlock.includes("THEATER_SENDING = false")
  && fiveBlock.includes("sendBtn.disabled = false"));
t("换一批/换一版仍走 send(true) 并在五幕分支清旧候选保留原篇号规则",
  panelBlock.includes('rerollBtn.addEventListener("click", ()=>{ send(true); })')
  && fiveBlock.includes("if(isReroll)")
  && fiveBlock.includes("theaterFive = []")
  && fiveBlock.includes('candEl.innerHTML = ""')
  && panelBlock.includes('rerollBtn.textContent = isFive ? "换一批" : "换一版"'));

/* ---------- 3. 五幕候选卡片与采用 ---------- */
t("五幕卡片显示原篇号/标题/正文/校验失败标记+原因",
  fiveHtmlFn.includes("第 ${esc(String(idx))} 篇")
  && fiveHtmlFn.includes("esc(title || \"未命名\")")
  && fiveHtmlFn.includes("esc(content)")
  && fiveHtmlFn.includes("校验未通过")
  && fiveHtmlFn.includes("esc(error)"));
t("五幕卡片对合格项显示「采用这版」、不合格项禁用不可采用",
  fiveHtmlFn.includes('data-theater-act="adopt-five"')
  && fiveHtmlFn.includes(">采用这版</button>")
  && fiveHtmlFn.includes("esc(String(idx))")
  && fiveHtmlFn.includes("不可采用")
  && fiveHtmlFn.includes("disabled")
  && fiveHtmlFn.includes("valid ?"));
t("五幕卡片提供单篇「细化这篇」入口与可选细化要求输入框",
  fiveHtmlFn.includes('data-theater-act="refine-open"')
  && fiveHtmlFn.includes(">细化这篇</button>")
  && fiveHtmlFn.includes('data-theater-refine-box=')
  && fiveHtmlFn.includes('data-theater-refine-note=')
  && fiveHtmlFn.includes("细化要求")
  && fiveHtmlFn.includes('data-theater-act="refine-go"')
  && fiveHtmlFn.includes("esc(note)")
  && fiveHtmlFn.includes("开始细化"));
t("采用走事件委托且只查 validFive、只保存选中一篇",
  !!adoptFiveBlock
  && adoptFiveBlock.includes("target.closest('[data-theater-act=\"adopt-five\"]')")
  && adoptFiveBlock.includes("RP_THEATER.validFive(theaterFive)")
  && adoptFiveBlock.includes("c.valid === true")
  && adoptFiveBlock.includes("RP_THEATER.addPiece(RP_THEATER.load(scope), {")
  && adoptFiveBlock.includes("content: String(picked.content || \"\").trim()")
  && adoptFiveBlock.includes("RP_THEATER.save(scope, next)")
  && adoptFiveBlock.includes("theaterPanelRefresh(runId, nm, card, scope)"));
t("五幕采用不解析/不携带 face（无 face 解析错误）",
  !adoptFiveBlock.includes("theaterParseFaceReply")
  && !adoptFiveBlock.includes("RP_THEATER_FACE")
  && !adoptFiveBlock.includes("face: picked"));
t("非合格卡片没有可采用的 adopt-five 按钮路径（handler 再校验 valid）",
  fiveHtmlFn.includes("const adoptBtn = valid")
  && adoptFiveBlock.includes("采用失败：该篇未通过校验或候选已失效"));

/* ---------- 4. 单篇细化 ---------- */
t("细化入口点击打开/收起输入框（无自动保存）",
  panelBlock.includes('target.closest(\'[data-theater-act="refine-open"]\')')
  && panelBlock.includes("theaterRefineOpen = (theaterRefineOpen === idx) ? 0 : idx")
  && panelBlock.includes("renderFive(theaterFive)")
  && panelBlock.includes('candEl.addEventListener("input"')
  && panelBlock.includes('target.closest("[data-theater-refine-note]")'));
t("细化执行调用 buildRefineMessages→complete→parseRefined→refineCandidate",
  !!refineGoBlock
  && refineGoBlock.includes("RP_THEATER.buildRefineMessages(targetCard.content, note)")
  && refineGoBlock.includes("RP_NET.complete(cfg, refineMsgs, 0.8, null, {maxTokens:1500})")
  && refineGoBlock.includes("RP_THEATER.parseRefined(replyRefine)")
  && refineGoBlock.includes("RP_THEATER.refineCandidate(theaterFive, idx, cleaned)")
  && refineGoBlock.includes("renderFive(theaterFive)"));
t("细化不自动保存（不调用 addPiece/save/refresh/bgm）",
  !!refineGoBlock
  && !refineGoBlock.includes("addPiece")
  && !refineGoBlock.includes("RP_THEATER.save(")
  && !refineGoBlock.includes("theaterPanelRefresh(")
  && !refineGoBlock.includes("theaterAutoBgm(")
  && refineGoBlock.includes("未自动保存"));
t("细化有 loading/防重复（THEATER_SENDING 守卫+按钮禁用+finally 恢复）",
  refineGoBlock.includes("if(THEATER_SENDING) return")
  && refineGoBlock.includes("THEATER_SENDING = true")
  && refineGoBlock.includes("sendBtn.disabled = true")
  && refineGoBlock.includes('sendBtn.textContent = "细化中…"')
  && refineGoBlock.includes("renderFive(theaterFive)")
  && refineGoBlock.includes("finally")
  && refineGoBlock.includes("THEATER_SENDING = false")
  && refineGoBlock.includes('sendBtn.textContent = "生成小剧场"'));
t("细化失败复用 theaterPanelMsg 且不抛",
  refineGoBlock.includes('theaterPanelMsg("细化失败：" + ((e && e.message) || e || "未知错误"))')
  && refineGoBlock.includes('theaterPanelMsg("细化失败：该篇没有可细化的正文")'));

/* ---------- 5. 安全/约束/旧测试 ---------- */
t("五幕/方向相关动态文本全部走 esc 或 textContent",
  fiveHtmlFn.includes("esc(String(idx))")
  && fiveHtmlFn.includes("esc(title || \"未命名\")")
  && fiveHtmlFn.includes("esc(error)")
  && fiveHtmlFn.includes("esc(content)")
  && fiveHtmlFn.includes("esc(note)")
  && dirHtmlFn.includes("esc(id)")
  && dirHtmlFn.includes("esc(label)")
  && panelBlock.includes("el.textContent = msg || \"\""));
t("无新增内联 onclick/onchange 等事件",
  !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(combo)
  && panelBlock.includes('addEventListener("click"')
  && panelBlock.includes('addEventListener("change"')
  && panelBlock.includes('addEventListener("input"'));
t("不写聊天历史/主线/直接 localStorage（方向 cfg 走既有 theatreCandCfgSave）",
  !/\b(?:saveHist|getHist|setHist)\s*\(/.test(combo)
  && !/\blocalStorage\.setItem\(/.test(combo)
  && !/\b(?:setLore|saveLore|RP_LOREBOOK\.save)\b/.test(combo));
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("index 脚本数同步 236（含 +rp/points.js / +rp/theater_light.js / +rp/worldtick.js）",
  [...index.matchAll(/<script\s+src="([^"]+)"/g)].length === 236
  && !/<script[^>]+src=["']\s*https?:/i.test(index));
t("theater.js 仍为纯函数模块（无 DOM/网络/定时器，不写历史）",
  !/\b(?:document|window\.fetch|XMLHttpRequest|setTimeout|setInterval)\b/.test(theaterJs)
  && !/\b(?:saveHist|getHist|setHist)\s*\(/.test(theaterJs)
  && !theaterJs.includes("localStorage.setItem"));

function runTest(file) {
  const r = spawnSync(process.execPath, [path.join(__dirname, file)], {cwd: ROOT, encoding: "utf8"});
  return {ok: r.status === 0, out: String(r.stdout || "") + String(r.stderr || "")};
}
t("test_xss_guard 基线不增长", (() => {
  const r = runTest("test_xss_guard.js");
  return r.ok && /xss_guard:\s*\d+\s+pass,\s*0\s+fail/.test(r.out);
})(), (() => runTest("test_xss_guard.js").out.slice(-200))());
t("test_theater 仍通过", (() => {
  const r = runTest("test_theater.js");
  return r.ok && /theater:\s*\d+\s+pass,\s*0\s+fail/.test(r.out);
})());
t("test_theater_cand_wire 仍通过", (() => {
  const r = runTest("test_theater_cand_wire.js");
  return r.ok && /theater_cand_wire:\s*\d+\s+pass,\s*0\s+fail/.test(r.out);
})());
t("test_theater_face / face_wire 仍通过", (() => {
  const a = runTest("test_theater_face.js");
  const b = runTest("test_theater_face_wire.js");
  return a.ok && /theater_face:\s*\d+\s+pass,\s*0\s+fail/.test(a.out)
    && b.ok && /theater_face_wire:\s*\d+\s+pass,\s*0\s+fail/.test(b.out);
})());
t("test_theater_five 纯函数测试通过", (() => {
  const r = runTest("test_theater_five.js");
  return r.ok && /theater_five:\s*\d+\s+pass,\s*0\s+fail/.test(r.out);
})());

console.log(`theater_five_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
