# 构画 + 墨提斯之镜可借鉴能力落地计划

参考仓库：
- `atonal519/ST-SevenDaysCal`（构画 v4.2.12，无 LICENSE，仅参考设计，不复制代码）
- `chenxyeah/SillyTavern-Self-Check`（墨提斯之镜 v0.4.21，MIT，可参考但按浮生风格重写）

目标：把「面/刻度/轴/写作规则与自检」等成熟机制按浮生自己的存储与 UI 结构落地；不引入远程 JS，不改 release 行为。

## 第二轮挖掘结论

| 模块 | 关键设计 | 对浮生的价值 |
|---|---|---|
| 点 | Day1-3 + Future 5 条日程，天气/温度，锁点，main/hidden/bond，线头动态，成人 Ticket | 中：补「现在」页生活推荐；先不做成人票据 |
| 轴 | 自定义历法/纪年/月长，节日/生日/纪念日，当前日期锚，星期校正，故事时钟 | 高：修时间线一致性 |
| 刻度 | 事件账本：持续状态/约定待办/周期；按经过天数判定 维持/了结/滚周期 | 最高：浮生只有时间与记忆，没有事件老化 |
| 线 | 起线/延展/成形/收束/淡出；agency=player/world；stall；pin；swipe 历史 | 中高：补强现有 plotline |
| 面 | Beat/Scene/Subtext/Think；cursor；只注入当前+下一节点；二值推进 judge；可重定位 | 最高：导入卡/自创卡补剧情骨架，且不抢蒸馏蓝图 |
| 间 | 局外聊天；语义路由决定「回答/生成候选卡」；候选卡不保存，点击应用；整稿校验 | 中：交互架构值得学（草稿→应用） |
| 棱 | 独立 if 线/番外，不写入主线事实；HTML 排版 | 低中：可并入小剧场 |
| 坐标 | 轻量索引 + 单条快照文件；标签；空间便签 | 高：可解决图片/长内容塞 localStorage 的问题 |

工程原则（值得抄思路）：
1. **草稿 → 预览 → 应用**：生成物先做候选，用户点击才落盘；写入前校验目标版本/指纹。
2. **只注入当前 + 下一步**：软方向、防剧透、不规定速度。
3. **确定性优先**：能文本/状态匹配就不加 LLM judge；LLM 只做歧义兜底。
4. **结构化字段可编辑**：改一个字段不重排整份、不丢未知字段。
5. **元数据索引与快照分离**：索引小、正文/图片单独存，避免 localStorage 膨胀。

## 不做什么

- 不执行卡/插件里的远程 JS；`tavern_helper` 只静态解析。
- 不复制构画代码（无 LICENSE）。
- 不用面大纲替代蒸馏剧本的 `worldcard.directorDefinitions / RP_PLOTRUN`。
- 不默认每轮额外调用一次 LLM judge / 独立自检 API。
- 不默认把自检块写进正文或聊天历史。

## 分期

### P0-A 面大纲（`RP_OUTLINE`）
范围：导入卡/自创卡/自由模式；有蒸馏蓝图的 run 不使用（保留 `RP_PLOTRUN`）。

数据：每聊 `nd_rp_outline_v1::<scope>`：
```json
{"beats":[{"time":"","title":"","type":"","line":"","outcome":"","scene":"","subtext":"","think":""}],"cursor":1,"updatedAt":0}
```

API：
- `parseOutline(raw)` / `serializeOutline(beats)`：支持 `<outline_widget>`，Beat 五栏 + Scene/Subtext/Think
- `project(beats,cursor)`：只返回 current/next
- `buildInjection(projection)`：靠近生成点的软约束，明确「不引用、不点破、不规定推进速度」
- `buildCreationPrompt(card, recentHistory)`：从卡设定+最近正文生成阶段大纲，不续写正文
- `buildJudgePrompt(current,next,recent)` / `parseDecision(text)`：只认「推进/未推进」
- `advance(scope)` / `relocate(scope,index)` / `setCursor`
- `saveDraft`/`applyDraft`：候选不落盘；应用时校验版本

