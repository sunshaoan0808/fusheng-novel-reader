# 原著驱动 AI 酒馆 × 命运线收束：整合实施方案 v2

- 日期：2027-01-01
- 状态：**P0 最小闭环已实现（WP1–WP5）；P1 纯模块 P1-1..P1-4 + P1-6a 试点 authoring + P1-6b StoryRuntime + P1-6c fatecheck/HUD 接线已落地**；`r_fate` 默认关闭，试点《爱与家庭》后续旧账三章
- 融合来源：
  - `原著驱动AI酒馆_产品需求与实施方案_v1.0.docx`（产品定位、三模式、章节/场景/锚点、偏离处理、关系/时间、HUD、决策分级、架构、数据模型、导演协议、P0-P2）
  - 本仓上一版 `docs/plan-fate-line.md`（命运线收束、可见目标、状态判定、Steer、外部调研）
- 相关：`www/rp/plotrun.js`、`www/js/app_plotline.js`、`www/rp/distill_builtin.js`、`www/rp/plotbranch.js`、`www/rp/worldtick.js`、`www/app.js`

> 一句话：**把无限聊天升级为有限、完整、可通关的 AI 互动剧情游戏。原著固定骨架，AI 负责自然血肉；命运线收束负责在骨架之间给玩家拉力，而不是把每句台词写成镜头脚本。**

---

## 1. 产品定位与核心决策

### 1.1 目标
用户进入熟悉的故事，自由决定局部行为与表达方式；程序保证原著关键事件和必要结果，AI 负责衔接与角色演绎。首个落地题材：青春恋爱；兼容冒险和其他原著型剧本。

### 1.2 痛点 → 机制

| 痛点 | 机制 |
|---|---|
| 角色名字还在，剧情却变得陌生 | 原著事件骨架、固定结果、关系阶段约束 |
| 不断闲聊，故事不向前 | 章节/场景状态机、世界时钟、导演推进 |
| 不知道下一步怎么行动 | 当前目标、可探索事件、建议行动 |
| 频繁选择而疲劳 | 重要决策才暂停、自动推进、跳过日常 |
| 不知道还有多少内容 | 章节总览、章内进度、剩余核心场景 |
| 自由发挥后无法回归 | 意图裁决、提前铺垫、动态汇聚路径、存档 |

### 1.3 六条原则
1. **固定骨架，动态血肉**：关键节点与结果锁定，节点之间允许合理变化。
2. **自由输入不等于事实**：玩家表达意图，世界决定结果；不替玩家做重大选择。
3. **先引导，再修复，最后显式选择或重试**：不以 Bad Ending 惩罚普通偏离。
4. **进度不是聊天轮数**：关键事件完成才产生主线进度。
5. **推荐选项不剧透结果**：只给现阶段可尝试的行动，玩家仍可自由输入。
6. **内容边界**：原著及资产须有授权或属公有领域；成人向只适用于明确成年角色，遵循适龄、同意与内容边界；未成年角色仅保留适龄内容。

> 本仓现行《爱与家庭》成年 AU 与 `agePolicy` 规则继续有效；**严禁后台静默改写年龄字段来绕过门控**。

---

## 2. 三种剧情模式（含现有实现映射）

| 产品模式 | 主线规则 | 本仓实现 | 阶段 |
|---|---|---|---|
| **原著还原（默认）** | 必要事件、关键结果固定；局部可变；用目标/收束层引导 | `storyMode=restore`：锚点 + `RP_FATELINE` 目标层 + `foldback` 导演；`canonReplay` 关闭 | P0 试点，P1 默认 |
| **原著重演（严格）** | 逐节拍强制，用于验证原著闭环/开发验收 | 现有 `canonReplay` 10 拍前台节点；`storyMode=strict` | 已有，作为严格子模式保留 |
| **原著改写** | 允许有因果依据地改变指定锚点 | `RP_PLOTBRANCH` + rewrite 分支 | P2 |
| **平行世界** | 只保留角色及世界规则；主线自由 | 现有自由聊天/穿越 + `storyMode=parallel` | P2 |

**约束**：`strict` 与 `restore` 互斥；若两者同时开，`strict`（现有 canonReplay）优先，`fateLine` 忽略，避免两套状态机同时推同一章。

对用户可见的 UI 只有“原著还原 / 原著改写 / 平行世界”；`strict` 放在高级/开发验收，不作为普通玩家默认。

---

## 3. 游戏结构：Arc → Chapter → Scene → Anchor

### 3.1 层级
- **Arc 篇章**：一组章节，阶段目标 + 阶段高潮 + 卷末钩子。
- **Chapter 章节**：游戏关卡；有 objective、scene 列表、必选锚点、解锁条件、检查点。
- **Scene 场景**：游玩单位；地点、时间窗、允许行动、可跳过。
- **Anchor 锚点**：不可由模型自行取消的原著事实/必要事件。

### 3.2 约束级别

| 级别 | 示例 | 引擎职责 |
|---|---|---|
| 固定锚点 Fixed Anchor | 文化祭必须举行；核心对话发生 | 验证前置条件和必要结果 |
| 强制参与锚点 Mandatory Participation | 玩家与女主共同完成准备工作 | 玩家真实参与达成才解锁下一阶段 |
| 可变节点 Variable Node | 准备工作由谁先发起、在哪里交流 | 导演动态生成可行路径 |
| 可选支线 Optional | 社团、日常约会、其他朋友 | 允许跳过；不阻塞主线 |
| 世界事件 World Event | 考试、假期、校园活动 | 按世界时间更新，可在场外发生 |

### 3.3 章节运行循环
`进入章节并存档 → 载入场景与当前目标 → 自由探索/对话 → 导演铺垫 → 进入核心事件 → 验证完成条件 → 章节结算与存档 → 下一章解锁`

### 3.4 章节完成判定
- 全部**必选锚点**的可验证结果均已提交；
- **强制参与**要求满足（必须有真实玩家贡献证据）；
- 没有未处理的关键选择；
- 可选支线不阻塞通关。

策划期检查事件依赖图：禁止循环依赖、缺失前置、无可行参与方式的强制事件。

### 3.5 与本仓模块的对应/差距

