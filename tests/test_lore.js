/* app_lore.js 打磨回归 (polish/lore-qwen)。
 * 纯 Node vm 加载 rp/{escutil,scope,lorebook,prompt}.js + js/app_lore.js,
 * 直接调用 window.loreXxx / regexXxx 等函数,验证:
 *  - 坏数据(JSON 对象/标量、null 条目、越界索引)不崩、不写出洞数组
 *  - 配额失败不当报成功 (importStLore)
 *  - copyTask 对缺 characters 的老任务不崩
 *  - regexOffToggle 写失败时复选框回滚
 * 先红后绿:本文件首 commit 只含失败断言(旧代码红),随后代码修复转绿。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
const t = (n, fn) => {
  try { fn(); pass++; console.log("ok -", n); }
  catch (e) { fail++; console.log("FAIL -", n, "\n     ", e.message); }
};

/* ---------- 假环境 ---------- */
function mkEnv(){
  const store = {};
  let throwOn = null; /* 函数或字符串:命中 key 时 setItem 抛配额错 */
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => {
      if (typeof throwOn === "function" ? throwOn(k) : throwOn === k)
        throw Object.assign(new Error("quota exceeded"), { code: 22 });
      store[k] = String(v);
    },
    removeItem: k => { delete store[k]; },
    clear: () => { for (const k in store) delete store[k]; },
    key: i => Object.keys(store)[i] || null,
    get length(){ return Object.keys(store).length; }
  };
  const els = {};               /* id -> 假元素 */
  const toasts = [], downloads = [], navCalls = [];
  const ui = { confirmYes: true, nextFileText: null };
  const mkEl = (id) => (els[id] = els[id] || {
    id, value: "", checked: false, innerHTML: "", textContent: "",
    style: {}, addEventListener(){}, querySelectorAll: () => [],
    classList: { remove(){}, add(){}, contains(){ return false; } }
  });
  const document = {
    getElementById: id => els[id] || null,
    querySelector: s => els[String(s).replace(/^#/, "")] || null,
    createElement: tag => ({
      tagName: tag, style: {}, value: "", checked: false, type: "", accept: "",
      files: null, onchange: null,
      click(){ if (tag === "input" && this.onchange){ this.files = [{ name: "x.json", __text: ui.nextFileText }]; this.onchange(); } },
      appendChild(){}, select(){}
    }),
    body: { classList: { remove(){}, add(){}, contains(){ return false; } }, appendChild(){}, removeChild(){} },
    execCommand: () => true
  };
  const ctx = {
    console, JSON, Math, Date, parseInt, parseFloat, isFinite, isNaN, String, Number,
    Array, Object, RegExp, Error, Promise, encodeURIComponent, decodeURIComponent,
    localStorage, document, navigator: {},
    setTimeout: (fn) => { fn(); return 0; }, clearTimeout(){},
    setInterval: () => 0, clearInterval(){},
    window: null, globalThis: null,
    CHAT: { mode: "single", runId: "r1", name: "阿绫", members: [] },
    __DATA__: { runs: { r1: { novel: "红楼梦" } } },
    getRpCfg: () => ({ maxContext: 8192 }),
    rpToast: m => toasts.push(String(m)),
    rpToastOnce: m => toasts.push(String(m)),
    isQuotaErr: e => !!e && (e.code === 22 || e.code === 1014 || /quota|storage|exceed|已满/i.test(String(e && e.message))),
    icon: () => "◈",
    downloadJson: (name, obj) => downloads.push([name, obj]),
    uiConfirm: async () => ui.confirmYes,
    achvUnlock: () => {},
    showChat: () => navCalls.push("showChat"),
    setTab: (x) => navCalls.push("setTab:" + x),
    setNav: (x) => navCalls.push("setNav:" + x),
    __scrollKeepBegin: () => ({}), __scrollKeepEnd: () => {},
    RP_AIFILL: { btn: () => "" },
    $: s => els[String(s).replace(/^#/, "")] || null,
    FileReader: class { readAsText(f){ this.result = f.__text; if (this.onload) this.onload(); } },
    scrollTo(){},
    view: mkEl("__view"), titleEl: mkEl("__title"), subEl: mkEl("__sub")
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ["rp/escutil.js", "rp/scope.js", "rp/lorebook.js", "rp/prompt.js", "js/app_lore.js"]
    .forEach(f => vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f }));
  vm.runInContext("var esc = escH;", ctx);
  const run = code => vm.runInContext(code, ctx);
  const J = k => JSON.parse(store[k]);
  return { ctx, run, store, J, els, mkEl, toasts, downloads, navCalls, ui, setThrow: f => { throwOn = f; } };
}

/* ================= 1. 坏 JSON 顶层值: 不许把非数组喂给调用方 ================= */
t("getLore: 存的是 JSON 对象时返回数组而非对象", () => {
  const e = mkEnv();
  e.store["nd_lore_r1"] = '{"a":1}';
  assert(Array.isArray(e.run('getLore("r1")')), "getLore 返回了非数组");
});
t("getLore: 坏 JSON / 标量返回空数组", () => {
  const e = mkEnv();
  e.store["nd_lore_r1"] = "{not json";
  assert.strictEqual(e.run('JSON.stringify(getLore("r1"))'), "[]");
  e.store["nd_lore_r1"] = '"str"';
  assert(Array.isArray(e.run('getLore("r1")')));
});
t("renderLoreList: 顶层对象坏数据不崩", () => {
  const e = mkEnv();
  e.store["nd_lore_r1"] = '{"a":1}';
  e.run('renderLoreList("r1")');
});
t("getRegexUI: 顶层字符串坏数据返回数组", () => {
  const e = mkEnv();
  e.store["nd_regex_r1_阿绫"] = '"str"';
  assert(Array.isArray(e.run('getRegexUI("r1","阿绫")')));
});
t("getTasks: 顶层对象坏数据返回数组, showTasks 不崩", () => {
  const e = mkEnv();
  e.store["nd_tasks_v1"] = '{"x":1}';
  assert(Array.isArray(e.run('getTasks()')));
  e.run('showTasks()');
});

/* ================= 2. 数组里的 null 条目: 操作不崩 ================= */
t("loreToggle: null 条目不抛 TypeError", () => {
  const e = mkEnv();
  e.store["nd_lore_r1"] = "[null]";
  e.run('loreToggle("r1",0)');
});
t("loreMove: null 条目不抛 TypeError", () => {
  const e = mkEnv();
  e.store["nd_lore_r1"] = '[null,{"content":"a"}]';
  e.run('loreMove("r1",0,1)');
});
t("regexToggle: null 条目不抛 TypeError", () => {
  const e = mkEnv();
  e.store["nd_regex_r1_阿绫"] = "[null]";
  e.run('regexToggle("r1","阿绫",0)');
});

/* ================= 3. loreSave 越界索引: 不许写出洞数组 ================= */
t("loreSave: 陈旧索引(>=长度)按新增处理, 不产生 null 洞", () => {
  const e = mkEnv();
  e.store["nd_lore_r1"] = '[{"name":"甲","content":"a"},{"name":"乙","content":"b"}]';
  e.mkEl("l_title").value = "丙";
  e.mkEl("l_keys").value = "钥匙";
  e.mkEl("l_content").value = "丙的内容";
  e.mkEl("l_comment").value = "";
  e.mkEl("l_en").checked = true;
  e.mkEl("l_const").checked = false;
  e.mkEl("l_prob").value = "100";
  e.mkEl("l_minmsg").value = "0";
  e.mkEl("l_case").checked = false;
  e.mkEl("l_whole").checked = true;
  e.mkEl("l_keys2").value = "";
  e.mkEl("l_logic").value = "0";
  e.mkEl("l_group").value = "";
  e.mkEl("l_knowers").value = "";
  e.mkEl("l_gweight").value = "100";
  e.mkEl("l_prioin").checked = false;
  e.mkEl("l_place").value = "default";
  e.mkEl("l_placepos").value = "after";
  e.mkEl("l_depth").value = "";
  e.run('loreSave("r1",9)');
  const a = e.J("nd_lore_r1");
  assert.strictEqual(a.length, 3, "长度应为 3,实为 " + a.length);
  assert(a.every(x => x != null), "数组里出现了 null 洞: " + JSON.stringify(a));
  assert.strictEqual(a[2].name, "丙");
  assert.strictEqual(a[2].priority, 3, "按新增处理时 priority 应为末尾");
});
t("loreSave: 正常索引仍是原位覆盖", () => {
  const e = mkEnv();
  e.store["nd_lore_r1"] = '[{"id":"u1","name":"甲","content":"a"}]';
  e.mkEl("l_title").value = "甲改";
  e.mkEl("l_keys").value = "";
  e.mkEl("l_content").value = "改后";
  e.mkEl("l_comment").value = "";
  e.mkEl("l_en").checked = true;
  e.mkEl("l_const").checked = false;
  e.mkEl("l_prob").value = "100";
  e.mkEl("l_minmsg").value = "0";
  e.mkEl("l_case").checked = false;
  e.mkEl("l_whole").checked = true;
  e.mkEl("l_keys2").value = "";
  e.mkEl("l_logic").value = "0";
  e.mkEl("l_group").value = "";
  e.mkEl("l_knowers").value = "";
  e.mkEl("l_gweight").value = "100";
  e.mkEl("l_prioin").checked = false;
  e.mkEl("l_place").value = "default";
  e.mkEl("l_placepos").value = "after";
  e.mkEl("l_depth").value = "";
  e.run('loreSave("r1",0)');
  const a = e.J("nd_lore_r1");
  assert.strictEqual(a.length, 1);
  assert.strictEqual(a[0].id, "u1", "原位编辑应保留原 id");
  assert.strictEqual(a[0].name, "甲改");
});

/* ================= 4. 配额失败: 不许谎报成功 ================= */
function doImport(e, payload){
  e.ui.nextFileText = JSON.stringify(payload);
  e.run('importStLore("r1")');
}
const ST_LORE = { entries: { "0": { content: "测试条目内容", key: ["测试"], comment: "测试词" } } };
t("importStLore: 成功导入 N 条且落盘", () => {
  const e = mkEnv();
  doImport(e, ST_LORE);
  const a = e.J("nd_lore_r1");
  assert.strictEqual(a.length, 1);
  assert(e.toasts.some(x => x.indexOf("已导入") === 0), "应有成功 toast");
});
t("importStLore: 写失败(配额)时不得报「已导入」", () => {
  const e = mkEnv();
  e.setThrow(k => k.indexOf("nd_lore_") === 0);
  doImport(e, ST_LORE);
  assert(!e.toasts.some(x => x.indexOf("已导入") === 0),
    "保存失败却报了成功: " + JSON.stringify(e.toasts));
  assert(e.toasts.some(x => x.indexOf("存储空间已满") >= 0), "应提示配额满: " + JSON.stringify(e.toasts));
});
t("loreSave: 写失败(配额)时不得静默,列表回到真实状态", () => {
  const e = mkEnv();
  e.store["nd_lore_r1"] = "[]";
  ["l_title","l_keys","l_content","l_comment","l_keys2","l_group","l_knowers"].forEach(id => e.mkEl(id).value = "");
  ["l_en","l_const","l_case","l_whole","l_prioin"].forEach(id => { e.mkEl(id).checked = false; });
  e.mkEl("l_title").value = "甲"; e.mkEl("l_content").value = "内容";
  e.mkEl("l_prob").value = "100"; e.mkEl("l_minmsg").value = "0";
  e.mkEl("l_gweight").value = "100"; e.mkEl("l_logic").value = "0";
  e.mkEl("l_place").value = "default"; e.mkEl("l_placepos").value = "after"; e.mkEl("l_depth").value = "";
  e.setThrow(k => k.indexOf("nd_lore_") === 0);
  e.run('loreSave("r1",null)');
  assert(e.toasts.some(x => x.indexOf("存储空间已满") >= 0), "应提示配额满: " + JSON.stringify(e.toasts));
  assert.deepStrictEqual(e.J("nd_lore_r1"), [], "落盘仍应是空的");
});

/* ================= 4b. importStRegex 同样不许谎报 ================= */
t("importStRegex: 写失败(配额)时不得报「已导入」", () => {
  const e = mkEnv();
  e.run('RX_CTX.runId="r1"; RX_CTX.name="阿绫";');
  e.setThrow(k => k.indexOf("nd_regex_") === 0);
  e.ui.nextFileText = JSON.stringify([{ scriptName: "s1", findRegex: "/foo/g", replaceString: "bar", placement: [2] }]);
  e.run('importStRegex()');
  assert(!e.toasts.some(x => x.indexOf("已导入") === 0),
    "保存失败却报了成功: " + JSON.stringify(e.toasts));
  assert(e.toasts.some(x => /保存失败|未保存/.test(x)), "应有失败提示: " + JSON.stringify(e.toasts));
});

/* ================= 5. copyTask 老任务缺字段 ================= */
t("copyTask: characters 缺失的老任务不崩", () => {
  const e = mkEnv();
  e.store["nd_tasks_v1"] = '[{"id":"t1","novel":"水浒"}]';
  e.run('copyTask("t1")');
  assert(e.toasts.length > 0, "应有复制反馈");
});

/* ================= 6. regexOffToggle 写失败回滚 UI ================= */
t("regexOffToggle: 写失败时复选框回滚", () => {
  const e = mkEnv();
  e.setThrow("nd_regex_off");
  const box = e.mkEl("rx_off_all"); box.checked = true;
  e.run('regexOffToggle(true)');
  assert.strictEqual(box.checked, false, "写失败后复选框应回到 false");
});

/* ================= 6b. regexSave 越界索引 / exportStRegex 脏条目 ================= */
t("regexSave: 越界陈旧索引按新增处理, 不产生 null 洞", () => {
  const e = mkEnv();
  e.store["nd_regex_r1_阿绫"] = '[{"find":"a","replace":"b"}]';
  e.mkEl("x_find").value = "c";
  e.mkEl("x_rep").value = "d";
  e.mkEl("x_en").checked = true;
  e.run('regexSave("r1","阿绫",7)');
  const a = e.J("nd_regex_r1_阿绫");
  assert.strictEqual(a.length, 2, "长度应为 2,实为 " + a.length);
  assert(a.every(x => x != null), "出现 null 洞: " + JSON.stringify(a));
  assert.strictEqual(a[1].find, "c");
});
t("exportStRegex: null 脏条目不导出不成假脚本,计数对齐", () => {
  const e = mkEnv();
  e.run('RX_CTX.runId="r1"; RX_CTX.name="阿绫";');
  e.store["nd_regex_r1_阿绫"] = '[null,{"find":"x","replace":"y"}]';
  e.run('exportStRegex()');
  assert.strictEqual(e.downloads.length, 1);
  const scripts = e.downloads[0][1];
  assert.strictEqual(scripts.length, 1, "应只导出 1 条真规则,实为 " + scripts.length);
  assert(scripts.every(s => s && s.findRegex === "/x/g"));
  assert(e.toasts.some(x => x.indexOf("已导出 1 条") >= 0), "计数应为真条数: " + JSON.stringify(e.toasts));
});

/* ================= 7. 守卫类静态断言 (防回退) ================= */
t("saveLore 失败必须把异常吃掉并提示(既有行为守卫)", () => {
  const src = fs.readFileSync(WWW + "/js/app_lore.js", "utf8");
  assert(/catch\(e\)\{\s*rpToastOnce\(isQuotaErr/.test(src), "saveLore 的 catch+rpToastOnce 接线还在");
});

console.log("\nlore: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
