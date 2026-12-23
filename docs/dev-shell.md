# dev 壳 + 热加载（改 `www` 不用重打 APK）

## 为什么

`www`（180 个 script）是打进 APK 的 assets 的，以前改一行 JS 也要走 CI 重新打包、下载 artifact、重装 —— 一轮几分钟起步。
现在给 debug 包加了一个「dev 壳」分支：启动时若 `files/dev-url.txt` 里有一行 http(s) 地址，就从 dev server 加载 `www`，
改完文件保存后页面自动刷新（SSE），秒级出效果。

## 组成

| 件 | 说明 |
|---|---|
| `android/src/.../MainActivity.java` | 仅 `FLAG_DEBUGGABLE` 构建：读 `getExternalFilesDir()/dev-url.txt`，非空则 `loadUrl(devBase)`；`handleNavigation` / 桥白名单 `pageAllowed()` 放行同源 dev 页 |
| `android/build.sh` | `DEBUG=1` 时给构建目录的 manifest 副本补 `usesCleartextTraffic="true"`（允许 http://127.0.0.1 这类 dev 地址；https 域名不受影响） |
| `tools/dev-server.js` | 零依赖 node 静态服务：no-store、HTML 注入 `/__dev/reload.js`、`fs.watch` → SSE 推 reload；`/__dev/health` 探活 |

## 一次性步骤

1. **打 debug 包**（只需一次）
   - GitHub Actions → `Android APK` → Run workflow → 勾 `debug`；产物 `novel-reader-v*-debug.apk`
   - 或本地：`DEBUG=1 VCODE=2000 VNAME=1.41-dev bash android/build.sh`
2. **装到手机**（debug 包会开放 WebView 远程调试，别当正式包用）
3. **起 dev server**（本机或服务器）：
   ```bash
   node tools/dev-server.js --port 8788          # 默认 root=../www，监听 0.0.0.0
   ```
   生产/公网示例：`https://fusheng.claw.ssan.me`（HK 反代 → 10.7.0.6:8788）
4. **让壳指向 dev 地址**（二选一，改完重启 App 生效；**什么都不写时默认就是 `https://fusheng.claw.ssan.me/`**）：
   ```bash
   # 默认（无需 adb）：直接打开 debug 包 → 从 https://fusheng.claw.ssan.me/ 加载
   # 改成别的地址 / 局域网：
   adb shell "mkdir -p /sdcard/Android/data/com.ling.novelreader.dev/files && echo https://fusheng.claw.ssan.me > /sdcard/Android/data/com.ling.novelreader.dev/files/dev-url.txt"
   # 或者 adb 端口反向，无需任何外网
   adb reverse tcp:8788 tcp:8788
   adb shell "echo http://127.0.0.1:8788/ > /sdcard/Android/data/com.ling.novelreader.dev/files/dev-url.txt"
   # 回退到 APK 内置资产页：写 off（assets / local 同义）
   adb shell "echo off > /sdcard/Android/data/com.ling.novelreader.dev/files/dev-url.txt"
   ```
5. 打开 App：右下角出现 `DEV · live` 小标 → 以后改 `www/**` 保存，页面自动刷新。

没有 `dev-url.txt` 时 debug 包默认走公网 dev server；不想让它连远端就往文件里写 `off`。

## 真机排障

```bash
adb logcat -s novelreader:V         # DEV shell: load from … / 原生报错
# PC Chrome 打开 chrome://inspect → 选中 WebView → Console / Sources 断点
```
`tools/dev-server.js` 也可在 PC 上跑（`--root <repo>/www`），由 `adb reverse` 让手机访问 `http://127.0.0.1:8788/`。

## 独立包名（与主线共存）

- debug 壳的 applicationId 是 `com.ling.novelreader.dev`（label `浮生·dev`，provider authority 也带 `.dev`），**和主线包 `com.ling.novelreader` 可以同时装**，不冲突、不用卸载主线。
- 因此 dev 壳的 `dev-url.txt` 路径是 `/sdcard/Android/data/com.ling.novelreader.dev/files/dev-url.txt`（没写文件时默认 `https://fusheng.claw.ssan.me/`）。
- 两个包的数据是独立的（dev 壳自己的 localStorage/IndexedDB）；装好 dev 壳后首次要从旧 app 导一次备份 zip。


## 首屏加载（重要）

- `www/index.html` 有 175 个 classic `<script src>`；手机 → HK 单次 RTT ~200ms，逐个串行拉要 30s+，表现就是「页面只剩导航、啥也动不了」。
- `tools/dev-server.js` 会把**连续**的 script 合并成一个 `/__dev/bundle?f=…` 请求（175 → 3 个请求），并对 js/css/html 做 gzip；nginx 侧开了 upstream keepalive。
- 实测首屏 ~4s（本机 → 公网）。如果卡住：页面顶部会出现红色错误条（`window.onerror` / 未处理 Promise 拒绝），同时 POST 到 `/__dev/log`，`curl https://fusheng.claw.ssan.me/__dev/logs` 可直接看。

## versionCode

- debug 壳的 versionCode = `900000 + run_number`，永远高于主线 release 包（`1000 + run_number`），所以能**直接覆盖安装**在主线包上面（`INSTALL_FAILED_VERSION_DOWNGRADE` 不会再出现）。
- 想从 debug 壳切回主线 release 包时，因为 release 的 versionCode 更低，需要先卸载 debug 壳（或等主线包 versionCode 涨过 900000 + run_number —— 不会发生）。

## 安全边界

- 只有 `android:debuggable=1` 的构建才会读 `dev-url.txt`；release 包 `devBase` 恒为 `null`，行为与改动前完全一致（桥白名单仍只认 `file:///android_asset/`）。
- debug 包本身就会开 `WebView.setWebContentsDebuggingEnabled(true)`，且允许明文 http；只用于验收/排障。
- 桥对 dev 源放行只认 `sameOrigin(当前URL, dev-url)`，其它 http(s) 链接仍交给系统浏览器。

## 数据

- dev 页面的 origin 是 `https://fusheng.claw.ssan.me`，和内置资产 `file:///android_asset/` 的 localStorage/IndexedDB 是两份。
- 第一次把旧数据带过来：旧 App 里 设置 → 备份与恢复 → 立即备份（勾「包含 API Key」等）导出 zip → 在 dev 页面上 从文件恢复 导入；之后 dev 源数据自己持久化在 WebView 里，刷新不丢。
- 要跨设备搬运数据仍用 备份 zip（导出/恢复）；dev server 本身不做数据同步。
