/* ScenePlay 入戏模式（2026-11-25 借鉴 Tipsy ScenePlay 的「打包」思路）：
 * 我们早有全部零件——世界模拟（场景状态）、选项卡（回复末尾行动选项）、
 * CG 自动配图、导演——缺的是把它们装成一个有名字的入口。
 * 入戏开 = 每轮强制 3 个推进选项 + 顶部入场场景横幅 + 场景感知；
 * 状态按聊持久化（runId|name），仅单聊。 */
var RP_SCENEPLAY = (function(){
"use strict";
var KEY = "nd_sceneplay_v1";
function load(){ try{ return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; }catch(e){ return {}; } }
function save(m){ try{ localStorage.setItem(KEY, JSON.stringify(m)); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
function keyOf(runId, name){ return (runId || "") + "|" + (name || ""); }
function isOn(runId, name){ return !!load()[keyOf(runId, name)]; }
function setOn(runId, name, on){
  var m = load(), k = keyOf(runId, name);
  if(on) m[k] = 1; else delete m[k];
  save(m);
  return !!on;
}
function toggle(runId, name){ return setOn(runId, name, !isOn(runId, name)); }
/* ---------- 编排层 (2026-12-01 走剧本整改五) ----------
 * 场景状态机: 一场 = 一个地点里的一段连续戏。开场从世界模拟快照派生
 * (地点/在场/时间), 每轮 tick 推进一拍; 地点变化 = 转场 (旧场入日志);
 * 拍数定节奏 (铺垫/推进/收束临近/建议转场)。本场目标: 有章节进度时用
 * 当前章标题, 否则用地点氛围模板。纯确定性, 零 LLM; 关入戏时全 inert。 */
var SKEY = "nd_sceneplay_state_v1";
var BEAT_CAP = 16;
function loadState(){ try{ return JSON.parse(localStorage.getItem(SKEY) || "{}") || {}; }catch(e){ return {}; } }
function saveState(m){ try{ localStorage.setItem(SKEY, JSON.stringify(m)); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
function pacingOf(beat){
  if(beat <= 3) return "铺垫";
  if(beat <= 9) return "推进";
  if(beat < BEAT_CAP) return "收束临近";
  return "建议转场";
}
var PACING_HINT = {
  "铺垫": "以氛围与人物状态为主, 不急于推进事件",
  "推进": "让事件向前走一步, 推进选项应给出真正不同的走向",
  "收束临近": "开始收束本场: 把悬置的话题落点, 为转场留口",
  "建议转场": "本场已久: 本轮自然收束, 并给出离开当前场景或进入下一场景的选项",
};
function goalOf(snap){
  snap = snap || {};
  if(snap.sectionTitle) return "推进「" + snap.sectionTitle + "」这一章的剧情, 让本场结束时局面比开始时前进一步";
  if(snap.place && snap.placeMood) return "在" + snap.place + "把当前话题聊出进展（" + snap.placeMood + "）";
  if(snap.place) return "在" + snap.place + "让这场戏有明确进展, 不要原地闲聊";
  return "让本场对话有明确进展, 不要原地闲聊";
}
function newScene(snap){
  snap = snap || {};
  return {
    place: snap.place || "当前场景",
    timeText: snap.timeText || "",
    present: (snap.present || []).slice(),
    sectionTitle: snap.sectionTitle || "",
    goal: goalOf(snap),
    beat: 0,
    startedAt: Date.now(),
  };
}
function recOf(m, runId, name){
  var k = keyOf(runId, name);
  if(!m[k]) m[k] = {scene: null, log: []};
  return m[k];
}
/* 确保当前场存在且与快照一致 (地点变了就转场); 返回当前场 */
function ensureScene(runId, name, snap){
  snap = snap || {};
  var m = loadState(), rec = recOf(m, runId, name), sc = rec.scene;
  if(!sc){
    sc = newScene(snap);
    rec.scene = sc;
    saveState(m);
    return sc;
  }
  if(snap.place && sc.place !== snap.place){
    rec.log.push({place: sc.place, beats: sc.beat, endedAt: Date.now()});
    if(rec.log.length > 20) rec.log = rec.log.slice(-20);
    sc = newScene(snap);
    rec.scene = sc;
    saveState(m);
    return sc;
  }
  /* 同场内刷新易变字段 (时间/在场/章节目标) */
  var dirty = false;
  if(snap.timeText && snap.timeText !== sc.timeText){ sc.timeText = snap.timeText; dirty = true; }
  if(snap.present && snap.present.join("、") !== (sc.present || []).join("、")){ sc.present = snap.present.slice(); dirty = true; }
  if(snap.sectionTitle !== undefined && snap.sectionTitle !== sc.sectionTitle){
    sc.sectionTitle = snap.sectionTitle || "";
    sc.goal = goalOf(snap);
    dirty = true;
  }
  if(dirty) saveState(m);
  return sc;
}
function orchestrateText(sc){
  var pacing = pacingOf(sc.beat);
  var lines = [];
  lines.push("【入戏编排】当前场景「" + sc.place + "」"
    + (sc.timeText ? " · " + sc.timeText : "")
    + " · 第" + sc.beat + "拍（" + pacing + "）");
  if(sc.present && sc.present.length) lines.push("在场：" + sc.present.join("、"));
  lines.push("本场目标：" + sc.goal);
  lines.push("节奏要求：" + PACING_HINT[pacing] + "。");
  return lines.join("\n");
}
/* 每轮发送前调一次: 入戏关则空转; 开则推进一拍并返回编排段 */
function tick(runId, name, snap){
  if(!isOn(runId, name)) return "";
  var sc = ensureScene(runId, name, snap || {});
  sc.beat += 1;
  var m = loadState(), rec = recOf(m, runId, name);
  rec.scene = sc;
  saveState(m);
  return orchestrateText(sc);
}
function sceneOf(runId, name){
  var rec = loadState()[keyOf(runId, name)];
  return (rec && rec.scene) || null;
}
function sceneLog(runId, name){
  var rec = loadState()[keyOf(runId, name)];
  return (rec && rec.log) || [];
}
return {isOn: isOn, setOn: setOn, toggle: toggle, KEY: KEY,
  tick: tick, sceneOf: sceneOf, sceneLog: sceneLog,
  pacingOf: pacingOf, goalOf: goalOf, BEAT_CAP: BEAT_CAP, SKEY: SKEY};
})();
