/* 同修 v12 回归（2026-12-11）：世界设定文件化 + 女娲式对话编辑。
 * 覆盖：预览不落盘 / 确认落盘 / 拒绝不改 / 坏 JSON 与 LLM 失败明确报错 /
 * 版本历史保留 5 版与回滚生成新版本 / 字数上限 / 有则注入无则不污染 /
 * 手编确认（取消不改）/ 页面接线。LLM 全部 mock，不触真实端点。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");
const { STUDY_FILES, loadStudyFiles, readStudyAll } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const read = f => fs.readFileSync(path.join(WWW, f), "utf8");

function mkStore(init){
  const m = Object.assign({}, init || {});
  const st = {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; }
  };
  st._raw = m;
  return st;
}
function withCfg(store){
  store.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "mock-chat" }));
  return store;
}
function loadDocs(store){
  const ctx = { console, JSON, Math, Date, Promise, localStorage: store };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("rp/llm.js"), ctx);
  vm.runInContext(read("rp/worlddocs.js"), ctx, { filename: "rp/worlddocs.js" });
  return { D: ctx.ND_WORLDDOCS, ctx, store };
}
function loadStudy(store, docs, INDEX){
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  if(INDEX) ctx.INDEX = INDEX;
  ctx.ND_WORLDDOCS = docs;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("rp/llm.js"), ctx);
  loadStudyFiles(ctx, WWW);
  return ctx;
}
function esc(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function loadUI(D, store, opts){
  opts = opts || {};
  const els = {};
  const el = () => ({ innerHTML: "", textContent: "", value: "", style: {}, classList: { add(){}, remove(){} } });
  const document = {
    body: { classList: { remove(){} }, scrollHeight: 0 },
    getElementById: id => els[id] || (els[id] = el()),
    createElement: el, querySelectorAll: () => [], addEventListener(){}
  };
  const ctx = {
    console, JSON, Math, Date, Promise, localStorage: store, document,
    ND_WORLDDOCS: D, NAV: "product", __backAction: null,
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    tabs: { classList: { add(){}, remove(){} } },
    __worldEsc: esc, esc: esc,
    jq: s => String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n"),
    icon: () => "<i></i>",
    worldCurrent: () => ({ runId: "book1", name: "海边世界" }),
    worldIndexEntry: id => (id === "book1" ? { run_id: "book1", novel: "实验书" } : null),
    worldName: () => "海边世界",
    showWorldHome: () => { ctx.__home = (ctx.__home || 0) + 1; },
    rpToast: msg => { ctx.__toast = msg; },
    uiConfirm: opts.confirm || (async () => true),
    uiMessage: opts.message || (async () => {}),
    scrollTo(){}
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("rp/llm.js"), ctx);
  vm.runInContext(read("js/app_worlddocs.js"), ctx, { filename: "js/app_worlddocs.js" });
  ctx.els = els;
  return ctx;
}
const planJSON = (content, summary) => JSON.stringify({
  summary: summary || "把世界改成海边旧书店",
  files: [{ id: "world", reason: "整体氛围与地点", content: content }]
});

(async () => {
  /* ---------- 1. 预览不落盘：手编预览 / LLM 方案都只读 ---------- */
  {
    const store = withCfg(mkStore());
    const { D } = loadDocs(store);
    D.save("book1", "world", "旧城，雨夜。", { now: 1000 });
    const before = store.getItem(D.keyOf("book1"));

    const pv = D.preview("book1", [{ id: "world", content: "旧城，雨夜。\n海边旧书店，潮声。" }]);
    t("预览成功", pv.ok === true);
    t("预览不改存储", store.getItem(D.keyOf("book1")) === before);
    t("预览给出逐行 diff", pv.files[0].diff.some(d => d.op === "+") && pv.files[0].diff.some(d => d.op === " "));
    t("预览标出保留行", pv.files[0].diff.some(d => d.op === " "));

    D.setLLM(async () => planJSON("海边旧书店，潮声。"));
    const r = await D.plan("book1", "把世界改成海边旧书店");
    t("LLM 方案生成成功", r.ok === true, r.error || "");
    t("方案含文件与改动说明", r.plan.files.length === 1 && r.plan.files[0].reason.length > 0);
    t("方案预览同样不落盘", store.getItem(D.keyOf("book1")) === before);
  }

  /* ---------- 2. LLM 失败 / 坏 JSON：明确报错，不假改 ---------- */
  {
    const store = withCfg(mkStore());
    const { D } = loadDocs(store);
    D.save("book1", "world", "原来的世界。", { now: 1000 });
    const before = store.getItem(D.keyOf("book1"));

    D.setLLM(async () => "抱歉，我这次不输出 JSON");
    let r = await D.plan("book1", "改成海边");
    t("坏 JSON 明确报错", r.ok === false && r.error.includes("JSON"), r.error || "");
    t("坏 JSON 不改存储", store.getItem(D.keyOf("book1")) === before);

    D.setLLM(async () => { throw new Error("down"); });
    r = await D.plan("book1", "改成海边");
    t("LLM 失败明确报错", r.ok === false && r.error.includes("女娲调用失败"), r.error || "");
    t("LLM 失败不改存储", store.getItem(D.keyOf("book1")) === before);

    const { D: D2 } = loadDocs(mkStore());
    r = await D2.plan("book1", "改成海边");
    t("未配置模型明确报错", r.ok === false && r.error.includes("还没有配置"), r.error || "");
  }

  /* ---------- 3. 确认落盘 / 拒绝不改 ---------- */
  {
    const store = withCfg(mkStore());
    const { D } = loadDocs(store);
    D.save("book1", "world", "旧城，雨夜。", { now: 1000 });
    D.setLLM(async () => planJSON("海边旧书店，潮声。", "改地点与氛围"));
    const r = await D.plan("book1", "改成海边旧书店");
    assert.equal(r.ok, true, r.error || "");
    const before = store.getItem(D.keyOf("book1"));
    /* 拒绝 = 不调用 applyPlan，存储不变（页面放弃按钮走同一语义）。 */
    t("方案未确认前拒绝不改", store.getItem(D.keyOf("book1")) === before);
    const ap = D.applyPlan("book1", r.plan, { now: 2000 });
    t("确认后整份写入", ap.ok === true && ap.changed.indexOf("world") >= 0, ap.error || "");
    t("落盘文本是方案内容", D.get("book1", "world").text === "海边旧书店，潮声。");
    t("落盘生成新版本", D.get("book1", "world").versions.length === 2);
  }

  /* ---------- 4. 版本历史：最近 5 版、回滚生成新版本 ---------- */
  {
    const { D } = loadDocs(mkStore());
    for(let i = 1; i <= 7; i++) D.save("book1", "world", "第 " + i + " 版", { now: 1000 + i });
    const d = D.get("book1", "world");
    t("只保留最近 5 版", d.versions.length === 5);
    t("最新版在历史末尾", d.versions[4].text === "第 7 版");
    t("更早的版本被挤出保留范围", !d.versions.some(v => v.text === "第 2 版"));
    const oldestKept = D.history("book1", "world").slice(-1)[0];
    t("历史页新的在前", D.history("book1", "world")[0].text === "第 7 版");
    const rr = D.restore("book1", "world", oldestKept.id, { now: 9000 });
    t("回滚成功", rr.ok === true, rr.error || "");
    const after = D.get("book1", "world");
    t("回滚写回旧文本", after.text === oldestKept.text);
    t("回滚生成新版本", after.versions.length === 5 && after.versions[4].text === oldestKept.text);
    t("回滚不丢现有历史", after.versions.some(v => v.text === "第 7 版") && after.versions[4].note.indexOf("回滚") >= 0);
    const bad = D.restore("book1", "world", "not-a-version");
    t("回滚未知版本明确报错", bad.ok === false && bad.error.includes("找不到"));
  }

  /* ---------- 5. 字数上限：超限整次拒绝，绝不静默截断 ---------- */
  {
    const { D, store } = loadDocs(mkStore());
    D.save("book1", "world", "ok", { now: 1000 });
    const before = store.getItem(D.keyOf("book1"));
    const long = "字".repeat(D.MAX_CHARS + 1);
    const r = D.save("book1", "world", long, { now: 2000 });
    t("超单文件上限拒绝保存", r.ok === false && r.error.includes("字数上限"), r.error || "");
    t("超限不改旧文本", D.get("book1", "world").text === "ok");
    t("超限不写存储", store.getItem(D.keyOf("book1")) === before);
    t("恰好上限可以保存", D.save("book1", "world", "字".repeat(D.MAX_CHARS), { now: 3000 }).ok === true);
    const multi = D.saveAll("book1", [
      { id: "characters", content: "角色补充" },
      { id: "relations", content: long }
    ], { now: 4000 });
    t("多文件里任一超限整次不写", multi.ok === false && D.get("book1", "characters").text === "");
  }

  /* ---------- 6. 注入条件：有则注入，无则不污染；按书名找回书包 ---------- */
  {
    const store = mkStore();
    const { D, ctx } = loadDocs(store);
    t("没有设定时注入为空", D.promptFor("book1") === "" && D.promptFor({ bookId: "book1" }) === "");
    D.save("book1", "world", "海边旧书店。", { now: 1000 });
    D.save("book1", "characters", "导师说话轻一点。", { now: 1001 });
    D.save("book1", "relations", "林黛玉是贾宝玉的表妹。", { now: 1002 });
    const block = D.promptFor("book1");
    t("有设定时注入世界叙事", block.includes("海边旧书店"));
    t("有设定时注入角色补充", block.includes("导师说话轻一点"));
    t("有设定时注入关系", block.includes("林黛玉是贾宝玉的表妹"));
    t("注入块标明用户层", block.includes("世界设定 · 用户层"));
    ctx.INDEX = [{ run_id: "run-hong", novel: "红楼梦" }];
    D.save("run-hong", "world", "大观园今天下雨。", { now: 1100 });
    t("共读课按书名找回所属书包装定", D.promptFor({ bookId: "up_origin", bookTitle: "红楼梦" }).includes("大观园今天下雨"));
  }

  /* ---------- 7. 同修导师 prompt：有设定才注入 ---------- */
  {
    const store = mkStore();
    const { D } = loadDocs(store);
    const ctx = loadStudy(store, D);
    const E = ctx.ND_STUDY;
    E.start(1000);
    t("无设定时导师 prompt 不出现注入块", E.buildTutorPrompt(E.load(), {}).indexOf("世界设定 · 用户层") < 0);

    D.save("book1", "world", "海边旧书店。", { now: 1000 });
    D.save("book1", "characters", "导师说话轻一点。", { now: 1001 });
    E.setOriginalLoader(async () => ({ title: "实验书", chapters: [{ t: "第一章", x: "第一段原文一句。\n\n第二段。" }] }));
    const bc = await E.beginOriginalChapter("book1", 0, { bookTitle: "实验书" });
    assert.equal(bc.ok, true, bc.error || "");
    const ap = E.applyExtraction(bc.course.id, [{
      title: "原文一", quote: "第一段原文一句。", conclusion: "原文一结论",
      question: "原文一问题？", hints: ["a", "b", "c"]
    }], { sectionId: "sec1" });
    assert.equal(ap.ok, true, ap.error || "");
    E.startLesson(bc.course.id, 2000);
    const prompt = E.buildTutorPrompt(E.load(), {});
    t("导师 prompt 注入世界叙事", prompt.includes("海边旧书店"));
    t("导师 prompt 注入角色补充", prompt.includes("导师说话轻一点"));
  }

  /* ---------- 8. 群聊 prompt 接线（标准串行群聊） ---------- */
  {
    const chatsrc = read("rp/chat.js");
    t("群聊 prompt 注入世界设定", chatsrc.indexOf("ND_WORLDDOCS.promptFor({ runId: runId, bookTitle: run.novel })") >= 0);
    t("群聊注入有内容才追加", /if\(_wd\) b\.messages\[0\]\.content \+=/.test(chatsrc));
  }

  /* ---------- 9. 页面：手编必须确认；取消不改 ---------- */
  {
    const store = mkStore();
    const { D } = loadDocs(store);
    D.save("book1", "world", "原来的世界。", { now: 1000 });
    const ui = loadUI(D, store);
    vm.runInContext("worldDocsOpen('book1')", ui);
    t("文档页列出三份设定", ["世界叙事", "角色补充", "关系设定"].every(s => ui.view.innerHTML.indexOf(s) >= 0));
    t("文档页有编辑器与保存入口", ui.view.innerHTML.indexOf('id="wd_editor"') >= 0 && ui.view.innerHTML.indexOf("worldDocsSave()") >= 0);
    t("文档页可看版本历史", ui.view.innerHTML.indexOf("版本历史") >= 0);

    vm.runInContext("worldDocsInput('手编新内容')", ui);
    await vm.runInContext("worldDocsSave()", ui);
    t("手编确认后落盘", D.get("book1", "world").text === "手编新内容");
    t("手编写入有版本", D.get("book1", "world").versions.some(v => v.note === "手编"));

    const store2 = withCfg(mkStore());
    const { D: D2 } = loadDocs(store2);
    D2.save("book1", "world", "原来的世界。", { now: 1000 });
    const ui2 = loadUI(D2, store2, { confirm: async () => false });
    vm.runInContext("worldDocsOpen('book1')", ui2);
    vm.runInContext("worldDocsInput('被取消的内容')", ui2);
    await vm.runInContext("worldDocsSave()", ui2);
    t("手编取消不改", D2.get("book1", "world").text === "原来的世界。");
  }

  /* ---------- 10. 女娲对话：预览不落盘、放弃不改、确认落盘、失败报错 ---------- */
  {
    const store = withCfg(mkStore());
    const { D } = loadDocs(store);
    D.save("book1", "world", "旧城，雨夜。", { now: 1000 });
    const before = store.getItem(D.keyOf("book1"));
    D.setLLM(async () => planJSON("海边旧书店，潮声。\n保留人物关系。", "<b>改成海边</b>"));
    const ui = loadUI(D, store);
    vm.runInContext("worldNuwaOpen('book1')", ui);
    ui.els.wd_chat_in = { value: "把世界改成海边旧书店", textContent: "", style: {}, classList: { add(){}, remove(){} } };
    await vm.runInContext("worldNuwaSend()", ui);
    t("对话生成逐文件方案", ui.view.innerHTML.indexOf("改动方案") >= 0 && ui.view.innerHTML.indexOf("世界叙事") >= 0);
    t("对话预览显示增删行", ui.view.innerHTML.indexOf("wd-add") >= 0 && ui.view.innerHTML.indexOf("wd-del") >= 0);
    t("方案里模型文本被转义", ui.view.innerHTML.indexOf("&lt;b&gt;改成海边&lt;/b&gt;") >= 0 && ui.view.innerHTML.indexOf("<b>改成海边</b>") < 0);
    t("确认前对话不落盘", store.getItem(D.keyOf("book1")) === before);

    vm.runInContext("worldNuwaCancel()", ui);
    t("放弃后 pending 清空", vm.runInContext("__wd.pending", ui) === null);
    t("放弃不改存储", store.getItem(D.keyOf("book1")) === before);
    t("放弃有明确回执", ui.view.innerHTML.indexOf("这次不改") >= 0);

    ui.els.wd_chat_in.value = "再改一次";
    await vm.runInContext("worldNuwaSend()", ui);
    await vm.runInContext("worldNuwaApply()", ui);
    t("确认后女娲写入", D.get("book1", "world").text.includes("海边旧书店"));
    t("女娲写入留版本", D.get("book1", "world").versions.some(v => v.note === "女娲对话"));
    t("写入后 pending 清空", vm.runInContext("__wd.pending", ui) === null);

    const store2 = withCfg(mkStore());
    const { D: D2 } = loadDocs(store2);
    D2.save("book1", "world", "原来的世界。", { now: 1000 });
    D2.setLLM(async () => { throw new Error("down"); });
    const ui2 = loadUI(D2, store2);
    vm.runInContext("worldNuwaOpen('book1')", ui2);
    ui2.els.wd_chat_in = { value: "改一下", textContent: "", style: {}, classList: { add(){}, remove(){} } };
    await vm.runInContext("worldNuwaSend()", ui2);
    t("失败在对话里明确报错", ui2.view.innerHTML.indexOf("女娲调用失败") >= 0);
    t("失败不落盘", D2.get("book1", "world").text === "原来的世界。");
    t("失败后无待确认方案", vm.runInContext("__wd.pending", ui2) === null);
  }

  /* ---------- 12. 打磨回归 W1: 草稿不串书 ---------- */
  {
    const store = mkStore();
    const { D } = loadDocs(store);
    D.save("book1", "world", "甲书内容。", { now: 1000 });
    D.save("book2", "world", "乙书内容。", { now: 1000 });
    const ui = loadUI(D, store);
    vm.runInContext("worldDocsOpen('book1')", ui);
    vm.runInContext("worldDocsInput('甲书未保存草稿')", ui);
    vm.runInContext("worldDocsOpen('book2')", ui);
    t("W1 切书后编辑器显示乙书自己的内容",
      ui.view.innerHTML.indexOf("甲书未保存草稿") < 0 && ui.view.innerHTML.indexOf("乙书内容。") >= 0);
    vm.runInContext("worldDocsInput('乙书新设定')", ui);
    await vm.runInContext("worldDocsSave()", ui);
    t("W1 在乙书保存不会把甲书草稿落进乙书", D.get("book2", "world").text === "乙书新设定");
  }

  /* ---------- 13. 打磨回归 W2: save/restore 意外抛错不静默 ---------- */
  {
    const store = mkStore();
    const { D } = loadDocs(store);
    D.save("book1", "world", "原来的世界。", { now: 1000 });
    const seen = [];
    const ui = loadUI(D, store, { message: async (title, msg) => { seen.push(title + " " + msg); } });
    vm.runInContext("worldDocsOpen('book1')", ui);
    vm.runInContext("worldDocsInput('手编新内容')", ui);
    const realSave = D.save;
    D.save = function(){ throw new Error("boom-save"); };
    let threw = false;
    try{ await vm.runInContext("worldDocsSave()", ui); }catch(e){ threw = true; }
    D.save = realSave;
    t("W2 save 抛错不向外冒（页面自己消化）", !threw);
    t("W2 save 抛错有明确回执", seen.join("|").indexOf("boom-save") >= 0, seen.join("|"));
    t("W2 save 抛错后草稿保留（不丢用户文本）", vm.runInContext("__wd.drafts.world", ui) === "手编新内容");

    vm.runInContext("worldDocsHistoryToggle()", ui); /* 打开历史面板才有回滚按钮 */
    const realRestore = D.restore;
    D.restore = function(){ throw new Error("boom-restore"); };
    threw = false;
    try{ await vm.runInContext("worldDocsRestore('v1000_1')", ui); }catch(e){ threw = true; }
    D.restore = realRestore;
    t("W2 restore 抛错不向外冒", !threw);
    t("W2 restore 抛错有明确回执", seen.join("|").indexOf("boom-restore") >= 0, seen.join("|"));
  }

  /* ---------- 14. 打磨回归 W3: 女娲过期回包不污染会话/不盖视图 ---------- */
  {
    const store = withCfg(mkStore());
    const { D } = loadDocs(store);
    D.save("book1", "world", "旧城。", { now: 1000 });
    let res; const dp = new Promise(rz => { res = rz; });
    D.setLLM(() => dp);
    const ui = loadUI(D, store);
    ui.showWorldHome = () => { ui.view.innerHTML = "HOME"; ui.__home = (ui.__home || 0) + 1; };
    vm.runInContext("worldNuwaOpen('book1')", ui);
    ui.els.wd_chat_in = { value: "第一个请求", textContent: "", style: {}, classList: { add(){}, remove(){} } };
    const sp = vm.runInContext("worldNuwaSend()", ui);
    vm.runInContext("worldNuwaOpen('book1')", ui); /* 会话重置后旧请求回包应作废 */
    res(planJSON("过期方案内容", "过期摘要"));
    await sp;
    t("W3 重开后过期回包不设 pending", vm.runInContext("__wd.pending", ui) === null);
    t("W3 过期回包不往新会话塞消息", vm.runInContext("__wd.msgs.length", ui) === 1);
    t("W3 过期回包不重画页面", ui.view.innerHTML.indexOf("过期摘要") < 0);

    /* 离开页面（系统返回链）后回包不得盖回当前视图 */
    let res2; const dp2 = new Promise(rz => { res2 = rz; });
    D.setLLM(() => dp2);
    vm.runInContext("worldNuwaOpen('book1')", ui);
    ui.els.wd_chat_in = { value: "第二个请求", textContent: "", style: {}, classList: { add(){}, remove(){} } };
    const sp2 = vm.runInContext("worldNuwaSend()", ui);
    vm.runInContext("typeof worldDocsBack === 'function' ? worldDocsBack() : __backAction()", ui);
    ui.view.innerHTML = "HOME";
    res2(planJSON("第二个方案", "第二个摘要"));
    await sp2;
    t("W3 离开后过期回包不盖视图", ui.view.innerHTML === "HOME");

    /* 切到手编文档后回包不得盖视图，但会话内消息应保留（回来可见） */
    let res3; const dp3 = new Promise(rz => { res3 = rz; });
    D.setLLM(() => dp3);
    vm.runInContext("worldNuwaOpen('book1')", ui);
    ui.els.wd_chat_in = { value: "第三个请求", textContent: "", style: {}, classList: { add(){}, remove(){} } };
    const sp3 = vm.runInContext("worldNuwaSend()", ui);
    vm.runInContext("worldDocsOpen('book1')", ui);
    const docsHTML = ui.view.innerHTML;
    res3(planJSON("第三个方案", "第三个摘要"));
    await sp3;
    t("W3 切到手编页后回包不盖视图", ui.view.innerHTML === docsHTML);
    t("W3 会话未作废时回包保留到 msgs", vm.runInContext("__wd.msgs.some(function(m){return m.text==='第三个摘要';})", ui) === true);
  }

  /* ---------- 15. 打磨回归 W4: tab 回退同步 + 回世界统一走 worldDocsBack ---------- */
  {
    const src = read("js/app_worlddocs.js");
    t("W4 回世界按钮走 worldDocsBack（同步作废会话）", src.indexOf('onclick="worldDocsBack()"') >= 0 && src.indexOf('onclick="showWorldHome()"') < 0);
    const store = mkStore();
    const { D } = loadDocs(store);
    D.save("book1", "world", "世界正文。", { now: 1000 });
    const ui = loadUI(D, store);
    vm.runInContext("worldDocsOpen('book1')", ui);
    vm.runInContext("__wd.tab = 'ghost'", ui);
    vm.runInContext("worldDocsRender()", ui);
    t("W4 回退展示时 __wd.tab 同步到实际展示的文件", vm.runInContext("__wd.tab", ui) === "world");
    vm.runInContext("worldDocsInput('回退后编辑')", ui);
    await vm.runInContext("worldDocsSave()", ui);
    t("W4 回退后可保存到自己展示的文件", D.get("book1", "world").text === "回退后编辑");
  }

  /* ---------- 17. 打磨回归 W5: 女娲入口切书同样作废跨书草稿 ---------- */
  {
    const store = withCfg(mkStore());
    const { D } = loadDocs(store);
    D.save("book1", "world", "甲书内容。", { now: 1000 });
    D.save("book2", "world", "乙书内容。", { now: 1000 });
    const ui = loadUI(D, store);
    vm.runInContext("worldDocsOpen('book1')", ui);
    vm.runInContext("worldDocsInput('甲书未保存草稿')", ui);
    vm.runInContext("worldNuwaOpen('book2')", ui);  /* 切书走女娲入口，不经过文档页 */
    vm.runInContext("worldDocsOpen('book2')", ui);  /* 女娲页「手编文档」按钮路径 */
    t("W5 经女娲切书后旧草稿不得串进新书编辑器",
      ui.view.innerHTML.indexOf("甲书未保存草稿") < 0 && ui.view.innerHTML.indexOf("乙书内容。") >= 0);
    await vm.runInContext("worldDocsSave()", ui);
    t("W5 旧草稿不会被顺手保存进乙书", D.get("book2", "world").text === "乙书内容。");
    vm.runInContext("worldDocsInput('乙书新设定')", ui);
    await vm.runInContext("worldDocsSave()", ui);
    t("W5 清空后乙书自身编辑保存正常", D.get("book2", "world").text === "乙书新设定");
  }

  /* ---------- 16. 回归护栏: 配额满与坏 JSON（修复前后都应绿） ---------- */
  {
    const store = mkStore();
    const { D } = loadDocs(store);
    D.save("book1", "world", "基线。", { now: 1000 });
    const seen2 = [];
    const ui = loadUI(D, store, { message: async (title, msg) => { seen2.push(title + " " + msg); } });
    vm.runInContext("worldDocsOpen('book1')", ui);
    vm.runInContext("worldDocsInput('配额满内容')", ui);
    const realSet = store.setItem;
    store.setItem = function(){ throw new Error("QuotaExceededError"); };
    let threw = false;
    try{ await vm.runInContext("worldDocsSave()", ui); }catch(e){ threw = true; }
    store.setItem = realSet;
    t("配额满保存不崩", !threw);
    t("配额满保存失败有回执", seen2.join("|").indexOf("写入失败") >= 0, seen2.join("|"));
    t("配额满保存失败不覆盖旧数据", D.get("book1", "world").text === "基线。");
    t("配额满保存失败草稿保留", vm.runInContext("__wd.drafts.world", ui) === "配额满内容");
    store.setItem("nd_world_docs:book1", "{坏坏的 JSON");
    let threw2 = false;
    try{ vm.runInContext("worldDocsRender()", ui); }catch(e){ threw2 = true; }
    t("存储被写坏后重新渲染不崩", !threw2);
  }

  /* ---------- 11. 世界页入口接线 ---------- */
  {
    const worldsrc = read("js/app_world.js");
    t("世界页有文档入口", worldsrc.indexOf("worldDocsOpen()") >= 0 && worldsrc.indexOf(">文档<") >= 0);
    t("世界页有自定义入口", worldsrc.indexOf("worldNuwaOpen()") >= 0 && worldsrc.indexOf(">自定义<") >= 0);
    const study = readStudyAll(WWW);
    t("导师主讲 prompt 接入设定", study.indexOf("worldSettingPrompt(lessonOf(s))") >= 0);
    const html = read("index.html");
    t("加载世界设定引擎", html.indexOf('src="rp/worlddocs.js"') >= 0);
    t("加载设定页面分段", html.indexOf('src="js/app_worlddocs.js"') >= 0);
  }

  console.log(`worlddocs: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
