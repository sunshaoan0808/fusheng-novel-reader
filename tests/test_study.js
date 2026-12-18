/* 同修 v1 回归（2026-12-11）：
 * 状态机 / 数值与关键词判定 / 提示阶梯 / 直接讲后反问 / 证据入账 /
 * 复习卡 1-3-7 天 / SVG 两线与差距标注 / 自由度 8 格两种分配 / 页面接线。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
function loadEngine(storage){
  const ctx = { console, JSON, Math, Date, setTimeout: () => 0, clearTimeout(){},
    setInterval: () => 0, clearInterval(){} };
  if(storage) ctx.localStorage = storage;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of [...STUDY_FILES, "rp/study_visual.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return {
    E: vm.runInContext("ND_STUDY", ctx),
    V: vm.runInContext("ND_STUDY_SVG", ctx)
  };
}
function correctRule(rule){
  if(!rule) return "";
  if(rule.type === "number") return String((rule.values || [rule.value])[0]);
  if(rule.type === "keywords"){
    if(rule.relation) return "依赖 " + rule.relation + " 的取值";
    if(rule.relation) return "依赖 " + rule.relation + " 的取值";
    if(rule.all && rule.all.length) return rule.all[0];
    if(rule.any && rule.any.length) return rule.any[0];
  }
  return "";
}
async function finish(E, now){
  let guard = 0;
  while(!E.load().completedAt && guard++ < 40){
    const s = E.load();
    const r = await E.answer(correctRule(E.currentRule(s)), now);
    assert(r.ok, "自动作答应命中：" + E.currentPrompt(s));
  }
  assert.equal(guard < 40, true, "课程应在 40 步内走完");
}

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };

t("状态机：未学→提问中→卡住→已提示→推进→已推导→下一课点", async () => {
  const { E } = loadEngine();
  let s = E.start(1000);
  assert.equal(s.kps.kp1.state, "asking", "开课即提问中");
  let r = await E.answer("0", 1001);
  assert.equal(r.ok, false);
  s = E.load();
  assert.equal(s.kps.kp1.state, "stuck", "答错卡住");
  const h = E.hint(1002);
  assert.equal(h.ok, true);
  assert.equal(h.level, 1);
  assert.equal(h.exhausted, false);
  s = E.load();
  assert.equal(s.kps.kp1.state, "hinted", "提示后为已提示");
  r = await E.answer("-4", 1003);
  assert.equal(r.ok, true);
  s = E.load();
  assert.equal(s.stepIndex, 1, "答对推进到下一问");
  assert.equal(s.kps.kp1.state, "asking", "课点未走完不提前标已推导");
  r = await E.answer("A 的效果取决于 B 的取值", 1004);
  assert.equal(r.ok, true);
  s = E.load();
  assert.equal(s.kps.kp1.state, "derived", "课点走完标已推导");
  assert.equal(s.kpIndex, 1);
  assert.equal(s.stepIndex, 0);
});

t("判定：数值（含负号/全角）与关键词（all/any/否定）", async () => {
  const { E } = loadEngine();
  assert.equal(E.judge({ type: "number", values: [-4] }, "-4").ok, true);
  assert.equal(E.judge({ type: "number", values: [-4] }, "−４").ok, true);
  assert.equal(E.judge({ type: "number", values: [5] }, "5.2").ok, false);
  assert.equal(E.judge({ type: "number", values: [-4] }, "10 到 6，变化 -4").ok, true, "看全部数字，不能只读首个");
  assert.equal(E.judge({ type: "keywords", all: ["b"] }, "看 B 的取值").ok, true);
  assert.equal(E.judge({ type: "keywords", all: ["b"] }, "A 的取值").ok, false);
  assert.equal(E.judge({ type: "keywords", any: ["有交互"], negatives: ["没有", "无"] }, "没有交互").ok, false);
  assert.equal(E.judge({ type: "keywords", any: ["有交互", "存在交互"] }, "存在交互").ok, true);
  assert.equal(E.judge({}, "随便").ok, false, "未配置规则不得放行");
});

t("提示阶梯：逐级下台阶，到底后不越界", async () => {
  const { E } = loadEngine();
  E.start(2000);
  await E.answer("0", 2001);
  const a = E.hint(2002), b = E.hint(2003), c = E.hint(2004), d = E.hint(2005);
  assert.equal(a.level, 1);
  assert.equal(b.level, 2);
  assert.equal(c.level, 3);
  assert.equal(c.exhausted, true);
  assert.equal(d.level, 3, "用完不越界");
  assert.equal(d.text, c.text);
  const s = E.load();
  assert.equal(s.kps.kp1.hints, 3);
});

t("提示阶梯：换步后从第 1 级重新开始，不继承上一问层级", async () => {
  const { E } = loadEngine();
  E.start(2500);
  E.hint(2501);
  E.hint(2502);
  const before = E.load();
  assert.equal(before.kps.kp1.hints, 2);
  const r = await E.answer("-4", 2503);
  assert.equal(r.ok, true);
  const after = E.load();
  assert.equal(after.stepIndex, 1);
  assert.equal(after.kps.kp1.hints, 0, "换步即清零");
  const h = E.hint(2504);
  assert.equal(h.level, 1, "第二问首点是第 1 级");
  assert.equal(h.exhausted, false, "不能一上来就耗尽");
  assert.equal(h.text, E.currentLesson().kps[0].steps[1].hints[0]);
});

t("存储：写盘失败返回 saved=false 并在反馈里可见；脏 stepIndex 被夹紧", async () => {
  const quota = mkStore();
  quota.setItem = () => { throw new Error("QuotaExceeded"); };
  const env = loadEngine(quota);
  env.E.start(2600);
  const r = await env.E.answer("-4", 2601);
  assert.equal(r.saved, false, "save() 失败必须透传");
  assert(r.feedback.includes("进度保存失败"), r.feedback);
  assert.equal(env.E.load().stepIndex, 1, "失败后本会话仍读内存新值，不假装回退");

  const clean = loadEngine();
  clean.E.start(2700);
  const s = clean.E.load();
  s.stepIndex = 999;
  clean.E.save(s);
  const max = clean.E.currentLesson().kps[0].steps.length - 1;
  assert.equal(clean.E.load().stepIndex, max, "stepIndex 按当前知识点步数夹紧");
  assert(clean.E.progress(clean.E.load()).pct <= 100, "进度不超过 100%");
});

t("直接讲：讲解后必须反问验证，验证通过才推进", async () => {
  const { E } = loadEngine();
  E.start(3000);
  const r = E.explain(3001);
  assert.equal(r.ok, true);
  assert(r.text.length > 10);
  assert(r.verifyQuestion.includes("变化量"));
  let s = E.load();
  assert.equal(s.phase, "verify", "讲解后进入反问");
  assert.equal(E.currentPrompt(s), r.verifyQuestion);
  const bad = await E.answer("0", 3002);
  assert.equal(bad.ok, false);
  s = E.load();
  assert.equal(s.phase, "verify", "答错仍留在反问");
  const good = await E.answer("-4", 3003);
  assert.equal(good.ok, true);
  s = E.load();
  assert.equal(s.stepIndex, 1, "验证通过才推进");
  assert.equal(s.kps.kp1.explained, true);
  assert.equal(s.kps.kp1.verified, true);
  const taught = s.evidence.filter(e => e.mode === "taught");
  assert.equal(taught.length, 2, "两次反问都入账");
  assert.equal(taught[0].verdict, "wrong");
  assert.equal(taught[1].verdict, "correct");
});

t("证据入账：用户原话 + 判定 + 时间（含错误答案）", async () => {
  const { E } = loadEngine();
  E.start(4000);
  await E.answer("我猜是 0", 4001);
  await E.answer("-4", 4002);
  const s = E.load();
  assert.equal(s.evidence.length, 2);
  assert.equal(s.evidence[0].answer, "我猜是 0");
  assert.equal(s.evidence[0].verdict, "wrong");
  assert.equal(s.evidence[1].verdict, "correct");
  assert.equal(typeof s.evidence[0].ts, "number");
  assert.equal(s.evidence[0].ts, 4001);
  assert.equal(s.evidence[0].kpId, "kp1");
});

t("持久化：无 localStorage 安全降级；换引擎实例可续", async () => {
  const store = mkStore();
  const one = loadEngine(store);
  one.E.start(5000);
  await one.E.answer("-4", 5001);
  const two = loadEngine(store);
  const s = two.E.load();
  assert(s, "同键重启后能读到");
  assert.equal(s.stepIndex, 1);
  assert.equal(s.evidence.length, 1);
  assert.equal(s.evidence[0].answer, "-4");
  // 无 localStorage 时也不得抛（内存降级）
  const noStore = loadEngine();
  assert.doesNotThrow(() => noStore.E.start(6000));
  assert(noStore.E.load());
});

t("课后卡 + 复习队列：1/3/7 天到期推进", async () => {
  const { E } = loadEngine();
  const now = 1000000000000;
  E.start(now);
  await finish(E, now);
  const s = E.load();
  assert(s.completedAt > 0);
  const card = E.afterCard(s);
  assert(card && card.conclusion.includes("交互"));
  assert(card.stuckPoints.length >= 1);
  assert(card.nextPromise.includes("下次"));
  const revs = E.reviews(s);
  assert.equal(revs.length, 3, "3 个 KP 各一张复习卡");
  assert(revs.every(r => r.due === E.reviewDueAt(s.completedAt, 1)), "1 天按本地日界到期");
  assert.equal(E.reviewCount(now, s), 0, "1 天后才到期");
  assert.equal(E.dueReviews(now + 86400000 + 1, s).length, 3);
  const first = revs[0];
  const next = E.markReviewDone(first.id, now + 86400000 + 1);
  assert.equal(next.interval, 3);
  assert.equal(next.due, E.reviewDueAt(now + 86400000 + 1, 3));
  assert.equal(E.reviewCount(now + 86400000 + 1, E.load()), 2);
  const third = E.markReviewDone(first.id, now + 86400000 + 1);
  assert.equal(third.interval, 7);
});

t("交互 SVG：两条线、四个数值点、预测差距 5、不平行标注", async () => {
  const { V } = loadEngine();
  const plain = V.interactionSVG({});
  assert.equal((plain.match(/class="sv-line /g) || []).length, 2, "两条线");
  ["10", "6", "8", "9"].forEach(v => assert(plain.includes(">" + v + "</text>"), "数值点标签 " + v));
  assert(plain.includes("不平行 = 有交互"));
  assert(!plain.includes("sv-forecast"), "默认不显示预测");
  assert(plain.includes("sv-points") || plain.includes("sv-pt"), "数据点可点");
  const fc = V.interactionSVG({ showForecast: true, selected: "bh_ah", animate: false });
  assert(fc.includes("sv-forecast"));
  assert(fc.includes("预测 4"));
  assert(fc.includes(">5</text>"), "差距标注 5");
  assert(fc.includes("sv-still"), "reduced-motion 关闭动画");
  assert(fc.includes("is-sel"), "选中点高亮");
});

t("自由度 SVG：两种分配都是 8 格；估 AB 时 C/D 列变灰并标注", async () => {
  const { V } = loadEngine();
  const factors = V.dofSVG("factors");
  const inter = V.dofSVG("interaction");
  assert.equal((factors.match(/class="sv-cell/g) || []).length, 8, "4 因素放满 8 格");
  assert.equal((inter.match(/class="sv-cell/g) || []).length, 8, "估 AB 仍是 8 格");
  assert(factors.includes("A、B、C、D 各占 2 个自由度"));
  assert(!factors.includes("牺牲"));
  assert.equal((inter.match(/class="sv-cell is-lost/g) || []).length, 4, "C/D 两列共 4 格变灰");
  assert(inter.includes("AB = 4 df（2 列）"));
  assert(inter.includes("牺牲"));
  assert(inter.includes("C 列") && inter.includes("D 列"));
});

t("页面接线：index 加载顺序、书架入口、输入转义", async () => {
  const idx = fs.readFileSync(WWW + "/index.html", "utf8");
  assert(idx.includes('href="study.css"'));
  /* PF-6：引擎+图示+页面进 studyui 懒加载组（组内序 引擎→epub→图示→页面） */
  const lazy = fs.readFileSync(WWW + "/rp/lazy.js", "utf8");
  assert(idx.indexOf('src="rp/study.js"') === -1 && idx.indexOf('src="js/app_study.js"') === -1
    && lazy.indexOf('"rp/study.js"') > 0
    && lazy.indexOf('"rp/epub.js"') > lazy.indexOf('"rp/study.js"')
    && lazy.indexOf('"rp/study_visual.js"') > lazy.indexOf('"rp/epub.js"')
    && lazy.indexOf('"js/app_study.js"') > lazy.indexOf('"rp/study_visual.js"'),
    "加载顺序：studyui 组内 引擎→epub→图示→页面");
  const shelf = fs.readFileSync(WWW + "/js/app_shelf.js", "utf8");
  assert(shelf.includes("studyShelfCardHTML()"), "书架入口");
  const page = fs.readFileSync(WWW + "/js/app_study.js", "utf8");
  assert(page.includes('>${esc(draft)}</textarea>'), "输入值转义");
  assert(page.includes("esc(speech.body)"), "导师问题转义");
  assert(page.includes("showStudy"), "页面入口挂 window");
});

(async () => {
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
