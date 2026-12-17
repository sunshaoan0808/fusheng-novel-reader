# innerHTML 审计清单（GLM 体检 P0 拆分单 1/2，只审计不修复）

- 仓库/分支：worktree `wt-glm-scan`，分支 `audit/innerhtml-scan`，基线 `main 992d42a`
- 扫描器：`tools/scan_innerhtml.js`（只读）
- 扫描范围：`www/js/**/*.js`、`www/rp/**/*.js`、`www/app.js`、`www/index.html` 内联 `<script>`
- 统计口径：赋值点 = `.innerHTML =` / `.innerHTML +=`（不含 `outerHTML`、`insertAdjacentHTML`）
- 复跑：`node tools/scan_innerhtml.js`；逐条 JSON：`node tools/scan_innerhtml.js --json`

## 1. 总数与分类计数

> 修复后计数（2026-12-17，分支 `fix/innerhtml-high-risk`，基线 `main 5174ed4`，已含 main 合并后新增文件）：
> 扫描文件 237 个，innerHTML 赋值点 **367** 个（A 48 / B 128 / C 107 / D 84）。
> 本单修复前 C=111，修完 C=**107**（只降 4：app.js `st.reason`×2、app_saves `r.dataUrl`、distill_ui `data-did` 降到 B；
> 高危 2 处虽赋值点仍因同模板低危子表达式计 C，但高危子表达式已全部转义/清零，见 §2 状态与 §6）。
> 下表为审计基线 `main 992d42a` 的原始口径，保留作对照。

- 扫描文件：236 个
- innerHTML 赋值点：**366** 个
  - A 纯静态字面量：**48**（13.1%）
  - B 插值已走 escH/等价转义或已审安全出口：**123**（33.6%）
  - C 裸插值（含未登记构建器/裸动态表达式）：**112**（30.6%），展开后涉及 **333** 个子表达式
  - D 待人工判（整条右侧为裸变量/未知函数调用，无字面量结构）：**83**（22.7%）

分类规则（与扫描器头部一致）：
- **A**：右侧只有字符串/模板字面量，无插值/动态拼接。
- **B**：动态部分全部经 `esc/escH/jq/jqJ/escA/escT/icon/md/renderAnnotated` 等已登记出口，或纯数值/常量比较表达式。
- **C**：存在未转义/未登记安全出口的动态插值或拼接；含「已拼好的 HTML 变量」与未登记 HTML 构建器调用（保守计入，需逐条判来源）。
- **D**：整条赋值是无 HTML 字面量结构的裸变量/黑盒函数调用，来源待人工判。

### C 类按文件分布

| 文件 | C 点数 |
|---|---:|
| www/app.js | 30 |
| www/index.html | 1 |
| www/js/app_ailog.js | 2 |
| www/js/app_chapter.js | 1 |
| www/js/app_character.js | 1 |
| www/js/app_chat_core.js | 3 |
| www/js/app_chat_hud.js | 5 |
| www/js/app_chat_settings.js | 2 |
| www/js/app_diag.js | 1 |
| www/js/app_foreshadow.js | 4 |
| www/js/app_group.js | 3 |
| www/js/app_lore.js | 6 |
| www/js/app_memory.js | 8 |
| www/js/app_msgmenu.js | 1 |
| www/js/app_picker.js | 2 |
| www/js/app_plotline.js | 1 |
| www/js/app_prefs.js | 4 |
| www/js/app_reader.js | 2 |
| www/js/app_relation.js | 1 |
| www/js/app_rundata.js | 2 |
| www/js/app_saves.js | 6 |
| www/js/app_shelf.js | 6 |
| www/js/app_study.js | 5 |
| www/js/app_ui.js | 1 |
| www/js/app_world.js | 2 |
| www/rp/distill_playground.js | 2 |
| www/rp/distill_ui.js | 10 |

## 2. C 类高危 TOP 清单（按风险排序）

> 分级原则：**高** = 未转义的 LLM/导入文件自由文本进入 HTML/属性，可直接构成注入面；**中** = 未转义的本地持久化字段/属性/通用 HTML 注入函数契约；**低** = 数值、常量、硬编码文案，或内部已转义/已审构建器（扫描器保守计入）。

1. **高｜`www/rp/distill_ui.js:2756`**：`label = DISTILL_PROVENANCE.SOURCE_LABEL[f.source] || f.source` 中未知 `f.source` 回退值未转义直接进 HTML。来源：provenance 数据（LLM 蒸馏产物 / 导入包）。
   - **状态：已修复（2026-12-17）**——现 `distill_ui.js:2771` 模板改为 `${esc(label)}`，未知 `f.source` 回退文案走 HTML 转义。
2. **高｜`www/rp/distill_ui.js:2637`**：`[stageData.age, stageData.gender, stageData.height].filter(Boolean).join(" · ")` 未转义；来源：角色卡分阶段字段（LLM 输出 / 导入包）。同模板 `data-pkg="${pkgId}"` 未转义（内部包 id）。
   - **状态：已修复（2026-12-17）**——现 `distill_ui.js:2655` 人口字段拼接结果过 `esc(...)`；`distill_ui.js:2705` 改为 `data-pkg="${escA(pkgId)}"`。
3. **中｜`www/app.js:958`、`www/app.js:1022`**：`st.reason` 未转义直接进页面。来源：本地持久化的周期任务状态（tasks.js 正常写入常量 `cycle/keyword/manual`，但 localStorage JSON 可被篡改/旧数据带入）。
   - **状态：已修复（2026-12-17）**——现 `app.js:966`、`app.js:1026` 的 `st.reason`（及同处日期字符串）均过 `esc(...)`。
4. **中｜`www/app.js:2025`、`www/js/app_saves.js:962`**：`dataUrl` / `r.dataUrl` 直接拼入 `<img src="...">` 属性未转义。来源：用户选图 FileReader 结果 / 角色卡 PNG 导出 dataURL（正常 base64 字符集，仍缺属性转义）。
   - **状态：已修复（2026-12-17）**——`app.js:2030` 已由 main `1f9ab02` 修为 `escH(dataUrl)`（复核通过）；`app_saves.js:980` 改为 `esc(r.dataUrl)`。
