# www/js 索引（v41 app.js 拆分）

`app.js` 原 9330 行。v41 起，前段按区段**原样**迁到 `js/app_*.js`（代码未改动，只加文件头注释），
`app.js` 只保留：设置、分析任务、写卡助手、卡片编辑器、新手引导、**启动**、穿越（约 2700 行）。

## 加载规则（改动前必读）

- `index.html` 中 `js/app_01…19` 按编号**紧挨在 `app.js` 之前**加载，顺序 = 原 `app.js` 内的先后顺序；
  `js/a11y.js` 仍在 `app.js` 之后。
- 都是**经典脚本**：顶层 `function` 仍挂在 `window` 上；顶层 `const/let/class`（如 `view`、`CHAT`、`INDEX`）
  进共享的全局词法作用域——其它脚本能按裸名访问，但 **`window.X` 取不到**（见 `tests/test_globals_export.js`）。
- 拆分前同一脚本内的函数声明会整体提升；拆分后**后面文件里的函数在前面文件载入期还不存在**。
  因此分段的**载入期**代码（顶层立即执行的语句、IIFE、`setTimeout`/`then` 回调）不得调用后面分段/`app.js` 里定义的东西。
  事件回调（`addEventListener`、`onclick`）在全部脚本载入后才会触发，不受影响。
- 跨文件**不得**重复声明顶层 `const/let/class`（运行时 SyntaxError，整个脚本不执行）。
  `copyText` 在 `app_lore.js` 与 `app_foreshadow.js` 各有一份（拆分前即如此），后者生效。
- 新增分段：新建 `js/app_<名>.js`，在 index.html 中按位置插入，文件头写「浮生 · app 分段 NN：」并保持编号连续；守卫测试 `tests/test_app_split.js` 会核对顺序、编号与本索引。
- 读 app 源码做断言的测试统一经 `tests/lib_appsrc.js`（`APP_FILES` / `appSource`），不要直接读 `www/app.js`。

## 分段一览

