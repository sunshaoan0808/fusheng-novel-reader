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
