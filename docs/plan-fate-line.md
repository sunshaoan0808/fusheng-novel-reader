# 命运线收束（Fate-Line Convergence）方案记录

- 日期：2027-01-01
- 状态：**方案记录，未实现**；先记录，待外部调研后补对比与选型
- 适用：浮生 `RP_PLOTRUN` / 走原著线 / 续写模式
- 相关：`docs/plan-plotline.md`、`docs/BLUEPRINT.md`、`www/rp/plotrun.js`、`www/js/app_plotline.js`、`www/rp/distill_builtin.js`

## 1. 问题

纯自由续写 + 没有可见目标时，玩家会在几轮后失去方向：每轮都有戏，但不知道自己在追求什么，也不知道走错会失去什么。  
需要一层“命运线收束”：给最近三幕设定目标，让剧情朝目标发展；但**不能**把它做回硬节拍表——否则玩家没有选择，模型只会照单打勾。

## 2. 核心原则

**收束“幕末状态”，不收束“事件顺序”。**

- 每幕只规定 **1 个目标状态**（最多 2 个）+ **1 个必须付出的代价**；
- 怎么到达、谁付代价、真相公开到什么程度，留给玩家与模型；
- 否则就会变成上一轮第三幕重演那样：有节拍、有检查，但玩家在按分镜走。

三种模式分开：

| 模式 | 约束 | 用途 |
|---|---|---|
| `canon` 原著重演 | 硬节点 / 强制节拍 | 重演原剧本（第三幕 10 拍已落地） |
| `converge` 命运收束 | 软目标 + 幕末判定 | 自由续写但有拉力（本方案） |
| `free` 自由 | 无目标 | 纯沙盒 |

## 3. 双层目标

### 3.1 玩家可见：命运线 / 当前幕目标

- **主目标**：例如「天亮前弄清 87 万旧账，把珺珺安全带回来」
- **当前幕目标**：例如「拿到老季的底册」或「让老方交出验纸人的地址」
- **期限 / 代价**：例如「天亮前」「童叶不能进紫藤巷」「谁留下看孩子」
- **进度**：按状态变化，不按字数：
  - 底册：未取得 → 已取得
  - 老方：观望 → 配合
  - 童叶：同行 → 被排除
- **选项**：应由目标驱动（推进但代价高 / 绕路拿筹码 / 保人弃秘密），不是「上去 / 下去 / 坐着」。

### 3.2 模型侧：幕末状态与代价

每幕一张“命途卡”：

```json
{
  "act": "act-1",
  "title": "验纸",
  "goal": "拿到老季的底册，或让老方交出能验纸的地址",
  "cost": "童叶不能同行；江柏必须选谁留下看珺珺",
  "openVars": ["谁去城南", "谁留在码头", "童叶是否知道地址"],
  "deadline": "天亮前",
  "checkAt": "stage-end"
}
```

- **目标状态**：幕末必须为真的状态，1 个，最多 2 个；
- **代价**：不管怎么走，必须有人付出；没有代价就只是任务清单；
- **开放变量**：谁去、谁背锅、谁发现真相；
- **失败兜底**：未达到目标不硬拗，以“失败 / 偏航”收束，进入下一幕。

## 4. 运行时

1. **只在连续 2–3 轮没有状态推进时**注入一句“这一幕还缺什么”，不每轮压目标；
2. 幕末才做一次终点判定，判的是状态（谁掌握秘密 / 谁在场 / 谁付代价 / 关系是否不可逆），不是关键词；
3. 判定通过立刻停止提醒，交给下一幕；
4. 目标由玩家行动可达，但**不保证一定成功**；失败也是收束；
5. 不做自动生成命运线（先手动配 1–2 幕试跑）；自动生成会变成“AI 先写结局再拿角色填”。

## 5. 与现有模块的关系

- `RP_PLOTRUN`：继续负责幕/节点/进度；
- `RP_PLOTBRANCH`：负责“谁改写 / 哪条事件失效”；
- 命运线：只加“幕目标 + 幕末状态”层，不替代节点，不替代分支；
- `RP_PLOTRUN` 节点 `gate.requirements` 已有好感/信任/节点/标记/阶段门槛，可作为幕末状态判定的候选基础；
- 原著重演 `canonReplay` 的 10 拍前台节点继续硬；`converge` 不复用强制节拍，只复用状态与幕结构。

## 6. 首个试点：爱与家庭 · 后续旧账三幕

