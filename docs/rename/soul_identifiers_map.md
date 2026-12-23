# soul_* 标识符语义化映射表（只映射，不批量改名）

生成：2026-12-15，feat/jsdoc-tsc 工单附带产物。基线 SHA `29ba3e0`。
目的：`soul_` 前缀下有 45 个文件、若干 DOM id 和卡片字段名，其中 27 个是字母编号（`soul_h`…`soul_zz`、`soul_aa`…`soul_ak`），
阅读时必须查表才知道职责。本表给每个标识符一个**语义化候选名**和**改名风险等级**，供将来分批、按需地改；
**本工单不改任何名字**——批量改名会同时触碰 index.html 的 45 个 script 标签、tests/e2e 的 require 路径、
localStorage 键前缀和卡片导出格式，属于大爆炸式变更。

## 使用方式

- 想改哪个，先看风险列；Tier 3 一律不改名，只能加别名。
- 改文件名（Tier 1）用 `git mv`（保留 `--follow` 历史），同一 PR 只改一个文件及其引用，跑 `npm test` + e2e 冒烟。
- 改 DOM id（Tier 2）前 `grep -rn "<id>" www` 把 HTML 片段、JS getElementById、CSS 三处一起改。
- 改完更新 `www/soul/INDEX.md` 的「文件」列（那张表是加载顺序与职责的权威）。

## A. 文件名（`www/rp/soul_*.js`）—— Tier 1

「已加载」= index.html 有 `<script>` 标签；「测试引用」= tests/ 或 e2e/ 里按文件名 require 的文件数；
「KV 前缀」= 该模块写的 localStorage 键前缀（与文件名无关，改文件名不影响它）。
职责文字取自 `www/soul/INDEX.md`。

