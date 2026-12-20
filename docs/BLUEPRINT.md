# 浮生蓝图（产品能力总览与路线图）

- 基线：`3371357`（`feat/st-regex-compat`，APK v950074-beta）
- 最后更新：2026-12-20（酒馆卡/沉浸态/生图画风第三轮后刷新）
- 验收基线：`npm test` 578/578 个测试文件通过
- 说明：功能状态按代码/测试现状记录；路线图为下一阶段优先级，不是承诺排期

## 一、产品定位

浮生是一个**本机优先**的阅读 + 角色扮演 + 创作工作台：

- 数据默认只存本机，没有云端账号；用户自带 OpenAI 兼容端点
- 单页 Web 资产打进 Android APK；dev 壳用于热加载验证
- 角色扮演是核心，阅读/蒸馏/同修为上下游，小助手是统一入口
- 借鉴酒馆插件机制时只借产品思路，代码/提示词/样式独立实现；不执行远程 JS

## 二、能力地图（当前现状）

### 1. 阅读与书架
- 书架、TXT/EPUB 导入、书籍封面、剧本包导入导出/分享
- 原著共读、经典收录、同修（课程/课次/证据/提醒/预算契约）
- 角色卡导入导出（PNG/JSON，Tavern v2 兼容）、世界书导入

### 2. 角色扮演主引擎
- 单聊、群聊（Natural Order 式点名/发言欲/排序）、穿越（世界状态/走剧本）
- 小剧场（独立番外）、五幕小剧场、角色卡五幕开场
- 分段 token 预算组装（`RP_PROMPT`）、ST 预设/正则兼容、选项协议
- 三池 LeanMem 记忆、关系/好感/情绪/背包/任务/存档/回溯

### 3. 编剧与叙事控制（借鉴构画 ST-SevenDaysCal）
- `RP_OUTLINE` 面大纲：Beat/Scene/Subtext/Think、当前+下一节点注入、AI 生成候选、AI 判断推进（手动按钮触发二值 judge）
- `RP_LEDGER` 刻度事件账本：持续/待办/周期、到期判定、注入、手改
- `RP_CALENDAR` 轴日历：自定义历法、日期锚、节日/生日、未来 7 天
- `RP_LINES` 线：起线→延展→成形→收束→淡出、pin/stall、**历史版本/回退**
- `RP_SPACE` 间：只读局外讨论/查询；**语义路由（draft_card/query/answer）、候选卡草稿 JSON 解析/整稿校验/应用到新卡草稿已做**，仍不写主线/世界书
- **走原著线 / 旅人（设计定稿见 `docs/plan-plotline.md`）**：原著因果骨架 + 旅人身份 + 可切换改命分支；旅人身份模板/改写分支待接（见路线图）
- `RP_POINTS` 点：8 天三时段日程、天气温度、锁天、三类点、`<point_widget>` 解析/序列化、prompt 摘要（当前天+未来 5 天）、档案页 AI 生成；**手动编辑标题/正文/天气/温度、当前天切换、跨天推进（`editPoint/editDay/advanceDays/setCurrentDay` + UI）已做**
- `RP_BLOBSTORE` / `RP_IMGSTORE`：索引+快照存储，图片移出 localStorage
- 未吸收（P0 最后）：点的成人票位与 `RP_ADULT` 真正票序联动（目前仅标记）

### 4. 写作规则与自检（借鉴墨提斯之镜 Self-Check）
- `RP_RULES`：文风/限制/其他、position/depth/role、分组、资料方案、角色绑定、快捷指令 off/once/always、内置 gm-narrative 规则包
- `RP_SELFCHECK`：默认 off；inline `<rp_check>` 解析剥离；separate 独立调用；上一轮复盘/修复方向勾选
- 已接：单聊/群聊 inline、穿越/走剧本 inline+separate、小剧场、五幕开场
- 未吸收：separate 的「强规范」开关

### 5. GM 调度与叙事协议（借鉴酒馆 GM 参考包）
- `RP_EVENTS` 事件池：权重抽签/once/冷却/落地四档/余韵结算
- `RP_DARKLINES` 暗线池：最多 3 条、四档状态、truth 默认隐藏
- `RP_RULES` 内置 `gm-narrative` 8 条规则包
- 档案页 GM 调度台/暗线池面板；prompt `event_track`/`darklines` 段

### 6. 小剧场、生图与轻量剧场（借鉴兔子镜 toto、五幕开场工坊）
- `RP_THEATER`：独立番外、三候选、采用/换一版、五幕一次生成、单篇细化
- `RP_THEATER_FACE`：受控交互面白名单 JSON（text/tabs/reveal/choice），前端自有渲染、默认关
- `RP_OPENINGS5`：角色卡五幕开场、本地存储、合并 cardOpenings
- `RP_IMGLOOK`：人物特征门控、双人身高关系、按聊天/人物「以后不画」、生图提示词约束
- **生图链路修复（P2，2026-12-19）**：生图场景摘录清洗协议/状态栏/OOC/选项污染；导入卡外貌锚点抽取（无外貌不编造）；自动配图预算（每聊上限/每日上限/连续失败熔断/手动重置）
- **`RP_THEATER_LIGHT`（自有轻量剧场原型，净室原创）**：受控 JSON（scene/sprite/expression/text/choices）、状态机、固定舞台/气泡/选项/表情切换、入口按钮与粘贴 JSON 试玩；UI 默认不自动运行
- 明确不做：兔子镜重型 HTML/CSS/JS 剧场、模型写 DOM 路线；轻量剧场目前是原型，待 dev 页/真机观感验收后再决定扩展