| 幕 | 目标状态（必须为真） | 代价（必须有人付） | 开放变量 |
|---|---|---|---|
| 第一幕「验纸」 | 拿到老季的底册，或确认老季肯当面验纸 | 童叶不能同行；江柏必须选谁留下看珺珺 | 谁去城南、谁留下、童叶是否跟着 |
| 第二幕「对账」 | 87 万的来路与签字人被证实 | 石望舒或童叶其中一个失去对局面的控制 | 谁背锅、公开到什么程度、老方倒向哪边 |
| 第三幕「收束」 | 旧账定性、珺珺安全；三人关系不可逆地重组 | 至少一个人离开 / 背责 / 失去信任 | 最后谁留下、谁走、江柏选谁 |

> 注意：以上是**试点目标卡**，不是原著既定剧情；目标状态可在试跑后调整。

## 7. 最小实现清单（待调研后确认）

- [ ] 命途卡数据（每幕 1 目标 + 1 代价 + 对手 + endHook + 开放变量 + 期限）
- [ ] 当前幕 HUD（North Star / 主目标 / 当前目标 / urgency / NEW-UPDATED-RESOLVED / 进度状态）
- [ ] 无进展提醒（连续 2–3 轮未推进才提示；missing-slot：缺证据/缺人/缺地址）
- [ ] 独立 Steer 调用（只给 1 个下一步 + 1 个 pacing hint：escalate / resolve / hold / twist；只注入最近一条）
- [ ] 幕末状态判定（状态变量组合，不是文本关键词；允许部分成功/失败/意外成功）
- [ ] 失败/偏航收束（进入下一幕，不硬拗）
- [ ] 目标驱动的选项模板（目标 + 方法 + 代价，3 类；不输出方向词）
- [ ] 试点：爱与家庭·后续旧账三幕

## 8. 外部调研：别人怎么做

调研日期：2027-01-01。重点看四类：学术戏剧管理、互动小说叙事结构、AI 角色扮演扩展、中文网文大纲实践。

### 8.1 学术 / 互动叙事

**Drama Manager（戏剧管理器）**
- Roberts & Isbell 2008 的综述把 DM 定义为：持续追踪叙事进度，协调对象/角色行动以达成某个叙事或训练目标的协调器。
- 核心张力是 **玩家自主 vs 作者意图**；综述明确说，如果 DM 只是**偶尔施加影响**而不是确定性改写，才更接近 interactive drama。
- Façade 的 beat-based DM 用一个“全局剧情弧线”选场景，再用场景内的 beat 去实现价值变化；不是直接写死每句台词。
- 借鉴：我们要做的是 DM 的“影响力”版本（给目标、给压力、给代价），不是替玩家做选择。

**Versu（社会模拟叙事）**
- 每个 NPC 有独立 utility 决策；所谓 social practice 只给**建议/affordance**，不直接控制角色；中央 DM 很少强推，主要调整欲望或给建议。
- 借鉴：如果目标是“让剧情朝某个方向收”，优先改**角色动机/局面压力/可用行动**，而不是改角色行动本身。
- 风险：完全强自主会回到“玩家漫无目的”；Versu 用社会情境（社交场景）提供局部目标，这与我们的“每幕目标”一致。

**Storylets / Quality-based Narrative（状态解锁叙事）**
- Emily Short 的总结：storylet = 内容 + 前置条件 + 对世界状态的改变；qualities 是数值状态，可表示物品、技能、剧情进度。
- 优点：多条线索可以任意顺序完成，最后用一个门槛 storylet 收口（例如找到 1–3 条证据后解锁“指认凶手”），不需要为顺序写大量分支。
- 代价：作者要手动维护 progress/completion qualities，容易簿记化；状态多时要处理“表面哪些 storylet”而非全部丢给玩家。
- 借鉴：每幕目标检查应该是 **质量/状态门槛**（证据、关系、把握、谁掌握把柄），不是“必须按 A→B→C 发生”。

**Waypoint narrative（路点叙事）**
- Emily Short 描述《Glass》的做法：故事有若干作者设定的 trigger/landmark；系统在话题空间里寻路，往下一个路点走；玩家可中途改道，甚至触发替代场景。
- 关键不是“锁死路线”，而是 **路线可以偏、但始终有下一个路点；引擎会 heal 回主线**。
- 借鉴：这正是“命运收束”的结构：幕末状态 = 路点；玩家可以绕路、可以付出代价，但不能无限漂移。

**Choice of Games 的 Objective Testing Choices**
- 选项不是“上/中/下”，而是分别指向不同的 **Narrative Goals**；每个选项测试不同技能，改变不同的 Secondary Variables。
- Climax Choices 测试累计的 Secondary Variables，返回 **End States**；多个目标的 End State 组合起来才是玩家看到的“结局”。
- 借鉴：
  - 选项模板应围绕“目标 + 方法 + 代价”，不是方向词；
  - 幕末判定应允许多个变量组合成“部分成功/失败/意外成功”；
  - 目标不要只有一个布尔值，最好有 2–3 个维度（例如：证据强度、关系代价、谁掌握秘密）。
