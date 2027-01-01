# 浮生蓝图（产品能力总览与路线图）

- 基线：`8d06aa0`（`feat/st-regex-compat`，已部署 dev server；`main` 基线仍为 `7a7a0c7`，待合入）
- 最后更新：2027-01-01
- 验收基线：`npm test` 662/662 个测试文件通过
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
- **走原著线 / 旅人（设计定稿见 `docs/plan-plotline.md`）**：原著因果骨架 + 旅人身份 + 可切换改命分支；旅人身份模板、分支引擎、世界规则/世界 tick、偏离报告已落地
- `RP_POINTS` 点：8 天三时段日程、天气温度、锁天、三类点、`<point_widget>` 解析/序列化、prompt 摘要（当前天+未来 5 天）、档案页 AI 生成；**手动编辑标题/正文/天气/温度、当前天切换、跨天推进（`editPoint/editDay/advanceDays/setCurrentDay` + UI）已做**
- `RP_BLOBSTORE` / `RP_IMGSTORE`：索引+快照存储，图片移出 localStorage
- ✅ **命运线 / 原著还原 P0（2027-01-01）**：`RP_FATELINE` 目标层 + `r_fate` 开关 + HUD Quest Journal；`fateplan` 主请求前预裁决、`fatecheck` 正文后提交校验、`fatesteer` 连续 3 轮无进展低频提示（只注入一条）；`costPaid` 门槛已生效（目标达成但代价未付不推进）；按 `trav.id` 会话隔离。默认关闭，试点《爱与家庭》后续旧账三章；`docs/plan-fate-line.md`；测试 `test_fateline.js` 15、`test_fateline_wire.js` 53、`test_fateline_shell.js` 14
- **P1 纯模块与试点接线（2027-01-01，已加载并接入 fatecheck/HUD，P1 原型）**：`RP_STORY`（Story/Arc/Chapter/Scene/Anchor normalize/validate/依赖图/chapterCompletion + 章节目标元数据，`test_story.js` 89）、`RP_STORYSTATE`（WorldState/幂等 turnId/乐观锁/快照/存储，`test_storystate.js` 24）、`RP_STORYENGINE`（init/章节解锁/证据裁决/幂等提交/切章，`test_storyengine.js` 25）与 `RP_STORYCOMPILER`（人工审核 authoring → Story JSON，`test_storycompiler.js` 19）；index 已加载，backup 前缀 `nd_storystate_`；另有试点 `www/data/story_pilot_olddebt.js`（三章人工稿，`test_story_pilot.js` 13）、`RP_STORYRUNTIME`（compile/open/status/chapterPrompt/commitEvidence/advance/hudHTML，`test_storyruntime.js` 29）并已接入 index/startup 与命运线 fatecheck/HUD（`test_story_wire.js` 18）；fatecheck 新增锚点证据字段，试点章节完成需 StoryEngine；仍只是 P1 原型，非全量 Story 运行时
- ✅ **成人票年龄门控与点票位闭环（2026-12-22 已完成）**：未成年/年龄不明强制降级普通票，不静默改年龄

### 4. 写作规则与自检（借鉴墨提斯之镜 Self-Check）
- `RP_RULES`：文风/限制/其他、position/depth/role、分组、资料方案、角色绑定、快捷指令 off/once/always、内置 gm-narrative 规则包
- `RP_SELFCHECK`：默认 off；inline `<rp_check>` 解析剥离；separate 独立调用；上一轮复盘/修复方向勾选
- 已接：单聊/群聊 inline、穿越/走剧本 inline+separate、小剧场、五幕开场
- ✅ **separate「强规范」开关（2026-12-31 已吸收）**：默认关闭零变化；开启后要求 fail/restricted 项给出可执行修正方向并进入下一轮修复方向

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
- 明确边界：成人内容仅限成年角色；默认保留同意/自愿限制，`allowNoConsent` 实验开关默认关闭；不存成人正文/历史
- ✅ **年龄门控（2026-12-22 已完成）**：`RP_ADULT.ageInfo/ageGate` 只读解析卡字段/群成员/穿越身份，未成年或年龄不明强制降级普通票并提示；`points.markAdultTicket` 按真票序映射且门控失败不签发成人票；不后台改写年龄（`5d24584`）

