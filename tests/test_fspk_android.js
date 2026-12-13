/* M3 剧本包 Android 分享出口回归（剧本包传播 MVP）
 * 覆盖：文件名清洗、分块计划、分块上传（begin → write × N → end → share）、单次桥兜底、
 *       超 5MB 单次上限拒、export 出口接入；Java/Manifest/Provider 静态断言
 *       （ACTION_SEND + FLAG_GRANT_READ_URI_PERMISSION + application/zip +
 *        FileProvider(SharedFileProvider) authority 与 cache/shared 目录覆盖）。
 * 零依赖：不装 Android SDK，Java 侧只做源码级断言（真机验收项见阶段报告）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const M = require("../www/js/fspk_manifest.js");
const E = require("../www/js/fspk_export.js");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const eq = (n, a, b) => t(n + " (got " + JSON.stringify(a) + ")", JSON.stringify(a) === JSON.stringify(b));
const ROOT = path.resolve(__dirname, "..");
const read = p => fs.readFileSync(path.join(ROOT, p), "utf8");

/* S 模块用 require 加载（node 分支），与浏览器同一份代码 */
const S = require("../www/js/fspk_share.js");

/* ── 1. 文件名清洗 ── */
eq("普通 id 名原样", S.sanitizeFileName("ava.qinganlu.fusheng.zip"), "ava.qinganlu.fusheng.zip");
eq("缺后缀自动补", S.sanitizeFileName("ava.qinganlu"), "ava.qinganlu.fusheng.zip");
eq("只有 .zip 后缀替换为 .fusheng.zip", S.sanitizeFileName("ava.zip"), "ava.fusheng.zip");
eq("只有 .fusheng 后缀补齐", S.sanitizeFileName("ava.fusheng"), "ava.fusheng.zip");
eq("非白名单字符替换为下划线", S.sanitizeFileName("阿瓦.fusheng.zip"), "__.fusheng.zip");
eq("中文书名清洗后仍带后缀", S.sanitizeFileName("清安录"), "___".concat(".fusheng.zip"));
eq("路径分隔符 / 拒", S.sanitizeFileName("data/evil.fusheng.zip"), null);
eq("反斜杠拒", S.sanitizeFileName("..\\evil.fusheng.zip"), null);
eq("../ 拒", S.sanitizeFileName("../../evil.fusheng.zip"), null);
eq("空名拒", S.sanitizeFileName(""), null);
eq("非字符串拒", S.sanitizeFileName(null), null);
eq("超长拒", S.sanitizeFileName("a".repeat(130) + ".fusheng.zip"), null);
eq("packFileNameFor", S.packFileNameFor("ava.qinganlu"), "ava.qinganlu.fusheng.zip");
eq("packFileNameFor 恶意 id 被拒", S.packFileNameFor("../x"), null);
t("单次桥上限常量 5MB", S.ND_SINGLE_OP_MAX === 5 * 1024 * 1024);
t("分块明文 ≤ 单次上限", S.BRIDGE_CHUNK_BYTES <= S.ND_SINGLE_OP_MAX);

/* ── 2. 分块计划 ── */
const plan = S.chunkPlan(7 * 1024 * 1024, 3 * 1024 * 1024);
eq("7MB 按 3MB 切 3 块", plan.length, 3);
eq("块大小 [3,3,1]MB", plan.map(p => p.size), [3 * 1024 * 1024, 3 * 1024 * 1024, 1024 * 1024]);
eq("块偏移", plan.map(p => p.offset), [0, 3 * 1024 * 1024, 6 * 1024 * 1024]);
eq("空包无块", S.chunkPlan(0), []);
eq("恰好整除", S.chunkPlan(6 * 1024 * 1024, 3 * 1024 * 1024).length, 2);

/* ── 3. 分块上传：begin → write* → end → share ── */
function fakeChunkBridge(){
  const calls = { begin: [], write: [], end: [], share: [], abort: [] };
  let buf = Buffer.alloc(0);
  const b = {
    fspkPackBegin(name, total){ calls.begin.push({ name, total }); return "tok-1"; },
    fspkPackWrite(tok, b64){
      calls.write.push({ tok, len: b64.length, bytes: Buffer.from(b64, "base64") });
      buf = Buffer.concat([buf, Buffer.from(b64, "base64")]);
      return true;
    },
    fspkPackEnd(tok){ calls.end.push(tok); return true; },
    fspkPackShare(name){ calls.share.push(name); },
    fspkPackAbort(tok){ calls.abort.push(tok); }
  };
  return { bridge: b, calls, assembled: () => buf };
}

const payload = new Uint8Array(1 * 1024 * 1024 + 12345);
for (let i = 0; i < payload.length; i++) payload[i] = (i * 31 + 7) & 0xFF;

