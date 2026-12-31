/* 角色卡「五幕开场」工作室 UX 回归（纯 Node，无依赖、无网络）。
 * 覆盖：候选手动编辑（textarea/保存/取消/保持 valid+idx/采用用编辑后 text/细化用编辑后正文）、
 * 采用并开聊（保存→cardOpenings 精确找下标→关闭 overlay→chatWithOpening，找不到不硬跳）、
 * 可访问性/转义/无内联 onclick/不写聊天历史/不改变原校验与细化，以及相关既有测试回归。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");

let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, extra ? (" :: " + extra) : ""); }
};
const ROOT = path.join(__dirname, "..");
const ac = fs.readFileSync(path.join(ROOT, "www", "js", "app_character.js"), "utf8");
const css = fs.readFileSync(path.join(ROOT, "www", "style.css"), "utf8");
const op5js = fs.readFileSync(path.join(ROOT, "www", "rp", "openings5.js"), "utf8");

function sliceFromTo(src, startNeedle, endNeedle) {
  const a = src.indexOf(startNeedle);
  if (a < 0) return "";
  const b = src.indexOf(endNeedle, a + startNeedle.length);
  return b > a ? src.slice(a, b) : src.slice(a, a + 6000);
}
function pickFn(src, name) {
  const i = src.indexOf("function " + name + "(");
  if (i < 0) return "";
  let d = src.indexOf("{", i), lvl = 0, j = d;
  for (; j < src.length; j++) {
    if (src[j] === "{") lvl++;
    else if (src[j] === "}") { lvl--; if (!lvl) break; }
  }
  return src.slice(i, j + 1);
}
function runTest(file) {
  const r = spawnSync(process.execPath, [path.join(__dirname, file)], { cwd: ROOT, encoding: "utf8" });
  return { ok: r.status === 0, out: String(r.stdout || "") + String(r.stderr || "") };
}

const op5Block = sliceFromTo(ac,
  "/* ============ 角色卡「五幕开场」生成工作室",
  "/* 取卡片全量对象");
const candsFn = sliceFromTo(op5Block, "function openings5CandsHTML", "function openings5LocalHTML");
const studioFn = sliceFromTo(op5Block, "window.openOpenings5Studio =", "/* 取卡片全量对象");
const genFn = sliceFromTo(op5Block, 'if(genBtn){\n    genBtn.addEventListener("click"', "if(candEl){");

const editIdx = op5Block.indexOf('target.closest(\'[data-op5-act="edit"], [data-op5-act="edit-save"], [data-op5-act="edit-cancel"]\')');
const adoptChatIdx = op5Block.indexOf('target.closest(\'[data-op5-act="adopt-chat"]\')');
const adoptIdx = op5Block.indexOf('target.closest(\'[data-op5-act="adopt"]\')');
const refineIdx = op5Block.indexOf('target.closest(\'[data-op5-act="refine-go"]\')');
const editFn = (editIdx >= 0 && adoptChatIdx > editIdx) ? op5Block.slice(editIdx, adoptChatIdx) : "";
const adoptChatFn = (adoptChatIdx >= 0 && adoptIdx > adoptChatIdx) ? op5Block.slice(adoptChatIdx, adoptIdx) : "";
const adoptFn = (adoptIdx >= 0 && refineIdx > adoptIdx) ? op5Block.slice(adoptIdx, refineIdx) : "";
const refineFn = (refineIdx >= 0)
  ? op5Block.slice(refineIdx, op5Block.indexOf('candEl.addEventListener("input"', refineIdx))
  : "";
const helpersFn = sliceFromTo(op5Block, "const readEditValue = (idx)=>{", "const close = ()=>{");

t("定位到候选渲染/编辑/采用/细化/采用并开聊代码块",
  !!op5Block && !!candsFn && !!studioFn && !!genFn && !!editFn && !!adoptChatFn && !!adoptFn && !!refineFn && !!helpersFn);

/* ---------- 1. 候选手动编辑 UI 与行为 ---------- */
t("合格候选有「编辑」按钮，事件走委托且非内联",
  candsFn.includes('data-op5-act="edit"') && candsFn.includes(">编辑</button>")
  && editFn.includes('target.closest(')
  && editFn.includes('data-op5-act="edit-save"')
  && editFn.includes('data-op5-act="edit-cancel"')
  && !/\bonclick\s*=/.test(candsFn) && !/\bonclick\s*=/.test(editFn));
