# novel-reader · 浮生

单机 WebView 的小说人物 RP App：剧情线、同修线与日常线共享关系记忆核，自研 RP 引擎，App 内直接开聊，无后端、用户自配 LLM Key。

- 包名 `com.ling.novelreader`，Android 原生壳 + WebView（`www/` 纯 HTML/JS/CSS，零依赖）
- 人物卡由 novel-distill 管线从原著蒸馏而来，随 App 内置 **6 本书、50 张人物卡**，均带剧情与世界卡；逐本清单见「数据来源」（以 `www/data/index.json` 为准）。
- **唯一首页**：现在 / 世界 / 书架三分区；书架复用原有书封与导入入口，不再提供新旧首页切换。旧 `nd_home_v11` 配置不影响路由。

## 功能

- **单聊 / 群聊**：群聊 v2 对标 SillyTavern Natural Order——点名优先、每位成员独立发言欲（0–100 可调）、一轮最多 3 人依次发言、自然/轮流两种排序策略
- **记忆系统**：记忆事件簿（Talkie Memory Album 式）、记忆 Pin、上下文用量条、单条消息 👍/👎
- **世界书**：触发词匹配（单条上限 8 条注入）、触发可视化、ST 格式导入
- **人设**：Persona 全局/单会话覆盖、叙事视角与人称切换
- **剧情线**：角色原著剧情大纲（读者可编辑）、导演分幕、剧情选项卡
- **同修线**：课程 / 课次、共读原著、判分与复习队列；经典导师卡按需加载
- **日常线**：离线来信、签到、日记等剧情回响，复用关系记忆
- **剧本包**：`.fusheng.zip` 导入 / 导出，manifest 与 SHA-256 校验、剧透分级
- **平行存档**：快照聊天 + 记忆 + 剧情线
- **写卡助手**：五步向导生成原创角色卡；角色卡 PNG 导出（Tavern chara_card_v2 兼容）
- **穿越模式（P0–P3）**：魂穿（扮演原著角色进入剧情锚点）、肉身穿越（AI 十项完整身份捏造、逐项重随、现代人直穿携带手机/打火机/纸巾、出戏值）、酒馆角色卡导入（PNG tEXt/iTXt + JSON，AI 补完卡片世界）、异世界穿越（P2：书↔卡异世界框架，林黛玉→水浒式；水浒人物卡、剧情与世界卡已内置）、组团穿越（P3：2–4 人组队，复用群聊 v2 发言欲 0–100 可调 + Natural Order）；世界状态栏 + `<ws>` 状态自动合并、OOC 提醒
- **RP 设置**：温度 / Top P / 最大 token / 上下文、ST 预设导入、正则表达式、打字机效果（默认开，可打断）、聊天壁纸（主题壁纸或自定义）、16 套主题、5 套字体组（默认 / 文楷 / 宋体 / 毛笔 / 得意）、记忆小说风格（白话直叙/古风雅致/戏剧化）、大体积角色卡与聊天历史自动迁 IndexedDB（失败回退 localStorage）

## 试玩（不用打包）

`www/` 是纯静态页面，直接用浏览器打开即可体验全部聊天逻辑（聊天需要自备 OpenAI 兼容接口的 Key，在 App 内设置页填写，只存本地）：

```bash
cd www && python3 -m http.server 8000
# 浏览器打开 http://localhost:8000
```

同修（study）引擎按域拆分在 `www/rp/study.js`（导出门面）与 `www/rp/study_*.js`（课程/课次/判分/复习/结算等子模块），加载顺序与模块职责见 `docs/study-contracts.md` §17。

Node 回归测试（`tests/test_*.js`，零依赖，CI 打包前也会先跑）：

```bash
npm test                       # node tools/run_tests.js（全量，合并前使用）
node tests/test_world_v11.js    # 小改只跑对应回归；此处为首页示例
npm run lint                   # 可选：需先 npm i 装 dev 依赖 eslint
npm run typecheck              # tsc --noEmit 基线棘轮（需 npm i 装 typescript）：不许新增类型错误；
                               # 修掉后 `npm run typecheck -- --update` 收紧基线。`npm run typecheck:list [文件名]` 看全部
```

## 打包 APK

`android/build.sh` 是极简原生壳打包脚本（javac + d8 + aapt2 + apksigner，不依赖 Gradle）：

```bash
cd android
# 需先准备 Android SDK（build-tools 34、platform-34）并导出 ANDROID_HOME
VCODE=1001 VNAME=1.41.1 bash build.sh
```

**版本号方案**（与 CI 一致）：`versionCode = 1000 + 构建序号`，`versionName = 1.41.<构建序号>`。
CI 里构建序号就是 `github.run_number`，所以 versionCode 只增不减，新包总能覆盖安装旧包。
本地手动打包请沿用同一方案，并取一个大于已发布包的序号；基数只能往大改，不能往小改。

签名**不再使用脚本内置的 debug keystore**（旧版本把口令 `android` 硬编码在脚本里，任何人都能伪造同名包）。
正式包需要自己准备 keystore 并用环境变量传入：

