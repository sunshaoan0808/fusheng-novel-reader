package com.ling.novelreader;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;

public class MainActivity extends Activity {
    private WebView web;
    /** <input type=file> 回调: WebView 自身打不开系统文件选择器, 必须由原生端实现,
     *  否则 JS 点 input.click() 会被静默吞掉(导入角色卡没反应就是这个原因)。 */
    private ValueCallback<Uri[]> filePathCallback;
    private static final int REQ_FILE_CHOOSER = 1001;
    /** P1-6: 当前页面 URL（WebViewClient.onPageStarted 维护），供 JS 桥做来源白名单校验 */
    private volatile String lastPageUrl = null;
    /** dev 壳（仅 FLAG_DEBUGGABLE 构建）：启动时读 files/dev-url.txt 的一行 http(s) 地址，
     *  从 dev server 加载 www（改完文件刷新即生效，不用每次重打 APK）。
     *  release 包 FLAG_DEBUGGABLE=0，devBase 恒为 null，行为与原来完全一致。 */
    private volatile String devBase = null;
    /** v37: Android 13+ 通知权限被拒时暂存本次通知，授权回调里补发 */
    private String pendingNotifyTitle = null;
    private String pendingNotifyText = null;
    private static final int REQ_NOTIFY_PERM = 1002;
    /** 2026-12-13 B3: 备份 SAF 导出/导入请求码 + 暂存待写字节 */
    private static final int REQ_BACKUP_EXPORT = 1003;
    private static final int REQ_BACKUP_IMPORT = 1004;
    /** SAF 导入上限：整包（zip 内含贴图等 blobs）可到 64MB；导出/落盘仍受 JsBridge.ND_BACKUP_MAX 约束 */
    private static final long ND_BACKUP_IMPORT_MAX = 64L * 1024 * 1024;
    /** SAF 导出回调前暂存的数据；onActivityResult 消费后立刻清空 */
    private volatile byte[] pendingSafExportBytes = null;
    private volatile String pendingSafExportName = null;

    /** 判空安全的 JSON 错误串，供 JS 桥与 Activity 回调共用，不静默失败 */
    private static String ndErrJson(String code, String msg) {
        try {
            org.json.JSONObject o = new org.json.JSONObject();
            o.put("error", code == null ? "io" : code);
            if (msg != null) o.put("message", msg);
            return o.toString();
        } catch (Exception e) { return "{\"error\":\"io\"}"; }
    }

    /** 向 JS 派发 window 事件: new CustomEvent(type,{detail:<jsonDetail>}) */
    private void ndDispatch(final String type, final String jsonDetail) {
        if (type == null || jsonDetail == null) return;
        final String js = "(function(){try{var d=" + jsonDetail + ";"
                + "window.dispatchEvent(new CustomEvent(" + org.json.JSONObject.quote(type)
                + ",{detail:d}));}catch(e){}})()";
        runOnUiThread(new Runnable() { public void run() {
            try { if (web != null) web.evaluateJavascript(js, null); } catch (Exception e) {}
        }});
    }

    /** 读 content:// Uri 全量字节（SAF 导入用），超过上限直接抛异常 */
    private byte[] ndReadUri(Uri uri, long maxBytes) throws Exception {
        if (uri == null) throw new IllegalArgumentException("uri 为空");
        java.io.InputStream is = getContentResolver().openInputStream(uri);
        if (is == null) throw new IllegalStateException("无法打开所选文件");
        try {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n;
            while ((n = is.read(buf)) > 0) {
                bos.write(buf, 0, n);
                if (maxBytes > 0 && bos.size() > maxBytes) throw new IllegalStateException("文件过大");
            }
            return bos.toByteArray();
        } finally { try { is.close(); } catch (Exception e) {} }
    }

    /** 从 Content-Disposition/URL/ MIME 猜一个安全文件名 */
    private static String ndGuessName(String disposition, String url, String mime) {
        String nm = null;
        if (disposition != null) {
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("filename\\*?=\"?([^\";]+)\"?").matcher(disposition);
            if (m.find()) nm = m.group(1);
        }
        if (nm == null && url != null && !url.startsWith("data:") && !url.startsWith("blob:")) {
            int q = url.indexOf('?');
            String path = q >= 0 ? url.substring(0, q) : url;
            int sl = path.lastIndexOf('/');
            if (sl >= 0 && sl + 1 < path.length()) nm = path.substring(sl + 1);
        }
        nm = nm == null ? "" : nm.replaceAll("[^A-Za-z0-9._-]", "_");
        if (nm.isEmpty() || nm.equals(".") || nm.equals("..")) {
            nm = "download_" + System.currentTimeMillis();
            if (mime != null && mime.contains("json")) nm += ".json";
            else if (mime != null && mime.contains("zip")) nm += ".zip";
        }
        if (nm.length() > 120) nm = nm.substring(nm.length() - 120);
        return nm;
    }

    /* ============ v43 (M5): 剧本包外部入口（VIEW / SEND intent） ============
     * 微信/QQ/文件管理器「用浮生打开」→ AndroidManifest 里的 intent-filter
     * （application/zip、application/octet-stream、pathPattern .*\\.fusheng.*）。
     * 原生只负责把 content:// 读进内存（限 20MB），JS 用拉取式接口分块取走：
     *   fspkPendingInfo() → JSON {name,size} / {error} / ""（无待导入包）
     *   fspkPendingChunk(seq) → base64（768KB/块，远低于 ND_SINGLE_OP_MAX=5MB）
     *   fspkPendingClear() → 释放
     * 为什么用拉取式而不是 push：冷启动时 JS 还没加载，push 会丢；热启动
     * （onNewIntent）由 __onFspkPending 通知 JS 主动来取。魔法仍以字节为准：
     * 后缀只是让系统能把这东西送到浮生门口，解析一律走 fspk_import.parsePack。 */
    private static final long FSPK_IMPORT_MAX = 20L * 1024 * 1024;
    private volatile byte[] fspkPendingBytes = null;
    private volatile String fspkPendingName = null;
    private volatile String fspkPendingError = null;

    private String fspkPendingDisplayName(Uri uri){
        String name = null;
        try{
            if(uri != null && "content".equals(uri.getScheme())){
                android.database.Cursor c = getContentResolver().query(uri,
                        new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null);
                if(c != null){
                    try{ if(c.moveToFirst()) name = c.getString(0); } finally { c.close(); }
                }
            }
        }catch(Exception e){ /* 拿不到显示名不影响导入 */ }
        if(name == null || name.isEmpty()) name = uri == null ? "pack" : String.valueOf(uri.getLastPathSegment());
        name = name.replaceAll("[^\\w.\\-]", "_");
        if(name.isEmpty()) name = "pack";
        if(name.length() > 80) name = name.substring(0, 80);
        return name;
    }
    /** 读取外部传入的剧本包到内存（不落盘、不信任后缀、超 20MB 直接拒）。 */
    private void handleIncomingIntent(Intent it){
        if(it == null) return;
        String action = it.getAction();
        boolean wanted = Intent.ACTION_VIEW.equals(action) || Intent.ACTION_SEND.equals(action);
        if(!wanted) return;
        Uri uri = Intent.ACTION_SEND.equals(action)
                ? (Uri) it.getParcelableExtra(Intent.EXTRA_STREAM) : it.getData();
        if(uri == null) return;
        String scheme = uri.getScheme();
        if(scheme == null || !("content".equals(scheme) || "file".equals(scheme))) return;
        fspkPendingError = null;
        fspkPendingName = fspkPendingDisplayName(uri);
        fspkPendingBytes = null;
        java.io.InputStream in = null;
        try{
            in = "content".equals(scheme)
                    ? getContentResolver().openInputStream(uri)
                    : new FileInputStream(new File(uri.getPath()));
            if(in == null){ fspkPendingError = "read_failed"; return; }
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n;
            long total = 0;
            while((n = in.read(buf)) > 0){
                total += n;
                if(total > FSPK_IMPORT_MAX){
                    fspkPendingBytes = null;
                    fspkPendingError = "too_large";
                    return;
                }
                bos.write(buf, 0, n);
            }
            byte[] data = bos.toByteArray();
            if(data.length == 0){ fspkPendingError = "empty"; return; }
            fspkPendingBytes = data;
        }catch(Exception e){
            fspkPendingBytes = null;
            fspkPendingError = "read_failed";
            android.util.Log.e("novelreader", "read incoming pack failed", e);
        }finally{
            try{ if(in != null) in.close(); }catch(Exception e){ /* ignore */ }
        }
    }
    /** 页面就绪/热启动时通知 JS：有待导入包，来拉。 */
    private void notifyFspkPending(){
        if(web == null) return;
        if(fspkPendingBytes == null && fspkPendingError == null) return;
        web.evaluateJavascript(
            "(function(){try{if(window.__onFspkPending)window.__onFspkPending();}catch(e){}})()", null);
    }

    private JsBridge asrBridge;
    private static final int REQ_ASR_PERM = 7401;

    @Override
    protected void onDestroy() {
        if (asrBridge != null) asrBridge.releaseAsr();
        super.onDestroy();
    }

    /** JS 桥: 分享 PNG 角色卡。base64 解码后写 cache/shared, 经 SharedFileProvider
     *  以 content:// URI 调起系统分享面板。文件名做白名单过滤, 防路径穿越。 */
    public class JsBridge {
        /** P0-2: ndFileRead 异常哨兵（与 filestore.js 的 IO_ERR_SENTINEL 对应）。
         * 以 \u0000 开头，正常文本文件内容不可能以此开头。 */
        private static final String ND_IO_ERROR = "\u0000ND_IO_ERROR";
        /** P1-6: 桥调用来源白名单——只允许 file:///android_asset/ 下的页面调用。
         *  v37: 改为读 web.getUrl() 实时值（顶层 URL），不再依赖 onPageStarted 快照，
         *  避免 restoreState 后快照为空导致桥整体失效，也避免同页远程 iframe 绕过。 */
        private boolean pageAllowed(){
            String u = null;
            try { u = MainActivity.this.web != null ? MainActivity.this.web.getUrl() : null; } catch (Exception e) {}
            if (u == null) u = MainActivity.this.lastPageUrl;
            if (u == null) return false;
            if (u.startsWith("file:///android_asset/")) return true;
            /* dev 壳：debug 构建且 dev-url.txt 配了地址时，同源的 dev 页也允许用桥 */
            return MainActivity.this.devBase != null && sameOrigin(u, MainActivity.this.devBase);
        }
        /* P1#3: 单次桥调用大小上限（纵深防御）。sharePng/ndFileWrite 在解码/分配前
         * 先做廉价长度预检，避免恶意超大输入直接触发 OOM（2GB 配额检查在分配之后，拦不住）。 */
        private static final long ND_SINGLE_OP_MAX = 5L * 1024 * 1024;