接入：
1. `rp/prompt.js` 在生成前注入 `RP_OUTLINE.injectionForChat`（只 current/next，可关）
2. 档案页/小助手入口：生成大纲、查看节点、改 Scene、手动推进/重定位
3. 自动推进：先用文本/事件匹配；不确定才可选择调用二值 judge；默认关
4. 蒸馏 run 走 `RP_PLOTRUN` 投影，不生成第二份

验收：`tests/test_outline.js`：解析、序列化、cursor、projection 只给两个节点、决策解析、XSS 无注入；`npm test` 全绿。

### P0-B 刻度事件账本（`RP_LEDGER`）
数据每聊一份：`{items:[{id,事由,类型,牵扯,标签,现状,周期长度,到期锚,createdAt,status}]}`。
- 类型：持续状态 / 约定待办 / 周期
- 捕获：最近正文 → 候选事件；用户确认后入账
- 判定：按当前故事日期与经过天数，输出 `维持/了结/滚周期`；未变化不输出
- 注入：活跃事件按到期/临近排序，带「已过 X 天」；限制条数与预算
- UI：侧栏账本，可手动新增/编辑/了结/顺延

验收：纯函数 parse/capture/judge + 日期推进/周期顺延/到期提醒测试；无 LLM 单测。

### P1-A 轴：日历/日期锚
- 自定义历法（月份、月长、纪年、起始年）
- 节日/生日/纪念日列表；当前故事日期锚
- 与 `worldsim/temporal` 对齐：跨楼日期只前进不倒退；星期按历法算
- 注入：当前日期、星期、节日、即将到来（N 天内）

### P1-B 线生命周期补强
- 现有 plotline 加 起线/延展/成形/收束/淡出；agency（player/world）、stall、pin
- 阶段不是升级命令；只在正文有证据时推进
- 历史版本与回退

### P0-C 写作规则库（`RP_RULES`，来自 Self-Check 参考资料库）
优先级：高（比自检清单更高；直接改善文风、限制与边界一致性）

数据模型（每份规则）：
```json
{"id":"ref1","name":"克制文风","groupId":"g1","type":"style|restriction|other","content":"...","enabled":true,
 "scope":"global|card","characterKey":"","position":"before|prompt|chat","depth":0,"role":"system",
 "addToCheck":false,"autoQuestion":"是否遵照【{{name}}】..."}
```
- 三类默认注入：
  - `style` 文风 → `prompt` / system / depth 0（主提示词系统段）
  - `restriction` 限制 → `chat` / system / depth 0（聊天尾部系统注入，最强）
  - `other` 其他 → `before` / system / depth 0（系统段前面）
- `autoQuestion` 模板：文风/限制/其他各一套；`{{name}}` 替换规则名
- 分组只做显示与整理，不参与注入顺序；`position/depth/role` 可手动改
- **资料方案**：多份规则组合，绑定角色卡/卡种；优先级 `角色绑定 > 默认方案 > 总库配置`；空方案不回退总库
- 快捷指令：`{id,name,content}`；三态 `off / once / always`；`once` 在生成开始后消耗，不写聊天记录
- 存储：`nd_rp_rules_v1` + `nd_rp_rules_plans_v1` + 快捷指令状态；全局/角色绑定
- prompt 接入：按 `position` 映射到浮生现有分段（`before` 系统前；`prompt` core/sysprompt 附近；`chat` 独立 system 消息放末尾 depth 0）；`blueprint` 可整体关闭
- UI：档案页/设置页「写作规则」面板：列表、启用、分组、方案、卡绑定、快速指令；导出/导入格式独立
- 验收：`tests/test_rules.js`：默认三类字段/模板、方案优先级、once 消耗、prompt 注入顺序、XSS 转义；`npm test`

