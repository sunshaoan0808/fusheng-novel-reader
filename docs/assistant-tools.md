# 浮生小助手 · 工具清单（CLI 化总表）

> 2026-12-15 · feat/assistant-cli-all。本文是「浮生所有功能 CLI 化」的权威清单：
> 每个功能对浮生小助手（`ASSISTANT`）暴露为一条**工具**，统一登记在 `www/rp/toolreg.js`
> （`RP_TOOLREG`），带名称 / 参数 JSON Schema / 权限 / 确认策略；小助手可发现
> （`tools_list` + 系统提示目录）、可调用（`<tool>{"name":..,"args":{..}}</tool>` 协议或原生 FC）。
> 清单区由 `node tools/gen_tool_docs.js` 从注册表生成，勿手改；`tests/test_toolreg.js` 守卫同步。

## 1. 架构

```
www/rp/toolreg.js     RP_TOOLREG  统一注册表：define/meta/importLegacy、validate、catalog、schemas、policyOf
www/rp/commands.js    RP_COMMANDS 命令层（一期/二期/三期 + _ext 补齐工具），register() 即并入助手
www/rp/tools_ext.js   RP_TOOLS_EXT 缺口补齐的 35 条工具（同修/生图/备份/记忆/剧本包/群聊/剧情开演…）
www/rp/assistant.js   ASSISTANT   Agent 引擎：runLoop 统一入口（校验→权限→纪律→改动单→执行→复核→撤销）
www/js/app_chat_settings.js  UI：改动单（普通一次确认 / 危险二次确认）、问题卡、撤销行
```

加载顺序（`rp/lazy.js` 的 `assistant` 组，打开小助手时按需加载）：
`toolreg.js → commands.js → tools_ext.js → assistant.js`。`assistant.js` 启动时
`RP_TOOLREG.importLegacy(TOOLS)` 把旧表 46 个工具与命令层合并表收编，补 schema/分类/权限，
并把策略写回每个工具对象（`.perm/.confirm/.params`）。`tests/` 里不加载 toolreg 的旧桩仍按旧行为跑（兼容）。

## 2. 一条工具的定义

```js
RP_TOOLREG.define({
  id: "memory_add_fact",            // 唯一名，即工具名
  cat: "memory",                    // 分类：assist/book/plot/world/chat/saves/group/study/distill/package/memory/classics/settings/image/backup/misc
  desc: "给某角色加一条事实记忆…",   // 给模型看
  params: {text: "s", cat: "s?", name: "s?", runId: "s?"},   // schema 速记：s 串 n 数 b 布尔 a 串数组 o 对象 e:a|b 枚举；? 可选
  perm: "write",                    // read | write | danger
  confirm: "confirm",               // 可省略：read→none，write→confirm，danger→double（只许更严）
  readReq: ["memory_get"],          // 写前必读（纪律拦截：没读就写会被打回）
  run: function(args, ctx){ … },    // 执行体，可返回 Promise
  summary: function(args){ … },     // 写操作改动单文案（perm≠read 必填）
  preview: function(args, ctx){ … }, // 可选：diff 预览 [{k, from, to}]
  verify:  function(args, ctx){ … }, // 可选：写后复核文案
  snap:    function(args, ctx){ … }, // 可选：写前快照（供撤销）
});
```

参数速记在 `define` 时展开为 JSON Schema（`properties` + `required`），既给模型
（原生 FC 的 `parameters`、系统提示的 `{name, runId?}` 格式提示），也给引擎做校验：
`RP_TOOLREG.validate(id, args)` 会按 schema **归一类型**（`"3"`→3、`"true"`→true、
`"a、b"`→`["a","b"]`）并报告缺必填 / 枚举越界；runLoop 把错误以 `【参数错误】` 回喂模型重发，
而不是在执行体里抛错。

## 3. 权限与确认策略

| perm | 含义 | confirm | 引擎行为 |
|---|---|---|---|
| `read` | 只读查询、导航、朗读等不改数据 | `none` | 静默执行，结果回喂模型 |
| `write` | 改数据但可撤销/低风险（改配置、加条目、建卡、开演、生图、备份…） | `confirm` | 出**改动单**（摘要 + diff），用户点一次「执行」才跑；写后复核 + 可撤销 |
| `danger` | 删除 / 清空类，**不可自动撤销** | `double` | 改动单红框标「⚠ 危险操作」，第一次点变成「再次确认执行」，第二次才执行；`ASSISTANT.execPending` 只认带 `{double:true}` 的调用，其余路径（含 UI 之外直接调用）一律拒绝并保留 pending |