        /* P0 路径白名单：桥接文件名参数统一校验（拒绝空字节/绝对路径/.. 穿越），
         * 并在指定应用私有目录内做 canonical path 前缀校验；null = 拒绝。
         * 现有桥只写/读以下私有目录：cacheDir/shared、filesDir/ndblob、filesDir/backups。 */
        private boolean ndPathArgOk(String name) {
            if (name == null || name.isEmpty()) return false;
            if (name.indexOf('\0') >= 0) return false;
            if (name.startsWith("/") || name.startsWith("\\")) return false;
            if (name.length() >= 2 && name.charAt(1) == ':'
                    && ((name.charAt(0) >= 'A' && name.charAt(0) <= 'Z')
                        || (name.charAt(0) >= 'a' && name.charAt(0) <= 'z'))) return false;
            String[] segs = name.replace('\\', '/').split("/");
            for (String seg : segs) {
                if (seg.equals("..")) return false;
            }
            return true;
        }
        private File ndResolveInDir(File baseDir, String name) {
            if (baseDir == null || !ndPathArgOk(name)) return null;
            if (name.indexOf('/') >= 0 || name.indexOf('\\') >= 0) return null;
            try {
                File base = baseDir.getCanonicalFile();
                File f = new File(base, name).getCanonicalFile();
                String prefix = base.getPath() + File.separator;
                if (!f.getPath().startsWith(prefix)) return null;
                return f;
            } catch (Exception e) {
                return null;
            }
        }

