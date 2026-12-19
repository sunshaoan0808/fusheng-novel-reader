/* DEMO fixture：水浒李逵小世界（仅测试数据；模块内不硬编码李逵）
 * 5 NPC / 2 势力 / 3 地点 / 10 条显式关系（5 势力归属 + 3 信任 + 2 relay）/
 * 20 条规则（3 关系推导 + 9 行动校验/效应 + 8 知识/时间效应）/ 5 事件（e700→e707→e709→e711→e720）。 */
"use strict";
const path = require("path");
const WR = require(path.join(__dirname, "..", "..", "www", "rp", "worldrules.js"));

function buildWorld(){
  return {
    v: 1, day: 0,
    locations: {
      lingxia: { id: "lingxia", name: "岭下", travelDays: { yiling: 1, liangshan: 4 } },
      yiling: { id: "yiling", name: "沂岭", travelDays: { lingxia: 1, liangshan: 2 } },
      liangshan: { id: "liangshan", name: "梁山", travelDays: { yiling: 2, lingxia: 4 } }
    },
    factions: {
      liangshan: { id: "liangshan", name: "梁山", hostile: [] },
      villagers: { id: "villagers", name: "乡民", hostile: [] }
    },
    actors: {
      likui: {
        id: "likui", name: "李逵", factionId: "liangshan", locationId: "yiling", alive: true,
        attrs: { ability: 2, resource: 2, trust: { likui_mu: 0.9, songjiang: 0.8 }, relay: ["daizong"], busy: false, timeOk: true },
        beliefs: {}, goals: ["接母回山"], plan: ["下山接母"]
      },
      likui_mu: {
        id: "likui_mu", name: "李母", factionId: "villagers", locationId: "yiling", alive: true,
        attrs: { ability: 0, resource: 0, trust: {}, busy: false, timeOk: true },
        beliefs: {}, goals: ["随儿回山"], plan: []
      },
      songjiang: {
        id: "songjiang", name: "宋江", factionId: "liangshan", locationId: "liangshan", alive: true,
        attrs: { ability: 2, resource: 3, trust: { daizong: 0.9 }, busy: false, timeOk: true },
        beliefs: {}, goals: ["坐镇梁山"], plan: []
      },
      daizong: {
        id: "daizong", name: "戴宗", factionId: "liangshan", locationId: "liangshan", alive: true,
        attrs: { ability: 2, resource: 2, trust: {}, busy: false, timeOk: true },
        beliefs: {}, goals: ["传递消息"], plan: []
      },
      hunter: {
        id: "hunter", name: "猎户", factionId: "villagers", locationId: "yiling", alive: true,
        attrs: { ability: 2, resource: 1, trust: {}, relay: ["likui"], busy: false, timeOk: true },
        beliefs: {}, goals: ["猎虎谋生"], plan: []
      }
    },
    events: {
      e700: { id: "e700", title: "下山接母", status: "canon", dependsOn: [], actorIds: ["likui"], stageId: "stage-00", locationId: "liangshan" },
      e707: { id: "e707", title: "背娘过沂岭", status: "canon", dependsOn: ["e700"], actorIds: ["likui", "likui_mu"], stageId: "stage-00", locationId: "yiling" },
      e709: { id: "e709", title: "李逵杀四虎", status: "canon", dependsOn: ["e707"], actorIds: ["likui"], stageId: "stage-00", locationId: "yiling" },
      e711: { id: "e711", title: "猎户抬虎", status: "canon", dependsOn: ["e709"], actorIds: ["hunter"], stageId: "stage-00", locationId: "yiling" },
      e720: { id: "e720", title: "回山诉苦", status: "canon", dependsOn: ["e711"], actorIds: ["likui"], stageId: "stage-00", locationId: "liangshan" }
    },
    relations: { allied: [], enemy: [], informed: [] },
    log: []
  };
}

