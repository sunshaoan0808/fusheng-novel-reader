# 同修（ND_STUDY）数据与命令契约 v1（P0-01 冻结）

冻结日期：2026-12-13。适用范围：同修引擎（`www/rp/study.js` 及 `study_*.js` 拆分模块，见 §17 模块地图）的持久化、命令身份、证据、迁移与今日待办。本文先于 P0-02/P0-03 实现；后续单不得绕过本文自造同义字段。实现与本文冲突时，先改本文并评审，再改代码。

## 1. 基本原则

1. **命令显式目标身份**。任何读写不得从全局 active 猜目标；`active` 只用于导航。
2. **事实先落盘，再生成角色文案**。文案/日记/群聊失败不回滚证据，也不得把未落盘的记录说成永久成果。
3. **只追加事实，状态是查询结果**。Evidence/Review 事件可追加，掌握、进度、待办由查询导出，不在三处各存一份互相漂移的布尔值。
4. **旧数据只读兼容**。迁移只读旧键生成新结构；失败时旧课仍可读，坏 JSON 原串保留，禁止以空对象覆写。
5. **同名不同物**：`runId` 在书包会话中已存在（`CHAT.runId`/`bagRunIdOf`），本文件统一使用 `lessonRunId` 指代课次，不复用模糊 `runId`。

## 2. 存储结果（repository）

所有写入口返回同构结果：

```js
{
  ok: Boolean,             // 调用是否可继续（内存写入成功即 true）
  durableSaved: Boolean,   // 是否确认写入持久层；no-storage/quota 时为 false
  storageMode: "localStorage" | "memory",
  revision: String,        // 写入后（或冲突时当前）内容 revision
  conflict: Boolean,       // 可选：revision 不匹配，拒绝覆盖
  error: String | null
}
```

- `ok=true, durableSaved=false`：本次会话可继续使用内存值，但刷新会丢；UI 必须显示“未保存”横幅，并提供重试与导出。
- `ok=false`：持久写入失败且未接受新值（课程库容量守卫）；内存副本按入口约定回滚或保留，必须给用户明确错误。
- 无 `localStorage`（Node/隐私模式）时 `storageMode="memory"`，**不得**返回 `durableSaved=true`。
- `revision` 是内容摘要，用于检测旧快照覆盖；跨标签页写冲突时返回 `conflict=true`，不覆盖，提示重新载入或导出本地草稿。

## 3. 身份字段

### 3.1 课程（course）

```js
{
  schemaVersion: 2,        // 当前结构；旧课缺省视为 1
  id: "import-... | doe-interaction",
  kpVersion: 0,            // 每次重抽 +1；旧课缺省 0
  tutorRef: {              // 统一讲师身份
    pkgId, name, novel,
    kind: "novel" | "historical",   // 预留；旧数据按 novel 是否存在推断
    cardId, subject, sourceLabel    // classic_tutor/1 预留，P0 不生产卡片
  },
  ...
}
```

未知旧字段必须原样保留；`normalizeCourse` 只补缺省与夹取范围，不重建对象。

### 3.2 课次（lessonRun）

```js
{
  schemaVersion: 2,
  lessonId,                // 课程身份
  lessonRunId,             // 课次身份；新建即生成，legacy 由旧键+startedAt 稳定派生
  previousRunId,           // 重学时的上一课次（可空）
  startedAt, updatedAt, completedAt,
  runCompletedAt,          // 本次短课结束（不等于整章 completedAt）
  runStatus,               // active | paused | completed
  pausedAt, pausePoint,    // { kpId, stepId, kpIndex, stepIndex, phase, prompt }
  activeDurationMs, activeSince, // 有界活跃时长；单次间隔最多计 5 分钟
  selectedKpIds: [],       // 本次范围 1~3 个；空表示整课（P0-04）
  coveredKpIds: [],        // 同一课程跨短课次已覆盖的点；走完最后一个才写 completedAt
  messages: [],            // 持久课堂流：user / judge / aid，带 attemptId 与 evidenceId
  aids: [],                // 提示/讲解历史，只追加，跨 step 不丢
  ...
}
```

