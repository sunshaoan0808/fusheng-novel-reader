/* 人工审核 Story authoring 试点：《爱与家庭》后续旧账三章。
 * 仅作为纯数据文件供测试/后续运行时按需加载，不自动加入 index/startup。
 * 字段参考 docs/plan-fate-line.md §11；具体作品与人物名只允许出现在本数据文件。 */
(function(root){
"use strict";

var AUTHORING = {
  story_id: "distill_pkg_my43x5m2_bqf0",
  title: "爱与家庭 · 后续旧账",
  source_ref: "licensed-or-original-pilot",
  version: 1,
  mode: "restore",
  north_star: "天亮前弄清 87 万旧账，把珺珺安全带回来",
  judge_rules: [
    {
      id: "pilot_forbidden_absences",
      kind: "forbidden_terms",
      terms: ["去美国", "骑马去美国", "离开本市"],
      mode: "hard",
      code: "forbidden_action",
      reason: "当前章行动必须留在旧账与旧码头线内，不能离开本市",
      decision_level: "L3"
    }
  ],
  review: {
    approved: true,
    reviewer: "human",
    note: "人工审核试点 authoring：后续旧账三章"
  },
  arcs: [
    { arc_id: "arc-1", title: "后续旧账", chapter_ids: ["ch-1", "ch-2", "ch-3"] }
  ],
  chapters: [
    {
      chapter_id: "ch-1",
      order: 1,
      arc_id: "arc-1",
      title: "验纸",
      objective: "拿到老季的底册，或确认老季肯当面验纸",
      checkpoint: "ch-1-start",
      cost: "童叶不能同行；江柏必须选谁留下看珺珺",
      opponent: "老方 / 老季的沉默 / 童叶",
      deadline: "天亮前",
      deadline_turns: 12,
      end_hook: "底册缺页，地址指向城南",
      next_question: "谁去城南，谁留下",
      scenes: [
        {
          scene_id: "sc-1",
          location: "老季的铺子",
          time_window: "夜里",
          allowed_actions: ["验纸", "追问", "安排同行"],
          skippable: false,
          anchors: [
            {
              event_id: "A1",
              type: "mandatory_participation",
              required: true,
              predecessors: [],
              fixed_facts: [],
              required_player_roles: ["江柏"],
              completion_predicate: "player_contributed",
              recovery_policy: ["invite", "checkpoint"]
            },
            {
              event_id: "A2",
              type: "fixed",
              required: true,
              predecessors: ["A1"],
              fixed_facts: ["底册缺页，地址指向城南"],
              required_player_roles: [],
              completion_predicate: "ledger_found OR address_verified",
              recovery_policy: ["checkpoint"]
            },
            {
              event_id: "O1",
              type: "optional",
              required: false,
              predecessors: [],
              fixed_facts: [],
              required_player_roles: [],
              completion_predicate: "tongye_joins",
              recovery_policy: []
            }
          ]
        }
      ]
    },
    {
      chapter_id: "ch-2",
      order: 2,
      arc_id: "arc-1",
      title: "对账",
      objective: "87 万的来路与签字人被证实",
      checkpoint: "ch-2-start",
      cost: "石望舒或童叶其中一个失去对局面的控制",
      opponent: "童叶 / 老方 / 背后签字人",
      deadline: "后半夜",
      deadline_turns: 14,
      end_hook: "签字人反咬，旧账升级",
      next_question: "谁背锅，公开多少",
      scenes: [
        {
          scene_id: "sc-2",
          location: "城南旧账房",
          time_window: "后半夜",
          allowed_actions: ["对账", "查签字", "试探"],
          skippable: false,
          anchors: [
            {
              event_id: "B1",
              type: "mandatory_participation",
              required: true,
              predecessors: ["A2"],
              fixed_facts: [],
              required_player_roles: ["江柏"],
              completion_predicate: "player_contributed",
              recovery_policy: ["invite", "checkpoint"]
            },
            {
              event_id: "B2",
              type: "fixed",
              required: true,
              predecessors: ["B1"],
              fixed_facts: ["签字人反咬，旧账升级"],
              required_player_roles: [],
              completion_predicate: "ledger_reconciled",
              recovery_policy: ["checkpoint"]
            }
          ]
        }
      ]
    },
    {
      chapter_id: "ch-3",
      order: 3,
      arc_id: "arc-1",
      title: "收束",
      objective: "旧账定性、珺珺安全；三人关系不可逆地重组",
      checkpoint: "ch-3-start",
      cost: "至少一个人离开 / 背责 / 失去信任",
      opponent: "最后期限 / 旧账本身",
      deadline: "天亮前",
      deadline_turns: 16,
      end_hook: "结局钩子",
      next_question: "下一段留白",
      scenes: [
        {
          scene_id: "sc-3",
          location: "城南码头",
          time_window: "天亮前",
          allowed_actions: ["收束", "交换", "定局"],
          skippable: false,
          anchors: [
            {
              event_id: "C1",
              type: "mandatory_participation",
              required: true,
              predecessors: ["B2"],
              fixed_facts: [],
              required_player_roles: ["江柏"],
              completion_predicate: "player_contributed",
              recovery_policy: ["invite", "checkpoint"]
            },
            {
              event_id: "C2",
              type: "fixed",
              required: true,
              predecessors: ["C1"],
              fixed_facts: ["旧账定性，珺珺安全"],
              required_player_roles: [],
              completion_predicate: "ledger_resolved AND gua_safe",
              recovery_policy: ["checkpoint"]
            }
          ]
        }
      ]
    }
  ]
};

if(typeof module !== "undefined" && module.exports) module.exports = AUTHORING;
if(typeof globalThis !== "undefined") globalThis.__FS_STORY_PILOT_AUTHORING__ = AUTHORING;
if(root && root !== globalThis) root.__FS_STORY_PILOT_AUTHORING__ = AUTHORING;
})(typeof globalThis !== "undefined" ? globalThis : null);