| 现名 | 全局名 | 职责 | 语义化候选名 | 已加载 | 测试引用 | KV 前缀 |
|---|---|---|---|---|---|---|
| `soul.js` | `RP_SOUL` | Soul 数据层（纯前端角色灵魂包） | **保留**（已语义化） | ✓ | — | |
| `soul_runtime.js` | `RP_SOUL_RT` | 运行时策略：并发/超时/降级/预算 | **保留** | ✓ | 3 | `nd_soul_*` |
| `soul_orch.js` | `RP_SOUL_ORCH` | 编排层：Selector + Worker + 整合 | **保留** | ✓ | 4 | `nd_soul_*` |
| `soul_config.js` | `RP_SOUL_CFG` | 配置 UI：Profile 管理/绑定/优先级 | **保留** | ✓ | 8 | `nd_soul_*` |
| `soul_kv.js` | `RP_SOUL_KV` | 扩展模块共用 localStorage 读写 | **保留** | ✓ | 1 | |
| `soul_gen.js` | `RP_SOUL_GEN` | 用 LLM 从角色卡生成 soul 包 | **保留** | ✓ | 1 | |
| `soul_detone.js` | `RP_DETONE` | 去 AI 味 | **保留** | ✓ | 1 | |
| `soul_sync.js` | `RP_SOUL_SYNC` | 数据集成扩展（G 组 91-100） | **保留** | ✓ | 0 | `nd_soul_*` |
| `soul_warm.js` | `RP_SOUL_WARM` | 暖系 UI（配套 `soul_warm.css`） | **保留**（css 同名要一起） | ✓ | 2 | |
| `soul_h.js` | `RP_SOUL_H` | 人格深度 50 条（101-150） | `soul_personality_depth` | ✓ | 0 | |
| `soul_i.js` | `RP_SOUL_I` | 群聊高级玩法 50 条（151-200） | `soul_group_advanced` | ✓ | 0 | `nd_souli_*` |
| `soul_j.js` | `RP_SOUL_J` | 记忆高级 50 条（201-250） | `soul_memory_advanced` | ✓ | 1 | `nd_soulmem_*` |
| `soul_k.js` | `RP_SOUL_K` | 世界模拟 50 条（251-300） | `soul_world_sim` | ✓ | 0 | `nd_soulk_*` |
| `soul_l.js` | `RP_SOUL_L` | 叙事引擎 50 条（301-350） | `soul_narrative_engine` | ✓ | 0 | `nd_soull_*` |
| `soul_m.js` | `RP_SOUL_M` | 关系网 50 条（351-400） | `soul_relations` | ✓ | 0 | `nd_soulm_*` |
| `soul_n.js` | `RP_SOUL_N` | 性能优化 50 条（401-450） | `soul_perf` | ✓ | 0 | |
| `soul_o.js` | `RP_SOUL_O` | 安全隐私 50 条（451-500） | `soul_privacy` | ✓ | 1 | |
| `soul_p.js` | `RP_SOUL_P` | 无障碍/国际化 50 条（501-550） | `soul_a11y_i18n` | ✓ | 0 | |
| `soul_q.js` | `RP_SOUL_Q` | AI 前沿实验 50 条（551-600） | `soul_ai_frontier` | ✓ | 0 | |
| `soul_r.js` | `RP_SOUL_R` | 时间系统 50 条（601-650） | `soul_time` | ✓ | 0 | `nd_soulr_*` |
| `soul_s.js` | `RP_SOUL_S` | 空间导航 50 条（651-700） | `soul_space_nav` | ✓ | 0 | `nd_souls_*` |
| `soul_t.js` | `RP_SOUL_T` | 经济系统 50 条（701-750） | `soul_economy` | ✓ | 0 | `nd_soult_*` |
| `soul_u.js` | `RP_SOUL_U` | 战斗系统 50 条（751-800） | `soul_combat` | ✓ | 0 | `nd_soulu_*` |
| `soul_v.js` | `RP_SOUL_V` | 任务剧情 50 条（801-850） | `soul_quest_plot` | ✓ | 0 | `nd_soulv_*` |
| `soul_w.js` | `RP_SOUL_W` | 社交礼仪 50 条（851-900） | `soul_social` | ✓ | 0 | `nd_soulw_*` |
| `soul_x.js` | `RP_SOUL_X` | 文化习俗 50 条（901-950） | `soul_culture` | ✓ | 0 | `nd_soulx_*` |
| `soul_y.js` | `RP_SOUL_Y` | 魔法超自然 50 条（951-1000） | `soul_magic` | **未加载** | 1 | `nd_souly_*` |
| `soul_zz.js` | `RP_SOUL_Z` | 科技物品 50 条（1001-1050） | `soul_tech_items` | **未加载** | 1 | `nd_soulz_*` |
| `soul_aa.js` | `RP_SOUL_AA` | 生物生态 50 条（1051-1100） | `soul_ecology` | **未加载** | 1 | `nd_soulaa_*` |
| `soul_ab.js` | `RP_SOUL_AB` | 气象天文（1101-1150） | `soul_weather` | **未加载** | 1 | `nd_soulab_*` |
| `soul_ac.js` | `RP_SOUL_AC` | 建筑场所（1151-1200） | `soul_architecture` | **未加载** | 1 | `nd_soulac_*` |
| `soul_ad.js` | `RP_SOUL_AD` | 交通旅行（1201-1250） | `soul_travel` | **未加载** | 1 | `nd_soulad_*` |
| `soul_ae.js` | `RP_SOUL_AE` | 通讯信息（1251-1300） | `soul_communication` | **未加载** | 1 | `nd_soulae_*` |
| `soul_af.js` | `RP_SOUL_AF` | 教育知识（1301-1350） | `soul_education` | **未加载** | 1 | `nd_soulaf_*` |
| `soul_ag.js` | `RP_SOUL_AG` | 医疗健康（1351-1400） | `soul_health` | **未加载** | 1 | `nd_soulag_*` |
| `soul_ah.js` | `RP_SOUL_AH` | 法律秩序（1401-1450） | `soul_law` | **未加载** | 1 | `nd_soulah_*` |
| `soul_ai.js` | `RP_SOUL_AI` | 艺术娱乐（1451-1500） | `soul_arts` | **未加载** | 1 | `nd_soulai_*` |
| `soul_aj.js` | `RP_SOUL_AJ` | 饮食生活（1501-1550） | `soul_food` | **未加载** | 1 | `nd_soulaj_*` |
| `soul_ak.js` | `RP_SOUL_AK` | 服饰装扮（1551-1600） | `soul_costume` | **未加载** | 1 | `nd_soulak_*` |
| `soul_data.js` | `RP_SOUL_DATA` | 数据层扩展（A 组 1-15） | **保留** | ✓ | 1 | |
| `soul_group.js` | `RP_SOUL_GROUP` | 群聊编排扩展（B 组 16-35） | **保留** | ✓ | 1 | `nd_soulgroup_*` |
| `soul_mem.js` | `RP_SOUL_MEM` | 记忆系统扩展（C 组 36-50） | **保留** | ✓ | 0 | `nd_soul_*` |
| `soul_model.js` | `RP_SOUL_MODEL` | 模型/成本扩展（D 组 51-65） | **保留** | ✓ | 0 | `nd_soul_*` |
| `soul_debug.js` | `RP_SOUL_DEBUG` | 调试/运维扩展（E 组 66-75） | **保留** | ✓ | 0 | |
| `soul_ux.js` | `RP_SOUL_UX` | UX 扩展（F 组 76-90） | **保留** | ✓ | 0 | `nd_soulnotice_*` |