**短课次语义（P0-04）**：`complete` 只把本次 `selectedKpIds` 记入 `coveredKpIds`；`coveredKpIds` 覆盖整课才写 `completedAt` 与完成日记，否则只写 `runCompletedAt` 和 `diary.status="paused-run"`。`continueRemaining` 新建 run 并携带已覆盖集合，旧 run 归档。`pause` 只写暂停点，不改完成状态；`resume` 从同一 `lessonRunId` 的暂停点继续。

`lessonRunId` 一旦生成不得因重启变化。legacy 规则：`legacy-<lessonId>-<startedAt||0>`，并写入迁移 manifest 的 `legacyRuns` 映射，重复启动不再随机生成。

### 3.3 证据（Evidence）

```js
{
  id,                     // 旧 id 保留；冲突时加映射后缀，不重编号历史
  evidenceType: "derive" | "teachback" | "review" | "exam", // 缺省 derive
  kpId, kpVersion,
  stepId, mode, question,
  answer,                 // 完整原答；给模型的截断另记 answerTruncated
  verdict,                // correct | partial | wrong | unjudged
  criteriaEvidence: [], missingCriteria: [], misconception: "",
  attemptId, requestId,   // 幂等/重试用
  hintLevel, wasExplained, independent,
  judgeSource, model,
  pendingJudge,            // 先存待判；无模型/断网/超时为 true，不判错
  judgements: [],          // 同一 attempt 的判定版本；重试只追加，不覆盖历史
  ts
}
```

**作答先存（P0-05）**：`answer` 在发模型前写入完整原答与 `pendingJudge`；无模型开放题也保存为待判。锁按 `lessonId|lessonRunId` 隔离，A 课判分不挡 B 课；`attemptId` 相同则重试只更新同一条证据。迟到结果必须同时匹配 `lessonRunId`、`kpVersion` 与当前 step，否则只记在原课次/标记 stale，不推进当前课堂。超时释放锁并保留待判。

**掌握（P0-06）**：`masteryStateOf` 只认证据——一次课堂独立 correct（未提示/未讲解）加一次不同本地日的独立复习 correct 才是 `mastered`；仅有课堂证据是 `classroom`，旧 `derived` 无证据是 `historical`。复习间隔统一 1/3/7/16/35 天（P1-07，`REVIEW_LADDER` 唯一运行时常量，页面说明由其生成）；旧档 21 天到期后正确进 35、模糊保持 21、忘记回 1，旧 40/60 保留原值，读档不改 due/interval；35 天档到期后独立答对且已掌握才毕业（P1-02）。自评只改排期，不升级掌握；`unjudged` 不进错题密度、课后卡卡住点或掌握。

未落盘或 `unjudged` 的记录不得生成永久关系事件；`unjudged` 不进入错题密度与掌握升级。

## 4. 命令契约

统一命令对象（引擎内部与公开接口均可裁剪字段，但不得改变语义）：

```js
{
  courseId, lessonRunId, kpId, kpVersion,
  stepId, phase, attemptId, requestId,
  expectedRevision
}
```

| 命令 | 目标 | 写入 | 失败语义 |
| --- | --- | --- | --- |
| `start/resume` | 显式 lessonId 或当前导航 | 新建或读取 lessonRun | 读坏 JSON 保留原串，返回空/错误，不覆盖 |
| `answer` | lessonRunId + attemptId | 先存 answer/pendingJudge，再追加 Evidence | 网络/模型失败→`unjudged`，保留原答；同 attempt 重试只追加判定版本 |
| `hint/explain` | lessonRunId + stepId | 追加援助记录 | 保存失败仍返回文案，附 `durableSaved=false` |
| `complete/takeBreak` | lessonRunId | 事实结果 + 待投递事件 | 先落事实；文案/日记失败可重试，不重复证据 |
| `gradeReview/reviewAnswer` | lessonId + reviewId/thread | 客观结果 + 自评分开存 | 自评只改排期；客观正确才升级掌握 |
| `applyExtraction` | courseId | 新 kpVersion + 归档旧 run | 归档失败则中止，不覆盖旧证据 |
| `deleteCourse` | courseId | 删课程 + 进度 | 进度删除失败返回 `ok:false/partial`，残留作为 orphan 可恢复 |
| `reset`（重学） | lessonId | 归档旧 run + 新 runId | 归档失败不静默清空 |