(async () => {
  const fb = fakeChunkBridge();
  const r = await S.deliver(fb.bridge, "ava.qinganlu.fusheng.zip", payload, { chunkSize: 256 * 1024 });
  eq("走分块路径", r.via, "bridge");
  eq("begin 收到总字节", fb.calls.begin[0].total, payload.length);
  eq("begin 收到清洗后文件名", fb.calls.begin[0].name, "ava.qinganlu.fusheng.zip");
  eq("块数 = ceil(len/256K)", r.chunks, Math.ceil(payload.length / (256 * 1024)));
  eq("写调用次数等于块数", fb.calls.write.length, r.chunks);
  t("拼回字节与原文一致", Buffer.compare(fb.assembled(), Buffer.from(payload)) === 0);
  t("每块 base64 字符数 ≤ 5MB*4/3", fb.calls.write.every(w => w.len <= S.ND_SINGLE_OP_MAX * 4 / 3));
  t("每块解码字节 ≤ 5MB", fb.calls.write.every(w => w.bytes.length <= S.ND_SINGLE_OP_MAX));
  eq("end 用同一 token", fb.calls.end, ["tok-1"]);
  eq("share 收到文件名", fb.calls.share, ["ava.qinganlu.fusheng.zip"]);
  eq("成功路径不 abort", fb.calls.abort, []);

  /* 写失败 → abort + reject */
  const bad = fakeChunkBridge();
  let n = 0;
  bad.bridge.fspkPackWrite = () => (++n >= 2 ? false : true);
  let err1 = null;
  try { await S.deliver(bad.bridge, "x.fusheng.zip", payload, { chunkSize: 256 * 1024 }); }
  catch (e) { err1 = e; }
  t("中途写失败被拒", !!err1 && /写入失败/.test(err1.message));
  eq("失败后 abort 一次", bad.calls.abort, ["tok-1"]);
  eq("失败不分享", bad.calls.share, []);

  /* begin 拒 → reject */
  const nb = fakeChunkBridge();
  nb.bridge.fspkPackBegin = () => null;
  let err2 = null;
  try { await S.deliver(nb.bridge, "x.fusheng.zip", payload); } catch (e) { err2 = e; }
  t("begin 拒绝时报错", !!err2 && /拒绝创建/.test(err2.message));

  /* end 长度不符 */
  const ne = fakeChunkBridge();
  ne.bridge.fspkPackEnd = () => false;
  let err3 = null;
  try { await S.deliver(ne.bridge, "x.fusheng.zip", payload); } catch (e) { err3 = e; }
  t("end 核对失败报错", !!err3 && /长度核对失败/.test(err3.message));

  /* 非法文件名 */
  let err4 = null;
  try { await S.deliver(fb.bridge, "../evil.fusheng.zip", payload); } catch (e) { err4 = e; }
  t("非法文件名拒发", !!err4 && err4.code === "E_BAD_FILENAME");

  /* ── 4. 只有旧版单次桥：小包可用、大包拒 ── */
  const oneShot = [];
  const legacy = { sharePackFile: (name, b64) => oneShot.push({ name, b64 }) };
  const small = new Uint8Array(1024);
  const r2 = await S.deliver(legacy, "小包.fusheng.zip", small);
  eq("旧桥小包走单次", r2.via, "bridge");
  eq("旧桥单次块数=1", r2.chunks, 1);
  eq("旧桥文件名已清洗", oneShot[0].name, "__.fusheng.zip");
  let err5 = null;
  try { await S.deliver(legacy, "big.fusheng.zip", new Uint8Array(S.ND_SINGLE_OP_MAX + 1)); }
  catch (e) { err5 = e; }
  t("旧桥大包拒发（提示分块）", !!err5 && err5.code === "E_SINGLE_OP_LIMIT");

  /* 无桥 */
  let err6 = null;
  try { await S.deliver(null, "x.fusheng.zip", small); } catch (e) { err6 = e; }
  t("无桥报错", !!err6 && err6.code === "E_NO_BRIDGE");

  /* ── 5. export 出口已接 fspk_share：M2 的 deliverPack 走分块桥 ── */
  const book = {
    run: { run_id: "qinganlu", novel: "清安录", characters: ["凌安"], openings: {}, foreshadowing: [] },
    cards: [{ name: "凌安", fields: { core_identity: "修仙者" } }],
    worldcard: null, plot: {}, images: []
  };
  const pack = await E.buildPack(book, { authorName: "ava", now: "2026-12-13T00:00:00Z" });
  const fb2 = fakeChunkBridge();
  const dr = await E.deliverPack(pack, { bridge: fb2.bridge });
  eq("export 出口 via=bridge", dr.via, "bridge");
  t("export 出口拼回字节 == 包字节", Buffer.compare(fb2.assembled(), Buffer.from(pack.bytes)) === 0);
  eq("export 文件名透传", fb2.calls.begin[0].name, pack.fileName);

  /* ── 6. Java / Manifest / Provider 静态断言 ── */
  const java = read("android/src/com/ling/novelreader/MainActivity.java");
  const manifest = read("android/AndroidManifest.xml");
  const provider = read("android/src/com/ling/novelreader/SharedFileProvider.java");
  const html = read("www/index.html");
  const shareJs = read("www/js/fspk_share.js");

  t("桥：fspkPackBegin 存在", /public String fspkPackBegin\(/.test(java));
  t("桥：fspkPackWrite 存在", /public boolean fspkPackWrite\(/.test(java));
  t("桥：fspkPackEnd 存在", /public boolean fspkPackEnd\(/.test(java));
  t("桥：fspkPackShare 存在", /public void fspkPackShare\(/.test(java));
  t("桥：fspkPackAbort 存在", /public void fspkPackAbort\(/.test(java));
  t("桥：旧单次入口 sharePackFile 保留", /public void sharePackFile\(/.test(java));
  t("桥：单次调用上限仍为 5MB", /ND_SINGLE_OP_MAX = 5L \* 1024 \* 1024/.test(java));
  t("桥：分块也受 5MB 上限约束", /chunkBase64\.length\(\) > ND_SINGLE_OP_MAX \* 4 \/ 3/.test(java));
  t("桥：包上限 20MB", /FSPK_MAX_BYTES = 20L \* 1024 \* 1024/.test(java));
  t("桥：写 cacheDir/shared", /new File\(getCacheDir\(\), "shared"\)/.test(java));
  t("桥：fileName 拒 / 与 \\ 与 ..",
    java.indexOf('name.indexOf(\'/\') >= 0') > 0 && java.indexOf('name.indexOf(\'\\\\\') >= 0') > 0
    && java.indexOf('name.indexOf("..") >= 0') > 0);
  t("桥：文件名白名单正则 [^A-Za-z0-9._-]", /\[A-Za-z0-9\._-\]/.test(java));
  t("桥：强制 .fusheng.zip 后缀", /\.fusheng\.zip/.test(java));
  t("桥：临时 .part + rename 提交", /\.part/.test(java) && /renameTo\(s\.dst\)/.test(java));
  t("桥：fsync 落盘", /getFD\(\)\.sync\(\)/.test(java));
  t("分享：ACTION_SEND", /Intent\.ACTION_SEND/.test(java));
  t("分享：application/zip", /setType\("application\/zip"\)/.test(java));
  t("分享：EXTRA_STREAM", /putExtra\(Intent\.EXTRA_STREAM, uri\)/.test(java));
  t("分享：FLAG_GRANT_READ_URI_PERMISSION", /FLAG_GRANT_READ_URI_PERMISSION/.test(java));
  t("分享：ClipData 一并授权", /setClipData\(android\.content\.ClipData\.newRawUri/.test(java));
  t("分享：content:// 走 SharedFileProvider authority",
    /content:\/\/com\.ling\.novelreader\.shared\//.test(java));
  t("分享：chooser 文案「分享剧本包」", java.indexOf("分享剧本包") > 0);
  t("Manifest：FileProvider authority 注册",
    /android:name="\.SharedFileProvider"/.test(manifest)
    && /android:authorities="com\.ling\.novelreader\.shared"/.test(manifest));
  t("Manifest：provider 不导出但可授权",
    /android:exported="false"/.test(manifest) && /android:grantUriPermissions="true"/.test(manifest));
  t("Provider：serving cache/shared",
    /new File\(getContext\(\)\.getCacheDir\(\), "shared"\)/.test(provider));
  t("Provider：规范化前缀校验防穿越", /getCanonicalPath\(\)\.startsWith\(base\)/.test(provider));
  t("Provider：zip 声明 application/zip", /lower\.endsWith\("\.zip"\)\) return "application\/zip"/.test(provider));
  /* 本仓库用零依赖 SharedFileProvider（非 androidx FileProvider），无需 file_paths.xml；
   * 若将来引入 androidx，则必须声明 cache-path 覆盖 shared 目录——两种形态都守住。 */
  const fpPath = path.join(ROOT, "android/res/xml/file_paths.xml");
  if (fs.existsSync(fpPath)) {
    const fp = fs.readFileSync(fpPath, "utf8");
    t("file_paths.xml 覆盖 cache 下 shared 目录", /<cache-path[^>]*shared/.test(fp));
  } else {
    t("无 file_paths.xml 时由 SharedFileProvider 覆盖 cache/shared", /getCacheDir\(\)[\s\S]{0,200}shared/.test(provider));
  }
  /* PF-6：fspk 整组懒加载，组内序 share 先于 export */
  const lazyA = fs.readFileSync(path.join(__dirname, "../www/rp/lazy.js"), "utf8");
  t("fspk 懒加载组内先 fspk_share 再 fspk_export（index 不静态引入）",
    html.indexOf('src="js/fspk_share.js"') === -1
    && lazyA.indexOf('"js/fspk_share.js"') > 0 && lazyA.indexOf('"js/fspk_share.js"') < lazyA.indexOf('"js/fspk_export.js"'));
  t("xss 闸：分享模块不拼 onclick", shareJs.indexOf("onclick") < 0);
  t("分享模块不写死明文凭据", !/(api[_-]?key|secret|password)\s*[:=]\s*["'][A-Za-z0-9]{8,}/i.test(shareJs));

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("UNCAUGHT", e); process.exit(1); });
