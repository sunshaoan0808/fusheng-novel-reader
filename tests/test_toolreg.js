/* 统一工具注册表 + 补齐工具 + 确认策略回归 (2026-12-15 feat/assistant-cli-all)
 * 覆盖：
 *   1. 收编：ASST._tools 每个工具都有注册表条目（schema/分类/权限/确认策略），写工具都有 summary
 *   2. 策略：read→none，write→confirm，危险名单→double；确认只许更严
 *   3. 校验：类型归一、缺必填、枚举越界；引擎把【参数错误】回喂而不执行
 *   4. 危险操作二次确认：runLoop 出 double 改动单；execPending 不带 double 拒绝并保留 pending；带 double 执行
 *   5. 补齐工具冒烟：tools_list/get_context/list_characters/plot_ 系列/relations_lock/group_start/
 *      clear_chat_history/memory_ 系列/persona_ 系列/achievements_list；懒加载模块缺席时如实报"未就绪/不可用"
 *   6. 原生 FC schema 带 properties/required；文档清单与注册表同步
 * 运行：node tests/test_toolreg.js
 */
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const makeEnv = require("./lib_toolenv");

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : (fail++, console.log("FAIL:", name)); };
const E = makeEnv({pre: ["scope.js", "plotrun.js", "wcoverride.js", "agent_relations.js"], data: {index: [{run_id: "r1", novel: "红楼梦测试", characters: ["林黛玉", "薛宝钗"]}],
  runs: {r1: {run_id: "r1", novel: "红楼梦测试", characters: ["林黛玉", "薛宝钗"]}}, rp_cards: {}}});
const ctx = E.ctx, REG = E.REG, ASST = E.ASST, CMD = E.CMD;
const DANGER = ["plot_abandon", "delete_lorebook_entry", "delete_stage", "chat_delete_message",
  "clear_chat_history", "delete_save", "distill_delete_package", "package_delete",
  "memory_clear", "memory_delete_fact", "memory_delete_item"];