### P1-C 可选写作前自检（默认关）
优先级：中（默认关，不拖慢正常聊天；不默认双 API）
- 问题模型：`{id,text,type:'open'|'boolean',length:'brief|standard|detailed',requireEvidence,enabled}`
- 预设：通用预设 + 角色专属预设；按角色/卡绑定自动切换；可叠加
- 默认 6 题（开放问答+依据）：固定格式完整性、角色信息边界/上帝视角、情绪强度与占有欲、关系阶段与亲密行为、角色一致性但不僵化、真实人类表达
- 三档模式：
  1. `off`（默认）
  2. `inline` 单 API：正文前输出 `<rp_check>`，本轮解析后从消息剥离，不回写历史/不显示；自检失败保留正文但提示
  3. `separate` 独立调用：使用现有 LLM role/独立配置，答案以 YAML/摘要注入主 prompt（`强规范` 可选）
- 鲁棒性：只在标签完整闭合时剥离；保留 thinking/reasoning 区、状态栏、代码块；不猜测边界；解析失败不动正文
- 上一轮复盘（可选）：只取上一轮 `<content>` 正文与自检答案，最多 3 条 issue（type/description/evidence/suggestion），用户勾选才作为下一轮修复方向；无有效正文则跳过
- 明确不做：默认每轮独立模型调用、默认强制自检输出、把自检结果写进聊天正文/历史
- 验收：`tests/test_selfcheck.js`：标签剥离、闭合/未闭合、thinking/代码块保护、题目解析、复盘 issue 解析、关闭时零变化

### P2 存储/坐标与间
- 图片移出 localStorage：索引 + 单条快照/IndexedDB；保留迁移
- 「间」式局外聊天：只读查询/讨论不发卡；候选卡点击应用；先做只读版
- 棱小剧场：独立生成为番外，不写主线事实

## 执行顺序

1. `RP_OUTLINE` 纯函数模块 + 测试
2. 接入 prompt 注入 + 档案页 UI + 生成入口
3. `RP_LEDGER` 纯函数 + 测试 + UI
4. 日期锚/历法
5. `RP_RULES` 规则库 + 方案/绑定 + prompt 注入
6. 可选自检（默认 off，inline 优先）
7. 图片存储迁移
8. 线生命周期、间、小剧场

已完成（截至 2026-12-18）：
- 1-4：RP_OUTLINE（模块+prompt+档案页+AI 生成候选）、RP_LEDGER（模块+prompt+档案页）、RP_CALENDAR（模块+prompt+档案页）
- 5：RP_RULES（模块+prompt 三段注入+档案页规则/资料方案/角色绑定/快捷指令+发送时 once 消费）
- 6：RP_SELFCHECK（模块+默认 off+inline 模式+separate 独立调用模式 prompt 注入/答案注入/档案页设置；上一轮复盘已接 separate：一次调用先复盘后自检、issues 勾选为下一轮修复方向）
- 7：RP_BLOBSTORE + RP_IMGSTORE（索引/快照底座，场景图/定格图存 ref、旧 dataURL 兼容与读取迁移）
- 8：RP_LINES（模块+prompt+档案页）、RP_SPACE「间」只读局外聊天、RP_THEATER「棱」独立小剧场（均已在档案页开放）

## 第二批参考（GM 调度/叙事协议）
- RP_RULES 增加内置 `gm-narrative` 规则包与档案页导入
- RP_EVENTS：事件池/权重抽签/once/冷却/落地四档/余韵结算
- RP_DARKLINES：最多 3 条暗线、四档状态、按名回执、truth 默认隐藏
- prompt 增 `event_track` / `darklines` 段，档案页增 GM 调度台与暗线池面板（池启停/事件增删/暗线编辑）
- 最终状态：主线 `999d571`；功能分支 `feat/st-regex-compat`（含全部功能，未合 `main`）；beta v950034