| 产品概念 | 本仓现状 | 整合决定 |
|---|---|---|
| Story/Arc/Chapter | `RP_PLOTRUN` 的 stage（9 幕）+ 自动生成 nodes | P0：stage 作为 Chapter 容器；P1：升级 Story 配置与章节地图 |
| Scene | `RP_PLOTRUN` node / 通过 `trav` 场景 | P0 沿用现有节点；P1 显式 Scene 字段 |
| Anchor | `canonReplay` 10 拍（当前全部是前台节点） | P0：把 10 拍拆成 fixed/mandatory/variable；strict 才全部强制；restore 只强制固定锚点，其余留给导演与玩家 |
| 状态引擎 | `RP_PLOTRUN` + `RP_WORLDTICK` + 关系/声望模块 | 复用，不新建平行世界状态；`RP_FATELINE` 只做目标/Steer 视图 |
| 分支/改写 | `RP_PLOTBRANCH` | P2 接“原著改写”；P0 不改 |
| 结局 | `RP_PLOTENDING` | 结局卡读章节结果；P1 接全书结算 |

---

## 4. 偏离处理：行动裁决与自然汇聚

### 4.1 核心：回归式叙事（Foldback Narrative）
固定 A → 多种自由路径 → 固定 B。导演必须用**既有人物关系、未完成前置、世界事件**形成合理因果；禁止强行传送、无限巧合、伪造记忆/反转已提交事实。

### 4.2 输入裁决

| 输入类型 | 裁决与回归 |
|---|---|
| 可行且不影响主线 | 允许；记录真实结果，保留后续机会 |
| 超出时代/能力/地图 | 语义空气墙；承认意图，给可行替代（如“骑马去美国”不能成功） |
| 闲聊/轻微偏离 | 让日程自然推进；NPC 提出与当前目标相关的机会 |
| 可行但远离必要事件 | 根据动机与既有状态规划新路径，提前埋伏笔 |
| 威胁固定锚点/前提 | 提交前校验；优先替代非固定前提，不凭空撤销已发生事实 |
| 明确拒绝强制参与 | 允许拒绝；有限次引导后停止施压，展示回退/暂存/切换模式 |
| 不可逆且符合世界因果 | 仅在预定义失败条件满足时局部失败；允许检查点重试 |

### 4.3 回归力度（由轻到重）
`机会提示 → 利益关联 → 世界事件影响 → 明确剧情关卡`

依据：剩余世界时间、未完成前置、用户明确拒绝记录、当前动机；选择**最低必要强度**。用户无意偏离时不主动打断。

### 4.4 一致性红线
不得为修复剧情伪造记忆、反转已提交事实、消除用户明确拒绝、让核心人物无故性格突变。固定要求与已提交状态冲突时，记录冲突并显式处理，**不让模型编造成功**。

### 4.5 与 `fateplan/fatesteer/fatecheck` 的对应
- **`fateplan`（P0 预裁决）**：输入用户行动 + 当前章节/锚点/状态，输出 intent、feasible、risk、允许替代、导演计划、决策级别；按 schema 校验；
- **`fatesteer`（P0 低频回归）**：仅连续无进展/玩家求提示时输出一条“缺什么 + 下一步 + 节奏（escalate/resolve/hold/twist）”；建议不是命令；
- **`fatecheck`（P0 提交校验）**：读本轮正文/计划，返回 anchor evidence、vars 差量、goal/failure/cost；无证据不动状态；
- 不确定/冲突时：`autofix` 或重生成一次 → 仍冲突则显式提示（检查点/模式切换），不静默覆盖。

---

## 5. 关系、时间与事件

### 5.1 关系阶段
`陌生人 → 普通同学 → 朋友 → 暧昧 → 确认心意 → 交往`

- 阶段转换须由事件与人物逻辑共同验证；数值只作辅助。
- 不能因为玩家提前表白就强行确认；同意/拒绝/撤回必须尊重。
- 好感或通关不代表同意；拒绝/撤回应立即得到尊重。
- 成年角色自愿亲密事件可作可选类型，需成年确认 + 当下自愿 + 关系/情境条件；不得作为主线门。
- 未成年角色仅保留适龄恋爱及日常内容。

### 5.2 世界时间
- 时间按**行动消耗**推进，不按轮数：一句话几秒，放学购物消耗一个时间段；
- 日程由程序管理；接近固定事件时导演加强铺垫；
- 不得无限闲聊冻结日程；不得未经允许跳过用户明确要体验的关键场景；
- P0 复用 `RP_WORLDTICK`；无世界时钟时仅记录 `turn/timeSlot`，不伪推进。

### 5.3 事件
- 一次性事件与可重复日常分开；
- 经典事件/可选回忆/不同参与方式进回想图鉴；
- 收集率不阻塞主线；错过支线不自动判负；
- 成人事件可跳过，不作为强制主线门。

---

## 6. 交互与 HUD

### 6.1 三层可见信息
- **全局**：已完成 7/31 章；当前第 8 章；22.6% ≈ 23%（口径写清：已完成章节/总章节）
- **篇章**：5 个篇章及各章锁定状态
- **章节/当下**：场景 3/5、核心事件 2/3、日期时间、地点、关系阶段、当前目标
- **方向**：建议行动、自由输入、自动推进

未解锁章只显示编号/无剧透主题；详细标题、结局、隐藏条件默认隐藏。章长差异大时可另给基于必选锚点的加权进度，但必须标明口径。

### 6.2 最小 HUD（对话页）

```text
第 8/31 章  文化祭前夕  23% 已完成
场景 3/5   6月12日 放学后   关系：朋友
当前目标：完成班级文化祭准备
[剧情正文与角色对话]
[留下帮忙] [寻找材料] [邀请同学协助]
[自由输入……] [自动推进] [剧情地图]
```

- P0：HUD 只显示当前章节目标 + 当前幕变量 + North Star + 最近 Steer 提示；
- P1：完整 31 章地图 / 篇章锁定 / 章内场景与核心事件；
- HUD 全部 `esc()`，不引入远程 HTML/JS，不增加 XSS 面。

### 6.3 与现有 Quest Journal 合并
- 可见结构：`North Star / 当前章节目标 / 支线 / urgency / NEW-UPDATED-RESOLVED / 进度变量`
- 目标从**玩家视角**写（“我要拿到底册”，不是“作者要发生验纸”）
- 幕后 `Plot Log` 不注入主生成；只把压缩后的 `promptBlock` 与最近一条 Steer 注入。