危险名单（11 条）：`plot_abandon` `delete_lorebook_entry` `delete_stage` `chat_delete_message`
`clear_chat_history` `delete_save` `distill_delete_package` `package_delete` `memory_clear`
`memory_delete_fact` `memory_delete_item`。

确认策略只能比 perm 的默认更严不能更松：`confirm:"none"` 写在 `write` 工具上会被忽略。

## 4. 功能域覆盖矩阵

| 功能域 | 只读 | 写（一次确认） | 危险（二次确认） |
|---|---|---|---|
| 书架与角色 | `list_books` `list_characters` `get_character` `get_relations` `get_favor` `get_arc` `search_original` `read_original` `compare_original` | `create_character_card` `edit_card_field` `relations_lock` | — |
| 剧情 | `get_plot_progress` `get_stage_detail` `get_current_scene` `get_outline` `search_foreshadow` `get_world_state` `get_plot_plan` | `plot_start` `plot_complete_node` `push_story` `director_inject` `director_set_style` `set_plot_plan` `clear_plot_plan` | `plot_abandon` |
| 世界书与自定义幕 | `search_worldbook` `list_custom_stages` `export_custom_stages` | `add_lorebook_entry` `edit_lorebook_entry` `import_custom_stages` `add_stage` `edit_stage` `add_node` `edit_node` `hide_stage` | `delete_lorebook_entry` `delete_stage` |
| 单聊 | `open_chat` `get_chat_transcript` `search_chat` `world_state` `list_bag_quests` `tts_speak` | `chat_send` `chat_regen` `chat_edit_message` `set_weather` `adjust_world_time` `add_quest` `complete_quest` `drop_bag_item` | `chat_delete_message` `clear_chat_history` |
| 群聊 | — | `group_start` `group_mute` | — |
| 存档 | `list_saves` | `create_save` `load_save` | `delete_save` |
| 同修 | `study_status` `study_courses` `study_due_reviews` `study_open` | `study_grade` `study_add_card` | — |
| 蒸馏 | `distill_status` `distill_list_packages` `distill_candidates` | `distill_discover` `distill_set_grade` `distill_start` `distill_upgrade` | `distill_delete_package` |
| 剧本包（.fspk） | `package_list` `package_open` | `export_package` | `package_delete` |
| 记忆 | `memory_get` | `memory_add_fact` `memory_toggle_pin` `memory_toggle_collect` | `memory_delete_item` `memory_delete_fact` `memory_clear` |
| 经典收录 | `list_classics` | `add_classic` `remove_classic` `set_assistant_persona` | — |
| 设置与外观 | `get_config` `get_appearance` `persona_get` | `set_config` `set_theme` `set_wallpaper` `set_font_scale` `set_fontset` `set_msg_style` `persona_set` | — |
| 生图 | — | `image_generate` `image_portrait` | — |
| 备份 | `backup_status` | `backup_now` `backup_set_auto` | — |
| 助手自身 | `tools_list` `get_context` `navigate` | `remember` `forget_memory` | — |
| 其他 | `achievements_list` | — | — |

## 5. 刻意不建工具的功能（及原因）

| 功能 | 原因 | 替代 |
|---|---|---|
| 清空全部数据（`wipeAll`） | 毁灭性且会清掉小助手自身的会话与记忆，无撤销 | 设置页「清空全部数据」按钮（原生确认） |
| 从备份文件恢复、导入 .fspk / 角色卡 PNG | 必须走系统文件选择器 / SAF 桥，命令层拿不到文件 | 设置页 / 包页 / 书架的导入入口；`backup_status` 会指路 |
| 生图保存到相册、导出文件下载 | 走浏览器下载或原生分享桥 | 生图结果弹出查看后长按保存 |
| 蒸馏中途暂停/续蒸细节 | 蒸馏页有断点与会话管理 UI，引擎不碰 `distill_*.js` 私有状态 | `distill_status` 看进度；续蒸回蒸馏页 |
| 同修课堂内的答题/费曼复述 | 多轮交互式 UI（课堂渲染在 `app_study.js`） | `study_open(route=classroom)` 带用户进课堂 |