- 另：Choice of Games 的 Vignette 结构强调“章节/小故事线性推进，内部用变量记录后果”，与 `RP_PLOTRUN` 的幕/节点结构天然接近。

### 8.2 AI 角色扮演 / SillyTavern 生态

**zTracker（Zaakh/SillyTavern-zTracker）**
- 模块化 tracker：`Plot Log` 跟踪当前 arc、open threads、stakes；`Plot Steer` 读 Plot Log 历史，**只建议下一个 beat + 一个 pacing hint**（escalate / resolve / hold / twist）。
- 关键设计：Plot Log 本身**不注入**正常生成；Plot Steer 只注入**最近一条建议**；tracker 是独立 LLM 调用，不是把整张表塞进主 prompt。
- 借鉴：这是和我们最接近的 runtime 方案：
  - 状态/目标日志与主叙事分离；
  - 只在需要时给“一个下一步建议 + 节奏提示”，不做每轮长计划；
  - 默认自动每轮跑会很贵、也会让模型每轮被提醒；我们应该用“连续无进展/手动”触发。
- 需注意：zTracker 的 tracker 生成可能顺带带入角色卡 prompt，需显式关掉；我们现有 `autofix/canoncheck` 已是独立调用，可沿用同样隔离。

**ScenePulse（xenofei/SillyTavern-ScenePulse）**
- Quest Journal 明确有：`North Star`（overarching life purpose）、Main Quests、Side Quests、Active Tasks；生命周期 `NEW / UPDATED / RESOLVED`；urgency（critical/high/moderate/low）；“从用户视角”表述。
- 借鉴：
  - 玩家可见 HUD 要有 **North Star + 当前幕主线 + 支线 + urgency + 生命周期**；
  - “目标状态变化”要在 UI 上有 NEW/UPDATED/RESOLVED 的反馈，而不是只藏在模型里；
  - 目标必须从**玩家视角**写（玩家想达成什么，不是作者想发生什么）。

**AI Dungeon Story Cards**
- Story Cards 是给 AI 的角色/地点/概念笔记，靠关键词 Trigger 激活；AI 不知道卡片存在；可以 pin，但每轮占上下文。
- 借鉴：Story Card 是**记忆/设定层**，不是目标层；不能指望关键词卡片来保证剧情朝目标收束。我们的命运线要独立于 lorebook/记忆。
- 风险：长期依赖关键词触发会漏召回；目标推进不应由“关键词出现”决定。

**目标导向 AI 记忆研究（MemGuide / BOOKMARKS）**
- MemGuide 用 intent-aligned retrieval + missing-slot filtering 选择记忆，提升多会话任务成功率；它解决的是“下一步还缺哪个槽”的信息选择，不是叙事兴趣。
- BOOKMARKS 用主动 grounding 保持角色行为一致性，解决长程记忆的“细节丢失”，也不是目标管理。
- 借鉴：
  - “还缺什么状态”可以用 **missing-slot** 思路生成提醒（缺证据/缺人证/缺地址），而不是笼统说“该推进了”；
  - 不要把“记忆召回”误当“命运线”；两者要分层。

### 8.3 中文网文大纲实践

来源：笔绿洲《网文大纲怎么写》。
- 四层：一句话主线 → 总纲 → 卷纲 → 章纲/细纲。
- 一句话主线要回答：谁、困境、想要什么、被什么挡着、最后得到或失去什么。
- 卷纲要写清：本卷目标、对手、阶段高潮、卷末高潮和钩子、本卷伏笔。
- 分卷按“局面变了”而不是字数平均；**上一卷的结果要制造下一卷的问题**。
- 章纲每章至少推进一件事；每 3–5 章给一次小兑现；章末停在还没答案的地方。
- 借鉴：
  - 命途卡加 `opponent`、`stageClimax`、`endHook`、`nextQuestion`；
  - 每幕结束必须改变局面，并给下一幕留下问题；
  - 玩家侧要有“小兑现”节奏，不要三幕都不给反馈。
- 注意：网文大纲是作者侧写作工具，不是运行时玩家目标系统；借鉴的是结构，不是把卷纲当 prompt 塞进去。

### 8.4 横向对比