5. **中｜`www/js/app_saves.js:434`、`:452`、`:489`**：`confirmCheck/confirmCheck2/cfDialog` 通用弹窗直接把调用方传入的 `bodyHtml/footHtml` 写入 innerHTML；依赖 P2 F-X9「调用方先转义」契约，需后续调用点巡检。
   - **状态：已修复+契约写死（2026-12-17）**——`app_saves.js:435/455/490` 三个函数头注释写明 HTML 契约与巡检结论；全仓调用点巡检后修掉未转义侧：`fspk_preview.js:192`（导入提示包的 title）、`fspk_book.js:359/364`（冲突 warning）、`app_study_router.js:909`（课程名）、`llm_ui.js:198`（连接名）、`distill_macro.js:43`（宏标签）、`app_saves.js:682`（恢复失败 msg）。
6. **中｜`www/rp/distill_ui.js:2856`**：`data-did="${p.pkgId}"` 未转义；来源为当前剧本包 id（导入时由 createPackage 新生成）。
   - **状态：已修复（2026-12-17）**——现 `distill_ui.js:2874` 改为 `data-did="${escA(p.pkgId)}"`。

其余 102 个 C 点均为低风险：数值字段、硬编码文案、或内部已逐字段 `esc`/`jq` 的本地构建器（逐个说明见 §3）。

## 3. C 类逐条清单（文件:行 / 插值表达式 / 来源 / 判定）

- 风险统计：高 **2** · 中 **8** · 低 **102**
- 来源字段按扫描器展开出的子表达式归并（同一赋值点可含多类来源）。