### 9. 小助手工具平台
- 工具注册/契约/确认策略、工具条入口（背景音乐/段评设置/小剧场/成人票）
- 详见 `docs/assistant-tools.md`；工具域覆盖书架/角色/剧情/世界书/聊天/存档/群聊/同修/蒸馏/记忆/经典/设置

### 10. 安全与交付
- XSS 守卫基线、innerHTML 审计、密钥隔离（securekey/600 文件）、无远程 JS
- GitHub Actions APK 构建；dev 壳热加载；真机冒烟清单
- 本地 ST 对照环境（`sillytavern.claw.ssan.me` → 本机 18000）：装了兔子镜 3.18.0、Self-Check、构画，以及 Rainday/GM/五幕脚本，用于对照开发，不进入浮生产物

## 三、路线图（已刷新；P0 安全收口按用户要求放最后，ASR 暂不考虑）

### 已完成（2026-12-31 第七轮：选项后置生成）

- ✅ 主叙事请求不再注入 `optCardsInstr`：`app_plotline` 向 `RP` 统一传 `optCards:false`，free chat 默认不出选项；`NO_OPT_GUARD` 压尾防止模型模仿历史里的选项块，若仍输出则落盘前剥离
- ✅ 选项只在原著线前台决策点 / 显式入戏模式后置生成：独立调用 `supplementOptCards` / `repairRoleplayOptCards`，失败静默；决策点推进后不再给旧节点补选项
- ✅ 实测：自由聊天回复无 `<small>`/选项；模拟决策点时网络调用序列出现独立 `optfill`，正文无选项指令；`test_optcards_deferred` 23、`test_optcards_fallback` 36、`test_traverse_optcards` 9、`test_dice_instr` 35；全量 **635/635**
- ✅ **选项模式 UI**：设置页 `剧情选项模式` 提供 `off / auto / always`（旧 `optCards:false` 无 `optMode` 兼容为 off；默认 auto）；实测 `always` 自由聊天独立 `optfill` 出 4 选项，切回 `auto` 自由聊天无选项；`test_optcards_deferred` 31 pass
- ✅ **每轮自动修正正文**：设置页 `r_autofix` 开关；主回复落盘前独立 `autofix` critic 调用（只纠错不续写，检查跳回开场/无视玩家行动/事实矛盾/机械重复，失败静默保留原文），成功后照常后置选项；`test_optcards_deferred` 42 pass；实测 `always+autoFix`：调用序列 `(complete) → autofix → optfill → emotion`，critic 抓到“重复上一轮数字问答”并修订，最终 4 选项；本轮把“十分钟”期限改成“天亮前”仍保有计时压力
- ✅ **原著重演（第三幕闭环）**：设置页 `r_canon` 开启时，`distill_builtin` 把第三幕替换为 10 拍前台节点链（含「父母/童叶走廊」与「录像动机」过渡拍），与 `RP_PLOTRUN` 单轨；主请求压强制节拍并禁用自由选项；`canoncheck` 只读本轮正文判节拍，通过走 `RP_PLOTRUN.completeNode` 推进；漏拍由 `canonfix` 补拍；实跑前 7 拍 7/7 完成（后补 3 拍尚未重跑）；`test_optcards_deferred` 56 pass，全量 635/635

### 已完成（2026-12-31 第六轮：BGM CC0 / 原著线 P2 模块 / 五幕来源 / 小手机）

- ✅ **BGM CC0 兜底**：music-gateway 增加 `/fallback` 与 `/tracks/*`（Range/206，安全 basename）；App `RP_BGM.fetchFallback/fallbackForMood` 与 `app_bgm` 搜索/不可播兜底；服务端部署 16 首合成 CC0 环境曲；QR 服务端冒烟通过（`/login/qr` 200 + data:image、`/login/check` 返回 801 等待扫码；真实扫码仍需手机确认）
- ✅ **原著线 P2 第一阶段**：新增 `www/rp/plotending.js`（`rearrangeEvents/endingCandidates/settleEnding/loadSettledEnding/endingPrompt`，`test_plotending` 53）；尚未接 UI / 聊天主链路，下一阶段接线
- ✅ **五幕开场世界书来源分层**：`card/run/both/none` 四档，默认 card 旧行为不变；工作室下拉与配置持久化；`test_openings5_source` 29
- ✅ **小手机彩蛋原型**：`RP_SMALLPHONE` 隐藏块协议 + `app_smallphone` 独立 overlay（语音/转账/心声，工具条入口，不自动打开、不写聊天）；`test_smallphone` 52；静态脚本 219、app 分段 36
- ✅ 四项并行派单复核合入；服务端冒烟（dev 390×844）：小手机 overlay、BGM 扫码等待态、CC0 fallback 16 首、五幕来源四种选项均正常；全量 `npm test` **634/634**

