# 生图链路审计（2026-12-17）

对象：浮生阅读器场景配图（RP_SCENEIMG / 场景自动配图）+ dev 生图代理环境。
实测样本：导入酒馆卡「十二年的冬夏」（chara_card_v3，`fields` 为空，`greeting`=【主页】，备用开场 5 条），dev 页 + `deepseek-v4.1-flash` + `gpt-image-2`，成功生成 768×768 JPEG（85–123KB），挂到场景卡并显示。

## 一、当前链路

```
浏览器 /__dev/img/v1/* (fusheng-dev :8788)
  → tools/dev-img-proxy.js (共享 dev token + 60/min/IP 限流, 不转发真实 key)
  → 本机 127.0.0.1:13000 (chatgpt2api-tunnel.service, systemd enabled, Restart=always)
  → main 127.0.0.1:3000 → 容器 chatgpt2api-yukk
      ghcr.io/yukkcat/chatgpt2api:v3.2.11
  → gpt-image-2
```

- chatgpt2api key 在本机 `/home/ubuntu/.hermes/secrets/chatgpt2api.key`（600），浏览器只拿共享 dev token。
- 公网 dev 页不注入 token（非本机/10.7 来源 `key=""`）；本机/内网直连才注入。
- `grokcli-2api` 容器在 main 上，但没有接入这条生图链路。
- 容器：running，RestartCount=0，Memory 221MiB/512MiB（43%），无 Docker healthcheck；24h 日志未见 error。
- 隧道：`chatgpt2api-tunnel.service` 本机 systemd 管理，`ExitOnForwardFailure=yes`、心跳 30s。

## 二、环境侧问题（按优先级）

1. **无超时/重试/排队/降级**
   - `tools/dev-img-proxy.js` 只有 `up.on('error')`；上游卡死或隧道半断时请求会挂住。
   - 没有备用 provider；`grokcli-2api` 未接线。自动配图和手动配图共用同一单点。
2. **容器无 healthcheck，512MB 限制偏紧**
   - 当前单图 221MB，并发/多图可能触碰上限；容器挂了只能等 `unless-stopped` 重启。
3. **自动配图没有总预算/熔断**
   - `sceneAuto` 默认开，`scene` 模式每幕都配。
   - 只限制每聊**保留** 30 张（超出删旧图），不限制**生成**次数。
   - 只有 IP 60/min 限流，没有账号池总预算/每日上限/连续失败熔断。
4. **base64 图片直塞 localStorage**
   - 单张 85–123KB，30 张约 3MB；叠加导入卡库（样本约 145KB）与聊天历史容易撞 5MB 配额。
   - 保存失败可能表现为图片消失或消息未落盘。
5. **限流取 `X-Forwarded-For` 第一段**
   - 若入口 openresty 是追加而非覆盖 XFF，客户端可伪造来源绕过 60/min。公网 dev 页不吐 token 降低暴露，但逻辑本身脆弱。
6. **可观测性弱**
   - 自动配图失败静默；dev 代理无请求日志/耗时统计，难以区分 429、超时、图片解码失败。

## 三、方案/产品侧不合理处（重点）

### 1. 生图画面取自 `msg.content` 原始前 60 字，会被协议/metadata 污染
- `www/rp/sceneimg.js` `buildPrompt()`：`else if(opts.excerpt) parts.push("画面：" + String(opts.excerpt).replace(/\s+/g," ").slice(0,60));`
- `www/js/app_rundata.js` 传的是未清洗的 `msg.content`。
- 酒馆卡/预设回复开头常是 `:::newspaper 2024年3月21日|星期四|15:12 / 林若澄 # ...`、`<content>`、`【OOC 存档...】`、`<摘要>`；取前 60 字等于把状态栏/标签送进生图 prompt，真正的剧情动作基本没进。
- 应先用同一套显示清洗逻辑（剥 `:::newspaper`、`<content>`、`<摘要>`、`<small>`、OOC 前缀、HTML）再取有效画面；最好给生图单独抽 120–200 字动作/场景摘录。

### 2. 导入卡没有外貌锚点，人物一致性无保证
- `characterAnchor(fields)` 只读结构化字段：`appearance_feature` / `visual_identity` / `physical_marks` / `voice_dressing` / `gender` / `age_stage`。
- 传统 SillyTavern 卡的 `fields` 常为空，外貌在 `description` / `worldbook` / 开场白里；样本卡就是 `fields` 全空。`__sceneAppearance()` 拿不到 anchor 时只回退同几个 `fields` 字段 → 最终 `present` 只有裸名字。
- 结果：人物性别/发型/发色/衣着全交给模型自由发挥，跨幕不可能稳定。