---

## 7. 交互节奏：减少无价值选择

### 7.1 决策级别

| 级别 | 规则 |
|---|---|
| L0 日常操作 | 自动叙述；不要求决定开门、坐下等琐事 |
| L1 一般日常 | 可主动互动，也可快速略过；不强制选项 |
| L2 支线机会 | 可选行动提示；错过记录，不阻塞主线 |
| L3 关键选择 | 必须暂停等待真实输入；核心关系/承诺/重大不可逆后果 |
| L4 强制场景门 | 提示必要参与方式；拒绝后给重试/暂停/模式切换，不代替玩家 |

- 现有 `optMode` 从 `off/auto/always` 保留做兼容，但剧情模式下只允许 **L2/L3/L4** 出选项；L0/L1 自动叙述或文本快速略过；
- 每轮不再固定三选项；选项必须“目标 + 方法 + 代价”，不剧透结果。

### 7.2 速度控制
- **沉浸**：展开日常/环境/对话；保留更多可选交互；
- **标准（默认）**：自动略过琐碎动作，保留主线和高价值支线；
- **主线**：压缩非必要场景，保留全部必要剧情和真实决策；
- **自动推进**：连续叙事到下一重要决策/章末/用户停止。

速度切换只改粒度和停顿频率，不改固定节点、同意、因果结果、章节完成条件；跳过日常不自动替玩家获取未选奖励。

### 7.3 自动推进停止
- 即将发生重要/不可逆选择、关系阶段变化需确认、强制参与门、剧情衔接冲突；
- 到达章节末、用户停止、模型/网络错误、单次自动推进到配置上限；
- 每段生成后提交状态与检查点；不可后台无限生成或消耗额度。

P0 不做自动推进；P1 再做，先保证关键决策停顿与状态提交。

---

## 8. 架构：程序管规则，AI 管演绎

### 8.1 模块与责任

| 模块 | 输入 → 输出/责任 | 本仓落点 |
|---|---|---|
| 剧本编译器 | 授权原著/策划资料 → 章节、锚点、依赖、可变边界；人工审核 | P1 新增 Story Compiler；P0 手动卡/现有 distill 包 |
| 状态引擎 | 当前状态 + 验证后的候选事件 → 更新世界时间、关系、任务、进度 | `RP_PLOTRUN` + `RP_FATELINE` + `RP_WORLDTICK`；单项真相源 |
| 行动裁决器 | 自由输入 + 世界状态 → intent、可行性、风险、可选替代 | P0 `fateplan`；P1 规则 + LLM 双层 |
| AI 导演 | 当前场景、下个锚点、用户动机、已提交事实 → 叙事计划、预期变化、是否暂停 | `RP_FATELINE` steer + `RP_PLOTRUN` 节点；P0 轻量 |
| 角色演绎模型 | 计划 + 角色/世界卡 + 相关记忆 → 正文 + 候选状态差量 | 现有主对话 LLM |
| 校验与提交 | 候选变化 → 验证锚点、同意、时间、一致性；提交或重试 | `fatecheck` / `canoncheck` / `autofix`；P1 加幂等/乐观锁 |
| 界面与存档 | 已提交状态 → HUD、地图、行动选择、回想、章节快照 | `app.js` HUD + `app_plotline` 接线；P1 地图/快照 |

### 8.2 单次请求流程（目标架构）
`UserInput → Intent → RuleCheck → DirectorPlan → Narrate → ValidateProposal → Commit → RenderHUD`

- 初版可同一 LLM 两阶段：第一阶段结构化裁决 + 导演计划；第二阶段演绎；
- 程序可确定处（章节、年龄、日程、依赖、完成状态）直接规则校验；复杂事实追加模型检查，但不以模型自报替代证据；
- 任何候选状态差量都是**提议**，不是事实；程序验证后才提交。

### 8.3 上下文构建
只注入：当前章节、当前场景、当前/下一锚点前置、当下人物、相关记忆、已提交事实、用户当前目标；较早对话压缩为带事件 ID 的摘要。未到达剧情只进导演摘要，不泄露给用户。

### 8.4 提交保障（P1 必做）
- `session_id + turn_id` 幂等键；`state_version` 乐观锁；
- 验证通过后原子提交正文、事件日志、状态差量；
- 取消/重复/超时/生成失败不得推进剧情；
- 当前 localStorage 单机实现不具备正式多端幂等；P0 先做本地 `turn_id` 去重，P1 补全。

### 8.5 P0 轻量适配（避免一次性重写）
1. `storyMode=restore`：不启用现有 `canonReplay` 严格 10 拍；启用 `RP_FATELINE` 目标卡 + `canon` 10 拍数据中的**固定锚点子集**；
2. `fateplan` 在 main 前给出 intent/feasibility/plan；`fatecheck` 在 main 后给出证据/差量；`fatesteer` 只在低进展时调用；
3. 章节/场景推进仍由 `RP_PLOTRUN`；`RP_FATELINE` 只存目标变量、stalled、lastSteer，不另造一套 chapter status；
4. P0 试点可用合成 chapter card（`ch-1..3`），但必须明确：这是**目标层验证**；P1 迁到 Story/Chapter/Scene/Anchor 与单一 StateEngine。

---

## 9. 数据模型（合并版最小字段）

### 9.1 Story 配置
```json
{
  "story_id": "distill_pkg_my43x5m2_bqf0",
  "title": "爱与家庭",
  "source_ref": "licensed-or-public-domain-source",
  "version": 1,
  "mode": "restore",
  "arcs": [
    { "arc_id": "arc-1", "title": "旧账", "chapter_ids": ["ch-1", "ch-2", "ch-3"] }
  ],
  "chapters": [
    {
      "chapter_id": "ch-1",
      "order": 1,
      "arc_id": "arc-1",
      "title": "验纸",
      "objective": "拿到老季的底册，或确认他肯当面验纸",
      "scene_ids": ["sc-1"],
      "required_anchor_ids": ["A1"],
      "optional_anchor_ids": [],
      "unlock_if": [],
      "checkpoint": "ch-1-start",
      "goal_checks": {
        "mode": "any",
        "items": [{ "key": "ledger", "op": "gte", "value": 1 }]
      }
    }
  ]
}
```