        /* ASR: events are JSON objects, never executable text. All recognizer operations
         * run on the UI thread. Permission request deliberately requires a second tap. */
        private android.speech.SpeechRecognizer recognizer;
        private volatile boolean recording;
        private volatile Thread recThread;
        private volatile android.media.AudioRecord recorder;
        private volatile String recWav = "";
        private volatile boolean recDiscard;
        private final Object recLock = new Object();
        private void asrEvent(String type, String text, int code, String message) {
            try {
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("type", type); o.put("text", text == null ? "" : text);
                if (message != null) { o.put("code", code); o.put("error", message); }
                ndJs("if(window.__asrEvent)window.__asrEvent(" + o.toString() + ");");
            } catch (Exception e) { android.util.Log.e("novelreader", "ASR event", e); }
        }
        private boolean audioPermission() {
            if (Build.VERSION.SDK_INT < 23 || checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED) return true;
            runOnUiThread(() -> requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, REQ_ASR_PERM));
            asrEvent("error", "", -1, "permission: 请允许麦克风权限后再次点击识别");
            return false;
        }
        @JavascriptInterface
        public String asrAvailable() {
            if (!pageAllowed()) return "{\"recognition\":false,\"onDevice\":false}";
            java.util.concurrent.FutureTask<String> task = new java.util.concurrent.FutureTask<>(() -> {
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("recognition", android.speech.SpeechRecognizer.isRecognitionAvailable(MainActivity.this));
                o.put("onDevice", Build.VERSION.SDK_INT >= 31 &&
                    android.speech.SpeechRecognizer.isOnDeviceRecognitionAvailable(MainActivity.this));
                return o.toString();
            });
            runOnUiThread(task);
            try { return task.get(3, java.util.concurrent.TimeUnit.SECONDS); }
            catch (Exception e) { return "{\"recognition\":false,\"onDevice\":false}"; }
        }
        private void destroyRecognizer() {
            if (recognizer != null) {
                android.speech.SpeechRecognizer old = recognizer; recognizer = null;
                old.cancel(); old.destroy();
            }
        }
        private String speechError(int code) {
            switch (code) {
                case 1: return "网络超时";
                case 2: return "网络错误";
                case 3: return "录音错误";
                case 4: return "识别服务错误";
                case 5: return "识别客户端错误";
                case 6: return "未听到语音";
                case 7: return "未识别到匹配语音";
                case 8: return "识别服务繁忙";
                case 9: return "permission: 麦克风权限不足";
                case 10: return "识别请求过多";
                case 11: return "识别服务断开";
                case 12: return "不支持此语言";
                case 13: return "此语言模型不可用";
                default: return "识别失败（错误码 " + code + "）";
            }
        }
        @JavascriptInterface
        public void asrStart(final String lang, final boolean preferOffline) {
            if (!pageAllowed() || !audioPermission()) return;
            runOnUiThread(() -> {
                destroyRecognizer();
                if (recThread != null) { asrEvent("error", "", -2, "录音正在进行"); return; }
                try {
                    final android.speech.SpeechRecognizer sr = preferOffline && Build.VERSION.SDK_INT >= 31 &&
                        android.speech.SpeechRecognizer.isOnDeviceRecognitionAvailable(MainActivity.this)
                        ? android.speech.SpeechRecognizer.createOnDeviceSpeechRecognizer(MainActivity.this)
                        : android.speech.SpeechRecognizer.createSpeechRecognizer(MainActivity.this);
                    recognizer = sr;
                    sr.setRecognitionListener(new android.speech.RecognitionListener() {
                        private String text(Bundle b) {
                            java.util.ArrayList<String> a = b == null ? null : b.getStringArrayList(android.speech.SpeechRecognizer.RESULTS_RECOGNITION);
                            return a == null || a.isEmpty() ? "" : a.get(0);
                        }
                        private void finish() { if (recognizer == sr) { destroyRecognizer(); asrEvent("end", "", 0, null); } }
                        public void onReadyForSpeech(Bundle b) { if (recognizer == sr) asrEvent("ready", "", 0, null); }
                        public void onBeginningOfSpeech() {}
                        public void onRmsChanged(float rms) { if (recognizer == sr) asrEvent("rms", Float.toString(rms), 0, null); }
                        public void onBufferReceived(byte[] b) {}
                        public void onEndOfSpeech() { if (recognizer == sr) asrEvent("processing", "", 0, null); }
                        public void onError(int code) { if (recognizer == sr) { asrEvent("error", "", code, speechError(code)); finish(); } }
                        public void onResults(Bundle b) { if (recognizer == sr) { asrEvent("final", text(b), 0, null); finish(); } }
                        public void onPartialResults(Bundle b) { if (recognizer == sr) asrEvent("partial", text(b), 0, null); }
                        public void onEvent(int t, Bundle b) {}
                    });
                    Intent intent = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    intent.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                    intent.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, lang == null || lang.isEmpty() ? "zh-CN" : lang);
                    intent.putExtra(android.speech.RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                    intent.putExtra(android.speech.RecognizerIntent.EXTRA_PREFER_OFFLINE, preferOffline);
                    sr.startListening(intent);
                } catch (Exception e) { destroyRecognizer(); asrEvent("error", "", -2, e.toString()); asrEvent("end", "", 0, null); }
            });
        }
        @JavascriptInterface
        public void asrStop() { if (pageAllowed()) runOnUiThread(() -> { if (recognizer != null) recognizer.stopListening(); }); }
        @JavascriptInterface
        public void asrCancel() {
            if (!pageAllowed()) return;
            runOnUiThread(() -> { destroyRecognizer(); asrEvent("end", "", 0, null); });
            recDiscard = true; recStop();
        }
        private String wav(byte[] pcm) throws Exception {
            java.nio.ByteBuffer b = java.nio.ByteBuffer.allocate(44 + pcm.length).order(java.nio.ByteOrder.LITTLE_ENDIAN);
            b.put("RIFF".getBytes("US-ASCII")).putInt(36 + pcm.length).put("WAVEfmt ".getBytes("US-ASCII"));
            b.putInt(16).putShort((short)1).putShort((short)1).putInt(16000).putInt(32000).putShort((short)2).putShort((short)16);
            b.put("data".getBytes("US-ASCII")).putInt(pcm.length).put(pcm);
            return Base64.encodeToString(b.array(), Base64.NO_WRAP);
        }
        @JavascriptInterface
        public void recStart() {
            if (!pageAllowed() || !audioPermission()) return;
            synchronized (recLock) {
                if (recThread != null) { asrEvent("error", "", -2, "录音正在进行"); return; }
                runOnUiThread(this::destroyRecognizer);
                recWav = ""; recDiscard = false; recording = true;
                recThread = new Thread(() -> {
                    android.media.AudioRecord ar = null;
                    try {
                        int size = android.media.AudioRecord.getMinBufferSize(16000, android.media.AudioFormat.CHANNEL_IN_MONO, android.media.AudioFormat.ENCODING_PCM_16BIT);
                        if (size <= 0) throw new IllegalStateException("16kHz PCM16 不可用");
                        ar = new android.media.AudioRecord(android.media.MediaRecorder.AudioSource.MIC, 16000,
                            android.media.AudioFormat.CHANNEL_IN_MONO, android.media.AudioFormat.ENCODING_PCM_16BIT, Math.max(size, 4096));
                        recorder = ar;
                        if (ar.getState() != android.media.AudioRecord.STATE_INITIALIZED) throw new IllegalStateException("录音初始化失败");
                        java.io.ByteArrayOutputStream pcm = new java.io.ByteArrayOutputStream();
                        byte[] buf = new byte[4096]; ar.startRecording();
                        asrEvent("ready", "", 0, null);
                        long deadline = android.os.SystemClock.elapsedRealtime() + 60000;
                        while (recording && android.os.SystemClock.elapsedRealtime() < deadline && pcm.size() < 1920000) {
                            int n = ar.read(buf, 0, Math.min(buf.length, 1920000 - pcm.size()));
                            if (n < 0) { if (!recording) break; throw new IllegalStateException("AudioRecord.read: " + n); }
                            if (n > 0) pcm.write(buf, 0, n);
                        }
                        if (!recDiscard) recWav = wav(pcm.toByteArray());
                    } catch (Exception e) { if (!recDiscard) asrEvent("error", "", -3, e.toString()); }
                    finally {
                        recording = false;
                        if (ar != null) { try { ar.stop(); } catch (Exception e) {} ar.release(); }
                        recorder = null;
                        synchronized (recLock) { recThread = null; }
                        if (!recDiscard && !recWav.isEmpty()) asrEvent("recorded", recWav, 0, null);
                    }
                }, "asr-pcm");
                recThread.start();
            }
        }
        @JavascriptInterface
        public String recStop() {
            if (!pageAllowed()) return "";
            recording = false;
            android.media.AudioRecord ar = recorder;
            if (ar != null) { try { ar.stop(); } catch (Exception e) {} }
            Thread t = recThread;
            if (t != null && t != Thread.currentThread()) {
                try { t.join(3000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }
            return recWav;
        }
        private void releaseAsr() {
            runOnUiThread(this::destroyRecognizer);
            recDiscard = true; recording = false;
            android.media.AudioRecord ar = recorder;
            if (ar != null) { try { ar.stop(); } catch (Exception e) {} }
        }

        /* 原生网络通道（2026-12-06，配合 rp/netfetch.js）：OpenCode Go 网关的
         * 跨域策略不许浏览器带 x-opencode-session 头，WebView fetch 永远发不出
         * Go 请求；原生 HttpURLConnection 不受跨域限制。JS 把请求参数经桥交来，
         * 这里在独立线程发出、响应分片（Base64）经 evaluateJavascript 回灌：
         * __ndFetchHead(id,status) / __ndFetchChunk(id,b64) / __ndFetchDone(id)
         * / __ndFetchError(id,msg)。中止由 JS 侧 AbortSignal 触发 ndFetchAbort。 */
        private final java.util.concurrent.ConcurrentHashMap<String, java.net.HttpURLConnection> ndFetchConns =
            new java.util.concurrent.ConcurrentHashMap<>();
        private void ndJs(final String js){
            runOnUiThread(() -> {
                try { if (web != null) web.evaluateJavascript(js, null); } catch (Exception e) {}
            });
        }
        /* P0 2026-12-20：原生请求通道出口策略。
         * - 正式包（非 debuggable）：只放行 https，且拒绝 localhost/环回/私网/链路本地/CGNAT
         *   等内网目标——既避免 API Key 走明文，也避免页面脚本借原生通道探测局域网/云元数据。
         * - 可调试包（DEBUG=1，FLAG_DEBUGGABLE）：允许 http 与内网地址，供 dev 壳/局域网联调
         *   （manifest 的 usesCleartextTraffic 也只在可调试构建由 android/build.sh 注入）。
         * - 公网 https 放行任意主机：用户可换任意 OpenAI 兼容端点，WebView fetch 会被 CORS 挡。
         * 来源仍由 pageAllowed()（仅本站资产页）限制。 */
        private boolean ndFetchDebuggable(){
            try { return (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0; }
            catch (Exception e) { return false; }
        }
        private boolean ndIpBlocked(java.net.InetAddress a){
            if (a == null) return true;
            if (a.isLoopbackAddress() || a.isAnyLocalAddress() || a.isLinkLocalAddress()
                || a.isSiteLocalAddress() || a.isMulticastAddress()) return true;
            byte[] b = a.getAddress();
            if (b == null) return true;
            if (b.length == 16 && (b[0] & 0xfe) == 0xfc) return true; /* IPv6 ULA fc00::/7 */
            if (b.length == 4){
                int b0 = b[0] & 0xff, b1 = b[1] & 0xff;
                if (b0 == 100 && b1 >= 64 && b1 <= 127) return true; /* CGNAT 100.64/10 */
            }
            return false;
        }
        /** null = 放行；否则返回给页面看的拒绝原因（纯静态判定，DNS 结果在请求线程复查）。 */
        private String ndFetchUrlError(String url){
            try {
                java.net.URL u = new java.net.URL(url);
                String scheme = u.getProtocol();
                boolean dbg = ndFetchDebuggable();
                if (!"https".equals(scheme)){
                    if ("http".equals(scheme)){
                        if (!dbg) return "正式包仅允许 https 接口，请改用 https://";
                    } else return "请求被拒绝";
                }
                String host = u.getHost();
                if (host == null || host.isEmpty()) return "请求被拒绝";
                if (u.getUserInfo() != null) return "请求被拒绝";
                if (!dbg){
                    String h = host.toLowerCase(java.util.Locale.ROOT);
                    if (h.startsWith("[") && h.endsWith("]")) h = h.substring(1, h.length() - 1);
                    if (h.equals("localhost") || h.endsWith(".localhost")) return "目标地址不允许（本机/内网地址）";
                    /* 字面量 IP 先挡；域名在请求线程解析后逐个地址复查 */
                    if (h.matches("[0-9.]+") || h.indexOf(':') >= 0){
                        try {
                            if (ndIpBlocked(java.net.InetAddress.getByName(h))) return "目标地址不允许（本机/内网地址）";
                        } catch (Exception ignore) { /* 非法字面量交给后续解析报错 */ }
                    }
                }
                return null;
            } catch (Exception e) { return "请求被拒绝"; }
        }
        private boolean ndFetchUrlAllowed(String url){ return ndFetchUrlError(url) == null; }
        private boolean ndFetchHeaderBlocked(String k){
            if(k == null) return true;
            String l = k.trim().toLowerCase(java.util.Locale.ROOT);
            return l.isEmpty() || l.equals("host") || l.equals("cookie") || l.equals("cookie2")
                || l.equals("content-length") || l.equals("transfer-encoding") || l.equals("connection")
                || l.startsWith("proxy-") || l.indexOf('\r') >= 0 || l.indexOf('\n') >= 0;
        }
        @JavascriptInterface
        public void ndFetchAbort(final String id){
            if(!pageAllowed()) return;
            if(id == null) return;
            java.net.HttpURLConnection c = ndFetchConns.remove(id);
            if (c != null) { try { c.disconnect(); } catch (Exception e) {} }
        }
        @JavascriptInterface
        public void ndFetch(final String id, final String method, final String url,
                            final String headersJson, final String body){
            if(!pageAllowed()) return;
            if(id == null || url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
            final String m = method == null || method.isEmpty() ? "GET" : method.toUpperCase(java.util.Locale.ROOT);
            final String deny = ndFetchUrlError(url);
            if(deny != null || !(m.equals("GET") || m.equals("POST"))){
                ndJs("window.__ndFetchError && window.__ndFetchError("
                    + org.json.JSONObject.quote(id) + "," + org.json.JSONObject.quote(deny != null ? deny : "请求被拒绝") + ")");
                return;
            }
            if(body != null && body.length() > 20 * 1024 * 1024){
                ndJs("window.__ndFetchError && window.__ndFetchError("
                    + org.json.JSONObject.quote(id) + "," + org.json.JSONObject.quote("请求体过大") + ")");
                return;
            }
            new Thread(() -> {
                java.net.HttpURLConnection conn = null;
                try {
                    /* 正式包：域名解析后复查每个地址，挡住解析到内网/环回的域名 */
                    if (!ndFetchDebuggable()){
                        java.net.InetAddress[] addrs = java.net.InetAddress.getAllByName(new java.net.URL(url).getHost());
                        boolean blocked = (addrs == null || addrs.length == 0);
                        if (addrs != null) for (java.net.InetAddress a : addrs) { if (ndIpBlocked(a)) { blocked = true; break; } }
                        if (blocked){
                            ndJs("window.__ndFetchError && window.__ndFetchError("
                                + org.json.JSONObject.quote(id) + ","
                                + org.json.JSONObject.quote("目标地址不允许（本机/内网地址）") + ")");
                            return;
                        }
                    }
                    conn = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                    ndFetchConns.put(id, conn);
                    conn.setConnectTimeout(30000);
                    conn.setReadTimeout(600000);
                    conn.setInstanceFollowRedirects(false);
                    conn.setRequestMethod(m);
                    conn.setRequestProperty("Accept-Encoding", "identity");
                    if (headersJson != null && !headersJson.isEmpty()){
                        org.json.JSONObject h = new org.json.JSONObject(headersJson);
                        java.util.Iterator<String> it = h.keys();
                        while (it.hasNext()){
                            String k = it.next();
                            if(ndFetchHeaderBlocked(k)) continue;
                            String v = h.optString(k, "");
                            if(v.indexOf('\r') >= 0 || v.indexOf('\n') >= 0) continue;
                            conn.setRequestProperty(k, v);
                        }
                    }
                    if (body != null && !body.isEmpty()){
                        byte[] bytes = body.getBytes("UTF-8");
                        conn.setDoOutput(true);
                        conn.setRequestProperty("Content-Length", String.valueOf(bytes.length));
                        java.io.OutputStream os = conn.getOutputStream();
                        os.write(bytes);
                        os.flush();
                        os.close();
                    }
                    int status = conn.getResponseCode();
                    ndJs("window.__ndFetchHead && window.__ndFetchHead("
                        + org.json.JSONObject.quote(id) + "," + status + ")");
                    java.io.InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                    if (in != null){
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = in.read(buf)) != -1){
                            if (n == 0) continue;
                            String b64 = Base64.encodeToString(java.util.Arrays.copyOf(buf, n), Base64.NO_WRAP);
                            ndJs("window.__ndFetchChunk && window.__ndFetchChunk("
                                + org.json.JSONObject.quote(id) + "," + org.json.JSONObject.quote(b64) + ")");
                        }
                        in.close();
                    }
                    ndJs("window.__ndFetchDone && window.__ndFetchDone("
                        + org.json.JSONObject.quote(id) + ")");
                } catch (Exception e) {
                    /* P2 F-B3: 异常原文可能带内网主机名/证书细节，只回固定错误码分类 */
                    String code = "network_error";
                    if(e instanceof java.net.SocketTimeoutException) code = "timeout";
                    else if(e instanceof java.net.UnknownHostException) code = "dns_error";
                    else if(e instanceof javax.net.ssl.SSLException) code = "tls_error";
                    else if(e instanceof java.io.IOException) code = "io_error";
                    ndJs("window.__ndFetchError && window.__ndFetchError("
                        + org.json.JSONObject.quote(id) + ","
                        + org.json.JSONObject.quote(code) + ")");
                } finally {
                    ndFetchConns.remove(id);
                    if (conn != null) { try { conn.disconnect(); } catch (Exception e) {} }
                }
            }).start();
        }
        /** 长任务（蒸馏等）期间保持屏幕常亮：锁屏/息屏会让 WebView 定时器被节流、网络断流。 */
        @JavascriptInterface
        public void setKeepScreen(final boolean on) {
            if(!pageAllowed()) return;
            runOnUiThread(() -> {
                try { if(web != null) web.setKeepScreenOn(on); } catch (Exception e) {}
            });
        }
        @JavascriptInterface
        public void sharePng(final String base64Png, final String fileName) {
            if(!pageAllowed()) return;
            /* base64 约膨胀 4/3，5MB 上限对应输入约 6.6M 字符 */
            if(base64Png == null || (long)base64Png.length() > ND_SINGLE_OP_MAX * 4 / 3) return;
            if (fileName != null && !ndPathArgOk(fileName)) {
                android.util.Log.e("novelreader", "sharePng rejected bad fileName");
                return;
            }
            try {
                byte[] data = Base64.decode(base64Png, Base64.DEFAULT);
                File dir = new File(getCacheDir(), "shared");
                dir.mkdirs();
                String safe = fileName == null ? "card.png"
                        : fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                if (safe.isEmpty()) safe = "card.png";
                if (!safe.toLowerCase().endsWith(".png")) safe += ".png";
                File f = ndResolveInDir(dir, safe);
                if (f == null) {
                    android.util.Log.e("novelreader", "sharePng rejected path outside cache/shared");
                    return;
                }
                FileOutputStream os = new FileOutputStream(f);
                os.write(data);
                os.close();
                final Uri uri = Uri.parse("content://com.ling.novelreader.shared/" + safe);
                final Intent it = new Intent(Intent.ACTION_SEND);
                it.setType("image/png");
                it.putExtra(Intent.EXTRA_STREAM, uri);
                it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> startActivity(Intent.createChooser(it, "分享角色卡")));
            } catch (Exception e) {
                android.util.Log.e("novelreader", "sharePng failed", e);
            }
        }

        /* ============ v43 (M3): 剧本包分享（分块写入 → content:// → ACTION_SEND） ============
         * 为什么分块：包上限 20MB，而单次桥调用上限 ND_SINGLE_OP_MAX = 5MB（见上）。
         * JS 侧（www/js/fspk_share.js）按 3MB 明文分块，base64 约 4MB 字符，稳在闸内。
         * 流程：fspkPackBegin(fileName,total) → fspkPackWrite(token,b64)* → fspkPackEnd(token)
         *       → fspkPackShare(fileName)（ACTION_SEND + application/zip + 读权限）。
         * 落盘：cacheDir/shared/.pack-<token>.part，End 时核对累计字节后 rename 为正式名；
         * 半截包永远进不了分享目录（rename 是原子的，失败则删 tmp）。
         * 文件名清洗（与 JS 侧同规则，纵深防御）：只允许 [A-Za-z0-9._-]；含 / \\ 或 ".." 直接拒。 */
        private static final long FSPK_MAX_BYTES = 20L * 1024 * 1024;
        private final java.util.HashMap<String, PackSink> fspkPacks = new java.util.HashMap<>();
        private final class PackSink {
            String name; File tmp; File dst; long total; long written; FileOutputStream os;
        }
        private File fspkSharedDir(){
            File d = new File(getCacheDir(), "shared");
            d.mkdirs();
            return d;
        }
        /** 剧本包文件名清洗。返回 null = 拒绝（不尝试修补路径分隔符/..，避免歧义）。 */
        private String fspkSafeName(String name){
            if (name == null || name.isEmpty()) return null;
            if (!ndPathArgOk(name)) return null;
            if (name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || name.indexOf("..") >= 0) return null;
            String s = name.replaceAll("[^A-Za-z0-9._-]", "_");
            if (s.isEmpty() || s.equals(".") || s.equals("..")) return null;
            String low = s.toLowerCase();
            if (!low.endsWith(".fusheng.zip")) {
                if (low.endsWith(".fusheng")) s = s.substring(0, s.length() - ".fusheng".length());
                else if (low.endsWith(".zip")) s = s.substring(0, s.length() - ".zip".length());
                s = s + ".fusheng.zip";
            }
            if (s.length() > 120) return null;
            return s;
        }
        @JavascriptInterface
        public String fspkPackBegin(final String fileName, final long totalBytes) {
            if (!pageAllowed()) return null;
            if (totalBytes <= 0 || totalBytes > FSPK_MAX_BYTES) return null;
            final String safe = fspkSafeName(fileName);
            if (safe == null) return null;
            synchronized (fspkPacks) {
                /* 同时只允许一个包在写：避免并发半截包堆积 */
                if (!fspkPacks.isEmpty()) return null;
                try {
                    String token = java.util.UUID.randomUUID().toString();
                    PackSink s = new PackSink();
                    s.name = safe;
                    s.total = totalBytes;
                    s.tmp = ndResolveInDir(fspkSharedDir(), ".pack-" + token + ".part");
                    s.dst = ndResolveInDir(fspkSharedDir(), safe);
                    if (s.tmp == null || s.dst == null) return null;
                    s.os = new FileOutputStream(s.tmp);
                    fspkPacks.put(token, s);
                    return token;
                } catch (Exception e) {
                    android.util.Log.e("novelreader", "fspkPackBegin failed", e);
                    return null;
                }
            }
        }
        @JavascriptInterface
        public boolean fspkPackWrite(final String token, final String chunkBase64) {
            if (!pageAllowed() || token == null || chunkBase64 == null) return false;
            /* 先做字符数预检（base64 膨胀 4/3），再做解码长度预检 */
            if ((long) chunkBase64.length() > ND_SINGLE_OP_MAX * 4 / 3) return false;
            PackSink s;
            synchronized (fspkPacks) { s = fspkPacks.get(token); }
            if (s == null) return false;
            try {
                byte[] data = Base64.decode(chunkBase64, Base64.DEFAULT);
                if ((long) data.length > ND_SINGLE_OP_MAX) return false;
                if (s.written + data.length > s.total) return false;
                s.os.write(data);
                s.written += data.length;
                return true;
            } catch (Exception e) {
                android.util.Log.e("novelreader", "fspkPackWrite failed", e);
                fspkPackAbort(token);
                return false;
            }
        }
        @JavascriptInterface
        public void fspkPackAbort(final String token) {
            if (!pageAllowed() || token == null) return;
            PackSink s;
            synchronized (fspkPacks) { s = fspkPacks.remove(token); }
            if (s == null) return;
            try { if (s.os != null) s.os.close(); } catch (Exception e) { /* ignore */ }
            try { if (s.tmp != null) s.tmp.delete(); } catch (Exception e) { /* ignore */ }
        }
        @JavascriptInterface
        public boolean fspkPackEnd(final String token) {
            if (!pageAllowed() || token == null) return false;
            PackSink s;
            synchronized (fspkPacks) { s = fspkPacks.remove(token); }
            if (s == null) return false;
            boolean ok = false;
            try {
                s.os.getFD().sync();
                s.os.close();
                if (s.written == s.total && s.tmp.length() == s.total) {
                    if (s.dst.exists()) s.dst.delete();
                    ok = s.tmp.renameTo(s.dst);
                }
            } catch (Exception e) {
                android.util.Log.e("novelreader", "fspkPackEnd failed", e);
            }
            if (!ok) { try { s.tmp.delete(); } catch (Exception e) { /* ignore */ } }
            return ok;
        }
        @JavascriptInterface
        public void fspkPackShare(final String fileName) {
            if (!pageAllowed()) return;
            final String safe = fspkSafeName(fileName);
            if (safe == null) {
                android.util.Log.w("novelreader", "fspkPackShare rejected bad fileName");
                return;
            }
            final File f = ndResolveInDir(fspkSharedDir(), safe);
            if (f == null || !f.exists() || f.length() <= 0 || f.length() > FSPK_MAX_BYTES) {
                android.util.Log.w("novelreader", "fspkPackShare rejected path/file");
                return;
            }
            final Uri uri = Uri.parse("content://com.ling.novelreader.shared/" + safe);
            runOnUiThread(() -> {
                try {
                    Intent it = new Intent(Intent.ACTION_SEND);
                    it.setType("application/zip");
                    it.putExtra(Intent.EXTRA_STREAM, uri);
                    /* ClipData 保证 chooser 里的目标也拿到读权限（小米/华为实测需要） */
                    it.setClipData(android.content.ClipData.newRawUri("fusheng-pack", uri));
                    it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(it, "分享剧本包"));
                } catch (Exception e) {
                    android.util.Log.e("novelreader", "fspkPackShare failed", e);
                }
            });
        }
        /** 旧版单次入口（M2 预留契约）：小包（≤5MB）一步写完并分享；大包必须走分块。 */
        @JavascriptInterface
        public void sharePackFile(final String fileName, final String base64Pack) {
            if (!pageAllowed()) return;
            if (base64Pack == null || (long) base64Pack.length() > ND_SINGLE_OP_MAX * 4 / 3) return;
            final String safe = fspkSafeName(fileName);
            if (safe == null) {
                android.util.Log.w("novelreader", "sharePackFile rejected bad fileName");
                return;
            }
            try {
                byte[] data = Base64.decode(base64Pack, Base64.DEFAULT);
                if (data.length <= 0 || data.length > FSPK_MAX_BYTES) return;
                File dir = fspkSharedDir();
                File tmp = ndResolveInDir(dir, ".pack-" + java.util.UUID.randomUUID().toString() + ".part");
                File dst = ndResolveInDir(dir, safe);
                if (tmp == null || dst == null) {
                    android.util.Log.w("novelreader", "sharePackFile rejected path outside cache/shared");
                    return;
                }
                FileOutputStream os = new FileOutputStream(tmp);
                os.write(data);
                os.getFD().sync();
                os.close();
                if (dst.exists()) dst.delete();
                if (!tmp.renameTo(dst)) { tmp.delete(); return; }
                fspkPackShare(safe);
            } catch (Exception e) {
                android.util.Log.e("novelreader", "sharePackFile failed", e);
            }
        }

