/* 浮生 · 本地口味偏好信号（MVP，2026-12-14）
 *
 * 纯本地：只读写 localStorage 的 nd_pref_sig_v1，不发任何网络请求；
 * 不写角色记忆 / 聊天历史 / 存档，不参与任何生成提示词；
 * 唯一用途：给「开场选项」「代笔三候选」做排序（只排序，不替选）。
 *
 * 数据模型：
 *   events  —— 最近的行为信号（开场/常聊角色/剧情分支/同修课题/跳过），只留最近 240 条；
 *   nodes   —— 粗粒度口味标签的直接权重；
 *   edges   —— 同一条信号里同时出现的两个标签之间的共现边。
 * 节点和边都带时间戳，读取时按 14 天半衰期指数衰减：
 * 最近常做的事权重大，旧兴趣自然淡出。口味 = 节点自身权重 + 共现边的加权和。
 *
 * 兼容 Node 测试：localStorage 缺失时退化为内存存储；不引用 window/document。
 */
var RP_PREFSIG = (function(){
"use strict";

var KEY = "nd_pref_sig_v1";
var VERSION = 1;
var HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000; /* 14 天半衰期 */
var MAX_EVENTS = 240;
var MAX_TAGS_PER_EVENT = 4;
var CHAR_DEDUPE_MS = 30 * 60 * 1000;         /* 同一角色 30 分钟内重复进聊只记一次 */
var STUDY_DEDUPE_MS = 6 * 60 * 60 * 1000;    /* 同一课程 6 小时内重复渲染只记一次 */
var READY_MIN = 1.2;                         /* 证据门槛：样本不足时保持原顺序 */
var PRUNE_AGE_MS = 90 * 24 * 60 * 60 * 1000; /* 90 天没碰的节点/边清掉 */
var PRUNE_MIN = 0.02;

/* 类型权重：显式选择 > 进聊/课程 > 跳过（负） */
var TYPE_W = { opening: 1.0, char: 0.8, option: 1.2, study: 1.0, skip: -0.7 };

/* 书目 → 粗粒度题材标签（按 runId / 书名兜底；不依赖任何网络或外部配置） */
var BOOK_TAGS = {
  honglou_full: ["古典", "家族", "情感"],
  shuihu_full: ["江湖", "权谋", "热血"],
  qinganlu: ["古风", "情感", "权谋"],
  jiumeng: ["悬疑", "怪诞", "冒险"],
  mingri_chongzhi: ["现代", "家庭", "悬疑"],
  suzui_after: ["现代", "家庭", "情感"]
};
var BOOK_NAME_TAGS = [
  { re: /红楼/, tags: ["古典", "家族", "情感"] },
  { re: /水浒/, tags: ["江湖", "权谋", "热血"] },
  { re: /清安/, tags: ["古风", "情感", "权谋"] },
  { re: /旧梦|怪诞/, tags: ["悬疑", "怪诞", "冒险"] },
  { re: /宿醉/, tags: ["现代", "家庭", "情感"] },
  { re: /重置|明天/, tags: ["现代", "家庭", "悬疑"] }
];

/* 关键词 → 粗粒度口味。只收能区分题材/互动风格的词，避免「的/了/我」这类噪声。 */
var LEX = [
  { tag: "情感", words: ["情", "爱", "恋", "相思", "温柔", "喜欢", "告白", "陪伴", "陪", "安慰", "关心", "照顾", "守护", "婚", "想念", "牵挂", "吃醋", "心动", "泪", "哭", "心疼", "依偎", "拥抱", "亲昵", "亲近"] },
  { tag: "权谋", words: ["权", "谋", "朝堂", "官场", "朝", "官", "政", "争", "算计", "势力", "家族", "嫡", "庶", "府", "宫", "侯", "夺", "位", "站队", "布局"] },
  { tag: "江湖", words: ["江湖", "侠", "剑", "刀", "武林", "门派", "义气", "兄弟", "山寨", "镖", "恩怨"] },
  { tag: "悬疑", words: ["谜", "案", "查", "线索", "真相", "秘密", "疑", "怪", "诡", "恐怖", "调查", "失踪", "异常"] },
  { tag: "成长", words: ["学习", "练习", "复习", "课题", "知识", "推导", "突破", "成长", "目标", "坚持", "进步", "掌握"] },
  { tag: "日常", words: ["吃", "茶", "闲", "逛", "日常", "家常", "睡", "做饭", "散步", "聊天", "喝茶", "院子", "坐"] },
  { tag: "仙侠", words: ["仙", "妖", "灵", "法术", "修炼", "灵气", "飞升", "渡劫", "元婴", "宗门"] },
  { tag: "古典", words: ["诗", "礼", "琴", "棋", "书画", "庭院", "廊", "丫鬟", "公子", "小姐", "诗社", "灯下", "葬花"] },
  { tag: "冒险", words: ["出发", "冒险", "探索", "旅", "逃", "追", "闯", "潜入", "寻找", "跟踪", "翻墙"] },
  { tag: "热血", words: ["战斗", "出手", "拔剑", "冲", "拼", "怒", "反抗", "决斗", "厮杀"] },
  { tag: "黑暗", words: ["死", "血", "痛", "悲", "虐", "恨", "绝望", "葬", "尸", "杀"] },
  { tag: "幽默", words: ["笑", "玩笑", "逗", "趣", "滑稽", "吐槽", "打趣"] }
];
var GOAL_TAGS = { prep: ["学习", "课业"], creative: ["创作"], habit: ["自律"] };
var TYPE_LABEL = { opening: "开场选择", char: "常聊角色", option: "剧情分支", study: "同修课题", skip: "跳过" };

/* localStorage 不可用时（Node / 隐私模式）退化为进程内存，保证不抛错 */
var MEM = null;
function ls(){
  try{ if(typeof localStorage !== "undefined" && localStorage) return localStorage; }catch(e){}
  if(!MEM) MEM = { getItem: function(){ return null; }, setItem: function(){}, removeItem: function(){} };
  return MEM;
}

function nowOf(now){ var n = Number(now); return isFinite(n) && n > 0 ? n : Date.now(); }
function decay(now, t){
  var dt = now - (Number(t) || 0);
  if(!(dt > 0)) return 1;
  return Math.pow(0.5, dt / HALF_LIFE_MS);
}
function uniq(arr){
  var seen = {}, out = [];
  (arr || []).forEach(function(x){
    var s = String(x == null ? "" : x).trim();
    if(s && !seen[s]){ seen[s] = 1; out.push(s); }
  });
  return out;
}
function blank(){ return { v: VERSION, updatedAt: 0, events: [], nodes: {}, edges: {} }; }

function normalize(d){
  if(!d || typeof d !== "object" || d.v !== VERSION) return blank();
  return {
    v: VERSION,
    updatedAt: Number(d.updatedAt) || 0,
    events: Array.isArray(d.events) ? d.events.filter(function(e){ return e && typeof e === "object"; }) : [],
    nodes: (d.nodes && typeof d.nodes === "object") ? d.nodes : {},
    edges: (d.edges && typeof d.edges === "object") ? d.edges : {}
  };
}
function load(){
  try{
    var raw = ls().getItem(KEY);
    if(!raw) return blank();
    return normalize(JSON.parse(raw));
  }catch(e){ return blank(); }
}
function save(d){
  d.updatedAt = Date.now();
  try{ ls().setItem(KEY, JSON.stringify(d)); return true; }
  catch(e){ return false; }
}

/* 文本 → 标签（按词表顺序去重，最多 8 个） */
function tagText(text){
  var s = String(text == null ? "" : text);
  if(!s) return [];
  var out = [];
  for(var i = 0; i < LEX.length; i++){
    var words = LEX[i].words;
    for(var j = 0; j < words.length; j++){
      if(s.indexOf(words[j]) >= 0){ out.push(LEX[i].tag); break; }
    }
  }
  return uniq(out).slice(0, 8);
}
function bookTags(runId, novel){
  var out = [];
  if(runId && BOOK_TAGS[runId]) out = out.concat(BOOK_TAGS[runId]);
  var n = String(novel || "");
  if(n){
    BOOK_NAME_TAGS.forEach(function(x){ if(x.re.test(n)) out = out.concat(x.tags); });
  }
  return uniq(out);
}
function studyTags(payload){
  var out = tagText(payload && payload.text);
  var g = payload && payload.goalType;
  if(g && GOAL_TAGS[g]) out = out.concat(GOAL_TAGS[g]);
  return uniq(out);
}

function edgeKey(a, b){ return a < b ? a + "\u0001" + b : b + "\u0001" + a; }

/* 记录一条信号。type: opening | char | option | study | skip
 * payload: {text, tags, runId, novel, name, id, goalType, key, weight} */
function record(type, payload, now){
  if(!TYPE_W.hasOwnProperty(type)) return { ok: false, error: "unknown type" };
  payload = payload || {};
  now = nowOf(now);
  var d = load();
  var text = String(payload.text || "");
  var tags = uniq(payload.tags || []).concat(tagText(text));

  if(type === "opening" || type === "char" || type === "option"){
    tags = tags.concat(bookTags(payload.runId, payload.novel));
  }else if(type === "study" || type === "skip"){
    tags = tags.concat(studyTags(payload));
  }
  tags = uniq(tags).slice(0, MAX_TAGS_PER_EVENT);

  /* 同一角色 30 分钟内重复进聊 / 同一课程 6 小时内重复渲染：只记第一次，避免刷屏 */
  var key = String(payload.key || "");
  if(!key && type === "char" && payload.runId != null) key = payload.runId + "|" + (payload.name || "");
  if(!key && type === "study" && payload.id != null) key = String(payload.id);
  var win = type === "char" ? CHAR_DEDUPE_MS : (type === "study" ? STUDY_DEDUPE_MS : 0);
  if(key && win){
    for(var i = d.events.length - 1; i >= 0; i--){
      var ev = d.events[i];
      if(now - (Number(ev.t) || 0) > win) break;
      if(ev.type === type && ev.key === key) return { ok: true, deduped: true, tags: tags };
    }
  }

  var w = (payload.weight != null && isFinite(Number(payload.weight))) ? Number(payload.weight) : (TYPE_W[type] || 1);

  /* 节点：自身权重随时间衰减后再叠加本次 */
  tags.forEach(function(t){
    var n = d.nodes[t];
    if(!n || typeof n !== "object") n = { w: 0, t: now };
    n.w = (Number(n.w) || 0) * decay(now, n.t) + w;
    n.t = now;
    d.nodes[t] = n;
  });
  /* 共现边：同一条信号里出现的标签两两相连 */
  for(var a = 0; a < tags.length; a++){
    for(var b = a + 1; b < tags.length; b++){
      var k = edgeKey(tags[a], tags[b]);
      var e = d.edges[k];
      if(!e || typeof e !== "object") e = { w: 0, t: now };
      e.w = (Number(e.w) || 0) * decay(now, e.t) + w;
      e.t = now;
      d.edges[k] = e;
    }
  }

  d.events.push({ t: now, type: type, key: key, tags: tags, w: w });
  if(d.events.length > MAX_EVENTS) d.events = d.events.slice(d.events.length - MAX_EVENTS);

  prune(d, now);
  save(d);
  return { ok: true, tags: tags, deduped: false };
}

function prune(d, now){
  Object.keys(d.nodes).forEach(function(t){
    var n = d.nodes[t];
    if(!n || !isFinite(Number(n.w))){ delete d.nodes[t]; return; }
    var eff = Number(n.w) * decay(now, n.t);
    if(eff < PRUNE_MIN && now - (Number(n.t) || 0) > PRUNE_AGE_MS) delete d.nodes[t];
  });
  Object.keys(d.edges).forEach(function(k){
    var e = d.edges[k];
    if(!e || !isFinite(Number(e.w))){ delete d.edges[k]; return; }
    var eff = Number(e.w) * decay(now, e.t);
    if(Math.abs(eff) < PRUNE_MIN && now - (Number(e.t) || 0) > PRUNE_AGE_MS) delete d.edges[k];
  });
}

/* 当前口味亲和度：节点自身 + 共现边（边对两个端点各贡献 0.6，避免重复计数过高） */
function affinity(d, now){
  var score = {};
  Object.keys(d.nodes).forEach(function(t){
    var n = d.nodes[t];
    var eff = (Number(n.w) || 0) * decay(now, n.t);
    if(eff) score[t] = (score[t] || 0) + eff;
  });
  Object.keys(d.edges).forEach(function(k){
    var e = d.edges[k];
    var eff = (Number(e.w) || 0) * decay(now, e.t);
    if(!eff) return;
    k.split("\u0001").forEach(function(t){ score[t] = (score[t] || 0) + eff * 0.6; });
  });
  return score;
}

function topOf(score, limit){
  return Object.keys(score).map(function(tag){
    return { tag: tag, score: score[tag] };
  }).filter(function(x){ return x.score > 0.01; })
    .sort(function(a, b){ return b.score - a.score || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0); })
    .slice(0, limit || 8);
}

function snapshot(now){
  now = nowOf(now);
  var d = load();
  var score = affinity(d, now);
  var top = topOf(score, 8);
  var evidence = top.reduce(function(s, x){ return s + x.score; }, 0);
  var counts = { opening: 0, char: 0, option: 0, study: 0, skip: 0 };
  d.events.forEach(function(e){ if(e && counts.hasOwnProperty(e.type)) counts[e.type]++; });
  var recent = d.events.slice(-10).reverse().map(function(e){
    return { t: e.t, type: e.type, tags: e.tags || [], label: TYPE_LABEL[e.type] || e.type };
  });
  return {
    ready: top.length > 0 && top[0].score >= READY_MIN,
    evidence: Math.round(evidence * 100) / 100,
    top: top.map(function(x){ return { tag: x.tag, score: Math.round(x.score * 100) / 100 }; }),
    counts: counts,
    total: d.events.length,
    updatedAt: d.updatedAt,
    recent: recent
  };
}

function scoreTextWith(text, score){
  var tags = tagText(text);
  if(!tags.length) return 0;
  /* 只按「真正贡献正分」的标签数归一：命中但亲和度为 0 的标签（如日常/其他题材）
   * 不该稀释得分，否则同样偏好的条目会因为多带一个无关标签而排到后面。 */
  var sum = 0, hit = 0;
  tags.forEach(function(t){ var v = score[t] || 0; if(v > 0){ sum += v; hit++; } });
  return hit ? sum / Math.sqrt(hit) : 0;
}

/* 只返回「排序后的原下标」。样本不足时原样返回 0..n-1。
 * 调用方必须用返回的下标回取原数组，保证 pickOpening 等既有索引语义不变。 */
function rankTexts(texts, now){
  texts = Array.isArray(texts) ? texts : [];
  var order = texts.map(function(_, i){ return i; });
  now = nowOf(now);
  var d = load();
  var score = affinity(d, now);
  var top = topOf(score, 1);
  if(!top.length || top[0].score < READY_MIN) return order;
  var rows = texts.map(function(t, i){ return { i: i, s: scoreTextWith(String(t == null ? "" : t), score) }; });
  rows.sort(function(a, b){ return b.s - a.s || a.i - b.i; });
  return rows.map(function(r){ return r.i; });
}

/* 带显式标签的条目排序（开场：标签 + 正文一起打分） */
function rankItems(items, now){
  items = Array.isArray(items) ? items : [];
  var texts = items.map(function(it){
    it = it || {};
    return String(it.text || "") + "\n" + (Array.isArray(it.tags) ? it.tags.join(" ") : "");
  });
  return rankTexts(texts, now);
}

function clear(){
  try{ ls().removeItem(KEY); }catch(e){}
  MEM = null;
  return true;
}
function stats(now){
  now = nowOf(now);
  var d = load();
  var score = affinity(d, now);
  var top = topOf(score, 1);
  return {
    events: d.events.length,
    nodes: Object.keys(d.nodes).length,
    edges: Object.keys(d.edges).length,
    ready: !!top.length && top[0].score >= READY_MIN,
    updatedAt: d.updatedAt
  };
}

return {
  KEY: KEY,
  VERSION: VERSION,
  HALF_LIFE_MS: HALF_LIFE_MS,
  record: record,
  snapshot: snapshot,
  rankTexts: rankTexts,
  rankItems: rankItems,
  clear: clear,
  stats: stats,
  /* 导出供测试与设置页展示 */
  _tagText: tagText,
  _bookTags: bookTags,
  _decay: decay,
  _affinity: function(now){ return affinity(load(), nowOf(now)); },
  _load: load,
  _save: save,
  _TYPE_LABEL: TYPE_LABEL
};
})();

if(typeof window !== "undefined") window.RP_PREFSIG = RP_PREFSIG;
if(typeof module !== "undefined" && module.exports) module.exports = RP_PREFSIG;
