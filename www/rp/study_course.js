/* 同修引擎拆分（Step 4）：课程库 / 教材导入 / 目标构建 / 原著共读。
 * 实现经 ND_STUDY._internal 桥接 rp/study.js 内部函数与常量；对外仍由
 * rp/study.js 的薄委托导出，导出键集合与加载顺序保持不变。 */
(function(root){
"use strict";
var ND = root && root.ND_STUDY;
if(!ND || !ND._internal || !ND._internal.ext) return;
var I = ND._internal;
var ext = I.ext;
var ACTIVE_KEY = I.ACTIVE_KEY;
var CHUNK_MAX = I.CHUNK_MAX;
var COURSES_KEY = I.COURSES_KEY;
var COURSE_SCHEMA = I.COURSE_SCHEMA;
var COURSE_STORE_MAX = I.COURSE_STORE_MAX;
var GOAL_TYPES = I.GOAL_TYPES;
var HABIT_MILESTONES = I.HABIT_MILESTONES;
var IMPORT_MAX_CHARS = I.IMPORT_MAX_CHARS;
var KEY_PREFIX = I.KEY_PREFIX;
var MAX_COURSES = I.MAX_COURSES;
var SHADOW_PREFIX = I.SHADOW_PREFIX;
var backupCorrupt = I.backupCorrupt;
var clone = I.clone;
var dirty = I.dirty;
var dropActivityLesson = I.dropActivityLesson;
var memory = I.memory;
var migrateShadow = I.migrateShadow;
var migrationCommitted = I.migrationCommitted;
var migrationKnown = I.migrationKnown; /* 与课次迁移共享同一张已确认表 */
var normalizeTutorRef = I.normalizeTutorRef;
var rawDelKey = I.rawDelKey;
var rawGetKey = I.rawGetKey;
var rawSetKey = I.rawSetKey;
var readSession = I.readSession;
var resolveTutor = I.resolveTutor;
var revisionOf = I.revisionOf;
var setLastMaintenance = I.setLastMaintenance;
var sourceCache = I.sourceCache;
var storageStatus = I.storageStatus;
var utf8Len = I.utf8Len;
var writeKey = I.writeKey;

/* ---------- 课程数据（脚本，不含判定逻辑） ---------- */
var LESSON = {
  id: "doe-interaction",
  title: "DOE 交互作用",
  builtin: true,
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
          question: "再看 B 高：A 从低到高是 8→9，变化 +1。−4 和 +1 方向不同——用一句话说明 A 的效果与哪个因素有关。",
          expect: { type: "keywords", all: ["b"], relation: "b", negatives: ["无关", "不依赖", "不取决于", "并不是随", "并非随"] },
          hints: [
            "两次 A 的效果：−4 与 +1。",
            "同样升一档 A，结果一个往下、一个往上。说明它跟谁的取值有关？",
            "跟 B 的取值有关——这就是交互的苗头。"
          ],
          explain: "A 的效果随 B 变，叫 A×B 交互。主效应是平均来看 A 的影响；交互是「看 B 的脸色」的那部分。",
          verify: {
            question: "用一句话说：什么叫交互？",
            expect: { type: "keywords", any: ["依赖", "取决于", "随", "不一样", "条件"], negatives: ["不依赖", "不取决于", "并不是随", "并非随", "没有交互", "无关"] }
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
/* Step 5 C1：内置课数据迁入本文件；经桥回填供 study.js 门面与其余模块取用
 * （study.js 的 studyInternal/studyApi.LESSON 为惰性 getter，读本桥字段）。 */
ext.LESSON = LESSON;

/* ---------- 教材导入：按 Markdown 标题 / 空行分段，超长再分块 ---------- */
function normalizeMaterial(text){
  return String(text == null ? "" : text).replace(/\r\n?/g, "\n");
}
function headingTitle(line){
  var m = String(line || "").match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
  return m ? m[2].replace(/\s+/g, " ").trim() : "";
}
/* 返回 {sections:[{id,title,text}], charCount}；sections 拼回去即为原文（空行边界统一为 \n\n）。 */
function parseMaterial(text, title){
  var t = normalizeMaterial(text).trim();
  var out = [];
  if(!t) return { sections: [], charCount: 0 };
  var blocks = t.split(/\n{2,}/).map(function(b){ return b.replace(/^\n+|\n+$/g, ""); }).filter(Boolean);
  var groups = [];
  var cur = { title: String(title || "教材"), blocks: [] };
  blocks.forEach(function(block){
    var h = headingTitle(block.split("\n")[0]);
    if(h && (cur.blocks.length || cur.title !== String(title || "教材"))){
      if(cur.blocks.length) groups.push(cur);
      cur = { title: h, blocks: [block] };
    } else if(h){
      cur.title = h;
      cur.blocks.push(block);
    } else {
      cur.blocks.push(block);
    }
  });
  if(cur.blocks.length) groups.push(cur);

  groups.forEach(function(g){
    /* 所有块（含超长块切出的片段）先按原文顺序收进 pieces，再统一编号落 out。
     * 旧实现把长块直接写 out、短块攒在 chunks 最后写，同组「短块+长块」会乱序。 */
    var pieces = [], chunk = "";
    function flush(){ if(chunk.trim()){ pieces.push(chunk.trim()); chunk = ""; } }
    g.blocks.forEach(function(block){
      var candidate = chunk ? (chunk + "\n\n" + block) : block;
      if(chunk && candidate.length > CHUNK_MAX){ flush(); candidate = block; }
      chunk = candidate;
      while(chunk.length > CHUNK_MAX){
        var cut = chunk.lastIndexOf("\n", CHUNK_MAX);
        if(cut < Math.floor(CHUNK_MAX * 0.5)) cut = CHUNK_MAX;
        pieces.push(chunk.slice(0, cut).trim());
        chunk = chunk.slice(cut).replace(/^\n+/, "");
      }
    });
    flush();
    pieces.forEach(function(body, i){
      if(!body) return;
      out.push({ title: g.title + (pieces.length > 1 ? "（" + (i + 1) + "/" + pieces.length + "）" : ""), text: body });
    });
  });
  out.forEach(function(sec, i){ sec.id = "sec" + (i + 1); });
  return { sections: out, charCount: t.length };
}

/* ---------- 课程库 nd_study_courses ---------- */
function normalizeCourse(c){
  if(!c || typeof c !== "object" || !c.id) return null;
  c.version = 1;
  c.schemaVersion = COURSE_SCHEMA;
  c.kpVersion = Math.max(0, parseInt(c.kpVersion, 10) || 0);
  c.id = String(c.id);
  c.title = String(c.title || "未命名教材").slice(0, 120);
  c.builtin = false;
  c.tutor = String(c.tutor || "吴用");
  c.intro = String(c.intro || "这是你导入的教材，先抽知识点，再跟着问题一步步推。");
  c.outro = String(c.outro || "这一课的知识点都走完了。把结论收进课后卡，过几天回来复习。");
  c.sections = Array.isArray(c.sections) ? c.sections.filter(function(s){ return s && typeof s.text === "string"; }) : [];
  c.kps = Array.isArray(c.kps) ? c.kps.filter(function(k){ return k && k.id && k.title && Array.isArray(k.steps); }) : [];
  c.status = c.kps.length ? "ready" : "raw";
  c.summary = String(c.summary || (c.status === "raw" ? "待抽取知识点。" : ""));
  /* v10：目标类型只存枚举，旧课/教材课一律按 study 处理，不改变既有口径。 */
  c.goalType = GOAL_TYPES[c.goalType] ? c.goalType : "study";
  c.goalMeta = (c.goalMeta && typeof c.goalMeta === "object" && !Array.isArray(c.goalMeta))
    ? {
      goal: String(c.goalMeta.goal || "").slice(0, 400),
      milestones: Array.isArray(c.goalMeta.milestones)
        ? c.goalMeta.milestones.map(function(n){ return Math.max(1, parseInt(n, 10) || 0); }).filter(Boolean).slice(0, 6)
        : []
    }
    : null;
  /* v18：讲师身份统一；classic_tutor/1 的 kind/cardId/subject 先预留，旧数据按 novel 推断。 */
  c.tutorRef = (c.tutorRef && typeof c.tutorRef === "object" && c.tutorRef.name)
    ? {
      pkgId: String(c.tutorRef.pkgId || ""),
      name: String(c.tutorRef.name).slice(0, 40),
      novel: String(c.tutorRef.novel || ""),
      kind: c.tutorRef.kind === "historical" ? "historical" : (c.tutorRef.novel ? "novel" : String(c.tutorRef.kind || "novel")),
      cardId: String(c.tutorRef.cardId || ""),
      subject: String(c.tutorRef.subject || ""),
      sourceLabel: String(c.tutorRef.sourceLabel || "")
    }
    : null;
  return c;
}
var coursesBaseline = null;
function readCoursesState(){
  var raw = null;
  try{ raw = rawGetKey(COURSES_KEY); }catch(e){ return { list: [], status: "unavailable" }; }
  if(!raw){ coursesBaseline = ""; return { list: [], status: "empty" }; }
  var arr = null;
  try{ arr = JSON.parse(raw); }catch(e){ arr = null; }
  if(!Array.isArray(arr)){
    var backupKey = backupCorrupt(COURSES_KEY, raw, "courses-json");
    coursesBaseline = revisionOf(raw);
    return { list: [], status: "corrupt", backupKey: backupKey };
  }
  var list = arr.map(normalizeCourse).filter(Boolean);
  var migId = "courses-normalize-v2";
  if(!migrationKnown[migId] && !migrationCommitted(migId)){
    var json = JSON.stringify(list);
    if(json !== raw || rawGetKey(SHADOW_PREFIX + migId) != null){
      var mr = migrateShadow(migId, raw, COURSES_KEY, function(){ return json; }, function(back){
        try{
          var a = JSON.parse(back);
          if(!Array.isArray(a) || a.length !== list.length) return false;
          for(var i = 0; i < list.length; i++) if(!a[i] || a[i].id !== list[i].id) return false;
          return true;
        }catch(e2){ return false; }
      });
      if(mr.ok) migrationKnown[migId] = 1;
    }else{
      /* 已是目标结构：只记内存，不为了“已迁移”写盘（档案/书架读查询保持只读）。 */
      migrationKnown[migId] = 1;
    }
  }
  coursesBaseline = revisionOf(rawGetKey(COURSES_KEY) || "");
  return { list: list, status: "ok" };
}
function readCourses(){ return readCoursesState().list; }
function writeCourses(list, opts){
  opts = opts || {};
  var json = JSON.stringify(list);
  var bytes = utf8Len(json);
  var mode = storageStatus().mode;
  if(bytes > COURSE_STORE_MAX)
    return { ok: false, durableSaved: false, storageMode: mode, revision: revisionOf(json), error: "课程库超出存储上限（约 1 MB），请缩短教材或删除旧课程。" };
  var prevRaw;
  try{
    prevRaw = rawGetKey(COURSES_KEY);
    if(prevRaw != null && !Array.isArray(JSON.parse(prevRaw))) throw Error("courses shape");
  }catch(e){ return { ok: false, durableSaved: false, error: "课程库损坏或读取失败，请先导出恢复，未写入。" }; }
  var cur = revisionOf(prevRaw || "");
  /* 跨标签：读后写前发现盘上 revision 已变，拒绝旧快照覆盖。 */
  if(!opts.force && coursesBaseline != null && !dirty[COURSES_KEY] && prevRaw != null && cur !== coursesBaseline){
    return {
      ok: false, durableSaved: false, storageMode: mode, revision: cur, conflict: true,
      error: "课程库已被其他窗口修改，请刷新后重试（本次修改未写入）。"
    };
  }
  var w = writeKey(COURSES_KEY, json);
  if(!w.ok){
    /* 写盘失败时回滚内存副本，别让界面误以为已经保存。 */
    if(prevRaw == null) delete memory[COURSES_KEY]; else memory[COURSES_KEY] = prevRaw;
    delete dirty[COURSES_KEY];
    return { ok: false, durableSaved: false, storageMode: w.storageMode, revision: revisionOf(prevRaw || ""), error: "保存失败：" + (w.error || "本机存储空间不足或被禁用") + "，教材没有被写入。" };
  }
  coursesBaseline = w.revision;
  return { ok: true, bytes: bytes, durableSaved: w.durableSaved, storageMode: w.storageMode, revision: w.revision, error: null };
}
function courseById(id){
  var list = readCourses();
  for(var i = 0; i < list.length; i++) if(list[i].id === id) return list[i];
  return null;
}
function importedLessons(){ return readCourses(); }
function lessonList(){ return [LESSON].concat(importedLessons()); }
function lessonById(id){
  if(id === LESSON.id) return LESSON;
  return courseById(id);
}
function readActiveId(){
  var id = null;
  try{ id = rawGetKey(ACTIVE_KEY); }catch(e){ id = null; }
  return (id && lessonById(id)) ? id : LESSON.id;
}
function currentLesson(){ return lessonById(readActiveId()) || LESSON; }
function setLesson(id){
  if(!lessonById(id)) return false;
  rawSetKey(ACTIVE_KEY, id);
  return true;
}
function newCourseId(now){
  return "import-" + now.toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}
/* 只存教材，不生成假课：kps 留空，等 LLM 抽取 + 用户确认。 */
function importCourse(data){
  data = data || {};
  var title = String(data.title == null ? "" : data.title).trim();
  var text = normalizeMaterial(data.text);
  if(!title) return { ok: false, error: "请填写教材标题。" };
  if(!text.trim()) return { ok: false, error: "请粘贴教材文本或选择 .md/.txt 文件。" };
  if(text.length > IMPORT_MAX_CHARS)
    return { ok: false, error: "教材过长：" + text.length + " 字，单次导入上限 " + IMPORT_MAX_CHARS + " 字。请拆分后再导入。" };
  var list = readCourses();
  if(list.length >= MAX_COURSES) return { ok: false, error: "课程数量已达上限 " + MAX_COURSES + "，请先删除旧课程。" };
  var parsed = parseMaterial(text, title);
  if(!parsed.sections.length) return { ok: false, error: "没有读到可导入的正文。" };
  var now = Date.now();
  var tutorRef = null;
  if(data.tutor){
    var ent = resolveTutor(data.tutor);
    if(ent) tutorRef = normalizeTutorRef(ent);
  }
  var course = normalizeCourse({
    version: 1,
    id: newCourseId(now),
    title: title.slice(0, 120),
    createdAt: now,
    updatedAt: now,
    sourceType: data.sourceType === "file" ? "file" : "paste",
    fileName: String(data.fileName || "").slice(0, 160),
    charCount: parsed.charCount,
    chunkMax: CHUNK_MAX,
    sections: parsed.sections,
    kps: [],
    status: "raw",
    tutorRef: tutorRef,
    tutor: tutorRef ? tutorRef.name : "吴用"
  });
  list.push(course);
  var w = writeCourses(list);
  if(!w.ok) return { ok: false, durableSaved: false, error: w.error };
  return { ok: true, course: clone(course), durableSaved: w.durableSaved, revision: w.revision };
}
function deleteCourse(id){
  if(id === LESSON.id) return { ok: false, error: "内置课程不能删除。" };
  var list = readCourses();
  var next = list.filter(function(c){ return c.id !== id; });
  if(next.length === list.length) return { ok: false, error: "课程不存在。" };
  var wasActive = rawGetKey(ACTIVE_KEY) === id;
  var w = writeCourses(next);
  if(!w.ok) return { ok: false, durableSaved: false, error: w.error };
  /* v18：进度删除失败不假报成功；残留键作为可恢复孤儿保留，不暗中清掉。 */
  var del = rawDelKey(KEY_PREFIX + id);
  delete sourceCache[id];
  try{ dropActivityLesson(id); }catch(e){ /* 活动清理失败不阻塞删课 */ }
  if(wasActive) rawSetKey(ACTIVE_KEY, LESSON.id);
  if(!del.ok){
    setLastMaintenance({ action: "delete-course", lessonId: id, deleted: false, error: del.error, at: Date.now() });
    return {
      ok: false, partial: true, durableSaved: false, error: "课程已从列表移除，但进度删除失败（" + (del.error || "本机存储拒绝删除") + "）；残留进度可在恢复列表导出。"
    };
  }
  setLastMaintenance({ action: "delete-course", lessonId: id, deleted: true, durableSaved: del.durableSaved, at: Date.now() });
  return { ok: true, durableSaved: !!(w.durableSaved && del.durableSaved) };
}

/* ---------- v10：目标模板（创作陪练 / 备课同修 / 习惯养成） ----------
 * 创建目标 = 在课程库里建一门目标课；知识点/步骤与教材课同构，
 * 因此课程列表、聚合卡、复习、日记、周报全部沿用现有口径。 */
function outputRule(minChars){
  return { type: "output", minChars: Math.max(1, parseInt(minChars, 10) || 1) };
}
function goalStep(id, ask, explain, verifyQuestion){
  return {
    id: id,
    visual: "map",
    focus: "",
    question: String(ask || "").slice(0, 500),
    expect: outputRule(2),
    hints: [
      "先写最短的一版：一句话也算产出。",
      "如果卡住，把「已经确定的部分」和「还没想好的部分」分开写。",
      "写完后自己读一遍，补一个具体细节再交。"
    ],
    explain: String(explain || "").slice(0, 1200),
    verify: {
      question: String(verifyQuestion || "用一句话复述这一步交付了什么。").slice(0, 300),
      expect: outputRule(1)
    }
  };
}
function creativeKps(title, goal){
  var items = [
    { title: "立意与素材", ask: "第一步：用两三句话写下《" + title + "》要写什么、给谁看；再列两样能用的素材或细节。", explain: "先把「写什么」和「给谁看」钉住，素材才有取舍。素材不必多，两样具体的就够开笔。" },
    { title: "结构提纲", ask: "给《" + title + "》列一个开头—发展—收束的提纲，每一段只写一句话。", explain: "提纲是承诺：读者知道每段要发生什么。开头给钩子，发展给变化，收束给回响。" },
    { title: "初稿", ask: "按提纲写初稿；可以只交最关键的一段，但要写成完整的一段。", explain: "初稿先求写完，不求完美。把提纲里的承诺落成具体场景、动作或一句话。" },
    { title: "修改打磨", ask: "挑出初稿里最弱的一处，改一版，并说明为什么这样改。", explain: "修改不是重写：先指出弱在哪（空、绕、假），再只改那一处，看看是否更准。" },
    { title: "交付定稿", ask: "交出定稿，并用一句话说明它现在最打动人的地方。", explain: "定稿要能一句话说清它好在哪。说不清，就再回到那一处改。" }
  ];
  return items.map(function(it, i){
    var id = "creative" + (i + 1);
    return {
      id: id,
      title: it.title,
      conclusion: it.explain,
      question: it.ask,
      hints: ["先写最短的一版。", "把已经确定的部分先落到纸上。", "补一个具体细节再交。"],
      state: "new",
      deliverable: true,
      steps: [goalStep(id + "s1", it.ask, it.explain)]
    };
  });
}
function prepKps(title){
  var items = [
    { key: "目标", ask: "写下《" + title + "》这节课的教学目标：学生上完能做什么？用「能……」「会……」写两到三条。" , explain: "教学目标写学生可观察的变化，不写教师活动。" },
    { key: "重难点", ask: "列出《" + title + "》的重难点：最难理解的一点是什么？学生最可能卡在哪？", explain: "重点是最该学会的，难点是最容易卡住的；两者可以不是同一个。" },
    { key: "活动", ask: "设计一个课堂活动：学生做什么、分几步、你怎么知道他们做成了？", explain: "活动要有可观察的产出（说、写、做），否则无法判断是否达成目标。" },
    { key: "作业", ask: "设计课后作业：一道必做、一道选做，并说明各自检验哪个目标。", explain: "作业是目标的回声：必做保底，选做给有余力的学生。" }
  ];
  return items.map(function(it, i){
    var id = "prep" + (i + 1);
    return {
      id: id,
      title: it.key,
      conclusion: it.explain,
      question: it.ask,
      hints: ["先写一句最直接的答案。", "对照教学目标，删掉与它无关的内容。", "补一个可观察的细节。"],
      state: "new",
      planSection: it.key,
      steps: [goalStep(id + "s1", it.ask, it.explain, "用一句话复述你写下的「" + it.key + "」。")]
    };
  });
}
function habitKps(title){
  var milestones = HABIT_MILESTONES.slice();
  return milestones.map(function(days, i){
    var id = "habit" + (i + 1);
    return {
      id: id,
      title: "连续 " + days + " 天",
      conclusion: "连续 " + days + " 天完成「" + title + "」。断签不惩罚，只记录；连续天数从下一次打卡重新累计。",
      question: "今天完成「" + title + "」了吗？写一句今天的记录或感受。",
      hints: ["先做最小的一步。", "断签只记录，不扣分；明天继续就好。", "写一句今天真实发生的事。"],
      state: "new",
      days: days,
      milestone: true,
      steps: [goalStep(id + "s1", "今天完成「" + title + "」了吗？写一句今天的记录或感受。", "习惯靠连续的可见记录长出来；断签只记录，不惩罚。", "用一句话说出今天做到了什么。")]
    };
  });
}
function goalKps(type, title, goal){
  if(type === "creative") return creativeKps(title, goal);
  if(type === "prep") return prepKps(title);
  return habitKps(title);
}
function goalSummary(type, title, goal){
  if(type === "creative")
    return "创作陪练 · 《" + title + "》：按立意→提纲→初稿→打磨→定稿五步交付，每一步的产出都记进证据账本，完成后由考官点评。";
  if(type === "prep")
    return "备课同修 · 《" + title + "》：目标 / 重难点 / 活动 / 作业逐项过，完成后生成可复制的教案文本。";
  return "习惯养成 · 「" + title + "」：每日打卡，记录连续天数与断签；里程碑 " + HABIT_MILESTONES.join(" / ") + " 天各写一篇日记。"
    + (goal ? " 目标：" + goal : "");
}
function createGoal(input, now){
  input = input || {};
  now = now || Date.now();
  var type = String(input.type || "");
  if(!GOAL_TYPES[type]) return { ok: false, error: "请选择目标类型：创作陪练 / 备课同修 / 习惯养成。" };
  var title = String(input.title == null ? "" : input.title).trim();
  var goal = String(input.goal == null ? "" : input.goal).trim();
  if(!title && goal) title = goal.split("\n")[0];
  title = title.slice(0, 60);
  if(!title) return { ok: false, error: type === "prep" ? "请填写课题。" : (type === "habit" ? "请填写习惯名称。" : "请填写创作目标。") };
  var list = readCourses();
  if(list.length >= MAX_COURSES) return { ok: false, error: "课程数量已达上限 " + MAX_COURSES + "，请先删除旧课程。" };
  var tutorRef = null;
  if(input.tutor){
    var ent = resolveTutor(input.tutor);
    if(ent) tutorRef = normalizeTutorRef(ent);
  }
  var kps = goalKps(type, title, goal);
  var nowBuild = now;
  var course = normalizeCourse({
    version: 1,
    id: "goal-" + type + "-" + nowBuild.toString(36) + "-" + Math.random().toString(36).slice(2, 7),
    title: title,
    createdAt: nowBuild,
    updatedAt: nowBuild,
    sourceType: "goal",
    goalType: type,
    goalMeta: { goal: goal.slice(0, 400), milestones: type === "habit" ? HABIT_MILESTONES.slice() : [] },
    tutorRef: tutorRef,
    tutor: tutorRef ? tutorRef.name : "吴用",
    sections: [],
    kps: kps,
    status: "ready",
    charCount: goal.length,
    intro: type === "creative"
      ? "创作陪练：你先写，我一次只追问一步；每步产出都会进证据账本。"
      : (type === "prep" ? "备课同修：按目标、重难点、活动、作业逐项过，最后拼成一份教案。" : "习惯养成：每天打一次卡；断签只记录，不惩罚。"),
    outro: type === "habit" ? "里程碑都达成了。以后每天继续打卡，连续天数会接着记。" : "目标走完了。产出都在证据账本里，可以随时回看。",
    summary: goalSummary(type, title, goal)
  });
  list.push(course);
  var w = writeCourses(list);
  if(!w.ok) return { ok: false, error: w.error };
  return { ok: true, course: clone(course) };
}

/* 备课：把四个栏目的作答按顺序拼成可复制的纯文本教案。 */
function prepPlanText(lessonId, now){
  var L = lessonById(String(lessonId || ""));
  if(!L) return { ok: false, error: "课程不存在。" };
  if(L.goalType !== "prep") return { ok: false, error: "这不是备课目标。" };
  var s = readSession(L.id);
  var byKp = {};
  if(s){
    (s.evidence || []).forEach(function(e){
      if(!e || !e.kpId) return;
      var a = String(e.answer == null ? "" : e.answer).trim();
      if(a) byKp[e.kpId] = a;
    });
  }
  var nums = ["一", "二", "三", "四", "五", "六"];
  var sectionNames = { "目标": "教学目标", "重难点": "教学重难点", "活动": "课堂活动", "作业": "作业设计" };
  var lines = ["《" + L.title + "》备课教案", ""];
  var items = [];
  (L.kps || []).forEach(function(kp, i){
    var a = byKp[kp.id] || "";
    items.push({ id: kp.id, title: kp.title, answer: a });
    lines.push((nums[i] || String(i + 1)) + "、" + (sectionNames[kp.title] || kp.title), a || "（未填写）", "");
  });
  return {
    ok: true,
    lessonId: L.id,
    title: L.title,
    complete: !!(s && s.completedAt),
    items: items,
    text: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n"
  };
}

/* v5：原著共读。章节原文只用现有 RP_ORIG 读取路径，解析结果只放本会话内存，
 * 不把整章原文另存进课程库；课程只留来源元数据与逐字引文。 */
var originalLoader = null;
function setOriginalLoader(fn){ originalLoader = (typeof fn === "function") ? fn : null; }
function loadOriginalBook(bookId){
  return Promise.resolve().then(function(){
    if(originalLoader) return originalLoader(String(bookId || ""));
    if(typeof RP_ORIG !== "undefined" && RP_ORIG && typeof RP_ORIG.ensure === "function")
      return RP_ORIG.ensure(String(bookId || ""));
    throw new Error("原著读取未就绪");
  });
}
function chapterTitleOf(ch, index){
  var t = ch && typeof ch.t === "string" ? ch.t.trim() : "";
  return t || ("第" + ((parseInt(index, 10) || 0) + 1) + "章");
}
function originLabel(origin){
  if(!origin) return "";
  var book = String(origin.bookTitle || "").trim();
  var ch = String(origin.chapterTitle || "").trim();
  var idx = parseInt(origin.chapterIndex, 10) || 0;
  if(!ch) ch = "第" + (idx + 1) + "章";
  else if(!/^第/.test(ch)) ch = "第" + (idx + 1) + "章 · " + ch;
  return (book ? "《" + book + "》" : "") + ch;
}
function bookTutorName(bookTitle){
  try{
    if(typeof ND_CLASSICS !== "undefined" && ND_CLASSICS){
      if(typeof ND_CLASSICS.list === "function"){
        var list = ND_CLASSICS.list() || [];
        for(var i = 0; i < list.length; i++){
          var e = list[i];
          if(e && e.name && e.novel && e.novel === bookTitle) return String(e.name).slice(0, 40);
        }
      }
      if(typeof ND_CLASSICS.persona === "function"){
        var p = ND_CLASSICS.persona();
        if(p && p.name) return String(p.name).slice(0, 40);
      }
    }
  }catch(e){ /* 收藏层异常按默认导师处理 */ }
  return "吴用";
}
function parseChapterText(text, title){
  var t = String(text == null ? "" : text).trim();
  if(!t) return null;
  var parsed = parseMaterial(t, title);
  if(!parsed.sections.length) return null;
  return {
    sections: parsed.sections,
    full: parsed.sections.map(function(s){ return s.text; }).join("\n\n"),
    charCount: parsed.charCount
  };
}
function sourceSections(course){
  if(!course || !course.origin) return Promise.resolve(null);
  if(sourceCache[course.id]) return Promise.resolve(sourceCache[course.id]);
  var o = course.origin;
  return loadOriginalBook(o.bookId).then(function(data){
    var idx = parseInt(o.chapterIndex, 10) || 0;
    var ch = data && data.chapters && data.chapters[idx];
    if(!ch) throw new Error("章节不存在");
    var parsed = parseChapterText(ch.x, chapterTitleOf(ch, idx));
    if(!parsed) throw new Error("这一章没有正文");
    parsed.chapterTitle = chapterTitleOf(ch, idx);
    sourceCache[course.id] = parsed;
    return parsed;
  });
}
/* 书架/共读页：列出某本书的章节（只读元数据，不落盘）。 */
function originalChapters(bookId){
  var id = String(bookId || "").trim();
  if(!id) return Promise.resolve({ ok: false, error: "缺少书目。" });
  return loadOriginalBook(id).then(function(data){
    if(!data || !Array.isArray(data.chapters) || !data.chapters.length)
      return { ok: false, error: "这本书没有可读的原著。" };
    return {
      ok: true,
      bookId: id,
      bookTitle: String(data.title || "").slice(0, 120),
      chapters: data.chapters.map(function(ch, i){
        return { index: i, title: chapterTitleOf(ch, i), chars: String((ch && ch.x) || "").length };
      })
    };
  }).catch(function(e){
    return { ok: false, error: "原著读取失败：" + (e && e.message || String(e)) };
  });
}
/* 选章后先建一个只有来源元数据的课程壳（sections 为空），再走 v3 抽取链路。
 * 章节超过 v3 单块上限时用同一 parseMaterial 分块，并把块数写进来源信息。 */
function beginOriginalChapter(bookId, chapterIndex, opts){
  opts = opts || {};
  var id = String(bookId || "").trim();
  var idx = parseInt(chapterIndex, 10);
  if(!id || !(idx >= 0)) return Promise.resolve({ ok: false, error: "没有选择章节。" });
  return loadOriginalBook(id).then(function(data){
    if(!data || !Array.isArray(data.chapters) || !data.chapters.length)
      return { ok: false, error: "这本书没有可读的原著。" };
    var ch = data.chapters[idx];
    if(!ch) return { ok: false, error: "这一章不存在，可能原文已更新。" };
    var text = String(ch.x || "").trim();
    if(!text) return { ok: false, error: "这一章没有正文。" };
    var bookTitle = String(data.title || opts.bookTitle || "").slice(0, 120);
    var chapterTitle = chapterTitleOf(ch, idx).slice(0, 120);
    var parsed = parseChapterText(text, chapterTitle);
    if(!parsed) return { ok: false, error: "这一章没有可用的正文段落。" };
    var list = readCourses();
    if(list.length >= MAX_COURSES) return { ok: false, error: "课程数量已达上限 " + MAX_COURSES + "，请先删除旧课程。" };
    var now = Date.now();
    var origin = {
      bookId: id,
      bookTitle: bookTitle,
      chapterIndex: idx,
      chapterTitle: chapterTitle,
      charCount: text.length,
      chunks: parsed.sections.length,
      chunkMax: CHUNK_MAX
    };
    var course = normalizeCourse({
      version: 1,
      id: newCourseId(now),
      title: originLabel(origin).slice(0, 120),
      createdAt: now,
      updatedAt: now,
      sourceType: "original",
      origin: origin,
      tutor: bookTutorName(bookTitle),
      charCount: text.length,
      chunkMax: CHUNK_MAX,
      sections: [],
      kps: [],
      status: "raw",
      intro: "这一课从《" + (bookTitle || "原著") + "》" + chapterTitle + " 出发，先由原文引文立住结论，再一步步推。",
      outro: "这一章的知识点都走完了。把结论收进课后卡，过几天回来复习，也可以点上面回原著再读一遍。"
    });
    sourceCache[course.id] = parsed;
    sourceCache[course.id].chapterTitle = chapterTitle;
    list.push(course);
    var w = writeCourses(list);
    if(!w.ok){ delete sourceCache[course.id]; return { ok: false, error: w.error }; }
    return {
      ok: true,
      course: clone(course),
      chapter: {
        index: idx,
        title: chapterTitle,
        chars: text.length,
        chunks: parsed.sections.length,
        chunked: parsed.sections.length > 1
      }
    };
  }).catch(function(e){
    return { ok: false, error: "原著读取失败：" + (e && e.message || String(e)) };
  });
}

ext.normalizeMaterial = normalizeMaterial;
ext.headingTitle = headingTitle;
ext.parseMaterial = parseMaterial;
ext.normalizeCourse = normalizeCourse;
ext.readCoursesState = readCoursesState;
ext.readCourses = readCourses;
ext.writeCourses = writeCourses;
ext.courseById = courseById;
ext.importedLessons = importedLessons;
ext.lessonList = lessonList;
ext.lessonById = lessonById;
ext.readActiveId = readActiveId;
ext.currentLesson = currentLesson;
ext.setLesson = setLesson;
ext.newCourseId = newCourseId;
ext.importCourse = importCourse;
ext.deleteCourse = deleteCourse;
ext.outputRule = outputRule;
ext.goalStep = goalStep;
ext.creativeKps = creativeKps;
ext.prepKps = prepKps;
ext.habitKps = habitKps;
ext.goalKps = goalKps;
ext.goalSummary = goalSummary;
ext.createGoal = createGoal;
ext.prepPlanText = prepPlanText;
ext.setOriginalLoader = setOriginalLoader;
ext.loadOriginalBook = loadOriginalBook;
ext.chapterTitleOf = chapterTitleOf;
ext.originLabel = originLabel;
ext.bookTutorName = bookTutorName;
ext.parseChapterText = parseChapterText;
ext.sourceSections = sourceSections;
ext.originalChapters = originalChapters;
ext.beginOriginalChapter = beginOriginalChapter;
})(typeof window !== "undefined" ? window : this);