t("invalid 候选不开放编辑（按钮仅 valid 渲染，点击也再校验 valid）",
  candsFn.includes("const editing = valid && editingIdx === idx;")
  && candsFn.includes("const editBtn = valid && !editing")
  && editFn.includes("targetCard.valid !== true")
  && candsFn.includes("不可采用"));
t("编辑态切换为 textarea 并预填当前 text（≤4000 字，转义）",
  candsFn.includes("<textarea") && candsFn.includes('class="op5-edit-text"')
  && candsFn.includes("data-op5-edit-text=") && candsFn.includes('maxlength="4000"')
  && candsFn.includes("${esc(editingDraft)}")
  && css.includes(".op5-edit-text"));
t("编辑态提供「保存修改」「取消」按钮",
  candsFn.includes('data-op5-act="edit-save"') && candsFn.includes(">保存修改</button>")
  && candsFn.includes('data-op5-act="edit-cancel"') && candsFn.includes(">取消</button>")
  && editFn.includes('act === "edit-save"') && editFn.includes('act === "edit-cancel"'));
t("点击编辑只把当前候选切到编辑态并预填，不改正文不落盘",
  editFn.includes("editingIdx = idx;")
  && editFn.includes("editingDraft = String(targetCard.text || \"\").slice(0, 4000);")
  && editFn.includes("renderFive();")
  && !editFn.includes("addItem(") && !editFn.includes("RP_OPENINGS5.save("));
t("保存修改更新候选 text 并保持 valid/idx（浅拷贝保留其他字段）",
  helpersFn.includes("copy.text = nextText;")
  && helpersFn.includes("Number(c.idx) === Number(idx) && c.valid === true")
  && helpersFn.includes("for(const ck in c)")
  && !helpersFn.includes("copy.valid =") && !helpersFn.includes("copy.idx =")
  && helpersFn.includes("String(value == null ? \"\" : value).slice(0, 4000)"));
t("保存/取消都不写入本地开场存储（不自动保存）",
  !editFn.includes("RP_OPENINGS5.save(") && !editFn.includes("addItem(")
  && !helpersFn.includes("RP_OPENINGS5.save(") && !helpersFn.includes("addItem(")
  && !editFn.includes("localStorage") && editFn.includes("尚未写入本地开场")
  && candsFn.includes("未采用不会保存"));