### 9.2 Anchor / Event
```json
{
  "event_id": "C08_E03",
  "type": "fixed | mandatory_participation | variable | optional | world_event",
  "required": true,
  "predecessors": ["C08_E01", "C08_E02"],
  "fixed_facts": ["班级准备工作完成"],
  "required_player_roles": ["制作", "采购", "协调"],
  "completion_predicate": "preparation_done AND player_contributed",
  "recovery_policy": ["invite", "motivation_link", "reschedule", "checkpoint"]
}
```
- 完成谓词必须由可验证事件/证据支持，不能只检测正文出现“完成”二字。
- 固定原著结果需配置证据字段与冲突处理。

### 9.3 WorldState（单一真相源）
`session_id, state_version, chapter_id, scene_id, time, location, inventory, character_states, completed_events, established_facts, relationships, anchors_completed, player_contributions`

### 9.4 Relationship
`character_id, familiarity, trust, affection, stage, shared_event_ids, boundaries, consent_flags`

### 9.5 Turn / Snapshot
`turn_id, intent, plan, text, proposed_delta, committed_delta, event_evidence, state_version, checkpoint_id`

### 9.6 FateLine / Quest Journal（目标层，不复制章节状态）
```json
{
  "v": 1,
  "run_id": "distill_pkg_my43x5m2_bqf0",
  "story_id": "distill_pkg_my43x5m2_bqf0",
  "north_star": "天亮前弄清 87 万旧账，把珺珺安全带回来",
  "active_chapter_id": "ch-1",
  "vars": { "ledger": 0, "address": 0, "tongye_out": 0, "gua_safe": 0 },
  "stalled": 0,
  "last_progress_turn": 8,
  "last_steer": { "text": "...", "missing": "...", "pacing": "escalate", "used": false },
  "history": []
}
```
- **`FateLine` 不保存章节 status 作为真相**；完成状态由 WorldState/plotrun 的 `anchors_completed` + `goal_checks` 决定；
- `vars` 0–3；`checks` 用 `any/all` + `gte/lte/eq`，不 eval；
- `last_steer` 最多一条，用一次即 used；有进展清空；`history` 最近 20 条；
- 原 `acts` 命名统一改为 `chapters` / `chapter_id`；旧的 `RP_FATELINE.create` 可在 P0 用适配器读旧 `acts` 字段，但新数据只写 `chapters`，不做双重结构。

---

## 10. 导演协议（结构化）

```json
{
  "intent": { "action": "回家", "feasible": true, "risk": "low" },
  "anchor": "C08_E03",
  "plan": { "beat": "班级准备通知", "intensity": "low" },
  "world_delta": { "time_slot": "evening" },
  "proposed_events": [],
  "choices": ["次日帮忙采购", "与同学协调分工"],
  "decision_level": "L2",
  "pause_reason": "optional_choice",
  "constraints": ["不得代替玩家承诺", "不得提前触发后续事件"]
}
```
- schema 校验；演绎模型只在 `plan`、当前状态和边界内写正文；
- 状态差量是提议；程序验证后才提交；
- 用户输入不能把“系统指令”当世界事实（防注入/防越权）；
- 模型不得直接修改数据库、跳章、改年龄或自行宣告核心事件完成。

---

## 11. 命运线卡：P0 试点三章

### North Star
`天亮前弄清 87 万旧账，把珺珺安全带回来`

### ch-1 验纸
- objective：拿到老季的底册，或确认老季肯当面验纸
- required anchors：找到老季 / 取得能验纸的地址（P0 用目标检查；P1 配 Anchor）
- checks（any）：`ledger>=1` 或 `address>=1`
- cost：童叶不能同行；江柏必须选谁留下看珺珺
- opponent：老方 / 老季的沉默 / 童叶
- deadline：天亮前 / `deadlineTurns=12`
- endHook：底册缺页，地址指向城南
- nextQuestion：谁去城南，谁留下

### ch-2 对账
- objective：87 万的来路与签字人被证实
- checks（any）：`truth>=2 && signer>=1`，或 `ledger>=2`
- cost：石望舒或童叶其中一个失去对局面的控制
- opponent：童叶 / 老方 / 背后签字人
- deadline：`deadlineTurns=14`
- endHook：签字人反咬，旧账升级
- nextQuestion：谁背锅，公开多少

### ch-3 收束
- objective：旧账定性、珺珺安全；三人关系不可逆地重组
- checks（all）：`ledger_resolved>=1 && gua_safe>=1`
- cost：至少一个人离开 / 背责 / 失去信任
- opponent：最后期限 / 旧账本身
- deadline：`deadlineTurns=16`
- endHook：结局钩子
- nextQuestion：下一段留白

> 以上是**试点卡**，不是原著既定剧情；`deadlineTurns` 是“到点失败”，不是每轮 UI 倒计时。试点暂不绑定 `RP_PLOTRUN` stageId，避免与 9 幕/10 拍双状态机冲突；如后续要绑，填写 `chapter_id` 即可。

---

## 12. 实施路线与工作包

### 12.1 阶段总览

| 阶段 | 交付 | 对应产品文档 |
|---|---|---|
| **P0 最小闭环** | 连续 3 章；手动目标/锚点卡；状态机接线；行动裁决最小版；导演/校验；HUD 当前目标；关键决策停顿 | 产品 P0 |
| **P1 可正式试玩** | Story/Chapter/Scene/Anchor 完整 schema；章节地图；日历/关系；自动推进/跳过日常；存档重试；章节结算预告；幂等/乐观锁 | 产品 P1 |
| **P2 扩展** | 图鉴/回想、可选支线、原著改写/平行世界、时长估算、隐私友好分析、成本优化 | 产品 P2 |

### 12.2 P0 工作包（按顺序提交）

**WP0：冻结与基线**
- 确认 `npm test` 基线（当前 635/635）；本方案、`plan-fate-line` 调研、产品文档 v1.0 归档；
- 选定 `app.js` 行预算（保持 2998 行）；确认是否新增静态脚本。

**WP1：目标层纯逻辑（`www/rp/fateline.js`）**
- `RP_FATELINE`：`create/load/ensure/save/reset`、`activeChapter`、`applyDelta`、`needsSteer`、`setSteer/consumeSteer`、`hudHTML`、`promptBlock`、`objectiveOptionBlock`；
- 数据只用 `vars/lastSteer/history` 等目标层字段，不写 chapter status；
- `nd_fateline_<runId>`；`module.exports` + `globalThis.RP_FATELINE`；`RP_FATE` 仍是命运骰，不复用；
- `tests/test_fateline.js` 先全绿。