`expectedRevision` 缺省时由引擎使用读取时记录的 baseline；显式传入时以传入值为准。冲突返回 `conflict=true`，不写盘。

## 5. 查询契约

- `revisionOf(key)` / `studyRevision(lessonId)`：内容摘要；无数据返回空串。
- `storageStatus()`：`{mode, available}`；`available` 仅表示持久层可用。
- `recoverable()`：`{corrupt:[], orphans:[], archives:[], migrations:{}}`，只报告，不自动删除。
- `archivesFor(lessonId)`：旧 run/旧版本快照列表，含 `archiveKey/sourceHash/reason/kpVersion/runId/savedAt`。
- `exportData()`：全部同修键 + 日记键的只读导出对象，供下载备份。
- `masteredCount`/今日待办等仍由查询导出；P0-01 不新增掌握布尔真值。
- `masteryOf(lessonId,kpId,now)` / `masteryLabelOf(state)`：掌握等级与状态词；`masteredCount/weeklyReport/learnerProfile/diaryDraft` 同口径。
- `runInfo(lessonId)` / `remainingKpsOf(s)`：当前课次范围、暂停点、活跃时长、已覆盖与剩余点。
- `messagesOf(lessonId)`：持久课堂流（最近 200 条；原答完整保存在 Evidence）。
- `pause/unpause/setRunScope/continueRemaining`：暂停点与短课次命令；`setRunScope` 只允许作答前改范围。

## 6. 迁移契约

1. `migrationId` 由迁移类型 + 目标键 + 源摘要生成；manifest 记录 `{committedAt, sourceHash, targetHash, bytes}`。
2. 影子写入 `nd_study_migration_shadow:<id>` → 回读校验（记录数/关键关联/内容 hash）→ 写目标 → 回读校验 → **最后**写 manifest committed → 清理影子。
3. 任一步失败：不写 manifest；旧键与旧目标保持可读；下次启动重试。已写目标但未提交时，重试以同内容覆盖，不重复归档/不重复 run。
4. 坏 JSON：原串写入 `nd_study_corrupt:<keyHash>:<ts>` 并登记 recovery；原键不改；同一源摘要只备份一次。
5. 孤儿进度：保留在 `nd_study_v2:<id>`，登记 recovery，不自动删。
6. 重抽：旧 progress 先归档到 `nd_study_archive:<lessonId>:<sourceHash>`，再写新 kpVersion；归档写失败则中止重抽。
7. 重学：旧 run 先归档，再生成新 `lessonRunId`；归档保留原答、复习、编组。
8. `reset`/`applyExtraction`/`deleteCourse` 不得吞写失败；回读确认后才报告成功。

## 7. 旧接口适配清单

| 旧接口/字段 | 新语义 | 兼容方式 |
| --- | --- | --- |
| `save(s)` 返回 boolean | 返回存储结果 | 调用方只读 `.ok`；新增 `.durableSaved` |
| `rawSetKey(k,v)` 返回 boolean | 内部兼容布尔 | 新代码用 `writeKey(k,v)` 结果 |
| `writeCourses(list)` | `{ok,durableSaved,storageMode,revision,error}` | 保留 `ok/error/bytes` |
| `nd_study_v1` | legacy run | 迁移后保留旧键 |
| `nd_study_v2:<lessonId>` | lessonRun 存储 | 旧内容归一到 schemaVersion 2 |
| `course.version` | 历史字段 | 保留；新增 `schemaVersion` |
| `L.summary` | 课后摘要 | 不当作本课证据结论 |
| `markReviewDone/gradeReview` | 三条排期入口 | P0-07 统一 scheduler；P0-01 只冻结语义 |

