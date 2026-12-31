/* RP_IMGLOOK：生图人物特征门控 / 「以后不画」排除状态 / 双人身高关系 / 提示词约束（纯函数，零依赖）。
 * 只做文本判定与状态拼装：无 DOM、无网络、无定时器。
 * 存储：nd_rp_img_excl_v1::<chatKey>（localStorage；不可用时静默降级为空状态）。
 * 接口通过 CommonJS module.exports 与 globalThis.RP_IMGLOOK 同时导出。 */
(function (root) {
  "use strict";

  /* ---------- 1. 特征表 ---------- */
  var TRAITS = [
    { id: "glasses", name: "眼镜", aliases: ["眼镜", "镜片", "戴镜"] },
    { id: "animal_ears", name: "兽耳", aliases: ["兽耳", "狐耳", "猫耳", "兔耳", "狼耳", "狗耳", "耳尖"] },
    { id: "tail", name: "尾巴", aliases: ["尾巴", "狐尾", "猫尾", "尾尖"] },
    { id: "horns", name: "角", aliases: ["犄角", "兽角", "龙角", "角"] },
    { id: "wings", name: "翅膀", aliases: ["翅膀", "羽翼", "翼"] },
    { id: "fangs", name: "獠牙", aliases: ["獠牙", "尖牙", "虎牙"] },
    { id: "heterochromia", name: "异瞳", aliases: ["异瞳", "异色瞳", "一蓝一金", "双色瞳"] }
  ];

  var TRAIT_IDS = TRAITS.map(function (t) { return t.id; });
  var TRAIT_NAMES = TRAITS.map(function (t) { return t.name; });

  var ALWAYS_RE = /一直|总是|始终|老是|从不摘|天生|本来就|常年/;
  var COND_RE = /才|时|平时不|偶尔|有时|工作时|看书时|出门时|战斗时|情绪激动|生气|高兴|害羞|紧张|变身|化形|夜里|白天|收着|藏着|收起|不常|很少/;

  var KNOWN_TRIGGERS = [
    "情绪激动", "看书", "工作", "变身", "化形", "战斗", "出门", "生气",
    "高兴", "害羞", "紧张", "夜里", "白天", "晚上", "读书", "学习",
    "上班", "游泳", "睡觉", "受伤", "下雨", "月圆", "独处", "约会",
    "见客", "施法", "飞行", "奔跑", "醒来", "吃饭", "洗澡"
  ];
  var STOP_TRIGGERS = {
    "平时": 1, "有时": 1, "暂时": 1, "此时": 1, "当时": 1, "随时": 1,
    "按时": 1, "定时": 1, "同时": 1, "及时": 1, "临时": 1, "平时不": 1,
    "这": 1, "那": 1, "有": 1, "在": 1, "每": 1, "当": 1, "平": 1
  };

  function pushUnique(arr, v) {
    if (v && arr.indexOf(v) < 0) arr.push(v);
  }

  function splitClauses(text) {
    return String(text == null ? "" : text)
      .replace(/\r/g, "\n")
      .split(/[\n；;。！!？?，,]+/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  function isNegatedAt(text, idx) {
    var pre = text.slice(Math.max(0, idx - 8), idx);
    return /(?:没有戴|不戴|没戴|未戴|不带|不配|不架|没有|并无|不是|并非|不具|无|没|非|别)(?:着|再|过)?$/.test(pre);
  }

  function hasPositiveAlias(clause, alias) {
    var idx = clause.indexOf(alias);
    while (idx >= 0) {
      if (!isNegatedAt(clause, idx)) return true;
      idx = clause.indexOf(alias, idx + alias.length);
    }
    return false;
  }

  function clauseHasBareHorn(clause) {
    if (/(?:角色|角度|角落|三角|主角|配角|视角|口角|嘴角)/.test(clause)) {
      var stripped = clause.replace(/(?:角色|角度|角落|三角|主角|配角|视角|口角|嘴角)/g, "");
      if (/(?:长出|露出|收起|探出|顶着|冒出|生有|长着)[^，,；;。]{0,6}角|角(?:尖)?(?:收起|露出|长出|探出)/.test(stripped)) return true;
      return false;
    }
    return /(?:长出|露出|收起|探出|顶着|冒出|生有|长着)[^，,；;。]{0,6}角|角(?:尖)?(?:收起|露出|长出|探出)/.test(clause);
  }

  function clauseHasTrait(traitId, clause) {
    var i, tr;
    for (i = 0; i < TRAITS.length; i++) {
      if (TRAITS[i].id === traitId) { tr = TRAITS[i]; break; }
    }
    if (!tr || !clause) return false;
    var aliases = tr.aliases || [];
    for (i = 0; i < aliases.length; i++) {
      if (hasPositiveAlias(clause, aliases[i])) {
        if (traitId === "horns") {
          /* 「角」字面不要单独靠别名表；由下方上下文分支处理 */
          if (aliases[i] === "角") continue;
        }
        return true;
      }
    }
    if (traitId === "animal_ears") {
      if (clause.indexOf("耳朵") >= 0 &&
        /收着|藏着|露出|竖起|垂下|冒出|长出|探出|抖动|动了动/.test(clause) &&
        !/(?:不|没|无|未)露出/.test(clause)) return true;
    }
    if (traitId === "horns") {
      if (clauseHasBareHorn(clause)) return true;
    }
    return false;
  }

  function cleanTrigger(raw) {
    var s = String(raw || "").trim();
    s = s.replace(/^(?:在|每当|一到|只有|只要|等到|每逢|到|当)/, "");
    s = s.replace(/^(?:她们|他们|它们|她|他|它|我|你)/, "");
    s = s.replace(/(?:的时候|时|之后|后|才)$/, "");
    s = s.trim();
    if (!s || STOP_TRIGGERS[s]) return "";
    return s;
  }

  function extractTriggers(clause) {
    var out = [];
    var i, w;
    for (i = 0; i < KNOWN_TRIGGERS.length; i++) {
      w = KNOWN_TRIGGERS[i];
      if (clause.indexOf(w) >= 0) pushUnique(out, w);
    }
    if (out.length) return out;
    var scrubbed = clause.replace(/平时|有时|暂时|此时|当时|随时|按时|定时|同时|及时|临时/g, "");
    var re = /([\u4e00-\u9fa5]{1,6}?)(?:的时候|之后|时|后|才)/g;
    var m;
    while ((m = re.exec(scrubbed))) {
      var t = cleanTrigger(m[1]);
      if (t && t.length <= 6) pushUnique(out, t);
    }
    return out;
  }

  /* ---------- 2. parseTraits ---------- */
  function parseTraits(text) {
    if (typeof text !== "string" || !text.trim()) return [];
    var clauses = splitClauses(text);
    var acc = {};
    clauses.forEach(function (clause) {
      var hasAlways = ALWAYS_RE.test(clause);
      var hasCond = !hasAlways && COND_RE.test(clause);
      TRAITS.forEach(function (tr) {
        if (!clauseHasTrait(tr.id, clause)) return;
        var ac = acc[tr.id];
        if (!ac) ac = acc[tr.id] = { always: false, triggers: [], condition: "", triggerClause: "", alwaysClause: "" };
        if (hasAlways) {
          ac.always = true;
          if (!ac.alwaysClause) ac.alwaysClause = clause;
        } else if (hasCond) {
          var ts = extractTriggers(clause);
          ts.forEach(function (t) { pushUnique(ac.triggers, t); });
          if (!ac.condition) ac.condition = clause;
          if (ts.length && !ac.triggerClause) ac.triggerClause = clause;
        } else {
          /* 无 always 词、无触发词：默认恒常特征 */
          ac.always = true;
          if (!ac.alwaysClause) ac.alwaysClause = clause;
        }
      });
    });
    var result = [];
    TRAITS.forEach(function (tr) {
      var ac = acc[tr.id];
      if (!ac) return;
      if (ac.always) {
        result.push({
          id: tr.id,
          name: tr.name,
          always: true,
          triggers: [],
          condition: ac.alwaysClause || ac.condition
        });
      } else {
        result.push({
          id: tr.id,
          name: tr.name,
          always: false,
          triggers: ac.triggers.slice(),
          condition: ac.triggerClause || ac.condition
        });
      }
    });
    return result;
  }

  /* ---------- 3. gateTraits ---------- */
  function resolveTraitId(x) {
    if (x && typeof x === "object") x = x.id || x.name;
    var s = String(x == null ? "" : x).trim();
    if (!s) return "";
    var i;
    for (i = 0; i < TRAITS.length; i++) {
      if (TRAITS[i].id === s || TRAITS[i].name === s) return TRAITS[i].id;
      if (TRAITS[i].aliases && TRAITS[i].aliases.indexOf(s) >= 0) return TRAITS[i].id;
    }
    return "";
  }

  function isTraitExplicit(trait, sceneText) {
    if (!trait || typeof sceneText !== "string" || !sceneText.trim()) return false;
    var id = typeof trait === "string" ? resolveTraitId(trait) : (trait.id || resolveTraitId(trait.name));
    if (!id) return false;
    var clauses = splitClauses(sceneText);
    for (var i = 0; i < clauses.length; i++) {
      if (clauseHasTrait(id, clauses[i])) return true;
    }
    return false;
  }

  function cloneTrait(t) {
    var out = {};
    if (!t || typeof t !== "object") return out;
    for (var k in t) {
      if (Object.prototype.hasOwnProperty.call(t, k)) out[k] = t[k];
    }
    out.triggers = Array.isArray(t.triggers) ? t.triggers.slice() : [];
    out.always = !!t.always;
    return out;
  }

  function gateTraits(traits, sceneText, opts) {
    var list = Array.isArray(traits) ? traits : [];
    var scene = typeof sceneText === "string" ? sceneText : "";
    var sceneLower = scene.toLowerCase();
    opts = opts || {};
    var exclInput = opts.excluded;
    if (typeof exclInput === "string") exclInput = [exclInput];
    if (!Array.isArray(exclInput)) exclInput = [];
    var exclMap = {};
    exclInput.forEach(function (x) {
      var id = resolveTraitId(x);
      if (id) exclMap[id] = true;
    });

    var active = [];
    var skipped = [];
    var explicit = [];
    list.forEach(function (t) {
      if (!t || typeof t !== "object") return;
      var id = t.id || resolveTraitId(t.name) || t.name || "";
      var name = t.name || id;
      var isExplicit = isTraitExplicit(t, scene);
      var isExcluded = !!(exclMap[id] || exclMap[resolveTraitId(id)] || exclMap[resolveTraitId(name)]);
      if (isExcluded) {
        if (isExplicit) {
          active.push(cloneTrait(t));
          pushUnique(explicit, id);
        } else {
          skipped.push({ id: id, name: name, reason: "excluded" });
        }
        return;
      }
      if (t.always) {
        active.push(cloneTrait(t));
        if (isExplicit) pushUnique(explicit, id);
        return;
      }
      var hitTrigger = false;
      var triggers = Array.isArray(t.triggers) ? t.triggers : [];
      for (var i = 0; i < triggers.length; i++) {
        var tg = String(triggers[i] || "").toLowerCase();
        if (tg && sceneLower.indexOf(tg) >= 0) { hitTrigger = true; break; }
      }
      if (isExplicit || hitTrigger) {
        active.push(cloneTrait(t));
        if (isExplicit) pushUnique(explicit, id);
      } else {
        skipped.push({ id: id, name: name, reason: "condition" });
      }
    });
    return { active: active, skipped: skipped, explicit: explicit };
  }

  /* ---------- 4. 「以后不画」排除状态（按聊天） ---------- */
  var PREFIX = "nd_rp_img_excl_v1::";

  function exclKey(chatKey) {
    return PREFIX + String(chatKey == null ? "" : chatKey);
  }

  function emptyState() {
    return { version: 1, byName: {}, updatedAt: "" };
  }

  function isTraitId(id) {
    return typeof id === "string" && TRAIT_IDS.indexOf(id) >= 0;
  }

  function personKey(name) {
    return String(name == null ? "" : name).trim();
  }

  function normalizeState(state) {
    var out = emptyState();
    if (!state || typeof state !== "object") return out;
    if (state.byName && typeof state.byName === "object") {
      Object.keys(state.byName).forEach(function (rawName) {
        var name = personKey(rawName);
        if (!name) return;
        var arr = state.byName[rawName];
        if (!Array.isArray(arr)) return;
        var clean = [];
        arr.forEach(function (id) {
          if (isTraitId(id) && clean.indexOf(id) < 0) clean.push(id);
        });
        out.byName[name] = clean;
      });
    }
    if (typeof state.updatedAt === "string") out.updatedAt = state.updatedAt;
    return out;
  }

  function loadExcl(chatKey) {
    try {
      if (typeof localStorage === "undefined" || !localStorage) return emptyState();
      var raw = localStorage.getItem(exclKey(chatKey));
      if (!raw) return emptyState();
      return normalizeState(JSON.parse(raw));
    } catch (e) {
      var failed = emptyState();
      failed.readFailed = true;
      return failed;
    }
  }

  function saveExcl(chatKey, state) {
    if(state && state.readFailed) throw Error('排除设置读取失败，未覆盖原数据');
    /* 保存前再核验底层，避免 toggle/normalize 丢失失败标记后覆盖坏串。 */
    if(typeof localStorage === 'undefined' || !localStorage) throw Error('排除设置存储不可用');
    var previous = localStorage.getItem(exclKey(chatKey));
    if(previous) JSON.parse(previous);
    var clean = normalizeState(state);
    clean.updatedAt = new Date().toISOString();
    localStorage.setItem(exclKey(chatKey), JSON.stringify(clean));
    return clean;
  }

  function clearExcl(chatKey) {
    try {
      if (typeof localStorage !== "undefined" && localStorage) {
        localStorage.removeItem(exclKey(chatKey));
      }
    } catch (e) { /* 静默降级 */ }
    return emptyState();
  }

  function excludedFor(state, name) {
    var clean = normalizeState(state);
    var key = personKey(name);
    if (!key || !clean.byName[key]) return [];
    return clean.byName[key].slice();
  }

  function toggleExcluded(state, name, traitId) {
    var clean = normalizeState(state);
    var key = personKey(name);
    if (!key || !isTraitId(traitId)) return clean;
    var arr = (clean.byName[key] || []).slice();
    var idx = arr.indexOf(traitId);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(traitId);
    if (arr.length) clean.byName[key] = arr;
    else delete clean.byName[key];
    return clean;
  }

  function setExcluded(state, name, traitIds) {
    var clean = normalizeState(state);
    var key = personKey(name);
    if (!key) return clean;
    var out = [];
    if (Array.isArray(traitIds)) {
      traitIds.forEach(function (id) {
        if (isTraitId(id) && out.indexOf(id) < 0) out.push(id);
      });
    }
    clean.byName[key] = out;
    return clean;
  }

  function restoreExcluded(state, name) {
    var clean = normalizeState(state);
    var key = personKey(name);
    if (key) delete clean.byName[key];
    return clean;
  }

  function hasExcluded(state, name, traitId) {
    var clean = normalizeState(state);
    if (traitId !== undefined) {
      var key = personKey(name);
      if (!key) return false;
      return (clean.byName[key] || []).indexOf(traitId) >= 0;
    }
    if (name !== undefined && name !== null) {
      var k2 = personKey(name);
      return !!(k2 && clean.byName[k2] && clean.byName[k2].length > 0);
    }
    return Object.keys(clean.byName).some(function (k) {
      return clean.byName[k] && clean.byName[k].length > 0;
    });
  }

  /* ---------- 5. 身高关系 ---------- */
  var CN_MODS = "(?:仍然|仍旧|依然|还是|终于|现在|今天|目前|如今|已经|平时|一向|向来|其实|确实|居然|竟然|也|都|还|却|倒|可|又|再|一直|从小|本来就|更|要)*";
  var CN_DIFF = "(半个头|半头|一个头|一头|两个头|两头|1个头|\\d+\\s*个头|几\\s*个头|(?:几|\\d+(?:\\.\\d+)?)\\s*(?:厘米|公分|cm|CM))";
  var EN_DIFF = "(half\\s+a\\s+head|half\\s+head|a\\s+head|one\\s+head|two\\s+heads|(?:几|\\d+(?:\\.\\d+)?)\\s*(?:cm|厘米|公分))";

  var CN_PRONOUNS = ["她", "他", "它", "她们", "他们", "它们", "我", "你", "您", "我们", "你们", "咱们", "这", "那", "谁", "大家", "别人", "自己", "对方", "彼此"];
  var EN_PRONOUNS = ["he", "she", "him", "her", "they", "them", "it", "we", "us", "you", "i", "his", "hers", "their", "our", "your", "my", "me", "this", "that", "these", "those"];

  function escapeRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function sortNamesDesc(names) {
    return names.map(function (n) { return String(n); }).filter(Boolean).sort(function (a, b) {
      return b.length - a.length || (a < b ? -1 : a > b ? 1 : 0);
    });
  }

  function canonicalName(names, captured, caseInsensitive) {
    var i;
    if (caseInsensitive) {
      for (i = 0; i < names.length; i++) {
        if (String(names[i]).toLowerCase() === String(captured).toLowerCase()) return names[i];
      }
    } else {
      for (i = 0; i < names.length; i++) {
        if (String(names[i]) === String(captured)) return names[i];
      }
    }
    return captured;
  }

  function normalizeDiff(raw) {
    if (raw == null) return "";
    var s = String(raw).trim().replace(/\s+/g, "");
    if (!s) return "";
    if (s === "半头") return "半个头";
    if (s === "一头") return "一个头";
    if (s === "两头") return "两个头";
    var m = /^(几|\d+(?:\.\d+)?)(?:cm|CM|厘米|公分)$/.exec(s);
    if (m) return m[1] + "厘米";
    return s;
  }

  function diffUnit(diff) {
    if (!diff) return "";
    if (/头$/.test(diff)) return "头";
    if (/厘米$/.test(diff)) return "厘米";
    return "";
  }

  function readCnDiff(rest) {
    var s = String(rest || "");
    var trimmed = s.replace(/^\s+/, "");
    var ws = s.length - trimmed.length;
    if (/^(?:马尾|跟鞋|高跟)/.test(trimmed)) return { invalid: true };
    if (/^(?:工资|薪水|收入|薪资|奖金)/.test(trimmed)) return { invalid: true };
    if (/^(?:一截|一点|一点点|半截|一大截)\s*(?:工资|薪水|收入|薪资|奖金|钱)/.test(trimmed)) return { invalid: true };
    var re = new RegExp("^" + CN_DIFF);
    var dm = re.exec(trimmed);
    if (!dm) {
      return { invalid: false, diff: "", unit: "", consumed: 0 };
    }
    var norm = normalizeDiff(dm[1]);
    return {
      invalid: false,
      diff: norm,
      unit: diffUnit(norm),
      consumed: ws + dm[1].length
    };
  }

  function cnPronoun(s) {
    return CN_PRONOUNS.indexOf(String(s)) >= 0;
  }

  function enPronoun(s) {
    return EN_PRONOUNS.indexOf(String(s).toLowerCase()) >= 0;
  }

  function collectCnCandidates(text, names, provided) {
    var out = [];
    var re;
    if (provided) {
      var alt = sortNamesDesc(names).map(escapeRe).join("|");
      if (!alt) return out;
      re = new RegExp("(" + alt + ")\\s*" + CN_MODS + "\\s*比\\s*" + CN_MODS + "\\s*(" + alt + ")\\s*" + CN_MODS + "\\s*(高出|高上|高了|高|矮了|矮上|矮)", "g");
    } else {
      re = new RegExp("(?:^|[\\s，,。；;！!？?：:])" +
        "([\\u4e00-\\u9fa5A-Za-z][\\u4e00-\\u9fa5A-Za-z0-9]{0,3}?)\\s*" + CN_MODS + "\\s*比\\s*" +
        CN_MODS + "\\s*([\\u4e00-\\u9fa5A-Za-z][\\u4e00-\\u9fa5A-Za-z0-9]{0,3}?)\\s*" +
        CN_MODS + "\\s*(高出|高上|高了|高|矮了|矮上|矮)", "g");
    }
    var m;
    while ((m = re.exec(text))) {
      var rawA = m[1], rawB = m[2], dir = m[3];
      var a = provided ? canonicalName(names, rawA, false) : rawA;
      var b = provided ? canonicalName(names, rawB, false) : rawB;
      if (!provided && (cnPronoun(a) || cnPronoun(b))) continue;
      if (!a || !b || a === b) continue;
      var end = re.lastIndex;
      var rest = text.slice(end);
      var d = readCnDiff(rest);
      if (d.invalid) continue;
      var lead = m[0].indexOf(rawA);
      if (lead < 0) lead = 0;
      var raw = m[0].slice(lead) + (d.consumed ? rest.slice(0, d.consumed) : "");
      out.push({
        index: m.index + lead,
        rel: {
          a: a,
          b: b,
          delta: /^矮/.test(dir) ? "shorter" : "taller",
          diff: d.diff,
          unit: d.unit,
          raw: raw.trim()
        }
      });
    }
    return out;
  }

  function collectEnCandidates(text, names, provided) {
    var out = [];
    var alt;
    if (provided) {
      alt = sortNamesDesc(names).map(escapeRe).join("|");
      if (!alt) return out;
    } else {
      alt = "[A-Za-z][A-Za-z0-9_.'-]{0,30}";
    }
    var re = new RegExp(
      "(?:^|[^A-Za-z])(" + alt + ")(?![A-Za-z])\\s+(?:is\\s+)?" +
      "(?:(?:" + EN_DIFF + ")\\s+)?" +
      "(taller|shorter)\\s+than\\s+" +
      "(" + alt + ")(?![A-Za-z])" +
      "(?:\\s+by\\s+(?:" + EN_DIFF + "))?",
      "gi"
    );
    var m;
    while ((m = re.exec(text))) {
      var rawA = m[1], rawB = m[4], dir = String(m[3] || "").toLowerCase();
      var diffRaw = m[2] || m[5] || "";
      var a = provided ? canonicalName(names, rawA, true) : rawA;
      var b = provided ? canonicalName(names, rawB, true) : rawB;
      if (!provided && (enPronoun(a) || enPronoun(b))) continue;
      if (!a || !b || a === b) continue;
      var norm = normalizeDiff(diffRaw);
      var lead = m[0].indexOf(rawA);
      if (lead < 0) lead = 0;
      out.push({
        index: m.index + lead,
        rel: {
          a: a,
          b: b,
          delta: dir === "shorter" ? "shorter" : "taller",
          diff: norm,
          unit: diffUnit(norm),
          raw: m[0].slice(lead).trim()
        }
      });
    }
    return out;
  }

  function parseHeightRelation(text, names) {
    if (typeof text !== "string" || !text.trim()) return null;
    var provided = Array.isArray(names) && names.length > 0;
    var list = provided ? names.map(function (n) { return String(n); }).filter(Boolean) : [];
    if (provided) { provided = list.length > 0; names = list; }
    var cands = [];
    cands = cands.concat(collectCnCandidates(text, names, provided));
    cands = cands.concat(collectEnCandidates(text, names, provided));
    if (!cands.length) return null;
    cands.sort(function (x, y) { return x.index - y.index; });
    return cands[0].rel;
  }

  function heightConstraint(rel) {
    if (!rel || typeof rel !== "object") return "";
    var a = rel.a, b = rel.b;
    if (!a || !b) return "";
    var dir = rel.delta === "shorter" ? "矮" : (rel.delta === "taller" ? "高" : "");
    if (!dir) return "";
    if (rel.diff) {
      return "双人身高关系：" + a + "比" + b + dir + rel.diff + "（保持该相对身高，勿反转或忽视）";
    }
    return "双人身高关系：" + a + "比" + b + dir + "（只按方向，未指定差距，不要自行写成半个头/一个头）";
  }

  function heightForScene(text, present) {
    if (!Array.isArray(present) || present.length === 0) return null;
    var names = present.map(function (n) { return String(n); }).filter(Boolean);
    if (!names.length) return null;
    var rel = parseHeightRelation(text, names);
    if (!rel) return null;
    if (names.indexOf(rel.a) < 0 || names.indexOf(rel.b) < 0) return null;
    return rel;
  }

  /* ---------- 6. promptConstraint ---------- */
  function promptConstraint(names, appearanceMap, sceneText, exclusionsByPerson) {
    var nameList = Array.isArray(names) ? names.map(function (n) { return String(n); }).filter(Boolean) : [];
    var appMap = appearanceMap && typeof appearanceMap === "object" ? appearanceMap : {};
    var scene = typeof sceneText === "string" ? sceneText : "";
    var exclMap = {};
    if (exclusionsByPerson && typeof exclusionsByPerson === "object") {
      if (exclusionsByPerson.byName && typeof exclusionsByPerson.byName === "object") {
        exclMap = exclusionsByPerson.byName;
      } else {
        exclMap = exclusionsByPerson;
      }
    }

    var activeParts = [];
    var skippedParts = [];
    var noExtraNames = [];
    var i, name;
    for (i = 0; i < nameList.length; i++) {
      name = nameList[i];
      var appearance = appMap[name] == null ? "" : String(appMap[name]);
      var traits = parseTraits(appearance);
      if (!traits.length) continue;
      var exclusions = exclMap[name];
      if (typeof exclMap[name] === "undefined") exclusions = [];
      if (!Array.isArray(exclusions)) exclusions = [];
      var gate = gateTraits(traits, scene, { excluded: exclusions });
      if (gate.active.length) {
        activeParts.push(name + "=" + gate.active.map(function (t) { return t.name || t.id; }).join("、"));
      }
      if (gate.skipped.length) {
        var byReason = { condition: [], excluded: [] };
        gate.skipped.forEach(function (s) {
          var label = s.reason === "excluded" ? "excluded" : "condition";
          byReason[label].push(s.name || s.id);
        });
        var segs = [];
        if (byReason.condition.length) segs.push(byReason.condition.join("、") + "（正文未写到）");
        if (byReason.excluded.length) segs.push(byReason.excluded.join("、") + "（已设以后不画）");
        skippedParts.push(name + "=" + segs.join("，"));
      }
      if (!gate.active.length && gate.skipped.length &&
        gate.skipped.every(function (s) { return s.reason === "excluded"; })) {
        noExtraNames.push(name);
      }
    }

    var lines = [];
    if (activeParts.length) {
      lines.push("本轮人物特征显现：" + activeParts.join("；") +
        "（仅此，不要额外添加未列出的" + TRAIT_NAMES.join("/") + "）");
    }
    if (skippedParts.length) {
      lines.push("本轮不画特征：" + skippedParts.join("；"));
    }
    if (noExtraNames.length) {
      noExtraNames.forEach(function (n) {
        lines.push("本轮不要给 " + n + " 添加任何附加特征");
      });
    }
    var rel = heightForScene(scene, nameList);
    if (rel) {
      var hc = heightConstraint(rel);
      if (hc) lines.push(hc);
    }
    if (!lines.length) return "";
    var out = lines.join("\n");
    if (out.length > 600) out = out.slice(0, 600);
    return out;
  }

  var api = {
    TRAITS: TRAITS,
    parseTraits: parseTraits,
    gateTraits: gateTraits,
    isTraitExplicit: isTraitExplicit,
    PREFIX: PREFIX,
    exclKey: exclKey,
    loadExcl: loadExcl,
    saveExcl: saveExcl,
    clearExcl: clearExcl,
    excludedFor: excludedFor,
    toggleExcluded: toggleExcluded,
    setExcluded: setExcluded,
    restoreExcluded: restoreExcluded,
    hasExcluded: hasExcluded,
    parseHeightRelation: parseHeightRelation,
    normalizeDiff: normalizeDiff,
    heightConstraint: heightConstraint,
    heightForScene: heightForScene,
    promptConstraint: promptConstraint
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof globalThis !== "undefined") globalThis.RP_IMGLOOK = api;
  else if (root) root.RP_IMGLOOK = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