| 系统 | 核心做法 | 可借鉴 | 不能直接搬 |
|---|---|---|---|
| Drama Manager / Façade | 全局弧线 + 场景/beat 选择，偶尔施加影响 | 幕目标、张力节奏、DM 克制 | 硬选场景、替角色行动 |
| Versu | 自主 agent + social practice 建议 | 改动机/压力而不是改行动 | 纯自主会漂 |
| Storylets / QBN | 状态 quality 解锁内容，任意顺序拼装 | 状态门槛、路点收口 | 手工簿记成本高 |
| Waypoint narrative | 作者路点 + 系统寻路 + 玩家可改道 | “幕末状态=路点” | 话题寻路依赖专门结构 |
| Choice of Games | Objective choices 指向不同目标；SV 组合成 End States | 选项=目标+方法+代价；多后缀判定 | 静态分支写作量 |
| zTracker Plot Steer | Plot Log 独立；只注入一条“下一步 + 节奏提示” | 独立 steer 调用、只给一条 | 每轮自动跑，过重 |
| ScenePulse Quest Journal | North Star + 主线/支线 + 生命周期 + urgency | 可见目标 HUD、状态反馈 | 自动抽取可能产生噪声 |
| Story Cards | 关键词 lore 笔记 | 设定/记忆层 | 不是目标系统 |
| 中文网文卷纲 | 卷目标/对手/高潮/钩子、卷末局面变化 | 命途卡字段、卷间因果 | 作者侧工具，非运行时 |

### 8.5 对本方案的修订

调研后保留原方案骨架，补四点：

1. **加“路点”语义**：明确每幕目标是 waypoint / end state，允许玩家绕路；系统只在偏离过久时把剧情“heal”回目标，不要求事件顺序。
2. **选项结构改成 Objective Choices**：每个选项必须标注“目标 + 方法 + 代价”，并改变 2–3 个状态变量；不输出无目标的方向词。
3. **HUD 用 Quest Journal 结构**：`North Star / 当前幕目标 / 支线 / urgency / NEW-UPDATED-RESOLVED`，玩家随时看到；模型侧只保留压缩版。
4. **加独立的 Steer 调用而不是长计划**：只在连续无进展或玩家主动求提示时，输出“缺哪个状态 + 一个下一步建议 + 一个 pacing hint（escalate / resolve / hold / twist）”；每次只注入最近一条。默认不每轮自动调用。

另补两个字段：`opponent`（谁在阻止目标）与 `endHook / nextQuestion`（这一幕结束给下一幕留什么问题），来自中文卷纲实践。

### 8.6 参考来源

- Roberts & Isbell, *A Survey and Qualitative Analysis of Recent Advances in Drama Management* — https://cs.uky.edu/~sgware/reading/papers/roberts2008survey.pdf
- Evans & Short, *Versu—A Simulationist Storytelling System* — https://cs.uky.edu/~sgware/reading/papers/evans2014versu.pdf
- Emily Short, *Beyond Branching: Quality-Based, Salience-Based, and Waypoint Narrative Structures* — https://emshort.blog/2016/04/12/beyond-branching-quality-based-and-salience-based-narrative-structures
- Emily Short, *Storylets: You Want Them* — https://emshort.blog/2019/11/29/storylets-you-want-them/
- Choice of Games, *A Taxonomy of Choices: Axes of Success* — https://choiceofgames.com/2018/01/a-taxonomy-of-choices-axes-of-success
- Choice of Games, *Vignette Structure as a Means of Controlling Branching* — https://choiceofgames.com/2010/01/vignette-structure-as-a-means-of-controlling-branching
- zTracker — https://github.com/Zaakh/SillyTavern-zTracker
- ScenePulse — https://github.com/xenofei/SillyTavern-ScenePulse
- AI Dungeon Story Cards — https://help.aidungeon.com/faq/story-cards
- MemGuide — https://arxiv.org/abs/2505.20231
- BOOKMARKS — https://arxiv.org/abs/2605.14169
- 笔绿洲《网文大纲怎么写：从一句话到能连载的章纲》 — https://inkoasis.ai/blog/how-to-outline-a-web-novel

### 8.7 结论

外部方案基本分成两条路：
- **强导演**（Façade 式 beat 选择、硬事件）：适合原著重演，不适合自由续写；
- **状态 + 路点 + 轻 steer**（Storylets / Waypoint / Plot Steer / Quest Journal）：适合我们的 `converge` 模式。

所以本方案的方向是对的，但要把“目标卡”再做成 **waypoint + 状态变量 + 选项目标化 + 可见 Quest Journal**，并用**低频率独立 Steer 调用**，而不是每轮把三幕目标塞进主 prompt。

## 9. 非目标

- 不把自由聊天改成任务清单；
- 不用每轮硬节拍；
- 不自动生成“AI 先定结局”；
- 不改变 `canonReplay` 的硬节点语义；
- 不引入远程脚本或外部服务依赖。
