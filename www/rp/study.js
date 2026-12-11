/* 同修 v1（ND_STUDY）：苏格拉底式陪学的纯逻辑引擎。
 * 课程数据（lesson/steps）与判定（judge）分离：v1 导师台词来自脚本，
 * 以后接 LLM 只需 ND_STUDY.setTutor(fn)，判定与状态机不动。
 * 持久化 nd_study_v1；Node/无 localStorage 环境自动降级为内存。 */
var ND_STUDY = (function(){
"use strict";

var KEY = "nd_study_v1";
var DAY = 24 * 60 * 60 * 1000;

var STATES = ["new", "asking", "stuck", "hinted", "derived", "review"];
var STATE_LABELS = {
  "new": "未学",
  "asking": "提问中",
  "stuck": "卡住",
  "hinted": "已提示",
  "derived": "已推导",
  "review": "待复习"
};

/* ---------- 课程数据（脚本，不含判定逻辑） ---------- */
var LESSON = {
  id: "doe-interaction",
  title: "DOE 交互作用",
  tutor: "吴用",
  intro: "今日同修：不急着背公式，跟着问题一步步把「交互」推出来。",
  outro: "三个知识点都走完了。把结论收进课后卡，过几天我们再回来复习。",
  summary: "A 的效果会随 B 的取值改变，这就是 A×B 交互；2×2 表里实际值比可加预测多出的 5 就是交互量；L9 总自由度 8，估 AB 交互要占 4 个自由度（2 列），必须牺牲两个三水平因素列。",
  kps: [
    {
      id: "kp1",
      title: "主效应 vs 交互",
      state: "new",
      steps: [
        {
          id: "kp1s1",
          visual: "interaction",
          focus: "bl_ah",
          question: "先只算一格：B 低时，A 从低到高让结果从 10 变到 6。这次变化量是多少？（上升记正，下降记负）",
          expect: { type: "number", values: [-4], tolerance: 0.1 },
          hints: [
            "变化量 = 后一个数 − 前一个数。",
            "6 − 10 = ？符号别丢。",
            "答案是 −4。先记住这个符号，下一问要用。"
          ],
          explain: "10→6 是 −4：B 低时，A 升一档让结果掉了 4。先把它叫作「B 低时 A 的条件效果」，别急着推广。",
          verify: {
            question: "换你复述一遍：B 低时，A 从低到高，结果变化量是多少？",
            expect: { type: "number", values: [-4], tolerance: 0.1 }
          }
        },
        {
          id: "kp1s2",
          visual: "interaction",
          focus: "bh_ah",
          question: "再看 B 高：A 从低到高是 8→9，变化 +1。−4 和 +1 方向不同——A 的效果依赖哪个因素的取值？直接说它依赖谁。",
          expect: { type: "keywords", all: ["b"], negatives: ["无关", "不依赖"] },
          hints: [
            "两次 A 的效果：−4 与 +1。",
            "同样升一档 A，结果一个往下、一个往上。说明它跟谁的取值有关？",
            "跟 B 的取值有关——这就是交互的苗头。"
          ],
          explain: "A 的效果随 B 变，叫 A×B 交互。主效应是平均来看 A 的影响；交互是「看 B 的脸色」的那部分。",
          verify: {
            question: "用一句话说：什么叫交互？",
            expect: { type: "keywords", any: ["依赖", "取决于", "随", "不一样", "条件"] }
          }
        }
      ]
    },
    {
      id: "kp2",
      title: "2×2 表读交互",
      state: "new",
      steps: [
        {
          id: "kp2s1",
          visual: "interaction",
          focus: "bh_al",
          question: "先做可加预测：如果 B 高时 A 的效果和 B 低时一样（−4），那么 B 高、A 高的预测值 = 8 + (−4) = ？",
          expect: { type: "number", values: [4], tolerance: 0.1 },
          hints: [
            "用 B 高、A 低那格 8 当起点。",
            "8 加上 B 低时的 A 效果 −4。",
            "= 4。这是「假设没有交互」时的预测，不是实测。"
          ],
          explain: "8−4=4。这个 4 是「假设没有交互」时的可加预测值，先把它和实际值分开。",
          verify: {
            question: "可加预测值算出来是几？",
            expect: { type: "number", values: [4], tolerance: 0.1 }
          }
        },
        {
          id: "kp2s2",
          visual: "interaction",
          focus: "bh_ah",
          showForecast: true,
          question: "实际 B 高、A 高是 9，而可加预测是 4。交互多出了多少？",
          expect: { type: "number", values: [5], tolerance: 0.1 },
          hints: [
            "实际 − 预测 = 交互多出来的部分。",
            "9 − 4。",
            "= 5。"
          ],
          explain: "9−4=5。实际比可加预测多 5，这 5 就是 A×B 交互的贡献；图上用一道括号标出这段差距。",
          verify: {
            question: "实际值比可加预测多出多少？",
            expect: { type: "number", values: [5], tolerance: 0.1 }
          }
        },
        {
          id: "kp2s3",
          visual: "interaction",
          focus: "bh_ah",
          question: "看图上 B 低、B 高两条线：它们是什么关系？这个关系说明有没有交互？",
          expect: { type: "keywords", all: ["不平行"], negatives: ["平行线"] },
          hints: [
            "看两条折线的斜率。",
            "一条往下、一条往上，它们在图上并不平行。",
            "不平行 = 有交互。"
          ],
          explain: "两条线不平行，说明 A 的效果随 B 变；若两条线平行，才意味着没有交互。",
          verify: {
            question: "图上两条线不平行，代表有没有交互？",
            expect: { type: "keywords", any: ["有交互", "存在交互"], negatives: ["没有", "无"] }
          }
        }
      ]
    },
    {
      id: "kp3",
      title: "L9 自由度",
      state: "new",
      steps: [
        {
          id: "kp3s1",
          visual: "dof",
          dofMode: "factors",
          question: "L9 有 9 次试验。总自由度 = 试验数 − 1 = ？",
          expect: { type: "number", values: [8], tolerance: 0.1 },
          hints: [
            "总自由度不是试验数本身。",
            "9 − 1。",
            "= 8。"
          ],
          explain: "9 次试验只有一个总均值，所以总自由度是 9−1=8。整张自由度账本只有 8 格。",
          verify: {
            question: "L9 的总自由度是几？",
            expect: { type: "number", values: [8], tolerance: 0.1 }
          }
        },
        {
          id: "kp3s2",
          visual: "dof",
          dofMode: "factors",
          question: "一个三水平因素占几个自由度？三水平 − 1。",
          expect: { type: "number", values: [2], tolerance: 0.1 },
          hints: [
            "自由度 = 水平数 − 1。",
            "3 − 1。",
            "= 2。每个三水平因素占一列、2 格。"
          ],
          explain: "三水平因素占 3−1=2 个自由度，也就是账本里的一列（2 格）。",
          verify: {
            question: "一个三水平因素占几个自由度？",
            expect: { type: "number", values: [2], tolerance: 0.1 }
          }
        },
        {
          id: "kp3s3",
          visual: "dof",
          dofMode: "interaction",
          question: "8 个自由度里，A、B 各占 2，还剩 4。AB 交互要 4 个自由度，等于几个三水平因素列？",
          expect: { type: "number", values: [2], tolerance: 0.1 },
          hints: [
            "每列 = 2 个自由度。",
            "4 ÷ 2。",
            "= 2 列。所以要把两个因素列让给 AB。"
          ],
          explain: "AB 交互占 4 个自由度 = 2 列。8 格账本里 A、B 已占 4 格，估 AB 就必须牺牲另外两个因素（C、D）的列，否则自由度不够。",
          verify: {
            question: "要腾出 4 个自由度给 AB，得牺牲几个因素列？",
            expect: { type: "number", values: [2], tolerance: 0.1 }
          }
        }
      ]
    }
  ]
};

/* ---------- 存储：localStorage，无则内存 ---------- */
var memory = {};
var overrideStore = null;
function store(){
  if(overrideStore) return overrideStore;
  try{
    if(typeof localStorage !== "undefined" && localStorage
      && typeof localStorage.getItem === "function" && typeof localStorage.setItem === "function") return localStorage;
  }catch(e){ /* 隐私模式/被禁用 */ }
  return null;
}
function rawGet(){
  var st = store();
  if(st){ try{ return st.getItem(KEY); }catch(e){ return null; } }
  return (KEY in memory) ? memory[KEY] : null;
}
function rawSet(v){
  var st = store();
  if(st){ try{ st.setItem(KEY, v); return; }catch(e){ /* 落盘失败仍留内存，当前会话可续 */ } }
  memory[KEY] = v;
}
function rawDel(){
  var st = store();
  if(st){ try{ st.removeItem(KEY); }catch(e){ /* ignore */ } }
  delete memory[KEY];
}
function _setStorage(s){ overrideStore = s || null; }

function clone(o){ return JSON.parse(JSON.stringify(o)); }
function kpTemplate(){
  var out = {};
  LESSON.kps.forEach(function(kp){ out[kp.id] = { state: "new", hints: 0, attempts: 0, explained: false, verified: false }; });
  return out;
}
function newSession(now){
  now = now || Date.now();
  return {
    version: 1,
    lessonId: LESSON.id,
    startedAt: now,
    updatedAt: now,
    completedAt: 0,
    kpIndex: 0,
    stepIndex: 0,
    phase: "ask",             /* ask | verify | done */
    kps: kpTemplate(),
    evidence: [],
    lastExplain: null,
    afterCard: null,
    reviews: []
  };
}
function normalize(s){
  if(!s || typeof s !== "object" || s.lessonId !== LESSON.id) return null;
  if(!s.kps || typeof s.kps !== "object") s.kps = kpTemplate();
  LESSON.kps.forEach(function(kp){
    if(!s.kps[kp.id]) s.kps[kp.id] = { state: "new", hints: 0, attempts: 0, explained: false, verified: false };
    var x = s.kps[kp.id];
    x.hints = Math.max(0, Math.min(kp.steps.length * 3, parseInt(x.hints, 10) || 0));
    x.attempts = Math.max(0, parseInt(x.attempts, 10) || 0);
    x.explained = !!x.explained;
    x.verified = !!x.verified;
    if(STATES.indexOf(x.state) < 0) x.state = "new";
  });
  s.evidence = Array.isArray(s.evidence) ? s.evidence : [];
  s.reviews = Array.isArray(s.reviews) ? s.reviews : [];
  s.kpIndex = Math.max(0, Math.min(LESSON.kps.length - 1, parseInt(s.kpIndex, 10) || 0));
  s.stepIndex = Math.max(0, parseInt(s.stepIndex, 10) || 0);
  if(typeof s.phase !== "string") s.phase = s.completedAt ? "done" : "ask";
  return s;
}
function save(s){ s.updatedAt = Date.now(); rawSet(JSON.stringify(s)); return s; }
function load(){
  var raw = rawGet();
  if(!raw) return null;
  try{ return normalize(JSON.parse(raw)); }
  catch(e){ return null; }
}
function start(now){
  var s = newSession(now);
  s.kps[LESSON.kps[0].id].state = "asking";
  save(s);
  return s;
}
function resume(now){
  var s = load();
  if(s) return s;
  return start(now);
}
function reset(){
  rawDel();
  return newSession();
}

/* ---------- 判定规则（与台词/步骤数据分离） ---------- */
function normalizeText(t){
  return String(t == null ? "" : t)
    .replace(/[−–—]/g, "-")
    .replace(/[０-９]/g, function(ch){ return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
    .toLowerCase()
    .replace(/[\s，。；、,.!?！？：:；;""'']/g, "");
}
function firstNumber(t){
  var m = normalizeText(t).match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}
function numberRule(values, tolerance){
  return { type: "number", values: values, tolerance: tolerance == null ? 0.1 : tolerance };
}
function keywordRule(opts){ opts = opts || {}; opts.type = "keywords"; return opts; }

function judge(expect, answer){
  expect = expect || {};
  var text = normalizeText(answer);
  if(expect.type === "number"){
    var n = firstNumber(answer);
    var vals = Array.isArray(expect.values) ? expect.values : [expect.value];
    var tol = expect.tolerance == null ? 0.1 : Math.abs(expect.tolerance);
    var ok = n != null && vals.some(function(v){ return Math.abs(n - Number(v)) <= tol; });
    return { ok: ok, kind: "number", got: n, expected: vals.join(" / "),
      reason: ok ? "数值命中" : (n == null ? "没读到数字" : "数值不符") };
  }
  if(expect.type === "keywords"){
    var negs = Array.isArray(expect.negatives) ? expect.negatives : [];
    var negHit = negs.some(function(k){ return text.indexOf(normalizeText(k)) >= 0; });
    var all = Array.isArray(expect.all) ? expect.all : null;
    var any = Array.isArray(expect.any) ? expect.any : null;
    var miss = [];
    var ok2;
    if(negHit) ok2 = false;
    else if(all) { ok2 = all.every(function(k){ var hit = text.indexOf(normalizeText(k)) >= 0; if(!hit) miss.push(k); return hit; }); }
    else { var list = any || []; ok2 = list.some(function(k){ return text.indexOf(normalizeText(k)) >= 0; }); }
    return { ok: !!ok2, kind: "keywords",
      expected: (all || any || []).join(" / "),
      reason: negHit ? "出现了否定/相反说法" : (ok2 ? "关键词命中" : "关键词未命中") };
  }
  /* 无规则时不放行，避免课程配置写错造成「随便答都过」 */
  return { ok: false, kind: "none", expected: "", reason: "步骤未配置判定规则" };
}

/* ---------- 进度与步骤 ---------- */
function kpAt(index){ return LESSON.kps[index] || LESSON.kps[LESSON.kps.length - 1]; }
function stepAt(kpIndex, stepIndex){
  var kp = kpAt(kpIndex);
  return kp.steps[Math.max(0, Math.min(kp.steps.length - 1, stepIndex))];
}
function currentKp(s){ return kpAt(s.kpIndex); }
function currentStep(s){ return stepAt(s.kpIndex, s.stepIndex); }
function currentRule(s){
  var step = currentStep(s);
  return (s.phase === "verify" && step.verify) ? step.verify.expect : step.expect;
}
function currentPrompt(s){
  var step = currentStep(s);
  if(s.completedAt || s.phase === "done") return LESSON.outro;
  if(s.phase === "verify" && step.verify) return step.verify.question;
  return step.question;
}
function totalSteps(){
  return LESSON.kps.reduce(function(n, kp){ return n + kp.steps.length; }, 0);
}
function progress(s){
  if(!s) s = load();
  if(!s) return { done: 0, total: totalSteps(), pct: 0, kps: 0 };
  var done = 0;
  if(s.completedAt) done = totalSteps();
  else {
    for(var i = 0; i < s.kpIndex; i++) done += LESSON.kps[i].steps.length;
    done += s.stepIndex;
  }
  var kps = LESSON.kps.filter(function(kp){ return s.kps[kp.id] && s.kps[kp.id].state === "derived"; }).length;
  return { done: done, total: totalSteps(), pct: Math.round(done * 100 / totalSteps()), kps: kps };
}
function kpStateOf(s, kpId, now){
  if(!s) return "new";
  now = now || Date.now();
  var due = s.reviews.some(function(r){ return r.kpId === kpId && r.status === "pending" && r.due <= now; });
  if(due) return "review";
  var k = s.kps[kpId];
  return (k && k.state) || "new";
}

/* ---------- 状态机动作 ---------- */
function record(s, step, answerText, verdict, mode, now){
  s.evidence.push({
    id: "ev" + now.toString(36) + Math.floor(Math.random() * 1e5).toString(36),
    kpId: currentKp(s).id,
    stepId: step.id,
    question: currentPrompt(s),
    answer: String(answerText == null ? "" : answerText).slice(0, 500),
    verdict: verdict,
    mode: mode,
    ts: now
  });
}

function complete(s, now){
  s.completedAt = now;
  s.phase = "done";
  s.stepIndex = LESSON.kps[LESSON.kps.length - 1].steps.length - 1;
  s.afterCard = buildAfterCard(s, now);
  s.reviews = [];
  LESSON.kps.forEach(function(kp){
    s.reviews.push({
      id: "rev_" + LESSON.id + "_" + kp.id + "_1",
      kpId: kp.id,
      kpTitle: kp.title,
      interval: 1,
      due: now + 1 * DAY,
      status: "pending",
      createdAt: now
    });
  });
}

function advance(s, now){
  var kp = currentKp(s);
  var ks = s.kps[kp.id];
  if(s.stepIndex + 1 < kp.steps.length){
    s.stepIndex++;
    s.phase = "ask";
    if(ks.state !== "derived" && ks.state !== "hinted") ks.state = "asking";
    s.lastExplain = null;
    return { kpDone: false, lessonDone: false };
  }
  ks.state = ks.explained ? "hinted" : "derived";
  var next = s.kpIndex + 1;
  if(next < LESSON.kps.length){
    s.kpIndex = next;
    s.stepIndex = 0;
    s.phase = "ask";
    s.kps[LESSON.kps[next].id].state = "asking";
    s.lastExplain = null;
    return { kpDone: true, lessonDone: false };
  }
  complete(s, now);
  return { kpDone: true, lessonDone: true };
}

function answer(text, now){
  now = now || Date.now();
  var s = resume(now);
  if(s.completedAt){
    return { ok: false, complete: true, state: s, feedback: "这一课已经学完，可以去看课后卡或等复习到期。" };
  }
  var step = currentStep(s);
  var phase = s.phase === "verify" ? "verify" : "ask";
  var rule = phase === "verify" && step.verify ? step.verify.expect : step.expect;
  var j = judge(rule, text);
  var ks = s.kps[currentKp(s).id];
  if(phase === "ask") ks.attempts++;
  record(s, step, text, j.ok ? "correct" : "wrong", phase === "verify" ? "taught" : "self", now);

  var feedback;
  var moved = null;
  if(j.ok){
    if(phase === "verify") ks.verified = true;
    if(phase === "verify") ks.state = "hinted";
    else if(ks.state !== "derived") ks.state = ks.explained ? "hinted" : "asking";
    moved = advance(s, now);
    if(moved.lessonDone) feedback = "✔ 对。三个知识点都走完了——结论、卡住点、下次约定已写进课后卡。";
    else if(moved.kpDone) feedback = "✔ 对。这个知识点过了，进入下一课点。";
    else feedback = "✔ 对，继续下一问。";
  } else {
    ks.state = "stuck";
    feedback = "✘ 先别急，这一步还没对上。可以再试一次，或者点「提示」下一级台阶。";
  }
  s.phase = phase === "verify" && !j.ok ? "verify" : s.phase;
  save(s);
  return {
    ok: j.ok,
    expected: j.expected,
    got: j.got,
    reason: j.reason,
    verdict: j.ok ? "correct" : "wrong",
    complete: !!moved && moved.lessonDone,
    kpDone: !!moved && moved.kpDone,
    state: s,
    feedback: feedback,
    prompt: currentPrompt(s)
  };
}

function hint(now){
  now = now || Date.now();
  var s = resume(now);
  if(s.completedAt) return { ok: false, complete: true, state: s, text: "这一课已经学完，不需要提示了。" };
  if(s.phase === "verify") return { ok: false, verify: true, state: s, text: "现在是讲解后的反问验证，先试着自己回答；答错也可以再点提示。" };
  var step = currentStep(s);
  var ks = s.kps[currentKp(s).id];
  var total = step.hints.length;
  if(ks.hints < total) ks.hints++;
  ks.state = "hinted";
  save(s);
  var idx = Math.max(0, Math.min(total - 1, ks.hints - 1));
  return {
    ok: true,
    level: ks.hints,
    total: total,
    exhausted: ks.hints >= total,
    text: step.hints[idx],
    state: s,
    feedback: ks.hints >= total ? "提示已经放到最后一级；再答不上就点「直接讲」。" : "提示 " + ks.hints + "/" + total
  };
}

function explain(now){
  now = now || Date.now();
  var s = resume(now);
  if(s.completedAt) return { ok: false, complete: true, state: s, text: "这一课已经学完。" };
  var step = currentStep(s);
  var ks = s.kps[currentKp(s).id];
  ks.explained = true;
  ks.state = "hinted";
  s.phase = "verify";
  s.lastExplain = { stepId: step.id, text: step.explain };
  save(s);
  return {
    ok: true,
    text: step.explain,
    verifyQuestion: step.verify ? step.verify.question : "请你复述一遍刚才的结论。",
    phase: "verify",
    state: s,
    feedback: "讲解完毕。按约定，我要反问一句，验证你真的接住了。"
  };
}

/* ---------- 导师接口（v1 脚本；以后可换 LLM） ---------- */
var tutorProvider = null;
function setTutor(fn){ tutorProvider = (typeof fn === "function") ? fn : null; }
function tutorLine(s, now){
  s = s || resume(now);
  if(tutorProvider){
    try{ return String(tutorProvider(s, LESSON)); }catch(e){ /* 回退脚本 */ }
  }
  if(s.completedAt || s.phase === "done") return "收工。下次同修，我们先把今天牺牲的两列因素再说明白。";
  var step = currentStep(s);
  var kp = currentKp(s);
  if(s.phase === "verify" && step.verify) return "那我反问一句：" + step.verify.question;
  return "第 " + (s.kpIndex + 1) + " 课点 · " + kp.title + "。你先自己推，我不替你说答案：" + step.question;
}

/* ---------- 课后卡 / 复习队列 ---------- */
function buildAfterCard(s, now){
  now = now || Date.now();
  var stuck = [];
  var seen = {};
  s.evidence.forEach(function(e){
    if(e.verdict !== "wrong") return;
    if(seen[e.kpId]) return;
    seen[e.kpId] = 1;
    var kp = LESSON.kps.filter(function(k){ return k.id === e.kpId; })[0];
    stuck.push((kp ? kp.title : e.kpId) + "：卡在「" + String(e.answer || "").slice(0, 40) + "」");
  });
  LESSON.kps.forEach(function(kp){
    var x = s.kps[kp.id];
    if(x && (x.explained || x.hints > 0) && !seen[kp.id]){
      seen[kp.id] = 1;
      stuck.push(kp.title + "：" + (x.explained ? "听了讲解后验证通过" : "用了 " + x.hints + " 级提示"));
    }
  });
  if(!stuck.length) stuck.push("三个知识点都自己推出来了，暂未卡住。");
  return {
    lessonId: LESSON.id,
    title: "今日同修 · " + LESSON.title,
    conclusion: LESSON.summary,
    stuckPoints: stuck,
    nextPromise: "下次同修：用 L9 的 8 个自由度重新分配一次，先自己说清楚 AB 占了哪两列、牺牲了哪两个因素。",
    kps: LESSON.kps.map(function(kp){
      var x = s.kps[kp.id] || {};
      return {
        id: kp.id,
        title: kp.title,
        state: x.state || "new",
        selfDerived: x.state === "derived" && !x.explained
      };
    }),
    createdAt: now
  };
}
function afterCard(s){ s = s || load(); if(!s || !s.afterCard) return null; return clone(s.afterCard); }
function reviews(s){ s = s || load(); return s ? clone(s.reviews) : []; }
function dueReviews(now, s){
  now = now || Date.now();
  s = s || load();
  if(!s) return [];
  return s.reviews.filter(function(r){ return r.status === "pending" && r.due <= now; });
}
function reviewCount(now, s){ return dueReviews(now, s).length; }
function nextReview(now, s){
  now = now || Date.now();
  s = s || load();
  if(!s) return null;
  var pend = s.reviews.filter(function(r){ return r.status === "pending"; })
    .sort(function(a, b){ return a.due - b.due; });
  return pend.length ? clone(pend[0]) : null;
}
function markReviewDone(id, now){
  now = now || Date.now();
  var s = load();
  if(!s) return null;
  var card = s.reviews.filter(function(r){ return r.id === id && r.status === "pending"; })[0];
  if(!card) return null;
  if(card.interval === 1){
    card.interval = 3;
    card.due = now + 3 * DAY;
  } else if(card.interval === 3){
    card.interval = 7;
    card.due = now + 7 * DAY;
  } else {
    card.status = "done";
    card.doneAt = now;
  }
  save(s);
  return clone(card);
}

return {
  KEY: KEY,
  LESSON: LESSON,
  STATES: STATES,
  STATE_LABELS: STATE_LABELS,
  judge: judge,
  numberRule: numberRule,
  keywordRule: keywordRule,
  newSession: newSession,
  start: start,
  load: load,
  resume: resume,
  save: save,
  reset: reset,
  currentKp: currentKp,
  currentStep: currentStep,
  currentRule: currentRule,
  currentPrompt: currentPrompt,
  progress: progress,
  totalSteps: totalSteps,
  kpStateOf: kpStateOf,
  answer: answer,
  hint: hint,
  explain: explain,
  setTutor: setTutor,
  tutorLine: tutorLine,
  afterCard: afterCard,
  reviews: reviews,
  dueReviews: dueReviews,
  reviewCount: reviewCount,
  nextReview: nextReview,
  markReviewDone: markReviewDone,
  _setStorage: _setStorage
};
})();

if(typeof module !== "undefined" && module.exports) module.exports = ND_STUDY;
if(typeof window !== "undefined") window.ND_STUDY = ND_STUDY;