### 已完成（2026-12-31 第五轮：并行派单与部署）

- ✅ **dev 生图代理加固**：`tools/dev-img-proxy.js` 120s 超时、连接重置/超时/上游 502/503 最多一次重试、结构化请求日志（不含 key/body）；`tools/dev-auth.js` 仅回环/私网反代信任 `X-Forwarded-For`，支持 `TRUST_PROXY=0`；`test_dev_img_proxy` 31、`test_dev_proxy_auth` 46
- ✅ **BGM MediaSession**：`RP_BGM` 与 `app_bgm.js` 增加元数据、播放态同步与 play/pause/nexttrack/previoustrack 媒体键，无 `navigator.mediaSession` 环境静默 no-op；`test_bgm_media_session` 51
- ✅ **RP_SELFCHECK separate 强规范**：配置 `strong` 默认 false，旧配置零变化；自检请求、复盘请求与注入文本追加强规范要求；写作自检面板加开关；`test_selfcheck_strong` 25
- ✅ 三项派单在独立 worktree 复核并合入 `feat/st-regex-compat`；合并后全量 `npm test` **628/628**；dev server 已重启并验证公网资产
- 交接基线：`a8e0ee0`；`main` 尚未合入最新分支，APK 尚未重打

### 已完成（2026-12-20 第四轮：分支合入主线）
- ✅ **分支合入主线**：`feat/st-regex-compat` 合入 `origin/main`（merge `7a7a0c7`）；主线持续刷新，新想法仍先在分支试验，稳定后合入
- ✅ **走原著线连续化**：幕只作章节标签，幕末自动续下一幕，不弹结算/不重置身份与聊天（`v950095-beta`）
- ✅ **《网调》防剧透**：第1~5章遮罩「沈清鸢=冰蝶」确认性事实，世界书/角色卡/种子聊天改匿名线索，加按幕知识边界（`v950096-beta`）
- ✅ **聊天滚动**：重建 DOM 非贴底保留 `scrollTop`，选项点击整轮钉底，修点选项/后台补选项回顶（`v950097-beta`）
- 合并后 `npm test` 605/605；解决 prefs/tts/distill_ui/lorebook/prompt/traverse/tests/startup 冲突并保留两侧能力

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

### 下一步 · 2026-12-31 刷新

1. **交付收口（优先）**：`feat/st-regex-compat` 已推 origin；合入 `main` / 打 beta APK 由用户拍板；按 `device-smoke-checklist.md` 真机验收 12-23～12-31 批次
2. **原著线 P2 接线**：把 `RP_PLOTENDING` 接入分支结束/结局 UI 与后续导演注入（当前仅纯模块）；剩余分支事件重排生成 UI
3. **BGM P2 剩余**：CC0 合成曲库已上线；真实手机扫码登录/我的歌单/每日推荐验证；锁屏后台播放不做
4. **低优先积压**：五幕来源分层已做；小手机原型已做，待实际聊天接线/真机观感验收
5. **暂不做**：ASR 语音输入（用户明确搁置）

### 下一步 · 2026-12-20 第四轮刷新

1. ✅ **P0｜流式中断自动恢复（已完成）**
   - 流式读取空闲超时（默认 120s，`cfg.streamIdleMs` 可调）打断僵死连接，不再永久挂起
   - 已收部分 token 后断流：`error.partial` 携带半截正文，单聊/穿越自动非流式续写一次并拼接；续写 token 追加到 UI
   - 续写失败仍保留半截正文，不落致命 ghost；401/402/400 不重试，429/5xx/网络/超时按重试路径
   - 回复消息带 `autoRetry`，名牌显示「续写」；不重复写用户消息/历史
   - `test_stream_recovery.js` 14 断言；`npm test` 607/607
