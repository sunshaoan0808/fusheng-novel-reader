/* 同修引擎拆分（Step 2）：讲师 / 经典导师卡 / 课堂编组 / 人设 prompt。
 * 实现经 ND_STUDY._internal 桥接 rp/study.js 内部函数与常量；对外仍由
 * rp/study.js 的薄委托导出，导出键集合与加载顺序保持不变。 */
(function(root){
"use strict";
var ND = root && root.ND_STUDY;
if(!ND || !ND._internal || !ND._internal.ext) return;
var I = ND._internal;
var ext = I.ext;
var CREW_KEYS = I.CREW_KEYS;
var CREW_ROLES = I.CREW_ROLES;
var LESSON = I.LESSON;
var TUTOR_KEY = I.TUTOR_KEY;
var currentLesson = I.currentLesson;
var lessonById = I.lessonById;
var lessonOf = I.lessonOf;
var load = I.load;
var rawGetKey = I.rawGetKey;
var readCourses = I.readCourses;
var resume = I.resume;
var save = I.save;
var writeCourses = I.writeCourses;
var writeKey = I.writeKey;
var buildTutorPrompt = I.buildTutorPrompt;
var callLLM = I.callLLM;
var cleanTutorText = I.cleanTutorText;
var currentKp = I.currentKp;
var currentStep = I.currentStep;
var resolvePurposeCfg = I.resolvePurposeCfg;

/* 已设小助手人设（nd_classics_persona）的快照；没有就返回 null。 */
function assistantPersonaSnapshot(){
  var p = null;
  try{
    if(typeof ND_CLASSICS !== "undefined" && ND_CLASSICS && typeof ND_CLASSICS.persona === "function") p = ND_CLASSICS.persona();
  }catch(e){ p = null; }
  if(p && p.name && p.text)
    return {name:String(p.name).slice(0, 40), novel:String(p.novel || ""), text:String(p.text).slice(0, 1200), source:"classic"};
  return null;
}
/* 共读课默认该书经典收录角色；没有收录或收藏层不可用时，落回 v2 的
 * 「已设小助手人设 → 吴用」路径，不改动任何既有配置。 */
function classicForBook(bookTitle){
  if(!bookTitle) return null;
  try{
    if(typeof ND_CLASSICS === "undefined" || !ND_CLASSICS) return null;
    var list = (typeof ND_CLASSICS.list === "function") ? (ND_CLASSICS.list() || []) : [];
    for(var i = 0; i < list.length; i++){
      var e = list[i];
      if(!e || !e.name || e.novel !== bookTitle) continue;
      var text = "";
      var p = (typeof ND_CLASSICS.persona === "function") ? ND_CLASSICS.persona() : null;
      if(p && p.name === e.name && p.text) text = p.text;
      else if(typeof ND_CLASSICS.buildPersonaText === "function") text = ND_CLASSICS.buildPersonaText(e.pkgId, e.name) || "";
      return {
        name:String(e.name).slice(0, 40),
        novel:String(e.novel || bookTitle),
        text:String(text || "").slice(0, 1200),
        source:"classic"
      };
    }
  }catch(err){ /* 收藏层异常按默认人设处理 */ }
  return null;
}

/* v16：讲师候选 = 各书重点角色（内置书 index / 蒸馏包 lead，排除 supporting）
 * + 经典收录；按 pkgId|name 去重，带书名。配角不进候选。
 * 蒸馏包模块按需加载，未加载时先用内置书 + 收录；加载完成后页面会重渲染。 */
function tutorOptions(){
  var out = [], seen = {};
  function add(ent){
    if(!ent || !ent.name) return;
    var name = String(ent.name).slice(0, 40);
    var pkgId = String(ent.pkgId || "");
    var novel = String(ent.novel || "");
    var key = pkgId + "|" + name;
    if(seen[key]){
      if(ent.classic) seen[key].classic = true;
      if(ent.persona) seen[key].persona = true;
      return;
    }
    var rec = { pkgId: pkgId, name: name, novel: novel, id: key,
      classic: !!ent.classic, persona: !!ent.persona };
    seen[key] = rec;
    out.push(rec);
  }
  /* 内置书：index 里的角色就是该书蒸馏出的重点角色，全部可当讲师。 */
  try{
    var data = (typeof window !== "undefined" && window.__DATA__) ? window.__DATA__ : null;
    var idx = (data && data.index) || [];
    (Array.isArray(idx) ? idx : []).forEach(function(r){
      if(!r) return;
      (r.characters || []).forEach(function(n){
        add({ pkgId: r.run_id, name: n, novel: r.novel });
      });
    });
  }catch(e){ /* 数据未就绪时只用其余来源 */ }
  /* 蒸馏剧本包：只收 lead（无 tier 的老包按 lead 放行），supporting 一律不进候选。 */
  try{
    if(typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE && typeof DISTILL_PACKAGE.listPackages === "function"){
      (DISTILL_PACKAGE.listPackages() || []).forEach(function(p){
        if(!p || !p.id) return;
        var pkg = (typeof DISTILL_PACKAGE.getPackage === "function") ? DISTILL_PACKAGE.getPackage(p.id) : null;
        var chars = (pkg && pkg.characters) || [];
        (Array.isArray(chars) ? chars : []).forEach(function(c){
          if(!c || !c.name) return;
          if(c.tier === "supporting") return;
          add({ pkgId: p.id, name: c.name, novel: (pkg && pkg.novel) || p.novel || "" });
        });
      });
    }
  }catch(e){ /* 包模块异常时不影响内置书与收录 */ }
  /* 经典收录：显式收藏的角色优先保留，并标注是否已设小助手人设。 */
  try{
    if(typeof ND_CLASSICS !== "undefined" && ND_CLASSICS && typeof ND_CLASSICS.list === "function"){
      var persona = (typeof ND_CLASSICS.persona === "function") ? ND_CLASSICS.persona() : null;
      (ND_CLASSICS.list() || []).forEach(function(e){
        if(!e || !e.name) return;
        var isP = !!(persona && persona.name === e.name
          && (!e.pkgId || !persona.pkgId || String(persona.pkgId) === String(e.pkgId)));
        add({ pkgId: e.pkgId, name: e.name, novel: e.novel, classic: true, persona: isP });
      });
    }
  }catch(e){ /* 收藏层异常时只用其余来源 */ }
  /* P1-05 经典导师卡：id=historical:<cardId>，与小说 pkgId|name 分开。 */
  try{
    if(typeof ND_CLASSIC_TUTORS !== "undefined" && ND_CLASSIC_TUTORS &&
       typeof ND_CLASSIC_TUTORS.list === "function"){
      (ND_CLASSIC_TUTORS.list() || []).forEach(function(c){
        if(!c || !c.id || !c.name) return;
        out.push({
          kind: "historical", cardId: String(c.id), name: String(c.name).slice(0, 40),
          subject: String(c.subject || ""), sourceLabel: String(c.sourceLabel || "经典导师 · 教学模拟"),
          pkgId: "", novel: "", id: "historical:" + c.id,
          citationAvailable: !!c.citationAvailable, quoteCount: c.quoteCount || 0
        });
      });
    }
  }catch(e){ /* 导师卡目录不可用时不影响其余候选 */ }
  return out;
}
/* 只认候选表里的身份；不在候选里的旧引用自然失效，落回默认导师。 */
function resolveTutor(v){
  var histId = "";
  if(typeof v === "string" && v.indexOf("historical:") === 0) histId = v.slice("historical:".length);
  else if(v && typeof v === "object" && (v.kind === "historical" || v.cardId)) histId = String(v.cardId || "");
  if(histId){
    var hlist = tutorOptions();
    for(var hi = 0; hi < hlist.length; hi++)
      if(hlist[hi].kind === "historical" && hlist[hi].cardId === histId) return hlist[hi];
    return null; /* 目录不可用/卡不存在：不落回同名小说角色 */
  }
  var id = crewIdentityOf(v);
  if(!id || !id.name) return null;
  var list = tutorOptions();
  for(var i = 0; i < list.length; i++){
    if(list[i].name !== id.name) continue;
    if(id.pkgId && list[i].pkgId !== id.pkgId) continue;
    return list[i];
  }
  return null;
}
/* 从角色卡组装人设；已设小助手人设的角色优先用快照，其余现组。 */
function candidatePersona(key, ent){
  var text = "";
  try{
    var p = (typeof ND_CLASSICS !== "undefined" && ND_CLASSICS && typeof ND_CLASSICS.persona === "function")
      ? ND_CLASSICS.persona() : null;
    if(p && p.name === ent.name && p.text
      && (!ent.pkgId || !p.pkgId || String(p.pkgId) === String(ent.pkgId))) text = p.text;
  }catch(e){ text = ""; }
  if(!text){
    try{
      if(typeof ND_CLASSICS !== "undefined" && ND_CLASSICS && typeof ND_CLASSICS.buildPersonaText === "function")
        text = ND_CLASSICS.buildPersonaText(ent.pkgId, ent.name) || "";
    }catch(e){ text = ""; }
  }
  return {
    key: key,
    role: CREW_ROLES[key] || key,
    name: String(ent.name).slice(0, 40),
    pkgId: ent.pkgId || "",
    novel: ent.novel || "",
    text: String(text || "").slice(0, 1500),
    source: "classic"
  };
}

/* v16：讲师选择按课程持久化。内置课没有课程库记录，单独存一份覆盖表；
 * 其余课程直接写回课程库的 tutorRef/tutor，不动任何进度。 */
function normalizeTutorRef(r){
  if(!r || !r.name) return null;
  var historical = r.kind === "historical" || !!r.cardId;
  return {
    kind: historical ? "historical" : "novel",
    cardId: historical ? String(r.cardId || "") : "",
    name: String(r.name).slice(0, 40),
    subject: String(r.subject || ""),
    sourceLabel: String(r.sourceLabel || (historical ? "经典导师 · 教学模拟" : "")),
    pkgId: historical ? "" : String(r.pkgId || ""),
    novel: historical ? "" : String(r.novel || "")
  };
}
function readTutorOverrides(){
  try{
    var raw = rawGetKey(TUTOR_KEY);
    var m = raw ? JSON.parse(raw) : null;
    return (m && typeof m === "object" && !Array.isArray(m)) ? m : {};
  }catch(e){ return {}; }
}
function writeTutorOverrides(m){
  return writeKey(TUTOR_KEY, JSON.stringify(m || {}));
}
function tutorOverrideOf(lessonId){
  var m = readTutorOverrides();
  return normalizeTutorRef(m[String(lessonId || "")]);
}
function courseTutorRef(L){
  L = L || currentLesson() || LESSON;
  if(L && L.tutorRef && L.tutorRef.name) return normalizeTutorRef(L.tutorRef);
  return tutorOverrideOf(L && L.id);
}
function courseTutorId(L){
  var ref = courseTutorRef(L);
  if(!ref) return "";
  return ref.kind === "historical" ? ("historical:" + ref.cardId)
    : (String(ref.pkgId || "") + "|" + ref.name);
}
/* 不带显式讲师时该课本来的默认人设：共读课按书，其余按小助手人设 → 吴用。 */
function defaultTutorPersona(L){
  L = L || currentLesson() || LESSON;
  if(L && L.origin){
    var c = classicForBook(String(L.origin.bookTitle || ""));
    if(c) return c;
    var p = assistantPersonaSnapshot();
    if(p) return p;
    return {name:"吴用", novel:"", text:"", source:"default"};
  }
  var d = assistantPersonaSnapshot();
  if(d) return d;
  return {name:String((L && L.tutor) || "吴用").slice(0, 40), novel:"", text:"", source:"default"};
}
function defaultTutorName(L){ return String(defaultTutorPersona(L).name || "吴用"); }
function tutorPersonaFor(L){
  L = L || currentLesson() || LESSON;
  /* 显式选择（课程库 tutorRef / 内置课覆盖表）优先；角色失效时自然落回默认路径。 */
  var ref = courseTutorRef(L);
  if(ref){
    var ent = resolveTutor(ref);
    if(ent && ent.kind === "historical"){
      var card = null;
      try{ card = ND_CLASSIC_TUTORS.load(ent.cardId); }catch(e){ card = null; }
      if(card) return {
        key: "tutor", role: CREW_ROLES.tutor, name: card.name, pkgId: "", novel: "",
        kind: "historical", cardId: ent.cardId, subject: ent.subject,
        sourceLabel: ent.sourceLabel, citationAvailable: ent.citationAvailable,
        text: ND_CLASSIC_TUTORS.personaText(card), source: "historical"
      };
    }
    if(ent) return candidatePersona("tutor", ent);
  }
  return defaultTutorPersona(L);
}
function tutorPersona(){ return tutorPersonaFor(currentLesson() || LESSON); }
/* 换讲师：tutor 为空 = 恢复默认。返回落盘后的人设，页面据此重渲染。 */
function setCourseTutor(lessonId, tutor){
  var L = lessonById(String(lessonId || ""));
  if(!L) return { ok: false, error: "课程不存在。" };
  var ref = null;
  if(tutor){
    var ent = resolveTutor(tutor);
    if(!ent) return { ok: false, error: "该角色不在可选讲师里。" };
    ref = normalizeTutorRef(ent);
  }
  if(L.builtin || L.id === LESSON.id){
    var m = readTutorOverrides();
    if(ref) m[L.id] = ref; else delete m[L.id];
    var tw = writeTutorOverrides(m);
    if(!tw.ok) return { ok: false, durableSaved: false, error: "保存失败：" + (tw.error || "本机存储空间不足或被禁用") };
  } else {
    var list = readCourses(), idx = -1;
    for(var i = 0; i < list.length; i++) if(list[i].id === L.id){ idx = i; break; }
    if(idx < 0) return { ok: false, error: "课程不存在。" };
    list[idx].tutorRef = ref;
    /* 重置时不能读旧 tutor 字段：那里还存着刚被撤销的角色名，
     * 直接取会把自己「重置」回上一个讲师。清空副本再取真默认。 */
    list[idx].tutor = ref ? ref.name : defaultTutorName(Object.assign({}, list[idx], { tutor: "" }));
    list[idx].updatedAt = Date.now();
    var w = writeCourses(list);
    if(!w.ok) return { ok: false, durableSaved: false, error: w.error };
    var next = lessonById(L.id) || L;
    return { ok: true, durableSaved: w.durableSaved, tutor: ref, tutorId: ref ? (ref.kind === "historical" ? ("historical:" + ref.cardId) : (String(ref.pkgId || "") + "|" + ref.name)) : "",
      persona: tutorPersonaFor(next) };
  }
  var cur = lessonById(L.id) || L;
  return { ok: true, durableSaved: !!tw.durableSaved, tutor: ref, tutorId: ref ? (ref.kind === "historical" ? ("historical:" + ref.cardId) : (String(ref.pkgId || "") + "|" + ref.name)) : "",
    persona: tutorPersonaFor(cur) };
}

/* ---------- v7：课堂编组（经典收录 → 陪练/考官/记录员） ---------- */
function classicOptions(){
  var out = [];
  try{
    if(typeof ND_CLASSICS === "undefined" || !ND_CLASSICS || typeof ND_CLASSICS.list !== "function") return out;
    var list = ND_CLASSICS.list();
    (Array.isArray(list) ? list : []).forEach(function(e){
      if(!e || !e.name) return;
      var name = String(e.name).slice(0, 40);
      var pkgId = String(e.pkgId || "");
      out.push({ pkgId: pkgId, name: name, novel: String(e.novel || ""), id: pkgId + "|" + name });
    });
  }catch(e){ return []; }
  return out;
}
function crewIdentityOf(v){
  if(!v) return null;
  if(typeof v === "string"){
    var i = v.lastIndexOf("|");
    if(i < 0) return { pkgId: "", name: v.trim() };
    return { pkgId: v.slice(0, i), name: v.slice(i + 1).trim() };
  }
  if(typeof v === "object" && v.name) return { pkgId: String(v.pkgId || ""), name: String(v.name).trim() };
  return null;
}
/* 只认当前经典收录里的条目；收录被删后旧编组自然失效，不报错。 */
function resolveClassic(v){
  var id = crewIdentityOf(v);
  if(!id || !id.name) return null;
  var list = classicOptions();
  for(var i = 0; i < list.length; i++){
    if(list[i].name !== id.name) continue;
    if(id.pkgId && list[i].pkgId !== id.pkgId) continue;
    return list[i];
  }
  return null;
}
function classicPersona(key, ent){
  var text = "";
  try{
    if(typeof ND_CLASSICS !== "undefined" && ND_CLASSICS && typeof ND_CLASSICS.buildPersonaText === "function")
      text = ND_CLASSICS.buildPersonaText(ent.pkgId, ent.name) || "";
  }catch(e){ text = ""; }
  return {
    key: key,
    role: CREW_ROLES[key] || key,
    name: String(ent.name).slice(0, 40),
    pkgId: ent.pkgId || "",
    novel: ent.novel || "",
    text: String(text || "").slice(0, 1500),
    source: "classic"
  };
}
function crewTutorFor(s){
  var p = tutorPersonaFor(lessonOf(s));
  return {
    key: "tutor", role: CREW_ROLES.tutor,
    name: String(p.name || "吴用").slice(0, 40),
    pkgId: p.pkgId || "", novel: p.novel || "", text: p.text || "", source: p.source || "default"
  };
}
/* 返回 {tutor, sparring?, examiner?, recorder?}；没有任何可选角色时返回 null（等同 v6）。 */
function crewOf(s){
  s = s || load();
  if(!s || !s.crew || typeof s.crew !== "object") return null;
  var out = { tutor: crewTutorFor(s) };
  var any = false;
  CREW_KEYS.forEach(function(k){
    var ent = resolveClassic(s.crew[k]);
    if(!ent) return;
    out[k] = classicPersona(k, ent);
    any = true;
  });
  return any ? out : null;
}
function crewMembers(s){
  var g = crewOf(s);
  if(!g) return [];
  var out = [g.tutor];
  CREW_KEYS.forEach(function(k){ if(g[k]) out.push(g[k]); });
  return out;
}
/* 编组写进当前课进度（s.crew），续课/重学保留；没有任何可用角色时清空为「只有主讲」。 */
function setCrew(input, now){
  var s = load();
  if(!s) return { ok: false, error: "这门课还没有开始，先开课再编组。" };
  input = input || {};
  var crew = {}, rejected = [];
  CREW_KEYS.forEach(function(k){
    var id = crewIdentityOf(input[k]);
    if(!id || !id.name) return;
    var ent = resolveClassic(id);
    if(!ent){ rejected.push(CREW_ROLES[k]); return; }
    crew[k] = { pkgId: ent.pkgId, name: ent.name, novel: ent.novel || "" };
  });
  var has = Object.keys(crew).length > 0;
  s.crew = has ? crew : null;
  var w = save(s);
  return {
    ok: w.ok, durableSaved: w.durableSaved, conflict: !!w.conflict, error: w.error || null,
    crew: crewOf(s),
    stored: has,
    rejected: rejected,
    classics: classicOptions().length
  };
}
function clearCrew(now){ return setCrew({}, now); }

function personaPrompt(p, roleLabel){
  var role = roleLabel || "同修导师";
  if(p.source === "historical")
    return "你以经典导师「" + p.name + "」的教学模拟身份担任" + role + "（" +
      (p.subject || "") + "）。\n" + p.text +
      "\n判分只按课程 rubric，不得改题、改独立性或绕开确定性规则。";
  if(p.source === "classic")
    return "你现在以《" + (p.novel || "未知") + "》中「" + p.name + "」的身份与口吻担任" + role + "。\n人设资料：\n" + p.text;
  return "你是" + role + "「" + p.name + "」：沉稳、善用问题引导，不卖弄，不替学生思考。";
}


/* ---------- 导师台词：脚本兜底，LLM 主讲（setTutor 可接管，允许异步） ---------- */
var tutorProvider = null;
function setTutor(fn){ tutorProvider = (typeof fn === "function") ? fn : null; }

function scriptTutorLine(s){
  var L = lessonOf(s);
  if(s.completedAt || s.phase === "done")
    return L.builtin ? "收工。下次同修，我们先把今天牺牲的两列因素再说明白。" : "收工。下次同修，我们先把这一课的结论再复述一遍。";
  var step = currentStep(s);
  var kp = currentKp(s);
  if(s.phase === "exam" && s.exam) return s.exam.question;
  if(s.phase === "verify" && step.verify) return "那我反问一句：" + step.verify.question;
  return "第 " + (s.kpIndex + 1) + " 课点 · " + kp.title + "。你先自己推，我不替你说答案：" + step.question;
}

/* 返回 Promise<{text, source, fallback?}>：
 * custom（setTutor 注入）> LLM（opts.mode === "llm" 且已配置）> 脚本台词。
 * 任何异常都回退脚本，不把错误抛给页面。 */
function tutorLine(s, now, opts){
  s = s || resume(now);
  opts = opts || {};
  var script = scriptTutorLine(s);
  return Promise.resolve().then(function(){
    if(tutorProvider){
      return Promise.resolve().then(function(){ return tutorProvider(s, lessonOf(s), opts); }).then(function(custom){
        var ct = String(custom == null ? "" : custom).trim();
        return ct ? {text: ct, source: "custom"} : {text: script, source: "script"};
      }).catch(function(){ return {text: script, source: "script", fallback: true}; });
    }
    if(opts.mode !== "llm" || s.completedAt || s.phase === "done") return {text: script, source: "script"};
    var cfg = null;
    try{ cfg = resolvePurposeCfg("studyTeach"); }catch(e){ cfg = null; }
    if(!cfg || !cfg.model) return {text: script, source: "script", reason: "unconfigured"};
    return callLLM(cfg, [{role: "user", content: buildTutorPrompt(s, opts)}],
      {purpose:"studyTeach", scopeId:s.lessonRunId, lessonRunId:s.lessonRunId, tag:"study-tutor"}).then(function(raw){
      var text = cleanTutorText(raw, tutorPersonaFor(lessonOf(s)));
      if(!text) return {text: script, source: "script", fallback: true};
      return {text: text, source: "llm", model: cfg.model};
    }).catch(function(e){
      if(e && e.budgetExhausted) return {text: script, source: "script", reason: "budget", budget: e.budget};
      return {text: script, source: "script", fallback: true};
    });
  });
}

ext.assistantPersonaSnapshot = assistantPersonaSnapshot;
ext.classicForBook = classicForBook;
ext.tutorOptions = tutorOptions;
ext.resolveTutor = resolveTutor;
ext.candidatePersona = candidatePersona;
ext.normalizeTutorRef = normalizeTutorRef;
ext.readTutorOverrides = readTutorOverrides;
ext.writeTutorOverrides = writeTutorOverrides;
ext.tutorOverrideOf = tutorOverrideOf;
ext.courseTutorRef = courseTutorRef;
ext.courseTutorId = courseTutorId;
ext.defaultTutorPersona = defaultTutorPersona;
ext.defaultTutorName = defaultTutorName;
ext.tutorPersonaFor = tutorPersonaFor;
ext.tutorPersona = tutorPersona;
ext.setCourseTutor = setCourseTutor;
ext.classicOptions = classicOptions;
ext.crewIdentityOf = crewIdentityOf;
ext.resolveClassic = resolveClassic;
ext.classicPersona = classicPersona;
ext.crewTutorFor = crewTutorFor;
ext.crewOf = crewOf;
ext.crewMembers = crewMembers;
ext.setCrew = setCrew;
ext.clearCrew = clearCrew;
ext.personaPrompt = personaPrompt;
ext.setTutor = setTutor;
ext.tutorLine = tutorLine;
})(typeof window !== "undefined" ? window : this);
