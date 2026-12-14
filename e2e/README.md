# 浮生 · 真浏览器验收层（Playwright）

假 DOM 单测（tests/）测不到的交互层在这里验：真实 Chromium + Pixel 7
触摸模拟，加载真实 App，驱动真实 tap / 滚动 / 布局。

## 跑法

```bash
bash e2e/run.sh            # 伺服 www/，跑全部场景
bash e2e/run.sh /path/www  # 对指定 www 目录跑（旧代码变红验证用）
```

浏览器在 `~/workspace/pw-browsers`（PLAYWRIGHT_BROWSERS_PATH 可覆盖）。
沙盒重建后恢复：`cd e2e && npm i` 后
`PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers npx playwright install --only-shell chromium`。

## 覆盖（2026-11-28 首批）

- 启动冒烟：无未捕获异常
- 展开全文：一下 tap 展开（沉浸拦截吞 tap 的真机实报回归）
- 聊天页 360px 无横向溢出（工具条撑破消息宽度同型）
- 世界书启停 / 存档删除：页内动作重渲后滚动保持（同批另 6 页由单测
  test_scrollkeep_sweep 守接线，本层验真实滚动行为）

种子数据口径：历史必须走 saveHist 写入（getHist 先读 RP_STORE 缓存，
直写 localStorage 会被影子盖住）；存档 id 用数字（生产恒为 Date.now()）；
多开场卡先点第一个开场；首启引导用 nd_onboarded 预置跳过。

## P0 套件（2026-11-28 商业测试方法论落地第一批）

```bash
bash e2e/run-p0.sh         # 依次跑 migration / network / monkey / lifecycle
E2E_MONKEY_SEED=42 bash e2e/run-p0.sh   # 换种子复现遍历路径
```

- `migration.mjs`（19 项）：旧版本数据夹具（respTokens 512 / maxContext 8192 /
  蒸馏仅覆盖模型名 / 无 mid 老消息 / 无 parentId 老存档 / 损坏 JSON）喂当前代码，
  断言迁移生效、用户自设值不动、老数据可读、坏数据不崩。
  注意：存档槽字段是 `history` 不是 `hist`；选开场 = 开新档清历史（设计行为）。
- `network.mjs`（14 项）：拦截 `/chat/completions` 注入持续 500 / 慢响应 /
  离线。断言：不重复发送、失败落 ghost 错误气泡、不卡「正在输入」、重试有上限、
  恢复后能续。已知基线：离线发送瞬间有 ≤6 条浮动 NetworkError 未捕获拒绝
  （发送瞬间多路并发准备的浮动分支，用户无感；只许减不许增、混入其他错误即红）。
- `monkey.mjs`：固定种子随机遍历 120 步（点按/滚动/切页），破坏性按钮按文案
  与 onclick 双过滤；抓 pageerror 与白屏（懒加载过渡有 900ms 宽限）。
  首跑抓到两个真 bug 并已修复：章节进度页「返回聊天」误调 setTab 致死按钮；
  copyText 的 clipboard.writeText 无 catch。
- `lifecycle.mjs`（11 项）：重载恢复（历史/存档/配置完好）、流式中途重载
  （用户消息保留、不锁死、能续发）、长会话基线（写入 300 条被 MAX_KEEP=80
  截断；80 条渲染约 17–19ms、堆约 16–17MB、冷启动约 1.3–1.7s，均为沙盒值）。

## P1 套件（2026-11-28 第二批）

```bash
bash e2e/run-p1.sh            # viewport / visual / perf
bash e2e/run-regression.sh    # 聊天质量回归集（需真网关，退出码 2 = 网关不可达）
E2E_VISUAL_UPDATE=1 bash e2e/run-p1.sh   # 有意改版后重写视觉基线
```

- `viewport.mjs`（48 项）：320/360/412px × nd_fontscale 1/1.3/1.6 ×
  书架/聊天/创作/我的四页，断言 document 级无横向溢出 + 聊天底栏不超界。首跑全绿。
- `visual.mjs`：关键页（书架/聊天/我的）× 墨夜/宣纸两主题截图与
  `visual-baseline/` 做像素 diff（阈值 0.3%，pixelmatch）；失败 diff 图落
  `visual-diff/`（已 gitignore）。易变元素（日期分隔、模拟条实时时辰）截图前隐藏。
  复跑实测差 0.00–0.18%；末尾有灵敏度自检（故意改背景色必须被抓）。
- `perf.mjs`：性能基线（沙盒值）——冷启动中位约 1.3–1.5s、堆约 10MB、
  80 条聊天渲染约 2ms（同步段）、滚动帧时 avg/p95 均 17ms、世界书 30 条渲染约 5ms。
  断言只设宽松上限防数量级退化，数值本身是基线、逐版对照看趋势。
- `chat-regression.mjs` + `relay.mjs`：聊天质量固定回归集，换模型/改提示词必跑。
  DET 组（离线确定性，7 项）：掷骰语义注入（裸骰=运气判定、行动骰档位、
  好感修正、無签不注入）+ 场景协议渲染成模板卡且原文不泄漏。
  LIVE 组（演员 deepseek-v4.1-flash-free、法官 mimo 异家族）：无代写（法官）、
  三轮记忆复述（代码判）、行动骰 88 失败档落地（法官）、长文与协议不泄漏（代码判）。
  沙盒浏览器连不上网关（出口按指纹拦），故 relay.mjs 在本地转发并注入 Key
  （Key 从 ~/.hermes/.env 读，不落盘）。2026-11-28 首跑：DET 7/7；
  LIVE 因 deepseek 免费池 429 未验（退出码 2），待网关恢复重跑 `run-regression.sh`。