## 8. 冻结的边界

- P0-01 不实现 lessonRun 全量字段、不拆 `study.js`、不改 `www/rp/llm_roles.js`。
- `classic_tutor/1` 只在 `tutorRef` 预留 `kind/cardId/subject/sourceLabel`；人物卡生产与四项验收属 P1。
- 本文的 `durableSaved/revision/conflict` 先由 P0-02 落地，`migrationId/manifest/archive` 由 P0-03 落地。

## 9. 主动提醒与成本闸（P0-10/P0-11）

### 9.1 提醒账本（`nd_study_reminders`）

- 存储：`{version:1, items:{<reminderId>:{...}}, order:[...]}`，最多保留 24 条，按 `at` 新→旧。
- 状态：`queued`（已决策/可能已出文案）→ `acked`（聊天历史确认落盘）；计划已变时 `queued` 条目转 `invalidated`；失败可转 `failed`。`persisted` 为 P1 细分预留，P0 由历史回读直接补 `acked`。
- `reminderId` 稳定由 `dayKey + channel + taskId` 派生；同一提醒重试复用同一 id，不产生第二条。
- 同日总量：一个本地自然日内 `acked` 至多一条，跨导师/跨课程合计；显示截断仍按 `getTodaySlice` 最多三条，积压数保留。
- 候选：`reminderCandidate({now,channel,history,roleName,minuteBudget,reviewBudget})` 只读 `getTodaySlice().planned`；deferred 任务不进入候选，已入账但计划 revision 变化时旧候选失效。
- 导师：候选取任务自身的 `task.tutor`；调用方传 `roleName` 时只匹配本课导师，不把别人的课塞进当前会话。
- 确认：`ackReminder(reminderId,{messageId,now,taskId,tutor})` 只在聊天历史 `durableSaved` 后调用；`reconcileReminders(history,now)` 在启动/下次决策时按消息的 `hbReminderId` 补 ack。
- `runCheck` 只返回 `{reminderId,messageId,taskId,tutor,study}`，**不得**在模型成功后直接 markReminded；`need=false`、调用失败、解析失败、历史写失败都不消耗当天额度。
- 安静时段/提醒关闭：`studyInjection` 返回 `skipped:"quiet"|"off"`，不请求同修文案；普通剧情骰子保持原 `rollDice` 行为。
- 兼容：旧 `nd_study_reminded` 仍读；`markReminded/remindedToday` 适配到账本，旧页面不报错。

### 9.2 用途、预算与用量（`nd_study_usage` / `nd_study_price`）

- 用途：`studyTeach|studyJudge|studyExtract`。P0 不注册进 `llm_roles`；`resolvePurposeCfg` 先尝试 `LLM_ROLES.resolve(purpose)`，未指派回退 `chat`。P1 注册用途时必须同时改 `ROLES/ROLE_NAMES`、设置 UI 与迁移测试。
- 预算（每课次；抽取按 `courseId+sectionId` 单列）：
  - 判分（含变式题）：8 次/课次；
  - 全部远程请求：12 次/课次；
  - 抽取：2 次/章（含重试）。
- 先扣额度再发请求；超时/失败也计数。额度耗尽：开放题判分转 `unjudged`（原答保留、不推进），主讲/陪练/考官回退脚本或模板，抽取返回 `budgetExhausted` 且不发请求；不静默换更贵模型。
- 用量：每次请求记录 `purpose/requestId/attemptId/lessonRunId/provider/model/tokensIn/tokensOut/usageKnown/ms/error/retry`，日志最多 40 条；无 usage 必须 `usageKnown=false`。
- 费用：仅当每条请求都有 usage 且配置了单价（`nd_study_price={in,out}`，每百万 token）才计算；缺任一返回 `{known:false, reason:"no-usage"|"no-price"}`。`usageLine` 有费用写“估算”，无 usage 写“模型未返回用量”，不展示余额。
- 一次提交只发一次判分：`judgeLocks` 与 `attemptId` 继续生效；用量账本不改变重试幂等。


## 8. 经典导师卡（P1-05）