```bash
export RELEASE_KEYSTORE=/abs/path/release.jks
export RELEASE_KEY_ALIAS=novelreader
export RELEASE_STOREPASS='...'
export RELEASE_KEYPASS='...'
VCODE=1001 VNAME=1.41.1 bash build.sh  # 缺任一变量时脚本会拒绝出包
```

打包流程会先 zipalign 再 apksigner，并写入 `VCODE/VNAME` 对应的 versionCode/versionName。

### 可调试包（只用于验收/排障）

```bash
DEBUG=1 VCODE=1999 VNAME=accept bash build.sh   # 产出 novel-reader-v1999-debug.apk
```

`DEBUG=1` 只做两件事：给清单加 `android:debuggable="true"`，并允许打开 WebView 远程调试。
**正式包不要带这个开关**——代码里用 `FLAG_DEBUGGABLE` 做了守卫，release 包不会开出
`webview_devtools` 套接字，第三方应用无法通过 `adb forward` 接管页面执行 JS。

拿到可调试包后可以在模拟器/真机上跑端到端验收（通过 CDP 在真实 WebView 里执行断言）：

```bash
node tools/device_acceptance.js --adb "<adb 路径>" --serial 127.0.0.1:62001
```

它覆盖：资源加载、`jq()` 逃逸、ReDoS、渲染吞吐、原生文件桥、通知、清库、转屏重建、
远程文档/iframe 拦截。没有设备时退出码为 2，不影响 CI。


**当前仅限个人自用；未完成内容与图片授权核验前，不公开分发成品 APK 或含内置资产的仓库。** 将来满足分发门禁后，成品 APK 使用 Releases 等外部分发渠道，不提交进源码仓库。

## 安全说明

- **API Key**：只存本机。v41 起，APK 内（原生壳带 `ndSecret*` 桥、Android Keystore 自检通过）会把 `nd_api_cfg_v1` / `nd_distill_llm` / `nd_api_profiles` 里的 Key 剥离出来，用 Keystore 生成的 AES-256-GCM 密钥加密存进私有 SharedPreferences，localStorage 只留空串和标记（`www/rp/securekey.js`，已有明文 Key 首次启动自动迁移；任何一步失败都回退明文 localStorage，不丢 Key）。浏览器预览与旧版壳仍是 localStorage。设置页不再把 Key 回显到页面 DOM（输入框留空表示沿用已保存的 Key）；导出/分享不包含 Key。请优先使用 `https://` 接口，填 `http://` 时保存前会二次确认并提示明文传输风险。正式包（非可调试构建）的 Android 清单不开明文、原生请求通道只放行 `https://` 并拒绝环回/私网地址；仅 `DEBUG=1` 可调试包允许 http 与局域网联调。
- **导入角色卡视为不可信输入**：字段有长度上限，世界书触发键里的正则做灾难性回溯（ReDoS）静态拦截并对匹配文本截断；`<small>`/世界书等所有渲染路径走统一转义。
- **清除数据**走 `RP_STORE.wipeAll()`，同时清 localStorage / IndexedDB / App 私有目录文件，不会留下可恢复的副本。

## 数据来源

`www/data/` 内置 **6 本书、50 张人物卡**，由 novel-distill 管线蒸馏生成；书目与人物数以 `www/data/index.json` 为准，人物卡位于 `rp_cards_<run_id>.json`，分包按需加载。

| run_id | 书目 | 人物卡数 | 内容 |
|---|---|---:|---|
| `honglou_full` | 《红楼梦》 | 10 | 剧情大纲、事件 DAG、世界卡 |
| `shuihu_full` | 《水浒传》 | 10 | 剧情大纲、事件 DAG、世界卡 |
| `qinganlu` | 《清安录》 | 6 | 剧情大纲、事件 DAG、世界卡 |
| `jiumeng` | 《旧梦怪诞》 | 9 | 剧情大纲、事件 DAG、世界卡 |
| `mingri_chongzhi` | 《妈，既然世界明天重置……》 | 11 | 剧情大纲、事件 DAG、世界卡 |
| `suzui_after` | 《宿醉》 | 4 | 剧情大纲、事件 DAG、世界卡 |

《红楼梦》《水浒传》原著已进入公有领域；其具体版本及衍生素材仍需核验。《清安录》《旧梦怪诞》《妈，既然世界明天重置……》《宿醉》为非公版内容，来源与授权尚待维护者登记，当前只保留个人自用。

**任何对外分发 / 公开仓库前的硬门**：移出四部非公版内置作品（改为用户自行导入 `.fusheng.zip`，不随包公开）；只保留核验后的公版内容，并完成下述图片授权清单。此门禁不代表当前资产已获分发授权。

**图片素材（待确认）**：`www/bg/`（背景/封面/占位图）、`www/data/covers/`（书封）、`www/data/charimg/`（角色立绘与头像）的来源与授权尚未在仓库内登记。
公开分发前请逐一确认每张图的出处与许可（自绘 / AI 生成及其服务条款 / 第三方授权），并在此处补全；无法确认的素材应替换。

## License

源码许可见 [LICENSE](LICENSE)；该许可不自动授予内置书目、图片或第三方字体的分发权。字体许可另见 `www/fonts/LICENSES.md`。