t("取消编辑还原：清空编辑态并重渲染，不应用草稿",
  editFn.includes('if(act === "edit-cancel")')
  && /if\(act === "edit-cancel"\)\{[\s\S]*?editingIdx = 0;[\s\S]*?editingDraft = "";[\s\S]*?renderFive\(\);/.test(editFn));
t("textarea 输入同步草稿（≤4000），保存时读 textarea 当前值",
  op5Block.includes('target.closest("[data-op5-edit-text]")')
  && op5Block.includes("editingDraft = String(editArea.value).slice(0, 4000);")
  && helpersFn.includes("candEl.querySelector('[data-op5-edit-text=\"' + String(idx) + '\"]')")
  && helpersFn.includes("return String(ta.value).slice(0, 4000);"));
t("采用时使用当前编辑后的 text（未保存草稿先应用再 validFive）",
  adoptFn.includes("if(editingIdx === idx){")
  && adoptFn.includes("applyEditDraft(idx)")
  && adoptFn.indexOf("applyEditDraft(idx)") < adoptFn.indexOf("RP_OPENINGS5.validFive(fiveCards)")
  && adoptFn.includes("text: String(picked.text || \"\").trim()"));
t("细化调用使用当前编辑后的正文（正在编辑先取 textarea 值）",
  refineFn.includes("if(editingIdx === idx){")
  && refineFn.includes("applyEditDraft(idx)")
  && refineFn.indexOf("applyEditDraft(idx)") < refineFn.indexOf("RP_OPENINGS5.buildRefineMessages(targetCard.text, note)")
  && refineFn.includes("RP_OPENINGS5.buildRefineMessages(targetCard.text, note)"));
t("细化后仍可手动编辑（候选 valid/idx 不变且渲染编辑按钮）",
  op5js.includes("copy.text = body;") && op5js.includes("copy.valid = true;")
  && candsFn.includes("const editing = valid && editingIdx === idx;")
  && candsFn.includes("const editBtn = valid && !editing"));
t("新生成五幕重置编辑态",
  genFn.includes("editingIdx = 0;") && genFn.includes("editingDraft = \"\";"));

/* ---------- 2. 采用并开聊 ---------- */
t("合格候选增加次按钮「采用并开聊」，invalid 不出现",
  candsFn.includes('data-op5-act="adopt-chat"') && candsFn.includes(">采用并开聊</button>")
  && candsFn.includes("const adoptBtn = valid") && candsFn.includes("不可采用"));
t("采用并开聊先 addItem/save 保存并刷新本地列表/详情",
  adoptChatFn.includes("RP_OPENINGS5.addItem(RP_OPENINGS5.load(scope), {")
  && adoptChatFn.includes("RP_OPENINGS5.save(scope, next)")
  && adoptChatFn.includes("refreshLocal()")
  && adoptChatFn.includes("renderDetail()"));
t("采用并开聊顺序：addItem/save → cardOpenings 找下标 → close → chatWithOpening",
  (() => {
    const a = adoptChatFn.indexOf("RP_OPENINGS5.addItem(");
    const b = adoptChatFn.indexOf("cardOpenings(runId, name)");
    const c = adoptChatFn.indexOf("close();");
    const d = adoptChatFn.indexOf("chatWithOpening(runId, name, openIdx)");
    return a >= 0 && b > a && c > b && d > c;
  })(), adoptChatFn.slice(0, 120));
t("cardOpenings 按精确 text 匹配下标（trim 后严格相等，不用模糊包含）",
  adoptChatFn.includes("const list = cardOpenings(runId, name);")
  && adoptChatFn.includes("itText === savedText")
  && adoptChatFn.includes("if(itText === savedText){ openIdx = oi; break; }")
  && !adoptChatFn.includes("indexOf(savedText)") && !adoptChatFn.includes("includes(savedText)"));
t("找不到下标提示「已保存，请从开场列表打开」且不硬跳",
  (() => {
    const i = adoptChatFn.indexOf("if(openIdx < 0){");
    if (i < 0) return false;
    const j = adoptChatFn.indexOf("close();", i);
    const seg = adoptChatFn.slice(i, j > i ? j : i + 200);
    return seg.includes('op5Msg("已保存，请从开场列表打开")') && seg.includes("return;");
  })());
t("找不到时在 close/chatWithOpening 之前 return",
  adoptChatFn.indexOf("if(openIdx < 0){") < adoptChatFn.indexOf("close();")
  && adoptChatFn.indexOf('op5Msg("已保存，请从开场列表打开")') < adoptChatFn.indexOf("chatWithOpening(runId, name, openIdx)"));
t("关闭工作室 overlay 确保清理（移除节点 + 解绑 keydown）",
  studioFn.includes("if(overlay.parentNode) overlay.parentNode.removeChild(overlay);")
  && studioFn.includes('document.removeEventListener("keydown", onKey)')
  && adoptChatFn.includes("close();"));
t("chatWithOpening 若存在才调用，异常只提示不抛",
  adoptChatFn.includes('if(typeof chatWithOpening === "function")')
  && adoptChatFn.includes("await chatWithOpening(runId, name, openIdx);")
  && adoptChatFn.includes("catch(e)")
  && adoptChatFn.includes("uiMessage("));
t("采用并开聊不直接写聊天历史/主线（交由 chatWithOpening 现有流程）",
  !/\b(?:saveHist|getHist|setHist)\s*\(/.test(op5Block)
  && !op5Block.includes("nd_chat_")
  && !adoptChatFn.includes("saveHist(") && !adoptChatFn.includes("startChat("));
t("原「采用」只保存不跳转的按钮与流程保留",
  candsFn.includes('data-op5-act="adopt"') && candsFn.includes(">采用</button>")
  && adoptFn.includes("RP_OPENINGS5.addItem(RP_OPENINGS5.load(scope), {")
  && adoptFn.includes("RP_OPENINGS5.save(scope, next)")
  && !adoptFn.includes("chatWithOpening(") && !adoptFn.includes("close();"));

/* ---------- 3. 转义/安全/原行为不变 ---------- */
t("工作室动态文本走 esc，提示走 textContent",
  candsFn.includes("esc(editingDraft)") && candsFn.includes("esc(text)")
  && candsFn.includes("esc(title") && candsFn.includes("esc(error)")
  && candsFn.includes("esc(String(idx))")
  && studioFn.includes("msgEl.textContent = String(msg == null ? \"\" : msg)"));
t("工作室无新增内联 onclick/onchange/oninput",
  !/\bon(?:click|change|input|mouseover|blur|focus|keyup|submit)\s*=\s*["']/.test(op5Block)
  && op5Block.includes('addEventListener("click"')
  && op5Block.includes('addEventListener("input"'));
t("原校验/生成/细化流程未被替换（parseFive/validFive/buildRefineMessages/parseRefined/refineCandidate）",
  genFn.includes("RP_OPENINGS5.parseFive(reply)")
  && genFn.includes("RP_OPENINGS5.validFive(cards)")
  && genFn.includes("RP_NET.complete(cfg, msgs, 0.8, null, {maxTokens:3000})")
  && refineFn.includes("RP_OPENINGS5.buildRefineMessages(targetCard.text, note)")
  && refineFn.includes("RP_NET.complete(cfg, refineMsgs, 0.8, null, {maxTokens:1500})")
  && refineFn.includes("RP_OPENINGS5.parseRefined(replyRefine)")
  && refineFn.includes("RP_OPENINGS5.refineCandidate(fiveCards, idx, cleaned)")
  && refineFn.includes("未自动保存"));
t("小手改不改标题/标签：编辑只改 text，采用沿用 picked.title 作 title/label",
  helpersFn.includes("copy.text = nextText;")
  && !helpersFn.includes("copy.title =") && !helpersFn.includes("copy.label =")
  && adoptChatFn.includes("title: picked.title || \"\",")
  && adoptChatFn.includes("label: picked.title || \"自创开场\","));

/* ---------- 4. 候选择染 VM 行为（编辑态/invalid/转义） ---------- */
t("VM 渲染：合格卡有采用/采用并开聊/编辑；编辑态显示 textarea+保存/取消并转义；invalid 无编辑",
  (() => {
    try {
      const esc = s => String(s == null ? "" : s)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const ctx = { esc };
      vm.createContext(ctx);
      vm.runInContext(candsFn, ctx);
      const cardList = [
        { idx: 1, title: "好", text: "合格正文", valid: true, error: "" },
        { idx: 2, title: "改", text: "旧正文", valid: true, error: "" },
        { idx: 3, title: "坏", text: "坏正文", valid: false, error: "太短" }
      ];
      const html = ctx.openings5CandsHTML(cardList, {
        editingIdx: 2,
        editingDraft: "草稿<b>\"X\"</b>",
        notes: {}
      });
      const normalOk = html.includes('data-op5-act="adopt" data-op5-idx="1">采用')
        && html.includes('data-op5-act="adopt-chat" data-op5-idx="1">采用并开聊')
        && html.includes('data-op5-act="edit" data-op5-idx="1">编辑');
      const editingOk = html.includes('data-op5-edit-text="2"')
        && html.includes('maxlength="4000"')
        && html.includes("草稿&lt;b&gt;&quot;X&quot;&lt;/b&gt;")
        && html.includes('data-op5-act="edit-save" data-op5-idx="2">保存修改')
        && html.includes('data-op5-act="edit-cancel" data-op5-idx="2">取消');
      const invalidOk = !html.includes('data-op5-act="edit" data-op5-idx="3"')
        && !html.includes('data-op5-act="adopt-chat" data-op5-idx="3"')
        && !html.includes('data-op5-edit-text="3"')
        && html.includes("不可采用")
        && html.includes("太短");
      return normalOk && editingOk && invalidOk;
    } catch (e) {
      return false;
    }
  })());

/* ---------- 5. 既有测试回归 ---------- */
const regression = [
  ["test_openings5.js", /openings5:\s*61 pass, 0 fail/],
  ["test_openings5_wire.js", /openings5_wire:\s*43 pass, 0 fail/],
  ["test_card_openings.js", /38 pass, 0 fail/],
  /* 2026-12-31 新增 js/app_smallphone.js（app 分段 36）后 app_split 多一条分段可编译检查：46 -> 47 pass。 */
  ["test_app_split.js", /app_split:\s*47 pass, 0 fail/]
];
for (const [file, re] of regression) {
  const r = runTest(file);
  t(file + " 仍通过", r.ok && re.test(r.out), r.out.slice(-200));
}
t("test_xss_guard 仍通过且裸插值不增长", (() => {
  const r = runTest("test_xss_guard.js");
  return r.ok && /xss_guard:\s*14 pass, 0 fail/.test(r.out)
    && /裸 \d+，基线 277/.test(r.out);
})(), (() => runTest("test_xss_guard.js").out.slice(-200))());

console.log(`openings5_ux: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