### 3. 导入卡没有 `<scene>` 协议，场景字段退化
- 场景卡需要 `place/period/weather/diary/present`。酒馆卡只输出正文 + 状态栏，不输出 `<scene>`。
- `__sceneFallbackFor()` 对导入卡只能退化成 `{place:"开场", present:["十二年的冬夏"]}`；`period/weather/diary` 全空。样本卡的 `:::newspaper` 状态栏里其实有地点/天气/时间，但没有被解析进 scene。
- 结果：除了“机场到达口”这类文本线索，画面细节几乎全靠 60 字摘录；打分采样时场景与正文容易脱节。

### 4. 人物跨幕一致性只靠 seed，没有参考图/风格锚
- `seedKey` 只是 `runId + 排序后的在场名字` 的哈希；同一组人名固定 seed，但 prompt 每幕变化，衣装/脸无法锁定。
- 没有 image-to-image / character reference / 立绘参考；也没有让用户选画风（写实/动画/水彩）或指定「以角色卡头像为参考」。
- 当前统一追加「细腻叙事插画，电影感构图，柔和光影，画面中不要出现文字」，与卡片自带的二次元头像风格未必一致。

### 5. 自动配图默认开 + 默认通道是 pollinations，隐私与成本都不对
- `sceneAutoCfg()` 默认 `on:true, mode:"scene"`；`channelOf()` 未配置时默认 `pollinations`（免费第三方 URL）。
- 新装/未配生图的用户，每一幕剧情摘要都会被发到第三方；没有“先询问/仅手动”的默认安全档。
- 走 API 时自动配图也没有每聊/每日预算；失败重试 3 次（1500ms、3000ms 退避）全静默。
- 30 张上限只是删旧图，不阻止继续生成，属于“用存储限制冒充成本限制”。

### 6. 失败体验/可观测性
- `autoSceneImgsAfterSend` 先写 `scene.autoTried=1` 再异步生图；失败后不会为这条消息再试（仅内部 3 次重试），用户只看到没有图。
- 失败静默无 toast、无诊断日志；手动「配图/重画」按钮存在，但普通用户很难知道是没触发还是生图失败。
- OOC 存档原文曾和替换消息同时触发自动配图（一轮 2 张）；已先跳过 `【OOC` 存档，但根因是“所有 assistant 消息共用 scene”缺少来源判定。

### 7. 图片落盘方式
- `shrinkImgForStore` 把图片压成 768px JPEG data URL 后写进 `m.scene.img`，随聊天 history 一起存 localStorage。
- 30 张 × ~100KB ≈ 3MB，叠加卡片库/聊天/世界模拟数据会撞 5MB 配额；图是内容资产，不应和文本状态抢同一配额。
- 建议：图片落 IndexedDB 或本地文件层，history 只存 `imgId`；缩略图可留 data URL，但要有配额回退。

## 四、修复顺序建议

P0（直接影响画面正确性/成本）
1. 生图摘录先清洗协议标签（reuse display sanitize），剥离状态栏/摘要/选项/OOC，再从正文取场景动作。
2. 导入卡外貌锚点：从 `description` / `worldbook` / 首条开场抽取外貌段落，或让 `characterAnchor` 接受卡片全文；至少把 `present` 的角色外貌填进 prompt。
3. 自动配图加预算：每聊生成上限、每日上限、连续失败熔断；默认档建议「关键场景/每 N 轮」，纯手动更保守。

P1（稳定性/隐私）
4. dev-img-proxy 加 120s 超时 + 1 次重试 + 请求耗时/状态日志；需要时接 grok2api 备用。（2026-12-31 已落地超时/重试/日志脱敏；grok2api 备用未接）
5. chatgpt2api 容器加 healthcheck，512MB 做一次并发压测。（healthcheck 已加；512MB 并发压测仍待做）
6. 图片移出 localStorage；`X-Forwarded-For` 限流改为只信任入口覆盖的头或 socket IP。（图片已由 `RP_BLOBSTORE/RP_IMGSTORE` 迁 ref；XFF 信任边界 2026-12-31 已收紧）

P2（观感）
7. 画风选项 + 角色参考图/头像锁一致性；scene 字段从 `:::newspaper` 状态栏解析（地点/时间/天气）作为兜底。

## 五、当前结论

- 环境「能出图、能挂卡、密钥安全、隧道有 systemd 托管」，适合个人开发和低并发测试。
- 方案层最大问题不是模型，而是 **prompt 的输入源脏（原始协议头前 60 字）+ 导入卡无外貌/场景锚点**，导致「生成了图」但未必是「正确场景和正确人物」。
- 其次是 **默认自动 + 默认 pollinations/共享上游且无预算**，隐私和账号成本都缺少闸门；存储层把图片塞 localStorage 是长期隐患。