## 蒸馏韧性套件（2026-11-28 第三批，用户真机实报）

```bash
bash e2e/run-distill.sh
```

- `distill-resume.mjs`（9 项）：假 DISTILL_LLM.chat 驱动真实向导（上传→快速→
  发现→计划→开蒸），顾晚舟一块挂起、沈砚秋先行。场景一：先蒸完的角色立即
  成卡（分阶段保存）、蒸馏中切页回来仍是进度页、放行后整轮完成。
  场景二：reload 模拟 App 重启 → 上传页未完成横幅（已完成 1/2）→ 重传同一
  文件 → 「继续蒸馏」一键续蒸 → 两卡齐全且会话记录清除。
  注意 listCharacterCards 返回发现名单条目，是否有卡看 hasCard。

## 蒸馏管理套件（2026-11-28 第四批，用户要求）

```bash
bash e2e/run-manage.sh
```

- `distill-manage.mjs`（7 项）：真实向导建两个剧本包 → 管理模式删除所选
  （剩 1）→ 删除全部（归 0）；再建一包 → 角色页按字段重蒸：只勾 core_traits
  并填写不满意理由 → 断言该字段换新值、未勾的 core_identity 保留旧值、
  且理由与字段名确实进了重蒸请求的系统提示词（【重蒸要求】段）。

## 多剧本并行蒸馏套件（2026-11-28 第五批，用户拍板）

```bash
bash e2e/run-parallel.sh
```

- `distill-parallel.mjs`（11 项）：两本书（A/B，假 LLM 按 user 内容分发角色）
  先后开跑、同时在后台蒸 —— 主页两条进度条并存；A 的第二个角色挂起时 B 照样
  落卡、先跑完；两边的卡各进各的包零串扰；放行后 A 补完。运行状态按包拆分
  （RUNS）的真浏览器回归。注意假 LLM 契约：返回 {content}、蒸馏请求是纯 JSON
  的 user 消息、应答用 md 字段行（与 distill-resume 的假实现一致）。

## 第六批：中止与删除（2026-11-28 真机实报两连）

- `bash e2e/run-abort.sh`（distill-abort.mjs，6 项）：一名角色的请求故意挂起
  （只认 opts.signal），点「中止」+确认后 run 必须数秒内真停（实测 402ms）、
  已落卡保留、主页出续蒸横幅。旧实现只立 aborted 旗，在飞请求要等
  120s 超时×3 重试耗完才停，真机表现为「点了中止像没点」。
- `bash e2e/run-delete.sh`（distill-delete.mjs，5 项）：空包与带卡+会话的
  真包各删一个，其余包必须立刻还在（数据层+界面层双验）。真机「删一个、
  列表全空、切换才回来」在 Chromium 两期复现不出，差异只剩手机文件层；
  已在 listPackages 加 localStorage 交叉校验兜底（tests/test_package_index.js）。

配角调度默认开：`bash e2e/run-npccast.sh [www目录]`（已并入 `e2e/run.sh`）。
真实群聊发送链路验证：老配置没有 npcCast 键时启动即开；剧情线导演点名 cast 配角后，
主演 prompt 注入蒸馏群像 brief/voice/traits/redline/lines，正文以【NPC 名字】真实出场，
消息记 npcSpeaker 且界面渲染出该台词。迁移侧由 `migration.mjs` 覆盖存量 false
一次性翻开、以及设置页关掉后重载仍保持关。

书架改名回归：`bash e2e/run-shelfrename.sh [www目录]`。
真实 Chromium 手机触摸覆盖新首页书架、曾打开内置书的旧书架：按钮命中、弹窗预填、
空名拒绝、取消、保存后仍显示书架新名、id 不变、刷新持久化与恢复原名。
旧书架夹具通过真实点按打开书籍，再用阅读器等返回路径的 `showRuns()` 回到书架。

真机聊天两连回归：`bash e2e/run-chatbugs.sh [www目录]`（已并入 `e2e/run.sh`）。
直接以 `file://` 打开 `www/index.html`（真机 WebView 的现场：fetch 不支持 file: 协议），
覆盖 ① 时序检索日历经 `<script>` 懒加载、往事块真的进 prompt、失败时静默降级不弹提示/不重试；
② 聊天背景立绘与角色页立绘按原画显示（无 inv/light 反相或做旧滤镜）。

小助手统一工具注册表冒烟：`bash e2e/run-assttools.sh`（2026-12-15 feat/assistant-cli-all）。
真实 Chromium 打开小助手后核对 RP_TOOLREG 已加载、116 个工具都有 schema/权限/确认策略、
危险名单 11 条；脚本化模型提出 `clear_chat_history`（危险）→ 红框改动单 → 第一次点只变成
「再次确认执行」且聊天记录未动 → 第二次点才清空；普通写工具 `set_theme` 仍一次确认即执行；
模型用 `tools_list` 按域列目录。工具清单见 `docs/assistant-tools.md`。