        /* ============ v43 (M5): 外部剧本包拉取式接口 ============ */
        @JavascriptInterface
        public String fspkPendingInfo() {
            if (!pageAllowed()) return "";
            try {
                if (fspkPendingError != null) {
                    return new org.json.JSONObject().put("error", fspkPendingError).toString();
                }
                if (fspkPendingBytes == null) return "";
                return new org.json.JSONObject()
                        .put("name", fspkPendingName == null ? "pack" : fspkPendingName)
                        .put("size", fspkPendingBytes.length)
                        .toString();
            } catch (Exception e) {
                return "";
            }
        }
        @JavascriptInterface
        public String fspkPendingChunk(final int seq) {
            if (!pageAllowed() || fspkPendingBytes == null || seq < 0) return null;
            final int chunk = 768 * 1024;
            long off = (long) seq * chunk;
            if (off >= fspkPendingBytes.length) return null;
            int len = (int) Math.min(chunk, fspkPendingBytes.length - off);
            try {
                return Base64.encodeToString(
                        java.util.Arrays.copyOfRange(fspkPendingBytes, (int) off, (int) off + len),
                        Base64.NO_WRAP);
            } catch (Exception e) {
                return null;
            }
        }
        @JavascriptInterface
        public void fspkPendingClear() {
            if (!pageAllowed()) return;
            fspkPendingBytes = null;
            fspkPendingName = null;
            fspkPendingError = null;
        }

