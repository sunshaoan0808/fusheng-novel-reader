/* 穿越 P1/P2/P3 纯逻辑模块
 * P1: AI 身份捏造完整版（genIdentityFull / rerollField）+ 现代人携带物模板 +
 *     出戏值（detectOoc / addOoc）+ 角色卡世界补完（extractSeed / genWorldBible）
 * P2: 异世界框架（WORLD_REGISTRY / isekaiSession / isekaiPrompt）
 * P3: 组团穿越（planParty 复用 RP_GROUP 调度 / partyPrompt / 小队增删）
 * 依赖: RP_TRAVERSE（会话存储，可选）、RP_GROUP（发言调度，可选降级）
 * 注意：本模块只做纯逻辑，不碰 app.js / style.css / index.html，接线由集成者完成。
 * 所有外部引用（RP_TRAVERSE / RP_GROUP / localStorage）均有 typeof 存在性守卫，Node 可跑。
 */
const RP_TRAVERSE2 = (function(){
"use strict";

/* ================= 存储守卫 ================= */
function lsGet(k){
  try { return (typeof localStorage !== "undefined")? localStorage.getItem(k): null; }
  catch(e){ return null; }
}
function lsSet(k, v){
  try { if(typeof localStorage !== "undefined") localStorage.setItem(k, v); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* ================= 通用小工具 ================= */
function str(v, fb){ v = (v == null)? "": String(v).trim(); return v || (fb || ""); }
function toStrArr(v){
  if(!Array.isArray(v)) return [];
  var out = [];
  v.forEach(function(x){ x = str(x); if(x && out.indexOf(x) < 0) out.push(x); });
  return out;
}
function parseJsonObj(raw, errMsg){
  var t = String(raw || "").replace(/```json|```/g, "");
  var a = t.indexOf("{"), b = t.lastIndexOf("}");
  if(a < 0 || b <= a) throw new Error(errMsg);
  try { return JSON.parse(t.slice(a, b + 1)); }
  catch(e){ throw new Error(errMsg); }
}
function scfgOf(cfg){
  cfg = cfg || {};
  return {base: cfg.base, key: cfg.key, model: cfg.summaryModel || cfg.model};
}

/* ================= P1: 身份捏造完整版 ================= */
var IDENT_FIELDS = [
  {key: "name", label: "姓名"},
  {key: "gender", label: "性别"},
  {key: "age", label: "年龄"},
  {key: "looks", label: "容貌"},
  {key: "origin", label: "出身家世"},
  {key: "traits", label: "性格"},
  {key: "talent", label: "特长"},
  {key: "items", label: "携带物"},
  {key: "situation", label: "初始处境"},
  {key: "hooks", label: "人物关系钩子"},
];

/* 现代人直穿默认携带物模板 */
var MODERN_ITEMS = [
  {name: "手机", durability: "电量20%", uses: 3},
  {name: "打火机", durability: "", uses: 20},
  {name: "一包纸巾", durability: "", uses: 10},
];
function cloneItems(items){
  return (items || []).map(function(it){
    if(typeof it === "string") return {name: it, durability: "", uses: 1};
    it = it || {};
    return {name: String(it.name || ""), durability: String(it.durability || ""),
            uses: (it.uses == null)? 1: it.uses};
  });
}
/* 消耗一件携带物一次：uses-1，用尽则移除。纯函数，不改原数组。 */
function useItem(items, name){
  var out = [];
  (items || []).forEach(function(raw){
    var it = (typeof raw === "string")?
      {name: raw, durability: "", uses: 1}:
      {name: String((raw || {}).name || ""), durability: String((raw || {}).durability || ""),
       uses: ((raw || {}).uses == null)? 1: raw.uses};
    if(it.name === name){
      var left = it.uses - 1;
      if(left > 0) out.push({name: it.name, durability: it.durability, uses: left});
      /* 用尽：不 push，即移除 */
    } else {
      out.push(it);
    }
  });
  return out;
}

/* AI 一次生成完整身份卡 JSON。opts.modern=true（或愿望含现代人/直穿）时携带物固定为现代人三件套。 */
async function genIdentityFull(wish, worldName, cfg, callChat, opts){
  opts = opts || {};
  var modern = !!opts.modern || /现代人|直穿|带着手机/.test(String(wish || ""));
  var itemRule = modern?
    "携带物固定为现代人三件套（手机/打火机/一包纸巾），items 字段照抄这三件，不要自行发挥。":
    "items 给 3 件符合该时代的随身物品（字符串数组）。";
  var prompt = "玩家想以「" + wish + "」穿越到" + worldName + "的世界。" +
    "请生成一张完整的身份卡，只输出一个 JSON 对象，不要解释：\n" +
    "{\"name\":\"姓名\",\"nameCandidates\":[\"备选名1\",\"备选名2\",\"备选名3\"]," +
    "\"gender\":\"男/女\",\"age\":\"年龄\",\"looks\":\"容貌（一句话）\"," +
    "\"origin\":\"出身家世（一句话）\",\"traits\":\"性格（一句话）\",\"talent\":\"特长（一句话）\"," +
    "\"items\":[\"携带物1\",\"携带物2\",\"携带物3\"]," +
    "\"situation\":\"初始处境（一句话，交代开场时身在何处、在做什么）\"," +
    "\"hooks\":[\"与原著人物的关系钩子1\",\"关系钩子2\",\"关系钩子3\"]}。\n" +
    "要求：身份必须符合该世界的时代与逻辑，具体不悬浮；" +
    "nameCandidates 恰好 3 个不同的备选名；hooks 给 2-3 条与原著主要人物的关系钩子；" + itemRule;
  var raw = await callChat(scfgOf(cfg), [{role: "user", content: prompt}], 0.7);
  var o = parseJsonObj(raw, "身份生成失败：AI 返回不是合法 JSON，换个愿望重试");
  var cands = toStrArr(o.nameCandidates).slice(0, 3);
  if(!cands.length && o.name) cands = [str(o.name)];
  var hooks = toStrArr(o.hooks).slice(0, 3);
  return {
    name: str(o.name, "无名氏"), nameCandidates: cands,
    gender: str(o.gender), age: str(o.age), looks: str(o.looks),
    origin: str(o.origin), traits: str(o.traits), talent: str(o.talent),
    items: modern? cloneItems(MODERN_ITEMS): toStrArr(o.items).slice(0, 3),
    situation: str(o.situation), hooks: hooks,
    modern: modern, wish: wish, worldName: worldName,
  };
}

/* 只重随单个字段，返回该字段的新值（name 返回 3 备选数组，hooks/items 返回数组，其余返回字符串）。不改动 draft。 */
async function rerollField(fieldKey, draft, wish, worldName, cfg, callChat, opts){
  opts = opts || {};
  draft = draft || {};
  var fld = null;
  IDENT_FIELDS.forEach(function(f){ if(f.key === fieldKey) fld = f; });
  if(!fld) throw new Error("未知身份字段：" + fieldKey);
  if(fieldKey === "items" && (opts.modern || draft.modern)) return cloneItems(MODERN_ITEMS);
  var want;
  if(fieldKey === "name") want = "返回 JSON {\"value\":[\"备选名1\",\"备选名2\",\"备选名3\"]}（恰好 3 个不同的新名字）";
  else if(fieldKey === "hooks") want = "返回 JSON {\"value\":[\"关系钩子1\",\"关系钩子2\"]}（2-3 条与原著人物的关系钩子）";
  else if(fieldKey === "items") want = "返回 JSON {\"value\":[\"携带物1\",\"携带物2\",\"携带物3\"]}（3 件符合时代的随身物品）";
  else want = "返回 JSON {\"value\":\"新的" + fld.label + "（一句话）\"}";
  var prompt = "玩家想以「" + wish + "」穿越到" + worldName + "。" +
    "当前身份草稿（仅供参考风格，不要照搬）：\n" +
    JSON.stringify({name: draft.name, gender: draft.gender, origin: draft.origin, traits: draft.traits}) +
    "\n只重随「" + fld.label + "」这一个字段，" + want + "。只输出这个 JSON，不要解释。";
  var raw = await callChat(scfgOf(cfg), [{role: "user", content: prompt}], 0.9);
  var o = parseJsonObj(raw, "重随失败：AI 返回不是合法 JSON");
  var v = o.value;
  if(fieldKey === "name" || fieldKey === "hooks" || fieldKey === "items")
    return toStrArr(v).slice(0, 3);
  return str(v);
}

/* ================= P1: 出戏值 ================= */
var OOC_WORDS = [
  "手机", "电脑", "平板", "电话", "短信", "充电", "电池", "屏幕", "鼠标", "键盘",
  "网络", "WiFi", "微信", "QQ", "微博", "抖音", "快手", "朋友圈", "点赞", "转发",
  "直播", "弹幕", "网红", "主播", "带货", "打赏",
  "外卖", "快递", "网购", "淘宝", "京东", "美团", "饿了么", "滴滴", "扫码", "二维码",
  "支付宝", "银行卡", "ATM",
  "飞机", "火车", "高铁", "地铁", "汽车", "电动车", "出租车", "公交车", "登机牌",
  "电灯", "空调", "电梯", "冰箱", "洗衣机", "微波炉",
  "超市", "商场", "便利店", "红绿灯", "斑马线",
  "水泥", "钢筋", "口罩", "核酸", "疫苗", "健康码",
  "咖啡", "奶茶", "汉堡", "可乐", "电影", "电视剧",
  "热搜", "吃瓜", "追星", "应援", "选秀", "出道", "演唱会", "周边", "抢票", "退票", "改签",
  "护照", "签证", "留学", "移民",
  "奥运会", "世界杯", "NBA", "电竞",
  "无人机", "机器人", "人工智能", "编程", "代码", "服务器", "新能源",
  "特斯拉", "华为", "小米", "安卓",
  "王者荣耀", "英雄联盟", "原神", "宝可梦", "马里奥",
  "火影忍者", "海贼王", "名侦探柯南", "鬼灭之刃", "假面骑士", "数码宝贝", "游戏王",
  "奥特曼", "迪迦", "高达",
];
/* 纯函数：返回文本中命中的现代词数组（按词表顺序，去重） */
function detectOoc(text){
  var s = String(text || ""), hits = [];
  OOC_WORDS.forEach(function(w){ if(s.indexOf(w) >= 0) hits.push(w); });
  return hits;
}
/* 出戏值累加：state.ooc = clamp(0..100, 原值 + 命中词数*15)；同步写入 state.flags.ooc。
 * ooc>=80 时 triggered=true（触发特殊事件标记）。返回 {state, hits, triggered}。 */
function addOoc(state, text){
  state = state || {};
  var hits = detectOoc(text);
  var ooc = Math.max(0, Math.min(100, (parseInt(state.ooc, 10) || 0) + hits.length * 15));
  state.ooc = ooc;
  state.flags = state.flags || {};
  state.flags.ooc = ooc;
  return {state: state, hits: hits, triggered: ooc >= 80};
}

/* ================= P1: 角色卡世界补完 ================= */
/* 纯函数：从 RP_CARDIMPORT 卡对象抽世界设定种子文本 */
function extractSeed(card){
  card = card || {};
  var parts = [];
  if(card.name) parts.push("主角：" + card.name);
  if(card.scenario) parts.push("世界设定：" + card.scenario);
  var raw = card.raw || {};
  if(raw.description) parts.push("人物描述：" + String(raw.description).slice(0, 400));
  if(raw.personality) parts.push("人物性格：" + String(raw.personality).slice(0, 200));
  var book = raw.character_book || {};
  (book.entries || []).forEach(function(e){
    if(e && e.content) parts.push("世界书·" + (e.name || "条目") + "：" + String(e.content).slice(0, 300));
  });
  var f = card.fields || {};
  if(f.core_identity && !raw.description) parts.push("主角设定：" + String(f.core_identity).slice(0, 200));
  return parts.join("\n");
}
/* 纯函数：解析 AI 返回的世界 Bible JSON，并按字段标注来源（原文 / AI补完）。可单独测试。 */
function parseWorldBible(raw, seedText){
  var o = parseJsonObj(raw, "世界补完失败：AI 返回不是合法 JSON");
  seedText = String(seedText || "").replace(/\s+/g, "");
  function srcOf(val){
    var texts = (Array.isArray(val)? val: [val]).filter(function(x){ return str(x); }).map(function(x){ return String(x); });
    if(!texts.length) return "AI补完";
    var hit = 0;
    texts.forEach(function(x){
      var norm = x.replace(/\s+/g, "");
      var found = false;
      [10, 8, 6].forEach(function(n){
        if(!found && norm.length >= n && seedText.indexOf(norm.slice(0, n)) >= 0) found = true;
      });
      if(found) hit++;
    });
    return hit >= Math.ceil(texts.length / 2)? "原文": "AI补完";
  }
  var bg = str(o.bg);
  var places = toStrArr(o.places).slice(0, 6);
  var factions = toStrArr(o.factions).slice(0, 4);
  var customs = toStrArr(o.customs).slice(0, 5);
  var anchors = toStrArr(o.anchors).slice(0, 5);
  while(anchors.length < 3) anchors.push("（待补完）");
  return {
    bg: bg, places: places, factions: factions, customs: customs, anchors: anchors,
    sources: {
      bg: srcOf(bg), places: srcOf(places), factions: srcOf(factions),
      customs: srcOf(customs), anchors: srcOf(anchors),
    },
  };
}
/* AI 补完角色卡世界：从 scenario/description/character_book 提取种子，补完为世界 Bible */
async function genWorldBible(card, cfg, callChat){
  var seed = extractSeed(card);
  var prompt = "你是世界观补完助手。根据以下角色卡设定种子，补完该世界的世界观 Bible，" +
    "只输出一个 JSON 对象，不要解释：\n" + seed +
    "\nJSON 格式：{\"bg\":\"世界背景总述（3-5句）\"," +
    "\"places\":[\"地点名：一句话描述\",3-6个]," +
    "\"factions\":[\"势力/组织：一句话\",2-4个]," +
    "\"customs\":[\"风俗/规则\",3-5条]," +
    "\"anchors\":[\"剧情锚点标题\",3-5个]}。\n" +
    "要求：优先沿用种子原文的设定；种子没写的再合理补完，不要与种子矛盾。";
  var raw = await callChat(scfgOf(cfg), [{role: "user", content: prompt}], 0.7);
  return parseWorldBible(raw, seed);
}

/* ================= P2: 异世界框架 ================= */
var WORLD_REGISTRY = {};
function registerWorld(def){
  if(!def || !def.key) throw new Error("registerWorld: 需要 key");
  WORLD_REGISTRY[def.key] = {
    key: def.key, kind: def.kind || "book",
    title: def.title || def.key, status: def.status || "pending", note: def.note || "",
  };
  return WORLD_REGISTRY[def.key];
}
/* 世界清单 (2026-12-01 整改): 不再手工登记每本书——书中世界从书架
 * (__DATA__.index) 动态派生, 蒸馏落地即 ready; 导入卡世界从卡列表派生;
 * WORLD_REGISTRY 只保留给手工登记的特殊世界 (如尚无数据的 pending 占位)。
 * 历史教训: 水浒曾手工登记 pending, 数据落地后无人改回 ready, 异世界
 * 穿水浒长期被「不要编造」约束 gag 住、且清安录/旧梦根本不在清单里。 */
function listWorlds(){
  var out = [], seen = {};
  try{
    var D = (typeof window !== "undefined" && window.__DATA__) || {};
    (D.index || []).forEach(function(r){
      if(!r || !r.run_id || seen[r.run_id]) return;
      seen[r.run_id] = 1;
      var n = r.n_profiles || (r.characters || []).length || 0;
      out.push({key: r.run_id, kind: "book", title: r.novel || r.run_id,
        status: "ready", note: "蒸馏世界" + (n ? " · " + n + " 位角色" : "")});
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT.list){
      RP_CARDIMPORT.list().forEach(function(c){
        if(!c || !c.id) return;
        var k = "card:" + c.id;
        if(seen[k]) return;
        seen[k] = 1;
        out.push({key: k, kind: "card", title: (c.name || "角色卡") + "的世界",
          status: "ready", note: "导入角色卡世界"});
      });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  Object.keys(WORLD_REGISTRY).forEach(function(k){
    if(seen[k]) return;
    seen[k] = 1;
    out.push(WORLD_REGISTRY[k]);
  });
  return out;
}
function getWorld(key){
  if(!key) return null;
  var all = listWorlds();
  for(var i = 0; i < all.length; i++) if(all[i].key === key) return all[i];
  return WORLD_REGISTRY[key] || null;
}

/* 异世界穿越会话：复用 nd_trav_ 前缀与 RP_TRAVERSE.save（若存在） */
function isekaiSession(o){
  o = o || {};
  var s = {
    id: "t" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
    mode: "isekai",
    srcKind: o.srcKind || "", srcId: o.srcId || "", srcName: o.srcName || "",
    dstKey: o.dstKey || "", dstKind: o.dstKind || "", dstId: o.dstId || "",
    fusion: (o.fusion === "reborn")? "reborn": "outsider",
    charName: o.charName || "",
    createdAt: Date.now(), updatedAt: Date.now(),
  };
  if(typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE && RP_TRAVERSE.save){
    RP_TRAVERSE.save(s);
  } else {
    lsSet("nd_trav_" + s.id, JSON.stringify(s));
  }
  return s;
}
/* 异世界 prompt 增补段：融合方式 outsider/reborn 文案不同；目标 pending 时加"不要编造"约束 */
function isekaiPrompt(trav, worldDef){
  trav = trav || {}; worldDef = worldDef || {};
  var dstName = worldDef.title? "《" + worldDef.title + "》": (trav.dstKey || "目标世界");
  var lines = ["「异世界穿越」"];
  lines.push("源头：" + (trav.srcName || "原世界") + " → 目标：" + dstName);
  if(trav.fusion === "reborn"){
    lines.push("融合方式：转生。AI 在目标世界为你安排一个合理的新身份（出身、年龄、处境自洽），" +
      "你保留原世界的性格与记忆；言行举止必须符合新身份的见识与能力。");
  } else {
    lines.push("融合方式：异乡人。你完整保留原来的身份、记忆与能力；" +
      "目标世界的人视你为来历不明的异人，按该世界的逻辑对你做出真实反应。");
  }
  if(worldDef.status === "pending"){
    lines.push("重要约束：目标世界资料尚未接入，不要编造目标世界的具体人物剧情，" +
      "用开放式异世界推进——聚焦玩家当下的处境、遭遇与选择。");
  }
  lines.push("绝不替玩家说话、行动或做决定；绝不写玩家的心理活动（例外：队友/ NPC 被激怒可以动手，并可写玩家挨打的客观身体后果；还手与否留给玩家）。");
  lines.push("绝不凭空给玩家生成银钱、元宝、财物、诗稿、药物等物品/资源；随身物品只以「当前世界状态」与来源人物卡标志物为限，不得把他人信物/标志物写成玩家所有；若剧情中确实获得物品，须由已发生事件带来并写入 <ws> addItems。");
  lines.push("阶段一致性：严格遵守「你的身份」中的「目标世界阶段」与来源人物卡；同一段叙事只处在一个阶段，已故人物不得复活或任职，不得把不同阶段的人物状态与事件并置（未给出阶段时以目标世界第一幕为默认时间锚）。");
  return lines.join("\n");
}

/* ================= P3: 组团穿越 ================= */
/* 降级点名检测：全名命中，或去姓简称（≥2字且不重名）——与 RP_GROUP.findMentioned 同语义 */
function fallbackMentioned(userText, members){
  var out = [];
  if(!userText) return out;
  members.forEach(function(m){ if(userText.indexOf(m) >= 0) out.push(m); });
  if(out.length) return out;
  members.forEach(function(m, i){
    var short = m.length > 1 ? m.slice(1) : m;
    if(short.length < 2) return;
    if(userText.indexOf(short) < 0) return;
    var clash = members.some(function(x, j){ return j !== i && x.slice(1).indexOf(short) >= 0; });
    if(!clash) out.push(m);
  });
  return out;
}
function fallbackPlan(userText, members, talkMap, lastSpeaker, maxN){
  var speakers = fallbackMentioned(userText, members).slice(0, maxN);
  var i, m, t;
  for(i = 0; i < members.length && speakers.length < maxN; i++){
    m = members[i];
    if(speakers.indexOf(m) >= 0) continue;
    t = talkMap[m];
    t = (t == null)? 50: Math.max(0, Math.min(100, t));
    if(Math.random() * 100 < t) speakers.push(m);
  }
  if(!speakers.length){
    var pool = members.filter(function(x){ return x !== lastSpeaker; });
    if(!pool.length) pool = members.slice();
    if(pool.length) speakers.push(pool[Math.floor(Math.random() * pool.length)]);
  }
  return speakers;
}
/* 组团发言调度：companions=[{name, talk}]，talk 缺省 50；maxSpeakers 默认 3。
 * 有 RP_GROUP 时复用其 planSpeakers，否则用 talkativeness 简易 roll 点降级。返回发言人名字数组。 */
function planParty(userText, companions, lastSpeaker, opts){
  opts = opts || {};
  companions = companions || [];
  var names = companions.map(function(c){ return c.name; });
  var talkMap = {};
  companions.forEach(function(c){ talkMap[c.name] = (c.talk == null)? 50: c.talk; });
  var maxN = opts.maxSpeakers || 3;
  /* 2026-12-15 组团调度收紧 (opts.allowZero):
   *  - 点名 (全名/去姓简称) 的人必须说, 且只让被点名的人说, 不再顺带随机拉别人齐答;
   *  - 没点名: 各队友按自己的活跃度(0-100)独立掷骰, 总数封顶 maxN, 允许 0 人;
   *  - 缺省(不带 allowZero) 仍是旧行为 "兜底必出 1 人", 保既有调用/测试兼容。 */
  if(opts.allowZero){
    var mentioned = [];
    if(typeof RP_GROUP !== "undefined" && RP_GROUP && typeof RP_GROUP.findMentioned === "function"){
      mentioned = RP_GROUP.findMentioned(userText, names);
    } else if(userText){
      names.forEach(function(nm){ if(userText.indexOf(nm) >= 0) mentioned.push(nm); });
      if(!mentioned.length) names.forEach(function(nm){
        var sh = nm.length > 1 ? nm.slice(1) : nm;
        if(sh.length >= 2 && userText.indexOf(sh) >= 0 && names.filter(function(x){ return x.indexOf(sh) >= 0; }).length === 1) mentioned.push(nm);
      });
    }
    if(mentioned.length) return mentioned.slice(0, 3);
    var out = [];
    for(var pi = 0; pi < names.length && out.length < maxN; pi++){
      var pn = names[pi];
      if(pn === lastSpeaker) continue; /* 不连庄 */
      var tv = talkMap[pn] == null ? 50 : talkMap[pn];
      tv = Math.max(0, Math.min(100, tv));
      if(Math.random() * 100 < tv) out.push(pn);
    }
    return out;
  }
  if(typeof RP_GROUP !== "undefined" && RP_GROUP && RP_GROUP.planSpeakers){
    return RP_GROUP.planSpeakers(userText, names, talkMap, lastSpeaker, {maxSpeakers: maxN});
  }
  return fallbackPlan(userText, names, talkMap, lastSpeaker, maxN);
}
/* 组团 prompt 增补段 */
function partyPrompt(trav){
  trav = trav || {};
  return "「组团穿越」\n" +
    "1. 队友是独立角色：按各自人设自主发言、行动，互相拌嘴、互相照应，像真正的同伴。\n" +
    "2. 玩家可以直接点名指挥某位队友（如「宝钗你去看看」），被点名的队友优先响应。\n" +
    "3. 绝不替玩家说话、行动或做决定；绝不写玩家的心理活动（例外：队友/ NPC 被激怒可以动手，并可写玩家挨打的客观身体后果；还手与否留给玩家）。\n" +
    "4. 队友不知道自己是 NPC，对世界的变化按自身逻辑做出真实反应。";
}
/* 小队：nd_travparty_<travId>，JSON 数组 [{name, runId, cardId}]，上限 3 个队友 */
var PARTY_PRE = "nd_travparty_";
function getCompanions(travId){
  try { return JSON.parse(lsGet(PARTY_PRE + travId)) || []; }
  catch(e){ return []; }
}
/* 肉身穿越预设人设（2026-12-15）: 男性, 古风/古代世界通用; 点 chip 填满十项字段 (仍可手改/重随)。
 * 现代题材的世界请改勾「现代人直穿」。 */
var IDENT_PRESETS = [
    {label: "落魄书生 · 沈砚", d: {name: "沈砚", gender: "男", age: "二十二三岁",
      looks: "清瘦高挑，面色偏白，一袭洗得发白的青布直裰，袖口磨出毛边，眉心有一颗小痣。",
      origin: "江南寒门，父亲是屡试不第的老秀才，家中只剩半箱残书和三百文钱。",
      traits: "嘴笨心细，一身读书人的酸气里带着股拗劲；遇事先看再问，不肯轻易低头。",
      talent: "写得一手端正小楷，记性好，能拆八股破题，也懂些账目与算学。",
      items: ["青布直裰", "半部残破的《论语》", "松烟墨半锭", "毛笔两支", "三百文铜钱"],
      situation: "进京赶考途中盘缠耗尽，眼下寄住在城里一间柴房，靠替书铺抄书糊口。",
      hooks: ["书铺掌柜的女儿总来送饭，眼神有些不一样", "袖中还揣着半封没敢寄出的家书"]}},
    {label: "市井游医 · 陈拾", d: {name: "陈拾", gender: "男", age: "三十上下",
      looks: "中等身量，黑瘦精干，腰里常年挂一只磨得发亮的旧药囊，右耳缺了一小块。",
      origin: "祖传的走街郎中，父亲死在疫年，跟着开棺材铺的舅父认的药。",
      traits: "嘴贫，见人说人话；看人先看气色，收钱看良心，喝起酒来话就更多。",
      talent: "认草药、会正骨拔罐、能开方子，也识得几种常见的毒。",
      items: ["旧药囊", "捣药杵", "艾草半包", "银针一囊", "碎银两小块"],
      situation: "背着药囊进城讨生活，正愁找不到落脚处，听说这地方缺个大夫。",
      hooks: ["城南棺材铺的舅父托人捎话，说有桩怪病要他去看看", "城中药铺的掌柜骂他是野郎中"]}},
    {label: "江湖镖师 · 秦燎", d: {name: "秦燎", gender: "男", age: "二十八九岁",
      looks: "阔肩宽背，皮肤晒得黑，左眉一道旧疤，手掌全是厚茧，短打裹腿，腰挎一把短刀。",
      origin: "西北边镇镖局出身，走南闯北，见过血也见过场面。",
      traits: "寡言，讲义气，脾气上来谁也劝不住；认路、记仇，也记恩。",
      talent: "会骑马、使单刀，懂些拳脚路数，寻常三两个汉子近不了身；酒量好，熬夜赶路不在话下。",
      items: ["短刀", "干粮半袋", "旧皮水囊", "镖局腰牌", "五两碎银"],
      situation: "押镖路上与队伍走散，带着刀和半袋干粮，刚进这地方，人生地不熟。",
      hooks: ["原本押的那批货丢了，得设法找回来", "镖局对头的人似乎也在这地界"]}},
    {label: "茶楼跑堂 · 李三添", d: {name: "李三添", gender: "男", age: "十八九岁",
      looks: "个子不高，瘦而灵活，一脸机灵相，蓝布短褂，肩上搭一条汗巾。",
      origin: "城中茶楼里长大的孤儿，被老掌柜收留，吃的是百家茶客的剩饭。",
      traits: "眼观六路，爱听闲话，胆子不大但心热，嘴甜得能把死人说活。",
      talent: "记性好，客人名号、茶账、各路门道都过耳不忘；会学舌，三教九流的话都能接上两句。",
      items: ["铜壶", "粗布汗巾", "竹茶筹", "几十文铜钱"],
      situation: "今日照旧在茶楼里招呼客人，眼睛却留意着哪桌的话头值得听。",
      hooks: ["哪家老爷、哪位娘子常来，他都门儿清", "欠了后巷王婆子一份人情"]}},
    {label: "衙门捕快 · 周正", d: {name: "周正", gender: "男", age: "二十四五岁",
      looks: "身量结实，腰佩铁尺，一身洗得干净的皂衣，眉眼周正，走路带风。",
      origin: "县城衙门快手，父亲是老吏员，自小在衙门后院长大。",
      traits: "识规矩也懂变通，嘴上油滑，办起正事不含糊；疑心重，不信空口的话。",
      talent: "会拿人、验伤、寻迹，认得三教九流，能听懂两句刑名行话，腿脚硬。",
      items: ["铁尺", "腰牌", "牌票一张", "铜钱一串", "火折子"],
      situation: "奉命独自来此公干，揣着牌票与一点盘缠，正琢磨该从哪儿问起。",
      hooks: ["上头交代的是桩不便声张的差事", "衙门里有人看他不顺眼，正等他出错"]}},
    {label: "老账房 · 孙守拙", d: {name: "孙守拙", gender: "男", age: "四十五六岁",
      looks: "干瘦，背微驼，一双三角眼精明，灰布长衫洗得发亮，指节上沾着经年的墨迹。",
      origin: "做了一辈子账房，换过几家乡绅门第，没成家，也没攒下什么。",
      traits: "谨慎、抠算，话少但句句在点上；对人客气，心里把谁都得记上一笔。",
      talent: "打得一手好算盘，账目过眼不忘，会写契据、认笔迹，知道不少主家的隐秘。",
      items: ["乌木算盘", "旧账册", "毛笔与墨盒", "铜钱一串", "老花镜"],
      situation: "受雇来到此地查一笔旧账，住在一间小客栈里，手边的账册还差一半没核。",
      hooks: ["旧账里有一笔说不清去向的银子", "主家少爷待他客气得过了头"]}}
];
function identPresetsHTML(){
  return '<div class="hint" style="margin:6px 0 4px">预设人设（男性，古风通用）—— 点一下填满十项字段，之后仍可手改/重随</div>'
    + '<div class="povrow">' + IDENT_PRESETS.map(function(p, ix){
        return '<button type="button" class="povchip" onclick="RP_TRAVERSE2.applyIdentPreset(' + ix + ')">' + p.label + '</button>';
      }).join("") + '</div>';
}
/* 原著线复用同一份 IDENT_PRESETS：取一份可改的副本（不复制模板数据） */
function getPreset(ix){
  var p = IDENT_PRESETS[ix]; if(!p) return null;
  var d = {};
  Object.keys(p.d).forEach(function(k){ d[k] = Array.isArray(p.d[k]) ? p.d[k].slice() : p.d[k]; });
  d.modern = false;
  d.label = p.label;
  return d;
}
/* 原著线十项字段归一化：手填/模板/AI 草稿都走这里（items/hooks 支持数组或文本） */
function parseIdentityFields(raw){
  raw = raw || {};
  var out = {name: str(raw.name), gender: str(raw.gender), age: str(raw.age),
    looks: str(raw.looks), origin: str(raw.origin), traits: str(raw.traits),
    talent: str(raw.talent), situation: str(raw.situation), items: [], hooks: [],
    modern: !!raw.modern};
  var its = Array.isArray(raw.items) ? raw.items :
    (raw.items ? String(raw.items).split(/[\n,，、;；]+/) : []);
  its.forEach(function(it){
    if(typeof it === "string"){ var nm = str(it); if(nm) out.items.push(nm); }
    else if(it && typeof it === "object"){
      var nm2 = str(it.name);
      if(nm2) out.items.push({name: nm2, durability: str(it.durability), uses: (it.uses == null ? 1 : it.uses)});
    }
  });
  var hks = Array.isArray(raw.hooks) ? raw.hooks : (raw.hooks ? String(raw.hooks).split(/\n+/) : []);
  hks.forEach(function(h){ h = str(h); if(h && out.hooks.indexOf(h) < 0) out.hooks.push(h); });
  out.hooks = out.hooks.slice(0, 3);
  if(out.modern && !out.items.length) out.items = cloneItems(MODERN_ITEMS);
  return out;
}
function plotlinePresetChipsHTML(){
  return '<div class="hint" style="margin:6px 0 4px">内置旅人模板（点一下填满十项字段，仍可手改）</div>'
    + '<div class="povrow">' + IDENT_PRESETS.map(function(p, ix){
        return '<button type="button" class="povchip" onclick="RP_TRAVERSE2.applyPlotlinePreset(' + ix + ')">' + p.label + '</button>';
      }).join("") + '</div>';
}
function applyPlotlinePreset(ix){
  var d = getPreset(ix); if(!d) return;
  window._idtDraft = d;
  try{
    if(typeof fillIdtForm === "function") fillIdtForm(d);
    else if(window.fillIdtForm) window.fillIdtForm(d);
    var cb = document.getElementById && document.getElementById("idModern"); if(cb) cb.checked = false;
    if(typeof rpToast === "function") rpToast("已填入旅人模板：" + d.label);
  }catch(e){ if(typeof console !== "undefined") console.warn("[fusheng]", e && e.message || e); }
}
/* 原著线「选旅人身份」页：6 模板 + 自定义十项字段 + 现代直穿 + 导演档（默认改命档） */
function plotlineIdentityHTML(){
  var idByKey = {name:"idName", gender:"idGender", age:"idAge", looks:"idLooks", origin:"idOrigin",
    traits:"idTraits", talent:"idTalent", items:"idItems", situation:"idSituation", hooks:"idHooks"};
  var ta = {items:1, situation:1, hooks:1};
  var style = "width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:8px";
  var fields = IDENT_FIELDS.map(function(f){
    var fid = idByKey[f.key] || ("plId_" + f.key);
    var input = ta[f.key]
      ? '<textarea id="' + fid + '" style="' + style + ';min-height:52px"></textarea>'
      : '<input id="' + fid + '" style="' + style + '">';
    var hint = f.key === "items" ? "（每行一件）" : (f.key === "hooks" ? "（每行一条，最多 3 条）" : "");
    return '<div class="field"><label>' + f.label + hint + '</label>' + input + '</div>';
  }).join("");
  return plotlinePresetChipsHTML()
    + '<div class="card"><label class="kvline" style="display:block"><input type="checkbox" id="idModern"> 现代人直穿：不捏古代身份，以现在的自己进去（携带手机/打火机/纸巾）</label></div>'
    + '<h2 class="sec">自定义旅人身份（可手填，可留空）</h2>'
    + '<div class="card">' + fields + '</div>'
    + '<h2 class="sec">导演档</h2>'
    + '<div class="card">'
    + '<label class="kvline" style="display:block"><input type="radio" name="plotlineDirectorMode" id="plDirRewrite" value="rewrite" checked> 改命档（默认）：允许改写关键事件，锚断后进入分支</label>'
    + '<label class="kvline" style="display:block;margin-top:6px"><input type="radio" name="plotlineDirectorMode" id="plDirCanon" value="canon"> 原著档：关键锚点受保护，沿原著因果走</label>'
    + '</div>'
    + '<div class="btnrow"><button class="btn primary" style="flex:1" onclick="plotlineIdentityStart()">开始原著线</button></div>';
}
/* 原著线「我的身份」页正文：十项字段 + 携带物 + 关系钩子 + modern/导演档徽章；无身份回退旧说明 */
function plotlineIdentityViewHTML(trav, idt){
  trav = trav || {};
  function escv(v){ return (typeof esc === "function") ? esc(v) : ""; }
  var dir = trav.directorMode === "canon" ? "原著档" : (trav.directorMode === "rewrite" ? "改命档" : "");
  var badge = '';
  if(dir) badge += '<div class="kvline"><span class="badge">' + dir + '</span></div>';
  if(!idt){
    return '<div class="card"><div class="name" style="font-size:calc(16px * var(--fs))">旅人</div>'
      + '<div class="meta">' + escv(trav.worldName || "") + ' · ' + escv(trav.anchorTitle || "") + '</div>'
      + '<div class="kv" style="margin-top:8px">你是玩家本人，以「旅人」的身份活在书中世界：初入此世，不是书中任何既有角色；书中人物各有其名与人生。</div>'
      + badge + '</div>';
  }
  var rows = [["姓名", idt.name || "旅人"], ["性别", idt.gender], ["年龄", idt.age], ["相貌", idt.looks],
    ["出身", idt.origin], ["性格", idt.traits], ["特长", idt.talent], ["当前处境", idt.situation]];
  var items = (idt.items || []).map(function(it){
    var nm = typeof it === "string" ? it : ((it && it.name) || "");
    if(!nm) return "";
    var det = typeof it === "string" ? "" : [(it.durability ? "耐久" + it.durability : ""),
      (it.uses != null ? "可用" + it.uses + "次" : "")].filter(Boolean).join(" ");
    return '<div class="kvline"><span class="kv">' + escv(nm) + '</span> <span class="dim">' + escv(det) + '</span></div>';
  }).join("") || '<div class="meta">空</div>';
  var hooks = (idt.hooks || []).map(function(h){ return '<div class="kvline">🔗 ' + escv(h) + '</div>'; }).join("");
  return '<div class="card">' + rows.filter(function(r){ return r[1]; }).map(function(r){
      return '<div class="kvline"><span class="kv">' + r[0] + '</span> ' + escv(r[1]) + '</div>';
    }).join("")
    + (idt.modern ? '<div class="kvline"><span class="badge">现代人直穿</span></div>' : "")
    + badge + '</div>'
    + '<h2 class="sec">携带物（身份）</h2><div class="card">' + items + '</div>'
    + (hooks ? '<h2 class="sec">关系钩子</h2><div class="card">' + hooks + '</div>' : "");
}
function applyIdentPreset(ix){
  var p = IDENT_PRESETS[ix]; if(!p) return;
  var d = getPreset(ix);
  window._idtDraft = d;
  try{
    if(typeof fillIdtForm === "function") fillIdtForm(d);
    else if(window.fillIdtForm) window.fillIdtForm(d);
    var cb = document.getElementById && document.getElementById("idModern"); if(cb) cb.checked = false;
    var wz = document.getElementById && document.getElementById("idWish"); if(wz) wz.value = p.label;
    if(typeof rpToast === "function") rpToast("已填入预设：" + p.label + "（可再改）");
  }catch(e){ if(typeof console !== "undefined") console.warn("[fusheng]", e && e.message || e); }
}
function addCompanion(travId, cardRef){
  cardRef = cardRef || {};
  var list = getCompanions(travId);
  var dup = list.some(function(c){ return c.name === cardRef.name; });
  if(dup) return {ok: true, dup: true, list: list};
  if(list.length >= 3) return {ok: false, reason: "小队已满（上限3人）", list: list};
  list.push({name: cardRef.name || "", runId: cardRef.runId || "", cardId: cardRef.cardId || "",
    talk: (cardRef.talk == null ? 50 : cardRef.talk)});
  lsSet(PARTY_PRE + travId, JSON.stringify(list));
  return {ok: true, list: list};
}
/* 原地更新队友字段（aibox P1）: 原先调 talk 要先删后加, 两次写盘且记录上的额外字段会被 addCompanion 的归一化丢掉 */
function updateCompanion(travId, name, patch){
  var list = getCompanions(travId);
  for(var i = 0; i < list.length; i++){
    if(list[i].name === name){ for(var k in (patch || {})) list[i][k] = patch[k]; lsSet(PARTY_PRE + travId, JSON.stringify(list)); return list[i]; }
  }
  return null;
}
function removeCompanion(travId, name){
  var list = getCompanions(travId).filter(function(c){ return c.name !== name; });
  lsSet(PARTY_PRE + travId, JSON.stringify(list));
  return list;
}

return {
  /* P1 */
  IDENT_FIELDS: IDENT_FIELDS,
  MODERN_ITEMS: MODERN_ITEMS, cloneItems: cloneItems, useItem: useItem,
  genIdentityFull: genIdentityFull, rerollField: rerollField,
  OOC_WORDS: OOC_WORDS, detectOoc: detectOoc, addOoc: addOoc,
  extractSeed: extractSeed, parseWorldBible: parseWorldBible, genWorldBible: genWorldBible,
  /* P2 */
  registerWorld: registerWorld, listWorlds: listWorlds, getWorld: getWorld,
  isekaiSession: isekaiSession, isekaiPrompt: isekaiPrompt,
  /* P3 */
  planParty: planParty, partyPrompt: partyPrompt,
  IDENT_PRESETS: IDENT_PRESETS, identPresetsHTML: identPresetsHTML, applyIdentPreset: applyIdentPreset,
  getPreset: getPreset, parseIdentityFields: parseIdentityFields,
  plotlinePresetChipsHTML: plotlinePresetChipsHTML, applyPlotlinePreset: applyPlotlinePreset,
  plotlineIdentityHTML: plotlineIdentityHTML, plotlineIdentityViewHTML: plotlineIdentityViewHTML,
  addCompanion: addCompanion, removeCompanion: removeCompanion, getCompanions: getCompanions, updateCompanion: updateCompanion,
};
})();