| # | 文件 | 行数 | 内容 |
|---|---|---|---|
| 1 | `js/app_core.js` | 110 | 核心：DOM 句柄与全局状态、系统返回键、esc、极简 markdown、顶层导航 |
| 2 | `js/app_shelf.js` | 473 | 书架/产物浏览（书目、人物列表、标签页）+ 红学三项展示 |
| 3 | `js/app_rundata.js` | 258 | run 数据按需加载门卫（data.js 拆包）、DAG/事件历/世界卡懒加载、立绘卡 |
| 4 | `js/app_tts.js` | 111 | TTS 朗读 + 语音气泡 |
| 5 | `js/app_lore.js` | 446 | 世界书编辑、编辑器 token 计数器、正则替换、任务管理 |
| 6 | `js/app_chat_core.js` | 528 | RP 聊天核心（历史读写、渲染签名）、沉浸背景、聊天壁纸/全局壁纸 |
| 7 | `js/app_group.js` | 197 | 群聊 + 群聊角色关系编辑器 |
| 8 | `js/app_picker.js` | 342 | 发现页/选人页 helpers、卡集、聊天外壳（退出/抽屉开合/滚动跟随/顶栏隐藏/导出）；2026-12-17 并入原分段 09 流式跟随意图锁定+增量段落渲染（UI审计P0） |
| 9 | `js/app_foreshadow.js` | 436 | 伏笔面板 + 剧情导出 |
| 10 | `js/app_msgmenu.js` | 217 | 消息编辑 + 长按消息菜单 + 切换会话/开聊入口 |
| 11 | `js/app_prefs.js` | 515 | 成就、字号缩放、PIN 应用锁、聊天记录搜索、打字机效果 |
| 12 | `js/app_chat_hud.js` | 237 | 上下文用量条、世界模拟 HUD/编辑器、消息评分、剧情选项卡 |
| 13 | `js/app_plotline.js` | 518 | 剧情线（发送/重生成/改写、剧情大纲） |
| 14 | `js/app_chapter.js` | 219 | 章节进度、情景预设、叙事视角/人称 |
| 15 | `js/app_memory.js` | 506 | 记忆事件簿、记忆日记、事实增改删、记忆转小说 |
| 16 | `js/app_saves.js` | 464 | 平行存档/故事树、Rewind 回溯、Persona、角色卡 PNG 导出 |
| 17 | `js/app_character.js` | 624 | 角色详情页（落地页、卡片档案、人物弧光） |
| 18 | `js/app_chat_settings.js` | 516 | 浮生小助手、统一聊天设置面板、Prompt 诊断、角色召回通知、heartbeat |
| 19 | `js/app_ui.js` | — | v42 新增（非迁移）：聊天「人」的呈现（立绘背景、头像名牌、旁白/对白分排）及后续 v42 界面辅助 |
| 20 | `js/app_ailog.js` | — | 2026-11-26 新增（非迁移）：AI 诊断日志页（记录列表/详情、AI 分析、导出诊断包） |
| 21 | `js/app_bagquest.js` | — | 2026-12-02 新增（非迁移）：行囊与任务页（任务日志/通用背包/好感手改） |
| 22 | `js/app_gallery.js` | — | 2026-12-02 新增（非迁移）：图鉴与回忆墙（CG 图鉴/大事记/成就汇总） |
| 23 | `js/app_reader.js` | — | 2026-12-03 新增（非迁移）：原著阅读器 + 书架上传（只上架/蒸馏二选、阅读进度与字号） |
| — | `js/app_study.js` | — | 2026-12-11 新增（非迁移，原分段 24）：同修课页面 + 书架「今日同修」入口（引擎 `rp/study.js`，SVG `rp/study_visual.js`）；PF-6 起由 `studyui` 懒加载组按需载入，不占 index.html 分段编号 |
| 24 | `js/app_world.js` | — | 2026-12-11 新增（非迁移）：v11 世界层首页（现在/世界/书架）+ 首启仪式 + 世界房间入口 |
| 25 | `js/app_worlddocs.js` | 317 | 2026-12-11 新增（非迁移）：v12 世界设定文档页 + 女娲对话改设定（预览确认、版本回滚，引擎 `rp/worlddocs.js`） |
| 26 | `js/app_quickcfg.js` | — | 2026-12-12 新增（非迁移）：首次十分钟 · 对话页原地配置大模型（接口地址/模型/Key），配完留在原对话；设置页顶部保留快速配置入口 |
| 27 | `js/app_relation.js` | — | 2026-12-12 新增（非迁移）：关系档案（角色页 Tab + 经典收录架入口；只读聚合 `rp/relation_archive.js`，不新增采集）；2026-12-17 并入原分段 29 统一空态/失败态出口（P1-3） |
| 28 | `js/app_study_router.js` | — | 2026-12-14 新增（非迁移）：同修一级入口路由（今天/课程/手札根层、深页返回栈、懒加载桥；课堂与复习仍由 `app_study.js` 渲染） |
| 29 | `js/app_diag.js` | — | 2026-12-14 新增（非迁移）：导航 / 触摸诊断日志（默认关，环形缓冲 500 条；设置页开关与查看/复制/导出） |
| 30 | `js/app_navswipe.js` | — | 2026-12-14 新增（非迁移）：主页面左右滑切换相邻底栏页（跟手位移 + 距离/速度判定；横滑轨道、纵向滚动、聊天/子页放行；设置可关） |
| 31 | `js/app_prefrank.js` | — | 2026-12-14 新增（非迁移）：本地口味偏好（开场/常聊角色/剧情分支/同修课题/跳过五类信号；只给开场选项与代笔候选排序，不替选；设置页查看/清除；引擎 `rp/prefsignal.js`，纯本地不参与生成）；2026-12-17 并入原分段 32 设置页六组折叠（默认展开外观、状态记忆、搜索/深链自动展开） |
| 32 | `js/app_bgm.js` | — | 2026-12-19 新增（非迁移）：背景音乐面板（播放控制/搜索/歌单解析/发现/我的/扫码登录/队列/网关设置）+ 聊天迷你条 + 档案/聊天设置/全局设置入口；不写聊天历史、无内联 onclick、全程 esc/textContent |
| 33 | `js/app_theater_face.js` | — | 2026-12-19 新增（非迁移，分段 33）：小剧场「交互面」自有 DOM 渲染器（text/tabs/reveal/choice，textContent 渲染，状态经 RP_THEATER_FACE 持久化；无内联 onclick、不执行远程/内联脚本） |
| 34 | `js/app_pcomments.js` | — | 2026-12-19 新增（非迁移）：晋江段评式段落评论渲染（marker + 面板 + 主题/标记大小 class；只用 createElement/textContent，无 innerHTML 评论内容、无内联 onclick、不写聊天历史；引擎 `rp/pcomments.js`） |
| 35 | `js/app_theater_light.js` | — | 2026-12-19 新增（非迁移）：自有轻量视觉小说剧场原型（自挂载「🎬 轻量剧场」入口 + 固定舞台 overlay/立绘占位/对话气泡/选项/粘贴 JSON 试玩；textContent 渲染，复用现有小助手模型调用链；引擎 `rp/theater_light.js`） |
| 36 | `js/app_smallphone.js` | — | 2026-12-31 新增（非迁移）：小手机彩蛋原型（语音/转账/心声气泡 overlay；自注入浮生小助手 `.asst_tools` 的「📱 小手机」入口；textContent 渲染、无 inline onclick；默认不自动打开、不改聊天历史、不调模型、不联网；引擎 `rp/smallphone.js`） |
| — | `app.js` | 2706 | 设置（存储用量、API/模型、外观、数据管理）、分析任务、写卡助手、卡片编辑器、新手引导、启动、穿越 P0–P3 |
| — | `js/a11y.js` | 115 | 通用无障碍补丁（在 app.js 之后加载） |