## 6. 如何新增一条工具

1. 在 `www/rp/tools_ext.js` 追加 `reg({...})`（或在 `commands.js` 追加命令，再到 `toolreg.js`
   的 `LEGACY_META` 补 `cat/params`）。
2. 写操作必须有 `summary`；能回读的写后读回核对；删除/清空类标 `perm:"danger"`。
3. `node tools/gen_tool_docs.js` 刷新本文清单；`node tests/test_toolreg.js` 守卫：schema 完整、
   策略正确、清单同步、危险操作二次确认。
4. e2e 冒烟：`bash e2e/run-assttools.sh`（需先起 www 服务 8901）。

<!-- BEGIN AUTO -->

自动生成（`node tools/gen_tool_docs.js`），勿手改。共 **116** 个工具：只读 47 · 写 58 · 危险 11。



### 助手自身（8）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `ask_user` | `{question:str, options:str[], recommend?:str}` | 只读 | 无需确认 | 向用户提一个带选项的澄清问题(仅当请求有实质歧义、选错代价大时用) |
| `forget_memory` | `{text:str}` | 写 | 改动单一次确认 | 忘掉长期记忆里匹配的条目 |
| `get_context` | `{}` | 只读 | 无需确认 | 看小助手当前会话状态：所在位置、防剧透锁、可见计划进度、剧情计划、长期记忆条数、可撤销改动数、本会话已查过的工具 |
| `make_plan` | `{steps:str[]}` | 只读 | 无需确认 | 为多步任务列一份可见计划(超过两步先列计划) |
| `navigate` | `{page:chat\|detail\|writer\|traverse\|lore\|distill\|create\|settings, runId?:str, name?:str}` | 只读 | 无需确认 | 带用户去某个页面(直接执行) |
| `plan_update` | `{index:num, status:done\|doing\|skip\|todo}` | 只读 | 无需确认 | 更新计划某一步的状态 |
| `remember` | `{text:str}` | 写 | 改动单一次确认 | 把一件事记进助手的长期记忆(用户明确让你记住时才用) |
| `tools_list` | `{category?:str}` | 只读 | 无需确认 | 列出小助手能调用的全部工具（按功能域分组，带参数格式、权限与确认策略）；带 category 只看某一域：assist/book/plot/world/chat/saves/group/study/distill/package/memory/classics/settings/image/backup/misc。不确定有没有某功能的工具时先调它 |

### 书架与角色（11）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `compare_original` | `{name?:str, topic?:str, runId?:str}` | 只读 | 无需确认 | 交叉对照：原著里的某人/某事 vs 用户演成的版本（关系/进度/聊天现场），讲分歧用这个 |
| `create_character_card` | `{name:str, fields:obj, greeting?:str}` | 写 | 改动单一次确认 | 创建一张自创角色卡并保存 |
| `edit_card_field` | `{name:str, field:str, value:str, runId?:str}` | 写 | 改动单一次确认 | 修改角色卡的一个字段：自创卡直改本体；原著卡（蒸馏/导入卡）走本地覆盖层——原著数据不动，聊天、导演与卡面即刻按新值生效，卡面标「已改」，可撤销还原。补红线 ooc_redline、改设定都用它，别再说原著卡改不了 |
| `get_character` | `{name:str, runId?:str}` | 只读 | 无需确认 | 查角色卡档案字段 |
| `get_favor` | `{name:str, runId?:str}` | 只读 | 无需确认 | 查某角色当前好感值 |
| `get_relations` | `{name?:str, runId?:str}` | 只读 | 无需确认 | 查人物关系与数值 |
| `list_books` | `{}` | 只读 | 无需确认 | 列出书架所有书与 runId |
| `list_characters` | `{runId?:str}` | 只读 | 无需确认 | 列出某本书的全部角色名（含自创角色卡）；不带 runId 用当前书 |
| `read_original` | `{chapter:num, runId?:str}` | 只读 | 无需确认 | 按章读原著原文（chapter 从 1 起）；正演这本书时超出已演进度的章会被防剧透挡住 |
| `relations_lock` | `{a:str, b:str, locked:bool}` | 写 | 改动单一次确认 | 锁定或解锁一条人物关系：锁定后 AI 聊天中不再改动这条关系（a/b 用角色名，区分方向：a 对 b 的关系） |
| `search_original` | `{keyword:str, runId?:str}` | 只读 | 无需确认 | 在原著全文里按关键词定位，返回命中段落与章回（引原文实证用这个） |