### 7. 段评与背景音乐（借鉴 Rainday、自建 BGM）
- `RP_PCOMMENTS` + `RP_PCOMMENTS_UI`：同响应隐藏块 `<rppc-data>`、quote 锚点、楼中楼、主题/密度/标记大小；默认关；已接单聊/群聊/穿越/小剧场/五幕/开场
- **段评增强（P1，2026-12-19）**：可选表情包（固定白名单）、面板缩放 0.8–1.4、自定义主题色（`customBg/customAccent` 校验）；默认关闭零变化
- `RP_BGM` + `RP_BGM_AUTO` + 自建 HK music-gateway：场景匹配选曲、扫码登录、VIP 自动切可播、TTS 互斥；不搬 Rainday 音乐中心

### 8. 成人票（借鉴构画 Adult Ticket，独立实现）
- `RP_ADULT`：off/mixed/dominant、14 轮固定票序、按 assistant 轮次取票、单聊/群聊/穿越 prompt 尾注入
- 明确边界：仅成年人且持续自愿；禁止未成年/非自愿；不存成人正文/历史
- **未做（TODO）**：年龄门控——未成年/年龄不明角色不得签发成人票，命中自动降级普通票；不做后台改写年龄

### 9. 小助手工具平台
- 工具注册/契约/确认策略、工具条入口（背景音乐/段评设置/小剧场/成人票）
- 详见 `docs/assistant-tools.md`；工具域覆盖书架/角色/剧情/世界书/聊天/存档/群聊/同修/蒸馏/记忆/经典/设置

### 10. 安全与交付
- XSS 守卫基线、innerHTML 审计、密钥隔离（securekey/600 文件）、无远程 JS
- GitHub Actions APK 构建；dev 壳热加载；真机冒烟清单
- 本地 ST 对照环境（`sillytavern.claw.ssan.me` → 本机 18000）：装了兔子镜 3.18.0、Self-Check、构画，以及 Rainday/GM/五幕脚本，用于对照开发，不进入浮生产物

## 三、路线图（已刷新；P0 安全收口按用户要求放最后，ASR 暂不考虑）

### 已完成（2026-12-20 第三轮）
- ✅ **酒馆卡导入体验修复**：内嵌 HTML（含被截断未闭合围栏）折叠降级、跳过 `【主页】` 等 HTML 菜单占位开场、`{{user}}/{{char}}` 按旅人身份/人设替换、外链扩展页提示静默隐藏（`049b41e`、`ebc6f99`）
- ✅ **沉浸态叠层**：移除上下 `bgshade` 遮罩带；情景条固定在底栏上方并预留正文底部空间；沉浸态彻底隐藏浮生小助手（`c450dff`、`31ba56a`、`4f172f6`）
- ✅ **生图提示词与画风库**：按角色哈希选画风、年龄感校正（少女/年轻不画老，年长保留特征）、修对象型着装输出；预设画风扩到古典场景16/现代14、古典立绘16/现代12，并补构图/镜头/姿态/背景指令；立绘禁止文字题字印章（`053ba32`、`b2713da`、`b44761d`、`3371357`）
- ✅ **v950074-beta** 已打包（run `50599298274`，提交 `3371357`）
- 合计：`npm test` 578/578

### 已完成（2026-12-19 第二轮 P1/P2）
- ✅ **Rainday 段评增强**：表情包、面板缩放、自定义主题（`ef29a89`，`test_pcomments_plus`/旧测试全绿）
- ✅ **点日程手动编辑与跨天推进**：纯模块（`37ae1f0`）+ 档案页 UI 接线（`6e160fb`），`editPoint/editDay/advanceDays/setCurrentDay`，当前天/未来 5 天摘要
- ✅ **间升级**：语义路由 + 候选卡 JSON 解析/校验/应用草稿（`cde7a26`）+ 面板接线（`6e160fb`），仍不写主线
- ✅ **自有轻量剧场原型**：净室原创 `RP_THEATER_LIGHT` + UI（`c1c2ed9`），受控 JSON/状态机/舞台气泡/选项/粘贴 JSON 试玩
- ✅ **生图链路 P0 修复**：场景摘录清洗、导入卡外貌锚点、自动配图预算（`458665d`）
- 合计：`npm test` 523/523

