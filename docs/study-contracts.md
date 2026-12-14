# 同修（ND_STUDY）数据与命令契约 v1（P0-01 冻结）

冻结日期：2026-12-13。适用范围：`www/rp/study.js` 的持久化、命令身份、证据、迁移与今日待办。本文先于 P0-02/P0-03 实现；后续单不得绕过本文自造同义字段。实现与本文冲突时，先改本文并评审，再改代码。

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