改名影响面（每个 Tier 1 文件）：index.html 1 处 `<script src>`；tests/e2e 0–8 处 require/字符串引用；
`www/soul/INDEX.md` 1 行；`git log --follow` 需显式开。**13 个「未加载」文件是死代码保留**，改名收益最低，建议不动。

## B. DOM id —— Tier 2（HTML 片段 + JS + CSS 三处同改）

| 现名 | 出处 | 用途 | 语义化候选名 | 改名注意 |
|---|---|---|---|---|
| `soul_debug_wrap` | `rp/soul_config.js:353` 读；`js/app_chat_settings.js:821` 写 | 调试区块容器 | `soulcfg_debug_wrap` | 同一 id 在两个文件里拼/读，CSS 目前无引用 |
| `soul_perf_wrap` | `rp/soul_config.js:343` 读；`js/app_chat_settings.js:822` 写 | 性能区块容器 | `soulcfg_perf_wrap` | 同上 |
| `soul_profiles_list` | `rp/soul_config.js:195` 读 | Profile 列表容器 | `soulcfg_profiles_list` | 同上 |

## C. 卡片/导出数据字段 —— Tier 3（**不改名，只能加别名**）

这些是序列化格式的一部分：写进导出的卡包（`cardexport.js`、`fspk_export.js`）、从外部卡导入（`cardimport.js`），
且 `soul_goal` 一类很可能是对齐外部角色卡规范的字段。改名 = 旧存档读不回、对外格式不兼容。

| 现名 | 出处 | 含义 | 处理建议 |
|---|---|---|---|
| `soul_goal` | `rp/assistant.js:85`、`rp/cardimport.js:419`（GAPFILL_KEYS）、`rp/cardwriter.js:125` | 角色灵魂目标（档案字段） | 保持；代码侧读用时加常量 `CARD_FIELD.SOUL_GOAL = "soul_goal"` 即可语义化 |
| `soul_memory` | `js/fspk_export.js:47` | 卡包内 soul 记忆字段 | 保持 |
| `soul_pinned` | `rp/cardexport.js:16` | 导出时保留的字段标记 | 保持 |
| `soul_md` | `rp/soul.js:22,102,126` | soul 包的 Markdown 正文（内部数据结构 `RP_SOUL` 的字段） | 内部字段，理论上可改，但它随 `nd_soul_*` 存档落盘——改名需迁移，不值 |

## D. 不在本表范围内的 `soul_` 串

- localStorage 键前缀 `nd_soulh_*`…`nd_soulak_*`：字符串字面量，与文件名无绑定；改名 = 用户数据丢失，**永不改**。
- 大写全局 `RP_SOUL_*`：不是 `soul_` 前缀，已语义化（`RP_SOUL_ORCH` 等）。
- `www/data/`、`www/data.js` 里的 `soul_goal`：生成产物，由 `novel-distill` 管线决定，前端不碰。