## 第三批参考（兔子镜小剧场 · 仅生图思路）
许可证：兔子镜为有限个人使用许可证，禁止搬运/改写/提取代码与提示词；只按产品思路独立实现，未复制源码。
- RP_IMGLOOK：人物条件特征门控（眼镜/兽耳/尾巴/角/翅膀/獠牙/异瞳，always/conditional/触发词；场景未写到不画）、双人身高关系（只写方向不编差距、避免高马尾/高跟鞋/工资误判、只对在场双方生效）、按聊天+人物「以后不画」排除与恢复
- 场景生图接线：手动浮层与自动配图 buildPrompt 追加特征/身高约束；浮层「生图特征（以后不画）」chips；用户改过的提示词存 `scene.imgPrompt` 重开/再画保留
- 验收：`test_imglook` 133 pass、`test_imgwire` 48 pass、`npm test` 489/489；HEAD `db82787`

## 第四批参考（Rainday 段评/悬浮面板，候选）
来源：Rainday1.5.json（晋江段评 1.5，ST 脚本，220KB）、Rainday_7.8_.zip（悬浮面板 7.8，3.7MB + 音乐服务安装脚本）；仅参考机制，不复制源码/提示词、不运行 shell。
- **P0 候选：RP_PCOMMENTS 晋江段评式段落评论**
  - 同次正文响应附加隐藏 JSON 数据块（`<rdpc-data>` 风格，可另定浮生格式），不增加额外 API
  - 字段：quote（12–40 字锚点）/occurrence/heat/comments[{name,text,likes,downvotes,replies[]}]
  - 解析后从显示正文剥离，段落旁标记，点开面板看主评/楼中楼；按消息存储，不写历史正文
  - 提示词机制（自己重写）：只允许「读到该自然段末尾」的读者认知（防剧透）；读者口吻与接龙；数量范围（段评 3–6、每处主评 2–5、楼中楼 2–7 可调）；可选表情包
  - 配置：开关、密度、主题（晋江/自动/蓝/粉/绿/日/夜/玻璃/自定义）、标记大小、面板缩放位置
  - 验收：纯解析/锚定/剥离/数量范围/XSS 测试；默认关
- P1 候选：小手机语音/转账/心声气泡（聊天 UI 彩蛋；不引入音乐服务/网易云）—— 2026-12-31 原型已落地 `RP_SMALLPHONE` + `app_smallphone.js`（工具条入口独立 overlay，暂不写聊天主链路）
- 明确不做：悬浮面板 7.8 音乐中心（需 Termux 服务端/网易云登录，不适合 APK）、远程脚本、直接搬 ST DOM/CSS
- 状态：**已派单并合入**（2026-12-18）：`RP_PCOMMENTS` 隐藏块 `<rppc-data>`、解析/剥离/锚点/段评面板/主题配置，默认关；`npm test` 507/507；HEAD `1626042`

## 第五批：背景音乐（BGM）
- 结论：本地方案不现实（无曲库），改为 **自建在线音乐网关（HK 10.7.0.3） + App RP_BGM 播放器**
- 详见 [`docs/plan-bgm.md`](plan-bgm.md)：服务端白名单接口与 token/Cookie 隔离、App 队列/播放器/迷你条/TTS 互斥、P0 网关 → P1 播放器 → P2 扫码登录+CC0 兜底
- 不搬 Rainday 面板/Termux 音乐服务，不把音乐打进 APK

## 第六批：兔子镜建议落地（小剧场）
- 三候选/采用/换一版：`RP_THEATER.CANDIDATE_COUNT/normalizeCandidateCount/makeCandidates/pickCandidate`；面板候选数 1–3（默认 1），仅采用才落盘
- 受控交互面（实验，默认关）：`RP_THEATER_FACE` 白名单 JSON（text/tabs/reveal/choice，无 HTML/CSS/JS）；`parseFace/stripFace/buildFacePrompt/validateFace/applyAction/loadFaceState/saveFaceState`；`app_theater_face.js` 只用 textContent 渲染、状态按 piece 持久化；生成隐藏块 `<fsstage-data>` 解析后剥离存 piece.face
- 不复制兔子镜代码/提示词；不采用模型写 DOM 路线
- 验收：`test_theater` 71、`test_theater_cand_wire` 21、`test_theater_face` 68、`test_theater_face_wire` 55、`npm test` 496/496；HEAD `9d2bbdf`

