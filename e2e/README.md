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