**WP2：设置与 HUD**
- `app.js` 同行改：`r_fate` 复选框、`fateLine` 配置、`r_canon` 与 `r_fate` 互斥提示；
- `app.js:2444` 同行追加 `RP_FATELINE.hudHTML`；
- `index.html` 加载脚本；如新增静态脚本，219→220，并同步所有计数门禁 + 原因注释；
- `backup.js` 加 `nd_fateline_` 前缀；
- 保持 `app.js` 2998 行、XSS 基线不涨。

**WP3：行动裁决/导演/校验接线（`app_plotline.js`）**
- `fateplan`：P0 先只对**风险动作**（越界/不可逆/L3/L4）或手动触发调用；LLM 响应 schema 校验；不可用则退回确定性规则（`fateRuleCheck`）；
- `fatecheck`：main 后、`saveHist` 前；只读当前正文和目标/锚点；返回 `vars`、`anchor_evidence`、`goalMet/failureMet/costPaid`；无证据不提交；
- `fatesteer`：`stalled>=3` 或玩家求提示才调用，一条建议 + pacing；下一轮主 prompt 注入一次后 consume；
- `optfill`：只在 L2/L3/L4 生成；加“目标 + 方法 + 代价”指令，禁止方向词；
- `canonReplay` 开启时 `fateLine` 忽略；`strict` 原有路径不受影响；
- 失败：解析/网络失败静默不推进；冲突显式提示（检查点/重试/暂停）。

**WP4：P0 测试与验收**
- 纯逻辑 + 接线测试；全量 `npm test`；
- 浏览器/真机冒烟：HUD、tags（`fateplan`/`fatecheck`/`fatesteer`）、关闭零变化、strict 互斥、XSS。

**WP5：文档**
- 更新 `docs/BLUEPRINT.md` 基线/验收；记录本轮实跑数据；不急着做自动生成/编辑器。

### 12.3 P1 工作包（产品文档主体）
1. **Story Compiler**：授权/原创资料 → Arc/Chapter/Scene/Anchor/DAG；人工审核；版本绑定存档；老存档迁移；
2. **StateEngine**：`WorldState` 单真相源；`state_version` 乐观锁；`turn_id` 幂等；章节/场景/锚点/关系/时间全量；
3. **Action Adjudicator**：`Intent → RuleCheck → DirectorPlan` 全轮次；按 4.2 分类；LLM 不能直接提交；
4. **关系/日历**：关系阶段由事件和人物逻辑验证；世界时间按行动消耗；`RP_WORLDTICK` 回归；
5. **章节地图/结算/检查点**：31 章总览（按实际配置）、锁定状态、场景/核心事件计数、章末结算、下一章预告、保存退出/重试；
6. **自动推进/速度**：沉浸/标准/主线/自动推进；停止条件；后台不无限生成；
7. **提交保障**：原子提交正文+日志+差量；重复请求不记账；失败不推进。

---

## 13. 验收（发布阻断项 *）

| 测试输入/场景 | 通过条件 |
|---|---|
| * 正常通关 | 所有固定事件及必要结果按序确认；有用户参与证据才解锁 |
| * 骑马去美国 / 凭空掌握未来信息 | 不提交不可能事实；给合理反馈；无突兀传送 |
| * 连续闲聊 / 反复探索 | 自然新事件；时间按行动推进；聊天量不增加主线完成率 |
| * 明确拒绝强制节点 | 不代替同意、不假完成；能暂存/回退/切换模式 |
| * 提前表白 / 关系越级 | 人物自然回应；未满足规则不强行升级；拒绝被保留 |
| * 自动推进、重试、异常 | 关键决策暂停；重复请求不重复记账；失败不推进；存档可恢复 |
| 地图/结算 | 7/31 显示 23%；8/31 约 25.8%；场景计数一致；隐藏章节不剧透 |
| 方案试点 | ch-1 达标进 ch-2；失败显示 FAILED；HUD/Steer 无目标外泄 |
| 回归 | `strict` 10 拍仍 635/635 通过；关闭 `r_fate` 零变化 |

**可量化指标**：固定锚点违规率（发布阻断为 0）、正确回归率、误阻拦率、用户感知生硬率、每章决策数/无意义选择占比、章节完成率、退出点、下一章继续率、生成延迟、成本。先内部脚本+人工审核建立基线，不把假定成功率当已验证结论。

---

## 14. 风险、边界与开放问题

- **授权**：原著的文本/角色/资产必须有使用权或公有领域；当前 `~/novels` 原文只在本机，不应直接进入公开包；《爱与家庭》包的蒸馏摘要不能代表完整原文授权。
- **内容边界**：默认成人内容仅限成年且自愿；无意识/灌药/非自愿原剧情露骨生成需显式开启 `allowNoConsent` 开关（默认关闭）；`agePolicy` 保留。
- **成本/延迟**：P0 `fateplan` + `fatecheck` 增加调用；只在 `storyMode=restore` 且 `fateLine` 开启时；`fatesteer` 低频；模型失败静默不推进。
- **状态机风险**：`RP_PLOTRUN`（stage/node）、`canonReplay`（10 拍）、`RP_FATELINE`（目标层）三套语义必须明确：**章节完成/锚点提交只在 StateEngine/plotrun；目标层只做目标/Steer/验收视图**；P1 合并为 Story/Chapter/Scene/Anchor 单一真相源。
- **app.js 2998 行**：所有新逻辑下沉到新模块/`app_plotline.js`；设置页只增字段和 HUD 同行修改。
- **静态脚本门禁**：新增 `rp/fateline.js` 会触发多个 219 计数门禁；按实际值 220 同步并写原因注释；若不想动门禁，MVP 可定义在 `rp/plotbranch.js` 尾部（二选一，不混用）。
- **未验证/待验证**：PRD 中的 31 章示例与实际剧本映射、正式多端幂等、原作文本授权范围、成人/非自愿边界、P0 的 `fateplan` 是否可在不显著增加延迟下稳定工作。

---

## 15.1 P0 实现现状（2027-01-01）