## 第七批：五幕开场工坊机制（小剧场）
- 候选数新增 5（五幕一次生成）：`buildFiveMessages/parseFive/validFive` 一次调用出 5 篇；内置方向+自定义+不选方向；每篇独立校验（缺篇/过短/重复/超长保留原篇号，单篇坏不丢其余）
- 单篇细化：`buildRefineMessages/parseRefined/refineCandidate` 只改选中一篇、不自动保存；采用才写入小剧场
- 实测 dev 模型 5/5 合格（约 68–98 字/篇）；验收 `test_theater_five` 59、`test_theater_five_wire` 39、npm 502/502；HEAD `df1c0f1`

## 第八批：角色卡五幕开场（RP_OPENINGS5）
- `buildFiveMessages/parseFive/validFive/buildRefineMessages/parseRefined/refineCandidate`：一次调用 5 开场，方向/自定义/不选，独立校验保留原篇号，单篇细化不自动保存
- 本地自创开场 `nd_rp_openings5_v1::<runId>::<name>`（上限12，采用后 `cardOpenings` 合并显示，可直接开聊）；卡片落地页/档案页入口「✨ 五幕开场」
- 实测 dev 模型 5/5 合格（214–251 字/篇）；验收 `test_openings5` 61、`test_openings5_wire` 43、npm 504/504；HEAD `d2738aa`
- 2026-12-31：世界书来源分层 `card/run/both/none` 已接入工作室下拉与配置（默认 card 旧行为不变；`test_openings5_source` 29 pass）

## 第九批：RP_PCOMMENTS 段评（Rainday P0）
- 同次正文回复附隐藏块 `<!-- <rppc-data>{...}</rppc-data> -->`；不增加 API 调用，解析后剥离、正文不落块；按消息存 `pcomments` 元数据
- `RP_PCOMMENTS`：配置默认关、密度 2–4/3–6/5–8、主题、标记大小；`buildPrompt/parse/strip/anchor/normalizeCfg`；防剧透提示与 quote 原文锚定
- `RP_PCOMMENTS_UI`：消息段落末尾 💬N 标记（DOM textContent 插入，无 innerHTML）、面板主评/👍👎/楼中楼、主题；档案页「💬 段评」配置面板
- 实测 dev 模型 5 条段评、quote 全部命中原文、剥离后正文 517 字；验收 `test_pcomments` 47、`test_pcomments_wire` 38、npm 507/507

## 搁置项：语音输入（ASR，2026-12-19 用户明确暂不考虑）
- 2026-12-18 用户要求：去掉聊天输入栏语音按钮，语音输入功能暂时搁置（隐藏 `#asrbtn` 与 `#asr_cfg_card`，代码保留）
- 2026-12-19 用户明确：ASR 暂不考虑，先做 P1/P2；恢复前需用户重新确认
- 恢复方式：删掉 `style.css` 末尾的 `.asrbtn, #asr_cfg_card{display:none!important}` 规则，或重新启用 `asrMountMic()`；原 `test_asr` 仍覆盖 ASR 逻辑
- 段评入口与小剧场入口：小助手工具条「💬 段评设置」「🎭 小剧场」直达；段评提示词已加强为强制输出 `rppc-data` 块

## 已完成：成年票年龄门控（2026-12-22）