        /** JS 桥: 大文件本地存储（2GB 配额）。localStorage 只有 5MB 硬上限且改不了，
         *  IndexedDB 配额由系统按磁盘余量算、保证不了；App 私有目录只受磁盘空间限制，
         *  在此自设 2GB 上限。文件名白名单过滤，防路径穿越。所有方法同步返回，
         *  跑在 JavaBridge 线程，可直接做文件 IO。 */
        private static final long ND_BLOB_QUOTA = 2L * 1024 * 1024 * 1024;
        private File ndBlobDir(){
            File d = new File(getFilesDir(), "ndblob");
            d.mkdirs();
            return d;
        }
        private String ndSafeName(String name){
            String s = name == null ? "" : name.replaceAll("[^A-Za-z0-9_.-]", "_");
            s = s.replaceAll("\\.+", ".");
            if(s.isEmpty() || s.equals(".") || s.equals("..")) s = "unnamed";
            if(s.length() > 100) s = s.substring(0, 100);
            /* v36: 文件名后缀改用 SHA-256(64bit) 防碰撞。hashCode 只有 32bit，
             * 中文键净化后易相同（如 nd_chat_r1_林黛玉 vs nd_chat_r1_王熙凤都变下划线），
             * 2GB 量级下不能赌碰撞。老文件由 ndResolveFile 迁移。 */
            s = s + "_" + ndNameHash(name);
            return s;
        }
        /* 老版本文件名（hashCode 后缀），仅用于读取迁移 */
        private String ndSafeNameLegacy(String name){
            String s = name == null ? "" : name.replaceAll("[^A-Za-z0-9_.-]", "_");
            s = s.replaceAll("\\.+", ".");
            if(s.isEmpty() || s.equals(".") || s.equals("..")) s = "unnamed";
            if(s.length() > 100) s = s.substring(0, 100);
            s = s + "_" + Integer.toHexString(name == null ? 0 : name.hashCode());
            return s;
        }
        private String ndNameHash(String name){
            try{
                java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
                byte[] d = md.digest(name == null ? new byte[0]
                        : name.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                StringBuilder sb = new StringBuilder();
                for(int i = 0; i < 8; i++) sb.append(String.format("%02x", d[i]));
                return sb.toString();
            }catch(Exception e){
                return Integer.toHexString(name == null ? 0 : name.hashCode());
            }
        }
        /* 按新名找文件，找不到则试老名；命中老名时原地迁移为新名，之后只走新名。
         * P0: 原始参数先拒空字节/绝对路径/.. 穿越；落盘名由 ndSafeName 清洗后再做 canonical 校验。 */
        private File ndResolveFile(String name){
            if(!ndPathArgOk(name)) return null;
            File dir = ndBlobDir();
            File f = ndResolveInDir(dir, ndSafeName(name));
            if(f == null) return null;
            if(f.exists()) return f;
            File legacy = ndResolveInDir(dir, ndSafeNameLegacy(name));
            if(legacy != null && legacy.exists()){
                try{ legacy.renameTo(f); }catch(Exception e){ return legacy; }
                return f.exists() ? f : legacy;
            }
            return f;
        }
        @JavascriptInterface
        public String ndFileWrite(final String name, final String text){
            if(!pageAllowed()) return "err:forbidden";
            /* P1#3: 先做字符数预检（UTF-8 下 1 字符至多 4 字节，保守按 4 估），
             * 避免 getBytes() 直接分配超大数组；2GB 总配额检查保留在后。 */
            if(text != null && (long)text.length() * 4 > ND_SINGLE_OP_MAX) return "err:too_large";
            try{
                if(!ndPathArgOk(name)) return "err:bad_name";
                File dir = ndBlobDir();
                File f = ndResolveFile(name); /* 命中老名时先迁移为新名 */
                if(f == null) return "err:bad_name";
                byte[] data = text == null ? new byte[0]
                        : text.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                long total = 0;
                File[] fs = dir.listFiles();
                if(fs != null) for(File x : fs) total += x.length();
                long old = f.exists() ? f.length() : 0;
                if(total - old + data.length > ND_BLOB_QUOTA) return "err:quota";
                /* P1-11: 原子写——先写 tmp，fsync 落盘后再 rename，避免崩溃留下半截文件 */
                File tmp = new File(dir, f.getName() + ".tmp");
                FileOutputStream os = new FileOutputStream(tmp);
                os.write(data);
                os.getFD().sync();
                os.close();
                if(!tmp.renameTo(f)){
                    tmp.delete();
                    return "err:io";
                }
                return "ok";
            }catch(Exception e){
                android.util.Log.e("novelreader", "ndFileWrite failed", e);
                return "err:io";
            }
        }
        @JavascriptInterface
        public String ndFileRead(final String name){
            if(!pageAllowed()) return ND_IO_ERROR;
            try{
                File f = ndResolveFile(name);
                if(f == null){ android.util.Log.w("novelreader", "ndFileRead rejected bad name"); return ND_IO_ERROR; }
                if(!f.exists()) return null;
                FileInputStream is = new FileInputStream(f);
                java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[65536];
                int n;
                while((n = is.read(buf)) > 0) bos.write(buf, 0, n);
                is.close();
                return bos.toString("UTF-8");
            }catch(Exception e){
                android.util.Log.e("novelreader", "ndFileRead failed", e);
                /* P0-2: 异常返回哨兵而非 null，让 JS 侧区分"IO 失败"与"文件不存在" */
                return ND_IO_ERROR;
            }
        }
        @JavascriptInterface
        public boolean ndFileDelete(final String name){
            if(!pageAllowed()) return false;
            try{
                if(!ndPathArgOk(name)) return false;
                File f = ndResolveFile(name);
                if(f == null) return false;
                boolean ok = !f.exists() || f.delete();
                /* 保险：老名残留也清掉 */
                File legacy = ndResolveInDir(ndBlobDir(), ndSafeNameLegacy(name));
                if(legacy != null && legacy.exists() && !legacy.getAbsolutePath().equals(f.getAbsolutePath()))
                    ok = legacy.delete() && ok;
                return ok;
            }catch(Exception e){ return false; }
        }
        @JavascriptInterface
        public long ndFileSize(final String name){
            if(!pageAllowed()) return -1;
            try{
                File f = ndResolveFile(name);
                return (f != null && f.exists()) ? f.length() : -1;
            }catch(Exception e){ return -1; }
        }
        /* v36: 一键清空整个文件区。wipeAll 不再依赖 localStorage 标记反推，
         * 直接删目录，由 JS 侧 NDFILE.clearAll() 调用。 */
        @JavascriptInterface
        public boolean ndFileClear(){
            if(!pageAllowed()) return false;
            try{
                boolean ok = true;
                File[] fs = ndBlobDir().listFiles();
                if(fs != null) for(File x : fs){ if(!x.delete()) ok = false; }
                return ok;
            }catch(Exception e){ return false; }
        }
        @JavascriptInterface
        public long ndFileTotal(){
            if(!pageAllowed()) return -1;
            try{
                long total = 0;
                File[] fs = ndBlobDir().listFiles();
                if(fs != null) for(File x : fs) total += x.length();
                return total;
            }catch(Exception e){ return -1; }
        }
        @JavascriptInterface
        public String ndFileList(){
            if(!pageAllowed()) return "[]";
            try{
                StringBuilder sb = new StringBuilder("[");
                File[] fs = ndBlobDir().listFiles();
                boolean first = true;
                if(fs != null) for(File x : fs){
                    if(!first) sb.append(",");
                    first = false;
                    sb.append("\"").append(x.getName().replace("\"", "_")).append("\"");
                }
                sb.append("]");
                return sb.toString();
            }catch(Exception e){ return "[]"; }
        }

        /* ============ 2026-12-13 B3: 备份文件桥（files/backups/） ============
         * 约定：写/删/列表返回 JSON 文本；读返回 base64 文本，文件不存在返回 ""；
         * 任何失败都返回 {"error":..}，绝不静默返回空值。 */
        private File ndBackupDir(){
            File d = new File(getFilesDir(), "backups");
            if(!d.exists()) d.mkdirs();
            return d;
        }
        /** 文件名白名单: [A-Za-z0-9._-]，禁 .. 与斜杠，首字符须字母数字 */
        private File ndBackupFile(String name){
            if(name == null || name.indexOf('\0') >= 0) return null;
            if(!ndPathArgOk(name.trim())) return null;
            String s = name.trim();
            if(s.isEmpty() || s.length() > 128) return null;
            if(s.contains("..") || s.contains("/") || s.contains("\\")) return null;
            if(!s.matches("[A-Za-z0-9._-]+")) return null;
            if(!Character.isLetterOrDigit(s.charAt(0))) return null;
            return ndResolveInDir(ndBackupDir(), s);
        }
        private static final long ND_BACKUP_MAX = 8L * 1024 * 1024;
        @JavascriptInterface
        public String ndBackupWrite(final String name, final String base64){
            if(!pageAllowed()) return ndErrJson("forbidden", "页面未授权");
            File f = ndBackupFile(name);
            if(f == null) return ndErrJson("bad_name", "文件名不合法");
            if(base64 == null) return ndErrJson("bad_arg", "缺少内容");
            if((long)base64.length() > ND_BACKUP_MAX * 4 / 3) return ndErrJson("too_large", "内容过大");
            File tmp = null;
            try{
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                tmp = File.createTempFile("backup-", ".tmp", f.getParentFile());
                try(FileOutputStream os = new FileOutputStream(tmp)){
                    os.write(data);
                    os.getFD().sync();
                }
                final String requested = f.getName();
                for(int attempt = 0; attempt < 8; attempt++){
                    org.json.JSONObject o = new org.json.JSONObject();
                    o.put("ok", true);
                    o.put("name", f.getName());
                    o.put("size", data.length);
                    String result = o.toString();
                    try{
                        // Publish the complete file atomically. Unlike renameTo,
                        // link fails with EEXIST and cannot clobber a rollback point.
                        android.system.Os.link(tmp.getPath(), f.getPath());
                        return result;
                    }catch(android.system.ErrnoException e){
                        if(e.errno != android.system.OsConstants.EEXIST) throw e;
                    }
                    // Keep automatic backups in the exact namespace recognized by
                    // B5 retention; a renamed auto file would never be pruned.
                    if(requested.matches("fusheng-backup-\\d{8}-\\d{4}\\.fusheng\\.zip")) break;
                    int dot = requested.endsWith(".fusheng.zip")
                        ? requested.length() - ".fusheng.zip".length() : requested.lastIndexOf('.');
                    String suffix = dot > 0 ? requested.substring(dot) : "";
                    String token = "-" + java.util.UUID.randomUUID().toString();
                    // A very long extension is treated as part of the stem.
                    if(suffix.length() + token.length() >= 128){ dot = -1; suffix = ""; }
                    int end = Math.min(dot > 0 ? dot : requested.length(), 128 - token.length() - suffix.length());
                    f = ndBackupFile(requested.substring(0, end) + token + suffix);
                    if(f == null) return ndErrJson("bad_name", "文件名不合法");
                }
                return ndErrJson("exists", "已有同名备份，未覆盖旧备份");
            }catch(Exception e){
                android.util.Log.e("novelreader", "ndBackupWrite failed", e);
                return ndErrJson("io", "io_error");
            }finally{
                if(tmp != null) tmp.delete();
            }
        }
        @JavascriptInterface
        public String ndBackupRead(final String name){
            if(!pageAllowed()) return ndErrJson("forbidden", "页面未授权");
            File f = ndBackupFile(name);
            if(f == null) return ndErrJson("bad_name", "文件名不合法");
            try{
                if(!f.exists()) return "";
                if(f.length() > ND_BACKUP_MAX) return ndErrJson("too_large", "备份过大");
                FileInputStream is = new FileInputStream(f);
                java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[65536];
                int n;
                while((n = is.read(buf)) > 0) bos.write(buf, 0, n);
                is.close();
                return Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
            }catch(Exception e){
                android.util.Log.e("novelreader", "ndBackupRead failed", e);
                return ndErrJson("io", "io_error");
            }
        }
        @JavascriptInterface
        public String ndBackupList(){
            if(!pageAllowed()) return ndErrJson("forbidden", "页面未授权");
            try{
                org.json.JSONArray arr = new org.json.JSONArray();
                File[] fs = ndBackupDir().listFiles();
                if(fs != null) for(File x : fs){
                    String fn = x.getName();
                    if(!x.isFile() || fn.endsWith(".tmp")) continue;
                    org.json.JSONObject o = new org.json.JSONObject();
                    o.put("name", fn);
                    o.put("size", x.length());
                    o.put("mtime", x.lastModified());
                    arr.put(o);
                }
                return arr.toString();
            }catch(Exception e){
                android.util.Log.e("novelreader", "ndBackupList failed", e);
                return ndErrJson("io", "io_error");
            }
        }
        @JavascriptInterface
        public String ndBackupDelete(final String name){
            if(!pageAllowed()) return ndErrJson("forbidden", "页面未授权");
            File f = ndBackupFile(name);
            if(f == null) return ndErrJson("bad_name", "文件名不合法");
            try{
                boolean ok = !f.exists() || f.delete();
                if(!ok) return ndErrJson("io", "删除失败");
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("ok", true);
                o.put("name", f.getName());
                return o.toString();
            }catch(Exception e){
                return ndErrJson("io", "io_error");
            }
        }
        /** SAF 导出（ACTION_CREATE_DOCUMENT）：字节暂存成员，onActivityResult 写入用户所选 Uri */
        @JavascriptInterface
        public void ndBackupExportSAF(final String name, final String base64){
            if(!pageAllowed()){ ndDispatch("nd-backup-export", ndErrJson("forbidden", "页面未授权")); return; }
            File f = ndBackupFile(name);
            if(f == null){ ndDispatch("nd-backup-export", ndErrJson("bad_name", "文件名不合法")); return; }
            if(base64 == null){ ndDispatch("nd-backup-export", ndErrJson("bad_arg", "缺少内容")); return; }
            if((long)base64.length() > ND_BACKUP_MAX * 4 / 3){
                ndDispatch("nd-backup-export", ndErrJson("too_large", "内容过大")); return;
            }
            byte[] bytes;
            try{
                bytes = Base64.decode(base64, Base64.DEFAULT);
            }catch(Exception e){
                ndDispatch("nd-backup-export", ndErrJson("bad_arg", "base64 解码失败")); return;
            }
            pendingSafExportBytes = bytes;
            pendingSafExportName = f.getName();
            runOnUiThread(new Runnable() { public void run() {
                try{
                    Intent it = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    it.addCategory(Intent.CATEGORY_OPENABLE);
                    it.setType("application/octet-stream");
                    it.putExtra(Intent.EXTRA_TITLE, pendingSafExportName);
                    MainActivity.this.startActivityForResult(it, REQ_BACKUP_EXPORT);
                }catch(Exception e){
                    pendingSafExportBytes = null;
                    pendingSafExportName = null;
                    ndDispatch("nd-backup-export", ndErrJson("no_activity", "io_error"));
                }
            }});
        }
        /** SAF 导入（ACTION_OPEN_DOCUMENT）：读到字节后 base64 派发 nd-backup-import 事件 */
        @JavascriptInterface
        public void ndBackupImportSAF(){
            if(!pageAllowed()){ ndDispatch("nd-backup-import", ndErrJson("forbidden", "页面未授权")); return; }
            runOnUiThread(new Runnable() { public void run() {
                try{
                    Intent it = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    it.addCategory(Intent.CATEGORY_OPENABLE);
                    it.setType("*/*");
                    MainActivity.this.startActivityForResult(it, REQ_BACKUP_IMPORT);
                }catch(Exception e){
                    ndDispatch("nd-backup-import", ndErrJson("no_activity", "io_error"));
                }
            }});
        }

        /* ============ v41: API Key 安全存储（Android Keystore AES-256-GCM） ============
         * 零依赖实现（不引 androidx.security EncryptedSharedPreferences）：密钥由
         * AndroidKeyStore 生成且不可导出，密文 "iv:ct"(Base64) 存私有 SharedPreferences。
         * JS 侧 rp/securekey.js 先做一次写读自检，通过才启用，否则回退 localStorage。 */
        private static final String ND_SEC_ALIAS = "nd_secret_v1";
        private static final String ND_SEC_PREFS = "nd_secure_v1";
        private javax.crypto.SecretKey ndSecKey() throws Exception {
            java.security.KeyStore ks = java.security.KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            if (ks.containsAlias(ND_SEC_ALIAS)) {
                java.security.KeyStore.Entry en = ks.getEntry(ND_SEC_ALIAS, null);
                if (en instanceof java.security.KeyStore.SecretKeyEntry)
                    return ((java.security.KeyStore.SecretKeyEntry) en).getSecretKey();
                ks.deleteEntry(ND_SEC_ALIAS);
            }
            javax.crypto.KeyGenerator kg = javax.crypto.KeyGenerator.getInstance(
                android.security.keystore.KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            kg.init(new android.security.keystore.KeyGenParameterSpec.Builder(ND_SEC_ALIAS,
                    android.security.keystore.KeyProperties.PURPOSE_ENCRYPT
                    | android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
            return kg.generateKey();
        }
        private android.content.SharedPreferences ndSecPrefs(){
            return getSharedPreferences(ND_SEC_PREFS, MODE_PRIVATE);
        }
        private boolean ndSecNameOk(String name){
            return name != null && name.length() > 0 && name.length() <= 128 && name.matches("[A-Za-z0-9_.-]+");
        }
        @JavascriptInterface
        public boolean ndSecretAvailable(){
            if(!pageAllowed()) return false;
            try { ndSecKey(); return true; } catch (Exception e) { return false; }
        }
        @JavascriptInterface
        public boolean ndSecretPut(final String name, final String value){
            if(!pageAllowed() || !ndSecNameOk(name) || value == null || value.length() > 64 * 1024) return false;
            try {
                javax.crypto.Cipher c = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
                c.init(javax.crypto.Cipher.ENCRYPT_MODE, ndSecKey());
                byte[] ct = c.doFinal(value.getBytes("UTF-8"));
                String enc = Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
                return ndSecPrefs().edit().putString(name, enc).commit();
            } catch (Exception e) { return false; }
        }
        /** 返回明文；不存在返回 null；解密失败返回 ND_IO_ERROR 哨兵（JS 侧据此回退）。 */
        @JavascriptInterface
        public String ndSecretGet(final String name){
            if(!pageAllowed() || !ndSecNameOk(name)) return ND_IO_ERROR;
            try {
                String enc = ndSecPrefs().getString(name, null);
                if (enc == null) return null;
                int i = enc.indexOf(':');
                if (i <= 0) return ND_IO_ERROR;
                byte[] iv = Base64.decode(enc.substring(0, i), Base64.NO_WRAP);
                byte[] ct = Base64.decode(enc.substring(i + 1), Base64.NO_WRAP);
                javax.crypto.Cipher c = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
                c.init(javax.crypto.Cipher.DECRYPT_MODE, ndSecKey(), new javax.crypto.spec.GCMParameterSpec(128, iv));
                return new String(c.doFinal(ct), "UTF-8");
            } catch (Exception e) { return ND_IO_ERROR; }
        }
        @JavascriptInterface
        public boolean ndSecretDel(final String name){
            if(!pageAllowed() || !ndSecNameOk(name)) return false;
            try { return ndSecPrefs().edit().remove(name).commit(); } catch (Exception e) { return false; }
        }
        @JavascriptInterface
        public boolean ndSecretClear(){
            if(!pageAllowed()) return false;
            try { return ndSecPrefs().edit().clear().commit(); } catch (Exception e) { return false; }
        }

        /** JS 桥: 角色召回本地通知（Tier3-24）。纯本地通知，不走任何推送服务器。
         *  JS 只在"App 回到前台且距上次聊天超过 N 小时"时调用。
         *  Android 13+ 需要 POST_NOTIFICATIONS 运行时权限：首次调用时申请，本次先跳过。 */
        @JavascriptInterface
        public boolean notifyLocal(final String title, final String text) {
            if(!pageAllowed()) return false;
            try {
                if (Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
                    /* 未投递不占 JS 冷却；授权后由下次前台检查重试。 */
                    runOnUiThread(() -> requestPermissions(
                        new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY_PERM));
                    return false;
                }
                final String t = (title == null || title.isEmpty()) ? "TA" : title;
                final String c = text == null ? "" : text;
                /* NotificationManager 可在桥线程调用；同步返回真实投递结果。 */
                NotificationManager nm =
                    (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm == null) return false;
                if (Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled()) return false;
                if (Build.VERSION.SDK_INT >= 26) {
                    android.app.NotificationChannel channel = nm.getNotificationChannel("recall");
                    if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
                }
                Notification.Builder b;
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            b = new Notification.Builder(MainActivity.this, "recall");
                        } else {
                            b = new Notification.Builder(MainActivity.this);
                            b.setPriority(Notification.PRIORITY_DEFAULT);
                        }
                        int flags = android.app.PendingIntent.FLAG_UPDATE_CURRENT;
                        if (Build.VERSION.SDK_INT >= 23) flags |= android.app.PendingIntent.FLAG_IMMUTABLE;
                        android.app.PendingIntent pi = android.app.PendingIntent.getActivity(
                            MainActivity.this, 0, getIntent(), flags);
                        b.setContentTitle(t)
                         .setContentText(c)
                         .setSmallIcon(getApplicationInfo().icon)
                         .setContentIntent(pi)
                         .setAutoCancel(true);
                        if (Build.VERSION.SDK_INT >= 16)
                            b.setStyle(new Notification.BigTextStyle().bigText(c));
                        nm.notify(2001, b.build());
                        return true;
            } catch (Exception e) {
                android.util.Log.e("novelreader", "notifyLocal failed", e);
                return false;
            }
        }
    }

    /** 未配置 dev-url.txt 时 debug 包的默认 dev 地址；写 "off"/"assets" 可回到内置资产页。 */
    private static final String DEFAULT_DEV_URL = "https://fusheng.claw.ssan.me/";

    /** dev 壳：读 /sdcard/Android/data/<pkg>/files/dev-url.txt 的第一行（http/https）。
     *  只认 debuggable 构建；文件不存在 → DEFAULT_DEV_URL；写 off/assets/local → 走资产页。 */
    private String readDevUrl(){
        try{
            if((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) == 0) return null;
            java.io.File d = getExternalFilesDir(null);
            java.io.File f = d == null ? null : new java.io.File(d, "dev-url.txt");
            String line = null;
            if(f != null && f.isFile()){
                java.io.BufferedReader br = new java.io.BufferedReader(
                    new java.io.InputStreamReader(new java.io.FileInputStream(f), "UTF-8"));
                line = br.readLine();
                br.close();
                if(line != null) line = line.trim();
            }
            if(line == null) return DEFAULT_DEV_URL;
            if(line.isEmpty() || line.equalsIgnoreCase("off") || line.equalsIgnoreCase("assets") || line.equalsIgnoreCase("local")) return null;
            if(!(line.startsWith("http://") || line.startsWith("https://"))) return null;
            return line;
        }catch(Exception e){
            android.util.Log.e("novelreader", "read dev-url failed", e);
            return null;
        }
    }

    /** 同源判定（scheme + host + port），用于 dev 壳放行自己的页面。 */
    private static boolean sameOrigin(String a, String b){
        try{
            Uri x = Uri.parse(a), y = Uri.parse(b);
            String sx = x.getScheme(), sy = y.getScheme();
            String hx = x.getHost(), hy = y.getHost();
            if(sx == null || sy == null || hx == null || hy == null) return false;
            if(!sx.equalsIgnoreCase(sy) || !hx.equalsIgnoreCase(hy)) return false;
            int p1 = x.getPort(), p2 = y.getPort();
            if(p1 < 0) p1 = sx.equalsIgnoreCase("https") ? 443 : 80;
            if(p2 < 0) p2 = sy.equalsIgnoreCase("https") ? 443 : 80;
            return p1 == p2;
        }catch(Exception e){ return false; }
    }

    /** v37: 导航策略。返回 true 表示拦截（不在 WebView 内加载）。 */
    private boolean handleNavigation(String url){
        if (url == null) return true;
        if (url.startsWith("file:///android_asset/")) return false; /* 站内资产页放行 */
        /* dev 壳（debug 构建且配了 dev-url.txt）：dev 源自身也留在 WebView 内 */
        if (devBase != null && sameOrigin(url, devBase)) return false;
        if (url.startsWith("http://") || url.startsWith("https://")
                || url.startsWith("mailto:") || url.startsWith("tel:")) {
            try {
                Intent it = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(it);
            } catch (Exception e) {
                android.util.Log.e("novelreader", "open external url failed", e);
            }
            /* 远程页绝不进 WebView：JS 桥对页面内所有脚本可见，只允许可信资产页 */
            return true;
        }
        return true; /* about: / javascript: / intent: 等一律阻止 */
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        /* 验收/排障用：只有 APK 自身是「可调试构建」（android:debuggable=1）时才开 WebView 远程调试。
         * release 包的 FLAG_DEBUGGABLE 为 0，因此正式包不会开放 webview_devtools 套接字，
         * 任何第三方 App 都无法通过 adb forward 接管页面执行 JS。 */
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
            devBase = readDevUrl();
            if (devBase != null) android.util.Log.i("novelreader", "DEV shell: load from " + devBase);
        }
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        /* P1-6: 硬化——App 只从 android_asset 加载本地页，不需要 file:// 跨源能力。
         * setAllowFileAccess(true) 保留（loadUrl("file:///android_asset/...") 依赖它）；
         * 下面两项关闭后，file:// 页内的 XHR/fetch 只能访问同源，阻断 XSS 经 file:// 读任意文件。 */
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient(){
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon){
                MainActivity.this.lastPageUrl = url; /* P1-6: 桥白名单兜底快照 */
                super.onPageStarted(view, url, favicon);
            }
            @Override
            public void onPageFinished(WebView view, String url){
                super.onPageFinished(view, url);
                /* M5: 冷启动时 JS 刚加载完，主动通知一次待导入包（拉取式，不 push 字节） */
                notifyFspkPending();
            }
            /* v37 安全: 原先未拦截导航，任何远程页都能被 WebView 加载，而
             * addJavascriptInterface 对远程源依然可见。现在非资产页一律不在 WebView 内打开：
             * http/https 交给系统浏览器，其余协议直接拒绝。 */
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url){
                return handleNavigation(url);
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request){
                /* 子框架（iframe）导航一律拒绝：addJavascriptInterface 对所有 frame 生效，
                 * 远程 iframe 会绕过 pageAllowed（顶层 URL 仍是资产页）。
                 * 注意：Chromium 对 iframe 的程序化导航**不会**回调本方法（真机实测），
                 * 真正的兜底在下面的 shouldInterceptRequest。 */
                if (request != null && !request.isForMainFrame()) return true;
                return handleNavigation(request != null && request.getUrl() != null
                        ? request.getUrl().toString() : null);
            }

            /* v38: 真机验收发现——iframe 的 src 赋值不会触发 shouldOverrideUrlLoading，
             * 远程文档照样加载，且跨源子框架里能直接拿到 Android 桥（pageAllowed 判的是顶层 URL）。
             * 这里按"文档型请求"拦截：站外文档一律返回 403 空响应，脚本无从执行。
             * 只拦文档/框架，不拦 XHR/图片（模型接口调用与图床不受影响）。 */
            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(
                    WebView view, android.webkit.WebResourceRequest request){
                try {
                    if (request == null) return null;
                    android.net.Uri u = request.getUrl();
                    String url = u == null ? "" : u.toString();
                    if (url.startsWith("file:///android_asset/")) return null; /* 站内资产全放行 */
                    java.util.Map<String, String> h = request.getRequestHeaders();
                    String dest = h == null ? null : h.get("Sec-Fetch-Dest");
                    String mode = h == null ? null : h.get("Sec-Fetch-Mode");
                    String accept = h == null ? null : h.get("Accept");
                    boolean frameDest = "iframe".equalsIgnoreCase(dest) || "frame".equalsIgnoreCase(dest)
                            || "embed".equalsIgnoreCase(dest) || "object".equalsIgnoreCase(dest);
                    boolean navigate = "navigate".equalsIgnoreCase(mode);
                    /* 无 Sec-Fetch-* 头时回落到 Accept：文档导航要 text/html，XHR/图片不要 */
                    boolean subDoc = !request.isForMainFrame()
                            && accept != null && accept.contains("text/html");
                    if (frameDest || navigate || subDoc) {
                        android.util.Log.w("novelreader", "blocked document load: " + url
                                + " dest=" + dest + " mode=" + mode);
                        return new android.webkit.WebResourceResponse("text/html", "utf-8",
                                403, "Forbidden", new java.util.HashMap<String, String>(),
                                new java.io.ByteArrayInputStream(new byte[0]));
                    }
                } catch (Exception e) {
                    android.util.Log.e("novelreader", "shouldInterceptRequest failed", e);
                }
                return null;
            }
        });
        asrBridge = new JsBridge();
        web.addJavascriptInterface(asrBridge, "Android");
        /* 2026-12-13 B3: 下载监听。WebView 默认对 blob:/data:/http 下载一律静默丢弃，
         * 这里 data: 能直接落的落到 files/backups/，其余至少 toast + 派发 nd-download 给 JS。 */
        web.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (url == null) { return; }
            String nm = ndGuessName(contentDisposition, url, mimetype);
            try {
                if (url.startsWith("data:")) {
                    int comma = url.indexOf(',');
                    if (comma > 0) {
                        String meta = url.substring(5, comma);
                        String body = url.substring(comma + 1);
                        byte[] raw = meta.contains("base64")
                                ? Base64.decode(body, Base64.DEFAULT)
                                : java.net.URLDecoder.decode(body, "UTF-8").getBytes("UTF-8");
                        File dir = new File(getFilesDir(), "backups");
                        dir.mkdirs();
                        File f = new File(dir, "dl_" + System.currentTimeMillis() + "_" + nm);
                        FileOutputStream os = new FileOutputStream(f);
                        os.write(raw);
                        os.getFD().sync();
                        os.close();
                        org.json.JSONObject o = new org.json.JSONObject();
                        o.put("ok", true);
                        o.put("url", "data:");
                        o.put("name", f.getName());
                        o.put("path", f.getAbsolutePath());
                        o.put("size", f.length());
                        o.put("mime", mimetype == null ? "" : mimetype);
                        ndDispatch("nd-download", o.toString());
                        return;
                    }
                }
                android.widget.Toast.makeText(MainActivity.this,
                        "下载已交给页面处理: " + nm, android.widget.Toast.LENGTH_SHORT).show();
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("ok", false);
                o.put("url", url);
                o.put("name", nm);
                o.put("mime", mimetype == null ? "" : mimetype);
                o.put("size", contentLength);
                o.put("reason", "needs_js");
                ndDispatch("nd-download", o.toString());
            } catch (Exception e) {
                android.util.Log.e("novelreader", "download handler failed", e);
                try {
                    android.widget.Toast.makeText(MainActivity.this, "下载失败: " + e.getMessage(),
                            android.widget.Toast.LENGTH_LONG).show();
                } catch (Exception ig) {}
                ndDispatch("nd-download", ndErrJson("io", "io_error"));
            }
        });
        // JS 弹窗桥: alert/confirm/prompt 在 WebView 里默认被静默吞掉,
        // 这里用原生对话框实现, 否则大量按钮点了没反应
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("确定", (d, w) -> result.confirm())
                    .setOnCancelListener(d -> result.confirm())
                    .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("确定", (d, w) -> result.confirm())
                    .setNegativeButton("取消", (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, JsPromptResult result) {
                final EditText input = new EditText(MainActivity.this);
                input.setText(defaultValue == null ? "" : defaultValue);
                new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setView(input)
                    .setPositiveButton("确定", (d, w) -> result.confirm(input.getText().toString()))
                    .setNegativeButton("取消", (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                if (MainActivity.this.filePathCallback != null) {
                    MainActivity.this.filePathCallback.onReceiveValue(null);
                }
                MainActivity.this.filePathCallback = filePathCallback;
                try {
                    startActivityForResult(fileChooserParams.createIntent(), REQ_FILE_CHOOSER);
                } catch (Exception e) {
                    MainActivity.this.filePathCallback = null;
                    android.util.Log.e("novelreader", "open file chooser failed", e);
                    return false;
                }
                return true;
            }
        });
        setContentView(web);
        /* Tier3-24: 角色召回通知渠道（Android 8+ 需要先建 channel） */
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                "recall", "角色召回", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("角色想你了时的本地召回提醒");
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
            /* v37: restoreState 不触发 onPageStarted，回填当前 URL 供桥白名单使用 */
            lastPageUrl = web.getUrl();
        } else if (devBase != null) {
            web.loadUrl(devBase); /* dev 壳：远端 www（热改，不用重打包） */
        } else {
            web.loadUrl("file:///android_asset/www/index.html");
        }
        /* M5: 冷启动从「用浮生打开」进来时，先把包读进内存；JS 加载后会自己来拉 */
        handleIncomingIntent(getIntent());
    }

    /** M5: 热启动（App 已在后台/前台）时接收新的分享 intent。
     *  AndroidManifest 里 MainActivity 为 singleTop，重复打开不会新建实例。 */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
        notifyFspkPending();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    results = new Uri[n];
                    for (int i = 0; i < n; i++) results[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    results = new Uri[]{ data.getData() };
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        if (requestCode == REQ_BACKUP_EXPORT) {
            /* 2026-12-13 B3: SAF 导出回调——把暂存字节写进用户选的 Uri */
            byte[] bytes = pendingSafExportBytes;
            String nm = pendingSafExportName;
            pendingSafExportBytes = null;
            pendingSafExportName = null;
            Uri uri = (data != null) ? data.getData() : null;
            if (resultCode != Activity.RESULT_OK || uri == null) {
                ndDispatch("nd-backup-export", ndErrJson("cancel", "用户取消导出"));
                return;
            }
            try {
                if (bytes == null) throw new IllegalStateException("无可写数据");
                java.io.OutputStream os = getContentResolver().openOutputStream(uri);
                if (os == null) throw new IllegalStateException("无法打开目标文件");
                os.write(bytes);
                os.flush();
                os.close();
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("ok", true);
                o.put("name", nm);
                o.put("uri", uri.toString());
                o.put("size", bytes.length);
                ndDispatch("nd-backup-export", o.toString());
            } catch (Exception e) {
                android.util.Log.e("novelreader", "SAF export failed", e);
                ndDispatch("nd-backup-export", ndErrJson("io", "io_error"));
            }
            return;
        }
        if (requestCode == REQ_BACKUP_IMPORT) {
            /* 2026-12-13 B3: SAF 导入回调——读 Uri 后 base64 派发事件给 JS */
            Uri uri = (data != null) ? data.getData() : null;
            if (resultCode != Activity.RESULT_OK || uri == null) {
                ndDispatch("nd-backup-import", ndErrJson("cancel", "用户取消导入"));
                return;
            }
            try {
                /* 2026-12-13 B3b: 导入上限 8MB -> 64MB（整包备份含 blobs 时 8MB 不够；
                 * 与 ND_BACKUP_MAX 的 8MB 不同：那是单次 JS<->原生 base64 传递的安全阀） */
                byte[] raw = ndReadUri(uri, ND_BACKUP_IMPORT_MAX);
                String nm = null;
                try {
                    android.database.Cursor c = getContentResolver().query(uri, null, null, null, null);
                    if (c != null) {
                        try {
                            int i = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                            if (c.moveToFirst() && i >= 0) nm = c.getString(i);
                        } finally { c.close(); }
                    }
                } catch (Exception ig) {}
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("ok", true);
                o.put("name", ndGuessName(nm, null, null));
                o.put("size", raw.length);
                o.put("base64", Base64.encodeToString(raw, Base64.NO_WRAP));
                ndDispatch("nd-backup-import", o.toString());
            } catch (Exception e) {
                android.util.Log.e("novelreader", "SAF import failed", e);
                ndDispatch("nd-backup-import", ndErrJson("io", "io_error"));
            }
            return;
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        /* Tier3-24: App 从后台回到前台，让 JS 检查是否需要发角色召回本地通知 */
        if (web != null) web.evaluateJavascript(
            "(function(){try{if(window.__onAppResumed)window.__onAppResumed();}catch(e){}})()",
            null);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIFY_PERM && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            String t = pendingNotifyTitle, c = pendingNotifyText;
            pendingNotifyTitle = null;
            pendingNotifyText = null;
            if (t != null) {
                try { new JsBridge().notifyLocal(t, c); } catch (Exception e) {}
            }
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        // 先问 JS: 当前页面有没有自己的"返回"动作(子页面回退 / 抽屉关闭);
        // JS 返回 true 表示已消费, 否则按系统默认行为(退出 App)
        web.evaluateJavascript(
            "(function(){try{return window.__onBackPressed?!!window.__onBackPressed():false;}catch(e){return false;}})()",
            v -> { if (!"true".equals(v)) MainActivity.super.onBackPressed(); });
    }
}