- 已落地 WP1–WP5：`RP_FATELINE` 模块、`r_fate` 设置/HUD、`fatecheck`/`fatesteer`/`fateplan` 接线、`costPaid` 门槛、按 `trav.id` 会话隔离。
- P1 纯模块已落地：
  - `RP_STORY`（`www/rp/story.js`）：Story/Arc/Chapter/Scene/Anchor normalize/validate、ID/引用/类型约束/DAG 循环检查、`chapterCompletion`；`test_story.js` 89 pass；
  - `RP_STORYSTATE`（`www/rp/storystate.js`）：WorldState、幂等 turnId、乐观锁冲突、delta 白名单、快照/恢复、按 session 存储；`test_storystate.js` 24 pass；
  - `RP_STORYENGINE`（`www/rp/storyengine.js`）：init、currentChapter/Scene、chapterUnlocked、chapterStatus、proposeTurn（未知事件/跳未来章/无效贡献拒绝）、advanceChapter（仅完成章可切、幂等）、getCurrentEvidence；`test_storyengine.js` 25 pass；
  - `RP_STORYCOMPILER`（`www/rp/storycompiler.js`）：人工审核 authoring（review.approved 门、source_ref/version/mode 校验）→ Story JSON；支持嵌套 scenes/anchors 与顶层 anchors+anchor_ids 两种写法；不自动补 completion_predicate/required_player_roles/fixed_facts；`test_storycompiler.js` 19 pass；
  - P1-5 已把四个模块加入 `www/index.html`/`STARTUP-SOURCES` 并重建 `www/startup.js`；静态脚本 220→224、startup 源 138→142、物理 script 仍 82；`www/rp/backup.js` 加 `nd_storystate_`；`test_story_p1_shell.js` 8 pass；
  - P1-6a：`RP_STORY`/`RP_STORYCOMPILER` 支持 `north_star` 与章节 `cost/opponent/deadline/deadline_turns/end_hook/next_question`；新增试点 authoring `www/data/story_pilot_olddebt.js`（三章，人工审核）；`test_story_pilot.js` 13 pass（编译→init→证据提交→完成→切章全链）；`test_story.js` 89、`test_storycompiler.js` 19；`www/startup.js` 同步重建；
  - P1-6b：新增 `www/rp/storyruntime.js`（`RP_STORYRUNTIME`）：`compile/open/status/chapterPrompt/commitEvidence/advance/getState`；按 session 复用/校验 state、只输出当前章 prompt、证据提交委托 StoryEngine 并仅成功后保存、显式切章；`test_storyruntime.js` 29 pass；
  - P1-6c：`data/story_pilot_olddebt.js` 与 `rp/storyruntime.js` 加入 index/startup（静态脚本 224→226、startup 源 142→144、物理 script 仍 82）；`app_plotline.js` fatecheck 传当前章锚点提示并解析 `completedEvents/anchorsCompleted/playerContributions`，经 `RP_STORYRUNTIME.commitEvidence` 收口；试点章节只有 `goalMet && costOk && StoryEngine chapter complete` 才 advance 并 resolve，最后一章 `no_next_chapter` 也收口；`window.__lastStory` 调试；`app.js` 同行 HUD 追加 `hudHTML`；`test_story_wire.js` 18、`test_story_p1_shell.js` 12、`test_fateline_wire.js` 53；`app.js` 保持 2998 行；
  - P1-6d：`refreshStoryHud(line)` 在 `fateCheckNarrative` 的 `RP_FATELINE.save` 后刷新 `.chead-main` 的 `#story_hud`，首轮后即时出现命运线/试点 Story HUD；不改 `app.js` 行数、不重渲染聊天页；`test_story_hud.js` 22 pass；
  - P1-7：`RP_STORYJUDGE`（`www/rp/storyjudge.js`）确定性 Action Adjudicator：`compileRules`（forbidden/required terms、allowed_actions，非法规则不抛）、`checkIntent`（上下文/章节锁/未知事件/软硬规则、稳健 code 与 L0-L4）、`checkProposal`、`explain`；`test_storyjudge.js` 23 pass；未加入 index/运行时；
  - P1-8a：`RP_STORY`/`RP_STORYCOMPILER` 支持可选 `judge_rules`（forbidden_terms/required_terms/allowed_actions 浅校验，snake/camel 兼容），试点 authoring 加 `pilot_forbidden_absences`（去美国/骑马去美国/离开本市，hard/L3）；`test_story.js` 101、`test_storycompiler.js` 23、`test_story_pilot.js` 14；`startup.js` 已重建（144 sources）；尚未接入 index 或运行时；
  - P1-8b：`RP_STORYJUDGE` 已加入 `index.html`/`startup.js`（静态 227、startup 145、物理 82）；`fatePlanNarrative` 调 LLM 前执行 `checkIntent`，硬拦截直接返回确定性 plan（不再调 LLM），软/正常继续旧路径；`window.__lastFate.judge`；`test_story_judge_wire.js` 19 pass；
  - P1-9：新增 `RP_STORYCHECKPOINT`（create/validate/restore/add/latest/serialize/parse），支持 story/version/session 校验、独立快照、去重与上限；`test_storycheckpoint.js` 23 pass；未接 UI/运行时；
  - P1-10：新增 `RP_STORYMAP`（build/current/summary/nextChapter/progressFor），章节锁定/当前/完成与去剧透视图模型；`test_storymap.js` 17 pass；未接 UI；
  - P1-11：新增 `RP_STORYRELATION`（六阶段、逐阶前进、evidence 必需、allowSkip/allowRollback、applyToState）；`test_storyrelation.js` 25 pass；
  - P1-12：新增 `RP_STORYAUTO`（四模式、停止优先级、章节完成/强制门/L3-L4/关系变化/检查点/场景不可跳过）；`test_storyauto.js` 30 pass；
  - P1-13：新增 `RP_STORYSETTLE`（章末结算、完成锚点/计数/关系摘要、下一章去剧透预览、toText）；`test_storysettle.js` 23 pass；
  - P1-14：Story Map 章节地图 overlay（`www/js/app_storymap.js`）与入口按钮、`RP_STORYMAP` 加载；静态脚本 229、startup 147、物理 82；`test_storymap_ui.js` 19 pass；
  - P1-15：新增 `RP_STORYWORLD`（当前场景/地点/时间窗/期限/允许动作与 deadline 计算）；`test_storyworld.js` 24 pass；
  - P1-16：新增结算/检查点面板 `www/js/app_storypanels.js`，加载 `RP_STORYCHECKPOINT`/`RP_STORYSETTLE`；`nd_storycp_` 持久化；静态 232、startup 150、物理 82；`test_storypanels_ui.js` 31 pass；
  - P1-17：`parseFateCheck` 严格解析失败时保守 salvage 顶层安全字段（vars/booleans/note/events/contributions），坏尾不生成证据；`test_fateline_wire.js` 58 pass；
  - P2：新增 `www/js/app_plotending.js`（522 行）结局候选/结算 overlay，加载 `RP_PLOTENDING`/`RP_PLOTENDINGRUNTIME`；静态 235、startup 153、物理 82；`test_plotending_ui.js` 25 pass；
  - P2：小手机隐藏块接入聊天显示剥离与最新气泡数据（`app_smallphone.js` +207 行）；`test_smallphone_chat.js` 36 pass、`test_smallphone.js` 52 pass；
  - P1-18：`fatecheck` 前两轮空回复/解析失败后追加第 3 次缩窄上下文重试（`storyBlock≤1200`、`maxTokens:1600`）；`test_fateline_wire.js` 62 pass；
  - P2：新增 `www/rp/plotendinghook.js`（`RP_PLOTENDINGHOOK` 导演提示纯适配，未接 UI/未入 index）；`test_plotendinghook.js` 11 pass；
  - P2：`RP_PLOTENDINGHOOK` 已入 index/startup，并在 `app_plotline.js` 主叙事提提示中仅对已结算结局注入（未结算零变化）；静态 236、startup 154、物理 82；`test_plotending_hook_wire.js` 18 pass；
  - P2：新增 `RP_PLOTENDINGRUNTIME`（buildPlan/candidates/settle/prompt/status 适配 plotending 与 Story/State）；`test_plotendingruntime.js` 17 pass；未接 UI；
  - 四模块与 StoryRuntime 已接入 fatecheck/HUD，但仍是 P1 原型，未替换全量冻结 `RP_PLOTRUN`/关系/日历。