### 剧情（16）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `clear_plot_plan` | `{}` | 写 | 改动单一次确认 | 清掉当前聊天的剧情计划 |
| `director_inject` | `{text:str}` | 写 | 改动单一次确认 | 向当前聊天注入一个导演事件/旁白提示 |
| `director_set_style` | `{style:slowburn\|plotdriver\|wildcard\|mystery\|warm}` | 写 | 改动单一次确认 | 切换导演风格 |
| `get_arc` | `{name:str, runId?:str}` | 只读 | 无需确认 | 查人物弧光(起中终) |
| `get_current_scene` | `{runId?:str}` | 只读 | 无需确认 | 查进行中的剧本现场：当前幕/当前节点/要演什么/在场人物/命运骰（没开演也会说明，并指路蓝图与大纲） |
| `get_outline` | `{runId?:str, part?:num}` | 只读 | 无需确认 | 读原著全书大纲（蒸馏大纲，不是原文全文）；长时分段返回，part 取下一段 |
| `get_plot_plan` | `{}` | 只读 | 无需确认 | 看当前聊天钉着的剧情计划 |
| `get_plot_progress` | `{runId?:str}` | 只读 | 无需确认 | 查剧情线各幕进度 |
| `get_stage_detail` | `{stage:str, runId?:str}` | 只读 | 无需确认 | 查某一幕的梗概与节点清单 |
| `get_world_state` | `{}` | 只读 | 无需确认 | 查当前穿越/剧情线的世界状态与位置 |
| `plot_abandon` | `{runId?:str, plotrunId?:str}` | 危险 | 改动单二次确认 | 放弃当前进行中的剧本进度（删掉这一幕的演出存档：已完成节点、选择、命运骰都会丢；原著与世界卡不动）。不可自动撤销 |
| `plot_complete_node` | `{nodeId?:str}` | 写 | 改动单一次确认 | 把当前剧情节点标记为完成 |
| `plot_start` | `{stage:str, runId?:str}` | 写 | 改动单一次确认 | 开演某一幕（新建剧本进度并进入剧情线；已开演的幕改为续演）。stage 给幕序号/id/标题片段 |
| `push_story` | `{mode?:natural\|event}` | 写 | 改动单一次确认 | 武装 Push Story, 用户下一条消息后自动推剧情 |
| `search_foreshadow` | `{keyword?:str, runId?:str}` | 只读 | 无需确认 | 查伏笔: 埋设/回收状态(空关键词=总览) |
| `set_plot_plan` | `{text:str}` | 写 | 改动单一次确认 | 把商量好的剧情走向钉成计划(后续每轮生成都遵循) |