2. ✅ **P1｜通用防剧透与人物知识层（已完成）**
   - 新增 `RP_KNOWLEDGE`（随 `rp/prompt.js` 启动）：读取包 `knowledge` 元数据或内置注册表，不按包 id 写死
   - 元数据：`secrets[{id,label,revealAt,clue,pair,rewrites,knowers{suspectAt,knowAt}}]`、`prompts[{min,max,stages,text}]`
   - 按当前幕遮罩世界书/角色卡/记忆/城市场景，过滤带 `revealAt` 或 `{secret,knower}` 的对象（世界书/ledger/timeline 同构可用）；未到阶段不注入 prompt
   - 每个角色按幕计算「知道/怀疑/不知道」，与 `prompts` 一起约束旁白、选项与角色行动
   - 《网调》硬编码（`_SPOILER_PKG`/`_maskEarlyStage`/`plotSpoilerRule`）已迁到 `data/distill_pkg_wangdiao.js` 的 `__FS_PKG_KNOWLEDGE__`；seed 时写入 `pkg.knowledge`，随导出携带
   - `test_knowledge_layer.js` 23 断言；`npm test` 608/608
3. ✅ **P1｜《网调》第1~6章可玩样本线（已完成）**
   - `distill_builtin` 节点节拍改为按句号/问叹号/分号切分（第1~6章 10/10/10/8/4/3 拍），限制 3~10 拍
   - `tests/test_wangdiao_sample_line.js`：同一 state 从第1章连续滚到第6章，不跳幕、不重置身份、落盘可恢复；第5章节点含“搜查/证据/衣柜”；逐幕校验第1~4章不泄露确认句、第5章进入揭示点、第5~6章不提前泄第28章主人身份
   - dev 真实 fast 模型冒烟：第4章逼问“你是不是冰蝶”只给防备/转移，无确认句；第5章进入揭示点
   - `npm test` 609/609
4. ✅ **P2｜酒馆卡深兼容（已完成）**
   - `RP_VARS.statusBarModel` + 聊天页 `renderVarStatusBar`：按 card `tavernStructure.varSchema`（bounds/enums）和变量更新规则输出数值/上限/阶段/结局路线，随 `renderChat` 刷新；dev 实测注入 MVU 卡状态栏显示“母亲·亲密度 85/200 · 动摇期 …”，变量改为 130 后立即变“越界期”；无变量卡不出现空栏
   - ST 宏安全白名单（`RP_PROMPT.subMacros`）：`char/user`、`newline/trim`、日期时间、`random/pick/roll`、`getvar`、`format_message_variable::stat_data`；不 eval/不递归/输入截断/原型键拒绝，char/user 值不二次展开
   - 长字段入库：`FIELD_MAX 20000→60000`、`WB_MAX 500→800`、`LIST_MAX 200→400`、`mes_example` 120k；raw 副本仍 20k 限长
   - 仍不执行酒馆卡外部 JS；测试 `test_var_statusbar.js` 9、`test_st_macros_safe.js` 11、`test_card_long_fields.js` 6；`npm test` 612/612
5. ✅ **P2｜原著线真模型闭环（已完成）**
   - dev 真实 `deepseek-v4.1-flash-fast`（水浒 `stage-11` / `event-e707`，知识层已加载）：一轮警告「沂岭有虎、岭下王婆家借宿」→ 模型回复质疑/防备 → 自动判定/行动校验通过 → `branch.active=true`、`invalidated=['event-e707','event-e708']`（上限 2）、`at_risk` 5 个、总事件 2014 不爆
   - 发现并修日志口径：`wt.tick` 在 `_plotRestoreBoundedInvalidation` 之前写入全图传播 changes，导致 `worldTick.log` 记 80 条 invalidated 而实际状态只有 2 条；`runWorldTick/syncWorldTick/advanceWorldTick` 现在把最后一条 tick log 替换为收回后的 changes
   - 配合知识层真模型复验：第4章“你是不是冰蝶”无确认句，第5章进入揭示点；全量 `npm test` 612/612