| 风险 | 文件:行 | 操作 | 未过安全出口的子表达式（截断 120 字符） | 插值变量来源 | 人工判定说明 |
|---|---|---|---|---|---|
| 高 | `www/rp/distill_ui.js:2637` | `innerHTML=` | active ‖ s ‖ label ‖ [stageData.age, stageData.gender, stageData.height].filter(Boolean).join(" · ") ‖ [stageData.physical_marks ? "印记 " + renderAnnotated(stageData.physical_marks) : "", stageData.voice_dressing ? "装着 " + r ‖ [stageData.habit_action ? "习惯动作 " + renderAnnotated(stageData.habit_action) : "", stageData.carry_style ? "风度 " + render ‖ [stageData.reputation ? "口碑 " + renderAnnotated(stageData.reputation) : "", stageData.others_impression ? "印象 " + render ‖ DISTILL_PROVENANCE.SOURCE_COLOR.canon ‖ provStats.canon ‖ DISTILL_PROVENANCE.SOURCE_COLOR.ref ‖ provStats.ref ‖ DISTILL_PROVENANCE.SOURCE_COLOR.inference ‖ provStats.inference ‖ function(){ var openings = []; try{ var all = DISTILL_PACKAGE.getData(pkgId, "openings") \|\| {}; openings = all[name] \|\|  ‖ labels[axis][0] ‖ labels[axis][1] ‖ val ‖ axis ‖ pkgId | LLM 输出/导入文件 | stageData.age/gender/height 直接拼入 HTML 未转义（其余字段走 renderAnnotated=esc）；同模板 data-pkg="${pkgId}" 亦未转义 |
| 高 | `www/rp/distill_ui.js:2756` | `innerHTML=` | libStats.edited ‖ color ‖ label ‖ fidx | LLM 输出/导入文件 | label = SOURCE_LABEL[f.source] \|\| f.source，未知 source 时原样拼进 HTML（未转义）；f.source 来自 provenance（LLM/导入包）；color 固定映射、fidx 数值 |
| 中 | `www/app.js:958` | `innerHTML=` | new Date(st.updatedAt).toLocaleString() ‖ st.reason | 本地数据(LocalStorage) | st.reason 未转义；tasks.js 正常只写 cycle/keyword/manual，但持久化 JSON 可被本地篡改 |
| 中 | `www/app.js:1022` | `innerHTML=` | new Date(st.updatedAt).toLocaleString() ‖ st.reason | 本地数据(LocalStorage) | 同 app.js:958，st.reason 未转义 |
| 中 | `www/app.js:2025` | `innerHTML=` | dataUrl | 用户输入 | dataUrl（FileReader 读文件转 dataURL）直接拼入 img src 属性未转义；正常为 base64 字符集，仍缺属性转义 |
| 中 | `www/js/app_saves.js:434` | `innerHTML=` | bodyHtml | 本地数据(调用方传入) | 通用确认弹窗 bodyHtml 由调用方传 HTML；依赖 P2 F-X9「传入前已转义」契约 |
| 中 | `www/js/app_saves.js:452` | `innerHTML=` | bodyHtml | 本地数据(调用方传入) | confirmCheck2 同上，bodyHtml 不做二次转义 |
| 中 | `www/js/app_saves.js:489` | `innerHTML=` | bodyHtml ‖ footHtml | 本地数据(调用方传入) | cfDialog 同上；bodyHtml/footHtml 由调用方保证已转义 |
| 中 | `www/js/app_saves.js:962` | `innerHTML=` | r.dataUrl | 本地数据/导出 | r.dataUrl 来自角色卡 PNG 导出（dataURL），直接拼入 img src 属性未转义 |
| 中 | `www/rp/distill_ui.js:2856` | `innerHTML=` | p.pkgId | 导入文件/本地数据 | p.pkgId 直接拼入 data-did 属性未转义；pkgId 为当前包内部 id（导入时新生成） |
| 低 | `www/app.js:218` | `innerHTML=` | __qcfgCard ‖ apiSecHTML ‖ asrSettingsCardHTML() ‖ renderStorageCard() ‖ backupUiCardHTML() ‖ prefSettingsCardHTML() ‖ themeCardsHTML() ‖ settingsInstantHint() ‖ fontScaleCardsHTML() ‖ fontCardsHTML() ‖ tshadowCardsHTML() ‖ chatstyleCardsHTML() ‖ segDefaultCardsHTML() ‖ motionCardsHTML() ‖ checkinCardHTML() ‖ RP_ACHV.count() ‖ aiLogN ‖ aiLogLabel ‖ aiLogHintTxt ‖ diagSettingsCardHTML() ‖ RP_SOUL_CFG.profilesCardHTML() ‖ LLM_ADV.cardHTML() ‖ RP_PROMPT.PRESETS[k].name ‖ RP_PROMPT.PRESETS[k].desc ‖ RP_EMOTION.settingsHTML() ‖ RP_EPISTEMIC.settingsHTML() ‖ sceneAutoSettingsHTML() ‖ RP_DIRECTOR.STYLES[k].name ‖ noBlueprintNote((typeof CHAT!=="undefined" && CHAT) ? CHAT.runId : null) | 常量/构建器 | 设置页拼接多个已拼好 HTML 的构建器与硬编码预设名/文案；未逐函数登记安全出口 |
| 低 | `www/app.js:814` | `innerHTML=` | e.pos | 本地数据 | e.pos 数值字段参与 `${(cond?i:e.pos)+1}` |
| 低 | `www/app.js:824` | `innerHTML=` | e.pos ‖ dis ‖ e.injection_depth | 本地数据/常量 | e.pos、e.injection_depth 数值；dis 为固定属性串 |
| 低 | `www/app.js:978` | `innerHTML=` | t.cycle | 本地数据 | t.cycle 经 RP_TASKS.normDef parseInt 归一化为数值 |
| 低 | `www/app.js:1062` | `innerHTML=` | new Date(x.updatedAt).toLocaleString() ‖ charCardHTML({ name:c.name, tag:c.novel, sum:String((c.fields&&c.fields.core_identity)\|\|"").slice(0,46)\|\|"自创角色 · 点我直接开聊" | 本地数据/LLM 输出 | charCardHTML 内部对 name/tag/sum 走 esc，oncard/ops 走 jq；另含日期字符串 |
| 低 | `www/app.js:1230` | `innerHTML=` | flairOpts ‖ RP_SOUL_CFG.bindSelectHTML(card) ‖ rows | 本地数据/常量 | flairOpts 为硬编码选项；bindSelectHTML/rows 为本地表单构建器 |
| 低 | `www/app.js:1334` | `innerHTML=` | runs | 本地数据 | runs 由 INDEX 生成 option，novel 已 esc |
| 低 | `www/app.js:1353` | `innerHTML=` | s.step ‖ log | 本地数据/LLM 输出 | s.step 为数值；log 每条 m.content 已 esc |
| 低 | `www/app.js:1448` | `innerHTML=` | s.t ‖ s.d ‖ b[1] ‖ b[0] | 常量 | 新手引导 S 数组为源码硬编码文案与动作串 |
| 低 | `www/app.js:1522` | `innerHTML=` | hintTimeline ‖ m.name ‖ m.desc ‖ importedListHTML() ‖ recents.map(travRecentHTML).join("") ‖ uiEmptyState({title:"还没有穿越记录", reason:"第一次穿越还没开始，选一本书就能进入角色和开场。", primaryLabel:"一键魂穿开局", primaryAction:"goldenPickBook() | 本地数据/常量 | hintTimeline/importedListHTML/uiEmptyState 等构建器；m.name/m.desc 来自硬编码模式表（test_xss_guard 对 m.desc 同项豁免） |
| 低 | `www/app.js:1646` | `innerHTML=` | uiEmptyState({title:"暂无带世界卡的书", reason:"走原著线需要先有世界卡；导入作品后可在书架查看蒸馏进度。", primaryLabel:"去书架导入作品", primaryAction:"setNav('pr ‖ cardSec | 常量/本地数据 | uiEmptyState 内部全部 esc；cardSec 为本地构建器 |
| 低 | `www/app.js:1659` | `innerHTML=` | prog ‖ uiEmptyState({title:"该书暂无导演分幕数据", reason:"这本书的世界卡还没有整理出可推进的剧情幕。", primaryLabel:"返回选书", primaryAction:"plotlinePickBook() | 常量/本地数据 | prog 由数值 s.done/s.total 拼成；uiEmptyState 已转义 |
| 低 | `www/app.js:1766` | `innerHTML=` | uiEmptyState({title:"暂无带世界卡的书", reason:"一键魂穿需要先有世界卡；导入作品后可在书架查看蒸馏进度。", primaryLabel:"去书架导入作品", primaryAction:"setNav('pr | 常量/本地数据 | 同 1646，uiEmptyState 已转义 |
| 低 | `www/app.js:1786` | `innerHTML=` | ci ‖ si | 本地数据 | ci/si 为 map 下标数值 |
| 低 | `www/app.js:1836` | `innerHTML=` | oi ‖ stageTotal | 本地数据 | oi 为 map 下标；stageTotal 为数值计数 |
| 低 | `www/app.js:1963` | `innerHTML=` | rows | LLM 输出/本地数据 | rows 中 d.fields[k] 已 esc；外层按钮参数走 jq(d.cardId) |
| 低 | `www/app.js:2159` | `innerHTML=` | anchorOptionsHTML(anchors) ‖ RP_AIFILL.btn("anchorCustom","魂穿锚点","一句话描述想切入的剧情时间点，如：黛玉初进贾府那天","魂穿进"+(_anchNovel?("小说《"+_anchNovel+"》"):"异世界")+"成为"+nam | 本地数据/常量 | anchorOptionsHTML 构建器；RP_AIFILL.btn 内部已转义 |
| 低 | `www/app.js:2211` | `innerHTML=` | e.chapter | 本地数据 | e.chapter 为回目数字；其余 e.text 等已 esc |
| 低 | `www/app.js:2287` | `innerHTML=` | uiEmptyState({title:"还没有可用世界", reason:"肉身穿越需要一本书或一张角色卡作为进入的世界。", primaryLabel:"导入角色卡", primaryAction:"travImport()", sec | 常量/本地数据 | uiEmptyState 已转义；外层本地构建器 |
| 低 | `www/app.js:2316` | `innerHTML=` | idtRow(kind,id,"name",lbl("name"),`<select id="idNameCand" style="width:100%;background:var(--bg2);border:1px solid var( ‖ idtRow(kind,id,"gender",lbl("gender"),idtInp("idGender")) ‖ idtRow(kind,id,"age",lbl("age"),idtInp("idAge")) ‖ idtRow(kind,id,"looks",lbl("looks"),idtInp("idLooks")) ‖ idtRow(kind,id,"origin",lbl("origin"),idtInp("idOrigin")) ‖ idtRow(kind,id,"traits",lbl("traits"),idtInp("idTraits")) ‖ idtRow(kind,id,"talent",lbl("talent"),idtInp("idTalent")) ‖ idtRow(kind,id,"items",lbl("items"),idtInp("idItems","textarea")) ‖ idtRow(kind,id,"situation",lbl("situation"),idtInp("idSituation","textarea")) ‖ idtRow(kind,id,"hooks",lbl("hooks"),idtInp("idHooks","textarea")) | 常量/本地数据 | idtRow/idtInp 为本地表单构建器，参数为固定字段键 |
| 低 | `www/app.js:2455` | `innerHTML=` | chatBgHTML() ‖ modeName ‖ _plotHud ‖ chatbarInner(STREAMING) | 本地数据/常量 | chatBgHTML/chatbarInner 等构建器；modeName/_plotHud 为本地状态 |
| 低 | `www/app.js:2559` | `innerHTML=` | parts.join(" · ") | 本地数据 | parts 各文本段均已 esc(...)，ooc 计数为数值 |
| 低 | `www/app.js:2571` | `innerHTML=` | RP_AIFILL.btn("wsDate","世界日期","如：某年八月十五；结合剧情进度推断",_wsCtx) ‖ RP_AIFILL.btn("wsLoc","当前地点","故事当前所在的地点名",_wsCtx) ‖ RP_AIFILL.btn("wsProg","剧情进度","一句话概括当前剧情进展到哪了",_wsCtx) ‖ [(i.durability?"耐久 "+i.durability:""),(i.uses!=null&&i.uses!==""?("可用 "+i.uses+" 次"):"")].filter(Boolean).join(" · "); r ‖ favRows | 常量/本地数据 | RP_AIFILL.btn 安全；favRows 键 k 已 esc、好感为数值；物品明细已 esc |
| 低 | `www/app.js:2629` | `innerHTML=` | body | 本地数据/LLM 输出 | body 为本地拼装的身份卡 HTML，各字段 esc |
| 低 | `www/app.js:2732` | `innerHTML=` | backBtn | 常量/本地数据 | backBtn 为硬编码按钮；卡名/seed 已 esc |
| 低 | `www/app.js:2916` | `innerHTML=` | ix | 本地数据 | ix 为 map 下标数值 |
| 低 | `www/app.js:2965` | `innerHTML=` | c.talk | 本地数据 | c.talk 为活跃度数值（默认 50），c.name 已 esc |
| 低 | `www/index.html:79` | `innerHTML=` | b.textContent | 常量 | b.textContent 为底栏导航硬编码文案 |
| 低 | `www/js/app_ailog.js:152` | `innerHTML=` | pre("提示词（实际发送的全部内容）", msgs) ‖ pre("AI 的思考", e.thinking) ‖ pre("AI 的答复", e.reply) | LLM 输出 | pre() 内部对 text 走 esc |
| 低 | `www/js/app_ailog.js:182` | `innerHTML=` | scopeTxt | 常量 | scopeTxt 为内部计数文案（勾选的 N 条 / 最近 10 条） |
| 低 | `www/js/app_chapter.js:168` | `innerHTML=` | s.name | 常量 | SCENARIOS 为硬编码场景表，s.name 为固定文案 |
| 低 | `www/js/app_character.js:672` | `innerHTML=` | charHeroHTML(runId, nm, card, run) ‖ t[1] ‖ body ‖ _dock | 本地数据/LLM 输出 | charHeroHTML/cardLandingHTML/renderRelationArchiveBody/arc/soul 构建器内部逐字段 esc；t[1] 为固定 tab 名；_dock 走 jq |
| 低 | `www/js/app_chat_core.js:651` | `innerHTML=` | srcCard ‖ previewHTML ‖ themeWpHTML ‖ dim ‖ blur | 本地数据/用户输入 | srcCard/previewHTML/themeWpHTML 内插值走 escH/jq；dim/blur 为数值 |
| 低 | `www/js/app_chat_core.js:907` | `innerHTML=` | chatBgHTML() ‖ chatMoodTagHTML() ‖ memN ‖ chatbarInner(STREAMING) ‖ povChipsHTML() ‖ chapterEntryHTML(true) ‖ foreEntryHTML() ‖ drawerAdvHTML(`<button class="ditem" onclick="toggleDrawer(false);exportChat()">${icon("copy")} 复制聊天记录</button> <button  | 本地数据/LLM 输出 | chatBgHTML/chatMoodTagHTML 等构建器；drawerAdvHTML 参数内插值走 jq |
| 低 | `www/js/app_chat_core.js:1035` | `innerHTML=` | html | LLM 输出/本地数据 | html 由调用方传入：两处 paint 分别传 escH(name) 与 escH(m)；该函数自身不做转义（约定） |
| 低 | `www/js/app_chat_hud.js:18` | `innerHTML=` | used ‖ max ‖ s.histKept ‖ (()=>{ const mp = s.memPools; const n = (mp.important?mp.important.items:0)+(mp.recent?mp.recent.items:0)+(mp.similar?mp ‖ d.probability ‖ d.priority | 本地数据/LLM 输出 | used/max/概率/优先级均为数值；记忆池 IIFE 只输出数值与常量 |
| 低 | `www/js/app_chat_hud.js:113` | `innerHTML=` | RP_WORLDSIM.briefHTML(simChatKey(), simHint()) ‖ dirChip ‖ portChip ‖ stageChip ‖ repChip | 本地数据/常量 | RP_WORLDSIM.briefHTML 为已审 HTML 出口；dirChip/portChip/stageChip/repChip 本地构建 |
| 低 | `www/js/app_chat_hud.js:144` | `innerHTML=` | scTx ‖ brief | LLM 输出/本地数据 | scTx 中 place 已 esc，beat 数值化；brief 为已审 briefHTML（test_xss_guard 已豁免） |
| 低 | `www/js/app_chat_hud.js:158` | `innerHTML=` | RP_PORTRAIT.renderDebug(lp.hits, lp.banned) | 本地数据 | RP_PORTRAIT.renderDebug 内部对全部字段 esc |
| 低 | `www/js/app_chat_hud.js:187` | `innerHTML=` | wxOpts ‖ placeRows ‖ st.travelMin ‖ storyCh ‖ chOpts | 本地数据/常量 | wxOpts/placeRows/chOpts 本地构建并 esc；st.travelMin 为数值 |
| 低 | `www/js/app_chat_settings.js:1146` | `innerHTML=` | s.maxCtx ‖ s.avail ‖ s.sysTokens ‖ s.histKept ‖ s.histTokens ‖ s.histDropped ‖ segRows ‖ poolRows ‖ fidelityRows ‖ bpSection | 本地数据 | maxCtx/avail/tokens 等数值统计与本地构建器 segRows/poolRows/fidelityRows/bpSection |
| 低 | `www/js/app_chat_settings.js:1378` | `innerHTML=` | rows ‖ RP_HB.intervalOf(c.freq) | 本地数据/LLM 输出 | rows 每条 state/message 已 esc；intervalOf 为数值 |
| 低 | `www/js/app_diag.js:268` | `innerHTML=` | ico("back", 16) ‖ MAX ‖ dropped | 常量/本地数据 | ico() 是 icon() 的安全包装；MAX/dropped 为常量与数值 |
| 低 | `www/js/app_foreshadow.js:76` | `innerHTML=` | cards ‖ CAP | 本地数据 | cards 内 s/statusText/peopleText 均已 esc；CAP 为常量 200 |
| 低 | `www/js/app_foreshadow.js:102` | `innerHTML=` | body | 本地数据 | body 内所有事件文案均已 esc |
| 低 | `www/js/app_foreshadow.js:298` | `innerHTML=` | nUser ‖ nAsst ‖ nSys ‖ nExtra | 本地数据 | nUser/nAsst/nSys/nExtra 均为计数数值 |
| 低 | `www/js/app_foreshadow.js:368` | `innerHTML=` | p.pkg.version ‖ nLore ‖ nChat | 导入文件 | p.pkg.version 经 gouhua.parsePortable 校验必须等于 PORTABLE_VERSION（常量 1）；其余字段已 esc |
| 低 | `www/js/app_group.js:44` | `innerHTML=` | chatBgHTML() ‖ stack ‖ chatbarInner(STREAMING) ‖ tv ‖ povChipsHTML() ‖ chapterEntryHTML(false) ‖ foreEntryHTML() ‖ drawerAdvHTML(`<button class="ditem" onclick="toggleDrawer(false);exportChat()">${icon("copy")} 复制聊天记录</button> <button  | 本地数据/LLM 输出 | chatBgHTML/chatbarInner 等构建器；drawerAdvHTML 内插值走 jq |
| 低 | `www/js/app_group.js:219` | `innerHTML=` | rels.map((r,i)=>`<div class="grelrow"><span>${esc(r.a)} 是 ${esc(r.b)} 的 ${esc(r.rel)}</span><button class="btn ghost" on ‖ opt(ms[0]) ‖ opt(ms[1]\|\|ms[0]) | 本地数据 | rels 的 a/b/rel 已 esc，i 为下标；opt() 对成员名 esc |
| 低 | `www/js/app_group.js:275` | `innerHTML=` | keyBanner ‖ dailyStripHTML() ‖ groupEntry ‖ railHTML("🕘 最近玩过", recent) ‖ railHTML("⭐ 我的收藏", favs) ‖ albumRailHTML() ‖ railHTML(`🎲 换一批看看 <button class="btn ghost sm" style="margin-left:4px" onclick="event.stopPropagation();showChatPicker( ‖ chipsHTML(counts, active, cs.length) ‖ charCardHTML({name:c.name, tag:c.novel, img:charImg(c.novel, c.name), sum:_sum, stat:_stat, oncard:`chatWith('${jq(c.run | 本地数据 | keyBanner/dailyStripHTML/railHTML/chipsHTML/charCardHTML 构建器；卡片参数走 jq |
| 低 | `www/js/app_lore.js:18` | `innerHTML=` | cls ‖ (pct)/100 ‖ max | 本地数据 | cls 由阈值分支得到常量类名；n/max/pct 为数值 |
| 低 | `www/js/app_lore.js:68` | `innerHTML=` | n.priority ‖ n.probability ‖ n.minMessages ‖ RP_PROMPT.estTokens(n.content\|\|"") | 本地数据/LLM 输出 | 条目 name 等已 esc；priority/probability/minMessages/estTokens 为数值 |
| 低 | `www/js/app_lore.js:165` | `innerHTML=` | RP_AIFILL.btn("l_title","世界书条目标题","2~8个字的人物名/地点名/势力名/物品名",_loreCtx) ‖ RP_AIFILL.btn("l_keys","世界书触发词","逗号/顿号分隔；根据标题联想读者聊天时可能提到的相关词，5~12个",_loreCtx) ‖ RP_AIFILL.btn("l_content","世界书内容","100~300字的设定正文，客观叙述、设定向",_loreCtx) ‖ n.priority ‖ n.probability ‖ n.minMessages ‖ RP_AIFILL.btn("l_keys2","世界书次级关键词","逗号分隔；补充的精细控制关键词，5~10个",_loreCtx) ‖ logicOpts ‖ n.groupWeight ‖ placeOpts ‖ n.depth ‖ RP_AIFILL.btn("l_comment","世界书备注","一句话说明这条条目的用途，仅自己看",_loreCtx) | 本地数据/常量 | RP_AIFILL.btn 安全；数值字段与常量选项 logicOpts/placeOpts |
| 低 | `www/js/app_lore.js:253` | `innerHTML=` | regexCharSel(runId, name) ‖ (()=>{try{return localStorage.getItem("nd_regex_off")==="1"?"checked":"";}catch(e){return "";}})() ‖ esc(String(r.replace\|\|"")).slice(0,60) ‖ r.minDepth ‖ r.maxDepth | 本地数据/导入文件 | regexCharSel 构建器内 esc；esc(String(r.replace)).slice 已转义；minDepth/maxDepth 为数值；停用勾选为本地布尔 |
| 低 | `www/js/app_lore.js:346` | `innerHTML=` | RP_AIFILL.btn("x_find","正则查找式","用自然语言描述想匹配的文本，只输出正则表达式本身，不要解释","文本替换规则") ‖ RP_AIFILL.btn("x_rep","正则替换文本","写替换后的文本，可用 $1 $2 引用分组，只输出替换文本","文本替换规则；查找式："+(r.find\|\|"（未填）")) | 本地数据/常量 | RP_AIFILL.btn 参数为常量与本地 r.find（仅进 title 参数，btn 内部转义） |
| 低 | `www/js/app_lore.js:373` | `innerHTML=` | taskList(ts) | 本地数据 | taskList 内所有任务字段均 esc |
| 低 | `www/js/app_memory.js:167` | `innerHTML=` | muBar ‖ memStatusHtmlFull ‖ up ‖ dn ‖ (()=>{ const ms = RP_MEM.memStats(ALBUM.runId, ALBUM.name); const pinF = RP_MEM.getFacts(st).auto.concat(RP_MEM.getFacts ‖ relSeg(p) ‖ p.v ‖ apexHist(st.profile3,p.id,x=>x.text\|\|"") ‖ kindChips ‖ ev3Card(e) ‖ r.v ‖ apexHist(st.record3,r.id,x=>x.gist\|\|"") ‖ factsHtml ‖ diarySectionHTML("置顶记忆 · pinned-memories", "pin", pinned, evCard) ‖ diarySectionHTML("自动记忆 · auto-memories", "clock", rest, evCard) ‖ getRpCfg().memCycle | 本地数据/LLM 输出 | muBar/memStatus/factsHtml/evCard/apexHist/relSeg 内部均 esc；p.v/r.v 与统计为数值 |
| 低 | `www/js/app_memory.js:228` | `innerHTML=` | RP_AIFILL.btn("me_fact","关于"+nm+"的记忆事实","一句话，如：她在雨夜把伞给了你","角色"+nm+"；记忆原文：\\n"+(m.fact\|\|"")) | 本地数据/LLM 输出 | RP_AIFILL.btn 参数中 nm/m.fact 经 btn 内部转义 |
| 低 | `www/js/app_memory.js:303` | `innerHTML=` | cats ‖ RP_AIFILL.btn("f_text","关于"+nm+"的事实","一句话事实，如：她左眉有一颗小痣；可从最近聊天里提炼","角色"+nm+"；最近对话：\n"+RP_AIFILL._recentChatCtx(8,"nd_chat ‖ RP_MEM.FACTS_MAX_CHARS ‖ RP_MEM.factsChars(st) | 常量/本地数据 | cats 为分类选项常量；factsChars/FACTS_MAX 为数值；RP_AIFILL.btn 安全 |
| 低 | `www/js/app_memory.js:340` | `innerHTML=` | titles[store] | 常量 | titles 为硬编码标题表（test_xss_guard 同项豁免） |
| 低 | `www/js/app_memory.js:350` | `innerHTML=` | fields ‖ store | 本地数据 | fields 为本地表单构建器（含 esc）；store 为内部枚举 |
| 低 | `www/js/app_memory.js:400` | `innerHTML=` | body ‖ RP_APPEAR.MEMNOVEL_STYLES[k].name ‖ RP_APPEAR.MEMNOVEL_STYLES[k].desc | 本地数据 | body 与 MEMNOVEL_STYLES 文案均经 esc 或硬编码常量 |
| 低 | `www/js/app_memory.js:521` | `innerHTML=` | body | 常量/本地数据 | body 内标题与梗概已 esc；novelStatusBadge 只返回固定标签 |
| 低 | `www/js/app_memory.js:586` | `innerHTML=` | novel.chapters.map((ch, i)=>{ const cn = i < 10 ? cnNum[i] : String(i + 1); const paras = String(ch.content \|\| "(本章正文尚未生 | LLM 输出/本地数据 | chapter title/content 均已 esc；cn 为章节序号 |
| 低 | `www/js/app_msgmenu.js:102` | `innerHTML=` | item(close+`pinChatMsg(${jq(idx)})`, "pin", "Pin 为长期记忆") ‖ item(close+`rateMsg(${jq(idx)},1)`, "thumb-up", m.rating===1?"已赞同":"赞同") ‖ item(close+`rateMsg(${jq(idx)},-1)`, "thumb-down", m.rating===-1?"已反对":"反对") ‖ item(close+`rewriteMsg(${jq(idx)})`, "repeat", "改写") ‖ item(close+`editMsg(${jq(idx)})`, "edit", "编辑") ‖ item(close+`copyMsg(${jq(idx)})`, "copy", "复制") ‖ item(close+`ttsMsg(${jq(idx)})`, "volume", "TTS 朗读") ‖ item(close+`delMsgAsk(${jq(idx)})`, "trash", "删除", true) ‖ item(close+`rewindMsg(${jq(idx)})`, "history", "回溯到这里") | 本地数据/常量 | item() 的 fn 为常量 + jq(idx)（数值），label 硬编码；prev 已 esc |
| 低 | `www/js/app_picker.js:53` | `innerHTML=` | grid | 本地数据 | grid 中 charCardHTML 内部 esc，各 onclick 参数走 jq |
| 低 | `www/js/app_picker.js:71` | `innerHTML=` | charCardHTML({name: c.name, tag: c.novel, img: charImg(c.novel, c.name), sum: has ? "已在专辑中" : sum, oncard: has ? "" : `a | 本地数据 | 同 53；sum 来自本地卡片简介，charCardHTML 内 esc |
| 低 | `www/js/app_plotline.js:573` | `innerHTML=` | o.kind ‖ o.delta | 常量 | o.kind 为固定分类枚举，o.delta 为 DELTAS 常量数值 |
| 低 | `www/js/app_prefs.js:287` | `innerHTML=` | backFn ‖ new Date(a.ts).toLocaleDateString("zh-CN") | 常量/本地数据 | backFn 由二分分支得到固定函数名串；日期为本地时间字符串 |
| 低 | `www/js/app_prefs.js:305` | `innerHTML=` | dots() | 常量 | dots() 只输出固定 span 串 |
| 低 | `www/js/app_prefs.js:942` | `innerHTML=` | __arcBtn ‖ __buildRange(__firstFrom, h.length) | 本地数据/LLM 输出 | __arcBtn 由 RP_CHATARC.buttonHTML 本地构建；__buildRange 复用 __renderOne，内部 md/esc |
| 低 | `www/js/app_prefs.js:1042` | `innerHTML=` | rows.join("") | 本地数据 | rows 每项 label/t 已 esc |
| 低 | `www/js/app_reader.js:156` | `innerHTML=` | paras ‖ RD.ch | 导入文件/本地数据 | paras 由 ch.x 按行 esc(s) 拼成；RD.ch 为数值 |
| 低 | `www/js/app_reader.js:235` | `innerHTML=` | (c.x\|\|"").length | 本地数据 | (c.x\|\|'').length 为数值 |
| 低 | `www/js/app_relation.js:368` | `innerHTML=` | renderRelationArchiveBody(runId, name) | 本地数据/LLM 输出 | renderRelationArchiveBody 内部逐字段 esc |
| 低 | `www/js/app_rundata.js:72` | `innerHTML=` | skeletonHTML(n) | 常量 | skeletonHTML(n) 只输出固定骨架，n 为数值 |
| 低 | `www/js/app_rundata.js:382` | `innerHTML=` | portraitNoAppHint(runId, name) | 常量 | portraitNoAppHint 只返回固定提示串 |
| 低 | `www/js/app_saves.js:375` | `innerHTML=` | bodyHtml | 本地数据 | bodyHtml 内 rows 已 esc，流程图为本地构建 |
| 低 | `www/js/app_saves.js:891` | `innerHTML=` | RP_AIFILL.btn("p_name","玩家名字","2~4个字的名字或昵称","RP 应用的玩家人设") ‖ RP_AIFILL.btn("p_called","AI 对玩家的专属称呼","如：主人、小可爱、林先生，2~6个字","RP 应用的玩家人设") ‖ RP_AIFILL.btn("p_desc","玩家自我描述","年龄、职业、性格、说话习惯，2~4句话，第一人称","RP 应用的玩家人设") ‖ RP_AIFILL.btn("p_extra","玩家补充偏好","希望 AI 记住的偏好、和角色的关系设定，2~3句话","RP 应用的玩家人设") | 常量 | RP_AIFILL.btn 参数均为硬编码文案 |
| 低 | `www/js/app_shelf.js:384` | `innerHTML=` | q ‖ charList(RUN.profiles) | 本地数据 | q 为固定搜索框 HTML；charList 构建器内部 esc |
| 低 | `www/js/app_shelf.js:404` | `innerHTML=` | groupPickCards(RUN.profiles.map(p=>({name:p.name, novel:""}))) ‖ RP_AIFILL.btn("grel_in","群聊角色关系","每行一条，格式：A是B的C，3~6条","群聊成员："+RUN.profiles.map(p=>p.name).join("、")+"；小说《"+RUN.novel+"》" | 本地数据/常量 | groupPickCards 内 esc；RP_AIFILL.btn 安全 |
| 低 | `www/js/app_shelf.js:430` | `innerHTML=` | groupPickCards(pool) ‖ RP_AIFILL.btn("grel_in","群聊角色关系","每行一条，格式：A是B的C，3~6条","群聊成员："+pool.map(c=>c.name).join("、")+"；均为导入卡，没有共同原著") | 本地数据/常量 | 同 404 |
| 低 | `www/js/app_shelf.js:503` | `innerHTML=` | charForetell(p.name) | 本地数据/LLM 输出 | charForetell 仅红楼专属，title/text/type 等均 esc |
| 低 | `www/js/app_shelf.js:518` | `innerHTML=` | secs | 本地数据/LLM 输出 | secs 内 title/chunk_range 已 esc；outline_md 走 md() |
| 低 | `www/js/app_shelf.js:535` | `innerHTML=` | bar("信任",m.trust_level,"#5b9bb5") ‖ bar("好感",m.affection_level,"var(--gold)") ‖ bar("冲突",m.conflict_potential,"#c4573b") ‖ badges | 本地数据 | bar 的 label/color 为常量、百分比为数值；badges 内 esc |
| 低 | `www/js/app_study.js:1653` | `innerHTML=` | h | 本地数据/LLM 输出 | h 为同修页面本地构建 HTML，动态段均 esc |
| 低 | `www/js/app_study.js:2043` | `innerHTML=` | studyBackBtn("同修") | 常量 | studyBackBtn('同修') 内部 esc 固定标签 |
| 低 | `www/js/app_study.js:2178` | `innerHTML=` | studyBackBtn("同修") | 常量 | studyBackBtn('同修') 固定按钮；其余 esc |
| 低 | `www/js/app_study.js:2522` | `innerHTML=` | studyBackBtn("同修") | 常量 | studyBackBtn('同修') 固定按钮 |
| 低 | `www/js/app_study.js:2762` | `innerHTML=` | studyBackBtn("同修") | 常量 | studyBackBtn('同修') 固定按钮 |
| 低 | `www/js/app_ui.js:577` | `innerHTML=` | t.seal ‖ t.name ‖ t.desc | 常量 | tiles 数组为源码硬编码导航卡片文案 |
| 低 | `www/js/app_world.js:507` | `innerHTML=` | worldIcon("books", 15) | 常量 | worldIcon 内部走 icon() 安全出口 |
| 低 | `www/js/app_world.js:508` | `innerHTML=` | h | 本地数据 | h 内所有文本走 __worldEsc 转义 |
| 低 | `www/rp/distill_playground.js:38` | `innerHTML=` | S.maxTurns | 常量 | S.maxTurns 为常量 3 |
| 低 | `www/rp/distill_playground.js:71` | `innerHTML+=` | cls | 本地数据/常量 | cls 由 role 二分得到固定颜色串；S.name/text 均已 esc |
| 低 | `www/rp/distill_ui.js:2111` | `innerHTML=` | back | 本地数据 | back 为本地按钮串，pkgId 经 esc |
| 低 | `www/rp/distill_ui.js:2328` | `innerHTML=` | topHtml | 本地数据/LLM 输出 | topHtml 内 pkg.novel/name/val 均 esc；fieldRows 内 g.name/k/lb/val 均 esc |
| 低 | `www/rp/distill_ui.js:3050` | `innerHTML=` | head ‖ MODE_FULL_MIN_IMPORTANCE | 常量 | head 本地构建（pkg.novel 已 esc）；MODE_FULL_MIN_IMPORTANCE 为数值常量 |
| 低 | `www/rp/distill_ui.js:3064` | `innerHTML=` | head ‖ rows | 常量/本地数据 | head/rows 均由本地构建并 esc |
| 低 | `www/rp/distill_ui.js:3214` | `innerHTML=` | wb.rules.map(ruleCard).join("") ‖ wb.factions.map(function(f){ return `<div class="card" style="padding:10px;margin-bottom:8px"> <div style="font-weight:6 | LLM 输出/导入文件 | ruleCard 等所有字段均 esc，f.members 走 map(esc) |
| 低 | `www/rp/distill_ui.js:3240` | `innerHTML=` | factIndex | 本地数据 | factIndex 为数值下标 |
| 低 | `www/rp/distill_ui.js:3266` | `innerHTML=` | f ‖ DISTILL_CHANGE.FIELD_LABEL[f] | 常量 | f 来自 DISTILL_CHANGE.EDITABLE_FIELDS 常量表，FIELD_LABEL 为常量映射 |

## 4. 与 tests/test_xss_guard.js 基线口径对账

基线（本次实跑，未改任何业务代码）：

```
node tests/test_xss_guard.js
xss_guard: 14 pass, 0 fail
  P1: 插值 954（转义 672 / 数字 32 / 裸 250，基线 277）
  P2: 内联 988，带插值 322，未用 jq 8（基线 8）
```

计数差异原因：

1. **统计单位不同**：本清单统计「innerHTML 赋值点」（366 个点；一点可含多个插值，C 类 112 点展开 333 个子表达式）；`test_xss_guard` 的 P1 统计「插值表达式」（954 个，其中裸 250 个）。
2. **扫描范围不同**：`test_xss_guard` 扫整个 `www/**/*.js`（排除 data.js），并把 `js/app_*.js` 合并按 `app.js` 桶计数，同时统计 `outerHTML` 与 `insertAdjacentHTML`；本扫描器只扫 `www/js`、`www/rp`、`www/app.js`、`www/index.html` 内联脚本中的 `.innerHTML` 赋值。
3. **分类粒度不同**：`test_xss_guard` 对每个插值表达式判 safe/numeric/risky（带 SAFE 白名单与 13 条 EXEMPT 单条豁免，如 `m.desc`、`titles[store]`、`scopeTxt`）；本扫描器先按赋值点判 A/B/C/D，把「未登记 HTML 构建器 + 字面量拼接」统一归 C，把「整条裸变量/黑盒调用」归 D，因此同一段代码在两边可能一边计入 1 个 C 点、一边计入多个 risky 表达式（或 D 点不计入 risky 统计）。
4. **豁免/出口名单不同**：`test_xss_guard` 的 SAFE/EXEMPT 是闸门防劣化基线；本清单保留未登记构建器为 C 做人工来源核验，不直接继承其豁免，更保守。

## 5. 结论

- 真实高危仅 2 处，集中在蒸馏角色页 `rp/distill_ui.js`（LLM/导入包字段与 `provenance.source` 回退文案未转义）。
- 中风险集中在 2 处 dataURL 属性、2 处 localStorage 任务状态 reason、3 处通用弹窗 HTML 契约、1 处内部包 id 属性。
- 其余 C 类均为低风险构建器/数值/常量；D 类 83 处整条黑盒赋值不在本单逐条展开，建议后续拆分单按文件复核。

## 6. 本单修复落地（2026-12-17，fix/innerhtml-high-risk @ main 5174ed4）

- 修复范围：§2 高 2 处 + 中 8 处全部处理（含 dataUrl app.js 侧由 main `1f9ab02` 已修、本单复核；通用弹窗本体保持 HTML 契约并在函数头写死契约+巡检结论）。
- 修复后计数：扫描文件 237、赋值点 367，**A 48 / B 128 / C 107 / D 84**；C 由修复前 111 降为 **107**，§2 高危 2 处的高危子表达式计数 **0**。
- 守卫测试：`tests/test_innerhtml_guard.js`（复用 `tools/scan_innerhtml.js` 导出 `scanAll()`），写死 C 基线 107（只许降不许升）+ 高危计数 0 + 属性/文本转义回归。
- 回归：`test_innerhtml_guard` 7 pass / 0 fail；`test_xss_guard` 14 pass / 0 fail（P1 裸 242 ≤ 基线 277，P2 noJq 8 = 基线 8）；`test_pf6_lazy_groups` 82 pass / 0 fail；`test_security_p2d` 8 pass / 0 fail。
