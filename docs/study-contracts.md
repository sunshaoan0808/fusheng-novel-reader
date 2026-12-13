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
  selectedKpIds: [],       // 本次范围；空表示整课（P0-04 启用）
  ...
}
```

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
  ts
}
```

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