随包数据由 `tools/sync_classic_tutors.py --src <唯一源> --region CN` 生成
`www/data/classic_tutors/index.js`（12 卡、CN 地区许可下 270 条引文），
`www/rp/classic_tutors.js` 在 `rp/study.js` 前加载，离线 `file://` 无需 fetch。
引文三层过滤：生成时（verified/display/eligible_for_retrieval 三布尔 true +
正文/source/locator + 地区许可显式清单）、读取时（load 复验、quote 只查本卡）、
提示词/展示时（只用教学视图；引用只认本卡 quoteId，应用拼逐字正文与出处，
未知 id/自填引文拒绝）。费曼/门捷列夫/图灵零引文，仍可作教学角色，
ledger 断链标「概念索引，不作引文证据」。tutorRef 七字段
`{kind,cardId,name,subject,sourceLabel,pkgId,novel}`，历史卡 id 为
`historical:<cardId>`，与小说 `pkgId|name` 分开；目录不可用时保留存档引用，
不误选同名小说角色。卡为草案（draft），公开版开放前需内容验收。

## 15. P0-r1 页面、路由与返回契约（2026-12-14）

基线：`main` `c7a038c`，施工分支 `feat/tongxiu-r1`，worktree `fusheng-tongxiu-r1`。本轮把同修升为底栏一级入口，并冻结以下页面树。安装包 build-info、真机视口与录像仍待 A7 真机补录；本文件记录的是代码与自动化的可复验部分。

### 15.1 一级入口与根层

- 底栏五项同权，顺序固定：书架 / 聊天 / 同修 / 创作 / 我的。同修紧跟聊天之后。
- 点底栏「同修」永远回到根页「今天」，不保留上次的课堂/详情路由；深链进入课堂时返回栈指向「今天」。
- 根层只切换三页：今天 / 课程 / 手札。进入详情、设置、课堂、复习、向导后收掉这排根层导航。
- 课堂、复习页隐藏全局顶底栏，保留自己的返回；离开课堂清 `studymode`，不把全屏态带回一级页。
- 冷加载：先出骨架，`RP_LAZY.ensureGroup("studyui")` 成功后重画；失败留在可重试骨架。加载中切到聊天/其他底栏页，迟到回调按导航代次丢弃，不得盖回同修。

### 15.2 路由与返回栈

| route | 页面 | parent |
|---|---|---|
| `today` | 今天（默认根页） | 无（全局返回规则） |
| `courses` | 课程列表 | 无 |
| `journal` | 手札时间线 | 无 |
| `todayAll` | 全部待办 | today |
| `course` | 课程详情 | courses |
| `settings` | 课程设置（导师/范围/模式/编组/暂停/导出） | course |
| `manage` | 课程管理（删除影响说明） | course |
| `journalDetail` | 本次手札（一句原话 + 未解点 + 全量向下查） | journal 或调用方 |
| `classroom` | 课堂 | 调用方（今天/课程/书架/世界/消息） |
| `review` | 今日一题 | today |
| `weekly` / `profile` | 周报 / 画像 | journal |

- `openStudy(route, target, returnTo)` 只携带身份（`courseId/reviewId/kpId`），不复制业务数据；写命令仍按 §2 返回同构结果。
- 根页 `__backAction = null`；深页 `__backAction = studyBack()`，按 parent 回上一屏，不跨到书架。直接调用旧 `showStudy()` 的入口归到课堂路由。
- 从书架/世界/聊天深链进入同修时，parent 记录发起页（`product`/`chat` 等），返回原路回到发起页；同修内部深页才按路由栈回上一屏。
- 导航与创建分离：进入今天/课程/手札只读查询，不隐式开课；只有点「继续」或「开始/开新节」才调用 `resume()`/`startLesson()`。

### 15.3 一屏一件事