function buildRules(){
  return [
    /* --- 关系推导 3 --- */
    { id: "rel_allied_same_faction", kind: "derive", priority: 50,
      head: { rel: "allied", args: ["X", "Y"] },
      body: [ { rel: "member", args: ["X", "F"] }, { rel: "member", args: ["Y", "F"] },
              { rel: "neq", args: ["X", "Y"] }, { rel: "hostile", args: ["F", "F"], not: true } ] },
    { id: "rel_enemy_hostile", kind: "derive", priority: 50,
      head: { rel: "enemy", args: ["X", "Y"] },
      body: [ { rel: "member", args: ["X", "F1"] }, { rel: "member", args: ["Y", "F2"] },
              { rel: "hostile", args: ["F1", "F2"] }, { rel: "neq", args: ["X", "Y"] } ] },
    { id: "rel_informed_relay_trust", kind: "derive", priority: 50,
      head: { rel: "informed", args: ["B", "Fact"] },
      body: [ { rel: "informed", args: ["A", "Fact"] }, { rel: "relay", args: ["A", "B"] },
              { rel: "trusts", args: ["B", "A", 0.6] } ] },

    /* --- 行动校验/效应 9 --- */
    { id: "act_lodge_evidence", kind: "action", priority: 80, when: { type: "lodge_below" },
      require: { factId: "tiger_yiling", minConfidence: 0.6 } },
    { id: "act_lodge_time", kind: "action", priority: 70, when: { type: "lodge_below" },
      require: { timeOk: true } },
    { id: "act_lodge_cap", kind: "action", priority: 70, when: { type: "lodge_below" },
      require: { ability: 1, resource: 1, maxTravelDays: 1, requireActorInEvent: true } },
    { id: "act_lodge_effect", kind: "action", priority: 60, when: { type: "lodge_below" },
      effect: { eventStatus: "invalidated", eventId: "e707", propagate: true,
        plan: ["岭下借宿", "暂避虎患"], locationId: "lingxia", reason: "可信虎情+当夜有空，岭下借宿" } },
    { id: "act_avoid_evidence", kind: "action", priority: 80, when: { type: "avoid_event" },
      require: { factId: "tiger_yiling", minConfidence: 0.6, timeOk: true } },
    { id: "act_avoid_effect", kind: "action", priority: 60, when: { type: "avoid_event" },
      effect: { eventStatus: "invalidated", plan: ["避开沂岭"], locationId: "lingxia",
        reason: "避开沂岭虎患" } },
    { id: "act_tell", kind: "action", priority: 50, when: { type: "tell" },
      require: { allowBusy: true }, effect: { reason: "告知" } },
    { id: "act_move", kind: "action", priority: 50, when: { type: "move" },
      require: { timeOk: true, maxTravelDays: 1 }, effect: { reason: "移动" } },
    { id: "act_attack", kind: "action", priority: 50, when: { type: "attack" },
      require: { ability: 2, resource: 1, timeOk: true }, effect: { reason: "攻击" } },

    /* --- 知识/时间效应 8 --- */
    { id: "eff_knowledge_likui_tiger_e707", kind: "effect", priority: 80, trigger: "knowledge",
      actorId: "likui", factId: "tiger_yiling", eventId: "e707", minConfidence: 0.1,
      effect: { eventStatus: "at_risk" } },
    { id: "eff_knowledge_likui_wolf_e709", kind: "effect", priority: 70, trigger: "knowledge",
      actorId: "likui", factId: "wolves_yiling", eventId: "e709", minConfidence: 0.3,
      effect: { eventStatus: "at_risk" } },
    { id: "eff_knowledge_songjiang_tiger_e707", kind: "effect", priority: 70, trigger: "knowledge",
      actorId: "songjiang", factId: "tiger_yiling", eventId: "e707", minConfidence: 0.6,
      effect: { eventStatus: "at_risk" } },
    { id: "eff_knowledge_daizong_tiger_e707", kind: "effect", priority: 70, trigger: "knowledge",
      actorId: "daizong", factId: "tiger_yiling", eventId: "e707", minConfidence: 0.6,
      effect: { eventStatus: "at_risk" } },
    { id: "eff_knowledge_likui_mu_tiger_e707", kind: "effect", priority: 60, trigger: "knowledge",
      actorId: "likui_mu", factId: "tiger_yiling", eventId: "e707", minConfidence: 0.6,
      effect: { eventStatus: "at_risk" } },
    { id: "eff_knowledge_hunter_tiger_e707", kind: "effect", priority: 60, trigger: "knowledge",
      actorId: "hunter", factId: "tiger_yiling", eventId: "e707", minConfidence: 0.6,
      effect: { eventStatus: "at_risk" } },
    { id: "eff_time_day10_e700_at_risk", kind: "effect", priority: 20, trigger: "day",
      dayAtLeast: 10, eventId: "e700", effect: { eventStatus: "at_risk" } },
    { id: "eff_time_day20_e720_at_risk", kind: "effect", priority: 20, trigger: "day",
      dayAtLeast: 20, eventId: "e720", effect: { eventStatus: "at_risk" } }
  ];
}

/* DEMO 导出：仅演示/测试用；通用模块不依赖本 fixture */
function buildShuihuLiKui(){
  return { world: WR.normalizeWorld(buildWorld()), rules: buildRules() };
}

module.exports = { buildShuihuLiKui, buildWorld, buildRules };