### 下一步 · 先验收再决定
0. **v950074-beta 真机验收（用户）**：沉浸态无遮罩/无小助手闪烁、情景条不压推剧情、酒馆卡开场与 `{{user}}`、画风选择
1. **酒馆卡深兼容（本轮重点）**：
   - **酒馆变量 → 原生状态卡**：用 MVU `varSchema` / `RP_VARS` 渲染实时「抵抗值/掌控值/时间」精简状态栏，不执行卡内 JS，也不依赖外链 `状态栏1.10.html`
   - **补齐 ST 宏安全实现**：至少覆盖 `setvar/getvar/addvar/incvar/decvar/random/pick/roll/time/lastMessage`（按条目顺序、单次组装求值；不做任意 JS/表达式注入）
   - **入库截断放宽**：长字段与 `regex_scripts.replaceString` 保留完整 HTML/文本（仅做大小硬上限），渲染/注入时再截断折叠；避免 21KB 状态栏被 4000 字砍半
   - 边界：外部页面脚本、tavern_helper JS、任意浏览器脚本仍不执行（安全边界不变）
2. **原著线真实模型闭环**：两轮劝服 → 自动判定 action → 事件 `invalidated`；知识账/世界推进/偏离报告/幕间在真模型下复验（设计 `docs/plan-plotline.md`）
3. **生图下一轮**：用 16+14+16+12 预设各出一组样例挑掉跑偏风格；验证无文字题字印章；provider 决策（当前应用固定 `gpt-image-2` 稳定；`grok2api` 仅 basic/lite 可用，`grok-imagine-image`/pro 无账号池，且 `/images/generations` lite 会错图，需走 `/v1/chat/completions` + 偶发重试，暂不接主通道）
4. **ST 镜子对照**：按需同卡同预设跑一轮 ST（兔子镜/Rainday/GM/五幕已装）对比浮生；净室只做机制验证，不搬代码/提示词/样式

### P0 · 安全收口（最后）
4. **成人票年龄门控**（`docs/plan-seven-days.md` 待办）：角色卡字段/群聊成员/穿越角色解析；未成年或年龄不明降级普通票并提示；禁止静默改年龄；`test_adult_gate.js`
5. **点 · 成人票位与 RP_ADULT 闭环**：真实票序映射、仅对 `adult:true` 点生效

### 暂不考虑
- **ASR 语音输入**：用户 2026-12-19 明确暂不考虑（入口已隐藏，代码保留）

## 四、工程约定（接手必读）

- 只推当前功能分支 `feat/st-regex-compat`，不推 `main`；合并前打 worktree 复跑全量测试
- 新 UI 只用 `esc()`/`textContent`，XSS P2 基线不得增长
- 新模块：`module.exports` + `globalThis.RP_XXX`；不改旧导出；默认关闭的借鉴功能必须零变化
- 外部参考许可证：构画无 LICENSE 只参考设计；Self-Check MIT 重写；兔子镜有限个人许可禁搬；Rainday 只参考机制
- 真机/观感验收归用户；测试不等于真机结论

## 五、已落地参考模块速查

| 模块 | 来源 | 关键能力 | 测试 |
|---|---|---|---|
| `RP_OUTLINE` | 构画 | 面大纲/当前+下一节点/AI 判推进 | `test_outline*` |
| `RP_LEDGER` | 构画 | 刻度事件账本 | `test_ledger*` |
| `RP_CALENDAR` | 构画 | 轴日历/日期锚 | `test_calendar*` |
| `RP_LINES` | 构画 | 线生命周期/历史回退 | `test_lines*` |
| `RP_SPACE` | 构画 | 间只读聊天 + 语义路由/候选卡草稿校验 | `test_space*` / `test_space_v2` |
| `RP_POINTS` | 构画 | 点每日日程/手动编辑/跨天推进 | `test_points*` / `test_points_edit*` |
| `RP_RULES` | Self-Check | 写作规则/方案/快捷指令 | `test_rules*` |
| `RP_SELFCHECK` | Self-Check | 写作前自检/复盘 | `test_selfcheck*` |
| `RP_EVENTS` / `RP_DARKLINES` | GM 包 | 事件池/暗线 | `test_events*` / `test_darklines*` |
| `RP_IMGLOOK` | 兔子镜 | 生图特征/以后不画/身高 | `test_imglook` / `test_imgwire` |
| 生图链路修复 | 审计 P0 | 场景摘录清洗/外貌锚点/预算熔断 | `test_imgfix` |
| `RP_THEATER` / `_FACE` | 兔子镜+构画 | 小剧场/三候选/五幕/交互面 | `test_theater*` |
| `RP_THEATER_LIGHT` | 自有净室原型 | 轻量视觉小说舞台/受控 JSON | `test_theater_light*` |
| `RP_OPENINGS5` | 五幕工坊 | 角色卡五幕开场 | `test_openings5*` |
| `RP_PCOMMENTS` | Rainday | 段评隐藏块/UI/表情包/缩放/自定义主题 | `test_pcomments*` |
| `RP_ADULT` | 构画 Adult Ticket | 成人票模式/票序/提示词 | `test_adult_ticket` |
| `RP_BGM` / `RP_BGM_AUTO` | 自建（参考 Rainday 边界） | 音乐网关/选曲/播放器 | `test_bgm*` |