- 今天：最多一张主卡（第一条 `getTodaySlice` 任务），余量只给「其他待办 N ›」文字链接；无任务时有课显示「选一门继续」，无课显示一张本地样课，并保留「用自己的书」。
- 课程：列表 → 详情只给「继续这一问 / 开始第一课 / 开新一节」一个主动作；删除挪到课程管理并说明影响。
- 课堂：只挂当前问、轻顶栏、输入和单层求助菜单（提示/换个例子/直接讲/先跳过/回原问）。课程列表、目录、范围、目标、导师、出处、模式、编组、导出不再进课堂 DOM；待补问收进对话流末尾。
- 课后：下课后第一屏只摘一句原话、一个未解点和下次约定；复习安排、变式题、目标产出与全量证据在「本次手札」向下展开。
- 复习：先答或翻面，答后允许「收手」，下一题需主动点；翻面后作答不计独立证据。
- 书架：只留一条有上下文的续学链接（第一件待办或未完成课），不再逐课铺卡；周报、画像、剧情提示分别在同修手札/今天。
- 世界房间、书籍详情、角色留言的同修入口都落到今天或精确任务，不再各自拼一套聚合页。

### 15.4 掌握与隔日一题

- `masteryStateOf` 只认当前 `kpVersion` 的证据；版本不符的证据不参与掌握。旧档缺版本按 0 兼容。
- 掌握要求：独立课堂正确（`mode=self`、`independent`、无提示/讲解）之后，发生一次时间更晚、本地日期更晚、同版本的独立复习正确；只比日期不同或补录的旧复习不能反向证明掌握。
- 今日一题的指定卡排在预算内第一张；重复作答回调复用 attempt，不重复排期。

## 16. P1-r2：复述 / 错题 / 闪卡 / 计划 / FSRS / 学科视角（2026-12-14）

基线 `main` `35ac46a`，施工分支 `feat/tongxiu-r2`。本节只新增可兼容读的字段与查询，不改变 P0 的掌握、复习阶梯、证据账本和存储守卫。所有写入口仍返回 §2 的 `{ok,durableSaved,storageMode,revision,conflict,error}` 同构结果；以下省略重复字段。

### 16.1 费曼复述（teachback）

- 命令：`submitTeachback(lessonId, text, now, {attemptId, focus, kpId, stepId}) → Promise<result>`。
- 证据：`mode="teachback"`、`evidenceType="teachback"`、`phase="teachback"`、`independent=false`、`wasExplained=true`、`attemptId`、`missingCriteria[]`、`teachbackGap`、`judgements[]`。原答先存，模型失败/超时/无模型为 `verdict="unjudged"`、`pendingJudge=true`，不判错。
- 掌握：`masteryStateOf` 只认 `mode="self"` 与 `mode="review"`，复述永不升级掌握，也不进入错题本。
- 缺口：无模型用 `teachbackMissing` 生成可自检缺口；有模型时 `missing` 有值而 `verdict="correct"` 强制降为 `partial`。
- 幂等：同 `attemptId` 重放返回原证据，不重复写；空复述拒绝。
- 费用：tag `study-teachback` 计入本次课次的判分桶（`BUDGET.judgePerRun`）。

### 16.2 错题本

- 事实来源：既有 Evidence。`wrongbook(now,{includeResolved})` 只读聚合，不新增错题存储；`pendingJudge/unjudged`、teachback 排除。
- 分组键：`lessonId|kpId|kpVersion|kind`。同一知识点、同一版本、同一错因只一条；`kind` 取证据冻结的 `misconceptionKind`，旧证据按规则兜底 `classifyMisconception`。
- 分类：`value`（数值/单位）、`concept`（概念混淆/否定词）、`direction`（方向相反）、`incomplete`（表述不完整/未答到）、`other`。
- 归档：同一条错题的重练证据（`mode="retry"`、`retryOf=entryId`、`independent=true`、`verdict="correct"`）覆盖 **两个不同本地日** 才 `resolved`；同日重复只记 `retrying`。
- 换例：`retryWrongEntry(entryId, now)` 创建 `s.wrongRetries[]`，冻结 `{entryId, kpId, kpVersion, stepId, question, expect, kind, focus}`；`submitWrongRetry(lessonId, retryId, text, now, {attemptId, seenConclusion})` 写入 `mode="retry"` 证据。重练不推进课程游标、不改知识点状态。
- 旧版本：`entry.kpVersion` 与当前 `s.kpVersion` 不同时拒绝换例，提示按新版本重学。