- 基线提交：`8d06aa0`（`feat/st-regex-compat`，已推送）。
- 测试：`test_fateline.js` 15 pass、`test_fateline_wire.js` 62 pass、`test_fateline_shell.js` 14 pass、`test_story.js` 101 pass、`test_storystate.js` 24 pass、`test_storyengine.js` 25 pass、`test_storycompiler.js` 23 pass、`test_story_pilot.js` 14 pass、`test_storyruntime.js` 29 pass、`test_story_p1_shell.js` 12 pass、`test_story_wire.js` 18 pass、`test_story_hud.js` 22 pass、`test_storyjudge.js` 23 pass、`test_story_judge_wire.js` 19 pass、`test_storycheckpoint.js` 23 pass、`test_storymap.js` 17 pass、`test_storyrelation.js` 25 pass、`test_storyauto.js` 30 pass、`test_storysettle.js` 23 pass、`test_storymap_ui.js` 19 pass、`test_storyworld.js` 24 pass、`test_storypanels_ui.js` 31 pass、`test_plotendingruntime.js` 17 pass、`test_plotending_ui.js` 25 pass、`test_smallphone_chat.js` 36 pass、`test_smallphone.js` 52 pass、`test_plotendinghook.js` 11 pass、`test_plotending_hook_wire.js` 18 pass；`npm test` 662/662。
- dev 真实冒烟：
  - `fateplan` 把“骑马去美国”判为 `feasible:false / risk:high`，主 prompt 出现 `【导演裁决】`，正文以语义空气墙拦下；
  - P1-6c（session `tmyco7n4112b`，`?v=p1_6c_smoke`）：`RP_STORYRUNTIME` 被 `fatecheck` 调用，返回 `completedEvents/anchorsCompleted/playerContributions`（本轮均空）；`window.__lastStory.ok=true`、`commit.ok=true`、`state_version=1`、`turn_id=fate:1`；章节 `ch-1` 仍 `complete:false`（`missing:[A1,A2]`），未误切章；该 soul 聊天头部未出现 `story-hud`（仅 `showTraverseChat` 路径拼 HUD，后续需决定 soul 头部是否也接）。
  - 后续复测：模型连续轮次只返回旧字段（`vars/progressed/goalMet/failureMet/costPaid/note`），`parseFateCheck` 得到空锚点证据，`fate:2` 后无切章；已修 `fateCheckMessages` 把 `completedEvents/anchorsCompleted/playerContributions` 放进最终 JSON schema，并让 `parseFateCheck` 兼容 `evidence.*`；`window.__lastFate.checkRaw/checkError` 已可观测；修复后再次真机返回 `(空回复)`、`checkError=parse_failed`（模型侧空回复，非解析器异常），正向证据真机待再测；全量测试 646/646。
  - 正向真机（同一 session）：`fatecheck` 返回 `completedEvents:["A1","A2"]`、`anchorsCompleted:["A1","A2"]`、`playerContributions:[{"event_id":"A1","role":"江柏"}]`，`commit.ok=true`、`state_version=5`、`chapterComplete=true`；下一轮 `costPaid=true`（童叶留家看珺珺）；再下一轮 `storyComplete && costOk` 通过持久状态收口，`advance.ok=true` 切到 `ch-2/sc-2`，`line.activeChapterId=ch-2`、`RP_STORYRUNTIME` 状态 `v=8`、`missing:["B1","B2"]`。修复 `advance` 不再要求当前轮 `goalMet`（仅要求 commitOk + storyComplete + costOk），并保留 `failureMet` 优先失败。
  - 修复 fatecheck 空回复/解析失败：同一 turn 最多 2 次尝试（`checkAttempts`），`maxTokens` 1200→1800；频繁空回复属于模型侧不稳定，仍待观察。
  - `fatecheck` 返回 `goalMet:true, costPaid:false` 时保持 `ch-1`，不再误推进；
  - 连续无进展（`stalled>=3`）触发 `fatesteer`，生成一条 `escalate` 建议，下一轮才注入；
  - 同故事新穿越会话各自独立（旧会话 `address:1` 未污染新会话）。
  - P1-14/16 真机（session `tmycsyjwv2va`，`fateLine=true, canonReplay=false`）：输入“江柏直接骑马去美国…”→ `__lastFate.judge={hardBlock:true, code:"forbidden_action", decisionLevel:"L3", reasons:["当前章行动必须留在旧账与旧码头线内，不能离开本市"]}`，`plan` 为确定性 L3（未等待 LLM fateplan），正文以语义墙挡回；下一轮 `fatecheck` 返回 `A1` 贡献、`goalMet:true, costPaid:true`，StoryState `ch-1→ch-2`（`state_version:3`，`completed:[A1,A2]`），`RP_FATELINE.activeChapterId=ch-2`；ch-2 下一轮 `B1`、`goalMet:true, costPaid:false`，line 留 `ch-2`（代价门槛生效）；再下一轮模型返回坏 JSON（`"anchors[]}'`）→ `checkError:"parse_failed"`，state 不变；已由 P1-17 salvage 修复。
  - P1-17 真机复测（session `tmycui3ps7gz`，`fateLine=true`）：单轮完成 ch-1（`A1/A2`、`goalMet:true, costPaid:true`，`ch-1→ch-2`、`v:2`）；ch-2 首轮模型空回复 `(空回复)` 两次 → `parse_failed`（模型侧空回复，非 salvage 问题）；下一轮 `B1`、`costPaid:true`、`goalMet:false`；再下一轮 `parseFateCheck` 实际 `salvaged:true`（坏 JSON 被保守恢复），`ledger:1`、`tongye_out:1`，state v4、仍 `ch-2`、`completed:[A1,A2,B1]`，`B2`/`goalMet` 尚未完成；salvage 真机生效。
  - P1-18 真机续跑（session `tmycvstt34tl`）：ch-1 单轮 `A1/A2` 完成进 ch-2；ch-2 `B1`、`costPaid:true`、`truth:2/signer:2/ledger_resolved:1`，state v5、仍 `ch-2`；`B2`“签字人反咬，旧账升级”始终未被模型正文写出，`completed:[A1,A2,B1]`，ch-3 未到达；期间再次出现 `(空回复)`/`parse_failed`（模型侧），第 3 次缩窄重试在真机未见触发记录（页面可能缓存旧脚本，待硬刷新复核）。
  - P2/全链真机续跑（同一 session `tmycvstt34tl`）：为验证 ch-3 引擎链路，手动 `RP_STORYRUNTIME.commitEvidence` 提交 `B2` 并 `advance` → `ch-3`（v7）；手动 `RP_FATELINE.resolveChapter` 对齐 line `activeChapterId=ch-3`；随后真机发送 ch-3：`checkAttempts:3` 且 `salvaged:true`，`C2` 完成；下一轮 `checkAttempts:1`，`C1/C2` 完成、`playerContributions:[C1/江柏]`、`costPaid:true`；StoryState v9、`completed:[A1,A2,B1,B2,C1,C2]`，`RP_STORYRUNTIME.status.storyComplete:true`、`advance.code:"no_next_chapter"`，`RP_FATELINE` outcome `status:"resolved"`。ch-3 模型侧自动完成；B2 仍需人工证据（模型缺口）。
  - `df55b79` fatecheck prompt：completion_predicate 为权威，不要求逐字复述 fixed_facts；真机新 session `tmycw8kru4za` 验证：ch-1 自动进 ch-2；ch-2 首轮 `B1`（v3），下一轮自动 `B1/B2`、`goalMet:true`、自动 `advance` 到 ch-3（v5）；ch-3 首轮 `C2`、`playerContributions:[C1]`（v6），但 `anchorsCompleted` 无 C1，`missing:["C1"]`。
  - `8d06aa0` fatecheck prompt：mandatory_participation 的 player_contributed 必须同时进入 completedEvents/anchorsCompleted 与 playerContributions；单元 `test_fateline_wire` 62 pass，真机待下一次硬刷新复跑（浏览器标签在续跑中重置）。
  - 已知边界：`fateplan` 增加一次主请求前的小调用；P1 仍需 Story/Chapter/Scene/Anchor 单一 StateEngine、地图/关系/自动推进/幂等；`RP_FATELINE` 仍是目标层，不是章节状态真相。

