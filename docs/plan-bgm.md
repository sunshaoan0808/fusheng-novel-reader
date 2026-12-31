# 背景音乐（BGM）落地计划

## 结论

不做「本地导入为主」——浮生没有曲库，用户手机上也没有现成音乐库。
采用：**自建在线音乐网关（HK 服务器）+ App 内播放器**。
不照搬 Rainday 面板（3.7MB ST DOM 绑定、Termux 服务端、音乐中心 UI），只参考其网关接口思路；不执行远程脚本、不把音乐文件打进 APK。

## 架构

```
浮生 App (WebView)
  │  HTTPS  /__music/...
  ▼
HK VPS 10.7.0.3  openresty → music-gateway (Docker/Node 22, 127.0.0.1:8795)
  │  upstream: @neteasecloudmusicapienhanced/api (MIT, 4.41.1)
  ▼
网易云公开接口（搜索/公开歌单/推荐/播放地址/歌词；可选扫码登录个人歌单）
```

### 服务端：music-gateway

- 位置：HK `10.7.0.3`；目录 `/opt/music-gateway`；Docker 容器，Node 22，监听 `127.0.0.1:8795`
- 依赖：`@neteasecloudmusicapienhanced/api@4.41.1`（MIT），锁定版本；不额外拉远程脚本
- 白名单接口（统一前缀 `/__music`，由 openresty 反代）：
  - `GET /health` → `{ok:true,ready:true,version}`
  - `GET /search?q=&type=song|playlist&offset=0&limit=30`
  - `GET /discover`
  - `GET /resolve-playlist?input=<歌单链接/ID/分享文本>`
  - `GET /playlist?id=&offset=0&limit=200`
  - `GET /song?id=` → `{playable,url,br,reason?}`；仅普通账号权限，试听不冒充完整版
  - `GET /lyrics?id=`
  - `GET /account`
  - `POST /login/qr`、`POST /login/check`、`POST /logout`
- 认证与权限：
  - App 请求带 `X-FS-Music-Token`；token 存服务器 600 文件，不写日志、不进仓库
  - 网易云 Cookie 只存网关本地 `.session/session.json`（目录 700/文件 600）；**绝不返回给 App、不进聊天/角色卡/导出包**
  - 仅允许网易云明确域名短链跳转；歌曲流地址只接受 http/https；不做任意代理
- 默认游客可用：搜索、公开歌单解析/读取、公开推荐/今日精选
- 可选扫码登录后：本人创建/收藏歌单、账号每日推荐
- 限流：单 IP 每分钟请求上限 + 搜索/歌单分页上限；错误统一 `{ok:false,error:{code,message}}`，不透传上游 Cookie/堆栈
- 缓存：歌单/歌曲元数据短 TTL 内存缓存；播放地址不长期缓存（会过期，过期重新请求）
- 部署验收：`curl /__music/health`、search、公开歌单、song、lyrics；扫码登录/账号隔离/登出待真机验证

### App：RP_BGM + 背景音乐面板

模块拆分：

- `www/rp/bgm.js`：纯状态/队列函数 + 网络请求 + 播放器控制（纯函数部分可单测，DOM/Audio 由注入或守卫）
  - 数据：`nd_rp_bgm_v1`（全局/按聊）：
    `{queue:[{id,title,artist,album,cover,duration,url?}],index,mode:"list|one|shuffle",volume,order,updatedAt}`
  - 队列：`addToQueue/removeFromQueue/clearQueue/nextIndex/prevIndex`；顺序/单曲/随机；空队列安全
  - 接口：`search(q,type)`、`discover()`、`resolvePlaylist(input)`、`playlist(id)`、`song(id)`、`lyrics(id)`、`qrLogin/checkLogin/logout`
  - 播放：单个 `<audio>`；`playTrack(index)`、`pause/resume/toggle`、`next/prev`、`seek`、`setVolume`
  - 失败处理：`/song` `playable:false` 或音频加载失败 → 标记不可播、跳到下一首并提示（不无限重试）
  - URL 过期（音频 error code）→ 重新 `/song?id=` 一次后重试
  - 刷新/重开恢复队列、曲目、模式、音量；`play()` 被自动播放策略拒绝时只显示「点一下继续播」，不报错
  - 播放会话：封面/歌名文本全部 `esc`/textContent；不写聊天历史
- `www/js/app_bgm.js`：背景音乐面板（档案/设置入口 + 聊天页迷你条）
  - 搜索：输入歌曲/歌手或粘贴网易云歌单链接（自动 `resolvePlaylist` 再 `playlist`）
  - 发现：公开推荐/今日精选；登录后「我的歌单」
  - 歌单详情：分页曲目、播放整张、单曲加入队列
  - 播放控制：上一首/播放暂停/下一首/进度/音量/模式（顺序/单曲/随机）
  - 扫码登录：展示二维码（服务端返回图片/内容），轮询 `login/check`，成功后刷新我的歌单；登出
  - 迷你条：聊天页底部/顶部一行「♪ 曲名 ⏸」，点击展开面板
  - 全部事件委托/addEventListener，无新增内联 onclick；不增加 `test_xss_guard` 基线
- `www/index.html` 脚本加载；脚本数上限同步
- 与 TTS 互斥：`app_tts.js` 开始朗读前暂停 BGM（若正在播），TTS 结束/停止后恢复 BGM（仅当之前是 BGM 在播）；可在 BGM 面板关闭联动