### 16.3 闪卡三来源与抽样验证

- 卡字段增量：`source`（`classroom|mistake|manual`）、`deckId`、`entryId`、`front`、`back`、`standard`、`expect`、`contentVersion`、`quality`、`suspended`、`history[]`。旧卡缺省按 `source="classroom"` 兼容。
- 课堂来源：`ensureReviewCard` 写 `front`/`back`/`standard`/`contentVersion`；结论或题面变化时原地升内容版本并清除旧质量标记，不改 due。
- 错题来源：`addMistakeCard(entryId)` 用换例题面与冻结规则建卡；同一错题已有 pending 卡时不重复建。错题卡的 `contentVersion` 按冻结的换例题面计算，抽样不得拿课堂原问把它误判为旧版本；`repairCard` 也按原错题重新生成换例题面。
- 手写来源：`addManualCard({lessonId, front, back, standard})`；`standard` 为空时 `answerReviewCard` 返回 `selfOnly=true`，只能翻面自评，自评只调排期。
- 版本：`updateManualCard` 修改正面/背面/标准答案即升 `contentVersion`；改标准答案不会沿用旧的通过记录。
- 抽样：`sampleVerify(lessonId,{ratio,seed,now})` 按 `seed + cardId` 摘要确定性抽样；检查空题面、缺知识点、版本过旧、正面泄题（含背面实质片段）、同组重复。`bad` 卡写 `quality={status:"bad",reasons}` 并 `suspended=true`，退出 `dueReviewCards`；`repairCard` 自动重算课堂/错题卡，手写卡仍需改题面，否则拒绝解除暂停。
- 卡组：`deckOverview(now)`、`deckCardsOf(lessonId, now)` 只读聚合；`removeCard` 移出卡组。

### 16.4 动态计划偏差与中断恢复

- 存储：`nd_study_plan_v1` = `{version, revision, minuteBudget, dayKey, todayLimit, deferTaskIds, acceptedAt, lastProposalAt, lastVisit, interruptedAt, daysAway, recovery}`。坏 JSON/缺失按默认计划读取，不抛错。
- 偏差：`planDeviation(now)` 以未应用计划的 `getTodaySlice({ignorePlan:true})` 计算；落后 ≥3 天或积压 ≥2×日量才 `needsReplan=true`。
- 建议：`proposePlanChange(now)` 返回纯建议 `{proposal:{revision, action, dayKey, minuteBudget, todayLimit:1, deferTaskIds, ...}}`；同一计划 6 小时冷却内只返回 `cooldown=true`，不重复打扰。
- 接受：`acceptPlan(revision, now)` 先重算偏差，revision 不一致返回 `conflict=true`，不写盘；接受后今日路线只保留 1 件、低优先任务进入 `deferred`（链接仍回到原处），revision 递增。**不改掌握、证据、复习 due 或课程进度。**
- 到访/中断：`studyVisit(now)` 只记录 `lastVisit`；两次到访本地日相隔 ≥7 天才写 `interruptedAt/daysAway`，新的 ≥7 天间隔覆盖旧记录。`recoveryPlan(now)` 给最多两问诊断；`acceptRecovery(now)` 只记录接受，不补作业；接受后下一次跨日到访清除中断标记，未接受则保留提示。

### 16.5 FSRS 个性化间隔（P1 只评估与影子）