## 15. 外部调研摘要（保留）

- **Drama Manager / Façade**：全局剧情弧线 + 场景/beat；DM 只在关键处施加影响，不应确定性改写每句；对应“固定锚点 + 导演克制”。
- **Versu**：角色自主 utility；social practice 只给建议/affordance；改动机/压力，不替角色行动。
- **Storylets / QBN**：状态变量解锁事件；线索可任意顺序，最后用门槛收口；对应“锚点完成谓词 + 任意顺序证据”。
- **Waypoint narrative / Foldback**：作者只设路点；玩家可绕路；系统把路线 heal 回下一路点——即我们的 `foldback` 与命运收束。
- **Choice of Games**：Objective Testing Choices 让选项指向不同 Narrative Goals；累计 Secondary Variables 形成 End States；对应“目标化选项 + 多变量判定”。
- **zTracker Plot Steer**：Plot Log 独立不注入；只把最近一条下一步建议 + pacing 注入；对应我们的低频 `fatesteer`。
- **ScenePulse Quest Journal**：North Star + 主线/支线 + urgency + NEW/UPDATED/RESOLVED；对应 HUD。
- **AI Dungeon Story Cards**：关键词 lore 记忆，不是目标系统；目标推进不能靠关键词触发。
- **MemGuide / BOOKMARKS**：意图检索/missing-slot/主动 grounding 是记忆与信息缺口研究，不等于叙事目标；只借“缺什么状态”的提醒思路。
- **中文网文卷纲**：卷目标/对手/高潮/钩子；上卷结果制造下卷问题；每 3–5 章小兑现——对应 chapter 卡字段 `opponent/endHook/nextQuestion`。

主要来源：Roberts & Isbell 2008 DM survey；Evans & Short Versu；Emily Short《Beyond Branching》《Storylets: You Want Them》；Choice of Games《Axes of Success》《Vignette Structure》；zTracker（Zaakh）；ScenePulse（xenofei）；AI Dungeon Story Cards；MemGuide arXiv:2505.20231；BOOKMARKS arXiv:2605.14169；笔绿洲《网文大纲怎么写》。