### 兜底曲库（P1）

- 服务器 `/opt/music-gateway/public-tracks/` 放 10–20 首 CC0/公有领域环境音乐（按古风/雨夜/温馨/悬疑分类），提供静态 `GET /__music/fallback` 曲目表
- 网关不可用/无网时 App 显示兜底 playlist（仍需网络加载音频；完全离线不做）
- 不把音乐打进 APK

## 分期与验收

### P0：服务端网关

- 部署 Docker 服务 + openresty `/__music` 反代 + token 鉴权
- 实现 health/search/discover/resolve-playlist/playlist/song/lyrics
- 网关自测：Node `node --test`（上游 mock）：游客搜索/歌单/试听拦截/URL 校验/错误脱敏/会话 600/登出
- 真实网络冒烟：health、公开歌单、song 返回可播 URL

### P1：App 播放器

- `RP_BGM` 纯函数/状态 + 面板 + 迷你条 + 队列/模式/音量/恢复
- 先做游客可用路径（搜索/公开歌单/播放）；QR 登录 UI 同批留接口，可后补
- 测试：`tests/test_bgm_state.js`（≥30 断言：队列/模式/随机可注入/去重/空队列/恢复/损坏存储/不可播跳过/URL 过期重取）、`tests/test_bgm_wire.js`（脚本加载、CSP/无远程脚本、无内联事件、esc、TTS 联动静态断言）
- 必须跑：`npm test` 全绿

### P2：登录与兜底

- 扫码登录、我的歌单、每日推荐；会话隔离与登出
- CC0 兜底曲库；TTS 闪避；MediaSession 元数据（不承诺锁屏后台）

## 风险与边界

- 网易云接口非官方，可能限流/改版；VIP/无版权曲不保证可播；默认游客路径必须独立可用
- 账号 Cookie 只留服务器；token 不进日志/仓库；不向 App 暴露上游 Cookie
- WebView 后台/锁屏播放不稳定；需要锁屏持续播放时另评估 Android 原生前台服务（本计划不做）
- 不复制 Rainday 面板代码/UI；音乐网关独立实现，依赖仅 MIT 包
- 不执行远程 JS，不把音乐文件塞 APK，不做本地上传曲库为主路径

## 落地状态（2026-12-18）

- P0 服务端网关：已部署 HK `10.7.0.3` `/opt/music-gateway`，systemd `netease-api`(8796)/`music-gateway`(8795)，openresty `/__music/` 反代；实测 health/search/discover/resolve-playlist/playlist/song/lyrics/login-qr 通过；`/song` 改用上游 legacy `/song/url`（该主机 `/song/url/v1` 模块 404）
- P1 App：`RP_BGM` + `app_bgm.js` 面板/迷你条 + TTS 互斥已合入当前分支；`test_bgm_state` 135 pass、`test_bgm_wire` 93 pass、`npm test` 491/491；入口：档案页 / 聊天设置「🎵 背景音乐」
- 鉴权：游客读取接口公开限流；扫码登录需在面板设置填 `X-FS-Music-Token`（值只存服务器 `/opt/music-gateway/music.env` 600；不写入 App/仓库）
- 服务端源码归档：`deploy/music-gateway/`
- 已做（2026-12-31）：MediaSession 元数据/播放态/媒体键；**CC0 兜底曲库**（服务端 `/fallback` + `/tracks/*`、16 首合成 CC0 曲、App `RP_BGM.fetchFallback/fallbackForMood` 与 `app_bgm` 兜底）；服务端 QR 冒烟通过（等待扫码 801）；未做：真实手机扫码确认/歌单验证、锁屏后台播放
- P2 自适应（2026-12-18）：`RP_BGM_AUTO` 隐藏块 `<!-- <fsbgm-data>{"title","artist"}</fsbgm-data> -->`；prompt 增 `bgm_auto` 段（默认自动配乐开）；wiring 剥离并返回 bgmChoice；chat 派发 `fs:bgm-choice`；app 搜索匹配→自动入队播放；手动操作加 chat 级 manual lock 并可在面板恢复自动；自动播放被拦时迷你条显示角色选曲可点击播；未找到不切歌不打断
- 验收：`test_bgm_auto` 71 pass、`test_bgm_auto_wire` 64 pass、`npm test` 493/493；HEAD `4e37101`
- 实测修正（2026-12-18）：原曲常 VIP/无版权（`playable:false`）或搜索无原唱；`resolveSelection` 增加 `probeFn` 逐个探测 `/song` 可播性并回退 `title 钢琴/纯音乐` 同名翻奏；模型漏隐藏块时 `dispatchBgmChoice` 发 `fallback:true`，App 仅在当前无曲目时按正文氛围 `resolveMood` 搜可播曲目（不每轮换歌）；`test_bgm_auto` 84、`test_bgm_auto_wire` 66、npm 493/493
- 其他场景（2026-12-18）：小剧场生成/采用后按正文触发 `fs:bgm-choice`（无曲目才播、不抢已有/手动锁）；阅读页与原著共读按章节摘要在无曲目时自动配乐（同章去重）；迷你条改为全局固定（任意页面可见，面板打开时隐藏）；验收 `test_bgm_theater` 33、`test_bgm_reader` 41、`test_bgm_minibar` 40、npm 500/500