- 排期历史：`applyReviewSchedule` 在卡上追加 `history[]`（最多 12 条）`{at,signal,intervalBefore,intervalAfter,dueBefore,dueAfter,reviewCount,graduated?}`。历史只用于评估，不参与掌握。
- 离线评估：`fsrsEvaluate()` 汇总各卡 history，计算 FSRS 与固定阶梯基线（0.9 到期回忆）的 Brier/LogLoss、样本量、复习负担；样本 <4 返回 `insufficient`，≥12 且 Brier 改善 >0.01 才 `recommend=true`。
- 影子：`fsrsShadow(now)` 用简化 FSRS 状态给到期卡算建议间隔与 `deltaDays`，**不写 due**；`setFSRSMode("off"|"shadow")` 只切影子显示。
- 上线闸：`applyFSRS()` 在 P1 始终返回 `{ok:false, reason:"shadow-only"}`；实际间隔仍为 `REVIEW_LADDER` 1/3/7/16/35。上线需另立单，先完成真实校准与负担对比。

### 16.6 导师学科视角层

- `subjectLensOf(persona)`：历史卡优先读卡内 `domain.lens` / `domain.primary` / `domain.not_expert_in`；否则按学科分族（自然科学 / 文学 / 人文与史学 / 形式科学 / 通用）给出 `evidenceStandard`、`signatureQuestions`、`transferTasks`。
- 注入范围：主讲、陪练、考官出题、费曼复述提示词可用 `subjectLensPrompt`；**判分 prompt 不注入学科视角**，并新增「判定标准与导师无关」，避免换导师改判分口径。
- 卡内无引文（费曼/门捷列夫/图灵）仍可教学；`citationAvailable=false` 时不得生成伪引文，边界仍由卡内 `boundary` 约束。

### 16.7 页面

- 手札根页新增分类入口：错题本 `wrongbook`、闪卡与卡组 `cards`、计划与恢复 `plan`；各自 parent 为 `journal`，换例重练 `wrongRetry` parent 为 `wrongbook`。
- 今天页进入时调用 `studyVisit`；离开 ≥7 天显示恢复横幅，链接到 `plan`。
- 课堂求助单层菜单新增「讲给外行听」，面板只练习复述，不替换主答区；复述记录以 `aidType="teachback"` 进课堂历史。
- 复习页对手写无标准卡隐藏客观作答框，只保留翻面自评；错题/手写来源显示来源标签。

## 17. 模块地图：study.js 拆分终态（Step 0~5，2026-12-19）

`rp/study.js` 自 Step 5 起为**导出 facade**：头部常量（存储键/预算/复习阶梯等）、
存储核心与迁移（§3.1 单例红线：`memory/dirty/lastWriteByLesson/overrideStore`、
`_setStorage`、`tutorProvider` 类注入钩子均单例）、`utf8Len/clone` 工具、
全部薄委托桩与 `studyInternal`/`studyApi` 组装面。281 键导出契约
（`tests/study_api_keys.json`）不变；跨文件常量经 `_internal` 桥在模块加载时回填
`studyExt`，门面对应条目为惰性 getter。加载顺序见 `tests/study_files.js`
（与 `rp/lazy.js` studyui 组一致，不可调换）。

| 文件 | 职责（一行） |
|---|---|
| `rp/study.js` | 导出门面：常量、存储核心+迁移、薄委托桩、`_internal` 桥与 281 键组装 |
| `rp/study_course.js` | 课程库/教材导入分段/目标构建/原著共读；内置课数据 LESSON（Step 5 C1 迁入） |
| `rp/study_session.js` | 课次生命周期/状态机/今日切片/掌握度导出/动态计划；MASTERY_LABELS 与 PLAN_KEY（C3） |
| `rp/study_llm.js` | LLM 计费/预算桶/超时/用途配置解析（studyTeach/studyJudge/studyExtract） |
| `rp/study_persona.js` | 讲师/经典导师卡/课堂编组/人设 prompt；导师台词兜底与 LLM 主讲（C2） |
| `rp/study_settle.js` | 课后结算：每日活动/日记/群聊复盘/收件箱/习惯/创作点评/提醒账本/周报/画像 |
| `rp/study_judge.js` | 判分与 prompt：课堂判分/变式题/知识点抽取/规则判定 |
| `rp/study_review.js` | 复习域：排期阶梯/闪卡队列/费曼复述/错题本/FSRS/学科视角（P1-r2 常量，C3） |
| `rp/study_visual.js` | 课堂图示（interaction 等可视化），不依赖引擎内部 |