### 世界书与自定义幕（13）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `add_lorebook_entry` | `{title:str, keys:str[], content:str}` | 写 | 改动单一次确认 | 给当前书新增一条自建世界书条目 |
| `add_node` | `{stage:str, title:str, intent?:str, actors?:str[]}` | 写 | 改动单一次确认 | 给某一幕末尾加一个节点 |
| `add_stage` | `{title:str, description?:str, afterStage?:str, nodes?:str[], goal?:str, entry?:str}` | 写 | 改动单一次确认 | 新建一幕(可带节点草稿/目标/进入条件), 插到指定幕后或末尾 |
| `delete_lorebook_entry` | `{entry:str}` | 危险 | 改动单二次确认 | 删除一条自建世界书条目；entry 用标题、标题片段或 [自建#N] 编号。蒸馏条目删不了 |
| `delete_stage` | `{stage:str}` | 危险 | 改动单二次确认 | 删除一幕自建幕(原著幕不能删, 只能隐藏) |
| `edit_lorebook_entry` | `{entry:str, title?:str, keys?:str[], content?:str}` | 写 | 改动单一次确认 | 修改一条自建世界书条目（标题/触发词/内容，至少给一项）；entry 用标题、标题片段或 search_worldbook 里的 [自建#N] 编号。蒸馏条目是管线数据，改不了 |
| `edit_node` | `{stage:str, node:str, title?:str, intent?:str}` | 写 | 改动单一次确认 | 改某一幕里一个节点的标题或意图(本地覆盖) |
| `edit_stage` | `{stage:str, title?:str, description?:str, goal?:str, entry?:str}` | 写 | 改动单一次确认 | 改某一幕的标题/梗概/目标/进入条件(本地覆盖) |
| `export_custom_stages` | `{runId?:str}` | 只读 | 无需确认 | 导出本书全部自定义幕为 JSON(可分享给别人导入) |
| `hide_stage` | `{stage:str, hide:bool}` | 写 | 改动单一次确认 | 隐藏或恢复一幕(隐藏后选幕列表不显示) |
| `import_custom_stages` | `{json:str, runId?:str}` | 写 | 改动单一次确认 | 把别人分享的自定义幕 JSON 导入本书(同 id 跳过) |
| `list_custom_stages` | `{runId?:str}` | 只读 | 无需确认 | 查本书的自定义幕覆盖情况 |
| `search_worldbook` | `{keyword?:str, runId?:str, name?:str}` | 只读 | 无需确认 | 按关键词查世界书条目(含自建) |

### 单聊（16）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `add_quest` | `{text:str}` | 写 | 改动单一次确认 | 给当前聊天记一条任务（RP_BAGQ.addQuest，与行囊页「任务日志」同一事实源，60 字内）；未完成任务会注入对话提示 |
| `adjust_world_time` | `{minutes:num}` | 写 | 改动单一次确认 | 推进或回拨当前聊天的世界时间（RP_WORLDSIM.adjustTime，与聊天设置页「调整时间」同一入口）：minutes 正数推进、负数回拨，单位分钟；跨天自动换日 |
| `chat_delete_message` | `{index?:num, which?:last_user\|last_ai}` | 危险 | 改动单二次确认 | 删除一条聊天消息。index 从 0 数；或用 which=last_user\|last_ai |
| `chat_edit_message` | `{index?:num, which?:last_user\|last_ai, text:str}` | 写 | 改动单一次确认 | 编辑一条聊天消息的文本并写回历史。index 从 0 数；或用 which=last_user\|last_ai。只改文本，不触发重生成 |
| `chat_regen` | `{instruction?:str}` | 写 | 改动单一次确认 | 重新生成当前会话（单聊/群聊/穿越）最后一条 AI 回复；用户要求按其思路改写时，必须把具体思路完整放入 instruction（不是发一条新用户消息，也不是只改助手汇报） |
| `chat_send` | `{text:str}` | 写 | 改动单一次确认 | 把一条用户消息发进当前聊天，走现有发送管线 sendChatText（会触发 AI 回复）。已在某个聊天里就发消息时直接用它，不要先 open_chat |
| `clear_chat_history` | `{}` | 危险 | 改动单二次确认 | 清空当前聊天的聊天记录，连带清掉这个角色的记忆与动态关系，从头来过（平行存档不动）。不可自动撤销 |
| `complete_quest` | `{id?:str, text?:str}` | 写 | 改动单一次确认 | 把当前聊天的一条任务标为完成（RP_BAGQ.setQuestDone，与行囊页 ✔ 同一事实源）；给任务 id 或文本片段，多命中报歧义 |
| `drop_bag_item` | `{id?:str, name?:str}` | 写 | 改动单一次确认 | 从当前聊天的行囊移除一件物品（RP_BAGQ.delItem，与行囊页删除同一事实源）；给物品 id 或名字 name，按名多命中报歧义 |
| `get_chat_transcript` | `{limit?:num}` | 只读 | 无需确认 | 读当前聊天的最近消息(分析现场/总结剧情用) |
| `list_bag_quests` | `{}` | 只读 | 无需确认 | 查看当前聊天的行囊物品与任务列表：未完成任务在前（带状态与 id），任务/物品都按会话存（与行囊页同一事实源） |
| `open_chat` | `{name:str, runId?:str}` | 写 | 改动单一次确认 | 按角色名打开/切换到该角色的聊天（真开聊）。若目标角色和 runId 就是当前聊天，直接 no-op、不重开会话（历史、存档与剧情计划保留）；已在聊天中要发消息请直接用 chat_send，不要先调本命令。name 同名时可用 runId 指定 |
| `search_chat` | `{keyword:str}` | 只读 | 无需确认 | 在当前聊天记录里搜关键词出现的位置 |
| `set_weather` | `{weather:str}` | 写 | 改动单一次确认 | 设置当前聊天的世界天气（RP_WORLDSIM.setWeather，与世界状态条天气同一事实源）；可选：晴/多云/阴/雨/雪/雾/雷阵雨，写后读回核对 |
| `tts_speak` | `{index?:num}` | 写 | 改动单一次确认 | 朗读当前聊天里某条 AI 消息（index 从 0 数，缺省最后一条 AI 消息）；再调一次停止 |
| `world_state` | `{}` | 只读 | 无需确认 | 查看当前聊天的世界状态摘要：时间（含时辰）、天气、当前地点、在场人物等（RP_WORLDSIM，与世界状态条同一事实源，按会话存） |

### 存档（4）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `create_save` | `{name?:str}` | 写 | 改动单一次确认 | 为当前聊天新建一个平行存档（可带名称），写入现有存档存储 |
| `delete_save` | `{id?:str, name?:str, index?:num}` | 危险 | 改动单二次确认 | 删除当前聊天的一个平行存档（id / name / index 从 1 数） |
| `list_saves` | `{}` | 只读 | 无需确认 | 列出当前聊天的平行存档（id/名称/消息数/分支/时间） |
| `load_save` | `{id?:str, name?:str, index?:num}` | 写 | 改动单一次确认 | 加载当前聊天的一个平行存档（id / name / index 从 1 数），会替换当前聊天记录 |

### 群聊（2）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `group_mute` | `{name:str, mute:bool}` | 写 | 改动单一次确认 | 群聊禁言或解禁某角色 |
| `group_start` | `{members:str[], runId?:str}` | 写 | 改动单一次确认 | 用同一本书的至少 2 个角色开一个群聊并切换进去（members 给角色名数组） |

### 同修（6）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `study_add_card` | `{front:str, back:str, standard?:str, lessonId?:str}` | 写 | 改动单一次确认 | 给当前课程（或 lessonId 指定的课程）手写一张复习卡：正面问题、背面答案、可选评分标准 |
| `study_courses` | `{}` | 只读 | 无需确认 | 列出同修课程：课程 id、标题、是否内置、知识点数、学习进度（已学步数/总步数、掌握率） |
| `study_due_reviews` | `{limit?:num}` | 只读 | 无需确认 | 列出今日到期的复习卡：课程、知识点、卡片 id（reviewId/lessonId 用于 study_grade 自评） |
| `study_grade` | `{lessonId:str, reviewId:str, grade:remember\|fuzzy\|forgot}` | 写 | 改动单一次确认 | 对一张到期复习卡做三档自评（remember 记得 / fuzzy 模糊 / forgot 忘了），只改排期不升级掌握 |
| `study_open` | `{route:today\|courses\|review\|handbook\|classroom, courseId?:str}` | 只读 | 无需确认 | 带用户去同修页：route=today 今日同修 / courses 课程列表 / review 复习 / handbook 手札 / classroom 课堂（带 courseId） |
| `study_status` | `{}` | 只读 | 无需确认 | 看同修状态：今日到期复习张数、未完课程与进度、连续学习天数、本周学习天数/步数、已掌握知识点数、课程与目标数、今日是否已学 |

### 蒸馏（8）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `distill_candidates` | `{pkgId?:str, novel?:str}` | 只读 | 无需确认 | 列出角色发现结果里的候选角色：名字、提及次数、戏份分、当前分级（精蒸/粗蒸）、是否已选；可选 pkgId/novel 指定书目 |
| `distill_delete_package` | `{pkgId:str}` | 危险 | 改动单二次确认 | 删除一个蒸馏剧本包及其全部角色卡、该包角色的聊天/存档/记忆。不可撤销 |
| `distill_discover` | `{bookId?:str, novel?:str, pkgId?:str}` | 写 | 改动单一次确认 | 对当前已载入的待蒸文本/书目跑一次角色发现，调 DISTILL_DISCOVER.discover；没有已载入文本时明确报错。会调用模型 |
| `distill_list_packages` | `{}` | 只读 | 无需确认 | 列出全部蒸馏剧本包：包 id、书名、角色数、是否全部蒸出角色卡 |
| `distill_set_grade` | `{name:str, grade:full\|sketch, pkgId?:str, novel?:str}` | 写 | 改动单一次确认 | 设置某角色的蒸馏档位：full=精蒸，sketch=粗蒸。写回剧本包 distillModes 与准备状态 charModes（与蒸馏界面同一事实源） |
| `distill_start` | `{}` | 写 | 改动单一次确认 | 按当前选择与分级启动蒸馏，调 DISTILL_UI.startDistill（与蒸馏页第 4 步「确认，开始蒸馏」同一入口，会调用模型）。前提是准备流程已走完（已发现角色、已勾选、已建包），否则界面入口会拒绝 |
| `distill_status` | `{}` | 只读 | 无需确认 | 查看当前/最近一次蒸馏任务：书名、runId/包ID、阶段、已选人数与精蒸/粗蒸分级、已完成/总数；没有任务时明确说没有 |
| `distill_upgrade` | `{name:str, pkgId?:str, novel?:str}` | 写 | 改动单一次确认 | 对单个粗蒸角色补蒸/升级为精蒸，调 DISTILL_UI.startUpgrade(pkgId, name)（与角色页「⬆ 精蒸补蒸」同一入口，会调用模型）。只对粗蒸档角色有效；可用 pkgId 或 novel 指定书目 |

### 剧本包（4）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `export_package` | `{pkgId?:str, novel?:str}` | 写 | 改动单一次确认 | 组装一个剧本包的完整备份 JSON（DISTILL_PACKAGE.exportPackage，与包页导出同一组装）：回执给体量与内容计数，JSON 全文不贴进聊天（太长），下载文件在包页导出。导入/恢复走 UI 文件选择器，命令层做不了 |
| `package_delete` | `{id:str}` | 危险 | 改动单二次确认 | 删除一个剧本包：包文件、该包角色的聊天/存档/记忆/场景图一并删除。不可撤销 |
| `package_list` | `{}` | 只读 | 无需确认 | 列出已导入/自建的剧本包（.fspk）：包 id、run_id、书名、作者、角色数、分级 |
| `package_open` | `{id:str}` | 只读 | 无需确认 | 打开一个剧本包（进书页） |

### 记忆（7）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `memory_add_fact` | `{text:str, cat?:str, name?:str, runId?:str}` | 写 | 改动单一次确认 | 给某角色（缺省当前聊天角色）手动加一条事实记忆；cat 可选分类（见 memory_get 里的分类） |
| `memory_clear` | `{name?:str, runId?:str}` | 危险 | 改动单二次确认 | 清空某角色（缺省当前聊天角色）的全部记忆：短期/长期/事实/事件全丢。不可撤销 |
| `memory_delete_fact` | `{id:str, name?:str, runId?:str}` | 危险 | 改动单二次确认 | 删除一条事实记忆（id 取自 memory_get）。不可撤销 |
| `memory_delete_item` | `{id:str, name?:str, runId?:str}` | 危险 | 改动单二次确认 | 删除一条短期记忆（id 取自 memory_get）。不可撤销 |
| `memory_get` | `{name?:str, runId?:str}` | 只读 | 无需确认 | 读某角色（缺省当前聊天角色）的记忆：短期记忆条目（时间/事实/看法/置顶）、自动与手动事实、永久事件数、长期印象、采集是否暂停 |
| `memory_toggle_collect` | `{on?:bool}` | 写 | 改动单一次确认 | 暂停或恢复自动记忆采集（对所有聊天生效）；on 缺省取反 |
| `memory_toggle_pin` | `{id:str, name?:str, runId?:str}` | 写 | 改动单一次确认 | 置顶或取消置顶一条短期记忆（id 取自 memory_get）；置顶的记忆不会被挤出 |

### 经典收录（4）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `add_classic` | `{name:str, pkgId?:str, novel?:str}` | 写 | 改动单一次确认 | 把一个角色 ☆ 收录进经典收录架（ND_CLASSICS，与角色页 ☆ 同一事实源）；可用 pkgId 或 novel 指定书目 |
| `list_classics` | `{}` | 只读 | 无需确认 | 列出经典收录架：跨书 ☆ 收录的角色（书名/角色名），并标出当前小助手人设是谁 |
| `remove_classic` | `{name:str, pkgId?:str, novel?:str}` | 写 | 改动单一次确认 | 把一个角色移出经典收录架（ND_CLASSICS.toggle，与角色页 ☆ 同一事实源）；同名多本时用 pkgId 或 novel 指定 |
| `set_assistant_persona` | `{name?:str, pkgId?:str, novel?:str, clear?:bool}` | 写 | 改动单一次确认 | 把某个已收录角色设为小助手人设（从卡组装人设文本存 nd_classics_persona，与收录架「设为小助手」同一路径，助手能力工具照旧）；clear:true 恢复默认小助手 |

### 设置与外观（10）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `get_appearance` | `{}` | 只读 | 无需确认 | 查看当前外观：主题、壁纸来源、字体组、字号档、消息样式、文字阴影、动效 |
| `get_config` | `{}` | 只读 | 无需确认 | 查看当前生效配置概览：聊天端点 host、当前模型、备用模型、RP 参数全量、模型用途分配；API Key 只回掩码，绝不回明文 |
| `persona_get` | `{runId?:str}` | 只读 | 无需确认 | 查看用户人设：全局人设与（带 runId 时）该书/聊天的覆盖人设 |
| `persona_set` | `{name:str, desc?:str, extra?:str, called?:str, runId?:str}` | 写 | 改动单一次确认 | 设置用户人设（name 必填，desc/extra/called 可选）；带 runId 只覆盖该书/聊天的，不带改全局 |
| `set_config` | `{scope:api\|rp\|role, key:str, value:str}` | 写 | 改动单一次确认 | 修改一项配置并写回事实源。scope=api 写旧表单（key=model 时按 getCfg 解析顺序切聊天模型：对话用途有分配改分配、没有才写旧表单）；scope=rp 写 RP 配置；scope=role 走 LLM_ROLES.setRole 分配。未知 key 直接拒绝 |
| `set_font_scale` | `{scale:str}` | 写 | 改动单一次确认 | 设置全局字号档：0.9 小 / 1 标准 / 1.15 大 / 1.3 特大（nd_font_scale，与设置页四档一致，写后立即应用） |
| `set_fontset` | `{font:str}` | 写 | 改动单一次确认 | 切换字体组：默认/文楷/宋体/毛笔/得意（RP_FONT，nd_fontset_v1，与设置页同一事实源） |
| `set_msg_style` | `{style:str}` | 写 | 改动单一次确认 | 切换消息样式三式：无框 frameless（默认）/ 毛玻璃 glass / 气泡 bubble（RP_MSGSTYLE，nd_msgstyle_v1，与设置页同一事实源） |
| `set_theme` | `{theme:str}` | 写 | 改动单一次确认 | 切换 App 主题 |
| `set_wallpaper` | `{source:theme\|custom}` | 写 | 改动单一次确认 | 切换聊天壁纸来源：theme=跟随当前主题壁纸，custom=用用户上传的自定义壁纸（nd_bg_src_v1，与设置页同一事实源）。只能切来源，生成不了新图 |

### 生图（2）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `image_generate` | `{prompt:str, seed?:num}` | 写 | 改动单一次确认 | 按提示词生成一张图（走设置里的生图来源：Pollinations 免费或自定义端点；自定义端点会计费）。返回图片地址并弹出查看 |
| `image_portrait` | `{name:str, runId?:str}` | 写 | 改动单一次确认 | 给某角色生成一张立绘（按角色卡外貌字段拼提示词；卡没有外貌描述时提示先补 appearance_feature） |

### 备份（4）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `backup_now` | `{saf?:bool}` | 写 | 改动单一次确认 | 立即做一次整包备份（采集→打包→校验→写入 App 私有目录；saf=true 同时导出到系统文件）。只在 App 内可用 |
| `backup_overview` | `{}` | 只读 | 无需确认 | 盘点可备份内容：剧本包数量与名单（附每包角色数）、经典收录数、API 是否已配置（只报有无、绝不回 Key 明文）、当前主题 |
| `backup_set_auto` | `{on:bool, safExport?:bool}` | 写 | 改动单一次确认 | 开/关自动备份；safExport 可选，开时自动备份同时导出到系统文件 |
| `backup_status` | `{}` | 只读 | 无需确认 | 看备份状态：自动备份是否开启、上次成功备份时间/大小/文件名、上次失败原因、原生备份桥是否可用 |

### 其他（1）

| 工具 | 参数 | 权限 | 确认策略 | 说明 |
|---|---|---|---|---|
| `achievements_list` | `{}` | 只读 | 无需确认 | 列出全部成就及解锁状态 |

<!-- END AUTO -->