**完成记录（2026-12-22）**
- `RP_ADULT` 新增纯函数 `ageInfo / ageGate / gateForSources / gateTicket`：只读解析 `age / age_stage / 年龄段 / appearance_age / fields.* / raw.* / core_identity 年龄句`；支持中文数字年龄（三十九岁）、阿拉伯数字、成年/青年阶段词；未成年证据优先，无法确认 ≥18 视为年龄不明
- 命中未成年或年龄不明：`gateTicket` 强制降级普通票，`buildPrompt` 追加「【年龄门控】」禁止成人内容；单聊/群聊/穿越 prompt 注入均传 gate；成人票面板显示年龄门控通过/未通过；绝不改龄
- 点 · 成人票位：`markAdultTicket(state, mode, gate)` 按 `RP_ADULT.ticketAt` 真票序取票、gate 失败不签发成人票；`promptInjection` 仅对 `adult:true` 点附成人票标记；生成日程 prompt 门控失败时强制 adult=false
- `tests/test_adult_gate.js` 32 断言；全量 614/614

**现状（2026-12-19 实测）**
- `RP_ADULT` 已接入（提交 `b8d0490`）：模式 off/mixed/dominant、14 轮票序、按 assistant 轮次取票、单聊/群聊/穿越 prompt 注入；`tests/test_adult_ticket.js` 16/16，`npm test` 512/512
- 当前票序**不检查角色年龄**：如角色卡的年龄字段为未成年或未标明，dominant 模式仍会签发成人票
- 无后台自动改年龄逻辑（也不会做）；复查看 `www/rp/adult_ticket.js` `ticketPlan`

**为什么先不动**
- 用户明确要求先把年龄门控挂待办（「这个待办，先继续干其他的」），本轮优先补 outline AI 判断推进
- 年龄门控涉及卡字段/群成员/穿越世界角色多来源，需单独设计保守判定，避免误伤成年角色

**触发条件（任一）**
- 成人票模式对外开放给更多用户前
- 出现任何未成年/年龄不明角色获得成人票的实际案例
- 用户要求恢复该待办

**处理方式**
- 新增 `RP_ADULT` 年龄检测纯函数：从角色卡 `age` / `年龄段` / `appearance_age` 等字段及群聊成员、穿越角色名提取；无法确认 ≥18 视为「年龄不明」
- 命中未成年或年龄不明：本轮票型降级为普通票（或直接不签发成人票），并在成人票面板/聊天提示「该角色未满 18 或年龄未标明，成人票不生效」
- 只允许用户显式把角色设为成年版本后重试；严禁后台静默改写年龄字段绕过门控
- 加 `tests/test_adult_gate.js` 覆盖：成年/未成年/缺失/群聊混合/穿越角色；并保持 off 零变化

## 第十批：线历史版本 + 「点」每日日程模块（2026-12-19 派单完成）

- **RP_LINES 历史版本/回退**（`bcca00e` → 合入 `6564152`）：`pushHistory/listHistory/restoreHistory/clearHistory`，独立历史键最多 10 版；`test_lines_history` 38、`test_lines` 72
- **RP_POINTS「点」纯模块**（`cd711ad` → 合入 `6a79149`）：8 天（今天/明天/后天/4–8 天后）三时段点日程、天气温度、锁天、main/hidden/bond、成人票标记只读 RP_ADULT、`<point_widget>` 解析/序列化、prompt 注入摘要；`test_points` 65
- 复核后全量：`npm test` 514/514；两单只新增/改独立模块与测试，未改 index.html/app_character/prompt；**UI 与 prompt 接线尚未做**（下一单）

## 第十一批：「点」与线历史接线（2026-12-19 派单完成）

- `abf0fb9` → 合入 `752e632`：`rp/points.js` 加入 index（静态脚本 200，全部门禁同步），档案页新增点日程面板（AI 生成 8 天日程/锁天/成人票标记）、prompt 压尾注入 `points` 段；线面板新增回退上一版并在阶段/固定/淡出/应用前 pushHistory
- 复核：`test_points_wire` 47；`npm test` 515/515；XSS P2 内联 1001/基线不变
- 仍未做：点日程的天气/温度生成仍由模型输出解析；`test_llm_v2_w1` 在副本单提交基线里因缺历史提交失败，主仓 worktree 515/515 全绿
