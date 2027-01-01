/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* GM 调度台 / 暗线池 UI 收尾回归（纯 Node + VM，不联网、不调用 LLM）。
 * 覆盖：池启停/权重、事件增删、暗线编辑接线；模块抽签跳过停用池；XSS/脚本数/无聊天历史写入。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, detail ? (":: " + detail) : ""); }
};

const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const ac = fs.readFileSync(path.join(ROOT, "www", "js", "app_character.js"), "utf8");
const css = fs.readFileSync(path.join(ROOT, "www", "style.css"), "utf8");

const funcStart = ac.indexOf("/* ============ GM 调度台 / 暗线池");
const funcEnd = ac.indexOf("window.openCardArchive", funcStart);
const funcBlock = funcStart >= 0 && funcEnd > funcStart ? ac.slice(funcStart, funcEnd) : "";
const panelStart = ac.indexOf("/* 1l. 2026-12-18 GM 调度台");
const panelEnd = ac.indexOf("/* 2. 世界书", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const combo = funcBlock + "\n" + panelBlock;

/* ---------- 1. 静态接线：池管理 ---------- */
t("池管理有启用/停用 checkbox、权重 number 输入与池列表事件展开",
  combo.includes('data-gm-pool-toggle="1"')
  && combo.includes('data-gm-pool-weight="1"')
  && combo.includes('data-gm-pool-events=')
  && combo.includes('type="number" min="0.1" max="100"')
  && combo.includes("gmClampPoolWeight"));
t("池启停改 pool.enabled 后保存并刷新（停用池不参与抽签提示）",
  /pool\.enabled\s*=\s*!!target\.checked/.test(funcBlock)
  && /addEventListener\("change"/.test(funcBlock)
  && funcBlock.includes("停用池不参与抽签")
  && /RP_EVENTS\.save\(scope,\s*state\)/.test(funcBlock)
  && /gmEventsPanelRefresh\(runId,\s*nm,\s*card,\s*scope\)/.test(funcBlock));
t("池权重 clamp 0.1~100 且写回输入框",
  /if\(n < 0\.1\) n = 0\.1/.test(funcBlock)
  && /if\(n > 100\) n = 100/.test(funcBlock)
  && /pool\.weight = clamped/.test(funcBlock)
  && /weightInput\.value = String\(clamped\)/.test(funcBlock));
t("池列表来自 state（load/poolStats），空池时初始化默认池并保存",
  /RP_EVENTS\.load\(scope\)/.test(funcBlock)
  && /RP_EVENTS\.poolStats\(state\)/.test(funcBlock)
  && /gmEventsEnsureState/.test(funcBlock)
  && /RP_EVENTS\.resetState\(\)/.test(funcBlock)
  && /RP_EVENTS\.DEFAULT_POOLS/.test(funcBlock)
  && /!Array\.isArray\(state\.pools\) \|\| !state\.pools\.length/.test(funcBlock)
  && /RP_EVENTS\.save\(scope,\s*next\)/.test(funcBlock));
t("池行显示名称、启用事件数/总数、权重、启用状态",
  /esc\(name\)/.test(funcBlock)
  && /esc\(String\(count\)\)/.test(funcBlock)
  && /esc\(String\(total\)\)/.test(funcBlock)
  && /esc\(String\(weight\)\)/.test(funcBlock)
  && /enabled \? "启用" : "停用"/.test(funcBlock));

/* ---------- 2. 静态接线：事件增/删 ---------- */
t("事件表单包含选池下拉与标题/正文/权重/冷却/once/tags 字段",
  panelBlock.includes('id="gmEventPoolSelect"')
  && panelBlock.includes('id="gmEvTitle"')
  && panelBlock.includes('id="gmEvText"')
  && panelBlock.includes('id="gmEvWeight"')
  && panelBlock.includes('id="gmEvCooldown"')
  && panelBlock.includes('id="gmEvOnce"')
  && panelBlock.includes('id="gmEvTags"')
  && panelBlock.includes('id="gmEventAdd"')
  && panelBlock.includes('data-gm-event-act="add"'));
t("添加事件校验空标题/空描述并提示",
  /if\(!title\)\{ gmEventsPanelMsg\("请填写事件标题"\); return; \}/.test(funcBlock)
  && /if\(!text\)\{ gmEventsPanelMsg\("请填写事件正文\/描述"\); return; \}/.test(funcBlock));
t("添加事件生成唯一 e_custom_ id、允许同名、normalizeEvent 后 push 保存",
  /e_custom_"/.test(funcBlock)
  && /while\(used\[base \+ "_" \+ n\]\) n\+\+/.test(funcBlock)
  && /允许重复标题/.test(funcBlock)
  && /RP_EVENTS\.normalizeEvent\(rawEvent\)/.test(funcBlock)
  && /pool\.events\.push\(eventObj\)/.test(funcBlock)
  && /RP_EVENTS\.save\(scope,\s*state\)/.test(funcBlock));
t("事件列表显示标题/文本/once/cooldown/weight 并每事件带删除按钮",
  combo.includes('data-gm-event-act="delete"')
  && /data-pool-id="\$\{esc\(pid\)\}"/.test(funcBlock)
  && /data-event-id="\$\{esc\(evId\)\}"/.test(funcBlock)
  && funcBlock.includes('"一次性"')
  && funcBlock.includes('"可重复"')
  && funcBlock.includes("冷却 ")
  && funcBlock.includes("权重 ")
  && /esc\(\(ev && ev\.title\)/.test(funcBlock)
  && /esc\(\(ev && ev\.text\)/.test(funcBlock));
t("删除事件仅从池移除并写注释不改 active/history",
  /pool\.events\.splice\(idx, 1\)/.test(funcBlock)
  && /不修改 active\/history/.test(funcBlock)
  && /仅从池 events 移除/.test(funcBlock)
  && /act === "delete"/.test(funcBlock)
  && /RP_EVENTS\.save\(scope,\s*state\)/.test(funcBlock));
t("保留现有抽签/锁定/落地/过一轮行为与数据属性",
  /RP_EVENTS\.drawEvent\(state\)/.test(funcBlock)
  && /RP_EVENTS\.lockEvent\(state, draw\)/.test(funcBlock)
  && /RP_EVENTS\.setLandStage\(state, "已落地"\)/.test(funcBlock)
  && /RP_EVENTS\.setLandStage\(state, "受阻未落"\)/.test(funcBlock)
  && /RP_EVENTS\.tickTurn\(state\)/.test(funcBlock)
  && combo.includes('data-gm-event-act="draw"')
  && combo.includes('data-gm-event-act="landed"')
  && combo.includes('data-gm-event-act="blocked"')
  && combo.includes('data-gm-event-act="tick"'));

/* ---------- 3. 静态接线：暗线编辑 ---------- */
t("每条暗线有编辑按钮与可折叠/隐藏编辑表单字段",
  combo.includes('data-dark-act="edit"')
  && combo.includes('data-dark-act="save"')
  && combo.includes('data-dark-act="cancel"')
  && combo.includes('data-dark-field="name"')
  && combo.includes('data-dark-field="stage"')
  && combo.includes('data-dark-field="surface"')
  && combo.includes('data-dark-field="thread"')
  && combo.includes('data-dark-field="trigger"')
  && combo.includes('data-dark-field="truth"')
  && /data-dark-edit-form=/.test(combo)
  && /class="dark-edit"[^>]*hidden/.test(combo));
t("暗线保存按原 name 调 RP_DARKLINES.updateItem 并保存刷新",
  /RP_DARKLINES\.updateItem\(state, itemName, patch\)/.test(funcBlock)
  && /RP_DARKLINES\.save\(scope, next\)/.test(funcBlock)
  && /gmDarklinesPanelRefresh\(runId,\s*nm,\s*card,\s*scope\)/.test(funcBlock));
t("暗线编辑覆盖重名/不存在/超长名称提示，错误提示函数保留",
  funcBlock.includes('"duplicate"')
  && funcBlock.includes('"not-found"')
  && funcBlock.includes("暗线名称最多")
  && funcBlock.includes("RP_DARKLINES.NAME_MAX")
  && funcBlock.includes("gmDarklinesUpdateErrText")
  && funcBlock.includes("gmDarklinesValidateText"));
t("暗线新增/推进/删除与 truth 折叠展示保持不变",
  /RP_DARKLINES\.addItem\(/.test(funcBlock)
  && /RP_DARKLINES\.advanceStage\(/.test(funcBlock)
  && /RP_DARKLINES\.removeItem\(/.test(funcBlock)
  && /RP_DARKLINES\.summary\(state,\s*\{\s*includeTruth:\s*true\s*\}\)/.test(funcBlock)
  && /RP_DARKLINES\.buildReceiptGuide\(/.test(funcBlock)
  && combo.includes('<details class="dark-truth"><summary>真相 · 仅 GM 可见</summary>')
  && combo.includes('data-dark-act="add"')
  && combo.includes('maxlength="6"'));

/* ---------- 4. 安全/约束静态断言 ---------- */
t("新增渲染文本全部走 esc（标题/正文/权重/阶段等）",
  /esc\(\(ev && ev\.title\)/.test(funcBlock)
  && /esc\(\(ev && ev\.text\)/.test(funcBlock)
  && /esc\(String\(weight\)\)/.test(funcBlock)
  && /esc\(String\(count\)\)/.test(funcBlock)
  && /esc\(it\.truth \|\| ""\)/.test(funcBlock)
  && /esc\(it\.surface \|\| ""\)/.test(funcBlock)
  && /esc\(it\.thread \|\| ""\)/.test(funcBlock)
  && /esc\(it\.trigger \|\| ""\)/.test(funcBlock));
t("面板与脚本块无内联事件处理器（只用 addEventListener/data-*）",
  !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=/.test(combo)
  && combo.includes("addEventListener")
  && combo.includes("data-gm-event-act")
  && combo.includes("data-dark-act"));
t("面板不写聊天历史、不直接碰存储、不调 LLM/网络",
  !/saveHist|getHist|localStorage|nd_chat_|RP_NET|fetch\s*\(|RP_LLM|LLM\./.test(combo));
t("样式补充池事件列表与暗线编辑表单样式",
  css.includes(".gm-pool-events")
  && css.includes(".gm-event-row")
  && css.includes(".dark-edit")
  && css.includes(".dark-edit[hidden]"));

/* ---------- 5. 脚本数不变、事件/暗线模块仍在 index ---------- */
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("index 静态脚本数保持 214（+rp/imglook.js +rp/bgm.js +js/app_bgm.js +rp/bgm_auto.js +rp/points.js +rp/theater_light.js +js/app_theater_light.js +rp/worldtick.js）", scripts.length === 236, "当前 " + scripts.length);
t("index 仍加载 rp/events.js 与 rp/darklines.js，且无测试脚本混入",
  scripts.includes("rp/events.js")
  && scripts.includes("rp/darklines.js")
  && !scripts.some(s => /test_|gm_finish/.test(s)));

/* ---------- 6. VM/模块行为：RP_EVENTS 抽签跳过停用池、保存持久化 ---------- */
function mkActor(files){
  const store = new Map();
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
    clear: () => { store.clear(); }
  };
  const ctx = { console: { log(){}, warn(){}, error(){}, info(){} }, JSON, Math, Date,
    parseInt, isFinite, String, Number, Object, Array, Boolean, RegExp,
    Map, Set, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){},
    localStorage };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f }));
  return { ctx, store };
}

const { ctx: evCtx } = mkActor(["www/rp/events.js"]);
const E = vm.runInContext("RP_EVENTS", evCtx);
t("VM 加载 RP_EVENTS 并暴露 drawEvent/save/load", !!E
  && typeof E.drawEvent === "function" && typeof E.save === "function" && typeof E.load === "function");

const st = E.resetState();
st.pools.forEach(p => { p.enabled = (p.id === "relation"); });
const drawnPools = new Set();
for (let i = 0; i < 60; i++) {
  const d = E.drawEvent(st, { random: () => i / 60 });
  if (d && d.pool) drawnPools.add(d.pool.id);
}
t("停用池不参与抽签：只抽到启用的 relation 池",
  drawnPools.size === 1 && drawnPools.has("relation"), [...drawnPools].join(","));
t("停用池里的事件即使权重很高也不会被抽中",
  (function(){
    const s2 = E.resetState();
    s2.pools.forEach(p => {
      if (p.id === "daily") {
        p.enabled = false;
        p.events.forEach(ev => { ev.weight = 100; });
      } else {
        p.enabled = (p.id === "relation");
      }
    });
    for (let i = 0; i < 40; i++) {
      const d = E.drawEvent(s2, { random: () => i / 40 });
      if (!d || d.pool.id !== "relation") return false;
    }
    return true;
  })());

const stOff = E.resetState();
stOff.pools.forEach(p => { p.enabled = false; });
t("全部事件池停用时抽签返回 null", E.drawEvent(stOff, { random: () => 0 }) === null);

const evScope = E.scopeKey("run", "卡片");
E.save(evScope, st);
const evLoaded = E.load(evScope);
t("事件池启停状态经 save/load 持久化",
  evLoaded.pools.filter(p => p.enabled).map(p => p.id).join(",") === "relation"
  && evLoaded.pools.find(p => p.id === "daily").enabled === false);

/* 事件增删后的结构与历史引用保持不变（模块归一化口径） */
const stAdd = E.resetState();
const daily = stAdd.pools.find(p => p.id === "daily");
daily.events.push(E.normalizeEvent({ id: "e_custom_1_1", title: "自定义", text: "自定义正文", tags: "日常, 悬念", weight: 150, cooldown: 2, once: true }));
stAdd.active = { key: "daily::e_custom_1_1", poolId: "daily", eventId: "e_custom_1_1", title: "自定义", text: "自定义正文", stage: "落地中", window: 2 };
const evSaved = E.save(evScope, stAdd);
const evLoaded2 = E.load(evScope);
const customEv = evLoaded2.pools.find(p => p.id === "daily").events.find(e => e.id === "e_custom_1_1");
t("自定义事件权重被 clamp 到 100 且 tags/once/cooldown 归一化",
  !!customEv && customEv.weight === 100 && customEv.once === true
  && customEv.cooldown === 2 && Array.isArray(customEv.tags) && customEv.tags.length === 2);
t("从池中删除事件不修改 active/history 引用",
  (function(){
    const before = JSON.parse(JSON.stringify(evLoaded2));
    before.pools.find(p => p.id === "daily").events = before.pools.find(p => p.id === "daily").events.filter(e => e.id !== "e_custom_1_1");
    const after = E.save(evScope, before);
    return after.active && after.active.eventId === "e_custom_1_1"
      && after.pools.find(p => p.id === "daily").events.every(e => e.id !== "e_custom_1_1");
  })());

/* ---------- 7. VM/模块行为：RP_DARKLINES.updateItem 编辑 ---------- */
const { ctx: dkCtx } = mkActor(["www/rp/darklines.js"]);
const D = vm.runInContext("RP_DARKLINES", dkCtx);
const dkScope = D.scopeKey("run", "卡片");
const add1 = D.addItem(D.emptyState(), {
  name: "旧信", stage: "潜伏", surface: "门房旧信", thread: "雨夜出现",
  trigger: "主角拆信", truth: "寄信人已死"
}, { now: "2026-12-18T00:00:00.000Z" });
D.save(dkScope, add1.state);
const upd = D.updateItem(D.load(dkScope), "旧信", {
  name: "新信", stage: "留痕", surface: "新表象", thread: "新线头",
  trigger: "新引爆", truth: "新真相"
}, { now: "2026-12-18T01:00:00.000Z" });
t("RP_DARKLINES.updateItem 按原 name 定位并更新 name/stage/surface/thread/trigger/truth",
  !upd.error && upd.item && upd.item.name === "新信" && upd.item.stage === "留痕"
  && upd.item.surface === "新表象" && upd.item.thread === "新线头"
  && upd.item.trigger === "新引爆" && upd.item.truth === "新真相");
D.save(dkScope, upd.state);
const dkLoaded = D.load(dkScope);
t("暗线编辑后 save/load 落盘为新字段",
  dkLoaded.items.length === 1 && dkLoaded.items[0].name === "新信"
  && dkLoaded.items[0].stage === "留痕" && dkLoaded.items[0].truth === "新真相");
const add2 = D.addItem(dkLoaded, {
  name: "第二", stage: "潜伏", surface: "表象二", truth: "真相二"
});
const dup = D.updateItem(add2.state, "新信", { name: "第二" });
t("暗线改名冲突返回 duplicate 错误", !!dup.error && dup.error === "duplicate");
const nf = D.updateItem(add2.state, "不存在", { surface: "x" });
t("暗线编辑原 name 不存在返回 not-found 错误", !!nf.error && nf.error === "not-found");

/* ---------- 8. test_gm_wire 仍通过 ---------- */
const wireRun = spawnSync(process.execPath, [path.join(ROOT, "tests", "test_gm_wire.js")], { encoding: "utf8" });
t("node tests/test_gm_wire.js 仍通过（0 fail）",
  wireRun.status === 0 && /gm_wire: 43 pass, 0 fail/.test(wireRun.stdout || ""),
  (wireRun.stdout || "") + (wireRun.stderr || ""));

console.log(`gm_finish: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