(async () => {
  /* ---------- 1. 收编 ---------- */
  const tools = Object.keys(ASST._tools);
  t("工具总数 81 旧 + 35 补齐 = 116", tools.length === 116);
  t("注册表与助手工具表同名同数", REG.ids().length === tools.length && tools.every(n => REG.has(n)));
  t("补齐工具登记进命令层 (_ext)", ["tools_list", "study_status", "memory_get", "image_generate", "backup_now", "package_list"]
    .every(n => CMD.get(n) && CMD.get(n)._ext));
  const noSchema = tools.filter(n => { const d = REG.get(n); return !d || !d.params || !d.params.properties || !Array.isArray(d.params.required); });
  t("每个工具都有参数 schema (properties+required)", noSchema.length === 0);
  const withArgs = tools.filter(n => !/^\{\s*\}$/.test(ASST._tools[n].args || ""));
  t("带参数的工具 schema 至少一个属性", withArgs.every(n => Object.keys(REG.get(n).params.properties).length > 0));
  t("无参工具 required 为空", ["list_books", "get_config", "study_status"].every(n => REG.get(n).params.required.length === 0));
  t("分类覆盖 16 域", REG.categories().length === 16);
  const noSum = tools.filter(n => REG.get(n).perm !== "read" && typeof ASST._tools[n].summary !== "function");
  t("写/危险工具都有 summary", noSum.length === 0);
  t("策略写回工具对象", tools.every(n => ASST._tools[n].perm === REG.get(n).perm && ASST._tools[n].confirm === REG.get(n).confirm));

  /* ---------- 2. 策略 ---------- */
  t("只读工具 confirm=none 且 ro=1 (ask/plan 除外)", tools.filter(n => REG.get(n).perm === "read" && !ASST._tools[n].ask && !ASST._tools[n].plan).every(n => REG.get(n).confirm === "none" && ASST._tools[n].ro));
  t("写工具 confirm=confirm 且 ro 缺省", tools.filter(n => REG.get(n).perm === "write").every(n => REG.get(n).confirm === "confirm" && !ASST._tools[n].ro));
  t("危险名单 11 条全部 perm=danger/confirm=double", DANGER.every(n => REG.policyOf(n) && REG.policyOf(n).perm === "danger" && REG.policyOf(n).confirm === "double"));
  t("危险名单与注册表一致", REG.list().filter(d => d.perm === "danger").map(d => d.id).sort().join() === DANGER.slice().sort().join());
  let threw = false;
  try{ REG.define({id: "_t_nosum", perm: "write", run: () => "x"}); }catch(e){ threw = true; }
  t("写工具缺 summary 注册即抛", threw);
  REG.define({id: "_t_loose", perm: "write", confirm: "none", run: () => "x", summary: () => "s"});
  t("确认策略不许比默认更松 (write+none → confirm)", REG.get("_t_loose").confirm === "confirm");
  REG.define({id: "_t_strict", perm: "write", confirm: "double", run: () => "x", summary: () => "s"});
  t("确认策略允许更严 (write+double)", REG.get("_t_strict").confirm === "double");
  delete REG._REG._t_loose; delete REG._REG._t_strict;

  /* ---------- 3. 校验 ---------- */
  const story = REG.get("push_story").params;
  t("mode 可选枚举", story.properties.mode.enum?.join() === "natural,event" && !story.required.includes("mode"));
  t("按 index 编辑", REG.validate("chat_edit_message", {index: 1, text: "修改"}).ok);
  t("拒绝非法 which", !REG.validate("chat_edit_message", {which: "bad", text: "修改"}).ok);
  t("删除可按 index", REG.validate("chat_delete_message", {index: 1}).ok);
  let v = REG.validate("plan_update", {index: "2", status: "done"});
  t("数字归一 + 通过", v.ok && v.args.index === 2 && v.args.status === "done");
  v = REG.validate("plan_update", {index: "x"});
  t("数字非法报错", !v.ok && v.errors.join().includes("index"));
  v = REG.validate("plan_update", {status: "nope"});
  t("枚举越界报错", !v.ok && v.errors.join().includes("status"));
  v = REG.validate("plan_update", {});
  t("缺必填报错", !v.ok && v.errors.join().includes("index"));
  v = REG.validate("add_stage", {title: "a", nodes: "n1、n2"});
  t("数组归一", v.ok && v.args.nodes.join() === "n1,n2");
  v = REG.validate("hide_stage", {stage: "1", hide: "true"});
  t("布尔归一", v.ok && v.args.hide === true);
  v = REG.validate("hide_stage", {stage: "1", hide: "maybe"});
  t("布尔非法报错", !v.ok);
  v = REG.validate("edit_card_field", {name: "a", field: "b", value: 42, extra: 1});
  t("额外参数宽容放行, 数字串化", v.ok && v.args.value === "42" && v.args.extra === 1);

  /* 引擎：参数错误回喂不执行 */
  let ran = 0;
  ASST._tools.get_character.run = ((orig) => function(){ ran++; return orig.apply(this, arguments); })(ASST._tools.get_character.run);
  let r = await ASST.chat("查角色", {key: "k"}, async (c, ms) => {
    const last = ms[ms.length - 1].content;
    if(String(last).indexOf("[工具结果") === 0) return "好了";
    return '<tool>{"name":"get_character","args":{}}</tool>';
  }, {runId: "r1", charName: "林黛玉"}, {shouldStop: () => false});
  t("缺必填时工具不执行、回喂【参数错误】", ran === 0 && ASST.getHistory().some(m => /【参数错误】缺必填参数 name/.test(m.content)));
  t("引擎最终给了答复", r && r.text === "好了");

  /* ---------- 4. 危险操作二次确认 ---------- */
  REG.define({id: "_t_boom", cat: "misc", perm: "danger", params: {n: "n"},
    run: () => { ran += 100; return "炸了"; }, summary: () => "引爆测试"});
  ASST._tools._t_boom = {desc: "x", args: "{n}", run: REG.get("_t_boom").run, summary: () => "引爆测试", ro: 0};
  REG.importLegacy(ASST._tools);
  ran = 0;
  r = await ASST.chat("引爆", {key: "k"}, async () => '<tool>{"name":"_t_boom","args":{"n":"1"}}</tool>', {runId: "r1"}, {shouldStop: () => false});
  t("危险工具出改动单且 confirm=double", r.pending && r.pending.confirm === "double" && r.pending.perm === "danger");
  t("参数已按 schema 归一 (n=1 数字)", r.pending.args.n === 1);
  r = await ASST.execPending({key: "k"}, async () => "x", {runId: "r1"}, {shouldStop: () => false});
  t("不带 double 的 execPending 被拒绝", r.pendingKept === 1 && ran === 0);
  t("拒绝后 pending 保留", ASST._pending() && ASST._pending().name === "_t_boom");
  t("拦截原因回喂模型", ASST.getHistory().some(m => /【系统拦截】/.test(m.content)));
  r = await ASST.execPending({key: "k"}, async () => "x", {runId: "r1"}, {shouldStop: () => false}, {double: true});
  t("带 double 的 execPending 真执行", ran === 100 && !ASST.hasPending());
  t("执行结果进对话", ASST.getHistory().some(m => m.content === '[工具结果·_t_boom]\n<tool_output name="_t_boom">\n炸了\n</tool_output>'));
  delete ASST._tools._t_boom; delete REG._REG._t_boom;

  /* 普通写操作仍是单次确认 */
  r = await ASST.chat("切主题", {key: "k"}, async () => '<tool>{"name":"set_theme","args":{"theme":"宣纸"}}</tool>', {}, {shouldStop: () => false});
  t("普通写操作 confirm=confirm", r.pending && r.pending.confirm === "confirm" && r.pending.perm === "write");
  ASST.cancelPending();

  /* ---------- 5. 补齐工具冒烟 ---------- */
  const call = async (id, args) => { const d = REG.get(id); return await d.run(args || {}, {runId: "r1", charName: "林黛玉", mode: "single"}); };
  let out = await call("tools_list");
  t("tools_list 列出总数与分组", /共 116 个工具/.test(out) && /【记忆】/.test(out) && /memory_add_fact/.test(out));
  out = await call("tools_list", {category: "study"});
  t("tools_list 按域过滤", /【同修】/.test(out) && /study_status/.test(out) && !/memory_add_fact/.test(out));
  out = await call("tools_list", {category: "nope"});
  t("tools_list 未知分类报可用分类", /没有叫/.test(out) && /study/.test(out));
  out = await call("get_context");
  t("get_context 给出位置与状态", /位置：/.test(out) && /可撤销改动/.test(out));
  out = await call("list_characters");
  t("list_characters 列角色", /2 位角色/.test(out) && /林黛玉、薛宝钗/.test(out));
  out = await call("list_characters", {runId: "zzz"});
  t("list_characters 未知书如实报", /找不到 runId=zzz 的书/.test(out));
  out = await call("plot_start", {stage: "1"});
  t("无世界卡时 plot_start 如实报", /没有世界卡剧情线/.test(out));
  out = await call("plot_abandon");
  t("无进度时 plot_abandon 如实报", /没有进行中的剧本进度/.test(out));
  out = await call("relations_lock", {a: "林黛玉", b: "薛宝钗", locked: "true"});
  t("relations_lock 写入并回读", /已锁定/.test(out) && /已回读确认/.test(out));
  out = await call("relations_lock", {a: "a", b: "b", locked: "maybe"});
  t("relations_lock 布尔非法报错", /true（锁定）或 false/.test(out));
  ctx.CHAT = {mode: "single", runId: "r1", name: "林黛玉", members: []};
  ctx.loadPov = () => {}; ctx.setNav = () => {};
  out = await call("group_start", {members: ["林黛玉", "薛宝钗"]});
  t("group_start 开群聊", /已开.*群聊/.test(out) && ctx.CHAT.mode === "group" && ctx.CHAT.members.length === 2);
  out = await call("group_start", {members: ["林黛玉", "路人甲"]});
  t("group_start 校验成员在书里", /不在《红楼梦测试》里：路人甲/.test(out));
  out = await call("group_start", {members: ["林黛玉"]});
  t("group_start 至少 2 人", /至少选 2 个人/.test(out));
  ctx.CHAT = {mode: "single", runId: "r1", name: "林黛玉", members: []};
  const hk = "nd_chat_r1_林黛玉";
  ctx.chatHistKey = () => hk;
  ctx.getHist = () => JSON.parse(E.store[hk] || "[]");
  E.store[hk] = JSON.stringify([{role: "user", content: "你好"}, {role: "assistant", content: "嗯"}]);
  out = await call("clear_chat_history");
  t("clear_chat_history 清空并回读", /已清空/.test(out) && /已回读确认为空/.test(out) && E.store[hk] === undefined);
  ctx.CHAT = null;
  out = await call("clear_chat_history");
  t("不在聊天里 clear_chat_history 如实报", /当前不在聊天里/.test(out));
  ctx.CHAT = {mode: "single", runId: "r1", name: "林黛玉", members: []};

  /* 记忆：载入真实 rp/memory.js */
  const vm = require("vm");
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "www/rp/memory.js"), "utf8"), ctx, {filename: "memory.js"});
  out = await call("memory_add_fact", {text: "她左眉有一颗小痣", cat: "外貌"});
  t("memory_add_fact 写入", /已给「林黛玉」记下事实/.test(out));
  out = await call("memory_get");
  t("memory_get 读到事实与采集状态", /她左眉有一颗小痣/.test(out) && /记忆采集：进行中/.test(out) && /短期记忆/.test(out));
  const fid = /id=([\w-]+)/.exec(out)[1];
  out = await call("memory_delete_fact", {id: fid});
  t("memory_delete_fact 删除并回读", /已删除/.test(out));
  out = await call("memory_delete_fact", {id: "nope"});
  t("memory_delete_fact 找不到如实报", /没有 id=nope/.test(out));
  out = await call("memory_toggle_collect", {on: false});
  t("memory_toggle_collect 暂停采集", /已暂停/.test(out));
  out = await call("memory_toggle_collect", {on: "true"});
  t("memory_toggle_collect 恢复采集", /进行中/.test(out));
  out = await call("memory_clear");
  t("memory_clear 清空", /已清空/.test(out));
  out = await call("memory_add_fact", {text: "x", runId: "r2"});
  out = await call("memory_add_fact", {text: "x", runId: "r2"});
  t("换了 runId 但没开聊天仍按当前角色名记账", /已给「林黛玉」记下事实/.test(out));

  /* 人设：载入真实 rp/persona.js */
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "www/rp/persona.js"), "utf8"), ctx, {filename: "persona.js"});
  out = await call("persona_set", {name: "贾宝玉", desc: "公子"});
  t("persona_set 全局并回读", /已设置全局人设「贾宝玉」/.test(out) && /已回读确认/.test(out));
  out = await call("persona_get");
  t("persona_get 读到", /贾宝玉/.test(out) && /公子/.test(out));
  out = await call("persona_set", {name: "x", runId: "r1"});
  t("persona_set 覆盖按书", /设置覆盖人设/.test(out));

  /* 成就：载入真实 rp/achieve.js */
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "www/rp/achieve.js"), "utf8"), ctx, {filename: "achieve.js"});
  out = await call("achievements_list");
  t("achievements_list 列出", /成就 \d+\/\d+/.test(out));

  /* 懒加载模块缺席：如实报，不抛 */
  const absent = [["study_status", /同修模块未就绪/], ["study_courses", /同修模块未就绪/], ["study_due_reviews", /同修模块未就绪/],
    ["study_grade", /同修模块未就绪/], ["study_add_card", /同修模块未就绪/], ["study_open", /同修页面未就绪/],
    ["package_list", /剧本包模块未就绪/], ["package_delete", /剧本包模块未就绪/], ["package_open", /剧本包模块未就绪/],
    ["backup_status", /备份模块未就绪/], ["backup_now", /备份模块未就绪/], ["backup_set_auto", /备份模块未就绪/],
    ["image_generate", /生图模块不可用/], ["image_portrait", /生图模块不可用/], ["tts_speak", /朗读功能不可用/]];
  for(const [id, re] of absent){ out = await call(id, {prompt: "x", name: "林黛玉", pkgId: "p", id: "p", on: true, lessonId: "l", reviewId: "r", grade: "remember", route: "today"});
    t(id + " 模块缺席如实报", re.test(String(out))); }

  /* ---------- 6. 原生 FC schema / 文档同步 ---------- */
  const ss = ASST._tools && (typeof REG.schemas === "function") ? REG.schemas() : [];
  t("schema 数 = 可调用工具数（含对话控制工具）", ss.length === tools.length);
  for(const [id, required, types] of [
    ["ask_user", "question,options", {question:"string", options:"array", recommend:"string"}],
    ["make_plan", "steps", {steps:"array"}],
    ["plan_update", "index,status", {index:"number", status:"string"}],
  ]){
    const p = ss.find(x => x.type === "function" && x.function.name === id)?.function.parameters;
    t(id + " 原生 schema 符合定义", p && p.type === "object" && p.required.join() === required &&
      Object.keys(p.properties).length === Object.keys(types).length &&
      Object.entries(types).every(([k, type]) => p.properties[k]?.type === type) &&
      (id !== "plan_update" || p.properties.status.enum.join() === "done,doing,skip,todo"));
  }
  const sc = ss.find(x => x.function.name === "hide_stage");
  t("schema 带 properties/required", sc && sc.function.parameters.properties.hide.type === "boolean" && sc.function.parameters.required.join() === "stage,hide");
  const doc = fs.readFileSync(path.join(__dirname, "..", "docs/assistant-tools.md"), "utf8");
  const chk = cp.spawnSync(process.execPath, [path.join(__dirname, "..", "tools/gen_tool_docs.js"), "--check"], {encoding: "utf8"});
  t("文档清单与注册表同步", chk.status === 0);
  t("文档含 11 条危险名单", DANGER.every(n => doc.indexOf("`" + n + "`") >= 0));
  t("危险工具在文档里标二次确认", /`clear_chat_history`[^\n]*改动单二次确认/.test(doc));

  const req = ["_fixture_read"];
  CMD.register({id: req[0], ro: 1, run: () => "已读"});
  CMD.register({id: "_fixture_write", readReq: req, summary: () => "写", run: () => "完成"});
  t("扩展合并保留必读约束", ASST._tools._fixture_write.readReq === req);
  REG.define({id: "_fixture_write", perm: "write", summary: () => "写", readReq: req, run: () => "完成"});
  const legacy = {_fixture_write: {}};
  REG.bindLegacy(legacy);
  t("注册表同步必读约束", legacy._fixture_write.readReq === req);
  async function turn(...ids){
    return ASST.chat("测试纪律", {key: "k"}, async () => ids.length ?
      `<tool>{"name":"${ids.shift()}","args":{}}</tool>` : "结束", {}, {shouldStop: () => false});
  }
  await turn("_fixture_write");
  t("未读拦截", !ASST.hasPending() && ASST.getHistory().some(m => /纪律拦截.*_fixture_read/.test(m.content)));
  ASST.cancelPending();
  await turn("_fixture_read", "_fixture_write");
  t("读取后可提交改动单", ASST._pending()?.name === "_fixture_write");

  console.log(fail ? ("toolreg FAIL x" + fail) : ("toolreg: " + pass + " pass, 0 fail"));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e && e.stack || e); process.exit(1); });
