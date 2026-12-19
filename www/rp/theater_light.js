/* RP_THEATER_LIGHT — 自有轻量视觉小说「小剧场」纯函数原型模块（UMD/CommonJS，globalThis.RP_THEATER_LIGHT）。
 * 净室原创：只用受控 JSON 对象描述固定舞台的一幕，不解析 HTML / CSS / 脚本 / 链接。
 *
 * 数据协议（模型只输出一个 JSON 对象，不接受未知字段语义）：
 *   {
 *     "scene": "场景名（字符串，≤60 字）",
 *     "sprite": "角色名（字符串，≤40 字）",
 *     "expression": "calm|happy|angry|sad|shy|surprised",
 *     "text": "对白或旁白（字符串，≤600 字）",
 *     "choices": [{"id":"短id（≤24 字，唯一）","text":"选项文字（≤60 字）"}],
 *     "next": "可选推进提示（≤80 字，仅校验，不进入归一化结果）"
 *   }
 * 约定：text 必填；scene/sprite/expression 缺省分别回落到「小剧场/旁白/calm」；
 * choices 最多 4 项；字符串只当纯文本，标签会被剥离并截断；未知字段被丢弃。
 * 注意：这是独立小剧场原型，不写主线、不碰存档/记忆/聊天历史，也不引用其它模块私有数据。
 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(typeof globalThis !== "undefined") globalThis.RP_THEATER_LIGHT = api;
  else if(root) root.RP_THEATER_LIGHT = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";

  var PROTOCOL_VERSION = 1;
  var EXPRESSIONS = ["calm", "happy", "angry", "sad", "shy", "surprised"];
  var MAX_SCENE = 60;
  var MAX_SPRITE = 40;
  var MAX_TEXT = 600;
  var MAX_CHOICE_TEXT = 60;
  var MAX_CHOICES = 4;
  var MAX_ID = 24;
  var MAX_NEXT = 80;
  var MAX_HISTORY = 20;
  var MAX_RAW = 120000;
  var MAX_CARD_DESC = 500;
  var MAX_HISTORY_CHARS = 1200;
  var FORBIDDEN = {"__proto__": 1, "constructor": 1, "prototype": 1};

  function _str(v){ return v == null ? "" : String(v); }
  function _has(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
  function _isObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }

  /* 纯文本清洗：去掉控制字符、整段脚本/样式与所有标签；换行归一；按上限截断。 */
  function _clean(v, max){
    if(typeof v !== "string") return "";
    var s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
    s = s.replace(/<\s*(script|style|iframe|object|embed|svg|template)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "");
    s = s.replace(/<\s*\/?\s*[a-zA-Z][^>]*>/g, "");
    s = s.replace(/\r\n?/g, "\n").trim();
    if(max > 0 && s.length > max) s = s.slice(0, max);
    return s;
  }

  function _normChoice(item, index, seen){
    if(!_isObj(item)) return null;
    var text = _clean(item.text, MAX_CHOICE_TEXT);
    if(!text) return null;
    var id = _clean(item.id, MAX_ID).replace(/\s+/g, "_");
    if(!id) id = "c" + (index + 1);
    if(seen[id]) return null;
    seen[id] = 1;
    return {id: id, text: text};
  }

  /* 宽松归一化：丢弃未知字段、截断超长、非法表情回落 calm；没有有效 text 返回 null。不修改入参。 */
  function normalizeStageJson(input){
    try{
      if(!_isObj(input)) return null;
      var text = _clean(input.text, MAX_TEXT);
      if(!text) return null;
      var scene = _clean(input.scene, MAX_SCENE) || "小剧场";
      var sprite = _clean(input.sprite, MAX_SPRITE) || "旁白";
      var expression = _clean(input.expression, 20);
      if(EXPRESSIONS.indexOf(expression) < 0) expression = "calm";
      var choices = [];
      if(Array.isArray(input.choices)){
        var seen = {};
        for(var i = 0; i < input.choices.length && choices.length < MAX_CHOICES; i++){
          var c = _normChoice(input.choices[i], i, seen);
          if(c) choices.push(c);
        }
      }
      return {
        scene: scene,
        sprite: sprite,
        expression: expression,
        text: text,
        choices: choices
      };
    }catch(e){ return null; }
  }

  /* 严格校验：返回 {ok, errors}；未知字段忽略（由归一化丢弃），类型/枚举/上限错误列出。不抛异常。 */
  function validateStageJson(input){
    var errors = [];
    try{
      if(!_isObj(input)) return {ok: false, errors: ["舞台数据必须是 JSON 对象"]};
      var keys = Object.keys(input);
      for(var ki = 0; ki < keys.length; ki++){
        if(FORBIDDEN[keys[ki]]) errors.push("禁止的字段: " + keys[ki]);
      }
      if(!_has(input, "text")) errors.push("text 缺失");
      else if(typeof input.text !== "string") errors.push("text 必须是字符串");
      else {
        var txt = _clean(input.text, 0);
        if(!txt) errors.push("text 不能为空");
        else if(txt.length > MAX_TEXT) errors.push("text 超过 " + MAX_TEXT + " 字");
      }
      if(_has(input, "scene")){
        if(typeof input.scene !== "string") errors.push("scene 必须是字符串");
        else if(_clean(input.scene, 0).length > MAX_SCENE) errors.push("scene 超过 " + MAX_SCENE + " 字");
      }
      if(_has(input, "sprite")){
        if(typeof input.sprite !== "string") errors.push("sprite 必须是字符串");
        else if(_clean(input.sprite, 0).length > MAX_SPRITE) errors.push("sprite 超过 " + MAX_SPRITE + " 字");
      }
      if(_has(input, "expression")){
        if(typeof input.expression !== "string" ||
           EXPRESSIONS.indexOf(_clean(input.expression, 20)) < 0){
          errors.push("expression 必须是 " + EXPRESSIONS.join("|") + " 之一");
        }
      }
      if(_has(input, "next")){
        if(typeof input.next !== "string") errors.push("next 必须是字符串");
        else if(_clean(input.next, 0).length > MAX_NEXT) errors.push("next 超过 " + MAX_NEXT + " 字");
      }
      if(_has(input, "choices")){
        if(!Array.isArray(input.choices)) errors.push("choices 必须是数组");
        else {
          if(input.choices.length > MAX_CHOICES) errors.push("choices 最多 " + MAX_CHOICES + " 项");
          var seenIds = {};
          for(var j = 0; j < input.choices.length; j++){
            var it = input.choices[j];
            if(!_isObj(it)){ errors.push("choices[" + j + "] 必须是对象"); continue; }
            var ikeys = Object.keys(it);
            for(var ik = 0; ik < ikeys.length; ik++){
              if(FORBIDDEN[ikeys[ik]]) errors.push("choices[" + j + "] 禁止的字段: " + ikeys[ik]);
            }
            if(typeof it.text !== "string" || !_clean(it.text, 0)){
              errors.push("choices[" + j + "].text 必须是非空字符串");
            } else if(_clean(it.text, 0).length > MAX_CHOICE_TEXT){
              errors.push("choices[" + j + "].text 超过 " + MAX_CHOICE_TEXT + " 字");
            }
            if(_has(it, "id")){
              if(typeof it.id !== "string") errors.push("choices[" + j + "].id 必须是字符串");
              else if(_clean(it.id, 0).length > MAX_ID) errors.push("choices[" + j + "].id 超过 " + MAX_ID + " 字");
              else {
                var idv = _clean(it.id, MAX_ID).replace(/\s+/g, "_");
                if(idv && seenIds[idv]) errors.push("choices id 重复: " + idv);
                if(idv) seenIds[idv] = 1;
              }
            }
          }
        }
      }
    }catch(e){
      errors.push("校验异常");
    }
    return {ok: errors.length === 0, errors: errors};
  }

  /* 严格解析单个对象：未知字段忽略；类型/枚举错误返回 null；字符串截断、choices 超过 4 截断。 */
  function _strictObject(obj){
    if(!_isObj(obj)) return null;
    if(typeof obj.text !== "string") return null;
    var text = _clean(obj.text, MAX_TEXT);
    if(!text) return null;
    var scene = "";
    if(obj.scene !== undefined){
      if(typeof obj.scene !== "string") return null;
      scene = _clean(obj.scene, MAX_SCENE);
    }
    var sprite = "";
    if(obj.sprite !== undefined){
      if(typeof obj.sprite !== "string") return null;
      sprite = _clean(obj.sprite, MAX_SPRITE);
    }
    var expression = "calm";
    if(obj.expression !== undefined){
      if(typeof obj.expression !== "string") return null;
      expression = _clean(obj.expression, 20);
      if(EXPRESSIONS.indexOf(expression) < 0) return null;
    }
    if(obj.next !== undefined && typeof obj.next !== "string") return null;
    var rawChoices = [];
    if(obj.choices !== undefined){
      if(!Array.isArray(obj.choices)) return null;
      var lim = obj.choices.length > MAX_CHOICES ? MAX_CHOICES : obj.choices.length;
      for(var c = 0; c < lim; c++){
        var item = obj.choices[c];
        if(!_isObj(item)) return null;
        if(typeof item.text !== "string" || !_clean(item.text, MAX_CHOICE_TEXT)) return null;
        if(item.id !== undefined && typeof item.id !== "string") return null;
        rawChoices.push({id: item.id, text: _clean(item.text, MAX_CHOICE_TEXT)});
      }
    }
    var norm = normalizeStageJson({
      scene: scene,
      sprite: sprite,
      expression: expression,
      text: text,
      choices: rawChoices
    });
    if(!norm) return null;
    return norm;
  }

  function _tryParse(candidate){
    if(typeof candidate !== "string") return null;
    var c = candidate.replace(/^\uFEFF/, "").trim();
    if(!c || c.charAt(0) !== "{") return null;
    var parsed;
    try{ parsed = JSON.parse(c); }catch(e){ return null; }
    return _strictObject(parsed);
  }

  /* 从字符串中扫描平衡的 {...} 候选（尊重 JSON 字符串内的括号/转义）。 */
  function _scanObjects(s, limit){
    var out = [];
    for(var i = 0; i < s.length && out.length < limit; i++){
      if(s.charAt(i) !== "{") continue;
      var depth = 0, inStr = false, quote = "", esc = false, closed = false;
      for(var j = i; j < s.length; j++){
        var ch = s.charAt(j);
        if(inStr){
          if(esc) esc = false;
          else if(ch === "\\") esc = true;
          else if(ch === quote) inStr = false;
          continue;
        }
        if(ch === '"'){ inStr = true; quote = ch; continue; }
        if(ch === "{") depth++;
        else if(ch === "}"){
          depth--;
          if(depth === 0){
            out.push(s.slice(i, j + 1));
            i = j;
            closed = true;
            break;
          }
        }
      }
      if(!closed) continue;
    }
    return out;
  }

  /* 从纯 JSON / ```json 围栏 / 首尾杂字中提取并严格校验；坏 JSON、非法协议返回 null；绝不抛异常。 */
  function parseStageReply(raw){
    try{
      if(typeof raw !== "string") return null;
      var s = raw.replace(/^\uFEFF/, "");
      if(!s.trim()) return null;
      if(s.length > MAX_RAW) s = s.slice(0, MAX_RAW);
      var candidates = [];
      var fenceRe = /```(?:json)?[ \t]*\r?\n?([\s\S]*?)```/gi;
      var m;
      while((m = fenceRe.exec(s)) !== null && candidates.length < 4){
        if(m[1] && m[1].trim()) candidates.push(m[1].trim());
      }
      var trimmed = s.trim();
      if(trimmed.charAt(0) === "{") candidates.push(trimmed);
      var scanned = _scanObjects(s, 4);
      for(var i = 0; i < scanned.length; i++) candidates.push(scanned[i]);
      for(var k = 0; k < candidates.length; k++){
        var got = _tryParse(candidates[k]);
        if(got) return got;
      }
      return null;
    }catch(e){
      return null;
    }
  }

  function _snapshot(current, step, choice){
    return {
      step: step,
      scene: current.scene,
      sprite: current.sprite,
      expression: current.expression,
      text: current.text,
      choice: choice ? {id: choice.id, text: choice.text} : null
    };
  }

  function _validState(state){
    return _isObj(state) && _isObj(state.current) && Array.isArray(state.history) &&
      typeof state.step === "number" && isFinite(state.step);
  }

  function _copyChoices(choices){
    if(!Array.isArray(choices)) return [];
    var out = [];
    for(var i = 0; i < choices.length; i++){
      var c = choices[i];
      if(_isObj(c)) out.push({id: String(c.id), text: String(c.text)});
    }
    return out;
  }

  function initialStage(stage){
    var norm = normalizeStageJson(stage);
    if(!norm) return null;
    return {step: 0, history: [], current: norm, closed: false};
  }

  var DEMO_STAGE = {
    scene: "雨夜旧书店",
    sprite: "林晚",
    expression: "calm",
    text: "雨点敲在玻璃窗上。她把伞收好，抬头看向你：「这么晚还来淘书？」",
    choices: [
      {id: "rain", text: "顺着她的话聊起雨夜"},
      {id: "book", text: "问柜台那本旧书"}
    ]
  };

  function demoStage(){
    return initialStage(DEMO_STAGE);
  }

  /* 纯函数状态机：actions = advance / choice / setExpression / close。
   * state = {step, history(≤MAX_HISTORY), current, closed}；非法 action 返回原 state（===）。 */
  function reduceStage(state, action){
    try{
      if(!_validState(state) || !_isObj(action)) return state;
      var type = action.type;
      if(type !== "advance" && type !== "choice" && type !== "setExpression" && type !== "close") return state;
      if(state.closed) return state;
      var cur = state.current;
      if(type === "close"){
        return {
          step: state.step,
          history: state.history.slice(),
          current: {
            scene: cur.scene,
            sprite: cur.sprite,
            expression: cur.expression,
            text: cur.text,
            choices: _copyChoices(cur.choices)
          },
          closed: true
        };
      }
      if(type === "setExpression"){
        var expr = action.expression;
        if(typeof expr !== "string" || EXPRESSIONS.indexOf(expr) < 0) return state;
        return {
          step: state.step,
          history: state.history.slice(),
          current: {
            scene: cur.scene,
            sprite: cur.sprite,
            expression: expr,
            text: cur.text,
            choices: _copyChoices(cur.choices)
          },
          closed: false
        };
      }
      if(type === "advance"){
        var nextCur = {
          scene: cur.scene,
          sprite: cur.sprite,
          expression: cur.expression,
          text: cur.text,
          choices: _copyChoices(cur.choices)
        };
        if(_has(action, "stage") && action.stage !== undefined && action.stage !== null){
          var normAdv = normalizeStageJson(action.stage);
          if(!normAdv) return state;
          nextCur = normAdv;
        }
        var hist = state.history.slice();
        hist.push(_snapshot(cur, state.step, null));
        if(hist.length > MAX_HISTORY) hist = hist.slice(hist.length - MAX_HISTORY);
        return {
          step: state.step + 1,
          history: hist,
          current: nextCur,
          closed: false
        };
      }
      if(type === "choice"){
        var id = action.id != null ? action.id : action.choiceId;
        if(id == null || (typeof id !== "string" && typeof id !== "number")) return state;
        var choices = Array.isArray(cur.choices) ? cur.choices : [];
        var found = null;
        for(var i = 0; i < choices.length; i++){
          if(choices[i] && String(choices[i].id) === String(id)){ found = choices[i]; break; }
        }
        if(!found) return state;
        var chosen = {id: String(found.id), text: String(found.text)};
        var nextChoiceCur;
        if(_has(action, "stage") && action.stage !== undefined && action.stage !== null){
          var normChoice = normalizeStageJson(action.stage);
          if(!normChoice) return state;
          nextChoiceCur = normChoice;
        } else {
          nextChoiceCur = {
            scene: cur.scene,
            sprite: cur.sprite,
            expression: cur.expression,
            text: cur.text,
            choices: []
          };
        }
        var hist2 = state.history.slice();
        hist2.push(_snapshot(cur, state.step, chosen));
        if(hist2.length > MAX_HISTORY) hist2 = hist2.slice(hist2.length - MAX_HISTORY);
        return {
          step: state.step + 1,
          history: hist2,
          current: nextChoiceCur,
          closed: false
        };
      }
    }catch(e){}
    return state;
  }

  function _cardContext(card){
    if(!_isObj(card)) return "";
    var lines = [];
    var name = _clean(_str(card.name != null ? card.name : card.title), MAX_SPRITE);
    if(name) lines.push("角色：" + name);
    var desc = card.description;
    if(!desc && _isObj(card.fields)){
      if(card.fields.core_identity) desc = card.fields.core_identity;
      else if(card.fields.background) desc = card.fields.background;
    }
    desc = _clean(_str(desc), MAX_CARD_DESC);
    if(desc) lines.push("设定：" + desc);
    return lines.join("\n");
  }

  function _historyContext(history){
    var entries = [];
    var current = null;
    if(Array.isArray(history)) entries = history;
    else if(_isObj(history)){
      if(Array.isArray(history.history)) entries = history.history;
      if(_isObj(history.current)) current = history.current;
    }
    var lines = [];
    for(var i = 0; i < entries.length; i++){
      var e = entries[i];
      if(!_isObj(e)) continue;
      var seg = "";
      if(e.choice && e.choice.text) seg = "玩家选择：" + _clean(e.choice.text, MAX_CHOICE_TEXT) + "；";
      var txt = _clean(e.text, 200);
      if(seg || txt) lines.push((seg + txt).slice(0, 240));
    }
    if(current){
      if(current.scene) lines.push("当前场景：" + _clean(current.scene, MAX_SCENE));
      if(current.sprite) lines.push("当前角色：" + _clean(current.sprite, MAX_SPRITE));
      if(current.text) lines.push("当前台词：" + _clean(current.text, 200));
    }
    var out = lines.join("\n");
    if(out.length > MAX_HISTORY_CHARS) out = out.slice(out.length - MAX_HISTORY_CHARS);
    return out;
  }

  /* 生成只要求模型输出协议 JSON 的对话消息；纯函数，不读写任何存储/历史。 */
  function buildStageMessages(card, history, opts){
    var o = _isObj(opts) ? opts : {};
    var system = "这是独立小剧场（轻量视觉小说原型），不影响正史；只演这一场戏，不改动主线与存档。\n"
      + "你只输出一个 JSON 对象，不要输出解释、标题、代码围栏或 HTML。字段固定：\n"
      + '{"scene":"场景名","sprite":"角色名","expression":"calm|happy|angry|sad|shy|surprised","text":"对白或旁白","choices":[{"id":"短id","text":"选项文字"}]}\n'
      + "约束：scene≤" + MAX_SCENE + "字，sprite≤" + MAX_SPRITE + "字，text≤" + MAX_TEXT + "字；"
      + "expression 只能取 calm、happy、angry、sad、shy、surprised 之一；"
      + "choices 给 2–4 项（无选项时给空数组），每项 id 唯一且简短、text≤" + MAX_CHOICE_TEXT + "字；"
      + "不要输出未知字段；所有内容都是纯文本，不要写脚本、样式或链接。";
    var cardCtx = _cardContext(card);
    if(cardCtx) system += "\n\n【角色卡摘要】\n" + cardCtx;
    var histCtx = _historyContext(history);
    if(histCtx) system += "\n\n【已演片段】\n" + histCtx;
    var user = _clean(o.user != null ? o.user : o.input, 300);
    if(o.scene) user = (user ? user + "\n" : "") + "场景提示：" + _clean(o.scene, MAX_SCENE);
    if(o.choiceText) user = (user ? user + "\n" : "") + "玩家选择：" + _clean(o.choiceText, MAX_CHOICE_TEXT);
    if(!user) user = "请生成下一幕。";
    return [
      {role: "system", content: system},
      {role: "user", content: user}
    ];
  }

  return {
    PROTOCOL_VERSION: PROTOCOL_VERSION,
    EXPRESSIONS: EXPRESSIONS.slice(),
    MAX_SCENE: MAX_SCENE,
    MAX_SPRITE: MAX_SPRITE,
    MAX_TEXT: MAX_TEXT,
    MAX_CHOICE_TEXT: MAX_CHOICE_TEXT,
    MAX_CHOICES: MAX_CHOICES,
    MAX_ID: MAX_ID,
    MAX_NEXT: MAX_NEXT,
    MAX_HISTORY: MAX_HISTORY,
    parseStageReply: parseStageReply,
    validateStageJson: validateStageJson,
    normalizeStageJson: normalizeStageJson,
    initialStage: initialStage,
    demoStage: demoStage,
    reduceStage: reduceStage,
    buildStageMessages: buildStageMessages
  };
});