6. ✅ **P2｜生图下一轮 / ST 镜子对照（完成一轮实跑）**
   - ✅ `RP_SCENEIMG.styleCatalog` 导出 16+14+16+12 完整预设样例；`docs/reports/img-style-presets.md` 由 `tools/dump_img_styles.js` 生成
   - ✅ `RP_SCENEIMG.providerDecision` provider 决策矩阵：默认/显式 pollinations、api 齐备→api、api 缺配置→null 并给原因/可兜底、auto 优先 api、`allowPollinations:false` 不兜底；`generate` 改用该决策
   - ✅ ST 本地镜像同卡同预设：`张琪` + `[MoM]蛾摩拉☫2.4-国模特化`（两边均 146 条/66 启用），同句输入各跑一轮；记录见 `docs/reports/st-mirror-same-card-compare.md`
   - 对照发现（两轮）：第一轮浮生自动读卡 `character_book` 进入角色正文；ST 回作者人格 79 字。第二轮清全局世界/补 `张琪_WB` 世界书后重试，ST 仍回 135 字蛾摩拉；浮生剥离世界书后仍输出张琪 501 字——归因为“MoM 预设身份层 vs 角色卡层”优先级差异，模型档也不同；第三轮已清 ST 历史+双方关含“蛾摩拉”条目（各 53 条启用）+统一 fast 模型：ST 不再自称蛾摩拉，回归 RP 正文（9394 字，带天时/兔子镜扩展，用用户 persona 少龙）；浮生 364 字张琪正文+选项；第四轮已抓实际请求：ST 10 条/30349 字符（含 24.7k user 世界书段），浮生主请求 25 条/8012 字符，两边 max_tokens 均 30000、temp 1/top_p .9；长度差来自 ST 角色世界书/扩展注入而非 token 上限（详见 `docs/reports/st-mirror-same-card-compare.md`）；第五轮浮生激活同一 `张琪` 世界书后主请求 23 条/13009 字符（含 5.9k 世界书段），回复 681 字张琪正文——确认差异是世界书注入策略（ST 全量约 24.7k vs 浮生检索 5.9k），非 token/预设解析问题；第六轮新增可选 `budget.loreBudget/loreMaxHits`（默认仍 900/8），设为 6000/40 后主请求 28432 字符（世界书段 21395）、回复 1122 字，已接近 ST 30349 字符，验证完成
   - `test_img_presets_provider.js` 11 断言；`npm test` 613/613

### A/B 召回试验（2026-12-22）
- 真模型（`deepseek-v4.1-flash-fast`）同卡（林黛玉）同题三变体：单轮 classic/generic10k/MoM 均 9/10；多轮 6/12 轮历史下 7/7 或 6/7（12 轮全满分），无空回复/偏题。第一版 maxTokens=400 的截断/空回复已排除（推理段吃预算）。结论：**长度本身不系统性稀释蒸馏字段**；真正要注意的是内容冲突（预设身份条目）与 lore 预算裁剪。详见 `docs/reports/distill-recall-ab.md`

### P0 · 安全收口（最后）
4. ✅ **成人票年龄门控（已完成）**：`RP_ADULT.ageInfo/ageGate/gateForSources/gateTicket` 只读解析角色卡字段（`age/age_stage/年龄段/appearance_age/fields/raw/core_identity 年龄句`）、中文/阿拉伯数字年龄、群聊成员与穿越身份；未成年或年龄不明强制降级普通票并在 prompt/面板提示；绝不静默改年龄；`test_adult_gate.js` 32
5. ✅ **点 · 成人票位与 RP_ADULT 闭环（已完成）**：`markAdultTicket(state, mode, gate)` 按 `ticketAt` 真票序映射、gate 失败不签发成人票；`promptInjection` 仅对 `adult:true` 点附成人票标记；生成点日程门控失败强制 `adult="false"`；全量 `npm test` 614/614

### 暂不考虑
- **ASR 语音输入**：用户 2026-12-19 明确暂不考虑（入口已隐藏，代码保留）

## 四、工程约定（接手必读）

- 主线 `main` 持续刷新；新想法/试验先放 `feat/st-regex-compat`，稳定后再合入 `main`；合并前跑全量测试、解冲突并重建 `startup.js`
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
